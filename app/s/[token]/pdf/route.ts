import type { NextRequest } from "next/server";

import { toDateString } from "@/lib/dates";
import { contentDisposition, isPdfFormat, pdfFileName } from "@/lib/share/constants";
import {
  buildShareUnavailableDocument,
  buildSharePdfDocument,
  SHARE_VIEW_CSP,
} from "@/lib/share/document";
import { renderSnapshotPdf } from "@/lib/share/pdf";
import { getPublicSharedPage } from "@/lib/supabase/queries/shared-pages";

// 공유 링크를 받은 사람용 PDF 받기 — /s/<token>/pdf?format=a4|long (기본 a4).
// 링크가 유효할 때만 만들어지고, 내용은 링크와 같은 스냅샷이다.

export const maxDuration = 60;

export async function GET(request: NextRequest, context: RouteContext<"/s/[token]/pdf">) {
  const { token } = await context.params;
  const formatParam = request.nextUrl.searchParams.get("format");
  const format = isPdfFormat(formatParam) ? formatParam : "a4";

  const page = await getPublicSharedPage(token);
  if (!page) {
    return new Response(buildShareUnavailableDocument(), {
      status: 404,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": SHARE_VIEW_CSP,
        "X-Robots-Tag": "noindex, nofollow",
        "Cache-Control": "private, no-store",
      },
    });
  }

  try {
    const pdf = await renderSnapshotPdf(buildSharePdfDocument(page), {
      format,
      captureWidth: page.captureWidth,
    });
    return new Response(Buffer.from(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": contentDisposition(
          "attachment",
          pdfFileName(page.title, toDateString(new Date(page.createdAt)), format),
        ),
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("shared page pdf render error", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return new Response("PDF를 만들지 못했어요. 잠시 후 다시 시도해주세요.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
