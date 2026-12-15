"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  buildNotionImport,
  notionImportAssetKeys,
  type NotionImportAssetKey,
} from "@/lib/teaching-methods/notion-import";
import { notebookKeys, notebooks, type NotebookKey } from "@/lib/teaching-methods/notebooks";
import { buildPhilosophyImport } from "@/lib/teaching-methods/philosophy-import";
import { getActiveWorkspace } from "@/lib/supabase/queries/workspaces";
import {
  countSections,
  createPage,
  createSection,
  createSectionsWithPages,
  deletePage,
  deleteSection,
  movePageToSection,
  reorderPages,
  reorderSections,
  setTodoChecked,
  updatePage,
  updateSection,
} from "@/lib/supabase/queries/teaching-methods";
import {
  TM_IMAGE_PATH_RE,
  blockFilePaths,
  blockImagePaths,
  pageInputSchema,
  pageTemplateKeys,
  pageTemplates,
  sectionInputSchema,
  type PageInput,
} from "@/lib/validation/teaching-methods";

// 노트 엔진 저장 (수업 방식 · 교육 철학 공용) — 구역/페이지 단위. 한 페이지를 저장해도 다른 페이지는 그대로다.
// 새 구역·새 페이지·옮겨 오기만 어느 노트인지 받고, 나머지는 id로 찾는다 (RLS가 본인·현재 학원만 허용).

type Result<T = Record<never, never>> = ({ success: true } & T) | { error: string };

const uuid = z.string().uuid();
const notebookSchema = z.enum(notebookKeys);

function messageOf(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "입력 내용을 다시 확인해주세요.";
}

// 노트 목록과 모든 상세 페이지(구역 이름·순서가 상세에도 보인다)를 함께 새로 그린다
function revalidate() {
  for (const key of notebookKeys) {
    revalidatePath(notebooks[key].basePath, "layout");
  }
}

// 이미지·첨부 파일 경로는 지금 학원 폴더의 것만 받는다 (다른 학원 파일을 가리키는 블록 방지)
async function checkImagePaths(input: PageInput) {
  const images = blockImagePaths(input.blocks);
  const files = blockFilePaths(input.blocks);
  if (images.length === 0 && files.length === 0) {
    return null;
  }
  const workspace = await getActiveWorkspace();
  const outside = (paths: string[]) => !workspace || paths.some((path) => !path.startsWith(`${workspace.id}/`));
  if (outside(images)) {
    return "이미지를 다시 올려주세요. (현재 학원의 이미지가 아니에요)";
  }
  if (outside(files)) {
    return "파일을 다시 올려주세요. (현재 학원의 파일이 아니에요)";
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 구역                                                                 */

export async function createSectionAction(notebook: NotebookKey, value: unknown): Promise<Result<{ id: string }>> {
  const parsed = sectionInputSchema.safeParse(value);
  if (!notebookSchema.safeParse(notebook).success) {
    return { error: "어느 메뉴의 구역인지 알 수 없어요. 새로고침 후 다시 시도해주세요." };
  }
  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }
  try {
    const id = await createSection(parsed.data, notebook);
    revalidate();
    return { success: true, id };
  } catch (error) {
    return { error: messageOf(error, "구역을 만들지 못했어요.") };
  }
}

export async function updateSectionAction(sectionId: string, value: unknown): Promise<Result> {
  const parsed = sectionInputSchema.safeParse(value);
  if (!uuid.safeParse(sectionId).success || !parsed.success) {
    return { error: parsed.success ? "구역을 찾지 못했어요." : firstIssue(parsed.error) };
  }
  try {
    await updateSection(sectionId, parsed.data);
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "구역을 저장하지 못했어요.") };
  }
}

export async function deleteSectionAction(sectionId: string): Promise<Result> {
  if (!uuid.safeParse(sectionId).success) {
    return { error: "구역을 찾지 못했어요." };
  }
  try {
    await deleteSection(sectionId);
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "구역을 지우지 못했어요.") };
  }
}

export async function reorderSectionsAction(ids: string[]): Promise<Result> {
  const parsed = z.array(uuid).max(100).safeParse(ids);
  if (!parsed.success) {
    return { error: "순서를 저장하지 못했어요." };
  }
  try {
    await reorderSections(parsed.data);
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "순서를 저장하지 못했어요.") };
  }
}

/* ------------------------------------------------------------------ */
/* 페이지                                                               */

const createPageSchema = z.object({
  notebook: notebookSchema,
  sectionId: uuid,
  title: z.string(),
  icon: z.string(),
  template: z.enum(pageTemplateKeys),
});

export async function createPageAction(value: unknown): Promise<Result<{ id: string }>> {
  const base = createPageSchema.safeParse(value);
  if (!base.success) {
    return { error: "구역과 템플릿을 다시 골라 주세요." };
  }
  const template = pageTemplates[base.data.template];
  // 템플릿 블록은 비어 있는 칸이 많아서 저장용 정리(빈 블록 제거)를 거치지 않고 그대로 넣는다
  const parsed = pageInputSchema.omit({ blocks: true }).safeParse({
    title: base.data.title,
    icon: base.data.icon || template.icon,
  });
  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }
  try {
    const id = await createPage(base.data.sectionId, { ...parsed.data, blocks: template.blocks() }, base.data.notebook);
    revalidate();
    return { success: true, id };
  } catch (error) {
    return { error: messageOf(error, "페이지를 만들지 못했어요.") };
  }
}

export async function savePageAction(pageId: string, value: unknown): Promise<Result<{ page: PageInput }>> {
  if (!uuid.safeParse(pageId).success) {
    return { error: "페이지를 찾지 못했어요." };
  }
  const parsed = pageInputSchema.safeParse(value);
  if (!parsed.success) {
    return { error: firstIssue(parsed.error) };
  }
  const pathError = await checkImagePaths(parsed.data);
  if (pathError) {
    return { error: pathError };
  }
  try {
    await updatePage(pageId, parsed.data);
    revalidate();
    // 빈 블록을 걸러낸 최종 값을 돌려준다 — 화면이 저장된 그대로 다시 그린다
    return { success: true, page: parsed.data };
  } catch (error) {
    return { error: messageOf(error, "페이지를 저장하지 못했어요.") };
  }
}

export async function movePageAction(pageId: string, sectionId: string): Promise<Result> {
  if (!uuid.safeParse(pageId).success || !uuid.safeParse(sectionId).success) {
    return { error: "구역을 다시 골라 주세요." };
  }
  try {
    await movePageToSection(pageId, sectionId);
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "페이지를 옮기지 못했어요.") };
  }
}

export async function reorderPagesAction(ids: string[]): Promise<Result> {
  const parsed = z.array(uuid).max(200).safeParse(ids);
  if (!parsed.success) {
    return { error: "순서를 저장하지 못했어요." };
  }
  try {
    await reorderPages(parsed.data);
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "순서를 저장하지 못했어요.") };
  }
}

export async function deletePageAction(pageId: string): Promise<Result> {
  if (!uuid.safeParse(pageId).success) {
    return { error: "페이지를 찾지 못했어요." };
  }
  try {
    await deletePage(pageId);
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "페이지를 지우지 못했어요.") };
  }
}

export async function setTodoCheckedAction(pageId: string, blockId: string, checked: boolean): Promise<Result> {
  if (!uuid.safeParse(pageId).success || typeof blockId !== "string" || typeof checked !== "boolean") {
    return { error: "체크를 저장하지 못했어요." };
  }
  try {
    await setTodoChecked(pageId, blockId, checked);
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "체크를 저장하지 못했어요.") };
  }
}

/* ------------------------------------------------------------------ */
/* 노션 기록 가져오기                                                    */

// 브라우저가 스크린샷 16장을 현재 학원 폴더에 올린 뒤 그 경로를 넘긴다.
export async function importNotionTeachingMethodsAction(
  assetPaths: Record<string, string>,
): Promise<Result> {
  const workspace = await getActiveWorkspace();
  if (!workspace) {
    return { error: "현재 학원을 찾지 못했어요. 설정에서 학원을 확인해주세요." };
  }

  const paths = {} as Record<NotionImportAssetKey, string>;
  for (const key of notionImportAssetKeys) {
    const path = assetPaths?.[key];
    if (typeof path !== "string" || !TM_IMAGE_PATH_RE.test(path) || !path.startsWith(`${workspace.id}/`)) {
      return { error: "이미지 업로드가 끝나지 않았어요. 다시 시도해주세요." };
    }
    paths[key] = path;
  }

  try {
    if ((await countSections("methods")) > 0) {
      return { error: "이미 수업 방식 기록이 있어요. 노션 기록은 비어 있을 때만 가져올 수 있어요." };
    }

    const sections = buildNotionImport(paths).map((section) => ({
      title: section.title,
      icon: section.icon,
      pages: section.pages.map((page) => {
        const parsed = pageInputSchema.safeParse(page);
        if (!parsed.success) {
          throw new Error(`"${page.title}" 페이지를 옮기지 못했어요: ${firstIssue(parsed.error)}`);
        }
        return parsed.data;
      }),
    }));

    await createSectionsWithPages(sections, "methods");
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "노션 기록을 가져오지 못했어요.") };
  }
}

/* ------------------------------------------------------------------ */
/* 교육 철학: 코드에 고정돼 있던 내용을 편집 가능한 페이지로                   */

export async function importPhilosophyAction(): Promise<Result> {
  try {
    if ((await countSections("philosophy")) > 0) {
      return { error: "이미 교육 철학 페이지가 있어요. 화면을 새로고침해 주세요." };
    }

    const sections = buildPhilosophyImport().map((section) => ({
      title: section.title,
      icon: section.icon,
      pages: section.pages.map((page) => {
        const parsed = pageInputSchema.safeParse(page);
        if (!parsed.success) {
          throw new Error(`"${page.title}" 페이지를 옮기지 못했어요: ${firstIssue(parsed.error)}`);
        }
        return parsed.data;
      }),
    }));

    await createSectionsWithPages(sections, "philosophy");
    revalidate();
    return { success: true };
  } catch (error) {
    return { error: messageOf(error, "교육 철학을 옮기지 못했어요.") };
  }
}
