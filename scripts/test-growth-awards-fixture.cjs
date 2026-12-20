/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS harness; no new application dependencies. */
// 성장왕·왕 회귀 fixture — 실제 production helper(computeWeeklyGrowth, periodHomeworkFor, monthlyTestStatsByStudent,
// buildStudentGrowthMetrics, computeGrowthAwards, vocabulary streak, 왕중왕)를 고정 입력으로 호출해 고정 기대값과 비교한다.
// 기대값은 손으로 적은 literal이다 (실행 결과로 자동 갱신하지 않는다). 소스 파일이 바뀌는 것 자체는 실패 조건이 아니다.
// FIXTURE_PRINT=1 로 실행하면 현재 결과를 출력만 한다 (기대값을 새로 정할 때 사람이 검토해서 옮겨 적는 용도).
//
// 규칙 (2026-12 정리):
//   성장왕 12개 — 학생마다 따로 판정
//     비율형      주 2회·월 4회 이상 + 기준 비율: 숙제왕(숙제 마감일 수 / 숙제 개수 완료율 80%), 복습왕(80%), 태도 5종(60%)
//     전부 달성형  1회 이상 + 100%: 개근, 틈새왕
//     월 결산형    한 달 확정 시험 1회 이상 + 통과율 80%: 단어왕·문법왕·독해왕 (주간은 월말 주에만)
//   왕 2개 — 반 비교: 도약왕, 만점왕(3연속 + 5연속 달성 횟수, 월 결산형)
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const ts = require("typescript");

const root = path.resolve(__dirname, "..");
const cache = new Map();
function load(file) {
  file = path.resolve(root, file);
  if (!fs.existsSync(file)) file += fs.existsSync(`${file}.ts`) ? ".ts" : ".tsx";
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} };
  cache.set(file, loaded);
  const req = (id) => (id.startsWith("@/") ? load(id.slice(2)) : id.startsWith(".") ? load(path.resolve(path.dirname(file), id)) : require(id));
  const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(req, loaded, loaded.exports);
  return loaded.exports;
}

const growth = load("lib/growth");
const awardsLib = load("lib/growth-awards");
const note = load("lib/growth-note");
const guideLib = load("lib/growth-guide");
const streakLib = load("lib/vocabulary-streak");
const assessments = load("lib/assessments");

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log(`PASS ${name}`); }

// ── 고정 입력 ──
// 반 학생 4명. 기준 주 2026-11-16(월)~11-22(일), 이전 주 11-09~15.
// 수업 기록 row (getGrowthLessonRows 모양)
function lessonRow(student, date, fields = {}) {
  return {
    student_id: student,
    daily_log_id: `log-${student}-${date}`,
    class_date: date,
    log_status: "completed",
    attendance: fields.attendance ?? "present",
    homework_status: null,
    vocab_correct: null,
    vocab_total: null,
    vocab_retest: false,
    focus_level: fields.focus ?? null,
    participation_level: fields.participation ?? null,
    question_level: null,
    kindness_level: fields.kindness ?? null,
    effort_level: fields.effort ?? null,
    strengths: null,
    online_review_completed: fields.review ?? null,
    assessment_totals: null,
    assessment_results: null,
  };
}

const ROWS = [
  // A — 전부 정시 / 집중 좋음 2/3 (66.7% — 태도 60% 통일로 통과) / 복습 2/2 (미평가 1 제외)
  lessonRow("A", "2026-11-16", { focus: "good", review: true }),
  lessonRow("A", "2026-11-18", { focus: "good", review: true }),
  lessonRow("A", "2026-11-20", { focus: "normal", review: null }),
  // B — 지각 1 / 참여 적극 1/2 (50%) / 복습 1/2 (50%)
  lessonRow("B", "2026-11-16", { attendance: "late", participation: "active", review: true }),
  lessonRow("B", "2026-11-18", { participation: "normal", review: false }),
  lessonRow("B", "2026-11-20", {}),
  // C — 전부 정시 / 배려 좋음 2/2 / 복습 평가 1회뿐 (주간 최소 2 미달)
  lessonRow("C", "2026-11-17", { kindness: "good", review: true }),
  lessonRow("C", "2026-11-19", { kindness: "good", review: null }),
  // D — 이전 주 복습 0/3 → 이번 주 복습 4/5 (80% 경계) / 노력 높음 2/3 / 전부 정시
  lessonRow("D", "2026-11-10", { review: false }),
  lessonRow("D", "2026-11-12", { review: false }),
  lessonRow("D", "2026-11-14", { review: false }),
  lessonRow("D", "2026-11-16", { effort: "high", review: true }),
  lessonRow("D", "2026-11-17", { effort: "high", review: true }),
  lessonRow("D", "2026-11-18", { effort: "normal", review: true }),
  lessonRow("D", "2026-11-19", { review: true }),
  lessonRow("D", "2026-11-20", { review: false }),
];

// 배정 숙제 (getGrowthHomeworkRows → AwardHomeworkRecord 모양)
const hw = (id, dueDate, assignedStudentId, completedAt, attendeeStudentIds = []) => ({
  id, dueDate, completed: completedAt !== null, completedAt, assignedStudentId, attendeeStudentIds,
});
const HOMEWORK = [
  hw("h1", "2026-11-16", null, "2026-11-15T10:00:00Z", ["A", "B", "C"]), // 공통 숙제
  // A — 11/16에 2개(h1·h2) + 11/18에 1개 → 마감일 2번 · 3/3
  hw("h2", "2026-11-16", "A", "2026-11-15T10:00:00Z"),
  hw("h3", "2026-11-18", "A", "2026-11-18T10:00:00Z"),
  // B — 11/16에만 2개(h1·h4) → 숙제는 2개지만 마감일 1번 (숙제왕 아님 — 마감일 수로 세는 이유)
  hw("h4", "2026-11-16", "B", "2026-11-15T10:00:00Z"),
  // C — 마감일 4번 · 숙제 5개 중 4개 (80% 경계)
  hw("h5", "2026-11-18", "C", "2026-11-18T10:00:00Z"),
  hw("h6", "2026-11-19", "C", "2026-11-19T10:00:00Z"),
  hw("h7", "2026-11-20", "C", "2026-11-20T10:00:00Z"),
  hw("h8", "2026-11-20", "C", null),
  // D — 마감일 4번 · 4개. h12는 주가 끝난 뒤(11/24 KST) 완료 → 주간 3/4(75%), 월간 4/4
  hw("h9", "2026-11-17", "D", "2026-11-17T10:00:00Z"),
  hw("h10", "2026-11-18", "D", "2026-11-18T10:00:00Z"),
  hw("h11", "2026-11-19", "D", "2026-11-19T10:00:00Z"),
  hw("h12", "2026-11-20", "D", "2026-11-24T10:00:00Z"),
];

// 확정 시험 이력 (getCompletedAssessmentHistory 모양 — 완료 일지만)
const testRow = (student, date, category, correct, retest = false, total = 20) => ({
  student_id: student, daily_log_id: `t-${student}-${date}-${category}`, attendance: "present", class_date: date,
  log_created_at: `${date}T09:00:00Z`, vocab_correct: null, vocab_retest: false, vocab_total: null,
  assessment_totals: [{ id: category, category, total }], assessment_results: { [category]: { correct, retest } },
});
const HISTORY = [
  // A 단어 — 10월 3연속(10/09) 후 끊김, 11월 5회 연속 만점 → 11/06 3연속 · 11/11 5연속. 11월 통과 5/5
  testRow("A", "2026-10-05", "vocabulary", 20), testRow("A", "2026-10-07", "vocabulary", 20), testRow("A", "2026-10-09", "vocabulary", 20),
  testRow("A", "2026-10-12", "vocabulary", 18),
  testRow("A", "2026-11-02", "vocabulary", 20), testRow("A", "2026-11-04", "vocabulary", 20), testRow("A", "2026-11-06", "vocabulary", 20),
  testRow("A", "2026-11-09", "vocabulary", 20), testRow("A", "2026-11-11", "vocabulary", 20),
  // B 단어 — 3연속(11/07), 재시험 1회, 3연속(11/17) → 연속 만점 2번. 통과 6/7. 문법 3/4 (75% → 문법왕 아님)
  testRow("B", "2026-11-03", "vocabulary", 20), testRow("B", "2026-11-05", "vocabulary", 20), testRow("B", "2026-11-07", "vocabulary", 20),
  testRow("B", "2026-11-10", "vocabulary", 15, true),
  testRow("B", "2026-11-12", "vocabulary", 20), testRow("B", "2026-11-14", "vocabulary", 20), testRow("B", "2026-11-17", "vocabulary", 20),
  testRow("B", "2026-11-04", "grammar", 18), testRow("B", "2026-11-11", "grammar", 12, true),
  testRow("B", "2026-11-18", "grammar", 19), testRow("B", "2026-11-25", "grammar", 20),
  // C 단어 3/3 (11/24 3연속) · 문법 4/5 (80% 경계 → 문법왕)
  testRow("C", "2026-11-03", "vocabulary", 20), testRow("C", "2026-11-05", "vocabulary", 20), testRow("C", "2026-11-24", "vocabulary", 20),
  testRow("C", "2026-11-02", "grammar", 20), testRow("C", "2026-11-09", "grammar", 10, true), testRow("C", "2026-11-16", "grammar", 17),
  testRow("C", "2026-11-23", "grammar", 18), testRow("C", "2026-11-27", "grammar", 16),
  // D 독해 1/1 (월 결산형 최소 1회)
  testRow("D", "2026-11-25", "reading", 18),
];

const STUDENTS = ["A", "B", "C", "D"];

// 성장노트 반 화면과 같은 순서로 production helper를 호출한다 (app/growth-notes/page.tsx GroupStudentList)
function board({ mode, anchor, today }) {
  const { start: periodStart, end: periodEnd } = note.growthPeriodRange(anchor, mode);
  const effectiveEnd = periodEnd < today ? periodEnd : today;
  const previousRange = note.growthPeriodRange(note.shiftGrowthAnchor(anchor, mode, -1), mode);
  const previousPeriod = { start: previousRange.start, end: previousRange.end < today ? previousRange.end : today };
  const history = HISTORY.filter((row) => row.class_date <= periodEnd);
  const vocabularyTests = streakLib.vocabularyTestsOf(history);
  const wordKingMonth = note.wordKingMonthFor(mode, { start: periodStart, end: periodEnd });
  const testStats = wordKingMonth ? growth.monthlyTestStatsByStudent(history, wordKingMonth) : new Map();
  const vocabularyStreaks = new Map(STUDENTS.map((id) => [id, streakLib.computeVocabularyStreak(vocabularyTests.get(id) ?? [])]));
  const lessonRows = ROWS.filter((row) => row.class_date <= periodEnd);
  const homework = HOMEWORK.filter((item) => item.dueDate >= previousPeriod.start && item.dueDate <= effectiveEnd);
  const current = { start: periodStart, end: effectiveEnd };

  const achievements = {};
  const badges = {};
  const nearMisses = {};
  // 응원 문구 — 오늘이 기간 안이면 진행 중
  const ongoing = today <= periodEnd;
  for (const id of STUDENTS) {
    const rows = lessonRows.filter((row) => row.student_id === id);
    const periodRows = rows.filter((row) => row.class_date >= periodStart);
    const result = growth.computeWeeklyGrowth({
      mode,
      weekRecords: periodRows.map((row) => ({
        attendance: row.attendance, focusLevel: row.focus_level, participationLevel: row.participation_level,
        questionLevel: row.question_level, kindnessLevel: row.kindness_level, effortLevel: row.effort_level,
        onlineReviewCompleted: row.online_review_completed,
      })),
      recentVocabPercents: growth.recentVocabPercentsOf(rows),
      periodHomework: awardsLib.periodHomeworkFor(id, homework, current),
      periodTests: wordKingMonth ? testStats.get(id) ?? {} : undefined,
      weekMakeups: [],
    });
    achievements[id] = result.achieved;
    badges[id] = note.growthBadgesOf(result, wordKingMonth?.label ?? null);
    nearMisses[id] = growth.growthNearMisses(result, { mode, ongoing }).map((miss) => miss.type);
  }
  const metrics = awardsLib.buildStudentGrowthMetrics({
    studentIds: STUDENTS,
    lessons: lessonRows.map((row) => ({ studentId: row.student_id, classDate: row.class_date, onlineReviewCompleted: row.online_review_completed })),
    homework,
    current,
    previous: previousPeriod,
    vocabularyMonth: wordKingMonth,
    vocabularyStreaks,
  });
  const awards = awardsLib.computeGrowthAwards([...metrics.values()], mode, wordKingMonth);
  const won = awardsLib.awardsWonByStudent(awards);
  const winners = Object.fromEntries(awardsLib.growthAwardKeys.map((key) => [key, awards[key].winners.map((m) => m.studentId).sort()]));
  // 왕중왕 count = 성장왕 수 + 왕 수 (page.tsx titleCountByStudent)
  const titleCounts = STUDENTS.map((id) => achievements[id].length + (won.get(id)?.length ?? 0));
  const max = note.kingOfKingsMaxCount(titleCounts);
  const kings = STUDENTS.filter((id, index) => note.isKingOfKings(titleCounts[index], max));
  return { achievements, badges, nearMisses, winners, awards, kings };
}

const scenarios = {
  // 월중 주 — 월 결산형(시험 성장왕·만점왕)은 선정하지 않는다
  week: { mode: "week", anchor: "2026-11-18", today: "2026-11-26" },
  month: { mode: "month", anchor: "2026-11-18", today: "2026-12-05" },
  // 11월 말일(11/30)이 든 주 — 월 결산형은 11월 전체 결과로
  monthEndWeek: { mode: "week", anchor: "2026-11-30", today: "2026-12-05" },
};

if (process.env.FIXTURE_PRINT) {
  for (const [name, scenario] of Object.entries(scenarios)) {
    const result = board(scenario);
    console.log(name, JSON.stringify({ achievements: result.achievements, nearMisses: result.nearMisses, winners: result.winners, kings: result.kings }));
  }
  process.exit(0);
}

// ── 기대값 (손으로 계산) ──
const EXPECTED = {
  week: {
    achievements: {
      // 숙제 마감일 2번 3/3 · 복습 2/2 · 집중 2/3 · 전부 정시
      A: ["homework_master", "review_master", "focus_master", "attendance_master"],
      // 숙제 마감일 1번(숙제 2개) · 복습 50% · 참여 50% · 지각
      B: [],
      // 숙제 마감일 4번 4/5(80%) · 복습 평가 1회 · 배려 2/2 · 전부 정시
      C: ["homework_master", "kindness_master", "attendance_master"],
      // 숙제 3/4(75% — h12는 주 끝난 뒤 완료) · 복습 4/5(80%) · 노력 2/3 · 전부 정시
      D: ["review_master", "effort_master", "attendance_master"],
    },
    // 응원 문구(1개 차이): B 복습 1/2 → 2/2, 참여 1/2 → 2/2 / D 숙제 3/4 → 4/4 (마감일 4번)
    // A·C는 받을 수 있는 건 다 받았고 나머지는 최소 기록 미달 · B 숙제는 마감일 1번이라 제외 · B 지각은 개근이라 제외
    nearMisses: { A: [], B: ["review_master", "presentation_master"], C: [], D: ["homework_master"] },
    // 도약왕: D만 이전 주 기록 3개(복습 0/3) → 이번 주 7/9. 만점왕: 월중 주라 선정 안 함
    winners: { improvement: ["D"], vocabPerfect: [] },
    // A 4개 · B 0 · C 3 · D 3 + 도약왕 = 4
    kings: ["A", "D"],
  },
  month: {
    achievements: {
      // 월간 최소 4회: 숙제 마감일 2번·복습 2회·집중 3회 모두 미달 / 단어 5/5
      A: ["attendance_master", "vocabulary_master"],
      // 지각 / 단어 6/7 / 문법 3/4(75%)
      B: ["vocabulary_master"],
      // 숙제 마감일 4번 4/5 / 배려 2회(미달) / 단어 3/3 / 문법 4/5
      C: ["homework_master", "attendance_master", "vocabulary_master", "grammar_master"],
      // 숙제 4/4(11/24 완료가 월 안) / 복습 4/8(50%) / 노력 3회(미달) / 독해 1/1
      D: ["homework_master", "attendance_master", "reading_master"],
    },
    // 응원 문구: B 문법 3/4 → 4/4. D 복습 4/8은 1번 더 좋아도 5/8(63%)라 제외. 나머지는 월간 최소 4회 미달
    nearMisses: { A: [], B: ["grammar_master"], C: [], D: [] },
    // 도약왕: 10월 기록 없음 → 후보 없음. 만점왕: A 3연속1+5연속1 = 2, B 3연속 2 = 2 → 공동
    winners: { improvement: [], vocabPerfect: ["A", "B"] },
    // A 2+1 · B 1+1 · C 4 · D 3
    kings: ["C"],
  },
  monthEndWeek: {
    achievements: {
      // 이 주 수업·숙제 없음 → 11월 결산형만
      A: ["vocabulary_master"],
      B: ["vocabulary_master"],
      C: ["vocabulary_master", "grammar_master"],
      D: ["reading_master"],
    },
    // 11월 결산 시험만 — B 문법 3/4
    nearMisses: { A: [], B: ["grammar_master"], C: [], D: [] },
    winners: { improvement: [], vocabPerfect: ["A", "B"] },
    // A 1+1 · B 1+1 · C 2 · D 1
    kings: ["A", "B", "C"],
  },
};

for (const [name, scenario] of Object.entries(scenarios)) {
  const result = board(scenario);
  check(`${name}: 성장왕`, () => assert.deepEqual(result.achievements, EXPECTED[name].achievements));
  check(`${name}: 응원 문구(아깝게 놓친 성장왕)`, () => assert.deepEqual(result.nearMisses, EXPECTED[name].nearMisses));
  check(`${name}: 왕 winners`, () => assert.deepEqual(result.winners, EXPECTED[name].winners));
  check(`${name}: 왕중왕`, () => assert.deepEqual(result.kings, EXPECTED[name].kings));
}

const week = board(scenarios.week);
const month = board(scenarios.month);
const detailOf = (list, type) => list.find((badge) => badge.type === type)?.detail;

check("숙제왕은 숙제 개수가 아니라 마감일 수로 최소 기준을 센다 (B: 숙제 2개 · 마감일 1번 → 없음)", () => {
  assert.deepEqual(awardsLib.periodHomeworkFor("B", HOMEWORK, { start: "2026-11-16", end: "2026-11-22" }), { dueDates: 1, total: 2, completed: 2 });
  assert.ok(!week.achievements.B.includes("homework_master"));
});
check("숙제왕 완료는 기간 끝 기준 (D: 11/24 완료 → 주간 미완료, 월간 완료)", () => {
  assert.deepEqual(awardsLib.periodHomeworkFor("D", HOMEWORK, { start: "2026-11-16", end: "2026-11-22" }), { dueDates: 4, total: 4, completed: 3 });
  assert.deepEqual(awardsLib.periodHomeworkFor("D", HOMEWORK, { start: "2026-11-01", end: "2026-11-30" }), { dueDates: 4, total: 4, completed: 4 });
});
check("배지 근거 한 줄 — 숙제왕·복습왕·시험 성장왕", () => {
  assert.equal(detailOf(week.badges.A, "homework_master"), "마감일 2번 · 3/3 완료");
  assert.equal(detailOf(week.badges.D, "review_master"), "4/5 완료");
  assert.equal(detailOf(month.badges.C, "grammar_master"), "11월 · 4/5 통과 · 80%");
  assert.equal(detailOf(month.badges.B, "vocabulary_master"), "11월 · 6/7 통과 · 86%");
  assert.equal(detailOf(week.badges.A, "attendance_master"), undefined);
});
check("비율 경계는 정수 비교 (80% = 4/5 통과, 3/4 미달, 0/0 미달)", () => {
  assert.equal(growth.meetsRatio(4, 5, 0.8), true);
  assert.equal(growth.meetsRatio(3, 4, 0.8), false);
  assert.equal(growth.meetsRatio(0, 0, 0.8), false);
  assert.equal(growth.meetsRatio(3, 5, 0.6), true);
});
check("틈새왕 — 보충 1개 이상 + 취소 제외 전부 완료", () => {
  const base = { mode: "week", weekRecords: [], recentVocabPercents: [] };
  const makeup = (status) => ({ status, scheduled_date: "2026-11-18", completed_date: status === "completed" ? "2026-11-18" : null });
  assert.deepEqual(growth.computeWeeklyGrowth({ ...base, weekMakeups: [makeup("completed"), makeup("cancelled")] }).achieved, ["makeup_master"]);
  assert.deepEqual(growth.computeWeeklyGrowth({ ...base, weekMakeups: [makeup("completed"), makeup("scheduled")] }).achieved, []);
  assert.deepEqual(growth.computeWeeklyGrowth({ ...base, weekMakeups: [] }).achieved, []);
});
check("만점왕 근거 — 결산 달 3연속·5연속과 결산 달 끝까지 누적", () => {
  const evidence = month.awards.vocabPerfect.winners.find((winner) => winner.studentId === "A").evidence;
  assert.deepEqual(
    { total: evidence.total, threes: evidence.threes, fives: evidence.fives, lifetimeThrees: evidence.lifetimeThrees, lifetimeFives: evidence.lifetimeFives },
    { total: 2, threes: 1, fives: 1, lifetimeThrees: 2, lifetimeFives: 1 },
  );
  assert.deepEqual(evidence.dates, [{ date: "2026-11-06", milestone: 3 }, { date: "2026-11-11", milestone: 5 }]);
});
check("월중 주의 만점왕은 '월말에 선정' 안내", () => {
  assert.equal(week.awards.vocabPerfect.emptyReason, "monthly_only");
  assert.equal(
    awardsLib.growthAwardEmptyText("vocabPerfect", "monthly_only", "week"),
    "만점왕은 한 달 동안의 기록으로 월말에 선정돼요.",
  );
});
check("안내 카드 — 성장왕 12 (규칙 모양 3묶음) + 왕 2 = 14, 정의 registry와 같은 개수", () => {
  for (const mode of ["week", "month"]) {
    const guide = guideLib.buildGrowthGuide(mode);
    assert.equal(guide.badgeCount, 12);
    assert.equal(guide.awardCount, 2);
    assert.equal(guide.totalCount, 14);
    assert.deepEqual(guide.badges.groups.map((group) => group.shape), ["ratio", "all", "monthly"]);
    assert.equal(guide.badges.groups.reduce((sum, group) => sum + group.items.length, 0), growth.growthAchievementValues.length);
  }
  const weekRatio = guideLib.buildGrowthGuide("week").badges.groups[0];
  assert.equal(weekRatio.items[0].minimum, "이번 주 숙제 마감일 2번 이상 · 완료 80% 이상");
  assert.equal(guideLib.buildGrowthGuide("month").badges.groups[0].items[1].minimum, "이번 달 온라인 복습 평가 4회 이상 · 완료 80% 이상");
});
check("이름·이모지 중복 없음 (성장왕 + 왕)", () => {
  const labels = [...growth.growthAchievementValues.map((type) => growth.growthLabels[type]), ...awardsLib.growthAwardKeys.map((key) => awardsLib.growthAwardMeta[key].label)];
  const emojis = [...growth.growthAchievementValues.map((type) => growth.growthEmojis[type]), ...awardsLib.growthAwardKeys.map((key) => awardsLib.growthAwardMeta[key].emoji)];
  assert.equal(new Set(labels).size, labels.length);
  assert.equal(new Set(emojis).size, emojis.length);
});

// ── 응원 문구 "조금만 더!" ──
check("응원 문구 문장 — 진행 중인 숙제·보충만 '~하면', 나머지는 '차이예요'", () => {
  const sentence = (type, unit, ongoing) => growth.growthNearMissSentence({ type, unit }, ongoing);
  assert.equal(sentence("homework_master", "개", true), "숙제 1개만 더 해 오면 숙제왕이에요!");
  assert.equal(sentence("homework_master", "개", false), "숙제왕까지 딱 1개 차이예요!");
  assert.equal(sentence("review_master", "번", true), "복습왕까지 딱 1번 차이예요!");
  assert.equal(sentence("focus_master", "번", false), "집중왕까지 딱 1번 차이예요!");
  assert.equal(sentence("grammar_master", "번", false), "문법왕까지 시험 1번 차이예요!");
  assert.equal(sentence("makeup_master", "개", true), "보충 1개만 끝내면 틈새왕이에요!");
  assert.equal(growth.growthNearMissShort({ type: "homework_master", unit: "개" }), "📚 숙제왕 1개 차이");
  assert.equal(growth.growthNearMissShort({ type: "grammar_master", unit: "번" }), "✏️ 문법왕 시험 1번 차이");
  assert.equal(growth.growthNearMissShort({ type: "makeup_master", unit: "개" }), "🧩 틈새왕 보충 1개 남음");
});
check("응원 문구 제외 — 최소 기록 미달 · 2개 이상 차이 · 개근 · 끝난 주의 틈새왕", () => {
  const rec = (fields) => ({ attendance: "present", focusLevel: null, participationLevel: null, questionLevel: null, kindnessLevel: null, effortLevel: null, onlineReviewCompleted: null, ...fields });
  const misses = (input, ongoing = false) =>
    growth.growthNearMisses(growth.computeWeeklyGrowth({ mode: "week", recentVocabPercents: [], ...input }), { mode: "week", ongoing }).map((m) => m.type);
  // 집중 평가 1회(좋음) — 주 2회 미달이라 응원하지 않는다 (주 1회 반이 매주 "1번 차이"가 되지 않게)
  assert.deepEqual(misses({ weekRecords: [rec({ focusLevel: "good" })] }), []);
  // 집중 1/5 → 1번 더 좋아도 2/5(40%) — 응원 없음 / 2/4 → 3/4(75%) 응원
  assert.deepEqual(misses({ weekRecords: [rec({ focusLevel: "good" }), ...Array(4).fill(rec({ focusLevel: "normal" }))] }), []);
  assert.deepEqual(misses({ weekRecords: [rec({ focusLevel: "good" }), rec({ focusLevel: "good" }), rec({ focusLevel: "normal" }), rec({ focusLevel: "normal" })] }), ["focus_master"]);
  // 지각 1번 — 개근은 응원 문구에서 뺀다
  assert.deepEqual(misses({ weekRecords: [rec({}), rec({ attendance: "late" })] }), []);
  // 숙제 마감일 2번 2/3 → 3/3이면 받음. 마감일 1번이면 제외
  assert.deepEqual(misses({ weekRecords: [], periodHomework: { dueDates: 2, total: 3, completed: 2 } }), ["homework_master"]);
  assert.deepEqual(misses({ weekRecords: [], periodHomework: { dueDates: 1, total: 3, completed: 2 } }), []);
  // 틈새왕: 남은 보충 1개 — 진행 중인 주만
  const makeup = (status) => ({ status, scheduled_date: "2026-11-18", completed_date: status === "completed" ? "2026-11-18" : null });
  assert.deepEqual(misses({ weekRecords: [], weekMakeups: [makeup("completed"), makeup("scheduled")] }, true), ["makeup_master"]);
  assert.deepEqual(misses({ weekRecords: [], weekMakeups: [makeup("completed"), makeup("scheduled")] }, false), []);
  assert.deepEqual(misses({ weekRecords: [], weekMakeups: [makeup("scheduled"), makeup("scheduled")] }, true), []);
});
check("단어 연속 만점 예고 — 다음 시험이 만점이면 3/5연속, 보는 주 뒤에 시험이 있으면 없음", () => {
  const tests = (dates) => dates.map((date) => ({ date, perfect: true }));
  assert.deepEqual(streakLib.vocabularyStreakChallenge(tests(["2026-11-02", "2026-11-04"]), "2026-11-08"), { current: 2, milestone: 3 });
  assert.deepEqual(streakLib.vocabularyStreakChallenge(tests(["a", "b", "c", "d"].map((_, i) => `2026-11-0${i + 1}`)), "2026-11-08"), { current: 4, milestone: 5 });
  assert.equal(streakLib.vocabularyStreakChallenge(tests(["2026-11-01", "2026-11-02", "2026-11-03"]), "2026-11-08"), null);
  // 5연속 달성 뒤 0부터 다시 → 만점 7번 연속이면 현재 2 → 3연속 예고
  assert.deepEqual(streakLib.vocabularyStreakChallenge(tests([1, 2, 3, 4, 5, 6, 7].map((d) => `2026-11-0${d}`)), "2026-11-08"), { current: 2, milestone: 3 });
  // C: 11/3·11/5 만점 → 11/16 주(끝 11/22) 기준으론 2연속이지만 11/24에 이미 다음 시험을 봤다 → 예고 없음
  const cTests = streakLib.vocabularyTestsOf(HISTORY).get("C");
  assert.equal(streakLib.vocabularyStreakChallenge(cTests, "2026-11-22"), null);
  assert.deepEqual(streakLib.vocabularyStreakChallenge(cTests.filter((t) => t.date <= "2026-11-22"), "2026-11-22"), { current: 2, milestone: 3 });
  // 수업 브리핑도 같은 규칙
  assert.equal(streakLib.nextStreakMilestone(2), 3);
  assert.equal(streakLib.nextStreakMilestone(4), 5);
  assert.equal(streakLib.nextStreakMilestone(3), null);
});
check("학생 성장노트 '조금만 더!' — 최대 2개 + 만점 예고, 숙제 목표와 중복 없음", () => {
  const rec = (fields) => ({ attendance: "present", homeworkStatus: null, focusLevel: null, participationLevel: null, questionLevel: null, kindnessLevel: null, effortLevel: null, onlineReviewCompleted: null, vocabRetest: false, strengths: null, ...fields });
  const base = { studentName: "학생", groupNames: [], weekStart: "2026-11-16", weekEnd: "2026-11-22", recentVocabPercents: [], weekPraiseComments: [], weekMakeups: [] };
  // 숙제 3/4 · 복습 1/2 · 집중 1/2 · 발표 1/2 → 4개 응원 후보 중 앞 2개 + 만점 예고
  const vm = note.buildGrowthNoteViewModel({
    ...base,
    ongoing: true,
    weekRecords: [
      rec({ onlineReviewCompleted: true, focusLevel: "good", participationLevel: "active" }),
      rec({ onlineReviewCompleted: false, focusLevel: "normal", participationLevel: "normal" }),
    ],
    periodHomework: { dueDates: 2, total: 4, completed: 3 },
    streakChallenge: { current: 2, milestone: 3 },
  });
  assert.deepEqual(vm.cheers.map((c) => c.key), ["homework_master", "review_master", "vocab-streak"]);
  assert.equal(vm.cheers[0].text, "숙제 1개만 더 해 오면 숙제왕이에요!");
  assert.equal(vm.cheers[2].text, "단어시험 1번만 더 만점이면 3연속 만점이에요!");
  assert.equal(vm.cheersOngoing, true);
  assert.ok(!vm.nextGoals.includes("다음 주에는 숙제를 모두 챙겨보기"));
  // 숙제 1/4처럼 많이 모자라면 응원 문구 대신 기존 목표
  const far = note.buildGrowthNoteViewModel({ ...base, ongoing: false, weekRecords: [rec({})], periodHomework: { dueDates: 2, total: 4, completed: 1 } });
  assert.deepEqual(far.cheers, []);
  assert.ok(far.nextGoals.includes("다음 주에는 숙제를 모두 챙겨보기"));
});

// 월말평가 석차 배지(1~3등) — 이번 작업과 무관하게 그대로인지 (lib/assessments assessmentRankBadgesOf)
check("month-end rank badges unchanged (top 3 by score, ties share rank)", () => {
  const meRow = (student, score) => ({
    student_id: student, daily_log_id: "me-log", class_date: "2026-11-25", vocab_correct: null, vocab_total: null, vocab_retest: false,
    assessment_totals: [{ id: "m", category: "month_end", total: 100, scoring: "score" }], assessment_results: { m: { score } },
  });
  const rankBadges = assessments.assessmentRankBadgesOf([meRow("P", 92.5), meRow("Q", 95), meRow("R", 92.5), meRow("S", 80)], "2026-11-01", "2026-11-30");
  const label = (id) => (rankBadges.get(id) ?? []).map((badge) => `${badge.emoji}${badge.label}`);
  assert.deepEqual(label("Q").length, 1);
  assert.ok(label("Q")[0].startsWith("🥇"));
  assert.ok(label("P")[0].startsWith("🥈") && label("R")[0].startsWith("🥈"));
  assert.deepEqual(label("S"), []);
});

console.log(`${checks} growth award fixture checks passed`);
