import {
  effortLevelLabels,
  focusLevelLabels,
  kindnessLevelLabels,
  participationLevelLabels,
  questionLevelLabels,
} from "@/lib/elementary";
import {
  ASSESSMENT_CATEGORIES,
  assessmentMeta,
  assessmentPercentsByCategory,
  type AssessmentCategory,
  type LessonAssessmentSource,
  type StudentAssessmentSource,
} from "@/lib/assessments";
import { assessmentTestsOf, vocabularyPassStats, type VocabularyHistoryRow } from "@/lib/vocabulary-streak";
import type { GrowthAchievementType, MakeupStatus } from "@/lib/supabase/types";

// 성장왕 12개 자동 판정 엔진 (단일 소스).
//
// Teacher는 왕을 직접 고르지 않는다 — Daily Log에 실제 관찰값만 기록하고, 이 rule engine이 기간 기록으로 계산한다.
// 성장왕은 학생마다 따로 판정한다 (반 학생끼리 비교 없음) — 기준을 넘긴 학생은 모두 받는다.
// 한 지표 = 한 타이틀: 같은 데이터로 두 번 주지 않는다 (반 비교 "왕"은 lib/growth-awards — 도약왕·만점왕만).
//
// 규칙 모양은 3가지뿐이다:
//   비율형      기록 주 2회·월 4회 이상 + 기준 비율 이상
//                 📚 숙제왕  배정 숙제 — 최소 기준은 숙제 마감일 수(한 수업에 숙제가 여러 개여도 1번), 완료율은 숙제 개수 80%
//                 💻 복습왕  온라인 복습 평가 — 완료 80%
//                 🎯 집중왕 🙋 발표왕 💬 질문왕 💗 배려왕 🌱 노력왕 — 좋음 60%
//   전부 달성형  기록 1회 이상 + 100%: 🏫 개근(전부 정시) / 🧩 틈새왕(보충 전부 완료)
//   월 결산형    한 달 확정 시험 1회 이상 + 통과율 80%: 🏆 단어왕 ✏️ 문법왕 📖 독해왕
//                 (계산은 그 달 전체, 주간 보기에서는 그 달 말일이 든 주에만 — lib/growth-note wordKingMonthFor)
//
// Null 원칙: 미입력(null)은 "보통/나쁨"이 아니라 평가 제외 — denominator에서 뺀다.
// legacy manual growth check(student_growth_checks)는 보존하되 판정에 사용하지 않는다.

export type GrowthRuleShape = "ratio" | "all" | "monthly";

// 성장왕 정의 순서 = 규칙 모양 순서 (안내 카드·학생 카드 배지 순서가 모두 이것)
export const growthBadgeGroups: readonly { shape: GrowthRuleShape; types: readonly GrowthAchievementType[] }[] = [
  {
    shape: "ratio",
    types: ["homework_master", "review_master", "focus_master", "presentation_master", "question_master", "kindness_master", "effort_master"],
  },
  { shape: "all", types: ["attendance_master", "makeup_master"] },
  { shape: "monthly", types: ["vocabulary_master", "grammar_master", "reading_master"] },
];

export const growthAchievementValues: readonly GrowthAchievementType[] = growthBadgeGroups.flatMap((group) => group.types);

export const growthLabels: Record<GrowthAchievementType, string> = {
  homework_master: "숙제왕",
  review_master: "복습왕",
  focus_master: "집중왕",
  presentation_master: "발표왕",
  question_master: "질문왕",
  kindness_master: "배려왕",
  effort_master: "노력왕",
  attendance_master: "개근",
  makeup_master: "틈새왕",
  vocabulary_master: "단어왕",
  grammar_master: "문법왕",
  reading_master: "독해왕",
};

export const growthEmojis: Record<GrowthAchievementType, string> = {
  homework_master: "📚",
  review_master: "💻",
  focus_master: "🎯",
  presentation_master: "🙋",
  question_master: "💬",
  kindness_master: "💗",
  effort_master: "🌱",
  attendance_master: "🏫",
  makeup_master: "🧩",
  vocabulary_master: "🏆",
  grammar_master: "✏️",
  reading_master: "📖",
};

export const growthAchievedSentences: Record<GrowthAchievementType, string> = {
  homework_master: "숙제를 성실하게 챙겨 왔어요! (완료율 80% 이상)",
  review_master: "온라인 복습을 꾸준히 해냈어요! (완료율 80% 이상)",
  focus_master: "수업에 집중하는 모습이 정말 좋았어요!",
  presentation_master: "수업과 발표에 적극적으로 참여했어요!",
  question_master: "궁금한 것을 적극적으로 질문했어요!",
  kindness_master: "친구를 배려하는 멋진 모습을 자주 보여줬어요!",
  effort_master: "어려운 것도 포기하지 않고 꾸준히 노력했어요!",
  attendance_master: "수업에 빠짐없이 정시에 참여했어요!",
  makeup_master: "놓친 수업도 꼼꼼하게 보충하며 배운 내용을 빈틈없이 채웠어요!",
  vocabulary_master: "단어시험을 꾸준히 통과했어요! (통과율 80% 이상)",
  grammar_master: "문법시험을 꾸준히 통과했어요! (통과율 80% 이상)",
  reading_master: "독해시험을 꾸준히 통과했어요! (통과율 80% 이상)",
};

// ---- threshold config (component에서 숫자 hard-code 금지) ----
// 비율형 최소 기록 — 주간 2회 / 월간 4회 (숙제왕은 숙제 마감일 수, 나머지는 평가 횟수)
export const GROWTH_MIN_RECORDS = { week: 2, month: 4 } as const;

export const GROWTH_CONFIG = {
  // 비율형 기준 비율
  homework: { ratio: 0.8 }, // 숙제 완료율 (숙제 개수 기준)
  review: { ratio: 0.8 }, // 온라인 복습 완료율
  attitude: { ratio: 0.6 }, // 집중·발표·질문·배려·노력 공통 "좋음" 비율
  // 전부 달성형 — 기록 1회 이상 + 100% (0/0은 100%가 아니다)
  all: { minSamples: 1 },
  // 월 결산형 — 단어·문법·독해 공통. 통과 = [재시험 필요]를 표시하지 않은 시험 (재시험 관리와 같은 판단)
  test: { minSamples: 1, passRatio: 0.8 },
} as const;

export type GrowthStat = { evaluated: number; positive: number; ratio: number };

function stat(evaluated: number, positive: number): GrowthStat {
  return { evaluated, positive, ratio: evaluated > 0 ? positive / evaluated : 0 };
}

// 비율 비교는 부동소수 대신 정수 cross-multiply (4/5 = 80% 같은 경계에서 흔들리지 않게)
export function meetsRatio(positive: number, evaluated: number, ratio: number) {
  return evaluated > 0 && positive * 100 >= Math.round(ratio * 100) * evaluated;
}

// 공통 ratio helper: null/undefined는 denominator 제외
export function calculatePositiveRatio<T>(
  records: T[],
  getValue: (record: T) => string | null | undefined,
  positiveValue: string,
): GrowthStat {
  let evaluated = 0;
  let positive = 0;

  for (const record of records) {
    const value = getValue(record);

    if (value === null || value === undefined || value === "") {
      continue;
    }

    evaluated += 1;
    if (value === positiveValue) positive += 1;
  }

  return stat(evaluated, positive);
}

// ---- 틈새왕 (보충수업 완료) ----
export type MakeupLike = {
  status: MakeupStatus;
  scheduled_date: string | null;
  completed_date: string | null;
};

// "해당 주 평가 대상" 보충: 실제 보충 실시/예정 날짜가 선택 기간에 포함되는 record만.
// 날짜가 전혀 없는 required(미정) record는 특정 기간에 귀속시키지 않는다.
export function scopeMakeupsToWeek<T extends MakeupLike>(
  makeups: T[],
  weekStart: string,
  weekEnd: string,
): T[] {
  return makeups.filter((makeup) => {
    const relevantDate =
      makeup.status === "completed"
        ? makeup.completed_date ?? makeup.scheduled_date
        : makeup.scheduled_date;

    return relevantDate !== null && relevantDate >= weekStart && relevantDate <= weekEnd;
  });
}

// cancelled는 denominator에서 제외, completed만 numerator.
export function calculateMakeupStat(weekMakeups: MakeupLike[]): GrowthStat {
  let evaluated = 0;
  let positive = 0;

  for (const makeup of weekMakeups) {
    if (makeup.status === "cancelled") {
      continue;
    }

    evaluated += 1;
    if (makeup.status === "completed") positive += 1;
  }

  return stat(evaluated, positive);
}

// ---- 숙제왕 입력 (배정 숙제, lib/growth-awards periodHomeworkFor가 만든다) ----
export type PeriodHomework = {
  dueDates: number; // 숙제 마감일 수 — 최소 기준 (한 날에 숙제가 여러 개여도 1)
  total: number; // 숙제 개수
  completed: number; // 기간 끝 기준 완료한 숙제 개수
};

// ---- 월 결산형 입력 (단어·문법·독해 통과 집계) ----
export type GrowthTestCategory = Exclude<AssessmentCategory, "month_end">;
export type PeriodTests = Partial<Record<GrowthTestCategory, { evaluated: number; passed: number }>>;

// 성장왕이 있는 시험 종류 (단어/문법/독해) — category metadata의 awardType이 단일 소스
const growthTestCategories = ASSESSMENT_CATEGORIES.filter((meta) => meta.awardType !== null).map((meta) => ({
  category: meta.key as GrowthTestCategory,
  type: meta.awardType!,
}));

// 확정 일지 시험 이력 → 학생별 그 달의 시험 종류별 통과 집계 (단어왕·문법왕·독해왕 공통)
export function monthlyTestStatsByStudent(
  rows: readonly VocabularyHistoryRow[],
  month: { start: string; end: string },
): Map<string, PeriodTests> {
  const out = new Map<string, PeriodTests>();
  for (const { category } of growthTestCategories) {
    for (const [studentId, tests] of assessmentTestsOf(rows, category)) {
      const entry = out.get(studentId) ?? {};
      entry[category] = vocabularyPassStats(tests, month.start, month.end);
      out.set(studentId, entry);
    }
  }
  return out;
}

// "단어 성장" 사실 문구 입력 — 받은 수업 기록 rows 전체의 단어시험 % (오래된 → 최신)
export function recentVocabPercentsOf(rows: readonly (LessonAssessmentSource & StudentAssessmentSource)[]) {
  return assessmentPercentsByCategory(rows).vocabulary;
}

export type WeeklyGrowthInput = {
  // 비율형 최소 기록 (주간 2 / 월간 4)
  mode: "week" | "month";
  // 이번 기간 학생별 수업 기록 (미입력 field는 null)
  weekRecords: {
    // 개근은 전원 "present"인지로만 본다 — 지각·조퇴·결석은 사유가 있어도 개근 실패.
    attendance: "present" | "late" | "absent" | "early_leave";
    focusLevel: "good" | "normal" | "distracted" | null;
    participationLevel: "active" | "normal" | "passive" | null;
    questionLevel: "high" | "normal" | "low" | null;
    kindnessLevel: "good" | "normal" | "poor" | null;
    effortLevel: "high" | "normal" | "low" | null;
    onlineReviewCompleted: boolean | null; // null = 미평가 (복습왕 분모 제외)
  }[];
  // 최근 유효 단어시험 % (오래된 → 최신) — "단어 성장" 사실 문구용 (성장왕 판정과 무관)
  recentVocabPercents: number[];
  // 숙제왕 — 이번 기간 배정 숙제 (없으면 숙제왕 없음)
  periodHomework?: PeriodHomework;
  // 단어왕·문법왕·독해왕 — 그 달 확정 시험 통과 집계. 월말 결산형이라 주간 보기의 월초/월중 주에는 넘기지 않는다
  // (undefined → 시험 성장왕 없음) — lib/growth-note wordKingMonthFor
  periodTests?: PeriodTests;
  // 이번 기간 평가 대상 보충수업 (scopeMakeupsToWeek로 미리 기간에 귀속시켜 전달)
  weekMakeups?: MakeupLike[];
};

export type WeeklyGrowthResult = {
  achieved: GrowthAchievementType[];
  stats: Partial<Record<GrowthAchievementType, GrowthStat>>;
  // 숙제왕 근거 — 마감일 수 (stats.homework_master는 숙제 개수 기준 완료율)
  homeworkDueDates: number;
  // 단어 점수 상승은 노력왕 판정과 분리된 "성장 사실"로만 제공
  vocabTrend: { from: number; to: number; rise: number } | null;
};

const attitudeRules: readonly {
  type: GrowthAchievementType;
  pick: (record: WeeklyGrowthInput["weekRecords"][number]) => string | null;
  positive: string;
}[] = [
  { type: "focus_master", pick: (r) => r.focusLevel, positive: "good" },
  { type: "presentation_master", pick: (r) => r.participationLevel, positive: "active" },
  { type: "question_master", pick: (r) => r.questionLevel, positive: "high" },
  { type: "kindness_master", pick: (r) => r.kindnessLevel, positive: "good" },
  { type: "effort_master", pick: (r) => r.effortLevel, positive: "high" },
];

export function computeWeeklyGrowth(input: WeeklyGrowthInput): WeeklyGrowthResult {
  const passed = new Set<GrowthAchievementType>();
  const stats: WeeklyGrowthResult["stats"] = {};
  const records = input.weekRecords;
  const minRecords = GROWTH_MIN_RECORDS[input.mode];

  // ── 비율형 ──
  // 숙제왕: 숙제 마감일 주 2번·월 4번 이상 + 숙제 완료율 80% 이상
  const homework = input.periodHomework ?? { dueDates: 0, total: 0, completed: 0 };
  stats.homework_master = stat(homework.total, homework.completed);
  if (homework.dueDates >= minRecords && meetsRatio(homework.completed, homework.total, GROWTH_CONFIG.homework.ratio)) {
    passed.add("homework_master");
  }

  // 복습왕: 온라인 복습 평가 주 2회·월 4회 이상 + 완료 80% 이상 (미평가 제외)
  const reviewEvaluated = records.filter((record) => record.onlineReviewCompleted !== null);
  const review = stat(reviewEvaluated.length, reviewEvaluated.filter((record) => record.onlineReviewCompleted).length);
  stats.review_master = review;
  if (review.evaluated >= minRecords && meetsRatio(review.positive, review.evaluated, GROWTH_CONFIG.review.ratio)) {
    passed.add("review_master");
  }

  // 집중왕 / 발표왕 / 질문왕 / 배려왕 / 노력왕: 평가 주 2회·월 4회 이상 + 좋음 60% 이상
  for (const rule of attitudeRules) {
    const attitude = calculatePositiveRatio(records, rule.pick, rule.positive);
    stats[rule.type] = attitude;
    if (attitude.evaluated >= minRecords && meetsRatio(attitude.positive, attitude.evaluated, GROWTH_CONFIG.attitude.ratio)) {
      passed.add(rule.type);
    }
  }

  // ── 전부 달성형 ──
  // 개근: 기간 수업 기록 1회 이상 + 전부 정시 출석
  if (records.length >= GROWTH_CONFIG.all.minSamples && records.every((record) => record.attendance === "present")) {
    passed.add("attendance_master");
  }

  // 틈새왕: 기간 평가 대상 보충 1개 이상 + 전부 완료 (보충이 필요 없던 학생에겐 주지 않는다)
  const makeupStat = calculateMakeupStat(input.weekMakeups ?? []);
  stats.makeup_master = makeupStat;
  if (makeupStat.evaluated >= GROWTH_CONFIG.all.minSamples && makeupStat.positive === makeupStat.evaluated) {
    passed.add("makeup_master");
  }

  // ── 월 결산형 ──
  // 단어왕 / 문법왕 / 독해왕: 그 달 확정 시험 1회 이상 + 통과율 80% 이상. 점수는 종류끼리 섞지 않는다.
  for (const { category, type } of growthTestCategories) {
    const tests = input.periodTests?.[category];
    if (!tests) {
      continue;
    }
    stats[type] = stat(tests.evaluated, tests.passed);
    if (tests.evaluated >= GROWTH_CONFIG.test.minSamples && meetsRatio(tests.passed, tests.evaluated, GROWTH_CONFIG.test.passRatio)) {
      passed.add(type);
    }
  }

  // 단어 성장 사실: 최근 3회가 하락 없이 상승했을 때 (노력왕과 무관한 정보)
  const lastThree = input.recentVocabPercents.slice(-3);
  let vocabTrend: WeeklyGrowthResult["vocabTrend"] = null;
  if (lastThree.length >= 2) {
    const nonDecreasing = lastThree.every(
      (percent, index) => index === 0 || percent >= lastThree[index - 1],
    );
    const rise = lastThree[lastThree.length - 1] - lastThree[0];

    if (nonDecreasing && rise > 0) {
      vocabTrend = { from: lastThree[0], to: lastThree[lastThree.length - 1], rise };
    }
  }

  return {
    achieved: growthAchievementValues.filter((type) => passed.has(type)),
    stats,
    homeworkDueDates: homework.dueDates,
    vocabTrend,
  };
}

// 성장왕 카드 근거 한 줄 — 숙제왕·복습왕·시험 성장왕만 (예: "마감일 4번 · 8/9 완료", "10월 · 4/5 통과 · 80%")
export function growthBadgeDetail(
  type: GrowthAchievementType,
  growth: Pick<WeeklyGrowthResult, "stats" | "homeworkDueDates">,
  monthLabel: string | null,
): string | undefined {
  const value = growth.stats[type];
  if (!value) {
    return undefined;
  }
  switch (type) {
    case "homework_master":
      return `마감일 ${growth.homeworkDueDates}번 · ${value.positive}/${value.evaluated} 완료`;
    case "review_master":
      return `${value.positive}/${value.evaluated} 완료`;
    case "vocabulary_master":
    case "grammar_master":
    case "reading_master":
      return `${monthLabel ? `${monthLabel} · ` : ""}${value.positive}/${value.evaluated} 통과 · ${Math.round(value.ratio * 100)}%`;
    default:
      return undefined;
  }
}

// ---- 응원 문구 "조금만 더!" — 아깝게 놓친 성장왕 ----
// 최소 기록은 채웠는데 하나만 더 잘했으면 받았을 성장왕만 고른다. 판정 결과 숫자(stats)만 쓰고 저장하지 않는다.
// - 숙제왕: 마감일 수 최소 기준을 채웠고, 안 한 숙제 1개만 더 했으면 80%
// - 복습왕 · 태도 5종: 평가 중 1번만 더 좋았으면 기준 비율
// - 단어왕 · 문법왕 · 독해왕: 시험 1번만 더 통과했으면 80% (월 결산 시험 집계가 있을 때만)
// - 틈새왕: 진행 중인 기간에 남은 보충이 딱 1개 (끝난 기간엔 더 할 수 없다)
// - 개근은 제외 — 지각·결석을 콕 집는 말이 되기 쉽다.
// - 기록 수가 모자란 경우도 제외 — 학생이 못 한 게 아니라 수업이 적었던 것 (예: 주 1회 반의 주간 태도 평가).
export type GrowthNearMiss = { type: GrowthAchievementType; unit: "개" | "번" };

// 학생 화면에 보여 줄 최대 개수 (교사용 주간 리포트는 전부)
export const GROWTH_NEAR_MISS_STUDENT_LIMIT = 2;

const attitudeTypes = new Set<GrowthAchievementType>(attitudeRules.map((rule) => rule.type));
const testTypes = new Set<GrowthAchievementType>(growthTestCategories.map((meta) => meta.type));

// 하나만 더 좋았으면 기준 비율을 넘는가 (이미 넘었거나, 둘 이상 모자라면 false)
function oneShort(stat: GrowthStat | undefined, ratio: number) {
  if (!stat || stat.positive >= stat.evaluated) {
    return false;
  }
  return !meetsRatio(stat.positive, stat.evaluated, ratio) && meetsRatio(stat.positive + 1, stat.evaluated, ratio);
}

export function growthNearMisses(
  growth: Pick<WeeklyGrowthResult, "achieved" | "stats" | "homeworkDueDates">,
  options: { mode: "week" | "month"; ongoing: boolean },
): GrowthNearMiss[] {
  const minRecords = GROWTH_MIN_RECORDS[options.mode];
  const achieved = new Set(growth.achieved);
  const out: GrowthNearMiss[] = [];
  for (const type of growthAchievementValues) {
    if (achieved.has(type)) {
      continue;
    }
    const stat = growth.stats[type];
    if (type === "homework_master") {
      if (growth.homeworkDueDates >= minRecords && oneShort(stat, GROWTH_CONFIG.homework.ratio)) {
        out.push({ type, unit: "개" });
      }
    } else if (type === "review_master" || attitudeTypes.has(type)) {
      const ratio = type === "review_master" ? GROWTH_CONFIG.review.ratio : GROWTH_CONFIG.attitude.ratio;
      if ((stat?.evaluated ?? 0) >= minRecords && oneShort(stat, ratio)) {
        out.push({ type, unit: "번" });
      }
    } else if (testTypes.has(type)) {
      if ((stat?.evaluated ?? 0) >= GROWTH_CONFIG.test.minSamples && oneShort(stat, GROWTH_CONFIG.test.passRatio)) {
        out.push({ type, unit: "번" });
      }
    } else if (type === "makeup_master") {
      if (options.ongoing && stat && stat.evaluated >= GROWTH_CONFIG.all.minSamples && stat.evaluated - stat.positive === 1) {
        out.push({ type, unit: "개" });
      }
    }
  }
  return out;
}

// 학생 화면 문장. 지난 평가는 바꿀 수 없어서 "차이예요"(사실)로, 지금 할 수 있는 것(진행 중인 기간의 숙제·보충)만 "~하면"으로 쓴다.
export function growthNearMissSentence(miss: GrowthNearMiss, ongoing: boolean): string {
  const label = growthLabels[miss.type];
  if (miss.type === "homework_master" && ongoing) {
    return "숙제 1개만 더 해 오면 숙제왕이에요!";
  }
  if (miss.type === "makeup_master") {
    return "보충 1개만 끝내면 틈새왕이에요!";
  }
  if (testTypes.has(miss.type)) {
    return `${label}까지 시험 1번 차이예요!`;
  }
  return `${label}까지 딱 1${miss.unit} 차이예요!`;
}

// 교사용 짧은 표기 (예: "📚 숙제왕 1개 차이")
export function growthNearMissShort(miss: GrowthNearMiss): string {
  const head = `${growthEmojis[miss.type]} ${growthLabels[miss.type]}`;
  if (miss.type === "makeup_master") {
    return `${head} 보충 1개 남음`;
  }
  if (testTypes.has(miss.type)) {
    return `${head} 시험 1번 차이`;
  }
  return `${head} 1${miss.unit} 차이`;
}

// ---- 안내 카드 문구 (성장노트 "왕은 어떻게 선정되나요?") ----
// 숫자는 전부 GROWTH_MIN_RECORDS / GROWTH_CONFIG에서 파생 — 설명용 threshold를 따로 하드코딩하지 않는다.

// 수업 기록 조회 window — "단어 성장" 문구의 최근 단어시험 %와 도약왕의 이전 기간을 함께 덮는다 (전체 history 조회 금지)
export const VOCAB_WINDOW_DAYS = 90;

export type GrowthBadgeGuideItem = {
  type: GrowthAchievementType;
  emoji: string;
  label: string;
  primary: string; // 이 성장왕이 누구인지
  secondary: string; // 어떤 기록으로 판정하는지 (실제 computeWeeklyGrowth와 일치)
  minimum: string; // 판정 기준 한 줄
};

export type GrowthBadgeGuideGroup = {
  shape: GrowthRuleShape;
  title: string; // "비율형"
  rule: string; // 공통 규칙 한 줄
  items: GrowthBadgeGuideItem[];
};

function percentLabel(ratio: number) {
  return `${Math.round(ratio * 100)}%`;
}

function attitudeMinimumLabel(name: string, positiveLabel: string, minRecords: number) {
  return `${name} 평가 ${minRecords}회 이상 · ${positiveLabel} ${percentLabel(GROWTH_CONFIG.attitude.ratio)} 이상`;
}

function attitudeSecondary(name: string, positiveLabel: string) {
  return `${name} 평가 중 ${positiveLabel}의 비율로 판정해요. 평가하지 않은 수업은 계산에서 제외돼요.`;
}

export function growthBadgeGuideItem(
  type: GrowthAchievementType,
  mode: "week" | "month",
): GrowthBadgeGuideItem {
  const unit = mode === "month" ? "이번 달" : "이번 주";
  const minRecords = GROWTH_MIN_RECORDS[mode];
  const base = { type, emoji: growthEmojis[type], label: growthLabels[type] };
  switch (type) {
    case "homework_master":
      return {
        ...base,
        primary: "배정된 숙제를 꾸준히 해 온 학생이에요.",
        secondary:
          "배정 숙제 기록으로 판정해요. 숙제가 있었던 날(마감일) 수로 최소 기준을 세고 — 한 수업에 숙제가 여러 개여도 1번 — 완료율은 숙제 개수로 계산해요. 마감일이 지나지 않은 숙제는 세지 않아요.",
        minimum: `${unit} 숙제 마감일 ${minRecords}번 이상 · 완료 ${percentLabel(GROWTH_CONFIG.homework.ratio)} 이상`,
      };
    case "review_master":
      return {
        ...base,
        primary: "온라인 복습을 꾸준히 해낸 학생이에요.",
        secondary: "완료 · 미완료로 평가한 기록만으로 완료율을 계산해요. 아직 평가하지 않은 복습은 미완료가 아니라 계산에서 제외돼요.",
        minimum: `${unit} 온라인 복습 평가 ${minRecords}회 이상 · 완료 ${percentLabel(GROWTH_CONFIG.review.ratio)} 이상`,
      };
    case "focus_master":
      return {
        ...base,
        primary: "수업에 집중하는 모습을 꾸준히 보여준 학생이에요.",
        secondary: attitudeSecondary("집중도", focusLevelLabels.good),
        minimum: attitudeMinimumLabel("집중", focusLevelLabels.good, minRecords),
      };
    case "presentation_master":
      return {
        ...base,
        primary: "수업과 발표에 적극적으로 참여한 학생이에요.",
        secondary: attitudeSecondary("참여도", participationLevelLabels.active),
        minimum: attitudeMinimumLabel("참여", participationLevelLabels.active, minRecords),
      };
    case "question_master":
      return {
        ...base,
        primary: "궁금한 것을 적극적으로 질문한 학생이에요.",
        secondary: attitudeSecondary("질문", questionLevelLabels.high),
        minimum: attitudeMinimumLabel("질문", questionLevelLabels.high, minRecords),
      };
    case "kindness_master":
      return {
        ...base,
        primary: "친구를 배려하는 모습을 자주 보여준 학생이에요.",
        secondary: attitudeSecondary("배려", kindnessLevelLabels.good),
        minimum: attitudeMinimumLabel("배려", kindnessLevelLabels.good, minRecords),
      };
    case "effort_master":
      return {
        ...base,
        primary: "어려운 것도 포기하지 않고 끝까지 노력한 학생이에요.",
        secondary: attitudeSecondary("노력", effortLevelLabels.high),
        minimum: attitudeMinimumLabel("노력", effortLevelLabels.high, minRecords),
      };
    case "attendance_master":
      return {
        ...base,
        primary: `${unit} 수업에 한 번도 빠지지 않고 정시에 출석한 학생이에요.`,
        secondary: "지각 · 조퇴 · 결석이 한 번도 없어야 해요. 사유를 적었더라도 마찬가지예요.",
        minimum: `${unit} 수업 기록 ${GROWTH_CONFIG.all.minSamples}회 이상 · 전부 정시 출석`,
      };
    case "makeup_master":
      return {
        ...base,
        primary: `${unit}에 잡힌 보충수업을 빠짐없이 완료한 학생이에요.`,
        secondary: `${unit}에 실시했거나 예정된 보충수업만 보고, 취소된 보충은 계산에서 제외돼요. 보충이 없던 학생은 받지 않아요.`,
        minimum: `보충수업 ${GROWTH_CONFIG.all.minSamples}개 이상 · 전부 완료`,
      };
    case "vocabulary_master":
    case "grammar_master":
    case "reading_master": {
      // 단어왕/문법왕/독해왕 — 같은 판정, 문구의 시험 이름만 category metadata에서
      const meta = assessmentMeta(type === "vocabulary_master" ? "vocabulary" : type === "grammar_master" ? "grammar" : "reading");
      return {
        ...base,
        primary: `한 달 동안 본 ${meta.testLabel}의 통과율이 ${percentLabel(GROWTH_CONFIG.test.passRatio)} 이상인 학생이에요. 월말에 선정돼요.`,
        secondary: `수업 기록을 완료한 ${meta.testLabel} 중 [재시험 필요]가 아닌 시험을 통과로 세요. 점수를 입력하지 않은 시험과 재시험 점수는 넣지 않아요. ${mode === "month" ? "선택한 달 결과를 보여줘요." : "주간 보기에서는 그 달 마지막 날이 들어 있는 주(월말 주)에만, 그 주가 아니라 한 달 전체 결과로 보여줘요."}`,
        minimum: `한 달 ${meta.testLabel} ${GROWTH_CONFIG.test.minSamples}회 이상 · 통과 ${percentLabel(GROWTH_CONFIG.test.passRatio)} 이상`,
      };
    }
  }
}

const groupTitles: Record<GrowthRuleShape, string> = {
  ratio: "비율형",
  all: "전부 달성형",
  monthly: "월 결산형",
};

function groupRule(shape: GrowthRuleShape, mode: "week" | "month") {
  const minRecords = GROWTH_MIN_RECORDS[mode];
  const unit = mode === "month" ? "이번 달" : "이번 주";
  switch (shape) {
    case "ratio":
      return `${unit} 기록 ${minRecords}회 이상 + 기준 비율 이상 (숙제 · 복습 ${percentLabel(GROWTH_CONFIG.homework.ratio)}, 태도 ${percentLabel(GROWTH_CONFIG.attitude.ratio)})`;
    case "all":
      return `${unit} 기록 ${GROWTH_CONFIG.all.minSamples}회 이상 + 전부 달성`;
    case "monthly":
      return `한 달 확정 시험 ${GROWTH_CONFIG.test.minSamples}회 이상 + 통과율 ${percentLabel(GROWTH_CONFIG.test.passRatio)} 이상`;
  }
}

// growthBadgeGroups 순서 그대로 (성장노트 안내 카드 순서와 동일)
export function growthBadgeGuideGroups(mode: "week" | "month"): GrowthBadgeGuideGroup[] {
  return growthBadgeGroups.map((group) => ({
    shape: group.shape,
    title: groupTitles[group.shape],
    rule: groupRule(group.shape, mode),
    items: group.types.map((type) => growthBadgeGuideItem(type, mode)),
  }));
}
