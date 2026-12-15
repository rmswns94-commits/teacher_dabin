import { PDF_FONT_ORIGIN, PDF_FONT_STACK, pdfFontFaceCss } from "@/lib/share/pdf-fonts";
import { APP_TIMEZONE } from "@/lib/schedule";

// 정화된 스냅샷을 헤드리스 Chrome이 PDF로 찍을 완전한 HTML 문서로 조립한다 — 작은 기준 시각 줄, 한글/이모지 웹폰트.
// 스냅샷 HTML/CSS는 반드시 lib/share/sanitize.ts를 거친 값만 넣는다.
// (예전 보기 전용 화면 링크 /s/<token>은 없어졌고, 그 주소에는 buildShareRetiredDocument 안내만 나온다.)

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

export function formatShareDateTime(value: string | Date): string {
  return dateTimeFormatter.format(new Date(value));
}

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

function htmlOpenTag(record: ShareSnapshotRecord): string {
  const fontSize = record.fontSize ? ` data-font-size="${record.fontSize}"` : "";
  return `<html lang="ko" class="${escapeHtml(record.htmlClass)}"${fontSize}>`;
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

// 없어진 보기 전용 화면 링크(/s/...)를 연 사람에게 보여줄 안내 — 예전 링크는 전부 이 화면이 된다.
export function buildShareRetiredDocument(): string {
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
<h1>이 링크는 더 이상 볼 수 없어요</h1>
<p>화면 링크 공유가 종료됐어요.<br>필요하면 공유한 분께 새 링크나 PDF를 요청해 주세요.</p>
</div>
</body>
</html>`;
}
