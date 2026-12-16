"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpenText,
  Building2,
  Eye,
  ListTodo,
  Settings,
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FolderKanban,
  Heart,
  Home,
  Menu,
  NotebookPen,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  School,
  Sparkles,
  Sprout,
  Users,
  X,
} from "lucide-react";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

import { ExamPeriodMark } from "@/components/exam-period-mark";
import { LiveViewerBanner } from "@/components/live-viewer-banner";
import { PageShareButton } from "@/components/page-share-button";
import { groupIconOf } from "@/lib/group-icons";
import { cn } from "@/lib/utils";

function BetaBadge() {
  return (
    <span className="rounded-full bg-[#eef0f4] px-1.5 py-0.5 text-xs font-medium text-[#4f5560]">
      Beta
    </span>
  );
}

// ── 데스크톱/iPad 가로용 사이드바 접기 preference ──────────────────────
// localStorage + useSyncExternalStore: 서버 스냅샷은 항상 "펼침"이라 hydration mismatch가
// 없고, hydration 직후 저장값으로 안전하게 전환된다. navigation이 아니므로 router 미사용,
// 접힘/펼침은 Sidebar 내부 상태만 바뀌어 main content(플래너 등)는 remount되지 않는다.
const SIDEBAR_COLLAPSE_KEY = "dabin-sidebar-collapsed";
let collapseListeners: (() => void)[] = [];

function subscribeCollapse(listener: () => void) {
  collapseListeners.push(listener);
  return () => {
    collapseListeners = collapseListeners.filter((l) => l !== listener);
  };
}

function getCollapsedSnapshot() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}

function getCollapsedServerSnapshot() {
  return false;
}

function setCollapsedPref(next: boolean) {
  try {
    if (next) {
      localStorage.setItem(SIDEBAR_COLLAPSE_KEY, "1");
    } else {
      localStorage.removeItem(SIDEBAR_COLLAPSE_KEY);
    }
  } catch {
    // storage를 못 쓰는 환경이면 세션 한정 동작도 없이 그대로 둔다
  }
  for (const listener of collapseListeners) {
    listener();
  }
}

// ── 페이지를 옮겨도 사이드바 상태 유지 ─────────────────────────────────
// 사이드바는 layout이 아니라 페이지마다 AppShell 안에서 그려진다. 그래서 페이지를 옮기면
// 새로 mount되어 메뉴 스크롤은 맨 위로, 수업 그룹 트리는 초기값으로 돌아갔다.
// 둘 다 탭 단위(sessionStorage — 새로고침에도 유지, 탭을 닫으면 사라짐)로 기억해 두고 되돌린다.
// storage를 못 쓰는 환경이면 메모리 값으로 페이지 이동 사이만 유지한다.
const NAV_SCROLL_KEY = "dabin-sidebar-scroll-nav";
const GROUPS_SCROLL_KEY = "dabin-sidebar-scroll-groups";
const GROUPS_OPEN_KEY = "dabin-sidebar-groups-open";
const memorySession = new Map<string, string>();

function readSession(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return memorySession.get(key) ?? null;
  }
}

function writeSession(key: string, value: string) {
  memorySession.set(key, value);
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // 메모리 값만으로 동작
  }
}

// 스크롤할 때마다 위치를 저장하고, 새로 그려진 사이드바가 화면에 나오기 직전(layout effect)에
// 되돌린다 — 맨 위로 튀었다가 내려오는 순간이 보이지 않는다.
// restoreWhen이 바뀌면(사이드바 펼치기·그룹 트리 열기) 다시 되돌린다: 접혀 있던(display:none)
// 동안 브라우저가 스크롤 위치를 버리고, 트리가 열리고 닫히면 내용 높이가 달라지기 때문이다.
function useRememberedScroll(
  ref: RefObject<HTMLElement | null>,
  key: string,
  restoreWhen: string,
) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const saved = Number(readSession(key)) || 0;
    if (element.scrollTop !== saved) {
      element.scrollTop = saved;
    }
  }, [ref, key, restoreWhen]);

  // 스크롤 이벤트 handler — 그 요소에 onScroll로 붙인다
  return useCallback(() => {
    const element = ref.current;
    if (element) {
      writeSession(key, String(Math.round(element.scrollTop)));
    }
  }, [ref, key]);
}

// 수업 그룹 트리 열림 상태: 저장값 "1" 열림, "0" 닫힘, 없음 = 아직 고른 적 없음(수업 그룹 화면에서만 펼침).
// 서버 스냅샷은 "수업 그룹 화면이면 펼침"이라 hydration이 안전하고, 직후 저장값으로 바뀐다.
let groupsOpenListeners: (() => void)[] = [];

function subscribeGroupsOpen(listener: () => void) {
  groupsOpenListeners.push(listener);
  return () => {
    groupsOpenListeners = groupsOpenListeners.filter((l) => l !== listener);
  };
}

function setGroupsOpenPref(open: boolean) {
  writeSession(GROUPS_OPEN_KEY, open ? "1" : "0");
  for (const listener of groupsOpenListeners) {
    listener();
  }
}

// 직전에 그려진 사이드바가 수업 그룹 화면이었는지 — 사이드바가 페이지마다 새로 mount되어 state로는
// 알 수 없다. null = 이번 페이지 로드에서 아직 그린 적 없음. layout effect에서만 쓴다.
let lastInGroupsSection: boolean | null = null;

// 트리를 펼칠지: 다른 화면에서 수업 그룹 화면으로 막 들어왔으면(새로고침 포함) 펼침, 아니면 마지막으로
// 고른 상태, 고른 적 없으면 수업 그룹 화면에서만 펼침.
// "막 들어옴"을 render 때 바로 판단한다 — 새로 mount된 컴포넌트는 store 구독이 화면에 그린 뒤에야
// 붙어서, effect에서 저장값을 바꾸면 접힌 트리가 한 프레임 보인다.
function readGroupsOpen(inGroupsSection: boolean) {
  if (inGroupsSection && lastInGroupsSection !== true) {
    return true;
  }
  const pref = readSession(GROUPS_OPEN_KEY);
  return pref === null ? inGroupsSection : pref === "1";
}

// ── Navigation 단일 config ─────────────────────────────────────────────
// 데스크톱 사이드바와 모바일 drawer가 같은 aside를 쓰므로 이 정의 하나가 유일한 소스다.
// route는 기존 그대로 — 표시 이름/순서/섹션만 재정리 (시험 대비=/exams, 보충 수업=/makeups,
// 교육 철학=/pretty-words 기존 route 유지). "이쁜 말♥" 별도 메뉴는 두지 않는다(route는 보존).
type NavItem = {
  label: string;
  href: string;
  icon: typeof Home;
  // 수업 그룹만 그룹 트리(펼침) 특수 렌더
  groupTree?: boolean;
  // 보충 수업의 대기 건수 badge
  makeupBadge?: boolean;
};

const topItem: NavItem = { label: "오늘", href: "/dashboard", icon: Home };

const navSections: { label: string; items: NavItem[] }[] = [
  {
    label: "수업 관리",
    items: [
      { label: "수업 일지", href: "/daily-logs", icon: NotebookPen },
      { label: "오늘 할 일", href: "/todos", icon: ListTodo },
      { label: "수업 그룹", href: "/groups", icon: FolderKanban, groupTree: true },
      { label: "시험 대비", href: "/exams", icon: School },
      { label: "재시험 관리", href: "/retests", icon: RotateCcw },
      { label: "보충 수업", href: "/makeups", icon: CalendarCheck, makeupBadge: true },
    ],
  },
  {
    label: "학생 관리",
    items: [
      { label: "학생", href: "/students", icon: Users },
      { label: "출결 현황", href: "/attendance", icon: ClipboardCheck },
      { label: "성장노트", href: "/growth-notes", icon: Sprout },
    ],
  },
  {
    label: "강사 기록",
    items: [
      { label: "교육 철학", href: "/pretty-words", icon: Heart },
      { label: "수업 회고", href: "/reflections", icon: Sparkles },
      { label: "학원 정보", href: "/academy", icon: Building2 },
      { label: "수업 방식", href: "/teaching-methods", icon: BookOpenText },
    ],
  },
];

const bottomItem: NavItem = { label: "설정", href: "/settings", icon: Settings };

export type SidebarGroup = {
  id: string;
  name: string;
  icon: string | null;
  // 시험 기간 ON이면 이름 옆 "(시험)" 표시 — display만 (DB 이름 무변경).
  // 기준은 class_groups.is_exam_period 하나 (시험 일정/플래너 존재 여부와 무관)
  isExamPeriod?: boolean;
};

function NavLink({
  label,
  href,
  icon: Icon,
  isActive,
  badgeCount,
}: {
  label: string;
  href: string;
  icon: typeof Home;
  isActive: boolean;
  badgeCount?: number;
}) {
  return (
    <Link
      href={href}
      // 사이드바는 모든 페이지에 상주해서 화면 안에 링크가 항상 들어와 있다.
      // 기본 prefetch면 페이지를 열 때마다 메뉴 수만큼 RSC 요청이 나가고, 그 요청 하나하나가
      // 서버에서 해당 라우트의 layout(사이드바 쿼리 포함)을 다시 렌더한다 — 첫 로딩이 그만큼 늦어진다.
      // 라우트 TTFB가 150ms 안팎이라 클릭 후 바로 이동해도 충분히 빠르다.
      prefetch={false}
      className={cn(
        // tap-press-subtle: 터치 눌림 피드백 (넓은 메뉴 항목용 약한 버전 — globals.css)
        "tap-press-subtle flex items-center gap-3 rounded-xl px-3 py-2.5 text-base font-medium transition-all",
        isActive
          ? "bg-[#f0f0f3] text-[#232327] shadow-sm ring-1 ring-[#e2e2e8]"
          : "text-[#3c3c45] hover:bg-[#f4f4f6] hover:text-[#232327]",
      )}
    >
      <span
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-lg",
          isActive ? "bg-white text-[#33333b]" : "bg-[#f2f2f4] text-[#5c5c66]",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      {label}
      {badgeCount && badgeCount > 0 ? (
        <span
          aria-label={`일정을 잡아야 할 보충 ${badgeCount}건`}
          className="ml-auto rounded-full bg-[#fdeee3] px-2 py-0.5 text-xs font-semibold tabular-nums text-[#a2643c]"
        >
          {badgeCount}
        </span>
      ) : null}
    </Link>
  );
}

// 앱 둘러보기 링크(보기 전용)로 들어온 사람 — 잠근 메뉴는 숨기고, 설정·공유는 보이지 않는다.
export type SidebarViewer = {
  ownerName: string;
  lockedMenus: string[];
};

export function Sidebar({
  groups,
  pendingMakeupCount = 0,
  viewer = null,
}: {
  groups: SidebarGroup[];
  pendingMakeupCount?: number;
  viewer?: SidebarViewer | null;
}) {
  const pathname = usePathname();
  // 보기 모드에서는 잠근 메뉴를 숨긴다 (메뉴 키 = href에서 "/"를 뺀 값, lib/share/live-menus.ts와 같다)
  const isMenuVisible = (href: string) => !viewer || !viewer.lockedMenus.includes(href.replace(/^\//, ""));
  const visibleSections = navSections
    .map((section) => ({ ...section, items: section.items.filter((item) => isMenuVisible(item.href)) }))
    .filter((section) => section.items.length > 0);
  const inGroupsSection = pathname === "/groups" || pathname.startsWith("/groups/");
  // 페이지를 옮겨도 사용자가 마지막으로 고른 열림/닫힘을 따른다 (readGroupsOpen 참고)
  const groupsOpen = useSyncExternalStore(
    subscribeGroupsOpen,
    () => readGroupsOpen(inGroupsSection),
    () => inGroupsSection,
  );
  const [mobileOpen, setMobileOpen] = useState(false);
  // lg 이상에서만 의미 있는 접기 상태 (모바일 drawer는 기존 그대로)
  const collapsed = useSyncExternalStore(
    subscribeCollapse,
    getCollapsedSnapshot,
    getCollapsedServerSnapshot,
  );

  // 다른 화면에서 수업 그룹 화면으로 들어오면(예: 대시보드 빠른 실행) 펼친 트리를 그대로 기억해 둔다 —
  // 그 뒤 그룹 화면끼리 옮겨 다닐 때는 사용자가 고른 상태를 따른다.
  useLayoutEffect(() => {
    const wasInGroupsSection = lastInGroupsSection;
    lastInGroupsSection = inGroupsSection;
    if (inGroupsSection && wasInGroupsSection !== true) {
      setGroupsOpenPref(true);
    }
  }, [inGroupsSection]);

  // 메뉴 목록과 (그룹이 많을 때 따로 스크롤되는) 수업 그룹 목록의 스크롤 위치 기억
  const navRef = useRef<HTMLElement>(null);
  const groupsListRef = useRef<HTMLUListElement>(null);
  const onNavScroll = useRememberedScroll(navRef, NAV_SCROLL_KEY, `${collapsed}:${groupsOpen}`);
  const onGroupsListScroll = useRememberedScroll(
    groupsListRef,
    GROUPS_SCROLL_KEY,
    `${collapsed}:${groupsOpen}`,
  );

  // 모바일 드로어는 페이지를 이동하면 자동으로 닫는다 (render 중 상태 조정 패턴).
  const [prevPathname, setPrevPathname] = useState(pathname);
  if (pathname !== prevPathname) {
    setPrevPathname(pathname);
    if (mobileOpen) {
      setMobileOpen(false);
    }
  }

  // nested route에서도 상위 메뉴가 active (/exams/abc → 시험 대비, /students/1 → 학생)
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");

  // 수업 그룹 항목의 특수 렌더 (그룹 트리 펼침 — 기존 동작 그대로)
  const renderGroupTreeItem = (item: NavItem) => (
    <li key={item.href}>
      <div
        className={cn(
          // 내부 Link/토글을 누르면 :active가 조상까지 올라와 pill 전체가 눌린다
          "tap-press-subtle flex items-center gap-1 rounded-xl transition-all",
          inGroupsSection
            ? "bg-[#f0f0f3] shadow-sm ring-1 ring-[#e2e2e8]"
            : "hover:bg-[#f4f4f6]",
        )}
      >
        <Link
          href={item.href}
          prefetch={false}
          className={cn(
            "flex flex-1 items-center gap-3 rounded-xl px-3 py-2.5 text-base font-medium",
            inGroupsSection ? "text-[#232327]" : "text-[#3c3c45]",
          )}
        >
          <span
            className={cn(
              "flex h-8 w-8 items-center justify-center rounded-lg",
              inGroupsSection ? "bg-white text-[#33333b]" : "bg-[#f2f2f4] text-[#5c5c66]",
            )}
          >
            <FolderKanban className="h-4 w-4" />
          </span>
          {item.label}
        </Link>
        {groups.length > 0 ? (
          <button
            type="button"
            onClick={() => setGroupsOpenPref(!groupsOpen)}
            aria-label={groupsOpen ? "수업 그룹 목록 접기" : "수업 그룹 목록 펼치기"}
            aria-expanded={groupsOpen}
            className="mr-2 flex h-7 w-7 items-center justify-center rounded-lg text-[#7a7a84] transition hover:bg-white hover:text-[#4c4c55]"
          >
            {groupsOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        ) : null}
      </div>

      {groupsOpen && groups.length > 0 ? (
        <ul
          ref={groupsListRef}
          onScroll={onGroupsListScroll}
          className="ml-6 mt-1 max-h-48 space-y-0.5 overflow-y-auto border-l border-[#e6e6ea] pl-3"
        >
          {groups.map((group) => {
            const groupActive = pathname.startsWith(`/groups/${group.id}`);

            return (
              <li key={group.id}>
                <Link
                  href={`/groups/${group.id}`}
                  prefetch={false}
                  aria-current={groupActive ? "page" : undefined}
                  className={cn(
                    "tap-press-subtle flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-normal transition-all",
                    groupActive
                      ? "bg-[#f0f0f3] font-semibold text-[#232327] ring-1 ring-[#e2e2e8]"
                      : "text-[#4c4c55] hover:bg-[#f4f4f6] hover:text-[#232327]",
                  )}
                >
                  <span aria-hidden className="shrink-0 text-sm leading-none">
                    {groupIconOf(group.icon)}
                  </span>
                  <span className="min-w-0 truncate">{group.name}</span>
                  {/* 대시보드 수업 카드와 같은 공용 표시 (조건/스타일 한 벌) */}
                  <ExamPeriodMark show={group.isExamPeriod} />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );

  return (
    <>
      <div className="fixed inset-x-0 top-0 z-40 flex h-14 items-center gap-3 border-b border-[#e6e6ea] bg-white/95 px-4 backdrop-blur-sm lg:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="메뉴 열기"
          className="flex h-10 w-10 items-center justify-center rounded-xl text-[#4c4c55] transition hover:bg-[#f4f4f6]"
        >
          <Menu className="h-5 w-5" aria-hidden />
        </button>
        <span className="card-title whitespace-nowrap text-[#232327]">강사 일지</span>
        <BetaBadge />
        {viewer ? (
          <>
            {/* 전체 페이지 이동이어야 한다 — 보기 모드에서 받아 둔 화면 캐시를 버리고 cookie를 지운다 */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/v/exit"
              className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-[#eef3ff] px-2.5 py-1 text-xs font-semibold text-[#3d5a99]"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden />
              보기 전용 · 나가기
            </a>
          </>
        ) : (
          <PageShareButton variant="topbar" />
        )}
      </div>

      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 bg-[#2b2323]/30 lg:hidden"
          aria-hidden
          onClick={() => setMobileOpen(false)}
        />
      ) : null}

      {/* 접힌 상태에서도 항상 다시 열 수 있는 고정 버튼 (lg+ 전용 — 모바일은 햄버거 유지) */}
      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsedPref(false)}
          aria-label="사이드바 펼치기"
          className="fixed left-3 top-3 z-30 hidden h-11 w-11 items-center justify-center rounded-xl border border-[#e6e6ea] bg-white/95 text-[#4c4c55] shadow-sm backdrop-blur-sm transition hover:bg-[#f4f4f6] lg:flex"
        >
          <PanelLeftOpen className="h-5 w-5" aria-hidden />
        </button>
      ) : null}
      {/* 접힌 상태에서도 공유는 바로 — 펼치기 버튼 아래 (lg+ 전용) */}
      {collapsed && !viewer ? <PageShareButton variant="floating" /> : null}

      <aside
        className={cn(
          "flex h-screen w-full max-w-[260px] flex-col border-r border-[#e6e6ea] bg-white/95 backdrop-blur-sm",
          "max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-50 max-lg:w-[260px] max-lg:bg-white max-lg:transition-transform max-lg:duration-200",
          mobileOpen ? "max-lg:translate-x-0 max-lg:shadow-2xl" : "max-lg:-translate-x-full",
          // 데스크톱/iPad 가로 접기: 완전 숨김으로 Calendar 등 main content가 전폭 사용
          collapsed && "lg:hidden",
        )}
      >
      <div className="flex items-center gap-3 border-b border-[#e6e6ea] px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#2b2b31] text-white shadow-sm">
          <NotebookPen className="h-5 w-5" />
        </div>
        <div className="flex-1">
          <div className="flex items-center gap-1.5">
            <div className="card-title whitespace-nowrap text-[#232327]">
              강사 일지
            </div>
            <BetaBadge />
          </div>
          <div className="caption-text text-[#8a8a93]">오늘도 차근차근</div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="메뉴 닫기"
          className="flex h-8 w-8 items-center justify-center rounded-lg text-[#7a7a84] transition hover:bg-[#f4f4f6] lg:hidden"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
        {/* 뒤로가기(←)와 혼동되지 않게 panel 아이콘 사용 — 접으면 main이 전폭 사용 */}
        <button
          type="button"
          onClick={() => setCollapsedPref(true)}
          aria-label="사이드바 접기"
          className="hidden h-10 w-10 items-center justify-center rounded-xl text-[#7a7a84] transition hover:bg-[#f4f4f6] hover:text-[#4c4c55] lg:flex"
        >
          <PanelLeftClose className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {viewer ? <LiveViewerBanner ownerName={viewer.ownerName} /> : <PageShareButton variant="sidebar" />}

      {/* 섹션 사이는 divide-y의 아주 연한 구분선 — 오늘(최상단)과 설정(최하단)은 heading 없는 독립 항목 */}
      <nav
        ref={navRef}
        onScroll={onNavScroll}
        className="flex-1 divide-y divide-[#ececf0] overflow-y-auto px-3"
      >
        {isMenuVisible(topItem.href) ? (
          <ul className="space-y-1 py-3.5">
            <li>
              <NavLink {...topItem} isActive={isActive(topItem.href)} />
            </li>
          </ul>
        ) : null}

        {visibleSections.map((section) => (
          <div key={section.label} className="py-3.5">
            <div className="caption-text mb-2 px-2 font-semibold uppercase tracking-[0.06em] text-[#9a9aa3]">
              {section.label}
            </div>
            <ul className="space-y-1">
              {section.items.map((item) =>
                item.groupTree ? (
                  renderGroupTreeItem(item)
                ) : (
                  <li key={item.href}>
                    <NavLink
                      label={item.label}
                      href={item.href}
                      icon={item.icon}
                      isActive={isActive(item.href)}
                      badgeCount={item.makeupBadge ? pendingMakeupCount : undefined}
                    />
                  </li>
                ),
              )}
            </ul>
          </div>
        ))}

        {viewer ? null : (
          <ul className="space-y-1 py-3.5">
            <li>
              <NavLink {...bottomItem} isActive={isActive(bottomItem.href)} />
            </li>
          </ul>
        )}
      </nav>

      </aside>
    </>
  );
}
