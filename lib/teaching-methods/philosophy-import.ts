import {
  attitudeQuote,
  examPrepRules,
  gradeGuides,
  parentNote,
  philosophyAnchor,
  readingQuestionTypes,
  speakingMethod,
  studentPrinciples,
  teacherAttitudes,
} from "@/lib/constants/teaching-philosophy";
import type { TeachingBlock } from "@/lib/validation/teaching-methods";

// 기존 교육 철학(코드에 고정된 내용, lib/constants/teaching-philosophy.ts)을
// 노트 엔진의 구역·페이지·블록으로 옮긴다. [편집 가능한 페이지로 옮기기] 버튼이 한 번 쓴다.
// 옮긴 뒤에는 앱에서 고친 내용이 기준이고, 이 파일은 "처음 모양"으로만 남는다.

let seq = 0;
const id = () => `ph${(seq += 1)}`;

const text = (value: string): TeachingBlock => ({ id: id(), type: "text", text: value });
const bulleted = (value: string): TeachingBlock => ({ id: id(), type: "bulleted", text: value });
const numbered = (value: string): TeachingBlock => ({ id: id(), type: "numbered", text: value });
const todo = (value: string): TeachingBlock => ({ id: id(), type: "todo", text: value, checked: false });
const quote = (value: string): TeachingBlock => ({ id: id(), type: "quote", text: value });
const heading = (level: 1 | 2 | 3, value: string): TeachingBlock => ({ id: id(), type: "heading", level, text: value });
const callout = (
  icon: string,
  tone: "gray" | "yellow" | "blue" | "green" | "pink" | "purple",
  value: string,
): TeachingBlock => ({ id: id(), type: "callout", icon, tone, text: value });

export function buildPhilosophyImport() {
  seq = 0;
  return [
    {
      title: "나의 교육 철학",
      icon: "🌱",
      pages: [
        {
          title: "강사로서의 태도",
          icon: "🌷",
          blocks: [
            callout("🌱", "pink", `**${philosophyAnchor.headline}**\n${philosophyAnchor.sub}`),
            ...teacherAttitudes.map(bulleted),
            quote(attitudeQuote),
          ],
        },
        {
          title: "학생을 대하는 13가지 원칙",
          icon: "🤝",
          blocks: [
            text("번호가 아니라 마음의 순서예요 — 하나씩 몸에 배게."),
            ...studentPrinciples.map((principle) =>
              numbered(principle.detail ? `**${principle.title}** — ${principle.detail}` : `**${principle.title}**`),
            ),
          ],
        },
        {
          title: "학년별 눈높이",
          icon: "🎒",
          blocks: [
            {
              id: id(),
              type: "table",
              hasHeader: true,
              rows: [["대상", "핵심", "주의"], ...gradeGuides.map((guide) => [guide.target, guide.core, guide.caution])],
            },
            callout("💬", "green", parentNote),
          ],
        },
      ],
    },
    {
      title: "수업 설계 참고",
      icon: "🧰",
      pages: [
        {
          title: speakingMethod.title,
          icon: "🗣️",
          blocks: [
            text(speakingMethod.intro),
            callout("💡", "blue", `**${speakingMethod.example}**\n${speakingMethod.connect}`),
            heading(3, "수업에서는 이렇게"),
            ...speakingMethod.steps.map(numbered),
            callout("✨", "purple", `⇒ ${speakingMethod.outcome}`),
          ],
        },
        {
          title: "내신 · 수능 독해 15가지 문제 유형",
          icon: "📖",
          blocks: readingQuestionTypes.map(numbered),
        },
        {
          title: "시험 대비 운영 원칙",
          icon: "📝",
          blocks: examPrepRules.map(todo),
        },
      ],
    },
  ];
}
