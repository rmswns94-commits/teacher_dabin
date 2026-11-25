"use client";

import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";

import { GrowthLineChart, type GrowthChartDatum } from "@/components/growth-line-chart";
import {
  averagePercent,
  categoryTestLabel,
  compareWithPrevious,
  formatPercent,
  growthMessages,
  growthPeriodOf,
  inRange,
  longDate,
  monthWeeksOf,
  rangeLabel,
  roundedDelta,
  shiftGrowthAnchor,
  shortDate,
  summarizeTests,
  testResultText,
  vocabularyGrowthStats,
  type AssessmentGrowthData,
  type GrowthTest,
  type MonthWeek,
} from "@/lib/assessment-growth";
import { ASSESSMENT_CATEGORIES, type AssessmentCategory } from "@/lib/assessments";
import { growthMonthLabel, type GrowthViewMode } from "@/lib/growth-note";
import { cn } from "@/lib/utils";

// 학생별 시험 성장 그래프 — 자기 이전 성적과의 비교만 (다른 학생 비교/순위 없음).
// 데이터는 화면 진입 때 서버가 한 번 넘긴 확정 시험 결과(최소 필드)뿐이고,
// 시험 종류/주간·월간/기간 이동/점 선택은 전부 메모리 계산 — 추가 조회가 없다.
// 기간 이동은 이 그래프 안의 상태라 성장노트의 다른 영역(주 선택)은 바뀌지 않는다.

type MonthView = "weeks" | "tests";

const toggleClass = (active: boolean) =>
  cn(
    "min-h-10 rounded-xl border px-3 text-sm font-semibold transition",
    active
      ? "border-[#d8cdf0] bg-[#f3eefc] text-[#5d4ba5]"
      : "border-[#ebe5f5] bg-white text-[#7d7397] hover:bg-[#f8f5fd]",
  );

export function AssessmentGrowthPanel({ data, initialAnchor }: { data: AssessmentGrowthData; initialAnchor: string }) {
  const [category, setCategory] = useState<AssessmentCategory>("vocabulary");
  const [mode, setMode] = useState<GrowthViewMode>("week");
  const [anchor, setAnchor] = useState(initialAnchor);
  const [monthView, setMonthView] = useState<MonthView>("weeks");
  // 선택은 (종류·보기·기간) 조합에 묶인다 — 조합이 바뀌면 이전 그래프의 선택이 남지 않는다
  const scope = `${category}|${mode}|${anchor}|${monthView}`;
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
  const period = growthPeriodOf(anchor, mode, today);
  const periodTests = inRange(categoryTests, period.range);
  const summary = summarizeTests(periodTests);
  const comparison = compareWithPrevious(categoryTests, period, today);
  const messages = growthMessages({
    category,
    period,
    summary,
    comparison,
    recordsUpToEnd: categoryTests.filter((test) => test.date <= period.range.end).length,
  });
  const vocabulary = category === "vocabulary" ? vocabularyGrowthStats(data.vocabularyTests, period.range) : null;
  const weeks = mode === "month" ? monthWeeksOf(anchor, today) : [];
  const showWeeks = mode === "month" && monthView === "weeks";

  const weekTests = (week: MonthWeek) => inRange(periodTests, week);
  const chartData: GrowthChartDatum[] = showWeeks
    ? weeks.map((week) => {
        const tests = weekTests(week);
        const average = averagePercent(tests);
        return {
          key: `week-${week.index}`,
          label: `${week.index}주`,
          value: average,
          muted: week.status === "future",
          description: `${week.index}주차 ${rangeLabel(week)}: ${
            week.status === "future"
              ? "아직 오지 않은 주"
              : average === null
                ? "시험 기록 없음"
                : `평균 ${rateLabel} ${formatPercent(average)}%, ${tests.length}회`
          }`,
        };
      })
    : periodTests.map((test) => {
        const result = testResultText(test);
        return {
          key: test.key,
          label: shortDate(test.date),
          value: test.percent,
          description: `${longDate(test.date)} ${test.name} ${result.fraction} ${result.rateLabel} ${result.percent}`,
        };
      });

  const periodTitle = mode === "month" ? growthMonthLabel(period.range.start) : rangeLabel(period.range);
  const canGoNext = !period.isCurrent && !period.isFuture;

  return (
    <section
      aria-labelledby="assessment-growth-title"
      className="rounded-3xl border border-[#e8e2f5] bg-[#fbfaff] p-5"
    >
      <h2 id="assessment-growth-title" className="section-title text-[#54479c]">
        📈 나의 시험 성장 그래프
      </h2>
      <p className="mt-1 text-xs leading-5 text-[#8a7fa8]">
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
        {mode === "month" ? (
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
          onClick={() => setAnchor(shiftGrowthAnchor(period.range.start, mode, -1))}
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[#6d5fae] transition hover:bg-[#f3eefc]"
          aria-label={mode === "month" ? "이전 달" : "이전 주"}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </button>
        <div className="min-w-0 text-center">
          <div className="text-sm font-semibold tabular-nums text-[#3a2f2c]">{periodTitle}</div>
          {period.isCurrent ? (
            <div className="text-xs text-[#8a7fa8]">현재까지 ({rangeLabel({ start: period.range.start, end: today })})</div>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setAnchor(shiftGrowthAnchor(period.range.start, mode, 1))}
          disabled={!canGoNext}
          className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[#6d5fae] transition hover:bg-[#f3eefc] disabled:text-[#d5cde6] disabled:hover:bg-transparent"
          aria-label={mode === "month" ? "다음 달" : "다음 주"}
        >
          <ChevronRight className="h-4 w-4" aria-hidden />
        </button>
      </div>

      {!data.complete ? (
        <p className="mt-4 rounded-2xl bg-[#fdf0ef] px-4 py-3 text-sm leading-5 text-[#8f625f]">
          시험 기록을 모두 불러오지 못했어요. 잠시 후 새로고침해 주세요. (일부 기록만으로는 그래프를 그리지 않아요)
        </p>
      ) : categoryTests.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm text-[#8a7fa8]">아직 {testLabel} 기록이 없어요.</p>
      ) : periodTests.length === 0 ? (
        <p className="mt-4 rounded-2xl bg-white px-4 py-3 text-sm text-[#8a7fa8]">
          {period.isCurrent
            ? `${mode === "month" ? "이번 달" : "이번 주"}에는 아직 ${testLabel} 기록이 없어요.`
            : `이 ${mode === "month" ? "달" : "주"}에는 ${testLabel} 기록이 없어요.`}
        </p>
      ) : (
        <>
          <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <SummaryItem label={`평균 ${rateLabel}`} value={`${formatPercent(summary.average!)}%`} />
            <SummaryItem label={`최고 ${rateLabel}`} value={`${formatPercent(summary.best!)}%`} />
            <SummaryItem label="응시" value={`${summary.count}회`} />
            <SummaryItem
              label={comparison && comparison.previous.count > 0 ? previousLabel(mode, comparison.ranges.partial) : "이전 기간 비교"}
              value={
                comparison && comparison.delta !== null
                  ? `${roundedDelta(comparison.delta) > 0 ? "+" : ""}${formatPercent(roundedDelta(comparison.delta))}%p`
                  : "—"
              }
            />
          </dl>
          <p className="mt-1.5 text-xs leading-5 text-[#8a7fa8]">
            {comparison && comparison.previous.count > 0
              ? `비교: ${rangeLabel(comparison.ranges.current)} ${comparison.current.count}회 · ${rangeLabel(comparison.ranges.previous)} ${comparison.previous.count}회 (각 시험 ${rateLabel}의 평균)`
              : "비교할 이전 기록이 없어요."}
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
              <p className="mt-1 text-xs leading-5 text-[#8a7fa8]">
                통과율은 [재시험 필요] 표시가 없는 시험의 비율이에요 (평균 정답률과 다른 지표).
              </p>
            </div>
          ) : null}

          <div className="mt-4">
            <GrowthLineChart
              data={chartData}
              selectedKey={selectedKey}
              onSelect={select}
              label={`${testLabel} ${showWeeks ? "주차별 평균" : "시험별"} ${rateLabel} 그래프, ${periodTitle}`}
            />
          </div>

          <div aria-live="polite" className="mt-2 rounded-2xl border border-[#ece6f5] bg-white px-4 py-3 text-sm leading-6 text-[#4a4060]">
            {showWeeks ? (
              <WeekDetail
                week={weeks.find((week) => `week-${week.index}` === selectedKey) ?? null}
                tests={periodTests}
                rateLabel={rateLabel}
                monthLabel={periodTitle}
                showPass={category === "vocabulary"}
              />
            ) : (
              <TestDetail test={periodTests.find((test) => test.key === selectedKey) ?? null} showPass={category === "vocabulary"} />
            )}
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
                <TestRow key={test.key} test={test} showPass={category === "vocabulary"} />
              ))}
            </ul>
          </details>
        </>
      )}
    </section>
  );
}

function previousLabel(mode: GrowthViewMode, partial: boolean) {
  return `${mode === "month" ? "지난달" : "지난주"}${partial ? " 같은 기간" : ""} 대비`;
}

function SummaryItem({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#ece6f5] bg-white px-3 py-2">
      <dt className="text-xs text-[#8a7fa8]">{label}</dt>
      <dd className="text-lg font-bold tabular-nums text-[#54479c]">{value}</dd>
    </div>
  );
}

function resultLine(test: GrowthTest, showPass: boolean) {
  const result = testResultText(test);
  return `${result.valueLabel} ${result.fraction} · ${result.rateLabel} ${result.percent}${showPass ? ` · ${test.retest ? "재시험" : "통과"}` : ""}`;
}

function TestRow({ test, showPass }: { test: GrowthTest; showPass: boolean }) {
  return (
    <li className="flex flex-wrap justify-between gap-x-3 py-1.5 text-[#4a4060]">
      <span>
        {longDate(test.date)} · {test.name}
      </span>
      <span className="tabular-nums text-[#6d5fae]">{resultLine(test, showPass)}</span>
    </li>
  );
}

function TestDetail({ test, showPass }: { test: GrowthTest | null; showPass: boolean }) {
  if (!test) {
    return <p className="text-[#8a7fa8]">그래프를 누르면 그 시험의 실제 결과를 볼 수 있어요.</p>;
  }
  return (
    <>
      <p className="font-semibold text-[#3a2f2c]">
        {longDate(test.date)} · {test.name}
      </p>
      <p className="tabular-nums">{resultLine(test, showPass)}</p>
    </>
  );
}

function WeekDetail({
  week,
  tests,
  rateLabel,
  monthLabel,
  showPass,
}: {
  week: MonthWeek | null;
  tests: readonly GrowthTest[];
  rateLabel: string;
  monthLabel: string;
  showPass: boolean;
}) {
  if (!week) {
    return <p className="text-[#8a7fa8]">주차를 누르면 그 주의 실제 시험 결과를 볼 수 있어요.</p>;
  }
  const inWeek = inRange(tests, week);
  const average = averagePercent(inWeek);
  return (
    <>
      <p className="font-semibold text-[#3a2f2c]">
        {monthLabel} {week.index}주차 ({rangeLabel(week)})
      </p>
      {week.status === "future" ? (
        <p className="text-[#8a7fa8]">아직 오지 않은 주예요.</p>
      ) : average === null ? (
        <p className="text-[#8a7fa8]">{week.status === "current" ? "이번 주에는 아직 시험 기록이 없어요." : "이 주에는 시험 기록이 없어요."}</p>
      ) : (
        <>
          <p className="tabular-nums">
            평균 {rateLabel} {formatPercent(average)}% · 시험 {inWeek.length}회{week.status === "current" ? " (진행 중)" : ""}
          </p>
          <ul className="mt-1 space-y-0.5 text-[#5a5070]">
            {inWeek.map((test) => (
              <li key={test.key} className="tabular-nums">
                {shortDate(test.date)} {test.name} — {resultLine(test, showPass)}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
