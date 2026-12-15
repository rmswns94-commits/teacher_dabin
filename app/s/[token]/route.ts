import type { NextRequest } from "next/server";

import { salvageShareToken } from "@/lib/share/constants";
import {
  buildShareUnavailableDocument,
  buildShareViewDocument,
  SHARE_VIEW_CSP,
} from "@/lib/share/document";
import { getPublicSharedPage } from "@/lib/supabase/queries/shared-pages";

// 보기 전용 공유 페이지 — 로그인 없이 열린다. 저장된 스냅샷(정화된 HTML)만 보여주고,
// CSP로 스크립트·폼·외부 요청을 막고 sandbox로 앱 세션과 분리한다 → 볼 수만 있고 수정할 방법이 없다.
// 해제/만료는 즉시 반영되도록 캐시하지 않는다.

const BASE_HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": SHARE_VIEW_CSP,
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cache-Control": "private, no-store",
};

export async function GET(request: NextRequest, context: RouteContext<"/s/[token]">) {
  const { token } = await context.params;

  // 링크 뒤에 글자가 더 붙어 온 경우(주소가 두 번 이어 붙는 등) → 깨끗한 링크로
  const salvaged = salvageShareToken(token);
  if (salvaged) {
    return Response.redirect(new URL(`/s/${salvaged}`, request.url), 307);
  }

  const page = await getPublicSharedPage(token);

  if (!page) {
    return new Response(buildShareUnavailableDocument(), { status: 404, headers: BASE_HEADERS });
  }

  return new Response(buildShareViewDocument(page, { token, expiresAt: page.expiresAt }), {
    status: 200,
    headers: BASE_HEADERS,
  });
}
