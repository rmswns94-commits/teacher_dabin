/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS harness; no new application dependencies. */
// 페이지 공유(보기 전용 링크 · PDF) 순수 로직 검증 — 서버 정화(lib/share/sanitize), 스냅샷 검증(snapshot-payload),
// 문서 조립(document), 공용 규칙(constants). 브라우저 캡처·PDF 렌더링·공개 라우트 CSP는 브라우저 하네스로,
// shared_pages migration(RLS·RPC)은 로컬 PostgreSQL에서 따로 검증한다.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const cache = new Map();
function compile(source, file, loaded) {
  function req(id) {
    if (id.startsWith("@/")) return load(id.slice(2));
    if (id.startsWith(".")) return load(path.resolve(path.dirname(file), id));
    return require(id);
  }
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(req, loaded, loaded.exports);
  return loaded.exports;
}
function resolveFile(file) {
  file = path.resolve(root, file);
  if (!fs.existsSync(file)) file += fs.existsSync(`${file}.ts`) ? ".ts" : ".tsx";
  return file;
}
function load(file) {
  file = resolveFile(file);
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} };
  cache.set(file, loaded);
  compile(fs.readFileSync(file, "utf8"), file, loaded);
  return loaded.exports;
}

let checks = 0;
function check(name, fn) {
  fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

const sanitize = load("lib/share/sanitize");
const payload = load("lib/share/snapshot-payload");
const doc = load("lib/share/document");
const constants = load("lib/share/constants");
const fonts = load("lib/share/pdf-fonts");

const clean = sanitize.sanitizeSnapshotHtml;

// ── 정화: 실행/이동/외부 요청 제거 ──────────────────────────────────────────
check("script/style/iframe/object/embed/link/meta/base/dialog 태그는 자식째 제거", () => {
  const out = clean(
    '<main data-share-root><p>앞</p><script>alert(1)</script><style>body{}</style><iframe src="https://x"></iframe>' +
      '<object data="x"></object><embed src="x"><link rel="stylesheet" href="x"><meta http-equiv="refresh" content="0;url=x">' +
      '<base href="https://evil/"><dialog open>비밀</dialog><noscript>n</noscript><template>t</template><p>뒤</p></main>',
  );
  assert.equal(out, "<main data-share-root><p>앞</p><p>뒤</p></main>");
});

check("on* 이벤트 속성 제거 (대소문자 무관)", () => {
  const out = clean('<div onclick="x()" OnMouseOver="y()" class="a">t</div><svg onload="z()"><circle onfocus="1"></circle></svg>');
  assert.ok(!/on(click|mouseover|load|focus)/i.test(out), out);
  assert.ok(out.includes('class="a"'));
});

check("a → span, form → div (이동/전송 불가), href 제거", () => {
  const out = clean('<a href="/students/1" class="card" target="_blank">김학생</a><form action="/x" method="post"><input name="q" value="1"></form>');
  assert.equal(out, '<span class="card">김학생</span><div method="post"><input name="q" value="1"></div>');
});

check("javascript:/vbscript:/data:text/html 값은 속성째 제거 (공백·제어문자 우회 포함)", () => {
  const out = clean('<div title="java\nscript:alert(1)" data-x="  JaVaScRiPt:1" aria-label="vbscript:x" data-y="data:text/html,<b>">t</div><span title="정상 제목">u</span>');
  assert.equal(out, '<div>t</div><span title="정상 제목">u</span>');
});

check("img는 data:image(png/jpeg/gif/webp)만 남기고 외부/svg 이미지는 요소째 제거", () => {
  const png = "data:image/png;base64,iVBORw0KGgo=";
  const out = clean(`<img src="${png}" alt="ok"><img src="https://evil/x.png"><img src="/icons/a.png"><img src="data:image/svg+xml,<svg onload=1>">`);
  assert.equal(out, `<img src="${png}" alt="ok">`);
});

check("svg <use>/gradient 내부 참조(#id)는 유지, 외부 참조 use는 제거, viewBox 대소문자 보존", () => {
  const out = clean(
    '<svg viewBox="0 0 10 10" width="200" height="40"><defs><linearGradient id="g"></linearGradient></defs>' +
      '<use href="#g"></use><use xlink:href="https://evil/s.svg#a"></use><path d="M0 0" fill="url(#g)"/><circle cx="1" cy="1" r="1"/></svg>',
  );
  assert.ok(out.includes('viewBox="0 0 10 10"'), out);
  assert.ok(/<use href="#g"\s*\/?>/.test(out), out);
  assert.ok(!out.includes("evil"), out);
  assert.ok(out.includes('fill="url(#g)"'), out);
  // self-closing path 뒤의 circle이 path 안으로 들어가지 않는다 (형제 구조 유지 —
  // SVG 안의 "<path/>"는 HTML 파서의 foreign content 규칙상 정상적인 빈 요소다)
  assert.ok(/(?:<\/path>|\/>)<circle/.test(out), out);
});

check("style 속성의 외부 url()·expression()은 무력화, data:image url은 유지", () => {
  const out = clean(
    '<div style="background:url(https://evil/t.png);color:red">a</div><div style="width:expression(alert(1))">b</div>' +
      '<div style="background-image:url(\'data:image/png;base64,AAAA\')">c</div>',
  );
  assert.ok(out.includes("background:none;color:red"), out);
  assert.ok(!out.includes("expression("), out);
  assert.ok(out.includes("url('data:image/png;base64,AAAA')"), out);
});

check("텍스트 속 <script> 문자열은 이스케이프된 그대로 (실행 불가 · 내용 보존)", () => {
  const out = clean("<p>&lt;script&gt;alert(1)&lt;/script&gt; 그리고 a &amp; b</p>");
  assert.equal(out, "<p>&lt;script&gt;alert(1)&lt;/script&gt; 그리고 a &amp; b</p>");
});

check("주석·doctype 제거, contenteditable/autofocus/target 속성 제거", () => {
  const out = clean('<!doctype html><!-- secret --><div contenteditable="true" autofocus tabindex="-1">x</div>');
  assert.equal(out, '<div tabindex="-1">x</div>');
});

check("입력칸 상태 속성(value/checked/selected/readonly/disabled)은 보존", () => {
  const html = '<input value="85" readonly=""><input type="checkbox" checked=""><select><option selected="">3월</option></select>';
  const out = clean(html);
  assert.ok(out.includes('value="85"') && out.includes("checked") && out.includes("selected"), out);
});

check("스타일시트: @import 제거, Next 정적 웹폰트 경로 허용, 외부 url → none, </style 탈출 차단", () => {
  const css =
    '@import url("https://evil/x.css");@font-face{src:url("/_next/static/media/geist.woff2") format("woff2")}' +
    ".a{background:url(https://evil/p.png)}.b::after{content:\"</style><script>alert(1)</script>\"}";
  const out = sanitize.sanitizeStylesheet(css);
  assert.ok(!out.includes("@import"), out);
  assert.ok(out.includes('url("/_next/static/media/geist.woff2")'), out);
  assert.ok(out.includes(".a{background:none}"), out);
  assert.ok(!/<\/style/i.test(out), out);
});

check("html/body class: dark·위험 토큰 제거, Tailwind 임의값 유지", () => {
  assert.equal(
    sanitize.sanitizeClassList('geist__variable h-full dark text-[#2d2928] "><script> min-h-full', 1000),
    "geist__variable h-full text-[#2d2928] min-h-full",
  );
});

// ── 스냅샷 검증 ─────────────────────────────────────────────────────────────
const baseSnapshot = {
  title: "  학생 관리\n ",
  sourcePath: "/students?x=<1>",
  html: '<main data-share-root class="h-screen"><h1>학생 관리</h1><script>1</script></main>',
  css: ".a{color:red}",
  width: 5000,
  htmlClass: "dark h-full",
  bodyClass: "min-h-full",
  fontSize: "large",
};

check("prepareSnapshot: 정화 + 제목 정리 + 폭 범위 + 경로 문자 제한", () => {
  const result = payload.prepareSnapshot(baseSnapshot);
  assert.equal(result.ok, true);
  const { snapshot } = result;
  assert.equal(snapshot.title, "학생 관리");
  assert.equal(snapshot.sourcePath, "/studentsx1");
  assert.equal(snapshot.captureWidth, constants.MAX_CAPTURE_WIDTH);
  assert.ok(!snapshot.contentHtml.includes("script"));
  assert.equal(snapshot.htmlClass, "h-full");
  assert.equal(payload.prepareSnapshot({ ...baseSnapshot, width: 10 }).snapshot.captureWidth, constants.MIN_CAPTURE_WIDTH);
  assert.equal(payload.prepareSnapshot({ ...baseSnapshot, title: "   " }).snapshot.title, "강사 일지");
});

check("prepareSnapshot: 정화 후 비면 empty, 바이트 상한 초과면 too-large", () => {
  assert.deepEqual(payload.prepareSnapshot({ ...baseSnapshot, html: "<script>x</script>" }), { ok: false, reason: "empty" });
  // 한글 1자 = 3바이트 → 문자 수는 상한 아래여도 바이트로는 초과
  const big = `<p>${"가".repeat(Math.ceil(constants.MAX_SNAPSHOT_HTML_BYTES / 3) + 10)}</p>`;
  assert.deepEqual(payload.prepareSnapshot({ ...baseSnapshot, html: big }), { ok: false, reason: "too-large" });
});

check("요청 스키마: 공개 기간은 만료 없음(null·생략)/1/7/30일만, PDF 형식은 a4/long만", () => {
  assert.equal(constants.DEFAULT_SHARE_EXPIRY_DAYS, null);
  assert.deepEqual(constants.SHARE_EXPIRY_OPTIONS.map(constants.shareExpiryLabel), ["계속", "30일", "7일", "1일"]);
  assert.equal(payload.createLinkRequestSchema.safeParse({ ...baseSnapshot, expiresInDays: null }).data.expiresInDays, null);
  assert.equal(payload.createLinkRequestSchema.safeParse(baseSnapshot).data.expiresInDays, null);
  assert.equal(payload.createLinkRequestSchema.safeParse({ ...baseSnapshot, expiresInDays: 7 }).data.expiresInDays, 7);
  assert.equal(payload.createLinkRequestSchema.safeParse({ ...baseSnapshot, expiresInDays: 0 }).success, false);
  assert.equal(payload.createLinkRequestSchema.safeParse({ ...baseSnapshot, expiresInDays: "never" }).success, false);
  assert.equal(payload.createLinkRequestSchema.safeParse({ ...baseSnapshot, expiresInDays: 3 }).success, false);
  assert.equal(payload.createLinkRequestSchema.safeParse({ ...baseSnapshot, expiresInDays: 365 }).success, false);
  assert.equal(payload.pdfRequestSchema.safeParse({ ...baseSnapshot, format: "long" }).success, true);
  assert.equal(payload.pdfRequestSchema.safeParse({ ...baseSnapshot, format: "letter" }).success, false);
  assert.equal(payload.pdfRequestSchema.safeParse({ ...baseSnapshot, sourcePath: "https://evil", format: "a4" }).success, false);
});

// ── 문서 조립 ───────────────────────────────────────────────────────────────
const record = {
  title: '<b>학생</b> "관리"',
  contentHtml: '<main data-share-root><h1>학생 관리 📚</h1></main>',
  css: ".x{color:red}",
  htmlClass: "h-full",
  bodyClass: "min-h-full",
  fontSize: "xlarge",
  createdAt: "2026-12-15T06:30:00.000Z",
};
const TOKEN = "A".repeat(32);

check("보기 문서: 제목 이스케이프, 보기 전용 배지, PDF 두 형식 링크, 만료일, 글씨 크기 유지", () => {
  const html = doc.buildShareViewDocument(record, { token: TOKEN, expiresAt: "2026-12-22T06:30:00.000Z" });
  assert.ok(html.startsWith("<!DOCTYPE html>"));
  assert.ok(!html.includes("<b>학생</b>"));
  assert.ok(html.includes("&lt;b&gt;학생&lt;/b&gt; &quot;관리&quot;"));
  assert.ok(html.includes("보기 전용"));
  assert.ok(html.includes(`href="/s/${TOKEN}/pdf?format=a4"`) && html.includes(`href="/s/${TOKEN}/pdf?format=long"`));
  assert.ok(html.includes('data-font-size="xlarge"'));
  assert.ok(html.includes("12월 15일") && html.includes("오후 3:30")); // KST 기준 시각
  assert.ok(html.includes("12월 22일") && html.includes("까지 볼 수 있어요"));
  const forever = doc.buildShareViewDocument(record, { token: TOKEN, expiresAt: null });
  assert.ok(forever.includes("해제하기 전까지 볼 수 있어요") && !forever.includes("Invalid"));
  assert.ok(html.includes('name="robots" content="noindex, nofollow"'));
  assert.ok(!html.includes("<script"));
});

check("PDF 문서: 문서 CSP(script-src 'none'), 한글·이모지 웹폰트, 배너 없음", () => {
  const html = doc.buildSharePdfDocument(record);
  assert.ok(html.includes("script-src 'none'"));
  assert.ok(html.includes(`font-src ${fonts.PDF_FONT_ORIGIN}`));
  assert.ok(html.includes('font-family:"Pretendard PDF"') && html.includes('font-family:"Noto Color Emoji"'));
  assert.ok(html.includes("--app-font-sans:"));
  assert.ok(!html.includes("dbs-bar"));
  assert.ok(html.includes("강사 일지 · &lt;b&gt;학생"));
});

check("공개 라우트 CSP: 스크립트 차단(default-src none) + sandbox(스크립트·폼 불가) + 프레임 금지", () => {
  const csp = doc.SHARE_VIEW_CSP;
  assert.ok(csp.includes("default-src 'none'"));
  assert.ok(!csp.includes("script-src"), "script-src 없음 = default-src 'none'으로 전부 차단");
  assert.ok(/sandbox [^;]*allow-same-origin/.test(csp) && !csp.includes("allow-scripts") && !csp.includes("allow-forms"));
  assert.ok(csp.includes("form-action 'none'") && csp.includes("frame-ancestors 'none'"));
});

check("볼 수 없는 링크 문서: 만료/해제/없음을 구분하지 않는 안내", () => {
  const html = doc.buildShareUnavailableDocument();
  assert.ok(html.includes("볼 수 없는 링크예요"));
  assert.ok(!html.includes("<script"));
});

// ── 공용 규칙 ───────────────────────────────────────────────────────────────
check("공유 버튼 노출 경로: 설정·작성/수정·학년 전환은 숨김, 나머지는 노출", () => {
  for (const p of ["/dashboard", "/students", "/students/abc", "/groups/1", "/daily-logs", "/daily-logs/abc", "/growth-notes/x", "/academy", "/week"]) {
    assert.equal(constants.isShareablePath(p), true, p);
  }
  for (const p of ["/settings", "/daily-logs/new", "/daily-logs/abc/edit", "/students/transition", null, ""]) {
    assert.equal(constants.isShareablePath(p), false, String(p));
  }
});

check("토큰 형식: base64url 32자만", () => {
  const { randomBytes } = require("node:crypto");
  const token = randomBytes(24).toString("base64url");
  assert.equal(token.length, 32);
  assert.equal(constants.isShareToken(token), true);
  assert.equal(constants.isShareToken("abc"), false);
  assert.equal(constants.isShareToken(`${"a".repeat(31)}'`), false);
  assert.equal(constants.isShareToken("a".repeat(33)), false);
});

check("PDF 파일 이름: 금지 문자 제거, 형식 표시, 한글 Content-Disposition(RFC 5987)", () => {
  assert.equal(constants.pdfFileName('학생/관리: "3월"', "2026-12-15", "a4"), "학생 관리 3월_2026-12-15.pdf");
  assert.equal(constants.pdfFileName("   ", "2026-12-15", "long"), "강사일지_2026-12-15_긴한장.pdf");
  const header = constants.contentDisposition("attachment", "학생 관리_2026-12-15.pdf");
  assert.ok(header.startsWith('attachment; filename="'));
  assert.ok(header.includes("filename*=UTF-8''%ED%95%99%EC%83%9D%20"));
  assert.ok(/^[\x20-\x7e]+$/.test(header), "헤더는 ASCII만");
});

check("PDF 폰트 파일 목록 = assets/pdf-fonts 실제 파일 (Vercel 번들 포함 대상)", () => {
  for (const file of fonts.PDF_FONT_FILES) {
    assert.ok(fs.existsSync(path.join(root, "assets", "pdf-fonts", file)), file);
  }
  assert.equal(fonts.PDF_EMOJI_FONT_FILES.length, 11);
  assert.deepEqual(fonts.PDF_KOREAN_FONT_FILES.map((f) => f.weight), [400, 500, 600, 700]);
});

console.log(`\n${checks} checks passed`);
