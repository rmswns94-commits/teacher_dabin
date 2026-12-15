import { NextResponse, type NextRequest } from "next/server";

import { salvageShareToken } from "@/lib/share/constants";
import { resolveLiveStartPath } from "@/lib/share/live-menus";
import { checkLiveShareSession, LIVE_VIEWER_COOKIE, LIVE_VIEWER_COOKIE_MAX_AGE } from "@/lib/share/live-session";

// 앱 둘러보기 링크 입구 — 링크가 유효하면 보는 사람 cookie(토큰)를 심고 첫 화면으로 보낸다.
// 이후로는 실제 앱 주소(/students 등)를 그대로 쓰고, proxy와 서버가 cookie로 보기 모드를 판단한다.
// 해제/만료/없는 링크는 구분하지 않고 같은 안내 화면으로 (토큰 존재 여부를 알려주지 않는다).

const NO_STORE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export async function GET(request: NextRequest, context: RouteContext<"/v/[token]">) {
  const { token } = await context.params;

  // 링크 뒤에 글자가 더 붙어 온 경우(주소가 두 번 이어 붙는 등) → 깨끗한 링크로
  const salvaged = salvageShareToken(token);
  if (salvaged) {
    return NextResponse.redirect(new URL(`/v/${salvaged}`, request.url), { headers: NO_STORE });
  }

  const check = await checkLiveShareSession(token);

  if (check.status === "error") {
    return new NextResponse("링크를 확인하지 못했어요. 잠시 후 다시 열어주세요.", {
      status: 503,
      headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8", "Retry-After": "5" },
    });
  }

  if (check.status === "invalid") {
    const ended = NextResponse.redirect(new URL("/v/ended", request.url), { headers: NO_STORE });
    ended.cookies.delete(LIVE_VIEWER_COOKIE);
    return ended;
  }

  const { session } = check;
  const start = resolveLiveStartPath(session.startPath, session.lockedMenus) ?? "/v/locked";
  const response = NextResponse.redirect(new URL(start, request.url), { headers: NO_STORE });
  response.cookies.set(LIVE_VIEWER_COOKIE, token, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:",
    sameSite: "lax",
    path: "/",
    maxAge: LIVE_VIEWER_COOKIE_MAX_AGE,
  });
  return response;
}
