/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS harness; no new application dependencies. */
// 앱 둘러보기 링크(실시간 보기 전용) 순수 로직 검증 — 메뉴 잠금 규칙(lib/share/live-menus),
// 서명(lib/share/live-session), 보는 사람용 Supabase 클라이언트의 쓰기 차단, 메뉴 키·경로 목록의
// 일관성(migration check 제약 · 사이드바 · proxy matcher · 실제 app 라우트).
// DB 쪽(RLS·RPC)은 로컬 PostgreSQL에서 따로 검증한다.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");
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
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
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
async function check(name, fn) {
  await fn();
  checks += 1;
  console.log(`PASS ${name}`);
}

const menus = load("lib/share/live-menus");
const session = load("lib/share/live-session");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

async function main() {
  const keys = menus.LIVE_MENUS.map((menu) => menu.key);

  await check("메뉴 키 = migration check 제약 = 사이드바 메뉴(설정 제외)", () => {
    const sql = read("supabase/migrations/20261218000001_create_live_shares.sql");
    const block = sql.match(/locked_menus <@ array\[([\s\S]*?)\]::text\[\]/)[1];
    const dbKeys = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual([...dbKeys].sort(), [...keys].sort());
    const sidebar = read("components/sidebar.tsx");
    const hrefs = [...sidebar.matchAll(/href: "(\/[^"]+)"/g)].map((m) => m[1]).filter((href) => href !== "/settings");
    assert.deepEqual([...hrefs].sort(), menus.LIVE_MENUS.map((menu) => menu.href).sort());
  });

  await check("proxy matcher가 모든 메뉴 경로와 /week를 거친다", () => {
    const proxy = read("proxy.ts");
    for (const menu of menus.LIVE_MENUS) {
      assert.ok(proxy.includes(`"${menu.href}/:path*"`), menu.href);
    }
    assert.ok(proxy.includes('"/week/:path*"'));
  });

  await check("경로 → 메뉴 (하위 화면 포함, /week는 오늘, 메뉴 밖 경로는 null)", () => {
    assert.equal(menus.liveMenuForPath("/students"), "students");
    assert.equal(menus.liveMenuForPath("/students/abc"), "students");
    assert.equal(menus.liveMenuForPath("/studentsx"), null);
    assert.equal(menus.liveMenuForPath("/groups/1"), "groups");
    assert.equal(menus.liveMenuForPath("/week"), "dashboard");
    assert.equal(menus.liveMenuForPath("/reflections/monthly"), "reflections");
    assert.equal(menus.liveMenuForPath("/question-sets"), null);
    assert.equal(menus.liveMenuForPath("/settings"), null);
  });

  await check("항상 막는 화면: 설정·작성/수정·학년 전환·내보내기 / 잠근 메뉴", () => {
    const allowed = (p, locked = []) => menus.isLivePathAllowed(p, locked);
    for (const p of ["/settings", "/daily-logs/new", "/daily-logs/x/edit", "/students/transition", "/attendance/export", "/makeups/export", "/daily-logs/export"]) {
      assert.equal(allowed(p), false, p);
    }
    for (const p of ["/dashboard", "/daily-logs", "/daily-logs/x", "/students/x", "/week", "/teaching-methods/p"]) {
      assert.equal(allowed(p), true, p);
    }
    assert.equal(allowed("/students/x", ["students"]), false);
    assert.equal(allowed("/week", ["dashboard"]), false);
    assert.equal(allowed("/question-sets"), false);
  });

  await check("실제 app 화면은 모두 메뉴에 속하거나 막힌다 (빠진 화면 없음)", () => {
    const pages = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name === "page.tsx" || entry.name === "route.ts") pages.push(full);
      }
    };
    walk(path.join(root, "app"));
    const publicPrefixes = ["/api", "/s/", "/v/", "/auth", "/login", "/signup", "/forgot-password", "/reset-password"];
    const appRoutes = pages
      .map((file) => "/" + path.relative(path.join(root, "app"), path.dirname(file)).split(path.sep).join("/"))
      .map((route) => route.replace(/\[[^\]]+\]/g, "x").replace(/\/$/, "") || "/")
      .filter((route) => route !== "/" && !publicPrefixes.some((prefix) => route === prefix.replace(/\/$/, "") || route.startsWith(prefix)));
    assert.ok(appRoutes.length > 20);
    for (const route of appRoutes) {
      const mapped = menus.liveMenuForPath(route) !== null;
      const blocked = menus.isLiveAlwaysBlockedPath(route);
      assert.ok(mapped || blocked || route === "/settings", `메뉴 없는 화면: ${route}`);
    }
  });

  await check("첫 화면: 시작 화면이 열려 있으면 그곳, 아니면 첫 열린 메뉴, 전부 잠기면 null", () => {
    assert.equal(menus.resolveLiveStartPath("/students/abc", []), "/students/abc");
    assert.equal(menus.resolveLiveStartPath("/students/abc", ["students"]), "/dashboard");
    assert.equal(menus.resolveLiveStartPath("/students", ["dashboard", "students"]), "/daily-logs");
    assert.equal(menus.resolveLiveStartPath("/settings", []), "/dashboard");
    assert.equal(menus.resolveLiveStartPath("/daily-logs/1/edit", []), "/dashboard");
    assert.equal(menus.resolveLiveStartPath("/students?x=1", []), "/dashboard");
    assert.equal(menus.resolveLiveStartPath("//evil.example", []), "/dashboard");
    assert.equal(menus.resolveLiveStartPath(null, ["dashboard"]), "/daily-logs");
    assert.equal(menus.resolveLiveStartPath("/students", keys), null);
  });

  await check("잠금 목록 정리: 모르는 키 제거, 중복 제거, 메뉴 순서", () => {
    assert.deepEqual(menus.normalizeLockedMenus(["academy", "x", "dashboard", "academy", 3, "settings"]), ["dashboard", "academy"]);
  });

  await check("서명: 비밀값 없거나 짧으면 꺼짐, 토큰 형식 확인, HMAC-SHA256 hex, DB 저장값 = sha256(서명)", () => {
    const token = "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
    delete process.env.SHARE_VIEW_SECRET;
    assert.equal(session.isLiveShareConfigured(), false);
    assert.equal(session.liveShareSignature(token), null);
    process.env.SHARE_VIEW_SECRET = "short-secret";
    assert.equal(session.liveShareSignature(token), null);
    process.env.SHARE_VIEW_SECRET = "x".repeat(48);
    assert.equal(session.isLiveShareConfigured(), true);
    assert.equal(session.liveShareSignature("too-short"), null);
    const sig = session.liveShareSignature(token);
    assert.equal(sig, crypto.createHmac("sha256", "x".repeat(48)).update(token).digest("hex"));
    assert.match(sig, /^[0-9a-f]{64}$/);
    assert.equal(session.liveShareSignatureHash(sig), crypto.createHash("sha256").update(sig).digest("hex"));
    // 비밀값이 다르면 서명도 다르다 (토큰만으로는 헤더를 만들 수 없음)
    process.env.SHARE_VIEW_SECRET = "y".repeat(48);
    assert.notEqual(session.liveShareSignature(token), sig);
  });

  await check("보는 사람 클라이언트: 읽기만 네트워크로, 쓰기는 보내지 않고 권한 오류 + 표시", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
    const sent = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      const url = typeof input === "string" ? input : input.url;
      const headers = new Headers(init.headers);
      sent.push({ method: (init.method || "GET").toUpperCase(), url, header: headers.get("x-dabin-live") });
      const body = url.includes("/storage/v1/object/sign/") ? [{ path: "a.png", signedURL: "/object/sign/a.png?token=t", error: null }] : [];
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    try {
      let blockedMarks = 0;
      const client = session.createLiveViewerClient({ signature: "f".repeat(64) }, () => {
        blockedMarks += 1;
      });

      const select = await client.from("students").select("id").eq("user_id", "u");
      assert.equal(select.error, null);
      const head = await client.from("students").select("id", { count: "exact", head: true });
      assert.equal(head.error, null);
      const rpcRead = await client.rpc("get_live_share_session");
      assert.equal(rpcRead.error, null);
      const signed = await client.storage.from("teaching-method-images").createSignedUrls(["w/a.png"], 60);
      assert.equal(signed.error, null);
      const readsSent = sent.length;
      assert.equal(readsSent, 4);
      assert.ok(sent.every((request) => request.header === "f".repeat(64)), "모든 요청에 서명 헤더");

      const writes = [
        await client.from("students").insert({ name: "x" }),
        await client.from("students").update({ name: "x" }).eq("id", "1"),
        await client.from("students").delete().eq("id", "1"),
        await client.from("students").upsert({ id: "1" }),
        await client.rpc("record_retest_pass", { p_retest_id: "1" }),
      ];
      for (const result of writes) {
        assert.equal(result.error?.code, "42501");
        assert.equal(result.error?.message, session.LIVE_WRITE_BLOCKED_MESSAGE);
      }
      const upload = await client.storage.from("teaching-method-images").upload("w/b.png", new Blob(["x"]));
      assert.ok(upload.error);
      const remove = await client.storage.from("teaching-method-images").remove(["w/a.png"]);
      assert.ok(remove.error);
      assert.equal(sent.length, readsSent, "쓰기 요청은 네트워크로 나가지 않음");
      assert.equal(blockedMarks, 7);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  await check("링크 확인: 유효 → ok, 없음/해제/형식 오류/함수 없음 → invalid, 일시 오류 → error (보기 모드 유지)", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
    process.env.SHARE_VIEW_SECRET = "z".repeat(48);
    const token = "T".repeat(32);
    const row = {
      share_id: "s", owner_id: "o", workspace_id: "w", title: "학생", owner_name: null,
      start_path: "/students", locked_menus: ["academy", "nope"], expires_at: null,
    };
    let reply = () => new Response(JSON.stringify([row]), { status: 200, headers: { "Content-Type": "application/json" } });
    const seen = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init = {}) => {
      seen.push(new Headers(init.headers).get("x-dabin-live"));
      return reply();
    };
    try {
      const ok = await session.checkLiveShareSession(token);
      assert.equal(ok.status, "ok");
      assert.equal(ok.session.ownerName, "");
      assert.deepEqual(ok.session.lockedMenus, ["academy"]);
      assert.equal(seen[0], session.liveShareSignature(token));

      reply = () => new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
      assert.equal((await session.checkLiveShareSession(token)).status, "invalid");

      reply = () => new Response(JSON.stringify({ code: "PGRST202", message: "not found" }), { status: 404, headers: { "Content-Type": "application/json" } });
      assert.equal((await session.checkLiveShareSession(token)).status, "invalid");

      const realError = console.error;
      console.error = () => {};
      try {
        reply = () => new Response(JSON.stringify({ code: "57014", message: "timeout" }), { status: 500, headers: { "Content-Type": "application/json" } });
        assert.equal((await session.checkLiveShareSession(token)).status, "error");
        reply = () => { throw new TypeError("fetch failed"); };
        assert.equal((await session.checkLiveShareSession(token)).status, "error");
      } finally {
        console.error = realError;
      }

      const before = seen.length;
      assert.equal((await session.checkLiveShareSession(session.LIVE_VIEWER_ENDED)).status, "invalid");
      assert.equal((await session.checkLiveShareSession("short")).status, "invalid");
      assert.equal(seen.length, before, "형식이 틀린 토큰은 DB에 묻지 않음");
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  await check("링크 뒤에 글자가 붙어 와도(주소 두 번 붙음 등) 앞의 토큰만 살린다", () => {
    const constants = load("lib/share/constants");
    const token = "h4PoP6Ca4nYuEeQ3rTYu3KIuvVFy6p2O".replace(/./g, (c, i) => "AbC9_-xY"[i % 8]);
    assert.equal(constants.salvageShareToken(token), null, "정상 토큰은 그대로 (살릴 필요 없음)");
    assert.equal(constants.salvageShareToken(`${token}https:`), token);
    assert.equal(constants.salvageShareToken(`${token}https%3A`), token);
    assert.equal(constants.salvageShareToken(`${token})`), token);
    assert.equal(constants.salvageShareToken("short"), null);
    assert.equal(constants.salvageShareToken(`${token.slice(0, 31)}!https:`), null, "앞 32자가 토큰 형식이 아니면 포기");
    assert.equal(constants.salvageShareToken("%E0%A4%A"), null, "잘못된 % 인코딩도 오류 없이");
    assert.ok(fs.existsSync(path.join(root, "app/v/[token]/[...rest]/route.ts")), "/v/<토큰>/… 경로");
    assert.match(read("app/v/[token]/route.ts"), /salvageShareToken\(token\)/);
    // 예전 보기 전용 화면 링크(/s/...)는 어떤 모양으로 와도 DB 없이 종료 안내만
    const retired = read("app/s/[...path]/route.ts");
    assert.match(retired, /buildShareRetiredDocument\(\)/);
    assert.doesNotMatch(retired, /supabase|shared_pages|getPublicSharedPage/);
    assert.ok(!fs.existsSync(path.join(root, "app/s/[token]")), "/s/[token] 라우트는 없어졌다");
  });

  await check("proxy: 백그라운드 요청은 보기 모드를 끝내지 않고, 페이지 이동은 Sec-Fetch-Mode로 판단", () => {
    const proxy = read("proxy.ts");
    assert.match(proxy, /request\.headers\.get\("sec-fetch-mode"\)/);
    assert.doesNotMatch(proxy, /fetchDest === "document"/, "서비스 워커가 다시 보낸 이동은 dest=empty라 쓰면 안 됨");
    assert.match(proxy, /if \(!isDocumentRequest\) \{\s*\/\/[^\n]*\n\s*return null;/);
  });

  console.log(`\n${checks} checks passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
