import { buildShareRetiredDocument } from "@/lib/share/document";

// 예전 보기 전용 화면 링크(/s/<token>, /s/<token>/pdf 등)는 기능이 없어졌다 — DB를 보지 않고
// 언제나 "더 이상 볼 수 없어요" 안내만 돌려준다. 지금 공유는 앱 둘러보기 링크(/v/...)와 PDF 파일뿐이다.

const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy":
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "public, max-age=3600",
};

export function GET() {
  return new Response(buildShareRetiredDocument(), { status: 410, headers: HEADERS });
}
