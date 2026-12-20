import type { ReactNode } from "react";
import { BookOpen, GraduationCap } from "lucide-react";
import { groupMixedContextsForDisplay, savedSectionsForDisplay, type SavedContext } from "@/lib/mixed-display";
import { homeworkAudienceLabel } from "@/lib/homework-assignments";
import { linkedContextLabel } from "@/lib/textbooks";
import { ExpandableList } from "@/components/expandable-list";
import { cn } from "@/lib/utils";

// 교재/학교 이름표 — 내용과 같은 글씨로 "교재명 - 내용"처럼 붙여 쓰지 않고,
// 아이콘 달린 칩으로 따로 보여 한눈에 구분되게 한다. 교재는 보라, 학교(시험 대비)는 파랑.
// 학교 판정은 linkedContextLabel과 같은 우선순위 (교재 필드가 있으면 교재).
export function ContextChip({ item, className }: { item: SavedContext; className?: string }) {
  const label = linkedContextLabel(item);
  if (!label) return null;
  const isSchool = !item.textbook?.trim();
  const Icon = isSchool ? GraduationCap : BookOpen;
  return (
    <span
      className={cn(
        "secondary-text inline-flex max-w-full items-center gap-1 rounded-lg px-2 py-0.5 font-semibold",
        isSchool ? "bg-[#e5eefa] text-[#2f5a86]" : "bg-[#ece6fb] text-[#5340a0]",
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">{label}</span>
    </span>
  );
}

export function MixedContextList<T extends SavedContext & { id: string }>({
  items, renderItem, expandable = false,
}: {
  items: readonly T[];
  renderItem: (item: T) => ReactNode;
  expandable?: boolean;
}) {
  const groups = groupMixedContextsForDisplay(items);
  // "시험 대비 / 일반 수업" 머리글은 두 종류가 섞였을 때만 — 한 종류뿐이면 칩 아이콘으로 충분하다
  const showLabels = groups.filter((group) => group.label).length > 1;
  const rows = groups.flatMap((group) => group.items.map((item, index) => (
    <div key={item.id} className="min-w-0">
      {showLabels && index === 0 && group.label ? (
        <div className="caption-text mb-1 font-semibold text-[#6652b9]">{group.label}</div>
      ) : null}
      {renderItem(item)}
    </div>
  )));
  if (rows.length === 0) return null;
  // Detail retains its item-count preview. Briefing always renders every item.
  return expandable ? <ExpandableList className="min-w-0 space-y-2.5">{rows}</ExpandableList>
    : <div className="min-w-0 space-y-2.5">{rows}</div>;
}

export function SavedLessonSections(props: Parameters<typeof savedSectionsForDisplay>[0]) {
  const { entries, extra } = savedSectionsForDisplay(props);
  return (
    <div className="body-text min-w-0 space-y-3 whitespace-pre-wrap break-words">
      <MixedContextList items={entries} renderItem={(item) => (
        <div className="min-w-0">
          <ContextChip item={item} />
          <div className="mt-1">{item.text}</div>
        </div>
      )} />
      {extra ? (
        <div>
          {/* 교재/학교 칩 뒤의 자유 메모는 바로 위 교재 내용으로 오해되지 않게 소제목을 단다 */}
          {entries.length > 0 ? (
            <div className="secondary-text font-semibold text-[#746d68]">기타 메모</div>
          ) : null}
          {extra}
        </div>
      ) : null}
    </div>
  );
}

// 숙제 한 항목 — 대상(공통/학생) 칩 + 교재·학교 칩 + 내용.
// 문자열 표시(mirror/엑셀/할 일)는 formatHomeworkDisplay가 그대로 담당하고, 화면은 이걸 쓴다.
export function HomeworkItemBody({
  item,
  className,
}: {
  item: SavedContext & { content: string; assignedStudentName?: string | null };
  className?: string;
}) {
  const studentName = item.assignedStudentName?.trim();
  return (
    <div className={cn("min-w-0", className)}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            "secondary-text inline-flex items-center rounded-lg px-2 py-0.5 font-semibold",
            studentName ? "bg-[#fbe7ee] text-[#9b4565]" : "bg-[#f1ebe5] text-[#6f625e]",
          )}
        >
          {homeworkAudienceLabel(studentName)}
        </span>
        <ContextChip item={item} />
      </div>
      <div className="body-text mt-1 whitespace-pre-wrap break-words">{item.content.trim()}</div>
    </div>
  );
}
