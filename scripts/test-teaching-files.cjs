/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS harness; no new application dependencies. */
// 노트 첨부 파일("파일" 블록) 순수 로직 검증 — 형식 표(lib/teaching-methods/file-types),
// 블록 스키마(lib/validation/teaching-methods), migration bucket 설정과 형식 표의 일치,
// 보기 링크 경로 규칙(lib/share/live-menus), 파일 열기 주소 만들기(getTeachingFileUrl — 가짜 Supabase 객체).
// Storage 정책은 로컬 PostgreSQL에서, 화면·업로드·다운로드는 브라우저 E2E에서 따로 검증한다.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const cache = new Map();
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
  const req = (id) => (id.startsWith("@/") ? load(id.slice(2)) : id.startsWith(".") ? load(path.resolve(path.dirname(file), id)) : require(id));
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(req, loaded, loaded.exports);
  return loaded.exports;
}
function stub(file, exports) {
  cache.set(resolveFile(file), { exports });
}

let checks = 0;
async function check(name, fn) {
  await fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

const WS = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";
const PAGE_ID = "33333333-3333-4333-8333-333333333333";
const SECTION_ID = "44444444-4444-4444-8444-444444444444";

const types = load("lib/teaching-methods/file-types");
const validation = load("lib/validation/teaching-methods");
const liveMenus = load("lib/share/live-menus");

(async () => {
  await check("확장자 판별: 대소문자 무시, 받지 않는 형식·확장자 없음은 null", () => {
    assert.equal(types.fileExtensionOf("3월 단어시험.HWP"), "hwp");
    assert.equal(types.fileExtensionOf("  출석부.xlsx "), "xlsx");
    assert.equal(types.fileExtensionOf("수업.hwpx"), "hwpx");
    assert.equal(types.fileExtensionOf("발표.PPTX"), "pptx");
    assert.equal(types.fileExtensionOf("setup.exe"), null);
    assert.equal(types.fileExtensionOf("index.html"), null);
    assert.equal(types.fileExtensionOf("README"), null);
    assert.equal(types.fileExtensionOf("toString"), null);
    assert.equal(types.fileExtensionOf("a.constructor"), null);
  });

  await check("종류·여는 방식: 한글=다운로드만, 오피스=Apple 기기만 열기, PDF=새 창, 사진·영상·소리=앱 안", () => {
    const open = (name) => types.fileKindMeta[types.fileKindOfPath(`${WS}/${FILE_ID}.${name}`)].open;
    assert.equal(open("hwp"), "none");
    assert.equal(open("hwpx"), "none");
    assert.equal(open("zip"), "none");
    for (const ext of ["doc", "docx", "xls", "xlsx", "csv", "ppt", "pptx"]) assert.equal(open(ext), "office", ext);
    assert.equal(open("pdf"), "tab");
    assert.equal(open("txt"), "tab");
    for (const ext of ["png", "jpg", "jpeg", "gif", "webp", "heic", "mp4", "mov", "mp3", "m4a", "wav"]) assert.equal(open(ext), "inline", ext);
  });

  await check("다운로드 이름: 확장자를 지워도 붙이고, 쓸 수 없는 글자는 _, 빈 이름은 '첨부 파일'", () => {
    const p = `${WS}/${FILE_ID}.hwp`;
    assert.equal(types.fileDownloadName("3월 단어시험.hwp", p), "3월 단어시험.hwp");
    assert.equal(types.fileDownloadName("3월 단어시험.HWP", p), "3월 단어시험.HWP");
    assert.equal(types.fileDownloadName("3월 단어시험", p), "3월 단어시험.hwp");
    assert.equal(types.fileDownloadName("a/b\\c:d*e?f\"g<h>i|j\u0007", p), "a_b_c_d_e_f_g_h_i_j_.hwp");
    assert.equal(types.fileDownloadName("   ", p), "첨부 파일.hwp");
    assert.equal(types.fileDownloadName("줄\n바꿈  이름", p), "줄_바꿈 이름.hwp");
  });

  await check("파일 id·크기 표시", () => {
    assert.equal(types.storedFileId(`${WS}/${FILE_ID}.xlsx`), FILE_ID);
    assert.equal(types.formatFileSize(500), "500B");
    assert.equal(types.formatFileSize(2048), "2KB");
    assert.equal(types.formatFileSize(1.5 * 1024 * 1024), "1.5MB");
    assert.equal(types.formatFileSize(50 * 1024 * 1024), "50MB");
  });

  await check("accept: 모든 확장자와 MIME 포함", () => {
    for (const ext of types.TM_FILE_EXTENSIONS) assert.ok(types.TM_FILE_ACCEPT.includes(`.${ext}`), ext);
    assert.ok(types.TM_FILE_ACCEPT.includes("application/x-hwp"));
  });

  await check("파일 경로 규칙: {학원 uuid}/{uuid}.{허용 확장자}만", () => {
    const re = validation.TM_FILE_PATH_RE;
    assert.ok(re.test(`${WS}/${FILE_ID}.hwp`));
    assert.ok(re.test(`${WS}/${FILE_ID}.pptx`));
    assert.ok(!re.test(`${WS}/${FILE_ID}.exe`));
    assert.ok(!re.test(`${WS}/${FILE_ID}.HWP`));
    assert.ok(!re.test(`${WS}/${FILE_ID}xhwp`), "점은 문자 그대로");
    assert.ok(!re.test(`../${FILE_ID}.hwp`));
    assert.ok(!re.test(`${WS}/sub/${FILE_ID}.hwp`));
    assert.ok(!re.test(`${WS}/${FILE_ID}.hwp/x`));
  });

  await check("블록 스키마: 파일 블록 저장·이름 비면 '한글 파일'·잘못된 경로/크기 거부·빈 블록으로 버리지 않음", () => {
    const parsed = validation.pageInputSchema.parse({
      title: "자료",
      icon: "📄",
      blocks: [
        { id: "a", type: "file", path: `${WS}/${FILE_ID}.hwp`, name: "  3월 단어시험.hwp ", size: 1234 },
        { id: "b", type: "file", path: `${WS}/${FILE_ID}.hwp`, name: "", size: 10 },
        { id: "c", type: "text", text: "" },
      ],
    });
    assert.equal(parsed.blocks.length, 2);
    assert.deepEqual(parsed.blocks[0], { id: "a", type: "file", path: `${WS}/${FILE_ID}.hwp`, name: "3월 단어시험.hwp", size: 1234 });
    assert.equal(parsed.blocks[1].name, "한글 파일");
    assert.equal(validation.blockFilePaths(parsed.blocks).length, 2);
    assert.equal(validation.blockImagePaths(parsed.blocks).length, 0);

    const bad = (block) => validation.pageInputSchema.safeParse({ title: "x", blocks: [block] }).success;
    assert.equal(bad({ id: "a", type: "file", path: `${WS}/${FILE_ID}.exe`, name: "x", size: 1 }), false);
    assert.equal(bad({ id: "a", type: "file", path: `${WS}/${FILE_ID}.hwp`, name: "x", size: 50 * 1024 * 1024 + 1 }), false);
    assert.equal(bad({ id: "a", type: "file", path: `${WS}/${FILE_ID}.hwp`, name: "x".repeat(201), size: 1 }), false);
    assert.equal(bad({ id: "a", type: "file", path: `${WS}/${FILE_ID}.hwp`, name: "x", size: 1.5 }), false);
  });

  await check("저장된 블록 읽기: 모양이 안 맞는 파일 블록은 조용히 뺀다", () => {
    const blocks = validation.parseStoredBlocks([
      { id: "a", type: "file", path: `${WS}/${FILE_ID}.pdf`, name: "자료.pdf", size: 3 },
      { id: "b", type: "file", path: "../etc/passwd", name: "x", size: 3 },
      { id: "c", type: "file", path: `${WS}/${FILE_ID}.pdf`, name: "x" },
    ]);
    assert.deepEqual(blocks.map((b) => b.id), ["a"]);
  });

  await check("블록 메뉴: 파일 블록이 추가 메뉴에 있고 미리보기 글에 파일 이름", () => {
    assert.ok(validation.blockTypeOrder.includes("file"));
    assert.equal(validation.blockTypeMeta.file.label, "파일");
    assert.equal(
      validation.pagePreview([{ id: "a", type: "file", path: `${WS}/${FILE_ID}.pdf`, name: "수업 자료.pdf", size: 3 }]),
      "수업 자료.pdf",
    );
  });

  await check("migration bucket: 허용 MIME = 형식 표, 크기 한도 = 50MB, 비공개, 보기 링크는 읽기 정책만", () => {
    const sql = fs.readFileSync(path.join(root, "supabase/migrations/20261220000001_create_teaching_method_files.sql"), "utf8");
    const list = sql.match(/array\[([\s\S]*?)\]/)[1].match(/'([^']+)'/g).map((v) => v.slice(1, -1));
    const expected = [...new Set(Object.values(types.TM_FILE_TYPES).map((t) => t.mime))];
    assert.deepEqual([...list].sort(), [...expected].sort());
    assert.ok(sql.includes(`${types.TM_FILE_MAX_BYTES},`), "file_size_limit");
    assert.ok(/'teaching-method-files',\s*'teaching-method-files',\s*false,/.test(sql), "비공개 bucket");
    assert.equal(validation.TEACHING_METHOD_FILE_BUCKET, "teaching-method-files");
    const anonPolicies = [...sql.matchAll(/create policy "([^"]+)" on storage\.objects\s+for (\w+) to anon/g)].map((m) => `${m[1]}:${m[2]}`);
    assert.deepEqual(anonPolicies, ["teaching_method_files_live_share_select:select"]);
    const authPolicies = [...sql.matchAll(/create policy "([^"]+)" on storage\.objects\s+for (\w+) to authenticated/g)].map((m) => m[2]);
    assert.deepEqual(authPolicies.sort(), ["delete", "insert", "select", "update"]);
  });

  await check("보기 링크 경로: 파일 주소는 그 노트 메뉴를 따른다 (잠그면 막힘), 내보내기 차단에 걸리지 않음", () => {
    const methods = `/teaching-methods/${PAGE_ID}/files/${FILE_ID}`;
    const philosophy = `/pretty-words/${PAGE_ID}/files/${FILE_ID}`;
    assert.equal(liveMenus.liveMenuForPath(methods), "teaching-methods");
    assert.equal(liveMenus.liveMenuForPath(philosophy), "pretty-words");
    assert.equal(liveMenus.isLiveAlwaysBlockedPath(methods), false);
    assert.equal(liveMenus.isLivePathAllowed(methods, []), true);
    assert.equal(liveMenus.isLivePathAllowed(methods, ["teaching-methods"]), false);
    assert.equal(liveMenus.isLivePathAllowed(philosophy, ["teaching-methods"]), true);
    assert.equal(liveMenus.isLivePathAllowed(philosophy, ["pretty-words"]), false);
  });

  // ── getTeachingFileUrl: 가짜 Supabase 객체로 조회 조건과 주소 모양 확인 ─────────────
  const calls = [];
  let pageRow = null;
  let sectionRow = null;
  let signResult = null;
  function fakeQuery(table) {
    const filters = [];
    const query = {
      select: () => query,
      eq: (column, value) => {
        filters.push(`${column}=${value}`);
        return query;
      },
      maybeSingle: async () => {
        calls.push(`${table}?${filters.join("&")}`);
        if (table === "teaching_method_pages") return pageRow;
        if (table === "teaching_method_sections") return sectionRow;
        return { data: null, error: null };
      },
    };
    return query;
  }
  const fakeSupabase = {
    from: fakeQuery,
    storage: {
      from: (bucket) => ({
        createSignedUrl: async (filePath, seconds) => {
          calls.push(`sign:${bucket}:${filePath}:${seconds}`);
          return signResult;
        },
      }),
    },
  };
  stub("lib/supabase/server", {
    createServerSupabaseClient: async () => fakeSupabase,
    getServerUser: async () => ({ id: "owner" }),
  });
  stub("lib/supabase/queries/workspaces", { getActiveWorkspace: async () => ({ id: WS }) });
  const { getTeachingFileUrl } = load("lib/supabase/queries/teaching-methods");

  const filePath = `${WS}/${FILE_ID}.hwp`;
  const reset = () => {
    calls.length = 0;
    pageRow = {
      data: {
        section_id: SECTION_ID,
        blocks: [
          { id: "t", type: "text", text: "본문" },
          { id: "f", type: "file", path: filePath, name: "3월 (단어)시험 it's.hwp", size: 10 },
        ],
      },
      error: null,
    };
    sectionRow = { data: { id: SECTION_ID }, error: null };
    signResult = { data: { signedUrl: `https://x.supabase.co/storage/v1/object/sign/teaching-method-files/${filePath}?token=abc` }, error: null };
  };

  await check("파일 열기 주소: 노트 확인 후 1시간 서명, 보기는 download 없음", async () => {
    reset();
    const result = await getTeachingFileUrl(PAGE_ID, FILE_ID, "methods", { download: false });
    assert.equal(result.status, "ok");
    assert.equal(result.url, signResult.data.signedUrl);
    assert.deepEqual(calls, [
      `teaching_method_pages?id=${PAGE_ID}`,
      `teaching_method_sections?id=${SECTION_ID}&notebook=methods`,
      `sign:teaching-method-files:${filePath}:3600`,
    ]);
  });

  await check("다운로드 주소: 한글 이름을 한 번만 인코딩해 붙인다 (Storage가 filename*로 돌려줄 값)", async () => {
    reset();
    const result = await getTeachingFileUrl(PAGE_ID, FILE_ID, "methods", { download: true });
    assert.equal(result.status, "ok");
    const url = new URL(result.url);
    assert.equal(url.searchParams.get("token"), "abc");
    assert.equal(url.searchParams.get("download"), "3월 (단어)시험 it's.hwp");
    assert.ok(!result.url.includes("%25"), "두 번 인코딩하지 않음");
  });

  await check("다른 노트의 페이지·없는 파일·잘못된 id·지워진 파일 → not-found (서명하지 않음)", async () => {
    reset();
    sectionRow = { data: null, error: null };
    assert.equal((await getTeachingFileUrl(PAGE_ID, FILE_ID, "philosophy", { download: false })).status, "not-found");
    assert.ok(!calls.some((c) => c.startsWith("sign:")));

    reset();
    assert.equal((await getTeachingFileUrl(PAGE_ID, "55555555-5555-4555-8555-555555555555", "methods", { download: false })).status, "not-found");
    assert.ok(!calls.some((c) => c.startsWith("sign:")));

    reset();
    assert.equal((await getTeachingFileUrl("not-a-uuid", FILE_ID, "methods", { download: false })).status, "not-found");
    assert.equal((await getTeachingFileUrl(PAGE_ID, "../x", "methods", { download: false })).status, "not-found");
    assert.equal(calls.length, 0, "형식이 틀린 id는 DB를 부르지 않음");

    reset();
    pageRow = { data: null, error: null };
    assert.equal((await getTeachingFileUrl(PAGE_ID, FILE_ID, "methods", { download: false })).status, "not-found");

    reset();
    signResult = { data: null, error: { message: "Object not found" } };
    assert.equal((await getTeachingFileUrl(PAGE_ID, FILE_ID, "methods", { download: false })).status, "not-found");

    reset();
    signResult = { data: null, error: { message: "connection reset" } };
    const original = console.error;
    console.error = () => {};
    try {
      assert.equal((await getTeachingFileUrl(PAGE_ID, FILE_ID, "methods", { download: false })).status, "failed");
    } finally {
      console.error = original;
    }
  });

  console.log(`\n${checks} checks passed`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
