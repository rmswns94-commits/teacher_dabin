/* eslint-disable @typescript-eslint/no-require-imports -- Optional standalone browser harness, no application dependencies added. */
// 페이지 공유 브라우저 검증 — 실제 공유 버튼·다이얼로그(esbuild 번들)와 실제 캡처(lib/share/capture) →
// 서버 정화(snapshot-payload) → 보기 문서(공개 라우트와 같은 CSP 헤더) → PDF(lib/share/pdf, 로컬 Chrome).
// Supabase/Next 라우팅 대신 같은 lib 함수로 /api/share, /api/share/pdf, /s/<token>, /s/<token>/pdf 를 흉내 낸다.
//
// 준비: `next build` (CSS: .next/static/chunks/*.css), esbuild 런타임
//   SHARE_TEST_RUNTIME (기본 <tmp>/teacher-dabin-share-browser/node_modules — `npm i esbuild`),
//   로컬 Chrome/Edge (PDF_CHROME_PATH로 지정 가능). 결과물(PDF·스크린샷)은 <tmp>/teacher-dabin-page-share.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const vm = require("node:vm");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
process.chdir(root); // PDF 렌더러가 assets/pdf-fonts를 cwd 기준으로 읽는다
const runtime = process.env.SHARE_TEST_RUNTIME || path.join(os.tmpdir(), "teacher-dabin-share-browser/node_modules");
const { build } = require(path.join(runtime, "esbuild"));
const puppeteer = require("puppeteer-core");
const artifacts = path.join(os.tmpdir(), "teacher-dabin-page-share");

// ── 서버 쪽 TS 모듈 로더 (scripts/test-page-share.cjs와 같은 방식) ─────────────
const cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (!fs.existsSync(file)) file += fs.existsSync(`${file}.ts`) ? ".ts" : ".tsx";
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} };
  cache.set(file, loaded);
  const req = (id) => (id.startsWith("@/") ? load(id.slice(2)) : id.startsWith(".") ? load(path.resolve(path.dirname(file), id)) : require(id));
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(req, loaded, loaded.exports);
  return loaded.exports;
}
const payload = load("lib/share/snapshot-payload");
const shareDoc = load("lib/share/document");
const { renderSnapshotPdf } = load("lib/share/pdf");

// ── 공유할 "페이지" — 실제 앱에서 쓰는 Tailwind class + 까다로운 요소들 ─────────
const cards = Array.from({ length: 36 }, (_, i) => {
  const n = i + 1;
  const lines = Array.from({ length: 2 + (n % 4) }, (_, j) => `<li>단어 시험 ${n}-${j + 1}: 92점 · 숙제 완료 ✅</li>`).join("");
  return `<article class="rounded-2xl border border-[#e6e6ea] bg-white p-4 shadow-sm">
    <h3 class="text-base font-semibold text-[#232327]">카드 ${n} 시작 · 학생 ${n} 🐰</h3>
    <ul class="mt-2 space-y-1 text-sm text-[#4c4c55]">${lines}</ul>
    <p class="mt-2 text-sm text-[#8a8a93]">카드 ${n} 끝</p>
  </article>`;
}).join("\n");
const scrollItems = Array.from({ length: 30 }, (_, i) => `<div class="border-b border-[#ececf0] py-2 text-sm">스크롤 항목 ${i + 1}</div>`).join("");
const wideCells = Array.from({ length: 31 }, (_, i) => `<td class="border border-[#ececf0] px-2 py-1 text-center">${i % 5 === 0 ? "결" : "출"}</td>`).join("");
const chartPoints = Array.from({ length: 10 }, (_, i) => `${40 + i * 90},${200 - ((i * 37) % 150)}`).join(" ");

const content = `<main class="h-screen overflow-y-auto px-5 py-6 md:px-8">
<div class="mx-auto w-full max-w-5xl">
  <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <div class="flex min-w-0 items-center gap-2">
      <button type="button" aria-label="뒤로 가기" class="flex h-10 w-10 items-center justify-center rounded-xl"><svg width="20" height="20" viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6" stroke="currentColor" fill="none"/></svg></button>
      <div class="min-w-0"><h1 class="page-title text-[#232327]">학생 성장 기록 📈</h1><p class="secondary-text mt-1 text-[#6b6b74]">3월 ~ 12월 · 중2 영어 &lt;b&gt;태그 아님&lt;/b&gt;</p></div>
    </div>
    <button type="button" class="rounded-xl bg-[#2b2b31] px-4 py-2 text-white">학생 추가</button>
  </div>

  <section class="grid gap-4 md:grid-cols-3">
    <div class="rounded-2xl border border-[#e6e6ea] bg-white p-4"><div class="text-sm text-[#6b6b74]">이번 달 출석</div><div class="text-2xl font-semibold">96%</div></div>
    <div class="rounded-2xl border border-[#e6e6ea] bg-white p-4"><div class="text-sm text-[#6b6b74]">숙제 완료</div><div class="text-2xl font-semibold">18 / 20 📚</div></div>
    <div class="rounded-2xl border border-[#e6e6ea] bg-white p-4"><div class="text-sm text-[#6b6b74]">단어왕</div><div class="text-2xl font-semibold">🏆 김민지</div></div>
  </section>
  <section class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4">
    <p class="text-sm">이모지 줄: 👩‍🏫 선생님 🇰🇷 1️⃣ ❤️ ✔ © ★ ✅ 끝</p>
  </section>

  <section class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4">
    <h2 class="card-title">입력 상태</h2>
    <label class="mt-2 block text-sm">점수 <input id="score" class="rounded-xl border px-3 py-2" placeholder="점수"></label>
    <label class="mt-2 flex items-center gap-2 text-sm"><input id="agree" type="checkbox"> 학부모 안내 완료</label>
    <select id="month" class="mt-2 rounded-xl border px-3 py-2"><option value="3">3월</option><option value="11">11월</option></select>
    <textarea id="memo" class="mt-2 w-full rounded-xl border px-3 py-2" rows="2"></textarea>
    <button type="button" role="switch" aria-checked="true" class="mt-2 rounded-full border px-3 py-1 text-sm">시험 대비 ON</button>
    <button type="button" aria-label="기록 삭제" class="ml-2"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M3 6h18"/></svg></button>
    <a href="/students/1" class="ml-2 text-sm underline">김민지 학생 보기</a>
    <a href="/students/1/edit" class="ml-2 text-sm">수정</a>
  </section>

  <section class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4">
    <h2 class="card-title">학원 비밀 정보</h2>
    <span data-share-secret class="font-mono text-sm">realpassword123</span>
    <input id="secret-input" data-share-secret value="pw-attr-secret" class="ml-2 rounded-xl border px-3 py-2">
    <input id="password-field" type="password" value="pw-password-field" class="ml-2 rounded-xl border px-3 py-2">
    <div data-share-exclude>data-share-exclude 대상</div>
  </section>

  <section class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4">
    <h2 class="card-title">성장 그래프</h2>
    <svg width="900" height="240" class="block"><polyline points="${chartPoints}" fill="none" stroke="#6d5aa8" stroke-width="3"/><text x="40" y="230" font-size="14">3월</text></svg>
    <img id="icon" src="/icons/apple-touch-icon.png" width="48" height="48" alt="아이콘">
    <canvas id="cv" width="120" height="60"></canvas>
    <img src="/missing.png" onerror="window.__liveOnerror = true" alt="깨진 이미지">
  </section>

  <section class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4">
    <h2 class="card-title">스크롤 목록</h2>
    <div id="scroller" style="max-height:160px;overflow-y:auto">${scrollItems}</div>
  </section>

  <section class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4">
    <h2 class="card-title">출석부 (가로로 넓은 표)</h2>
    <div class="overflow-x-auto"><table style="width:1500px;border-collapse:collapse" class="text-sm"><tr>${wideCells}</tr></table></div>
  </section>

  <details id="closed-details" class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4"><summary>닫힌 상세 펼치기</summary><p>닫혀 있던 내용</p></details>
  <details id="open-details" class="mt-4 rounded-2xl border border-[#e6e6ea] bg-white p-4"><summary>열어 둔 상세</summary><p>열어 둔 내용 보임</p></details>

  <section class="mt-4 grid gap-4 md:grid-cols-2">${cards}</section>
  <div style="position:fixed;bottom:0;left:0;right:0" class="bg-white p-2">하단 저장 바</div>
</div>
</main>`;

const entry = `
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { PageShareButton } from "@/components/page-share-button";
function Shell() {
  return (
    <div className="flex min-h-screen text-[#2d2928]">
      <aside className="hidden h-screen w-[260px] shrink-0 border-r border-[#e6e6ea] bg-white lg:block"><PageShareButton variant="sidebar" /></aside>
      <div className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 border-b border-[#e6e6ea] bg-white px-4 lg:hidden"><span className="card-title">강사 일지</span><PageShareButton variant="topbar" /></div>
      <div className="app-main flex-1 overflow-hidden max-lg:pt-14" dangerouslySetInnerHTML={{ __html: window.__content }} />
    </div>
  );
}
window.__pathname = new URLSearchParams(location.search).get("path") || "/growth-notes/abc";
flushSync(() => createRoot(document.getElementById("root")).render(<Shell />));
window.__mounted = true;
`;

const stubs = {
  "next/navigation": "export const usePathname = () => window.__pathname;",
  // 앱 둘러보기 링크 서버 액션 — 브라우저 번들에서는 호출 기록만 남기고 토큰을 돌려준다
  "@/app/settings/live-share-actions": `export async function createLiveShareAction(input) {
    window.__liveCalls = window.__liveCalls || [];
    window.__liveCalls.push(input);
    return { token: "LiveTokenLiveTokenLiveTokenLive0", expiresAt: null };
  }`,
};

async function main() {
  fs.rmSync(artifacts, { recursive: true, force: true });
  fs.mkdirSync(path.join(artifacts, "downloads"), { recursive: true });

  const bundled = await build({
    stdin: { contents: entry, resolveDir: root, loader: "jsx" },
    absWorkingDir: root, bundle: true, write: false, platform: "browser", jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{ name: "test-boundaries", setup(api) {
      api.onResolve({ filter: /.*/ }, (args) => {
        if (stubs[args.path]) return { path: args.path, namespace: "stub" };
        if (args.path.startsWith("@/")) {
          const base = path.join(root, args.path.slice(2));
          return { path: fs.existsSync(`${base}.ts`) ? `${base}.ts` : `${base}.tsx` };
        }
        return undefined;
      });
      api.onLoad({ filter: /.*/, namespace: "stub" }, (args) => ({ contents: stubs[args.path], loader: "js", resolveDir: root }));
    } }],
  });

  const cssDir = path.join(root, ".next/static/chunks");
  const css = fs.readdirSync(cssDir).filter((p) => p.endsWith(".css")).map((p) => fs.readFileSync(path.join(cssDir, p), "utf8")).join("\n");
  const html = `<!doctype html><html lang="ko" class="h-full antialiased"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style></head>
<body class="min-h-full text-base text-[#2d2928]"><div id="root"></div><script>window.__content=${JSON.stringify(content)};</script><script src="/app.js"></script></body></html>`;

  // 흉내 서버: 링크 저장소 + 마지막 PDF
  const links = new Map();
  const pdfs = [];
  let failLinks = false;
  const readBody = (req) => new Promise((resolve) => { const chunks = []; req.on("data", (c) => chunks.push(c)); req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8"))); });
  const json = (res, status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    try {
      if (url.pathname === "/") { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); res.end(html); return; }
      if (url.pathname === "/app.js") { res.writeHead(200, { "Content-Type": "text/javascript" }); res.end(bundled.outputFiles[0].text); return; }
      if (url.pathname === "/icons/apple-touch-icon.png") { res.writeHead(200, { "Content-Type": "image/png" }); res.end(fs.readFileSync(path.join(root, "public/icons/apple-touch-icon.png"))); return; }
      if (url.pathname === "/api/share" && req.method === "POST") {
        if (failLinks) { json(res, 503, { error: "보기 전용 링크에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요." }); return; }
        const parsed = payload.createLinkRequestSchema.safeParse(JSON.parse(await readBody(req)));
        if (!parsed.success) { json(res, 400, { error: "bad" }); return; }
        const prepared = payload.prepareSnapshot(parsed.data);
        if (!prepared.ok) { json(res, 413, { error: prepared.reason }); return; }
        const token = crypto.randomBytes(24).toString("base64url");
        const createdAt = new Date().toISOString();
        const days = parsed.data.expiresInDays;
        const expiresAt = days === null ? null : new Date(Date.now() + days * 86400000).toISOString();
        links.set(token, { ...prepared.snapshot, createdAt, expiresAt, expiresInDays: parsed.data.expiresInDays, rawBytes: JSON.stringify(parsed.data).length });
        json(res, 200, { token, expiresAt, title: prepared.snapshot.title });
        return;
      }
      if (url.pathname === "/api/share/pdf" && req.method === "POST") {
        const parsed = payload.pdfRequestSchema.safeParse(JSON.parse(await readBody(req)));
        if (!parsed.success) { json(res, 400, { error: "bad" }); return; }
        const prepared = payload.prepareSnapshot(parsed.data);
        const pdf = await renderSnapshotPdf(shareDoc.buildSharePdfDocument({ ...prepared.snapshot, createdAt: new Date().toISOString() }), { format: parsed.data.format, captureWidth: prepared.snapshot.captureWidth });
        pdfs.push({ format: parsed.data.format, bytes: pdf.length });
        fs.writeFileSync(path.join(artifacts, `dialog-${parsed.data.format}.pdf`), pdf);
        res.writeHead(200, { "Content-Type": "application/pdf" }); res.end(Buffer.from(pdf));
        return;
      }
      const viewMatch = url.pathname.match(/^\/s\/([A-Za-z0-9_-]{32})(\/pdf)?$/);
      if (viewMatch) {
        const record = links.get(viewMatch[1]);
        const headers = { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": shareDoc.SHARE_VIEW_CSP, "X-Robots-Tag": "noindex, nofollow, noarchive", "Referrer-Policy": "no-referrer", "Cache-Control": "private, no-store" };
        if (!record) { res.writeHead(404, headers); res.end(shareDoc.buildShareUnavailableDocument()); return; }
        if (viewMatch[2]) {
          const format = url.searchParams.get("format") === "long" ? "long" : "a4";
          const pdf = await renderSnapshotPdf(shareDoc.buildSharePdfDocument(record), { format, captureWidth: record.captureWidth });
          fs.writeFileSync(path.join(artifacts, `link-${format}.pdf`), pdf);
          res.writeHead(200, { "Content-Type": "application/pdf", "Content-Disposition": "attachment; filename=\"x.pdf\"" }); res.end(Buffer.from(pdf));
          return;
        }
        let documentHtml = shareDoc.buildShareViewDocument(record, { token: viewMatch[1], expiresAt: record.expiresAt });
        if (url.searchParams.has("inject")) {
          // 정화를 우회해 스크립트가 섞였다고 가정 — CSP만으로 막히는지
          documentHtml = documentHtml.replace("</body>", '<script>document.title="XSS";window.__xss=1</script><img src="/x" onerror="document.title=\'XSS2\'"><form action="https://evil.example/"><button id="evil-submit">전송</button></form></body>');
        }
        res.writeHead(200, headers); res.end(documentHtml);
        return;
      }
      res.writeHead(404); res.end("not found");
    } catch (error) {
      console.error("server error", error);
      res.writeHead(500); res.end(String(error));
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;

  const chromePath = [process.env.PDF_CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium"].find((p) => p && fs.existsSync(p));
  const browser = await puppeteer.launch({ executablePath: chromePath, headless: true });
  let checks = 0;
  const pass = (name) => { checks += 1; console.log(`PASS ${name}`); };
  const errors = [];

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("dialog", (dialog) => dialog.accept());
    await page.goto(base);
    await page.waitForFunction(() => window.__mounted === true);

    // 실제 사용자처럼 값을 바꿔 둔다 (cloneNode는 이 값을 복사하지 않는다 — 캡처가 고정해야 함)
    await page.type("#score", "92");
    await page.click("#agree");
    await page.select("#month", "11");
    await page.type("#memo", "첫 줄\n둘째 줄 — 숙제 확인\n셋째 줄");
    await page.type("#secret-input", "-typed");
    await page.click("#open-details summary");
    await page.evaluate(() => {
      const ctx = document.getElementById("cv").getContext("2d");
      ctx.fillStyle = "#6d5aa8";
      ctx.fillRect(0, 0, 120, 60);
      document.getElementById("scroller").scrollTop = 80;
    });
    await page.waitForFunction(() => document.getElementById("icon").complete);

    // ── 공유 다이얼로그 ─────────────────────────────────────────
    await page.click("::-p-aria([name='이 페이지 공유'][role='button'])");
    const dialog = await page.waitForSelector("[role=dialog][aria-label='이 페이지 공유']");
    assert.ok((await dialog.evaluate((el) => el.textContent)).includes("학생 성장 기록 📈"));
    const checked = (label) => page.$eval(`::-p-aria([name='${label}'][role='radio'])`, (el) => el.getAttribute("aria-checked"));
    assert.equal(await checked("계속"), "true");
    assert.equal(await checked("7일"), "false");
    assert.equal(await checked("A4 여러 장"), "true");
    // 다이얼로그는 body 포털 — 본문 <main> 밖
    assert.equal(await page.evaluate(() => Boolean(document.querySelector(".app-main [role=dialog]"))), false);
    pass("lg 사이드바 [이 페이지 공유] → 다이얼로그(페이지 제목, 기본 계속(만료 없음)·A4, body 포털)");

    // ── 앱 둘러보기 링크 (메뉴 잠금) ─────────────────────────────
    const liveSection = await page.waitForSelector("section[aria-label='앱 둘러보기 링크']");
    assert.ok((await liveSection.evaluate((el) => el.textContent)).includes("보여줄 메뉴 14/14"));
    await page.click("::-p-text(메뉴 잠그기)");
    const lockButtons = await page.$$("[role=group][aria-label='보여줄 메뉴'] button");
    assert.equal(lockButtons.length, 14);
    await page.click("::-p-aria([name='학원 정보 (보여줌)'])");
    await page.click("::-p-aria([name='수업 회고 (보여줌)'])");
    assert.equal(await page.$eval("::-p-aria([name='학원 정보 (잠금)'])", (el) => el.getAttribute("aria-pressed")), "false");
    assert.ok((await liveSection.evaluate((el) => el.textContent)).includes("2개 잠금"));
    await page.click("::-p-text(둘러보기 링크 만들기)");
    const liveInput = await page.waitForSelector("input[aria-label='앱 둘러보기 링크 주소']");
    assert.equal(await liveInput.evaluate((el) => el.value), `${base}/v/LiveTokenLiveTokenLiveTokenLive0`);
    const liveCalls = await page.evaluate(() => window.__liveCalls);
    assert.equal(liveCalls.length, 1);
    assert.deepEqual(liveCalls[0].lockedMenus, ["reflections", "academy"]);
    assert.equal(liveCalls[0].expiresInDays, null);
    assert.equal(liveCalls[0].title, "학생 성장 기록 📈");
    assert.equal(typeof liveCalls[0].startPath, "string");
    pass("앱 둘러보기 링크: 메뉴 14개 잠금 선택(학원 정보·수업 회고) → /v/<토큰>, 기본 계속");

    await page.click("::-p-text(링크 만들기)");
    const linkInput = await page.waitForSelector("input[aria-label='공유 링크']");
    const linkUrl = await linkInput.evaluate((el) => el.value);
    const token = linkUrl.split("/s/")[1];
    assert.ok(linkUrl.startsWith(`${base}/s/`) && /^[A-Za-z0-9_-]{32}$/.test(token), linkUrl);
    const record = links.get(token);
    assert.equal(record.expiresInDays, null);
    assert.equal(record.expiresAt, null);
    assert.ok((await dialog.evaluate((el) => el.textContent)).includes("만료 없이 계속 열려요"));
    pass("기본(계속) → [링크 만들기] → /s/<32자 토큰> 만료 없는 링크와 안내");

    const snap = record.contentHtml;
    fs.writeFileSync(path.join(artifacts, "snapshot.html"), snap);
    for (const secret of ["realpassword123", "pw-attr-secret", "pw-password-field", "-typed"]) {
      assert.ok(!snap.includes(secret), `비밀 값 노출: ${secret}`);
    }
    assert.ok(snap.includes("●●●●●●"));
    pass("비밀 값(보기 상태 비밀번호·value 속성·입력 중 값·password 입력칸)은 스냅샷에 없음");

    assert.ok(!snap.includes("학생 추가") && !snap.includes("기록 삭제") && !snap.includes("뒤로 가기") && !/>수정</.test(snap));
    assert.ok(snap.includes("김민지 학생 보기") && !/<a[\s>]/.test(snap) && !snap.includes("href=\"/students"));
    assert.ok(snap.includes('role="switch"') && snap.includes("시험 대비 ON"));
    pass("동작 버튼(추가·삭제·뒤로·수정 링크) 제거, 일반 링크는 이동 없는 글자, 상태 토글은 유지");

    assert.ok(/id="score"[^>]*value="92"|value="92"[^>]*id="score"/.test(snap), "입력값 고정");
    assert.ok(/id="agree"[^>]*checked|checked[^>]*id="agree"/.test(snap), "체크 고정");
    assert.ok(/<option value="11" selected/.test(snap) && !/<option value="3" selected/.test(snap), "선택 고정");
    assert.ok(/data-share-textarea[^>]*>첫 줄\n둘째 줄 — 숙제 확인\n셋째 줄</.test(snap) && !snap.includes("<textarea"), "textarea → 내용 div");
    pass("입력값·체크·선택·여러 줄 메모를 공유 시점 값으로 고정");

    assert.ok(!snap.includes("하단 저장 바") && !snap.includes("data-share-exclude 대상"));
    assert.ok(snap.includes("data-share-scroll") && snap.includes("스크롤 항목 30"));
    assert.ok(/<svg[^>]*data-share-fluid/.test(snap) && snap.includes('viewBox="0 0 900 240"'));
    assert.equal((snap.match(/src="data:image\/png;base64,/g) || []).length, 2, "아이콘 + canvas");
    assert.ok(!snap.includes("깨진 이미지") && !/onerror|<script|<form|<canvas/i.test(snap));
    assert.ok(/id="open-details"[^>]*open|open[^>]*id="open-details"/.test(snap) && !/id="closed-details"[^>]*\sopen/.test(snap));
    assert.ok(snap.includes("&lt;b&gt;태그 아님&lt;/b&gt;"));
    pass("고정 바·제외 영역 제거, 스크롤 영역 표시, 차트 viewBox, 이미지·canvas → data URL, 펼침 상태 유지");

    const original = await page.evaluate(() => ({
      textarea: document.querySelector("#memo")?.value,
      link: document.querySelector("a[href='/students/1']")?.textContent,
      secret: document.querySelector("span[data-share-secret]")?.textContent,
      addButton: [...document.querySelectorAll(".app-main button")].some((b) => b.textContent.includes("학생 추가")),
      fixedBar: document.body.textContent.includes("하단 저장 바"),
    }));
    assert.deepEqual(original, { textarea: "첫 줄\n둘째 줄 — 숙제 확인\n셋째 줄", link: "김민지 학생 보기", secret: "realpassword123", addButton: true, fixedBar: true });
    pass("원본 화면은 그대로 (사본만 수정)");
    console.log(`  · 요청 크기 ${(record.rawBytes / 1024).toFixed(0)}KB, 저장 HTML ${(Buffer.byteLength(snap) / 1024).toFixed(0)}KB, CSS ${(Buffer.byteLength(record.css) / 1024).toFixed(0)}KB, 캡처 폭 ${record.captureWidth}px`);

    // ── 보기 전용 링크 열기 ───────────────────────────────────────
    const viewer = await browser.newPage();
    await viewer.setViewport({ width: 1280, height: 900 });
    const response = await viewer.goto(linkUrl);
    assert.equal(response.status(), 200);
    assert.equal(response.headers()["content-security-policy"], shareDoc.SHARE_VIEW_CSP);
    const view = await viewer.evaluate(() => ({
      badge: document.querySelector(".dbs-badge")?.textContent,
      foot: document.querySelector(".dbs-foot")?.textContent,
      title: document.title,
      score: document.querySelector("#score")?.value,
      scoreReadonly: document.querySelector("#score")?.readOnly,
      agree: document.querySelector("#agree")?.checked,
      month: document.querySelector("#month")?.value,
      memo: document.querySelector("[data-share-textarea]")?.textContent,
      buttonPointer: getComputedStyle(document.querySelector("[role=switch]")).pointerEvents,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      pdfLinks: [...document.querySelectorAll(".dbs-btn")].map((a) => a.getAttribute("href")),
    }));
    assert.equal(view.badge, "👀 보기 전용");
    assert.ok(view.foot.includes("해제하기 전까지 볼 수 있어요"), view.foot);
    assert.ok(view.title.startsWith("학생 성장 기록 📈"));
    assert.deepEqual([view.score, view.scoreReadonly, view.agree, view.month], ["92", true, true, "11"]);
    assert.ok(view.memo.includes("둘째 줄 — 숙제 확인"));
    assert.equal(view.buttonPointer, "none");
    assert.ok(view.overflow <= 1, `가로 넘침 ${view.overflow}px`);
    assert.deepEqual(view.pdfLinks, [`/s/${token}/pdf?format=a4`, `/s/${token}/pdf?format=long`]);
    pass("보기 전용 링크: CSP 헤더, 배지·제목, 고정된 값(읽기 전용), 버튼 무반응, PDF 두 형식 링크");

    await viewer.click("#closed-details summary");
    assert.equal(await viewer.$eval("#closed-details", (el) => el.open), true);
    pass("보기 화면에서도 접힌 상세(<summary>)는 스크립트 없이 펼쳐짐");
    await viewer.screenshot({ path: path.join(artifacts, "view-1280.png"), fullPage: true });

    await viewer.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await viewer.reload();
    const mobileOverflow = await viewer.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(mobileOverflow <= 1, `390px 가로 넘침 ${mobileOverflow}px`);
    const chartWidth = await viewer.$eval("svg[data-share-fluid]", (el) => el.getBoundingClientRect().width);
    assert.ok(chartWidth < 390, `차트가 화면 폭에 맞게 줄어야 함 (${chartWidth}px)`);
    await viewer.screenshot({ path: path.join(artifacts, "view-390.png"), fullPage: true });
    pass("390px 휴대폰 폭: 가로 넘침 없음, 차트(svg)가 비율대로 축소 (표는 자체 가로 스크롤)");

    const injected = await browser.newPage();
    await injected.goto(`${linkUrl}?inject=1`);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.ok(!(await injected.title()).startsWith("XSS"));
    await injected.click("#evil-submit").catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.ok(injected.url().startsWith(base), "폼 전송 차단");
    await injected.close();
    pass("CSP: 정화를 우회해 섞인 <script>·onerror·<form>도 실행/전송되지 않음");

    const missing = await browser.newPage();
    const missingResponse = await missing.goto(`${base}/s/${"Z".repeat(32)}`);
    assert.equal(missingResponse.status(), 404);
    assert.ok((await missing.content()).includes("볼 수 없는 링크예요"));
    await missing.close();
    pass("없는/만료 토큰 → 404 '볼 수 없는 링크예요'");

    // ── PDF (다이얼로그) ──────────────────────────────────────────
    // 다른 탭을 연 뒤에는 원래 탭이 백그라운드라 requestAnimationFrame이 멈춘다 — 앞으로 가져온다
    await viewer.close();
    await page.bringToFront();
    const cdp = await page.createCDPSession();
    await cdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: path.join(artifacts, "downloads") });
    await page.click("::-p-aria([name='긴 한 장'][role='radio'])");
    await page.click("::-p-text(PDF 만들기)");
    await page.waitForSelector("::-p-text(PDF 만드는 중)");
    await page.waitForSelector("::-p-text(_긴한장.pdf)", { timeout: 60_000 });
    await page.click("::-p-aria([name='저장'][role='button'])");
    const waitDownload = async (suffix) => {
      for (let i = 0; i < 50; i += 1) {
        const files = fs.readdirSync(path.join(artifacts, "downloads")).filter((f) => f.endsWith(suffix) && !f.endsWith(".crdownload"));
        if (files.length) return files[0];
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      throw new Error(`download ${suffix} not found`);
    };
    const longFile = await waitDownload("_긴한장.pdf");
    assert.ok(longFile.startsWith("학생 성장 기록"), longFile);
    pass("PDF 긴 한 장: [PDF 만들기] → 진행 표시 → 파일 이름 표시 → [저장] 다운로드");

    await page.click("::-p-aria([name='A4 여러 장'][role='radio'])");
    await page.waitForSelector("::-p-text(PDF 만들기)");
    await page.click("::-p-text(PDF 만들기)");
    await page.waitForFunction(() => [...document.querySelectorAll("[role=dialog] div")].some((d) => /\d{4}-\d{2}-\d{2}\.pdf$/.test(d.textContent.trim())), { timeout: 60_000 });
    assert.deepEqual(pdfs.map((p) => p.format), ["long", "a4"]);
    pass("형식을 바꾸면 이전 파일을 버리고 다시 만들기 → A4 생성");

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("[role=dialog]"));
    pass("Esc로 다이얼로그 닫힘");

    // 링크 받은 사람의 PDF 받기 (두 형식)
    for (const format of ["a4", "long"]) {
      const res = await fetch(`${base}/s/${token}/pdf?format=${format}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "application/pdf");
    }
    pass("받은 사람 PDF 받기(/s/<token>/pdf?format=a4|long) 생성");

    // ── 실패 안내 / 숨김 경로 / 모바일 ─────────────────────────────
    failLinks = true;
    await page.click("::-p-aria([name='이 페이지 공유'][role='button'])");
    await page.click("::-p-text(링크 만들기)");
    const alertText = await (await page.waitForSelector("[role=dialog] [role=alert]")).evaluate((el) => el.textContent);
    assert.ok(alertText.includes("migration"), alertText);
    failLinks = false;
    await page.click("::-p-text(닫기)");
    pass("서버 오류(예: migration 미적용) 메시지를 다이얼로그에 그대로 안내");

    for (const hidden of ["/settings", "/daily-logs/new", "/daily-logs/abc/edit"]) {
      await page.goto(`${base}/?path=${encodeURIComponent(hidden)}`);
      await page.waitForFunction(() => window.__mounted === true);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("button")].some((b) => /공유/.test(b.textContent + (b.getAttribute("aria-label") || "")))), false, hidden);
    }
    pass("설정·일지 작성/수정 화면에서는 공유 버튼 숨김");

    const mobile = await browser.newPage();
    await mobile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    await mobile.goto(base);
    await mobile.waitForFunction(() => window.__mounted === true);
    await mobile.click("::-p-aria([name='이 페이지 공유'][role='button'])");
    await mobile.waitForSelector("[role=dialog]");
    const dialogBox = await mobile.$eval("[role=dialog] > div", (el) => el.getBoundingClientRect().toJSON());
    assert.ok(dialogBox.left >= 0 && dialogBox.right <= 390, JSON.stringify(dialogBox));
    await mobile.screenshot({ path: path.join(artifacts, "dialog-390.png") });
    pass("모바일 상단 바 [공유] → 다이얼로그가 390px 화면 안에 들어옴");

    assert.deepEqual(errors, []);
    pass("페이지 스크립트 오류 0");
  } finally {
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
  console.log(`\n${checks} checks passed · artifacts: ${artifacts}`);
}

// Windows에서는 닫은 Chrome·fetch keep-alive 핸들이 남아 node가 끝나지 않는 일이 있어 직접 끝낸다
main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
