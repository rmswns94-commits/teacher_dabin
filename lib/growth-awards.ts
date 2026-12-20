// 성장노트 "이번 기간의 왕" 2종 — 반 학생끼리 비교 (DERIVED ONLY, DB 저장 없음, 기간을 열 때마다 source 데이터로 재계산).
//
//   🚀 도약왕  학습 실행률(숙제+복습)의 직전 기간 대비 향상(%p, 양수만)
//   ✨ 만점왕  그 달 단어시험 연속 만점 달성 횟수 (3연속 + 5연속) — 월 결산형:
//              월간 보기는 선택한 달, 주간 보기는 그 달 말일이 든 주(월말 주)에만 그 달 전체 결과로 선정.
//              연속 만점 계산은 lib/vocabulary-streak (완료된 일지의 단어시험만, 달이 바뀌어도 이어짐)
//
// 출석·숙제·복습처럼 "기준을 넘으면 누구나" 받는 상은 성장왕(lib/growth)이다 — 같은 지표로 왕을 또 주지 않는다.
// 이 파일은 숙제왕(성장왕)의 배정 숙제 집계(periodHomeworkFor)도 함께 둔다: 도약왕과 같은 귀속/완료 규칙을 쓰므로.
//
// 원칙:
// - Winner 선정과 근거(evidence) 표시는 같은 normalized metric 객체를 쓴다 (따로 재계산 금지).
// - 비교는 반올림된 % 가 아니라 분수(num/den) cross-multiply — 부동소수 오차로 승자가 갈리지 않는다.
// - 동점은 전부 winner (이름/id/개수로 한 명 고르기 금지). eligible 0명 또는 최고 점수가 0이면 winner 없음.
// - 모든 날짜는 KST date-only 문자열(YYYY-MM-DD) 비교. 숙제 완료 시각은 kstDateOfTimestamp로 KST 날짜화.

import type { PeriodHomework } from "@/lib/growth";
import type { GrowthViewMode } from "@/lib/growth-note";
import { kstDateOfTimestamp } from "@/lib/preparation";

export type GrowthAwardKey = "improvement" | "vocabPerfect";

export const growthAwardKeys: readonly GrowthAwardKey[] = ["improvement", "vocabPerfect"];

// 월 결산형 왕 — 주간 보기에서는 월말 주에만 선정 (그 외 주는 카드만 두고 "월말에 선정" 안내)
export const monthlyGrowthAwards: ReadonlySet<GrowthAwardKey> = new Set(["vocabPerfect"]);

export const growthAwardMeta: Record<GrowthAwardKey, { emoji: string; label: string; description: string }> = {
  improvement: { emoji: "🚀", label: "도약왕", description: "이전 기간보다 숙제·복습 수행률이 가장 많이 오른 학생" },
  vocabPerfect: { emoji: "✨", label: "만점왕", description: "한 달 동안 단어시험 연속 만점을 가장 많이 달성한 학생" },
};

// ---- Eligibility minimums (주/월별 최소 표본 — 컴포넌트에 숫자 하드코딩 금지) ----
export type GrowthAwardMinimums = {
  improvementPrevious: number;
  improvementCurrent: number;
  vocabPerfectAchievements: number;
};

export function getGrowthAwardMinimums(mode: GrowthViewMode): GrowthAwardMinimums {
  if (mode === "month") {
    return { improvementPrevious: 6, improvementCurrent: 6, vocabPerfectAchievements: 1 };
  }
  return { improvementPrevious: 3, improvementCurrent: 3, vocabPerfectAchievements: 1 };
}

// 근거 패널의 "선정 기준" 한 줄
export function growthAwardMinimumLabel(key: GrowthAwardKey, mode: GrowthViewMode): string {
  const min = getGrowthAwardMinimums(mode);
  switch (key) {
    case "improvement":
      return `이전 기간·이번 기간 각각 숙제+복습 기록 ${min.improvementPrevious}개 이상`;
    case "vocabPerfect":
      return `한 달 단어시험 3연속 만점 ${min.vocabPerfectAchievements}번 이상 (월말 결산)`;
  }
}

// ---- 정확한 비교용 분수 ----
export type Fraction = { num: number; den: number };

export function compareFractions(a: Fraction, b: Fraction): number {
  const left = a.num * b.den;
  const right = b.num * a.den;
  return left === right ? 0 : left > right ? 1 : -1;
}

export function fractionPercent(fraction: Fraction | null): number | null {
  if (!fraction || fraction.den === 0) {
    return null;
  }
  return (fraction.num / fraction.den) * 100;
}

// "100%", "83.3%", "75%" — 표시 단계에서만 반올림 (소수 1자리, 불필요한 .0 제거)
export function formatPercent(value: number | null): string {
  if (value === null) {
    return "–";
  }
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

// "+27.5%p" / "-10%p"
export function formatPointDelta(points: number): string {
  const rounded = Math.round(points * 10) / 10;
  const text = Number.isInteger(rounded) ? String(Math.abs(rounded)) : Math.abs(rounded).toFixed(1);
  return `${rounded >= 0 ? "+" : "-"}${text}%p`;
}

// ---- 입력 (배치 조회 row → 최소 필드) ----
export type AwardLessonRecord = {
  studentId: string;
  classDate: string; // KST date-only
  onlineReviewCompleted: boolean | null; // null = 미평가
};

export type AwardHomeworkRecord = {
  id: string;
  dueDate: string; // canonical effective due date (date-only)
  completed: boolean;
  completedAt: string | null; // ISO timestamp (없으면 legacy 완료)
  assignedStudentId: string | null; // null = 그 수업의 공통 숙제
  // 공통 숙제 대상: 그 수업 일지에 기록이 있는 학생들 (현재 반 소속으로 과거를 재계산하지 않는다)
  attendeeStudentIds: readonly string[];
};

export type AwardPeriod = { start: string; end: string }; // end = effective end (이미 min(기간 끝, 오늘) 적용)

// 기간 종료 시점 기준 완료 판정: completed_at이 있으면 그 KST 날짜가 기간 안이어야 완료,
// legacy(completed=true, completed_at null)는 완료로 호환. 미래 완료는 "당시 미완료".
export function isHomeworkCompletedAsOf(record: Pick<AwardHomeworkRecord, "completed" | "completedAt">, periodEnd: string) {
  if (!record.completed) {
    return false;
  }
  if (!record.completedAt) {
    return true;
  }
  return kstDateOfTimestamp(record.completedAt) <= periodEnd;
}

export function homeworkAppliesToStudent(record: Pick<AwardHomeworkRecord, "assignedStudentId" | "attendeeStudentIds">, studentId: string) {
  return record.assignedStudentId
    ? record.assignedStudentId === studentId
    : record.attendeeStudentIds.includes(studentId);
}

function inPeriod(date: string, period: AwardPeriod) {
  return date >= period.start && date <= period.end;
}

// 숙제왕(성장왕) 입력 — 학생 1명의 기간 배정 숙제. canonical due date 기준 귀속, 학생에게 적용되는 숙제만
// (개인/다중 배정/공통-출석), 기간 끝(effective end) 기준 완료. 마감일 수는 서로 다른 due date 개수.
// 반 화면·학생 성장노트·학생 상세가 모두 이 함수 하나로 만든다.
export function periodHomeworkFor(
  studentId: string,
  records: readonly AwardHomeworkRecord[],
  period: AwardPeriod,
): PeriodHomework {
  const seen = new Set<string>();
  const dueDates = new Set<string>();
  let total = 0;
  let completed = 0;
  for (const record of records) {
    if (seen.has(record.id) || !inPeriod(record.dueDate, period) || !homeworkAppliesToStudent(record, studentId)) {
      continue;
    }
    seen.add(record.id);
    dueDates.add(record.dueDate);
    total += 1;
    if (isHomeworkCompletedAsOf(record, period.end)) {
      completed += 1;
    }
  }
  return { dueDates: dueDates.size, total, completed };
}

// ---- normalized metrics (winner 선정과 근거 표시가 공유) ----
export type StudentGrowthMetrics = {
  studentId: string;
  homework: { applicable: number; completed: number };
  review: { completed: number; evaluated: number };
  previous: {
    homework: { applicable: number; completed: number };
    review: { evaluated: number; completed: number };
  };
  // 단어 연속 만점 달성일 (시간순) — 결산 달 / 결산 달 끝까지의 전체 누적. 결산 달이 없으면(월초·월중 주) 빈 값
  vocabularyStreak: {
    monthThrees: string[];
    monthFives: string[];
    lifetimeThrees: number;
    lifetimeFives: number;
  };
};

export function buildStudentGrowthMetrics(input: {
  studentIds: readonly string[];
  lessons: readonly AwardLessonRecord[];
  homework: readonly AwardHomeworkRecord[];
  current: AwardPeriod;
  previous: AwardPeriod;
  // 만점왕 결산 달 (lib/growth-note wordKingMonthFor) — null이면 이 기간에는 만점왕을 선정하지 않는다
  vocabularyMonth: AwardPeriod | null;
  // 학생별 단어 연속 만점 달성일 전체 (lib/vocabulary-streak computeVocabularyStreak의 threes/fives)
  vocabularyStreaks?: ReadonlyMap<string, { threes: readonly string[]; fives: readonly string[] }>;
}): Map<string, StudentGrowthMetrics> {
  const map = new Map<string, StudentGrowthMetrics>();
  const month = input.vocabularyMonth;
  for (const studentId of input.studentIds) {
    const streak = input.vocabularyStreaks?.get(studentId);
    const upToEnd = (dates: readonly string[] | undefined) => (month ? (dates ?? []).filter((date) => date <= month.end) : []);
    const inMonth = (dates: readonly string[] | undefined) => (month ? upToEnd(dates).filter((date) => date >= month.start) : []);
    map.set(studentId, {
      studentId,
      homework: { applicable: 0, completed: 0 },
      review: { completed: 0, evaluated: 0 },
      previous: { homework: { applicable: 0, completed: 0 }, review: { evaluated: 0, completed: 0 } },
      vocabularyStreak: {
        monthThrees: inMonth(streak?.threes),
        monthFives: inMonth(streak?.fives),
        lifetimeThrees: upToEnd(streak?.threes).length,
        lifetimeFives: upToEnd(streak?.fives).length,
      },
    });
  }

  // 온라인 복습 — 수업 기록(class_date) 기준 귀속. 미래 수업/기간 밖은 제외. 미평가(null)는 분모 제외.
  for (const lesson of input.lessons) {
    const metrics = map.get(lesson.studentId);
    if (!metrics || lesson.onlineReviewCompleted === null) {
      continue;
    }
    const target = inPeriod(lesson.classDate, input.current)
      ? metrics.review
      : inPeriod(lesson.classDate, input.previous)
        ? metrics.previous.review
        : null;
    if (target) {
      target.evaluated += 1;
      if (lesson.onlineReviewCompleted) target.completed += 1;
    }
  }

  // 숙제 — canonical due date 기준 귀속, 학생에게 적용되는 숙제만 (개인/다중 배정/공통-출석)
  for (const record of input.homework) {
    const inCurrent = inPeriod(record.dueDate, input.current);
    const inPrevious = !inCurrent && inPeriod(record.dueDate, input.previous);
    if (!inCurrent && !inPrevious) {
      continue;
    }
    const completed = isHomeworkCompletedAsOf(record, inCurrent ? input.current.end : input.previous.end);
    const targets = record.assignedStudentId ? [record.assignedStudentId] : record.attendeeStudentIds;
    for (const studentId of new Set(targets)) {
      const metrics = map.get(studentId);
      if (!metrics) {
        continue;
      }
      const bucket = inCurrent ? metrics.homework : metrics.previous.homework;
      bucket.applicable += 1;
      if (completed) bucket.completed += 1;
    }
  }

  return map;
}

// ---- Evidence (표시용 — 숫자는 metrics에서 그대로) ----
export type GrowthAwardEvidence =
  | {
      kind: "improvement";
      previous: { success: number; total: number; percent: number | null };
      current: { success: number; total: number; percent: number | null };
      deltaPoints: number | null;
      currentHomework: { completed: number; applicable: number };
      currentReview: { completed: number; evaluated: number };
    }
  | {
      kind: "vocabPerfect";
      total: number; // 3연속 + 5연속 달성 횟수 (점수)
      threes: number;
      fives: number;
      lifetimeThrees: number;
      lifetimeFives: number;
      dates: { date: string; milestone: 3 | 5 }[];
    };

export type GrowthAwardMetric = {
  studentId: string;
  eligible: boolean;
  // eligible일 때만 의미 있는 정확한 점수 (winner 비교용)
  score: Fraction | null;
  evidence: GrowthAwardEvidence;
};

export type GrowthAwardResult = {
  key: GrowthAwardKey;
  winners: GrowthAwardMetric[];
  eligibleCount: number;
  // winner가 없는 이유 — 표시 문구 결정용
  emptyReason: "none" | "no_eligible" | "no_positive" | "monthly_only";
};

function rate(num: number, den: number): Fraction | null {
  return den > 0 ? { num, den } : null;
}

export function computeGrowthAwardMetric(
  key: GrowthAwardKey,
  metrics: StudentGrowthMetrics,
  min: GrowthAwardMinimums,
): GrowthAwardMetric {
  switch (key) {
    case "improvement": {
      const previousTotal = metrics.previous.homework.applicable + metrics.previous.review.evaluated;
      const previousSuccess = metrics.previous.homework.completed + metrics.previous.review.completed;
      const currentTotal = metrics.homework.applicable + metrics.review.evaluated;
      const currentSuccess = metrics.homework.completed + metrics.review.completed;
      const previous = rate(previousSuccess, previousTotal);
      const current = rate(currentSuccess, currentTotal);
      const eligible = previousTotal >= min.improvementPrevious && currentTotal >= min.improvementCurrent;
      // 향상 = current - previous (분수 차) — 정확 비교용. 표시는 %p로 반올림.
      const score =
        previous && current
          ? { num: current.num * previous.den - previous.num * current.den, den: current.den * previous.den }
          : null;
      const deltaPoints = score ? (score.num / score.den) * 100 : null;
      return {
        studentId: metrics.studentId,
        eligible,
        score,
        evidence: {
          kind: "improvement",
          previous: { success: previousSuccess, total: previousTotal, percent: fractionPercent(previous) },
          current: { success: currentSuccess, total: currentTotal, percent: fractionPercent(current) },
          deltaPoints,
          currentHomework: { completed: metrics.homework.completed, applicable: metrics.homework.applicable },
          currentReview: { completed: metrics.review.completed, evaluated: metrics.review.evaluated },
        },
      };
    }
    case "vocabPerfect": {
      // 점수 = 결산 달 연속 만점 달성 횟수 (3연속 + 5연속). 5회 연속 만점은 3연속 1번 + 5연속 1번으로 2번.
      // 0회는 후보 아님. 동점은 전부 winner (공통 규칙).
      const { monthThrees, monthFives, lifetimeThrees, lifetimeFives } = metrics.vocabularyStreak;
      const total = monthThrees.length + monthFives.length;
      const dates = [
        ...monthThrees.map((date) => ({ date, milestone: 3 as const })),
        ...monthFives.map((date) => ({ date, milestone: 5 as const })),
      ].sort((a, b) => a.date.localeCompare(b.date) || a.milestone - b.milestone);
      return {
        studentId: metrics.studentId,
        eligible: monthThrees.length >= min.vocabPerfectAchievements,
        score: { num: total, den: 1 },
        evidence: { kind: "vocabPerfect", total, threes: monthThrees.length, fives: monthFives.length, lifetimeThrees, lifetimeFives, dates },
      };
    }
  }
}

// eligible 학생 중 최고 점수 전원 (동점 전부). 최고 점수가 0 이하면 winner 없음.
export function computeGrowthAward(
  key: GrowthAwardKey,
  metricsList: readonly StudentGrowthMetrics[],
  min: GrowthAwardMinimums,
): GrowthAwardResult {
  const seen = new Set<string>();
  const candidates: GrowthAwardMetric[] = [];
  for (const metrics of metricsList) {
    if (seen.has(metrics.studentId)) {
      continue; // 같은 학생 중복 row → title +2 방지
    }
    seen.add(metrics.studentId);
    const metric = computeGrowthAwardMetric(key, metrics, min);
    if (metric.eligible && metric.score) {
      candidates.push(metric);
    }
  }
  if (candidates.length === 0) {
    return { key, winners: [], eligibleCount: 0, emptyReason: "no_eligible" };
  }
  let best: Fraction | null = null;
  for (const candidate of candidates) {
    if (!best || compareFractions(candidate.score!, best) > 0) {
      best = candidate.score!;
    }
  }
  if (!best || best.num <= 0) {
    return { key, winners: [], eligibleCount: candidates.length, emptyReason: "no_positive" };
  }
  return {
    key,
    winners: candidates.filter((candidate) => compareFractions(candidate.score!, best!) === 0),
    eligibleCount: candidates.length,
    emptyReason: "none",
  };
}

// vocabularyMonth: 만점왕 결산 달 (buildStudentGrowthMetrics에 넘긴 것과 같은 값). null이면 만점왕은 "월말에 선정".
export function computeGrowthAwards(
  metricsList: readonly StudentGrowthMetrics[],
  mode: GrowthViewMode,
  vocabularyMonth: AwardPeriod | null,
): Record<GrowthAwardKey, GrowthAwardResult> {
  const min = getGrowthAwardMinimums(mode);
  const out = {} as Record<GrowthAwardKey, GrowthAwardResult>;
  for (const key of growthAwardKeys) {
    out[key] =
      monthlyGrowthAwards.has(key) && !vocabularyMonth
        ? { key, winners: [], eligibleCount: 0, emptyReason: "monthly_only" }
        : computeGrowthAward(key, metricsList, min);
  }
  return out;
}

// 학생별 왕 목록 (왕중왕 count용 — award당 최대 1개, stable id 기준)
export function awardsWonByStudent(results: Record<GrowthAwardKey, GrowthAwardResult>): Map<string, GrowthAwardKey[]> {
  const map = new Map<string, GrowthAwardKey[]>();
  for (const key of growthAwardKeys) {
    for (const winner of results[key].winners) {
      const list = map.get(winner.studentId) ?? [];
      if (!list.includes(key)) {
        list.push(key);
      }
      map.set(winner.studentId, list);
    }
  }
  return map;
}

// winner 없음 안내 문구. monthLabel = 만점왕 결산 달 ("11월") — 월 결산형은 "이번 주"가 아니라 그 달로 말한다.
export function growthAwardEmptyText(
  key: GrowthAwardKey,
  reason: GrowthAwardResult["emptyReason"],
  mode: GrowthViewMode,
  monthLabel: string | null = null,
): string {
  const unit = mode === "month" ? "이번 달" : "이번 주";
  switch (key) {
    case "vocabPerfect":
      return reason === "monthly_only"
        ? `${growthAwardMeta[key].label}은 한 달 동안의 기록으로 월말에 선정돼요.`
        : `${monthLabel ?? unit}은 아직 단어시험 3연속 만점을 달성한 학생이 없어요.`;
    case "improvement":
      return reason === "no_positive"
        ? `${unit}은 이전 기간보다 학습 수행률이 오른 학생이 아직 없어요.`
        : `${unit}은 아직 이전 기간과 비교할 기록이 충분하지 않아요.`;
  }
}

// ---- 안내 카드 문구 ("이 왕은 무엇인가?" — winner 근거(왜 이 학생인가)와 역할 분리) ----
// 숫자는 전부 getGrowthAwardMinimums / growthAwardMinimumLabel에서 파생한다.
// 설명용 minimum을 따로 하드코딩하면 계산과 drift가 생기므로 금지.
export type GrowthAwardGuideItem = {
  key: GrowthAwardKey;
  emoji: string;
  label: string;
  primary: string; // 이 왕이 누구인지
  secondary: string; // 어떤 기준으로 계산하는지 (실제 알고리즘과 일치)
  minimum: string; // 최소 기록 기준 — growthAwardMinimumLabel 그대로 (근거 패널과 같은 문구)
};

function growthPeriodWords(mode: GrowthViewMode) {
  return mode === "month"
    ? { unit: "이번 달", previous: "지난달" }
    : { unit: "이번 주", previous: "지난주" };
}

export function growthAwardGuideItem(key: GrowthAwardKey, mode: GrowthViewMode): GrowthAwardGuideItem {
  const { unit, previous } = growthPeriodWords(mode);
  const base = { key, emoji: growthAwardMeta[key].emoji, label: growthAwardMeta[key].label, minimum: growthAwardMinimumLabel(key, mode) };
  switch (key) {
    case "improvement":
      return {
        ...base,
        primary: "이전 기간보다 학습 습관이 가장 많이 좋아진 학생이에요.",
        secondary: `${previous}보다 ${unit}의 숙제 · 온라인 복습 수행률이 얼마나 올랐는지 비교해요. 실제로 수행률이 오른 학생이 있을 때만 선정돼요.`,
      };
    case "vocabPerfect":
      return {
        ...base,
        primary: "한 달 동안 단어시험 연속 만점을 가장 많이 달성한 학생이에요.",
        secondary: `수업 기록을 완료한 단어시험만 순서대로 세요. 만점 3회 연속이면 1번, 5회 연속이면 1번 더 세고 0부터 다시 세요. 만점이 아닌 시험이 나오면 처음부터 다시 세고, 문법 · 독해 · 월말평가 · 재시험 점수는 끊지도 이어지지도 않아요. ${mode === "month" ? "선택한 달 결과를 보여줘요." : "주간 보기에서는 그 달 마지막 날이 들어 있는 주(월말 주)에만 한 달 전체 결과로 보여줘요."}`,
      };
  }
}

export function growthAwardGuideItems(mode: GrowthViewMode): GrowthAwardGuideItem[] {
  return growthAwardKeys.map((key) => growthAwardGuideItem(key, mode));
}

// 왕중왕 = 성장왕 + 왕 합산 최다 (동점 전원, 전원 0개면 없음) — lib/growth-note의 isKingOfKings와 동일 의미.
// 성장왕/왕 개수에 포함되지 않는 별도 종합 타이틀.
export function growthAwardGuideKingText(mode: GrowthViewMode): string {
  const { unit } = growthPeriodWords(mode);
  return `${unit} 받은 성장왕과 왕을 모두 더해 가장 많이 받은 학생이에요. 동점이면 모두 함께 왕중왕이 되고, 아무도 받지 못했다면 왕중왕도 없어요.`;
}

// 공통 선정 정책 — 3개 이내
export function growthAwardGuideNotes(): readonly string[] {
  return [
    "성장왕은 반 친구와 비교하지 않아요. 기준을 넘긴 학생은 모두 받아요. 기록이 너무 적으면 100%여도 받지 않아요.",
    "왕은 반 학생끼리 비교해요. 점수가 같으면 여러 학생이 함께 왕이 돼요.",
    "평가하지 않은 항목은 계산에서 제외되고, 오늘까지의 기록만 봐요. 마감일이 지나지 않은 숙제는 계산하지 않아요.",
  ];
}
