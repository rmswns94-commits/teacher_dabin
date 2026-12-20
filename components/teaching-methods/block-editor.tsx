"use client";

import {
  ArrowDown,
  ArrowUp,
  Bold,
  Copy,
  Highlighter,
  ImagePlus,
  MoreVertical,
  Paperclip,
  Plus,
  Trash2,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

import { FileBadge } from "@/components/teaching-methods/file-card";
import {
  FILE_TYPES_HINT,
  checkUploadableFile,
  uploadTeachingFile,
  type UploadedFile,
} from "@/components/teaching-methods/file-upload";
import { uploadTeachingImage, type UploadedImage } from "@/components/teaching-methods/image-upload";
import { numberedIndexes } from "@/components/teaching-methods/block-view";
import {
  calloutToneClass,
  calloutToneDotClass,
  iconButtonClass,
  inputClass,
} from "@/components/teaching-methods/shared";
import {
  TM_FILE_ACCEPT,
  TM_FILE_MAX_BYTES,
  fileKindMeta,
  fileKindOfPath,
  formatFileSize,
} from "@/lib/teaching-methods/file-types";
import { cn } from "@/lib/utils";
import {
  TM_CELL_MAX,
  TM_FILE_NAME_MAX,
  TM_SHORT_MAX,
  TM_TABLE_MAX_COLS,
  TM_TABLE_MAX_ROWS,
  TM_TEXT_MAX,
  blockTypeMeta,
  blockTypeOrder,
  calloutToneLabels,
  calloutTones,
  convertBlock,
  emptyBlock,
  newBlockId,
  type BlockOf,
  type EmptyBlockType,
  type TeachingBlock,
  type TeachingBlockType,
} from "@/lib/validation/teaching-methods";

// 수업 방식 페이지 블록 편집기 — 노션처럼 블록을 쌓아 페이지를 만든다.
// - 왼쪽 [+]: 바로 아래에 블록 추가 / [⋮]: 종류 바꾸기 · 위/아래 · 복제 · 삭제
// - 목록·체크리스트에서 Enter = 다음 항목, 빈 블록에서 Backspace = 블록 삭제
// - 빈 본문 블록에 "- ", "1. ", "[] ", "# ", "> " 를 치면 그 종류로 바뀐다
// - 글 일부를 선택하고 [굵게]/[강조]를 누르면 **…** / ==…== 로 감싼다
// - 스크린샷을 붙여넣기(⌘V)하면 그 자리에 이미지 블록이 생긴다
// - [파일]·끌어놓기·붙여넣기로 한글·워드·엑셀 등을 첨부 파일 블록으로 올린다 (끌어놓은 사진은 이미지 블록)

type Field = "text" | "title";
type TextKind = EmptyBlockType;
type FileUpload = { key: string; name: string; ratio: number };

const LIST_TYPES = new Set<TeachingBlockType>(["bulleted", "numbered", "todo"]);
const CONVERTIBLE: TextKind[] = ["text", "heading", "bulleted", "numbered", "todo", "callout", "toggle", "quote"];

const SHORTCUTS: { match: RegExp; make: (id: string) => TeachingBlock }[] = [
  { match: /^[-*•] $/, make: (id) => ({ id, type: "bulleted", text: "" }) },
  { match: /^1[.)] $/, make: (id) => ({ id, type: "numbered", text: "" }) },
  { match: /^\[ ?\] $/, make: (id) => ({ id, type: "todo", text: "", checked: false }) },
  { match: /^### $/, make: (id) => ({ id, type: "heading", level: 3, text: "" }) },
  { match: /^## $/, make: (id) => ({ id, type: "heading", level: 2, text: "" }) },
  { match: /^# $/, make: (id) => ({ id, type: "heading", level: 1, text: "" }) },
  { match: /^> $/, make: (id) => ({ id, type: "quote", text: "" }) },
];

function isComposing(event: KeyboardEvent) {
  // 한글 조합 중 Enter는 글자 확정이다 — 블록 동작으로 가로채지 않는다
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

/* ------------------------------------------------------------------ */
/* 글 높이에 맞춰 늘어나는 입력칸                                         */

function AutoTextarea({
  value,
  onValue,
  className,
  ...rest
}: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onValue: (next: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      {...rest}
      ref={ref}
      rows={1}
      value={value}
      onChange={(event) => onValue(event.target.value)}
      className={cn(
        "block w-full resize-none overflow-hidden bg-transparent leading-7 text-[#33333b] outline-none placeholder:text-[#b4b4bc]",
        className,
      )}
    />
  );
}

/* ------------------------------------------------------------------ */
/* 블록 추가 메뉴                                                        */

function AddMenu({
  onPick,
  onClose,
  placement = "below",
}: {
  onPick: (type: TeachingBlockType) => void;
  onClose: () => void;
  // 맨 아래 [블록 추가]는 위로 연다 (아래로 열면 화면 밖으로 나간다)
  placement?: "below" | "above";
}) {
  return (
    <>
      <div className="fixed inset-0 z-30" aria-hidden onClick={onClose} />
      <div
        role="menu"
        aria-label="블록 추가"
        className={cn(
          "absolute left-0 z-40 grid w-[min(20rem,calc(100vw-3rem))] grid-cols-2 gap-1 rounded-2xl border border-[#e6e6ea] bg-white p-2 shadow-lg",
          placement === "below" ? "top-10" : "bottom-12",
        )}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        {blockTypeOrder.map((type) => (
          <button
            key={type}
            type="button"
            role="menuitem"
            onClick={() => onPick(type)}
            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition hover:bg-[#f4f4f6]"
          >
            <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#f2f2f4] text-base">
              {blockTypeMeta[type].emoji}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-[#232327]">{blockTypeMeta[type].label}</span>
              <span className="block truncate text-xs text-[#6b6b74]">{blockTypeMeta[type].hint}</span>
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 블록별 편집 칸                                                        */

function TableEditor({
  block,
  onChange,
}: {
  block: BlockOf<"table">;
  onChange: (next: BlockOf<"table">) => void;
}) {
  const cols = Math.max(...block.rows.map((row) => row.length));
  const setCell = (r: number, c: number, value: string) =>
    onChange({
      ...block,
      rows: block.rows.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? value : cell)) : row)),
    });

  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-[#e6e6ea]">
        <table className="w-full min-w-max text-sm">
          <tbody>
            {block.rows.map((row, r) => (
              <tr
                key={r}
                className={cn(
                  "border-t border-[#ececf0] first:border-t-0",
                  block.hasHeader && r === 0 && "bg-[#f7f7f9] font-semibold",
                )}
              >
                {row.map((cell, c) => (
                  <td key={c} className="min-w-[8rem] border-l border-[#ececf0] px-2 py-1 align-top first:border-l-0">
                    <AutoTextarea
                      value={cell}
                      onValue={(value) => setCell(r, c, value)}
                      maxLength={TM_CELL_MAX}
                      aria-label={`${r + 1}번째 줄 ${c + 1}번째 칸`}
                      className="text-sm leading-6"
                    />
                  </td>
                ))}
                <td className="w-9 px-0.5 align-middle">
                  <button
                    type="button"
                    aria-label={`${r + 1}번째 줄 삭제`}
                    disabled={block.rows.length <= 1}
                    className={cn(iconButtonClass, "h-8 w-8 hover:text-[#a2564d]")}
                    onClick={() => onChange({ ...block, rows: block.rows.filter((_, i) => i !== r) })}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </td>
              </tr>
            ))}
            <tr className="border-t border-[#ececf0]">
              {Array.from({ length: cols }, (_, c) => (
                <td key={c} className="px-1 py-0.5 text-center">
                  <button
                    type="button"
                    aria-label={`${c + 1}번째 칸 삭제`}
                    disabled={cols <= 1}
                    className={cn(iconButtonClass, "mx-auto h-8 w-8 hover:text-[#a2564d]")}
                    onClick={() =>
                      onChange({ ...block, rows: block.rows.map((row) => row.filter((_, i) => i !== c)) })
                    }
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </td>
              ))}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={block.rows.length >= TM_TABLE_MAX_ROWS}
          onClick={() => onChange({ ...block, rows: [...block.rows, Array(cols).fill("")] })}
          className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm text-[#4c4c55] transition hover:bg-[#f4f4f6] disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> 줄 추가
        </button>
        <button
          type="button"
          disabled={cols >= TM_TABLE_MAX_COLS}
          onClick={() => onChange({ ...block, rows: block.rows.map((row) => [...row, ""]) })}
          className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-sm text-[#4c4c55] transition hover:bg-[#f4f4f6] disabled:opacity-40"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden /> 칸 추가
        </button>
        <label className="ml-auto flex min-h-9 cursor-pointer items-center gap-1.5 px-1 text-sm text-[#4c4c55]">
          <input
            type="checkbox"
            checked={block.hasHeader}
            onChange={(event) => onChange({ ...block, hasHeader: event.target.checked })}
            className="h-4 w-4 accent-[#2b2b31]"
          />
          첫 줄을 머리글로
        </label>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 편집기 본체                                                          */

export function BlockEditor({
  blocks,
  onChange,
  imageUrls,
  workspaceId,
  onImageUploaded,
  onFileUploaded,
  onBusyChange,
}: {
  blocks: TeachingBlock[];
  // 함수형 갱신만 받는다 — 이미지 업로드처럼 기다리는 동안 고친 내용을 덮어쓰지 않게
  onChange: (update: (prev: TeachingBlock[]) => TeachingBlock[]) => void;
  imageUrls: Record<string, string>;
  workspaceId: string | null;
  // 부모가 이번 편집에서 올린 파일(취소 시 정리)과 미리보기 주소를 기억한다
  onImageUploaded: (image: UploadedImage) => void;
  onFileUploaded: (file: UploadedFile) => void;
  // 올리는 중에는 부모가 [저장]을 막는다 (다 올라가기 전에 저장하면 파일이 빠진다)
  onBusyChange?: (busy: boolean) => void;
}) {
  const [addAt, setAddAt] = useState<number | "end" | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [uploading, setUploading] = useState(0);
  const [fileUploads, setFileUploads] = useState<FileUpload[]>([]);
  const [uploadError, setUploadError] = useState("");
  const [dragging, setDragging] = useState(false);

  // 입력칸은 data-field="{블록 id}:{칸}" 로 찾는다 (렌더 중에 ref를 만지지 않게)
  const container = useRef<HTMLDivElement | null>(null);
  const pendingFocus = useRef<{ id: string; field: Field; atStart?: boolean } | null>(null);
  const lastFocus = useRef<{ id: string; field: Field } | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const attachInput = useRef<HTMLInputElement | null>(null);
  const insertImagesAt = useRef<number>(0);
  const insertFilesAt = useRef<number>(0);
  const numbers = numberedIndexes(blocks);
  const busy = uploading > 0 || fileUploads.length > 0;

  useEffect(() => {
    onBusyChange?.(busy);
  }, [busy, onBusyChange]);

  // 새로 만든 블록으로 커서 옮기기 (state 대신 ref — 렌더 후 한 번만)
  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    const el = fieldElement(target.id, target.field);
    if (el) {
      el.focus();
      const position = target.atStart ? 0 : el.value.length;
      el.setSelectionRange(position, position);
    }
  }, [blocks]);

  function fieldElement(id: string, field: Field) {
    return container.current?.querySelector<HTMLTextAreaElement | HTMLInputElement>(
      `[data-field="${CSS.escape(`${id}:${field}`)}"]`,
    );
  }

  // 블록은 index가 아니라 id로 찾아 바꾼다 (그 사이 다른 블록이 추가·삭제돼도 안전)
  const setAt = (index: number, next: TeachingBlock) => {
    const id = blocks[index]?.id;
    onChange((prev) => prev.map((block) => (block.id === id ? next : block)));
  };

  // index 자리에 넣기 = "index-1번째 블록 바로 뒤" (그 블록이 사라졌으면 맨 끝)
  const insertAt = (index: number, inserted: TeachingBlock[], focus?: Field) => {
    const anchorId = index > 0 ? blocks[index - 1]?.id : null;
    if (focus && inserted[0]) {
      pendingFocus.current = { id: inserted[0].id, field: focus };
    }
    onChange((prev) => {
      const at = anchorId === null ? 0 : prev.findIndex((block) => block.id === anchorId) + 1 || prev.length;
      const next = [...prev];
      next.splice(at, 0, ...inserted);
      return next;
    });
  };

  const removeAt = (index: number, focusPrevious = false) => {
    const id = blocks[index]?.id;
    const previous = blocks[index - 1];
    if (focusPrevious && previous) {
      pendingFocus.current = { id: previous.id, field: previous.type === "toggle" ? "title" : "text" };
    }
    onChange((prev) => prev.filter((block) => block.id !== id));
  };

  const move = (index: number, delta: number) => {
    const id = blocks[index]?.id;
    onChange((prev) => {
      const from = prev.findIndex((block) => block.id === id);
      const target = from + delta;
      if (from < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[target]] = [next[target], next[from]];
      return next;
    });
  };

  const pickType = (index: number, type: TeachingBlockType) => {
    setAddAt(null);
    if (type === "image") {
      insertImagesAt.current = index;
      fileInput.current?.click();
      return;
    }
    if (type === "file") {
      insertFilesAt.current = index;
      attachInput.current?.click();
      return;
    }
    const block = emptyBlock(type);
    const focusField: Field | undefined =
      type === "divider" || type === "table" || type === "link" ? undefined : type === "toggle" ? "title" : "text";
    insertAt(index, [block], focusField);
  };

  const uploadFiles = async (files: File[], index: number) => {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    if (!workspaceId) {
      setUploadError("현재 학원을 찾지 못해 이미지를 올릴 수 없어요. 새로고침 후 다시 시도해주세요.");
      return;
    }
    setUploadError("");
    setUploading(images.length);
    const created: TeachingBlock[] = [];
    for (const file of images) {
      try {
        const uploaded = await uploadTeachingImage(file, workspaceId);
        onImageUploaded(uploaded);
        created.push({
          id: newBlockId(),
          type: "image",
          path: uploaded.path,
          caption: "",
          // 세로로 긴 폰 화면은 반쪽 너비(두 장씩 나란히)
          width: uploaded.height > uploaded.width * 1.15 ? "half" : "full",
        });
      } catch (error) {
        setUploadError(error instanceof Error ? error.message : "이미지를 올리지 못했어요.");
      }
      setUploading((count) => Math.max(0, count - 1));
    }
    if (created.length > 0) {
      insertAt(index, created);
    }
  };

  // 첨부 파일 올리기 — 하나씩 차례로 (진행률 표시), 다 끝나면 그 자리에 블록으로 넣는다
  const uploadAttachments = async (files: File[], index: number) => {
    if (files.length === 0) return;
    if (!workspaceId) {
      setUploadError("현재 학원을 찾지 못해 파일을 올릴 수 없어요. 새로고침 후 다시 시도해주세요.");
      return;
    }
    const problems = files.map(checkUploadableFile).filter((problem): problem is string => Boolean(problem));
    const accepted = files.filter((file) => !checkUploadableFile(file));
    setUploadError(problems.join("\n"));
    if (accepted.length === 0) return;

    const queue = accepted.map((file) => ({ file, key: newBlockId() }));
    setFileUploads((prev) => [...prev, ...queue.map(({ file, key }) => ({ key, name: file.name, ratio: 0 }))]);
    const created: TeachingBlock[] = [];
    const failures: string[] = [];
    for (const { file, key } of queue) {
      try {
        const uploaded = await uploadTeachingFile(file, workspaceId, (ratio) =>
          setFileUploads((prev) => prev.map((item) => (item.key === key ? { ...item, ratio } : item))),
        );
        onFileUploaded(uploaded);
        created.push({ id: newBlockId(), type: "file", path: uploaded.path, name: uploaded.name, size: uploaded.size });
      } catch (error) {
        failures.push(error instanceof Error ? error.message : `"${file.name}"을(를) 올리지 못했어요.`);
      }
      setFileUploads((prev) => prev.filter((item) => item.key !== key));
    }
    if (failures.length > 0) {
      setUploadError([...problems, ...failures].join("\n"));
    }
    if (created.length > 0) {
      insertAt(index, created);
    }
  };

  // 끌어놓기·붙여넣기: 사진은 이미지 블록, 나머지는 첨부 파일 블록
  const routeFiles = (files: File[], index: number) => {
    const images = files.filter((file) => /^image\/(?:png|jpe?g|gif|webp)$/.test(file.type));
    const others = files.filter((file) => !images.includes(file));
    if (images.length > 0) void uploadFiles(images, index);
    if (others.length > 0) void uploadAttachments(others, index);
  };

  // 선택한 글을 **…** / ==…== 로 감싸기 (마지막으로 커서가 있던 칸)
  const wrapSelection = (marker: "**" | "==") => {
    const focus = lastFocus.current;
    if (!focus) return;
    const el = fieldElement(focus.id, focus.field);
    const index = blocks.findIndex((block) => block.id === focus.id);
    if (!el || index < 0) return;
    const value = el.value;
    let start = el.selectionStart ?? 0;
    let end = el.selectionEnd ?? 0;
    // 더블클릭 선택에 딸려 온 앞뒤 공백은 표시 밖에 둔다 ("**단어 **" → "**단어** ")
    while (start < end && /\s/.test(value[start])) start += 1;
    while (end > start && /\s/.test(value[end - 1])) end -= 1;
    const selected = value.slice(start, end) || "강조할 글";
    const nextValue = `${value.slice(0, start)}${marker}${selected}${marker}${value.slice(end)}`;
    setAt(index, { ...blocks[index], [focus.field]: nextValue } as TeachingBlock);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + marker.length, start + marker.length + selected.length);
    });
  };

  const handleTextKeyDown = (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>, index: number) => {
    const block = blocks[index];
    if (isComposing(event)) return;

    if (event.key === "Enter" && !event.shiftKey) {
      if (LIST_TYPES.has(block.type) && "text" in block) {
        event.preventDefault();
        if (!block.text) {
          // 빈 항목에서 Enter = 목록 끝내기 (본문으로)
          setAt(index, convertBlock(block, "text"));
          pendingFocus.current = { id: block.id, field: "text" };
          return;
        }
        const next =
          block.type === "todo"
            ? ({ id: newBlockId(), type: "todo", text: "", checked: false } as TeachingBlock)
            : ({ id: newBlockId(), type: block.type, text: "" } as TeachingBlock);
        insertAt(index + 1, [next], "text");
        return;
      }
      if (block.type === "heading" || block.type === "link") {
        event.preventDefault();
        insertAt(index + 1, [emptyBlock("text")], "text");
        return;
      }
    }

    if (event.key === "Backspace") {
      const el = event.currentTarget;
      const empty = block.type === "toggle" ? !block.title && !block.text : "text" in block && !block.text;
      if (empty && el.selectionStart === 0 && el.selectionEnd === 0 && blocks.length > 1) {
        event.preventDefault();
        removeAt(index, true);
      }
    }
  };

  const textProps = (index: number, block: TeachingBlock, field: Field) => ({
    "data-field": `${block.id}:${field}`,
    onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => handleTextKeyDown(event, index),
  });

  const setText = (index: number, block: TeachingBlock, value: string) => {
    if (block.type === "text") {
      const shortcut = SHORTCUTS.find((item) => item.match.test(value));
      if (shortcut) {
        pendingFocus.current = { id: block.id, field: "text" };
        setAt(index, shortcut.make(block.id));
        return;
      }
    }
    setAt(index, { ...block, text: value } as TeachingBlock);
  };

  const renderBody = (block: TeachingBlock, index: number): ReactNode => {
    switch (block.type) {
      case "heading":
        return (
          <div>
            {/* 크기 버튼은 이 블록을 편집할 때만 (모든 제목에 늘 보이면 어수선하다) */}
            <div className="mb-1 hidden gap-1 group-focus-within:flex">
              {([1, 2, 3] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  aria-pressed={block.level === level}
                  onClick={() => setAt(index, { ...block, level })}
                  className={cn(
                    "h-7 rounded-md px-2 text-xs font-semibold transition",
                    block.level === level ? "bg-[#2b2b31] text-white" : "bg-[#f2f2f4] text-[#4c4c55] hover:bg-[#e8e8ee]",
                  )}
                >
                  {level === 1 ? "큰 제목" : level === 2 ? "중간 제목" : "작은 제목"}
                </button>
              ))}
            </div>
            <input
              data-field={`${block.id}:text`}
              value={block.text}
              onChange={(event) => setAt(index, { ...block, text: event.target.value })}
              onKeyDown={(event) => handleTextKeyDown(event, index)}
              maxLength={TM_SHORT_MAX}
              placeholder="제목"
              className={cn(
                "w-full bg-transparent font-semibold text-[#232327] outline-none placeholder:text-[#b4b4bc]",
                block.level === 1 ? "text-[1.45rem]" : block.level === 2 ? "text-[1.2rem]" : "text-[1.05rem]",
              )}
            />
          </div>
        );
      case "text":
        return (
          <AutoTextarea
            {...textProps(index, block, "text")}
            value={block.text}
            onValue={(value) => setText(index, block, value)}
            maxLength={TM_TEXT_MAX}
            placeholder="글을 입력하세요"
          />
        );
      case "bulleted":
      case "numbered":
        return (
          <div className="flex items-start gap-2.5">
            <span aria-hidden className="flex min-w-6 justify-center pt-[3px] text-[#6b6b74]">
              {block.type === "bulleted" ? (
                <span className="mt-[9px] h-1.5 w-1.5 rounded-full bg-[#6b6b74]" />
              ) : (
                <span className="font-semibold tabular-nums">{numbers.get(block.id) ?? 1}.</span>
              )}
            </span>
            <AutoTextarea
              {...textProps(index, block, "text")}
              value={block.text}
              onValue={(value) => setText(index, block, value)}
              maxLength={TM_TEXT_MAX}
              placeholder="목록 항목"
            />
          </div>
        );
      case "todo":
        return (
          <div className="flex items-start gap-2.5">
            <input
              type="checkbox"
              checked={block.checked}
              onChange={(event) => setAt(index, { ...block, checked: event.target.checked })}
              aria-label="완료 표시"
              className="mt-1.5 h-[18px] w-[18px] shrink-0 accent-[#2b2b31]"
            />
            <AutoTextarea
              {...textProps(index, block, "text")}
              value={block.text}
              onValue={(value) => setText(index, block, value)}
              maxLength={TM_TEXT_MAX}
              placeholder="할 일"
              className={cn(block.checked && "text-[#6b6b74] line-through")}
            />
          </div>
        );
      case "quote":
        return (
          <div className="border-l-[3px] border-[#33333b] pl-4">
            <AutoTextarea
              {...textProps(index, block, "text")}
              value={block.text}
              onValue={(value) => setText(index, block, value)}
              maxLength={TM_TEXT_MAX}
              placeholder="인용할 문장"
              className="text-[1.05rem]"
            />
          </div>
        );
      case "callout":
        return (
          <div className={cn("rounded-xl border px-3 py-2.5", calloutToneClass[block.tone])}>
            <div className="flex items-start gap-2">
              <input
                value={block.icon}
                onChange={(event) => setAt(index, { ...block, icon: event.target.value })}
                maxLength={16}
                aria-label="강조 박스 아이콘"
                className="h-9 w-11 shrink-0 rounded-lg border border-transparent bg-white/70 text-center text-xl outline-none focus:border-[#dcdce2]"
              />
              <AutoTextarea
                {...textProps(index, block, "text")}
                value={block.text}
                onValue={(value) => setText(index, block, value)}
                maxLength={TM_TEXT_MAX}
                placeholder="강조할 내용"
                className="pt-0.5"
              />
            </div>
            <div className="mt-2 hidden flex-wrap items-center gap-1.5 group-focus-within:flex" role="radiogroup" aria-label="강조 박스 색">
              {calloutTones.map((tone) => (
                <button
                  key={tone}
                  type="button"
                  role="radio"
                  aria-checked={block.tone === tone}
                  aria-label={calloutToneLabels[tone]}
                  title={calloutToneLabels[tone]}
                  onClick={() => setAt(index, { ...block, tone })}
                  className={cn(
                    "h-6 w-6 rounded-full border border-[#dcdce2]",
                    calloutToneDotClass[tone],
                    block.tone === tone && "ring-2 ring-[#9a9aa3] ring-offset-1",
                  )}
                />
              ))}
            </div>
          </div>
        );
      case "toggle":
        return (
          <div>
            <div className="flex items-center gap-1.5">
              <span aria-hidden className="text-[#6b6b74]">▸</span>
              <input
                data-field={`${block.id}:title`}
                value={block.title}
                onChange={(event) => setAt(index, { ...block, title: event.target.value })}
                onKeyDown={(event) => handleTextKeyDown(event, index)}
                maxLength={TM_SHORT_MAX}
                placeholder="토글 제목 (눌러서 펼쳐 볼 내용)"
                className="w-full bg-transparent font-medium text-[#232327] outline-none placeholder:text-[#b4b4bc]"
              />
            </div>
            <div className="mt-1 border-l border-[#e6e6ea] pl-4 ml-1.5">
              <AutoTextarea
                {...textProps(index, block, "text")}
                value={block.text}
                onValue={(value) => setAt(index, { ...block, text: value })}
                maxLength={TM_TEXT_MAX}
                placeholder="펼치면 보일 내용"
              />
            </div>
          </div>
        );
      case "divider":
        return (
          <div className="flex items-center gap-3 py-2 text-xs text-[#6b6b74]">
            <hr className="flex-1 border-[#dcdce2]" /> 구분선 <hr className="flex-1 border-[#dcdce2]" />
          </div>
        );
      case "table":
        return <TableEditor block={block} onChange={(next) => setAt(index, next)} />;
      case "image": {
        const url = imageUrls[block.path];
        return (
          <div>
            <div className="overflow-hidden rounded-xl border border-[#ececf0] bg-[#f7f7f9]">
              {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={block.caption} className="mx-auto block max-h-72 w-auto max-w-full" />
              ) : (
                <div className="px-4 py-8 text-center text-sm text-[#6b6b74]">이미지 미리보기를 불러오지 못했어요</div>
              )}
            </div>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
              <input
                value={block.caption}
                onChange={(event) => setAt(index, { ...block, caption: event.target.value })}
                maxLength={TM_SHORT_MAX}
                placeholder="설명 (선택)"
                aria-label="이미지 설명"
                className={cn(inputClass, "py-1.5 text-sm")}
              />
              <div className="flex shrink-0 gap-1" role="radiogroup" aria-label="이미지 너비">
                {(["full", "half"] as const).map((width) => (
                  <button
                    key={width}
                    type="button"
                    role="radio"
                    aria-checked={block.width === width}
                    onClick={() => setAt(index, { ...block, width })}
                    className={cn(
                      "h-9 rounded-lg px-3 text-sm transition",
                      block.width === width ? "bg-[#2b2b31] text-white" : "bg-[#f2f2f4] text-[#4c4c55] hover:bg-[#e8e8ee]",
                    )}
                  >
                    {width === "full" ? "넓게" : "반쪽 (나란히)"}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      }
      case "file": {
        const meta = fileKindMeta[fileKindOfPath(block.path)];
        return (
          <div className="flex items-center gap-3 rounded-xl border border-[#e6e6ea] bg-white px-3 py-2.5">
            <FileBadge path={block.path} />
            <div className="min-w-0 flex-1">
              <input
                value={block.name}
                onChange={(event) => setAt(index, { ...block, name: event.target.value })}
                maxLength={TM_FILE_NAME_MAX}
                placeholder="파일 이름"
                aria-label="파일 이름"
                className={cn(inputClass, "py-1.5 text-sm")}
              />
              <div className="mt-1 text-xs text-[#6b6b74]">
                {meta.label} · {formatFileSize(block.size)}
              </div>
            </div>
          </div>
        );
      }
      case "link":
        return (
          <div className="grid gap-2 sm:grid-cols-[1fr_1.4fr]">
            <input
              data-field={`${block.id}:text`}
              value={block.label}
              onChange={(event) => setAt(index, { ...block, label: event.target.value })}
              onKeyDown={(event) => handleTextKeyDown(event, index)}
              maxLength={TM_SHORT_MAX}
              placeholder="링크 이름 (예: GnB 홈페이지)"
              aria-label="링크 이름"
              className={cn(inputClass, "py-1.5")}
            />
            <input
              value={block.url}
              onChange={(event) => setAt(index, { ...block, url: event.target.value })}
              inputMode="url"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="https://"
              aria-label="링크 주소"
              className={cn(inputClass, "py-1.5 font-mono text-sm")}
            />
          </div>
        );
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    const files = [...event.clipboardData.files];
    if (files.length === 0) return;
    event.preventDefault();
    const focusedIndex = lastFocus.current ? blocks.findIndex((block) => block.id === lastFocus.current?.id) : -1;
    routeFiles(files, focusedIndex >= 0 ? focusedIndex + 1 : blocks.length);
  };

  const hasFiles = (event: DragEvent<HTMLDivElement>) => [...event.dataTransfer.types].includes("Files");

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    // 막지 않으면 브라우저가 파일을 열어 편집 화면을 떠난다
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setDragging(true);
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    const files = [...event.dataTransfer.files];
    if (files.length === 0) return;
    // 놓은 블록 바로 아래 (블록 밖이면 맨 끝)
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-block-id]");
    const targetIndex = target ? blocks.findIndex((block) => block.id === target.dataset.blockId) : -1;
    routeFiles(files, targetIndex >= 0 ? targetIndex + 1 : blocks.length);
  };

  return (
    <div
      ref={container}
      onPaste={onPaste}
      onDragOver={onDragOver}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      className={cn("rounded-xl transition", dragging && "bg-[#f4f6fb] outline-dashed outline-2 outline-offset-4 outline-[#9db3dc]")}
      // 마지막으로 커서가 있던 칸 (서식 버튼·붙여넣기 위치용)
      onFocusCapture={(event) => {
        const key = (event.target as HTMLElement).dataset?.field;
        if (key) {
          const [id, field] = key.split(":");
          lastFocus.current = { id, field: field as Field };
        }
      }}
    >
      {/* 서식 도구 — 선택한 글을 감싼다 (누를 때 입력칸 포커스·선택을 잃지 않게 mousedown 막음) */}
      <div className="sticky top-0 z-20 -mx-1 mb-3 flex flex-wrap items-center gap-1 rounded-xl border border-[#ececf0] bg-white/95 px-2 py-1.5 backdrop-blur-sm">
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => wrapSelection("**")}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-semibold text-[#33333b] transition hover:bg-[#f4f4f6]"
        >
          <Bold className="h-3.5 w-3.5" aria-hidden /> 굵게
        </button>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => wrapSelection("==")}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-medium text-[#c34139] transition hover:bg-[#f4f4f6]"
        >
          <Highlighter className="h-3.5 w-3.5" aria-hidden /> 강조
        </button>
        <button
          type="button"
          onClick={() => {
            insertImagesAt.current = blocks.length;
            fileInput.current?.click();
          }}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm text-[#33333b] transition hover:bg-[#f4f4f6]"
        >
          <ImagePlus className="h-3.5 w-3.5" aria-hidden /> 이미지
        </button>
        <button
          type="button"
          onClick={() => {
            insertFilesAt.current = blocks.length;
            attachInput.current?.click();
          }}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm text-[#33333b] transition hover:bg-[#f4f4f6]"
        >
          <Paperclip className="h-3.5 w-3.5" aria-hidden /> 파일
        </button>
        <span className="ml-auto hidden text-xs text-[#6b6b74] md:inline">
          <code>- </code> 목록 · <code>1. </code> 번호 · <code>[] </code> 체크 · <code># </code> 제목 · 스크린샷 붙여넣기 · 파일 끌어놓기
        </span>
      </div>

      <div className="space-y-1">
        {blocks.map((block, index) => (
          <div
            key={block.id}
            data-block-id={block.id}
            className="group relative flex items-start gap-1 rounded-xl border border-transparent px-1 py-1 transition focus-within:border-[#e6e6ea] focus-within:bg-[#fcfcfd] hover:border-[#f0f0f3]"
          >
            <div className="relative flex shrink-0 items-center pt-0.5 opacity-60 transition group-focus-within:opacity-100 group-hover:opacity-100">
              <button
                type="button"
                aria-label={`${index + 1}번째 블록 아래에 추가`}
                aria-expanded={addAt === index + 1}
                onClick={() => setAddAt(index + 1)}
                className={cn(iconButtonClass, "h-8 w-7")}
              >
                <Plus className="h-4 w-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label={`${index + 1}번째 블록 메뉴`}
                aria-expanded={menuFor === block.id}
                onClick={() => setMenuFor(block.id)}
                className={cn(iconButtonClass, "h-8 w-7")}
              >
                <MoreVertical className="h-4 w-4" aria-hidden />
              </button>

              {addAt === index + 1 ? (
                <AddMenu onPick={(type) => pickType(index + 1, type)} onClose={() => setAddAt(null)} />
              ) : null}

              {menuFor === block.id ? (
                <>
                  <div className="fixed inset-0 z-30" aria-hidden onClick={() => setMenuFor(null)} />
                  <div
                    role="menu"
                    aria-label="블록 메뉴"
                    className="absolute left-0 top-10 z-40 w-60 rounded-2xl border border-[#e6e6ea] bg-white p-2 shadow-lg"
                  >
                    {CONVERTIBLE.includes(block.type as TextKind) ? (
                      <>
                        <div className="px-1.5 pb-1 text-xs font-medium text-[#6b6b74]">종류 바꾸기</div>
                        <div className="mb-1.5 flex flex-wrap gap-1 border-b border-[#f0f0f3] pb-2">
                          {CONVERTIBLE.map((type) => (
                            <button
                              key={type}
                              type="button"
                              role="menuitemradio"
                              aria-checked={block.type === type}
                              onClick={() => {
                                setMenuFor(null);
                                setAt(index, convertBlock(block, type));
                              }}
                              className={cn(
                                "rounded-lg px-2 py-1 text-xs transition",
                                block.type === type
                                  ? "bg-[#2b2b31] text-white"
                                  : "bg-[#f2f2f4] text-[#4c4c55] hover:bg-[#e8e8ee]",
                              )}
                            >
                              {blockTypeMeta[type].label}
                            </button>
                          ))}
                        </div>
                      </>
                    ) : null}
                    {[
                      { label: "위로", icon: ArrowUp, disabled: index === 0, run: () => move(index, -1) },
                      { label: "아래로", icon: ArrowDown, disabled: index === blocks.length - 1, run: () => move(index, 1) },
                      {
                        label: "복제",
                        icon: Copy,
                        disabled: false,
                        run: () => insertAt(index + 1, [{ ...structuredClone(block), id: newBlockId() }]),
                      },
                      { label: "삭제", icon: Trash2, disabled: false, run: () => removeAt(index) },
                    ].map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        role="menuitem"
                        disabled={item.disabled}
                        onClick={() => {
                          setMenuFor(null);
                          item.run();
                        }}
                        className={cn(
                          "flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-[#33333b] transition hover:bg-[#f4f4f6] disabled:opacity-30",
                          item.label === "삭제" && "text-[#a2564d]",
                        )}
                      >
                        <item.icon className="h-4 w-4" aria-hidden /> {item.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
            </div>

            <div className="min-w-0 flex-1 py-0.5">{renderBody(block, index)}</div>
          </div>
        ))}
      </div>

      <div className="relative mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          aria-expanded={addAt === "end"}
          onClick={() => setAddAt("end")}
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-dashed border-[#dcdce2] px-3 text-sm font-medium text-[#4c4c55] transition hover:bg-[#f4f4f6]"
        >
          <Plus className="h-4 w-4" aria-hidden /> 블록 추가
        </button>
        {addAt === "end" ? (
          <AddMenu placement="above" onPick={(type) => pickType(blocks.length, type)} onClose={() => setAddAt(null)} />
        ) : null}
        {uploading > 0 ? <span className="text-sm text-[#6b6b74]">이미지 올리는 중… ({uploading}장 남음)</span> : null}
      </div>

      {fileUploads.length > 0 ? (
        <ul className="mt-3 space-y-2" aria-label="올리는 중인 파일">
          {fileUploads.map((item) => (
            <li key={item.key} className="rounded-xl border border-[#ececf0] bg-white px-3 py-2">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-[#33333b]">{item.name}</span>
                <span className="shrink-0 tabular-nums text-[#6b6b74]">
                  {item.ratio > 0 ? `${Math.round(item.ratio * 100)}%` : "기다리는 중"}
                </span>
              </div>
              <div
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#ececf0]"
                role="progressbar"
                aria-label={`${item.name} 올리는 중`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(item.ratio * 100)}
              >
                <div className="h-full rounded-full bg-[#4c6ea8] transition-[width]" style={{ width: `${item.ratio * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {uploadError ? <p className="mt-2 whitespace-pre-line text-sm text-[#a2564d]">{uploadError}</p> : null}
      <p className="mt-2 text-xs text-[#6b6b74]">
        📎 파일 첨부: {FILE_TYPES_HINT} · 한 파일 {formatFileSize(TM_FILE_MAX_BYTES)}까지
      </p>

      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void uploadFiles(files, insertImagesAt.current);
        }}
      />
      <input
        ref={attachInput}
        type="file"
        accept={TM_FILE_ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void uploadAttachments(files, insertFilesAt.current);
        }}
      />
    </div>
  );
}
