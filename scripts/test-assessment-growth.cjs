/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS harness; no new application dependencies. */
// 학생별 시험 성장 그래프 검증 — 순수 계산(lib/assessment-growth), 조회(getStudentAssessmentHistory, mock DB),
// 화면 렌더(서버 렌더 문구)를 확인한다. 기존 성장왕 결과 회귀는 scripts/test-growth-awards-fixture.cjs.
// 실제 기기(iPad 터치·Split View·다크 모드)는 여기서 확인하지 않는다 — 수동 확인 대상.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const root = path.resolve(__dirname, "..");
const OWNER = "owner";
let db;

const stubs = {
  "@/lib/supabase/server": () => ({ createServerSupabaseClient: async () => db, getServerUser: async () => ({ id: OWNER }) }),
};
const cache = new Map();
function compile(source, file, loaded = { exports: {} }, overrides = {}) {
  function req(id) {
    if (overrides[id]) return overrides[id];
    if (stubs[id]) return stubs[id]();
    if (id.startsWith("@/")) return load(id.slice(2));
    if (id.startsWith(".")) return load(path.resolve(path.dirname(file), id));
    return require(id);
  }
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(req, loaded, loaded.exports);
  return loaded.exports;
}
function load(file) {
  file = path.resolve(root, file);
  if (!fs.existsSync(file)) file += fs.existsSync(`${file}.ts`) ? ".ts" : ".tsx";
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} };
  cache.set(file, loaded); // 순환 import 대비 — 실행 전에 등록
  compile(fs.readFileSync(file, "utf8"), file, loaded);
  return loaded.exports;
}

let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log(`PASS ${name}`); }
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label ?? ""} ${actual} ≠ ${expected}`);

const growth = load("lib/assessment-growth");
const streakLib = load("lib/vocabulary-streak");

// ── fixture: 완료 일지 history row (AssessmentHistoryRow 모양) ──
let seq = 0;
function lesson(date, assessments, results, extra = {}) {
  seq += 1;
  return {
    student_id: extra.student ?? "A",
    daily_log_id: extra.logId ?? `log-${seq}`,
    attendance: extra.attendance ?? "present",
    class_date: date,
    log_created_at: extra.created ?? `${date}T0${seq % 10}:00:00Z`,
    vocab_correct: extra.vocab_correct ?? null,
    vocab_retest: extra.vocab_retest ?? false,
    vocab_total: extra.vocab_total ?? null,
    assessment_results: results,
    assessment_totals: assessments,
  };
}
const vocab = (id, total) => ({ id, category: "vocabulary", total });
const voc = (date, correct, total = 20, extra = {}) => lesson(date, [vocab("v1", total)], { v1: { correct, retest: extra.retest ?? false } }, extra);
const percents = (tests) => tests.map((test) => test.percent);

// TEST 1~4 정규화
check("TEST 1 basic vocabulary 15/20, 18/20, 20/20 → 75, 90, 100", () => {
  const tests = growth.growthTestsOf([voc("2026-11-16", 15), voc("2026-11-18", 18), voc("2026-11-20", 20)], "A");
  assert.deepEqual(percents(tests), [75, 90, 100]);
});
check("TEST 2 different question counts 18/20, 27/30 → 90, 90", () => {
  assert.deepEqual(percents(growth.growthTestsOf([voc("2026-11-16", 18), voc("2026-11-17", 27, 30)], "A")), [90, 90]);
});
const monthEnd = (id, total, scoring) => ({ id, category: "month_end", total, ...(scoring ? { scoring } : {}) });
check("TEST 3 decimal count 21.5/24 → 89.583…% (not rounded), original 21.5 kept, shown 89.6", () => {
  const [test] = growth.growthTestsOf([lesson("2026-11-25", [monthEnd("m1", 24)], { m1: { correct: 21.5, retest: false } })], "A");
  assert.equal(test.value, 21.5);
  near(test.percent, (21.5 / 24) * 100);
  assert.equal(growth.formatPercent(test.percent), "89.6");
  assert.equal(growth.testResultText(test).fraction, "21.5/24");
});
check("TEST 4 decimal score 92.5/100 → 92.5% with score units", () => {
  const [test] = growth.growthTestsOf([lesson("2026-11-25", [monthEnd("m1", 100, "score")], { m1: { score: 92.5 } })], "A");
  assert.equal(test.percent, 92.5);
  assert.deepEqual(growth.testResultText(test), { valueLabel: "점수", fraction: "92.5/100점", rateLabel: "성취율", percent: "92.5%" });
});

// TEST 5~7 평균
check("TEST 5 weekly average 80, 90, 100 → 90", () => {
  const tests = growth.growthTestsOf([voc("2026-11-16", 16), voc("2026-11-18", 18), voc("2026-11-20", 20)], "A");
  assert.equal(growth.averagePercent(tests), 90);
});
const novMonthWeeks = growth.monthWeeksOf("2026-11-15", "2026-12-15");
check("TEST 6 monthly week averages: [70,80] → 75, [80,90] → 85", () => {
  const tests = growth.growthTestsOf([voc("2026-11-02", 14), voc("2026-11-04", 16), voc("2026-11-09", 16), voc("2026-11-11", 18)], "A");
  const [, w2, w3] = novMonthWeeks; // 11/1(일)은 1주차 단독 → 11/2~8이 2주차
  assert.equal(growth.averagePercent(growth.inRange(tests, w2)), 75);
  assert.equal(growth.averagePercent(growth.inRange(tests, w3)), 85);
});
check("TEST 7 month average = mean of all tests (not mean of week means)", () => {
  const tests = growth.growthTestsOf([voc("2026-11-02", 14), voc("2026-11-04", 16), voc("2026-11-09", 20)], "A");
  near(growth.averagePercent(tests), (70 + 80 + 100) / 3);
  assert.notEqual(growth.averagePercent(tests), (75 + 100) / 2);
});
check("arithmetic mean, not question-weighted: 18/20 & 15/30 → 70", () => {
  const tests = growth.growthTestsOf([voc("2026-11-02", 18, 20), voc("2026-11-03", 15, 30)], "A");
  assert.equal(growth.averagePercent(tests), 70);
});

// TEST 8~10
check("TEST 8 same lesson, two vocabulary tests → two points in list order with distinct keys and names", () => {
  const row = lesson("2026-11-18", [vocab("a", 20), vocab("b", 20)], { a: { correct: 16, retest: false }, b: { correct: 19, retest: false } });
  const tests = growth.growthTestsOf([row], "A");
  assert.deepEqual(percents(tests), [80, 95]);
  assert.equal(new Set(tests.map((test) => test.key)).size, 2);
  assert.deepEqual(tests.map((test) => test.name), ["단어시험 1", "단어시험 2"]);
});
check("TEST 9 null excluded, 0 included", () => {
  const rows = [voc("2026-11-16", 0), lesson("2026-11-17", [vocab("v1", 20)], {}), lesson("2026-11-18", [vocab("v1", 20)], null)];
  const tests = growth.growthTestsOf(rows, "A");
  assert.deepEqual(percents(tests), [0]);
  assert.equal(growth.averagePercent(tests), 0);
});
check("TEST 10 week without tests → no value (null), never 0", () => {
  const tests = growth.growthTestsOf([voc("2026-11-02", 16), voc("2026-11-18", 20)], "A");
  assert.equal(growth.averagePercent(growth.inRange(tests, novMonthWeeks[2])), null); // 11/9~15
});

// TEST 11 월 경계 + 6주 달 + 주 상태
check("TEST 11 month boundary: 10/31 not in November; 11/1 (Sunday) is November week 1", () => {
  const tests = growth.growthTestsOf([voc("2026-10-31", 10), voc("2026-11-01", 20)], "A");
  const novRange = growth.growthPeriodOf("2026-11-10", "month", "2026-12-01").range;
  assert.deepEqual(percents(growth.inRange(tests, novRange)), [100]);
  assert.deepEqual({ start: novMonthWeeks[0].start, end: novMonthWeeks[0].end }, { start: "2026-11-01", end: "2026-11-01" });
});
check("6-week month: 2026-11 → 6 clipped Monday weeks", () => {
  assert.deepEqual(novMonthWeeks.map((week) => `${week.start}~${week.end}`), [
    "2026-11-01~2026-11-01", "2026-11-02~2026-11-08", "2026-11-09~2026-11-15", "2026-11-16~2026-11-22", "2026-11-23~2026-11-29", "2026-11-30~2026-11-30",
  ]);
  assert.equal(growth.monthWeeksOf("2027-02-10", "2027-03-01").length, 4); // 2027-02-01 월요일, 28일
});
check("future vs current vs past weeks are distinguished", () => {
  const weeks = growth.monthWeeksOf("2026-11-01", "2026-11-18");
  assert.deepEqual(weeks.map((week) => week.status), ["past", "past", "past", "current", "future", "future"]);
});

// TEST 12 Draft 제외 / TEST 16 Workspace / pagination — 조회 함수 (mock DB)
function mockDb(rows, { failOnPage = null } = {}) {
  const calls = [];
  return {
    calls,
    from(table) {
      const filters = [];
      const described = [];
      let limit = Infinity;
      let page = calls.filter((call) => call.table === table).length + 1;
      const field = (row, key) => key.split(".").reduce((value, part) => value?.[part], row);
      const q = {
        select() { return q; },
        eq(k, v) { filters.push((row) => field(row, k) === v); described.push(`eq:${k}=${v}`); return q; },
        lte(k, v) { filters.push((row) => field(row, k) <= v); described.push(`lte:${k}`); return q; },
        gt(k, v) { filters.push((row) => field(row, k) > v); described.push(`gt:${k}`); return q; },
        gte(k, v) { filters.push((row) => field(row, k) >= v); described.push(`gte:${k}`); return q; },
        in(k, vs) { filters.push((row) => vs.includes(field(row, k))); described.push(`in:${k}`); return q; },
        order() { return q; },
        limit(n) { limit = n; return q; },
        then(resolve, reject) {
          calls.push({ table, filters: described, page });
          if (failOnPage === page) {
            return Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } }).then(resolve, reject);
          }
          const data = rows.filter((row) => filters.every((f) => f(row))).sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit);
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        },
      };
      return q;
    },
  };
}
const rawRow = (id, overrides = {}) => ({
  id, user_id: OWNER, student_id: "A", daily_log_id: `L${id}`, attendance: "present", vocab_correct: null, vocab_retest: false,
  assessment_results: { v1: { correct: 20, retest: false } },
  daily_logs: { class_date: "2026-11-10", status: "completed", created_at: "2026-11-10T01:00:00Z", vocab_total: null, assessment_totals: [vocab("v1", 20)] },
  ...overrides,
});
const queries = load("lib/supabase/queries/growth-notes");

(async () => {
  const pad = (n) => String(n).padStart(5, "0");
  const many = Array.from({ length: 2500 }, (_, i) => rawRow(`r${pad(i)}`));
  const others = [
    rawRow("x-draft", { daily_logs: { ...rawRow("t").daily_logs, status: "draft" } }),
    rawRow("x-other-user", { user_id: "intruder" }),
    rawRow("x-other-student", { student_id: "B" }),
    rawRow("x-future-end", { daily_logs: { ...rawRow("t").daily_logs, class_date: "2027-01-01" } }),
  ];
  db = mockDb([...many, ...others]);
  const result = await queries.getStudentAssessmentHistory("A", "2026-12-31");
  check("TEST 12/16 + pagination: completed-only, own records, one student; 2,500 rows over 3 keyset pages, no dup/miss", () => {
    assert.equal(result.complete, true);
    assert.equal(result.rows.length, 2500);
    assert.equal(new Set(result.rows.map((row) => row.daily_log_id)).size, 2500);
    assert.equal(db.calls.length, 3);
    const first = db.calls[0].filters;
    for (const filter of ["eq:user_id=owner", "eq:student_id=A", "eq:daily_logs.status=completed", "lte:daily_logs.class_date"]) {
      assert.ok(first.includes(filter), filter);
    }
    assert.ok(db.calls[1].filters.includes("gt:id"));
  });
  db = mockDb(many, { failOnPage: 2 });
  const failed = await queries.getStudentAssessmentHistory("A", "2026-12-31");
  check("mid-page failure → complete=false (partial data never shown as normal stats)", () => {
    assert.equal(failed.complete, false);
    const data = growth.buildAssessmentGrowthData(failed.rows, "A", "2026-11-26", failed.complete);
    assert.equal(data.complete, false);
  });
  // 기존 getCompletedAssessmentHistory는 select/mapping 공유만 — 결과가 기준 커밋과 같아야 한다 (성장왕 입력 불변)
  // offset(range) page를 쓰는 기존 함수용 mock
  const rangeDb = (rows) => {
    const base = mockDb(rows);
    return {
      from(table) {
        const q = base.from(table);
        let from = 0;
        let to = Infinity;
        const wrapped = new Proxy(q, {
          get(target, prop) {
            if (prop === "range") return (a, b) => { from = a; to = b; return wrapped; };
            if (prop === "then") {
              return (resolve, reject) => target.then((res) => resolve({ ...res, data: res.data ? res.data.slice(from, to + 1) : res.data }), reject);
            }
            const value = target[prop];
            return typeof value === "function" ? (...args) => { value(...args); return wrapped; } : value;
          },
        });
        return wrapped;
      },
    };
  };
  db = rangeDb([...many.slice(0, 1200), ...others]);
  const historyRows = await queries.getCompletedAssessmentHistory(["A", "B"], "2026-12-31");
  check("existing getCompletedAssessmentHistory (award input): completed + own + requested students, all pages, same row shape", () => {
    assert.equal(historyRows.length, 1201); // A 1,200건(2 page) + B 1건 / draft·다른 사용자·endDate 이후 제외
    assert.deepEqual(historyRows.find((row) => row.daily_log_id === "Lx-other-student"), {
      student_id: "B", daily_log_id: "Lx-other-student", attendance: "present", class_date: "2026-11-10", log_created_at: "2026-11-10T01:00:00Z",
      vocab_correct: null, vocab_retest: false, vocab_total: null,
      assessment_results: { v1: { correct: 20, retest: false } }, assessment_totals: [vocab("v1", 20)],
    });
    for (const excluded of ["Lx-draft", "Lx-other-user", "Lx-future-end"]) {
      assert.ok(!historyRows.some((row) => row.daily_log_id === excluded), excluded);
    }
  });

  // L2: 성장노트 수업 기록 조회가 일지 상태를 함께 가져온다 (문법왕/독해왕 입력은 completed만 — lib/growth)
  const lessonRaw = (id, status) => ({
    id, user_id: OWNER, student_id: "A", daily_log_id: `G${id}`, attendance: "present", homework_status: null, vocab_correct: null, vocab_retest: false,
    focus_level: null, participation_level: null, question_level: null, kindness_level: null, effort_level: null, strengths: null,
    online_review_completed: null, assessment_results: {},
    daily_logs: { class_date: "2026-11-18", status, vocab_total: null, assessment_totals: [] },
  });
  db = mockDb([lessonRaw("1", "completed"), lessonRaw("2", "draft")]);
  const growthRows = await queries.getGrowthLessonRows("2026-11-01", "2026-11-30", ["A"]);
  check("L2 query: growth lesson rows carry log_status (draft rows still returned for attendance/attitude badges)", () => {
    assert.deepEqual(growthRows.map((row) => [row.daily_log_id, row.log_status]), [["G1", "completed"], ["G2", "draft"]]);
  });

  // TEST 13 재시험 / 레거시
  check("TEST 13 retest: original 12/20 (needs retest) stays 60% & not passed; retest attempts never enter", () => {
    const rows = [voc("2026-11-16", 12, 20, { retest: true })];
    const data = growth.buildAssessmentGrowthData(rows, "A", "2026-11-26", true);
    assert.deepEqual(percents(data.tests), [60]);
    assert.equal(data.vocabularyTests[0].passed, false);
  });
  check("legacy formats: vocab columns, duplicated legacy id across lessons → composite keys; missing scoring/retest", () => {
    const legacy1 = lesson("2026-09-01", null, null, { vocab_total: 20, vocab_correct: 18, logId: "old-1" });
    const legacy2 = lesson("2026-09-03", null, null, { vocab_total: 20, vocab_correct: 20, logId: "old-2" });
    const oldMonthEnd = lesson("2026-09-30", [monthEnd("m", 50)], { m: { correct: 45 } }); // scoring·retest 없음 → 개수, 통과
    const tests = growth.growthTestsOf([legacy1, legacy2, oldMonthEnd], "A");
    assert.deepEqual(tests.map((test) => test.key), ["old-1:vocabulary", "old-2:vocabulary", `${oldMonthEnd.daily_log_id}:m`]);
    assert.deepEqual(percents(tests), [90, 100, 90]);
    assert.equal(tests[2].scoring, "count");
    assert.equal(growth.testResultText(tests[2]).fraction, "45/50");
  });
  check("abnormal data: invalid totals dropped by existing parser, value above total excluded (not clipped)", () => {
    const rows = [
      lesson("2026-11-02", [{ id: "z", category: "vocabulary", total: 0 }, { id: "y", category: "vocabulary", total: "20" }], { z: { correct: 1 }, y: { correct: 1 } }),
      lesson("2026-11-03", null, null, { vocab_total: 20, vocab_correct: 25 }),
      voc("2026-11-04", 19),
    ];
    assert.deepEqual(percents(growth.growthTestsOf(rows, "A")), [95]);
  });

  // TEST 14 확정 일지 수정 → 재계산
  check("TEST 14 finalized edit 18/20 → 20/20: point, average, pass, perfect, streak all recompute", () => {
    const base = [voc("2026-11-16", 20), voc("2026-11-17", 20), voc("2026-11-18", 18)];
    const edited = [base[0], base[1], voc("2026-11-18", 20, 20, { logId: base[2].daily_log_id, created: base[2].log_created_at })];
    const range = { start: "2026-11-16", end: "2026-11-22" };
    const a = growth.buildAssessmentGrowthData(base, "A", "2026-11-26", true);
    const b = growth.buildAssessmentGrowthData(edited, "A", "2026-11-26", true);
    near(growth.averagePercent(a.tests), (100 + 100 + 90) / 3);
    assert.equal(growth.averagePercent(b.tests), 100);
    assert.equal(growth.vocabularyGrowthStats(a.vocabularyTests, range).perfect, 2);
    assert.equal(growth.vocabularyGrowthStats(b.vocabularyTests, range).perfect, 3);
    assert.equal(growth.vocabularyGrowthStats(a.vocabularyTests, range).threes, 0);
    assert.equal(growth.vocabularyGrowthStats(b.vocabularyTests, range).threes, 1);
  });

  // TEST 15 학생 분리 / 반 이동
  check("TEST 15 student separation + class move: B's tests never in A; A's tests from two groups both kept", () => {
    const rows = [voc("2026-11-02", 10, 20, { student: "B" }), voc("2026-11-03", 20, 20, { logId: "group1-log" }), voc("2026-11-20", 18, 20, { logId: "group2-log" })];
    const tests = growth.growthTestsOf(rows, "A");
    assert.deepEqual(tests.map((test) => test.key.split(":")[0]), ["group1-log", "group2-log"]);
  });
  check("absent rows excluded (same as vocabulary helper)", () => {
    assert.equal(growth.growthTestsOf([voc("2026-11-02", 20, 20, { attendance: "absent" })], "A").length, 0);
  });

  // TEST 17 과거 기간 / TEST 23 진행 중
  check("TEST 17 past period stats & streak ignore later tests", () => {
    const rows = [voc("2026-10-27", 20), voc("2026-10-28", 20), voc("2026-11-03", 20), voc("2026-11-04", 20), voc("2026-11-05", 20)];
    const data = growth.buildAssessmentGrowthData(rows, "A", "2026-11-26", true);
    const october = growth.vocabularyGrowthStats(data.vocabularyTests, { start: "2026-10-01", end: "2026-10-31" });
    assert.equal(october.currentStreak, 2);
    assert.equal(october.threes, 0);
    const november = growth.vocabularyGrowthStats(data.vocabularyTests, { start: "2026-11-01", end: "2026-11-30" });
    assert.deepEqual([november.threes, november.fives, november.currentStreak], [1, 1, 0]);
  });
  check("TEST 23 ongoing period: future-dated records excluded at build time; comparison uses same elapsed days", () => {
    const rows = [voc("2026-11-24", 16), voc("2026-11-28", 20)];
    const data = growth.buildAssessmentGrowthData(rows, "A", "2026-11-26", true);
    assert.deepEqual(percents(data.tests), [80]);
    const period = growth.growthPeriodOf("2026-11-26", "week", "2026-11-26");
    assert.deepEqual(growth.comparisonRangesOf(period, "2026-11-26"), {
      current: { start: "2026-11-23", end: "2026-11-26" }, previous: { start: "2026-11-16", end: "2026-11-19" }, partial: true,
    });
  });
  check("comparison ranges: leap year / month-end / year boundary / finished period", () => {
    const leap = growth.growthPeriodOf("2028-03-31", "month", "2028-03-31");
    assert.deepEqual(growth.comparisonRangesOf(leap, "2028-03-31").previous, { start: "2028-02-01", end: "2028-02-29" });
    const nonLeap = growth.growthPeriodOf("2027-03-30", "month", "2027-03-30");
    assert.deepEqual(growth.comparisonRangesOf(nonLeap, "2027-03-30").previous, { start: "2027-02-01", end: "2027-02-28" });
    const january = growth.growthPeriodOf("2027-01-15", "month", "2027-02-10");
    assert.deepEqual(growth.comparisonRangesOf(january, "2027-02-10"), {
      current: { start: "2027-01-01", end: "2027-01-31" }, previous: { start: "2026-12-01", end: "2026-12-31" }, partial: false,
    });
    const crossYearWeek = growth.growthPeriodOf("2027-01-02", "week", "2027-03-01");
    assert.deepEqual(crossYearWeek.range, { start: "2026-12-28", end: "2027-01-03" });
    assert.equal(growth.shiftPeriodAnchor("2026-12-28", "week", 1), "2027-01-04");
    assert.equal(growth.comparisonRangesOf(growth.growthPeriodOf("2027-01-10", "month", "2026-12-01"), "2026-12-01"), null); // 미래 기간
  });
  check("previous-period delta & sample-size guard", () => {
    const rows = [voc("2026-10-05", 17), voc("2026-10-12", 17), voc("2026-11-05", 18), voc("2026-11-12", 19)];
    const tests = growth.growthTestsOf(rows, "A");
    const period = growth.growthPeriodOf("2026-11-10", "month", "2026-12-05");
    const comparison = growth.compareWithPrevious(tests, period, "2026-12-05");
    near(comparison.delta, 92.5 - 85);
    assert.equal(comparison.enoughSamples, true);
    const thin = growth.compareWithPrevious(growth.growthTestsOf([rows[0], rows[2]], "A"), period, "2026-12-05");
    assert.equal(thin.enoughSamples, false);
    const none = growth.compareWithPrevious(growth.growthTestsOf([rows[2]], "A"), period, "2026-12-05");
    assert.equal(none.delta, null);
  });

  // TEST 18 기존 성장왕 결과 — 고정 fixture 회귀는 scripts/test-growth-awards-fixture.cjs (실제 helper 호출)
  check("vocabulary stats equal canonical helpers (streak events, pass stats) on the same history", () => {
    const rows = [];
    for (let day = 1; day <= 28; day += 1) {
      rows.push(voc(`2026-11-${String(day).padStart(2, "0")}`, day % 7 === 0 ? 18 : 20, 20, { retest: day % 9 === 0 }));
    }
    const data = growth.buildAssessmentGrowthData(rows, "A", "2026-11-30", true);
    const canonical = streakLib.vocabularyTestsOf(rows).get("A");
    const range = { start: "2026-11-01", end: "2026-11-30" };
    const streak = streakLib.computeVocabularyStreak(canonical);
    const pass = streakLib.vocabularyPassStats(canonical, range.start, range.end);
    const stats = growth.vocabularyGrowthStats(data.vocabularyTests, range);
    assert.deepEqual([stats.threes, stats.fives, stats.currentStreak], [streak.threes.length, streak.fives.length, streak.current]);
    assert.deepEqual([stats.evaluated, stats.passed], [pass.evaluated, pass.passed]);
    assert.ok(stats.passRate !== growth.averagePercent(data.tests.filter((t) => t.category === "vocabulary"))); // 통과율 ≠ 평균 정답률
  });
  check("word-king month rows: filtering the full history equals the old ranged query rows", () => {
    const rows = [voc("2026-10-31", 20), voc("2026-11-01", 18, 20, { retest: true }), voc("2026-11-30", 20), voc("2026-12-01", 20)];
    const month = { start: "2026-11-01", end: "2026-11-30" };
    const filtered = rows.filter((row) => row.class_date >= month.start && row.class_date <= month.end);
    const stats = streakLib.vocabularyPassStats(streakLib.vocabularyTestsOf(filtered).get("A"), month.start, month.end);
    assert.deepEqual(stats, { evaluated: 2, passed: 1 });
  });

  // TEST 19~21 월말평가 단위 / 빈 상태 / 1회
  check("TEST 19 month-end count and score shown with their own units", () => {
    const rows = [lesson("2026-11-25", [monthEnd("c", 50), monthEnd("s", 100, "score")], { c: { correct: 45, retest: false }, s: { score: 92.5 } })];
    const [count, score] = growth.growthTestsOf(rows, "A");
    assert.equal(`${growth.testResultText(count).valueLabel} ${growth.testResultText(count).fraction} ${growth.testResultText(count).percent}`, "맞은 개수 45/50 90%");
    assert.equal(`${growth.testResultText(score).valueLabel} ${growth.testResultText(score).fraction} ${growth.testResultText(score).percent}`, "점수 92.5/100점 92.5%");
  });
  check("TEST 20 no records → empty summary, no messages, no error", () => {
    const period = growth.growthPeriodOf("2026-11-10", "month", "2026-11-26");
    const summary = growth.summarizeTests([]);
    assert.deepEqual(summary, { count: 0, average: null, best: null, perfect: 0 });
    assert.deepEqual(growth.growthMessages({ category: "grammar", period, summary, comparison: null, recordsUpToEnd: 0 }), []);
  });
  check("TEST 21 single record → one point and the first-record message", () => {
    const tests = growth.growthTestsOf([voc("2026-11-18", 18)], "A");
    const period = growth.growthPeriodOf("2026-11-18", "week", "2026-11-26");
    assert.equal(tests.length, 1);
    assert.deepEqual(
      growth.growthMessages({ category: "vocabulary", period, summary: growth.summarizeTests(tests), comparison: growth.compareWithPrevious(tests, period, "2026-11-26"), recordsUpToEnd: 1 }),
      ["첫 시험 기록이 등록되었어요. 앞으로의 성장이 기대돼요!"],
    );
  });
  check("growth messages: rise / steady / drop / perfect count, consistent with display precision", () => {
    const period = growth.growthPeriodOf("2026-11-10", "month", "2026-12-05");
    const comparison = (delta, enough = true) => ({ ranges: { partial: false }, delta, enoughSamples: enough });
    const summary = { count: 4, average: 92.5, best: 100, perfect: 0 };
    const msg = (delta, extra = {}) => growth.growthMessages({ category: "vocabulary", period, summary: { ...summary, ...extra }, comparison: comparison(delta), recordsUpToEnd: 8 });
    assert.deepEqual(msg(7.5), ["지난달보다 평균 정답률이 7.5%p 높아졌어요!"]);
    assert.deepEqual(msg(0.04), ["꾸준하게 학습을 이어가고 있어요."]); // 표시 0.0%p → 유지
    assert.deepEqual(msg(-3), ["조금 더 복습하면 다시 성장할 수 있어요."]);
    assert.deepEqual(msg(2, { perfect: 3 }), ["이 달에는 만점을 3번이나 달성했어요!", "지난달보다 평균 정답률이 2%p 높아졌어요!"]);
    assert.deepEqual(
      growth.growthMessages({ category: "month_end", period, summary, comparison: comparison(5, false), recordsUpToEnd: 8 }),
      ["꾸준하게 학습을 이어가고 있어요."], // 표본 부족 — 확정 성장 메시지 없음
    );
  });

  // TEST 24 시리즈 — 식별 정보가 없어 종류(category) 단위로만
  check("TEST 24 series identity absent → categories kept separate, no name-based grouping", () => {
    const row = lesson("2026-11-18", [vocab("a", 20), { id: "g", category: "grammar", total: 10 }], { a: { correct: 20, retest: false }, g: { correct: 7, retest: false } });
    const tests = growth.growthTestsOf([row], "A");
    assert.deepEqual(tests.map((test) => test.category), ["vocabulary", "grammar"]);
    assert.ok(!("series" in tests[0]));
  });

  // 화면 (서버 렌더) — 빈 상태/기본 문구, 점 선택 전 안내
  const { AssessmentGrowthPanel } = load("components/assessment-growth-panel");
  const render = (data) => renderToStaticMarkup(React.createElement(AssessmentGrowthPanel, { data, initialAnchor: "2026-11-23" }));
  check("panel renders: summary, vocab stats, chart hint, record list; empty & failure states", () => {
    const rows = [voc("2026-11-23", 16), voc("2026-11-25", 20)];
    const html = render(growth.buildAssessmentGrowthData(rows, "A", "2026-11-26", true));
    for (const text of ["나의 시험 성장 그래프", "평균 정답률", "통과 2/2회", "그래프를 누르거나", "현재까지", "기록 2개 보기"]) {
      assert.ok(html.includes(text), text);
    }
    assert.ok(render(growth.buildAssessmentGrowthData([], "A", "2026-11-26", true)).includes("아직 단어시험 기록이 없어요."));
    assert.ok(render(growth.buildAssessmentGrowthData(rows, "A", "2026-11-26", false)).includes("시험 기록을 모두 불러오지 못했어요"));
  });

  // ── L10 월말평가 연간 그래프 ──
  const me = (date, list, results) => lesson(date, list, results);
  const meCount = (id, total) => ({ id, category: "month_end", total });
  const meScore = (id, total) => ({ id, category: "month_end", total, scoring: "score" });
  check("annual: month-end category always uses the year view; other categories keep the chosen week/month", () => {
    assert.equal(growth.periodModeOf("month_end", "week"), "year");
    assert.equal(growth.periodModeOf("month_end", "month"), "year");
    assert.equal(growth.periodModeOf("grammar", "month"), "month"); // 돌아오면 고른 보기 그대로
    assert.equal(growth.periodModeOf("vocabulary", "week"), "week");
  });
  check("annual: 12 month slots (Jan~Dec), leap-year February, past/current/future status", () => {
    const slots = growth.yearMonthsOf("2028-06-15", "2028-06-10");
    assert.equal(slots.length, 12);
    assert.deepEqual(slots.map((slot) => slot.index), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    assert.deepEqual({ start: slots[1].start, end: slots[1].end }, { start: "2028-02-01", end: "2028-02-29" });
    assert.equal(growth.yearMonthsOf("2027-01-01", "2027-03-01")[1].end, "2027-02-28");
    assert.deepEqual([slots[4].status, slots[5].status, slots[6].status], ["past", "current", "future"]);
  });
  check("annual: year navigation without date rollover (anchor always Jan 1), Dec/Jan boundary", () => {
    assert.equal(growth.shiftPeriodAnchor("2028-02-29", "year", 1), "2029-01-01");
    assert.equal(growth.shiftPeriodAnchor("2026-01-01", "year", -1), "2025-01-01");
    const period = growth.growthPeriodOf("2026-01-01", "year", "2027-03-01");
    assert.deepEqual(period.range, { start: "2026-01-01", end: "2026-12-31" });
    const tests = growth.growthTestsOf([me("2025-12-30", [meCount("m", 20)], { m: { correct: 20 } }), me("2026-01-02", [meCount("m", 20)], { m: { correct: 18 } })], "A");
    assert.deepEqual(percents(growth.inRange(tests, period.range)), [90]); // 다른 연도 시험 제외
  });
  const annualRows = [
    me("2026-01-28", [meCount("m", 20)], { m: { correct: 18, retest: false } }), // 90 (개수)
    me("2026-02-25", [meScore("m", 100)], { m: { score: 92.5 } }), // 92.5 (점수, 소수)
    me("2026-03-30", [meCount("m", 50)], { m: { correct: 45, retest: false } }), // 90
    me("2026-05-27", [meCount("m", 20)], { m: { correct: 0, retest: false } }), // 0점 포함
    me("2026-06-24", [meCount("m", 20)], {}), // 미입력 제외
    me("2026-11-10", [meCount("m", 20)], { m: { correct: 18, retest: false } }), // 90
    me("2026-11-25", [meScore("m", 100)], { m: { score: 95 } }), // 95 — 같은 달 2회
  ];
  const annualTests = growth.growthTestsOf(annualRows, "A");
  const annualSlots = growth.yearMonthsOf("2026-01-01", "2026-12-31");
  const monthValue = (index) => growth.averagePercent(growth.inRange(annualTests, annualSlots[index - 1]));
  check("annual: count/score mixed + decimals → per-month % (no intermediate rounding)", () => {
    assert.deepEqual([monthValue(1), monthValue(2), monthValue(3)], [90, 92.5, 90]);
    assert.equal(annualTests[1].value, 92.5);
    assert.equal(growth.testResultText(annualTests[1]).fraction, "92.5/100점");
    assert.equal(growth.testResultText(annualTests[2]).fraction, "45/50");
  });
  check("annual: two month-end tests in one month → month = mean of both, both kept (no overwrite/dedupe)", () => {
    assert.equal(monthValue(11), 92.5);
    assert.equal(growth.inRange(annualTests, annualSlots[10]).length, 2);
  });
  check("annual: 0 included, null excluded, missing months have no value (line breaks)", () => {
    assert.equal(monthValue(5), 0);
    assert.equal(monthValue(6), null);
    assert.equal(monthValue(4), null);
  });
  check("annual: year average = mean of all tests (not of monthly means); best = best single test", () => {
    const summary = growth.summarizeTests(annualTests);
    near(summary.average, (90 + 92.5 + 90 + 0 + 90 + 95) / 6);
    assert.notEqual(summary.average, (90 + 92.5 + 90 + 0 + 92.5) / 5);
    assert.equal(summary.best, 95);
  });
  check("annual: first → latest change only with 2+ tests", () => {
    const change = growth.firstToLatestChange(annualTests);
    assert.equal(change.delta, 95 - 90);
    assert.equal(growth.firstToLatestChange(annualTests.slice(0, 1)), null);
  });
  check("annual: previous-year comparison (finished year = whole year; current = same month/day; Feb 29 clamp; sample guard)", () => {
    const finished = growth.growthPeriodOf("2026-01-01", "year", "2027-02-01");
    assert.deepEqual(growth.comparisonRangesOf(finished, "2027-02-01").previous, { start: "2025-01-01", end: "2025-12-31" });
    const leapToday = growth.growthPeriodOf("2028-01-01", "year", "2028-02-29");
    assert.deepEqual(growth.comparisonRangesOf(leapToday, "2028-02-29"), {
      current: { start: "2028-01-01", end: "2028-02-29" }, previous: { start: "2027-01-01", end: "2027-02-28" }, partial: true,
    });
    const lastYear = [me("2025-03-30", [meCount("m", 20)], { m: { correct: 16 } }), me("2025-04-28", [meCount("m", 20)], { m: { correct: 17 } })];
    const tests = growth.growthTestsOf([...lastYear, ...annualRows], "A");
    const comparison = growth.compareWithPrevious(tests, finished, "2027-02-01");
    near(comparison.delta, (90 + 92.5 + 90 + 0 + 90 + 95) / 6 - (80 + 85) / 2);
    assert.equal(comparison.enoughSamples, true);
    const noPrev = growth.compareWithPrevious(annualTests, finished, "2027-02-01");
    assert.equal(noPrev.delta, null); // 가짜 비교 없음
    const oneEach = growth.compareWithPrevious(growth.growthTestsOf([lastYear[0], annualRows[0]], "A"), finished, "2027-02-01");
    assert.equal(oneEach.enoughSamples, false);
    assert.deepEqual(
      growth.growthMessages({ category: "month_end", period: finished, summary: growth.summarizeTests([annualTests[0]]), comparison: oneEach, recordsUpToEnd: 2 }),
      ["꾸준하게 학습을 이어가고 있어요."],
    );
  });
  check("annual: no data access in the chart/panel modules (year/category moves never query)", () => {
    for (const file of ["components/assessment-growth-panel.tsx", "components/growth-line-chart.tsx", "lib/assessment-growth.ts"]) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      assert.ok(!/supabase|fetch\(|server-only/.test(source), file);
    }
  });
  check("annual: panel renders the year view for month-end (12 slots, 연간 label, multi-test month)", () => {
    const html = renderToStaticMarkup(
      React.createElement(AssessmentGrowthPanel, { data: growth.buildAssessmentGrowthData(annualRows, "A", "2026-12-31", true), initialAnchor: "2026-11-23", initialCategory: "month_end" }),
    );
    for (const text of ["연간 · 월별 평균", "2026년", "평균 성취율", "첫 시험 → 최근 시험", "기록 6개 보기"]) {
      assert.ok(html.includes(text), text);
    }
    assert.ok(!html.includes(">주간<") && !html.includes(">월간<"), "week/month toggle hidden in annual view");
  });

  // ── L5 이전/다음 선택 ──
  const { stepSelection } = load("components/growth-line-chart");
  check("selection steps: shared by keyboard and buttons — boundaries, none selected, single item", () => {
    assert.equal(stepSelection(5, -1, "next"), 0);
    assert.equal(stepSelection(5, -1, "prev"), 4);
    assert.equal(stepSelection(5, 2, "next"), 3);
    assert.equal(stepSelection(5, 4, "next"), 4); // 마지막에서 더 가지 않음 (버튼은 disabled)
    assert.equal(stepSelection(5, 0, "prev"), 0);
    assert.equal(stepSelection(5, 3, "first"), 0);
    assert.equal(stepSelection(5, 1, "last"), 4);
    assert.equal(stepSelection(1, -1, "next"), 0);
    assert.equal(stepSelection(0, -1, "next"), null);
    const chartSource = fs.readFileSync(path.join(root, "components/growth-line-chart.tsx"), "utf8");
    assert.ok(/stepSelection\(count, selectedIndex, step\)/.test(chartSource), "keyboard uses stepSelection");
  });
  check("prev/next controls: shown with 2+ items (44px targets), hidden with a single test", () => {
    const many = renderToStaticMarkup(React.createElement(AssessmentGrowthPanel, {
      data: growth.buildAssessmentGrowthData([voc("2026-11-23", 16), voc("2026-11-24", 18), voc("2026-11-25", 20)], "A", "2026-11-26", true),
      initialAnchor: "2026-11-23",
    }));
    assert.ok(many.includes("이전 시험") && many.includes("다음 시험") && many.includes("시험 3개"));
    assert.ok(many.includes("min-h-11 min-w-11"));
    const single = render(growth.buildAssessmentGrowthData([voc("2026-11-25", 20)], "A", "2026-11-26", true));
    assert.ok(!single.includes("이전 시험") && !single.includes("다음 시험"));
  });

  // ── L4 비정상 기록 안내 (있을 때만) ──
  check("invalid legacy records: counted per category, notice only when present, never clipped", () => {
    const rows = [lesson("2026-11-24", null, null, { vocab_total: 20, vocab_correct: 22 }), voc("2026-11-25", 18)];
    const data = growth.buildAssessmentGrowthData(rows, "A", "2026-11-26", true);
    assert.deepEqual(data.excluded, { vocabulary: 1 });
    assert.deepEqual(percents(data.tests), [90]);
    assert.ok(render(data).includes("일부 성적 기록은 확인이 필요하여 그래프에서 제외되었어요."));
    assert.ok(!render(growth.buildAssessmentGrowthData([voc("2026-11-25", 18)], "A", "2026-11-26", true)).includes("확인이 필요하여"));
  });

  console.log(`${checks} assessment growth checks passed`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
