import { NextResponse, type NextRequest } from "next/server";

import { isShareToken, salvageShareToken } from "@/lib/share/constants";

// 링크 뒤에 "/"가 들어간 글자가 붙어 온 경우 — 예: 같은 주소가 두 번 이어 붙은
// /v/<토큰>https://…/v/<토큰> — 앞의 토큰만 살려 링크 입구(/v/<토큰>)로 보낸다.
const NO_STORE = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export async function GET(request: NextRequest, context: RouteContext<"/v/[token]/[...rest]">) {
  const { token } = await context.params;
  const clean = isShareToken(token) ? token : salvageShareToken(token);
  return NextResponse.redirect(new URL(clean ? `/v/${clean}` : "/v/ended", request.url), { headers: NO_STORE });
}
