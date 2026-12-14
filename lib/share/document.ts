import { PDF_FORMAT_LABELS, type PdfFormat } from "@/lib/share/constants";
import { PDF_FONT_ORIGIN, PDF_FONT_STACK, pdfFontFaceCss } from "@/lib/share/pdf-fonts";
import { APP_TIMEZONE } from "@/lib/schedule";

// 저장된 스냅샷(정화 완료)을 완전한 HTML 문서로 조립한다.
// - view: 공개 링크(/s/[token])로 보여줄 문서 — 상단에 "보기 전용" 안내 바와 PDF 받기 링크
// - pdf : 헤드리스 Chrome이 PDF로 찍을 문서 — 안내 바 대신 작은 기준 시각 줄, 한글/이모지 웹폰트
// 스냅샷 HTML/CSS는 반드시 lib/share/sanitize.ts를 거친 값만 넣는다.

export type ShareSnapshotRecord = {
  title: string;
  contentHtml: string;
  css: string;
  htmlClass: string;
  bodyClass: string;
  fontSize: "large" | "xlarge" | null;
  createdAt: string;
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const dateTimeFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: APP_TIMEZONE,
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: APP_TIMEZONE,
  month: "long",
  day: "numeric",
  weekday: "short",
});

export function formatShareDateTime(value: string | Date): string {
  return dateTimeFormatter.format(new Date(value));
}

export function formatShareDate(value: string | Date): string {
  return dateFormatter.format(new Date(value));
}

// 공개 링크 응답 헤더용 CSP. 스크립트·폼·외부 요청을 전부 막고, sandbox로 앱 세션과도 분리한다
// (allow-same-origin은 같은 출처의 웹폰트/이미지 로드용 — allow-scripts가 없으므로 안전하다).
export const SHARE_VIEW_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "sandbox allow-same-origin allow-downloads",
].join("; ");

// PDF 문서 안 CSP — 렌더러가 요청을 가로채 막기도 하지만, 스크립트 실행은 문서 차원에서도 끈다.
const PDF_DOCUMENT_CSP = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "img-src data:",
  `font-src ${PDF_FONT_ORIGIN} data:`,
  "script-src 'none'",
].join("; ");

// 스냅샷 공통 보정 — 각 페이지 <main>의 h-screen/overflow 스크롤 컨테이너를 풀어 전체 내용이
// 문서 흐름으로 나오게 하고, 입력칸·버튼은 눌러도 반응하지 않게 한다 (펼치기 <summary>만 동작).
const BASE_OVERRIDE_CSS = `
html,body{height:auto!important;min-height:0!important;overflow:visible!important;}
body{min-height:100vh!important;}
[data-share-root]{height:auto!important;max-height:none!important;min-height:0!important;overflow:visible!important;padding-bottom:1.5rem!important;}
[data-share-root] :is(button,input,select,textarea,label,[role="button"],[role="switch"],[role="tab"],[role="checkbox"],[role="radio"]){pointer-events:none!important;}
[data-share-root] summary{pointer-events:auto!important;cursor:pointer;}
[data-share-root] svg[data-share-fluid]{max-width:100%;height:auto;}
[data-share-root] [data-share-textarea]{white-space:pre-wrap;overflow-wrap:anywhere;}
`;

// PDF 전용 보정 — 배경색 그대로 인쇄, 웹폰트 고정, 내부 스크롤 영역은 펼쳐서 잘림 없이
const PDF_OVERRIDE_CSS = `
html{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important;}
:root{--app-font-sans:${PDF_FONT_STACK};--font-sans:${PDF_FONT_STACK};}
html,body,[data-share-root]{font-family:${PDF_FONT_STACK}!important;}
*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;}
[data-share-root] [data-share-scroll]{max-height:none!important;overflow-y:visible!important;}
[data-share-root] [data-share-scroll-x]{overflow-x:visible!important;}
body{background-image:none!important;}
.dbs-pdf-caption{margin:0 auto;padding:14px 20px 0;font-size:12px;line-height:1.5;color:#8a8a93;}
`;

const VIEW_CHROME_CSS = `
.dbs-bar{position:sticky;top:0;z-index:50;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:10px 16px;background:rgba(255,255,255,.96);border-bottom:1px solid #e6e6ea;font-size:14px;line-height:1.4;color:#33333b;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}
.dbs-badge{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;background:#f0edfa;color:#5b4b9a;font-weight:600;font-size:12.5px;white-space:nowrap;}
.dbs-title{font-weight:600;color:#232327;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(52vw,520px);}
.dbs-meta{color:#8a8a93;font-size:12.5px;white-space:nowrap;}
.dbs-actions{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;}
.dbs-btn{display:inline-flex;align-items:center;height:34px;padding:0 12px;border-radius:10px;border:1px solid #dcdce2;background:#fff;color:#33333b;font-size:13px;font-weight:500;text-decoration:none;white-space:nowrap;}
.dbs-btn:hover{background:#f4f4f6;}
.dbs-foot{padding:18px 16px 28px;text-align:center;color:#9a9aa3;font-size:12.5px;line-height:1.6;}
@media print{.dbs-bar,.dbs-foot{display:none!important;}}
`;

function htmlOpenTag(record: ShareSnapshotRecord): string {
  const fontSize = record.fontSize ? ` data-font-size="${record.fontSize}"` : "";
  return `<html lang="ko" class="${escapeHtml(record.htmlClass)}"${fontSize}>`;
}

export function buildShareViewDocument(
  record: ShareSnapshotRecord,
  // expiresAt null = 만료 없음
  options: { token: string; expiresAt: string | null },
): string {
  const title = escapeHtml(record.title);
  const availability = options.expiresAt
    ? `${escapeHtml(formatShareDate(options.expiresAt))}까지 볼 수 있어요.`
    : "공유한 사람이 링크를 해제하기 전까지 볼 수 있어요.";
  const pdfLink = (format: PdfFormat) =>
    `<a class="dbs-btn" href="/s/${options.token}/pdf?format=${format}" rel="nofollow">PDF · ${PDF_FORMAT_LABELS[format]}</a>`;

  return `<!DOCTYPE html>
${htmlOpenTag(record)}
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${title} · 강사 일지 (보기 전용)</title>
<style>${record.css}</style>
<style>${BASE_OVERRIDE_CSS}${VIEW_CHROME_CSS}</style>
</head>
<body class="${escapeHtml(record.bodyClass)}">
<div class="dbs-bar" role="banner">
<span class="dbs-badge">👀 보기 전용</span>
<span class="dbs-title">${title}</span>
<span class="dbs-meta">${escapeHtml(formatShareDateTime(record.createdAt))} 기준</span>
<span class="dbs-actions">${pdfLink("a4")}${pdfLink("long")}</span>
</div>
${record.contentHtml}
<div class="dbs-foot">강사 일지에서 공유한 화면이에요. 내용은 수정할 수 없어요.<br>${availability}</div>
</body>
</html>`;
}

export function buildSharePdfDocument(record: ShareSnapshotRecord): string {
  const title = escapeHtml(record.title);
  return `<!DOCTYPE html>
${htmlOpenTag(record)}
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${PDF_DOCUMENT_CSP}">
<title>${title}</title>
<style>${pdfFontFaceCss()}</style>
<style>${record.css}</style>
<style>${BASE_OVERRIDE_CSS}${PDF_OVERRIDE_CSS}</style>
</head>
<body class="${escapeHtml(record.bodyClass)}">
<div class="dbs-pdf-caption">강사 일지 · ${title} · ${escapeHtml(formatShareDateTime(record.createdAt))} 기준</div>
${record.contentHtml}
</body>
</html>`;
}

// 만료/해제/없는 링크 — 이유를 구분하지 않는다 (토큰 존재 여부를 알려주지 않기 위해)
export function buildShareUnavailableDocument(): string {
  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>볼 수 없는 링크 · 강사 일지</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic","Segoe UI",sans-serif;color:#33333b;}
.box{max-width:360px;margin:24px;padding:28px 24px;border-radius:20px;background:#fff;border:1px solid #e6e6ea;text-align:center;box-shadow:0 8px 30px rgba(40,40,60,.06);}
.icon{font-size:34px;}
h1{font-size:18px;margin:10px 0 6px;}
p{margin:0;font-size:14px;line-height:1.6;color:#6b6b74;}
</style>
</head>
<body>
<div class="box">
<div class="icon">🔒</div>
<h1>볼 수 없는 링크예요</h1>
<p>공유 기간이 끝났거나 공유한 분이 링크를 해제했어요.<br>필요하면 새 링크를 요청해 주세요.</p>
</div>
</body>
</html>`;
}
