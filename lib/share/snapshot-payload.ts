import { z } from "zod";

import {
  MAX_CAPTURE_WIDTH,
  MAX_SHARE_CLASS_LENGTH,
  MAX_SHARE_TITLE_LENGTH,
  MAX_SNAPSHOT_CSS_BYTES,
  MAX_SNAPSHOT_HTML_BYTES,
  MIN_CAPTURE_WIDTH,
  PDF_FORMATS,
  SHARE_EXPIRY_OPTIONS,
  type ShareExpiryDays,
} from "@/lib/share/constants";
import type { ShareSnapshotRecord } from "@/lib/share/document";
import {
  sanitizeClassList,
  sanitizeShareTitle,
  sanitizeSnapshotHtml,
  sanitizeStylesheet,
} from "@/lib/share/sanitize";

// 브라우저가 보낸 스냅샷(lib/share/capture.ts의 PageSnapshot) 검증 + 정화.
// API 두 곳(링크 만들기 / PDF 만들기)이 같은 규칙을 쓴다.

const snapshotSchema = z.object({
  title: z.string().max(1000),
  sourcePath: z.string().min(1).max(500).startsWith("/"),
  // 문자 수 상한은 느슨하게(바이트 상한은 정화 후 다시 확인)
  html: z.string().min(1).max(MAX_SNAPSHOT_HTML_BYTES),
  css: z.string().max(MAX_SNAPSHOT_CSS_BYTES),
  width: z.number().finite(),
  htmlClass: z.string().max(10_000),
  bodyClass: z.string().max(10_000),
  fontSize: z.enum(["large", "xlarge"]).nullable(),
});

// expiresInDays: null(또는 생략) = 만료 없음
export const createLinkRequestSchema = snapshotSchema.extend({
  expiresInDays: z
    .number()
    .refine((days): days is Exclude<ShareExpiryDays, null> =>
      (SHARE_EXPIRY_OPTIONS as readonly (number | null)[]).includes(days),
    )
    .nullable()
    .default(null),
});

export const pdfRequestSchema = snapshotSchema.extend({
  format: z.enum(PDF_FORMATS),
});

export type SnapshotInput = z.infer<typeof snapshotSchema>;

export type PreparedSnapshot = Omit<ShareSnapshotRecord, "createdAt"> & {
  sourcePath: string;
  captureWidth: number;
};

const byteLength = (value: string) => new TextEncoder().encode(value).length;

export type PrepareResult =
  | { ok: true; snapshot: PreparedSnapshot }
  | { ok: false; reason: "too-large" | "empty" };

export function prepareSnapshot(input: SnapshotInput): PrepareResult {
  const contentHtml = sanitizeSnapshotHtml(input.html);
  const css = sanitizeStylesheet(input.css);

  if (!contentHtml.trim()) {
    return { ok: false, reason: "empty" };
  }
  if (byteLength(contentHtml) > MAX_SNAPSHOT_HTML_BYTES || byteLength(css) > MAX_SNAPSHOT_CSS_BYTES) {
    return { ok: false, reason: "too-large" };
  }

  return {
    ok: true,
    snapshot: {
      title: sanitizeShareTitle(input.title, MAX_SHARE_TITLE_LENGTH) || "강사 일지",
      sourcePath: input.sourcePath.replace(/[^\w\-./~%]/g, "").slice(0, 500) || "/",
      contentHtml,
      css,
      captureWidth: Math.round(Math.min(MAX_CAPTURE_WIDTH, Math.max(MIN_CAPTURE_WIDTH, input.width))),
      htmlClass: sanitizeClassList(input.htmlClass, MAX_SHARE_CLASS_LENGTH),
      bodyClass: sanitizeClassList(input.bodyClass, MAX_SHARE_CLASS_LENGTH),
      fontSize: input.fontSize,
    },
  };
}
