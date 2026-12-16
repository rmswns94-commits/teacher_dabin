import {
  buildTextbookSectionsText,
  formatTextbookLinked,
  sectionDisplayName,
  stripDerivedPrefix,
  type ContextSection,
  type TextbookSection,
} from "@/lib/textbooks";

// Read model only: saved fields determine context, never today's group settings.
// grade: 학교 context의 학년 scope 스냅샷 (없으면 legacy 학교 전체 — 현재 학년으로 추측 표시 금지)
export type SavedContext = { school?: string | null; grade?: string | null; textbook?: string | null };

export function groupMixedContextsForDisplay<T extends SavedContext>(items: readonly T[]) {
  const school: T[] = [];
  const textbook: T[] = [];
  const other: T[] = [];
  for (const item of items) {
    // Match linkedContextLabel's precedence for old records with both fields.
    if (item.textbook?.trim()) textbook.push(item);
    else if (item.school?.trim()) school.push(item);
    else other.push(item);
  }
  return [
    { key: "school", label: "시험 대비", items: school },
    { key: "textbook", label: "일반 수업", items: textbook },
    { key: "other", label: "", items: other },
  ].filter((group) => group.items.length > 0);
}

export function savedSectionsForDisplay({ school, textbook, raw }: {
  school?: ContextSection[] | null;
  textbook?: TextbookSection[] | null;
  raw?: string | null;
}) {
  const schools = (school ?? []).filter((item) => item.text.trim());
  const textbooks = (textbook ?? []).filter((item) => item.text.trim());
  const entries = [
    ...schools.map((item, index) => ({
      id: `school-${index}`,
      school: item.name,
      grade: item.grade ?? null,
      text: item.text,
    })),
    ...textbooks.map((item, index) => ({ id: `textbook-${index}`, textbook: item.name, text: item.text })),
  ];
  // Strip only the exact deterministic mirror; never parse labels out of legacy text.
  const mirror = [buildTextbookSectionsText(textbooks), buildTextbookSectionsText(schools)]
    .filter(Boolean).join("\n\n");
  const text = raw ?? "";
  // 저장 텍스트가 mirror로 시작하지 않으면 구조화 섹션이 텍스트보다 낡은 것이다
  // (이전 수업 기록 패널의 빠른 수정은 텍스트만 고친다). 그때는 텍스트가 최신 원본이므로
  // 텍스트만 보여준다 — 옛 섹션 + 고친 전체 텍스트가 겹쳐 보이지 않게 (라벨 추론은 여전히 없음).
  if (mirror && text.trim() && stripDerivedPrefix(text, mirror) === text) {
    return { entries: [], extra: text };
  }
  return { entries, extra: stripDerivedPrefix(text, mirror) };
}

export function formatMixedProgressForExcel(input: Parameters<typeof savedSectionsForDisplay>[0]) {
  const { entries, extra } = savedSectionsForDisplay(input);
  if (!entries.length) return input.raw ?? "";
  const groups = groupMixedContextsForDisplay(entries);
  const blocks = groups.map((group) => `[${group.label}]\n${group.items.map((item) =>
    formatTextbookLinked(
      "school" in item ? sectionDisplayName({ name: item.school, grade: item.grade }) : item.textbook,
      item.text,
    ),
  ).join("\n")}`);
  if (extra) blocks.push(extra);
  return blocks.join("\n\n");
}
