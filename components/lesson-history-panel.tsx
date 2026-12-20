"use client";

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CircleArrowRight,
  History,
  Lightbulb,
  NotebookTabs,
  Pencil,
  SquareArrowOutUpRight,
  StickyNote,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";

import {
  loadGroupHistoryAction,
  loadHistoryRecordsAction,
  updateHistoryLogAction,
} from "@/app/daily-logs/actions";
import {
  ContextChip,
  HomeworkItemBody,
  MixedContextList,
  SavedLessonSections,
} from "@/components/mixed-context-display";
import { AttendanceBadge, DailyLogStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { ConfirmDiscardDialog, useBeforeUnloadWarning } from "@/components/unsaved-guard";
import { dayOfWeekOf } from "@/lib/calendar";
import { formatKoreanDate, formatMonthDayWithWeekday } from "@/lib/dates";
import { RECENT_VISIBLE_COUNT, historyPreview } from "@/lib/history-preview";
import { isDerivedHomeworkMirror } from "@/lib/homework-assignments";
import { savedSectionsForDisplay, type SavedContext } from "@/lib/mixed-display";
import {
  effortLevelLabels,
  focusLevelLabels,
  homeworkStatusLabels,
  kindnessLevelLabels,
  participationLevelLabels,
  questionLevelLabels,
} from "@/lib/elementary";
import { planCandidatesFromRow, progressCandidatesFromRow, type ImportPlanCandidate } from "@/lib/lesson-import";
import { mergeLegacyLessonContent } from "@/lib/progress";
import { formatTimeRange } from "@/lib/schedule";
import type {
  DailyLogHistorySummary,
  DailyLogPraiseRow,
  StudentLessonLogWithStudent,
} from "@/lib/supabase/queries/daily-logs";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* Import context: 패널 → 현재 작성 폼으로 값 전달 (자동 복사 금지).     */
/* 폼이 handler를 register하고, 패널 버튼 클릭 시에만 handler가 호출된다 */
/* — setState가 전부 이벤트 핸들러 안에서 일어나는 구독 패턴.            */
/* ------------------------------------------------------------------ */

const HistoryImportContext = createContext<{
  register: (handler: (candidates: ImportPlanCandidate[]) => void) => () => void;
  requestImport: (candidates: ImportPlanCandidate[]) => void;
}>({ register: () => () => {}, requestImport: () => {} });

export function useHistoryImport() {
  return useContext(HistoryImportContext);
}

// 좁은 화면(xl 미만) drawer 열기 — 워크스페이스가 넣어 주고, 제목 줄의 버튼이 꺼내 쓴다
const HistoryDrawerContext = createContext<(() => void) | null>(null);

// [이전 수업 기록] 버튼 — 페이지 제목 줄(PageHeader action)에 둔다. 예전엔 제목 아래에
// 이 버튼 하나만 있는 줄이 따로 있어 작성 화면 세로 공간을 차지했다.
// xl 이상은 패널이 늘 옆에 떠 있어 숨긴다. 워크스페이스 밖에서는 그리지 않는다.
export function LessonHistoryToggle() {
  const openDrawer = useContext(HistoryDrawerContext);
  if (!openDrawer) {
    return null;
  }
  return (
    <Button
      type="button"
      variant="secondary"
      className="min-h-[42px] shrink-0 gap-1.5 xl:hidden"
      aria-label="이전 수업 기록 열기"
      onClick={openDrawer}
    >
      <History className="h-3.5 w-3.5" /> 이전 수업 기록
    </Button>
  );
}

/* ------------------------------------------------------------------ */

type ScheduleSlot = { day_of_week: number; start_time: string; end_time: string };

type PanelMode = "list" | "detail" | "edit";

type EditValues = {
  title: string;
  defaultProgress: string;
  homework: string;
  homeworkDueDate: string;
  nextLessonPlan: string;
  nextPlanDate: string;
  memo: string;
};

type RecordsData = { records: StudentLessonLogWithStudent[]; praises: DailyLogPraiseRow[] };

/* ------------------------------------------------------------------ */
/* 상세 화면 구역 — 일지 상세 화면과 같은 색·아이콘 체계로 나눠           */
/* "어디가 진도고 어디가 숙제인지"를 글을 읽기 전에 색으로 먼저 구분한다. */
/* ------------------------------------------------------------------ */

const zoneTones = {
  progress: { box: "bg-[#edf9f3]", title: "text-[#3e7d6b]", meta: "text-[#5f9683]", body: "text-[#2a2323]" },
  homework: { box: "bg-[#fdf6ec]", title: "text-[#94702f]", meta: "text-[#ad8c53]", body: "text-[#5c4a2e]" },
  plan: { box: "bg-[#eef7f2]", title: "text-[#3e7d6b]", meta: "text-[#5f9683]", body: "text-[#33473f]" },
  memo: { box: "bg-[#f8f3ef]", title: "text-[#6f5f5b]", meta: "text-[#8a7b77]", body: "text-[#564d4d]" },
  reflection: { box: "bg-[#f5f2ff]", title: "text-[#6d5aa8]", meta: "text-[#8a7ba8]", body: "text-[#4a4160]" },
} as const;

function Zone({
  tone,
  icon: Icon,
  title,
  meta,
  children,
}: {
  tone: keyof typeof zoneTones;
  icon: LucideIcon;
  title: string;
  meta?: string | null;
  children: ReactNode;
}) {
  const colors = zoneTones[tone];
  return (
    <section className={cn("rounded-2xl px-3.5 py-3", colors.box)}>
      <h3 className={cn("section-title flex flex-wrap items-center gap-x-1.5", colors.title)}>
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        {title}
        {meta ? <span className={cn("secondary-text font-normal", colors.meta)}>· {meta}</span> : null}
      </h3>
      <div className={cn("mt-2 min-w-0", colors.body)}>{children}</div>
    </section>
  );
}

// 구역 안 소제목 + 내용 — 소제목은 내용과 다른 줄·굵기·색 (한 줄에 "라벨 · 내용"으로 붙이지 않는다)
function SubSection({
  label,
  labelClassName,
  value,
}: {
  label: string;
  labelClassName?: string;
  value: string | null;
}) {
  if (!value?.trim()) {
    return null;
  }
  return (
    <div>
      <div className={cn("secondary-text font-semibold", labelClassName)}>{label}</div>
      <div className="body-text mt-0.5 whitespace-pre-line break-words">{value}</div>
    </div>
  );
}

// 목록 카드 미리보기 — 교재/학교 칩 + 내용을 최대 N개, 나머지는 "외 N개"
const LIST_PREVIEW_SECTION_LIMIT = 3;

type PreviewItem = { key: string; context: SavedContext | null; text: string };

function progressPreviewItems(row: DailyLogHistorySummary): PreviewItem[] {
  const { entries, extra } = savedSectionsForDisplay({
    school: row.school_progress,
    textbook: row.textbook_progress,
    raw: mergeLegacyLessonContent(row.default_progress, row.lesson_content),
  });
  const items: PreviewItem[] = entries.map((entry) => ({ key: entry.id, context: entry, text: entry.text.trim() }));
  if (extra.trim()) {
    items.push({ key: "extra", context: null, text: extra.trim() });
  }
  return items;
}

// 상세 화면 구역 표시 여부/원본 — 렌더와 분리한 순수 계산 (일지 상세 화면과 같은 규칙)
function historyDetailView(row: DailyLogHistorySummary) {
  const assignments = row.homeworkAssignments ?? [];
  return {
    progressRaw: mergeLegacyLessonContent(row.default_progress, row.lesson_content),
    hasStructuredProgress: [...(row.school_progress ?? []), ...(row.textbook_progress ?? [])].some((item) =>
      item.text?.trim(),
    ),
    assignments,
    // 구조화 숙제에서 파생된 mirror 텍스트는 중복이라 숨긴다 (진짜 숙제 메모만 표시)
    showHomeworkText:
      Boolean(row.homework?.trim()) &&
      !isDerivedHomeworkMirror(
        row.homework ?? "",
        assignments.map((hw) => ({
          content: hw.content,
          dueDate: hw.due_date,
          textbook: hw.textbook,
          school: hw.school,
          grade: hw.grade ?? null,
          assignedStudentName: hw.assignedStudentName,
        })),
      ),
    hasPlan:
      Boolean(row.next_lesson_plan?.trim()) ||
      [...(row.school_plans ?? []), ...(row.textbook_plans ?? [])].some((item) => item.text?.trim()),
    hasReflection: Boolean(
      row.reflection_good?.trim() || row.reflection_hard?.trim() || row.reflection_next?.trim(),
    ),
  };
}

// 학생 평가 칩 — 신경 써야 할 값(숙제 미제출·재시험·산만 …)만 붉은 톤으로 눈에 띄게
type RecordChip = { label: string; warn?: boolean };

function EditField({
  label,
  value,
  onChange,
  rows,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-[#7c6d69]">{label}</span>
      {rows ? (
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          rows={rows}
          className="w-full rounded-2xl border border-[#e2d8f3] bg-white px-3 py-2 text-base leading-6 outline-none focus:border-[#c9b9e8]"
        />
      ) : (
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-2xl border border-[#e2d8f3] bg-white px-3 py-2 text-base outline-none focus:border-[#c9b9e8]"
        />
      )}
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Workspace: 좌측(현재 작성 폼 children) + 우측 이전 수업 기록 패널.     */
/* 패널은 단일 인스턴스 — xl 이상은 persistent 컬럼, 미만은 우측 Drawer  */
/* (CSS로만 전환하므로 회전/리사이즈에도 선택·작성 state가 유지된다)     */
/* ------------------------------------------------------------------ */

export function LessonHistoryWorkspace({
  group,
  currentDate,
  initialRows,
  initialHasMore,
  initialLoadFailed = false,
  schedules,
  lead,
  children,
}: {
  group: { id: string; name: string } | null;
  currentDate: string;
  initialRows: DailyLogHistorySummary[];
  initialHasMore: boolean;
  initialLoadFailed?: boolean;
  schedules: ScheduleSlot[];
  // 페이지 헤더/피커 등 폼 위에 올 내용 — 왼쪽 컬럼 안에 두어 xl 사이드바가 페이지 맨 위에서 시작한다
  lead?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  // history state는 반응형 wrapper보다 위(여기)에서 관리 — presentation만 바뀐다
  const [rows, setRows] = useState(initialRows);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [listError, setListError] = useState(
    initialLoadFailed ? "이전 수업 기록을 불러오지 못했어요." : "",
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<PanelMode>("list");
  // 최근 3개만 기본 표시 — 사용자가 [이전 기록 펴기]를 누른 동안만 4번째 이후를 보여준다.
  // UI-only state (dirty/autosave/payload 무관), 페이지(수업 context)가 바뀌면 remount로 리셋.
  const [showOlder, setShowOlder] = useState(false);
  const [recordsCache, setRecordsCache] = useState<Record<string, RecordsData>>({});
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [recordsError, setRecordsError] = useState("");
  const [editValues, setEditValues] = useState<EditValues | null>(null);
  const [editSnapshot, setEditSnapshot] = useState<EditValues | null>(null);
  const [editError, setEditError] = useState("");
  const [pendingDiscard, setPendingDiscard] = useState<(() => void) | null>(null);
  const [isPending, startTransition] = useTransition();

  // 현재 작성 폼이 등록한 import handler (폼이 없으면 no-op)
  const importHandlerRef = useRef<((candidates: ImportPlanCandidate[]) => void) | null>(null);

  const register = useCallback((handler: (candidates: ImportPlanCandidate[]) => void) => {
    importHandlerRef.current = handler;
    return () => {
      if (importHandlerRef.current === handler) {
        importHandlerRef.current = null;
      }
    };
  }, []);

  const requestImport = useCallback((candidates: ImportPlanCandidate[]) => {
    importHandlerRef.current?.(candidates);
    // 좁은 화면에서는 drawer가 폼을 덮고 있으므로 닫아서 반영된 값을 보여준다
    setOpen(false);
  }, []);

  const importContext = useMemo(() => ({ register, requestImport }), [register, requestImport]);
  const openDrawer = useCallback(() => setOpen(true), []);

  const selected = rows.find((row) => row.id === selectedId) ?? null;
  const detailView = selected ? historyDetailView(selected) : null;
  const editDirty =
    mode === "edit" &&
    editValues !== null &&
    editSnapshot !== null &&
    JSON.stringify(editValues) !== JSON.stringify(editSnapshot);

  useBeforeUnloadWarning(editDirty);

  // 수정 중 dirty면 어떤 이동이든 기존 unsaved 확인을 거친다 (현재 폼 guard와 별개)
  const withEditGuard = (action: () => void) => {
    if (editDirty) {
      setPendingDiscard(() => action);
      return;
    }
    action();
  };

  const timeOf = (date: string) => {
    const times = schedules
      .filter((slot) => slot.day_of_week === dayOfWeekOf(date))
      .map((slot) => formatTimeRange(slot.start_time, slot.end_time));
    return times.length === 1 ? times[0] : null;
  };

  const openDetail = (id: string) =>
    withEditGuard(() => {
      setSelectedId(id);
      setMode("detail");
      setRecordsOpen(false);
      setRecordsError("");
      setEditError("");
    });

  const backToList = () =>
    withEditGuard(() => {
      setMode("list");
      setSelectedId(null);
      setRecordsOpen(false);
    });

  const closeDrawer = () => withEditGuard(() => setOpen(false));

  const startEdit = () => {
    if (!selected) return;
    const values: EditValues = {
      title: selected.title ?? "",
      // 수정 초기값도 legacy 수업 내용을 병합한 canonical 진도 기준 (기존 수정 화면과 동일)
      defaultProgress: mergeLegacyLessonContent(selected.default_progress, selected.lesson_content),
      homework: selected.homework ?? "",
      homeworkDueDate: selected.homework_due_date ?? "",
      nextLessonPlan: selected.next_lesson_plan ?? "",
      nextPlanDate: selected.next_plan_date ?? "",
      memo: selected.memo ?? "",
    };
    setEditValues(values);
    setEditSnapshot(values);
    setEditError("");
    setMode("edit");
  };

  const loadMore = () => {
    if (!group) return;
    setListError("");
    startTransition(async () => {
      const result = await loadGroupHistoryAction({
        groupId: group.id,
        before: currentDate,
        offset: rows.length,
      });
      if ("error" in result) {
        setListError(result.error ?? "이전 수업 기록을 불러오지 못했어요.");
        return;
      }
      setRows((prev) => [...prev, ...result.rows.filter((row) => !prev.some((p) => p.id === row.id))]);
      setHasMore(result.hasMore);
    });
  };

  const loadRecords = () => {
    if (!selected) return;
    setRecordsOpen(true);
    if (recordsCache[selected.id]) return;
    setRecordsError("");
    startTransition(async () => {
      const result = await loadHistoryRecordsAction(selected.id);
      if ("error" in result) {
        setRecordsError(result.error ?? "학생 기록을 불러오지 못했어요.");
        return;
      }
      setRecordsCache((prev) => ({
        ...prev,
        [selected.id]: { records: result.records, praises: result.praises },
      }));
    });
  };

  const saveEdit = () => {
    if (!selected || !editValues) return;
    setEditError("");
    startTransition(async () => {
      const result = await updateHistoryLogAction({
        dailyLogId: selected.id,
        title: editValues.title,
        defaultProgress: editValues.defaultProgress,
        homework: editValues.homework,
        homeworkDueDate: editValues.homeworkDueDate,
        nextLessonPlan: editValues.nextLessonPlan,
        nextPlanDate: editValues.nextPlanDate,
        memo: editValues.memo,
      });
      if ("error" in result) {
        // 실패 시 edit form과 입력값 유지 (현재 작성 폼도 영향 없음)
        setEditError(result.error ?? "이전 수업 기록을 저장하지 못했어요. 다시 시도해주세요.");
        return;
      }
      // 해당 이전 일지 한 건만 갱신 — 목록 preview 최신화 후 read-only 상세로 복귀
      setRows((prev) =>
        prev.map((row) => (row.id === selected.id ? { ...row, ...result.row } : row)),
      );
      setEditValues(null);
      setEditSnapshot(null);
      setMode("detail");
    });
  };

  // 프레젠테이션 전용 slice — canonical rows/ordering은 그대로, 표시 개수만 계산
  const preview = historyPreview(rows.length, showOlder);

  const panelBody = (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-dashed border-[#eee3dc] pb-3">
        <div>
          <div className="card-title flex items-center gap-1.5 text-[#2a2323]">
            <History className="h-4 w-4 text-[#8b7ae6]" aria-hidden /> 이전 수업 기록
          </div>
          <div className="mt-0.5 text-sm text-[#8a7b77]">
            {group ? group.name : "수업 그룹 미선택"}
          </div>
        </div>
        <button
          type="button"
          onClick={closeDrawer}
          aria-label="이전 수업 기록 닫기"
          className="flex h-8 w-8 items-center justify-center rounded-xl text-[#8a7b77] transition hover:bg-[#faf0f2] xl:hidden"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5" data-history-scroll>
        {!group ? (
          <p className="rounded-2xl bg-[#faf4ef] px-3 py-3 text-sm text-[#8a7b77]">
            수업 그룹을 먼저 선택해주세요.
          </p>
        ) : mode === "list" ? (
          <>
            {listError ? (
              <p className="mb-2 rounded-2xl bg-[#fdf1f0] px-3 py-2.5 text-sm text-[#a05252]">
                {listError}
              </p>
            ) : null}
            {rows.length === 0 && !listError ? (
              <p className="rounded-2xl bg-[#faf4ef] px-3 py-3 text-sm text-[#8a7b77]">
                아직 이전 수업 기록이 없어요.
              </p>
            ) : (
              <ul id="lesson-history-list" className="space-y-2">
                {rows.slice(0, preview.visibleCount).map((row) => {
                  const items = progressPreviewItems(row);
                  const time = timeOf(row.class_date);
                  const title = row.title?.trim();

                  return (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => openDetail(row.id)}
                        className={cn(
                          "block w-full rounded-2xl border px-3 py-2.5 text-left transition",
                          row.id === selectedId
                            ? "border-[#d9c9ef] bg-[#f5f1fb]"
                            : "border-[#f0e6e0] bg-white hover:border-[#e3d5ef] hover:bg-[#fdfaff]",
                        )}
                      >
                        {/* 1줄: 날짜·시간 | 상태 — 내용은 아래 전체 폭을 쓴다 */}
                        <span className="flex items-center gap-2">
                          <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="body-text font-semibold text-[#2d2928]">
                              {formatMonthDayWithWeekday(row.class_date)}
                            </span>
                            {time ? (
                              <span className="secondary-text tabular-nums text-[#8a7b77]">{time}</span>
                            ) : null}
                          </span>
                          <DailyLogStatusBadge status={row.status} />
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#c9b6bd]" aria-hidden />
                        </span>
                        {title ? (
                          <span className="secondary-text mt-0.5 block truncate font-medium text-[#5a4f4f]">
                            {title}
                          </span>
                        ) : null}
                        {/* 진도 미리보기: 교재/학교 칩 + 내용 (교재 정보 없는 옛 기록은 내용만) */}
                        <span className="mt-2 block space-y-1.5">
                          {items.length === 0 ? (
                            <span className="secondary-text block text-[#a79996]">기록된 진도가 없어요.</span>
                          ) : (
                            items.slice(0, LIST_PREVIEW_SECTION_LIMIT).map((item) => (
                              <span key={item.key} className="block min-w-0">
                                {item.context ? (
                                  <ContextChip item={item.context} />
                                ) : items.length > 1 ? (
                                  <span className="secondary-text block font-semibold text-[#8a7b77]">기타 메모</span>
                                ) : null}
                                <span
                                  className={cn(
                                    "secondary-text line-clamp-2 block whitespace-pre-line break-words text-[#4f4747]",
                                    item.context && "mt-0.5",
                                  )}
                                >
                                  {item.text}
                                </span>
                              </span>
                            ))
                          )}
                          {items.length > LIST_PREVIEW_SECTION_LIMIT ? (
                            <span className="caption-text block text-[#8a7b77]">
                              외 {items.length - LIST_PREVIEW_SECTION_LIMIT}개 더
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {/* 4개 이상일 때만: 숨긴(로드된) 개수와 함께 펴기 — 사용자가 누르기 전까지
                4번째 이후는 렌더하지 않는다 (자동 펼침 없음, keyboard focus 대상도 아님) */}
            {preview.showExpand ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3 w-full gap-1"
                aria-expanded={false}
                aria-controls="lesson-history-list"
                onClick={() => setShowOlder(true)}
              >
                <ChevronDown className="h-4 w-4" aria-hidden /> 이전 기록 펴기 (
                {preview.hiddenCount})
              </Button>
            ) : null}
            {/* 서버 페이지네이션(더 보기)은 기존 그대로 — 접힘 중에는 로드해도 숨겨질 뿐이라
                펼친 상태(또는 로드된 기록이 3개 이하인 예외)에서만 노출한다 */}
            {hasMore && (showOlder || rows.length <= RECENT_VISIBLE_COUNT) ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3 w-full"
                disabled={isPending}
                onClick={loadMore}
              >
                {isPending ? "불러오는 중..." : "이전 기록 더 보기"}
              </Button>
            ) : null}
            {preview.showCollapse ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-3 w-full gap-1"
                aria-expanded
                aria-controls="lesson-history-list"
                onClick={() => setShowOlder(false)}
              >
                <ChevronUp className="h-4 w-4" aria-hidden /> 이전 기록 접기
              </Button>
            ) : null}
          </>
        ) : selected ? (
          <div className="space-y-4">
            <button
              type="button"
              onClick={mode === "edit" ? () => withEditGuard(() => setMode("detail")) : backToList}
              className="flex items-center gap-1.5 text-sm font-medium text-[#8a7b77] transition hover:text-[#564d4d]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
              {mode === "edit" ? "기록 보기로 돌아가기" : "이전 수업 기록"}
            </button>

            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="card-title text-[#2d2928]">
                  {formatKoreanDate(selected.class_date, true)}
                </span>
                {timeOf(selected.class_date) ? (
                  <span className="secondary-text tabular-nums text-[#8a7b77]">
                    {timeOf(selected.class_date)}
                  </span>
                ) : null}
                <DailyLogStatusBadge status={selected.status} />
              </div>
              {mode === "detail" && selected.title?.trim() ? (
                <div className="body-text mt-0.5 break-words font-medium text-[#5a4f4f]">
                  {selected.title}
                </div>
              ) : null}
            </div>

            {mode === "detail" ? (
              <>
                {detailView ? (
                  <div className="space-y-3">
                    <Zone tone="progress" icon={BookOpen} title="공통 진도">
                      <SavedLessonSections
                        school={selected.school_progress}
                        textbook={selected.textbook_progress}
                        raw={
                          detailView.progressRaw ||
                          (detailView.hasStructuredProgress ? "" : "기록된 진도가 없어요.")
                        }
                      />
                    </Zone>

                    {detailView.assignments.length > 0 || detailView.showHomeworkText ? (
                      <Zone
                        tone="homework"
                        icon={NotebookTabs}
                        title="오늘 숙제"
                        meta={
                          detailView.assignments.length > 0
                            ? `${detailView.assignments.length}개`
                            : selected.homework_due_date
                              ? formatKoreanDate(selected.homework_due_date)
                              : null
                        }
                      >
                        <MixedContextList
                          items={detailView.assignments}
                          renderItem={(hw) => (
                            <div className="min-w-0">
                              <div className="secondary-text font-semibold text-[#ad8c53]">
                                {formatKoreanDate(hw.due_date)}까지
                              </div>
                              <HomeworkItemBody item={hw} className="mt-1" />
                            </div>
                          )}
                        />
                        {detailView.showHomeworkText ? (
                          <div className={cn(detailView.assignments.length > 0 && "mt-3")}>
                            {detailView.assignments.length > 0 ? (
                              <div className="secondary-text font-semibold text-[#94702f]">
                                숙제 메모
                                {selected.homework_due_date
                                  ? ` · ${formatKoreanDate(selected.homework_due_date)}`
                                  : ""}
                              </div>
                            ) : null}
                            <div className="body-text whitespace-pre-line break-words">
                              {selected.homework}
                            </div>
                          </div>
                        ) : null}
                      </Zone>
                    ) : null}

                    {detailView.hasPlan ? (
                      <Zone
                        tone="plan"
                        icon={CircleArrowRight}
                        title="다음 수업 계획"
                        meta={selected.next_plan_date ? formatKoreanDate(selected.next_plan_date) : null}
                      >
                        <SavedLessonSections
                          school={selected.school_plans}
                          textbook={selected.textbook_plans}
                          raw={selected.next_lesson_plan}
                        />
                      </Zone>
                    ) : null}

                    {selected.memo?.trim() ? (
                      <Zone tone="memo" icon={StickyNote} title="수업 메모">
                        <div className="body-text whitespace-pre-line break-words">{selected.memo}</div>
                      </Zone>
                    ) : null}

                    {detailView.hasReflection ? (
                      <Zone tone="reflection" icon={Lightbulb} title="수업 회고">
                        <div className="space-y-2.5">
                          <SubSection
                            label="잘된 점"
                            labelClassName="text-[#3e7d6b]"
                            value={selected.reflection_good}
                          />
                          <SubSection
                            label="아쉬웠던 점"
                            labelClassName="text-[#8a5d52]"
                            value={selected.reflection_hard}
                          />
                          <SubSection
                            label="다음에 다르게"
                            labelClassName="text-[#5c4ca8]"
                            value={selected.reflection_next}
                          />
                        </div>
                      </Zone>
                    ) : null}
                  </div>
                ) : null}

                {/* 학생 기록: 펼칠 때만 batch 조회 (lazy) */}
                <div className="rounded-2xl border border-[#f0e6e0] bg-white px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="section-title flex items-center gap-1.5 text-[#4d3a3a]">
                      <Users className="h-4 w-4 shrink-0 text-[#8a7b77]" aria-hidden />
                      학생 기록
                      <span className="secondary-text font-normal text-[#8a7b77]">
                        · {selected.studentCount}명
                      </span>
                    </span>
                    {!recordsOpen ? (
                      <Button type="button" variant="ghost" size="sm" onClick={loadRecords}>
                        펼쳐보기
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setRecordsOpen(false)}
                      >
                        접기
                      </Button>
                    )}
                  </div>
                  {recordsOpen ? (
                    recordsError ? (
                      <p className="mt-2 text-sm text-[#a05252]">{recordsError}</p>
                    ) : !recordsCache[selected.id] ? (
                      <p className="mt-2 text-sm text-[#8a7b77]">불러오는 중...</p>
                    ) : (
                      <ul className="mt-2 space-y-2.5">
                        {recordsCache[selected.id].records.map((record) => {
                          const chips = [
                            record.homework_status
                              ? {
                                  label: `숙제 ${homeworkStatusLabels[record.homework_status]}`,
                                  warn: record.homework_status !== "completed",
                                }
                              : null,
                            record.vocab_correct !== null ? { label: `단어 ${record.vocab_correct}` } : null,
                            record.vocab_retest ? { label: "재시험", warn: true } : null,
                            record.focus_level
                              ? {
                                  label: `집중 ${focusLevelLabels[record.focus_level]}`,
                                  warn: record.focus_level === "distracted",
                                }
                              : null,
                            record.participation_level
                              ? {
                                  label: `참여 ${participationLevelLabels[record.participation_level]}`,
                                  warn: record.participation_level === "passive",
                                }
                              : null,
                            record.question_level
                              ? { label: `질문 ${questionLevelLabels[record.question_level]}` }
                              : null,
                            record.kindness_level
                              ? {
                                  label: `배려 ${kindnessLevelLabels[record.kindness_level]}`,
                                  warn: record.kindness_level === "poor",
                                }
                              : null,
                            record.effort_level
                              ? {
                                  label: `노력 ${effortLevelLabels[record.effort_level]}`,
                                  warn: record.effort_level === "low",
                                }
                              : null,
                          ].filter((chip): chip is RecordChip => Boolean(chip));
                          const praises = recordsCache[selected.id].praises.filter(
                            (praise) => praise.student_id === record.student_id && praise.comment,
                          );

                          return (
                            <li key={record.id} className="rounded-xl bg-[#fbf8f4] px-3 py-2.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="body-text font-semibold text-[#2d2928]">
                                  {record.student?.name ?? "학생"}
                                </span>
                                <AttendanceBadge status={record.attendance} />
                              </div>
                              {chips.length > 0 ? (
                                <ul className="mt-1.5 flex flex-wrap gap-1" aria-label="수업 평가">
                                  {chips.map((chip) => (
                                    <li
                                      key={chip.label}
                                      className={cn(
                                        "secondary-text rounded-lg px-1.5 py-0.5 ring-1 ring-inset",
                                        chip.warn
                                          ? "bg-[#fdf0ee] text-[#a05252] ring-[#f3d6d2]"
                                          : "bg-white text-[#5f5656] ring-[#eee3dc]",
                                      )}
                                    >
                                      {chip.label}
                                    </li>
                                  ))}
                                </ul>
                              ) : null}
                              {record.strengths ? (
                                <div className="secondary-text mt-1.5 whitespace-pre-line break-words text-[#4f4747]">
                                  {record.strengths}
                                </div>
                              ) : null}
                              {praises.length > 0 ? (
                                <div className="secondary-text mt-1.5 space-y-0.5">
                                  {praises.map((praise, praiseIndex) => (
                                    <div key={praiseIndex} className="break-words text-[#6d5aa8]">
                                      💜 {praise.comment}
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )
                  ) : null}
                </div>

                {/* 현재 일지에 참고하기 — DB 저장 없이 현재 작성 폼에만 값 반영 */}
                <div className="rounded-2xl border border-[#e8ddf3] bg-[#fbf8ff] px-3.5 py-3">
                  <div className="text-sm font-medium text-[#4d3a3a]">현재 일지에 참고하기</div>
                  <p className="mt-0.5 text-sm leading-5 text-[#8a7b77]">
                    교재·학교별 진도는 같은 교재·학교 칸에, 교재 정보가 없는 기록만 기타 진도 메모에
                    들어가요. 이미 쓴 내용은 지우지 않고 이어 붙여요. 저장 전까지 DB에는 반영되지 않아요.
                  </p>
                  <div className="mt-2 flex flex-col gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={planCandidatesFromRow(selected).length === 0}
                      onClick={() => requestImport(planCandidatesFromRow(selected))}
                      data-history-import="plan"
                    >
                      다음 수업 계획 → 오늘 진도
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={progressCandidatesFromRow(selected).length === 0}
                      onClick={() => requestImport(progressCandidatesFromRow(selected))}
                      data-history-import="progress"
                    >
                      그날 진도 → 오늘 진도
                    </Button>
                  </div>
                </div>

                <Button type="button" size="sm" className="w-full gap-1.5" onClick={startEdit}>
                  <Pencil className="h-3.5 w-3.5" /> 이 기록 수정하기
                </Button>
              </>
            ) : editValues ? (
              <div className="space-y-3">
                <EditField
                  label="수업 제목"
                  value={editValues.title}
                  onChange={(value) => setEditValues((prev) => prev && { ...prev, title: value })}
                />
                <EditField
                  label="공통 진도"
                  rows={5}
                  value={editValues.defaultProgress}
                  onChange={(value) =>
                    setEditValues((prev) => prev && { ...prev, defaultProgress: value })
                  }
                />
                <EditField
                  label="오늘 숙제"
                  rows={2}
                  value={editValues.homework}
                  onChange={(value) => setEditValues((prev) => prev && { ...prev, homework: value })}
                />
                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-[#7c6d69]">
                    숙제 날짜 (선택)
                  </span>
                  <input
                    type="date"
                    value={editValues.homeworkDueDate}
                    onChange={(event) =>
                      setEditValues((prev) => prev && { ...prev, homeworkDueDate: event.target.value })
                    }
                    className="w-full min-w-0 max-w-full rounded-2xl border border-[#e2d8f3] bg-white px-3 py-2 text-base outline-none focus:border-[#c9b9e8]"
                  />
                </label>
                <EditField
                  label="다음 수업 계획"
                  rows={2}
                  value={editValues.nextLessonPlan}
                  onChange={(value) =>
                    setEditValues((prev) => prev && { ...prev, nextLessonPlan: value })
                  }
                />
                <label className="block">
                  <span className="mb-1 block text-sm font-medium text-[#7c6d69]">
                    다음 수업 계획 날짜
                  </span>
                  <input
                    type="date"
                    value={editValues.nextPlanDate}
                    onChange={(event) =>
                      setEditValues((prev) => prev && { ...prev, nextPlanDate: event.target.value })
                    }
                    className="w-full min-w-0 max-w-full rounded-2xl border border-[#e2d8f3] bg-white px-3 py-2 text-base outline-none focus:border-[#c9b9e8]"
                  />
                </label>
                <EditField
                  label="수업 메모"
                  rows={2}
                  value={editValues.memo}
                  onChange={(value) => setEditValues((prev) => prev && { ...prev, memo: value })}
                />

                {editError ? (
                  <p className="rounded-2xl bg-[#fdf1f0] px-3 py-2.5 text-sm text-[#a05252]">
                    {editError}
                  </p>
                ) : null}

                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="flex-1"
                    disabled={isPending || !editDirty}
                    onClick={saveEdit}
                  >
                    {isPending ? "저장 중..." : "변경사항 저장"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => withEditGuard(() => setMode("detail"))}
                  >
                    취소
                  </Button>
                </div>

                <p className="text-sm leading-5 text-[#8a7b77]">
                  출결·학생 평가·칭찬 수정은{" "}
                  <Link
                    href={`/daily-logs/${selected.id}/edit`}
                    target="_blank"
                    className="inline-flex items-center gap-0.5 font-medium text-[#6d5aa8] underline underline-offset-2"
                  >
                    전체 수정 화면 <SquareArrowOutUpRight className="h-3 w-3" aria-hidden />
                  </Link>
                  에서 할 수 있어요. 새 탭으로 열려 현재 작성 내용은 그대로 유지돼요.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <HistoryImportContext.Provider value={importContext}>
      <HistoryDrawerContext.Provider value={openDrawer}>
      <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start xl:gap-6">
        <div className="min-w-0">
          {/* [이전 수업 기록] 열기 버튼은 lead 안 제목 줄(LessonHistoryToggle)에 있다 */}
          {lead}
          {children}
        </div>

        {/* xl 미만 drawer backdrop */}
        {open ? (
          <div
            aria-hidden
            className="fixed inset-0 z-[55] bg-[#2b2323]/25 xl:hidden"
            onClick={closeDrawer}
          />
        ) : null}

        {/* 단일 패널 인스턴스: xl 이상 persistent / 미만 우측 drawer (state 공유).
            높이 체인: aside(max-h 100dvh-3rem 또는 inset-y-0, flex-col) → panelBody(min-h-0 flex-1 flex-col)
            → 헤더 shrink-0 + scroll region(min-h-0 flex-1 overflow-y-auto). 퍼센트 높이(h-full)는
            max-height만 있는 부모에서 auto로 풀려 스크롤이 생기지 않으므로 쓰지 않는다. */}
        <aside
          aria-label="이전 수업 기록"
          className={cn(
            "xl:sticky xl:top-6 xl:flex xl:max-h-[calc(100dvh-3rem)] xl:flex-col xl:overflow-hidden xl:rounded-3xl xl:border xl:border-[#efe4dc] xl:bg-[#fffdfb] xl:p-4 xl:shadow-[0_1px_3px_rgba(0,0,0,0.05)]",
            open
              ? "max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-[60] max-xl:flex max-xl:w-[min(430px,94vw)] max-xl:flex-col max-xl:overflow-hidden max-xl:border-l max-xl:border-[#efe4dc] max-xl:bg-[#fffdfb] max-xl:p-4 max-xl:pb-[max(1rem,env(safe-area-inset-bottom))] max-xl:shadow-[-16px_0_44px_rgba(60,48,90,0.2)] md:max-xl:w-[min(560px,52vw)]"
              : "max-xl:hidden",
          )}
        >
          {panelBody}
        </aside>
      </div>

      <ConfirmDiscardDialog
        open={pendingDiscard !== null}
        onKeepEditing={() => setPendingDiscard(null)}
        onDiscard={() => {
          const action = pendingDiscard;
          setPendingDiscard(null);
          setEditValues(null);
          setEditSnapshot(null);
          setMode("detail");
          action?.();
        }}
      />
      </HistoryDrawerContext.Provider>
    </HistoryImportContext.Provider>
  );
}
