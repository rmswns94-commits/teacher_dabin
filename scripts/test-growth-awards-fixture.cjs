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
function board({ mode, anchor, today, assessmentInput }) {
  const { start: periodStart, end: periodEnd } = note.growthPeriodRange(anchor, mode);
  const effectiveEnd = periodEnd < today ? periodEnd : today;
  const previousRange = note.growthPeriodRange(note.shiftGrowthAnchor(anchor, mode, -1), mode);
  const previousPeriod = { start: previousRange.start, end: previousRange.end < today ? previousRange.end : today };
  const history = HISTORY.filter((row) => row.class_date <= periodEnd);
  const vocabularyTests = streakLib.vocabularyTestsOf(history);
  const wordKingMonth = note.wordKingMonthFor(mode, { start: periodStart, end: periodEnd });
  const vocabularyStreaks = new Map(STUDENTS.map((id) => [id, streakLib.computeVocabularyStreak(vocabularyTests.get(id) ?? [])]));
  const lessonRows = ROWS.filter((row) => row.class_date <= periodEnd);

  const achievements = {};
  for (const id of STUDENTS) {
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
    studentIds: STUDENTS,
    lessons: lessonRows.map((row) => ({ studentId: row.student_id, classDate: row.class_date, attendance: row.attendance, onlineReviewCompleted: row.online_review_completed })),
    homework: HOMEWORK.filter((item) => item.dueDate >= previousPeriod.start && item.dueDate <= effectiveEnd),
    current: { start: periodStart, end: effectiveEnd },
    previous: previousPeriod,
    vocabularyStreaks,
  });
  const awards = awardsLib.computeGrowthAwards([...metrics.values()], mode);
  const won = awardsLib.awardsWonByStudent(awards);
  const winners = Object.fromEntries(awardsLib.growthAwardKeys.map((key) => [key, awards[key].winners.map((m) => m.studentId).sort()]));
  // 왕중왕 count = 성장 배지 수 + 이번 기간 새 왕 수 (page.tsx titleCountByStudent)
  const titleCounts = STUDENTS.map((id) => achievements[id].length + (won.get(id)?.length ?? 0));
  const max = note.kingOfKingsMaxCount(titleCounts);
  const kings = STUDENTS.filter((id, index) => note.isKingOfKings(titleCounts[index], max));
  return { achievements, winners, kings, titleCounts };
}

// 현재 성장노트의 시험 입력 — 수업 기록 rows 전체(임시저장 포함)로 문법/독해 %를 만든다
const currentInput = (rows) => {
  const percents = assessments.assessmentPercentsByCategory(rows);
  return { recentVocabPercents: percents.vocabulary, recentAssessmentPercents: { grammar: percents.grammar, reading: percents.reading } };
};

const scenarios = {
  week: { mode: "week", anchor: "2026-11-18", today: "2026-11-26" },
  month: { mode: "month", anchor: "2026-11-18", today: "2026-12-05" },
};

if (process.env.FIXTURE_PRINT) {
  for (const [name, scenario] of Object.entries(scenarios)) {
    console.log(name, JSON.stringify(board({ ...scenario, assessmentInput: currentInput }), null, 1));
  }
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
  const result = board({ ...scenario, assessmentInput: currentInput });
  check(`baseline ${name}: per-student growth badges`, () => assert.deepEqual(result.achievements, EXPECTED_BEFORE[name].achievements));
  check(`baseline ${name}: award winners`, () => assert.deepEqual(result.winners, EXPECTED_BEFORE[name].winners));
  check(`baseline ${name}: 왕중왕`, () => assert.deepEqual(result.kings, EXPECTED_BEFORE[name].kings));
}

console.log(`${checks} growth award fixture checks passed`);
