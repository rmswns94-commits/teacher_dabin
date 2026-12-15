import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import type { LiveMenuKey } from "@/lib/share/live-menus";
import {
  checkLiveShareSession,
  createLiveViewerClient,
  LIVE_BLOCKED_COOKIE,
  LIVE_VIEWER_COOKIE,
  type LiveViewerSession,
} from "@/lib/share/live-session";

// 앱 둘러보기 링크(실시간 보기 전용)로 들어온 사람인가 — cookie의 토큰을 DB에서 확인한다.
// 유효하지 않으면(해제/만료/설정 없음) null이고, 평소처럼 로그인 사용자로 처리된다.
// 보기 모드에서는 로그인해 있더라도 링크 주인의 데이터를 읽기 전용으로 보여준다
// (공유한 본인이 자기 링크를 눌러 확인하는 경우 — 화면 위 [나가기]로 돌아간다).
export const getViewerSession = cache(async (): Promise<LiveViewerSession | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(LIVE_VIEWER_COOKIE)?.value;
  if (!token) {
    return null;
  }
  const check = await checkLiveShareSession(token);
  if (check.status === "error") {
    // 일시적 오류 — 로그인 사용자로 잘못 처리하지 않고 오류 화면(다시 시도)으로
    throw new Error("보기 링크를 확인하지 못했어요. 잠시 후 다시 시도해주세요.");
  }
  return check.status === "ok" ? check.session : null;
});

// 보기 모드에서 쓰기를 막았다는 표시 — 서버 액션 응답에 짧게 실어 보내 화면에 안내를 띄운다.
// (렌더 중에는 cookie를 쓸 수 없어 조용히 넘어간다)
async function markViewerWriteBlocked() {
  try {
    const cookieStore = await cookies();
    cookieStore.set(LIVE_BLOCKED_COOKIE, "1", { path: "/", maxAge: 60, sameSite: "lax" });
  } catch {
    // render phase — 무시
  }
}

// React cache(): 한 서버 요청 안에서 클라이언트 생성과 auth.getUser()를
// 각 1회로 dedupe한다. 여러 쿼리 헬퍼가 각각 auth를 왕복 호출하던
// 오버헤드를 없애는 것으로, 요청마다 여전히 토큰 검증은 수행된다.
export const createServerSupabaseClient = cache(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    return null;
  }

  // 보기 모드: 익명 + 서명 헤더 클라이언트 (읽기만 — 쓰기 요청은 보내지 않는다)
  const viewer = await getViewerSession();
  if (viewer) {
    return createLiveViewerClient(viewer, markViewerWriteBlocked);
  }

  const cookieStore = await cookies();

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Ignore cookie write failures in server actions / render phase.
        }
      },
    },
  });
});

// 실제로 로그인한 사용자 (보기 모드에서는 null) — 공유 링크 만들기·해제처럼
// 계정 주인만 할 수 있는 일에 쓴다.
export const getOwnerUser = cache(async (): Promise<User | null> => {
  if (await getViewerSession()) {
    return null;
  }
  return getServerUser();
});

// 화면 데이터를 읽을 "주인" — 로그인 사용자, 또는 보기 모드면 링크 주인(읽기 전용 가상 사용자).
// 기존 쿼리 헬퍼들이 user.id로 거르는 그대로 링크 주인 데이터를 읽게 된다.
export const getServerUser = cache(async (): Promise<User | null> => {
  const viewer = await getViewerSession();
  if (viewer) {
    return {
      id: viewer.ownerId,
      aud: "live-viewer",
      role: "anon",
      app_metadata: {},
      user_metadata: { display_name: viewer.ownerName || null },
      created_at: "",
    } satisfies User;
  }

  const supabase = await createServerSupabaseClient();

  if (!supabase) {
    return null;
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return null;
  }

  return user;
});

// 보기 모드(앱 둘러보기 링크)에서 막아야 하는 조회인가.
// - menu를 주면: 그 메뉴가 잠겨 있을 때만 막는다 (화면이 아니라 읽기용 서버 액션을 직접 부르는 경우까지)
// - menu가 없으면: 보기 모드에서는 항상 막는다 (작성/수정 화면에서만 쓰는 조회)
export async function isBlockedForViewer(menu?: LiveMenuKey): Promise<boolean> {
  const viewer = await getViewerSession();
  if (!viewer) {
    return false;
  }
  return menu === undefined || viewer.lockedMenus.includes(menu);
}

export async function requireUser() {
  const user = await getServerUser();

  if (!user) {
    redirect("/login");
  }

  return user;
}
