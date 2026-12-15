import type { NextRequest } from "next/server";

import { isShareToken, salvageShareToken } from "@/lib/share/constants";
import { buildShareUnavailableDocument, SHARE_VIEW_CSP } from "@/lib/share/document";

// 링크 뒤에 "/"가 들어간 글자가 붙어 온 경우 — 예: 같은 주소가 두 번 이어 붙은
// /s/<토큰>https://…/s/<토큰> — 앞의 토큰만 살려 공유 페이지(/s/<토큰>)로 보낸다.
// (/s/<토큰>/pdf 는 따로 있는 경로가 먼저 잡는다)
export async function GET(request: NextRequest, context: RouteContext<"/s/[token]/[...rest]">) {
  const { token } = await context.params;
  const clean = isShareToken(token) ? token : salvageShareToken(token);
  if (clean) {
    return Response.redirect(new URL(`/s/${clean}`, request.url), 307);
  }
  return new Response(buildShareUnavailableDocument(), {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": SHARE_VIEW_CSP,
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store",
    },
  });
}
