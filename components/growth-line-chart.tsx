"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";

import { cn } from "@/lib/utils";

// 시험 성장 꺾은선 그래프 (의존성 없는 SVG) — 모든 시험 종류가 같은 component를 쓴다.
// - Y축 0~100% 고정 (변화를 과장하지 않게 축을 좁히지 않는다)
// - value null = 기록 없음 → 점 없이 선을 끊는다 (0%로 그리지 않는다)
// - 선택: 점 대신 "세로 칸 전체"를 누른다 — 작은 점을 정확히 누르지 않아도 되고, 점이 몰려도 칸이 겹치지 않는다.
//   마우스/터치(click)와 키보드(←/→/Home/End)가 같은 선택을 바꾼다. hover 동작은 없다.
// - 보조 series(단어 재시험, 선택): 같은 칸에 민트 점선 + ◆. 칸 선택은 하나라 두 점을 따로 누를 필요가 없다.
// - 색은 text-[#hex] + currentColor — 다크 모드 생성기(text-* 클래스 변환)를 그대로 탄다.
// - 애니메이션 없음 (reduced motion 포함 항상 정적)

export type GrowthChartDatum = {
  key: string;
  label: string; // X축 라벨 (짧게)
  value: number | null; // 0~100, null = 기록 없음
  // 같은 칸의 보조 값 (단어시험 재시험) — null/undefined = 없음. 정규 값과 별도로 그린다
  secondary?: number | null;
  muted?: boolean; // 아직 오지 않은 주 등 — 라벨만 흐리게
  description: string; // 보조기기용 한 줄 설명
};

// 선택 이동 규칙 (키보드와 [이전]/[다음] 버튼이 같은 함수를 쓴다) — 모든 칸을 차례로 이동한다.
// 기록이 없는 칸(시험 없는 주/달, 미도래)도 건너뛰지 않고 선택해 그 상태를 그대로 보여준다.
// 아무것도 선택하지 않았을 때: 다음 → 첫 칸, 이전 → 마지막 칸.
export type SelectionStep = "prev" | "next" | "first" | "last";

export function stepSelection(count: number, current: number, step: SelectionStep): number | null {
  if (count === 0) {
    return null;
  }
  const last = count - 1;
  switch (step) {
    case "first":
      return 0;
    case "last":
      return last;
    case "next":
      return current < 0 ? 0 : Math.min(last, current + 1);
    case "prev":
      return current < 0 ? last : Math.max(0, current - 1);
  }
}

// 값 배열 → 선으로 이을 구간들 (index 목록).
// - "break": 값이 없는 칸에서 선을 끊는다 (정규 시험, 주차별 평균)
// - "across": 값이 있는 칸끼리 사이의 빈 칸을 건너 이어 그린다 (재시험 — 중간에 재시험이 없던 시험은 건너뛴다.
//   이어진 선은 시각적 연결일 뿐 중간 칸에 성적이 있다는 뜻이 아니다)
export function seriesSegments(values: readonly (number | null | undefined)[], join: "break" | "across"): number[][] {
  const present = values.flatMap((value, index) => (value === null || value === undefined ? [] : [index]));
  if (join === "across") {
    return present.length > 0 ? [present] : [];
  }
  const segments: number[][] = [];
  let run: number[] = [];
  values.forEach((value, index) => {
    if (value === null || value === undefined) {
      if (run.length > 0) segments.push(run);
      run = [];
      return;
    }
    run.push(index);
  });
  if (run.length > 0) segments.push(run);
  return segments;
}

// ◆ 마름모 꼭짓점 (중심 x,y, 반지름 r)
function diamond(x: number, y: number, r: number) {
  return `${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`;
}

const HEIGHT = 216;
const PAD = { top: 24, right: 12, bottom: 30, left: 40 };
const GRID = [0, 25, 50, 75, 100];
const MIN_LABEL_GAP = 38; // X축 라벨 하나가 차지하는 최소 폭(px, "11/18" 기준) — 좁으면 일부만 표시
const MIN_VALUE_LABEL_GAP = 34; // 점 위 % 숫자를 모두 보여줄 최소 칸 폭

export function GrowthLineChart({
  data,
  selectedKey,
  onSelect,
  label,
  secondaryJoin = null,
}: {
  data: GrowthChartDatum[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  label: string;
  // 보조 series(재시험)를 그릴 때의 연결 방식 — null이면 보조 series를 그리지 않는다.
  // 같은 칸의 보조 값은 datum.secondary — 칸 선택은 하나라 정규/재시험 점을 따로 누를 필요가 없다.
  secondaryJoin?: "break" | "across" | null;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const hintId = useId();

  // 컨테이너 폭에 맞춰 픽셀 단위로 그린다 — 좁은 화면에서도 글자/터치 칸이 작아지지 않는다.
  // (ResizeObserver는 관찰 시작 시 현재 크기로 한 번 호출된다)
  useEffect(() => {
    const element = wrapRef.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0]?.contentRect.width ?? 0);
      setWidth((prev) => (prev === next ? prev : next));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const count = data.length;
  const selectedIndex = selectedKey ? data.findIndex((item) => item.key === selectedKey) : -1;

  const moveSelection = (event: KeyboardEvent<HTMLDivElement>) => {
    const step: SelectionStep | null =
      event.key === "ArrowRight" ? "next"
      : event.key === "ArrowLeft" ? "prev"
      : event.key === "Home" ? "first"
      : event.key === "End" ? "last"
      : null;
    const next = step ? stepSelection(count, selectedIndex, step) : null;
    if (next === null) {
      return;
    }
    event.preventDefault();
    onSelect(data[next].key);
  };

  const plotWidth = width ? Math.max(0, width - PAD.left - PAD.right) : 0;
  const plotHeight = HEIGHT - PAD.top - PAD.bottom;
  const slot = count > 0 ? plotWidth / count : 0;
  const xOf = (index: number) => PAD.left + slot * (index + 0.5);
  const yOf = (value: number) => PAD.top + plotHeight * (1 - Math.min(100, Math.max(0, value)) / 100);

  // 기록이 이어지는 구간마다 선 하나 (null에서 끊김)
  const toPoints = (indexes: number[], pick: (item: GrowthChartDatum) => number | null | undefined) =>
    indexes.map((index) => ({ x: xOf(index), y: yOf(pick(data[index]) as number) }));
  const segments = seriesSegments(data.map((item) => item.value), "break").map((indexes) =>
    toPoints(indexes, (item) => item.value),
  );
  const secondarySegments = secondaryJoin
    ? seriesSegments(data.map((item) => item.secondary), secondaryJoin).map((indexes) =>
        toPoints(indexes, (item) => item.secondary),
      )
    : [];

  const labelStep = slot > 0 ? Math.max(1, Math.ceil(MIN_LABEL_GAP / slot)) : 1;
  const showLabel = (index: number) =>
    index === selectedIndex ||
    (index % labelStep === 0 && (selectedIndex < 0 || Math.abs(index - selectedIndex) >= labelStep));
  const showValues = slot >= MIN_VALUE_LABEL_GAP;

  const selectAt = (event: MouseEvent<SVGRectElement>) => {
    if (count === 0 || slot <= 0) {
      return;
    }
    const box = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
    if (!box) {
      return;
    }
    const index = Math.floor((event.clientX - box.left - PAD.left) / slot);
    onSelect(data[Math.min(count - 1, Math.max(0, index))].key);
  };

  return (
    <div
      ref={wrapRef}
      role="group"
      aria-label={label}
      aria-describedby={hintId}
      tabIndex={0}
      onKeyDown={moveSelection}
      className="relative w-full rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-[#b9a5e3]"
      style={{ height: HEIGHT }}
    >
      <span id={hintId} className="sr-only">
        그래프를 누르거나 왼쪽·오른쪽 화살표 키로 시험을 고르면 아래에 결과가 표시돼요.
      </span>
      {width ? (
        <svg width={width} height={HEIGHT} className="block select-none" aria-hidden>
          {GRID.map((tick) => (
            <g key={tick}>
              <line
                x1={PAD.left}
                x2={PAD.left + plotWidth}
                y1={yOf(tick)}
                y2={yOf(tick)}
                stroke="currentColor"
                strokeWidth={1}
                className="text-[#ebe5f5]"
              />
              <text
                x={PAD.left - 6}
                y={yOf(tick)}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize={11}
                fill="currentColor"
                className="text-[#72698c]"
              >
                {tick}%
              </text>
            </g>
          ))}

          {selectedIndex >= 0 ? (
            <rect
              x={xOf(selectedIndex) - slot / 2}
              y={PAD.top - 8}
              width={slot}
              height={plotHeight + 8}
              rx={8}
              fill="currentColor"
              className="text-[#f2edfb]"
            />
          ) : null}

          {segments.map((points) =>
            points.length > 1 ? (
              <polyline
                key={`${points[0].x}-${points[0].y}`}
                points={points.map((point) => `${point.x},${point.y}`).join(" ")}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.25}
                strokeLinejoin="round"
                strokeLinecap="round"
                className="text-[#7463a7]"
              />
            ) : null,
          )}

          {/* 보조 series (재시험) — 정규 선과 구분되게 점선 + 민트색, 점은 ◆ */}
          {secondarySegments.map((points) =>
            points.length > 1 ? (
              <polyline
                key={`s-${points[0].x}-${points[0].y}`}
                points={points.map((point) => `${point.x},${point.y}`).join(" ")}
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeDasharray="5 4"
                strokeLinejoin="round"
                strokeLinecap="round"
                className="text-[#7fcfbf]"
              />
            ) : null,
          )}

          {data.map((item, index) => {
            const x = xOf(index);
            const selected = index === selectedIndex;
            const secondary = secondaryJoin && item.secondary !== null && item.secondary !== undefined ? item.secondary : null;
            // 정규 점과 거의 같은 높이면 ◆를 속이 빈 테두리로 — 두 점이 겹쳐도 둘 다 보인다
            const overlapsPrimary = secondary !== null && item.value !== null && Math.abs(yOf(secondary) - yOf(item.value)) < 7;
            // % 숫자: 높은 점은 위, 낮은 점은 아래 — 두 숫자가 겹치지 않게 (아래 공간이 없으면 위로)
            const gap = overlapsPrimary ? 14 : 10;
            const below = (y: number) => (y + gap + 8 <= PAD.top + plotHeight + 4 ? y + gap + 8 : null);
            const retestHigher = secondary !== null && item.value !== null && secondary > item.value;
            const primaryLabelY =
              item.value === null ? 0 : retestHigher ? (below(yOf(item.value)) ?? yOf(item.value) - gap) : yOf(item.value) - gap;
            const secondaryLabelY =
              secondary === null
                ? 0
                : retestHigher || item.value === null
                  ? yOf(secondary) - gap
                  : (below(yOf(secondary)) ?? yOf(secondary) - gap * 2);
            return (
              <g key={item.key}>
                {item.value !== null ? (
                  <>
                    {/* 카드 배경색 테두리 — 선 위에서 점이 또렷하게 (다크 모드에서도 배경색으로 변환) */}
                    <circle cx={x} cy={yOf(item.value)} r={selected ? 7.5 : 5.5} fill="currentColor" className="text-[#fbfaff]" />
                    <circle
                      cx={x}
                      cy={yOf(item.value)}
                      r={selected ? 5.5 : 3.75}
                      fill="currentColor"
                      className={selected ? "text-[#5d4ba5]" : "text-[#725fba]"}
                    />
                    {showValues || selected ? (
                      <text
                        x={x}
                        y={primaryLabelY}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={selected ? 700 : 500}
                        fill="currentColor"
                        className={selected ? "text-[#54479c]" : "text-[#6d5fae]"}
                      >
                        {Math.round(item.value * 10) / 10}%
                      </text>
                    ) : null}
                  </>
                ) : null}
                {secondary !== null ? (
                  <>
                    {overlapsPrimary ? (
                      <polygon
                        points={diamond(x, yOf(secondary), selected ? 9.5 : 8)}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinejoin="round"
                        className={selected ? "text-[#1a7b6a]" : "text-[#017c6b]"}
                      />
                    ) : (
                      <>
                        <polygon points={diamond(x, yOf(secondary), selected ? 8 : 6.5)} fill="currentColor" className="text-[#fbfaff]" />
                        <polygon
                          points={diamond(x, yOf(secondary), selected ? 6 : 4.5)}
                          fill="currentColor"
                          className={selected ? "text-[#1a7b6a]" : "text-[#017c6b]"}
                        />
                      </>
                    )}
                    {selected ? (
                      <text
                        x={x}
                        y={secondaryLabelY}
                        textAnchor="middle"
                        fontSize={11}
                        fontWeight={700}
                        fill="currentColor"
                        className="text-[#1a7b6a]"
                      >
                        {Math.round(secondary * 10) / 10}%
                      </text>
                    ) : null}
                  </>
                ) : null}
                {showLabel(index) ? (
                  <text
                    x={x}
                    y={HEIGHT - 10}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={selected ? 700 : 400}
                    fill="currentColor"
                    className={cn(
                      selected ? "text-[#54479c]" : item.muted ? "text-[#cdc5df]" : "text-[#72688f]",
                    )}
                  >
                    {item.label}
                  </text>
                ) : null}
              </g>
            );
          })}

          {/* 입력 칸 — 그래프 영역 전체가 터치/클릭 대상 (가장 가까운 칸 선택) */}
          <rect
            x={PAD.left}
            y={0}
            width={plotWidth}
            height={HEIGHT}
            fill="transparent"
            className="cursor-pointer"
            onClick={selectAt}
          />
        </svg>
      ) : null}
    </div>
  );
}
