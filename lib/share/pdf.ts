import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type { Browser, Page } from "puppeteer-core";

import type { PdfFormat } from "@/lib/share/constants";
import { PDF_FONT_FILES, PDF_FONT_ORIGIN } from "@/lib/share/pdf-fonts";

// 스냅샷 문서(lib/share/document.ts의 buildSharePdfDocument) → PDF.
// 화면과 같은 Chrome 엔진으로 찍으므로 레이아웃이 그대로이고, 글자는 선택·검색 가능한 벡터다.
//
// 안전: 문서 안 요청은 전부 가로채서 차단하고, 우리 폰트(PDF_FONT_ORIGIN)와 data: 만 허용한다
// (스냅샷에 외부/내부망 주소가 섞여 있어도 서버가 대신 요청하지 않는다 — SSRF 방지).
//
// 실행 환경: Vercel(서버리스 Linux)은 @sparticuz/chromium, 로컬 개발은 설치된 Chrome/Edge.

// A4 = 210 × 297mm. 여백(상 10 · 하 14 · 좌우 10mm)을 뺀 인쇄 영역을 CSS px(96dpi)로 환산.
const MM_TO_PX = 96 / 25.4;
const A4_MARGIN_MM = { top: 10, bottom: 14, left: 10, right: 10 };
const A4_PRINTABLE_WIDTH_PX = (210 - A4_MARGIN_MM.left - A4_MARGIN_MM.right) * MM_TO_PX; // ≈ 718px
const A4_PRINTABLE_HEIGHT_PX = (297 - A4_MARGIN_MM.top - A4_MARGIN_MM.bottom) * MM_TO_PX; // ≈ 1035px

// A4 레이아웃 폭: 휴대폰에서 캡처했어도 종이에는 태블릿 폭 레이아웃(760px)으로,
// 넓은 데스크톱은 1024px로 맞춰 글자가 너무 작아지지 않게 한다 (lg 브레이크포인트 유지).
const A4_MIN_LAYOUT_WIDTH = 760;
const A4_MAX_LAYOUT_WIDTH = 1024;
// 화면에서 가로 스크롤하던 영역(넓은 출석부 표 등)은 종이에서 스크롤할 수 없으므로 그 영역만
// 자기 칸 폭에 맞게 줄인다 (이 배율 아래로는 줄이지 않는다 — 글자가 읽을 수 없게 작아짐).
const MIN_SCROLL_AREA_ZOOM = 0.4;
// 그래도 넘치는 내용은 이 폭까지 페이지 레이아웃을 넓혀서 잘리지 않게 한 뒤 전체를 축소한다.
const MAX_OVERFLOW_LAYOUT_WIDTH = 2000;

// 긴 한 장: 캡처한 화면 폭 그대로. PDF 한 쪽의 최대 높이(200인치 = 19,200px)를 넘으면 축소하고,
// 축소 하한(0.5배)을 넘어서도 길면 그 높이 단위로 이어지는 쪽이 생긴다.
const LONG_MIN_LAYOUT_WIDTH = 360;
const LONG_MAX_LAYOUT_WIDTH = 1280;
const LONG_MAX_PAGE_HEIGHT_PX = 19_000;
const LONG_MIN_SCALE = 0.5;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

// ── 브라우저 실행 (따뜻한 인스턴스에서는 재사용) ───────────────────────────────

const LOCAL_CHROME_CANDIDATES = [
  process.env.PDF_CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((candidate): candidate is string => Boolean(candidate));

const isServerless = () => Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

let browserPromise: Promise<Browser> | null = null;

async function launchBrowser(): Promise<Browser> {
  const puppeteer = (await import("puppeteer-core")).default;

  if (isServerless()) {
    const chromium = (await import("@sparticuz/chromium")).default;
    chromium.setGraphicsMode = false;
    return puppeteer.launch({
      args: await puppeteer.defaultArgs({ args: chromium.args, headless: "shell" }),
      executablePath: await chromium.executablePath(),
      headless: "shell",
    });
  }

  const executablePath = LOCAL_CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
  if (!executablePath) {
    throw new Error("PDF_BROWSER_NOT_FOUND");
  }
  return puppeteer.launch({
    executablePath,
    headless: true,
    args: ["--no-first-run", "--no-default-browser-check", "--disable-extensions"],
  });
}

async function getBrowser(): Promise<Browser> {
  if (browserPromise) {
    const browser = await browserPromise.catch(() => null);
    if (browser?.connected) {
      return browser;
    }
  }
  browserPromise = launchBrowser();
  browserPromise.catch(() => {
    browserPromise = null;
  });
  return browserPromise;
}

// ── 폰트 (assets/pdf-fonts — next.config의 outputFileTracingIncludes로 함수 번들에 포함) ──

const fontCache = new Map<string, Buffer>();

async function loadFont(file: string): Promise<Buffer | null> {
  if (!PDF_FONT_FILES.includes(file)) {
    return null;
  }
  const cached = fontCache.get(file);
  if (cached) {
    return cached;
  }
  const buffer = await readFile(path.join(process.cwd(), "assets", "pdf-fonts", file));
  fontCache.set(file, buffer);
  return buffer;
}

async function guardRequests(page: Page): Promise<void> {
  await page.setRequestInterception(true);
  page.on("request", (request) => {
    const url = request.url();
    if (url.startsWith("data:") || url === "about:blank") {
      void request.continue();
      return;
    }
    if (url.startsWith(`${PDF_FONT_ORIGIN}/`)) {
      const file = decodeURIComponent(url.slice(PDF_FONT_ORIGIN.length + 1));
      loadFont(file)
        .then((body) =>
          body
            ? request.respond({
                status: 200,
                contentType: "font/woff2",
                // 웹폰트는 CORS 모드로 요청된다 — 문서(about:blank)와 출처가 달라 이 헤더가 없으면
                // Chrome이 폰트를 버리고 시스템 폰트로 대체한다 (서버에는 한글 폰트가 없어 □로 깨짐)
                headers: { "Access-Control-Allow-Origin": "*" },
                body,
              })
            : request.abort("blockedbyclient"),
        )
        .catch(() => request.abort("failed"));
      return;
    }
    void request.abort("blockedbyclient");
  });
}

// ── 레이아웃 측정/보정 ─────────────────────────────────────────────────────────

async function contentSize(page: Page): Promise<{ width: number; height: number }> {
  return page.evaluate(() => {
    const root = document.documentElement;
    return {
      width: Math.ceil(Math.max(root.scrollWidth, document.body.scrollWidth)),
      height: Math.ceil(Math.max(root.scrollHeight, document.body.scrollHeight)),
    };
  });
}

// 가로 스크롤 영역([data-share-scroll-x], PDF에서는 overflow-x: visible로 펼쳐짐)을 칸 폭에 맞춘다.
// 너비가 auto인 블록에 zoom을 주면 바깥 폭은 그대로, 안쪽 내용만 그 배율로 그려진다.
// 바깥 영역부터 처리해야 안쪽 영역을 잴 때 바깥 배율이 이미 반영된다 (querySelectorAll은 문서 순서).
async function fitWideScrollAreas(page: Page): Promise<void> {
  await page.evaluate((minZoom: number) => {
    const areas = Array.from(document.querySelectorAll<HTMLElement>("[data-share-root] [data-share-scroll-x]"));
    for (const area of areas) {
      const available = area.clientWidth;
      const needed = area.scrollWidth;
      if (available > 0 && needed > available + 1) {
        area.style.setProperty("zoom", String(Math.max(minZoom, available / needed)));
      }
    }
  }, MIN_SCROLL_AREA_ZOOM);
}

// 가로로 넘치는 내용(넓은 표 등)이 있으면 레이아웃 폭을 넓혀 잘리지 않게 한다.
async function fitOverflowWidth(page: Page, width: number): Promise<number> {
  const size = await contentSize(page);
  if (size.width <= width + 2) {
    return width;
  }
  const widened = Math.min(size.width, MAX_OVERFLOW_LAYOUT_WIDTH);
  await page.setViewport({ width: widened, height: 1200, deviceScaleFactor: 1 });
  return widened;
}

// A4: 한 쪽보다 작은 카드·표 행·그래프는 페이지 경계에서 반으로 잘리지 않게 묶는다.
// 실제 PDF 레이아웃 폭에서 높이를 재야 정확하므로 렌더러 안에서 표시한다.
async function markKeepTogether(page: Page, pageHeightPx: number): Promise<void> {
  await page.evaluate((limit: number) => {
    const root = document.querySelector("[data-share-root]");
    if (!root) {
      return;
    }
    const transparent = (color: string) => color === "transparent" || /rgba\([^)]*,\s*0\)$/.test(color);
    for (const element of Array.from(root.querySelectorAll<HTMLElement | SVGElement>("*"))) {
      const rect = element.getBoundingClientRect();
      if (rect.height < 16 || rect.height > limit) {
        continue;
      }
      const style = getComputedStyle(element);
      if (style.display === "inline" || style.display === "contents" || style.display === "none") {
        continue;
      }
      const tag = element.tagName.toLowerCase();
      const radius = parseFloat(style.borderTopLeftRadius) || 0;
      const bordered =
        (parseFloat(style.borderTopWidth) || 0) > 0 || (parseFloat(style.borderLeftWidth) || 0) > 0;
      const filled = !transparent(style.backgroundColor) || style.backgroundImage !== "none";
      const cardLike = radius >= 4 && (bordered || filled);
      const atomic =
        tag === "tr" || tag === "li" || tag === "figure" || tag === "img" || tag === "pre" || tag === "blockquote" ||
        (tag === "svg" && !element.parentElement?.closest("svg"));
      if (cardLike || atomic) {
        element.style.setProperty("break-inside", "avoid");
      }
      if (/^h[1-6]$/.test(tag)) {
        element.style.setProperty("break-after", "avoid");
      }
    }
  }, pageHeightPx);
}

async function waitForFonts(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

// ── 공개 함수 ─────────────────────────────────────────────────────────────────

export async function renderSnapshotPdf(
  documentHtml: string,
  options: { format: PdfFormat; captureWidth: number },
): Promise<Uint8Array> {
  const browser = await getBrowser();
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    await guardRequests(page);
    await page.emulateMediaType("screen");

    const baseWidth =
      options.format === "a4"
        ? clamp(Math.round(options.captureWidth), A4_MIN_LAYOUT_WIDTH, A4_MAX_LAYOUT_WIDTH)
        : clamp(Math.round(options.captureWidth), LONG_MIN_LAYOUT_WIDTH, LONG_MAX_LAYOUT_WIDTH);
    await page.setViewport({ width: baseWidth, height: 1200, deviceScaleFactor: 1 });
    await page.setContent(documentHtml, { waitUntil: "load" });
    await waitForFonts(page);

    await fitWideScrollAreas(page);
    const layoutWidth = await fitOverflowWidth(page, baseWidth);

    if (options.format === "a4") {
      const scale = clamp(A4_PRINTABLE_WIDTH_PX / layoutWidth, 0.3, 1.2);
      await markKeepTogether(page, (A4_PRINTABLE_HEIGHT_PX / scale) * 0.92);
      return await page.pdf({
        format: "A4",
        printBackground: true,
        scale,
        margin: {
          top: `${A4_MARGIN_MM.top}mm`,
          bottom: `${A4_MARGIN_MM.bottom}mm`,
          left: `${A4_MARGIN_MM.left}mm`,
          right: `${A4_MARGIN_MM.right}mm`,
        },
        displayHeaderFooter: true,
        headerTemplate: "<span></span>",
        // 머리말/꼬리말은 웹폰트를 못 쓰므로 숫자만 (한글은 서버 폰트가 없어 깨진다)
        footerTemplate:
          '<div style="width:100%;font-size:8px;color:#9a9aa3;text-align:center;font-family:sans-serif;"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
      });
    }

    // 긴 한 장: 페이지 크기를 내용 높이에 맞춘다
    const { height } = await contentSize(page);
    const fullHeight = height + 24;
    const scale = clamp(LONG_MAX_PAGE_HEIGHT_PX / fullHeight, LONG_MIN_SCALE, 1);
    const pageWidthPx = Math.ceil(layoutWidth * scale);
    const pageHeightPx = Math.min(Math.ceil(fullHeight * scale), LONG_MAX_PAGE_HEIGHT_PX);
    return await page.pdf({
      width: `${pageWidthPx}px`,
      height: `${pageHeightPx}px`,
      printBackground: true,
      scale,
      margin: { top: "0", bottom: "0", left: "0", right: "0" },
    });
  } finally {
    await context.close().catch(() => {});
  }
}
