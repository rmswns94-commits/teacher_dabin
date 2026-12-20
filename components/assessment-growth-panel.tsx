"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

import {
  GrowthLineChart,
  stepSelection,
  type GrowthChartDatum,
  type SelectionStep,
} from "@/components/growth-line-chart";
import {
  averagePercent,
  categoryTestLabel,
  compareWithPrevious,
  firstToLatestChange,
  formatPercent,
  growthMessages,
  growthPeriodOf,
  inRange,
  longDate,
  monthWeeksOf,
  periodModeOf,
  previousPeriodWord,
  rangeLabel,
  retestPairsOf,
  retestSummary,
  roundedDelta,
  shiftPeriodAnchor,
  shortDate,
  summarizeTests,
  testResultText,
  vocabularyGrowthStats,
  yearMonthsOf,
  type AssessmentGrowthData,
  type GrowthPeriodMode,
  type GrowthTest,
  type PeriodSlot,
  type RetestOverlay,
  type RetestOverlayAttempt,
  type RetestOverlayData,
} from "@/lib/assessment-growth";
import { ASSESSMENT_CATEGORIES, type AssessmentCategory } from "@/lib/assessments";
import { growthMonthLabel, type GrowthViewMode } from "@/lib/growth-note";
import { cn } from "@/lib/utils";

// 학생별 시험 성장 그래프 — 자기 이전 성적과의 비교만 (다른 학생 비교/순위 없음).
// 데이터는 화면 진입 때 서버가 한 번 넘긴 확정 시험 결과(최소 필드)뿐이고,
// 시험 종류/기간 단위/기간 이동/점 선택은 전부 메모리 계산 — 추가 조회가 없다.
// 기간 이동은 이 그래프 안의 상태라 성장노트의 다른 영역(주 선택)은 바뀌지 않는다.
// - 단어/문법/독해: 주간·월간 / 월말평가: 매달 보는 시험이라 연간(1~12월) 고정.
//   월말평가에서 돌아오면 이전에 고른 주간/월간과 그 기간을 그대로 복원한다 (상태를 따로 둔다).
// - 단어 재시험 overlay: 최초 시험 칸에 대표 재시험 점수를 ◆ 점선으로 겹쳐 그린다 (기본 켜짐).
//   요약 카드/통과율/만점/연속 만점/메시지는 정규 시험만 — 재시험 값은 별도 줄과 상세에만 나온다.

type MonthView = "weeks" | "tests";

const NO_RETESTS: ReadonlyMap<string, RetestOverlay> = new Map();

const toggleClass = (active: boolean) =>
  cn(
    "min-h-10 rounded-xl border px-3 text-sm font-semibold transition",
    active
      ? "border-[#d8cdf0] bg-[#f3eefc] text-[#5d4ba5]"
      : "border-[#ebe5f5] bg-white text-[#73698c] hover:bg-[#f8f5fd]",
  );

const navButtonClass =
  "flex min-h-11 min-w-11 items-center justify-center gap-0.5 rounded-xl px-2 text-sm font-medium text-[#6d5fae] transition hover:bg-[#f3eefc] disabled:text-[#d5cde6] disabled:hover:bg-transparent";

export function AssessmentGrowthPanel({
  data,
  retests = null,
  initialAnchor,
  initialCategory = "vocabulary",
}: {
  data: AssessmentGrowthData;
  retests?: RetestOverlayData | null; // 단어 재시험 overlay — null이면 재시험 영역 자체를 그리지 않는다
  initialAnchor: string;
  initialCategory?: AssessmentCategory;
}) {
  const [category, setCategory] = useState<AssessmentCategory>(initialCategory);
  const [mode, setMode] = useState<GrowthViewMode>("week"); // 단어/문법/독해
  const [anchor, setAnchor] = useState(initialAnchor); // 주간/월간 기간
  const [yearAnchor, setYearAnchor] = useState(`${initialAnchor.slice(0, 4)}-01-01`); // 월말평가 연간
  const [monthView, setMonthView] = useState<MonthView>("weeks");
  const [showRetests, setShowRetests] = useState(true);

  const periodMode: GrowthPeriodMode = periodModeOf(category, mode);
  const annual = periodMode === "year";
  const periodAnchor = annual ? yearAnchor : anchor;
  // 선택은 (종류·보기·기간) 조합에 묶인다 — 조합이 바뀌면 이전 그래프의 선택이 남지 않는다
  const scope = `${category}|${periodMode}|${periodAnchor}|${monthView}`;
  const [selection, setSelection] = useState<{ scope: string; key: string } | null>(null);
  const selectedKey = selection?.scope === scope ? selection.key : null;
  const select = (key: string) => setSelection({ scope, key });

  const today = data.today;
  const testLabel = categoryTestLabel(category);
  const rateLabel = category === "month_end" ? "성취율" : "정답률";
  const categoryTests = useMemo(
    () => data.tests.filter((test) => test.category === category),
    [data.tests, category],
  );
  const period = growthPeriodOf(periodAnchor, periodMode, today);
  const periodTests = inRange(categoryTests, period.range);
  const summary = summarizeTests(periodTests);
  const comparison = compareWithPrevious(categoryTests, period, today);
  const firstToLatest = annual ? firstToLatestChange(periodTests) : null;
  const messages = growthMessages({
    category,
    period,
    summary,
    comparison,
    recordsUpToEnd: categoryTests.filter((test) => test.date <= period.range.end).length,
  });
  const vocabulary = category === "vocabulary" ? vocabularyGrowthStats(data.vocabularyTests, period.range) : null;
  const excludedCount = data.excluded[category] ?? 0;

  // 재시험 overlay — 단어시험에서만, 조회 성공 + [재시험 표시] 켜짐일 때만 그래프/상세에 넣는다
  const overlayByKey = useMemo(
    () => (retests?.status === "ok" ? new Map(retests.items.map((item) => [item.key, item])) : NO_RETESTS),
    [retests],
  );
  const retestEnabled = category === "vocabulary" && retests !== null;
  const retestsVisible = retestEnabled && retests.status === "ok" && showRetests;
  const shownRetests = retestsVisible ? overlayByKey : NO_RETESTS;
  const periodRetestSummary = retestSummary(retestPairsOf(periodTests, shownRetests));
  const unlinkedRetests = retests ? retests.unlinked.logDeleted + retests.unlinked.originalMissing : 0;

  // 칸 보기: 월간 주차별 평균 / 연간 월별 평균 — 기록이 없는 칸은 값 없음(선 끊김)
  const slotView = annual || (mode === "month" && monthView === "weeks");
  const slots = annual ? yearMonthsOf(periodAnchor, today) : mode === "month" ? monthWeeksOf(periodAnchor, today) : [];
  const slotUnit = annual ? "달" : "주차";
  const chartData: GrowthChartDatum[] = slotView
    ? slots.map((slot) => {
        const tests = inRange(periodTests, slot);
        const average = averagePercent(tests);
        // 재시험 주차 평균 = 그 주에 본 최초 시험들의 대표 재시험 점수 평균 (시험 1개당 1개)
        const retestAverage = retestSummary(retestPairsOf(tests, shownRetests))?.retestAverage ?? null;
        const name = annual ? `${slot.index}월` : `${slot.index}주차`;
        return {
          key: `slot-${slot.index}`,
          label: annual ? `${slot.index}월` : `${slot.index}주`,
          value: average,
          secondary: retestAverage,
          muted: slot.status === "future",
          description: `${name} ${rangeLabel(slot)}: ${
            slot.status === "future"
              ? "아직 오지 않음"
              : average === null
                ? "시험 기록 없음"
                : `평균 ${rateLabel} ${formatPercent(average)}%, ${tests.length}회`
          }${retestAverage !== null ? `, 재시험 평균 ${formatPercent(retestAverage)}%` : ""}`,
        };
      })
    : periodTests.map((test) => {
        const result = testResultText(test);
        const retest = shownRetests.get(test.key)?.representative ?? null;
        return {
          key: test.key,
          label: shortDate(test.date),
          value: test.percent,
          secondary: retest?.percent ?? null,
          description: `${longDate(test.date)} ${test.name} ${result.fraction} ${result.rateLabel} ${result.percent}${
            retest ? `, 재시험 ${retest.correct}/${retest.total} ${formatPercent(retest.percent)}%` : ""
          }`,
        };
      });
  const selectedIndex = selectedKey ? chartData.findIndex((item) => item.key === selectedKey) : -1;
  const moveSelection = (step: SelectionStep) => {
    const next = stepSelection(chartData.length, selectedIndex, step);
    if (next !== null) {
      select(chartData[next].key);
    }
  };
  const stepLabel = slotView ? slotUnit : "시험";

  const periodTitle = annual
    ? `${period.range.start.slice(0, 4)}년`
    : mode === "month"
      ? growthMonthLabel(period.range.start)
      : rangeLabel(period.range);
  const canGoNext = !period.isCurrent && !period.isFuture;
  const shiftPeriod = (direction: 1 | -1) => {
    if (annual) {
      setYearAnchor(shiftPeriodAnchor(yearAnchor, "year", direction));
    } else {
      setAnchor(shiftPeriodAnchor(period.range.start, mode, direction));
    }
  };
  const periodNoun = annual ? "해" : mode === "month" ? "달" : "주";

  return (
    <section
      aria-labelledby="assessment-growth-title"
      className="rounded-3xl border border-[#e8e2f5] bg-[#fbfaff] p-5"
    >
      <h2 id="assessment-growth-title" className="section-title text-[#54479c]">
        📈 나의 시험 성장 그래프
      </h2>
      <p className="mt-1 text-xs leading-5 text-[#72688f]">
        다른 친구가 아니라 지난 나와 비교해요 · 학생의 전체 수업 기록(확정된 수업일지) 기준
      </p>

      <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="시험 종류">
        {ASSESSMENT_CATEGORIES.map((meta) => (
          <button
            key={meta.key}
            type="button"
            aria-pressed={category === meta.key}
            onClick={() => setCategory(meta.key)}
            className={toggleClass(category === meta.key)}
          >
            {meta.label}
          </button>
        ))}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {annual ? (
          <span className="flex min-h-10 items-center rounded-xl border border-[#d8cdf0] bg-[#f3eefc] px-3 text-sm font-semibold text-[#5d4ba5]">
            연간 · 월별 평균
          </span>
        ) : (
          <div className="flex gap-1.5" role="group" aria-label="기간 단위">
            {(["week", "month"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={toggleClass(mode === value)}
              >
                {value === "week" ? "주간" : "월간"}
              </button>
            ))}
          </div>
        )}
        {!annual && mode === "month" ? (
          <div className="flex gap-1.5" role="group" aria-label="월간 보기">
            {(["weeks", "tests"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={monthView === value}
                onClick={() => setMonthView(value)}
                className={toggleClass(monthView === value)}
              >
                {value === "weeks" ? "주차별 평균" : "개별 시험"}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl border border-[#ece6f5] bg-white px-2 py-1.5">
        <button
          type="button"
          onClick={() => shiftPeriod(-1)}
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[#6d5fae] transition hover:bg-[#f3eefc]"
          aria-label={annual ? "이전 연도" : mode === "month" ? "이전 달" : "이전 주"}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <div className="min-w-0 text-center">
          <div className="text-sm font-semibold tabular-nums text-[#3a2f2c]">{periodTitle}</div>
          {period.isCurrent ? (
            <div className="text-xs text-[#72688f]">현재까지 ({rangeLabel({ start: period.range.start, end: today })})</div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => shiftPeriod(1)}
          disabled={!canGoNext}
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[#6d5fae] transition hover:bg-[#f3eefc] disabled:text-[#d5cde6] disabled:hover:bg-transparent"
          aria-label={annual ? "다음 연도" : mode === "month" ? "다음 달" : "다음 주"}
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {data.complete && excludedCount > 0 ? (
        <p className="mt-2 text-xs leading-5 text-[#72688f]">
          일부 성적 기록은 확인이 필요하여 그래프에서 제외되었어요.
        </p>
      ) : null}

      {!data.complete ? (
        <p className="mt-4 rounded-2xl bg-[#fdf0ef] px-4 py-3 text-sm leading-5 text-[#8f625f]">
          시험 기록을 모두 불러오지 못했어요. 잠시 후 새로고침해 주세요. (일부 기록만으로는 그래프를 그리지 않아요)
        </p>
      ) : categoryTests.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm text-[#72688f]">아직 {testLabel} 기록이 없어요.</p>
      ) : periodTests.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm text-[#72688f]">
          {period.isCurrent
            ? `${annual ? "올해" : `이번 ${periodNoun}`}에는 아직 ${testLabel} 기록이 없어요.`
            : `이 ${periodNoun}에는 ${testLabel} 기록이 없어요.`}
        </p>
      ) : (
        <>
          <dl className={cn("mt-4 grid grid-cols-2 gap-2", annual ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
            <SummaryItem label={`평균 ${rateLabel}`} value={`${formatPercent(summary.average!)}%`} />
            <SummaryItem label={`최고 ${rateLabel}`} value={`${formatPercent(summary.best!)}%`} />
            <SummaryItem label="응시" value={`${summary.count}회`} />
            <SummaryItem
              label={
                comparison && comparison.previous.count > 0
                  ? `${previousPeriodWord(periodMode)}${comparison.ranges.partial ? " 같은 기간" : ""} 대비`
                  : "이전 기간 비교"
              }
              value={comparison && comparison.delta !== null ? signedPoints(comparison.delta) : "—"}
            />
            {firstToLatest ? (
              <SummaryItem label="첫 시험 → 최근 시험" value={signedPoints(firstToLatest.delta)} />
            ) : null}
          </dl>
          <p className="mt-1.5 text-xs leading-5 text-[#72688f]">
            {comparison && comparison.previous.count > 0
              ? `비교: ${comparisonRangeText(comparison.ranges.current, annual)} ${comparison.current.count}회 · ${comparisonRangeText(comparison.ranges.previous, annual)} ${comparison.previous.count}회 (각 시험 ${rateLabel}의 평균)`
              : "비교할 이전 기록이 없어요."}
            {firstToLatest
              ? ` · 첫 시험 ${shortDate(firstToLatest.first.date)} ${formatPercent(firstToLatest.first.percent)}% → 최근 ${shortDate(firstToLatest.latest.date)} ${formatPercent(firstToLatest.latest.percent)}%`
              : ""}
          </p>

          {vocabulary ? (
            <div className="mt-3 rounded-2xl border border-[#ece6f5] bg-white px-3 py-2.5 text-sm text-[#54479c]">
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  통과 {vocabulary.passed}/{vocabulary.evaluated}회
                  {vocabulary.passRate !== null ? ` · 통과율 ${formatPercent(vocabulary.passRate)}%` : ""}
                </span>
                <span>만점 {vocabulary.perfect}회</span>
                <span>현재 연속 만점 {vocabulary.currentStreak}회</span>
                <span>3연속 {vocabulary.threes}번</span>
                <span>5연속 {vocabulary.fives}번</span>
              </div>
              <p className="mt-1 text-xs leading-5 text-[#72688f]">
                통과율은 [재시험 필요] 표시가 없는 시험의 비율이에요 (평균 정답률과 다른 지표).
              </p>
            </div>
          ) : null}

          {retestEnabled ? (
            retests.status === "error" ? (
              // 조회 실패를 "재시험 없음"으로 보이게 하지 않는다 — 정규 그래프는 그대로 쓴다
              <p className="mt-3 rounded-2xl bg-[#fdf0ef] px-4 py-2.5 text-sm leading-5 text-[#8f625f]" data-growth-retest-error>
                재시험 기록을 불러오지 못했어요. 지금은 정규 시험만 표시했어요 — 잠시 후 새로고침해 주세요.
              </p>
            ) : (
              <div className="mt-3 text-xs leading-5 text-[#72688f]">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <button
                    type="button"
                    aria-pressed={showRetests}
                    onClick={() => setShowRetests((value) => !value)}
                    className={toggleClass(showRetests)}
                  >
                    {showRetests ? "✓ " : ""}재시험 표시
                  </button>
                  <span className="flex items-center gap-3" aria-hidden>
                    <span className="flex items-center gap-1">
                      <span className="text-[#725fba]">●</span> 정규 시험
                    </span>
                    {showRetests ? (
                      <span className="flex items-center gap-1">
                        <span className="text-[#017c6b]">◆</span> 재시험 (점선)
                      </span>
                    ) : null}
                  </span>
                </div>
                {showRetests ? (
                  <>
                    <p className="mt-1.5">재시험 성적은 최초 시험 날짜를 기준으로 표시돼요.</p>
                    <p className="tabular-nums text-[#1a7b6a]" data-growth-retest-summary>
                      {periodRetestSummary
                        ? `재시험 성적이 있는 시험 ${periodRetestSummary.count}개 · 그 시험들의 최초 평균 ${formatPercent(periodRetestSummary.originalAverage)}% → 재시험 평균 ${formatPercent(periodRetestSummary.retestAverage)}% (${signedPoints(periodRetestSummary.delta)})`
                        : `이 ${periodNoun}에는 기록된 재시험 성적이 없어요.`}
                    </p>
                    {unlinkedRetests > 0 ? <p data-growth-retest-unlinked>{unlinkedRetestText(retests.unlinked)}</p> : null}
                  </>
                ) : null}
              </div>
            )
          ) : null}

          <div className="mt-4">
            <GrowthLineChart
              data={chartData}
              selectedKey={selectedKey}
              onSelect={select}
              label={`${testLabel} ${slotView ? (annual ? "월별 평균" : "주차별 평균") : "시험별"} ${rateLabel} 그래프, ${periodTitle}${retestsVisible ? ", 재시험 성적 포함" : ""}`}
              // 개별 시험: 재시험이 있는 시험끼리 이어 그린다 / 주차 평균: 재시험 없는 주에서 끊는다
              secondaryJoin={retestsVisible ? (slotView ? "break" : "across") : null}
            />
          </div>

          <div className="mt-2 rounded-2xl border border-[#ece6f5] bg-white text-sm leading-6 text-[#4a4060]">
            {chartData.length >= 2 ? (
              <div className="flex items-center justify-between border-b border-[#f0ebf8] px-1 py-0.5">
                <button
                  type="button"
                  onClick={() => moveSelection("prev")}
                  disabled={selectedIndex === 0}
                  className={navButtonClass}
                  aria-label={`이전 ${stepLabel}`}
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden /> 이전
                </button>
                <span className="text-xs tabular-nums text-[#72688f]">
                  {selectedIndex >= 0 ? `${selectedIndex + 1} / ${chartData.length}` : `${stepLabel} ${chartData.length}개`}
                </span>
                <button
                  type="button"
                  onClick={() => moveSelection("next")}
                  disabled={selectedIndex === chartData.length - 1}
                  className={navButtonClass}
                  aria-label={`다음 ${stepLabel}`}
                >
                  다음 <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
              </div>
            ) : null}
            <div aria-live="polite" className="px-4 py-3">
              {slotView ? (
                <SlotDetail
                  slot={slots.find((slot) => `slot-${slot.index}` === selectedKey) ?? null}
                  kind={annual ? "month" : "week"}
                  tests={periodTests}
                  rateLabel={rateLabel}
                  testLabel={testLabel}
                  periodTitle={annual ? period.range.start.slice(0, 4) : periodTitle}
                  showPass={category === "vocabulary"}
                  retests={shownRetests}
                />
              ) : (
                <TestDetail
                  test={periodTests.find((test) => test.key === selectedKey) ?? null}
                  showPass={category === "vocabulary"}
                  retests={shownRetests}
                />
              )}
            </div>
          </div>

          {messages.length > 0 ? (
            <ul className="mt-3 space-y-1 text-sm font-medium text-[#5d4ba5]">
              {messages.map((message) => (
                <li key={message}>💬 {message}</li>
              ))}
            </ul>
          ) : null}

          <details className="group/records mt-3 text-sm">
            <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1 text-[#6d5fae] [&::-webkit-details-marker]:hidden">
              <ChevronDown className="h-4 w-4 transition group-open/records:rotate-180" aria-hidden />
              이 기간 {testLabel} 기록 {periodTests.length}개 보기
            </summary>
            <ul className="mt-1 divide-y divide-[#f0ebf8]">
              {periodTests.map((test) => (
                <TestRow key={test.key} test={test} showPass={category === "vocabulary"} retest={shownRetests.get(test.key)} />
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

// 비교 기간 문구 — 연간 비교는 양쪽 날짜가 같아 보이므로 연도를 붙인다 ("2026년 1/1~11/26")
function comparisonRangeText(range: { start: string; end: string }, withYear: boolean) {
  return withYear ? `${range.start.slice(0, 4)}년 ${rangeLabel(range)}` : rangeLabel(range);
}

// %p 변화 — 표시 정밀도(소수 첫째 자리) 기준 부호
function signedPoints(delta: number) {
  const rounded = roundedDelta(delta);
  return `${rounded > 0 ? "+" : ""}${formatPercent(rounded)}%p`;
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#ece6f5] bg-white px-3 py-2">
      <dt className="text-xs text-[#72688f]">{label}</dt>
      <dd className="text-lg font-bold tabular-nums text-[#54479c]">{value}</dd>
    </div>
  );
}

// 그래프에서 뺀 재시험 안내 — 사유별 건수 (학생 전체 기준)
function unlinkedRetestText(unlinked: RetestOverlayData["unlinked"]) {
  const reasons = [
    unlinked.logDeleted > 0 ? `수업 기록 삭제 ${unlinked.logDeleted}건` : null,
    unlinked.originalMissing > 0 ? `확정된 원래 시험 없음 ${unlinked.originalMissing}건` : null,
  ].filter(Boolean);
  return `원래 시험과 연결할 수 없는 재시험 ${unlinked.logDeleted + unlinked.originalMissing}건은 그래프에서 뺐어요 (${reasons.join(" · ")}).`;
}

function resultLine(test: GrowthTest, showPass: boolean) {
  const result = testResultText(test);
  return `${result.valueLabel} ${result.fraction} · ${result.rateLabel} ${result.percent}${showPass ? ` · ${test.retest ? "재시험" : "통과"}` : ""}`;
}

const attemptResultLabel = (attempt: RetestOverlayAttempt) => (attempt.result === "passed" ? "통과" : "미통과");

// 기록 목록/주차 상세 한 줄 뒤에 붙는 대표 재시험 — 점수 없는 통과는 점수 없이 "통과"만
function retestSuffix(overlay: RetestOverlay | undefined) {
  if (!overlay) {
    return "";
  }
  const representative = overlay.representative;
  if (representative) {
    return ` → ◆ 재시험 ${representative.correct}/${representative.total} (${formatPercent(representative.percent)}%) ${attemptResultLabel(representative)}`;
  }
  return overlay.status === "passed" ? " → ◆ 재시험 통과 (성적 미기록)" : "";
}

function TestRow({ test, showPass, retest }: { test: GrowthTest; showPass: boolean; retest?: RetestOverlay }) {
  return (
    <li className="flex flex-wrap justify-between gap-x-3 py-1.5 text-[#4a4060]">
      <span>
        {longDate(test.date)} · {test.name}
      </span>
      <span className="tabular-nums text-[#6d5fae]">
        {resultLine(test, showPass)}
        {retest ? <span className="text-[#1a7b6a]">{retestSuffix(retest)}</span> : null}
      </span>
    </li>
  );
}

function TestDetail({
  test,
  showPass,
  retests,
}: {
  test: GrowthTest | null;
  showPass: boolean;
  retests: ReadonlyMap<string, RetestOverlay>;
}) {
  if (!test) {
    return <p className="text-[#72688f]">그래프를 누르거나 [이전]/[다음]으로 시험을 고르면 실제 결과를 볼 수 있어요.</p>;
  }
  const retest = retests.get(test.key);
  return (
    <>
      <p className="font-semibold text-[#3a2f2c]">
        {longDate(test.date)} · {test.name}
      </p>
      <p className="tabular-nums">{resultLine(test, showPass)}</p>
      {retest ? <RetestDetail test={test} overlay={retest} /> : null}
    </>
  );
}

// 선택한 최초 시험의 재시험 — 대표 점수, 최초 대비 변화, 실제 재시험일, 시도 기록
function RetestDetail({ test, overlay }: { test: GrowthTest; overlay: RetestOverlay }) {
  const representative = overlay.representative;
  // 대표 점수 하나뿐이면 시도 목록이 같은 내용을 반복하므로 2개 이상(또는 대표 없음)일 때만
  const showAttempts = overlay.attempts.length > (representative ? 1 : 0);
  return (
    <div className="mt-2 rounded-xl border border-[#cdeee6] bg-[#f4fbf9] px-3 py-2" data-growth-retest-detail={overlay.key}>
      <p className="text-xs font-semibold text-[#1a7b6a]">◆ 재시험</p>
      {representative ? (
        <>
          <p className="tabular-nums">
            {representative.no}차 재시험 {representative.correct}/{representative.total} · 정답률{" "}
            {formatPercent(representative.percent)}% · {attemptResultLabel(representative)}
          </p>
          <p className="tabular-nums text-[#1a7b6a]">최초 시험 대비 {signedPoints(representative.percent - test.percent)}</p>
          <p className="text-xs text-[#72688f]">실제 재시험일 {longDate(representative.date)}</p>
        </>
      ) : overlay.status === "passed" ? (
        <p>
          통과 (성적 미기록){overlay.passedDate ? ` · ${longDate(overlay.passedDate)}` : ""}
        </p>
      ) : (
        <p className="text-[#72688f]">
          {overlay.status === "failed" ? "미통과 (기록된 재시험 성적 없음)" : "재시험 대기 중 — 아직 기록된 재시험 성적이 없어요."}
        </p>
      )}
      {showAttempts ? (
        <ol className="mt-1 space-y-0.5 text-xs tabular-nums text-[#5a5070]">
          {overlay.attempts.map((attempt) => (
            <li key={attempt.no}>
              {attempt.no}차 — {shortDate(attempt.date)} · {attempt.correct}/{attempt.total} · {formatPercent(attempt.percent)}% ·{" "}
              {attemptResultLabel(attempt)}
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

// 월간 주차 / 연간 월 칸 상세 — 평균과 그 칸의 실제 시험 결과 전부
function SlotDetail({
  slot,
  kind,
  tests,
  rateLabel,
  testLabel,
  periodTitle,
  showPass,
  retests,
}: {
  slot: PeriodSlot | null;
  kind: "week" | "month";
  tests: readonly GrowthTest[];
  rateLabel: string;
  testLabel: string;
  periodTitle: string; // 주차: "2026년 11월" / 월: "2026"
  showPass: boolean;
  retests: ReadonlyMap<string, RetestOverlay>;
}) {
  if (!slot) {
    return (
      <p className="text-[#72688f]">
        {kind === "month" ? "달을" : "주차를"} 누르거나 [이전]/[다음]으로 고르면 그 {kind === "month" ? "달" : "주"}의 실제 시험 결과를 볼 수 있어요.
      </p>
    );
  }
  const inSlot = inRange(tests, slot);
  const average = averagePercent(inSlot);
  const slotRetests = retestSummary(retestPairsOf(inSlot, retests));
  const title =
    kind === "month"
      ? `${periodTitle}년 ${slot.index}월 ${testLabel}`
      : `${periodTitle} ${slot.index}주차 (${rangeLabel(slot)})`;
  const emptyText =
    kind === "month"
      ? slot.status === "future"
        ? "미도래 — 아직 오지 않은 달이에요."
        : slot.status === "current"
          ? "아직 평가 기록이 없어요."
          : "시험 없음 — 이 달에는 기록이 없어요."
      : slot.status === "future"
        ? "아직 오지 않은 주예요."
        : slot.status === "current"
          ? "이번 주에는 아직 시험 기록이 없어요."
          : "이 주에는 시험 기록이 없어요.";
  return (
    <>
      <p className="font-semibold text-[#3a2f2c]">{title}</p>
      {average === null ? (
        <p className="text-[#72688f]">{emptyText}</p>
      ) : (
        <>
          <p className="tabular-nums">
            평균 {rateLabel} {formatPercent(average)}% · 시험 {inSlot.length}회{slot.status === "current" ? " (진행 중)" : ""}
          </p>
          {slotRetests ? (
            <p className="tabular-nums text-[#1a7b6a]">
              ◆ 재시험 평균 {formatPercent(slotRetests.retestAverage)}% · 재시험 성적이 있는 시험 {slotRetests.count}개 (그 시험들의 최초
              평균 {formatPercent(slotRetests.originalAverage)}% 대비 {signedPoints(slotRetests.delta)})
            </p>
          ) : null}
          <ul className="mt-1 space-y-0.5 text-[#5a5070]">
            {inSlot.map((test) => (
              <li key={test.key} className="tabular-nums">
                {shortDate(test.date)} {test.name} — {resultLine(test, showPass)}
                {retests.has(test.key) ? <span className="text-[#1a7b6a]">{retestSuffix(retests.get(test.key))}</span> : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
