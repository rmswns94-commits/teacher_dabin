// 학생별 시험 성장 그래프 — 확정(completed) 수업일지의 시험 결과에서 매번 계산하는 파생 데이터 (DB 저장 없음).
//
// - 대상: 학생의 전체 반 기록 (stable student id 기준 — 반을 옮겨도 이어진다). 단어왕·연속 만점과 같은 범위.
// - 시험 1개 = 점 1개. 한 수업에 같은 종류 시험이 여러 개면 각각 따로 (identity = 일지 id + 시험 id — 레거시
//   "vocabulary" 같은 id가 수업마다 반복되므로 시험 id만으로는 구분하지 않는다).
// - 비율: 개수 = 맞은 개수 ÷ 총 문항, 점수 = 점수 ÷ 만점 (× 100, 중간 반올림 없음 — 표시할 때만 소수 첫째 자리).
// - 0점은 포함, 미입력(null)·결석은 제외. 시험이 없는 날/주를 0%로 만들지 않는다.
// - 평균 = 개별 시험 비율의 산술평균 (문항 수 가중 없음). 주차/주간/월간/요약이 모두 averagePercent 하나를 쓴다.
// - 단어 통과율·만점·연속 만점은 lib/vocabulary-streak의 기존 helper를 그대로 쓴다 (성장노트 만점왕과 같은 결과).
import { addDaysStr, dayOfWeekOf } from "@/lib/calendar";
import {
  assessmentMeta,
  assessmentOrdinals,
  lessonAssessmentsOf,
  studentScoreFor,
  type AssessmentCategory,
  type AssessmentScoringMode,
} from "@/lib/assessments";
import { growthPeriodRange, shiftGrowthAnchor, type GrowthViewMode } from "@/lib/growth-note";
import {
  compareVocabularyTests,
  computeVocabularyStreak,
  countInPeriod,
  vocabularyPassStats,
  vocabularyTestsOf,
  type VocabularyHistoryRow,
  type VocabularyTest,
} from "@/lib/vocabulary-streak";

export type GrowthRange = { start: string; end: string };

// 그래프의 시험 1회 (브라우저로 보내는 최소 필드 — 이미 실제 본 순서로 정렬돼 있다)
export type GrowthTest = {
  key: string; // `${daily_log_id}:${assessment id}` — 시험 identity (레거시 id 중복 대비 복합 키)
  category: AssessmentCategory;
  date: string; // 수업일 (KST date-only)
  name: string; // "단어시험" / "단어시험 2" (같은 수업에 같은 종류가 여러 개일 때만 번호)
  scoring: AssessmentScoringMode;
  value: number; // 맞은 개수 또는 점수 (저장값 그대로)
  total: number; // 총 문항 또는 만점
  percent: number; // value / total × 100 (반올림 없음)
  retest: boolean; // 개수 방식의 [재시험 필요] 표시 — 단어시험 통과 = !retest
};

// 단어 통과/연속 만점 계산용 — lib/vocabulary-streak의 VocabularyTest에서 필요한 필드만 (순서 그대로)
export type GrowthVocabularyTest = Pick<VocabularyTest, "date" | "perfect" | "passed">;

export type AssessmentGrowthData = {
  // false = 조회 중 일부 page가 실패 — 부분 데이터를 정상 통계로 보여주지 않는다
  complete: boolean;
  today: string;
  tests: GrowthTest[];
  vocabularyTests: GrowthVocabularyTest[];
  // 종류별로 그래프에서 뺀 비정상 기록 수 (맞은 개수/점수 > 총 문항/만점) — 있을 때만 화면에 안내
  excluded: Partial<Record<AssessmentCategory, number>>;
};

// 완료된 수업일지 row들 → 한 학생의 시험 결과 (실제 본 순서: 수업일 → 일지 생성 순서 → 일지 id → 시험 목록 순서).
// 결석·미입력 제외, 0점 포함. 맞은 개수/점수가 총 문항/만점보다 큰 비정상 기록은 비율을 만들 수 없어 제외한다
// (저장값을 고치거나 잘라내지 않는다 — 110%를 100%로 보정하지 않음).
export function growthTestsOf(rows: readonly VocabularyHistoryRow[], studentId: string): GrowthTest[] {
  return collectGrowthTests(rows, studentId).tests;
}

function collectGrowthTests(rows: readonly VocabularyHistoryRow[], studentId: string) {
  const collected: { test: GrowthTest; date: string; logOrder: string; logId: string; index: number }[] = [];
  const excluded: Partial<Record<AssessmentCategory, number>> = {};
  for (const row of rows) {
    if (row.student_id !== studentId || row.attendance === "absent") {
      continue;
    }
    const assessments = lessonAssessmentsOf(row);
    const naming = assessmentOrdinals(assessments);
    assessments.forEach((assessment, index) => {
      const score = studentScoreFor(row, assessment);
      if (!score) {
        return;
      }
      if (score.value > assessment.total) {
        excluded[assessment.category] = (excluded[assessment.category] ?? 0) + 1;
        return;
      }
      collected.push({
        date: row.class_date,
        logOrder: row.log_created_at ?? "",
        logId: row.daily_log_id,
        index,
        test: {
          key: `${row.daily_log_id}:${assessment.id}`,
          category: assessment.category,
          date: row.class_date,
          name: naming(assessment).name,
          scoring: assessment.scoring,
          value: score.value,
          total: assessment.total,
          percent: (score.value / assessment.total) * 100,
          retest: score.retest,
        },
      });
    });
  }
  // 단어 연속 만점과 같은 순서 키 (수업일 → 일지 생성 순서 → 일지 id → 시험 목록 순서)
  collected.sort(compareVocabularyTests);
  return { tests: collected.map((item) => item.test), excluded };
}

// 서버에서 1회 — 학생 1명의 확정 이력 row → 브라우저로 보낼 최소 데이터 (일지 전체 객체를 보내지 않는다).
// 오늘(KST) 이후 날짜의 기록은 넣지 않는다 (미래 시험 제외). 단어 통과/연속 만점은 기존 vocabularyTestsOf 결과 그대로.
export function buildAssessmentGrowthData(
  rows: readonly VocabularyHistoryRow[],
  studentId: string,
  today: string,
  complete: boolean,
): AssessmentGrowthData {
  const upToToday = rows.filter((row) => row.class_date <= today);
  const { tests, excluded } = collectGrowthTests(upToToday, studentId);
  return {
    complete,
    today,
    tests,
    vocabularyTests: (vocabularyTestsOf(upToToday).get(studentId) ?? []).map((test) => ({
      date: test.date,
      perfect: test.perfect,
      passed: test.passed,
    })),
    excluded,
  };
}

export function inRange<T extends { date: string }>(items: readonly T[], range: GrowthRange): T[] {
  return items.filter((item) => item.date >= range.start && item.date <= range.end);
}

// 평균 = 개별 시험 비율의 산술평균 (canonical — 주간/월간/주차/비교 모두 이 함수)
export function averagePercent(tests: readonly Pick<GrowthTest, "percent">[]): number | null {
  if (tests.length === 0) {
    return null;
  }
  return tests.reduce((sum, test) => sum + test.percent, 0) / tests.length;
}

export type GrowthSummary = { count: number; average: number | null; best: number | null; perfect: number };

export function summarizeTests(tests: readonly GrowthTest[]): GrowthSummary {
  return {
    count: tests.length,
    average: averagePercent(tests),
    best: tests.length > 0 ? Math.max(...tests.map((test) => test.percent)) : null,
    perfect: tests.filter((test) => test.value === test.total).length,
  };
}

// 표시용 비율 — 소수 첫째 자리까지, ".0"은 붙이지 않는다 (90 → "90", 89.583 → "89.6")
export function formatPercent(percent: number) {
  return String(Math.round(percent * 10) / 10);
}

// %p 변화량 표시 — 표시 정밀도(소수 첫째 자리) 기준으로 부호를 정한다
export function roundedDelta(delta: number) {
  const rounded = Math.round(delta * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

// ── 기간 ──
// 주간/월간 = 성장노트 기간 helper(growthPeriodRange/shiftGrowthAnchor) 그대로.
// 연간 = 이 그래프 전용 (월말평가) — KST 1월 1일~12월 31일. 기존 week/month helper 동작은 바꾸지 않는다.

export type GrowthPeriodMode = GrowthViewMode | "year";

// 월말평가는 매달 보는 시험이라 항상 연간. 다른 종류는 사용자가 고른 주간/월간 그대로.
export function periodModeOf(category: AssessmentCategory, chosen: GrowthViewMode): GrowthPeriodMode {
  return category === "month_end" ? "year" : chosen;
}

export type GrowthPeriod = {
  mode: GrowthPeriodMode;
  range: GrowthRange; // 달력상 기간 전체 (주 = 월~일, 월 = 1일~말일, 연 = 1/1~12/31)
  isCurrent: boolean; // 오늘이 들어 있는 기간 — 아직 시험이 추가될 수 있다 ("현재까지")
  isFuture: boolean;
};

function yearRangeOf(anchor: string): GrowthRange {
  const year = anchor.slice(0, 4);
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}

function periodRangeOf(anchor: string, mode: GrowthPeriodMode): GrowthRange {
  return mode === "year" ? yearRangeOf(anchor) : growthPeriodRange(anchor, mode);
}

export function growthPeriodOf(anchor: string, mode: GrowthPeriodMode, today: string): GrowthPeriod {
  const range = periodRangeOf(anchor, mode);
  return {
    mode,
    range,
    isCurrent: range.start <= today && today <= range.end,
    isFuture: range.start > today,
  };
}

// 이전/다음 기간의 anchor — 연간은 항상 그 해 1월 1일 (2월 29일 등 날짜 rollover 없음)
export function shiftPeriodAnchor(anchor: string, mode: GrowthPeriodMode, direction: 1 | -1): string {
  if (mode === "year") {
    return `${String(Number(anchor.slice(0, 4)) + direction).padStart(4, "0")}-01-01`;
  }
  return shiftGrowthAnchor(anchor, mode, direction);
}

// 그래프 칸(slot) — 월간 보기의 주차 / 연간 보기의 월. 기록이 없는 칸은 선을 끊는다.
export type PeriodSlot = GrowthRange & { index: number; status: "past" | "current" | "future" };
export type MonthWeek = PeriodSlot;

const slotStatus = (start: string, end: string, today: string): PeriodSlot["status"] =>
  start > today ? "future" : end < today ? "past" : "current";

// 월간 주차 — 그 달에 걸치는 월~일 달력 주를 그 달 범위로 자른다 (4주 고정 아님, 5·6주 달 그대로).
// 다른 달과 겹치는 첫/마지막 주도 이 달 날짜만 범위에 넣으므로 10/31 시험이 11월 1주차에 들어가지 않는다.
export function monthWeeksOf(anchor: string, today: string): PeriodSlot[] {
  const month = growthPeriodRange(anchor, "month");
  const weeks: PeriodSlot[] = [];
  let weekStart = addDaysStr(month.start, -((dayOfWeekOf(month.start) + 6) % 7));
  while (weekStart <= month.end) {
    const weekEnd = addDaysStr(weekStart, 6);
    const start = weekStart < month.start ? month.start : weekStart;
    const end = weekEnd > month.end ? month.end : weekEnd;
    weeks.push({ index: weeks.length + 1, start, end, status: slotStatus(start, end, today) });
    weekStart = addDaysStr(weekStart, 7);
  }
  return weeks;
}

// 연간 월 칸 — 1월~12월 (각 달 1일~말일, 윤년 2월 29일 포함)
export function yearMonthsOf(anchor: string, today: string): PeriodSlot[] {
  const year = anchor.slice(0, 4);
  return Array.from({ length: 12 }, (_, index) => {
    const range = growthPeriodRange(`${year}-${String(index + 1).padStart(2, "0")}-01`, "month");
    return { index: index + 1, ...range, status: slotStatus(range.start, range.end, today) };
  });
}

// 이전 기간 비교 범위
// - 지난 기간: 이전 기간 전체와 비교
// - 진행 중인 기간: 오늘까지(현재까지)와, 이전 기간의 같은 경과 시점까지를 비교
//   주간 = 같은 요일까지 / 월간 = 같은 날짜까지 (이전 달에 그 날짜가 없으면 그 달 말일까지)
//   연간 = 전년도 같은 월/일까지 (2월 29일 → 전년도에 없으면 2월 말일까지)
export type GrowthComparisonRange = { current: GrowthRange; previous: GrowthRange; partial: boolean };

export function comparisonRangesOf(period: GrowthPeriod, today: string): GrowthComparisonRange | null {
  if (period.isFuture) {
    return null;
  }
  const previousFull = periodRangeOf(shiftPeriodAnchor(period.range.start, period.mode, -1), period.mode);
  if (!period.isCurrent) {
    return { current: period.range, previous: previousFull, partial: false };
  }
  const current = { start: period.range.start, end: today };
  if (period.mode === "week") {
    return { current, previous: { start: previousFull.start, end: addDaysStr(previousFull.start, dayOfWeekIndex(today)) }, partial: true };
  }
  // 이전 달(월간) 또는 전년도의 같은 달(연간)에서 같은 날짜 — 그 달에 없는 날짜면 그 달 말일
  const previousMonth = period.mode === "year" ? `${previousFull.start.slice(0, 4)}-${today.slice(5, 7)}` : previousFull.start.slice(0, 7);
  const previousMonthEnd = growthPeriodRange(`${previousMonth}-01`, "month").end;
  const sameDay = `${previousMonth}-${today.slice(8, 10)}`;
  return { current, previous: { start: previousFull.start, end: sameDay > previousMonthEnd ? previousMonthEnd : sameDay }, partial: true };
}

// 월요일 = 0 … 일요일 = 6
function dayOfWeekIndex(date: string) {
  return (dayOfWeekOf(date) + 6) % 7;
}

export type GrowthComparison = {
  ranges: GrowthComparisonRange;
  current: GrowthSummary;
  previous: GrowthSummary;
  // 변화량(%p) — 양쪽 모두 기록이 있을 때만
  delta: number | null;
  // 양쪽 중 하나라도 2회 미만이면 확정적인 성장 메시지를 쓰지 않는다
  enoughSamples: boolean;
};

export function compareWithPrevious(tests: readonly GrowthTest[], period: GrowthPeriod, today: string): GrowthComparison | null {
  const ranges = comparisonRangesOf(period, today);
  if (!ranges) {
    return null;
  }
  const current = summarizeTests(inRange(tests, ranges.current));
  const previous = summarizeTests(inRange(tests, ranges.previous));
  return {
    ranges,
    current,
    previous,
    delta: current.average !== null && previous.average !== null ? current.average - previous.average : null,
    enoughSamples: current.count >= 2 && previous.count >= 2,
  };
}

// ── 단어시험 지표 — 기존 helper 그대로 (그래프 전용 streak 계산 없음) ──
// - 통과율: vocabularyPassStats (통과 = [재시험 필요] 미표시, 단어왕과 같은 판단)
// - 현재 연속 만점: 기간 끝까지의 기록만으로 computeVocabularyStreak (과거 기간에 이후 시험이 섞이지 않게)
// - 3/5연속 달성: 달성이 일어난 시험의 수업일이 기간 안인 것 (성장노트 3/5연속 만점왕과 같은 집계)
export type VocabularyGrowthStats = {
  evaluated: number;
  passed: number;
  passRate: number | null;
  perfect: number;
  currentStreak: number;
  threes: number;
  fives: number;
};

export function vocabularyGrowthStats(tests: readonly GrowthVocabularyTest[], range: GrowthRange): VocabularyGrowthStats {
  const upToEnd = tests.filter((test) => test.date <= range.end);
  const streak = computeVocabularyStreak(upToEnd);
  const pass = vocabularyPassStats(tests, range.start, range.end);
  return {
    evaluated: pass.evaluated,
    passed: pass.passed,
    passRate: pass.evaluated > 0 ? (pass.passed / pass.evaluated) * 100 : null,
    perfect: inRange(tests, range).filter((test) => test.perfect).length,
    currentStreak: streak.current,
    threes: countInPeriod(streak.threes, range.start, range.end).length,
    fives: countInPeriod(streak.fives, range.start, range.end).length,
  };
}

// ── 성장 메시지 (조건 기반 고정 문장 — 다른 학생 비교·순위 언급 없음) ──
export function growthMessages(input: {
  category: AssessmentCategory;
  period: GrowthPeriod;
  summary: GrowthSummary;
  comparison: GrowthComparison | null;
  // 이 종류 시험의 기간 끝까지 전체 기록 수 (첫 기록 판단)
  recordsUpToEnd: number;
}): string[] {
  const { period, summary, comparison } = input;
  if (summary.count === 0) {
    return [];
  }
  if (input.recordsUpToEnd === 1) {
    return ["첫 시험 기록이 등록되었어요. 앞으로의 성장이 기대돼요!"];
  }
  const periodWord =
    period.mode === "year"
      ? period.isCurrent ? "올해" : "이 해"
      : `${period.isCurrent ? "이번" : "이"} ${period.mode === "month" ? "달" : "주"}`;
  const messages: string[] = [];
  if (summary.perfect >= 2) {
    messages.push(`${periodWord}에는 만점을 ${summary.perfect}번이나 달성했어요!`);
  } else if (summary.perfect === 1) {
    messages.push(`${periodWord}에 만점을 받았어요!`);
  }
  const rateLabel = input.category === "month_end" ? "성취율" : "정답률";
  if (comparison && comparison.delta !== null && comparison.enoughSamples) {
    const delta = roundedDelta(comparison.delta);
    const previousLabel = `${previousPeriodWord(period.mode)}${comparison.ranges.partial ? " 같은 기간" : ""}`;
    if (delta > 0) {
      messages.push(`${previousLabel}보다 평균 ${rateLabel}이 ${formatPercent(delta)}%p 높아졌어요!`);
    } else if (delta === 0) {
      messages.push("꾸준하게 학습을 이어가고 있어요.");
    } else {
      messages.push("조금 더 복습하면 다시 성장할 수 있어요.");
    }
  } else if (messages.length === 0) {
    messages.push("꾸준하게 학습을 이어가고 있어요.");
  }
  return messages;
}

export function previousPeriodWord(mode: GrowthPeriodMode) {
  return mode === "year" ? "지난해" : mode === "month" ? "지난달" : "지난주";
}

// 기간 안 첫 시험 → 마지막 시험 비율 변화(%p) — 시험이 2회 이상일 때만 (1회면 비교 대상 없음)
export function firstToLatestChange(tests: readonly GrowthTest[]) {
  if (tests.length < 2) {
    return null;
  }
  const first = tests[0];
  const latest = tests[tests.length - 1];
  return { first, latest, delta: latest.percent - first.percent };
}

// 표시 라벨 — "11월 18일 (수)" / "11/18"
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function shortDate(date: string) {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
}

export function longDate(date: string) {
  return `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일 (${WEEKDAYS[dayOfWeekOf(date)]})`;
}

export function rangeLabel(range: GrowthRange) {
  return range.start === range.end ? shortDate(range.start) : `${shortDate(range.start)}~${shortDate(range.end)}`;
}

// 시험 결과 문구 — 개수/점수 단위를 구분한다
export function testResultText(test: Pick<GrowthTest, "scoring" | "value" | "total" | "percent">) {
  const value = String(Math.round(test.value * 10) / 10);
  return test.scoring === "score"
    ? { valueLabel: "점수", fraction: `${value}/${test.total}점`, rateLabel: "성취율", percent: `${formatPercent(test.percent)}%` }
    : { valueLabel: "맞은 개수", fraction: `${value}/${test.total}`, rateLabel: "정답률", percent: `${formatPercent(test.percent)}%` };
}

export function categoryTestLabel(category: AssessmentCategory) {
  return assessmentMeta(category).testLabel;
}

// ── 단어시험 재시험 overlay (보조 데이터 — 정규 시험 통계와 섞지 않는다) ──
// - 연결: 재시험(student_retests)의 최초 학생 기록 → 일지 id + 일지 안 시험 id = 정규 시험 key
//   (레거시 id 중복 대비 복합 key, 날짜·이름·점수로 추측 연결하지 않는다). 학생 id도 양쪽이 같아야 한다.
// - 위치: 최초 시험의 칸(날짜·순서) — 실제 재시험일은 상세에만 표시한다.
// - 대표 점수 (최초 시험 1개당 1개):
//     통과 + 통과 점수 있음 → 그 통과 시도 점수
//     통과 + 점수 없이 통과 → 없음 (이전 미통과 점수로 대신하지 않는다 — 통과를 100%로 만들지도 않는다)
//     미통과/대기 → 가장 최근 미통과 시도 점수 (없으면 없음)
//   최고 점수를 고르지 않는다 — 시도 번호(attempt_no) 순서의 마지막.
// - 정규 시험 평균/통과율/만점/연속 만점/단어왕/성장왕은 이 데이터를 읽지 않는다.

export type RetestOverlayAttempt = {
  no: number;
  result: "failed" | "passed";
  correct: number;
  total: number;
  percent: number; // correct / total × 100 (재시험 자신의 문항 수 — 최초 시험 문항 수로 바꾸지 않는다)
  date: string; // 실제 재시험 기록일 (KST)
};

export type RetestOverlay = {
  key: string; // 최초 시험 key — GrowthTest.key와 같다
  status: "pending" | "failed" | "passed";
  representative: RetestOverlayAttempt | null;
  passedDate: string | null; // 통과 처리일 (KST) — 점수 없이 통과도 표시
  attempts: RetestOverlayAttempt[];
};

export type RetestOverlayData = {
  // error = 재시험 조회 실패 — "재시험 없음"과 구분해서 안내한다 (정규 시험 그래프는 그대로)
  status: "ok" | "error";
  items: RetestOverlay[];
  // 연결할 수 없어 그래프에서 뺀 재시험 수 (사유별) — 추측 연결하지 않는다
  unlinked: { logDeleted: number; originalMissing: number };
};

export type RetestOverlayInput = {
  retests: readonly {
    id: string;
    studentId: string;
    status: string;
    assessmentId: string;
    passedAt: string | null;
    lessonLogStudentId: string | null;
    dailyLogId: string | null;
  }[];
  attempts: readonly {
    retestId: string;
    attemptNo: number;
    result: string;
    correctCount: number;
    totalQuestions: number;
    attemptedAt: string;
  }[];
  complete: boolean;
};

export function buildRetestOverlay(
  input: RetestOverlayInput,
  tests: readonly GrowthTest[],
  studentId: string,
  today: string,
  toKstDate: (iso: string) => string,
): RetestOverlayData {
  if (!input.complete) {
    return { status: "error", items: [], unlinked: { logDeleted: 0, originalMissing: 0 } };
  }
  const vocabularyKeys = new Set(tests.filter((test) => test.category === "vocabulary").map((test) => test.key));
  const attemptsByRetest = new Map<string, RetestOverlayAttempt[]>();
  for (const attempt of input.attempts) {
    const date = toKstDate(attempt.attemptedAt);
    const valid =
      (attempt.result === "failed" || attempt.result === "passed") &&
      attempt.totalQuestions > 0 &&
      attempt.correctCount >= 0 &&
      attempt.correctCount <= attempt.totalQuestions &&
      date <= today;
    if (!valid) {
      continue;
    }
    const list = attemptsByRetest.get(attempt.retestId) ?? [];
    list.push({
      no: attempt.attemptNo,
      result: attempt.result as RetestOverlayAttempt["result"],
      correct: attempt.correctCount,
      total: attempt.totalQuestions,
      percent: (attempt.correctCount / attempt.totalQuestions) * 100,
      date,
    });
    attemptsByRetest.set(attempt.retestId, list);
  }

  const items: RetestOverlay[] = [];
  const unlinked = { logDeleted: 0, originalMissing: 0 };
  for (const retest of input.retests) {
    if (retest.status !== "pending" && retest.status !== "failed" && retest.status !== "passed") {
      continue; // 취소된 재시험은 overlay 대상이 아니다 (이력은 재시험 관리에 그대로)
    }
    if (!retest.dailyLogId) {
      unlinked.logDeleted += 1;
      continue;
    }
    const key = `${retest.dailyLogId}:${retest.assessmentId}`;
    if (retest.studentId !== studentId || retest.lessonLogStudentId !== studentId || !vocabularyKeys.has(key)) {
      unlinked.originalMissing += 1;
      continue;
    }
    const attempts = [...(attemptsByRetest.get(retest.id) ?? [])].sort((a, b) => a.no - b.no);
    const last = attempts[attempts.length - 1] ?? null;
    const lastFailed = [...attempts].reverse().find((attempt) => attempt.result === "failed") ?? null;
    const representative =
      retest.status === "passed" ? (last?.result === "passed" ? last : null) : lastFailed;
    items.push({
      key,
      status: retest.status,
      representative,
      passedDate: retest.status === "passed" && retest.passedAt ? toKstDate(retest.passedAt) : null,
      attempts,
    });
  }
  return { status: "ok", items, unlinked };
}

// 대표 재시험 점수가 있는 최초 시험만 — 재시험 평균/전후 변화의 표본 (같은 시험 쌍만 비교)
export type RetestPair = { test: GrowthTest; retest: RetestOverlayAttempt };

export function retestPairsOf(tests: readonly GrowthTest[], overlayByKey: ReadonlyMap<string, RetestOverlay>): RetestPair[] {
  return tests.flatMap((test) => {
    const representative = overlayByKey.get(test.key)?.representative;
    return representative ? [{ test, retest: representative }] : [];
  });
}

export function retestSummary(pairs: readonly RetestPair[]) {
  if (pairs.length === 0) {
    return null;
  }
  const retestAverage = pairs.reduce((sum, pair) => sum + pair.retest.percent, 0) / pairs.length;
  const originalAverage = pairs.reduce((sum, pair) => sum + pair.test.percent, 0) / pairs.length;
  return { count: pairs.length, retestAverage, originalAverage, delta: retestAverage - originalAverage };
}
