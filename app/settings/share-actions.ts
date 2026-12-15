"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getOwnerUser } from "@/lib/supabase/server";
import { deleteMySharedPage } from "@/lib/supabase/queries/shared-pages";

// 공유한 보기 전용 링크 해제 = row 삭제. 삭제 즉시 링크는 "볼 수 없는 링크"가 된다
// (공개 라우트는 캐시하지 않는다). 본인 링크만 지워진다 (RLS + user_id 조건).

const idSchema = z.string().uuid();

export async function revokeSharedPageAction(id: string): Promise<{ error: string } | { success: true }> {
  // 보기 전용 링크로 들어온 사람(보기 모드)은 해제할 수 없다
  if (!(await getOwnerUser())) {
    return { error: "로그인이 필요해요." };
  }
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return { error: "링크를 찾지 못했어요." };
  }
  const result = await deleteMySharedPage(parsed.data);
  if (result === "failed") {
    return { error: "링크를 해제하지 못했어요. 잠시 후 다시 시도해주세요." };
  }
  revalidatePath("/settings");
  return { success: true };
}
