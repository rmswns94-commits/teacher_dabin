import { normalizeLockedMenus, type LiveMenuKey } from "@/lib/share/live-menus";
import { createServerSupabaseClient, getOwnerUser } from "@/lib/supabase/server";
import { getActiveWorkspace } from "@/lib/supabase/queries/workspaces";

// 앱 둘러보기 링크(live_shares) — 본인 링크 목록/만들기/잠금 변경/해제.
// 보는 사람 쪽 확인은 lib/share/live-session.ts (get_live_share_session RPC).
// 보기 모드(링크로 들어온 사람)에서는 전부 거절한다 (getOwnerUser = 실제 로그인 본인만).

const MISSING_CODES = new Set(["42P01", "PGRST205", "PGRST202", "42883"]);

function isMissingSchema(error: { code?: string } | null | undefined) {
  return Boolean(error?.code && MISSING_CODES.has(error.code));
}

export const LIVE_SHARES_MIGRATION_MESSAGE =
  "앱 둘러보기 링크에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20261218000001_create_live_shares.sql을 실행한 뒤 다시 시도해주세요.";

export type LiveShareSummary = {
  id: string;
  token: string;
  title: string;
  startPath: string;
  lockedMenus: LiveMenuKey[];
  createdAt: string;
  // null = 만료 없음
  expiresAt: string | null;
};

export type LiveSharesListResult =
  | { status: "ok"; items: LiveShareSummary[] }
  | { status: "missing-table" }
  | { status: "failed" };

export async function listMyLiveShares(): Promise<LiveSharesListResult> {
  const supabase = await createServerSupabaseClient();
  const user = await getOwnerUser();
  if (!supabase || !user) {
    return { status: "failed" };
  }

  const { data, error } = await supabase
    .from("live_shares")
    .select("id, token, title, start_path, locked_menus, created_at, expires_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    if (isMissingSchema(error)) {
      return { status: "missing-table" };
    }
    console.error("listMyLiveShares error", { code: error.code });
    return { status: "failed" };
  }

  return {
    status: "ok",
    items: (data ?? []).map((row) => ({
      id: row.id,
      token: row.token,
      title: row.title,
      startPath: row.start_path,
      lockedMenus: normalizeLockedMenus(row.locked_menus ?? []),
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    })),
  };
}

export type InsertLiveShareResult =
  | { status: "ok"; expiresAt: string | null }
  | { status: "unauthenticated" }
  | { status: "no-workspace" }
  | { status: "missing-table" }
  | { status: "failed" };

export async function insertLiveShare(input: {
  token: string;
  signatureHash: string;
  title: string;
  ownerName: string;
  startPath: string;
  lockedMenus: LiveMenuKey[];
  // null = 만료 없음
  expiresInDays: number | null;
}): Promise<InsertLiveShareResult> {
  const supabase = await createServerSupabaseClient();
  const user = await getOwnerUser();
  if (!supabase || !user) {
    return { status: "unauthenticated" };
  }

  // 링크는 지금 쓰고 있는 학원 하나만 보여준다 (나중에 학원을 옮겨도 링크의 학원은 그대로)
  const workspace = await getActiveWorkspace();
  if (!workspace) {
    return { status: "no-workspace" };
  }

  const expiresAt =
    input.expiresInDays === null ? null : new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString();

  const { error } = await supabase.from("live_shares").insert({
    user_id: user.id,
    workspace_id: workspace.id,
    token: input.token,
    signature_hash: input.signatureHash,
    title: input.title,
    owner_name: input.ownerName,
    start_path: input.startPath,
    locked_menus: input.lockedMenus,
    expires_at: expiresAt,
  });

  if (error) {
    if (isMissingSchema(error)) {
      return { status: "missing-table" };
    }
    console.error("insertLiveShare error", { code: error.code });
    return { status: "failed" };
  }

  return { status: "ok", expiresAt };
}

export async function updateMyLiveShareLocks(id: string, lockedMenus: LiveMenuKey[]): Promise<"ok" | "failed"> {
  const supabase = await createServerSupabaseClient();
  const user = await getOwnerUser();
  if (!supabase || !user) {
    return "failed";
  }
  const { data, error } = await supabase
    .from("live_shares")
    .update({ locked_menus: lockedMenus })
    .eq("id", id)
    .eq("user_id", user.id)
    .select("id");
  if (error || !data || data.length === 0) {
    if (error) {
      console.error("updateMyLiveShareLocks error", { code: error.code });
    }
    return "failed";
  }
  return "ok";
}

export async function deleteMyLiveShare(id: string): Promise<"ok" | "failed"> {
  const supabase = await createServerSupabaseClient();
  const user = await getOwnerUser();
  if (!supabase || !user) {
    return "failed";
  }
  const { error } = await supabase.from("live_shares").delete().eq("id", id).eq("user_id", user.id);
  if (error) {
    console.error("deleteMyLiveShare error", { code: error.code });
    return "failed";
  }
  return "ok";
}
