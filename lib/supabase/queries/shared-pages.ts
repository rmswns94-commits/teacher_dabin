import { createClient } from "@supabase/supabase-js";

import type { PreparedSnapshot } from "@/lib/share/snapshot-payload";
import { isShareToken } from "@/lib/share/constants";
import { createServerSupabaseClient, getServerUser } from "@/lib/supabase/server";

// 보기 전용 공유 링크(shared_pages) 조회·저장.
// - 목록/생성/삭제는 로그인한 본인 것만 (RLS). 스냅샷 본문(HTML)은 목록에서 읽지 않는다.
// - 공개 열람은 익명 클라이언트로 get_shared_page(token) RPC만 호출한다 (테이블 직접 읽기 불가).
// - 학생 정보가 담긴 HTML이므로 오류 로그에는 코드만 남긴다.

// migration 미적용: 42P01/PGRST205(테이블 없음), PGRST202/42883(함수 없음)
const MISSING_CODES = new Set(["42P01", "PGRST205", "PGRST202", "42883"]);

function isMissingSchema(error: { code?: string } | null | undefined) {
  return Boolean(error?.code && MISSING_CODES.has(error.code));
}

export const SHARED_PAGES_MIGRATION_MESSAGE =
  "보기 전용 링크에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20261216000001_create_shared_pages.sql을 실행한 뒤 다시 시도해주세요. (예전에 실행했다면 최신 파일로 한 번 더 실행해주세요)";

// 만료 후 이 기간이 지난 내 링크는 새 링크를 만들 때 정리한다 (어차피 열람 불가 — 저장 공간만 차지).
// 만료 없는 링크(expires_at null)는 정리 대상이 아니다 — 해제해야만 지워진다.
const EXPIRED_RETENTION_DAYS = 30;

export type SharedPageSummary = {
  id: string;
  token: string;
  title: string;
  sourcePath: string;
  createdAt: string;
  // null = 만료 없음
  expiresAt: string | null;
};

export type SharedPagesListResult =
  | { status: "ok"; items: SharedPageSummary[] }
  | { status: "missing-table" }
  | { status: "failed" };

export async function listMySharedPages(): Promise<SharedPagesListResult> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();
  if (!supabase || !user) {
    return { status: "failed" };
  }

  const { data, error } = await supabase
    .from("shared_pages")
    .select("id, token, title, source_path, created_at, expires_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) {
    if (isMissingSchema(error)) {
      return { status: "missing-table" };
    }
    console.error("listMySharedPages error", { code: error.code });
    return { status: "failed" };
  }

  return {
    status: "ok",
    items: (data ?? []).map((row) => ({
      id: row.id,
      token: row.token,
      title: row.title,
      sourcePath: row.source_path,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
    })),
  };
}

export type InsertSharedPageResult =
  | { status: "ok"; expiresAt: string | null }
  | { status: "unauthenticated" }
  | { status: "missing-table" }
  | { status: "failed" };

export async function insertSharedPage(input: {
  token: string;
  snapshot: PreparedSnapshot;
  // null = 만료 없음
  expiresInDays: number | null;
}): Promise<InsertSharedPageResult> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();
  if (!supabase || !user) {
    return { status: "unauthenticated" };
  }

  const now = Date.now();
  const expiresAt =
    input.expiresInDays === null ? null : new Date(now + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString();
  const { snapshot } = input;

  const { error } = await supabase.from("shared_pages").insert({
    user_id: user.id,
    token: input.token,
    title: snapshot.title,
    source_path: snapshot.sourcePath,
    content_html: snapshot.contentHtml,
    css: snapshot.css,
    capture_width: snapshot.captureWidth,
    html_class: snapshot.htmlClass,
    body_class: snapshot.bodyClass,
    font_size: snapshot.fontSize,
    expires_at: expiresAt,
  });

  if (error) {
    // 23502: 만료 없는 링크(expires_at null) 지원 전의 migration만 적용된 DB — 같은 파일을 다시 실행하면 된다
    if (isMissingSchema(error) || (expiresAt === null && error.code === "23502")) {
      return { status: "missing-table" };
    }
    console.error("insertSharedPage error", { code: error.code });
    return { status: "failed" };
  }

  // 오래전에 만료된 내 링크 정리 — 실패해도 새 링크 생성에는 영향 없음
  const cutoff = new Date(now - EXPIRED_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const { error: cleanupError } = await supabase
    .from("shared_pages")
    .delete()
    .eq("user_id", user.id)
    .lt("expires_at", cutoff);
  if (cleanupError) {
    console.error("shared_pages cleanup error", { code: cleanupError.code });
  }

  return { status: "ok", expiresAt };
}

export async function deleteMySharedPage(id: string): Promise<"ok" | "failed"> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();
  if (!supabase || !user) {
    return "failed";
  }
  const { error } = await supabase.from("shared_pages").delete().eq("id", id).eq("user_id", user.id);
  if (error) {
    console.error("deleteMySharedPage error", { code: error.code });
    return "failed";
  }
  return "ok";
}

export type PublicSharedPage = {
  title: string;
  sourcePath: string;
  contentHtml: string;
  css: string;
  captureWidth: number;
  htmlClass: string;
  bodyClass: string;
  fontSize: "large" | "xlarge" | null;
  createdAt: string;
  expiresAt: string | null;
};

// 공개 열람 — 쿠키/세션 없이 익명 키로만 호출한다 (보는 사람이 로그인해 있어도 같은 결과).
export async function getPublicSharedPage(token: string): Promise<PublicSharedPage | null> {
  if (!isShareToken(token)) {
    return null;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return null;
  }

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.rpc("get_shared_page", { p_token: token });

  if (error) {
    if (!isMissingSchema(error)) {
      console.error("getPublicSharedPage error", { code: error.code });
    }
    return null;
  }

  const row = Array.isArray(data) ? data[0] : null;
  if (!row) {
    return null;
  }

  return {
    title: row.title,
    sourcePath: row.source_path,
    contentHtml: row.content_html,
    css: row.css,
    captureWidth: row.capture_width,
    htmlClass: row.html_class ?? "",
    bodyClass: row.body_class ?? "",
    fontSize: row.font_size === "large" || row.font_size === "xlarge" ? row.font_size : null,
    createdAt: row.created_at,
    expiresAt: row.expires_at ?? null,
  };
}
