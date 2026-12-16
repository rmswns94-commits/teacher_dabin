import {
  SHARE_DIVIDER,
  checklistLines,
  formatHomeworkShareBody,
  formatShareBlock,
  shareContextName,
  shareTitle,
  type ShareableHomeworkItem,
} from "@/lib/homework-share";

// "수업 안내 공유" 텍스트 — source는 항상 현재 Daily Log 폼 state (DB 조회 아님).
// 섹션 순서는 항상 진도 → 숙제 → 다음 계획 (체크 순서와 무관), 빈 섹션은 제목째 제외.
// 섹션 사이는 구분선, 섹션 제목은 이모지로 구분한다 (카톡 = 일반 텍스트):
//   📚 12/2(수) 수업 안내
//   ━━━━━━━━━━━━
//   ✏️ 오늘 진도
//   [문마중 LEVEL 1]
//   ☐ 일반동사 현재형 규칙/불규칙 개념 설명 본교재 p28
//   ☐ 워크북 p14 풀기
//
//   [THIS IS VOCABULARY 중등편 기본]
//   ☐ U12
//   ━━━━━━━━━━━━
//   📝 숙제
//   ⏰ 12/3(목)까지
//   [Reader's Bank 1]
//   ☐ U8 암기
//   ━━━━━━━━━━━━
//   👉 다음 수업
//   [Grammar Inside 2]
//   ☐ Ch.5
// 교재 블록([이름] + 줄마다 ☐)과 숙제 묶음은 숙제 전용 공유와 같은 헬퍼를 재사용한다.

// 진도/다음 계획의 context 구획 — 폼이 이미 파생해 둔 {name, text} 섹션 그대로 받는다.
// schoolSections = 학교(시험) context, textbookSections = 교재 context,
// extra = 기타 메모/legacy raw (mirror가 이미 제거된 값 — 문자열 parsing 금지, 줄만 나눠 출력).
export type ShareContextSections = {
  schoolSections: readonly { name: string; grade?: string | null; text: string }[];
  textbookSections: readonly { name: string; text: string }[];
  extra: string;
};

// 학교 섹션은 학년까지 표시 ("[가산중학교 중1]") — 같은 학교 다른 학년이 구분된다
const sectionBlocks = (sections: readonly { name: string; grade?: string | null; text: string }[]) =>
  sections
    .filter((section) => section.text.trim())
    .map((section) => formatShareBlock(shareContextName(section), checklistLines(section.text)));

// 블록 사이는 빈 줄. 학교+교재가 공존(mixed)하면 📌 시험 대비 / 📌 일반 수업 소제목으로 나누고
// ([ ]는 교재·학교 이름 전용), 한 종류뿐이면 소제목 없이 블록들만. 기타 메모는 머리줄 없이 마지막에.
export function formatContextShareSection(input: ShareContextSections): string {
  const schoolBlocks = sectionBlocks(input.schoolSections);
  const textbookBlocks = sectionBlocks(input.textbookSections);
  const extraLines = checklistLines(input.extra);

  const parts =
    schoolBlocks.length > 0 && textbookBlocks.length > 0
      ? [`📌 시험 대비\n${schoolBlocks.join("\n\n")}`, `📌 일반 수업\n${textbookBlocks.join("\n\n")}`]
      : [...schoolBlocks, ...textbookBlocks];
  if (extraLines.length > 0) {
    parts.push(extraLines.join("\n"));
  }
  return parts.join("\n\n");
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
    const body = formatHomeworkShareBody(input.homework);
    if (body) {
      sections.push(`📝 숙제\n${body}`);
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
