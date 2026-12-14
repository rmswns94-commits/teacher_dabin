"use server";

import { revalidatePath } from "next/cache";

import { saveAcademySection } from "@/lib/supabase/queries/academy-info";
import {
  academySectionSchemas,
  academySectionValues,
  type AcademyInfo,
  type AcademySection,
} from "@/lib/validation/academy-info";

// 학원 정보 저장 — 영역(section) 단위. 한 영역을 저장해도 다른 영역은 그대로다.

type ActionResult = { error: string } | { success: true; value: AcademyInfo[AcademySection] };

export async function saveAcademySectionAction(
  section: AcademySection,
  value: unknown,
): Promise<ActionResult> {
  if (!academySectionValues.includes(section)) {
    return { error: "저장할 영역을 찾지 못했어요." };
  }

  const parsed = academySectionSchemas[section].safeParse(value);

  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "입력 내용을 다시 확인해주세요." };
  }

  try {
    await saveAcademySection(section, parsed.data as AcademyInfo[typeof section]);
  } catch (error) {
    return {
      error: error instanceof Error && error.message ? error.message : "학원 정보를 저장하지 못했어요.",
    };
  }

  revalidatePath("/academy");
  // 빈 행을 걸러낸 최종 값을 돌려준다 — 화면이 저장된 그대로 다시 그린다.
  return { success: true, value: parsed.data };
}
