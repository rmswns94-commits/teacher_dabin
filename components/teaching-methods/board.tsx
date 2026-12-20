"use client";

import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  FolderPlus,
  ImageIcon,
  ListOrdered,
  Paperclip,
  Pencil,
  Plus,
  SquarePen,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import {
  createPageAction,
  createSectionAction,
  deleteSectionAction,
  importNotionTeachingMethodsAction,
  reorderPagesAction,
  reorderSectionsAction,
  setTodoCheckedAction,
  updateSectionAction,
} from "@/app/teaching-methods/actions";
import { BlockList } from "@/components/teaching-methods/block-view";
import { removeTeachingImages, uploadTeachingImage } from "@/components/teaching-methods/image-upload";
import {
  ErrorNote,
  IconPicker,
  callAction,
  PAGE_ICON_CHOICES,
  SECTION_ICON_CHOICES,
  formatUpdatedAt,
  iconButtonClass,
  inputClass,
} from "@/components/teaching-methods/shared";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DragGrip, dialogDragHandleClass, useDraggableDialog } from "@/components/ui/draggable-dialog";
import { OverlayPortal } from "@/components/ui/overlay-portal";
import { cn } from "@/lib/utils";
import type { TeachingPageSummary, TeachingSectionRecord } from "@/lib/supabase/queries/teaching-methods";
import { notebooks, type NotebookKey, type NotebookView } from "@/lib/teaching-methods/notebooks";
import {
  NOTION_IMPORT_ASSET_DIR,
  notionImportAssetKeys,
  type NotionImportAssetKey,
} from "@/lib/teaching-methods/notion-import";
import {
  TM_PAGE_TITLE_MAX,
  TM_SECTION_TITLE_MAX,
  pageTemplateKeys,
  pageTemplates,
  type PageTemplateKey,
  type TeachingBlock,
} from "@/lib/validation/teaching-methods";

// 노트 목록 (수업 방식 · 교육 철학 공용) — 구역별로 페이지를 카드 또는 펼쳐 읽기로 보여주고,
// 새 페이지(템플릿)·구역 관리·순서 정리를 한다. 수업 방식이 비어 있으면 노션 기록 가져오기를 보여준다.

function swap<T>(items: T[], index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

/* ------------------------------------------------------------------ */
/* 새 페이지 다이얼로그                                                  */

const NEW_SECTION = "__new__";

function NewPageDialog({
  notebook,
  sections,
  initialSectionId,
  onClose,
}: {
  notebook: NotebookKey;
  sections: TeachingSectionRecord[];
  initialSectionId: string | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [template, setTemplate] = useState<PageTemplateKey>("blank");
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState<string | null>(null);
  const [sectionId, setSectionId] = useState(initialSectionId ?? sections[0]?.id ?? NEW_SECTION);
  const [sectionTitle, setSectionTitle] = useState("");
  const [sectionIcon, setSectionIcon] = useState(notebooks[notebook].defaultSectionIcon);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const { attachPanel, handleProps } = useDraggableDialog();

  const submit = () => {
    setError("");
    startTransition(async () => {
      let targetSectionId = sectionId;
      if (sectionId === NEW_SECTION) {
        const created = await callAction(() => createSectionAction(notebook, { title: sectionTitle, icon: sectionIcon }));
        if ("error" in created) {
          setError(created.error);
          return;
        }
        targetSectionId = created.id;
      }
      const result = await callAction(() =>
        createPageAction({
          notebook,
          sectionId: targetSectionId,
          title: title.trim() || pageTemplates[template].label,
          icon: icon ?? pageTemplates[template].icon,
          template,
        }),
      );
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.push(`${notebooks[notebook].basePath}/${result.id}?edit=1`);
    });
  };

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-[#2b2323]/30 px-4"
        role="dialog"
        aria-modal="true"
        aria-label="새 페이지"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !isPending) onClose();
        }}
      >
        <div
          ref={attachPanel}
          className="max-h-[calc(100dvh-3rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-3xl border border-[#e6e6ea] bg-white p-5 shadow-[0_22px_60px_rgba(40,40,60,0.25)]"
        >
          <div {...handleProps} className={cn("card-title flex items-center gap-2 text-[#232327]", dialogDragHandleClass)}>
            <DragGrip />새 페이지
          </div>

          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-medium text-[#4c4c55]">어떤 페이지로 시작할까요?</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {pageTemplateKeys.map((key) => (
                <label
                  key={key}
                  className={cn(
                    "flex cursor-pointer items-start gap-2.5 rounded-2xl border px-3 py-2.5 transition",
                    template === key
                      ? "border-[#2b2b31] bg-[#f7f7f9] ring-1 ring-[#2b2b31]"
                      : "border-[#e6e6ea] hover:bg-[#f7f7f9]",
                  )}
                >
                  <input
                    type="radio"
                    name="template"
                    value={key}
                    checked={template === key}
                    onChange={() => setTemplate(key)}
                    className="sr-only"
                  />
                  <span aria-hidden className="text-2xl leading-none">
                    {pageTemplates[key].icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-[#232327]">{pageTemplates[key].label}</span>
                    <span className="block text-xs leading-5 text-[#6b6b74]">{pageTemplates[key].description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="mt-4 flex items-end gap-2">
            <IconPicker
              value={icon ?? pageTemplates[template].icon}
              onChange={setIcon}
              choices={PAGE_ICON_CHOICES}
              label="페이지 아이콘"
            />
            <label className="block min-w-0 flex-1">
              <span className="mb-1 block text-sm font-medium text-[#4c4c55]">제목</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={TM_PAGE_TITLE_MAX}
                autoFocus
                placeholder={pageTemplates[template].label}
                className={inputClass}
              />
            </label>
          </div>

          <label className="mt-3 block">
            <span className="mb-1 block text-sm font-medium text-[#4c4c55]">구역</span>
            <select value={sectionId} onChange={(event) => setSectionId(event.target.value)} className={inputClass}>
              {sections.map((section) => (
                <option key={section.id} value={section.id}>
                  {section.icon} {section.title}
                </option>
              ))}
              <option value={NEW_SECTION}>＋ 새 구역 만들기</option>
            </select>
          </label>

          {sectionId === NEW_SECTION ? (
            <div className="mt-2 flex items-end gap-2 rounded-2xl bg-[#f7f7f9] p-3">
              <IconPicker value={sectionIcon} onChange={setSectionIcon} choices={SECTION_ICON_CHOICES} label="구역 아이콘" />
              <label className="block min-w-0 flex-1">
                <span className="mb-1 block text-xs font-medium text-[#6b6b74]">새 구역 이름</span>
                <input
                  value={sectionTitle}
                  onChange={(event) => setSectionTitle(event.target.value)}
                  maxLength={TM_SECTION_TITLE_MAX}
                  placeholder={notebooks[notebook].sectionPlaceholder}
                  className={inputClass}
                />
              </label>
            </div>
          ) : null}

          {error ? (
            <div className="mt-3">
              <ErrorNote message={error} />
            </div>
          ) : null}

          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              취소
            </Button>
            <Button type="button" disabled={isPending} onClick={submit}>
              {isPending ? "만드는 중..." : "만들고 쓰기"}
            </Button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

/* ------------------------------------------------------------------ */
/* 구역 머리 (보기 / 이름 바꾸기 / 정리 모드)                              */

function SectionHeader({
  section,
  pageCount,
  index,
  total,
  arranging,
  readOnly,
  onMove,
  onAddPage,
  onSaved,
  onDeleted,
}: {
  section: TeachingSectionRecord;
  pageCount: number;
  index: number;
  total: number;
  arranging: boolean;
  readOnly: boolean;
  onMove: (delta: number) => void;
  onAddPage: () => void;
  onSaved: (next: TeachingSectionRecord) => void;
  onDeleted: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(section.title);
  const [icon, setIcon] = useState(section.icon);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  const save = () => {
    setError("");
    startTransition(async () => {
      const result = await callAction(() => updateSectionAction(section.id, { title, icon }));
      if ("error" in result) {
        setError(result.error);
        return;
      }
      onSaved({ ...section, title: title.trim(), icon: icon.trim() || section.icon });
      setEditing(false);
    });
  };

  const remove = () => {
    setError("");
    startTransition(async () => {
      const result = await callAction(() => deleteSectionAction(section.id));
      if ("error" in result) {
        setError(result.error);
        setConfirmDelete(false);
        return;
      }
      onDeleted();
    });
  };

  if (editing) {
    return (
      <div className="mb-3">
        <div className="flex flex-wrap items-end gap-2">
          <IconPicker value={icon} onChange={setIcon} choices={SECTION_ICON_CHOICES} label="구역 아이콘" />
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={TM_SECTION_TITLE_MAX}
            aria-label="구역 이름"
            autoFocus
            className={cn(inputClass, "max-w-xs flex-1")}
          />
          <Button type="button" size="sm" disabled={isPending} onClick={save}>
            {isPending ? "저장 중..." : "저장"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={isPending}
            onClick={() => {
              setEditing(false);
              setTitle(section.title);
              setIcon(section.icon);
              setError("");
            }}
          >
            취소
          </Button>
        </div>
        {error ? (
          <div className="mt-2">
            <ErrorNote message={error} />
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mb-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="card-title flex min-w-0 items-center gap-2 text-[#232327]">
          <span aria-hidden>{section.icon}</span>
          <span className="truncate">{section.title}</span>
          <span className="rounded-full bg-[#f2f2f4] px-2 py-0.5 text-xs font-medium tabular-nums text-[#6b6b74]">
            {pageCount}
          </span>
        </h2>
        <div className="ml-auto flex items-center">
          {arranging ? (
            <>
              <button
                type="button"
                aria-label={`${section.title} 구역 위로`}
                disabled={index === 0}
                onClick={() => onMove(-1)}
                className={iconButtonClass}
              >
                <ArrowUp className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label={`${section.title} 구역 아래로`}
                disabled={index === total - 1}
                onClick={() => onMove(1)}
                className={iconButtonClass}
              >
                <ArrowDown className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label={`${section.title} 구역 이름 바꾸기`}
                onClick={() => setEditing(true)}
                className={iconButtonClass}
              >
                <Pencil className="h-4 w-4" aria-hidden />
              </button>
              {confirmDelete ? (
                <span className="ml-1 flex items-center gap-1 text-sm text-[#7f5d57]">
                  지울까요?
                  <Button type="button" size="sm" variant="ghost" disabled={isPending} onClick={remove} className="text-[#a2564d]">
                    지우기
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                    취소
                  </Button>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`${section.title} 구역 삭제`}
                  title={pageCount > 0 ? "페이지가 있는 구역은 지울 수 없어요" : "구역 삭제"}
                  disabled={pageCount > 0}
                  onClick={() => setConfirmDelete(true)}
                  className={cn(iconButtonClass, "hover:text-[#a2564d]")}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              )}
            </>
          ) : readOnly ? null : (
            <button
              type="button"
              aria-label={`${section.title}에 페이지 추가`}
              onClick={onAddPage}
              className={iconButtonClass}
            >
              <Plus className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      </div>
      {error ? (
        <div className="mt-2">
          <ErrorNote message={error} />
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 페이지 카드                                                          */

function PageCard({
  basePath,
  page,
  arranging,
  index,
  total,
  onMove,
}: {
  basePath: string;
  page: TeachingPageSummary;
  arranging: boolean;
  index: number;
  total: number;
  onMove: (delta: number) => void;
}) {
  const body = (
    <>
      <div className="relative h-28 overflow-hidden border-b border-[#ececf0] bg-[#f7f7f9]">
        {page.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={page.coverUrl} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
        ) : (
          <div aria-hidden className="flex h-full items-center justify-center text-5xl">
            {page.icon}
          </div>
        )}
      </div>
      <div className="p-4">
        <div className="flex items-start gap-2">
          {page.coverUrl ? (
            <span aria-hidden className="text-xl leading-6">
              {page.icon}
            </span>
          ) : null}
          <h3 className="min-w-0 break-words text-base font-semibold leading-6 text-[#232327]">{page.title}</h3>
        </div>
        {page.preview ? (
          <p className="mt-1.5 line-clamp-2 text-sm leading-5 text-[#6b6b74]">{page.preview}</p>
        ) : (
          <p className="mt-1.5 text-sm text-[#6b6b74]">아직 내용이 없어요</p>
        )}
        <div className="mt-3 flex items-center gap-2 text-xs text-[#6b6b74]">
          {page.imageCount > 0 ? (
            <span className="inline-flex items-center gap-1">
              <ImageIcon className="h-3.5 w-3.5" aria-hidden /> {page.imageCount}
            </span>
          ) : null}
          {page.fileCount > 0 ? (
            <span className="inline-flex items-center gap-1" title="첨부 파일">
              <Paperclip className="h-3.5 w-3.5" aria-hidden /> {page.fileCount}
            </span>
          ) : null}
          <span>{formatUpdatedAt(page.updatedAt)} 수정</span>
        </div>
      </div>
    </>
  );

  if (arranging) {
    return (
      <div className="relative overflow-hidden rounded-2xl border border-dashed border-[#cfcfd6] bg-white opacity-95">
        {body}
        <div className="absolute right-2 top-2 flex rounded-xl bg-white/95 shadow-sm">
          <button
            type="button"
            aria-label={`${page.title} 앞으로`}
            disabled={index === 0}
            onClick={() => onMove(-1)}
            className={iconButtonClass}
          >
            <ArrowUp className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`${page.title} 뒤로`}
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            className={iconButtonClass}
          >
            <ArrowDown className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
    );
  }

  return (
    <Link
      href={`${basePath}/${page.id}`}
      prefetch={false}
      className="tap-press-subtle block overflow-hidden rounded-2xl border border-[#e6e6ea] bg-white shadow-[0_1px_3px_rgba(0,0,0,0.05)] transition hover:-translate-y-0.5 hover:shadow-md"
    >
      {body}
    </Link>
  );
}

/* ------------------------------------------------------------------ */
/* 빈 화면: 노션 기록 가져오기                                            */

function EmptyStart({
  notebook,
  workspaceId,
  readOnly,
  onNewSection,
}: {
  notebook: NotebookKey;
  workspaceId: string | null;
  readOnly: boolean;
  onNewSection: () => void;
}) {
  // 앱 둘러보기 링크(보기 전용) — 처음 설정용 버튼(노션 가져오기·구역 만들기)은 보여주지 않는다
  if (readOnly) {
    return (
      <Card className="p-6 sm:p-8">
        <h2 className="card-title text-[#232327]">아직 {notebooks[notebook].label} 페이지가 없어요</h2>
      </Card>
    );
  }
  if (notebook !== "methods") {
    return (
      <Card className="p-6 sm:p-8">
        <h2 className="card-title text-[#232327]">아직 {notebooks[notebook].label} 페이지가 없어요</h2>
        <p className="mt-2 text-sm leading-6 text-[#6b6b74]">구역을 만들고 페이지를 더해 보세요.</p>
        <Button type="button" variant="outline" onClick={onNewSection} className="mt-4 gap-1.5">
          <FolderPlus className="h-4 w-4" aria-hidden /> 구역 만들기
        </Button>
      </Card>
    );
  }
  return <NotionImportStart workspaceId={workspaceId} onNewSection={onNewSection} />;
}

function NotionImportStart({
  workspaceId,
  onNewSection,
}: {
  workspaceId: string | null;
  onNewSection: () => void;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");

  const importNotion = async () => {
    if (!workspaceId) {
      setError("현재 학원을 찾지 못했어요. 새로고침한 뒤 다시 시도해주세요.");
      return;
    }
    setError("");
    setProgress(0);
    const uploaded: string[] = [];
    try {
      const paths = {} as Record<NotionImportAssetKey, string>;
      for (const key of notionImportAssetKeys) {
        const response = await fetch(`${NOTION_IMPORT_ASSET_DIR}/${key}.webp`);
        if (!response.ok) {
          throw new Error("가져올 스크린샷을 찾지 못했어요. 잠시 후 다시 시도해주세요.");
        }
        const blob = new Blob([await response.blob()], { type: "image/webp" });
        const image = await uploadTeachingImage(blob, workspaceId, { skipCompress: true });
        URL.revokeObjectURL(image.previewUrl);
        uploaded.push(image.path);
        paths[key] = image.path;
        setProgress(uploaded.length);
      }
      const result = await importNotionTeachingMethodsAction(paths);
      if ("error" in result) {
        throw new Error(result.error);
      }
      router.refresh();
    } catch (caught) {
      await removeTeachingImages(uploaded);
      setError(caught instanceof Error ? caught.message : "노션 기록을 가져오지 못했어요.");
      setProgress(null);
    }
  };

  const busy = progress !== null;

  return (
    <Card className="p-6 sm:p-8">
      <div aria-hidden className="text-4xl">📚</div>
      <h2 className="card-title mt-3 text-[#232327]">아직 적어 둔 수업 방식이 없어요</h2>
      <p className="mt-2 text-sm leading-6 text-[#6b6b74]">
        노션에 정리해 둔 기록 4개(GnB 교재 수업 방식, 온라인 프로그램 설치법·진행법, 성적표 작성 방법)를 스크린샷
        16장과 함께 그대로 옮겨 올 수 있어요. 옮긴 뒤에는 여기서 바로 고치고 새 페이지를 더할 수 있어요.
      </p>
      <ul className="mt-3 space-y-1 text-sm text-[#4c4c55]">
        <li>📘 교재 수업 방식 — GnB 교재 수업 방식</li>
        <li>💻 온라인 프로그램 — 설치법 · 진행법</li>
        <li>📝 성적 · 평가 — 성적표 작성 방법</li>
      </ul>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={importNotion} className="gap-1.5">
          <Download className="h-4 w-4" aria-hidden />
          {busy
            ? progress < notionImportAssetKeys.length
              ? `스크린샷 올리는 중… ${progress}/${notionImportAssetKeys.length}`
              : "페이지 만드는 중…"
            : "노션 기록 가져오기"}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onNewSection} className="gap-1.5">
          <FolderPlus className="h-4 w-4" aria-hidden /> 빈 구역부터 만들기
        </Button>
      </div>
      {error ? (
        <div className="mt-4">
          <ErrorNote message={error} />
        </div>
      ) : null}
    </Card>
  );
}

function NewSectionDialog({
  notebook,
  onClose,
  onCreated,
}: {
  notebook: NotebookKey;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [title, setTitle] = useState("");
  const [icon, setIcon] = useState(notebooks[notebook].defaultSectionIcon);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  const submit = () => {
    setError("");
    startTransition(async () => {
      const result = await callAction(() => createSectionAction(notebook, { title, icon }));
      if ("error" in result) {
        setError(result.error);
        return;
      }
      onCreated();
    });
  };

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-[#2b2323]/30 px-4"
        role="dialog"
        aria-modal="true"
        aria-label="새 구역"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !isPending) onClose();
        }}
      >
        <div className="w-full max-w-sm rounded-3xl border border-[#e6e6ea] bg-white p-5 shadow-[0_22px_60px_rgba(40,40,60,0.25)]">
          <div className="card-title text-[#232327]">새 구역</div>
          <p className="mt-1 text-sm text-[#6b6b74]">페이지를 묶을 이름을 정해 주세요.</p>
          <div className="mt-4 flex items-end gap-2">
            <IconPicker value={icon} onChange={setIcon} choices={SECTION_ICON_CHOICES} label="구역 아이콘" />
            <label className="block min-w-0 flex-1">
              <span className="mb-1 block text-sm font-medium text-[#4c4c55]">구역 이름</span>
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) submit();
                }}
                maxLength={TM_SECTION_TITLE_MAX}
                autoFocus
                placeholder={notebooks[notebook].sectionPlaceholder}
                className={inputClass}
              />
            </label>
          </div>
          {error ? (
            <div className="mt-3">
              <ErrorNote message={error} />
            </div>
          ) : null}
          <div className="mt-5 flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
              취소
            </Button>
            <Button type="button" disabled={isPending} onClick={submit}>
              {isPending ? "만드는 중..." : "만들기"}
            </Button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

/* ------------------------------------------------------------------ */
/* 펼쳐 읽기: 페이지 본문을 목록에서 바로 읽는다                              */

function ReadPage({
  basePath,
  page,
  imageUrls,
  readOnly,
  onImageBroken,
}: {
  basePath: string;
  page: TeachingPageSummary;
  imageUrls: Record<string, string>;
  readOnly: boolean;
  onImageBroken: () => void;
}) {
  const [blocks, setBlocks] = useState<TeachingBlock[]>(page.blocks ?? []);
  const [stamp, setStamp] = useState(page.updatedAt);
  const [error, setError] = useState("");
  const [, startTransition] = useTransition();

  // 저장·다른 기기 수정으로 서버 값이 바뀌면 다시 맞춘다
  if (page.updatedAt !== stamp) {
    setStamp(page.updatedAt);
    setBlocks(page.blocks ?? []);
  }

  const toggleTodo = (blockId: string, checked: boolean) => {
    const previous = blocks;
    setBlocks(blocks.map((block) => (block.id === blockId && block.type === "todo" ? { ...block, checked } : block)));
    startTransition(async () => {
      const result = await callAction(() => setTodoCheckedAction(page.id, blockId, checked));
      if ("error" in result) {
        setBlocks(previous);
        setError(result.error);
      }
    });
  };

  return (
    <article
      id={`tm-page-${page.id}`}
      className="scroll-mt-6 rounded-2xl border border-[#e6e6ea] bg-white px-5 py-5 shadow-[0_1px_3px_rgba(0,0,0,0.05)] sm:px-7 sm:py-6"
    >
      <header className="mb-3 flex items-start gap-2.5">
        <span aria-hidden className="text-2xl leading-8">
          {page.icon}
        </span>
        <h3 className="min-w-0 flex-1 break-words text-[1.25rem] font-bold leading-8 text-[#232327]">
          <Link href={`${basePath}/${page.id}`} prefetch={false} className="underline-offset-4 hover:underline">
            {page.title}
          </Link>
        </h3>
        {readOnly ? null : (
          <Link
            href={`${basePath}/${page.id}?edit=1`}
            prefetch={false}
            aria-label={`${page.title} 수정`}
            title="수정"
            className={cn(iconButtonClass, "shrink-0")}
          >
            <SquarePen className="h-4 w-4" aria-hidden />
          </Link>
        )}
      </header>
      {error ? (
        <div className="mb-3">
          <ErrorNote message={error} />
        </div>
      ) : null}
      {blocks.length > 0 ? (
        <BlockList
          blocks={blocks}
          imageUrls={imageUrls}
          filesHref={`${basePath}/${page.id}/files`}
          onToggleTodo={readOnly ? undefined : toggleTodo}
          onImageBroken={onImageBroken}
        />
      ) : (
        <p className="text-sm text-[#6b6b74]">
          {readOnly ? "아직 내용이 없어요." : "아직 내용이 없어요. ✏️ 를 눌러 적어 보세요."}
        </p>
      )}
    </article>
  );
}

function ViewToggle({ basePath, view }: { basePath: string; view: NotebookView }) {
  const options: { value: NotebookView; label: string }[] = [
    { value: "read", label: "펼쳐 읽기" },
    { value: "cards", label: "카드" },
  ];
  return (
    <div role="group" aria-label="보기 방식" className="inline-flex h-9 rounded-lg border border-[#e6e6ea] bg-[#f7f7f9] p-0.5">
      {options.map((option) => (
        <Link
          key={option.value}
          href={`${basePath}?view=${option.value}`}
          scroll={false}
          replace
          aria-current={view === option.value ? "true" : undefined}
          className={cn(
            "flex items-center rounded-md px-2.5 text-sm transition",
            view === option.value
              ? "bg-white font-medium text-[#232327] shadow-sm"
              : "text-[#6b6b74] hover:text-[#33333b]",
          )}
        >
          {option.label}
        </Link>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 본체                                                                 */

export function TeachingMethodsBoard({
  notebook,
  view,
  sections: serverSections,
  pages: serverPages,
  imageUrls,
  workspaceId,
  readOnly = false,
  extraNav = [],
}: {
  notebook: NotebookKey;
  view: NotebookView;
  sections: TeachingSectionRecord[];
  pages: TeachingPageSummary[];
  imageUrls: Record<string, string>;
  workspaceId: string | null;
  // 앱 둘러보기 링크로 보는 중 (쓰기는 서버·DB가 막는다 — 여기서는 처음 설정용 화면과
  // 정리·추가·수정 버튼을 숨긴다)
  readOnly?: boolean;
  // 구역 칩 옆에 붙일 같은 화면의 다른 영역 (예: 교육 철학의 "마음에 남은 문장 ♥")
  extraNav?: { href: string; label: string }[];
}) {
  const router = useRouter();
  const { basePath, label } = notebooks[notebook];
  const [sections, setSections] = useState(serverSections);
  const [pages, setPages] = useState(serverPages);
  const [arranging, setArranging] = useState(false);
  const [newPageFor, setNewPageFor] = useState<string | null | false>(false);
  const [newSectionOpen, setNewSectionOpen] = useState(false);
  const [error, setError] = useState("");
  const [, startTransition] = useTransition();
  const [refreshedForBrokenImage, setRefreshedForBrokenImage] = useState(false);

  // 서버가 새로 그려 주면(추가·삭제·다른 기기 수정) 화면 상태를 맞춘다
  const [serverSignature, setServerSignature] = useState(() => JSON.stringify([serverSections, serverPages]));
  const nextSignature = JSON.stringify([serverSections, serverPages]);
  if (nextSignature !== serverSignature) {
    setServerSignature(nextSignature);
    setSections(serverSections);
    setPages(serverPages);
  }

  const pagesOf = (sectionId: string) =>
    pages.filter((page) => page.sectionId === sectionId).sort((a, b) => a.sortOrder - b.sortOrder);

  // signed URL은 1시간 뒤 만료 — 펼쳐 읽기에서 깨진 이미지가 보이면 한 번만 새로 받아 온다
  const onImageBroken = () => {
    if (!refreshedForBrokenImage) {
      setRefreshedForBrokenImage(true);
      router.refresh();
    }
  };

  const moveSection = (index: number, delta: number) => {
    const next = swap(sections, index, delta);
    if (next === sections) return;
    const previous = sections;
    setSections(next);
    setError("");
    startTransition(async () => {
      const result = await callAction(() => reorderSectionsAction(next.map((section) => section.id)));
      if ("error" in result) {
        setSections(previous);
        setError(result.error);
      }
    });
  };

  const movePage = (sectionId: string, index: number, delta: number) => {
    const ordered = pagesOf(sectionId);
    const next = swap(ordered, index, delta);
    if (next === ordered) return;
    const previous = pages;
    const order = new Map(next.map((page, i) => [page.id, i]));
    setPages(pages.map((page) => (order.has(page.id) ? { ...page, sortOrder: order.get(page.id)! } : page)));
    setError("");
    startTransition(async () => {
      const result = await callAction(() => reorderPagesAction(next.map((page) => page.id)));
      if ("error" in result) {
        setPages(previous);
        setError(result.error);
      }
    });
  };

  const newSectionDialog = newSectionOpen ? (
    <NewSectionDialog
      notebook={notebook}
      onClose={() => setNewSectionOpen(false)}
      onCreated={() => {
        setNewSectionOpen(false);
        router.refresh();
      }}
    />
  ) : null;

  if (sections.length === 0) {
    return (
      <>
        <EmptyStart
          notebook={notebook}
          workspaceId={workspaceId}
          readOnly={readOnly}
          onNewSection={() => setNewSectionOpen(true)}
        />
        {newSectionDialog}
      </>
    );
  }

  // 순서 정리는 카드가 한눈에 보여 편하다 — 펼쳐 읽기에서도 정리 중에는 카드로
  const showCards = view === "cards" || arranging;

  return (
    <div className="pb-12">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <nav aria-label={`${label} 구역`} className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {sections.map((section) => (
            <a
              key={section.id}
              href={`#tm-section-${section.id}`}
              className="rounded-full border border-[#e6e6ea] bg-white px-3 py-1.5 text-sm font-medium text-[#4c4c55] transition hover:bg-[#f4f4f6]"
            >
              <span aria-hidden>{section.icon} </span>
              {section.title}
            </a>
          ))}
          {extraNav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-full border border-dashed border-[#e6e6ea] bg-white px-3 py-1.5 text-sm font-medium text-[#6b6b74] transition hover:bg-[#f4f4f6]"
            >
              {item.label}
            </a>
          ))}
        </nav>
        <div className="flex flex-wrap items-center gap-2">
          <ViewToggle basePath={basePath} view={view} />
          {/* 앱 둘러보기 링크(보기 전용)에서는 저장이 막히므로 정리·추가 버튼을 보여주지 않는다 */}
          {readOnly ? null : (
            <>
              <Button
                type="button"
                variant={arranging ? "default" : "outline"}
                size="sm"
                aria-pressed={arranging}
                onClick={() => setArranging((prev) => !prev)}
                className="gap-1.5"
              >
                {arranging ? <Check className="h-4 w-4" aria-hidden /> : <ListOrdered className="h-4 w-4" aria-hidden />}
                {arranging ? "정리 끝" : "정리하기"}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setNewSectionOpen(true)} className="gap-1.5">
                <FolderPlus className="h-4 w-4" aria-hidden /> 구역 추가
              </Button>
              <Button type="button" size="sm" onClick={() => setNewPageFor(null)} className="gap-1.5">
                <Plus className="h-4 w-4" aria-hidden /> 새 페이지
              </Button>
            </>
          )}
        </div>
      </div>

      {arranging ? (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-[#e6e6ea] bg-[#f7f7f9] px-4 py-2.5 text-sm text-[#4c4c55]">
          ↑↓ 로 구역과 페이지 순서를 바꾸고, ✏️ 로 구역 이름을 바꿀 수 있어요. 비어 있는 구역만 지울 수 있어요.
          <button
            type="button"
            aria-label="정리 끝내기"
            onClick={() => setArranging(false)}
            className={cn(iconButtonClass, "ml-auto")}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="mb-4">
          <ErrorNote message={error} />
        </div>
      ) : null}

      <div className={showCards ? "space-y-8" : "space-y-10"}>
        {sections.map((section, sectionIndex) => {
          const sectionPages = pagesOf(section.id);
          return (
            <section key={section.id} id={`tm-section-${section.id}`} className="scroll-mt-6">
              <SectionHeader
                // 이름을 바꾸고 저장하면 서버 값으로 다시 시작
                key={`${section.title}-${section.icon}`}
                section={section}
                pageCount={sectionPages.length}
                index={sectionIndex}
                total={sections.length}
                arranging={arranging}
                readOnly={readOnly}
                onMove={(delta) => moveSection(sectionIndex, delta)}
                onAddPage={() => setNewPageFor(section.id)}
                onSaved={(next) => setSections(sections.map((item) => (item.id === next.id ? next : item)))}
                onDeleted={() => {
                  setSections(sections.filter((item) => item.id !== section.id));
                  router.refresh();
                }}
              />
              {showCards ? (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {sectionPages.map((page, pageIndex) => (
                    <PageCard
                      key={page.id}
                      basePath={basePath}
                      page={page}
                      arranging={arranging}
                      index={pageIndex}
                      total={sectionPages.length}
                      onMove={(delta) => movePage(section.id, pageIndex, delta)}
                    />
                  ))}
                  {readOnly && sectionPages.length === 0 ? (
                    <p className="text-sm text-[#6b6b74]">아직 페이지가 없어요</p>
                  ) : null}
                  {!arranging && !readOnly ? (
                    <button
                      type="button"
                      onClick={() => setNewPageFor(section.id)}
                      className="flex min-h-[9rem] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#dcdce2] text-sm text-[#6b6b74] transition hover:bg-[#f7f7f9] hover:text-[#33333b]"
                    >
                      <Plus className="h-5 w-5" aria-hidden />
                      {sectionPages.length === 0 ? "첫 페이지 만들기" : "페이지 추가"}
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="space-y-4">
                  {sectionPages.map((page) => (
                    <ReadPage
                      key={page.id}
                      basePath={basePath}
                      page={page}
                      imageUrls={imageUrls}
                      readOnly={readOnly}
                      onImageBroken={onImageBroken}
                    />
                  ))}
                  {readOnly ? (
                    sectionPages.length === 0 ? <p className="text-sm text-[#6b6b74]">아직 페이지가 없어요</p> : null
                  ) : (
                    <button
                      type="button"
                      onClick={() => setNewPageFor(section.id)}
                      className="flex h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#dcdce2] text-sm text-[#6b6b74] transition hover:bg-[#f7f7f9] hover:text-[#33333b]"
                    >
                      <Plus className="h-4 w-4" aria-hidden />
                      {sectionPages.length === 0 ? "첫 페이지 만들기" : "이 구역에 페이지 추가"}
                    </button>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      {newPageFor !== false ? (
        <NewPageDialog
          notebook={notebook}
          sections={sections}
          initialSectionId={newPageFor}
          onClose={() => setNewPageFor(false)}
        />
      ) : null}
      {newSectionDialog}
    </div>
  );
}
