"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

// 뒤로가기/앞으로가기로 돌아온 페이지의 스크롤 위치를 되살린다.
//
// 이 앱은 window가 아니라 각 페이지의 <main class="h-screen overflow-y-auto">가 스크롤
// 컨테이너라서, 브라우저·Next.js 기본 스크롤 복원(window 기준)이 동작하지 않는다.
// 페이지를 옮길 때마다 <main>이 새로 만들어져 항상 맨 위(0)에서 시작했다.
//
// - 기억: 페이지 본문(<main>)이 스크롤될 때 주소(pathname + search)별 위치를 sessionStorage에 둔다
// - 복원: 같은 탭에서 뒤로/앞으로 이동(popstate)했을 때만. 메뉴·링크로 새로 들어가거나
//   새로고침하면 지금처럼 맨 위에서 시작한다. 외부 사이트에 다녀와 뒤로가기로 문서가
//   다시 열린 경우(navigation type back_forward)도 "새로고침이 아닌 이동"으로 보고 복원한다.
// - 수정 후 뒤로가기처럼 데이터를 다시 받아와 내용이 늦게 그려지거나, loading 화면이 먼저
//   나왔다가 실제 페이지로 바뀌는 경우가 있어 RESTORE_WINDOW_MS 동안 높이가 생기는 대로
//   다시 맞춘다. 그 사이 사용자가 직접 스크롤·터치하면 즉시 멈춘다.
// 루트 layout에 1회만 mount한다 (페이지마다 다시 만들어지는 AppShell이 아니라 — 이동
// 직전에 받은 popstate를 다음 페이지까지 들고 가야 한다).

const STORAGE_KEY = "dabin-scroll-positions";
const MAX_ENTRIES = 50; // 오래된 주소부터 버린다
const PERSIST_DELAY_MS = 250;
const RESTORE_WINDOW_MS = 3000;
const CONTAINER_SELECTOR = ".app-main > main";

type Positions = Map<string, number>;

function currentKey() {
  return window.location.pathname + window.location.search;
}

function findContainer() {
  return document.querySelector<HTMLElement>(CONTAINER_SELECTOR);
}

function loadPositions(): Positions {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      return new Map(
        parsed.filter(
          (entry): entry is [string, number] =>
            Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "number",
        ),
      );
    }
  } catch {
    // 깨진 값·storage 접근 불가 → 빈 기록으로 시작
  }
  return new Map();
}

// 기록은 처음 필요할 때 한 번만 sessionStorage에서 읽는다 (SSR 중에는 읽지 않는다)
function positionsOf(ref: RefObject<Positions | null>) {
  ref.current ??= loadPositions();
  return ref.current;
}

function isBackForwardDocumentLoad() {
  const nav = performance.getEntriesByType?.("navigation")?.[0] as
    | PerformanceNavigationTiming
    | undefined;
  return nav?.type === "back_forward";
}

const STOP_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

// target 위치로 되돌리기를 시작하고, 멈추는 함수를 돌려준다.
// 데이터가 늦게 와 내용이 짧거나 loading 화면 → 실제 페이지로 <main>이 바뀌어도
// RESTORE_WINDOW_MS 동안 프레임마다 다시 맞춘다. 사용자가 직접 움직이면 즉시 멈춘다.
function startRestore(target: number, onDone: (stop: () => void) => void) {
  const startedAt = performance.now();
  const settled = new WeakSet<HTMLElement>();
  let raf = 0;

  const stop = () => {
    cancelAnimationFrame(raf);
    for (const type of STOP_EVENTS) {
      window.removeEventListener(type, stop, true);
    }
    onDone(stop);
  };

  const tick = () => {
    if (performance.now() - startedAt > RESTORE_WINDOW_MS) {
      stop();
      return;
    }
    const el = findContainer();
    if (el && !settled.has(el)) {
      el.scrollTop = target; // 아직 내용이 짧으면 브라우저가 끝까지만 내린다 → 다음 프레임에 다시
      if (Math.abs(el.scrollTop - target) <= 1) {
        settled.add(el);
      }
    }
    raf = requestAnimationFrame(tick);
  };

  for (const type of STOP_EVENTS) {
    window.addEventListener(type, stop, { capture: true, passive: true });
  }
  tick(); // 첫 시도는 바로 — 맨 위가 한 번 보였다가 내려가는 깜빡임을 줄인다
  return stop;
}

export function ScrollRestorer() {
  const pathname = usePathname();
  const search = useSearchParams().toString();

  const positionsRef = useRef<Positions | null>(null);
  // 지금 화면에 그려진 페이지의 주소. popstate 직후~새 페이지 commit 전에는 null —
  // 그 사이 아직 보이는 이전 페이지의 스크롤을 새 주소로 잘못 저장하지 않게 한다.
  const keyRef = useRef<string | null>(null);
  const traversalPendingRef = useRef(false);
  const firstRouteRef = useRef(true);
  const lastCommitAtRef = useRef(0);
  const stopRestoreRef = useRef<(() => void) | null>(null);

  // 진행 중인 복원을 멈추고 key의 저장 위치로 새 복원을 시작한다
  const restoreRef = useRef((key: string) => {
    stopRestoreRef.current?.();
    const target = positionsOf(positionsRef).get(key);
    if (!target || target <= 0) {
      return;
    }
    stopRestoreRef.current = startRestore(target, (stop) => {
      if (stopRestoreRef.current === stop) {
        stopRestoreRef.current = null;
      }
    });
  });

  // 저장(스크롤 추적)과 popstate 감지 — 1회만 붙인다
  useEffect(() => {
    let persistTimer = 0;
    let scrollRaf = 0;
    let lastScrolled: HTMLElement | null = null;

    const persist = () => {
      window.clearTimeout(persistTimer);
      persistTimer = 0;
      try {
        sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...positionsOf(positionsRef)]));
      } catch {
        // storage 가득 참/접근 불가 → 이번 탭 메모리 기록만 쓴다
      }
    };

    const record = () => {
      scrollRaf = 0;
      const key = keyRef.current;
      const el = lastScrolled;
      // 이동으로 이미 사라진 <main>이면 저장하지 않는다
      if (!key || !el?.isConnected) {
        return;
      }
      const positions = positionsOf(positionsRef);
      positions.delete(key); // 최근 것이 뒤로 가게 다시 넣는다
      positions.set(key, Math.round(el.scrollTop));
      while (positions.size > MAX_ENTRIES) {
        const oldest = positions.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        positions.delete(oldest);
      }
      if (!persistTimer) {
        persistTimer = window.setTimeout(persist, PERSIST_DELAY_MS);
      }
    };

    // scroll은 bubble하지 않아 capture로 받는다. 프레임당 1회만 기록.
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.matches(CONTAINER_SELECTOR)) {
        return;
      }
      lastScrolled = target;
      if (!scrollRaf) {
        scrollRaf = requestAnimationFrame(record);
      }
    };

    const onPopState = (event: PopStateEvent) => {
      // Next.js가 처리하는 history 항목만 (state 없는 #hash 이동 등은 Next도 무시한다)
      if (!(event.state as { __NA?: boolean } | null)?.__NA) {
        return;
      }
      const key = currentKey();
      if (keyRef.current === key) {
        // 이미 이 주소가 그려져 있다. 캐시에 있는 페이지면 React가 Next의 popstate 처리
        // 안에서 바로(동기) 그려서, 이 listener보다 commit이 먼저 끝났을 수 있다 → 지금 복원.
        // 방금 commit이 없었다면 같은 주소의 다른 항목(#hash 등)이라 아무것도 하지 않는다.
        if (performance.now() - lastCommitAtRef.current < 100) {
          restoreRef.current(key);
        }
        return;
      }
      // 아직 이전 화면이다 — 새 페이지가 commit될 때 layout effect가 복원한다
      traversalPendingRef.current = true;
      keyRef.current = null;
    };

    // 외부 사이트로 나가는 문서 이동 전에 마지막 위치를 남긴다
    const onPageHide = () => {
      if (persistTimer) {
        persist();
      }
    };

    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    // capture: 같은 window의 Next listener(bubble)보다 먼저 불리게 (지원 브라우저에서).
    // 순서가 바뀌어도 위의 "이미 그려짐" 분기가 받는다.
    window.addEventListener("popstate", onPopState, true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("popstate", onPopState, true);
      window.removeEventListener("pagehide", onPageHide);
      cancelAnimationFrame(scrollRaf);
      if (persistTimer) {
        persist();
      }
    };
  }, []);

  // 새 페이지가 commit된 직후(페인트 전) — 주소 갱신 + 필요하면 복원 시작
  useLayoutEffect(() => {
    // Next는 URL을 insertion effect에서 바꾸므로 여기서는 이미 새 주소다
    const key = currentKey();
    keyRef.current = key;
    lastCommitAtRef.current = performance.now();

    const isFirstRoute = firstRouteRef.current;
    firstRouteRef.current = false;
    const shouldRestore = traversalPendingRef.current || (isFirstRoute && isBackForwardDocumentLoad());
    traversalPendingRef.current = false;

    if (shouldRestore) {
      restoreRef.current(key);
    } else {
      stopRestoreRef.current?.();
    }
  }, [pathname, search]);

  // 언마운트 시 진행 중인 복원 정리
  useEffect(() => () => stopRestoreRef.current?.(), []);

  return null;
}
