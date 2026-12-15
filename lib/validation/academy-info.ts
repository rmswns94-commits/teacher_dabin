import { z } from "zod";

// 학원 정보(노션 "학원 기본 정보 시트")의 입력 규칙 — 화면과 서버 action이 같은 스키마를 쓴다.
// 영역(section)마다 DB의 jsonb 컬럼 하나에 대응한다 (supabase/migrations/20261215000001_create_academy_profiles.sql).
// 입력 중에는 값을 다듬지 않는다 (한글 조합이 끊기지 않게) — trim은 저장할 때 여기서 한다.

export const ACADEMY_LABEL_MAX = 60;
export const ACADEMY_VALUE_MAX = 1000;
export const ACADEMY_TEXT_MAX = 3000;
export const ACADEMY_ROWS_MAX = 60;

const shortText = (max: number) => z.string().trim().max(max, `${max}자 이내로 입력해주세요.`);

// 기본 정보 / 출입 · 시설: "항목 이름 — 값" 한 줄씩. secret이면 화면에서 가려 보여준다.
export const academyKeyValueSchema = z.object({
  label: shortText(ACADEMY_LABEL_MAX),
  value: shortText(ACADEMY_VALUE_MAX),
  secret: z.boolean().default(false),
});

export const academyAccountSchema = z.object({
  site: shortText(ACADEMY_LABEL_MAX),
  purpose: shortText(ACADEMY_LABEL_MAX),
  loginId: shortText(200),
  password: shortText(200),
});

export const academyGradeRowSchema = z.object({
  grade: shortText(20),
  range: shortText(ACADEMY_LABEL_MAX),
  ratio: shortText(ACADEMY_LABEL_MAX),
});

export const academyGradeTableSchema = z.object({
  title: shortText(ACADEMY_LABEL_MAX),
  // 표 위의 규칙 설명 (여러 줄)
  rules: shortText(ACADEMY_TEXT_MAX),
  rows: z.array(academyGradeRowSchema).max(ACADEMY_ROWS_MAX),
  // 표 아래 메모 (미확인 사항 등)
  note: shortText(ACADEMY_TEXT_MAX),
});

export const academyProcedureSchema = z.object({
  title: shortText(ACADEMY_LABEL_MAX),
  // 한 줄에 한 단계 — 화면에서 줄 단위 목록으로 보여준다
  steps: shortText(ACADEMY_TEXT_MAX),
});

export type AcademyKeyValue = z.infer<typeof academyKeyValueSchema>;
export type AcademyAccount = z.infer<typeof academyAccountSchema>;
export type AcademyGradeRow = z.infer<typeof academyGradeRowSchema>;
export type AcademyGradeTable = z.infer<typeof academyGradeTableSchema>;
export type AcademyProcedure = z.infer<typeof academyProcedureSchema>;

// 빈 행(모든 칸이 비어 있음)은 저장할 때 버린다 — "항목 추가"만 누르고 안 쓴 줄이 남지 않게.
const nonEmptyKeyValue = (row: AcademyKeyValue) => Boolean(row.label || row.value);
const nonEmptyAccount = (row: AcademyAccount) =>
  Boolean(row.site || row.purpose || row.loginId || row.password);
const nonEmptyGradeRow = (row: AcademyGradeRow) => Boolean(row.grade || row.range || row.ratio);
const nonEmptyGradeTable = (table: AcademyGradeTable) =>
  Boolean(table.title || table.rules || table.note || table.rows.length > 0);
const nonEmptyProcedure = (item: AcademyProcedure) => Boolean(item.title || item.steps);

export const academySectionSchemas = {
  basics: z
    .array(academyKeyValueSchema)
    .max(ACADEMY_ROWS_MAX, "항목이 너무 많아요.")
    .transform((rows) => rows.filter(nonEmptyKeyValue)),
  facility: z
    .array(academyKeyValueSchema)
    .max(ACADEMY_ROWS_MAX, "항목이 너무 많아요.")
    .transform((rows) => rows.filter(nonEmptyKeyValue)),
  accounts: z
    .array(academyAccountSchema)
    .max(ACADEMY_ROWS_MAX, "항목이 너무 많아요.")
    .transform((rows) => rows.filter(nonEmptyAccount)),
  grade_tables: z
    .array(academyGradeTableSchema)
    .max(20, "등급표가 너무 많아요.")
    .transform((tables) =>
      tables
        .map((table) => ({ ...table, rows: table.rows.filter(nonEmptyGradeRow) }))
        .filter(nonEmptyGradeTable),
    ),
  procedures: z
    .array(academyProcedureSchema)
    .max(ACADEMY_ROWS_MAX, "항목이 너무 많아요.")
    .transform((items) => items.filter(nonEmptyProcedure)),
} as const;

export type AcademySection = keyof typeof academySectionSchemas;

export const academySectionValues = Object.keys(academySectionSchemas) as AcademySection[];

export type AcademyInfo = {
  basics: AcademyKeyValue[];
  facility: AcademyKeyValue[];
  accounts: AcademyAccount[];
  grade_tables: AcademyGradeTable[];
  procedures: AcademyProcedure[];
};

export const academySectionTitles: Record<AcademySection, string> = {
  basics: "기본 정보",
  facility: "출입 · 시설",
  accounts: "업무 사이트 · 계정",
  grade_tables: "평가 · 등급 기준",
  procedures: "데스크 · 행정 절차",
};

// 아직 한 번도 저장하지 않은 학원에 보여줄 빈 양식 (노션 시트의 항목 구성).
// 값은 비워 두고 항목 이름만 채운다 — 학원별 실제 값은 저장된 row에만 있다.
export function emptyAcademyInfo(): AcademyInfo {
  const kv = (label: string, secret = false): AcademyKeyValue => ({ label, value: "", secret });

  return {
    basics: [
      kv("학원명"),
      kv("주소"),
      kv("대표 전화"),
      kv("사업자번호"),
      kv("원장님 연락처"),
      kv("수업 운영 시간"),
      kv("급여일 · 정산 방식"),
      kv("휴원 · 휴가 규정"),
      kv("함께 근무하는 선생님"),
    ],
    facility: [
      kv("현관 비번", true),
      kv("학원 도어락", true),
      kv("화장실", true),
      kv("와이파이", true),
      kv("복합기 · 복사기"),
      kv("냉난방 · 자동문"),
    ],
    accounts: [],
    grade_tables: [],
    procedures: [],
  };
}

// DB에서 읽은 jsonb를 화면용 값으로 정리한다. 예전/수동 입력으로 모양이 어긋난 행은
// 버리지 않고 빈 칸으로 채워 보여준다 (데이터를 조용히 잃지 않게).
function str(value: unknown) {
  return typeof value === "string" ? value : value == null ? "" : String(value);
}

function arr(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
}

export function normalizeAcademyInfo(row: Partial<Record<AcademySection, unknown>>): AcademyInfo {
  const keyValues = (value: unknown) =>
    arr(value).map((item) => ({
      label: str(item.label),
      value: str(item.value),
      secret: item.secret === true,
    }));

  return {
    basics: keyValues(row.basics),
    facility: keyValues(row.facility),
    accounts: arr(row.accounts).map((item) => ({
      site: str(item.site),
      purpose: str(item.purpose),
      loginId: str(item.loginId),
      password: str(item.password),
    })),
    grade_tables: arr(row.grade_tables).map((item) => ({
      title: str(item.title),
      rules: str(item.rules),
      rows: arr(item.rows).map((gradeRow) => ({
        grade: str(gradeRow.grade),
        range: str(gradeRow.range),
        ratio: str(gradeRow.ratio),
      })),
      note: str(item.note),
    })),
    procedures: arr(row.procedures).map((item) => ({
      title: str(item.title),
      steps: str(item.steps),
    })),
  };
}
