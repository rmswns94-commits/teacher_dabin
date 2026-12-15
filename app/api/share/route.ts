import { randomBytes } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import { createLinkRequestSchema, prepareSnapshot } from "@/lib/share/snapshot-payload";
import { getOwnerUser } from "@/lib/supabase/server";
import { insertSharedPage, SHARED_PAGES_MIGRATION_MESSAGE } from "@/lib/supabase/queries/shared-pages";

// 보기 전용 링크 만들기 — 로그인한 교사만. 스냅샷을 정화해 저장하고 토큰을 돌려준다.
// (링크 URL은 브라우저가 자기 origin으로 조립한다: <origin>/s/<token>)

const MAX_REQUEST_BYTES = 4_400_000; // Vercel 요청 본문 한도(4.5MB) 바로 아래

function errorResponse(status: number, message: string) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  // 보기 전용 링크로 들어온 사람(보기 모드)은 공유를 만들 수 없다 — 실제 로그인한 본인만
  const user = await getOwnerUser();
  if (!user) {
    return errorResponse(401, "로그인이 필요해요. 다시 로그인한 뒤 시도해주세요.");
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_REQUEST_BYTES) {
    return errorResponse(413, "화면 내용이 너무 커서 공유할 수 없어요. 내용을 접거나 나눠서 공유해주세요.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "공유할 화면을 읽지 못했어요. 다시 시도해주세요.");
  }

  const parsed = createLinkRequestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, "공유할 화면을 읽지 못했어요. 다시 시도해주세요.");
  }

  const prepared = prepareSnapshot(parsed.data);
  if (!prepared.ok) {
    return errorResponse(
      prepared.reason === "too-large" ? 413 : 400,
      prepared.reason === "too-large"
        ? "화면 내용이 너무 커서 공유할 수 없어요. 내용을 접거나 나눠서 공유해주세요."
        : "공유할 내용이 없어요.",
    );
  }

  const token = randomBytes(24).toString("base64url");
  const result = await insertSharedPage({
    token,
    snapshot: prepared.snapshot,
    expiresInDays: parsed.data.expiresInDays,
  });

  if (result.status === "unauthenticated") {
    return errorResponse(401, "로그인이 필요해요. 다시 로그인한 뒤 시도해주세요.");
  }
  if (result.status === "missing-table") {
    return errorResponse(503, SHARED_PAGES_MIGRATION_MESSAGE);
  }
  if (result.status === "failed") {
    return errorResponse(500, "링크를 만들지 못했어요. 잠시 후 다시 시도해주세요.");
  }

  return NextResponse.json(
    { token, expiresAt: result.expiresAt, title: prepared.snapshot.title },
    { headers: { "Cache-Control": "no-store" } },
  );
}
