"use server";

import { randomBytes } from "node:crypto";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { MAX_SHARE_TITLE_LENGTH, SHARE_EXPIRY_OPTIONS } from "@/lib/share/constants";
import { LIVE_MENUS, normalizeLockedMenus, resolveLiveStartPath } from "@/lib/share/live-menus";
import { isLiveShareConfigured, liveShareSignature, liveShareSignatureHash } from "@/lib/share/live-session";
import { getDisplayName } from "@/lib/supabase/auth";
import { getOwnerUser } from "@/lib/supabase/server";
import {
  deleteMyLiveShare,
  insertLiveShare,
  LIVE_SHARES_MIGRATION_MESSAGE,
  updateMyLiveShareLocks,
} from "@/lib/supabase/queries/live-shares";

// 앱 둘러보기 링크(실시간 보기 전용) 만들기 / 잠금 메뉴 바꾸기 / 해제.
// 모두 실제 로그인한 본인만 (보기 모드에서는 거절).

const NOT_CONFIGURED_MESSAGE =
  "앱 둘러보기 링크를 쓰려면 서버 설정이 필요해요. Vercel 환경 변수에 SHARE_VIEW_SECRET(32자 이상)을 추가한 뒤 다시 배포해주세요.";
const ALL_LOCKED_MESSAGE = "적어도 메뉴 하나는 보여줘야 링크를 만들 수 있어요.";

const lockedMenusSchema = z.array(z.string()).max(LIVE_MENUS.length * 2);

const createSchema = z.object({
  title: z.string().trim().max(MAX_SHARE_TITLE_LENGTH * 4),
  startPath: z.string().max(300),
  lockedMenus: lockedMenusSchema,
  expiresInDays: z
    .number()
    .refine((value) => (SHARE_EXPIRY_OPTIONS as readonly (number | null)[]).includes(value))
    .nullable(),
});

export type CreateLiveShareResult = { error: string } | { token: string; expiresAt: string | null };

export async function createLiveShareAction(input: z.input<typeof createSchema>): Promise<CreateLiveShareResult> {
  const user = await getOwnerUser();
  if (!user) {
    return { error: "로그인이 필요해요. 다시 로그인한 뒤 시도해주세요." };
  }
  if (!isLiveShareConfigured()) {
    return { error: NOT_CONFIGURED_MESSAGE };
  }

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    return { error: "링크 설정을 읽지 못했어요. 다시 시도해주세요." };
  }

  const lockedMenus = normalizeLockedMenus(parsed.data.lockedMenus);
  const startPath = resolveLiveStartPath(parsed.data.startPath, lockedMenus);
  if (!startPath) {
    return { error: ALL_LOCKED_MESSAGE };
  }

  const token = randomBytes(24).toString("base64url");
  const signature = liveShareSignature(token);
  if (!signature) {
    return { error: NOT_CONFIGURED_MESSAGE };
  }

  const title = parsed.data.title.replace(/\s+/g, " ").trim().slice(0, MAX_SHARE_TITLE_LENGTH) || "강사 일지";
  const result = await insertLiveShare({
    token,
    signatureHash: liveShareSignatureHash(signature),
    title,
    ownerName: getDisplayName(user).slice(0, 60),
    startPath,
    lockedMenus,
    expiresInDays: parsed.data.expiresInDays,
  });

  if (result.status === "unauthenticated") {
    return { error: "로그인이 필요해요. 다시 로그인한 뒤 시도해주세요." };
  }
  if (result.status === "missing-table") {
    return { error: LIVE_SHARES_MIGRATION_MESSAGE };
  }
  if (result.status === "no-workspace") {
    return { error: "학원 정보를 찾지 못했어요. 새로고침한 뒤 다시 시도해주세요." };
  }
  if (result.status === "failed") {
    return { error: "링크를 만들지 못했어요. 잠시 후 다시 시도해주세요." };
  }

  revalidatePath("/settings");
  return { token, expiresAt: result.expiresAt };
}

const idSchema = z.string().uuid();

export async function updateLiveShareLocksAction(
  id: string,
  lockedMenusInput: string[],
): Promise<{ error: string } | { success: true }> {
  if (!(await getOwnerUser())) {
    return { error: "로그인이 필요해요." };
  }
  const parsedId = idSchema.safeParse(id);
  const parsedMenus = lockedMenusSchema.safeParse(lockedMenusInput);
  if (!parsedId.success || !parsedMenus.success) {
    return { error: "링크를 찾지 못했어요." };
  }
  const lockedMenus = normalizeLockedMenus(parsedMenus.data);
  if (lockedMenus.length >= LIVE_MENUS.length) {
    return { error: ALL_LOCKED_MESSAGE };
  }
  const result = await updateMyLiveShareLocks(parsedId.data, lockedMenus);
  if (result === "failed") {
    return { error: "잠금을 바꾸지 못했어요. 잠시 후 다시 시도해주세요." };
  }
  revalidatePath("/settings");
  return { success: true };
}

export async function revokeLiveShareAction(id: string): Promise<{ error: string } | { success: true }> {
  if (!(await getOwnerUser())) {
    return { error: "로그인이 필요해요." };
  }
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return { error: "링크를 찾지 못했어요." };
  }
  const result = await deleteMyLiveShare(parsed.data);
  if (result === "failed") {
    return { error: "링크를 해제하지 못했어요. 잠시 후 다시 시도해주세요." };
  }
  revalidatePath("/settings");
  return { success: true };
}
