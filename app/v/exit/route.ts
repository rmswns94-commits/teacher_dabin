import { NextResponse, type NextRequest } from "next/server";

import { LIVE_BLOCKED_COOKIE, LIVE_VIEWER_COOKIE } from "@/lib/share/live-session";

// 보기 모드 끝내기 — 보는 사람 cookie를 지우고 첫 화면으로 (로그인해 있으면 proxy가 내 앱으로 보낸다).
export function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/", request.url), {
    headers: { "Cache-Control": "private, no-store" },
  });
  response.cookies.delete(LIVE_VIEWER_COOKIE);
  response.cookies.delete(LIVE_BLOCKED_COOKIE);
  return response;
}
