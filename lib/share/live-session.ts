import { createHash, createHmac } from "node:crypto";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { isShareToken } from "@/lib/share/constants";
import { normalizeLockedMenus, type LiveMenuKey } from "@/lib/share/live-menus";

// 앱 둘러보기 링크(실시간 보기 전용)의 서버 쪽 공용 부분 — proxy와 서버 컴포넌트/액션이 함께 쓴다
// (next/headers를 쓰지 않는다).
//
// 보는 사람의 브라우저에는 토큰(링크)만 httpOnly cookie로 남는다. DB를 읽을 때 쓰는 서명 헤더는
//   x-dabin-live = HMAC-SHA256(SHARE_VIEW_SECRET, token)
// 로 서버에서만 만든다. DB는 sha256(헤더)가 유효한 링크와 맞을 때만 익명 읽기를 허용한다
// (supabase/migrations/20261218000001_create_live_shares.sql).

export const LIVE_VIEWER_COOKIE = "dabin_viewer";
// 보기 모드에서 저장/수정을 막았을 때 서버가 잠깐 남기는 표시 (화면에 안내를 띄우는 용도, 값 없음)
export const LIVE_BLOCKED_COOKIE = "dabin_view_blocked";
export const LIVE_SIGNATURE_HEADER = "x-dabin-live";
// 해제/만료된 링크로 보던 사람의 cookie 값 — 앱 화면 대신 "볼 수 없는 링크" 안내를 계속 보여준다
// ([첫 화면으로] = /v/exit 또는 로그인 화면으로 직접 이동하면 지워진다).
export const LIVE_VIEWER_ENDED = "ended";
export const LIVE_VIEWER_ENDED_MAX_AGE = 60 * 60 * 24;

export const LIVE_WRITE_BLOCKED_MESSAGE = "보기 전용 링크에서는 저장하거나 바꿀 수 없어요.";

// 보는 사람 cookie 유지 기간 — 링크가 유효한지는 요청마다 DB에서 다시 확인한다.
export const LIVE_VIEWER_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;

const MIN_SECRET_LENGTH = 32;

export type LiveViewerSession = {
  shareId: string;
  token: string;
  signature: string;
  ownerId: string;
  workspaceId: string;
  title: string;
  ownerName: string;
  startPath: string;
  lockedMenus: LiveMenuKey[];
  expiresAt: string | null;
};

function viewSecret(): string | null {
  const secret = process.env.SHARE_VIEW_SECRET;
  return secret && secret.length >= MIN_SECRET_LENGTH ? secret : null;
}

export function isLiveShareConfigured(): boolean {
  return viewSecret() !== null;
}

// 서명 헤더 값 (64자 hex). 비밀값이 없으면 null — 기능이 꺼진 것으로 본다.
export function liveShareSignature(token: string): string | null {
  const secret = viewSecret();
  if (!secret || !isShareToken(token)) {
    return null;
  }
  return createHmac("sha256", secret).update(token, "utf8").digest("hex");
}

// DB에 저장하는 값 = sha256(서명) hex
export function liveShareSignatureHash(signature: string): string {
  return createHash("sha256").update(signature, "utf8").digest("hex");
}

function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? { url, key } : null;
}

type SessionRow = {
  share_id: string;
  owner_id: string;
  workspace_id: string;
  title: string;
  owner_name: string | null;
  start_path: string;
  locked_menus: string[] | null;
  expires_at: string | null;
};

export type LiveShareCheck =
  | { status: "ok"; session: LiveViewerSession }
  // 없음/해제/만료/설정 없음/migration 전 — 이 링크로는 볼 수 없다
  | { status: "invalid" }
  // 일시적인 오류(네트워크 등) — 링크가 무효라는 뜻이 아니므로 보기 모드를 끝내지 않는다
  | { status: "error" };

// 토큰이 지금 유효한 링크인지 DB에 확인한다.
export async function checkLiveShareSession(token: string): Promise<LiveShareCheck> {
  const signature = liveShareSignature(token);
  const env = supabaseEnv();
  if (!signature || !env) {
    return { status: "invalid" };
  }

  const supabase = createClient(env.url, env.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { [LIVE_SIGNATURE_HEADER]: signature } },
  });

  let result;
  try {
    result = await supabase.rpc("get_live_share_session");
  } catch {
    return { status: "error" };
  }
  const { data, error } = result;
  if (error) {
    // migration 전(함수 없음)은 링크가 없는 것과 같다
    if (error.code === "PGRST202" || error.code === "42883") {
      return { status: "invalid" };
    }
    console.error("get_live_share_session error", { code: error.code });
    return { status: "error" };
  }

  const row = (Array.isArray(data) ? data[0] : null) as SessionRow | null;
  if (!row) {
    return { status: "invalid" };
  }

  return {
    status: "ok",
    session: {
      shareId: row.share_id,
      token,
      signature,
      ownerId: row.owner_id,
      workspaceId: row.workspace_id,
      title: row.title,
      ownerName: row.owner_name ?? "",
      startPath: row.start_path,
      lockedMenus: normalizeLockedMenus(row.locked_menus ?? []),
      expiresAt: row.expires_at,
    },
  };
}

// 보기 모드에서 허용하는 POST — 읽기 전용 호출뿐 (링크 확인 RPC, 이미지 signed URL 발급)
function isReadOnlyPost(url: URL): boolean {
  return url.pathname.endsWith("/rest/v1/rpc/get_live_share_session") || url.pathname.includes("/storage/v1/object/sign/");
}

function requestUrlOf(input: RequestInfo | URL): URL | null {
  try {
    if (typeof input === "string") return new URL(input);
    if (input instanceof URL) return input;
    return new URL(input.url);
  } catch {
    return null;
  }
}

// 보는 사람용 Supabase 클라이언트 — 익명 키 + 서명 헤더, 로그인 세션 없음.
// 쓰기 요청(insert/update/delete/upsert, 쓰기 RPC, 파일 업로드·삭제)은 네트워크로 보내지 않고
// 권한 오류로 돌려준다 (DB도 익명 쓰기를 막지만, update/delete는 "0행 성공"으로 끝나 화면이
// 저장된 줄 알 수 있어서 여기서 먼저 오류로 만든다).
export function createLiveViewerClient(
  session: Pick<LiveViewerSession, "signature">,
  onWriteBlocked?: () => void | Promise<void>,
): SupabaseClient | null {
  const env = supabaseEnv();
  if (!env) {
    return null;
  }

  const readOnlyFetch: typeof fetch = async (input, init) => {
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const url = requestUrlOf(input);
    if (method === "GET" || method === "HEAD" || (method === "POST" && url && isReadOnlyPost(url))) {
      return fetch(input, init);
    }
    try {
      await onWriteBlocked?.();
    } catch {
      // 안내 표시 실패는 무시 — 쓰기는 어차피 막혔다
    }
    return new Response(
      JSON.stringify({ code: "42501", message: LIVE_WRITE_BLOCKED_MESSAGE, details: null, hint: null }),
      { status: 403, headers: { "Content-Type": "application/json" } },
    );
  };

  return createClient(env.url, env.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { [LIVE_SIGNATURE_HEADER]: session.signature }, fetch: readOnlyFetch },
  });
}
