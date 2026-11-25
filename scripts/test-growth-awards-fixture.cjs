/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS harness; no new application dependencies. */
// 성장왕 회귀 fixture — 실제 production helper(computeWeeklyGrowth, buildStudentGrowthMetrics,
// computeGrowthAwards, vocabulary streak/pass, 왕중왕)를 고정 입력으로 호출해 고정 기대값과 비교한다.
// 기대값은 손으로 적은 literal이다 (실행 결과로 자동 갱신하지 않는다). 소스 파일이 바뀌는 것 자체는 실패 조건이 아니다.
// FIXTURE_PRINT=1 로 실행하면 현재 결과를 출력만 한다 (기대값을 새로 정할 때 사람이 검토해서 옮겨 적는 용도).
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
const streakLib = load("lib/vocabulary-streak");
const assessments = load("lib/assessments");

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log(`PASS ${name}`); }

// ── 고정 입력 ──
// 반 학생 3명, 기준 주 2026-11-16(월)~11-22(일), 오늘 2026-11-26 → 주간 effective end = 11-22, 이전 주 11-09~15.
const STUDENTS = ["A", "B", "C"];
const grammar = (id, total = 10) => ({ id, category: "grammar", total });
const reading = (id, total = 10) => ({ id, category: "reading", total });
const vocab = (id, total = 20) => ({ id, category: "vocabulary", total });
let seq = 0;
// 성장노트 수업 기록 row (getGrowthLessonRows 모양 + 일지 status)
function lessonRow(student, date, status, fields, totals, results) {
  seq += 1;
  return {
    student_id: student,
    daily_log_id: `log-${student}-${date}`,
    log_created_at: `${date}T0${seq % 10}:00:00Z`,
    class_date: date,
    log_status: status,
    attendance: fields.attendance ?? "present",
    homework_status: fields.homework ?? null,
    vocab_correct: null,
    vocab_total: null,
    vocab_retest: false,
    focus_level: fields.focus ?? null,
    participation_level: fields.participation ?? null,
    question_level: fields.question ?? null,
    kindness_level: fields.kindness ?? null,
    effort_level: fields.effort ?? null,
    strengths: null,
    online_review_completed: fields.review ?? null,
    assessment_totals: totals,
    assessment_results: results,
  };
}
const full = (id, total = 10) => ({ [id]: { correct: total, retest: false } });
const part = (id, correct) => ({ [id]: { correct, retest: false } });

const ROWS = [
  // A — 문법: 완료 100, 완료 100, 임시저장(draft) 100 → 기존: 최근 3회 100 / 완료만: 2회뿐
  lessonRow("A", "2026-11-09", "completed", { homework: "completed", focus: "good", review: true }, [grammar("g")], full("g")),
  lessonRow("A", "2026-11-16", "completed", { homework: "completed", focus: "good", review: true }, [grammar("g")], full("g")),
  lessonRow("A", "2026-11-18", "completed", { homework: "completed", focus: "good", review: true }, [vocab("v")], { v: { correct: 20, retest: false } }),
  lessonRow("A", "2026-11-20", "draft", { homework: "completed", focus: "good", review: true }, [grammar("g")], full("g")),
  // B — 독해: 완료 100 ×3 뒤에 임시저장 80 → 기존: 최근 3회 [100,100,80] / 완료만: [100,100,100]
  //     문법: 완료 100 ×3 → 양쪽 모두 문법왕
  lessonRow("B", "2026-11-09", "completed", { participation: "active", review: true }, [reading("r"), grammar("g")], { ...full("r"), ...full("g") }),
  lessonRow("B", "2026-11-11", "completed", { participation: "active", review: true }, [reading("r"), grammar("g")], { ...full("r"), ...full("g") }),
  lessonRow("B", "2026-11-16", "completed", { attendance: "late", participation: "active", review: true }, [reading("r"), grammar("g")], { ...full("r"), ...full("g") }),
  lessonRow("B", "2026-11-18", "draft", { participation: "active", review: false }, [reading("r")], part("r", 8)),
  // C — 시험 없음, 태도/숙제만
  lessonRow("C", "2026-11-16", "completed", { homework: "missing", kindness: "good", review: true }, [], {}),
  lessonRow("C", "2026-11-18", "completed", { homework: "completed", kindness: "good", review: true }, [], {}),
  lessonRow("C", "2026-11-20", "completed", { homework: "completed", kindness: "good", review: true }, [], {}),
];
// 확정 시험 이력 (getCompletedAssessmentHistory 모양 — 완료 일지만): 단어 연속 만점/단어왕
const vocabHistory = (student, date, correct, retest = false) => ({
  student_id: student, daily_log_id: `vh-${student}-${date}`, attendance: "present", class_date: date, log_created_at: `${date}T09:00:00Z`,
  vocab_correct: null, vocab_retest: false, vocab_total: null, assessment_totals: [vocab("v")], assessment_results: { v: { correct, retest } },
});
const HISTORY = [
  vocabHistory("A", "2026-11-02", 20), vocabHistory("A", "2026-11-04", 20), vocabHistory("A", "2026-11-18", 20),
  vocabHistory("B", "2026-11-02", 15, true), vocabHistory("B", "2026-11-09", 18), vocabHistory("B", "2026-11-30", 19),
  vocabHistory("C", "2026-11-03", 20), vocabHistory("C", "2026-11-05", 12, true),
];
const HOMEWORK = [
  { id: "h1", dueDate: "2026-11-16", completed: true, completedAt: "2026-11-15T10:00:00Z", assignedStudentId: null, attendeeStudentIds: ["A", "B", "C"] },
  { id: "h2", dueDate: "2026-11-18", completed: true, completedAt: "2026-11-17T10:00:00Z", assignedStudentId: "A", attendeeStudentIds: [] },
  { id: "h3", dueDate: "2026-11-20", completed: false, completedAt: null, assignedStudentId: "B", attendeeStudentIds: [] },
  { id: "h4", dueDate: "2026-11-12", completed: true, completedAt: "2026-11-12T10:00:00Z", assignedStudentId: null, attendeeStudentIds: ["A", "B", "C"] },
];

// 성장노트 반 화면과 같은 순서로 production helper를 호출한다 (app/growth-notes/page.tsx GroupStudentList)
const MAIN = { students: STUDENTS, rows: ROWS, history: HISTORY, homework: HOMEWORK };
function board({ mode, anchor, today, assessmentInput, dataset = MAIN }) {
  const { start: periodStart, end: periodEnd } = note.growthPeriodRange(anchor, mode);
  const effectiveEnd = periodEnd < today ? periodEnd : today;
  const previousRange = note.growthPeriodRange(note.shiftGrowthAnchor(anchor, mode, -1), mode);
  const previousPeriod = { start: previousRange.start, end: previousRange.end < today ? previousRange.end : today };
  const history = dataset.history.filter((row) => row.class_date <= periodEnd);
  const vocabularyTests = streakLib.vocabularyTestsOf(history);
  const wordKingMonth = note.wordKingMonthFor(mode, { start: periodStart, end: periodEnd });
  const vocabularyStreaks = new Map(dataset.students.map((id) => [id, streakLib.computeVocabularyStreak(vocabularyTests.get(id) ?? [])]));
  const lessonRows = dataset.rows.filter((row) => row.class_date <= periodEnd);

  const achievements = {};
  for (const id of dataset.students) {
    const rows = lessonRows.filter((row) => row.student_id === id);
    const periodRows = rows.filter((row) => row.class_date >= periodStart);
    const result = growth.computeWeeklyGrowth({
      weekRecords: periodRows.map((row) => ({
        attendance: row.attendance, homeworkStatus: row.homework_status, focusLevel: row.focus_level,
        participationLevel: row.participation_level, questionLevel: row.question_level, kindnessLevel: row.kindness_level, effortLevel: row.effort_level,
      })),
      ...assessmentInput(rows),
      periodVocabulary: wordKingMonth ? streakLib.vocabularyPassStats(vocabularyTests.get(id) ?? [], wordKingMonth.start, wordKingMonth.end) : undefined,
      weekMakeups: [],
    });
    achievements[id] = [...result.achieved].sort();
  }
  const metrics = awardsLib.buildStudentGrowthMetrics({
    studentIds: dataset.students,
    lessons: lessonRows.map((row) => ({ studentId: row.student_id, classDate: row.class_date, attendance: row.attendance, onlineReviewCompleted: row.online_review_completed })),
    homework: dataset.homework.filter((item) => item.dueDate >= previousPeriod.start && item.dueDate <= effectiveEnd),
    current: { start: periodStart, end: effectiveEnd },
    previous: previousPeriod,
    vocabularyStreaks,
  });
  const awards = awardsLib.computeGrowthAwards([...metrics.values()], mode);
  const won = awardsLib.awardsWonByStudent(awards);
  const winners = Object.fromEntries(awardsLib.growthAwardKeys.map((key) => [key, awards[key].winners.map((m) => m.studentId).sort()]));
  // 왕중왕 count = 성장 배지 수 + 이번 기간 새 왕 수 (page.tsx titleCountByStudent)
  const titleCounts = dataset.students.map((id) => achievements[id].length + (won.get(id)?.length ?? 0));
  const max = note.kingOfKingsMaxCount(titleCounts);
  const kings = dataset.students.filter((id, index) => note.isKingOfKings(titleCounts[index], max));
  return { achievements, winners, kings, titleCounts };
}

// L2 이전 성장노트의 시험 입력 — 수업 기록 rows 전체(임시저장 포함)로 문법/독해 %를 만들던 방식 (변경 전 동작 기록용)
const legacyInput = (rows) => {
  const percents = assessments.assessmentPercentsByCategory(rows);
  return { recentVocabPercents: percents.vocabulary, recentAssessmentPercents: { grammar: percents.grammar, reading: percents.reading } };
};
// 현재 production 입력 — 문법왕/독해왕은 확정 일지 시험만 (lib/growth growthAssessmentInputs)
const productionInput = (rows) => growth.growthAssessmentInputs(rows);

// 왕중왕 파생 변화 확인용 — D는 임시저장 문법 100 덕분에만 문법왕, E는 확정 독해 100 ×3. 나머지 조건은 같다.
const KING = {
  students: ["D", "E"],
  rows: [
    lessonRow("D", "2026-11-09", "completed", {}, [grammar("g")], full("g")),
    lessonRow("D", "2026-11-16", "completed", {}, [grammar("g")], full("g")),
    lessonRow("D", "2026-11-18", "draft", {}, [grammar("g")], full("g")),
    lessonRow("E", "2026-11-09", "completed", {}, [reading("r")], full("r")),
    lessonRow("E", "2026-11-16", "completed", {}, [reading("r")], full("r")),
    lessonRow("E", "2026-11-18", "completed", {}, [reading("r")], full("r")),
  ],
  history: [],
  homework: [],
};

const scenarios = {
  week: { mode: "week", anchor: "2026-11-18", today: "2026-11-26" },
  month: { mode: "month", anchor: "2026-11-18", today: "2026-12-05" },
};

if (process.env.FIXTURE_PRINT) {
  for (const [name, scenario] of Object.entries(scenarios)) {
    console.log(name, "legacy", JSON.stringify(board({ ...scenario, assessmentInput: legacyInput })));
    console.log(name, "production", JSON.stringify(board({ ...scenario, assessmentInput: productionInput })));
  }
  console.log("king legacy", JSON.stringify(board({ ...scenarios.week, assessmentInput: legacyInput, dataset: KING })));
  console.log("king production", JSON.stringify(board({ ...scenarios.week, assessmentInput: productionInput, dataset: KING })));
  process.exit(0);
}
// ── 기대값 (L2 수정 전 동작 — 2026-11-26 production helper 결과를 검토 후 옮겨 적음) ──
// 사람이 확인한 근거:
// - A 문법왕은 임시저장(11/20) 문법 100이 3번째 기록이라서 생긴 것 / B 독해왕 없음은 임시저장 80이 마지막이라서
// - B 개근 없음(11/16 지각), C 꾸준함 없음(숙제 미완료 1회), 월간 단어왕: A 3/3 통과, B 2/3, C 1/2
// - 3연속 만점왕(월간): A가 11/02·11/04·11/18 연속 만점
const EXPECTED_BEFORE = {
  week: {
    achievements: {
      A: ["attendance_master", "consistency_master", "focus_master", "grammar_master"],
      B: ["grammar_master", "presentation_master"],
      C: ["attendance_master", "kindness_master"],
    },
    winners: {
      consistency: ["A", "C"], homework: ["A"], review: ["A", "C"], punctuality: ["A", "C"],
      homeworkStreak: ["A"], improvement: [], vocabStreak3: [], vocabStreak5: [],
    },
    kings: ["A"],
  },
  month: {
    achievements: {
      A: ["attendance_master", "consistency_master", "focus_master", "grammar_master", "vocabulary_master"],
      B: ["grammar_master", "presentation_master"],
      C: ["attendance_master", "kindness_master"],
    },
    winners: {
      consistency: ["A"], homework: [], review: ["A"], punctuality: ["A"],
      homeworkStreak: ["A"], improvement: [], vocabStreak3: ["A"], vocabStreak5: [],
    },
    kings: ["A"],
  },
};

for (const [name, scenario] of Object.entries(scenarios)) {
  const result = board({ ...scenario, assessmentInput: legacyInput });
  check(`baseline ${name}: per-student growth badges`, () => assert.deepEqual(result.achievements, EXPECTED_BEFORE[name].achievements));
  check(`baseline ${name}: award winners`, () => assert.deepEqual(result.winners, EXPECTED_BEFORE[name].winners));
  check(`baseline ${name}: 왕중왕`, () => assert.deepEqual(result.kings, EXPECTED_BEFORE[name].kings));
}

// ── 현재 production 기대값 (L2: 문법왕/독해왕은 확정 일지 시험만) — 의도한 변화만 ──
// - A: 문법왕 없어짐 (임시저장 문법 100을 빼면 확정 기록 2회뿐)
// - B: 독해왕 생김 (임시저장 독해 80을 빼면 확정 최근 3회가 모두 100)
// - 그 외 성장 배지·새 왕 winner는 변경 전과 같다 (출석/숙제/태도/단어왕/연속 만점왕)
const L2_CHANGES = { A: { removed: ["grammar_master"], added: [] }, B: { removed: [], added: ["reading_master"] }, C: { removed: [], added: [] } };
const EXPECTED_AFTER = Object.fromEntries(
  Object.entries(EXPECTED_BEFORE).map(([name, before]) => [
    name,
    {
      achievements: Object.fromEntries(
        Object.entries(before.achievements).map(([id, list]) => [
          id,
          [...list.filter((type) => !L2_CHANGES[id].removed.includes(type)), ...L2_CHANGES[id].added].sort(),
        ]),
      ),
      winners: before.winners,
      kings: ["A"],
    },
  ]),
);
check("L2 expected-after literals (sanity: written changes only touch grammar/reading)", () => {
  assert.deepEqual(EXPECTED_AFTER.week.achievements.A, ["attendance_master", "consistency_master", "focus_master"]);
  assert.deepEqual(EXPECTED_AFTER.week.achievements.B, ["grammar_master", "presentation_master", "reading_master"]);
  assert.deepEqual(EXPECTED_AFTER.month.achievements.A, ["attendance_master", "consistency_master", "focus_master", "vocabulary_master"]);
});
for (const [name, scenario] of Object.entries(scenarios)) {
  const legacy = board({ ...scenario, assessmentInput: legacyInput });
  const result = board({ ...scenario, assessmentInput: productionInput });
  check(`L2 ${name}: badges — draft grammar 100 no longer gives 문법왕, draft reading 80 no longer blocks 독해왕`, () =>
    assert.deepEqual(result.achievements, EXPECTED_AFTER[name].achievements));
  check(`L2 ${name}: every non-grammar/reading badge identical to before`, () => {
    const others = (list) => list.filter((type) => type !== "grammar_master" && type !== "reading_master");
    for (const id of STUDENTS) {
      assert.deepEqual(others(result.achievements[id]), others(legacy.achievements[id]), id);
    }
  });
  check(`L2 ${name}: award winners (6 + streak awards) unchanged`, () => assert.deepEqual(result.winners, EXPECTED_BEFORE[name].winners));
  check(`L2 ${name}: 왕중왕`, () => assert.deepEqual(result.kings, EXPECTED_AFTER[name].kings));
}
check("L2 왕중왕 derived change: D's draft-only 문법왕 removed → co-kings D·E become E only", () => {
  assert.deepEqual(board({ ...scenarios.week, assessmentInput: legacyInput, dataset: KING }).kings, ["D", "E"]);
  const after = board({ ...scenarios.week, assessmentInput: productionInput, dataset: KING });
  assert.deepEqual(after.kings, ["E"]);
  assert.deepEqual(after.achievements, { D: ["attendance_master"], E: ["attendance_master", "reading_master"] });
});
check("L2: completing the draft restores the award under the same rule (3 latest completed all 100)", () => {
  const completedRows = KING.rows.map((row) => ({ ...row, log_status: "completed" }));
  const after = board({ ...scenarios.week, assessmentInput: productionInput, dataset: { ...KING, rows: completedRows } });
  assert.deepEqual(after.achievements.D, ["attendance_master", "grammar_master"]);
  assert.deepEqual(after.kings, ["D", "E"]);
});
check("L2: vocabulary percents (단어 성장 문구 입력) still use all rows — unchanged by L2", () => {
  const rows = MAIN.rows.filter((row) => row.student_id === "A");
  assert.deepEqual(growth.growthAssessmentInputs(rows).recentVocabPercents, legacyInput(rows).recentVocabPercents);
});

// 월말평가 석차 배지(1~3등) — 이번 작업과 무관하게 그대로인지 (lib/assessments assessmentRankBadgesOf)
check("month-end rank badges unchanged (top 3 by score, ties share rank)", () => {
  const meRow = (student, score) => ({
    student_id: student, daily_log_id: "me-log", class_date: "2026-11-25", vocab_correct: null, vocab_total: null, vocab_retest: false,
    assessment_totals: [{ id: "m", category: "month_end", total: 100, scoring: "score" }], assessment_results: { m: { score } },
  });
  const badges = assessments.assessmentRankBadgesOf([meRow("P", 92.5), meRow("Q", 95), meRow("R", 92.5), meRow("S", 80)], "2026-11-01", "2026-11-30");
  const label = (id) => (badges.get(id) ?? []).map((badge) => `${badge.emoji}${badge.label}`);
  assert.deepEqual(label("Q").length, 1);
  assert.ok(label("Q")[0].startsWith("🥇"));
  assert.ok(label("P")[0].startsWith("🥈") && label("R")[0].startsWith("🥈"));
  assert.deepEqual(label("S"), []);
});

console.log(`${checks} growth award fixture checks passed`);
