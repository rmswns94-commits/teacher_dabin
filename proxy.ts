import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { isLivePathAllowed, liveMenuForPath, resolveLiveStartPath } from "@/lib/share/live-menus";
import {
  checkLiveShareSession,
  LIVE_VIEWER_COOKIE,
  LIVE_VIEWER_ENDED,
  LIVE_VIEWER_ENDED_MAX_AGE,
} from "@/lib/share/live-session";

const protectedRoutes = [
  "/dashboard",
  "/students",
  "/attendance",
  "/daily-logs",
  "/todos",
  "/makeups",
  "/retests",
  "/exams",
  "/question-sets",
  "/groups",
  "/growth-notes",
  "/pretty-words",
  "/reflections",
  "/academy",
  "/teaching-methods",
  "/settings",
  "/week",
];

// 로그인된 사용자가 오면 바로 앱으로 보내는 공개 경로.
// PWA start_url("/")·재접속 시 세션이 살아있는데도 랜딩/로그인 화면이 떠서
// "로그아웃된 것처럼" 보이던 문제를 여기서 해결한다.
// (reset-password는 recovery 세션도 authenticated라 제외 — 비밀번호 변경을 막으면 안 됨)
const authRedirectRoutes = ["/", "/login", "/signup"];

// 앱 둘러보기 링크(보기 전용)로 들어온 사람 — 로그인 확인 대신 링크 규칙으로 거른다.
// - 링크가 해제/만료됐으면 cookie를 "ended"로 바꾸고 안내 화면으로 — 백그라운드 요청이 먼저 알아채도
//   이후 앱 화면은 로그인 화면이 아니라 계속 안내 화면으로 간다
// - 로그인/가입 화면으로 "직접 이동"하면 보기 모드를 끝낸다 (본인 계정으로 돌아가기)
//   ※ 화면 안 링크의 미리 받기(prefetch)·RSC 요청으로는 cookie를 건드리지 않는다 — 로그인 화면의
//     [가입] 링크 prefetch 같은 백그라운드 요청이 방금 연 보기 모드를 끝내 버리지 않게.
// - DB 확인이 일시적으로 실패하면 보기 모드를 유지한 채 503 (네트워크 순간 오류로 쫓겨나지 않게)
// - 화면 이동(GET)과 서버 액션만 통과. 서버 액션의 쓰기는 서버 Supabase 클라이언트와 DB가 막는다
//   (읽기용 서버 액션 — 기록 더 보기 등 — 은 그대로 동작해야 해서 여기서 POST를 전부 막지 않는다).
// - 잠근 메뉴·설정·작성/수정 화면·내보내기는 잠금 안내 화면으로
async function handleViewerRequest(request: NextRequest, token: string): Promise<NextResponse | null> {
  const { pathname, searchParams } = request.nextUrl;
  const method = request.method.toUpperCase();
  const isServerAction = request.headers.has("next-action");
  // 주소창 이동·새로고침 같은 페이지 이동 요청인가 (RSC 요청·prefetch·서버 액션이 아님).
  // Next는 proxy에 넘기기 전에 rsc/next-router-prefetch 헤더를 지우므로, 브라우저가 붙이는
  // Sec-Fetch-Mode(navigate)로 판단한다. (Sec-Fetch-Dest는 안 된다 — PWA 서비스 워커가 페이지 이동을
  // fetch(request)로 다시 보내면 Chrome이 dest를 "empty"로 바꾼다.) 이 헤더가 없는 옛 브라우저는 Accept로.
  const fetchMode = request.headers.get("sec-fetch-mode");
  const isDocumentRequest =
    (method === "GET" || method === "HEAD") &&
    !isServerAction &&
    (fetchMode ? fetchMode === "navigate" : (request.headers.get("accept") ?? "").includes("text/html"));

  if (pathname === "/login" || pathname === "/signup") {
    if (!isDocumentRequest) {
      // 백그라운드 요청은 평소 흐름 그대로 (보기 모드 유지)
      return null;
    }
    const leave = NextResponse.redirect(request.nextUrl);
    leave.cookies.delete(LIVE_VIEWER_COOKIE);
    return leave;
  }

  if (token === LIVE_VIEWER_ENDED) {
    return NextResponse.redirect(new URL("/v/ended", request.url));
  }

  const check = await checkLiveShareSession(token);
  if (check.status === "error") {
    return new NextResponse("잠시 연결이 불안정해요. 잠시 후 다시 시도해주세요.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "5" },
    });
  }
  if (check.status === "invalid") {
    const ended = NextResponse.redirect(new URL("/v/ended", request.url));
    ended.cookies.set(LIVE_VIEWER_COOKIE, LIVE_VIEWER_ENDED, {
      httpOnly: true,
      secure: request.nextUrl.protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: LIVE_VIEWER_ENDED_MAX_AGE,
    });
    return ended;
  }
  const { session } = check;
  if (method !== "GET" && method !== "HEAD" && !isServerAction) {
    return new NextResponse("보기 전용 링크에서는 바꿀 수 없어요.", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  if (pathname === "/") {
    const start = resolveLiveStartPath(session.startPath, session.lockedMenus);
    return NextResponse.redirect(new URL(start ?? "/v/locked", request.url));
  }

  if (!isLivePathAllowed(pathname, session.lockedMenus)) {
    const locked = new URL("/v/locked", request.url);
    const menu = liveMenuForPath(pathname);
    if (menu && session.lockedMenus.includes(menu)) {
      locked.searchParams.set("menu", menu);
    }
    return NextResponse.redirect(locked);
  }

  // 바로 편집 상태로 여는 주소(?edit=1)는 보기 상태로
  if (searchParams.has("edit") && !isServerAction) {
    const view = request.nextUrl.clone();
    view.searchParams.delete("edit");
    return NextResponse.redirect(view);
  }

  const response = NextResponse.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  const viewerToken = request.cookies.get(LIVE_VIEWER_COOKIE)?.value;
  if (viewerToken) {
    const viewerResponse = await handleViewerRequest(request, viewerToken);
    if (viewerResponse) {
      return viewerResponse;
    }
  }
  const isProtectedRoute = protectedRoutes.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );
  const isAuthRedirectRoute = authRedirectRoutes.includes(pathname);

  if (!isProtectedRoute && !isAuthRedirectRoute) {
    return NextResponse.next();
  }

  const response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            request.cookies.set({ name, value, ...options });
            response.cookies.set({ name, value, ...options });
          });
        },
      },
    },
  );

  // getUser()가 만료된 access token을 refresh token으로 자동 갱신하고,
  // 갱신된 세션 cookie는 위 setAll을 통해 response에 실려 브라우저에 저장된다.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (isProtectedRoute && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirectTo", pathname);
    const redirect = NextResponse.redirect(loginUrl);
    // 갱신 시도에서 발생한 cookie 변경(만료 세션 정리 등)도 함께 전달
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  if (isAuthRedirectRoute && user) {
    // /login?redirectTo=... 로 왔던 경우 원래 가려던 보호 페이지로 복귀
    const redirectTo = request.nextUrl.searchParams.get("redirectTo");
    const target =
      pathname === "/login" && redirectTo?.startsWith("/") ? redirectTo : "/dashboard";
    const redirect = NextResponse.redirect(new URL(target, request.url));
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/signup",
    "/dashboard/:path*",
    "/students/:path*",
    "/attendance/:path*",
    "/daily-logs/:path*",
    "/todos/:path*",
    "/makeups/:path*",
    "/retests/:path*",
    "/exams/:path*",
    "/question-sets/:path*",
    "/groups/:path*",
    "/growth-notes/:path*",
    "/pretty-words/:path*",
    "/reflections/:path*",
    "/academy/:path*",
    "/teaching-methods/:path*",
    "/settings/:path*",
    "/week/:path*",
  ],
};
