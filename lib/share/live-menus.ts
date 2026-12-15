// 앱 둘러보기 링크(실시간 보기 전용) — 왼쪽 메뉴 단위 잠금의 기준표.
// proxy(경로 차단), 사이드바(메뉴 숨김), 공유 다이얼로그/설정(잠금 선택)이 모두 이 표를 쓴다.
// 메뉴 키는 DB check 제약(live_shares_locked_menus_known)과 같아야 한다.

export const LIVE_MENUS = [
  { key: "dashboard", label: "오늘", href: "/dashboard" },
  { key: "daily-logs", label: "수업 일지", href: "/daily-logs" },
  { key: "todos", label: "오늘 할 일", href: "/todos" },
  { key: "groups", label: "수업 그룹", href: "/groups" },
  { key: "exams", label: "시험 대비", href: "/exams" },
  { key: "retests", label: "재시험 관리", href: "/retests" },
  { key: "makeups", label: "보충 수업", href: "/makeups" },
  { key: "students", label: "학생", href: "/students" },
  { key: "attendance", label: "출결 현황", href: "/attendance" },
  { key: "growth-notes", label: "성장노트", href: "/growth-notes" },
  { key: "pretty-words", label: "교육 철학", href: "/pretty-words" },
  { key: "reflections", label: "수업 회고", href: "/reflections" },
  { key: "academy", label: "학원 정보", href: "/academy" },
  { key: "teaching-methods", label: "수업 방식", href: "/teaching-methods" },
] as const;

export type LiveMenuKey = (typeof LIVE_MENUS)[number]["key"];

const MENU_KEYS = new Set<string>(LIVE_MENUS.map((menu) => menu.key));

export function isLiveMenuKey(value: unknown): value is LiveMenuKey {
  return typeof value === "string" && MENU_KEYS.has(value);
}

// 사이드바 항목 href("/students") → 메뉴 키
export function liveMenuKeyOfHref(href: string): LiveMenuKey | null {
  const key = href.replace(/^\//, "");
  return isLiveMenuKey(key) ? key : null;
}

// 메뉴 메인 화면이 아닌데 그 메뉴에 속하는 경로 (대시보드의 "이번 주" 화면)
const EXTRA_MENU_PREFIXES: readonly { prefix: string; key: LiveMenuKey }[] = [{ prefix: "/week", key: "dashboard" }];

function underPrefix(pathname: string, prefix: string) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

// 경로가 속한 메뉴. 어느 메뉴에도 속하지 않으면 null (보기 링크에서는 열 수 없다).
export function liveMenuForPath(pathname: string): LiveMenuKey | null {
  for (const menu of LIVE_MENUS) {
    if (underPrefix(pathname, menu.href)) {
      return menu.key;
    }
  }
  for (const extra of EXTRA_MENU_PREFIXES) {
    if (underPrefix(pathname, extra.prefix)) {
      return extra.key;
    }
  }
  return null;
}

// 메뉴와 상관없이 보기 링크에서는 항상 막는 화면: 계정 설정, 작성/수정 화면, 학년 전환,
// 엑셀 내보내기(파일로 가져가기는 "보기"가 아니다).
const ALWAYS_BLOCKED_PATTERNS: readonly RegExp[] = [
  /^\/settings(?:\/|$)/,
  /^\/daily-logs\/new(?:\/|$)/,
  /^\/daily-logs\/[^/]+\/edit(?:\/|$)/,
  /^\/students\/transition(?:\/|$)/,
  /\/export(?:\/|$)/,
];

export function isLiveAlwaysBlockedPath(pathname: string): boolean {
  return ALWAYS_BLOCKED_PATTERNS.some((pattern) => pattern.test(pathname));
}

// 보기 링크에서 이 경로를 열 수 있는가
export function isLivePathAllowed(pathname: string, lockedMenus: readonly string[]): boolean {
  if (isLiveAlwaysBlockedPath(pathname)) {
    return false;
  }
  const key = liveMenuForPath(pathname);
  return key !== null && !lockedMenus.includes(key);
}

// 첫 화면: 공유를 시작한 화면이 열려 있으면 그곳, 아니면 잠기지 않은 첫 메뉴.
export function resolveLiveStartPath(preferred: string | null | undefined, lockedMenus: readonly string[]): string | null {
  if (preferred && /^\/[A-Za-z0-9/_-]*$/.test(preferred) && preferred.length <= 300 && isLivePathAllowed(preferred, lockedMenus)) {
    return preferred;
  }
  const firstOpen = LIVE_MENUS.find((menu) => !lockedMenus.includes(menu.key));
  return firstOpen ? firstOpen.href : null;
}

// 입력 정리: 아는 키만, 중복 없이, 표 순서대로
export function normalizeLockedMenus(input: readonly unknown[]): LiveMenuKey[] {
  const wanted = new Set(input.filter(isLiveMenuKey));
  return LIVE_MENUS.map((menu) => menu.key).filter((key) => wanted.has(key));
}

export function liveMenuLabel(key: string): string {
  return LIVE_MENUS.find((menu) => menu.key === key)?.label ?? key;
}
