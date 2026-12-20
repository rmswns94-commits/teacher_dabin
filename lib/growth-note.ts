import { addDaysStr, dayOfWeekOf } from "@/lib/calendar";
import {
  computeWeeklyGrowth,
  growthAchievedSentences,
  growthBadgeDetail,
  growthEmojis,
  growthLabels,
  growthNearMisses,
  growthNearMissSentence,
  GROWTH_NEAR_MISS_STUDENT_LIMIT,
  type MakeupLike,
  type PeriodHomework,
  type WeeklyGrowthInput,
  type WeeklyGrowthResult,
} from "@/lib/growth";
import type {
  AttendanceStatus,
  EffortLevel,
  FocusLevel,
  GrowthAchievementType,
  HomeworkStatus,
  KindnessLevel,
  ParticipationLevel,
  QuestionLevel,
} from "@/lib/supabase/types";

// 성장노트(학생에게 그대로 보여주는 화면) 전용 ViewModel 빌더.
//
// 원칙:
// - 왕 판정은 lib/growth.ts 엔진 결과만 사용한다 (여기서 rule 재구현 금지).
// - Teacher private 정보(관리 메모, 학부모 전달, 보완점 원문 등)는
//   ViewModel에 아예 넣지 않는다 — CSS로 숨기는 방식 금지.
// - 부정/기술적 표현("데이터 부족", "미제출!") 대신 사실 기반의 긍정 서술만 담는다.

export type GrowthNoteLessonRecord = {
  attendance: AttendanceStatus;
  homeworkStatus: HomeworkStatus | null;
  focusLevel: FocusLevel | null;
  participationLevel: ParticipationLevel | null;
  questionLevel: QuestionLevel | null;
  kindnessLevel: KindnessLevel | null;
  effortLevel: EffortLevel | null;
  onlineReviewCompleted: boolean | null;
  vocabRetest: boolean;
  strengths: string | null;
};

export type GrowthBadge = {
  type: GrowthAchievementType;
  emoji: string;
  label: string;
  sentence: string;
  // 선정 근거 한 줄 (예: 숙제왕 "마감일 4번 · 8/9 완료", 단어왕 "10월 · 8/10 통과 · 80%") — 카드에만 붙인다 (왕중왕 근거 목록은 이름만)
  detail?: string;
};

export type StudentGrowthCardSummary = {
  studentId: string;
  studentName: string;
  achievements: GrowthBadge[];
  // 시험 결과 배지 (월말평가 1·2·3등) — 성장왕/왕이 아니라 왕중왕 개수에 넣지 않는다
  rankBadges?: { key: string; emoji: string; label: string }[];
  praiseCount: number;
};

export type StudentGrowthNoteViewModel = {
  studentName: string;
  groupNames: string[];
  weekStart: string;
  weekEnd: string;
  hasWeekRecords: boolean;
  badges: GrowthBadge[];
  encouragement: string;
  // Teacher가 [칭찬 한표]로 직접 남긴 주간 코멘트 (원문, 최대 3개) — 관찰값과 별개 source
  teacherPraises: string[];
  goodThings: string[];
  homework: { completed: number; evaluated: number; sentence: string } | null;
  vocab: { percents: number[]; rise: number | null; sentence: string | null } | null;
  attendance: { attended: number; total: number; sentence: string | null } | null;
  teacherHighlights: string[];
  nextGoals: string[];
  // 응원 문구 "조금만 더!" — 아깝게 놓친 성장왕(최대 2개) + 단어 연속 만점 예고 (없으면 빈 배열 → 섹션 숨김)
  cheers: GrowthCheer[];
  // 이번 주가 아직 진행 중인지 — 섹션 안내 문구("이번 주가 끝나기 전에" / "다음 주에")
  cheersOngoing: boolean;
};

export type GrowthCheer = { key: string; emoji: string; text: string };

// 단어 연속 만점 예고 — lib/vocabulary-streak vocabularyStreakChallenge 결과
export type GrowthStreakChallenge = { current: number; milestone: 3 | 5 };

export function streakChallengeSentence(challenge: GrowthStreakChallenge) {
  return `단어시험 1번만 더 만점이면 ${challenge.milestone}연속 만점이에요!`;
}

export function toGrowthBadge(type: GrowthAchievementType, detail?: string): GrowthBadge {
  return {
    type,
    emoji: growthEmojis[type],
    label: growthLabels[type],
    sentence: growthAchievedSentences[type],
    ...(detail ? { detail } : {}),
  };
}

// 판정 결과 → 배지 (숙제왕·복습왕·시험 성장왕은 근거 한 줄 포함). monthLabel = 시험 성장왕 결산 달 ("11월")
export function growthBadgesOf(
  growth: Pick<WeeklyGrowthResult, "achieved" | "stats" | "homeworkDueDates">,
  monthLabel: string | null,
): GrowthBadge[] {
  return growth.achieved.map((type) => toGrowthBadge(type, growthBadgeDetail(type, growth, monthLabel)));
}

// ---- 주간/월간 기간 (KST date-only, UTC 정오 anchor 연산이라 경계 안전) ----
// 왕 판정 엔진(lib/growth.ts)은 기간 record 배열 + 최소 기록 표(주 2 / 월 4)만 다르게 받는다 —
// 여기서 기간 range만 주/월로 계산해 같은 엔진에 전달한다 (월간 전용 알고리즘 금지).

export type GrowthViewMode = "week" | "month";

export function growthPeriodRange(
  anchorDate: string,
  mode: GrowthViewMode,
): { start: string; end: string } {
  if (mode === "month") {
    const year = Number(anchorDate.slice(0, 4));
    const month = Number(anchorDate.slice(5, 7));
    // Date.UTC(y, m, 0) = m월의 마지막 날 (m은 1-based month) — 윤년/월 길이 자동 처리
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      start: `${anchorDate.slice(0, 7)}-01`,
      end: `${anchorDate.slice(0, 7)}-${String(lastDay).padStart(2, "0")}`,
    };
  }
  // 주간: 한국 기준 월요일 시작 (일요일도 그 주의 월요일로)
  const start = addDaysStr(anchorDate, -((dayOfWeekOf(anchorDate) + 6) % 7));
  return { start, end: addDaysStr(start, 6) };
}

// 이전/다음 기간의 anchor — week는 ±7일(요일 유지), month는 이전/다음 달의 1일.
// 연도 경계(12월→1월, 1월→12월)는 date 연산이 자연 처리한다.
export function shiftGrowthAnchor(
  anchorDate: string,
  mode: GrowthViewMode,
  direction: 1 | -1,
): string {
  if (mode === "week") {
    return addDaysStr(anchorDate, 7 * direction);
  }
  const { start, end } = growthPeriodRange(anchorDate, "month");
  return direction === 1 ? addDaysStr(end, 1) : growthPeriodRange(addDaysStr(start, -1), "month").start;
}

// ---- 월 결산형 (단어왕·문법왕·독해왕 성장왕 + 만점왕) ----
// 계산 기간(CALCULATION WINDOW)은 항상 한 달 전체(KST 1일~말일, growthPeriodRange "month").
// 표시 기간(DISPLAY WINDOW): 월간 보기 = 선택한 달 / 주간 보기 = 그 달 마지막 날이 들어 있는 주(월말 주)에만.
// 월말 주가 다음 달에 걸쳐도(10/26~11/1) 그 주에 말일이 있는 달(10월)의 결과다 — 다음 달은 그 달 월말 주까지 없음.
// 완료된 일지만 세므로 아직 하지 않은 시험은 들어가지 않고, 월말까지 결과가 추가되면 다시 계산된다 (저장 없음).
export function wordKingMonthFor(
  mode: GrowthViewMode,
  period: { start: string; end: string },
): { start: string; end: string; label: string } | null {
  const month = growthPeriodRange(period.start, "month");
  if (mode === "week" && month.end > period.end) {
    return null; // 이 주에는 어떤 달의 말일도 없다 — 월초/월중 주
  }
  return { ...month, label: `${Number(month.start.slice(5, 7))}월` };
}

// 월간 표시 라벨: "2026년 9월"
export function growthMonthLabel(anchorDate: string): string {
  return `${Number(anchorDate.slice(0, 4))}년 ${Number(anchorDate.slice(5, 7))}월`;
}

// ---- 왕중왕 (derived UI only) ----
// 현재 목록에 표시되는 학생들의 "실제 획득 왕 개수" 최댓값. 왕중왕은 왕 title 데이터가
// 아니라 화면 파생 배지일 뿐 — achievements 배열/count에 절대 포함하지 않고 DB에도
// 저장하지 않는다 (순환 계산 금지).
export function kingOfKingsMaxCount(titleCounts: readonly number[]): number {
  let max = 0;
  for (const count of titleCounts) {
    if (count > max) {
      max = count;
    }
  }
  return max;
}

// 전원 0개면 왕중왕 없음. 동점자는 전부 공동 왕중왕 (한 명만 임의 선정 금지).
export function isKingOfKings(titleCount: number, maxTitleCount: number): boolean {
  return maxTitleCount > 0 && titleCount === maxTitleCount;
}

// ---- 이번 주 잘한 일: 구조화된 관찰값 → deterministic 학생용 문장 ----
// 같은 category가 여러 번 관찰돼도 대표 문장 하나만 쓴다 (반복 금지).
const observationPhrases: Partial<Record<GrowthAchievementType, string>> = {
  question_master: "궁금한 것을 적극적으로 질문했어요.",
  kindness_master: "친구를 배려하는 모습을 보여줬어요.",
  effort_master: "어려운 문제도 끝까지 해보려고 노력했어요.",
  presentation_master: "수업에 자신 있게 참여했어요.",
  focus_master: "수업에 집중하는 모습을 보여줬어요.",
};

// ---- 이번 주의 한마디 (deterministic — AI provider가 없는 환경에서도 항상 동작) ----
// 가장 의미 있는 성장 포인트 1~3개를 자연스럽게 연결한다. 없는 사실은 만들지 않는다.
const encouragementPriority: GrowthAchievementType[] = [
  "question_master",
  "kindness_master",
  "effort_master",
  "makeup_master",
  "vocabulary_master",
  "grammar_master",
  "reading_master",
  "homework_master",
  "review_master",
  "focus_master",
  "presentation_master",
  "attendance_master",
];

const connectiveFragments: Record<GrowthAchievementType, string> = {
  question_master: "궁금한 것을 적극적으로 질문하고",
  kindness_master: "친구를 배려하고",
  effort_master: "어려운 것도 포기하지 않고 노력하고",
  vocabulary_master: "단어시험을 꾸준히 통과하고",
  grammar_master: "문법시험을 꾸준히 통과하고",
  reading_master: "독해시험을 꾸준히 통과하고",
  homework_master: "숙제를 꾸준히 챙기고",
  review_master: "온라인 복습을 꾸준히 하고",
  focus_master: "수업에 집중하고",
  presentation_master: "자신 있게 발표하고",
  attendance_master: "수업에 빠짐없이 참여하고",
  makeup_master: "놓친 부분도 꼼꼼하게 채우고",
};

const finalFragments: Record<GrowthAchievementType, string> = {
  question_master: "궁금한 것을 적극적으로 질문한",
  kindness_master: "친구를 배려한",
  effort_master: "어려운 것도 끝까지 노력한",
  vocabulary_master: "단어시험을 꾸준히 통과한",
  grammar_master: "문법시험을 꾸준히 통과한",
  reading_master: "독해시험을 꾸준히 통과한",
  homework_master: "숙제를 성실하게 해온",
  review_master: "온라인 복습을 꾸준히 해낸",
  focus_master: "수업에 집중한",
  presentation_master: "자신 있게 발표한",
  attendance_master: "수업에 빠짐없이 참여한",
  makeup_master: "놓친 부분까지 꼼꼼하게 채운",
};

const singleAchievementEncouragements: Record<GrowthAchievementType, string> = {
  question_master: "궁금한 것을 적극적으로 질문하며 한 걸음 더 성장했어요!",
  kindness_master: "친구를 배려하는 따뜻한 마음이 정말 멋졌어요! 💗",
  effort_master: "이번 주에도 포기하지 않고 끝까지 노력하는 모습이 정말 멋졌어요! 🌱",
  vocabulary_master: "꾸준히 준비한 만큼 멋진 결과가 따라왔어요. 정말 잘했어요! ⭐",
  grammar_master: "문법시험을 꾸준히 통과했어요. 정말 잘했어요! ✏️",
  reading_master: "독해시험을 꾸준히 통과했어요. 정말 잘했어요! 📖",
  homework_master: "숙제를 꾸준히 챙기는 성실한 모습이 정말 멋졌어요!",
  review_master: "온라인 복습을 꾸준히 해내는 모습이 정말 멋졌어요! 💻",
  focus_master: "수업에 집중하는 모습이 한 주 내내 반짝반짝 빛났어요!",
  presentation_master: "수업에 자신 있게 참여하는 모습이 정말 멋졌어요!",
  attendance_master: "수업에 빠짐없이 정시에 참여했어요. 정말 잘했어요!",
  makeup_master: "놓친 수업도 꼼꼼하게 보충하며 빈틈없이 채웠어요. 정말 멋져요! 🧩",
};

export function buildEncouragement(
  achieved: GrowthAchievementType[],
  vocabTrend: { rise: number } | null,
): string {
  const picked = encouragementPriority.filter((type) => achieved.includes(type)).slice(0, 3);

  if (picked.length === 0) {
    if (vocabTrend) {
      return `최근 단어시험에서 ${vocabTrend.rise}점이나 성장했어요. 이번 주도 잘하고 있어요! 🌱`;
    }
    return "이번 주에도 하나씩 배워가고 있어요. 다음 수업도 힘내봐요! 🌱";
  }

  if (picked.length === 1) {
    return singleAchievementEncouragements[picked[0]];
  }

  const heads = picked.slice(0, -1).map((type) => connectiveFragments[type]);
  const tail = finalFragments[picked[picked.length - 1]];
  return `${heads.join(", ")}, ${tail} 모습이 정말 멋졌어요! 🌱`;
}

export type BuildGrowthNoteInput = {
  studentName: string;
  groupNames: string[];
  weekStart: string;
  weekEnd: string;
  weekRecords: GrowthNoteLessonRecord[];
  // 선택한 주 이전까지의 최근 유효 단어시험 % (오래된 → 최신, bounded) — "단어 성장" 사실 문구
  recentVocabPercents: number[];
  // 숙제왕 — 이번 주 배정 숙제 (lib/growth-awards periodHomeworkFor)
  periodHomework?: PeriodHomework;
  // 단어왕·문법왕·독해왕 — 월말 주일 때만 그 달 확정 시험 통과 집계 (lib/growth monthlyTestStatsByStudent)
  periodTests?: WeeklyGrowthInput["periodTests"];
  // 시험 성장왕 결산 달 라벨 ("11월") — 배지 근거 한 줄
  testMonthLabel?: string | null;
  // 이번 주 Teacher manual 칭찬 코멘트 원문 (오래된 → 최신)
  weekPraiseComments: string[];
  // 이번 주 평가 대상 보충수업 (scopeMakeupsToWeek 적용 후)
  weekMakeups: MakeupLike[];
  // 오늘이 이 주 안인지 (응원 문구 말투 · 틈새왕 응원은 진행 중인 주만)
  ongoing: boolean;
  // 단어 연속 만점 예고 (다음 시험이 만점이면 3/5연속) — 없으면 null
  streakChallenge?: GrowthStreakChallenge | null;
};

export function buildGrowthNoteViewModel(input: BuildGrowthNoteInput): StudentGrowthNoteViewModel {
  const weekRecords: WeeklyGrowthInput["weekRecords"] = input.weekRecords.map((record) => ({
    attendance: record.attendance,
    focusLevel: record.focusLevel,
    participationLevel: record.participationLevel,
    questionLevel: record.questionLevel,
    kindnessLevel: record.kindnessLevel,
    effortLevel: record.effortLevel,
    onlineReviewCompleted: record.onlineReviewCompleted,
  }));

  // 학생 성장노트는 주간 화면 — 비율형 최소 기록은 주간 기준
  const growth = computeWeeklyGrowth({
    mode: "week",
    weekRecords,
    recentVocabPercents: input.recentVocabPercents,
    periodHomework: input.periodHomework,
    periodTests: input.periodTests,
    weekMakeups: input.weekMakeups,
  });

  // 잘한 일: structured 관찰값에서 positive가 1회라도 있으면 대표 문장 1개 (중복/반복 금지).
  // Teacher manual 칭찬은 여기 섞지 않는다 — "이번 주 선생님의 칭찬"이 별도 섹션.
  const goodThings: string[] = [];
  for (const [type, phrase] of Object.entries(observationPhrases) as [
    GrowthAchievementType,
    string,
  ][]) {
    const stat = growth.stats[type];
    if (stat && stat.positive > 0 && !goodThings.includes(phrase)) {
      goodThings.push(phrase);
    }
  }

  // 이번 주 선생님의 칭찬: Teacher가 [칭찬 한표]로 직접 남긴 코멘트 원문만 사용.
  // 원문에 없는 사실을 새로 만들지 않도록 요약 생성 없이 원문을 그대로 보여준다.
  // 완전히 동일한 문장만 1회로 dedupe하고, Teacher 기록을 조용히 누락하지 않는다
  // (극단적으로 많은 경우 대비 safeguard 12개).
  const teacherPraises = [
    ...new Set(input.weekPraiseComments.map((comment) => comment.trim()).filter(Boolean)),
  ].slice(0, 12);

  // 숙제: 숙제왕과 같은 배정 숙제 기록이 있으면 그것으로 (배지와 숫자가 엇갈리지 않게),
  // 배정 숙제가 없는 반은 일지의 숙제 검사로. 사실 기반, 부정 표현 없이.
  const assigned = input.periodHomework && input.periodHomework.total > 0 ? input.periodHomework : null;
  const homeworkEvaluated = assigned
    ? assigned.total
    : input.weekRecords.filter((r) => r.homeworkStatus !== null).length;
  const homeworkCompleted = assigned
    ? assigned.completed
    : input.weekRecords.filter((r) => r.homeworkStatus === "completed").length;
  const homeworkUnit = assigned ? "개" : "번";
  const homework =
    homeworkEvaluated > 0
      ? {
          completed: homeworkCompleted,
          evaluated: homeworkEvaluated,
          sentence:
            homeworkCompleted === homeworkEvaluated
              ? "이번 주 숙제를 모두 잘 챙겼어요!"
              : `이번 주 숙제 ${homeworkEvaluated}${homeworkUnit} 중 ${homeworkCompleted}${homeworkUnit} 완료했어요.`,
        }
      : null;

  // 단어: 최근 유효 시험 최대 3회. 상승이면 성장 문장, 아니면 중립 표시. Trend 조작 금지.
  const recentPercents = input.recentVocabPercents.slice(-3);
  const vocab =
    recentPercents.length > 0
      ? {
          percents: recentPercents,
          rise: growth.vocabTrend?.rise ?? null,
          sentence: growth.vocabTrend
            ? `최근 시험에서 ${growth.vocabTrend.rise}점 성장했어요!`
            : recentPercents.length === 1
              ? `이번 시험 ${recentPercents[0]}점!`
              : null,
        }
      : null;

  // 출석: 지각도 "참여한 날"로 센다 — 학생용 화면에서 부정 강조 금지
  const attended = input.weekRecords.filter((r) => r.attendance !== "absent").length;
  const attendance =
    input.weekRecords.length > 0
      ? {
          attended,
          total: input.weekRecords.length,
          sentence: growth.achieved.includes("attendance_master")
            ? "이번 주 수업에 빠짐없이 정시에 참여했어요!"
            : null,
        }
      : null;

  // 선생님이 발견한 멋진 모습: 잘한 부분(strengths)만 사용 — 보완점/메모는 절대 넣지 않는다
  const teacherHighlights = [
    ...new Set(
      input.weekRecords
        .map((record) => record.strengths?.trim())
        .filter((text): text is string => Boolean(text)),
    ),
  ].slice(0, 3);

  // 응원 문구 "조금만 더!" — 아깝게 놓친 성장왕(학생 화면은 최대 2개) 다음에 단어 연속 만점 예고
  const nearMisses = growthNearMisses(growth, { mode: "week", ongoing: input.ongoing }).slice(
    0,
    GROWTH_NEAR_MISS_STUDENT_LIMIT,
  );
  const cheers: GrowthCheer[] = nearMisses.map((miss) => ({
    key: miss.type,
    emoji: growthEmojis[miss.type],
    text: growthNearMissSentence(miss, input.ongoing),
  }));
  if (input.streakChallenge) {
    cheers.push({ key: "vocab-streak", emoji: "✨", text: streakChallengeSentence(input.streakChallenge) });
  }

  // 다음 주 작은 목표: 학생에게 보여도 되는 wording만 deterministic 생성 (최대 2개)
  const nextGoals: string[] = [];
  if (input.weekRecords.some((record) => record.vocabRetest)) {
    nextGoals.push("단어를 한 번 더 복습해서 다시 도전해보기");
  }
  // 숙제왕 응원 문구가 이미 같은 말을 하면 목표에서 뺀다
  if (homework && homework.completed < homework.evaluated && !nearMisses.some((miss) => miss.type === "homework_master")) {
    nextGoals.push("다음 주에는 숙제를 모두 챙겨보기");
  }

  return {
    studentName: input.studentName,
    groupNames: input.groupNames,
    weekStart: input.weekStart,
    weekEnd: input.weekEnd,
    hasWeekRecords: input.weekRecords.length > 0,
    badges: growthBadgesOf(growth, input.testMonthLabel ?? null),
    encouragement: buildEncouragement(growth.achieved, growth.vocabTrend),
    teacherPraises,
    goodThings: goodThings.slice(0, 5),
    homework,
    vocab,
    attendance,
    teacherHighlights,
    nextGoals: nextGoals.slice(0, 2),
    cheers,
    cheersOngoing: input.ongoing,
  };
}
