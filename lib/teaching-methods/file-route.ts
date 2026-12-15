import { NextResponse, type NextRequest } from "next/server";

import { getTeachingFileUrl } from "@/lib/supabase/queries/teaching-methods";
import type { NotebookKey } from "@/lib/teaching-methods/notebooks";

// 노트 첨부 파일 열기·다운로드 — GET /{노트}/{페이지 id}/files/{파일 id}[?download=1]
// 권한을 확인한 뒤 Storage signed URL로 보낸다 (파일 바이트는 Vercel을 거치지 않는다 — 응답 크기 한도 회피).
// - 로그인 사용자: proxy가 로그인을 확인하고, RLS가 현재 학원으로 거른다.
// - 앱 둘러보기 링크: proxy가 경로로 메뉴 잠금을 확인하고(/teaching-methods → 수업 방식, /pretty-words → 교육 철학),
//   보기 전용 Supabase 클라이언트가 링크 주인의 데이터만 읽는다.
// 주소를 열 때마다 새로 서명하므로 페이지를 오래 열어 둬도 링크가 깨지지 않는다.

function notFound() {
  return new NextResponse("파일을 찾지 못했어요. 페이지에서 지워졌을 수 있어요.", {
    status: 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function serveTeachingFile(
  request: NextRequest,
  params: Promise<{ pageId: string; fileId: string }>,
  notebook: NotebookKey,
) {
  const { pageId, fileId } = await params;
  const download = request.nextUrl.searchParams.has("download");
  const result = await getTeachingFileUrl(pageId, fileId, notebook, { download });

  if (result.status === "not-found") {
    return notFound();
  }
  if (result.status === "failed") {
    return new NextResponse("파일을 열지 못했어요. 잠시 후 다시 시도해주세요.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "5" },
    });
  }

  const response = NextResponse.redirect(result.url, 302);
  // 서명 주소는 한 시간 뒤 만료 — 브라우저·중간 캐시가 이 이동을 기억하지 않게
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("Referrer-Policy", "no-referrer");
  return response;
}
