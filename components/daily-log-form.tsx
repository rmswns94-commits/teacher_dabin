"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  BookOpen,
  History,
  CalendarCheck,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleArrowRight,
  CircleCheck,
  CircleX,
  Cloud,
  Clock3,
  DoorOpen,
  NotebookPen,
  NotebookTabs,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MakeupStatusBadge } from "@/components/status-badge";
import { useHistoryImport } from "@/components/lesson-history-panel";
import { registerDirtyCheck } from "@/components/unsaved-guard";
import { ManualTextbookProgress } from "@/components/manual-textbook-progress";
import { manualProgressSections, restoreManualProgress, type ManualProgressItem } from "@/lib/manual-progress";
import {
  PreviousLessonImportDialog,
  type ImportSelection,
} from "@/components/previous-lesson-import";
import { getLessonImportCandidatesAction } from "@/app/daily-logs/import-actions";
import {
  applyTextbookPlanToManualProgress,
  classifyHomeworkImports,
  classifyPlanImports,
  classifyTaskImports,
  mergeImportedPlanText,
  type ClassifiedPlan,
  type ImportPlanCandidate,
  type LessonImportCandidates,
} from "@/lib/lesson-import";
import {
  buildTextbookSectionsText,
  formatTextbookLinked,
  joinDerivedText,
  sectionDisplayName,
  type ContextSection,
} from "@/lib/textbooks";
import {
  examTargetToken,
  formatScopeToken,
  parseScopeToken,
  scopeToken,
  uniqueSchoolGradeScopes,
  type ExamTarget,
} from "@/lib/school-scope";
import { buildHomeworkShareText, shareableHomework } from "@/lib/homework-share";
import { hasShareableContextSection } from "@/lib/lesson-share";
import { LessonShareDialog } from "@/components/lesson-share-dialog";
import {
  DAILY_LOG_ANCHOR_CLASS,
  DAILY_LOG_NAV_SECTIONS,
  DailyLogSectionNav,
  scrollToDailyLogAnchor,
  studentCardAnchorId,
  type DailyLogNavStudent,
} from "@/components/daily-log-section-nav";
import { completionReminders } from "@/lib/daily-log-completeness";
import {
  activeTargetScopes,
  classifyStudentsByExamTarget,
  mixedItemSection,
  resolveProgressMode,
  scopedMissedProgressCandidate,
  sectionForStudent,
  studentsOfScope,
} from "@/lib/progress-mode";
import {
  autosaveDailyLogDraftAction,
  discardDailyLogDraftAction,
  saveDailyLogAction,
} from "@/app/daily-logs/actions";
import { createStudentWeaknessAction } from "@/app/students/weakness-actions";
import { WeaknessFormDialog, type WeaknessFormValues } from "@/components/weakness-form-dialog";
import {
  IMPROVEMENT_PRESETS,
  PRAISE_PRESETS,
  addNoteItem,
  joinNoteItems,
  parseNoteItems,
  toggleNoteItem,
} from "@/lib/constants/lesson-comments";
import { DragGrip, dialogDragHandleClass, useDraggableDialog } from "@/components/ui/draggable-dialog";
import {
  applyBulkEvaluation,
  bulkUnevaluatedTargets,
  type BulkEvaluationField,
} from "@/lib/bulk-evaluation";
import { buildStudentHomeworkItems } from "@/lib/homework-multi-assign";
import {
  collapsedStudentsKey,
  getCollapsedStudentsServerSnapshot,
  getCollapsedStudentsSnapshot,
  parseCollapsedIds,
  subscribeCollapsedStudents,
  toggleCollapsedId,
  writeCollapsedStudents,
} from "@/lib/collapsed-students";
import { addDaysStr } from "@/lib/calendar";
import { formatKoreanDate, formatShortDateWithWeekday } from "@/lib/dates";
import {
  hasMeaningfulPreviousEvaluation,
  previousEvaluationByStudent,
  previousEvaluationChips,
  previousEvaluationMemo,
  type PreviousEvaluationEntry,
} from "@/lib/previous-evaluation";
import { sortByKoreanName } from "@/lib/korean-sort";
import { nextClassDateAfter } from "@/lib/schedule";
import { vocabWordKey } from "@/lib/vocab";
import { digitsOnly, isComposingEvent } from "@/lib/numeric-input";
import { previewVocabularyStreak, type VocabularyStreakPreview } from "@/lib/vocabulary-streak";
import {
  ASSESSMENT_CATEGORIES,
  DEFAULT_MAX_SCORE,
  SCORING_MODES,
  TOP_RANK_EMOJI,
  assessmentMeta,
  assessmentResultIssue,
  assessmentScale,
  calculateAssessmentRanks,
  assessmentOrdinals,
  assessmentPercentRaw,
  decimalInputText,
  newAssessmentId,
  parseAssessmentResult,
  restoreAssessmentDrafts,
  restoreScoreInputs,
  type AssessmentCategory,
  type AssessmentDraft,
  type AssessmentScoringMode,
  type ScoreInput,
  type ScoreInputs,
} from "@/lib/assessments";
import { currentEpochMs } from "@/lib/todo-window";
import {
  effortLevelLabels,
  effortLevelValues,
  focusLevelLabels,
  focusLevelValues,
  homeworkStatusLabels,
  homeworkStatusValues,
  kindnessLevelLabels,
  kindnessLevelValues,
  participationLevelLabels,
  participationLevelValues,
  questionLevelLabels,
  questionLevelValues,
} from "@/lib/elementary";
import { gradeDisplay, gradeValues } from "@/lib/grades";
import type { AttendanceStatus, StudentGrade } from "@/lib/supabase/types";
import { normalizeAttendanceReason } from "@/lib/attendance";
import { cn } from "@/lib/utils";

export type DailyLogFormStudent = {
  studentId: string;
  name: string;
  grade: StudentGrade;
  // 학생 정보의 학교 (시험 기간 [전체 학생에게 적용]의 학교 매칭용 — 표시는 저장 snapshot 기준)
  school?: string | null;
  entry?: {
    attendance: AttendanceStatus;
    attendanceReason?: string;
    progress: string;
    strengths: string;
    improvements: string;
    memo: string;
    homeworkStatus?: string;
    onlineReviewCompleted?: boolean | null;
    // 오늘 시험별 결과 (key = 시험 id — 같은 종류 시험이 여러 개여도 독립)
    assessmentScores?: ScoreInputs;
    focusLevel?: string;
    participationLevel?: string;
    questionLevel?: string;
    kindnessLevel?: string;
    effortLevel?: string;
    parentNote?: string;
  };
  vocabMistakes?: string[];
  praiseComments?: string[];
  // 이 일지에서 등록한 약점(복습) 노트 제목 — 보완 영역에 읽기 전용 표시 (student_weaknesses, 수정 화면만)
  weaknessNotes?: string[];
  makeup?: {
    status: "required" | "scheduled" | "completed" | "cancelled";
    scheduledDate: string;
    missedProgress: string;
  } | null;
};

type EntryState = {
  attendance: AttendanceStatus;
  // 출결 사유 (선택) — 상태 버튼을 잠깐 바꿔도 로컬에서는 유지되고, 저장 시 출석이면 서버가 비운다
  attendanceReason: string;
  progress: string;
  strengths: string;
  improvements: string;
  memo: string;
  missedProgress: string;
  needsMakeup: boolean;
  makeupScheduledDate: string;
  makeupCompleted: boolean;
  homeworkStatus: string;
  onlineReviewCompleted: boolean | null;
  vocabMistakes: string[];
  // 오늘 시험별 결과 — key = 시험 id (category/순서가 아니라 id로 연결). 오늘 시험 [일괄 입력]과 학생 카드가 같은 state를 쓴다.
  assessmentScores: ScoreInputs;
  focusLevel: string;
  participationLevel: string;
  questionLevel: string;
  kindnessLevel: string;
  effortLevel: string;
  parentNoteNeeded: boolean;
  parentNote: string;
  praiseComments: string[];
};

function initEntry(student: DailyLogFormStudent): EntryState {
  const makeup = student.makeup ?? null;
  const makeupOpen = makeup?.status === "required" || makeup?.status === "scheduled";

  return {
    attendance: student.entry?.attendance ?? "present",
    attendanceReason: student.entry?.attendanceReason ?? "",
    progress: student.entry?.progress ?? "",
    strengths: student.entry?.strengths ?? "",
    improvements: student.entry?.improvements ?? "",
    memo: student.entry?.memo ?? "",
    missedProgress: makeup?.missedProgress ?? "",
    needsMakeup: makeupOpen || makeup?.status === "completed",
    makeupScheduledDate: makeupOpen ? makeup?.scheduledDate ?? "" : "",
    makeupCompleted: makeup?.status === "completed",
    homeworkStatus: student.entry?.homeworkStatus ?? "",
    onlineReviewCompleted: student.entry?.onlineReviewCompleted ?? null,
    vocabMistakes: student.vocabMistakes ?? [],
    assessmentScores: student.entry?.assessmentScores ?? {},
    focusLevel: student.entry?.focusLevel ?? "",
    participationLevel: student.entry?.participationLevel ?? "",
    questionLevel: student.entry?.questionLevel ?? "",
    kindnessLevel: student.entry?.kindnessLevel ?? "",
    effortLevel: student.entry?.effortLevel ?? "",
    parentNoteNeeded: Boolean(student.entry?.parentNote),
    parentNote: student.entry?.parentNote ?? "",
    praiseComments: student.praiseComments ?? [],
  };
}

// draft entry 복원 — 이전 draft의 단일 시험 필드(vocabCorrect/vocabRetest/assessmentResults)는 시험 id 기준 점수로 변환
function mergeRestoredEntry(base: EntryState, saved: unknown): EntryState {
  const {
    vocabCorrect,
    vocabRetest,
    assessmentResults,
    assessmentScores,
    ...rest
  } = saved as Partial<EntryState> & { vocabCorrect?: unknown; vocabRetest?: unknown; assessmentResults?: unknown };
  const scores = restoreScoreInputs({ assessmentScores, vocabCorrect, vocabRetest, assessmentResults });
  return { ...base, ...rest, assessmentScores: scores ?? base.assessmentScores };
}

// 숫자 전용 필드의 IME-safe onChange (digitsOnly/isComposingEvent — lib/numeric-input 공용)

// 학생 평가 일괄 입력 대상 — 실제 존재하는 카드 평가 컨트롤 전부
// (숙제/온라인 복습/집중/참여/질문/배려/노력). value/label은 기존 enum·라벨 단일
// 소스(lib/elementary) 재사용, 온라인 복습만 boolean(true=완료, null만 미평가 — false 보존).
// 출결은 폼 기본값이 "출석"이라 미평가 상태가 없어 bulk 대상이 아니고,
// 코멘트/칭찬(개별 텍스트)도 제외한다. particle은 한국어 조사(숙제를/집중을, 완료로/좋음으로).
const BULK_EVALUATION_ACTIONS: readonly {
  field: BulkEvaluationField;
  group: string;
  objectParticle: string;
  value: string | boolean;
  valueLabel: string;
  toParticle: string;
}[] = [
  {
    field: "homeworkStatus",
    group: "숙제",
    objectParticle: "를",
    value: "completed",
    valueLabel: homeworkStatusLabels.completed,
    toParticle: "로",
  },
  {
    field: "onlineReviewCompleted",
    group: "온라인 복습",
    objectParticle: "을",
    value: true,
    valueLabel: "완료",
    toParticle: "로",
  },
  {
    field: "focusLevel",
    group: "집중",
    objectParticle: "을",
    value: "good",
    valueLabel: focusLevelLabels.good,
    toParticle: "으로",
  },
  {
    field: "participationLevel",
    group: "참여",
    objectParticle: "를",
    value: "active",
    valueLabel: participationLevelLabels.active,
    toParticle: "으로",
  },
  {
    field: "questionLevel",
    group: "질문",
    objectParticle: "을",
    value: "high",
    valueLabel: questionLevelLabels.high,
    toParticle: "으로",
  },
  {
    field: "kindnessLevel",
    group: "배려",
    objectParticle: "를",
    value: "good",
    valueLabel: kindnessLevelLabels.good,
    toParticle: "으로",
  },
  {
    field: "effortLevel",
    group: "노력",
    objectParticle: "을",
    value: "high",
    valueLabel: effortLevelLabels.high,
    toParticle: "으로",
  },
];

// 자동 임시저장 주기 (final 저장과 별개 — background 보호용)
const DAILY_LOG_AUTOSAVE_INTERVAL_MS = 60_000;

// iPad Safari/PWA가 문서를 강제 reload(process eviction)한 직후의 복구용:
// 이 시간 안에 저장된 draft는 같은 작성 세션으로 보고 자동 복원한다.
// 더 오래된 draft는 자동 반영하지 않고 복구 배너로 선택하게 한다.
const AUTO_RESTORE_WINDOW_MS = 10 * 60_000;

type DraftPayload = {
  classDate: string;
  title: string;
  defaultProgress: string;
  memo: string;
  homework: string;
  homeworkDueDate: string;
  // 오늘 숙제(구조화) — draft 단계에서는 payload에만 유지 (row 생성 없음)
  homeworkAssignments: {
    id: string | null;
    content: string;
    dueDate: string;
    textbook: string;
    school: string;
    // 학교 context의 학년 scope — "" = legacy 학교 전체
    grade: string;
    // 숙제 대상 학생 id — "" = 공통 (draft에도 그대로 실려 복원된다)
    assignedStudentId: string;
  }[];
  nextLessonPlan: string;
  nextPlanDate: string;
  // 교재별 진도/다음 수업 계획 — [{ name, text }] (내용 있는 교재만)
  textbookProgress: { name: string; text: string }[];
  // Mixed editor draft only: includes pending rows and stable local identity.
  manualTextbookProgress?: ManualProgressItem[];
  textbookPlans: { name: string; text: string }[];
  manualTextbookPlans?: ManualProgressItem[];
  // 학교 context 진도/다음 수업 계획 (시험 기간 ON — name=학교명, grade=학년 scope)
  schoolProgress: ContextSection[];
  schoolPlans: ContextSection[];
  // 해야 할 일 다중 항목 (공용 Todo 연결) — draft 단계에서는 payload에만 유지 (Todo 생성 없음).
  // 이전 draft의 단일 taskContent/taskDate/taskTextbook은 복원 시 항목 1개로 변환된다.
  tasks: { id: string; textbook: string; school: string; grade: string; content: string; dueDate: string }[];
  // 오늘 시험 목록 (추가한 순서, stable id). 이전 draft의 vocabTotal/assessmentTotals는 복원 시 목록으로 변환된다.
  assessments: AssessmentDraft[];
  reflectionGood: string;
  reflectionHard: string;
  reflectionNext: string;
  entries: Record<string, EntryState>;
};

// 오늘 숙제 폼 항목 — key는 React 렌더용 안정 identity (삭제/재정렬에도 값이 섞이지 않게),
// id는 저장된 row id (수정 sync용, 새 항목은 null). 저장/스냅샷에는 key를 싣지 않는다.
// textbook: 연결 교재 이름 (""=없음) / school: 시험 기간 ON 당시 학교 context (배타적)
type AssignmentItem = {
  key: string;
  id: string | null;
  content: string;
  dueDate: string;
  textbook: string;
  school: string;
  // 학교 context의 학년 scope — "" = legacy 학교 전체 (school과 한 쌍)
  grade: string;
  // 숙제 대상: "" = 공통, 그 외 = 학생 id (이름이 아니라 id가 identity)
  assignedStudentId: string;
  // mixed 모드 구획 표시(시험/일반) — 클라이언트/draft 전용, DB row에는 저장하지 않는다.
  // 저장된 항목은 school/textbook 저장 필드로 구획을 파생한다 (mixedItemSection).
  section?: "exam" | "regular";
};

// 저장/draft에 남은 grade 값 정규화 — 알 수 없는 값은 legacy(빈 값)로만 읽는다 (추측 금지)
function restoredGrade(value: unknown): string {
  return typeof value === "string" && (gradeValues as readonly string[]).includes(value) ? value : "";
}

function restoredAssignments(value: unknown): AssignmentItem[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value
    .filter(
      (
        item,
      ): item is {
        id?: unknown;
        content: string;
        dueDate: string;
        textbook?: unknown;
        school?: unknown;
        assignedStudentId?: unknown;
      } =>
        Boolean(item) &&
        typeof (item as { content?: unknown }).content === "string" &&
        typeof (item as { dueDate?: unknown }).dueDate === "string",
    )
    .map((item) => ({
      key: globalThis.crypto.randomUUID(),
      id: typeof item.id === "string" ? item.id : null,
      content: item.content,
      dueDate: item.dueDate,
      textbook: typeof item.textbook === "string" ? item.textbook : "",
      school: typeof item.school === "string" ? item.school : "",
      grade: restoredGrade((item as { grade?: unknown }).grade),
      assignedStudentId: typeof item.assignedStudentId === "string" ? item.assignedStudentId : "",
      // 구형 draft에는 없는 필드 — 없으면 저장 필드로 파생 (자동 변환 없음)
      ...(() => {
        const section = (item as { section?: unknown }).section;
        return section === "exam" || section === "regular" ? { section } : {};
      })(),
    }));
}

// 해야 할 일 폼 항목 — key는 렌더용, id는 stable task id (Todo 소유 identity — index 아님)
type TaskFormItem = {
  key: string;
  id: string;
  textbook: string;
  school: string;
  // 학교 context의 학년 scope — "" = legacy 학교 전체
  grade: string;
  content: string;
  dueDate: string;
  // mixed 모드 구획 표시 — 숙제와 동일한 클라이언트/draft 전용 필드 (Todo/일지 저장에는 미포함)
  section?: "exam" | "regular";
};

function restoredTasks(value: unknown): TaskFormItem[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value
    .filter(
      (item): item is { id: string; textbook?: unknown; school?: unknown; content: string; dueDate?: unknown } =>
        Boolean(item) &&
        typeof (item as { id?: unknown }).id === "string" &&
        typeof (item as { content?: unknown }).content === "string",
    )
    .map((item) => ({
      key: globalThis.crypto.randomUUID(),
      id: item.id,
      textbook: typeof item.textbook === "string" ? item.textbook : "",
      school: typeof item.school === "string" ? item.school : "",
      grade: restoredGrade((item as { grade?: unknown }).grade),
      content: item.content,
      dueDate: typeof item.dueDate === "string" ? item.dueDate : "",
      ...(() => {
        const section = (item as { section?: unknown }).section;
        return section === "exam" || section === "regular" ? { section } : {};
      })(),
    }));
}

// legacy 단일 해야 할 일 → 항목 1개 (id "legacy" — 기존 Todo id를 계승해 duplicate 방지)
function legacyTaskItem(content: string, dueDate: string, textbook: string): TaskFormItem[] {
  return content.trim()
    ? [{ key: globalThis.crypto.randomUUID(), id: "legacy", textbook, school: "", grade: "", content, dueDate }]
    : [];
}

// 학교 context 섹션([{name, grade?, text}]) 복원 → scope token → text map.
// grade 없는 항목(legacy 기록/구형 draft)은 학교 이름 token으로 — "학교 전체" 의미 그대로
// 보존하고, 학년으로의 전환은 사용자가 섹션의 [학년 지정]으로 직접 한다 (추측 변환 금지).
function restoredSchoolSections(value: unknown): Record<string, string> | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const map: Record<string, string> = {};
  for (const item of value) {
    if (
      item &&
      typeof (item as { name?: unknown }).name === "string" &&
      typeof (item as { text?: unknown }).text === "string"
    ) {
      const token = scopeToken(
        (item as { name: string }).name,
        restoredGrade((item as { grade?: unknown }).grade) || null,
      );
      map[token] = (item as { text: string }).text;
    }
  }
  return map;
}

// scope token → text map을 저장용 섹션 배열로 (내용 있는 것만, school/grade 분리 저장)
function schoolSectionsFromMap(map: Record<string, string>, trim = false): ContextSection[] {
  return Object.keys(map)
    .filter((token) => (map[token] ?? "").trim())
    .map((token) => {
      const { school, grade } = parseScopeToken(token);
      return { name: school, ...(grade ? { grade } : {}), text: trim ? map[token].trim() : map[token] };
    });
}

// 교재별 섹션([{name,text}]) 복원 → name→text map (알 수 없는 형태는 null)
function restoredSections(value: unknown): Record<string, string> | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const map: Record<string, string> = {};
  for (const item of value) {
    if (
      item &&
      typeof (item as { name?: unknown }).name === "string" &&
      typeof (item as { text?: unknown }).text === "string"
    ) {
      map[(item as { name: string }).name] = (item as { text: string }).text;
    }
  }
  return map;
}

// 시험 1개의 학생 점수 입력 — 맞은 개수 / 총 문항 · %, 재시험 필요. 학생 카드와 오늘 시험 [일괄 입력]이 같은 컴포넌트·같은 state.
// 빈 값 = 미입력(null), 0 = 0점. 총 문항을 넘으면 값을 바꾸지 않고(조용한 보정 없음) 오류만 보여준다.
// 월말평가는 시험의 입력 방식(개수/점수)에 맞는 문구로 보이고, 소수 첫째 자리까지 받는다 (decimal 키보드).
// 입력 중인 "92." 는 그대로 두고, 형식/범위는 저장과 같은 parseAssessmentResult 기준으로 안내만 한다.
function AssessmentScoreInput({
  studentName,
  assessment,
  name,
  label,
  value,
  onChange,
  streak = null,
  finalized = false,
  rank = null,
}: {
  studentName: string;
  assessment: AssessmentDraft;
  name: string; // 단어시험 / 단어시험 2
  label?: string; // 시험 1 · 20문제
  value: ScoreInput;
  onChange: (next: ScoreInput) => void;
  // 단어시험 연속 만점 미리보기 (이 수업 이전 streak + 지금 입력) — 단어시험에만
  streak?: VocabularyStreakPreview | null;
  // 이미 완료된 일지 수정 중 (저장 전 안내 문구만 다르다)
  finalized?: boolean;
  // 월말평가 자동 석차 (맞은 개수에서 계산한 파생 값 — 입력/수정 불가). 미입력이면 null
  rank?: number | null;
}) {
  const meta = assessmentMeta(assessment.category);
  const total = assessment.total.trim();
  const scale = assessmentScale(assessment);
  const issue = assessmentResultIssue(value.correct, assessment);
  const parsed = parseAssessmentResult(value.correct, assessment);
  const resultValue = parsed.ok ? parsed.value : null;
  const percent =
    resultValue !== null && total && assessment.scoring === "count" ? assessmentPercentRaw(resultValue, Number(total)) : null;
  const clean = meta.decimalResults ? decimalInputText : digitsOnly;
  return (
    <div role="group" aria-label={`${studentName} ${name}`} data-assessment-input={assessment.id} className="min-w-0">
      {label ? <div className="mb-1 text-xs font-medium text-[#7b746f]">{label}</div> : null}
      <div className="flex flex-wrap items-center gap-2">
        {meta.scoringModes ? <span className="text-sm text-[#564d4d]">{scale.valueLabel}</span> : null}
        <input
          inputMode={meta.decimalResults ? "decimal" : "numeric"}
          value={value.correct}
          onChange={(event) =>
            onChange({
              ...value,
              correct: isComposingEvent(event) ? event.target.value : clean(event.target.value),
            })
          }
          onCompositionEnd={(event) => onChange({ ...value, correct: clean(event.currentTarget.value) })}
          className={cn(
            "rounded-xl border bg-white px-2 py-1.5 text-center text-base tabular-nums outline-none",
            meta.decimalResults ? "w-16" : "w-14",
            issue ? "border-[#e8b4ad] focus:border-[#d98c82]" : "border-[#ece0db] focus:border-[#c9b9e8]",
          )}
          placeholder="-"
          aria-label={`${studentName} ${name} ${scale.valueLabel}`}
          aria-invalid={Boolean(issue) || undefined}
        />
        <span className="text-sm tabular-nums text-[#7b746f]">
          / {total || "?"}
          {percent !== null ? ` · ${percent}%` : ""}
        </span>
        {meta.supportsRetest ? (
          <button
            type="button"
            aria-pressed={value.retest}
            aria-label={`${studentName} ${name} 재시험 필요`}
            onClick={() => onChange({ ...value, retest: !value.retest })}
            className={cn(
              "min-h-[38px] rounded-xl border px-2.5 py-1.5 text-sm font-medium transition",
              value.retest
                ? "border-[#d8cdf0] bg-[#f3eefc] text-[#5d4ba5]"
                : "border-[#ece0db] bg-white text-[#7c6d69] hover:bg-[#faf6f3]",
            )}
          >
            재시험 필요
          </button>
        ) : null}
      </div>
      {issue ? (
        <p role="alert" className="mt-1 text-xs text-[#b4554b]">
          {issue}
        </p>
      ) : null}
      {/* 월말평가 석차 — 반 안 같은 시험 응시자의 결과 값(맞은 개수/점수)으로 자동 계산 (읽기 전용, 저장 전에는 "현재") */}
      {meta.rankedByScore && rank ? (
        <p className="mt-1 text-sm font-semibold text-[#8a6a25]" data-assessment-rank={rank}>
          {TOP_RANK_EMOJI[rank] ? `${TOP_RANK_EMOJI[rank]} ` : ""}
          {finalized ? "" : "현재 "}
          {rank}등
        </p>
      ) : null}
      {/* 단어시험 연속 만점 — 3·5회 달성은 눈에 띄게, 1·2·4회는 작게. 5회째에는 5연속만 (3연속 재표시 없음) */}
      {streak && streak.milestone ? (
        <div
          role="status"
          data-vocab-streak={streak.milestone}
          className={cn(
            "mt-1.5 rounded-xl px-2.5 py-1.5 text-sm font-semibold",
            streak.milestone === 5 ? "bg-[#fdf3dc] text-[#8a6a25]" : "bg-[#f3eefc] text-[#5d4ba5]",
          )}
        >
          {streak.milestone === 5 ? "🏆 5연속 만점 달성!" : "✨ 3연속 만점 달성!"}
          <span className="ml-1.5 text-xs font-normal opacity-80">
            {finalized ? "성장노트에 반영돼요" : "수업 기록을 완료하면 기록돼요"}
          </span>
        </div>
      ) : streak && streak.streak > 0 ? (
        <p className="mt-1 text-xs text-[#7b746f]" data-vocab-streak-count={streak.streak}>
          연속 만점 {streak.streak}회
        </p>
      ) : null}
    </div>
  );
}

// 칭찬/보완 기록 한 항목 — 색만이 아니라 앞의 💜/📌 제목과 "이전 기록"/"복습 노트" 글자로 구분한다.
// onRemove가 없으면 읽기 전용 (예: 즉시 저장되는 복습 노트는 학생 상세에서 관리).
function EvaluationTagChip({
  tone,
  label,
  note,
  removeLabel,
  onRemove,
}: {
  tone: "praise" | "improvement";
  label: string;
  note?: string;
  removeLabel?: string;
  onRemove?: () => void;
}) {
  return (
    <span
      data-tag-item={label}
      className={cn(
        "inline-flex max-w-full items-start gap-1 rounded-xl px-2.5 py-1 text-sm leading-5",
        tone === "praise" ? "bg-[#f6effa] text-[#7a5a92]" : "bg-[#fdf6e8] text-[#7d5f24]",
      )}
    >
      <span className="min-w-0 whitespace-pre-line break-words">
        {note ? <><span className="text-xs opacity-75">[{note}]</span>{" "}</> : null}
        {label}
      </span>
      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          onClick={onRemove}
          className="shrink-0 rounded px-0.5 opacity-70 transition hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c9b9e8]"
        >
          ✕
        </button>
      ) : null}
    </span>
  );
}

// [칭찬 한 표 +] / [약점 기록 +] 펼침 패널 — 빠른 문구(여러 개, 다시 누르면 해제) + 직접 입력.
// 직접 입력은 한글 조합 중 Enter를 추가로 보지 않는다 (IME-safe). 패널은 학생 카드 안에서만 펼쳐진다 (remount 없음).
function EvaluationTagPanel({
  kind,
  studentName,
  presets,
  selected,
  draft,
  onDraftChange,
  onToggle,
  onAdd,
  onClose,
  extra,
}: {
  kind: "praise" | "improvement";
  studentName: string;
  presets: readonly string[];
  selected: readonly string[];
  draft: string;
  onDraftChange: (value: string) => void;
  onToggle: (text: string) => void;
  onAdd: () => void;
  onClose: () => void;
  extra?: ReactNode;
}) {
  const praise = kind === "praise";
  const title = praise ? "칭찬 한 표 · 잘한 부분" : "약점 기록 · 보완할 부분";
  return (
    <div
      role="group"
      aria-label={`${studentName} ${praise ? "칭찬" : "보완"} 빠른 기록`}
      data-tag-panel={kind}
      className={cn(
        "space-y-2.5 rounded-xl border bg-white p-3",
        praise ? "border-[#e5d9f0]" : "border-[#f0e2c4]",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={cn("form-label font-semibold", praise ? "text-[#6d5aa8]" : "text-[#8a6828]")}>{title}</span>
        <button type="button" onClick={onClose} className="text-sm font-medium text-[#7c6d69] hover:underline">
          닫기
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {presets.map((preset) => {
          const on = selected.includes(preset);
          return (
            <button
              key={preset}
              type="button"
              aria-pressed={on}
              data-tag-preset={preset}
              onClick={() => onToggle(preset)}
              className={cn(
                "min-h-[38px] rounded-full border px-3 py-1 text-left text-sm transition",
                on
                  ? praise
                    ? "border-[#c9b9e8] bg-[#f3eefc] font-semibold text-[#5d4ba5]"
                    : "border-[#e6c98f] bg-[#fdf3e4] font-semibold text-[#8a6828]"
                  : "border-[#ece0db] bg-white text-[#655a56] hover:bg-[#faf6f3]",
              )}
            >
              {on ? "✓ " : "+ "}
              {preset}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              onAdd();
            }
          }}
          maxLength={120}
          className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#ece0db] bg-white px-3 py-2 text-base outline-none focus:border-[#c9b9e8]"
          placeholder={praise ? "직접 입력 (예: 오늘 문장 해석을 꼼꼼하게 했어요)" : "직접 입력 (예: 서술형 답안 연습이 필요해요)"}
          aria-label={`${studentName} ${praise ? "칭찬" : "보완"} 직접 입력`}
        />
        <button
          type="button"
          disabled={!draft.trim()}
          onClick={onAdd}
          className={cn(
            "min-h-[40px] shrink-0 rounded-xl px-4 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-40",
            praise ? "bg-[#6d5aa8] hover:bg-[#5d4ba5]" : "bg-[#a2782f] hover:bg-[#8a6828]",
          )}
        >
          추가
        </button>
      </div>
      {extra}
    </div>
  );
}

function restoredText(value: unknown, fallback: string) {
  return typeof value === "string" ? value : fallback;
}

function kstTimeLabel(iso: string) {
  const kst = new Date(Date.parse(iso) + 9 * 3_600_000);
  return `${String(kst.getUTCHours()).padStart(2, "0")}:${String(kst.getUTCMinutes()).padStart(2, "0")}`;
}

// 초등 quick check용 세그먼트 (같은 값을 다시 누르면 해제 — 미입력과 구분)
function SegmentedToggle({
  label,
  value,
  options,
  onChange,
  activeClass,
  wideLabel = false,
}: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (next: string) => void;
  activeClass: string;
  wideLabel?: boolean;
}) {
  // 라벨과 버튼을 테두리 한 칸으로 묶는다 — 여러 항목이 한 줄에 이어져도 어느 버튼이
  // 어느 항목인지 헷갈리지 않게. 고른 버튼은 진한 테두리·굵은 글씨·✓로 한눈에 보인다.
  return (
    <div
      className="flex items-center gap-2 rounded-xl border border-[#e9e3f3] bg-white py-1 pl-2.5 pr-1"
      role="group"
      aria-label={label}
    >
      <span className={cn("form-label shrink-0 font-semibold text-[#4d3a3a]", !wideLabel && "w-8")}>{label}</span>
      <div className="flex gap-1">
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(selected ? "" : option.value)}
              className={cn(
                "flex min-h-[38px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-sm transition",
                selected
                  ? cn("font-semibold", activeClass)
                  : "border-transparent font-medium text-[#6b6b74] hover:bg-[#f6f3fa]",
              )}
            >
              {selected ? <Check className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// 틀린 단어 chip 입력 — Enter 또는 [추가]로 등록, chip ✕로 삭제.
// 쉼표/줄바꿈으로 구분하면 한 번에 여러 단어가 등록된다 ("a, b, c" → chip 3개).
// 공백은 구분자가 아니다 — "give up" 같은 구동사를 한 단어로 적을 수 있게.
// 같은 시험 안 중복(대소문자/공백 무시)은 추가 시점에 조용히 걸러준다.
// IME-safe: 조합 중 Enter는 submit으로 오인하지 않는다 (한국어 입력 대비).
function VocabMistakeChips({
  studentName,
  words,
  onChange,
}: {
  studentName: string;
  words: string[];
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const add = () => {
    const incoming = draft
      .split(/[,\n·]/)
      .map((part) => part.trim().replace(/\s+/g, " "))
      // 단어당 60자 제한(검증 스키마와 동일) — 초과분은 저장에서 막히기 전에 여기서 거른다
      .filter((part) => part && part.length <= 60);

    if (incoming.length === 0) {
      return;
    }

    const next = [...words];
    const seen = new Set(words.map((existing) => vocabWordKey(existing)));

    for (const word of incoming) {
      const key = vocabWordKey(word);

      if (seen.has(key)) {
        continue;
      }

      seen.add(key);
      next.push(word);
    }

    if (next.length > words.length) {
      onChange(next);
    }

    setDraft("");
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={`${studentName} 틀린 단어`}>
      <span className="form-label w-8 shrink-0 font-semibold text-[#4d3a3a]">오답</span>
      {words.map((word) => (
        <span
          key={word}
          className="flex min-h-[34px] items-center gap-1.5 rounded-xl bg-[#f0ecfb] px-2.5 py-1 text-sm text-[#54479c]"
        >
          {word}
          <button
            type="button"
            aria-label={`${word} 오답에서 삭제`}
            onClick={() => onChange(words.filter((existing) => existing !== word))}
            className="text-[#9a8db5] transition hover:text-[#54479c]"
          >
            ✕
          </button>
        </span>
      ))}
      <input
        value={draft}
        // IME-safe: 조합 중 값 재작성 금지 — 길이 제한은 native maxLength가 담당
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (isComposingEvent(event)) {
            return;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            add();
          }
        }}
        maxLength={200}
        placeholder="틀린 단어 (쉼표로 구분)"
        // 남은 폭을 채운다 — 예전 고정 폭(w-44)에선 안내문이 "(쉼표로 여러"에서 잘렸다
        className="min-w-0 flex-1 basis-40 rounded-xl border border-[#ece0db] bg-white px-2.5 py-1.5 text-base outline-none focus:border-[#c9b9e8] sm:max-w-xs"
        aria-label={`${studentName} 틀린 단어 입력`}
      />
      <button
        type="button"
        onClick={add}
        disabled={!draft.trim()}
        className="min-h-[38px] rounded-xl border border-[#ece0db] bg-white px-2.5 py-1.5 text-sm font-medium text-[#6b6b74] transition hover:bg-[#faf6f3] disabled:opacity-60"
      >
        추가
      </button>
    </div>
  );
}

// 상단/하단 공용 저장 액션 — 새 form/state/action 없이 부모의 handler·pending을
// 그대로 받는 presentational 컴포넌트. 두 위치 모두 같은 함수 reference를 사용한다.
function SaveActions({
  isPending,
  onDraft,
  onFinal,
  middleSlot = null,
}: {
  isPending: boolean;
  onDraft: () => void;
  onFinal: () => void;
  // [임시 저장]과 [수업 기록 완료] 사이에 끼우는 부가 액션 (하단 고정 바의 [수업 안내 공유])
  middleSlot?: ReactNode;
}) {
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={isPending}
        onClick={onDraft}
        className="min-h-[44px] shrink-0"
      >
        {isPending ? "저장 중..." : "임시 저장"}
      </Button>
      {middleSlot}
      <Button
        type="button"
        disabled={isPending}
        onClick={onFinal}
        // 폰에서는 남은 폭을 채워 가장 누르기 쉬운 버튼이 되게 한다
        className="min-h-[44px] flex-1 gap-2 sm:flex-none"
      >
        <CheckCheck className="h-4 w-4" />
        수업 기록 완료
      </Button>
    </>
  );
}

export function DailyLogForm({
  dailyLogId,
  classDate: initialClassDate,
  group,
  students,
  currentHomeworkStudents = students,
  scheduleDays = [],
  draft = null,
  forceRestoreDraft = false,
  draftPromptOnly = false,
  openCompletion = false,
  initial,
  initialAssignments = [],
  previousReflection = null,
  textbooks = [],
  examPeriod = false,
  schools = [],
  examTargets = null,
  previousEvaluations = null,
  vocabStreakBefore = {},
  finalized = false,
}: {
  // 학생별 이 수업 직전까지의 단어시험 연속 만점 횟수 (완료된 일지 기준 — 서버 계산). 카드 미리보기용
  vocabStreakBefore?: Record<string, number>;
  // 이미 완료(Final Save)된 일지를 수정 중인지
  finalized?: boolean;
  dailyLogId?: string;
  classDate: string;
  group: { id: string; name: string; grade?: string };
  students: DailyLogFormStudent[];
  currentHomeworkStudents?: DailyLogFormStudent[];
  // 그룹 시간표 요일 (다음 수업 계획 기본 날짜 계산용 — 없으면 날짜 직접 선택)
  scheduleDays?: number[];
  // 이 그룹의 교재 목록 (class_groups.textbook 줄바꿈 구분 — 수업 제목 옆 "교재 LIST" 보조 버튼용.
  // 제목에 텍스트를 한 번 삽입할 뿐, 교재 상태/관계를 만들거나 제목과 동기화하지 않는다)
  textbooks?: string[];
  // 시험 기간(그룹 상태): ON이면 새 숙제/다음 계획/해야 할 일이 학교 context를 쓴다.
  // 이미 작성된 항목의 context(저장 필드)는 바꾸지 않는다 — 새 항목에만 적용.
  examPeriod?: boolean;
  // 선택 가능한 학교 목록 — source는 "이 그룹 소속 학생들의 students.school"
  // (null/빈 값 제외, 중복 제거, 가나다순 — 페이지가 uniqueSchoolList로 만들어 전달).
  // 비어 있으면 "등록된 학교가 없어요" 안내만 — 작성/저장은 그대로 가능(가짜 값 생성 없음).
  schools?: string[];
  // 그룹의 시험 대상 scope(학교+학년) — normalizeExamTargets 결과 (exam_targets 우선,
  // legacy exam_target_schools는 grade null = 학교 전체 scope로 읽힘).
  // null = legacy 미설정 — 시험 기간 ON이어도 기존 학교별 방식을 유지한다(자동 mixed 전환 금지).
  // 배열 = 혼합 모드: 대상 scope만 학교·학년별 진도, 나머지 학생은 일반 교재별 진도.
  examTargets?: ExamTarget[] | null;
  // 서버에서 발견한 자동 임시저장 draft (있으면 복구 배너 표시 — 자동 덮어쓰기 없음)
  draft?: { id: string; updatedAt: string; payload: unknown } | null;
  // [수업 일지 작성하기] resume 진입: 10분 창과 무관하게 draft를 즉시 전체 복원
  // (새 작성 화면 전용 — draft가 유일한 작성 내용이라 덮어쓸 원본이 없다)
  forceRestoreDraft?: boolean;
  // 수정 화면에서 같은 identity의 "새 작성" 자동 임시저장을 fallback으로 받은 경우:
  // 자동 적용하면 일지 row 내용을 덮어쓰므로, 배너로만 안내하고 사용자가 [불러오기]를 선택한다.
  // autosave도 이 draft id를 이어받지 않는다 (수정 세션은 자기 identity로 새로 저장).
  draftPromptOnly?: boolean;
  // 대시보드 수업 마무리 [수업 일지 완료] 진입(?finalize=1): 기존 [수업 기록 완료] 요약 모달을 바로 연다.
  // 완료 자체는 모달의 [수업 마무리 완료] → 기존 save("completed") 그대로 (검증/사이드이펙트 동일, 우회 없음).
  // 임시저장 [불러오기] 안내가 떠야 하는 경우엔 열지 않는다 (복원 전 완료 방지).
  openCompletion?: boolean;
  initial?: {
    title: string;
    // 교재별 진도가 있는 일지는 mirror를 뗀 "기타 메모"만 (edit 페이지가 stripDerivedPrefix로 분리)
    defaultProgress: string;
    memo: string;
    homework: string;
    homeworkDueDate?: string;
    nextLessonPlan: string;
    nextPlanDate?: string;
    taskContent?: string;
    taskDate?: string;
    taskTextbook?: string;
    // 해야 할 일 다중 항목 (수정 화면 복원용 — 없으면 legacy 단일 필드를 항목 1개로 변환)
    tasks?: { id: string; textbook?: string | null; school?: string | null; grade?: string | null; content: string; dueDate?: string | null }[];
    // 교재별 진도/다음 수업 계획 스냅샷 (수정 화면 복원용)
    textbookProgress?: { name: string; text: string }[];
    textbookPlans?: { name: string; text: string }[];
    // 학교 context 진도/다음 수업 계획 (시험 기간 ON 당시 기록 복원용 — grade 없으면 legacy 전체)
    schoolProgress?: { name: string; grade?: string | null; text: string }[];
    schoolPlans?: { name: string; grade?: string | null; text: string }[];
    // 오늘 시험 목록 (저장된 순서 + stable id — lessonAssessmentsOf로 이전 형식도 목록으로 읽음)
    assessments?: AssessmentDraft[];
    reflectionGood?: string;
    reflectionHard?: string;
    reflectionNext?: string;
  };
  // 오늘 숙제(구조화) — 수정 화면에서 기존 row 복원용 (id 기반 sync)
  initialAssignments?: {
    id: string;
    content: string;
    dueDate: string;
    textbook?: string | null;
    school?: string | null;
    grade?: string | null;
    // 저장된 숙제 대상 학생 id (없으면 공통) — Edit 화면 hydrate용
    assignedStudentId?: string | null;
    assignedStudentName?: string | null;
  }[];
  // 같은 그룹 직전 completed 일지의 "다음에 다르게 해볼 것" — 회고 카드에 리마인드로 표시
  previousReflection?: { classDate: string; reflectionNext: string } | null;
  // 학생 평가 카드 "지난 수업 참고" — 같은 그룹 직전 Finalized 일지의 학생 평가 (read-only,
  // 오늘 평가 기본값으로 복사하지 않는다. 폼 state/draft/final payload와 완전 분리)
  previousEvaluations?: { classDate: string; entries: PreviousEvaluationEntry[] } | null;
}) {
  // 최근(10분 내) 임시저장 draft는 mount 시점에 자동 복원 — reload 복구가 목적이라
  // effect/remount 없이 초기 state로만 반영한다 (IME/입력에 영향 없음).
  // resume 진입(forceRestoreDraft)은 시간 창과 무관하게 항상 복원한다.
  const [autoRestored] = useState(() =>
    Boolean(
      draft &&
        !draftPromptOnly &&
        (forceRestoreDraft || currentEpochMs() - Date.parse(draft.updatedAt) < AUTO_RESTORE_WINDOW_MS),
    ),
  );
  const [restored] = useState<Partial<DraftPayload> | null>(() =>
    autoRestored && draft && draft.payload && typeof draft.payload === "object"
      ? (draft.payload as Partial<DraftPayload>)
      : null,
  );

  const [classDate, setClassDate] = useState(
    restoredText(restored?.classDate, "") || initialClassDate,
  );
  const [title, setTitle] = useState(restoredText(restored?.title, initial?.title ?? ""));
  // 교재 LIST 드롭다운 — 제목 입력을 돕는 보조 도구일 뿐, 선택값을 따로 저장하지 않는다
  const [textbookListOpen, setTextbookListOpen] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const insertTextbookIntoTitle = (book: string) => {
    setTextbookListOpen(false);
    setTitle((current) => {
      // 이미 제목에 들어 있으면 중복 삽입하지 않는다
      if (current.includes(book)) {
        return current;
      }
      return current.trim() ? `${book} - ${current}` : book;
    });
    // 이어서 바로 수정할 수 있게 제목 입력으로 focus 반환
    titleInputRef.current?.focus();
  };
  const [defaultProgress, setDefaultProgress] = useState(
    restoredText(restored?.defaultProgress, initial?.defaultProgress ?? ""),
  );
  const [memo, setMemo] = useState(restoredText(restored?.memo, initial?.memo ?? ""));
  // 교재별 진도/다음 수업 계획 — name→text map (교재 이름 스냅샷 기준, 순서/index와 무관).
  // 저장 시 [{name,text}]로 직렬화되고 default_progress/next_lesson_plan에는
  // "교재명 - 내용" mirror가 합성된다 (기존 전체 적용/Excel/브리핑 소비처 호환).
  const [textbookProgressMap, setTextbookProgressMap] = useState<Record<string, string>>(
    () =>
      restoredSections(restored?.textbookProgress) ??
      Object.fromEntries((initial?.textbookProgress ?? []).map((s) => [s.name, s.text])),
  );
  const [manualTextbookProgress, setManualTextbookProgress] = useState<ManualProgressItem[]>(
    () => restoreManualProgress(restored?.manualTextbookProgress,
      Object.entries(textbookProgressMap).map(([name, text]) => ({ name, text }))),
  );
  const progressMode = resolveProgressMode(examPeriod, examTargets);
  const [textbookPlanMap, setTextbookPlanMap] = useState<Record<string, string>>(
    () =>
      restoredSections(restored?.textbookPlans) ??
      Object.fromEntries((initial?.textbookPlans ?? []).map((s) => [s.name, s.text])),
  );
  const [manualTextbookPlans, setManualTextbookPlans] = useState<ManualProgressItem[]>(
    () => restoreManualProgress(restored?.manualTextbookPlans,
      Object.entries(textbookPlanMap).map(([name, text]) => ({ name, text }))),
  );
  // 학교 context 진도/다음 수업 계획 (시험 기간 ON) — key = scope token(학교+학년).
  // 같은 학교라도 학년이 다르면 서로 다른 key라 입력칸/저장 entry가 섞이지 않는다.
  // grade 없는 legacy 기록은 학교 이름 token으로 그대로 보존된다.
  const [schoolProgressMap, setSchoolProgressMap] = useState<Record<string, string>>(
    () =>
      restoredSchoolSections((restored as { schoolProgress?: unknown } | null)?.schoolProgress) ??
      restoredSchoolSections(initial?.schoolProgress ?? []) ??
      {},
  );
  const [schoolPlanMap, setSchoolPlanMap] = useState<Record<string, string>>(
    () =>
      restoredSchoolSections((restored as { schoolPlans?: unknown } | null)?.schoolPlans) ??
      restoredSchoolSections(initial?.schoolPlans ?? []) ??
      {},
  );
  // 오늘 숙제(구조화): draft 복원 → 저장된 row 순
  const [assignments, setAssignments] = useState<AssignmentItem[]>(
    () =>
      restoredAssignments(restored?.homeworkAssignments) ??
      initialAssignments.map((item) => ({
        key: globalThis.crypto.randomUUID(),
        id: item.id,
        content: item.content,
        dueDate: item.dueDate,
        textbook: item.textbook ?? "",
        school: item.school ?? "",
        grade: restoredGrade(item.grade),
        assignedStudentId: item.assignedStudentId ?? "",
      })),
  );
  // legacy free-text 숙제: 구조화 row가 있는 일지는 homework 필드가 파생 mirror라 폼에 싣지 않는다
  // (legacy 일지는 기존처럼 편집 — 데이터/Todo 연동 동작 그대로)
  const legacyHomeworkFallback = initialAssignments.length > 0 ? "" : initial?.homework ?? "";
  const [homework, setHomework] = useState(
    restoredText(restored?.homework, legacyHomeworkFallback),
  );
  // legacy 입력칸 표시는 mount 시점에 고정 (지우는 중에 칸이 사라지지 않게)
  const [showLegacyHomework] = useState(() =>
    Boolean(restoredText(restored?.homework, legacyHomeworkFallback).trim()),
  );
  // 숙제 날짜(선택): 고르면 그 날짜의 To Do로 숙제가 노출된다 — 기본값 없음(옵트인).
  // draft에 문자열이 있으면 ""(지움)도 그대로 복원 — `|| initial` fallback을 쓰면
  // 지워서 임시저장한 날짜가 저장된 row 값으로 부활한다 (restoreDraft와 동일한 규칙).
  const [homeworkDueDate, setHomeworkDueDate] = useState(
    typeof restored?.homeworkDueDate === "string"
      ? restored.homeworkDueDate
      : initial?.homeworkDueDate ?? "",
  );
  // 수업 회고 (강사 자기 성찰) — 전부 선택 입력, 카드는 기본 펼침
  const [reflectionGood, setReflectionGood] = useState(
    restoredText(restored?.reflectionGood, initial?.reflectionGood ?? ""),
  );
  const [reflectionHard, setReflectionHard] = useState(
    restoredText(restored?.reflectionHard, initial?.reflectionHard ?? ""),
  );
  const [reflectionNext, setReflectionNext] = useState(
    restoredText(restored?.reflectionNext, initial?.reflectionNext ?? ""),
  );
  const [reflectionOpen, setReflectionOpen] = useState(true);
  const [nextLessonPlan, setNextLessonPlan] = useState(
    restoredText(restored?.nextLessonPlan, initial?.nextLessonPlan ?? ""),
  );
  // 다음 수업 계획 날짜: 복원값 > 저장값 > 수업일 이후 그룹의 실제 다음 수업일.
  // Teacher가 직접 고르면(touched) 날짜 변경 등 rerender에도 자동 재계산하지 않는다.
  const [nextPlanDate, setNextPlanDate] = useState(
    () =>
      restoredText(restored?.nextPlanDate, "") ||
      initial?.nextPlanDate ||
      nextClassDateAfter(scheduleDays, initialClassDate) ||
      "",
  );
  const [planDateTouched, setPlanDateTouched] = useState(
    Boolean(restoredText(restored?.nextPlanDate, "") || initial?.nextPlanDate),
  );
  // 해야 할 일 — 다음 수업 계획(수업 내용)과 별개인 Teacher 작업, 여러 항목.
  // [수업 기록 완료] 시에만 항목당 공용 Todo 1개로 연결된다 (draft/autosave는 payload에만).
  // 복원 우선순위: draft 다중 → draft legacy 단일 변환 → 저장된 다중 → 저장된 legacy 단일 변환.
  const [tasks, setTasks] = useState<TaskFormItem[]>(() => {
    const fromDraft = restoredTasks(restored ? (restored as { tasks?: unknown }).tasks : null);
    if (fromDraft) {
      return fromDraft;
    }
    if (restored) {
      const legacyDraft = restored as Record<string, unknown>;
      const legacy = legacyTaskItem(
        restoredText(legacyDraft.taskContent, ""),
        restoredText(legacyDraft.taskDate, ""),
        restoredText(legacyDraft.taskTextbook, ""),
      );
      if (legacy.length > 0) {
        return legacy;
      }
    }
    if (initial?.tasks && initial.tasks.length > 0) {
      return initial.tasks.map((task) => ({
        key: globalThis.crypto.randomUUID(),
        id: task.id,
        textbook: task.textbook ?? "",
        school: task.school ?? "",
        grade: restoredGrade(task.grade),
        content: task.content,
        dueDate: task.dueDate ?? "",
      }));
    }
    return legacyTaskItem(initial?.taskContent ?? "", initial?.taskDate ?? "", initial?.taskTextbook ?? "");
  });
  // 학생 평가 UI는 초등/중등/고등 모든 학년 공통으로 사용한다.
  // 오늘 시험 목록 — 추가한 순서 그대로, 시험 identity는 id (draft 복원 우선, 없으면 저장된 일지)
  const [assessments, setAssessments] = useState<AssessmentDraft[]>(
    () => (restored ? restoreAssessmentDrafts(restored) : null) ?? initial?.assessments ?? [],
  );
  // 오늘 시험 목록 UI 상태 (저장/draft에 넣지 않는다)
  const [assessmentAdder, setAssessmentAdder] = useState<{
    category: AssessmentCategory;
    total: string;
    scoring: AssessmentScoringMode;
  } | null>(null);
  // 결과가 있는 월말평가의 입력 방식 변경 확인 (시험 id + 바꿀 방식) — 확인 전에는 아무것도 바뀌지 않는다
  const [scoringChange, setScoringChange] = useState<{ assessmentId: string; scoring: AssessmentScoringMode } | null>(null);
  const [assessmentBulkId, setAssessmentBulkId] = useState<string | null>(null);
  const [assessmentDeleteId, setAssessmentDeleteId] = useState<string | null>(null);
  // 요약 모달 — 대시보드 [수업 일지 완료] 진입이면 처음부터 열린 상태 (draft 안내가 있으면 제외)
  const [showSummary, setShowSummary] = useState(
    () => openCompletion && !(Boolean(draft) && !autoRestored),
  );
  const [entries, setEntries] = useState<Record<string, EntryState>>(() => {
    const base = Object.fromEntries(
      students.map((student) => [student.studentId, initEntry(student)]),
    );
    if (restored?.entries && typeof restored.entries === "object") {
      for (const studentId of Object.keys(base)) {
        const saved = restored.entries[studentId];
        if (saved) {
          base[studentId] = mergeRestoredEntry(base[studentId], saved);
        }
      }
    }
    return base;
  });
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      students.map((student) => [
        student.studentId,
        Boolean(student.entry?.memo),
      ]),
    ),
  );
  const [error, setError] = useState("");
  // 같은 날짜+같은 반 일지가 이미 있을 때 전용 경고 dialog (form 내용은 보존).
  // 기존 일지 id가 있으면 "이어쓰기" 링크를 제공한다 — 삭제/재작성 강요 없이 복구.
  const [duplicateOpen, setDuplicateOpen] = useState(false);
  const [duplicateExistingId, setDuplicateExistingId] = useState<string | null>(null);

  // 이전 수업 기록 패널의 [현재 일지에 참고하기] — provider가 없으면 no-op.
  // 패널은 구조화 candidate(교재/학교/메모)를 넘기고, 폼은 본문 [지난 수업에서 가져오기]와 같은
  // classifyPlanImports + applyClassifiedPlans로 같은 칸에 넣는다 (handler는 최신 state를 ref로 본다).
  const historyImport = useHistoryImport();
  const sidebarImportRef = useRef<((candidates: ImportPlanCandidate[]) => void) | null>(null);

  useEffect(() => {
    return historyImport.register((candidates) => sidebarImportRef.current?.(candidates));
  }, [historyImport]);
  const [isPending, startTransition] = useTransition();
  const router = useRouter();

  // 뒤로가기 버튼의 unsaved 확인용 dirty 판정 — 스냅샷 비교는 뒤로가기 클릭 시점에만
  // 수행한다 (매 keystroke마다 큰 객체를 직렬화하면 iPad에서 입력 렌더가 느려져
  // 한글 조합이 씹힐 수 있다). state는 ref에 담아 lazy로 읽는다.
  const formStateRef = useRef<Record<string, unknown>>({});
  const initialSnapshotRef = useRef<string | null>(null);
  useEffect(() => {
    formStateRef.current = {
      classDate,
      title,
      defaultProgress,
      memo,
      homework,
      homeworkDueDate,
      // key(렌더용)는 제외 — draft payload/스냅샷에는 저장 데이터만.
      // section은 mixed 구획 복원용으로 draft에만 싣는다 (서버 저장 payload에는 미포함)
      homeworkAssignments: assignments.map(
        ({ id, content, dueDate, textbook, school: hwSchool, grade: hwGrade, assignedStudentId, section }) => ({
          id,
          content,
          dueDate,
          textbook,
          school: hwSchool,
          grade: hwGrade,
          assignedStudentId,
          ...(section ? { section } : {}),
        }),
      ),
      nextLessonPlan,
      nextPlanDate,
      // 교재별 섹션 — 내용 있는 교재만 [{name,text}]로 (draft 복원 대칭)
      textbookProgress: progressMode === "mixed" ? manualProgressSections(manualTextbookProgress) : textbooks
        .filter((name) => (textbookProgressMap[name] ?? "").trim())
        .map((name) => ({ name, text: textbookProgressMap[name] })),
      ...(progressMode === "mixed" ? { manualTextbookProgress } : {}),
      ...(progressMode === "mixed" ? { manualTextbookPlans } : {}),
      textbookPlans: progressMode === "mixed" ? manualProgressSections(manualTextbookPlans) : [...new Set([...textbooks, ...Object.keys(textbookPlanMap)])]
        .filter((name) => (textbookPlanMap[name] ?? "").trim())
        .map((name) => ({ name, text: textbookPlanMap[name] })),
      schoolProgress: schoolSectionsFromMap(schoolProgressMap),
      schoolPlans: schoolSectionsFromMap(schoolPlanMap),
      // 해야 할 일 다중 항목 (key 제외 — stable id만; section은 draft 복원 전용)
      tasks: tasks.map(({ id, textbook, school: taskSchool, grade: taskGrade, content, dueDate, section }) => ({
        id,
        textbook,
        school: taskSchool,
        grade: taskGrade,
        content,
        dueDate,
        ...(section ? { section } : {}),
      })),
      assessments,
      reflectionGood,
      reflectionHard,
      reflectionNext,
      entries,
    };
    if (initialSnapshotRef.current === null) {
      initialSnapshotRef.current = JSON.stringify(formStateRef.current);
    }
  }, [classDate, title, defaultProgress, memo, homework, homeworkDueDate, assignments, nextLessonPlan, nextPlanDate, textbooks, textbookProgressMap, textbookPlanMap, schoolProgressMap, schoolPlanMap, tasks, assessments, reflectionGood, reflectionHard, reflectionNext, entries, progressMode, manualTextbookProgress, manualTextbookPlans]);
  useEffect(
    () =>
      registerDirtyCheck(
        () => JSON.stringify(formStateRef.current) !== initialSnapshotRef.current,
      ),
    [],
  );

  // 새로고침/탭 닫기 보호 — 다른 폼들과 달리 이 폼만 빠져 있었다 (앱에서 가장 큰 입력 폼).
  // dirty 판정은 이벤트 시점에만 lazy로 수행해 keystroke 비용 0 (한글 조합에 영향 없음).
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => {
      if (JSON.stringify(formStateRef.current) !== initialSnapshotRef.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  // ── 자동 임시저장 (1분) ────────────────────────────────────────────
  // 조건: 변경 존재 + 이전 요청 미진행 + IME 조합 중 아님 + final 저장 중 아님.
  // 성공해도 router.refresh/revalidate/side effect 없음 — draft snapshot만 갱신.
  // 저장 상태 단일 소스 — autosave/수동 임시 저장이 같은 상태를 공유한다 (별도 시스템 없음).
  // dirty = 현재 폼이 마지막으로 "실제 저장 성공한 스냅샷"과 다름 (타이머/모드와 무관).
  const [autosave, setAutosave] = useState<{
    status: "idle" | "dirty" | "saving" | "saved" | "error";
    savedAtLabel?: string;
  }>(() =>
    autoRestored && draft
      ? { status: "saved", savedAtLabel: kstTimeLabel(draft.updatedAt) }
      : { status: "idle" },
  );
  const [draftPrompt, setDraftPrompt] = useState(Boolean(draft) && !autoRestored);
  // promptOnly(다른 identity의 fallback draft)면 autosave가 그 id를 이어받지 않는다
  const draftIdRef = useRef<string | null>(draftPromptOnly ? null : draft?.id ?? null);
  const lastSavedSnapshotRef = useRef<string | null>(null);
  // draft [불러오기] 직후 1회: 복원 내용을 저장 기준 스냅샷으로 재설정 (dirty 오탐 방지)
  const rebaselineStatusRef = useRef(false);
  const autosaveInFlightRef = useRef(false);
  const composingRef = useRef(false);
  const finalSavingRef = useRef(false);
  // [임시 저장]으로 생성/갱신된 일지 id — 이후 저장이 insert가 아니라 update가 되도록
  // payload의 dailyLogId로 항상 이 값을 쓴다 (edit 화면은 prop으로 이미 채워져 있음).
  const persistedLogIdRef = useRef<string | null>(dailyLogId ?? null);
  const [draftSavedNotice, setDraftSavedNotice] = useState("");

  // 오늘 숙제 공유 — source는 현재 폼 state (DB 조회/저장 없음).
  // shareBusyRef: 빠른 연속 탭으로 share sheet가 중첩되지 않게 하는 로컬 가드 (DB 가드 아님).
  // notice는 폼 dirty 스냅샷에 포함되지 않는 표시 전용 state — autosave에 영향 없음.
  const shareBusyRef = useRef(false);
  const [homeworkShareNotice, setHomeworkShareNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const shareNoticeTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (shareNoticeTimerRef.current !== null) {
        window.clearTimeout(shareNoticeTimerRef.current);
      }
    },
    [],
  );

  // 학생 평가 일괄 입력 — 표시 전용 state (draft 스냅샷/dirty에 포함되지 않는다).
  // notice는 숙제 공유 notice와 같은 4초 자동 소멸 패턴.
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkNotice, setBulkNotice] = useState("");
  const bulkNoticeTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (bulkNoticeTimerRef.current !== null) {
        window.clearTimeout(bulkNoticeTimerRef.current);
      }
    },
    [],
  );
  // 가져오기 결과 안내 (표시 전용 — dirty/autosave/draft payload에 포함되지 않는다)
  const [importNotice, setImportNotice] = useState("");
  const importNoticeTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (importNoticeTimerRef.current !== null) {
        window.clearTimeout(importNoticeTimerRef.current);
      }
    },
    [],
  );

  // 학생 카드 접힘 — 100% 사용자 [접기]/[펴기]로만 바뀌는 UI-only state.
  // 평가 완료 여부와 무관, dirty/autosave/draft·final payload에 절대 관여하지 않는다.
  // key는 group+수업일 단위(mode 무관)라 create/draft/finalized edit 모두 같은 상태를 쓰고,
  // 날짜를 바꾸면 그 날짜의 상태로 전환된다(다른 날짜/그룹과 격리). 자동 접기/펴기 없음.
  const collapseStorageKey = collapsedStudentsKey(group.id, classDate);
  const collapsedRaw = useSyncExternalStore(
    subscribeCollapsedStudents,
    () => getCollapsedStudentsSnapshot(collapseStorageKey),
    getCollapsedStudentsServerSnapshot,
  );
  const collapsedStudentIds = useMemo(
    () => new Set(parseCollapsedIds(collapsedRaw)),
    [collapsedRaw],
  );
  const toggleStudentCollapsed = (studentId: string) => {
    writeCollapsedStudents(
      collapseStorageKey,
      toggleCollapsedId(parseCollapsedIds(collapsedRaw), studentId),
    );
  };
  // [모두 접기]/[모두 펴기] — 같은 UI-only 접힘 state를 한 번에 쓴다 (payload 무관)
  const allStudentsCollapsed =
    students.length > 0 && students.every((student) => collapsedStudentIds.has(student.studentId));
  const noStudentCollapsed = !students.some((student) => collapsedStudentIds.has(student.studentId));
  const collapseAllStudents = () => {
    writeCollapsedStudents(
      collapseStorageKey,
      students.map((student) => student.studentId),
    );
  };
  const expandAllStudents = () => {
    writeCollapsedStudents(collapseStorageKey, []);
  };
  // 상단 빠른 이동의 학생 이름 줄 — 카드와 같은 순서, 상태(결석·빠른 체크 5항목 완료)는 폼 state에서 파생
  const navStudents = useMemo<DailyLogNavStudent[]>(
    () =>
      students.map((student) => {
        const entry = entries[student.studentId];
        return {
          id: student.studentId,
          name: student.name,
          absent: entry?.attendance === "absent",
          evaluated: Boolean(
            entry?.focusLevel &&
              entry.participationLevel &&
              entry.questionLevel &&
              entry.kindnessLevel &&
              entry.effortLevel,
          ),
        };
      }),
    [students, entries],
  );

  useEffect(() => {
    const tick = async () => {
      if (autosaveInFlightRef.current || composingRef.current || finalSavingRef.current) {
        return;
      }
      const state = formStateRef.current as { classDate?: unknown };
      const classDateNow = typeof state.classDate === "string" ? state.classDate : "";
      if (!classDateNow) {
        return;
      }
      const snapshot = JSON.stringify(formStateRef.current);
      if (snapshot === lastSavedSnapshotRef.current) {
        return; // 마지막 임시저장 이후 변경 없음 → DB write 금지
      }
      if (lastSavedSnapshotRef.current === null && snapshot === initialSnapshotRef.current) {
        return; // 아무것도 바꾸지 않은 초기 상태
      }
      autosaveInFlightRef.current = true; // in-flight guard (요청 직렬화)
      setAutosave({ status: "saving" });
      let result: Awaited<ReturnType<typeof autosaveDailyLogDraftAction>>;
      try {
        result = await autosaveDailyLogDraftAction({
          draftId: draftIdRef.current,
          dailyLogId: persistedLogIdRef.current,
          groupId: group.id,
          classDate: classDateNow,
          payload: formStateRef.current,
        });
      } catch (error) {
        // 오프라인 등으로 promise가 reject돼도 in-flight 플래그가 잠기지 않게 한다
        // (안 그러면 이 폼 세션의 autosave가 영구 중단된다)
        console.error("autosave request failed", error);
        setAutosave({ status: "error" });
        return;
      } finally {
        autosaveInFlightRef.current = false;
      }
      if ("error" in result) {
        setAutosave({ status: "error" });
        return; // 입력값은 그대로 — 다음 interval에서 재시도
      }
      draftIdRef.current = result.draftId;
      lastSavedSnapshotRef.current = snapshot;
      setDraftPrompt(false); // 새 임시저장이 생겼으니 예전 복구 배너는 내린다
      // A/B race: 요청 중 새 입력이 생겼으면 방금 성공은 "옛 스냅샷" 저장 성공 —
      // 최신 스냅샷과 같을 때만 saved, 다르면 dirty 유지 (다음 tick이 최신을 저장)
      setAutosave(
        JSON.stringify(formStateRef.current) === snapshot
          ? { status: "saved", savedAtLabel: kstTimeLabel(result.updatedAt) }
          : { status: "dirty" },
      );
    };

    const interval = setInterval(tick, DAILY_LOG_AUTOSAVE_INTERVAL_MS);
    // 앱이 background로 갈 때 dirty면 한 번 더 저장 시도 (보조)
    const onHidden = () => {
      if (document.visibilityState === "hidden") {
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onHidden);
    };
    // group/dailyLogId는 이 폼 인스턴스에서 불변 (key remount)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 임시저장 복구/버리기 (자동 덮어쓰기 없음 — Teacher가 선택)
  const restoreDraft = () => {
    if (!draft) {
      return;
    }
    const data = (draft.payload ?? {}) as Partial<{
      classDate: string;
      title: string;
      defaultProgress: string;
      memo: string;
      homework: string;
      homeworkDueDate: string;
      homeworkAssignments: unknown;
      textbookProgress: unknown;
      textbookPlans: unknown;
      tasks: unknown;
      taskContent: string;
      taskDate: string;
      taskTextbook: string;
      nextLessonPlan: string;
      nextPlanDate: string;
      reflectionGood: string;
      reflectionHard: string;
      reflectionNext: string;
      entries: Record<string, EntryState>;
    }>;
    if (typeof data.classDate === "string" && data.classDate) setClassDate(data.classDate);
    if (typeof data.title === "string") setTitle(data.title);
    if (typeof data.defaultProgress === "string") setDefaultProgress(data.defaultProgress);
    if (typeof data.memo === "string") setMemo(data.memo);
    if (typeof data.homework === "string") setHomework(data.homework);
    if (typeof data.homeworkDueDate === "string") setHomeworkDueDate(data.homeworkDueDate);
    {
      const restoredHw = restoredAssignments(data.homeworkAssignments);
      if (restoredHw) setAssignments(restoredHw);
      const restoredProgress = restoredSections(data.textbookProgress);
      if (restoredProgress) setTextbookProgressMap(restoredProgress);
      const manualDraft = (data as { manualTextbookProgress?: unknown }).manualTextbookProgress;
      if (restoredProgress || Array.isArray(manualDraft)) {
        setManualTextbookProgress(restoreManualProgress(manualDraft,
          Object.entries(restoredProgress ?? {}).map(([name, text]) => ({ name, text }))));
      }
      const restoredPlans = restoredSections(data.textbookPlans);
      if (restoredPlans) setTextbookPlanMap(restoredPlans);
      const manualPlans = (data as { manualTextbookPlans?: unknown }).manualTextbookPlans;
      if (restoredPlans || Array.isArray(manualPlans)) {
        setManualTextbookPlans(restoreManualProgress(manualPlans,
          Object.entries(restoredPlans ?? {}).map(([name, text]) => ({ name, text }))));
      }
      const restoredSchoolProgress = restoredSchoolSections((data as { schoolProgress?: unknown }).schoolProgress);
      if (restoredSchoolProgress) setSchoolProgressMap(restoredSchoolProgress);
      const restoredSchoolPlans = restoredSchoolSections((data as { schoolPlans?: unknown }).schoolPlans);
      if (restoredSchoolPlans) setSchoolPlanMap(restoredSchoolPlans);
    }
    {
      // 다중 항목 우선, 없으면 legacy 단일 필드를 항목 1개로 변환
      const restoredTaskItems =
        restoredTasks(data.tasks) ??
        (typeof data.taskContent === "string" && data.taskContent.trim()
          ? legacyTaskItem(
              data.taskContent,
              typeof data.taskDate === "string" ? data.taskDate : "",
              typeof data.taskTextbook === "string" ? data.taskTextbook : "",
            )
          : null);
      if (restoredTaskItems) setTasks(restoredTaskItems);
    }
    if (typeof data.nextLessonPlan === "string") setNextLessonPlan(data.nextLessonPlan);
    if (typeof data.nextPlanDate === "string") {
      setNextPlanDate(data.nextPlanDate);
      if (data.nextPlanDate) setPlanDateTouched(true);
    }
    {
      const restoredAssessments = restoreAssessmentDrafts(
        data as { assessments?: unknown; vocabTotal?: unknown; assessmentTotals?: unknown },
      );
      if (restoredAssessments) setAssessments(restoredAssessments);
    }
    if (typeof data.reflectionGood === "string") setReflectionGood(data.reflectionGood);
    if (typeof data.reflectionHard === "string") setReflectionHard(data.reflectionHard);
    if (typeof data.reflectionNext === "string") setReflectionNext(data.reflectionNext);
    if (data.reflectionGood || data.reflectionHard || data.reflectionNext) {
      setReflectionOpen(true); // 복원한 회고가 접힘 뒤에 숨지 않게
    }
    if (data.entries && typeof data.entries === "object") {
      setEntries((prev) => {
        const next = { ...prev };
        for (const studentId of Object.keys(next)) {
          const saved = data.entries?.[studentId];
          if (saved) {
            next[studentId] = mergeRestoredEntry(next[studentId], saved);
          }
        }
        return next;
      });
    }
    if (!draftPromptOnly) {
      draftIdRef.current = draft.id;
    }
    lastSavedSnapshotRef.current = null;
    // 복원된 내용 = 저장돼 있던 draft payload — 다음 state sync에서 저장 기준으로 재설정
    // (dirty 오탐 방지 + 동일 내용 재저장 방지)
    rebaselineStatusRef.current = true;
    setDraftPrompt(false);
    setAutosave({ status: "saved", savedAtLabel: kstTimeLabel(draft.updatedAt) });
  };

  const discardDraft = () => {
    if (!draft) {
      return;
    }
    setDraftPrompt(false);
    if (draftIdRef.current === draft.id) {
      draftIdRef.current = null;
    }
    void discardDailyLogDraftAction(draft.id);
  };

  // ── 저장 상태 파생 (하단 액션바) ────────────────────────────────────
  // 폼 필드가 바뀔 때만 실행 (위 state sync effect와 같은 deps — 그 뒤에 선언되어
  // 항상 최신 formStateRef를 본다). 이미 dirty/saving이면 비교 없이 그대로 유지해
  // 키 입력당 직렬화 비용 0 — 직렬화 비교는 saved/idle/error → dirty "전환 순간"
  // 한 번뿐이라 IME에 영향 없다. 내용 비교를 하는 이유: 서버 액션 revalidate로
  // props 참조만 바뀌어도 effect가 돌 수 있어, 실제 변경일 때만 dirty로 만든다.
  const statusSyncFirstRef = useRef(true);
  useEffect(() => {
    if (statusSyncFirstRef.current) {
      statusSyncFirstRef.current = false;
      return;
    }
    if (rebaselineStatusRef.current) {
      // draft [불러오기] 직후: 복원 내용 = 이미 저장돼 있는 draft payload 그대로 —
      // 저장 기준 스냅샷만 갱신 (상태는 restoreDraft가 saved로 표시, dirty 아님)
      rebaselineStatusRef.current = false;
      lastSavedSnapshotRef.current = JSON.stringify(formStateRef.current);
      return;
    }
    setAutosave((prev) => {
      if (prev.status === "dirty" || prev.status === "saving") {
        return prev;
      }
      const baseline = lastSavedSnapshotRef.current ?? initialSnapshotRef.current;
      return JSON.stringify(formStateRef.current) === baseline ? prev : { status: "dirty" };
    });
  }, [classDate, title, defaultProgress, memo, homework, homeworkDueDate, assignments, nextLessonPlan, nextPlanDate, textbooks, textbookProgressMap, textbookPlanMap, schoolProgressMap, schoolPlanMap, tasks, assessments, reflectionGood, reflectionHard, reflectionNext, entries, progressMode, manualTextbookProgress, manualTextbookPlans]);

  // 칭찬 / 보완 빠른 기록 패널 — [칭찬 한 표 +] = 잘한 부분, [약점 기록 +] = 보완할 부분 (예전 두 입력칸을 합침).
  // 한 번에 하나만 열리고, 직접 입력 중인 문구는 tagDraft (폼 state가 아니라 열린 패널의 임시 입력).
  const [tagPanel, setTagPanel] = useState<{ studentId: string; kind: "praise" | "improvement" } | null>(null);
  const [tagDraft, setTagDraft] = useState("");
  // 이 화면에서 새로 등록한 약점(복습) 노트 — 저장 즉시 확정되는 별도 기록이라 보완 영역에 읽기 전용으로 더해 보여준다
  const [addedWeaknessNotes, setAddedWeaknessNotes] = useState<Record<string, string[]>>({});

  // 칭찬은 student_praises(칭찬 1개 = 1행), 보완은 improvements(한 줄 = 한 항목) — 학생 id 기준 함수형 갱신.
  // 같은 학생·같은 수업 안 같은 문구는 한 번만 (trim + 완전 일치). 다른 데이터(숙제/재시험/성장왕 등)는 건드리지 않는다.
  const applyTag = (studentId: string, kind: "praise" | "improvement", mode: "toggle" | "add", text: string) => {
    setEntries((prev) => {
      const entry = prev[studentId];
      if (!entry) {
        return prev;
      }
      const change = mode === "toggle" ? toggleNoteItem : addNoteItem;
      return {
        ...prev,
        [studentId]:
          kind === "praise"
            ? { ...entry, praiseComments: change(entry.praiseComments, text) }
            : { ...entry, improvements: joinNoteItems(change(parseNoteItems(entry.improvements), text)) },
      };
    });
  };

  // 약점 기록: 공용 WeaknessFormDialog를 학생별로 연다. 일지 폼 내용과 달리
  // 저장 즉시 확정되는 독립 기록 — 일지 재저장/삭제와 무관하게 학생 상세에 남는다.
  const [weaknessOpenFor, setWeaknessOpenFor] = useState<string | null>(null);
  const [weaknessError, setWeaknessError] = useState("");
  const [weaknessSavedFor, setWeaknessSavedFor] = useState<string | null>(null);
  const [weaknessPending, startWeaknessTransition] = useTransition();

  const submitWeakness = (studentId: string, values: WeaknessFormValues) => {
    setWeaknessError("");
    startWeaknessTransition(async () => {
      const result = await createStudentWeaknessAction({
        studentId,
        groupId: group.id,
        // 이미 저장된 일지(수정 화면·임시 저장 후)라면 출처로 연결, 아직 미저장이면 null
        sourceDailyLogId: persistedLogIdRef.current ?? "",
        category: values.category,
        title: values.title,
        note: values.note,
        reviewDueDate: values.reviewDueDate,
      });

      if ("error" in result) {
        setWeaknessError(result.error);
        return;
      }

      setWeaknessOpenFor(null);
      setWeaknessSavedFor(studentId);
      setAddedWeaknessNotes((prev) => ({ ...prev, [studentId]: [...(prev[studentId] ?? []), values.title.trim()] }));
      setTimeout(
        () => setWeaknessSavedFor((prev) => (prev === studentId ? null : prev)),
        2500,
      );
    });
  };

  const updateEntry = (studentId: string, patch: Partial<EntryState>) => {
    setEntries((prev) => ({ ...prev, [studentId]: { ...prev[studentId], ...patch } }));
  };

  // 학생 1명 × 시험 1개 점수. 빈 값 + 재시험 해제 = 미입력 (key 제거 — 처음 상태와 같게)
  const updateScore = (studentId: string, assessmentId: string, next: ScoreInput) => {
    setEntries((prev) => {
      const scores = { ...prev[studentId].assessmentScores };
      if (!next.correct && !next.retest) {
        delete scores[assessmentId];
      } else {
        scores[assessmentId] = next;
      }
      return { ...prev, [studentId]: { ...prev[studentId], assessmentScores: scores } };
    });
  };
  const assessmentNameOf = assessmentOrdinals(assessments);
  // 월말평가 자동 석차 — 지금 폼에 입력된 결과 값으로 시험마다 따로 계산 (DB 조회 없음, 입력할 때마다 전원 재계산).
  // 시험의 방식(개수/점수)은 시험 하나에 하나라 학생마다 따지지 않는다 — 같은 parseAssessmentResult 값만 비교.
  // 대상: 이 일지의 학생 중 결석이 아니고 결과가 유효한 학생 (미입력/형식 오류/초과 제외, 0점 포함).
  // 학생 카드와 [일괄 입력]이 이 같은 값을 쓴다.
  const rankByAssessment = useMemo(() => {
    const out = new Map<string, Map<string, number>>();
    for (const assessment of assessments) {
      if (!assessmentMeta(assessment.category).rankedByScore) {
        continue;
      }
      out.set(
        assessment.id,
        calculateAssessmentRanks(
          students.map((student) => {
            const entry = entries[student.studentId];
            const parsed = parseAssessmentResult(entry?.assessmentScores[assessment.id]?.correct, assessment);
            const valid = entry && entry.attendance !== "absent" && parsed.ok;
            return { studentId: student.studentId, value: valid ? parsed.value : null };
          }),
        ),
      );
    }
    return out;
  }, [assessments, entries, students]);
  const rankOf = (assessmentId: string, studentId: string) => rankByAssessment.get(assessmentId)?.get(studentId) ?? null;
  const scoredCountOf = (assessmentId: string) =>
    students.filter((student) => {
      const score = entries[student.studentId]?.assessmentScores[assessmentId];
      return Boolean(score && (score.correct || score.retest));
    }).length;
  const addAssessment = () => {
    if (!assessmentAdder || !(Number(assessmentAdder.total) > 0)) {
      return;
    }
    const scoring = assessmentMeta(assessmentAdder.category).scoringModes ? assessmentAdder.scoring : "count";
    setAssessments((prev) => [
      ...prev,
      { id: newAssessmentId(), category: assessmentAdder.category, total: String(Number(assessmentAdder.total)), scoring },
    ]);
    setAssessmentAdder(null);
  };
  // 월말평가 입력 방식 변경 — 개수와 점수는 다른 의미라 기존 값을 옮기지 않는다 (조용한 재해석 없음).
  // 총 문항/총점도 의미가 달라 새 방식 기준으로 다시 정한다 (점수 = 100 제안, 개수 = 비움).
  // 이 시험의 학생 결과만 지우고 다른 시험은 그대로. 결과가 있으면 확인(scoringChange)을 거친 뒤에만 호출된다.
  const changeScoring = (assessmentId: string, scoring: AssessmentScoringMode) => {
    setAssessments((prev) =>
      prev.map((item) =>
        item.id === assessmentId ? { ...item, scoring, total: scoring === "score" ? DEFAULT_MAX_SCORE : "" } : item,
      ),
    );
    setEntries((prev) => {
      const next = { ...prev };
      for (const studentId of Object.keys(next)) {
        if (assessmentId in next[studentId].assessmentScores) {
          const scores = { ...next[studentId].assessmentScores };
          delete scores[assessmentId];
          next[studentId] = { ...next[studentId], assessmentScores: scores };
        }
      }
      return next;
    });
    setScoringChange(null);
  };
  // 시험 삭제 — 그 시험의 학생 점수도 함께 지운다 (다른 시험 점수는 그대로)
  const removeAssessment = (assessmentId: string) => {
    setAssessments((prev) => prev.filter((item) => item.id !== assessmentId));
    setEntries((prev) => {
      const next = { ...prev };
      for (const studentId of Object.keys(next)) {
        if (assessmentId in next[studentId].assessmentScores) {
          const scores = { ...next[studentId].assessmentScores };
          delete scores[assessmentId];
          next[studentId] = { ...next[studentId], assessmentScores: scores };
        }
      }
      return next;
    });
    setAssessmentDeleteId(null);
    setAssessmentBulkId((open) => (open === assessmentId ? null : open));
  };

  const showBulkNotice = (text: string) => {
    setBulkNotice(text);
    if (bulkNoticeTimerRef.current !== null) {
      window.clearTimeout(bulkNoticeTimerRef.current);
    }
    bulkNoticeTimerRef.current = window.setTimeout(() => {
      setBulkNotice("");
      bulkNoticeTimerRef.current = null;
    }, 4000);
  };

  // [지난 수업에서 가져오기] 결과 안내 — 일괄 입력 notice와 같은 4초 자동 소멸 표시 전용 state
  const showImportNotice = (text: string) => {
    setImportNotice(text);
    if (importNoticeTimerRef.current !== null) {
      window.clearTimeout(importNoticeTimerRef.current);
    }
    importNoticeTimerRef.current = window.setTimeout(() => {
      setImportNotice("");
      importNoticeTimerRef.current = null;
    }, 4000);
  };

  // 일괄 입력 실행 — 미평가(빈 값)이면서 결석이 아닌 학생만, form state 1회 update.
  // DB 호출 없음: 저장은 기존 autosave/임시 저장/수업 마무리 파이프라인이 그대로 담당한다.
  // 이미 입력된 값은 절대 덮어쓰지 않는다 (대상 0명이면 state 변경도 dirty도 없음).
  const runBulkEvaluation = (action: (typeof BULK_EVALUATION_ACTIONS)[number]) => {
    const targets = bulkUnevaluatedTargets(
      students.map((student) => student.studentId),
      entries,
      action.field,
    );
    if (targets.length === 0) {
      showBulkNotice(`${action.group} 미평가 학생이 없어요.`);
      return;
    }
    setEntries((prev) => applyBulkEvaluation(prev, targets, action.field, action.value));
    showBulkNotice(
      `미평가 학생 ${targets.length}명의 ${action.group}${action.objectParticle} ${action.valueLabel}${action.toParticle} 표시했어요.`,
    );
  };

  // 교재별 진도/계획 → [{name,text}] (그룹 교재 순서 기준, 내용 있는 교재만 — name 키라
  // 표시 순서가 바뀌어도 다른 교재에 붙지 않는다). 파생 텍스트는 mirror+기타 메모 합성.
  const progressSections = progressMode === "mixed" ? manualProgressSections(manualTextbookProgress, true) : textbooks
    .filter((name) => (textbookProgressMap[name] ?? "").trim())
    .map((name) => ({ name, text: textbookProgressMap[name].trim() }));
  const planSections = progressMode === "mixed" ? manualProgressSections(manualTextbookPlans, true) : [...new Set([...textbooks, ...Object.keys(textbookPlanMap)])]
    .filter((name) => (textbookPlanMap[name] ?? "").trim())
    .map((name) => ({ name, text: textbookPlanMap[name].trim() }));
  // 학교 context 진도/계획 섹션 — map에 있는 모든 scope(과거 draft의 다른 학교/legacy 포함) 중
  // 내용 있는 것. 저장은 name(학교)/grade(학년)를 분리한 구조로 (표시 문자열 파싱 없음)
  const schoolProgressSections = schoolSectionsFromMap(schoolProgressMap, true);
  const schoolPlanSections = schoolSectionsFromMap(schoolPlanMap, true);
  // mirror 순서 고정: 교재 진도 → 학교 진도 → 기타 메모 (strip 왕복이 결정적이어야 함)
  const derivedDefaultProgress = joinDerivedText(
    joinDerivedText(
      buildTextbookSectionsText(progressSections),
      buildTextbookSectionsText(schoolProgressSections),
    ),
    defaultProgress,
  );
  // mirror 순서 고정: 교재 계획 → 학교 계획 → 기타 메모 (strip 왕복이 결정적이어야 함)
  const derivedNextLessonPlan = joinDerivedText(
    joinDerivedText(
      buildTextbookSectionsText(planSections),
      buildTextbookSectionsText(schoolPlanSections),
    ),
    nextLessonPlan,
  );

  // 항목의 context 판별 — 저장된 필드가 identity: school이 있으면 학교 context(과거 ON 기록 보존),
  // 없고 시험 기간 ON+교재도 없으면(신규 ON 항목) 학교 context. 그 외에는 교재 context.
  // (regular/legacy 모드용 — mixed 구획 판정은 아래 assignmentSection/taskSection)
  const isSchoolContextItem = (item: { textbook: string; school: string }) =>
    Boolean(item.school) || (examPeriod && !item.textbook);

  // PHASE 2 — 진도 모드 판정 (조건 순서 규약: OFF → 대상 설정됨(mixed) → legacy).
  // OFF이면 저장된 target이 남아 있어도 무시하고 기존 교재별 진도 그대로.
  const progressTargets = examTargets ?? [];
  // 현재 소속 학생들의 (학교, 학년) scope token — legacy_exam 입력칸/학교 select 기본 목록.
  // 같은 학교의 여러 학년은 각각 독립 항목이다 (학교만으로 dedupe 금지).
  const memberScopeTokens = uniqueSchoolGradeScopes(currentHomeworkStudents).map(examTargetToken);
  // 시험 진도 입력 대상 = 저장된 target 중 현재 매칭 학생이 있는 scope (학생 0명 stale 제외
  // — 설정 자체는 삭제하지 않는다, 관리는 그룹 상세에서). 학교 전체(legacy) target은 현재
  // 학생 학년별로 펼쳐 입력/선택지에 항상 학년이 보인다 (저장된 설정은 그대로).
  const examInputTokens = activeTargetScopes(progressTargets, currentHomeworkStudents).map(
    examTargetToken,
  );
  // 학생 분류 — canonical helper 재사용 (시험 = target 학교+학년 정확 일치, 미등록 = 일반).
  // 진도/숙제/다음 계획/할 일이 전부 같은 분류를 공유한다 (중복 분류 로직 금지).
  const { regularStudents: regularModeStudents } =
    classifyStudentsByExamTarget(currentHomeworkStudents, progressTargets);
  const regularStudentIdSet = new Set(regularModeStudents.map((student) => student.studentId));
  const hasRegularHomeworkStudents = progressMode === "mixed" && regularModeStudents.length > 0;
  const hasRegularStudents = hasRegularHomeworkStudents;
  // scope별 현재 학생 수 (시험 진도 입력의 "N명" 캡션용 — 이미 로드된 students로만 계산, 추가 쿼리 0).
  // 같은 학교 다른 학년 학생은 합산하지 않는다.
  const studentCountOfScope = (token: string) =>
    studentsOfScope(students, parseScopeToken(token)).length;
  // legacy(학년 미지정) 섹션을 옮길 수 있는 같은 학교의 학년 scope들 — 현재 학생 기준
  const gradeScopesForSchool = (school: string) =>
    memberScopeTokens.filter((token) => {
      const scope = parseScopeToken(token);
      return scope.grade !== null && scope.school === school.trim();
    });

  // 다음 수업 계획 편집기 구성 — PHASE 3: 진도와 동일한 모드별 정책.
  //   regular(OFF)   : 교재 편집기 전체 + 내용 있는 학교 계획(과거 ON draft) 보존 표시
  //   legacy_exam    : 학교 편집기(학생 학교 전체) + 내용 있는 교재 계획 보존 표시 (기존 방식)
  //   mixed          : 시험 대상 학교 편집기 + 수동 추가 교재 계획 —
  //                    저장된 학교/교재 계획은 보존 표시 (자동 변환/삭제 없음)
  const planTextbookNames =
    progressMode === "regular"
      ? [...new Set([...textbooks, ...Object.keys(textbookPlanMap).filter((name) => (textbookPlanMap[name] ?? "").trim())])]
      : Object.keys(textbookPlanMap).filter((name) => (textbookPlanMap[name] ?? "").trim());
  // key = scope token(학교+학년). 같은 학교 다른 학년은 별도 편집기.
  const planSchoolNames = (() => {
    if (progressMode === "mixed") {
      const names = [...examInputTokens];
      for (const name of Object.keys(schoolPlanMap)) {
        if ((schoolPlanMap[name] ?? "").trim() && !names.includes(name)) {
          names.push(name);
        }
      }
      return names;
    }
    const names = Object.keys(schoolPlanMap).filter((name) => (schoolPlanMap[name] ?? "").trim());
    if (progressMode === "legacy_exam") {
      for (const name of memberScopeTokens) {
        if (!names.includes(name)) {
          names.push(name);
        }
      }
    }
    return names;
  })();
  const showStructuredPlans = planTextbookNames.length > 0 || planSchoolNames.length > 0 ||
    (progressMode === "mixed" && (hasRegularHomeworkStudents || manualTextbookPlans.length > 0));

  // mixed 구획 판정 — 저장 필드(school/textbook) 우선, 작성 중 항목은 section 플래그
  const assignmentSection = (item: AssignmentItem) => mixedItemSection(item, regularStudentIdSet);
  const taskSection = (item: TaskFormItem) => mixedItemSection(item, regularStudentIdSet);

  // ── [지난 수업에서 가져오기] — 후보는 다이얼로그를 열 때 현재 (group, lesson_date) 기준으로 서버에서
  // 조회한다 (폼에서 날짜를 바꾸면 새 날짜 기준으로 다시 resolve — 이전 날짜 후보가 남지 않는다).
  // 분류는 현재 폼 상태 기준으로 매 렌더 파생된다 (다이얼로그를 다시 열면 이미 가져온 항목은
  // duplicate로 자동 제외 — 중복 가져오기 방지). 적용은 아래 applyPreviousLessonImport에서
  // 필요한 섹션만 merge — 폼 전체 교체/DB 변경/Todo 생성 없음.
  const [importOpen, setImportOpen] = useState(false);
  const [importState, setImportState] = useState<{
    key: string;
    data: LessonImportCandidates | null;
    error: string | null;
    loading: boolean;
  }>({ key: "", data: null, error: null, loading: false });
  const importKey = `${group.id}:${classDate}`;
  const importData = importState.key === importKey ? importState.data : null;
  const openImport = () => {
    setImportOpen(true);
    setImportState({ key: importKey, data: null, error: null, loading: true });
    void getLessonImportCandidatesAction({ groupId: group.id, lessonDate: classDate }).then((result) => {
      setImportState((prev) =>
        prev.key !== importKey
          ? prev
          : "candidates" in result
            ? { key: importKey, data: result.candidates, error: null, loading: false }
            : { key: importKey, data: null, error: result.error, loading: false },
      );
    });
  };
  const importTextbookTextByName: Record<string, string> =
    progressMode === "mixed"
      ? Object.fromEntries(manualTextbookProgress.map((item) => [item.name, item.text]))
      : textbookProgressMap;
  const classifyPlans = (plans: LessonImportCandidates["plans"]): ClassifiedPlan[] =>
    classifyPlanImports({
      mode: progressMode,
      plans,
      activeTargetTokens: examInputTokens,
      memberScopeTokens,
      regularTextbooks: textbooks,
      canAddRegular: hasRegularStudents,
      currentSchoolText: schoolProgressMap,
      currentTextbookText: importTextbookTextByName,
      currentMemo: defaultProgress,
    });
  const importPlans = importData ? classifyPlans(importData.plans) : [];
  const importLegacyPlans = importData?.legacy ? classifyPlans(importData.legacy.plans) : [];
  const importHomework = importData
    ? classifyHomeworkImports({
        mode: progressMode,
        entries: importData.homework,
        activeTargetTokens: examInputTokens,
        memberScopeTokens,
        regularTextbooks: textbooks,
        targets: progressTargets,
        students: currentHomeworkStudents,
        existing: assignments,
      })
    : [];
  const importTasks = importData
    ? classifyTaskImports({
        mode: progressMode,
        entries: importData.tasks,
        activeTargetTokens: examInputTokens,
        memberScopeTokens,
        regularTextbooks: textbooks,
        existing: tasks,
      })
    : [];

  // 진도 import의 canonical destination — 본문 [지난 수업에서 가져오기]와 이전 수업 기록 패널이 공유한다.
  // 같은 이름(교재/학교)에 여러 source가 있으면 줄바꿈으로 이어 붙인다 (mergeImportedPlanText: 기존 내용 유지 +
  // 이미 들어 있는 블록은 다시 붙이지 않음). kind는 저장된 structured context 그대로 (문자열 추론 없음).
  const applyClassifiedPlans = (plans: readonly ClassifiedPlan[]) => {
    const grouped = new Map<string, { kind: ClassifiedPlan["kind"]; name: string; texts: string[] }>();
    for (const plan of plans) {
      // 학교 계획은 scope token(학교+학년)이 identity — 같은 학교 다른 학년이 합쳐지지 않는다
      const name = plan.kind === "school" ? scopeToken(plan.name, plan.grade ?? null) : plan.name;
      const key = `${plan.kind}:${name}`;
      const entry = grouped.get(key) ?? { kind: plan.kind, name, texts: [] };
      entry.texts.push(plan.text);
      grouped.set(key, entry);
    }
    for (const { kind, name, texts } of grouped.values()) {
      if (kind === "school") {
        // scope token 키 갱신 — 기존 textarea key가 그대로라 remount/IME 영향 없음
        setSchoolProgressMap((prev) => ({ ...prev, [name]: mergeImportedPlanText(prev[name] ?? "", texts) }));
      } else if (kind === "textbook") {
        if (progressMode === "mixed") {
          // 수동 추가 버튼과 같은 shape — 기존 item은 id 유지한 채 내용만 채운다
          setManualTextbookProgress((prev) =>
            applyTextbookPlanToManualProgress(
              prev,
              name,
              mergeImportedPlanText(prev.find((item) => item.name === name)?.text ?? "", texts),
            ),
          );
        } else {
          setTextbookProgressMap((prev) => ({ ...prev, [name]: mergeImportedPlanText(prev[name] ?? "", texts) }));
        }
      } else {
        // legacy raw — canonical destination은 기타 진도 메모
        setDefaultProgress((prev) => mergeImportedPlanText(prev, texts));
      }
    }
  };

  // 이전 수업 기록 패널 [가져오기] — 본문과 같은 분류. 명시적 1회 클릭이라 conflict(다른 내용이 이미 있음)도
  // 덮어쓰지 않고 이어 붙인다. duplicate(이미 들어 있음)/incompatible(현재 모드에 맞는 칸 없음)은 건너뛴다.
  // DB 호출 없음 — 저장은 기존 autosave/임시 저장/수업 기록 완료.
  useEffect(() => {
    sidebarImportRef.current = (candidates) => {
      const classified = classifyPlans(candidates);
      const apply = classified.filter((plan) => plan.status === "importable" || plan.status === "conflict");
      const duplicates = classified.filter((plan) => plan.status === "duplicate").length;
      const incompatible = classified.filter((plan) => plan.status === "incompatible");
      applyClassifiedPlans(apply);
      const parts = [
        apply.length > 0 ? `${apply.length}개 항목을 가져왔어요.` : "",
        duplicates > 0 ? `이미 들어 있는 항목 ${duplicates}개는 건너뛰었어요.` : "",
        incompatible.length > 0 ? `${incompatible.length}개는 가져올 수 없어요 (${incompatible[0].reason})` : "",
      ].filter(Boolean);
      showImportNotice(parts.length > 0 ? parts.join(" ") : "가져올 내용이 없어요.");
    };
  });

  const applyPreviousLessonImport = (selection: ImportSelection) => {
    let importedCount = 0;
    // 계획 → 오늘 진도: importable(현재 필드가 비어 있거나 같은 내용)만 — 기존 입력을 덮어쓰지 않는다.
    const plansToApply = [
      ...(selection.plan ? importPlans : []),
      ...(selection.legacy ? importLegacyPlans : []),
    ].filter((plan) => plan.status === "importable");
    applyClassifiedPlans(plansToApply);
    importedCount += plansToApply.length;
    if (selection.homework) {
      const copies = importHomework
        .filter((item) => item.status === "importable")
        .map((item) => ({
          key: globalThis.crypto.randomUUID(),
          // NEW row id — 원본 id/완료 상태를 복사하지 않는다 (새 숙제는 completed=false로 저장)
          id: globalThis.crypto.randomUUID(),
          content: item.content,
          // 지난 due_date는 복사하지 않는다 — 신규 숙제와 동일한 기본값(다음 실제 수업일) 정책
          dueDate: nextClassDateAfter(scheduleDays, classDate) ?? "",
          textbook: item.textbook,
          school: item.school,
          grade: item.grade ?? "",
          assignedStudentId: item.assignedStudentId ?? "",
          ...(progressMode === "mixed"
            ? { section: (item.school ? "exam" : "regular") as "exam" | "regular" }
            : {}),
        }));
      if (copies.length > 0) {
        setAssignments((prev) => [...prev, ...copies]);
        importedCount += copies.length;
      }
    }
    if (selection.tasks) {
      const copies = importTasks
        .filter((item) => item.status === "importable")
        .map((item) => ({
          key: globalThis.crypto.randomUUID(),
          // NEW stable id — Final Save에서 새 linked Todo 1개 (복사 시점 Todo 생성 0)
          id: globalThis.crypto.randomUUID(),
          textbook: item.textbook,
          school: item.school,
          grade: item.grade ?? "",
          content: item.content,
          // 지난 날짜 미복사 — 날짜 없으면 기존 정책(수업 다음날)이 Final Save에서 적용
          dueDate: "",
          ...(progressMode === "mixed"
            ? { section: (item.school ? "exam" : "regular") as "exam" | "regular" }
            : {}),
        }));
      if (copies.length > 0) {
        setTasks((prev) => [...prev, ...copies]);
        importedCount += copies.length;
      }
    }
    setImportOpen(false);
    if (importedCount > 0) {
      showImportNotice(`${importedCount}개 항목을 가져왔어요.`);
    }
  };

  const importButton = (
    <button
      type="button"
      onClick={openImport}
      className="flex min-h-9 shrink-0 items-center gap-1 rounded-xl border border-[#e2d8f3] bg-white px-2.5 text-sm font-medium text-[#6652b9] transition hover:bg-[#faf7ff]"
    >
      <History className="h-3.5 w-3.5" aria-hidden /> 지난 수업에서 가져오기
    </button>
  );

  // 다음 수업 계획 textarea 렌더러 — 진도와 동일하게 세 모드가 같은 요소를 공유
  // (key = 이름 스냅샷, 순서/구획 재배치에도 remount 없음 — IME 보호)
  const textbookPlanField = (name: string) => (
    <label key={`tb-${name}`} className="block min-w-0">
      <span className="form-label mb-1 flex items-center gap-1.5 font-semibold text-[#3e7d6b]">
        <span aria-hidden>📘</span>
        <span className="min-w-0 truncate">{name}</span>
      </span>
      <textarea
        value={textbookPlanMap[name] ?? ""}
        onChange={(event) => {
          const value = event.target.value;
          setTextbookPlanMap((prev) => ({ ...prev, [name]: value }));
        }}
        rows={2}
        aria-label={`${name} 다음 수업 계획`}
        className="w-full rounded-2xl border border-[#ece0db] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
        placeholder={"p.51~55\n관계대명사 목적격"}
      />
    </label>
  );
  // legacy(학년 미지정) 학교 섹션을 사용자가 고른 학년 scope로 옮긴다 — 자동 변환은 없다.
  // 대상 학년에 이미 내용이 있으면 덮어쓰지 않고 이어 붙인다 (mergeImportedPlanText).
  const moveSchoolSection = (
    setMap: (update: (prev: Record<string, string>) => Record<string, string>) => void,
    fromToken: string,
    toToken: string,
  ) =>
    setMap((prev) => {
      if (!toToken || fromToken === toToken) {
        return prev;
      }
      const next = { ...prev };
      next[toToken] = mergeImportedPlanText(prev[toToken] ?? "", [prev[fromToken] ?? ""]);
      delete next[fromToken];
      return next;
    });
  // 학년 미지정 섹션 헤더의 [학년 지정] select — 같은 학교의 현재 학년 scope만 후보
  const legacyGradeAssign = (
    token: string,
    kindLabel: string,
    setMap: (update: (prev: Record<string, string>) => Record<string, string>) => void,
  ) => {
    const scope = parseScopeToken(token);
    if (scope.grade !== null) {
      return null;
    }
    const options = gradeScopesForSchool(scope.school);
    if (options.length === 0) {
      return null;
    }
    return (
      <select
        value=""
        onChange={(event) => moveSchoolSection(setMap, token, event.target.value)}
        aria-label={`${scope.school} 학년 미지정 ${kindLabel}을 옮길 학년 선택`}
        className="ml-auto min-h-[32px] shrink-0 rounded-lg border border-[#e8c9b0] bg-[#fdf1e6] px-2 text-sm font-medium text-[#a2643c] outline-none"
      >
        <option value="">학년 지정</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {formatScopeToken(option)}(으)로 옮기기
          </option>
        ))}
      </select>
    );
  };
  // 학교명만 말줄임하고 학년은 항상 보이게 분리 렌더 (긴 학교명이 학년을 가리지 않게)
  const scopeLabelParts = (token: string) => {
    const scope = parseScopeToken(token);
    return (
      <>
        <span className="min-w-0 truncate">{scope.school}</span>
        {scope.grade ? (
          <span className="shrink-0">· {gradeDisplay[scope.grade as StudentGrade]}</span>
        ) : null}
      </>
    );
  };
  const scopeFieldLabel = (token: string) => (
    <>
      {scopeLabelParts(token)}
      {parseScopeToken(token).grade === null && memberScopeTokens.length > 0 ? (
        <span className="caption-text shrink-0 font-normal text-[#7b746f]">· 학년 미지정</span>
      ) : null}
    </>
  );

  // key = scope token (같은 학교라도 학년별로 다른 편집기)
  const schoolPlanField = (name: string) => {
    // mixed에서 비대상(설정 변경 전 draft 등) 학교 계획은 보존 캡션과 함께 표시
    const preservedOnly = progressMode === "mixed" && !examInputTokens.includes(name);
    return (
      <div key={`sc-${name}`} className="block min-w-0">
        <span className="form-label mb-1 flex flex-wrap items-center gap-1.5 font-semibold text-[#a2643c]">
          <span aria-hidden>🏫</span>
          {scopeFieldLabel(name)}
          {preservedOnly ? (
            <span className="caption-text shrink-0 font-normal text-[#7b746f]">
              · 기존 작성 계획 — 저장 시 그대로 보존돼요
            </span>
          ) : null}
          {legacyGradeAssign(name, "계획", setSchoolPlanMap)}
        </span>
        <textarea
          value={schoolPlanMap[name] ?? ""}
          onChange={(event) => {
            const value = event.target.value;
            setSchoolPlanMap((prev) => ({ ...prev, [name]: value }));
          }}
          rows={2}
          aria-label={`${formatScopeToken(name)} 다음 수업 계획`}
          className="w-full rounded-2xl border border-[#e8c9b0] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#e0b28c] placeholder:text-[#a79996]"
          placeholder={"중간고사 서술형 대비\n(시험 기간 계획)"}
        />
      </div>
    );
  };

  // 진도 편집기 구성 — 계획과 동일 정책: 이미 내용이 있는 반대 context는 보존 표시(자동 변환/삭제 없음).
  //   regular(OFF)   : 교재 편집기 전체 + 내용 있는 학교 진도(과거 ON draft/기록) 보존 표시
  //   legacy_exam    : 학교 편집기(학생 학교 전체) + 내용 있는 교재 진도 보존 표시 (PHASE 1 이전 방식)
  //   mixed          : 학교는 자동, 교재는 stable local item으로 수동 추가 (아래 별도 UI).
  const progressTextbookNames =
    progressMode === "regular"
      ? textbooks
      : textbooks.filter((name) => (textbookProgressMap[name] ?? "").trim());
  const progressSchoolNames = (() => {
    if (progressMode === "mixed") {
      // 활성 target scope 먼저(학교 가나다 → 학년), 이어서 내용이 남아 있는 다른 scope 키
      // (설정 변경 전 draft/legacy 기록 보존 — filter로 지우지 않는다)
      const names = [...examInputTokens];
      for (const name of Object.keys(schoolProgressMap)) {
        if ((schoolProgressMap[name] ?? "").trim() && !names.includes(name)) {
          names.push(name);
        }
      }
      return names;
    }
    const names = Object.keys(schoolProgressMap).filter((name) =>
      (schoolProgressMap[name] ?? "").trim(),
    );
    if (progressMode === "legacy_exam") {
      // 대상 미설정 그룹도 입력은 학교+학년 scope 단위 (같은 학교 다른 학년 섞임 방지)
      for (const name of memberScopeTokens) {
        if (!names.includes(name)) {
          names.push(name);
        }
      }
    }
    return names;
  })();
  const showStructuredProgress = progressTextbookNames.length > 0 || progressSchoolNames.length > 0 ||
    (progressMode === "mixed" && (hasRegularStudents || manualTextbookProgress.length > 0));

  // 진도 textarea 렌더러 — regular/legacy/mixed 세 모드가 같은 요소를 공유한다.
  // key는 이름 스냅샷(`tb-`/`sc-` prefix)으로 모드/표시 순서와 무관한 stable identity —
  // 입력 중 리스트가 재계산돼도 remount가 없어 한글 IME 조합이 끊기지 않는다 (index 키 금지).
  const textbookProgressField = (name: string) => (
    <label key={`tb-${name}`} className="block min-w-0">
      <span className="form-label mb-1 flex items-center gap-1.5 font-semibold text-[#6652b9]">
        <span aria-hidden>📘</span>
        <span className="min-w-0 truncate">{name}</span>
      </span>
      <textarea
        value={textbookProgressMap[name] ?? ""}
        onChange={(event) => {
          const value = event.target.value;
          setTextbookProgressMap((prev) => ({ ...prev, [name]: value }));
        }}
        rows={3}
        aria-label={`${name} 진도`}
        className="min-h-[76px] w-full rounded-2xl border border-[#e2d8f3] bg-white px-3 py-2.5 text-base leading-6 outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
        placeholder={"p.42~47\n관계대명사 주격 (여러 줄로 쓸 수 있어요)"}
      />
    </label>
  );
  const schoolProgressField = (name: string) => {
    // mixed에서만 캡션: 활성 target은 현재 학생 수, 비대상(설정 변경 전 draft 등)은 보존 안내
    const isActiveTarget = progressMode === "mixed" && examInputTokens.includes(name);
    const preservedOnly = progressMode === "mixed" && !isActiveTarget;
    // 같은 학교 다른 학년 학생은 합산하지 않는다 (scope 단위 인원)
    const count = studentCountOfScope(name);
    return (
      <div key={`sc-${name}`} className="block min-w-0">
        <span className="form-label mb-1 flex flex-wrap items-center gap-1.5 font-semibold text-[#a2643c]">
          <span aria-hidden>🏫</span>
          {scopeFieldLabel(name)}
          {isActiveTarget && count > 0 ? (
            <span className="caption-text shrink-0 font-normal text-[#7b746f]">· {count}명</span>
          ) : null}
          {preservedOnly ? (
            <span className="caption-text shrink-0 font-normal text-[#7b746f]">
              · 기존 작성 진도 — 저장 시 그대로 보존돼요
            </span>
          ) : null}
          {legacyGradeAssign(name, "진도", setSchoolProgressMap)}
        </span>
        <textarea
          value={schoolProgressMap[name] ?? ""}
          onChange={(event) => {
            const value = event.target.value;
            setSchoolProgressMap((prev) => ({ ...prev, [name]: value }));
          }}
          rows={3}
          aria-label={`${formatScopeToken(name)} 진도`}
          className="min-h-[76px] w-full rounded-2xl border border-[#e8c9b0] bg-white px-3 py-2.5 text-base leading-6 outline-none focus:border-[#e0b28c] placeholder:text-[#a79996]"
          placeholder={"중간고사 문법 범위 1~3과\n(여러 줄로 쓸 수 있어요)"}
        />
      </div>
    );
  };

  // 학교 context 컨트롤 — value/options/onChange 모두 scope token(학교+학년).
  // scope가 여러 개면 Select(ON에서만), 1개면 자동 chip, 0개면 안내 chip
  // (작성/저장은 가능 — 가짜 값 저장 없음). 과거 스냅샷(legacy 학년 미지정 포함)은
  // 목록에 없어도 값을 보존해 표시하고, 사용자가 학년 scope를 고르면 그때 옮겨진다.
  const schoolContextControl = (
    value: string,
    onChange: (next: string) => void,
    ariaLabel: string,
    // 선택 가능한 scope 목록 — 기본은 현재 학생 (학교,학년) 전체, mixed 시험 구획은 활성 target만.
    scopeOptions: string[] = memberScopeTokens,
  ) => {
    if (examPeriod && (scopeOptions.length > 1 || (scopeOptions.length === 1 && value !== scopeOptions[0]))) {
      const options =
        value && !scopeOptions.includes(value) ? [value, ...scopeOptions] : scopeOptions;
      return (
        <label className="form-label flex items-center gap-2 text-[#7c6d69]">
          <span className="shrink-0">대상</span>
          <select
            value={value}
            onChange={(event) => onChange(event.target.value)}
            aria-label={ariaLabel}
            className="min-h-[36px] w-full min-w-0 rounded-xl border border-[#e8c9b0] bg-[#fdf1e6] px-2.5 py-1.5 text-base font-medium text-[#a2643c] outline-none"
          >
            <option value="">학교 · 학년 선택</option>
            {options.map((token) => (
              <option key={token} value={token}>
                {formatScopeToken(token)}
                {parseScopeToken(token).grade === null && memberScopeTokens.length > 0
                  ? " (학년 미지정)"
                  : ""}
              </option>
            ))}
          </select>
        </label>
      );
    }
    const label = value || scopeOptions[0] || "";
    return (
      <div className="form-label flex items-center gap-2 text-[#7c6d69]">
        <span className="shrink-0">대상</span>
        <span className="flex min-h-[36px] w-full min-w-0 items-center gap-1 rounded-xl border border-[#e8c9b0] bg-[#fdf1e6] px-2.5 text-sm font-medium text-[#a2643c]">
          {label ? (
            scopeLabelParts(label)
          ) : (
            <span className="min-w-0 truncate">
              등록된 학교가 없어요 — 학생 정보에 학교를 등록해주세요.
            </span>
          )}
        </span>
      </div>
    );
  };

  // 숙제 대상 후보 — 현재 선택된 그룹 학생만 (전체 학생 목록 사용 금지).
  // 시험 기간 ON + 학교 context(scope token)가 정해진 숙제는 그 학교·학년 학생만
  // (같은 학교 다른 학년 학생도 섞이지 않게 — legacy 학년 미지정은 그 학교 전체).
  // 이미 조회돼 prop으로 들어온 students를 그대로 쓰므로 숙제 개수와 무관하게 추가 쿼리 0.
  const homeworkAudienceOptions = (scopeContext: string, section?: "exam" | "regular") => {
    // mixed: 구획이 학생 후보를 결정한다 — 시험 숙제는 그 scope 학생만, 일반 숙제는 일반 학생만
    // (시험 학생이 일반 후보에, 다른 학교·학년 학생이 시험 후보에 절대 섞이지 않는다).
    if (progressMode === "mixed" && section) {
      if (section === "regular") {
        return sortByKoreanName(
          regularModeStudents,
          (student) => student.name,
          (student) => student.studentId,
        );
      }
      // 시험 구획 — 칸이 비어 있어도 단일 활성 target이면 그 scope가 표시되므로 후보도 맞춘다
      const token = scopeContext.trim() || (examInputTokens.length === 1 ? examInputTokens[0] : "");
      return sortByKoreanName(
        token ? studentsOfScope(currentHomeworkStudents, parseScopeToken(token)) : [],
        (student) => student.name,
        (student) => student.studentId,
      );
    }
    // regular/legacy — ON+scope면 그 scope 학생만, 아니면 그룹 전체
    const token = scopeContext.trim() || (examPeriod ? memberScopeTokens[0] ?? "" : "");
    const pool =
      examPeriod && token
        ? studentsOfScope(currentHomeworkStudents, parseScopeToken(token))
        : currentHomeworkStudents;
    return sortByKoreanName(
      pool,
      (student) => student.name,
      (student) => student.studentId,
    );
  };

  // 대상 학생 Select — 첫 option은 항상 "공통"(가짜 학생 row가 아니라 빈 값).
  // 저장된 대상이 현재 후보에 없으면(그룹/학교가 바뀐 과거 항목) 그 항목만 앞에 보존 표시한다.
  const audienceControl = (
    value: string,
    schoolContext: string,
    onChange: (next: string) => void,
    ariaLabel: string,
    section?: "exam" | "regular",
  ) => {
    const options = homeworkAudienceOptions(schoolContext, section);
    const savedOutsider =
      value && !options.some((student) => student.studentId === value)
        ? students.find((student) => student.studentId === value) ?? {
            studentId: value,
            name: initialAssignments.find((item) => item.assignedStudentId === value)?.assignedStudentName ?? "기존 지정 학생",
          }
        : null;
    return (
      <label className="form-label flex items-center gap-2 text-[#7c6d69]">
        <span className="shrink-0">학생</span>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={ariaLabel}
          className="min-h-[36px] w-full min-w-0 rounded-xl border border-[#dfe4ee] bg-[#f5f7fb] px-2.5 py-1.5 text-base font-medium text-[#4a5568] outline-none"
        >
          <option value="">공통</option>
          {savedOutsider ? (
            <option key={savedOutsider.studentId} value={savedOutsider.studentId}>
              {savedOutsider.name}
            </option>
          ) : null}
          {options.map((student) => (
            <option key={student.studentId} value={student.studentId}>
              {student.name}
            </option>
          ))}
        </select>
      </label>
    );
  };

  // 학교·학년 context가 바뀌면 그 scope 학생이 아닌 대상은 공통으로 되돌린다 —
  // 다른 학교·학년 숙제에 남의 학생 id가 몰래 남지 않게 (작성 중 입력에만 적용).
  const audienceForSchool = (studentId: string, nextScope: string, section?: "exam" | "regular") => {
    if (!studentId) {
      return "";
    }
    return homeworkAudienceOptions(nextScope, section).some(
      (student) => student.studentId === studentId,
    )
      ? studentId
      : "";
  };

  // ── PHASE 3: 숙제/할 일 항목 렌더러 — 단일 목록(regular/legacy)과 mixed 두 구획이
  // 같은 요소를 공유한다. key는 item.key(stable), index는 전체 배열 기준(구획으로 나눠도
  // aria 라벨이 겹치지 않게). mixed 시험 구획의 학교 options는 활성 target만,
  // 일반 구획은 일반 교재 select — 저장된 비대상 학교/과거 값은 보존 표시된다. ──
  const renderAssignmentItem = (item: AssignmentItem, index: number) => {
    const section = progressMode === "mixed" ? assignmentSection(item) : null;
    const useSchoolControl = section ? section === "exam" : isSchoolContextItem(item);
    return (
      <div
        key={item.key}
        className="min-w-0 rounded-2xl border border-[#ece0db] bg-[#fffdfb] p-2.5"
      >
        {/* 내용 칸 아래에 완료일 카드가 오는 세로 배치 (화면 폭과 무관) */}
        <div className="flex min-w-0 flex-col gap-2">
          {useSchoolControl ? (
            // 학교 context — mixed 시험 구획은 활성 target scope만, legacy는 학생 (학교,학년) 전체.
            // 저장 필드는 school/grade 분리 — token은 컨트롤 안에서만 쓴다.
            schoolContextControl(
              item.school ? scopeToken(item.school, item.grade || null) : "",
              (next) =>
                setAssignments((prev) =>
                  prev.map((it) => {
                    if (it.key !== item.key) {
                      return it;
                    }
                    const scope = next ? parseScopeToken(next) : null;
                    return {
                      ...it,
                      school: scope?.school ?? "",
                      grade: scope?.grade ?? "",
                      // 새 scope 학생이 아니면 대상은 공통으로 안전하게 reset
                      assignedStudentId: audienceForSchool(
                        it.assignedStudentId,
                        next,
                        section ?? undefined,
                      ),
                    };
                  }),
                ),
              `숙제 ${index + 1} 학교·학년 선택`,
              section === "exam" ? examInputTokens : memberScopeTokens,
            )
          ) : textbooks.length > 0 || item.textbook ? (
            // 숙제별 교재 연결(선택) — 같은 교재로 여러 숙제 가능, 자동 생성 없음
            <label className="form-label flex items-center gap-2 text-[#7c6d69]">
              <span className="shrink-0">교재</span>
              <select
                value={item.textbook}
                onChange={(event) => {
                  const value = event.target.value;
                  setAssignments((prev) =>
                    prev.map((it) => (it.key === item.key ? { ...it, textbook: value } : it)),
                  );
                }}
                aria-label={`숙제 ${index + 1} 교재 선택`}
                className="min-h-[36px] w-full min-w-0 rounded-xl border border-[#e2d8f3] bg-[#f8f5fd] px-2.5 py-1.5 text-base font-medium text-[#6652b9] outline-none"
              >
                <option value="">교재 없음 / 기타</option>
                {[...new Set([...(item.textbook ? [item.textbook] : []), ...textbooks])].map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {/* 대상 학생 — 교재/학교 바로 아래. 기본값 공통, 교재 변경과는 독립.
              mixed: 시험 구획 = 그 학교·학년 학생만, 일반 구획 = 일반 학생만 */}
          {audienceControl(
            item.assignedStudentId,
            item.school ? scopeToken(item.school, item.grade || null) : "",
            (next) =>
              setAssignments((prev) =>
                prev.map((it) => (it.key === item.key ? { ...it, assignedStudentId: next } : it)),
              ),
            `숙제 ${index + 1} 학생 선택`,
            section ?? undefined,
          )}
          <textarea
            value={item.content}
            onChange={(event) => {
              const value = event.target.value;
              setAssignments((prev) =>
                prev.map((it) => (it.key === item.key ? { ...it, content: value } : it)),
              );
            }}
            rows={2}
            maxLength={500}
            aria-label={`숙제 ${index + 1} 내용`}
            placeholder={"백발백중 5과 문법 문제\n(여러 줄로 적을 수 있어요)"}
            className="min-h-[58px] w-full min-w-0 rounded-xl border border-[#ece0db] bg-white px-3 py-2 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
          />
          <div className="flex min-w-0 items-center justify-between gap-1.5">
            <span className="flex min-h-[38px] min-w-0 max-w-full items-center gap-1.5 rounded-xl border border-[#e2d8f3] bg-[#f8f5fd] px-2.5 text-sm font-medium text-[#6652b9]">
              <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <input
                type="date"
                aria-label={`숙제 ${index + 1} 완료일`}
                value={item.dueDate}
                min={addDaysStr(classDate, 1)}
                onChange={(event) => {
                  const value = event.target.value;
                  setAssignments((prev) =>
                    prev.map((it) => (it.key === item.key ? { ...it, dueDate: value } : it)),
                  );
                }}
                className="w-full min-w-0 max-w-[140px] bg-transparent text-base font-medium text-[#6652b9] outline-none"
              />
            </span>
            <button
              type="button"
              onClick={() => setAssignments((prev) => prev.filter((it) => it.key !== item.key))}
              aria-label={`숙제 ${index + 1} 삭제`}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#8a7b77] transition hover:bg-[#fdf4f1] hover:text-[#8f625f]"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    );
  };

  // ── 여러 학생에게 동일 숙제 배정 — dialog 임시 state (확정 전에는 form 무변화 = dirty 없음).
  // 후보는 기존 homeworkAudienceOptions(현재 그룹 + regular/exam/mixed 규칙) 그대로,
  // 확정 시 선택 학생 수만큼 "독립적인 학생 지정 숙제"를 한 번의 state update로 추가한다.
  // Common(공통) 변환 없음: 전원 선택해도 학생별 항목이 각각 생성된다.
  const [multiAssignOpen, setMultiAssignOpen] = useState(false);
  const [multiAssignSection, setMultiAssignSection] = useState<"exam" | "regular" | undefined>(
    undefined,
  );
  const [multiStudentIds, setMultiStudentIds] = useState<string[]>([]);
  const [multiContent, setMultiContent] = useState("");
  const [multiDueDate, setMultiDueDate] = useState("");
  const [multiTextbook, setMultiTextbook] = useState("");
  // 여러 학생 숙제의 학교 context — scope token(학교+학년)
  const [multiSchool, setMultiSchool] = useState("");

  // 새 숙제/할 일의 기본 학교 context scope token — 후보가 정확히 1개일 때만 자동 선택
  // (mixed 시험 구획 = 활성 target, legacy = 현재 학생 (학교,학년) 조합, 일반 구획 = 없음)
  const defaultScopeToken = (section?: "exam" | "regular") =>
    section === "exam"
      ? examInputTokens.length === 1
        ? examInputTokens[0]
        : ""
      : section === "regular"
        ? ""
        : examPeriod && memberScopeTokens.length === 1
          ? memberScopeTokens[0]
          : "";
  const scopeFields = (token: string) => {
    const scope = token ? parseScopeToken(token) : null;
    return { school: scope?.school ?? "", grade: scope?.grade ?? "" };
  };

  // 열 때마다 빈 선택으로 초기화 — context/기본 마감일은 addAssignment와 동일 규칙 재사용
  const openMultiAssign = (section?: "exam" | "regular") => {
    setMultiAssignSection(section);
    setMultiStudentIds([]);
    setMultiContent("");
    setMultiDueDate(nextClassDateAfter(scheduleDays, classDate) ?? "");
    setMultiTextbook(
      section === "exam"
        ? ""
        : section === "regular" || !examPeriod
          ? textbooks.length === 1
            ? textbooks[0]
            : ""
          : "",
    );
    setMultiSchool(defaultScopeToken(section));
    setMultiAssignOpen(true);
  };

  const confirmMultiAssign = () => {
    // canonical 후보 순서(현재 학생 목록 순) 그대로 생성 — 새 정렬 강제 없음
    const orderedIds = homeworkAudienceOptions(multiSchool, multiAssignSection)
      .filter((student) => multiStudentIds.includes(student.studentId))
      .map((student) => student.studentId);
    if (orderedIds.length === 0) {
      return;
    }
    const multiScope = scopeFields(multiSchool);
    setAssignments((prev) => [
      ...prev,
      ...buildStudentHomeworkItems({
        studentIds: orderedIds,
        content: multiContent,
        dueDate: multiDueDate,
        textbook: multiTextbook,
        school: multiScope.school,
        grade: multiScope.grade,
        section: multiAssignSection,
      }),
    ]);
    setMultiAssignOpen(false);
  };

  // 숙제 추가 — mixed는 구획별 entry point(잘못된 context 선택 방지), 그 외는 기존 규칙.
  // id는 추가 시점 발급(첫 저장부터 같은 id로 insert — idempotent sync), 대상 기본값은 공통.
  const addAssignment = (section?: "exam" | "regular") =>
    setAssignments((prev) => [
      ...prev,
      {
        key: globalThis.crypto.randomUUID(),
        id: globalThis.crypto.randomUUID(),
        content: "",
        // 기본 완료일 = 이 그룹의 다음 실제 수업일 (시간표 없으면 빈 값 — 직접 선택)
        dueDate: nextClassDateAfter(scheduleDays, classDate) ?? "",
        textbook:
          section === "exam"
            ? ""
            : section === "regular" || !examPeriod
              ? textbooks.length === 1
                ? textbooks[0]
                : ""
              : "",
        ...scopeFields(defaultScopeToken(section)),
        assignedStudentId: "",
        ...(section ? { section } : {}),
      },
    ]);

  const renderTaskItem = (task: TaskFormItem, index: number) => {
    const section = progressMode === "mixed" ? taskSection(task) : null;
    const useSchoolControl = section ? section === "exam" : isSchoolContextItem(task);
    return (
      <div
        key={task.key}
        className="min-w-0 rounded-2xl border border-[#e2d8f3] bg-[#fbf9ff] p-2.5"
      >
        <div className="flex min-w-0 flex-col gap-2">
          {useSchoolControl ? (
            schoolContextControl(
              task.school ? scopeToken(task.school, task.grade || null) : "",
              (next) =>
                setTasks((prev) =>
                  prev.map((it) => (it.key === task.key ? { ...it, ...scopeFields(next) } : it)),
                ),
              `할 일 ${index + 1} 학교·학년 선택`,
              section === "exam" ? examInputTokens : memberScopeTokens,
            )
          ) : textbooks.length > 0 || task.textbook ? (
            <label className="form-label flex items-center gap-2 text-[#7c6d69]">
              <span className="shrink-0">교재</span>
              <select
                value={task.textbook}
                onChange={(event) => {
                  const value = event.target.value;
                  setTasks((prev) =>
                    prev.map((it) => (it.key === task.key ? { ...it, textbook: value } : it)),
                  );
                }}
                aria-label={`할 일 ${index + 1} 교재 선택`}
                className="min-h-[36px] w-full min-w-0 rounded-xl border border-[#e2d8f3] bg-[#f8f5fd] px-2.5 py-1.5 text-base font-medium text-[#5d4ba5] outline-none"
              >
                <option value="">교재 없음 / 기타</option>
                {[...new Set([...(task.textbook ? [task.textbook] : []), ...textbooks])].map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <textarea
            value={task.content}
            onChange={(event) => {
              const value = event.target.value;
              setTasks((prev) =>
                prev.map((it) => (it.key === task.key ? { ...it, content: value } : it)),
              );
            }}
            rows={2}
            maxLength={1000}
            aria-label={`할 일 ${index + 1} 내용`}
            className="min-h-[58px] w-full min-w-0 rounded-xl border border-[#ece0db] bg-white px-3 py-2 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
            placeholder={"프린트 출력\n(여러 줄로 적을 수 있어요)"}
          />
          <div className="flex min-w-0 items-center justify-between gap-1.5">
            <span className="flex min-h-[38px] min-w-0 max-w-full items-center gap-1.5 rounded-xl border border-[#e2d8f3] bg-[#f8f5fd] px-2.5 text-sm font-medium text-[#5d4ba5]">
              <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <input
                type="date"
                aria-label={`할 일 ${index + 1} 날짜 선택 (선택 사항)`}
                value={task.dueDate}
                min={classDate || undefined}
                onChange={(event) => {
                  const value = event.target.value;
                  setTasks((prev) =>
                    prev.map((it) => (it.key === task.key ? { ...it, dueDate: value } : it)),
                  );
                }}
                className="w-full min-w-0 max-w-[140px] bg-transparent text-base font-medium text-[#5d4ba5] outline-none"
              />
            </span>
            <button
              type="button"
              onClick={() => setTasks((prev) => prev.filter((it) => it.key !== task.key))}
              aria-label={`할 일 ${index + 1} 삭제`}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#8a7b77] transition hover:bg-[#fdf4f1] hover:text-[#8f625f]"
            >
              <Trash2 className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      </div>
    );
  };

  // 할 일 추가 — 숙제와 동일한 구획별 entry point. Task에 학생 selector는 없다(Teacher 작업).
  const addTask = (section?: "exam" | "regular") =>
    setTasks((prev) => [
      ...prev,
      {
        key: globalThis.crypto.randomUUID(),
        // stable id를 추가 시점에 발급 — Todo 소유 identity (삭제/재정렬에도 안정)
        id: globalThis.crypto.randomUUID(),
        textbook: "",
        ...scopeFields(defaultScopeToken(section)),
        content: "",
        dueDate: "",
        ...(section ? { section } : {}),
      },
    ]);

  // mixed 구획별 목록 — index는 전체 배열 기준을 유지한다 (aria 라벨/삭제 대상이 어긋나지 않게)
  const indexedAssignments = assignments.map((item, index) => ({ item, index }));
  const examAssignmentRows = indexedAssignments.filter(
    ({ item }) => assignmentSection(item) === "exam",
  );
  const regularAssignmentRows = indexedAssignments.filter(
    ({ item }) => assignmentSection(item) === "regular",
  );
  const indexedTasks = tasks.map((item, index) => ({ item, index }));
  const examTaskRows = indexedTasks.filter(({ item }) => taskSection(item) === "exam");
  const regularTaskRows = indexedTasks.filter(({ item }) => taskSection(item) === "regular");

  // ── 오늘 숙제 공유 (카톡으로 공유) ──────────────────────────────────
  // 공유 순서 = 화면에 보이는 순서: mixed는 시험 구획 → 일반 구획, 그 외는 배열 순서 그대로.
  // 각 항목의 저장된 context(학교/교재)를 그대로 쓴다 — 현재 그룹 설정으로 재분류하지 않는다.
  const assignmentsInDisplayOrder =
    progressMode === "mixed"
      ? [...examAssignmentRows, ...regularAssignmentRows].map(({ item }) => item)
      : assignments;
  const shareableAssignments = shareableHomework(assignmentsInDisplayOrder);

  // 대상 학생 이름 — audience select와 같은 해석 순서: 현재 roster → 저장 스냅샷 이름 → 보존 문구.
  // 학생마다 query하지 않는다 (이미 로드된 폼 데이터 재사용).
  const homeworkShareAudienceName = (assignedStudentId: string): string | null => {
    if (!assignedStudentId) {
      return null;
    }
    return (
      students.find((student) => student.studentId === assignedStudentId)?.name ??
      initialAssignments.find((item) => item.assignedStudentId === assignedStudentId)?.assignedStudentName ??
      "기존 지정 학생"
    );
  };

  const showHomeworkShareNotice = (tone: "ok" | "error", text: string) => {
    setHomeworkShareNotice({ tone, text });
    if (shareNoticeTimerRef.current !== null) {
      window.clearTimeout(shareNoticeTimerRef.current);
    }
    shareNoticeTimerRef.current = window.setTimeout(() => {
      setHomeworkShareNotice(null);
      shareNoticeTimerRef.current = null;
    }, 4000);
  };

  const copyHomeworkShareText = async (text: string, successText: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showHomeworkShareNotice("ok", successText);
    } catch {
      showHomeworkShareNotice("error", "복사하지 못했어요. 다시 시도해주세요.");
    }
  };

  // 명시적 버튼 클릭에서만 실행 — 자동 공유/자동 복사 금지. 저장·draft·DB 작업 없음.
  const shareHomeworkList = async () => {
    if (shareBusyRef.current) {
      return;
    }
    const text = buildHomeworkShareText(
      shareableAssignments.map((item) => ({
        content: item.content,
        textbook: item.textbook,
        school: item.school,
        grade: item.grade,
        assignedStudentName: homeworkShareAudienceName(item.assignedStudentId),
        // 폼의 effective 마감일 그대로 — 기본값(다음 수업일)은 addAssignment가 이미 채웠고,
        // 교사가 바꾼 날짜도 이 값에 즉시 반영되어 있다 (공유용 별도 계산 없음)
        dueDate: item.dueDate,
      })),
      classDate,
    );
    shareBusyRef.current = true;
    try {
      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        try {
          await navigator.share({ text });
        } catch (error) {
          // 사용자가 공유창을 직접 닫은 경우(AbortError) = 정상 종료 — 복사/에러 안내 없음
          if (error instanceof Error && error.name === "AbortError") {
            return;
          }
          await copyHomeworkShareText(text, "공유 기능을 사용할 수 없어 숙제 목록을 복사했어요.");
        }
      } else {
        await copyHomeworkShareText(text, "숙제 목록을 복사했어요.");
      }
    } finally {
      shareBusyRef.current = false;
    }
  };

  // "지난 수업 참고" lookup — student_id 기준 (이름 매칭 금지). read-only 표시 전용이라
  // 폼 state/dirty 스냅샷/draft payload 어디에도 들어가지 않는다.
  const previousEvaluationMap = previousEvaluationByStudent(previousEvaluations?.entries ?? []);

  // ── 수업 안내 공유 (진도/숙제/다음 계획 선택 공유) ─────────────────
  // source = 현재 폼이 이미 파생해 둔 구획들 (섹션 + 기타 raw — mirror 중복/parsing 없음).
  // 다이얼로그가 열려 있는 동안에도 매 렌더 최신 state가 내려가 공유 시점 값이 최신이다.
  const [lessonShareOpen, setLessonShareOpen] = useState(false);
  const lessonShareProgress = {
    schoolSections: schoolProgressSections,
    textbookSections: progressSections,
    extra: defaultProgress,
  };
  const lessonShareNextPlan = {
    schoolSections: schoolPlanSections,
    textbookSections: planSections,
    extra: nextLessonPlan,
  };
  const lessonShareHomework = assignmentsInDisplayOrder.map((item) => ({
    content: item.content,
    textbook: item.textbook,
    school: item.school,
    grade: item.grade,
    dueDate: item.dueDate,
    assignedStudentId: item.assignedStudentId,
    assignedStudentName: homeworkShareAudienceName(item.assignedStudentId),
  }));
  const lessonShareAvailable =
    hasShareableContextSection(lessonShareProgress) ||
    shareableHomework(lessonShareHomework).length > 0 ||
    hasShareableContextSection(lessonShareNextPlan);

  // [전체 학생에게 적용] — 버튼 한 번으로 진도를 전 학생에게.
  // 결석 학생은 기존 정책대로 놓친 진도 기본값으로만 채운다.
  // mixed: 시험 대상 학교 학생 → 자기 학교 진도만, 일반 학생(비대상/학교 미등록) → 일반 교재
  // 진도 mirror만 — 교차 적용 금지, 자기 몫 진도가 비어 있으면 미변경.
  // legacy_exam + 학교별 진도가 있으면: 기존 정책 그대로 — 학생마다 "자기 학교" 진도만 적용
  // (student_id 기준 매칭 — 다른 학교 진도를 섞지 않고, 학교 미등록/해당 학교 진도 없음은 미변경).
  const applyDefaultProgress = () => {
    if (progressMode === "mixed") {
      const studentById = new Map(students.map((student) => [student.studentId, student]));
      setEntries((prev) =>
        Object.fromEntries(
          Object.entries(prev).map(([studentId, entry]) => {
            const student = studentById.get(studentId);
            const applied = scopedMissedProgressCandidate({
              student: { school: student?.school, grade: student?.grade },
              targets: progressTargets,
              schoolSections: schoolProgressSections,
              textbookSections: progressSections,
              extraMemo: defaultProgress,
            });
            if (!applied) {
              return [studentId, entry]; // 자기 몫의 진도 없음 → 교차/임의 적용 없음
            }
            return [
              studentId,
              entry.attendance === "absent"
                ? { ...entry, missedProgress: entry.missedProgress || applied }
                : { ...entry, progress: applied },
            ];
          }),
        ),
      );
      return;
    }

    if (examPeriod && schoolProgressSections.length > 0) {
      // 학생마다 자기 (학교, 학년) 진도만 — 없으면 같은 학교의 legacy(학년 미지정) 진도.
      // 같은 학교 다른 학년의 진도는 절대 적용하지 않는다 (sectionForStudent).
      const studentById = new Map(students.map((student) => [student.studentId, student]));

      setEntries((prev) =>
        Object.fromEntries(
          Object.entries(prev).map(([studentId, entry]) => {
            const student = studentById.get(studentId);
            const section = student
              ? sectionForStudent(schoolProgressSections, { school: student.school, grade: student.grade })
              : null;
            if (!section?.text) {
              return [studentId, entry]; // 학교 미등록/그 학교·학년 진도 없음 → 임의 적용 없음
            }
            const applied = joinDerivedText(
              formatTextbookLinked(sectionDisplayName(section), section.text),
              defaultProgress,
            ).trim();
            return [
              studentId,
              entry.attendance === "absent"
                ? { ...entry, missedProgress: entry.missedProgress || applied }
                : { ...entry, progress: applied },
            ];
          }),
        ),
      );
      return;
    }

    if (!derivedDefaultProgress.trim()) {
      return;
    }

    setEntries((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([studentId, entry]) => [
          studentId,
          entry.attendance === "absent"
            ? { ...entry, missedProgress: entry.missedProgress || derivedDefaultProgress.trim() }
            : { ...entry, progress: derivedDefaultProgress.trim() },
        ]),
      ),
    );
  };

  const save = (status: "draft" | "completed") => {
    setError("");
    setDraftSavedNotice("");
    // [칭찬 한표] 편집기에 [칭찬 추가]로 확정하지 않은 텍스트가 남아 있으면
    // 명시적 저장 시점에 자동 확정한다 — "칭찬을 작성하고 (추가 버튼 없이) 임시 저장"하면
    // 편집기 로컬 텍스트가 payload에 없어 reload 후 사라지던 문제의 수정.
    // autosave는 건드리지 않는다 — 아직 입력 중일 수 있는 텍스트를 임의 확정하지 않음.
    let entriesForSave = entries;
    // 칭찬/보완 패널에 [추가]하지 않은 직접 입력이 남아 있으면 명시적 저장 시점에 자동 확정한다
    // (autosave는 건드리지 않는다 — 아직 입력 중일 수 있는 텍스트를 임의 확정하지 않음).
    const pendingTag = tagDraft.trim();
    if (tagPanel && pendingTag && entries[tagPanel.studentId]) {
      const target = entries[tagPanel.studentId];
      entriesForSave = {
        ...entries,
        [tagPanel.studentId]:
          tagPanel.kind === "praise"
            ? { ...target, praiseComments: addNoteItem(target.praiseComments, pendingTag) }
            : { ...target, improvements: joinNoteItems(addNoteItem(parseNoteItems(target.improvements), pendingTag)) },
      };
      setEntries(entriesForSave);
      setTagDraft("");
      // 클릭 시점 저장 스냅샷/payload가 방금 확정한 항목을 포함하도록 ref도 함께 갱신
      formStateRef.current = { ...formStateRef.current, entries: entriesForSave };
    }
    // 검증 실패는 요약 모달을 닫고 화면의 오류 배너로 보여준다
    // (모달이 열린 채 남으면 아무 일도 안 일어난 것처럼 보인다)
    const failValidation = (message: string) => {
      setShowSummary(false);
      setError(message);
    };

    // 다음 수업 계획은 내용+날짜 한 쌍 (날짜는 수업일 이후) — 교재별 계획 포함 판정
    if (derivedNextLessonPlan.trim() && !nextPlanDate) {
      failValidation("다음 수업 계획 날짜를 선택해주세요.");
      return;
    }
    if (nextPlanDate && classDate && nextPlanDate <= classDate) {
      failValidation("다음 수업 계획 날짜는 수업일 이후로 선택해주세요.");
      return;
    }
    // 숙제 날짜는 선택 사항 — 골랐다면 수업일 이후여야 그 날 To Do로 뜬다
    if (homework.trim() && homeworkDueDate && classDate && homeworkDueDate <= classDate) {
      failValidation("숙제 날짜는 수업일 이후로 선택해주세요.");
      return;
    }
    // 해야 할 일은 내용+날짜 한 쌍 (수업일 당일부터 허용 — 당일 준비 작업 가능)
    // 해야 할 일: 날짜는 선택 사항 (비우면 수업일+1) — 골랐다면 수업일 당일부터
    for (const task of tasks) {
      if (task.content.trim() && task.dueDate && classDate && task.dueDate < classDate) {
        failValidation("해야 할 일 날짜는 수업일부터 선택할 수 있어요.");
        return;
      }
    }
    // 오늘 숙제(구조화): 완전히 빈 행은 조용히 제외, 일부만 채운 행은 안내
    const cleanedAssignments = assignments.filter(
      (item) => item.content.trim() || item.dueDate,
    );
    for (const item of cleanedAssignments) {
      if (!item.content.trim()) {
        failValidation("숙제 내용을 입력해주세요.");
        return;
      }
      if (!item.dueDate) {
        failValidation("숙제 완료일을 선택해주세요.");
        return;
      }
      if (classDate && item.dueDate <= classDate) {
        failValidation("숙제 완료일은 수업일 이후로 선택해주세요.");
        return;
      }
    }
    if (progressMode === "mixed" && manualTextbookProgress.some((item) => !item.name.trim() && item.text.trim())) {
      failValidation("진도 내용을 입력한 항목의 교재를 선택해주세요.");
      return;
    }
    if (progressMode === "mixed" && manualTextbookPlans.some((item) => !item.name.trim() && item.text.trim())) {
      failValidation("계획 내용을 입력한 항목의 교재를 선택해주세요.");
      return;
    }
    finalSavingRef.current = true; // final 저장 중 autosave tick 중단
    // 실제로 지금 서버에 보내는(클릭 시점) 스냅샷 — 저장 성공을 이 스냅샷에만 귀속시킨다
    // (저장 중 추가 입력이 생기면 성공해도 saved가 아니라 dirty로 표시)
    const sentSnapshot = JSON.stringify(formStateRef.current);
    setAutosave({ status: "saving" });
    startTransition(async () => {
      const result = await saveDailyLogAction({
        dailyLogId: persistedLogIdRef.current ?? undefined,
        draftId: draftIdRef.current,
        classDate,
        groupId: group.id,
        title,
        // 파생 합성값(교재별 mirror + 기타 메모) — 서버는 이 값을 그대로 저장하고
        // 구조화 스냅샷은 textbookProgress/textbookPlans로 별도 저장한다
        defaultProgress: derivedDefaultProgress,
        memo,
        homework,
        homeworkDueDate: homework.trim() ? homeworkDueDate : "",
        homeworkAssignments: cleanedAssignments.map(
          ({ id, content, dueDate, textbook, school: hwSchool, grade: hwGrade, assignedStudentId }) => ({
            id,
            content,
            dueDate,
            textbook,
            school: hwSchool,
            // 학교 context가 있을 때만 학년 scope 유지 (교재 숙제에 grade가 남지 않게)
            grade: hwSchool ? (hwGrade as (typeof gradeValues)[number] | "") : "",
            // "" = 공통 → 서버에서 null로 저장 (소유 검증도 서버에서)
            assignedStudentId: assignedStudentId || null,
          }),
        ),
        nextLessonPlan: derivedNextLessonPlan,
        nextPlanDate: derivedNextLessonPlan.trim() ? nextPlanDate : "",
        textbookProgress: progressSections,
        textbookPlans: planSections,
        // 학교 context 섹션 — name(학교)/grade(학년) 분리 저장 ("" = legacy 학교 전체)
        schoolProgress: schoolProgressSections.map((section) => ({
          name: section.name,
          text: section.text,
          grade: (section.grade ?? "") as (typeof gradeValues)[number] | "",
        })),
        schoolPlans: schoolPlanSections.map((section) => ({
          name: section.name,
          text: section.text,
          grade: (section.grade ?? "") as (typeof gradeValues)[number] | "",
        })),
        // 해야 할 일 다중 항목 — 내용 없는 항목은 조용히 제외 (Todo 등록 조건: 내용 존재)
        tasks: tasks
          .filter((task) => task.content.trim())
          .map(({ id, textbook, school: taskSchool, grade: taskGrade, content, dueDate }) => ({
            id,
            textbook,
            school: taskSchool,
            grade: taskSchool ? (taskGrade as (typeof gradeValues)[number] | "") : "",
            content,
            dueDate,
          })),
        assessments: assessments.map(({ id, category, total, scoring }) => ({ id, category, total, scoring })),
        reflectionGood,
        reflectionHard,
        reflectionNext,
        status,
        students: students.map((student) => {
          const entry = entriesForSave[student.studentId];
          return {
            studentId: student.studentId,
            attendance: entry.attendance,
            // 서버와 같은 규칙(normalizeAttendanceReason): 출석이면 비우고, 그 외는 trim
            attendanceReason: normalizeAttendanceReason(entry.attendance, entry.attendanceReason) ?? "",
            progress: entry.progress,
            strengths: entry.strengths,
            improvements: entry.improvements,
            memo: entry.memo,
            missedProgress: entry.missedProgress,
            needsMakeup: entry.needsMakeup,
            makeupScheduledDate: entry.makeupScheduledDate,
            homeworkStatus: entry.homeworkStatus as "" | "completed" | "partial" | "missing",
            onlineReviewCompleted: entry.onlineReviewCompleted ?? null,
            vocabMistakes: entry.vocabMistakes,
            assessmentScores: entry.assessmentScores,
            focusLevel: entry.focusLevel as "" | "good" | "normal" | "distracted",
            participationLevel: entry.participationLevel as "" | "active" | "normal" | "passive",
            questionLevel: entry.questionLevel as "" | "high" | "normal" | "low",
            kindnessLevel: entry.kindnessLevel as "" | "good" | "normal" | "poor",
            effortLevel: entry.effortLevel as "" | "high" | "normal" | "low",
            parentNoteNeeded: entry.parentNoteNeeded,
            parentNote: entry.parentNote,
            praiseComments: entry.praiseComments,
          };
        }),
      });

      if (result && "duplicate" in result && result.duplicate) {
        finalSavingRef.current = false;
        setAutosave({ status: "dirty" }); // 저장 안 됨 — 변경사항은 그대로 남아 있음
        setShowSummary(false);
        setDuplicateExistingId(
          "existingLogId" in result && typeof result.existingLogId === "string"
            ? result.existingLogId
            : null,
        );
        setDuplicateOpen(true);
        return;
      }

      if (result && "success" in result && result.success) {
        // 저장 성공 — 이후 저장이 update가 되도록 정확한 일지 id를 기억한다
        persistedLogIdRef.current = result.dailyLogId;

        if (result.completed) {
          // [수업 기록 완료] (작성/수정 공통): 저장 결과의 id + classDate만으로
          // 방금 저장한 일지가 선택된 달력으로 이동한다. navigation 책임은 여기 한 곳뿐.
          // replace라 뒤로가기가 완료된 작성 화면으로 되돌아가지 않는다.
          // finalSavingRef는 그대로 둬서 전환 중 autosave가 끼어들지 않게 한다.
          initialSnapshotRef.current = JSON.stringify(formStateRef.current); // unsaved 경고 방지
          router.replace(
            `/daily-logs?month=${result.classDate.slice(0, 7)}&date=${result.classDate}&log=${result.dailyLogId}&saved=1`,
          );
          return;
        }

        // 임시 저장 성공 — 이동 없이 작성 화면 유지.
        // 저장 기준은 "성공 시점의 폼"이 아니라 "실제로 보낸(클릭 시점) 스냅샷" —
        // 저장 중 추가 입력이 saved로 오인되거나 autosave에서 누락되지 않게.
        finalSavingRef.current = false;
        draftIdRef.current = null; // 서버가 autosave draft를 정리했음 — 다음 autosave는 새로 시작
        lastSavedSnapshotRef.current = sentSnapshot; // 변경 없으면 autosave가 재저장하지 않게
        initialSnapshotRef.current = sentSnapshot; // 뒤로가기 unsaved 경고 방지
        setDraftPrompt(false);
        setAutosave(
          JSON.stringify(formStateRef.current) === sentSnapshot
            ? { status: "saved", savedAtLabel: kstTimeLabel(new Date().toISOString()) }
            : { status: "dirty" },
        );
        setDraftSavedNotice("임시 저장했어요. 목록에는 “작성 중”으로 표시돼요.");
        return;
      }

      // 저장 실패 — 요약 모달을 닫고 오류를 보이게 한다 (이동 없음, 입력값 유지)
      finalSavingRef.current = false;
      setAutosave({ status: "error" });
      setShowSummary(false);
      if (result?.error) {
        setError(result.error);
      }
    });
  };

  // header를 끌어 Dialog 이동 (Desktop/iPad) — 위치는 transform만, 폼 state 무관
  const { attachPanel: attachMultiAssignPanel, handleProps: multiAssignHandleProps } = useDraggableDialog();

  return (
    <div
      className="space-y-5"
      onCompositionStart={() => {
        composingRef.current = true;
      }}
      onCompositionEnd={() => {
        composingRef.current = false;
      }}
    >
      {/* 빠른 이동 — sticky nav: 섹션 줄 + 학생 이름 줄 (같은 페이지 내부 scroll만, 폼 state 무접촉) */}
      <DailyLogSectionNav sections={DAILY_LOG_NAV_SECTIONS} students={navStudents} />

      {/* 저장 버튼과 자동 임시저장 상태는 하단 고정 액션바 한 곳에만 둔다 — 늘 화면 아래에
          붙어 있어 위에 같은 줄을 또 둘 필요가 없다 (작성 화면 세로 공간 절약). */}

      {autoRestored && draft ? (
        <div className="rounded-2xl border border-[#d8ebe0] bg-[#f0faf5] px-4 py-2.5 text-sm text-[#2f6d54]">
          임시저장 내용을 복원했어요 · 마지막 저장 {kstTimeLabel(draft.updatedAt)} — 이어서
          작성하고 저장해주세요.
        </div>
      ) : null}

      {draftPrompt && draft ? (
        <div className="rounded-2xl border border-[#e8ddf3] bg-[#fbf8ff] px-4 py-3 text-sm text-[#4d3a3a]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              임시저장된 내용이 있어요 · 마지막 저장 {kstTimeLabel(draft.updatedAt)}
            </span>
            <span className="flex gap-2">
              <Button type="button" size="sm" onClick={restoreDraft}>
                불러오기
              </Button>
              <Button type="button" variant="secondary" size="sm" onClick={discardDraft}>
                버리기
              </Button>
            </span>
          </div>
        </div>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <NotebookPen className="h-4 w-4 text-[#6652b9]" />
            수업 기본 정보
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* 날짜(180px — iPad Safari date input intrinsic width 커버)와 수업 그룹을 왼쪽부터 나란히 —
              예전엔 그룹이 오른쪽 끝(ml-auto)에 떨어져 있어 날짜와 짝이 안 맞아 보였고, 폰에서는
              라벨만 오른쪽에 홀로 남았다. 폭이 부족하면 flex-wrap이 그룹 블록을 다음 줄 왼쪽으로 내린다. */}
          <div className="flex flex-wrap items-start gap-x-4 gap-y-4">
            <label className="block w-[180px] max-w-full">
              <span className="mb-2 block text-sm font-medium text-[#4d3a3a]">날짜</span>
              <input
                type="date"
                value={classDate}
                onChange={(event) => {
                  const value = event.target.value;
                  setClassDate(value);
                  if (!planDateTouched && value) {
                    setNextPlanDate(nextClassDateAfter(scheduleDays, value) ?? "");
                  }
                }}
                className="min-h-[46px] w-full min-w-0 max-w-full rounded-2xl border border-[#ece0db] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8]"
                required
              />
            </label>

            {/* 긴 그룹 이름은 max-w + truncate로 날짜 영역을 침범하지 않는다 */}
            <div className="w-fit min-w-0 max-w-full">
              <span className="mb-2 block text-sm font-medium text-[#4d3a3a]">수업 그룹</span>
              <div className="flex min-h-[46px] min-w-0 items-center gap-3 rounded-2xl border border-[#ece0db] bg-[#f8f3ef] px-4 py-2.5 text-sm text-[#2b2323]">
                <span className="min-w-0 max-w-[420px] truncate font-medium">{group.name}</span>
                {!dailyLogId ? (
                  // fresh=1: 그룹을 바꾸려는 의도된 이동이라 draft resume redirect를 우회
                  // (-my-2로 시각 크기는 compact하게 두고 터치 영역만 44px 수준 확보)
                  <Link
                    href="/daily-logs/new?fresh=1"
                    className="-my-2 -mr-2 flex min-h-[44px] shrink-0 items-center px-2 text-sm text-[#5c4ca8] hover:underline"
                  >
                    변경
                  </Link>
                ) : null}
              </div>
            </div>
          </div>

          <div>
            <span className="mb-2 block text-sm font-medium text-[#4d3a3a]">수업 제목 (선택)</span>
            {/* 제목은 자유 입력이 source of truth. 교재 LIST는 그룹 교재명을 제목에
                한 번 삽입해주는 보조 버튼 — 이후 동기화/강제 변경 없음 (자유 수정 가능) */}
            <div className="flex flex-wrap items-start gap-2">
              <input
                ref={titleInputRef}
                aria-label="수업 제목"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className="min-w-0 flex-1 basis-56 rounded-2xl border border-[#ece0db] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
                placeholder="Unit 3 본문 독해"
              />
              {textbooks.length > 0 ? (
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setTextbookListOpen((open) => !open)}
                    aria-haspopup="listbox"
                    aria-expanded={textbookListOpen}
                    className="flex min-h-[42px] items-center gap-1.5 rounded-2xl border border-[#e2d8f3] bg-[#f8f5fd] px-3 py-2 text-sm font-medium text-[#6652b9] transition hover:bg-[#f1ecfa]"
                  >
                    <BookOpen className="h-3.5 w-3.5" aria-hidden /> 교재 LIST
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  </button>
                  {textbookListOpen ? (
                    <>
                      {/* 바깥 클릭으로 닫기 */}
                      <div
                        aria-hidden
                        className="fixed inset-0 z-30"
                        onClick={() => setTextbookListOpen(false)}
                      />
                      <div
                        role="listbox"
                        aria-label="교재 목록"
                        className="absolute right-0 z-40 mt-1 max-h-64 w-64 overflow-y-auto rounded-2xl border border-[#e8ddf3] bg-white p-1.5 shadow-[0_12px_32px_rgba(60,48,90,0.18)]"
                      >
                        {textbooks.map((book) => (
                          <button
                            type="button"
                            role="option"
                            aria-selected={false}
                            key={book}
                            onClick={() => insertTextbookIntoTitle(book)}
                            className="block w-full truncate rounded-xl px-3 py-2 text-left text-sm text-[#3d3450] transition hover:bg-[#f5f1fb]"
                          >
                            {book}
                          </button>
                        ))}
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          {/* 오늘 시험 — 수업 제목과 진도 사이. 본 시험을 하나씩 추가 (같은 종류 여러 개 가능, 추가한 순서 유지).
              시험 identity는 id — 학생 점수는 (학생, 시험 id)로 연결되고, [일괄 입력]과 학생 카드는 같은 state를 쓴다. */}
          <section aria-label="오늘 시험" data-assessment-list className="rounded-2xl border border-[#efe6f7] bg-[#fcfbff] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#4d3a3a]">
                오늘 시험{assessments.length > 0 ? ` ${assessments.length}개` : ""}
              </span>
              {assessmentAdder ? null : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[40px] gap-1"
                  onClick={() => setAssessmentAdder({ category: "vocabulary", total: "", scoring: "count" })}
                >
                  <Plus className="h-4 w-4" aria-hidden /> 시험 추가
                </Button>
              )}
            </div>
            {assessments.length === 0 && !assessmentAdder ? (
              <p className="mt-1.5 text-sm text-[#7b746f]">시험이 없는 날은 비워두면 돼요.</p>
            ) : null}
            {assessments.length > 0 ? (
              <ol className="mt-2 space-y-2">
                {assessments.map((assessment) => {
                  const meta = assessmentMeta(assessment.category);
                  const { name } = assessmentNameOf(assessment);
                  const scored = scoredCountOf(assessment.id);
                  const totalMissing = !(Number(assessment.total) > 0);
                  const scale = assessmentScale(assessment);
                  const overCount = students.filter((student) =>
                    assessmentResultIssue(entries[student.studentId]?.assessmentScores[assessment.id]?.correct ?? "", assessment),
                  ).length;
                  const bulkPanelId = `assessment-bulk-${assessment.id}`;
                  return (
                    <li
                      key={assessment.id}
                      data-assessment-row={assessment.id}
                      data-assessment-category={assessment.category}
                      className="rounded-xl border border-[#ece0db] bg-white p-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#f3eefc] px-2.5 py-0.5 text-sm font-semibold text-[#5d4ba5]">
                          {name === meta.testLabel ? meta.label : name.replace("시험", "")}
                        </span>
                        {/* 월말평가 입력 방식 — 시험 전체에 하나. 결과가 있으면 확인 후에만 바뀐다 */}
                        {meta.scoringModes ? (
                          <div role="group" aria-label={`${name} 입력 방식`} className="flex gap-1" data-scoring-mode={assessment.scoring}>
                            {SCORING_MODES.map((mode) => (
                              <button
                                key={mode.key}
                                type="button"
                                aria-pressed={assessment.scoring === mode.key}
                                data-scoring-option={mode.key}
                                onClick={() => {
                                  if (assessment.scoring === mode.key) {
                                    return;
                                  }
                                  if (scored > 0) {
                                    setScoringChange({ assessmentId: assessment.id, scoring: mode.key });
                                  } else {
                                    changeScoring(assessment.id, mode.key);
                                  }
                                }}
                                className={cn(
                                  "min-h-[36px] rounded-lg border px-2.5 py-1 text-sm transition",
                                  assessment.scoring === mode.key
                                    ? "border-[#c9b9e8] bg-[#f3eefc] font-semibold text-[#5d4ba5]"
                                    : "border-[#ece0db] bg-white font-medium text-[#7c6d69] hover:bg-[#faf6f3]",
                                )}
                              >
                                {mode.short}
                              </button>
                            ))}
                          </div>
                        ) : null}
                        <label className="flex items-center gap-1.5 text-sm text-[#564d4d]">
                          {meta.scoringModes && assessment.scoring === "score" ? "총점" : null}
                          <input
                            inputMode="numeric"
                            value={assessment.total}
                            onChange={(event) => {
                              const value = isComposingEvent(event) ? event.target.value : digitsOnly(event.target.value);
                              setAssessments((prev) => prev.map((item) => (item.id === assessment.id ? { ...item, total: value } : item)));
                            }}
                            onCompositionEnd={(event) => {
                              const value = digitsOnly(event.currentTarget.value);
                              setAssessments((prev) => prev.map((item) => (item.id === assessment.id ? { ...item, total: value } : item)));
                            }}
                            className={cn(
                              "w-16 rounded-xl border bg-white px-2 py-1.5 text-center text-base tabular-nums outline-none",
                              totalMissing || overCount > 0 ? "border-[#e8b4ad]" : "border-[#ece0db] focus:border-[#c9b9e8]",
                            )}
                            aria-label={`${name} ${assessment.scoring === "score" ? "총점" : "총 문항 수"}`}
                            aria-invalid={totalMissing || overCount > 0 || undefined}
                          />
                          {assessment.scoring === "score" ? "점 만점" : "문제"}
                        </label>
                        <span className="text-xs text-[#7b746f]">입력 {scored}/{students.length}명</span>
                        <div className="ml-auto flex gap-1.5">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            className="min-h-[40px]"
                            aria-expanded={assessmentBulkId === assessment.id}
                            aria-controls={bulkPanelId}
                            aria-label={`${name} 일괄 입력`}
                            onClick={() => setAssessmentBulkId((open) => (open === assessment.id ? null : assessment.id))}
                          >
                            일괄 입력
                          </Button>
                          <button
                            type="button"
                            aria-label={`${name} 삭제`}
                            onClick={() => (scored > 0 ? setAssessmentDeleteId(assessment.id) : removeAssessment(assessment.id))}
                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#ece0db] bg-white text-[#96534c] transition hover:bg-[#fff0ef]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden />
                          </button>
                        </div>
                      </div>
                      {totalMissing ? (
                        <p role="alert" className="mt-1.5 text-xs text-[#b4554b]">
                          {assessment.scoring === "score" ? "총점을 1 이상으로 입력해주세요." : "총 문항 수를 1 이상으로 입력해주세요."}
                        </p>
                      ) : overCount > 0 ? (
                        <p role="alert" className="mt-1.5 text-xs text-[#b4554b]">
                          {meta.decimalResults
                            ? `${scale.valueLabel}를 확인해야 하는 학생이 ${overCount}명 있어요. (${scale.totalLabel} 초과 또는 소수점 둘째 자리)`
                            : `맞은 개수가 총 문항 수보다 큰 학생이 ${overCount}명 있어요. 점수나 총 문항 수를 확인해주세요.`}
                        </p>
                      ) : null}
                      {scoringChange?.assessmentId === assessment.id ? (
                        <div
                          role="alertdialog"
                          aria-label={`${name} 입력 방식 변경 확인`}
                          data-scoring-confirm
                          className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-[#fff6f4] px-3 py-2 text-sm text-[#8a4a42]"
                        >
                          <span className="min-w-0">
                            입력 방식을 {SCORING_MODES.find((mode) => mode.key === scoringChange.scoring)?.label}으로 바꾸면 이 월말평가에 입력한 학생 성적 {scored}개가 지워져요.
                            {finalized ? " 완료된 기록이라, 저장하면 이 시험의 등수도 새 성적으로 다시 계산돼요." : ""}
                          </span>
                          <div className="ml-auto flex gap-1.5">
                            <Button type="button" variant="outline" size="sm" onClick={() => setScoringChange(null)}>
                              취소
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              className="bg-[#b4554b] hover:bg-[#9c463d]"
                              onClick={() => changeScoring(assessment.id, scoringChange.scoring)}
                            >
                              변경
                            </Button>
                          </div>
                        </div>
                      ) : null}
                      {assessmentDeleteId === assessment.id ? (
                        <div role="alertdialog" aria-label={`${name} 삭제 확인`} className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-[#fff6f4] px-3 py-2 text-sm text-[#8a4a42]">
                          <span>입력된 학생 점수 {scored}개도 함께 지워져요. 삭제할까요?</span>
                          <div className="ml-auto flex gap-1.5">
                            <Button type="button" variant="outline" size="sm" onClick={() => setAssessmentDeleteId(null)}>
                              취소
                            </Button>
                            <Button type="button" size="sm" className="bg-[#b4554b] hover:bg-[#9c463d]" onClick={() => removeAssessment(assessment.id)}>
                              삭제
                            </Button>
                          </div>
                        </div>
                      ) : null}
                      {assessmentBulkId === assessment.id ? (
                        <div id={bulkPanelId} className="mt-2 grid grid-cols-1 gap-2 rounded-xl bg-[#f8f6fc] p-2.5 sm:grid-cols-2" data-assessment-bulk={assessment.id}>
                          {students.map((student) => {
                            const entry = entries[student.studentId];
                            return entry.attendance === "absent" ? (
                              <div key={student.studentId} className="flex items-center gap-2 text-sm text-[#7b746f]">
                                <span className="font-medium">{student.name}</span> 결석
                              </div>
                            ) : (
                              <div key={student.studentId} className="flex items-start gap-2">
                                <span className="w-14 shrink-0 truncate pt-2 text-sm font-medium text-[#4d3a3a]">{student.name}</span>
                                <AssessmentScoreInput
                                  studentName={student.name}
                                  assessment={assessment}
                                  rank={rankOf(assessment.id, student.studentId)}
                                  finalized={finalized}
                                  name={name}
                                  value={entry.assessmentScores[assessment.id] ?? { correct: "", retest: false }}
                                  onChange={(next) => updateScore(student.studentId, assessment.id, next)}
                                />
                              </div>
                            );
                          })}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            ) : null}
            {assessmentAdder ? (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-[#d9c8f0] bg-white p-2.5" data-assessment-adder>
                <div role="group" aria-label="추가할 시험 종류" className="flex gap-1.5">
                  {ASSESSMENT_CATEGORIES.map((meta) => (
                    <button
                      key={meta.key}
                      type="button"
                      aria-pressed={assessmentAdder.category === meta.key}
                      data-adder-category={meta.key}
                      onClick={() =>
                        setAssessmentAdder((prev) =>
                          // 점수 방식의 총점은 다른 종류의 총 문항으로 옮기지 않는다 (비움)
                          prev
                            ? meta.scoringModes || prev.scoring === "count"
                              ? { ...prev, category: meta.key }
                              : { ...prev, category: meta.key, scoring: "count", total: "" }
                            : prev,
                        )
                      }
                      className={cn(
                        "min-h-[40px] rounded-xl border px-3 py-1.5 text-sm transition",
                        assessmentAdder.category === meta.key
                          ? "border-[#c9b9e8] bg-[#f3eefc] font-semibold text-[#5d4ba5]"
                          : "border-[#ece0db] bg-white font-medium text-[#7c6d69] hover:bg-[#faf6f3]",
                      )}
                    >
                      {meta.label}
                    </button>
                  ))}
                </div>
                {/* 월말평가만 — 입력 방식 선택 (개수 = 총 문항, 점수 = 총점 100 제안, 바꿀 수 있음) */}
                {assessmentMeta(assessmentAdder.category).scoringModes ? (
                  <div role="group" aria-label="월말평가 입력 방식" className="flex flex-wrap items-center gap-1.5" data-adder-scoring>
                    <span className="text-sm text-[#564d4d]">입력 방식</span>
                    {SCORING_MODES.map((mode) => (
                      <button
                        key={mode.key}
                        type="button"
                        aria-pressed={assessmentAdder.scoring === mode.key}
                        data-adder-scoring-option={mode.key}
                        onClick={() =>
                          setAssessmentAdder((prev) =>
                            prev && prev.scoring !== mode.key
                              ? { ...prev, scoring: mode.key, total: mode.key === "score" ? DEFAULT_MAX_SCORE : "" }
                              : prev,
                          )
                        }
                        className={cn(
                          "min-h-[40px] rounded-xl border px-3 py-1.5 text-sm transition",
                          assessmentAdder.scoring === mode.key
                            ? "border-[#c9b9e8] bg-[#f3eefc] font-semibold text-[#5d4ba5]"
                            : "border-[#ece0db] bg-white font-medium text-[#7c6d69] hover:bg-[#faf6f3]",
                        )}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                <label className="flex items-center gap-1.5 text-sm text-[#564d4d]">
                  {assessmentMeta(assessmentAdder.category).scoringModes && assessmentAdder.scoring === "score" ? "총점" : "총"}
                  <input
                    inputMode="numeric"
                    value={assessmentAdder.total}
                    onChange={(event) => {
                      const value = isComposingEvent(event) ? event.target.value : digitsOnly(event.target.value);
                      setAssessmentAdder((prev) => (prev ? { ...prev, total: value } : prev));
                    }}
                    onCompositionEnd={(event) => {
                      const value = digitsOnly(event.currentTarget.value);
                      setAssessmentAdder((prev) => (prev ? { ...prev, total: value } : prev));
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        addAssessment();
                      }
                    }}
                    className="w-16 rounded-xl border border-[#ece0db] bg-white px-2 py-1.5 text-center text-base tabular-nums outline-none focus:border-[#c9b9e8]"
                    placeholder={assessmentAdder.scoring === "score" ? DEFAULT_MAX_SCORE : "20"}
                    aria-label={assessmentAdder.scoring === "score" ? "추가할 시험 총점" : "추가할 시험 총 문항 수"}
                  />
                  {assessmentAdder.scoring === "score" ? "점" : "문제"}
                </label>
                <div className="ml-auto flex gap-1.5">
                  <Button type="button" variant="outline" size="sm" onClick={() => setAssessmentAdder(null)}>
                    취소
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!(Number(assessmentAdder.total) > 0)}
                    onClick={addAssessment}
                  >
                    추가
                  </Button>
                </div>
              </div>
            ) : null}
          </section>

          {/* 대시보드 빠른 실행 [진도 기록]의 hash 목적지 — id/scroll-margin만 추가한
              attribute 변경이라 폼 remount/draft identity에 영향이 없다 */}
          <div id="progress" className={cn(DAILY_LOG_ANCHOR_CLASS, "rounded-2xl bg-[#f5f2ff] p-3")}>
            {showStructuredProgress ? (
              // 진도 편집기 3모드 (조건 순서 규약 — resolveProgressMode):
              //   regular(OFF)  = 그룹 교재마다 textarea (+ 과거 학교 진도 보존 표시)
              //   mixed         = "시험 대비 진도"(대상 학교) + "일반 수업 진도"(교재) 두 구획
              //   legacy_exam   = 학생 학교마다 textarea (PHASE 1 이전 방식 유지 + 설정 안내)
              // 저장 시 "이름 - 내용" mirror가 공통 진도로 합성되고, [전체 학생에게 적용]은
              // 모드별 scope로만 적용된다 (교차 적용 없음).
              <div className="block">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="section-title flex items-center gap-1.5 text-[#2b2323]">
                    <BookOpen className="h-4 w-4 text-[#6652b9]" aria-hidden />{" "}
                    {progressMode === "mixed"
                      ? "오늘 진도"
                      : progressMode === "legacy_exam"
                        ? "학교별 진도"
                        : "교재별 진도"}
                  </span>
                  {/* 직전 Finalized의 다음 수업 계획을 오늘 진도 초안으로 — USER ACTION만, 자동 없음 */}
                  {importButton}
                </div>
                {importNotice ? (
                  <p
                    role="status"
                    data-import-notice
                    className="mb-2 rounded-xl border border-[#d8ebe0] bg-[#f0faf5] px-3 py-2 text-sm text-[#2f6d54]"
                  >
                    {importNotice}
                  </p>
                ) : null}
                {progressMode === "legacy_exam" ? (
                  // legacy: 시험 대비 ON + 대상 학교 미설정 — 자동 mixed 전환 없이 안내만
                  <div className="secondary-text mb-2 rounded-xl bg-[#fdf1e6] px-3 py-2 text-[#a2643c]">
                    시험 대상 학교가 아직 설정되지 않았어요. 현재는 기존 방식으로 학교별 진도를
                    표시하고 있어요.{" "}
                    <Link
                      href={`/groups/${group.id}`}
                      className="font-semibold underline underline-offset-2"
                    >
                      수업 그룹에서 설정
                    </Link>
                  </div>
                ) : null}
                {progressMode === "mixed" ? (
                  <div className="space-y-3">
                    {progressSchoolNames.length > 0 ? (
                      <div>
                        <div className="form-label mb-1.5 font-semibold text-[#a2643c]">
                          시험 대비 진도
                        </div>
                        <div className="space-y-2.5">
                          {progressSchoolNames.map((name) => schoolProgressField(name))}
                        </div>
                      </div>
                    ) : null}
                    <ManualTextbookProgress
                      items={manualTextbookProgress}
                      textbooks={textbooks}
                      canAdd={hasRegularStudents}
                      onChange={setManualTextbookProgress}
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {progressTextbookNames.map((name) => textbookProgressField(name))}
                    {progressSchoolNames.map((name) => schoolProgressField(name))}
                  </div>
                )}
                <label className="mt-3 block">
                  <span className="form-label mb-1 block text-[#7c6d69]">
                    기타 진도 메모 (선택 —{" "}
                    {progressMode === "mixed" ? "학교·교재" : examPeriod ? "학교" : "교재"} 외 내용)
                  </span>
                  <textarea
                    value={defaultProgress}
                    onChange={(event) => setDefaultProgress(event.target.value)}
                    rows={2}
                    aria-label="기타 진도 메모"
                    className="w-full rounded-2xl border border-[#e2d8f3] bg-white px-3 py-2.5 text-base leading-6 outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
                    placeholder={examPeriod ? "학교와 무관한 진도/활동이 있으면 적어주세요." : "교재와 무관한 진도/활동이 있으면 적어주세요."}
                  />
                </label>
                <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
                  {progressMode === "mixed" && progressSchoolNames.length > 0 ? (
                    <span className="secondary-text text-[#a2643c]">
                      시험 대상 학교 학생에게는 학교 진도, 나머지 학생에게는 일반 교재 진도가
                      적용돼요.
                    </span>
                  ) : progressMode === "legacy_exam" && progressSchoolNames.length > 0 ? (
                    <span className="secondary-text text-[#a2643c]">
                      시험 기간에는 학생의 학교에 맞는 진도가 적용돼요.
                    </span>
                  ) : null}
                  <Button type="button" variant="secondary" onClick={applyDefaultProgress}>
                    전체 학생에게 적용
                  </Button>
                </div>
              </div>
            ) : (
              <div className="block">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-[#4d3a3a]">
                    <BookOpen className="h-3.5 w-3.5" /> 공통 진도
                  </span>
                  {importButton}
                </div>
                {importNotice ? (
                  <p
                    role="status"
                    data-import-notice
                    className="mb-2 rounded-xl border border-[#d8ebe0] bg-[#f0faf5] px-3 py-2 text-sm text-[#2f6d54]"
                  >
                    {importNotice}
                  </p>
                ) : null}
                {examPeriod && schools.length === 0 ? (
                  // 시험 기간 ON인데 그룹 학생 전원이 학교 미등록 — 학교 편집기 없이도
                  // 작성/저장은 그대로 가능 (임의 학교를 만들지 않는다)
                  <span className="secondary-text mb-2 block rounded-xl bg-[#fdf1e6] px-3 py-2 text-[#a2643c]">
                    학생 정보에 등록된 학교가 없어요 — 학교를 등록하면 학교별 진도를 쓸 수 있어요.
                  </span>
                ) : null}
                <textarea
                  value={defaultProgress}
                  onChange={(event) => setDefaultProgress(event.target.value)}
                  rows={6}
                  className="min-h-[150px] w-full rounded-2xl border border-[#e2d8f3] bg-white px-3 py-2.5 text-base leading-6 outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996] max-md:min-h-[135px]"
                  placeholder={"오늘 진행한 공통 진도를 자유롭게 적어주세요.\n단원 · 페이지 · 본문 · 문법 · 워크북 등을 여러 줄로 쓸 수 있어요."}
                />
                <div className="mt-2 flex justify-end">
                  <Button type="button" variant="secondary" onClick={applyDefaultProgress}>
                    전체 학생에게 적용
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* 숙제 | 다음 수업 계획 — 위 진도 칸과 가는 선으로, 두 열 사이도 세로선으로 나눈다 */}
          <div className="grid grid-cols-1 gap-4 border-t border-[#efe9e5] pt-4 lg:grid-cols-2 lg:gap-0">
            {/* 섹션 빠른 이동 anchor — scroll-mt는 상단 sticky nav의 실제 높이만큼 (가림 방지, DAILY_LOG_ANCHOR_CLASS) */}
            <div id="homework" className={cn(DAILY_LOG_ANCHOR_CLASS, "block min-w-0 lg:pr-4")}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="section-title flex items-center gap-1.5 text-[#2b2323]">
                  <NotebookTabs className="h-4 w-4 text-[#a2643c]" aria-hidden /> 오늘 숙제
                </span>
                {/* 현재 작성 중인 숙제를 저장 전에도 공유 — OS share sheet(카카오톡 선택 가능),
                    미지원 환경은 클립보드 복사. 공유할 숙제가 없으면 비활성. */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  disabled={shareableAssignments.length === 0}
                  onClick={shareHomeworkList}
                  aria-label="숙제 목록 카톡으로 공유"
                >
                  <Share2 className="h-4 w-4" aria-hidden /> 카톡으로 공유
                </Button>
              </div>
              {homeworkShareNotice ? (
                <div
                  role="status"
                  className={
                    homeworkShareNotice.tone === "ok"
                      ? "mb-2 rounded-xl border border-[#d8ebe0] bg-[#f0faf5] px-3 py-2 text-sm text-[#2f6d54]"
                      : "mb-2 rounded-xl border border-[#f0d9d5] bg-[#fff9f7] px-3 py-2 text-sm text-[#7f5d57]"
                  }
                >
                  {homeworkShareNotice.text}
                </div>
              ) : null}

              {/* 오늘 새로 내주는 숙제 — 숙제 N개, 각각 독립 완료일.
                  (지난 숙제를 해왔는지는 위 학생별 "숙제" 평가에서 — 서로 다른 기능)
                  Teacher Todo/캘린더 자동 생성 없음. draft 단계에서는 payload로만 유지. */}
              <div className="space-y-2">
                {progressMode === "mixed" ? (
                  // PHASE 3 mixed — 구획 자체가 context를 결정한다 (매 항목마다 시험/일반을
                  // 고르게 하지 않는다 — 잘못된 context 선택 방지). 시험 구획은 활성 target
                  // 학교가 있을 때만, 일반 구획은 일반 학생이 있을 때만 추가 버튼을 제공하고,
                  // 저장된 항목은 구획 조건과 무관하게 항상 표시된다 (숨김/삭제 없음).
                  <>
                    {examAssignmentRows.length > 0 || examInputTokens.length > 0 ? (
                      <div>
                        <div className="form-label mb-1.5 font-semibold text-[#a2643c]">
                          시험 대비 숙제
                        </div>
                        <div className="space-y-2">
                          {examAssignmentRows.map(({ item, index }) =>
                            renderAssignmentItem(item, index),
                          )}
                          {examInputTokens.length > 0 ? (
                            <>
                              <button
                                type="button"
                                onClick={() => addAssignment("exam")}
                                aria-label="시험 대비 숙제 추가"
                                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#e8c9b0] bg-white text-sm font-medium text-[#a2643c] transition hover:bg-[#fdf7f1]"
                              >
                                <Plus className="h-4 w-4" aria-hidden /> 숙제 추가
                              </button>
                              <button
                                type="button"
                                onClick={() => openMultiAssign("exam")}
                                aria-label="시험 대비 여러 학생에게 배정"
                                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#e8c9b0] bg-white text-sm font-medium text-[#a2643c] transition hover:bg-[#fdf7f1]"
                              >
                                <Plus className="h-4 w-4" aria-hidden /> 여러 학생에게 배정
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                    {regularAssignmentRows.length > 0 || hasRegularHomeworkStudents ? (
                      <div>
                        <div className="form-label mb-1.5 font-semibold text-[#6652b9]">
                          일반 수업 숙제
                        </div>
                        <div className="space-y-2">
                          {regularAssignmentRows.map(({ item, index }) =>
                            renderAssignmentItem(item, index),
                          )}
                          {hasRegularHomeworkStudents ? (
                            <>
                              <button
                                type="button"
                                onClick={() => addAssignment("regular")}
                                aria-label="일반 수업 숙제 추가"
                                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#d9c8f0] bg-white text-sm font-medium text-[#6652b9] transition hover:bg-[#faf7ff]"
                              >
                                <Plus className="h-4 w-4" aria-hidden /> 숙제 추가
                              </button>
                              <button
                                type="button"
                                onClick={() => openMultiAssign("regular")}
                                aria-label="일반 수업 여러 학생에게 배정"
                                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#d9c8f0] bg-white text-sm font-medium text-[#6652b9] transition hover:bg-[#faf7ff]"
                              >
                                <Plus className="h-4 w-4" aria-hidden /> 여러 학생에게 배정
                              </button>
                            </>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <>
                    {assignments.map((item, index) => renderAssignmentItem(item, index))}
                    <button
                      type="button"
                      onClick={() => addAssignment()}
                      className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#d9c8f0] bg-white text-sm font-medium text-[#6652b9] transition hover:bg-[#faf7ff]"
                    >
                      <Plus className="h-4 w-4" aria-hidden /> 숙제 추가
                    </button>
                    <button
                      type="button"
                      onClick={() => openMultiAssign()}
                      aria-label="여러 학생에게 숙제 배정"
                      className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#d9c8f0] bg-white text-sm font-medium text-[#6652b9] transition hover:bg-[#faf7ff]"
                    >
                      <Plus className="h-4 w-4" aria-hidden /> 여러 학생에게 배정
                    </button>
                  </>
                )}
                <p className="secondary-text text-[#7b746f]">
                  숙제마다 완료일을 다르게 정할 수 있어요. 기본값은 다음 수업일이에요.
                </p>
              </div>

              {/* legacy free-text 숙제 (이전 방식으로 저장된 일지만) — 데이터/Todo 연동 그대로 편집 */}
              {showLegacyHomework ? (
                <div className="mt-3">
                  <span className="form-label mb-1.5 block text-[#7b746f]">
                    기존 숙제 메모 (이전 방식)
                  </span>
                  <textarea
                    value={homework}
                    onChange={(event) => setHomework(event.target.value)}
                    rows={3}
                    className="w-full rounded-2xl border border-[#ece0db] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
                    placeholder={"Workbook p.24~27 / Unit 3 단어 1~30"}
                  />
                  <span className="mt-2 flex min-h-[38px] w-fit max-w-full items-center gap-1.5 rounded-xl border border-[#e2d8f3] bg-[#f8f5fd] px-2.5 text-sm font-medium text-[#6652b9]">
                    <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span className="shrink-0">숙제 날짜</span>
                    <input
                      type="date"
                      aria-label="숙제 표시 날짜 선택 (선택 사항)"
                      value={homeworkDueDate}
                      min={addDaysStr(classDate, 1)}
                      onChange={(event) => setHomeworkDueDate(event.target.value)}
                      className="min-w-0 max-w-[140px] bg-transparent text-base font-medium text-[#6652b9] outline-none"
                    />
                    {homeworkDueDate ? (
                      <button
                        type="button"
                        onClick={() => setHomeworkDueDate("")}
                        aria-label="숙제 날짜 지우기"
                        className="shrink-0 rounded-lg px-1 text-[#9b8bc9] transition hover:text-[#6652b9]"
                      >
                        ×
                      </button>
                    ) : null}
                  </span>
                </div>
              ) : null}
            </div>

            <div
              id="next-plan"
              className={cn(
                DAILY_LOG_ANCHOR_CLASS,
                "block min-w-0 max-lg:border-t max-lg:border-[#efe9e5] max-lg:pt-4 lg:border-l lg:border-[#efe9e5] lg:pl-4",
              )}
            >
              <span className="section-title mb-2 flex items-center gap-1.5 text-[#2b2323]">
                <CircleArrowRight className="h-4 w-4 text-[#3e7d6b]" aria-hidden /> 다음 수업 계획
              </span>
              {showStructuredPlans ? (
                // 교재/학교별 다음 수업 계획 — name 키 구조 (계획은 Todo가 아니다).
                // mixed = 시험 대비/일반 수업 두 구획(진도와 동일 정책), legacy = 학교 편집기 기본,
                // OFF = 교재 편집기 기본 — 반대 context의 기존 내용은 항상 보존 표시.
                <div className="space-y-2.5">
                  {progressMode === "mixed" ? (
                    <div className="space-y-3">
                      {planSchoolNames.length > 0 ? (
                        <div>
                          <div className="form-label mb-1.5 font-semibold text-[#a2643c]">
                            시험 대비 계획
                          </div>
                          <div className="space-y-2.5">
                            {planSchoolNames.map((name) => schoolPlanField(name))}
                          </div>
                        </div>
                      ) : null}
                      <ManualTextbookProgress
                        purpose="plan"
                        items={manualTextbookPlans}
                        textbooks={textbooks}
                        canAdd={hasRegularHomeworkStudents}
                        onChange={setManualTextbookPlans}
                      />
                    </div>
                  ) : (
                    <>
                      {planTextbookNames.map((name) => textbookPlanField(name))}
                      {planSchoolNames.map((name) => schoolPlanField(name))}
                    </>
                  )}
                  <label className="block">
                    <span className="form-label mb-1 block text-[#7c6d69]">
                      기타 계획 메모 (선택)
                    </span>
                    <textarea
                      value={nextLessonPlan}
                      onChange={(event) => setNextLessonPlan(event.target.value)}
                      rows={2}
                      aria-label="기타 계획 메모"
                      className="w-full rounded-2xl border border-[#ece0db] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
                      placeholder="교재/학교와 무관한 계획이 있으면 적어주세요."
                    />
                  </label>
                </div>
              ) : (
                <textarea
                  value={nextLessonPlan}
                  onChange={(event) => setNextLessonPlan(event.target.value)}
                  rows={3}
                  className="w-full rounded-2xl border border-[#ece0db] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
                  placeholder={"Unit 3 p.54~59 / 관계대명사 목적격 복습"}
                />
              )}
              {/* 계획 날짜 — header에 두면 iPad 가로(열폭 ~312px)에서 줄바꿈이 생겨
                  textarea 아래 전용 줄로 분리. 기본은 수업일 이후 실제 다음 수업일 */}
              <span className="mt-2 flex min-h-[38px] w-fit max-w-full items-center gap-1.5 rounded-xl border border-[#d8ebe0] bg-[#f4faf7] px-2.5 text-sm font-medium text-[#3e7d6b]">
                <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="shrink-0">계획 날짜</span>
                <input
                  type="date"
                  aria-label="다음 수업 계획 날짜 선택"
                  value={nextPlanDate}
                  min={addDaysStr(classDate, 1)}
                  onChange={(event) => {
                    setNextPlanDate(event.target.value);
                    setPlanDateTouched(true);
                  }}
                  className="min-w-0 max-w-[140px] bg-transparent text-base font-medium text-[#3e7d6b] outline-none"
                />
              </span>

              {/* 해야 할 일 — 다음 수업 계획(수업 내용)과 별개인 Teacher 작업, 여러 항목.
                  [수업 기록 완료] 시 내용 있는 항목마다 공용 Todo 1개로 연결
                  (임시저장/autosave는 Todo 생성 없음. 항목 identity는 stable id — index 아님.
                   여러 줄을 적어도 항목 하나 = 할 일 하나, 줄 수만큼 쪼개지 않는다) */}
              <div className="mt-4 min-w-0">
                <span className="mb-2 flex items-center gap-1.5 text-sm font-medium text-[#4d3a3a]">
                  <CheckCheck className="h-3.5 w-3.5 text-[#5d4ba5]" /> 해야 할 일
                </span>
                <div className="space-y-2">
                  {progressMode === "mixed" ? (
                    // PHASE 3 mixed — 할 일도 구획별 entry point (숙제와 동일 정책)
                    <>
                      {examTaskRows.length > 0 || examInputTokens.length > 0 ? (
                        <div>
                          <div className="form-label mb-1.5 font-semibold text-[#a2643c]">
                            시험 대비 할 일
                          </div>
                          <div className="space-y-2">
                            {examTaskRows.map(({ item, index }) => renderTaskItem(item, index))}
                            {examInputTokens.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => addTask("exam")}
                                aria-label="시험 대비 할 일 추가"
                                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#e8c9b0] bg-white text-sm font-medium text-[#a2643c] transition hover:bg-[#fdf7f1]"
                              >
                                <Plus className="h-4 w-4" aria-hidden /> 할 일 추가
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                      {regularTaskRows.length > 0 || hasRegularHomeworkStudents ? (
                        <div>
                          <div className="form-label mb-1.5 font-semibold text-[#6652b9]">
                            일반 수업 할 일
                          </div>
                          <div className="space-y-2">
                            {regularTaskRows.map(({ item, index }) => renderTaskItem(item, index))}
                            {hasRegularHomeworkStudents ? (
                              <button
                                type="button"
                                onClick={() => addTask("regular")}
                                aria-label="일반 수업 할 일 추가"
                                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#d9c8f0] bg-white text-sm font-medium text-[#5d4ba5] transition hover:bg-[#faf7ff]"
                              >
                                <Plus className="h-4 w-4" aria-hidden /> 할 일 추가
                              </button>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {tasks.map((task, index) => renderTaskItem(task, index))}
                      <button
                        type="button"
                        onClick={() => addTask()}
                        className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-[#d9c8f0] bg-white text-sm font-medium text-[#5d4ba5] transition hover:bg-[#faf7ff]"
                      >
                        <Plus className="h-4 w-4" aria-hidden /> 할 일 추가
                      </button>
                    </>
                  )}
                </div>
                <p className="secondary-text mt-1 text-[#7b746f]">
                  수업 기록을 완료하면 내용이 있는 항목마다 오늘 할 일에 하나씩 등록돼요. 날짜를
                  선택하지 않으면 수업 다음날 할 일로 등록돼요.
                </p>
              </div>
            </div>
          </div>

          {/* 수업 안내 공유 — 진도/숙제/다음 계획 작성을 마친 지점(해야 할 일 아래)에서 바로 공유.
              저장 전에도 현재 폼 내용을 선택 공유, 공유할 내용이 없으면 비활성. */}
          <div className="border-t border-[#efe9e5] pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={!lessonShareAvailable}
              onClick={() => setLessonShareOpen(true)}
              className="min-h-[44px] gap-1.5"
            >
              <Share2 className="h-4 w-4" aria-hidden /> 수업 안내 공유
            </Button>
          </div>

          <label className="block">
            <span className="section-title mb-2 block text-[#2b2323]">
              수업 메모 <span className="text-sm font-normal text-[#7b746f]">(선택)</span>
            </span>
            <textarea
              value={memo}
              onChange={(event) => setMemo(event.target.value)}
              rows={2}
              className="w-full rounded-2xl border border-[#ece0db] bg-[#fffdfb] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
              placeholder="다음 시간 Unit 3 Workbook 진행"
            />
          </label>
        </CardContent>
      </Card>

      {/* 대시보드 빠른 실행 [출결]의 hash 목적지 — 학생별 출결 버튼이 이 목록 안에 있다 */}
      <div id="attendance" className={cn(DAILY_LOG_ANCHOR_CLASS, "space-y-3")}>
        {/* 학생 평가 머리 줄 — 다른 카드 제목과 같은 크기. [평가 일괄 입력](예전엔 버튼 하나뿐인
            "빠른 체크" 카드가 따로 있었다) + [모두 접기]/[모두 펴기]: 다 쓴 학생을 접어 페이지 길이를 줄인다
            (100% 사용자 조작 UI-only, dirty/autosave/payload 무관) */}
        {students.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-2">
            <h3 className="card-title flex items-center gap-2 text-[#2b2b31]">
              <Users className="h-4 w-4 text-[#6652b9]" aria-hidden />
              학생 평가 <span className="text-sm font-normal text-[#7b746f]">{students.length}명</span>
            </h3>
            <span className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-expanded={bulkOpen}
                aria-controls="bulk-evaluation-panel"
                onClick={() => setBulkOpen((open) => !open)}
              >
                평가 일괄 입력
              </Button>
              {students.length > 1 ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={allStudentsCollapsed}
                    onClick={collapseAllStudents}
                    className="gap-1"
                  >
                    <ChevronsDownUp className="h-4 w-4" aria-hidden /> 모두 접기
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={noStudentCollapsed}
                    onClick={expandAllStudents}
                    className="gap-1"
                  >
                    <ChevronsUpDown className="h-4 w-4" aria-hidden /> 모두 펴기
                  </Button>
                </>
              ) : null}
            </span>
          </div>
        ) : null}

        {/* 학생 평가 일괄 입력 — 미평가 학생에게만 적용하는 안전한 bulk.
            count는 form state에서 파생(저장 안 함), 클릭은 DB 호출 없이 state 1회 update. */}
        {bulkOpen ? (
          <div
            id="bulk-evaluation-panel"
            className="space-y-2.5 rounded-2xl border border-[#e6e0f2] bg-[#f8f6fc] p-3"
          >
            <div className="text-sm font-semibold text-[#4d3a3a]">학생 평가 일괄 입력</div>
            <p className="text-sm text-[#7b746f]">
              미평가 항목에만 적용돼요 — 이미 입력한 값과 결석 학생은 바뀌지 않아요. 출결은
              기본이 출석이라 예외 학생만 바꾸면 돼요.
            </p>
            <div className="flex flex-wrap gap-2">
              {BULK_EVALUATION_ACTIONS.map((action) => {
                const count = bulkUnevaluatedTargets(
                  students.map((student) => student.studentId),
                  entries,
                  action.field,
                ).length;
                return (
                  <Button
                    key={action.field}
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="min-h-[44px]"
                    aria-label={`미평가 학생의 ${action.group}${action.objectParticle} 모두 ${action.valueLabel}${action.toParticle} 표시`}
                    onClick={() => runBulkEvaluation(action)}
                  >
                    {action.group} · 미평가 {count}명 → {action.valueLabel}
                  </Button>
                );
              })}
            </div>
            {bulkNotice ? (
              <p
                role="status"
                className="rounded-xl border border-[#d8ebe0] bg-[#f0faf5] px-3 py-2 text-sm text-[#2f6d54]"
              >
                {bulkNotice}
              </p>
            ) : null}
          </div>
        ) : null}

        {students.map((student, studentIndex) => {
          const nextStudent = students[studentIndex + 1] ?? null;
          const entry = entries[student.studentId];
          const isAbsent = entry.attendance === "absent";
          const isExpanded = expanded[student.studentId];
          // 카드 접힘 — 사용자 [접기]/[펴기]로만 결정 (평가 완료 여부와 무관).
          // 본문은 unmount하지 않고 display:none으로만 숨겨 입력값/편집기 상태를 보존한다.
          const isCollapsed = collapsedStudentIds.has(student.studentId);
          const cardBodyId = `student-card-body-${student.studentId}`;
          // 단어시험 연속 만점 미리보기 — 이 수업 직전 streak(서버) + 지금 입력 (form state에서 파생, DB 호출 없음)
          const streakPreview = isAbsent
            ? {}
            : previewVocabularyStreak(vocabStreakBefore[student.studentId] ?? 0, assessments, entry.assessmentScores);
          // 결석 시 "놓친 진도" 기본 후보 — mixed에서는 학생 몫의 진도만
          // (시험 대상 학생 → 자기 학교 진도, 일반 학생 → 일반 교재 mirror. 교차 스냅샷 금지).
          // regular/legacy_exam은 기존 전체 mirror 정책 그대로.
          const missedCandidate =
            progressMode === "mixed"
              ? scopedMissedProgressCandidate({
                  student: { school: student.school, grade: student.grade },
                  targets: progressTargets,
                  schoolSections: schoolProgressSections,
                  textbookSections: progressSections,
                  extraMemo: defaultProgress,
                })
              : derivedDefaultProgress.trim();

          return (
            <Card
              key={student.studentId}
              // 상단 학생 이름 줄 / [다음 학생 ↓]의 이동 목표 — 이름 줄이 sticky nav 바로 아래에 멈춘다
              id={studentCardAnchorId(student.studentId)}
              className={cn(DAILY_LOG_ANCHOR_CLASS, "p-4")}
            >
              {/* 폰(sm 미만): 1줄 = 이름 · [접기], 2줄 = 출결 4칸(같은 폭) — 예전엔 한 줄에 몰려 "출/석"처럼
                  글자가 세로로 꺾였다. 오른쪽 묶음을 max-sm:contents로 풀어 order로 자리를 바꾼다. */}
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#e8e1ff] to-[#f6dfe9] text-xs font-semibold text-[#4a3c52]"
                  >
                    {student.name.charAt(0)}
                  </span>
                  <span className="text-base font-semibold text-[#2b2323]">{student.name}</span>
                  <span className="rounded-full bg-[#f2effc] px-2 py-0.5 text-xs text-[#5f54b8]">
                    {gradeDisplay[student.grade]}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 max-sm:contents">
                <div
                  className={cn(
                    "flex gap-1.5 max-sm:order-last max-sm:grid max-sm:w-full max-sm:grid-cols-4",
                    isCollapsed && "hidden",
                  )}
                  role="group"
                  aria-label={`${student.name} 출결`}
                >
                  <button
                    type="button"
                    onClick={() => updateEntry(student.studentId, { attendance: "present" })}
                    className={cn(
                      "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-sm font-medium transition max-sm:px-2",
                      entry.attendance === "present"
                        ? "border-[#7fc1a1] bg-[#e4f4ec] font-semibold text-[#22604a]"
                        : "border-[#ece0db] bg-white text-[#6b6b74] hover:bg-[#faf6f3]",
                    )}
                  >
                    <CircleCheck className="h-3.5 w-3.5" /> 출석
                  </button>
                  <button
                    type="button"
                    onClick={() => updateEntry(student.studentId, { attendance: "late" })}
                    className={cn(
                      "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-sm font-medium transition max-sm:px-2",
                      entry.attendance === "late"
                        ? "border-[#d9b874] bg-[#fbeed5] font-semibold text-[#7a5a1c]"
                        : "border-[#ece0db] bg-white text-[#6b6b74] hover:bg-[#faf6f3]",
                    )}
                  >
                    <Clock3 className="h-3.5 w-3.5" /> 지각
                  </button>
                  <button
                    type="button"
                    onClick={() => updateEntry(student.studentId, { attendance: "early_leave" })}
                    className={cn(
                      "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-sm font-medium transition max-sm:px-2",
                      entry.attendance === "early_leave"
                        ? "border-[#a99be0] bg-[#ebe6fb] font-semibold text-[#463a8c]"
                        : "border-[#ece0db] bg-white text-[#6b6b74] hover:bg-[#faf6f3]",
                    )}
                  >
                    <DoorOpen className="h-3.5 w-3.5" /> 조퇴
                  </button>
                  <button
                    type="button"
                    onClick={() => updateEntry(student.studentId, { attendance: "absent" })}
                    className={cn(
                      "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-sm font-medium transition max-sm:px-2",
                      entry.attendance === "absent"
                        ? "border-[#e3a29a] bg-[#fde6e4] font-semibold text-[#8f453e]"
                        : "border-[#ece0db] bg-white text-[#6b6b74] hover:bg-[#faf6f3]",
                    )}
                  >
                    <CircleX className="h-3.5 w-3.5" /> 결석
                  </button>
                </div>

                {/* 접기/펴기 — 100% 사용자 조작 (자동 접힘/펼침 없음), UI-only라
                    dirty/autosave/draft·final payload에 영향 없음. shared Button 재사용. */}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-expanded={!isCollapsed}
                  aria-controls={cardBodyId}
                  aria-label={`${student.name} 평가 카드 ${isCollapsed ? "펴기" : "접기"}`}
                  onClick={() => toggleStudentCollapsed(student.studentId)}
                  className="gap-1 text-[#7c6d69]"
                >
                  {isCollapsed ? (
                    <ChevronDown className="h-4 w-4" aria-hidden />
                  ) : (
                    <ChevronUp className="h-4 w-4" aria-hidden />
                  )}
                  {isCollapsed ? "펴기" : "접기"}
                </Button>
                </div>
              </div>

              {/* 카드 본문 — 접힘 시 display:none으로만 숨긴다 (mounted 유지: 입력값·미확정
                  편집기 상태 보존, hidden이라 keyboard focus/접근성 트리에서도 제외). */}
              <div id={cardBodyId} className={isCollapsed ? "hidden" : undefined}>

              {/* 출결 사유 (선택) — 지각/조퇴/결석일 때만. 출석으로 바꾸면 숨기기만 하고 로컬 값은
                  남겨 두어(다시 결석을 누르면 그대로) 저장 시점에만 서버가 비운다.
                  onChange에서 값 재작성 없음 — 한글 조합이 그대로 보존된다. */}
              {entry.attendance !== "present" ? (
                <label className="mt-3 block">
                  <span className="form-label mb-1 block text-[#7b746f]">
                    {entry.attendance === "late"
                      ? "지각 사유"
                      : entry.attendance === "early_leave"
                        ? "조퇴 사유"
                        : "결석 사유"}{" "}
                    <span className="font-normal text-[#7b746f]">(선택)</span>
                  </span>
                  <textarea
                    value={entry.attendanceReason}
                    onChange={(event) =>
                      updateEntry(student.studentId, { attendanceReason: event.target.value })
                    }
                    rows={1}
                    maxLength={500}
                    aria-label={`${student.name} 출결 사유`}
                    placeholder="사유를 입력하세요 (선택)"
                    className="min-h-[44px] w-full min-w-0 max-w-full rounded-xl border border-[#ece0db] bg-white px-3 py-2 text-base leading-6 outline-none focus:border-[#e3bcb4] placeholder:text-[#b5a29e]"
                  />
                </label>
              ) : null}

              {/* 지난 수업 참고 — 같은 그룹 직전 Finalized 일지의 이 학생 평가 (read-only).
                  값이 하나도 없거나(신규 학생/미평가) 지난 일지가 없으면 영역 자체를 숨긴다.
                  오늘 평가 controls와 혼동되지 않게 muted 톤 + "지난 수업" 라벨 명시. */}
              {previousEvaluations
                ? (() => {
                    const prevEntry = previousEvaluationMap.get(student.studentId);
                    if (!prevEntry || !hasMeaningfulPreviousEvaluation(prevEntry)) {
                      return null;
                    }
                    const prevChips = previousEvaluationChips(prevEntry);
                    const prevMemo = previousEvaluationMemo(prevEntry);
                    return (
                      <div
                        aria-label={`${student.name} 지난 수업 참고`}
                        // 오늘 평가 칸(연보라)과 붙어 하나로 보이지 않게 중립 회색 띠
                        className="mt-3 min-w-0 rounded-xl border border-[#ebe7e4] bg-[#f7f5f3] px-3 py-2"
                      >
                        <div className="caption-text text-[#6b6b74]">
                          지난 수업 · {formatShortDateWithWeekday(previousEvaluations.classDate)}
                        </div>
                        {prevChips.length > 0 ? (
                          <div className="secondary-text mt-0.5 break-keep text-[#5f5563]">
                            {prevChips.join(" · ")}
                          </div>
                        ) : null}
                        {prevMemo ? (
                          <div className="secondary-text mt-0.5 whitespace-pre-wrap break-words text-[#7c6d69]">
                            메모: {prevMemo}
                          </div>
                        ) : null}
                      </div>
                    );
                  })()
                : null}

              {isAbsent ? (
                <div className="mt-3 space-y-3 rounded-2xl bg-[#fff7f5] p-3">
                  <div className="secondary-text text-[#96837e]">
                    놓친 수업 · {formatKoreanDate(classDate)} · {group.name}
                  </div>
                  <label className="block">
                    <span className="form-label mb-1.5 block font-semibold text-[#8a5d52]">놓친 진도</span>
                    {/* 여러 줄 입력: Enter = 줄바꿈 (submit 아님 — 저장은 하단 버튼).
                        onChange에서 값 재작성 없음 — newline/IME 조합이 그대로 보존된다. */}
                    <textarea
                      value={entry.missedProgress}
                      onChange={(event) => updateEntry(student.studentId, { missedProgress: event.target.value })}
                      rows={4}
                      maxLength={1000}
                      className="min-h-[96px] w-full min-w-0 max-w-full rounded-xl border border-[#f0ddd8] bg-white px-3 py-2 text-base leading-6 outline-none focus:border-[#e3bcb4] placeholder:text-[#b5a29e]"
                      placeholder={
                        missedCandidate
                          ? `공통 진도: ${missedCandidate}`
                          : "관계대명사 주격 개념\nGrammar Inside p.42~45\n5과 단어시험"
                      }
                    />
                    <span className="secondary-text mt-1 block text-[#a68e88]">
                      {entry.missedProgress && entry.missedProgress === missedCandidate
                        ? "수업일지의 진도를 자동으로 가져왔어요. 필요하면 수정할 수 있어요."
                        : !entry.missedProgress
                          ? missedCandidate
                            ? "비워두면 저장할 때 공통 진도가 자동으로 들어가요."
                            : "수업 진도가 아직 입력되지 않았어요. 직접 입력할 수 있어요."
                          : null}
                    </span>
                  </label>

                  {entry.makeupCompleted ? (
                    <div className="secondary-text flex items-center gap-2 text-[#655d5d]">
                      <MakeupStatusBadge status="completed" />
                      이미 완료된 보충수업이 연결되어 있어요. 보충 기록은 보충수업 페이지에서 확인할 수 있어요.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <span className="form-label font-semibold text-[#8a5d52]">보충수업</span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              // 보충 필요 체크 시 수업일지의 공통 진도를 놓친 진도로 자동 입력.
                              // 사용자가 이미 적어둔 값은 덮어쓰지 않는다.
                              updateEntry(student.studentId, {
                                needsMakeup: true,
                                missedProgress: entry.missedProgress || missedCandidate,
                              })
                            }
                            className={cn(
                              "flex items-center gap-1 rounded-xl border px-2.5 py-1 text-sm font-medium transition",
                              entry.needsMakeup
                                ? "border-[#d8cdf0] bg-[#f3eefc] text-[#5d4ba5]"
                                : "border-[#ece0db] bg-white text-[#7c6d69]",
                            )}
                          >
                            <CalendarCheck className="h-3 w-3" /> 보충 필요
                          </button>
                          <button
                            type="button"
                            onClick={() => updateEntry(student.studentId, { needsMakeup: false, makeupScheduledDate: "" })}
                            className={cn(
                              "rounded-xl border px-2.5 py-1 text-sm font-medium transition",
                              !entry.needsMakeup
                                ? "border-[#d9cec9] bg-[#f6f1ee] text-[#655a56]"
                                : "border-[#ece0db] bg-white text-[#7c6d69]",
                            )}
                          >
                            보충 불필요
                          </button>
                        </div>
                      </div>

                      {entry.needsMakeup ? (
                        <label className="block">
                          <span className="form-label mb-1.5 block font-semibold text-[#8a5d52]">
                            보충 예정일 (미정이면 비워두세요)
                          </span>
                          <input
                            type="date"
                            value={entry.makeupScheduledDate}
                            onChange={(event) =>
                              updateEntry(student.studentId, { makeupScheduledDate: event.target.value })
                            }
                            className="rounded-xl border border-[#f0ddd8] bg-white px-3 py-2 text-base outline-none focus:border-[#e3bcb4]"
                          />
                        </label>
                      ) : null}
                    </>
                  )}

                  <label className="block">
                    <span className="form-label mb-1.5 block font-semibold text-[#7c6d69]">추가 메모</span>
                    {/* 여러 줄 입력: Enter/Shift+Enter = 줄바꿈 (저장은 하단 버튼) */}
                    <textarea
                      value={entry.memo}
                      onChange={(event) => updateEntry(student.studentId, { memo: event.target.value })}
                      rows={2}
                      maxLength={1000}
                      className="min-h-[68px] w-full min-w-0 max-w-full rounded-xl border border-[#f0ddd8] bg-white px-3 py-2 text-base leading-6 outline-none focus:border-[#e3bcb4]"
                    />
                  </label>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  <div className="space-y-3 rounded-2xl border border-[#ece6f8] bg-[#f8f6fc] p-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <SegmentedToggle
                          label="숙제"
                          value={entry.homeworkStatus}
                          options={homeworkStatusValues.map((value) => ({
                            value,
                            label: homeworkStatusLabels[value],
                          }))}
                          onChange={(next) => updateEntry(student.studentId, { homeworkStatus: next })}
                          activeClass={
                            entry.homeworkStatus === "missing"
                              ? "border-[#e3a29a] bg-[#fde6e4] text-[#8f453e]"
                              : entry.homeworkStatus === "partial"
                                ? "border-[#d9b874] bg-[#fbeed5] text-[#7a5a1c]"
                                : "border-[#7fc1a1] bg-[#e4f4ec] text-[#22604a]"
                          }
                        />

                        <SegmentedToggle
                          label="온라인 복습"
                          wideLabel
                          value={entry.onlineReviewCompleted === true ? "completed" : entry.onlineReviewCompleted === false ? "incomplete" : ""}
                          options={[{ value: "completed", label: "완료" }, { value: "incomplete", label: "미완료" }]}
                          onChange={(next) => updateEntry(student.studentId, { onlineReviewCompleted: next === "" ? null : next === "completed" })}
                          activeClass={entry.onlineReviewCompleted === false
                            ? "border-[#e3a29a] bg-[#fde6e4] text-[#8f453e]"
                            : "border-[#7fc1a1] bg-[#e4f4ec] text-[#22604a]"}
                        />

                      </div>

                      {/* 시험 결과 — 단어/문법/독해 3칸 고정. 그 종류 시험이 없으면 "오늘 시험 없음"(가짜 입력칸 없음),
                          같은 종류가 여러 개면 추가한 순서대로 쌓는다. 오늘 시험 [일괄 입력]과 같은 state. */}
                      {assessments.length === 0 ? (
                        // 오늘 시험이 하나도 없으면 "오늘 시험 없음" 빈 칸 3개(폰에선 세로로 3칸) 대신 한 줄만
                        <div
                          role="group"
                          aria-label={`${student.name} 시험 결과`}
                          data-student-assessments
                          className="flex flex-wrap items-baseline gap-x-2"
                        >
                          <span className="form-label font-semibold text-[#4d3a3a]">시험 결과</span>
                          <span className="text-sm text-[#7b746f]">오늘 시험 없음</span>
                        </div>
                      ) : (
                      <div role="group" aria-label={`${student.name} 시험 결과`} data-student-assessments>
                        <div className="form-label mb-1.5 font-semibold text-[#4d3a3a]">시험 결과</div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {ASSESSMENT_CATEGORIES.filter((meta) => meta.cardColumn).map((meta) => {
                            const items = assessments.filter((item) => item.category === meta.key);
                            return (
                              <div
                                key={meta.key}
                                data-assessment-column={meta.key}
                                className="min-w-0 rounded-xl border border-[#efe6f7] bg-white/80 p-2.5"
                              >
                                <div className="mb-1.5 text-sm font-semibold text-[#4d3a3a]">{meta.label}</div>
                                {items.length === 0 ? (
                                  <p className="text-sm text-[#7b746f]">오늘 시험 없음</p>
                                ) : (
                                  <div className="space-y-2.5">
                                    {items.map((item, index) => (
                                      <AssessmentScoreInput
                                        key={item.id}
                                        studentName={student.name}
                                        assessment={item}
                                        name={assessmentNameOf(item).name}
                                        label={`시험 ${index + 1} · ${item.total.trim() || "?"}문제`}
                                        value={entry.assessmentScores[item.id] ?? { correct: "", retest: false }}
                                        onChange={(next) => updateScore(student.studentId, item.id, next)}
                                        streak={streakPreview[item.id] ?? null}
                                        finalized={finalized}
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {/* 고정 3칸 밖의 시험(월말평가) — 그 종류 시험이 있을 때만 별도 섹션 */}
                        {ASSESSMENT_CATEGORIES.filter((meta) => !meta.cardColumn).map((meta) => {
                          const items = assessments.filter((item) => item.category === meta.key);
                          return items.length === 0 ? null : (
                            <div
                              key={meta.key}
                              data-assessment-section-card={meta.key}
                              className="mt-2 min-w-0 rounded-xl border border-[#efdcb0] bg-[#fffdf6] p-2.5"
                            >
                              <div className="mb-1.5 text-sm font-semibold text-[#4d3a3a]">{meta.label}</div>
                              <div className="space-y-2.5">
                                {items.map((item, index) => (
                                  <AssessmentScoreInput
                                    key={item.id}
                                    studentName={student.name}
                                    assessment={item}
                                    rank={rankOf(item.id, student.studentId)}
                                    finalized={finalized}
                                    name={assessmentNameOf(item).name}
                                    label={items.length > 1 ? `시험 ${index + 1} · ${assessmentScale(item).scaleText}` : assessmentScale(item).scaleText}
                                    value={entry.assessmentScores[item.id] ?? { correct: "", retest: false }}
                                    onChange={(next) => updateScore(student.studentId, item.id, next)}
                                  />
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      )}

                      {/* 틀린 단어 — draft autosave에는 payload로만 담기고 final 저장 시 rows 반영 */}
                      <VocabMistakeChips
                        studentName={student.name}
                        words={entry.vocabMistakes}
                        onChange={(next) => updateEntry(student.studentId, { vocabMistakes: next })}
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <SegmentedToggle
                          label="집중"
                          value={entry.focusLevel}
                          options={focusLevelValues.map((value) => ({
                            value,
                            label: focusLevelLabels[value],
                          }))}
                          onChange={(next) => updateEntry(student.studentId, { focusLevel: next })}
                          activeClass="border-[#8fb6d1] bg-[#e3eff8] text-[#2f5568]"
                        />
                        <SegmentedToggle
                          label="참여"
                          value={entry.participationLevel}
                          options={participationLevelValues.map((value) => ({
                            value,
                            label: participationLevelLabels[value],
                          }))}
                          onChange={(next) => updateEntry(student.studentId, { participationLevel: next })}
                          activeClass="border-[#a99be0] bg-[#ebe6fb] text-[#463a8c]"
                        />
                        <SegmentedToggle
                          label="질문"
                          value={entry.questionLevel}
                          options={questionLevelValues.map((value) => ({
                            value,
                            label: questionLevelLabels[value],
                          }))}
                          onChange={(next) => updateEntry(student.studentId, { questionLevel: next })}
                          activeClass="border-[#8fb6d1] bg-[#e3eff8] text-[#2f5568]"
                        />
                        <SegmentedToggle
                          label="배려"
                          value={entry.kindnessLevel}
                          options={kindnessLevelValues.map((value) => ({
                            value,
                            label: kindnessLevelLabels[value],
                          }))}
                          onChange={(next) => updateEntry(student.studentId, { kindnessLevel: next })}
                          activeClass="border-[#dba3bb] bg-[#fae6ee] text-[#8e4568]"
                        />
                        <SegmentedToggle
                          label="노력"
                          value={entry.effortLevel}
                          options={effortLevelValues.map((value) => ({
                            value,
                            label: effortLevelLabels[value],
                          }))}
                          onChange={(next) => updateEntry(student.studentId, { effortLevel: next })}
                          activeClass="border-[#8cc6a6] bg-[#e1f2e8] text-[#245c43]"
                        />
                      </div>

                      {/* 칭찬 / 보완 — [칭찬 한 표 +] = 잘한 부분, [약점 기록 +] = 보완할 부분 (예전 두 입력칸 대신).
                          기록한 항목은 항상 보이고, 빠른 문구/직접 입력은 버튼을 눌렀을 때만 펼친다. */}
                      {(() => {
                        const praises = entry.praiseComments;
                        const legacyStrength = entry.strengths.trim();
                        const improvements = parseNoteItems(entry.improvements);
                        const weaknessNotes = [...(student.weaknessNotes ?? []), ...(addedWeaknessNotes[student.studentId] ?? [])];
                        const openKind = tagPanel?.studentId === student.studentId ? tagPanel.kind : null;
                        const togglePanel = (kind: "praise" | "improvement") => {
                          setTagDraft("");
                          setTagPanel(openKind === kind ? null : { studentId: student.studentId, kind });
                        };
                        return (
                          <div className="space-y-2" data-evaluation-tags>
                            {praises.length > 0 || legacyStrength ? (
                              <div className="flex flex-wrap items-center gap-1.5" data-tag-list="praise">
                                <span className="text-xs font-semibold text-[#7a5a92]">💜 칭찬</span>
                                {legacyStrength ? (
                                  <EvaluationTagChip
                                    tone="praise"
                                    label={legacyStrength}
                                    note="이전 기록"
                                    removeLabel={`${student.name} 이전 잘한 부분 기록 삭제`}
                                    onRemove={() => updateEntry(student.studentId, { strengths: "" })}
                                  />
                                ) : null}
                                {praises.map((comment, praiseIndex) => (
                                  <EvaluationTagChip
                                    key={`${praiseIndex}-${comment}`}
                                    tone="praise"
                                    label={comment}
                                    removeLabel={`${student.name} 칭찬 '${comment}' 삭제`}
                                    onRemove={() => applyTag(student.studentId, "praise", "toggle", comment)}
                                  />
                                ))}
                              </div>
                            ) : null}
                            {improvements.length > 0 || weaknessNotes.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5" data-tag-list="improvement">
                                <span className="text-xs font-semibold text-[#8a6828]">📌 보완</span>
                                {improvements.map((item) => (
                                  <EvaluationTagChip
                                    key={item}
                                    tone="improvement"
                                    label={item}
                                    removeLabel={`${student.name} 보완 '${item}' 삭제`}
                                    onRemove={() => applyTag(student.studentId, "improvement", "toggle", item)}
                                  />
                                ))}
                                {weaknessNotes.map((title, noteIndex) => (
                                  <EvaluationTagChip key={`note-${noteIndex}-${title}`} tone="improvement" label={title} note="복습 노트" />
                                ))}
                              </div>
                            ) : null}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                aria-expanded={openKind === "praise"}
                                onClick={() => togglePanel("praise")}
                                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#ddd0ec] bg-[#f9f5fd] px-3 py-1.5 text-sm font-medium text-[#6d5aa8] transition hover:bg-[#f3ecfa]"
                              >
                                💜 칭찬 한 표 +
                              </button>
                              <button
                                type="button"
                                aria-expanded={openKind === "improvement"}
                                onClick={() => togglePanel("improvement")}
                                className="flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#ecd9b4] bg-[#fdf8ec] px-3 py-1.5 text-sm font-medium text-[#8a6828] transition hover:bg-[#fdf3e4]"
                              >
                                📌 약점 기록 +
                              </button>
                              {weaknessSavedFor === student.studentId ? (
                                <span className="text-sm text-[#3d7f64]">복습 노트를 등록했어요 ✓</span>
                              ) : null}

                              <button
                                type="button"
                                aria-pressed={entry.parentNoteNeeded}
                                onClick={() =>
                                  updateEntry(student.studentId, { parentNoteNeeded: !entry.parentNoteNeeded })
                                }
                                className={cn(
                                  "ml-auto min-h-[38px] rounded-xl border px-3 py-1.5 text-sm font-medium transition",
                                  entry.parentNoteNeeded
                                    ? "border-[#f0ccc7] bg-[#fff0ef] text-[#96534c]"
                                    : "border-[#ece0db] bg-white text-[#7c6d69] hover:bg-[#faf6f3]",
                                )}
                              >
                                학부모 전달 필요
                              </button>
                            </div>

                            {openKind ? (
                              <EvaluationTagPanel
                                kind={openKind}
                                studentName={student.name}
                                presets={openKind === "praise" ? PRAISE_PRESETS : IMPROVEMENT_PRESETS}
                                selected={openKind === "praise" ? praises : improvements}
                                draft={tagDraft}
                                onDraftChange={setTagDraft}
                                onToggle={(text) => applyTag(student.studentId, openKind, "toggle", text)}
                                onAdd={() => {
                                  applyTag(student.studentId, openKind, "add", tagDraft);
                                  setTagDraft("");
                                }}
                                onClose={() => {
                                  setTagPanel(null);
                                  setTagDraft("");
                                }}
                                extra={
                                  openKind === "improvement" ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setWeaknessError("");
                                        setWeaknessOpenFor(student.studentId);
                                      }}
                                      className="text-sm font-medium text-[#8a6828] underline-offset-2 hover:underline"
                                    >
                                      다음 수업에 다시 확인할 복습 노트로 등록 →
                                    </button>
                                  ) : null
                                }
                              />
                            ) : null}
                          </div>
                        );
                      })()}

                      {weaknessOpenFor === student.studentId ? (
                        <WeaknessFormDialog
                          heading="약점 기록"
                          studentName={student.name}
                          defaultReviewDueDate={nextClassDateAfter(scheduleDays, classDate) ?? ""}
                          dueDateHint="다음 수업일로 제안했어요"
                          isPending={weaknessPending}
                          error={weaknessError}
                          onCancel={() => setWeaknessOpenFor(null)}
                          onSubmit={(values) => submitWeakness(student.studentId, values)}
                        />
                      ) : null}

                      {entry.parentNoteNeeded ? (
                        <label className="block">
                          <span className="form-label mb-1 block font-semibold text-[#96534c]">전달 내용</span>
                          {/* 여러 줄 입력: Enter/Shift+Enter = 줄바꿈 (저장은 하단 버튼) */}
                          <textarea
                            value={entry.parentNote}
                            onChange={(event) =>
                              updateEntry(student.studentId, { parentNote: event.target.value })
                            }
                            rows={2}
                            maxLength={1000}
                            className="min-h-[68px] w-full min-w-0 max-w-full rounded-xl border border-[#f0ddd8] bg-white px-3 py-2 text-base leading-6 outline-none focus:border-[#e3bcb4] placeholder:text-[#b5a29e]"
                            placeholder="최근 숙제 미제출이 두 번 있었습니다."
                          />
                        </label>
                      ) : null}
                  </div>

                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                    <label className="flex flex-1 items-start gap-2 rounded-xl border border-[#efe4dd] bg-[#fdfaf8] px-3 py-2">
                      <BookOpen className="mt-1 h-3.5 w-3.5 shrink-0 text-[#7c6d69]" />
                      {/* 학생별 진도 — 여러 줄 입력 (Enter=줄바꿈, IME-safe: onChange raw 저장).
                          student_id 기준 updateEntry라 정렬 변경과 무관하게 정확히 연결된다. */}
                      <textarea
                        value={entry.progress}
                        onChange={(event) => updateEntry(student.studentId, { progress: event.target.value })}
                        rows={2}
                        className="min-h-[40px] w-full resize-y bg-transparent text-base leading-6 outline-none placeholder:text-[#a79996]"
                        placeholder="진도 (여러 줄 입력 가능)"
                        aria-label={`${student.name} 진도`}
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => ({ ...prev, [student.studentId]: !prev[student.studentId] }))
                      }
                      className="flex items-center justify-center gap-1 rounded-xl border border-[#ece0db] bg-white px-3 py-2 text-sm font-medium text-[#564d4d] transition hover:bg-[#faf6f3]"
                    >
                      {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                      메모 {isExpanded ? "접기" : "입력"}
                    </button>
                  </div>

                  {isExpanded ? (
                    <div className="grid gap-3 md:grid-cols-2">
                      {/* 잘한 부분/보완할 부분 입력칸은 위 [칭찬 한 표 +] / [약점 기록 +]로 합쳐졌다 */}
                      <label className="block md:col-span-2">
                        <span className="form-label mb-1.5 block font-semibold text-[#7c6d69]">추가 메모</span>
                        {/* 여러 줄 입력: Enter/Shift+Enter = 줄바꿈 (저장은 하단 버튼) */}
                        <textarea
                          value={entry.memo}
                          onChange={(event) => updateEntry(student.studentId, { memo: event.target.value })}
                          rows={2}
                          maxLength={1000}
                          className="min-h-[68px] w-full min-w-0 max-w-full rounded-xl border border-[#efe4dd] bg-white px-3 py-2 text-base leading-6 outline-none focus:border-[#dcc9c0]"
                        />
                      </label>
                    </div>
                  ) : null}
                </div>
              )}

              {/* 다음 학생으로 — 차례대로 입력할 때 위로 올라가지 않고 바로 다음 카드 이름 줄로 이동.
                  다음 카드가 접혀 있어도 펴지 않는다 (접기/펴기는 사용자 조작만). 마지막 학생은 없음. */}
              {nextStudent ? (
                <div className="mt-3 flex justify-end">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`다음 학생 ${nextStudent.name} 카드로 이동`}
                    onClick={() => scrollToDailyLogAnchor(studentCardAnchorId(nextStudent.studentId))}
                    className="gap-1 text-[#6652b9]"
                  >
                    다음 학생: {nextStudent.name}
                    <ArrowDown className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              ) : null}
              </div>
            </Card>
          );
        })}
      </div>

      {/* 수업 회고 (강사 자기 성찰) — 전부 선택 입력. 기본 펼침 (접기 토글 유지).
          "다음에 다르게 해볼 것"은 같은 반의 다음 일지 작성 화면에 지난 다짐으로 리마인드된다. */}
      <Card id="reflection" className={cn(DAILY_LOG_ANCHOR_CLASS, "p-4")}>
        <button
          type="button"
          onClick={() => setReflectionOpen((open) => !open)}
          aria-expanded={reflectionOpen}
          className="flex w-full items-center justify-between gap-2 text-left"
        >
          <span className="card-title flex flex-wrap items-center gap-x-2 text-[#2b2b31]">
            <Sparkles className="h-4 w-4 text-[#8a6fc9]" aria-hidden />
            오늘 수업 회고 (선택)
            <span className="text-sm font-normal text-[#7b746f]">
              30초 돌아보기 — 쓰는 만큼 다음 수업이 좋아져요
            </span>
          </span>
          {reflectionOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-[#7b746f]" aria-hidden />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-[#7b746f]" aria-hidden />
          )}
        </button>

        {previousReflection ? (
          <div className="mt-3 rounded-2xl border border-[#e8ddf3] bg-[#fbf8ff] px-3.5 py-2.5 text-sm text-[#5a4a80]">
            <span className="font-medium">
              지난 수업의 다짐 ({formatKoreanDate(previousReflection.classDate)})
            </span>
            <span className="mx-1.5 text-[#c0b3d8]">·</span>
            <span className="whitespace-pre-line">{previousReflection.reflectionNext}</span>
          </div>
        ) : null}

        {reflectionOpen ? (
          <div className="mt-3 grid gap-3 lg:grid-cols-3">
            <label className="block">
              <span className="form-label mb-1.5 block text-[#3e7d6b]">잘된 점</span>
              <textarea
                value={reflectionGood}
                onChange={(event) => setReflectionGood(event.target.value)}
                rows={3}
                className="w-full rounded-2xl border border-[#dcebe2] bg-[#fbfdfc] px-3 py-2.5 text-base outline-none focus:border-[#b7d8c6] placeholder:text-[#a79996]"
                placeholder="예) 문법 설명 전에 예문부터 보여주니 이해가 빨랐다"
              />
            </label>
            <label className="block">
              <span className="form-label mb-1.5 block text-[#8a5d52]">아쉬웠던 점</span>
              <textarea
                value={reflectionHard}
                onChange={(event) => setReflectionHard(event.target.value)}
                rows={3}
                className="w-full rounded-2xl border border-[#f0ded8] bg-[#fffcfa] px-3 py-2.5 text-base outline-none focus:border-[#e2c4ba] placeholder:text-[#a79996]"
                placeholder="예) 단어시험 채점에 수업 시간을 너무 썼다"
              />
            </label>
            <label className="block">
              <span className="form-label mb-1.5 block text-[#5c4ca8]">다음에 다르게 해볼 것</span>
              <textarea
                value={reflectionNext}
                onChange={(event) => setReflectionNext(event.target.value)}
                rows={3}
                className="w-full rounded-2xl border border-[#e2d8f3] bg-[#fcfaff] px-3 py-2.5 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
                placeholder="예) 채점은 짝 바꿔 하게 하고, 그 시간에 개별 질문 받기"
              />
            </label>
          </div>
        ) : null}
      </Card>

      {error ? (
        <div className="rounded-2xl border border-[#f0d9d5] bg-[#fff9f7] px-4 py-3 text-sm text-[#7f5d57]">
          {error}
        </div>
      ) : null}

      {draftSavedNotice ? (
        <div className="rounded-2xl border border-[#d8ebe0] bg-[#f0faf5] px-4 py-3 text-sm text-[#2f6d54]">
          {draftSavedNotice}
        </div>
      ) : null}

      <p className="secondary-text pb-1 text-[#7b746f]">
        임시 저장한 일지는 목록에서 &quot;작성 중&quot;으로 표시돼요.
      </p>

      {/* 하단 고정 액션바 — 저장 상태 + 주요 액션. sticky(bottom 0)라 스크롤 위치와 무관하게
          항상 접근 가능하고, 폼 끝에 있어 맨 아래에서는 자연 흐름 위치로 돌아온다(마지막 입력
          미가림). 기존 handler/pending 재사용 — 두 번째 저장 구현 없음. z-30 = 다이얼로그(80)/
          공유 시트·드로어(60~80) 아래, 폼 내용 위. safe-area 하단 패딩 포함(iPad/iPhone PWA). */}
      <div
        data-scroll-jump-avoid="bottom"
        className="sticky bottom-0 z-30 rounded-t-2xl border border-b-0 border-[#efe4dc] bg-[#fffdfb] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(60,48,90,0.08)] sm:px-4 sm:pt-3 sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        {/* 폰: 상태 한 줄(작게) + 버튼 한 줄 — 예전처럼 3줄로 늘어나 입력 칸을 가리지 않게.
            sm 이상: 상태 왼쪽 · 버튼 오른쪽 한 줄 */}
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
          {/* 저장 상태 — 실제 저장 mutation 성공/실패/진행이 단일 소스 (색+텍스트, aria-live) */}
          <div aria-live="polite" data-save-status={autosave.status} className="min-w-0 text-xs sm:text-sm">
            {autosave.status === "saving" ? (
              <span className="flex items-center gap-1.5 text-[#7b746f]">
                <Cloud className="h-3.5 w-3.5" aria-hidden /> 저장 중...
              </span>
            ) : autosave.status === "saved" ? (
              <span className="flex items-center gap-1.5 text-[#2f6d54]">
                <CircleCheck className="h-3.5 w-3.5" aria-hidden /> 임시 저장됨
                {autosave.savedAtLabel ? (
                  <span className="text-[#3d7f64]">· 마지막 저장 {autosave.savedAtLabel}</span>
                ) : null}
              </span>
            ) : autosave.status === "dirty" ? (
              <span className="text-[#a2643c]">저장되지 않은 변경사항</span>
            ) : autosave.status === "error" ? (
              <span className="text-[#a1574f]">⚠ 저장하지 못했어요 · 입력 내용은 그대로 유지됩니다</span>
            ) : (
              <span className="text-[#7b746f]">{dailyLogId ? "저장된 기록" : "작성 전"}</span>
            )}
          </div>
          <div className="flex items-center gap-2 sm:ml-auto">
            <SaveActions
              isPending={isPending}
              onDraft={() => save("draft")}
              onFinal={() => setShowSummary(true)}
              middleSlot={
                <Button
                  type="button"
                  variant="outline"
                  disabled={!lessonShareAvailable}
                  onClick={() => setLessonShareOpen(true)}
                  title="수업 안내 공유"
                  className="min-h-[44px] shrink-0 gap-1.5 max-sm:px-3"
                >
                  <Share2 className="h-4 w-4" aria-hidden />
                  {/* 폰에서는 아이콘만 — 이름은 스크린리더용으로 남긴다 */}
                  <span className="max-sm:sr-only">수업 안내 공유</span>
                </Button>
              }
            />
          </div>
        </div>
      </div>

      {lessonShareOpen ? (
        <LessonShareDialog
          onClose={() => setLessonShareOpen(false)}
          progress={lessonShareProgress}
          nextPlan={lessonShareNextPlan}
          homeworkItems={lessonShareHomework}
          classDate={classDate}
          students={students.map((student) => ({ studentId: student.studentId, name: student.name }))}
        />
      ) : null}

      {/* 여러 학생에게 숙제 배정 — 후보/context는 기존 숙제 규칙(homeworkAudienceOptions) 그대로.
          확정 전에는 form state 무변화(dirty 없음), 확정 시 학생별 독립 항목을 한 번에 추가. */}
      {multiAssignOpen
        ? (() => {
            const candidates = homeworkAudienceOptions(multiSchool, multiAssignSection);
            const selectedCount = candidates.filter((student) =>
              multiStudentIds.includes(student.studentId),
            ).length;
            const useSchoolControl =
              multiAssignSection === "exam" || (multiAssignSection !== "regular" && examPeriod);
            const schoolOptions = multiAssignSection === "exam" ? examInputTokens : memberScopeTokens;
            return (
              <div
                className="fixed inset-0 z-[80] flex items-center justify-center bg-[#2b2323]/40 px-4"
                role="dialog"
                aria-modal="true"
                aria-label="여러 학생에게 숙제 배정"
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.stopPropagation();
                    setMultiAssignOpen(false);
                  }
                }}
              >
                <div ref={attachMultiAssignPanel} className="max-h-[calc(100dvh-3rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-[#efe4dc] bg-[#fffdfb] p-5 shadow-[0_22px_60px_rgba(60,48,90,0.3)]">
                  <div {...multiAssignHandleProps} className={`card-title text-[#2a2323] flex items-center gap-2 ${dialogDragHandleClass}`}><DragGrip />여러 학생에게 숙제 배정</div>
                  <p className="mt-1 text-sm leading-5 text-[#7b746f]">
                    선택한 학생마다 각각의 숙제로 추가돼요 — 나중에 내용·완료를 학생별로 따로
                    관리할 수 있어요.
                  </p>

                  {useSchoolControl ? (
                    <label className="form-label mt-3 flex items-center gap-2 text-[#7c6d69]">
                      <span className="shrink-0">대상</span>
                      <select
                        value={multiSchool}
                        onChange={(event) => {
                          const next = event.target.value;
                          setMultiSchool(next);
                          // 학교가 바뀌면 그 학교 후보가 아닌 선택은 정리 (기존 audienceForSchool 정책)
                          setMultiStudentIds((prev) =>
                            prev.filter((id) =>
                              homeworkAudienceOptions(next, multiAssignSection).some(
                                (student) => student.studentId === id,
                              ),
                            ),
                          );
                        }}
                        aria-label="여러 학생 숙제 학교·학년 선택"
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#e8c9b0] bg-[#fdf1e6] px-2.5 py-1.5 text-base font-medium text-[#a2643c] outline-none"
                      >
                        <option value="">학교 · 학년 선택</option>
                        {schoolOptions.map((token) => (
                          <option key={token} value={token}>
                            {formatScopeToken(token)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : textbooks.length > 0 ? (
                    <label className="form-label mt-3 flex items-center gap-2 text-[#7c6d69]">
                      <span className="shrink-0">교재</span>
                      <select
                        value={multiTextbook}
                        onChange={(event) => setMultiTextbook(event.target.value)}
                        aria-label="여러 학생 숙제 교재 선택"
                        className="min-h-[40px] w-full min-w-0 rounded-xl border border-[#e2d8f3] bg-[#f8f5fd] px-2.5 py-1.5 text-base font-medium text-[#6652b9] outline-none"
                      >
                        <option value="">교재 없음 / 기타</option>
                        {textbooks.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}

                  <div className="mt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#4d3a3a]">
                        학생{" "}
                        <span className="text-[#6652b9]" aria-live="polite">
                          {selectedCount}명 선택
                        </span>
                      </span>
                      {candidates.length > 0 ? (
                        <span className="flex gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() =>
                              setMultiStudentIds(candidates.map((student) => student.studentId))
                            }
                          >
                            전체 선택
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setMultiStudentIds([])}
                          >
                            전체 해제
                          </Button>
                        </span>
                      ) : null}
                    </div>
                    {candidates.length === 0 ? (
                      <p className="mt-2 rounded-xl bg-[#faf4ef] px-3 py-2.5 text-sm text-[#7b746f]">
                        {useSchoolControl && !multiSchool.trim()
                          ? "학교·학년을 먼저 선택해주세요."
                          : "선택할 수 있는 학생이 없어요."}
                      </p>
                    ) : (
                      <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label="배정할 학생 선택">
                        {candidates.map((student) => {
                          const checked = multiStudentIds.includes(student.studentId);
                          return (
                            <button
                              key={student.studentId}
                              type="button"
                              aria-pressed={checked}
                              onClick={() =>
                                setMultiStudentIds((prev) =>
                                  prev.includes(student.studentId)
                                    ? prev.filter((id) => id !== student.studentId)
                                    : [...prev, student.studentId],
                                )
                              }
                              className={cn(
                                "min-h-[40px] rounded-xl border px-3 py-1.5 text-sm font-medium transition",
                                checked
                                  ? "border-[#d8cdf0] bg-[#f3eefc] text-[#5d4ba5]"
                                  : "border-[#ece0db] bg-white text-[#7c6d69] hover:bg-[#faf6f3]",
                              )}
                            >
                              {student.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <label className="mt-3 block">
                    <span className="form-label mb-1.5 block font-semibold text-[#7c6d69]">내용</span>
                    <textarea
                      value={multiContent}
                      onChange={(event) => setMultiContent(event.target.value)}
                      rows={2}
                      maxLength={500}
                      aria-label="여러 학생 숙제 내용"
                      placeholder={"Unit 6 오답 다시 풀기\n(여러 줄로 적을 수 있어요)"}
                      className="min-h-[58px] w-full min-w-0 rounded-xl border border-[#ece0db] bg-white px-3 py-2 text-base outline-none focus:border-[#c9b9e8] placeholder:text-[#a79996]"
                    />
                  </label>

                  <label className="mt-3 block">
                    <span className="form-label mb-1.5 block font-semibold text-[#7c6d69]">완료일</span>
                    <span className="flex min-h-[40px] min-w-0 max-w-full items-center gap-1.5 rounded-xl border border-[#e2d8f3] bg-[#f8f5fd] px-2.5">
                      <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#6652b9]" aria-hidden />
                      <input
                        type="date"
                        aria-label="여러 학생 숙제 완료일"
                        value={multiDueDate}
                        min={addDaysStr(classDate, 1)}
                        onChange={(event) => setMultiDueDate(event.target.value)}
                        className="w-full min-w-0 max-w-[160px] bg-transparent text-base font-medium text-[#6652b9] outline-none"
                      />
                    </span>
                  </label>

                  <div className="mt-4 flex gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      className="flex-1"
                      onClick={() => setMultiAssignOpen(false)}
                    >
                      취소
                    </Button>
                    <Button
                      type="button"
                      className="flex-1"
                      disabled={selectedCount === 0}
                      onClick={confirmMultiAssign}
                    >
                      {selectedCount > 0 ? `${selectedCount}명에게 숙제 추가` : "학생을 선택해주세요"}
                    </Button>
                  </div>
                </div>
              </div>
            );
          })()
        : null}

      {duplicateOpen ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-[#2b2323]/30 px-4"
          role="alertdialog"
          aria-modal="true"
          aria-label="수업일지 중복 안내"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setDuplicateOpen(false);
            }
          }}
        >
          <div className="max-h-[calc(100dvh-3rem)] overflow-y-auto overscroll-contain w-full max-w-sm rounded-3xl border border-[#efe4dc] bg-[#fffdfb] p-5 shadow-[0_22px_60px_rgba(60,48,90,0.25)]">
            <div className="text-lg font-semibold text-[#2a2323]">수업일지가 이미 있어요</div>
            <p className="mt-3 whitespace-pre-line text-sm leading-5 text-[#564d4d]">
              {`${formatKoreanDate(classDate)}에 이미 등록된 수업 일지가 있어요.\n같은 반의 수업 일지는 하루에 한 번만 등록할 수 있어요.${
                duplicateExistingId
                  ? "\n기존 일지를 이어서 작성해주세요 — 지금 화면의 내용은 자동 임시저장으로 보관해둘게요."
                  : ""
              }`}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setDuplicateOpen(false)}
              >
                닫기
              </Button>
              {duplicateExistingId ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={async () => {
                    // 지금 화면 내용을 자동 임시저장으로 보관해 유실을 막은 뒤 기존 일지로 이동
                    // (자동 merge는 하지 않는다 — 두 내용은 각각 확인 가능)
                    try {
                      await autosaveDailyLogDraftAction({
                        draftId: draftIdRef.current,
                        dailyLogId: persistedLogIdRef.current,
                        groupId: group.id,
                        classDate,
                        payload: formStateRef.current,
                      });
                    } catch {
                      // 보관 실패 시에도 이동은 진행 — unsaved guard가 한 번 더 확인해준다
                    }
                    initialSnapshotRef.current = JSON.stringify(formStateRef.current);
                    setDuplicateOpen(false);
                    router.push(`/daily-logs/${duplicateExistingId}/edit`);
                  }}
                >
                  기존 일지 이어쓰기 →
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {importOpen ? (
        <PreviousLessonImportDialog
          lessonDate={classDate}
          loading={importState.key !== importKey || importState.loading}
          error={importState.key === importKey ? importState.error : null}
          plans={importPlans}
          homework={importHomework}
          tasks={importTasks}
          legacyPlans={importLegacyPlans}
          legacySourceDate={importData?.legacy?.sourceLessonDate ?? null}
          onConfirm={applyPreviousLessonImport}
          onClose={() => setImportOpen(false)}
        />
      ) : null}

      {showSummary ? (
        <CompletionSummary
          groupName={group.name}
          defaultProgress={derivedDefaultProgress}
          homework={homework}
          // 구조화 숙제(내용 있는 행)도 "숙제 있음" — 서버가 homework 컬럼에 mirror를 저장하는 규칙과 동일
          assignmentCount={assignments.filter((item) => item.content.trim()).length}
          nextLessonPlan={nextLessonPlan}
          reflectionFilled={Boolean(
            reflectionGood.trim() || reflectionHard.trim() || reflectionNext.trim(),
          )}
          students={students}
          entries={entries}
          assessments={assessments}
          isPending={isPending}
          onBack={() => setShowSummary(false)}
          onComplete={() => save("completed")}
        />
      ) : null}
    </div>
  );
}

function CompletionSummary({
  groupName,
  defaultProgress,
  homework,
  assignmentCount,
  nextLessonPlan,
  reflectionFilled,
  students,
  entries,
  assessments,
  isPending,
  onBack,
  onComplete,
}: {
  groupName: string;
  defaultProgress: string;
  homework: string;
  assignmentCount: number;
  nextLessonPlan: string;
  reflectionFilled: boolean;
  students: DailyLogFormStudent[];
  entries: Record<string, EntryState>;
  assessments: AssessmentDraft[];
  isPending: boolean;
  onBack: () => void;
  onComplete: () => void;
}) {
  const counts = { present: 0, late: 0, early_leave: 0, absent: 0 };

  // 오늘 체크할 학생: 실제 attention 항목이 있는 학생만 (정상 학생은 나열하지 않음)
  const checkStudents: { name: string; items: string[] }[] = [];

  for (const student of students) {
    const entry = entries[student.studentId];
    counts[entry.attendance] += 1;

    const items: string[] = [];

    if (entry.attendance === "absent") {
      items.push(entry.needsMakeup ? "결석 · 보충 필요" : "결석");
    }
    if (entry.attendance === "early_leave") {
      items.push("조퇴");
    }
    if (entry.homeworkStatus === "missing") {
      items.push("숙제 미제출");
    } else if (entry.homeworkStatus === "partial") {
      items.push("숙제 일부 완료");
    }
    // 시험별 재시험 (추가한 순서) — 같은 종류가 여러 개면 번호로 구분
    const nameOf = assessmentOrdinals(assessments);
    for (const assessment of assessments) {
      if (entry.attendance !== "absent" && entry.assessmentScores[assessment.id]?.retest) {
        items.push(`${nameOf(assessment).name.replace("시험", "")} 재시험 필요`);
      }
    }
    if (entry.parentNoteNeeded && entry.parentNote.trim()) {
      items.push("학부모 전달 필요");
    }

    if (items.length > 0) {
      checkStudents.push({ name: student.name, items });
    }
  }

  // 리마인더 문구/판정은 lib/daily-log-completeness 한 곳 — 대시보드 수업 마무리 체크리스트와 같은 source
  const reminders = completionReminders({
    homeworkFilled: Boolean(homework.trim()) || assignmentCount > 0,
    nextPlanFilled: Boolean(nextLessonPlan.trim()),
    reflectionFilled,
  });

  // header를 끌어 Dialog 이동 (Desktop/iPad) — 위치는 transform만, 폼 state 무관
  const { attachPanel: attachDialogPanel, handleProps: dialogHandleProps } = useDraggableDialog();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2b2323]/30 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="오늘 수업 마무리"
    >
      <div ref={attachDialogPanel} className="max-h-[calc(100dvh-3rem)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-3xl border border-[#efe4dc] bg-[#fffdfb] p-5 shadow-[0_22px_60px_rgba(60,48,90,0.25)]">
        <div {...dialogHandleProps} className={`flex items-center gap-2 text-lg font-semibold text-[#2a2323] ${dialogDragHandleClass}`}><DragGrip />
          <CheckCheck className="h-5 w-5 text-[#6852b8]" />
          오늘 수업 마무리
        </div>
        <div className="mt-1 text-sm text-[#756a67]">{groupName}</div>

        <div className="mt-4 space-y-3 text-sm">
          <div className="rounded-2xl bg-[#f8f3ef] p-3">
            <div className="form-label uppercase tracking-normal text-[#8b7b77]">진도</div>
            <div className="mt-1 whitespace-pre-line font-medium text-[#2b2323]">
              {defaultProgress.trim() || "입력된 진도가 없어요."}
            </div>
          </div>

          <div className="rounded-2xl bg-[#f5f2ff] p-3">
            <div className="form-label uppercase tracking-normal text-[#8b7b77]">출결</div>
            <div className="mt-1 flex flex-wrap gap-2 text-sm">
              <span className="rounded-full bg-[#edf9f3] px-2 py-1 text-[#3d7f64]">출석 {counts.present}명</span>
              <span className="rounded-full bg-[#fdf3e4] px-2 py-1 text-[#94702f]">지각 {counts.late}명</span>
              <span className="rounded-full bg-[#f3eefc] px-2 py-1 text-[#614ea7]">조퇴 {counts.early_leave}명</span>
              <span className="rounded-full bg-[#fff0ef] px-2 py-1 text-[#a26660]">결석 {counts.absent}명</span>
            </div>
          </div>

          <div className="rounded-2xl bg-[#f8f3ef] p-3">
            <div className="form-label uppercase tracking-normal text-[#8b7b77]">오늘 숙제</div>
            <div className="mt-1 whitespace-pre-line font-medium text-[#2b2323]">
              {homework.trim() || "입력된 숙제가 없어요."}
            </div>
          </div>

          {checkStudents.length > 0 ? (
            <div className="rounded-2xl bg-[#fff7f5] p-3">
              <div className="form-label uppercase tracking-normal text-[#a26660]">
                오늘 체크할 학생 {checkStudents.length}명
              </div>
              <div className="mt-2 space-y-2">
                {checkStudents.map((item) => (
                  <div key={item.name}>
                    <div className="font-medium text-[#8a5d52]">{item.name}</div>
                    <ul className="secondary-text mt-0.5 text-[#a26660]">
                      {item.items.map((flag) => (
                        <li key={flag}>• {flag}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-2xl bg-[#edf9f3] p-3">
            <div className="form-label uppercase tracking-normal text-[#8b7b77]">다음 수업</div>
            <div className="mt-1 whitespace-pre-line font-medium text-[#2b2323]">
              {nextLessonPlan.trim() || "입력된 계획이 없어요."}
            </div>
          </div>

          {reminders.length > 0 ? (
            <div className="rounded-2xl border border-[#f0d9d5] bg-[#fff9f7] p-3 text-[#7f5d57]">
              {reminders.map((reminder) => (
                <div key={reminder} className="flex items-center gap-1.5 text-sm">
                  <span aria-hidden>•</span> {reminder}
                </div>
              ))}
              <div className="secondary-text mt-1 text-[#a08883]">그래도 그대로 완료할 수 있어요.</div>
            </div>
          ) : null}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={isPending} onClick={onBack}>
            돌아가서 수정
          </Button>
          <Button type="button" disabled={isPending} onClick={onComplete} className="gap-2">
            <CheckCheck className="h-4 w-4" />
            {isPending ? "저장 중..." : "수업 마무리 완료"}
          </Button>
        </div>
      </div>
    </div>
  );
}
