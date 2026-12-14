import { getActiveWorkspace } from "@/lib/supabase/queries/workspaces";
import { createServerSupabaseClient, getServerUser } from "@/lib/supabase/server";
import {
  TEACHING_METHOD_IMAGE_BUCKET,
  blockImagePaths,
  pagePreview,
  parseStoredBlocks,
  type PageInput,
  type SectionInput,
  type TeachingBlock,
} from "@/lib/validation/teaching-methods";

// 수업 방식(구역 > 페이지 > 블록) 조회·저장.
// - 현재 학원으로의 격리와 소유 확인은 RLS가 강제한다 (supabase/migrations/20261216_create_teaching_methods.sql).
// - 이미지는 비공개 bucket에 {학원 id}/{파일} 로 있고, 화면에는 1시간짜리 signed URL로만 내려준다.
// - 페이지 저장/삭제 때 더 이상 쓰지 않는 이미지 파일은 같이 지운다.

const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);
const SIGNED_URL_SECONDS = 60 * 60;

function isMissingTable(error: { code?: string } | null | undefined) {
  return Boolean(error?.code && MISSING_TABLE_CODES.has(error.code));
}

export const TEACHING_METHODS_MIGRATION_MESSAGE =
  "수업 방식에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20261216_create_teaching_methods.sql을 실행한 뒤 다시 시도해주세요.";

export type TeachingSectionRecord = {
  id: string;
  title: string;
  icon: string;
  sortOrder: number;
};

export type TeachingPageSummary = {
  id: string;
  sectionId: string;
  title: string;
  icon: string;
  sortOrder: number;
  updatedAt: string;
  preview: string;
  blockCount: number;
  imageCount: number;
  coverUrl: string | null;
};

export type TeachingPageRecord = {
  id: string;
  sectionId: string;
  title: string;
  icon: string;
  blocks: TeachingBlock[];
  updatedAt: string;
};

type SectionRow = { id: string; title: string; icon: string; sort_order: number };
type PageRow = {
  id: string;
  section_id: string;
  title: string;
  icon: string;
  blocks: unknown;
  sort_order: number;
  updated_at: string;
};

const SECTION_COLUMNS = "id, title, icon, sort_order";
const PAGE_COLUMNS = "id, section_id, title, icon, blocks, sort_order, updated_at";

function toSection(row: SectionRow): TeachingSectionRecord {
  return { id: row.id, title: row.title, icon: row.icon, sortOrder: row.sort_order };
}

async function getContext() {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();
  return { supabase, user };
}

async function requireContext() {
  const { supabase, user } = await getContext();
  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }
  return { supabase, user };
}

function fail(error: { code?: string } | null, label: string, message: string): never {
  if (isMissingTable(error)) {
    throw new Error(TEACHING_METHODS_MIGRATION_MESSAGE);
  }
  console.error(label, { code: error?.code });
  throw new Error(message);
}

type Supabase = NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>;

async function signImageUrls(supabase: Supabase, paths: string[]) {
  const unique = [...new Set(paths)];
  if (unique.length === 0) {
    return {} as Record<string, string>;
  }
  const { data, error } = await supabase.storage
    .from(TEACHING_METHOD_IMAGE_BUCKET)
    .createSignedUrls(unique, SIGNED_URL_SECONDS);

  if (error || !data) {
    console.error("signImageUrls error", { message: error?.message });
    return {} as Record<string, string>;
  }

  const urls: Record<string, string> = {};
  for (const item of data) {
    if (item.path && item.signedUrl && !item.error) {
      urls[item.path] = item.signedUrl;
    }
  }
  return urls;
}

// 지금 학원 폴더 안의 파일만 지운다. 실패해도 저장 자체는 성공으로 둔다 (남은 파일은 용량만 차지).
async function removeImages(supabase: Supabase, paths: string[]) {
  const workspace = await getActiveWorkspace();
  const targets = [...new Set(paths)].filter((path) => workspace && path.startsWith(`${workspace.id}/`));
  if (targets.length === 0) {
    return;
  }
  const { error } = await supabase.storage.from(TEACHING_METHOD_IMAGE_BUCKET).remove(targets);
  if (error) {
    console.error("removeImages error", { message: error.message, count: targets.length });
  }
}

/* ------------------------------------------------------------------ */
/* 조회                                                                 */

export type TeachingMethodsOverview =
  | {
      status: "ok";
      workspaceId: string | null;
      sections: TeachingSectionRecord[];
      pages: TeachingPageSummary[];
    }
  | { status: "missing-table" }
  | { status: "failed" };

export async function getTeachingMethodsOverview(): Promise<TeachingMethodsOverview> {
  const { supabase, user } = await getContext();
  if (!supabase || !user) {
    return { status: "failed" };
  }

  const [sectionsResult, pagesResult, workspace] = await Promise.all([
    supabase.from("teaching_method_sections").select(SECTION_COLUMNS).order("sort_order").order("created_at"),
    supabase.from("teaching_method_pages").select(PAGE_COLUMNS).order("sort_order").order("created_at"),
    getActiveWorkspace(),
  ]);

  const error = sectionsResult.error ?? pagesResult.error;
  if (error) {
    if (isMissingTable(error)) {
      return { status: "missing-table" };
    }
    console.error("getTeachingMethodsOverview error", { code: error.code });
    return { status: "failed" };
  }

  const pageRows = (pagesResult.data ?? []) as PageRow[];
  const parsed = pageRows.map((row) => ({ row, blocks: parseStoredBlocks(row.blocks) }));
  const covers = parsed.map(({ blocks }) => blockImagePaths(blocks)[0]).filter(Boolean) as string[];
  const urls = await signImageUrls(supabase, covers);

  return {
    status: "ok",
    workspaceId: workspace?.id ?? null,
    sections: ((sectionsResult.data ?? []) as SectionRow[]).map(toSection),
    pages: parsed.map(({ row, blocks }) => {
      const cover = blockImagePaths(blocks)[0];
      return {
        id: row.id,
        sectionId: row.section_id,
        title: row.title,
        icon: row.icon,
        sortOrder: row.sort_order,
        updatedAt: row.updated_at,
        preview: pagePreview(blocks),
        blockCount: blocks.length,
        imageCount: blockImagePaths(blocks).length,
        coverUrl: cover ? (urls[cover] ?? null) : null,
      };
    }),
  };
}

export type TeachingMethodPageResult =
  | {
      status: "ok";
      workspaceId: string | null;
      page: TeachingPageRecord;
      sections: TeachingSectionRecord[];
      imageUrls: Record<string, string>;
    }
  | { status: "not-found" }
  | { status: "missing-table" }
  | { status: "failed" };

export async function getTeachingMethodPage(pageId: string): Promise<TeachingMethodPageResult> {
  const { supabase, user } = await getContext();
  if (!supabase || !user) {
    return { status: "failed" };
  }

  const [pageResult, sectionsResult, workspace] = await Promise.all([
    supabase.from("teaching_method_pages").select(PAGE_COLUMNS).eq("id", pageId).maybeSingle(),
    supabase.from("teaching_method_sections").select(SECTION_COLUMNS).order("sort_order").order("created_at"),
    getActiveWorkspace(),
  ]);

  const error = pageResult.error ?? sectionsResult.error;
  if (error) {
    if (isMissingTable(error)) {
      return { status: "missing-table" };
    }
    // 잘못된 uuid 형식(22P02)은 "없는 페이지"로 본다
    if (error.code === "22P02") {
      return { status: "not-found" };
    }
    console.error("getTeachingMethodPage error", { code: error.code });
    return { status: "failed" };
  }

  if (!pageResult.data) {
    return { status: "not-found" };
  }

  const row = pageResult.data as PageRow;
  const blocks = parseStoredBlocks(row.blocks);

  return {
    status: "ok",
    workspaceId: workspace?.id ?? null,
    page: {
      id: row.id,
      sectionId: row.section_id,
      title: row.title,
      icon: row.icon,
      blocks,
      updatedAt: row.updated_at,
    },
    sections: ((sectionsResult.data ?? []) as SectionRow[]).map(toSection),
    imageUrls: await signImageUrls(supabase, blockImagePaths(blocks)),
  };
}

/* ------------------------------------------------------------------ */
/* 구역                                                                 */

export async function createSection(input: SectionInput) {
  const { supabase, user } = await requireContext();

  const { data: last } = await supabase
    .from("teaching_method_sections")
    .select("sort_order")
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("teaching_method_sections")
    .insert({
      user_id: user.id,
      title: input.title,
      icon: input.icon,
      sort_order: ((last as { sort_order?: number } | null)?.sort_order ?? -1) + 1,
    })
    .select("id")
    .single();

  if (error || !data) {
    fail(error, "createSection error", "구역을 만들지 못했어요. 다시 시도해주세요.");
  }
  return (data as { id: string }).id;
}

export async function updateSection(sectionId: string, input: SectionInput) {
  const { supabase } = await requireContext();
  const { error } = await supabase
    .from("teaching_method_sections")
    .update({ title: input.title, icon: input.icon })
    .eq("id", sectionId);

  if (error) {
    fail(error, "updateSection error", "구역을 저장하지 못했어요. 다시 시도해주세요.");
  }
}

export async function deleteSection(sectionId: string) {
  const { supabase } = await requireContext();

  const { count, error: countError } = await supabase
    .from("teaching_method_pages")
    .select("id", { count: "exact", head: true })
    .eq("section_id", sectionId);

  if (countError) {
    fail(countError, "deleteSection count error", "구역을 지우지 못했어요. 다시 시도해주세요.");
  }
  if ((count ?? 0) > 0) {
    throw new Error("페이지가 남아 있는 구역은 지울 수 없어요. 페이지를 다른 구역으로 옮기거나 먼저 지워 주세요.");
  }

  const { error } = await supabase.from("teaching_method_sections").delete().eq("id", sectionId);
  if (error) {
    fail(error, "deleteSection error", "구역을 지우지 못했어요. 다시 시도해주세요.");
  }
}

// 화면에서 정한 순서 그대로 sort_order = 0, 1, 2 … (항목 수가 적어 한 줄씩 갱신)
async function applyOrder(table: "teaching_method_sections" | "teaching_method_pages", ids: string[]) {
  const { supabase } = await requireContext();
  const results = await Promise.all(
    ids.map((id, index) => supabase.from(table).update({ sort_order: index }).eq("id", id)),
  );
  const failed = results.find((result) => result.error);
  if (failed?.error) {
    fail(failed.error, "applyOrder error", "순서를 저장하지 못했어요. 다시 시도해주세요.");
  }
}

export async function reorderSections(ids: string[]) {
  await applyOrder("teaching_method_sections", ids);
}

export async function reorderPages(ids: string[]) {
  await applyOrder("teaching_method_pages", ids);
}

/* ------------------------------------------------------------------ */
/* 페이지                                                               */

export async function createPage(sectionId: string, input: PageInput) {
  const { supabase, user } = await requireContext();

  const { data: last } = await supabase
    .from("teaching_method_pages")
    .select("sort_order")
    .eq("section_id", sectionId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { data, error } = await supabase
    .from("teaching_method_pages")
    .insert({
      user_id: user.id,
      section_id: sectionId,
      title: input.title,
      icon: input.icon,
      blocks: input.blocks,
      sort_order: ((last as { sort_order?: number } | null)?.sort_order ?? -1) + 1,
    })
    .select("id")
    .single();

  if (error || !data) {
    // 23503: 구역이 없거나 다른 학원의 구역
    if (error?.code === "23503") {
      throw new Error("구역을 찾지 못했어요. 화면을 새로고침한 뒤 다시 시도해주세요.");
    }
    fail(error, "createPage error", "페이지를 만들지 못했어요. 다시 시도해주세요.");
  }
  return (data as { id: string }).id;
}

async function readPageBlocks(supabase: Supabase, pageId: string) {
  const { data, error } = await supabase
    .from("teaching_method_pages")
    .select("id, blocks")
    .eq("id", pageId)
    .maybeSingle();

  if (error) {
    fail(error, "readPageBlocks error", "페이지를 불러오지 못했어요. 다시 시도해주세요.");
  }
  if (!data) {
    throw new Error("페이지를 찾지 못했어요. 이미 지워졌을 수 있어요.");
  }
  return parseStoredBlocks((data as { blocks: unknown }).blocks);
}

export async function updatePage(pageId: string, input: PageInput) {
  const { supabase } = await requireContext();
  const previous = await readPageBlocks(supabase, pageId);

  const { error } = await supabase
    .from("teaching_method_pages")
    .update({ title: input.title, icon: input.icon, blocks: input.blocks })
    .eq("id", pageId);

  if (error) {
    fail(error, "updatePage error", "페이지를 저장하지 못했어요. 다시 시도해주세요.");
  }

  // 이번 저장으로 빠진 이미지 파일 정리
  const kept = new Set(blockImagePaths(input.blocks));
  await removeImages(
    supabase,
    blockImagePaths(previous).filter((path) => !kept.has(path)),
  );
}

export async function movePageToSection(pageId: string, sectionId: string) {
  const { supabase } = await requireContext();

  const { data: last } = await supabase
    .from("teaching_method_pages")
    .select("sort_order")
    .eq("section_id", sectionId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error } = await supabase
    .from("teaching_method_pages")
    .update({
      section_id: sectionId,
      sort_order: ((last as { sort_order?: number } | null)?.sort_order ?? -1) + 1,
    })
    .eq("id", pageId);

  if (error) {
    if (error.code === "23503") {
      throw new Error("옮길 구역을 찾지 못했어요. 화면을 새로고침한 뒤 다시 시도해주세요.");
    }
    fail(error, "movePageToSection error", "페이지를 옮기지 못했어요. 다시 시도해주세요.");
  }
}

export async function deletePage(pageId: string) {
  const { supabase } = await requireContext();
  const previous = await readPageBlocks(supabase, pageId);

  const { error } = await supabase.from("teaching_method_pages").delete().eq("id", pageId);
  if (error) {
    fail(error, "deletePage error", "페이지를 지우지 못했어요. 다시 시도해주세요.");
  }

  await removeImages(supabase, blockImagePaths(previous));
}

// 보기 화면에서 체크리스트 칸만 바로 바꾼다 (편집 모드 없이)
export async function setTodoChecked(pageId: string, blockId: string, checked: boolean) {
  const { supabase } = await requireContext();
  const blocks = await readPageBlocks(supabase, pageId);

  let found = false;
  const next = blocks.map((block) => {
    if (block.id === blockId && block.type === "todo") {
      found = true;
      return { ...block, checked };
    }
    return block;
  });
  if (!found) {
    throw new Error("체크 항목을 찾지 못했어요. 화면을 새로고침해 주세요.");
  }

  const { error } = await supabase.from("teaching_method_pages").update({ blocks: next }).eq("id", pageId);
  if (error) {
    fail(error, "setTodoChecked error", "체크를 저장하지 못했어요. 다시 시도해주세요.");
  }
}

/* ------------------------------------------------------------------ */
/* 노션 기록 가져오기                                                    */

export async function countSections() {
  const { supabase } = await requireContext();
  const { count, error } = await supabase
    .from("teaching_method_sections")
    .select("id", { count: "exact", head: true });
  if (error) {
    fail(error, "countSections error", "수업 방식을 불러오지 못했어요. 다시 시도해주세요.");
  }
  return count ?? 0;
}

// 구역·페이지를 순서대로 만든다. 중간에 실패하면 이번에 만든 것을 지우고 오류를 낸다.
export async function createSectionsWithPages(
  sections: { title: string; icon: string; pages: PageInput[] }[],
) {
  const { supabase, user } = await requireContext();
  const createdSectionIds: string[] = [];

  try {
    for (const [sectionIndex, section] of sections.entries()) {
      const { data, error } = await supabase
        .from("teaching_method_sections")
        .insert({ user_id: user.id, title: section.title, icon: section.icon, sort_order: sectionIndex })
        .select("id")
        .single();
      if (error || !data) {
        fail(error, "import section error", "노션 기록을 가져오지 못했어요. 다시 시도해주세요.");
      }
      const sectionId = (data as { id: string }).id;
      createdSectionIds.push(sectionId);

      const { error: pagesError } = await supabase.from("teaching_method_pages").insert(
        section.pages.map((page, pageIndex) => ({
          user_id: user.id,
          section_id: sectionId,
          title: page.title,
          icon: page.icon,
          blocks: page.blocks,
          sort_order: pageIndex,
        })),
      );
      if (pagesError) {
        fail(pagesError, "import pages error", "노션 기록을 가져오지 못했어요. 다시 시도해주세요.");
      }
    }
  } catch (error) {
    if (createdSectionIds.length > 0) {
      await supabase.from("teaching_method_pages").delete().in("section_id", createdSectionIds);
      await supabase.from("teaching_method_sections").delete().in("id", createdSectionIds);
    }
    throw error;
  }
}
