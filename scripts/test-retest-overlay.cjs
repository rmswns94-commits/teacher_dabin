/* eslint-disable @typescript-eslint/no-require-imports -- Standalone CommonJS harness; no new application dependencies. */
// 단어시험 재시험 overlay 검증 — 대표 점수 규칙(lib/assessment-growth), 최초 시험 연결/기간 귀속, 조회(mock DB),
// 통과 점수 저장 경로(action 검증 + RPC 호출/오류 안내), 재시험 이력 문구, 정규 시험 통계 보존, 화면(서버 렌더) 상태.
// DB 함수(record_retest_pass)의 원자성·멱등성·잠금·권한은 로컬 PostgreSQL에서 migration 파일로 따로 검증한다.
// 성장왕/단어왕 결과 보존은 scripts/test-growth-awards-fixture.cjs (변경 없이 그대로 통과해야 한다).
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
  "next/cache": () => ({ revalidatePath: () => {} }),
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
function resolveFile(file) {
  file = path.resolve(root, file);
  if (!fs.existsSync(file)) file += fs.existsSync(`${file}.ts`) ? ".ts" : ".tsx";
  return file;
}
function load(file) {
  file = resolveFile(file);
  if (cache.has(file)) return cache.get(file).exports;
  const loaded = { exports: {} };
  cache.set(file, loaded); // 순환 import 대비 — 실행 전에 등록
  compile(fs.readFileSync(file, "utf8"), file, loaded);
  return loaded.exports;
}

let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log(`PASS ${name}`); }
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 1e-9, `${label ?? ""} ${actual} ≠ ${expected}`);

const growth = load("lib/assessment-growth");
const retestLib = load("lib/retests");
const { toDateString } = load("lib/dates");
const { seriesSegments } = load("components/growth-line-chart");
const { AssessmentGrowthPanel } = load("components/assessment-growth-panel");

// ── fixture: 완료 일지 history row ──
let seq = 0;
function lesson(date, assessments, results, extra = {}) {
  seq += 1;
  return {
    student_id: extra.student ?? "A",
    daily_log_id: extra.logId ?? `log-${seq}`,
    attendance: "present",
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
// 단어시험 1개짜리 수업 — key = `${logId}:v1`
const voc = (logId, date, correct, total = 20, retest = correct < total * 0.8) =>
  lesson(date, [vocab("v1", total)], { v1: { correct, retest } }, { logId });

const TODAY = "2026-11-26";
const kst = (iso) => toDateString(new Date(iso));
// 재시험 row / 시도 row (getStudentVocabularyRetests 반환 모양)
let retestSeq = 0;
const retest = (logId, status, extra = {}) => ({
  id: extra.id ?? `r-${++retestSeq}`,
  studentId: extra.student ?? "A",
  status,
  assessmentId: extra.assessmentId ?? "v1",
  classDate: extra.classDate ?? "2026-11-02",
  passedAt: status === "passed" ? extra.passedAt ?? "2026-11-20T03:00:00Z" : null,
  lessonLogStudentId: extra.lessonStudent === undefined ? extra.student ?? "A" : extra.lessonStudent,
  dailyLogId: logId,
});
const attempt = (retestId, attemptNo, result, correctCount, totalQuestions, attemptedAt) => ({
  id: `${retestId}-a${attemptNo}`,
  retestId,
  attemptNo,
  result,
  correctCount,
  totalQuestions,
  attemptedAt,
});
const overlayOf = (rows, retests, attempts, opts = {}) => {
  const data = growth.buildAssessmentGrowthData(rows, opts.student ?? "A", opts.today ?? TODAY, true);
  const overlay = growth.buildRetestOverlay(
    { retests, attempts, complete: opts.complete ?? true },
    data.tests,
    opts.student ?? "A",
    opts.today ?? TODAY,
    kst,
  );
  return { data, overlay, byKey: new Map(overlay.items.map((item) => [item.key, item])) };
};

(async () => {
  // ── 대표 점수 규칙 (GPT §3 / §10) ──
  await check("§10 original 65% → scored pass 100% → representative 100 at the original test, +35%p", () => {
    const r = retest("L1", "passed");
    const { data, overlay, byKey } = overlayOf(
      [voc("L1", "2026-11-04", 13)],
      [r],
      [attempt(r.id, 1, "passed", 20, 20, "2026-11-07T06:00:00Z")],
    );
    assert.equal(overlay.status, "ok");
    const item = byKey.get("L1:v1");
    assert.equal(item.representative.percent, 100);
    assert.equal(item.representative.result, "passed");
    const [pair] = growth.retestPairsOf(data.tests, byKey);
    assert.equal(pair.test.date, "2026-11-04"); // TEST 1: 그래프 위치 = 최초 시험 날짜
    assert.equal(pair.retest.date, "2026-11-07"); // 실제 재시험일은 상세에만
    near(growth.retestSummary([pair]).delta, 35);
  });
  await check("§10 original 65% → failed retest 80% → representative 80 (미통과)", () => {
    const r = retest("L2", "failed");
    const { byKey } = overlayOf([voc("L2", "2026-11-04", 13)], [r], [attempt(r.id, 1, "failed", 16, 20, "2026-11-05T06:00:00Z")]);
    assert.equal(byKey.get("L2:v1").representative.percent, 80);
    assert.equal(byKey.get("L2:v1").representative.result, "failed");
  });
  await check("§10 failed 80% → pass without score → no representative (no substitution, no fake 100)", () => {
    const r = retest("L3", "passed");
    const { byKey, data } = overlayOf([voc("L3", "2026-11-04", 13)], [r], [attempt(r.id, 1, "failed", 16, 20, "2026-11-05T06:00:00Z")]);
    const item = byKey.get("L3:v1");
    assert.equal(item.representative, null);
    assert.equal(item.passedDate, "2026-11-20");
    assert.equal(item.attempts.length, 1); // 상세: 통과(성적 미기록) + 이전 미통과 이력
    assert.deepEqual(growth.retestPairsOf(data.tests, byKey), []); // TEST 8: 그래프 점 없음
  });
  await check("§10 legacy pass (no attempts) → no representative", () => {
    const r = retest("L4", "passed");
    const { byKey } = overlayOf([voc("L4", "2026-11-04", 13)], [r], []);
    assert.equal(byKey.get("L4:v1").representative, null);
  });
  await check("TEST 3 multiple attempts 80% → 100% → representative 100, both attempts kept for the detail", () => {
    const r = retest("L5", "passed");
    const { byKey } = overlayOf([voc("L5", "2026-11-04", 13)], [r], [
      attempt(r.id, 2, "passed", 20, 20, "2026-11-07T06:00:00Z"), // 입력 순서와 무관하게 attempt_no 순
      attempt(r.id, 1, "failed", 16, 20, "2026-11-05T06:00:00Z"),
    ]);
    const item = byKey.get("L5:v1");
    assert.equal(item.representative.percent, 100);
    assert.deepEqual(item.attempts.map((a) => [a.no, a.result, a.percent]), [[1, "failed", 80], [2, "passed", 100]]);
  });
  await check("TEST 4 latest valid score, not the best (100% then 90% while still failing → 90)", () => {
    const r = retest("L6", "failed");
    const { byKey } = overlayOf([voc("L6", "2026-11-04", 10)], [r], [
      attempt(r.id, 1, "failed", 20, 20, "2026-11-05T06:00:00Z"),
      attempt(r.id, 2, "failed", 18, 20, "2026-11-06T06:00:00Z"),
    ]);
    assert.equal(byKey.get("L6:v1").representative.percent, 90);
  });
  await check("TEST 5 different question counts 13/20 vs 9/10 → 65% and 90% (retest's own total)", () => {
    const r = retest("L7", "passed");
    const { data, byKey } = overlayOf([voc("L7", "2026-11-04", 13)], [r], [attempt(r.id, 1, "passed", 9, 10, "2026-11-07T06:00:00Z")]);
    assert.equal(data.tests[0].percent, 65);
    assert.equal(byKey.get("L7:v1").representative.percent, 90);
    assert.deepEqual([byKey.get("L7:v1").representative.correct, byKey.get("L7:v1").representative.total], [9, 10]);
  });
  await check("TEST 9 zero-score retest → valid 0% point", () => {
    const r = retest("L8", "failed");
    const { byKey } = overlayOf([voc("L8", "2026-11-04", 5)], [r], [attempt(r.id, 1, "failed", 0, 10, "2026-11-05T06:00:00Z")]);
    assert.equal(byKey.get("L8:v1").representative.percent, 0);
  });
  await check("invalid / future attempts are ignored (correct > total, total 0, attempted after today)", () => {
    const r = retest("L9", "failed");
    const { byKey } = overlayOf([voc("L9", "2026-11-04", 5)], [r], [
      attempt(r.id, 1, "failed", 12, 20, "2026-11-05T06:00:00Z"),
      attempt(r.id, 2, "failed", 21, 20, "2026-11-06T06:00:00Z"),
      attempt(r.id, 3, "failed", 0, 0, "2026-11-06T07:00:00Z"),
      attempt(r.id, 4, "failed", 19, 20, "2026-11-27T01:00:00Z"),
    ]);
    assert.equal(byKey.get("L9:v1").representative.percent, 60);
    assert.deepEqual(byKey.get("L9:v1").attempts.map((a) => a.no), [1]);
  });
  await check("attempt date uses KST (2026-11-24T15:30Z → 11/25)", () => {
    const r = retest("L10", "failed");
    const { byKey } = overlayOf([voc("L10", "2026-11-24", 5)], [r], [attempt(r.id, 1, "failed", 8, 10, "2026-11-24T15:30:00Z")]);
    assert.equal(byKey.get("L10:v1").representative.date, "2026-11-25");
  });
  await check("pending with no attempts / failed legacy with no attempts → no point, kept for the detail", () => {
    const pending = retest("L11", "pending");
    const legacyFailed = retest("L12", "failed");
    const { data, byKey } = overlayOf([voc("L11", "2026-11-04", 5), voc("L12", "2026-11-05", 5)], [pending, legacyFailed], []);
    assert.equal(byKey.get("L11:v1").representative, null);
    assert.equal(byKey.get("L12:v1").representative, null);
    assert.deepEqual(growth.retestPairsOf(data.tests, byKey), []);
  });
  await check("cancelled retests are skipped (not drawn, not reported as unlinked)", () => {
    const r = retest("L13", "cancelled");
    const { overlay } = overlayOf([voc("L13", "2026-11-04", 5)], [r], [attempt(r.id, 1, "failed", 8, 10, "2026-11-05T06:00:00Z")]);
    assert.deepEqual(overlay.items, []);
    assert.deepEqual(overlay.unlinked, { logDeleted: 0, originalMissing: 0 });
  });

  // ── 연결 (stable identity = 일지 id + 시험 id + 학생 id) ──
  await check("TEST 2 same day, two vocabulary tests → retest links only to its own assessment", () => {
    const row = lesson("2026-11-04", [vocab("a", 20), vocab("b", 20)], { a: { correct: 12, retest: true }, b: { correct: 18, retest: false } }, { logId: "LS" });
    const r = retest("LS", "passed", { assessmentId: "a" });
    const { data, byKey } = overlayOf([row], [r], [attempt(r.id, 1, "passed", 19, 20, "2026-11-06T06:00:00Z")]);
    assert.deepEqual(data.tests.map((t) => t.key), ["LS:a", "LS:b"]);
    assert.ok(byKey.has("LS:a") && !byKey.has("LS:b"));
    assert.deepEqual(growth.retestPairsOf(data.tests, byKey).map((p) => p.test.key), ["LS:a"]);
  });
  await check("TEST 16 legacy assessment id repeated across logs ('vocabulary') → linked by log id too", () => {
    const legacy = (logId, date, correct) => lesson(date, null, null, { logId, vocab_total: 20, vocab_correct: correct, vocab_retest: correct < 16 });
    const r = retest("LG2", "failed", { assessmentId: "vocabulary" });
    const { data, byKey } = overlayOf([legacy("LG1", "2026-11-03", 12), legacy("LG2", "2026-11-05", 13)], [r], [
      attempt(r.id, 1, "failed", 15, 20, "2026-11-06T06:00:00Z"),
    ]);
    assert.deepEqual(data.tests.map((t) => t.key), ["LG1:vocabulary", "LG2:vocabulary"]);
    assert.deepEqual(growth.retestPairsOf(data.tests, byKey).map((p) => p.test.key), ["LG2:vocabulary"]);
  });
  await check("TEST 17 student isolation: another student's retest (or a mismatched lesson link) never attaches", () => {
    const other = retest("LI", "failed", { student: "B" });
    const mismatched = retest("LI", "failed", { lessonStudent: "B" });
    const { overlay } = overlayOf([voc("LI", "2026-11-04", 5)], [other, mismatched], [
      attempt(other.id, 1, "failed", 9, 10, "2026-11-05T06:00:00Z"),
      attempt(mismatched.id, 1, "failed", 9, 10, "2026-11-05T06:00:00Z"),
    ]);
    assert.deepEqual(overlay.items, []);
    assert.equal(overlay.unlinked.originalMissing, 2);
  });
  await check("TEST 22 unlinkable legacy records → excluded with reasons, no guessed link / fake point", () => {
    const deletedLog = retest(null, "passed");
    const missingOriginal = retest("NOT-COMPLETED", "failed");
    const grammarKey = retest("LGR", "failed", { assessmentId: "g" });
    const row = lesson("2026-11-04", [vocab("v1", 20), { id: "g", category: "grammar", total: 10 }], { v1: { correct: 10, retest: true }, g: { correct: 3, retest: true } }, { logId: "LGR" });
    const { overlay, data } = overlayOf([row], [deletedLog, missingOriginal, grammarKey], [
      attempt(deletedLog.id, 1, "passed", 20, 20, "2026-11-05T06:00:00Z"),
      attempt(missingOriginal.id, 1, "failed", 9, 10, "2026-11-05T06:00:00Z"),
    ]);
    assert.deepEqual(overlay.items, []);
    assert.deepEqual(overlay.unlinked, { logDeleted: 1, originalMissing: 2 });
    assert.deepEqual(growth.retestPairsOf(data.tests, new Map()), []);
  });
  await check("TEST 20 retest query incomplete → status error (never 'no retests')", () => {
    const { overlay } = overlayOf([voc("LE", "2026-11-04", 5)], [], [], { complete: false });
    assert.equal(overlay.status, "error");
  });

  // ── 기간 귀속 / 주차 평균 ──
  await check("TEST 6 next-week retest stays in the original test's week, never added to the retest week", () => {
    const r = retest("LW", "passed");
    const { data, byKey } = overlayOf([voc("LW", "2026-11-06", 13), voc("LW2", "2026-11-10", 18)], [r], [
      attempt(r.id, 1, "passed", 20, 20, "2026-11-10T06:00:00Z"),
    ]);
    const week1 = growth.growthPeriodOf("2026-11-02", "week", TODAY).range;
    const week2 = growth.growthPeriodOf("2026-11-09", "week", TODAY).range;
    assert.deepEqual(growth.retestPairsOf(growth.inRange(data.tests, week1), byKey).map((p) => p.test.date), ["2026-11-06"]);
    assert.deepEqual(growth.retestPairsOf(growth.inRange(data.tests, week2), byKey), []);
    assert.equal(growth.inRange(data.tests, week2).length, 1); // 다음 주 응시 횟수에 재시험이 더해지지 않음
  });
  await check("TEST 7 next-month retest belongs to the original month (Oct 30 → Nov 2)", () => {
    const r = retest("LM", "passed");
    const { data, byKey } = overlayOf([voc("LM", "2026-10-30", 13), voc("LM2", "2026-11-03", 18)], [r], [
      attempt(r.id, 1, "passed", 18, 20, "2026-11-02T06:00:00Z"),
    ]);
    const oct = growth.growthPeriodOf("2026-10-01", "month", TODAY).range;
    const nov = growth.growthPeriodOf("2026-11-01", "month", TODAY).range;
    assert.equal(growth.retestPairsOf(growth.inRange(data.tests, oct), byKey).length, 1);
    assert.equal(growth.retestPairsOf(growth.inRange(data.tests, nov), byKey).length, 0);
    assert.equal(growth.summarizeTests(growth.inRange(data.tests, nov)).count, 1);
  });
  await check("TEST 11 / §5 weekly retest average: one latest score per original test, unscored pass excluded", () => {
    const r65 = retest("W2", "passed");
    const r70 = retest("W4", "failed");
    const rUnscored = retest("W5", "passed");
    const rows = [voc("W1", "2026-11-02", 18), voc("W2", "2026-11-03", 13), voc("W3", "2026-11-04", 20), voc("W4", "2026-11-05", 14), voc("W5", "2026-11-06", 10)];
    const { data, byKey } = overlayOf(rows, [r65, r70, rUnscored], [
      attempt(r65.id, 1, "failed", 16, 20, "2026-11-04T06:00:00Z"),
      attempt(r65.id, 2, "passed", 20, 20, "2026-11-05T06:00:00Z"),
      attempt(r70.id, 1, "failed", 19, 20, "2026-11-06T06:00:00Z"),
      attempt(rUnscored.id, 1, "failed", 12, 20, "2026-11-07T06:00:00Z"),
    ]);
    const slot = growth.monthWeeksOf("2026-11-01", TODAY).find((week) => week.start <= "2026-11-03" && "2026-11-03" <= week.end);
    const inSlot = growth.inRange(data.tests, slot);
    near(growth.averagePercent(inSlot), (90 + 65 + 100 + 70 + 50) / 5, "regular average unchanged");
    const summary = growth.retestSummary(growth.retestPairsOf(inSlot, byKey));
    assert.equal(summary.count, 2); // 시험 2개 (시도 4개가 아니라)
    near(summary.retestAverage, (100 + 95) / 2);
    near(summary.originalAverage, (65 + 70) / 2);
    near(summary.delta, 30);
  });
  await check("TEST 21 a new attempt only moves the overlay; the original test is untouched", () => {
    const r = retest("LN", "failed");
    const rows = [voc("LN", "2026-11-04", 13)];
    const before = overlayOf(rows, [r], [attempt(r.id, 1, "failed", 16, 20, "2026-11-05T06:00:00Z")]);
    const after = overlayOf(rows, [{ ...r, status: "passed", passedAt: "2026-11-07T06:00:00Z" }], [
      attempt(r.id, 1, "failed", 16, 20, "2026-11-05T06:00:00Z"),
      attempt(r.id, 2, "passed", 20, 20, "2026-11-07T06:00:00Z"),
    ]);
    assert.equal(before.byKey.get("LN:v1").representative.percent, 80);
    assert.equal(after.byKey.get("LN:v1").representative.percent, 100);
    assert.deepEqual(after.data, before.data);
  });
  await check("TEST 23 same ratio (18/20 vs 9/10) → both kept, delta 0", () => {
    const r = retest("LQ", "passed");
    const { data, byKey } = overlayOf([voc("LQ", "2026-11-04", 18, 20, true)], [r], [attempt(r.id, 1, "passed", 9, 10, "2026-11-05T06:00:00Z")]);
    const [pair] = growth.retestPairsOf(data.tests, byKey);
    assert.equal(pair.test.percent, 90);
    assert.equal(pair.retest.percent, 90);
    assert.equal(growth.retestSummary([pair]).delta, 0);
  });

  // ── 그래프 선 연결 ──
  await check("line joins: individual tests connect across gaps, weekly averages break at gaps", () => {
    assert.deepEqual(seriesSegments([null, 100, null, 95, null], "across"), [[1, 3]]);
    assert.deepEqual(seriesSegments([null, 100, null, 95, null], "break"), [[1], [3]]);
    assert.deepEqual(seriesSegments([90, 65, undefined, 70], "break"), [[0, 1], [3]]);
    assert.deepEqual(seriesSegments([null, 80, null], "across"), [[1]]); // 재시험 1개 = 점 하나
    assert.deepEqual(seriesSegments([null, undefined], "across"), []); // 없으면 선 없음
    assert.deepEqual(seriesSegments([0, 0], "break"), [[0, 1]]); // 0%는 값이다
  });

  // ── 정규 시험 통계 보존 (TEST 12~15 / §8) ──
  await check("TEST 12 pass rate stays 60% (10 tests, 6 passed) even with 4 retests passed at 100%", () => {
    const rows = [];
    const retests = [];
    const attempts = [];
    for (let i = 0; i < 10; i += 1) {
      const logId = `P${i}`;
      const passed = i < 6;
      rows.push(voc(logId, `2026-11-${String(2 + i).padStart(2, "0")}`, passed ? 18 : 12, 20, !passed));
      if (!passed) {
        const r = retest(logId, "passed");
        retests.push(r);
        attempts.push(attempt(r.id, 1, "passed", 20, 20, `2026-11-${String(3 + i).padStart(2, "0")}T06:00:00Z`));
      }
    }
    const { data, byKey } = overlayOf(rows, retests, attempts);
    const month = growth.growthPeriodOf("2026-11-01", "month", TODAY);
    const stats = growth.vocabularyGrowthStats(data.vocabularyTests, month.range);
    assert.deepEqual([stats.evaluated, stats.passed, stats.passRate], [10, 6, 60]);
    assert.equal(growth.summarizeTests(growth.inRange(data.tests, month.range)).count, 10);
    assert.equal(growth.retestPairsOf(data.tests, byKey).length, 4);
  });
  await check("TEST 13 a perfect retest never extends the perfect streak / perfect count", () => {
    const r = retest("S3", "passed");
    const rows = [voc("S1", "2026-11-02", 20), voc("S2", "2026-11-03", 20), voc("S3", "2026-11-04", 15)];
    const { data } = overlayOf(rows, [r], [attempt(r.id, 1, "passed", 20, 20, "2026-11-05T06:00:00Z")]);
    const stats = growth.vocabularyGrowthStats(data.vocabularyTests, growth.growthPeriodOf("2026-11-01", "month", TODAY).range);
    assert.deepEqual([stats.perfect, stats.currentStreak, stats.threes], [2, 0, 0]);
  });
  await check("TEST 14/15 overlay never feeds streak / word king / growth award inputs", () => {
    const rows = [voc("K1", "2026-11-02", 20), voc("K2", "2026-11-03", 12)];
    const frozen = JSON.parse(JSON.stringify(rows));
    const data = growth.buildAssessmentGrowthData(rows, "A", TODAY, true);
    const snapshot = JSON.parse(JSON.stringify(data));
    const r = retest("K2", "passed");
    growth.buildRetestOverlay({ retests: [r], attempts: [attempt(r.id, 1, "passed", 20, 20, "2026-11-04T06:00:00Z")], complete: true }, data.tests, "A", TODAY, kst);
    assert.deepEqual(rows, frozen); // 원본 이력 row 불변
    assert.deepEqual(data, snapshot); // 정규 시험 데이터(VocabularyTest 포함) 불변
    // 단어 streak/통과/단어왕/성장왕 모듈은 재시험 overlay를 import하지 않는다
    for (const file of ["lib/vocabulary-streak.ts", "lib/growth-note.ts", "lib/growth.ts"]) {
      const source = fs.readFileSync(path.join(root, file), "utf8");
      assert.ok(!/RetestOverlay|student_retest_attempts|buildRetestOverlay/.test(source), file);
    }
  });

  // ── 조회 (batch, 학생/소유자 범위, 실패 구분) ──
  function mockDb(tables, failOn = null) {
    const queries = [];
    const from = (table) => {
      const state = { table, filters: [], orders: [], limit: Infinity };
      const query = {
        select(columns) { state.columns = columns; return query; },
        eq(column, value) { state.filters.push(["eq", column, value]); return query; },
        neq(column, value) { state.filters.push(["neq", column, value]); return query; },
        gt(column, value) { state.filters.push(["gt", column, value]); return query; },
        in(column, values) { state.filters.push(["in", column, values]); return query; },
        order(column) { state.orders.push(column); return query; },
        limit(count) { state.limit = count; return query; },
        then(resolve, reject) {
          queries.push(state);
          if (failOn === table) return Promise.resolve({ data: null, error: { code: "XX000", message: "boom" } }).then(resolve, reject);
          const rows = (tables[table] ?? [])
            .filter((row) => state.filters.every(([op, column, value]) =>
              op === "eq" ? row[column] === value
              : op === "neq" ? row[column] !== value
              : op === "gt" ? row[column] > value
              : value.includes(row[column])))
            .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
            .slice(0, state.limit);
          return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
        },
      };
      return query;
    };
    return { from, queries };
  }
  const retestRow = (id, student, status, extra = {}) => ({
    id, user_id: extra.user ?? OWNER, student_id: student, status, category: extra.category ?? "vocabulary",
    assessment_id: "v1", class_date: "2026-11-04", passed_at: null,
    student_lesson_logs: extra.link === null ? null : { student_id: student, daily_log_id: extra.link ?? `log-${id}` },
  });
  const attemptRow = (retestId, no, result, user = OWNER) => ({
    id: `${retestId}-${no}`, user_id: user, retest_id: retestId, attempt_no: no, result, correct_count: 8, total_questions: 10,
    attempted_at: "2026-11-05T06:00:00Z",
  });
  const queries = load("lib/supabase/queries/retests");
  await check("query: one student's vocabulary retests + attempts in batches, owner/student/category scoped", async () => {
    db = mockDb({
      student_retests: [
        retestRow("r1", "A", "failed"), retestRow("r2", "A", "passed"), retestRow("r3", "A", "cancelled"),
        retestRow("r4", "B", "failed"), retestRow("r5", "A", "failed", { category: "grammar" }),
        retestRow("r6", "A", "failed", { user: "intruder" }), retestRow("r7", "A", "passed", { link: null }),
      ],
      student_retest_attempts: [attemptRow("r1", 1, "failed"), attemptRow("r2", 1, "failed"), attemptRow("r2", 2, "passed"), attemptRow("r4", 1, "failed"), attemptRow("r2", 3, "passed", "intruder")],
    });
    const result = await queries.getStudentVocabularyRetests("A");
    assert.equal(result.complete, true);
    assert.deepEqual(result.retests.map((r) => r.id), ["r1", "r2", "r7"]);
    assert.equal(result.retests[2].dailyLogId, null); // 일지 삭제로 끊긴 연결은 null 그대로 (추측 연결 없음)
    assert.deepEqual(result.attempts.map((a) => `${a.retestId}:${a.attemptNo}:${a.result}`), ["r1:1:failed", "r2:1:failed", "r2:2:passed"]);
    assert.equal(db.queries.length, 2); // 재시험 1회 + 시도 1회 (재시험마다 조회하지 않음)
    const attemptQuery = db.queries[1];
    assert.ok(attemptQuery.filters.some(([op, column]) => op === "in" && column === "retest_id"));
    assert.ok(attemptQuery.filters.some(([op, column, value]) => op === "eq" && column === "user_id" && value === OWNER));
  });
  await check("query: attempt read failure → complete=false (shown as an error, not as 'no retests')", async () => {
    db = mockDb({ student_retests: [retestRow("r1", "A", "failed")] }, "student_retest_attempts");
    const original = console.error;
    console.error = () => {};
    try {
      const result = await queries.getStudentVocabularyRetests("A");
      assert.equal(result.complete, false);
      const overlay = growth.buildRetestOverlay(result, [], "A", TODAY, kst);
      assert.equal(overlay.status, "error");
    } finally {
      console.error = original;
    }
  });

  // ── 통과 점수 저장 경로 ──
  const UUID_A = "11111111-1111-4111-8111-111111111111";
  const UUID_REQ = "22222222-2222-4222-8222-222222222222";
  await check("recordRetestPass: one RPC call with score + request id; error codes map to clear messages", async () => {
    const calls = [];
    let reply = { data: { id: "a1", retest_id: UUID_A, attempt_no: 2, result: "passed", correct_count: 9, total_questions: 10, attempted_at: "2026-11-05T06:00:00Z" }, error: null };
    db = { rpc: async (name, args) => { calls.push([name, args]); return reply; } };
    const saved = await queries.recordRetestPass({ retestId: UUID_A, correctCount: 9, totalQuestions: 10, requestId: UUID_REQ });
    assert.deepEqual(calls, [["record_retest_pass", { p_retest_id: UUID_A, p_correct_count: 9, p_total_questions: 10, p_request_id: UUID_REQ }]]);
    assert.deepEqual([saved.result, saved.attemptNo, saved.correctCount], ["passed", 2, 9]);
    const original = console.error;
    console.error = () => {};
    try {
      reply = { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      await assert.rejects(queries.recordRetestPass({ retestId: UUID_A, correctCount: 9, totalQuestions: 10, requestId: UUID_REQ }), { message: queries.RETEST_PASS_SCORE_MIGRATION_MESSAGE });
      reply = { data: null, error: { code: "P0001", message: "retest_not_active" } };
      await assert.rejects(queries.recordRetestPass({ retestId: UUID_A, correctCount: 9, totalQuestions: 10, requestId: UUID_REQ }), /이미 통과 처리됐거나/);
      reply = { data: null, error: { code: "23514", message: "check violation" } };
      await assert.rejects(queries.recordRetestPass({ retestId: UUID_A, correctCount: 9, totalQuestions: 10, requestId: UUID_REQ }), /재시험 점수를 확인해주세요/);
    } finally {
      console.error = original;
    }
  });
  await check("passRetestWithScoreAction: partial / invalid scores never reach the DB; 0 is a real score", async () => {
    const calls = [];
    const file = resolveFile("app/retests/actions");
    const actions = compile(fs.readFileSync(file, "utf8"), file, { exports: {} }, {
      "@/lib/supabase/queries/retests": {
        passRetest: async () => {},
        recordRetestFailure: async () => {},
        recordRetestPass: async (input) => { calls.push(input); return { id: "a", retestId: input.retestId, attemptNo: 1, result: "passed", correctCount: input.correctCount, totalQuestions: input.totalQuestions, attemptedAt: "2026-11-05T06:00:00Z" }; },
      },
    });
    const run = (correctCount, totalQuestions, extra = {}) =>
      actions.passRetestWithScoreAction({ retestId: UUID_A, requestId: UUID_REQ, correctCount, totalQuestions, ...extra });
    assert.ok("error" in (await run("", "20"))); // 맞은 개수만 빈칸 — 불완전 성적 저장 금지
    assert.ok("error" in (await run("18", ""))); // 총 문항 빈칸
    assert.ok("error" in (await run("21", "20")));
    assert.ok("error" in (await run("1.5", "20")));
    assert.ok("error" in (await run("18", "20", { requestId: "not-a-uuid" })));
    assert.equal(calls.length, 0);
    const ok = await run("0", "10");
    assert.ok("success" in ok);
    assert.deepEqual(calls, [{ retestId: UUID_A, correctCount: 0, totalQuestions: 10, requestId: UUID_REQ }]);
  });
  await check("history labels: passed attempts say 통과, failure numbering counts only failed attempts", () => {
    assert.equal(retestLib.formatRetestAttempt({ attemptNo: 2, result: "failed", correctCount: 12, totalQuestions: 20 }), "미통과 2회 · 12/20");
    assert.equal(retestLib.formatRetestAttempt({ attemptNo: 3, result: "passed", correctCount: 19, totalQuestions: 20 }), "통과 · 19/20");
    assert.equal(retestLib.formatRetestAttempt({ attemptNo: 1, correctCount: 5, totalQuestions: 10 }), "미통과 1회 · 5/10");
    const a = (attemptNo, result) => ({ id: `${attemptNo}`, retestId: "r", attemptNo, result, correctCount: 1, totalQuestions: 2, attemptedAt: "" });
    assert.equal(retestLib.nextFailedAttemptNo([]), 1);
    assert.equal(retestLib.nextFailedAttemptNo([a(1, "failed"), a(2, "failed")]), 3);
    assert.equal(retestLib.nextFailedAttemptNo([a(1, "failed"), a(2, "passed")]), 2);
  });
  await check("pass dialog source: correct count starts blank (no perfect auto-fill), [점수 없이 통과] locked while a score is typed", () => {
    const source = fs.readFileSync(path.join(root, "components/retest-group-board.tsx"), "utf8");
    assert.ok(/correct: "",/.test(source));
    assert.ok(/disabled=\{draft\.saving \|\| typedScore\}/.test(source));
    assert.ok(source.includes("성적 저장 및 통과") && source.includes("점수 없이 통과"));
  });

  // ── 화면 (서버 렌더) ──
  const renderPanel = (data, retests, initialCategory) =>
    renderToStaticMarkup(React.createElement(AssessmentGrowthPanel, { data, retests, initialAnchor: "2026-11-23", initialCategory }));
  const dlOf = (html) => html.slice(html.indexOf("<dl"), html.indexOf("</dl>"));
  const panelRows = [voc("V1", "2026-11-23", 20, 20, false), voc("V2", "2026-11-24", 13), voc("V3", "2026-11-25", 18, 20, false)];
  const panelRetest = retest("V2", "passed");
  const panelData = overlayOf(panelRows, [panelRetest], [attempt(panelRetest.id, 1, "failed", 16, 20, "2026-11-25T06:00:00Z"), attempt(panelRetest.id, 2, "passed", 20, 20, "2026-11-26T06:00:00Z")]);
  await check("TEST 18/10 panel: toggle on by default with legend, note and a separate retest line; regular summary identical", () => {
    const html = renderPanel(panelData.data, panelData.overlay);
    assert.ok(html.includes("✓ 재시험 표시") && html.includes('aria-pressed="true"'));
    assert.ok(html.includes("재시험 성적은 최초 시험 날짜를 기준으로 표시돼요."));
    assert.ok(html.includes("재시험 성적이 있는 시험 1개 · 그 시험들의 최초 평균 65% → 재시험 평균 100% (+35%p)"));
    const plain = renderPanel(panelData.data, null);
    assert.equal(dlOf(html), dlOf(plain)); // 평균/최고/응시/이전 비교 카드는 재시험과 무관
    assert.ok(html.includes("통과 2/3회") && plain.includes("통과 2/3회"));
    assert.ok(!plain.includes("재시험 표시")); // TEST 10: 재시험 데이터가 없으면 정규 그래프만
    assert.ok(html.includes("→ ◆ 재시험 20/20 (100%) 통과")); // 기록 목록에도 대표 재시험
  });
  await check("TEST 19/24 other categories (grammar, month-end annual) show no retest UI", () => {
    const rows = [lesson("2026-11-24", [{ id: "g", category: "grammar", total: 10 }], { g: { correct: 7, retest: false } }), lesson("2026-11-25", [{ id: "m", category: "month_end", total: 20 }], { m: { correct: 18 } })];
    const data = growth.buildAssessmentGrowthData(rows, "A", TODAY, true);
    for (const category of ["grammar", "month_end"]) {
      const html = renderPanel(data, panelData.overlay, category);
      assert.ok(!html.includes("재시험 표시") && !html.includes("재시험 성적"), category);
    }
    assert.ok(renderPanel(data, panelData.overlay, "month_end").includes("연간 · 월별 평균"));
  });
  await check("TEST 20 panel: retest failure shows an explicit error while the regular graph stays", () => {
    const html = renderPanel(panelData.data, { status: "error", items: [], unlinked: { logDeleted: 0, originalMissing: 0 } });
    assert.ok(html.includes("재시험 기록을 불러오지 못했어요"));
    assert.ok(!html.includes("재시험 표시"));
    assert.ok(html.includes("평균 정답률") && html.includes("기록 3개 보기"));
  });
  await check("panel: unlinked retests reported with reasons; period without retest scores says so", () => {
    const html = renderPanel(panelData.data, { status: "ok", items: [], unlinked: { logDeleted: 1, originalMissing: 2 } });
    assert.ok(html.includes("원래 시험과 연결할 수 없는 재시험 3건은 그래프에서 뺐어요 (수업 기록 삭제 1건 · 확정된 원래 시험 없음 2건)."));
    assert.ok(html.includes("이 주에는 기록된 재시험 성적이 없어요."));
  });

  console.log(`${checks} retest overlay checks passed`);
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
