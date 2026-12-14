// 페이지 공유(보기 전용 링크 · PDF) 공용 상수 — 브라우저 캡처, API, 공개 라우트가 같은 값을 쓴다.

// 공개 기간 선택지(일). 기본 7일. DB check 제약도 31일 이하만 허용한다.
export const SHARE_EXPIRY_OPTIONS = [1, 7, 30] as const;
export type ShareExpiryDays = (typeof SHARE_EXPIRY_OPTIONS)[number];
export const DEFAULT_SHARE_EXPIRY_DAYS: ShareExpiryDays = 7;

// PDF 형식: A4 여러 장(인쇄용) / 긴 한 장(폰으로 스크롤해서 보기용)
export const PDF_FORMATS = ["a4", "long"] as const;
export type PdfFormat = (typeof PDF_FORMATS)[number];
export const PDF_FORMAT_LABELS: Record<PdfFormat, string> = {
  a4: "A4 여러 장",
  long: "긴 한 장",
};

export function isPdfFormat(value: unknown): value is PdfFormat {
  return value === "a4" || value === "long";
}

// 스냅샷 크기 상한 — Vercel 요청 본문 한도(4.5MB) 안에 JSON으로 들어가야 한다.
export const MAX_SNAPSHOT_HTML_BYTES = 3_000_000;
export const MAX_SNAPSHOT_CSS_BYTES = 1_000_000;
export const MAX_SHARE_TITLE_LENGTH = 100;
export const MAX_SHARE_CLASS_LENGTH = 1000;

// 캡처 폭(px) 허용 범위 — 너무 좁거나 넓은 값은 잘라서 저장한다.
export const MIN_CAPTURE_WIDTH = 320;
export const MAX_CAPTURE_WIDTH = 2400;

// 링크 토큰 = 24바이트 난수의 base64url (32자). 추측 불가능해야 한다.
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32}$/;

export function isShareToken(value: string): boolean {
  return SHARE_TOKEN_PATTERN.test(value);
}

// 공유 버튼을 숨기는 화면 — 계정 설정과 "작성/수정 중인 화면"은 공유 대상이 아니다
// (작성 중인 일지는 저장 후 상세 화면에서 공유한다).
const UNSHAREABLE_PATTERNS: readonly RegExp[] = [
  /^\/settings(?:\/|$)/,
  /^\/daily-logs\/new(?:\/|$)/,
  /^\/daily-logs\/[^/]+\/edit(?:\/|$)/,
  /^\/students\/transition(?:\/|$)/,
];

export function isShareablePath(pathname: string | null | undefined): boolean {
  if (!pathname) {
    return false;
  }
  return !UNSHAREABLE_PATTERNS.some((pattern) => pattern.test(pathname));
}

// 다운로드 파일 이름: "<제목>_<YYYY-MM-DD>[_긴한장].pdf" — 파일 시스템 금지 문자는 제거한다.
export function pdfFileName(title: string, ymd: string, format: PdfFormat): string {
  const safeTitle =
    title
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "강사일지";
  return `${safeTitle}_${ymd}${format === "long" ? "_긴한장" : ""}.pdf`;
}

// Content-Disposition 헤더 — 한글 파일 이름은 RFC 5987(filename*)로, ASCII 대체 이름도 함께 준다.
export function contentDisposition(kind: "inline" | "attachment", fileName: string): string {
  const asciiFallback = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return `${kind}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}
