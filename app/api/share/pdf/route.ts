import { NextResponse, type NextRequest } from "next/server";

import { todayDateString } from "@/lib/dates";
import { contentDisposition, pdfFileName } from "@/lib/share/constants";
import { buildSharePdfDocument } from "@/lib/share/document";
import { renderSnapshotPdf } from "@/lib/share/pdf";
import { pdfRequestSchema, prepareSnapshot } from "@/lib/share/snapshot-payload";
import { getOwnerUser } from "@/lib/supabase/server";

// PDF 만들기 (링크 없이 바로 파일) — 로그인한 교사만. 스냅샷은 저장하지 않는다.
// 헤드리스 Chrome 첫 실행(콜드 스타트)은 몇 초 걸릴 수 있다.

export const maxDuration = 60;

const MAX_REQUEST_BYTES = 4_400_000;

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  // 앱 둘러보기 링크로 들어온 사람(보기 모드)은 PDF를 만들 수 없다 — 실제 로그인한 본인만
  const user = await getOwnerUser();
  if (!user) {
    return errorResponse(401, "로그인이 필요해요. 다시 로그인한 뒤 시도해주세요.");
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_REQUEST_BYTES) {
    return errorResponse(413, "화면 내용이 너무 커서 PDF로 만들 수 없어요. 내용을 접거나 나눠서 만들어주세요.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "PDF로 만들 화면을 읽지 못했어요. 다시 시도해주세요.");
  }

  const parsed = pdfRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, "PDF로 만들 화면을 읽지 못했어요. 다시 시도해주세요.");
  }

  const prepared = prepareSnapshot(parsed.data);
  if (!prepared.ok) {
    return errorResponse(
      prepared.reason === "too-large" ? 413 : 400,
      prepared.reason === "too-large"
        ? "화면 내용이 너무 커서 PDF로 만들 수 없어요. 내용을 접거나 나눠서 만들어주세요."
        : "PDF로 만들 내용이 없어요.",
    );
  }

  const { snapshot } = prepared;
  try {
    const pdf = await renderSnapshotPdf(
      buildSharePdfDocument({ ...snapshot, createdAt: new Date().toISOString() }),
      { format: parsed.data.format, captureWidth: snapshot.captureWidth },
    );
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(
          "attachment",
          pdfFileName(snapshot.title, todayDateString(), parsed.data.format),
        ),
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("share pdf render error", { message: error instanceof Error ? error.message : "unknown" });
    return errorResponse(500, "PDF를 만들지 못했어요. 잠시 후 다시 시도해주세요.");
  }
}
