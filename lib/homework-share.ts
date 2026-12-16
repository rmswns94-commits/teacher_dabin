import { formatShortDateWithWeekday } from "@/lib/dates";
import { formatGrade } from "@/lib/grades";

// 오늘 숙제 공유 텍스트 — source는 항상 "현재 폼 state" (DB 조회 아님).
// 카톡은 일반 텍스트라 굵은 글씨/표가 없으므로 구분선·이모지 소제목·[교재] 머리줄·체크박스로 구획을 나눈다:
//   📚 12/2(수) 숙제
//   ━━━━━━━━━━━━
//   ⏰ 12/3(목)까지
//   [Reader's Bank 1]
//   ☐ U8 암기
//   ☐ (김민지) 오답노트 정리
//
//   ⏰ 12/4(금)까지
//   [THIS IS VOCABULARY 중등편 기본]
//   ☐ U13 암기
// - 같은 마감일은 묶어서 날짜를 한 번만 쓴다 (마감일 오름차순, 미정은 맨 아래).
//   그 안에서는 교재(학교)별 블록 — [이름] 머리줄 + ☐ 줄들, 처음 나온 순서 그대로. 교재 없는 숙제는 머리줄 없이.
// - 마감일 묶음 사이, 교재 블록 사이는 빈 줄 하나.
// - 내용의 줄바꿈(입력창 shift+enter)은 줄마다 ☐를 붙인 별도 항목으로 나눈다.
// - [ ]는 교재/학교 이름 전용 — 학생별 숙제는 ☐ 뒤에 (이름)을 붙인다 (공통은 대상 표시 없음).
// URL/그룹명은 붙이지 않는다 — 숙제 내용 전달이 목적.

export const SHARE_DIVIDER = "━━━━━━━━━━━━";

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

// 공유용 context 이름 — 학교 scope는 "가산중학교 중1"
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

// 내용 → 줄마다 "☐ " 항목 (빈 줄은 뺀다). prefix는 모든 줄에 — 학생 숙제의 둘째 줄이
// 공통 숙제로 읽히지 않게 한다.
export function checklistLines(text: string, prefix = ""): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => `☐ ${prefix}${line}`);
}

// 교재(학교) 블록 — "[이름]" 머리줄 + ☐ 줄들. 이름이 없으면 머리줄 없이 줄들만.
export function formatShareBlock(contextName: string | null, lines: readonly string[]): string {
  const name = contextName?.trim();
  return [...(name ? [`[${name}]`] : []), ...lines].join("\n");
}

function homeworkLines(item: ShareableHomeworkItem): string[] {
  const audience = item.assignedStudentName?.trim();
  return checklistLines(item.content, audience ? `(${audience}) ` : "");
}

function dueGroupHeader(dueDate: string): string {
  return dueDate ? `⏰ ${formatShortDateWithWeekday(dueDate)}까지` : "⏰ 마감 미정";
}

// 순서를 지키며 key별로 묶는다 (Map은 처음 넣은 순서를 유지)
function groupInOrder<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

// 마감일별 숙제 묶음 본문 — 숙제 전용 공유와 수업 안내 공유가 같은 형식을 쓰는 단일 소스.
// 숙제가 없으면 빈 문자열.
export function formatHomeworkShareBody(items: readonly ShareableHomeworkItem[]): string {
  const byDue = groupInOrder(shareableHomework(items), (item) => item.dueDate?.trim() ?? "");
  return [...byDue.keys()]
    .sort((a, b) => (a === b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b)))
    .map((dueKey) => {
      const byContext = groupInOrder(byDue.get(dueKey) ?? [], (item) => homeworkContextName(item) ?? "");
      const blocks = [...byContext.entries()].map(([contextName, group]) =>
        formatShareBlock(contextName || null, group.flatMap(homeworkLines)),
      );
      return `${dueGroupHeader(dueKey)}\n${blocks.join("\n\n")}`;
    })
    .join("\n\n");
}

// 최종 공유 텍스트: 제목 + 구분선 + 마감일 묶음들
export function buildHomeworkShareText(
  items: readonly ShareableHomeworkItem[],
  classDate?: string | null,
): string {
  return [shareTitle("숙제", classDate), SHARE_DIVIDER, formatHomeworkShareBody(items)].join("\n");
}
