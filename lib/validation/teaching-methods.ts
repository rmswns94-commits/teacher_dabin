import { z } from "zod";

import {
  TM_FILE_EXTENSIONS,
  TM_FILE_MAX_BYTES,
  fileKindMeta,
  fileKindOfPath,
} from "@/lib/teaching-methods/file-types";

// 수업 방식(강사 기록 > 수업 방식) — 노션처럼 "구역 > 페이지 > 블록"으로 적는 매뉴얼.
// 화면(편집기)과 서버 action이 같은 스키마를 쓴다 (supabase/migrations/20261216000002_create_teaching_methods.sql).
// 입력 중에는 값을 다듬지 않는다 (한글 조합이 끊기지 않게) — trim·빈 블록 정리는 저장할 때 여기서 한다.

export const TM_SECTION_TITLE_MAX = 40;
export const TM_PAGE_TITLE_MAX = 80;
export const TM_TEXT_MAX = 4000;
export const TM_SHORT_MAX = 200;
export const TM_BLOCKS_MAX = 400;
export const TM_TABLE_MAX_COLS = 10;
export const TM_TABLE_MAX_ROWS = 100;
export const TM_CELL_MAX = 500;

// 이미지 bucket (migration과 같은 이름). 경로 = {학원 id}/{파일 id}.{확장자}
export const TEACHING_METHOD_IMAGE_BUCKET = "teaching-method-images";
export const TM_IMAGE_PATH_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:webp|png|jpe?g|gif)$/;

// 첨부 파일 bucket (migration 20261220000001과 같은 이름). 경로 = {학원 id}/{파일 id}.{확장자}
export const TEACHING_METHOD_FILE_BUCKET = "teaching-method-files";
export const TM_FILE_PATH_RE = new RegExp(
  `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(?:${TM_FILE_EXTENSIONS.join("|")})$`,
);
export const TM_FILE_NAME_MAX = 200;

export const calloutTones = ["gray", "yellow", "blue", "green", "pink", "purple"] as const;
export type CalloutTone = (typeof calloutTones)[number];

export const imageWidths = ["full", "half"] as const;
export type ImageWidth = (typeof imageWidths)[number];

const text = (max: number) => z.string().trim().max(max, `${max}자 이내로 입력해주세요.`);
// 여러 줄 본문은 앞뒤 빈 줄만 정리하고 줄 안의 들여쓰기·띄어쓰기는 그대로 둔다
// (노션에서 옮긴 "I went   /   to Incheon Airport" 같은 정렬용 공백 보존)
const body = (max: number) =>
  z
    .string()
    .max(max, `${max}자 이내로 입력해주세요.`)
    .transform((value) => value.replace(/^\s*\n/, "").replace(/\s+$/, ""));

const blockId = z.string().min(1).max(40);

export const headingBlockSchema = z.object({
  id: blockId,
  type: z.literal("heading"),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  text: text(TM_SHORT_MAX),
});

export const textBlockSchema = z.object({ id: blockId, type: z.literal("text"), text: body(TM_TEXT_MAX) });
export const bulletedBlockSchema = z.object({ id: blockId, type: z.literal("bulleted"), text: body(TM_TEXT_MAX) });
export const numberedBlockSchema = z.object({ id: blockId, type: z.literal("numbered"), text: body(TM_TEXT_MAX) });
export const todoBlockSchema = z.object({
  id: blockId,
  type: z.literal("todo"),
  text: body(TM_TEXT_MAX),
  checked: z.boolean().default(false),
});
export const quoteBlockSchema = z.object({ id: blockId, type: z.literal("quote"), text: body(TM_TEXT_MAX) });

export const calloutBlockSchema = z.object({
  id: blockId,
  type: z.literal("callout"),
  icon: text(16).default("💡"),
  tone: z.enum(calloutTones).default("gray"),
  text: body(TM_TEXT_MAX),
});

export const toggleBlockSchema = z.object({
  id: blockId,
  type: z.literal("toggle"),
  title: text(TM_SHORT_MAX),
  text: body(TM_TEXT_MAX),
});

export const dividerBlockSchema = z.object({ id: blockId, type: z.literal("divider") });

// 표(시트): rows[0]이 머리글(hasHeader일 때). 모든 행의 칸 수는 저장할 때 맞춘다.
export const tableBlockSchema = z.object({
  id: blockId,
  type: z.literal("table"),
  hasHeader: z.boolean().default(true),
  rows: z
    .array(z.array(text(TM_CELL_MAX)).min(1).max(TM_TABLE_MAX_COLS, `표는 ${TM_TABLE_MAX_COLS}칸까지예요.`))
    .min(1)
    .max(TM_TABLE_MAX_ROWS, `표는 ${TM_TABLE_MAX_ROWS}줄까지예요.`),
});

export const imageBlockSchema = z.object({
  id: blockId,
  type: z.literal("image"),
  path: z.string().regex(TM_IMAGE_PATH_RE, "이미지를 다시 올려주세요."),
  caption: text(TM_SHORT_MAX).default(""),
  width: z.enum(imageWidths).default("full"),
});

// 첨부 파일: 파일은 Storage에, 원래 이름·크기는 블록에. 이름은 화면에서 고칠 수 있다 (다운로드 이름).
export const fileBlockSchema = z.object({
  id: blockId,
  type: z.literal("file"),
  path: z.string().regex(TM_FILE_PATH_RE, "파일을 다시 올려주세요."),
  name: text(TM_FILE_NAME_MAX).default(""),
  size: z.number().int().min(0).max(TM_FILE_MAX_BYTES),
});

export const linkBlockSchema = z.object({
  id: blockId,
  type: z.literal("link"),
  label: text(TM_SHORT_MAX).default(""),
  url: text(2000),
});

export const teachingBlockSchema = z.discriminatedUnion("type", [
  headingBlockSchema,
  textBlockSchema,
  bulletedBlockSchema,
  numberedBlockSchema,
  todoBlockSchema,
  quoteBlockSchema,
  calloutBlockSchema,
  toggleBlockSchema,
  dividerBlockSchema,
  tableBlockSchema,
  imageBlockSchema,
  fileBlockSchema,
  linkBlockSchema,
]);

export type TeachingBlock = z.infer<typeof teachingBlockSchema>;
export type TeachingBlockType = TeachingBlock["type"];
export type BlockOf<T extends TeachingBlockType> = Extract<TeachingBlock, { type: T }>;

// 링크 주소: 스킴이 없으면 https://를 붙이고, http(s)가 아니면 저장하지 않는다 (javascript: 등 차단)
export function normalizeLinkUrl(raw: string) {
  const value = raw.trim();
  if (!value) {
    return "";
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function isEmptyBlock(block: TeachingBlock) {
  switch (block.type) {
    case "divider":
    case "image":
    case "file":
      return false;
    case "toggle":
      return !block.title && !block.text;
    case "table":
      return block.rows.every((row) => row.every((cell) => !cell));
    case "link":
      return !block.url && !block.label;
    default:
      return !block.text;
  }
}

// 저장용 블록 배열: 빈 블록은 버리고, 표는 칸 수를 맞추고, 링크 주소를 정리한다.
export const teachingBlocksSchema = z
  .array(teachingBlockSchema)
  .max(TM_BLOCKS_MAX, `블록은 ${TM_BLOCKS_MAX}개까지 넣을 수 있어요.`)
  .transform((blocks, ctx) => {
    const result: TeachingBlock[] = [];
    const seen = new Set<string>();

    for (const block of blocks) {
      if (isEmptyBlock(block)) {
        continue;
      }
      // 블록 id는 화면의 key — 겹치면 뒤의 것에 새 id를 준다
      const id = seen.has(block.id) ? `${block.id}-${result.length}` : block.id;
      seen.add(id);

      if (block.type === "table") {
        const cols = Math.max(...block.rows.map((row) => row.length));
        result.push({
          ...block,
          id,
          rows: block.rows.map((row) => [...row, ...Array(cols - row.length).fill("")]),
        });
        continue;
      }

      if (block.type === "file") {
        // 이름을 다 지웠으면 파일 종류로 ("한글 파일")
        result.push({ ...block, id, name: block.name || `${fileKindMeta[fileKindOfPath(block.path)].label} 파일` });
        continue;
      }

      if (block.type === "link") {
        const url = normalizeLinkUrl(block.url);
        if (url === null) {
          ctx.addIssue({ code: "custom", message: "링크 주소는 http:// 또는 https://로 시작해야 해요." });
          return z.NEVER;
        }
        if (!url) {
          ctx.addIssue({ code: "custom", message: `링크 "${block.label}"의 주소를 입력해주세요.` });
          return z.NEVER;
        }
        result.push({ ...block, id, url });
        continue;
      }

      result.push({ ...block, id });
    }

    return result;
  });

export const sectionInputSchema = z.object({
  title: text(TM_SECTION_TITLE_MAX).min(1, "구역 이름을 입력해주세요."),
  icon: text(16).min(1).default("📘"),
});

export const pageInputSchema = z.object({
  title: text(TM_PAGE_TITLE_MAX).min(1, "페이지 제목을 입력해주세요."),
  icon: text(16).min(1).default("📄"),
  blocks: teachingBlocksSchema,
});

export type SectionInput = z.infer<typeof sectionInputSchema>;
export type PageInput = z.infer<typeof pageInputSchema>;

/* ------------------------------------------------------------------ */
/* 화면용 메타 · 도우미                                                  */

export const blockTypeMeta: Record<
  TeachingBlockType,
  { label: string; hint: string; emoji: string }
> = {
  text: { label: "본문", hint: "그냥 글", emoji: "✏️" },
  heading: { label: "제목", hint: "큰·중간·작은 제목", emoji: "🔠" },
  bulleted: { label: "글머리 목록", hint: "• 항목", emoji: "•" },
  numbered: { label: "번호 목록", hint: "1. 2. 3.", emoji: "🔢" },
  todo: { label: "체크리스트", hint: "☐ 할 일", emoji: "☑️" },
  callout: { label: "강조 박스", hint: "💡 핵심 문장", emoji: "💡" },
  quote: { label: "인용", hint: "│ 따옴표 문장", emoji: "❝" },
  toggle: { label: "토글", hint: "▸ 눌러서 펼치기", emoji: "▸" },
  table: { label: "표(시트)", hint: "칸과 줄", emoji: "📊" },
  image: { label: "이미지", hint: "사진·스크린샷", emoji: "🖼️" },
  file: { label: "파일", hint: "한글·워드·엑셀·PDF", emoji: "📎" },
  link: { label: "링크", hint: "사이트 바로가기", emoji: "🔗" },
  divider: { label: "구분선", hint: "──", emoji: "➖" },
};

// 추가 메뉴 순서
export const blockTypeOrder: TeachingBlockType[] = [
  "text",
  "heading",
  "bulleted",
  "numbered",
  "todo",
  "callout",
  "toggle",
  "quote",
  "table",
  "image",
  "file",
  "link",
  "divider",
];

export const calloutToneLabels: Record<CalloutTone, string> = {
  gray: "회색",
  yellow: "노랑",
  blue: "파랑",
  green: "초록",
  pink: "분홍",
  purple: "보라",
};

export function newBlockId() {
  return Math.random().toString(36).slice(2, 10);
}

// 파일을 올린 뒤에 만들어지는 블록(이미지·첨부 파일)은 여기서 만들지 않는다
export type UploadBlockType = "image" | "file";
export type EmptyBlockType = Exclude<TeachingBlockType, UploadBlockType>;

export function emptyBlock(type: EmptyBlockType, id = newBlockId()): TeachingBlock {
  switch (type) {
    case "heading":
      return { id, type, level: 2, text: "" };
    case "todo":
      return { id, type, text: "", checked: false };
    case "callout":
      return { id, type, icon: "💡", tone: "gray", text: "" };
    case "toggle":
      return { id, type, title: "", text: "" };
    case "divider":
      return { id, type };
    case "table":
      return {
        id,
        type,
        hasHeader: true,
        rows: [
          ["항목", "내용", "메모"],
          ["", "", ""],
          ["", "", ""],
        ],
      };
    case "link":
      return { id, type, label: "", url: "" };
    default:
      return { id, type, text: "" };
  }
}

// 블록 종류 바꾸기 — 글이 있는 블록끼리는 내용을 옮긴다
export function convertBlock(block: TeachingBlock, type: EmptyBlockType): TeachingBlock {
  const next = emptyBlock(type, block.id);
  const carried = blockPlainText(block);
  // 토글은 첫 줄을 제목, 나머지를 펼친 내용으로 (토글도 text 칸이 있어 먼저 본다)
  if (next.type === "toggle") {
    return { ...next, title: carried.split("\n")[0] ?? "", text: carried.split("\n").slice(1).join("\n") };
  }
  if ("text" in next) {
    return { ...next, text: carried } as TeachingBlock;
  }
  if (next.type === "link") {
    return { ...next, label: carried.split("\n")[0] ?? "" };
  }
  return next;
}

// 인라인 표시 기호(**굵게**, ==강조==)를 뺀 글
export function stripInlineMarks(value: string) {
  return value.replace(/\*\*(.+?)\*\*/g, "$1").replace(/==(.+?)==/g, "$1");
}

export function blockPlainText(block: TeachingBlock) {
  switch (block.type) {
    case "toggle":
      return [block.title, block.text].filter(Boolean).join("\n");
    case "table":
      return block.rows.map((row) => row.join(" ")).join("\n");
    case "image":
      return block.caption;
    case "file":
      return block.name;
    case "link":
      return block.label || block.url;
    case "divider":
      return "";
    default:
      return block.text;
  }
}

// 목록 카드용 미리보기: 제목을 뺀 첫 글 몇 줄
export function pagePreview(blocks: TeachingBlock[], max = 90) {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === "heading" || block.type === "image" || block.type === "divider") {
      continue;
    }
    const value = stripInlineMarks(blockPlainText(block)).replace(/\s+/g, " ").trim();
    if (value) {
      parts.push(value);
    }
    if (parts.join(" · ").length >= max) {
      break;
    }
  }
  const joined = parts.join(" · ");
  return joined.length > max ? `${joined.slice(0, max - 1)}…` : joined;
}

export function blockImagePaths(blocks: TeachingBlock[]) {
  return blocks.flatMap((block) => (block.type === "image" ? [block.path] : []));
}

export function blockFilePaths(blocks: TeachingBlock[]) {
  return blocks.flatMap((block) => (block.type === "file" ? [block.path] : []));
}

// DB에서 읽은 jsonb를 화면이 믿고 쓸 수 있게 — 모양이 안 맞는 블록은 조용히 뺀다
export function parseStoredBlocks(value: unknown): TeachingBlock[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((item) => {
    const parsed = teachingBlockSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/* ------------------------------------------------------------------ */
/* 새 페이지 템플릿                                                     */

export const pageTemplateKeys = ["blank", "method", "guide", "checklist", "sheet"] as const;
export type PageTemplateKey = (typeof pageTemplateKeys)[number];

export const pageTemplates: Record<
  PageTemplateKey,
  { label: string; description: string; icon: string; blocks: () => TeachingBlock[] }
> = {
  blank: {
    label: "빈 페이지",
    description: "아무것도 없는 페이지에서 시작해요",
    icon: "📄",
    blocks: () => [emptyBlock("text")],
  },
  method: {
    label: "수업 방식",
    description: "핵심 · 교육 순서 · 수업 진행 순서",
    icon: "🎓",
    blocks: () => [
      { id: newBlockId(), type: "callout", icon: "💡", tone: "yellow", text: "이 수업의 핵심: " },
      { id: newBlockId(), type: "heading", level: 1, text: "교육 순서" },
      { id: newBlockId(), type: "heading", level: 3, text: "1단계" },
      { id: newBlockId(), type: "numbered", text: "" },
      { id: newBlockId(), type: "numbered", text: "" },
      { id: newBlockId(), type: "heading", level: 1, text: "수업 진행 순서" },
      { id: newBlockId(), type: "numbered", text: "" },
      { id: newBlockId(), type: "numbered", text: "" },
      { id: newBlockId(), type: "numbered", text: "" },
    ],
  },
  guide: {
    label: "단계별 가이드",
    description: "설치법·사용법처럼 순서대로 따라 하기",
    icon: "📋",
    blocks: () => [
      { id: newBlockId(), type: "callout", icon: "📌", tone: "blue", text: "이 가이드가 필요한 때: " },
      { id: newBlockId(), type: "heading", level: 2, text: "순서" },
      { id: newBlockId(), type: "numbered", text: "" },
      { id: newBlockId(), type: "numbered", text: "" },
      { id: newBlockId(), type: "numbered", text: "" },
    ],
  },
  checklist: {
    label: "체크리스트",
    description: "빠뜨리면 안 되는 일들",
    icon: "✅",
    blocks: () => [
      { id: newBlockId(), type: "todo", text: "", checked: false },
      { id: newBlockId(), type: "todo", text: "", checked: false },
      { id: newBlockId(), type: "todo", text: "", checked: false },
    ],
  },
  sheet: {
    label: "표(시트)",
    description: "칸과 줄로 정리하는 시트",
    icon: "📊",
    blocks: () => [
      {
        id: newBlockId(),
        type: "table",
        hasHeader: true,
        rows: [
          ["항목", "내용", "메모"],
          ["", "", ""],
          ["", "", ""],
          ["", "", ""],
        ],
      },
    ],
  },
};
