import { formatShortDateWithWeekday } from "@/lib/dates";
import { formatGrade } from "@/lib/grades";

// 오늘 숙제 공유 텍스트 — source는 항상 "현재 폼 state" (DB 조회 아님).
// 카톡은 일반 텍스트라 굵은 글씨/표가 없으므로 구분선·이모지 소제목·체크박스로 구획을 나눈다:
//   📚 12/16(수) 숙제
//   ━━━━━━━━━━━━
//   ⏰ 12/18(금)까지
//   ☐ Grammar Inside 2 · p.42~47
//   ☐ [김민지] 오답노트 정리
//   ⏰ 마감 미정
//   ☐ 단어 시험 준비
// - 같은 마감일은 묶어서 날짜를 한 번만 쓴다 (마감일 오름차순, 미정은 맨 아래,
//   같은 날짜 안에서는 교사가 폼에서 보는 입력 순서 그대로).
// - 공통 숙제는 대상 라벨 없이, 학생별 숙제만 [이름]을 붙인다.
// - content 내부 줄바꿈은 보존하되 둘째 줄부터 들여 써서 다음 항목과 구분한다.
// URL/그룹명은 붙이지 않는다 — 숙제 내용 전달이 목적.

export const SHARE_DIVIDER = "━━━━━━━━━━━━";
const CONTINUATION_INDENT = "   ";

export type ShareableHomeworkItem = {
  content: string;
  textbook?: string | null;
  school?: string | null;
  // 학교 context 학년 scope — 라벨이 "학교 중1"로 구분된다
  grade?: string | null;
  // 대상 학생의 "표시 이름" — 비어 있으면 공통 (id 해석은 호출부 책임: roster → 저장 스냅샷 순)
  assignedStudentName?: string | null;
  // 폼의 effective 마감일("YYYY-MM-DD") — 기본값(다음 수업일)은 addAssignment가 이미
  // nextClassDateAfter로 채워 두므로 여기서 날짜를 새로 계산하지 않는다.
  // 비어 있으면 "마감 미정" 묶음으로 드러낸다 (임의 날짜 생성 금지 — 빠뜨린 날짜를 놓치지 않게).
  dueDate?: string | null;
};

// 공유 대상 = 내용이 있는 숙제만 — 저장 정책과 같은 meaningful 기준
// (내용 없이 완료일만 고른 행은 저장 검증에서도 완성으로 인정되지 않는다).
export function shareableHomework<T extends ShareableHomeworkItem>(items: readonly T[]): T[] {
  return items.filter((item) => item.content.trim().length > 0);
}

// 제목 줄 — 수업 날짜가 있으면 "📚 12/16(수) 숙제", 없으면 "📚 오늘 숙제"
export function shareTitle(label: string, classDate?: string | null): string {
  return `📚 ${formatShortDateWithWeekday(classDate) || "오늘"} ${label}`;
}

// 공유용 context 이름 — 학교 scope는 "가산중학교 중1" (구분자 "·"는 내용 앞에만 쓴다)
export function shareContextName(section: { name: string; grade?: string | null }): string {
  const name = section.name.trim();
  return section.grade ? `${name} ${formatGrade(section.grade)}` : name;
}

// 숙제 context — 기존 숙제 표시 정책(linkedContextLabel)과 같은 우선순위: 교재 → 학교(+학년)
function homeworkContextName(item: ShareableHomeworkItem): string | null {
  const textbook = item.textbook?.trim();
  if (textbook) {
    return textbook;
  }
  const school = item.school?.trim();
  return school ? shareContextName({ name: school, grade: item.grade ?? null }) : null;
}

// "이름 · 첫 줄" + 둘째 줄부터 들여쓰기. 빈 줄은 항목 안에서 빼서 한 덩어리로 보이게 한다.
export function formatShareItem(contextName: string | null, text: string): string {
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim().length > 0);
  const [first = "", ...rest] = lines;
  const head = contextName ? `${contextName} · ${first}` : first;
  return [head, ...rest.map((line) => `${CONTINUATION_INDENT}${line}`)].join("\n");
}

function formatHomeworkShareItem(item: ShareableHomeworkItem): string {
  const audience = item.assignedStudentName?.trim();
  return `☐ ${audience ? `[${audience}] ` : ""}${formatShareItem(homeworkContextName(item), item.content)}`;
}

function dueGroupHeader(dueDate: string): string {
  return dueDate ? `⏰ ${formatShortDateWithWeekday(dueDate)}까지` : "⏰ 마감 미정";
}

// 마감일별 숙제 묶음 — 숙제 전용 공유와 수업 안내 공유가 같은 형식을 쓰는 단일 소스.
export function homeworkShareGroups(items: readonly ShareableHomeworkItem[]): string[] {
  const groups = new Map<string, ShareableHomeworkItem[]>();
  for (const item of shareableHomework(items)) {
    const key = item.dueDate?.trim() ?? "";
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.keys()]
    .sort((a, b) => (a === b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b)))
    .map((key) => [dueGroupHeader(key), ...(groups.get(key) ?? []).map(formatHomeworkShareItem)].join("\n"));
}

// 최종 공유 텍스트: 제목 + 구분선 + 마감일 묶음들
export function buildHomeworkShareText(
  items: readonly ShareableHomeworkItem[],
  classDate?: string | null,
): string {
  return [shareTitle("숙제", classDate), SHARE_DIVIDER, ...homeworkShareGroups(items)].join("\n");
}
