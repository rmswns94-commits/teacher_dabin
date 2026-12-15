import type { NextRequest } from "next/server";

import { serveTeachingFile } from "@/lib/teaching-methods/file-route";

// 수업 방식 페이지의 첨부 파일 열기·다운로드 (lib/teaching-methods/file-route.ts)
export async function GET(request: NextRequest, { params }: { params: Promise<{ pageId: string; fileId: string }> }) {
  return serveTeachingFile(request, params, "methods");
}
