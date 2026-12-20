"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import type { DailyLogSectionId } from "@/lib/daily-log-completeness";
import { cn } from "@/lib/utils";

// Daily Log 빠른 이동 — 섹션 줄 + 학생 이름 줄. 같은 페이지 내부 scroll만 수행한다
// (router 이동/URL hash 없음, DB 조회/저장 없음, 폼 state 무접촉).
// active 추적: IntersectionObserver는 "밴드 겹침" 경계에서만 발화해 학생 평가처럼
// 키 큰 섹션이 일찍 겹친 뒤로는 콜백이 오지 않아 상단선 추적에 맞지 않았다 —
// 대신 passive scroll listener + rAF throttle(프레임당 섹션 4개 + 학생 카드 rect만 측정)을 쓴다.
// active state는 이 컴포넌트 안에만 있어 스크롤로 폼이 재렌더되지 않는다.

// 이동 목표가 멈출 위치(= sticky nav 아래) — nav가 자기 실제 높이를 재서 페이지 <main>에 이 변수로 써 둔다.
// 학생 줄이 붙으면 nav가 두 줄이 되고, 글씨 크기 설정에 따라서도 높이가 바뀌어 고정값으로는 가려진다.
// 섹션/학생 카드 anchor는 DAILY_LOG_ANCHOR_CLASS로 이 값을 scroll-margin-top으로 쓴다
// (nav가 아직 그려지기 전 — 대시보드 hash 이동 등 — 에는 예전 scroll-mt-24와 같은 6rem).
const NAV_OFFSET_VAR = "--daily-log-nav-offset";
export const DAILY_LOG_ANCHOR_CLASS = "scroll-mt-[var(--daily-log-nav-offset,6rem)]";
const FALLBACK_OFFSET_PX = 96;
// sticky nav 아래에 남길 숨 쉴 간격
const NAV_GAP_PX = 16;
// active 판정 기준선 = 이동 목표가 멈추는 위치 + 여유
const ACTIVE_LINE_SLACK_PX = 32;
// 이 시간 동안 scroll이 없으면 이동이 끝난 것으로 본다 (끝까지 못 가는 목표 — 페이지 맨 아래 등 — 대비)
const SCROLL_SETTLE_MS = 160;

export type DailyLogSection = { id: DailyLogSectionId; label: string };

// 학생 이름 줄 항목 — 상태는 폼 state에서 파생 (저장 데이터 아님)
export type DailyLogNavStudent = {
  id: string;
  name: string;
  absent: boolean;
  // 빠른 체크 5항목(집중·참여·질문·배려·노력)이 모두 입력됨
  evaluated: boolean;
};

// 폼의 실제 섹션 anchor id (progress/attendance는 대시보드 빠른 실행 hash와 공유되는 기존 id).
// 대시보드 "수업 마무리"의 [빠진 항목 확인]도 같은 id(DailyLogSectionId)만 hash로 쓴다 — 별도 map 없음.
export const DAILY_LOG_NAV_SECTIONS: DailyLogSection[] = [
  { id: "progress", label: "진도" },
  { id: "homework", label: "숙제" },
  { id: "attendance", label: "학생 평가" },
  { id: "reflection", label: "수업 회고" },
];

// 학생 카드 anchor id (카드 본문 id `student-card-body-…`와 별개)
export function studentCardAnchorId(studentId: string) {
  return `student-card-${studentId}`;
}

// anchor로 부드럽게 이동 — 멈출 위치는 anchor의 scroll-margin-top(DAILY_LOG_ANCHOR_CLASS)이 잡는다.
// reduced-motion 사용자는 즉시 이동.
export function scrollToDailyLogAnchor(id: string) {
  const el = document.getElementById(id);
  if (!el) {
    return false;
  }
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  return true;
}

export function DailyLogSectionNav({
  sections,
  students = [],
}: {
  sections: DailyLogSection[];
  students?: DailyLogNavStudent[];
}) {
  const navRef = useRef<HTMLElement | null>(null);
  const studentRowRef = useRef<HTMLDivElement | null>(null);
  const [available, setAvailable] = useState<DailyLogSection[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [activeStudent, setActiveStudent] = useState<string | null>(null);
  // 화면 맨 위에 붙어 있는 중 — 위쪽 모서리를 펴서 뒤 내용이 모서리 틈으로 비치지 않게 한다
  const [stuck, setStuck] = useState(false);
  // 점프 직후 smooth scroll이 지나가는 중간 섹션/학생으로 active가 깜빡이지 않게,
  // 목적지가 기준선에 도달하거나 scroll이 멈출 때까지 scroll 추적을 잠시 보류한다
  const pendingJumpRef = useRef<string | null>(null);
  const pendingStudentRef = useRef<string | null>(null);
  const settleTimerRef = useRef<number | undefined>(undefined);
  const updateRef = useRef<(() => void) | null>(null);
  // 이동 목표가 멈추는 위치(px, main 상단 기준) — nav 높이를 잴 때마다 갱신
  const offsetRef = useRef(FALLBACK_OFFSET_PX);

  const navVisible = available.length > 0;
  // 학생이 1명이면 이동할 곳이 없어 줄을 숨긴다 (1:1 수업에서 세로 공간 절약)
  const showStudents = students.length > 1;
  // 학생 목록(id 순서)이 바뀔 때만 scroll 추적을 다시 붙인다 — 입력할 때마다 바뀌는 상태 표시와 무관
  const studentIdsKey = showStudents ? students.map((student) => student.id).join(",") : "";

  // 보류 해제 예약 — scroll이 SCROLL_SETTLE_MS 동안 없으면 보류를 풀고 다시 계산한다
  const armSettle = () => {
    window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      pendingJumpRef.current = null;
      pendingStudentRef.current = null;
      updateRef.current?.();
    }, SCROLL_SETTLE_MS);
  };

  const jump = (id: string) => {
    if (!scrollToDailyLogAnchor(id)) {
      return;
    }
    // 클릭 목적지는 즉시 active — 도달 전까지 scroll 추적이 중간 섹션으로 덮지 않는다
    pendingJumpRef.current = id;
    setActive(id);
    armSettle();
  };

  const jumpToStudent = (studentId: string) => {
    if (!scrollToDailyLogAnchor(studentCardAnchorId(studentId))) {
      return;
    }
    pendingStudentRef.current = studentId;
    setActiveStudent(studentId);
    // 학생 카드는 학생 평가 섹션 안 — 지나가는 진도/숙제로 섹션 줄이 깜빡이지 않게
    pendingJumpRef.current = "attendance";
    setActive("attendance");
    armSettle();
  };

  // 1단계: 실제로 렌더된 섹션만 nav에 표시 — 없는 섹션으로 scroll을 시도하지 않는다.
  // (setState는 rAF 콜백에서 — effect 본문 동기 setState로 인한 cascading render 방지)
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setAvailable(sections.filter((section) => document.getElementById(section.id)));
    });
    return () => cancelAnimationFrame(raf);
  }, [sections]);

  // nav 실제 높이 → 이동 목표 멈춤 위치 (CSS 변수 + active 기준선).
  // sticky는 스크롤 영역(main)의 위쪽 padding만큼 내려와 붙는다 — 그 틈으로 뒤 내용이 비쳐 보였다.
  // top을 padding만큼 음수로 두어 스크롤 영역 맨 위(상단 바 바로 아래)에 딱 붙인다.
  useEffect(() => {
    const nav = navRef.current;
    if (!navVisible || !nav) {
      return;
    }
    const target = nav.closest("main") ?? document.documentElement;
    const measure = () => {
      const paddingTop = parseFloat(getComputedStyle(target).paddingTop) || 0;
      nav.style.top = `${-paddingTop}px`;
      const offset = Math.round(nav.offsetHeight + NAV_GAP_PX);
      offsetRef.current = offset;
      target.style.setProperty(NAV_OFFSET_VAR, `${offset}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    // 화면 폭이 바뀌면 main padding(반응형)도 바뀔 수 있다
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      target.style.removeProperty(NAV_OFFSET_VAR);
      nav.style.removeProperty("top");
    };
  }, [navVisible]);

  // 2단계: nav가 실제로 렌더된 뒤(available 반영 후)에만 scroll 추적을 부착한다.
  // 첫 렌더에서는 nav가 없어 navRef가 null이라, 이 시점에 붙여야 main을 찾을 수 있다.
  useEffect(() => {
    if (available.length === 0) {
      return;
    }
    const found = available;
    const studentIds = studentIdsKey ? studentIdsKey.split(",") : [];

    // 이 앱의 페이지 스크롤 컨테이너는 window가 아니라 <main class="h-screen overflow-y-auto">
    const rootEl = navRef.current?.closest("main") ?? null;

    const update = () => {
      const rootTop = rootEl ? rootEl.getBoundingClientRect().top : 0;
      const line = offsetRef.current + ACTIVE_LINE_SLACK_PX;
      const navEl = navRef.current;
      if (navEl) {
        const isStuck = navEl.getBoundingClientRect().top - rootTop <= 1;
        setStuck((prev) => (prev === isStuck ? prev : isStuck));
      }
      const topOf = (id: string) => {
        const el = document.getElementById(id);
        return el ? el.getBoundingClientRect().top - rootTop : null;
      };

      // 섹션: 화면 상단 기준선을 지난 섹션 중 가장 아래 것 — DOM 순서와 무관하게
      // rect 기준으로 판정한다 (nav 버튼 순서와 폼 배치 순서가 달라도 안전).
      // 점프 진행 중이면 목적지가 기준선에 도달(또는 지나침)할 때까지 유지
      const pending = pendingJumpRef.current;
      if (pending) {
        const pendingTop = topOf(pending);
        if (pendingTop === null || pendingTop <= line) {
          pendingJumpRef.current = null;
        }
      }
      if (!pendingJumpRef.current) {
        let currentId: string | null = null;
        let currentTop = -Infinity;
        let firstId: string | null = null;
        let firstTop = Infinity;
        for (const section of found) {
          const top = topOf(section.id);
          if (top === null) {
            continue;
          }
          if (top < firstTop) {
            firstTop = top;
            firstId = section.id;
          }
          if (top <= line && top > currentTop) {
            currentTop = top;
            currentId = section.id;
          }
        }
        const next = currentId ?? firstId;
        setActive((prev) => (prev === next ? prev : next));
      }

      if (studentIds.length === 0) {
        return;
      }
      // 학생: 기준선을 지난 카드 중 마지막 것 (카드 사이 간격에서도 앞 카드 유지).
      // 학생 영역 위에 있거나 마지막 카드까지 지나쳤으면 없음.
      const pendingStudent = pendingStudentRef.current;
      if (pendingStudent) {
        const pendingTop = topOf(studentCardAnchorId(pendingStudent));
        if (pendingTop === null || pendingTop <= line) {
          pendingStudentRef.current = null;
        }
      }
      if (!pendingStudentRef.current) {
        let current: string | null = null;
        let currentBottom = 0;
        for (const id of studentIds) {
          const el = document.getElementById(studentCardAnchorId(id));
          if (!el) {
            continue;
          }
          const rect = el.getBoundingClientRect();
          if (rect.top - rootTop <= line) {
            current = id;
            currentBottom = rect.bottom - rootTop;
          }
        }
        if (current === studentIds[studentIds.length - 1] && currentBottom <= line) {
          current = null;
        }
        setActiveStudent((prev) => (prev === current ? prev : current));
      }
    };
    updateRef.current = update;

    // 초기 active 계산도 rAF 콜백에서 (이후 갱신은 scroll 콜백에서만)
    const raf = requestAnimationFrame(update);
    // passive + rAF throttle — 프레임당 최대 1회, 섹션 4개 + 학생 카드 rect 측정뿐 (무거운 layout loop 없음)
    let scrollRaf = 0;
    const onScroll = () => {
      // scroll이 이어지는 동안 보류 해제 예약을 미룬다 (멈추면 SCROLL_SETTLE_MS 뒤 해제)
      if (pendingJumpRef.current || pendingStudentRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = window.setTimeout(() => {
          pendingJumpRef.current = null;
          pendingStudentRef.current = null;
          update();
        }, SCROLL_SETTLE_MS);
      }
      if (scrollRaf) {
        return;
      }
      scrollRaf = requestAnimationFrame(() => {
        scrollRaf = 0;
        update();
      });
    };
    // 사용자가 직접 스크롤을 시작하면 점프 보류를 즉시 푼다
    const onUserScrollStart = () => {
      pendingJumpRef.current = null;
      pendingStudentRef.current = null;
    };
    const scrollTarget: HTMLElement | Window = rootEl ?? window;
    scrollTarget.addEventListener("scroll", onScroll, { passive: true });
    scrollTarget.addEventListener("wheel", onUserScrollStart, { passive: true });
    scrollTarget.addEventListener("touchstart", onUserScrollStart, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      if (scrollRaf) {
        cancelAnimationFrame(scrollRaf);
      }
      window.clearTimeout(settleTimerRef.current);
      scrollTarget.removeEventListener("scroll", onScroll);
      scrollTarget.removeEventListener("wheel", onUserScrollStart);
      scrollTarget.removeEventListener("touchstart", onUserScrollStart);
      updateRef.current = null;
    };
  }, [available, studentIdsKey]);

  // 지금 보고 있는 학생 이름이 학생 줄 밖(가로)으로 밀려 있으면 보이게 옮긴다.
  // 학생 줄만 가로로 움직인다 (페이지 세로 scroll은 건드리지 않음 — 진행 중인 이동을 끊지 않게).
  useEffect(() => {
    const row = studentRowRef.current;
    if (!row || !activeStudent) {
      return;
    }
    const chip = row.querySelector<HTMLElement>(`[data-student-chip="${CSS.escape(activeStudent)}"]`);
    if (!chip) {
      return;
    }
    const rowRect = row.getBoundingClientRect();
    const chipRect = chip.getBoundingClientRect();
    const margin = 24;
    let delta = 0;
    if (chipRect.left < rowRect.left + margin) {
      delta = chipRect.left - rowRect.left - margin;
    } else if (chipRect.right > rowRect.right - margin) {
      delta = chipRect.right - rowRect.right + margin;
    }
    if (delta !== 0) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollBy({ left: delta, behavior: reduce ? "auto" : "smooth" });
    }
  }, [activeStudent]);

  if (!navVisible) {
    return null;
  }

  return (
    <nav
      ref={navRef}
      aria-label="일지 섹션 빠른 이동"
      // 맨 위로/맨 아래로 버튼(ScrollJumpControls)이 이 줄을 덮지 않고 그 아래로 비켜 선다
      data-scroll-jump-avoid="top"
      className={cn(
        // 불투명 배경 — 반투명+blur면 뒤로 지나가는 글자가 비쳐 겹쳐 보였다
        "sticky top-0 z-20 border border-[#efe4dc] bg-[#fffdfb] px-2 py-1.5 shadow-[0_6px_18px_rgba(60,48,90,0.06)]",
        stuck ? "rounded-b-2xl border-t-transparent" : "rounded-2xl",
      )}
    >
      <div className="flex gap-1.5 overflow-x-auto">
        {available.map((section) => (
          <button
            key={section.id}
            type="button"
            aria-current={active === section.id ? "true" : undefined}
            aria-label={`${section.label} 영역으로 이동`}
            onClick={() => jump(section.id)}
            className={cn(
              "min-h-[40px] shrink-0 whitespace-nowrap rounded-xl px-3 text-sm font-medium transition",
              active === section.id
                ? "bg-[#f0ecfb] font-semibold text-[#54479c]"
                : "text-[#4a4a52] hover:bg-[#f4f4f6]",
            )}
          >
            {section.label}
          </button>
        ))}
      </div>

      {/* 학생 이름 줄 — 누르면 그 학생 카드 이름 줄이 nav 바로 아래로 온다 (접힌 카드는 펴지 않음).
          순서는 카드와 같은 가나다순, 많으면 가로로 밀어서 본다. */}
      {showStudents ? (
        <div className="mt-1.5 flex items-center gap-1 border-t border-[#efe4dc] pt-1.5">
          <span className="shrink-0 pl-2 pr-1 text-xs font-semibold text-[#746d68]">학생</span>
          <div
            ref={studentRowRef}
            aria-label="학생 카드로 이동"
            className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
          >
            {students.map((student) => {
              const isActive = activeStudent === student.id;
              const status = student.absent ? "결석" : student.evaluated ? "평가 완료" : "";
              return (
                <button
                  key={student.id}
                  type="button"
                  data-student-chip={student.id}
                  aria-current={isActive ? "true" : undefined}
                  aria-label={`${student.name} 카드로 이동${status ? ` (${status})` : ""}`}
                  onClick={() => jumpToStudent(student.id)}
                  className={cn(
                    "flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-sm font-medium transition",
                    isActive
                      ? "bg-[#f0ecfb] text-[#54479c]"
                      : student.absent
                        ? "text-[#746d68] hover:bg-[#f4f4f6]"
                        : "text-[#4a4a52] hover:bg-[#f4f4f6]",
                  )}
                >
                  {student.name}
                  {student.absent ? (
                    <span className="rounded-md bg-[#fbeceb] px-1 text-xs font-normal text-[#a1574f]">결석</span>
                  ) : student.evaluated ? (
                    <Check className="h-3.5 w-3.5 text-[#37795e]" aria-hidden />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </nav>
  );
}
