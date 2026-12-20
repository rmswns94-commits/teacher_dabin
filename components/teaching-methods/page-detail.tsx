"use client";

import { FolderInput, MoreHorizontal, SquarePen, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import {
  deletePageAction,
  movePageAction,
  savePageAction,
  setTodoCheckedAction,
} from "@/app/teaching-methods/actions";
import { BlockEditor } from "@/components/teaching-methods/block-editor";
import { BlockList, headingAnchorId } from "@/components/teaching-methods/block-view";
import { removeTeachingFiles, type UploadedFile } from "@/components/teaching-methods/file-upload";
import { removeTeachingImages, type UploadedImage } from "@/components/teaching-methods/image-upload";
import {
  ErrorNote,
  IconPicker,
  PAGE_ICON_CHOICES,
  callAction,
  formatUpdatedAt,
  inputClass,
} from "@/components/teaching-methods/shared";
import { PageBackButton } from "@/components/page-back-button";
import {
  ConfirmDiscardDialog,
  registerDirtyCheck,
  useBeforeUnloadWarning,
} from "@/components/unsaved-guard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { OverlayPortal } from "@/components/ui/overlay-portal";
import { notebooks, type NotebookKey } from "@/lib/teaching-methods/notebooks";
import { cn } from "@/lib/utils";
import {
  TM_PAGE_TITLE_MAX,
  blockFilePaths,
  blockImagePaths,
  type TeachingBlock,
} from "@/lib/validation/teaching-methods";
import type { TeachingPageRecord, TeachingSectionRecord } from "@/lib/supabase/queries/teaching-methods";

// 노트 페이지 하나 (수업 방식 · 교육 철학 공용) — 읽기 화면 ↔ [수정] 편집. 페이지 단위로 저장한다.
// 편집은 사본으로 하고, 취소하면 이번 편집에서 올린 이미지·첨부 파일도 지운다.

type Draft = { title: string; icon: string; blocks: TeachingBlock[] };

export function TeachingMethodPageDetail({
  notebook,
  page,
  sections,
  imageUrls: initialImageUrls,
  workspaceId,
  startEditing = false,
}: {
  notebook: NotebookKey;
  page: TeachingPageRecord;
  sections: TeachingSectionRecord[];
  imageUrls: Record<string, string>;
  workspaceId: string | null;
  startEditing?: boolean;
}) {
  const router = useRouter();
  const { basePath, label } = notebooks[notebook];
  const [saved, setSaved] = useState<Draft>({ title: page.title, icon: page.icon, blocks: page.blocks });
  const [sectionId, setSectionId] = useState(page.sectionId);
  const [draft, setDraft] = useState<Draft | null>(() =>
    startEditing ? structuredClone({ title: page.title, icon: page.icon, blocks: page.blocks }) : null,
  );
  const [localUrls, setLocalUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  const sessionUploads = useRef<string[]>([]);
  const sessionFiles = useRef<string[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const refreshedForBrokenImage = useRef(false);

  // 서버가 새로 그려 준 내용(저장 후 refresh, 다른 기기에서 수정)으로 보기 화면을 맞춘다
  const [serverStamp, setServerStamp] = useState(page.updatedAt);
  if (page.updatedAt !== serverStamp) {
    setServerStamp(page.updatedAt);
    setSaved({ title: page.title, icon: page.icon, blocks: page.blocks });
    setSectionId(page.sectionId);
  }

  const imageUrls = { ...initialImageUrls, ...localUrls };
  const section = sections.find((item) => item.id === sectionId);
  const editing = draft !== null;
  const isDirty = editing && JSON.stringify(draft) !== JSON.stringify(saved);

  useBeforeUnloadWarning(isDirty);
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = isDirty;
  }, [isDirty]);
  useEffect(() => registerDirtyCheck(() => dirtyRef.current), []);

  const headings = saved.blocks.filter(
    (block): block is Extract<TeachingBlock, { type: "heading" }> => block.type === "heading" && block.level === 1,
  );

  const onImageUploaded = (image: UploadedImage) => {
    sessionUploads.current.push(image.path);
    setLocalUrls((prev) => ({ ...prev, [image.path]: image.previewUrl }));
  };

  const onFileUploaded = (file: UploadedFile) => {
    sessionFiles.current.push(file.path);
  };

  // 이번 편집에서 올렸지만 최종 블록에 없는 파일 정리
  const cleanupUploads = (keptBlocks: TeachingBlock[]) => {
    const kept = new Set(blockImagePaths(keptBlocks));
    const orphans = sessionUploads.current.filter((path) => !kept.has(path));
    sessionUploads.current = [];
    void removeTeachingImages(orphans);

    const keptFiles = new Set(blockFilePaths(keptBlocks));
    const orphanFiles = sessionFiles.current.filter((path) => !keptFiles.has(path));
    sessionFiles.current = [];
    void removeTeachingFiles(orphanFiles);
  };

  const close = () => {
    cleanupUploads(saved.blocks);
    setDraft(null);
    setError("");
    setConfirmDiscard(false);
    if (startEditing) {
      // ?edit=1로 들어왔으면 주소에서 지운다 (새로고침해도 편집으로 다시 열리지 않게)
      router.replace(`${basePath}/${page.id}`, { scroll: false });
    }
  };

  const requestCancel = () => {
    if (isPending) return;
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    close();
  };

  const save = () => {
    if (!draft) return;
    setError("");
    startTransition(async () => {
      const result = await callAction(() => savePageAction(page.id, draft));
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setSaved(result.page);
      cleanupUploads(result.page.blocks);
      setDraft(null);
      if (startEditing) {
        router.replace(`${basePath}/${page.id}`, { scroll: false });
      }
      router.refresh();
    });
  };

  const toggleTodo = (blockId: string, checked: boolean) => {
    const previous = saved;
    setSaved({
      ...saved,
      blocks: saved.blocks.map((block) =>
        block.id === blockId && block.type === "todo" ? { ...block, checked } : block,
      ),
    });
    startTransition(async () => {
      const result = await callAction(() => setTodoCheckedAction(page.id, blockId, checked));
      if ("error" in result) {
        setSaved(previous);
        setError(result.error);
      }
    });
  };

  const moveTo = (nextSectionId: string) => {
    if (nextSectionId === sectionId) return;
    const previous = sectionId;
    setSectionId(nextSectionId);
    setMenuOpen(false);
    startTransition(async () => {
      const result = await callAction(() => movePageAction(page.id, nextSectionId));
      if ("error" in result) {
        setSectionId(previous);
        setError(result.error);
      }
    });
  };

  const remove = () => {
    startTransition(async () => {
      const result = await callAction(() => deletePageAction(page.id));
      if ("error" in result) {
        setConfirmDelete(false);
        setError(result.error);
        return;
      }
      router.push(basePath);
    });
  };

  return (
    <div className="pb-16">
      {/* 상단: 뒤로 · 경로 · 동작 */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <PageBackButton fallbackHref={basePath} />
        <nav aria-label="위치" className="flex min-w-0 flex-1 items-center gap-1.5 text-sm text-[#6b6b74]">
          <Link href={basePath} className="shrink-0 rounded-md px-1 hover:bg-[#f4f4f6] hover:text-[#33333b]">
            {label}
          </Link>
          <span aria-hidden>/</span>
          <Link
            href={`${basePath}#tm-section-${sectionId}`}
            className="min-w-0 truncate rounded-md px-1 hover:bg-[#f4f4f6] hover:text-[#33333b]"
          >
            {section ? `${section.icon} ${section.title}` : "구역"}
          </Link>
        </nav>

        {editing ? (
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={requestCancel}>
              취소
            </Button>
            <Button type="button" size="sm" disabled={isPending || !isDirty || uploadingFiles} onClick={save}>
              {isPending ? "저장 중..." : uploadingFiles ? "올리는 중..." : "저장"}
            </Button>
          </div>
        ) : (
          <div className="relative flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => {
                setError("");
                setDraft(structuredClone(saved));
              }}
            >
              <SquarePen className="h-3.5 w-3.5" aria-hidden /> 수정
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="페이지 메뉴"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden />
            </Button>
            {menuOpen ? (
              <>
                <div className="fixed inset-0 z-30" aria-hidden onClick={() => setMenuOpen(false)} />
                <div
                  role="menu"
                  className="absolute right-0 top-12 z-40 w-64 rounded-2xl border border-[#e6e6ea] bg-white p-2 shadow-lg"
                >
                  <label className="block px-1.5 pb-2">
                    <span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[#6b6b74]">
                      <FolderInput className="h-3.5 w-3.5" aria-hidden /> 다른 구역으로 옮기기
                    </span>
                    <select
                      value={sectionId}
                      onChange={(event) => moveTo(event.target.value)}
                      className={cn(inputClass, "py-1.5 text-sm")}
                    >
                      {sections.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.icon} {item.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirmDelete(true);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-[#a2564d] transition hover:bg-[#fff9f7]"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden /> 페이지 삭제
                  </button>
                </div>
              </>
            ) : null}
          </div>
        )}
      </div>

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      ) : null}

      <Card className={cn("px-5 py-6 sm:px-8 sm:py-8", editing && "ring-1 ring-[#cfcfd6]")}>
        {draft ? (
          <>
            <div className="mb-5 flex items-center gap-3">
              <IconPicker
                value={draft.icon}
                onChange={(icon) => setDraft((prev) => (prev ? { ...prev, icon } : prev))}
                choices={PAGE_ICON_CHOICES}
                label="페이지 아이콘"
              />
              <input
                value={draft.title}
                onChange={(event) => setDraft((prev) => (prev ? { ...prev, title: event.target.value } : prev))}
                maxLength={TM_PAGE_TITLE_MAX}
                placeholder="페이지 제목"
                aria-label="페이지 제목"
                className="min-w-0 flex-1 bg-transparent text-[1.75rem] font-bold leading-tight text-[#232327] outline-none placeholder:text-[#b4b4bc]"
              />
            </div>
            <BlockEditor
              blocks={draft.blocks}
              onChange={(update) => setDraft((prev) => (prev ? { ...prev, blocks: update(prev.blocks) } : prev))}
              imageUrls={imageUrls}
              workspaceId={workspaceId}
              onImageUploaded={onImageUploaded}
              onFileUploaded={onFileUploaded}
              onBusyChange={setUploadingFiles}
            />
            <p className="mt-4 text-xs leading-5 text-[#6b6b74]">
              글 서식: <code>**굵게**</code> · <code>==빨간 강조==</code> · 주소(https://…)는 자동으로 링크가 돼요. 비어 있는
              블록은 저장할 때 빠져요.
            </p>
          </>
        ) : (
          <>
            <header className="mb-6">
              <div aria-hidden className="text-5xl leading-none">
                {saved.icon}
              </div>
              <h1 className="mt-3 break-words text-[1.9rem] font-bold leading-tight text-[#232327]">{saved.title}</h1>
              <p className="mt-2 text-sm text-[#6b6b74]">{formatUpdatedAt(page.updatedAt)} 수정</p>
              {headings.length >= 2 ? (
                <nav aria-label="이 페이지 목차" className="mt-4 flex flex-wrap gap-1.5">
                  {headings.map((heading) => (
                    <a
                      key={heading.id}
                      href={`#${headingAnchorId(heading.id)}`}
                      className="rounded-full border border-[#e6e6ea] bg-white px-3 py-1 text-sm text-[#4c4c55] transition hover:bg-[#f4f4f6]"
                    >
                      {heading.text.replace(/\*\*|==/g, "")}
                    </a>
                  ))}
                </nav>
              ) : null}
            </header>
            {saved.blocks.length > 0 ? (
              <BlockList
                blocks={saved.blocks}
                imageUrls={imageUrls}
                filesHref={`${basePath}/${page.id}/files`}
                onToggleTodo={toggleTodo}
                onImageBroken={() => {
                  // signed URL은 1시간 뒤 만료 — 한 번만 새로 받아 온다
                  if (!refreshedForBrokenImage.current) {
                    refreshedForBrokenImage.current = true;
                    router.refresh();
                  }
                }}
              />
            ) : (
              <div className="rounded-xl bg-[#f7f7f9] px-4 py-8 text-center text-sm text-[#6b6b74]">
                아직 내용이 없어요. [수정]을 눌러 블록을 추가해 보세요.
              </div>
            )}
          </>
        )}
      </Card>

      {editing ? (
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={isPending} onClick={requestCancel}>
            취소
          </Button>
          <Button type="button" disabled={isPending || !isDirty || uploadingFiles} onClick={save}>
            {isPending ? "저장 중..." : uploadingFiles ? "파일 올리는 중..." : "저장"}
          </Button>
        </div>
      ) : null}

      <ConfirmDiscardDialog
        open={confirmDiscard}
        onKeepEditing={() => setConfirmDiscard(false)}
        onDiscard={close}
      />

      {confirmDelete ? (
        <OverlayPortal>
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-[#2b2323]/40 px-4"
            role="alertdialog"
            aria-modal="true"
            aria-label="페이지 삭제"
          >
            <div className="w-full max-w-xs rounded-3xl border border-[#efe4dc] bg-[#fffdfb] p-5 text-center shadow-[0_22px_60px_rgba(60,48,90,0.3)]">
              <div className="card-title text-[#2a2323]">이 페이지를 지울까요?</div>
              <p className="mt-2 text-sm leading-5 text-[#655d5d]">
                “{saved.title}”와 안에 넣은 이미지·파일이 모두 지워져요. 되돌릴 수 없어요.
              </p>
              <div className="mt-4 flex flex-col gap-2">
                <Button type="button" autoFocus disabled={isPending} onClick={() => setConfirmDelete(false)}>
                  그대로 두기
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isPending}
                  onClick={remove}
                  className="text-[#8f625f]"
                >
                  {isPending ? "지우는 중..." : "페이지 삭제"}
                </Button>
              </div>
            </div>
          </div>
        </OverlayPortal>
      ) : null}
    </div>
  );
}
