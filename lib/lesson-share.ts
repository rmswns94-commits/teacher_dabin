import {
  SHARE_DIVIDER,
  formatShareItem,
  homeworkShareGroups,
  shareContextName,
  shareTitle,
  type ShareableHomeworkItem,
} from "@/lib/homework-share";

// "수업 안내 공유" 텍스트 — source는 항상 현재 Daily Log 폼 state (DB 조회 아님).
// 섹션 순서는 항상 진도 → 숙제 → 다음 계획 (체크 순서와 무관), 빈 섹션은 제목째 제외.
// 섹션 사이는 구분선, 섹션 제목은 이모지로 구분한다 (카톡 = 일반 텍스트):
//   📚 12/16(수) 수업 안내
//   ━━━━━━━━━━━━
//   ✏️ 오늘 진도
//   Grammar Inside 2 · Ch.4 관계대명사
//   ━━━━━━━━━━━━
//   📝 숙제
//   ⏰ 12/18(금)까지
//   ☐ Grammar Inside 2 · p.42~47
//   ━━━━━━━━━━━━
//   👉 다음 수업
//   Grammar Inside 2 · Ch.5
// 숙제 묶음은 숙제 전용 공유와 같은 헬퍼(homeworkShareGroups)를 재사용한다.

// 진도/다음 계획의 context 구획 — 폼이 이미 파생해 둔 {name, text} 섹션 그대로 받는다.
// schoolSections = 학교(시험) context, textbookSections = 교재 context,
// extra = 기타 메모/legacy raw (mirror가 이미 제거된 값 — 문자열 parsing 금지, 그대로 출력).
export type ShareContextSections = {
  schoolSections: readonly { name: string; grade?: string | null; text: string }[];
  textbookSections: readonly { name: string; text: string }[];
  extra: string;
};

// 학교 섹션은 학년까지 표시 ("가산중학교 중1 · 내용") — 같은 학교 다른 학년이 구분된다
const sectionLines = (sections: readonly { name: string; grade?: string | null; text: string }[]) =>
  sections
    .filter((section) => section.text.trim())
    .map((section) => formatShareItem(shareContextName(section), section.text));

// 학교+교재가 공존(mixed)하면 [시험 대비]/[일반 수업] 소제목으로 구분하고,
// 한 종류뿐이면 소제목 없이 "이름 · 내용" 줄들만. extra는 빈 줄 하나 띄우고 마지막에.
export function formatContextShareSection(input: ShareContextSections): string {
  const schoolLines = sectionLines(input.schoolSections);
  const textbookLines = sectionLines(input.textbookSections);
  const extra = input.extra.trim();

  const body =
    schoolLines.length > 0 && textbookLines.length > 0
      ? ["[시험 대비]", ...schoolLines, "[일반 수업]", ...textbookLines]
      : schoolLines.length > 0
        ? schoolLines
        : textbookLines;
  const bodyText = body.join("\n");
  if (!extra) {
    return bodyText;
  }
  return bodyText ? `${bodyText}\n\n${extra}` : extra;
}

export function hasShareableContextSection(input: ShareContextSections): boolean {
  return formatContextShareSection(input).length > 0;
}

export type LessonShareInput = {
  // 수업 날짜("YYYY-MM-DD") — 제목에 "12/16(수)"로 표시, 비면 "오늘"
  classDate?: string | null;
  // null = 해당 섹션 미선택 (섹션 자체를 조립하지 않음)
  progress: ShareContextSections | null;
  homework: readonly ShareableHomeworkItem[] | null;
  nextPlan: ShareContextSections | null;
};

// 최종 텍스트: 제목 + (구분선 + 섹션) 반복. 선택했더라도 내용이 비면 그 섹션은 제목째 생략한다.
export function buildLessonShareText(input: LessonShareInput): string {
  const sections: string[] = [];

  if (input.progress) {
    const text = formatContextShareSection(input.progress);
    if (text) {
      sections.push(`✏️ 오늘 진도\n${text}`);
    }
  }
  if (input.homework) {
    const groups = homeworkShareGroups(input.homework);
    if (groups.length > 0) {
      sections.push(`📝 숙제\n${groups.join("\n")}`);
    }
  }
  if (input.nextPlan) {
    const text = formatContextShareSection(input.nextPlan);
    if (text) {
      sections.push(`👉 다음 수업\n${text}`);
    }
  }

  return [shareTitle("수업 안내", input.classDate), ...sections.flatMap((section) => [SHARE_DIVIDER, section])].join(
    "\n",
  );
}
