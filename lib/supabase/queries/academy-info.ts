import { createServerSupabaseClient, getServerUser, getViewerSession } from "@/lib/supabase/server";
import {
  emptyAcademyInfo,
  normalizeAcademyInfo,
  type AcademyInfo,
  type AcademySection,
} from "@/lib/validation/academy-info";

// 학원 정보(학원 기본 정보 시트) 조회·저장.
// - 학원(workspace)당 row 하나. 현재 학원으로의 격리와 소유 확인은 RLS가 강제한다.
// - 비밀번호가 들어 있는 표라 오류 로그에 값/행을 남기지 않는다 (오류 코드만 기록).

// migration 미적용(테이블 없음) 코드: 42P01 undefined table / PGRST205 schema cache 없음
const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);

function isMissingTable(error: { code?: string } | null | undefined) {
  return Boolean(error?.code && MISSING_TABLE_CODES.has(error.code));
}

export const ACADEMY_INFO_MIGRATION_MESSAGE =
  "학원 정보에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20261215000001_create_academy_profiles.sql을 실행한 뒤 다시 시도해주세요.";

const COLUMNS = "basics, facility, accounts, grade_tables, procedures, updated_at";

// 앱 둘러보기 링크(보기 전용)로 볼 때는 비밀 항목 값과 계정 비밀번호를 서버에서 가린다
// — 원래 값은 보는 사람의 브라우저로 아예 보내지 않는다.
const MASKED_VALUE = "●●●●●●";

function maskAcademySecrets(info: AcademyInfo): AcademyInfo {
  const maskRow = <T extends { value: string; secret: boolean }>(row: T): T =>
    row.secret && row.value ? { ...row, value: MASKED_VALUE } : row;
  return {
    ...info,
    basics: info.basics.map(maskRow),
    facility: info.facility.map(maskRow),
    accounts: info.accounts.map((account) => (account.password ? { ...account, password: MASKED_VALUE } : account)),
  };
}

export type AcademyInfoResult =
  | { status: "ok"; info: AcademyInfo; saved: boolean; updatedAt: string | null }
  | { status: "missing-table" }
  | { status: "failed" };

export async function getCurrentAcademyInfo(): Promise<AcademyInfoResult> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return { status: "failed" };
  }

  // 현재 학원 row는 RLS(workspace_scope)가 하나로 좁힌다.
  const { data, error } = await supabase
    .from("academy_profiles")
    .select(COLUMNS)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    if (isMissingTable(error)) {
      return { status: "missing-table" };
    }
    console.error("getCurrentAcademyInfo error", { code: error.code });
    return { status: "failed" };
  }

  if (!data) {
    // 아직 저장한 적 없는 학원 — 노션 시트의 항목 이름만 있는 빈 양식
    return { status: "ok", info: emptyAcademyInfo(), saved: false, updatedAt: null };
  }

  const info = normalizeAcademyInfo(data);
  return {
    status: "ok",
    info: (await getViewerSession()) ? maskAcademySecrets(info) : info,
    saved: true,
    updatedAt: (data as { updated_at?: string }).updated_at ?? null,
  };
}

// 한 영역만 저장한다. 처음 저장이면 row를 만들고(workspace_id는 DB 기본값 = 현재 학원),
// 이미 있으면 그 영역 컬럼만 바꾼다 — 다른 영역은 건드리지 않는다.
export async function saveAcademySection<S extends AcademySection>(
  section: S,
  value: AcademyInfo[S],
) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("academy_profiles")
    .upsert({ user_id: user.id, [section]: value }, { onConflict: "workspace_id" });

  if (error) {
    if (isMissingTable(error)) {
      throw new Error(ACADEMY_INFO_MIGRATION_MESSAGE);
    }
    console.error("saveAcademySection error", { section, code: error.code });
    throw new Error("학원 정보를 저장하지 못했어요. 다시 시도해주세요.");
  }

  return true;
}
