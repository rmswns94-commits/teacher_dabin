import { normalizeAttendanceReason } from "@/lib/attendance";
import { addDaysStr } from "@/lib/calendar";
import { formatKoreanDateFull } from "@/lib/dates";
import {
  datedPlanCandidates,
  emptyLessonImportCandidates,
  homeworkCandidatesFromRows,
  legacyPlanFallback,
  taskCandidatesFromRows,
  type HomeworkSourceRow,
  type LessonImportCandidates,
  type PlanSourceRow,
  type TaskSourceRow,
} from "@/lib/lesson-import";
import {
  dailyLogTaskTodoId,
  isDailyLogTaskTodoId,
  meaningfulDailyLogTasks,
  resolveDailyLogTaskDueDate,
} from "@/lib/daily-log-tasks";
import { buildHomeworkMirror } from "@/lib/homework-assignments";
import { homeworkTodayFilter } from "@/lib/homework-visibility";
import { resolveProgressMode, scopedMissedProgressCandidate } from "@/lib/progress-mode";
import { buildTextbookSectionsText, stripDerivedPrefix } from "@/lib/textbooks";
import { sortByKoreanName } from "@/lib/korean-sort";
import { dedupeVocabWords } from "@/lib/vocab";
import { assessmentTotalsForSave, assessmentsForSave, firstVocabularyAssessment, scoresForSave } from "@/lib/assessments";
import { retestSourcesOf } from "@/lib/retests";
import { deleteUnprocessedRetests, syncDailyLogRetests } from "@/lib/supabase/queries/retests";
import { getGroupExamTargets } from "@/lib/supabase/queries/groups";
import { createServerSupabaseClient, getServerUser } from "@/lib/supabase/server";
import type {
  PreparationItem,
  ClassGroupRecord,
  DailyLogHomeworkAssignmentRecord,
  DailyLogRecord,
  DailyLogStatus,
  MakeupLessonRecord,
  StudentLessonLogRecord,
  StudentRecord,
} from "@/lib/supabase/types";
import type { DailyLogFormInput } from "@/lib/validation/daily-log";

function pickOne<T>(value: unknown): T | null {
  if (Array.isArray(value)) {
    return (value[0] ?? null) as T | null;
  }

  return (value ?? null) as T | null;
}

// 캘린더 한 달치 마커/반 목록용 경량 데이터. 학생별 기록은 포함하지 않는다.
export type MonthlyLogMarker = {
  id: string;
  class_date: string;
  group_id: string;
  status: DailyLogStatus;
  title: string | null;
  default_progress: string | null;
  created_at: string;
  studentCount: number; // 그날 명단에 오른 학생 수 (embed count — 추가 쿼리 없음)
  group: Pick<ClassGroupRecord, "id" | "name" | "icon"> | null;
};

export async function getMonthlyLogMarkers(
  monthStart: string,
  monthEnd: string,
  filters?: { groupId?: string; status?: DailyLogStatus },
) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [] as MonthlyLogMarker[];
  }

  let query = supabase
    .from("daily_logs")
    .select(
      "id, class_date, group_id, status, title, default_progress, created_at, student_lesson_logs(count), class_groups(id, name, icon)",
    )
    .eq("user_id", user.id)
    .gte("class_date", monthStart)
    .lte("class_date", monthEnd)
    .order("class_date", { ascending: true })
    .order("created_at", { ascending: true });

  if (filters?.groupId) {
    query = query.eq("group_id", filters.groupId);
  }

  if (filters?.status) {
    query = query.eq("status", filters.status);
  }

  const { data, error } = await query;

  if (error) {
    console.error("getMonthlyLogMarkers error", error);
    return [] as MonthlyLogMarker[];
  }

  return (data ?? []).map((row) => {
    const countRow = pickOne<{ count: number }>(row.student_lesson_logs);

    return {
      ...(row as unknown as Omit<MonthlyLogMarker, "group" | "studentCount">),
      studentCount: countRow?.count ?? 0,
      group: pickOne<Pick<ClassGroupRecord, "id" | "name" | "icon">>(row.class_groups),
    };
  });
}

// (주간 view의 정규 수업 완료 badge용 getFinalizedDailyLogKeysInRange는 주간 화면에서
//  정규 수업 리스트가 제거되면서 함께 삭제됨 — 완료 데이터/일지 자체는 그대로다.)

export type StudentLessonLogWithStudent = StudentLessonLogRecord & {
  student: Pick<StudentRecord, "id" | "name" | "grade" | "school"> | null;
};

// 숙제 row + 대상 학생 이름(relation embed). 표시는 이름, identity는 assigned_student_id다.
export type HomeworkAssignmentWithAudience = DailyLogHomeworkAssignmentRecord & {
  assignedStudentName: string | null;
};

export type DailyLogDetail = DailyLogRecord & {
  // textbook: 수업 제목 옆 "교재 LIST" 보조 버튼용 (줄바꿈 구분 여러 권 — 그룹 상세와 동일 포맷)
  // is_exam_period: 시험 기간 context용 (edit 화면의 새 항목 기본 context 결정 —
  // 학교 목록은 그룹 컬럼이 아니라 그룹 소속 학생들의 students.school에서 유도한다)
  // exam_target_schools: PHASE 2 혼합 진도 모드 판정용 (null = legacy 미설정)
  group: Pick<
    ClassGroupRecord,
    "id" | "name" | "grade" | "textbook" | "is_exam_period" | "exam_target_schools"
  > | null;
  lessonLogs: StudentLessonLogWithStudent[];
  makeups: MakeupLessonRecord[];
  // 오늘 숙제(구조화) — 완료일 ASC. migration 미적용/조회 실패 시 [] (화면은 항상 뜬다).
  // assignedStudentName은 relation embed로 함께 받는다 (숙제마다 학생 쿼리 금지 — N+1 없음).
  homeworkAssignments: HomeworkAssignmentWithAudience[];
  // 이 일지의 "해야 할 일" linked Todo들 (공용 preparation 항목 — 복제 아님, 같은 row 상태).
  // 삭제(dismissed)된 항목은 제외. 조회 실패 시 [] (화면은 항상 뜬다)
  linkedTasks: { id: string; text: string; textbook: string | null; school: string | null; grade?: string | null; dueDate: string | null; completed: boolean }[];
};

// options.withMakeups=false: 보충 정보가 필요 없는 소비처(이전 기록 패널의 학생 기록 lazy 조회)가
// 버려질 makeup 쿼리 1번을 아낄 수 있게 한다. 기본값은 기존과 동일하게 포함.
export async function getDailyLogDetailForCurrentUser(
  dailyLogId: string,
  options?: { withMakeups?: boolean },
) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .select("*, class_groups(id, name, grade, textbook, is_exam_period, exam_target_schools), student_lesson_logs(*, students(id, name, grade, school))")
    .eq("id", dailyLogId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("getDailyLogDetailForCurrentUser error", error);
    return null;
  }

  if (!data) {
    return null;
  }

  // 상세/수정/캘린더 인라인 상세 공통: DB 저장 순서와 무관하게 이름 가나다순으로 표시
  // (공용 collator — 작성 화면과 동일한 정렬 기준, 동명이인은 학생 id로 안정 정렬)
  const lessonLogs = sortByKoreanName(
    ((data.student_lesson_logs ?? []) as Record<string, unknown>[]).map((row) => ({
      ...(row as unknown as StudentLessonLogRecord),
      student: pickOne<Pick<StudentRecord, "id" | "name" | "grade" | "school">>(row.students),
    })),
    (log) => log.student?.name ?? "",
    (log) => log.student?.id ?? log.id,
  );

  let makeups: MakeupLessonRecord[] = [];
  const lessonLogIds = lessonLogs.map((log) => log.id);

  if (options?.withMakeups !== false && lessonLogIds.length > 0) {
    const { data: makeupRows, error: makeupError } = await supabase
      .from("makeup_lessons")
      .select("*")
      .eq("user_id", user.id)
      .in("student_lesson_log_id", lessonLogIds);

    if (makeupError) {
      console.error("getDailyLogDetailForCurrentUser makeup error", makeupError);
    } else {
      makeups = (makeupRows ?? []) as MakeupLessonRecord[];
    }
  }

  // 오늘 숙제(구조화) — 일지당 batch 1쿼리 (항목별 반복 쿼리 없음), 미적용/실패 시 [].
  // 대상 학생 이름은 같은 쿼리의 relation embed로 받는다 (숙제가 N개여도 학생 쿼리 추가 0).
  let homeworkAssignments: HomeworkAssignmentWithAudience[] = [];
  const { data: hwRows, error: hwError } = await supabase
    .from("daily_log_homework_assignments")
    // "*": grade(20261110 migration)가 있으면 함께 받고, 미적용이어도 조회가 깨지지 않는다
    .select("*, assigned_student:students(id, name)")
    .eq("user_id", user.id)
    .eq("daily_log_id", dailyLogId)
    .order("due_date", { ascending: true })
    .order("sort_order", { ascending: true });

  if (hwError) {
    if (!["42P01", "PGRST205"].includes(hwError.code ?? "")) {
      console.error("getDailyLogDetailForCurrentUser homework error", {
        code: hwError.code,
        message: hwError.message,
      });
    }
  } else {
    homeworkAssignments = (hwRows ?? []).map((row) => {
      const { assigned_student: student, ...rest } = row as DailyLogHomeworkAssignmentRecord & {
        assigned_student?: { id: string; name: string } | { id: string; name: string }[] | null;
      };
      const linked = Array.isArray(student) ? student[0] : student;
      return { ...rest, assignedStudentName: linked?.name ?? null };
    });
  }

  // 해야 할 일 linked Todo들 — 그룹 preparation_items에서 이 일지 소유 항목 조회 (batch jsonb 1쿼리)
  let linkedTasks: DailyLogDetail["linkedTasks"] = [];
  const { data: prepGroup, error: prepError } = await supabase
    .from("class_groups")
    .select("preparation_items")
    .eq("id", (data as { group_id: string }).group_id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (prepError) {
    console.error("getDailyLogDetailForCurrentUser task error", {
      code: prepError.code,
      message: prepError.message,
    });
  } else {
    linkedTasks = ((prepGroup?.preparation_items ?? []) as PreparationItem[])
      .filter((item) => isDailyLogTaskTodoId(item.id, dailyLogId) && !item.dismissed)
      .map((item) => ({
        id: item.id,
        text: item.text,
        textbook: item.textbook ?? null,
        school: item.school ?? null,
        grade: item.grade ?? null,
        dueDate: item.dueDate ?? null,
        completed: item.completed,
      }));
  }

  return {
    ...(data as unknown as DailyLogRecord),
    group: pickOne<Pick<ClassGroupRecord, "id" | "name" | "grade">>(data.class_groups),
    lessonLogs,
    makeups,
    homeworkAssignments,
    linkedTasks,
  } as DailyLogDetail;
}

// 일지 필드(다음 수업 계획/숙제) ↔ 그룹 준비 항목(To Do) 동기화.
// identity = sourceDailyLogId + source (일지당 source별 linked 항목 최대 1개 — upsert/idempotent, 재시도에도 중복 없음).
// planText/planDate가 비면 linked 항목만 제거한다 — Teacher가 직접 만든 수동 항목은 절대 건드리지 않는다.
// (preparation_items 체크리스트는 완료 이력 보존 정책이 없어, 계획 삭제 시 완료된 linked 항목도 함께 제거된다)
const LINKED_ID_PREFIX = {
  daily_log_next_plan: "nlp",
  daily_log_homework: "hw",
  daily_log_task: "task",
} as const;

// createIfMissing=false: 기존 linked 항목이 있을 때만 갱신/제거하고, 없으면 새로 만들지 않는다.
// (다음 수업 계획은 이제 "계획 데이터"이고 Todo는 "해야 할 일"이 담당 — legacy nlp 항목이
// 이미 있는 일지는 기존 동작대로 계속 갱신하되, 새 일지부터는 nlp Todo를 만들지 않는다)
async function syncLinkedPreparation(
  supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>,
  userId: string,
  groupId: string,
  dailyLogId: string,
  source: keyof typeof LINKED_ID_PREFIX,
  planText: string,
  planDate: string | null,
  createIfMissing = true,
  // 연결 교재 이름 스냅샷 (해야 할 일 전용) — text에는 내용만, 표시할 때 "교재명 - 내용" 합성
  textbook: string | null = null,
) {
  const { data: groupRow, error: readError } = await supabase
    .from("class_groups")
    .select("preparation_items")
    .eq("id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (readError || !groupRow) {
    console.error("syncLinkedPreparation read error", readError);
    return;
  }

  const items = (groupRow.preparation_items ?? []) as PreparationItem[];
  // 기존 항목은 전부 next_plan source로 저장돼 있어 source 누락 시 next_plan으로 간주한다
  const index = items.findIndex(
    (item) =>
      item.sourceDailyLogId === dailyLogId &&
      (item.source ?? "daily_log_next_plan") === source,
  );
  const existing = index >= 0 ? items[index] : null;
  let next: PreparationItem[] | null = null;

  if (planText && planDate) {
    if (!existing && !createIfMissing) {
      // 기존 항목이 없고 신규 생성이 금지된 source(예: 다음 수업 계획) → 아무것도 하지 않음
      next = null;
    } else if (
      existing?.dismissed &&
      existing.text === planText &&
      existing.dueDate === planDate &&
      (existing.textbook ?? null) === (textbook ?? null)
    ) {
      // Teacher가 삭제한 linked 항목: 계획이 그대로면 단순 재저장으로 부활시키지 않는다
      next = null;
    } else {
      // 신규/변경(삭제된 계획을 실제로 고친 경우 포함) → live 항목으로 생성/갱신
      const linked: PreparationItem = {
        id: existing ? existing.id : `${LINKED_ID_PREFIX[source]}-${dailyLogId}`,
        text: planText,
        completed: existing && !existing.dismissed ? existing.completed : false,
        completedAt: existing && !existing.dismissed ? existing.completedAt ?? null : null,
        dueDate: planDate,
        source,
        sourceDailyLogId: dailyLogId,
        ...(textbook ? { textbook } : {}),
      };
      const unchanged =
        existing &&
        !existing.dismissed &&
        existing.text === linked.text &&
        existing.dueDate === linked.dueDate &&
        (existing.textbook ?? null) === (textbook ?? null);
      if (!unchanged) {
        next = existing
          ? items.map((item, n) => (n === index ? linked : item))
          : [...items, linked];
      }
    }
  } else if (index >= 0) {
    // 계획 자체가 지워짐 → linked 항목(tombstone 포함) 제거
    next = items.filter((_, n) => n !== index);
  }

  if (next) {
    const { error: writeError } = await supabase
      .from("class_groups")
      .update({ preparation_items: next })
      .eq("id", groupId)
      .eq("user_id", userId);
    if (writeError) {
      console.error("syncLinkedPreparation write error", writeError);
    }
  }
}

// ── 해야 할 일(다중 항목) ↔ 공용 Todo 동기화 ─────────────────────────
// 항목당 Todo 최대 1개 (id = dailyLogTaskTodoId — stable task id 기반, index 아님).
// meaningful(내용 있는) 항목만 대상이고, 폼에서 사라진 항목의 Todo는 제거한다.
// 수동 Todo/다른 일지의 Todo는 id prefix가 다르므로 절대 건드리지 않는다.
// read 1회 + (변경 시) write 1회 — 항목 수만큼 반복 쿼리하지 않는다.
async function syncDailyLogTaskTodos(
  supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>,
  userId: string,
  groupId: string,
  dailyLogId: string,
  lessonDate: string,
  tasks: { id: string; textbook?: string | null; school?: string | null; grade?: string | null; content: string; dueDate?: string | null }[],
) {
  const { data: groupRow, error: readError } = await supabase
    .from("class_groups")
    .select("preparation_items")
    .eq("id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (readError || !groupRow) {
    console.error("syncDailyLogTaskTodos read error", readError);
    return;
  }

  const items = (groupRow.preparation_items ?? []) as PreparationItem[];
  const expected = meaningfulDailyLogTasks(tasks).map((task) => {
    const school = task.school?.trim() || null;
    return {
      todoId: dailyLogTaskTodoId(dailyLogId, task.id),
      text: task.content.trim(),
      dueDate: resolveDailyLogTaskDueDate(task.dueDate || null, lessonDate),
      textbook: task.textbook?.trim() || null,
      school,
      // 학교 context의 학년 scope — Todo 표시가 "학교 · 학년"으로 구분된다
      grade: school ? task.grade || null : null,
    };
  });
  const expectedById = new Map(expected.map((task) => [task.todoId, task]));

  let changed = false;
  const next: PreparationItem[] = [];

  for (const item of items) {
    if (!isDailyLogTaskTodoId(item.id, dailyLogId)) {
      next.push(item); // 수동/다른 source/다른 일지 항목은 그대로
      continue;
    }
    const target = expectedById.get(item.id);
    if (!target) {
      changed = true; // 폼에서 삭제되었거나 내용이 비워진 항목 → Todo 제거 (tombstone 포함)
      continue;
    }
    expectedById.delete(item.id);
    const unchanged =
      item.text === target.text &&
      (item.dueDate ?? null) === target.dueDate &&
      (item.textbook ?? null) === target.textbook &&
      (item.school ?? null) === target.school &&
      (item.grade ?? null) === target.grade;
    if (unchanged) {
      next.push(item); // dismissed tombstone도 내용이 그대로면 부활시키지 않는다
      continue;
    }
    // 실제 변경 → live 항목으로 갱신 (완료 상태는 dismissed가 아니었을 때만 보존)
    changed = true;
    next.push({
      id: item.id,
      text: target.text,
      completed: !item.dismissed ? item.completed : false,
      completedAt: !item.dismissed ? item.completedAt ?? null : null,
      dueDate: target.dueDate,
      source: "daily_log_task",
      sourceDailyLogId: dailyLogId,
      ...(target.textbook ? { textbook: target.textbook } : {}),
      ...(target.school ? { school: target.school } : {}),
      ...(target.grade ? { grade: target.grade } : {}),
    });
  }

  // 새 항목 생성 (기존에 없던 task)
  for (const target of expectedById.values()) {
    changed = true;
    next.push({
      id: target.todoId,
      text: target.text,
      completed: false,
      dueDate: target.dueDate,
      source: "daily_log_task",
      sourceDailyLogId: dailyLogId,
      ...(target.textbook ? { textbook: target.textbook } : {}),
      ...(target.school ? { school: target.school } : {}),
      ...(target.grade ? { grade: target.grade } : {}),
    });
  }

  if (changed) {
    const { error: writeError } = await supabase
      .from("class_groups")
      .update({ preparation_items: next })
      .eq("id", groupId)
      .eq("user_id", userId);
    if (writeError) {
      console.error("syncDailyLogTaskTodos write error", writeError);
    }
  }
}

// ── 날짜별 숙제 projection (오늘 할 일 페이지 전용) ─────────────────
// 숙제를 Todo row로 복제하지 않고 due_date로 읽어오기만 하는 read model이다.
// Dashboard의 Todo 카드는 이 함수를 쓰지 않는다 (그쪽 source는 preparation_items 그대로).
export type DueHomeworkItem = {
  id: string;
  dailyLogId: string;
  groupId: string | null;
  dueDate: string;
  content: string;
  textbook: string | null;
  school: string | null;
  assignedStudentId: string | null;
  assignedStudentName: string | null;
  completed: boolean;
  completedAt: string | null;
  sortOrder: number;
};

// 달력 기간 + 선택 날짜 + 요청 시 오늘 이월/오늘 완료 후보를 한 번에 받는다.
// 학생 이름/그룹은 relation embed라 숙제가 N개여도 추가 쿼리가 없다.
export async function getDueHomeworkForCurrentUser(window: {
  rangeStart: string;
  rangeEnd: string;
  extraDates?: string[];
  carryForwardToday?: string;
}): Promise<DueHomeworkItem[]> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [];
  }

  const extras = [...new Set(window.extraDates ?? [])].filter((date) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date),
  );
  const orFilter = [
    `and(due_date.gte.${window.rangeStart},due_date.lte.${window.rangeEnd})`,
    ...extras.map((date) => `due_date.eq.${date}`),
    ...(window.carryForwardToday ? [homeworkTodayFilter(window.carryForwardToday)] : []),
  ].join(",");

  const { data, error } = await supabase
    .from("daily_log_homework_assignments")
    .select(
      "id, daily_log_id, content, due_date, textbook, school, assigned_student_id, completed, completed_at, sort_order, assigned_student:students(id, name), daily_logs(id, group_id)",
    )
    .eq("user_id", user.id)
    .or(orFilter)
    .not("due_date", "is", null)
    .order("due_date", { ascending: true })
    .order("sort_order", { ascending: true });

  if (error) {
    // migration 미적용/조회 실패는 조용히 빈 목록 — 오늘 할 일 화면 자체는 계속 뜬다
    if (!HW_MISSING_TABLE_CODES.has(error.code ?? "")) {
      console.error("getDueHomeworkForCurrentUser error", { code: error.code, message: error.message });
    }
    return [];
  }

  return (data ?? []).map((row) => {
    const typed = row as {
      id: string;
      daily_log_id: string;
      content: string;
      due_date: string;
      textbook: string | null;
      school: string | null;
      assigned_student_id: string | null;
      completed: boolean | null;
      completed_at: string | null;
      sort_order: number;
      assigned_student?: { id: string; name: string } | { id: string; name: string }[] | null;
      daily_logs?: { id: string; group_id: string } | { id: string; group_id: string }[] | null;
    };
    const student = Array.isArray(typed.assigned_student) ? typed.assigned_student[0] : typed.assigned_student;
    const log = Array.isArray(typed.daily_logs) ? typed.daily_logs[0] : typed.daily_logs;
    return {
      id: typed.id,
      dailyLogId: typed.daily_log_id,
      groupId: log?.group_id ?? null,
      dueDate: typed.due_date,
      content: typed.content,
      textbook: typed.textbook,
      school: typed.school,
      assignedStudentId: typed.assigned_student_id,
      assignedStudentName: student?.name ?? null,
      completed: typed.completed ?? false,
      completedAt: typed.completed_at,
      sortOrder: typed.sort_order,
    };
  });
}

// 숙제 한 건의 완료 상태만 뒤집는다 (오늘 할 일 화면의 체크박스).
// Todo(class_groups.preparation_items)와는 저장 위치부터 다른 별개 경로 —
// 여기서 Todo row를 만들거나 건드리는 일은 없다.
// update 범위는 정확히 이 id 하나이고, user_id 조건으로 남의 숙제는 절대 못 바꾼다
// (RLS도 같은 조건이지만 client가 보낸 id를 그대로 믿지 않는다는 뜻으로 한 번 더 건다).
export async function toggleHomeworkCompletion(homeworkId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return { error: "로그인이 필요합니다." };
  }

  const { data: current, error: readError } = await supabase
    .from("daily_log_homework_assignments")
    .select("id, completed, daily_log_id")
    .eq("id", homeworkId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (readError || !current) {
    return { error: "숙제를 찾지 못했어요. 새로고침 후 다시 시도해주세요." };
  }

  // 현재 저장값을 읽고 뒤집는다 — 클라이언트가 보낸 상태를 그대로 쓰지 않아서
  // 빠르게 두 번 눌러도 마지막 요청이 DB 기준으로 계산된다.
  const nextCompleted = !current.completed;
  const { error: writeError } = await supabase
    .from("daily_log_homework_assignments")
    .update({
      completed: nextCompleted,
      completed_at: nextCompleted ? new Date().toISOString() : null,
    })
    .eq("id", homeworkId)
    .eq("user_id", user.id);

  if (writeError) {
    console.error("toggleHomeworkCompletion error", writeError);
    return { error: "숙제 완료 상태를 저장하지 못했어요. 다시 시도해주세요." };
  }

  return { completed: nextCompleted, dailyLogId: current.daily_log_id as string };
}

// ── 오늘 숙제(구조화) ─────────────────────────────────────────────
// migration 미적용(테이블 없음) 코드: 42P01 undefined table / PGRST205 schema cache 없음
const HW_MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);
const HW_MIGRATION_MESSAGE =
  "오늘 숙제 기능의 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20260909000003_create_daily_log_homework_assignments.sql을 실행한 뒤 다시 시도해주세요.";

// 구조화 숙제 sync — id 기반 idempotent 교체 (문자열 비교 없음):
// 기존 row 조회 → 제출된 id는 update(upsert), 새 항목은 새 uuid insert, 빠진 id는 delete.
// autosave(draft payload)에서는 절대 호출되지 않는다 — saveDailyLog(수동 임시저장/완료)에서만.
async function syncHomeworkAssignments(
  supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>,
  userId: string,
  dailyLogId: string,
  items: {
    id?: string | null;
    content: string;
    dueDate: string;
    textbook?: string | null;
    school?: string | null;
    // 학교 context의 학년 scope ("" / null = legacy 학교 전체)
    grade?: string | null;
    // 이미 소유 검증을 통과한 값만 들어온다 (null = 공통)
    assignedStudentId?: string | null;
  }[],
) {
  // grade 컬럼(20261110 migration) 존재 확인 — 없으면 학년 없이 저장해 기존 숙제 저장이
  // 깨지지 않게 한다. 학년이 실제로 지정된 숙제가 있는데 컬럼이 없으면 조용히 버리지 않고
  // migration 안내로 실패시킨다 (학년 정보를 잃은 채 학교 전체로 저장되지 않게).
  const { error: gradeProbeError } = await supabase
    .from("daily_log_homework_assignments")
    .select("grade")
    .limit(1);
  const hasGradeColumn = !gradeProbeError;
  if (!hasGradeColumn && items.some((item) => item.school?.trim() && item.grade)) {
    throw new Error(
      "학년별 시험 대비 숙제를 저장하려면 데이터베이스 변경(migration)이 필요해요. Supabase SQL Editor에서 20261110000001_add_exam_grade_scope.sql을 실행한 뒤 다시 저장해주세요.",
    );
  }
  // 완료 상태까지 함께 읽어 그대로 다시 써 넣는다 — 일지를 다시 저장한다고
  // 이미 체크해 둔 숙제가 미완료로 돌아가면 안 된다 (폼은 완료 여부를 다루지 않는다).
  const { data: existingRows, error: readError } = await supabase
    .from("daily_log_homework_assignments")
    .select("id, completed, completed_at")
    .eq("user_id", userId)
    .eq("daily_log_id", dailyLogId);

  if (readError) {
    if (HW_MISSING_TABLE_CODES.has(readError.code ?? "")) {
      // migration 미적용: 숙제가 없으면 조용히 통과, 있으면 안내와 함께 실패
      if (items.length === 0) {
        return;
      }
      throw new Error(HW_MIGRATION_MESSAGE);
    }
    console.error("syncHomeworkAssignments read error", readError);
    throw new Error("오늘 숙제를 저장하지 못했어요. 다시 시도해주세요.");
  }

  const existingIds = new Set((existingRows ?? []).map((row) => row.id as string));
  const completionById = new Map(
    (existingRows ?? []).map((row) => [
      row.id as string,
      { completed: (row.completed as boolean | null) ?? false, completedAt: (row.completed_at as string | null) ?? null },
    ]),
  );

  // 새 항목 id는 폼이 추가 시점에 발급한다 (저장 후에도 같은 id 유지 — idempotent).
  // 단, 같은 사용자의 "다른 일지" row id를 보내 upsert로 가로채는 것만 막는다:
  // 이 일지의 기존 id도 아니고 내 다른 row로 존재하는 id면 새 id로 재발급.
  const unknownIds = items
    .map((item) => item.id)
    .filter((id): id is string => Boolean(id) && !existingIds.has(id!));
  const foreignIds = new Set<string>();

  if (unknownIds.length > 0) {
    const { data: otherRows } = await supabase
      .from("daily_log_homework_assignments")
      .select("id")
      .eq("user_id", userId)
      .in("id", unknownIds);
    for (const row of otherRows ?? []) {
      foreignIds.add(row.id as string);
    }
  }

  const rows = items.map((item, index) => {
    const id = item.id && !foreignIds.has(item.id) ? item.id : globalThis.crypto.randomUUID();
    // 기존 항목이면 저장돼 있던 완료 상태를 그대로 유지 (새 항목은 미완료로 시작)
    const completion = completionById.get(id) ?? { completed: false, completedAt: null };
    return {
      id,
      user_id: userId,
      daily_log_id: dailyLogId,
      content: item.content.trim(),
      due_date: item.dueDate,
      textbook: item.textbook?.trim() || null,
      school: item.school?.trim() || null,
      ...(hasGradeColumn ? { grade: item.school?.trim() ? item.grade || null : null } : {}),
      assigned_student_id: item.assignedStudentId ?? null,
      completed: completion.completed,
      completed_at: completion.completedAt,
      sort_order: index,
    };
  });

  if (rows.length > 0) {
    const { error: upsertError } = await supabase
      .from("daily_log_homework_assignments")
      .upsert(rows, { onConflict: "id" });

    if (upsertError) {
      console.error("syncHomeworkAssignments upsert error", upsertError);
      throw new Error(
        HW_MISSING_TABLE_CODES.has(upsertError.code ?? "")
          ? HW_MIGRATION_MESSAGE
          : "오늘 숙제를 저장하지 못했어요. 다시 시도해주세요.",
      );
    }
  }

  const keptIds = new Set(rows.map((row) => row.id));
  const toDelete = [...existingIds].filter((id) => !keptIds.has(id));

  if (toDelete.length > 0) {
    const { error: deleteError } = await supabase
      .from("daily_log_homework_assignments")
      .delete()
      .eq("user_id", userId)
      .in("id", toDelete);

    if (deleteError) {
      console.error("syncHomeworkAssignments delete error", deleteError);
      throw new Error("오늘 숙제를 저장하지 못했어요. 다시 시도해주세요.");
    }
  }
}

export type WritingDraftItem = {
  kind: "log" | "autosave"; // log=수동 임시저장된 일지 row, autosave=아직 일지가 없는 자동 임시저장
  href: string;
  // [임시저장 삭제]용 id — kind=log면 daily_logs.id, kind=autosave면 daily_log_drafts.id.
  // 삭제는 항상 이 id 단건 기준 (group/date 조건의 broad delete 금지 — 중복 draft 개별 정리).
  deleteId: string;
  classDate: string;
  groupName: string;
  groupIcon: string | null;
  updatedAt: string;
};

// "작성 중인 일지" 목록 — 어느 달/필터를 보고 있든 항상 보이게 (draft를 못 찾아 헤매는 문제 해결).
// ① status='draft' 일지 row(수동 임시저장) ② 아직 일지 row가 없는 자동 임시저장(create draft).
// 같은 identity에 둘 다 있으면 둘 다 보여준다 — 내용이 서로 다를 수 있으므로 자동 merge/삭제 없이
// 사용자가 각각 열어 확인하는 것이 복구 UX다. 조회 실패 시 [] (페이지는 항상 뜬다).
export async function getWritingDrafts() {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [] as WritingDraftItem[];
  }

  const [logsRes, draftsRes] = await Promise.all([
    supabase
      .from("daily_logs")
      .select("id, class_date, updated_at, class_groups(name, icon)")
      .eq("user_id", user.id)
      .eq("status", "draft")
      .order("updated_at", { ascending: false })
      .limit(10),
    supabase
      .from("daily_log_drafts")
      .select("id, group_id, class_date, updated_at, class_groups(name, icon)")
      .eq("user_id", user.id)
      .is("daily_log_id", null)
      .order("updated_at", { ascending: false })
      .limit(10),
  ]);

  if (logsRes.error) {
    console.error("getWritingDrafts logs error", { code: logsRes.error.code, message: logsRes.error.message });
  }
  if (draftsRes.error) {
    console.error("getWritingDrafts drafts error", { code: draftsRes.error.code, message: draftsRes.error.message });
  }

  const items: WritingDraftItem[] = [];

  for (const row of (logsRes.data ?? []) as unknown as {
    id: string;
    class_date: string;
    updated_at: string;
    class_groups: { name?: string; icon?: string | null } | { name?: string; icon?: string | null }[] | null;
  }[]) {
    const group = pickOne<{ name?: string; icon?: string | null }>(row.class_groups);
    items.push({
      kind: "log",
      href: `/daily-logs/${row.id}/edit`,
      deleteId: row.id,
      classDate: row.class_date,
      groupName: group?.name ?? "수업 그룹",
      groupIcon: group?.icon ?? null,
      updatedAt: row.updated_at,
    });
  }

  for (const row of (draftsRes.data ?? []) as unknown as {
    id: string;
    group_id: string;
    class_date: string;
    updated_at: string;
    class_groups: { name?: string; icon?: string | null } | { name?: string; icon?: string | null }[] | null;
  }[]) {
    const group = pickOne<{ name?: string; icon?: string | null }>(row.class_groups);
    items.push({
      kind: "autosave",
      // create 화면이 같은 identity의 autosave를 즉시 전체 복원한다
      href: `/daily-logs/new?groupId=${row.group_id}&date=${row.class_date}`,
      deleteId: row.id,
      classDate: row.class_date,
      groupName: group?.name ?? "수업 그룹",
      groupIcon: group?.icon ?? null,
      updatedAt: row.updated_at,
    });
  }

  return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10);
}

// 진입점 통합용: canonical identity(user+group+class_date)의 일지 row 조회 — draft/completed 불문.
// DB unique(user,group,class_date)가 identity당 1개를 보장하므로 maybeSingle. 조회만, write 없음.
export async function getDailyLogByIdentity(groupId: string, classDate: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .select("id, status")
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .eq("class_date", classDate)
    .maybeSingle();

  if (error) {
    console.error("getDailyLogByIdentity error", { code: error.code, message: error.message });
    return null;
  }

  return (data ?? null) as { id: string; status: DailyLogStatus } | null;
}

// 같은 Teacher + 같은 날짜 + 같은 그룹의 수업일지는 최대 1개.
// typed error로 구분해 UI가 전용 경고 dialog를 띄울 수 있게 한다.
// 기준은 항상 "선택한 수업 날짜" — 오늘이 아닐 수 있으므로 문구에 날짜를 명시한다.
export class DuplicateDailyLogError extends Error {
  // 기존 일지 id — UI가 "삭제 후 재작성"이 아니라 "기존 일지 이어쓰기"로 안내할 수 있게
  existingLogId: string | null;

  constructor(classDate?: string, existingLogId?: string | null) {
    const dateLabel = classDate ? `${formatKoreanDateFull(classDate)}에` : "선택한 날짜에";
    super(
      `${dateLabel} 이미 등록된 수업 일지가 있어요.\n같은 반의 수업 일지는 하루에 한 번만 등록할 수 있어요.\n기존 일지를 이어서 작성해주세요.`,
    );
    this.name = "DuplicateDailyLogError";
    this.existingLogId = existingLogId ?? null;
  }
}

// Postgres unique violation (DB-level race 방지용 unique index가 있을 때)
const UNIQUE_VIOLATION = "23505";

// 코드가 기대하는 컬럼이 DB에 없음 = 대기 중인 migration 미적용 (42703: undefined column,
// PGRST204: PostgREST schema cache에 컬럼 없음). "다시 시도"로 해결되지 않으므로
// 원인을 그대로 알려준다 — 오류를 숨기지 않는 명시적 안내.
const SCHEMA_MISMATCH_CODES = new Set(["42703", "PGRST204"]);

function schemaMismatchMessage(error: { code?: string } | null | undefined) {
  return error?.code && SCHEMA_MISMATCH_CODES.has(error.code)
    ? "데이터베이스에 최신 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 대기 중인 migration을 실행한 뒤 다시 저장해주세요."
    : null;
}

// Saves the daily log header, all per-student records, and keeps makeup
// lessons consistent with the attendance data. Upserts are idempotent, so
// retrying after a partial failure never duplicates rows.
// "지난 수업에서 가져오기" source — 같은 그룹의 beforeDate(현재 폼 lesson_date) "미만" 중
// class_date가 가장 최근인 Finalized 일지 1개 (Draft 제외, created_at이 아니라 class_date 기준,
// 다른 그룹 절대 금지 — group_id eq). 숙제는 relation embed로 같은 쿼리에 — 항목별 쿼리 0.
// 조회 실패/없음은 null — 폼은 "가져올 이전 수업일지가 없어요"로 계속 정상 동작한다.
// [지난 수업에서 가져오기] source resolver — 현재 폼의 (group, lesson_date=D) 기준 "날짜 대상" 후보.
// 직전 Finalized 1건이 아니라, 같은 그룹의 과거(lesson_date < D) Finalized 일지들 중 각 항목의
// 저장된/canonical 날짜가 D와 정확히 일치하는 것만 DB에서 exact filter로 모은다 (created_at 추측 없음).
//   계획   daily_logs.next_plan_date = D                                  (1쿼리)
//   숙제   daily_log_homework_assignments.due_date = D (+ daily_logs!inner 그룹/완료/과거 filter) (1쿼리)
//   할 일  tasks jsonb @> [{dueDate: D}]  ∪  (class_date = D-1 → 기본값 수업일+1 = D, task_due_date = D)  (2쿼리)
//   fallback  직전 Finalized 1건 — 날짜 미지정 legacy 계획에만 사용 (dated 후보가 없을 때)   (1쿼리)
// 과거 일지마다 child 쿼리를 돌리지 않는다(N+1 없음). 조회만 — 어떤 row도 만들거나 바꾸지 않는다.
// Dashboard 브리핑의 previous-lesson resolver(briefing.ts)와는 별개다 — 그쪽은 변경하지 않는다.
const IMPORT_PLAN_SELECT = "id, class_date, next_plan_date, next_lesson_plan, school_plans, textbook_plans";
const IMPORT_TASK_SELECT = "id, class_date, tasks, task_content, task_due_date, task_textbook";

export async function getLessonImportCandidates(
  groupId: string,
  lessonDate: string,
): Promise<LessonImportCandidates> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user || !lessonDate) {
    return emptyLessonImportCandidates(lessonDate);
  }

  // 공통 조건: 같은 강사(+RLS로 현재 workspace) · 같은 그룹 · Finalized · 현재 수업일 "미만"
  const [planResult, homeworkResult, taskExplicitResult, taskDefaultResult, previousResult] = await Promise.all([
    supabase
      .from("daily_logs")
      .select(IMPORT_PLAN_SELECT)
      .eq("user_id", user.id)
      .eq("group_id", groupId)
      .eq("status", "completed")
      .lt("class_date", lessonDate)
      .eq("next_plan_date", lessonDate)
      .order("class_date", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("daily_log_homework_assignments")
      // "*": 학교 context 학년(grade)까지 — migration 미적용이어도 조회 유지
      .select(
        "*, daily_log:daily_logs!inner(id, class_date, group_id, status), assigned_student:students(id, name)",
      )
      .eq("user_id", user.id)
      .eq("due_date", lessonDate)
      .eq("daily_log.group_id", groupId)
      .eq("daily_log.status", "completed")
      .lt("daily_log.class_date", lessonDate),
    supabase
      .from("daily_logs")
      .select(IMPORT_TASK_SELECT)
      .eq("user_id", user.id)
      .eq("group_id", groupId)
      .eq("status", "completed")
      .lt("class_date", lessonDate)
      // jsonb 배열 containment(@>) — 문자열로 넘겨야 `cs.[{"dueDate":"…"}]`로 직렬화된다
      // (배열을 넘기면 supabase-js가 Postgres array literal로 바꿔 jsonb에 맞지 않는다)
      .contains("tasks", JSON.stringify([{ dueDate: lessonDate }])),
    supabase
      .from("daily_logs")
      .select(IMPORT_TASK_SELECT)
      .eq("user_id", user.id)
      .eq("group_id", groupId)
      .eq("status", "completed")
      .lt("class_date", lessonDate)
      .or(`class_date.eq.${addDaysStr(lessonDate, -1)},task_due_date.eq.${lessonDate}`),
    supabase
      .from("daily_logs")
      .select(IMPORT_PLAN_SELECT)
      .eq("user_id", user.id)
      .eq("group_id", groupId)
      .eq("status", "completed")
      .lt("class_date", lessonDate)
      .order("class_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  for (const [label, result] of [
    ["plan", planResult],
    ["homework", homeworkResult],
    ["task", taskExplicitResult],
    ["task-default", taskDefaultResult],
    ["previous", previousResult],
  ] as const) {
    if (result.error) {
      console.error(`getLessonImportCandidates ${label} error`, { code: result.error.code, message: result.error.message });
    }
  }

  const planRows = (planResult.data ?? []) as PlanSourceRow[];
  const plans = datedPlanCandidates(planRows, lessonDate);
  const homeworkRows = (homeworkResult.data ?? []).map((row) => ({
    ...row,
    daily_log: (Array.isArray(row.daily_log) ? row.daily_log[0] : row.daily_log) ?? null,
  })) as HomeworkSourceRow[];
  const taskRows = [
    ...((taskExplicitResult.data ?? []) as TaskSourceRow[]),
    ...((taskDefaultResult.data ?? []) as TaskSourceRow[]),
  ];

  return {
    lessonDate,
    plans,
    homework: homeworkCandidatesFromRows(homeworkRows, groupId, lessonDate),
    tasks: taskCandidatesFromRows(taskRows, lessonDate),
    legacy: legacyPlanFallback((previousResult.data as PlanSourceRow | null) ?? null, plans.length > 0, lessonDate),
  };
}

export async function saveDailyLog(input: DailyLogFormInput) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  // is_exam_period: 결석 보충 스냅샷 fallback의 scope 판정용 (mixed 모드)
  const { data: group } = await supabase
    .from("class_groups")
    .select("id, is_exam_period")
    .eq("id", input.groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!group) {
    throw new Error("수업 그룹을 찾을 수 없어요.");
  }
  const groupRow = group as { id: string; is_exam_period: boolean };
  // 시험 대상 scope(학교+학년) — exam_targets 우선, legacy는 학교 전체 (migration 미적용 내성)
  const examTargets = groupRow.is_exam_period ? await getGroupExamTargets(input.groupId) : null;

  // 중복 방지: 같은 user + 그룹 + 날짜의 일지는 draft/completed 무관 1개만.
  // 수정 저장은 자기 자신(dailyLogId)을 제외하고 검사한다 (날짜 변경 케이스 포함).
  let duplicateQuery = supabase
    .from("daily_logs")
    .select("id")
    .eq("user_id", user.id)
    .eq("group_id", input.groupId)
    .eq("class_date", input.classDate)
    .limit(1);

  if (input.dailyLogId) {
    duplicateQuery = duplicateQuery.neq("id", input.dailyLogId);
  }

  const { data: duplicateRows, error: duplicateError } = await duplicateQuery;

  if (duplicateError) {
    console.error("saveDailyLog duplicate check error", duplicateError);
    throw new Error("수업 기록을 저장하지 못했어요. 다시 시도해주세요.");
  }

  if ((duplicateRows ?? []).length > 0) {
    // 기존 row id를 실어 UI가 이어쓰기 링크를 제공한다 (사용자를 막지 않는 복구 UX)
    throw new DuplicateDailyLogError(input.classDate, (duplicateRows![0] as { id: string }).id);
  }

  const studentIds = input.students.map((entry) => entry.studentId);
  // 숙제 대상으로 지정된 학생도 같은 조회에 포함한다 — 숙제가 N개여도 쿼리는 이 1개뿐.
  // 이름까지 같이 받아 mirror 텍스트(지난 숙제)에 쓴다 (학생별 추가 조회 없음).
  const homeworkStudentIds = (input.homeworkAssignments ?? [])
    .map((item) => item.assignedStudentId?.trim() || null)
    .filter((id): id is string => Boolean(id));
  const lookupStudentIds = [...new Set([...studentIds, ...homeworkStudentIds])];
  const { data: ownedStudents, error: ownedError } = await supabase
    .from("students")
    .select("id, name, school, grade")
    .eq("user_id", user.id)
    .in("id", lookupStudentIds);

  const ownedStudentRows = (ownedStudents ?? []) as {
    id: string;
    name: string;
    school: string | null;
    grade: string | null;
  }[];
  const ownedStudentIds = new Set(ownedStudentRows.map((row) => row.id));
  if (ownedError || !studentIds.every((id) => ownedStudentIds.has(id))) {
    throw new Error("학생 정보를 확인하지 못했어요. 다시 시도해주세요.");
  }
  const studentNameById = new Map(ownedStudentRows.map((row) => [row.id, row.name]));
  const studentScopeById = new Map(
    ownedStudentRows.map((row) => [row.id, { school: row.school, grade: row.grade }]),
  );

  // 결석 보충 스냅샷의 공통 진도 fallback — mixed 모드에서는 학생 몫의 진도만 서버에서 다시
  // 계산한다 (시험 학생 → 자기 학교·학년 진도, 일반 학생 → 일반 교재 mirror. client 값을 그대로
  // 믿지 않고 학교/학년은 DB의 students.school/grade 기준). regular/legacy_exam은 기존 전체 mirror 정책.
  // 기타 메모는 mirror 합성이 결정적이므로 default_progress에서 prefix를 떼어 복원한다.
  const progressMode = resolveProgressMode(groupRow.is_exam_period, examTargets);
  // 학교 context 섹션 정규화 — 빈 grade("")는 legacy 학교 전체로 키를 생략해 저장한다
  const normalizeSchoolSections = (
    sections: { name: string; grade?: string | null; text: string }[] | undefined,
  ) =>
    (sections ?? []).map((section) => ({
      name: section.name,
      ...(section.grade ? { grade: section.grade } : {}),
      text: section.text,
    }));
  const schoolProgressSections = normalizeSchoolSections(input.schoolProgress);
  const schoolPlanSections = normalizeSchoolSections(input.schoolPlans);
  const savedProgressMirror = [
    buildTextbookSectionsText(input.textbookProgress ?? []),
    buildTextbookSectionsText(schoolProgressSections),
  ]
    .filter(Boolean)
    .join("\n\n");
  const progressExtraMemo = stripDerivedPrefix(
    input.defaultProgress?.trim() ?? "",
    savedProgressMirror,
  );
  const missedProgressFallback = (studentId: string) =>
    progressMode === "mixed"
      ? scopedMissedProgressCandidate({
          student: studentScopeById.get(studentId) ?? { school: null, grade: null },
          targets: examTargets ?? [],
          schoolSections: schoolProgressSections,
          textbookSections: input.textbookProgress ?? [],
          extraMemo: progressExtraMemo,
        })
      : input.defaultProgress?.trim() ?? "";

  // 오늘 시험 목록 (추가한 순서, stable id) + 학생별 결과 {시험 id: 결과}. 결석 학생은 시험 결과를 남기지 않는다.
  const assessments = assessmentsForSave(input.assessments);
  const scoresOf = (entry: (typeof input.students)[number]) =>
    entry.attendance === "absent" ? {} : scoresForSave(entry.assessmentScores, assessments);
  // 기존 단어시험 컬럼은 첫 단어시험을 미러링 (브리핑/학생 상세 등 기존 소비처 호환 — 목록이 정본)
  const vocabMirror = firstVocabularyAssessment(assessments);
  const vocabScoreOf = (entry: (typeof input.students)[number]) => {
    const score = vocabMirror ? scoresOf(entry)[vocabMirror.id] : undefined;
    return score && "correct" in score ? score : null;
  };
  const vocabTotal = vocabMirror?.total ?? null;
  const onlyMirrorable =
    assessments.length === 0 || (assessments.length === 1 && assessments[0].category === "vocabulary");
  // assessment 컬럼(20261010 migration) 확인 — 없으면 단어시험 1개까지는 기존 컬럼만으로 저장하고,
  // 그 외(문법/독해/여러 시험)는 기존 schemaMismatchMessage 경로로 migration 안내.
  const { error: assessmentProbeError } = await supabase.from("daily_logs").select("assessment_totals").limit(1);
  const sendAssessments = !assessmentProbeError || !onlyMirrorable;

  // 오늘 숙제(구조화): legacy free-text가 비어 있으면 homework 필드에 파생 mirror 텍스트를
  // 기록한다 — 지난 숙제 카드/브리핑/그룹 요약 등 기존 소비처가 코드 변경 없이 계속 동작.
  // homework_due_date는 legacy 입력이 있을 때만 유지 → mirror는 Todo 연동을 발동시키지 않는다.
  // 숙제 대상: 이 강사 소유 학생일 때만 연결하고, 아니면 공통(null)으로 떨어뜨린다.
  // client가 보낸 id를 그대로 믿지 않는다 — 남의 학생 id가 들어와도 절대 연결되지 않는다.
  // (그룹에서 빠진 학생이라도 소유 학생이면 링크를 유지한다 — 과거 일지 수정 시 대상 보존)
  const homeworkAssignments = (input.homeworkAssignments ?? []).map((item) => {
    const requested = item.assignedStudentId?.trim() || null;
    const assignedStudentId = requested && ownedStudentIds.has(requested) ? requested : null;
    return {
      ...item,
      assignedStudentId,
      assignedStudentName: assignedStudentId ? studentNameById.get(assignedStudentId) ?? null : null,
    };
  });
  const legacyHomework = input.homework?.trim() || "";

  // 해야 할 일 다중 항목 정규화 — 내용 없는 항목(교재/날짜만)은 저장/Todo 대상이 아니다
  const taskItems = meaningfulDailyLogTasks(input.tasks ?? []).map((task) => {
    const school = task.school?.trim() || null;
    const grade = school ? task.grade || null : null;
    return {
      id: task.id,
      textbook: task.textbook?.trim() || null,
      school,
      // 학교 context의 학년 scope — 없으면 키 생략 (legacy 항목과 같은 shape)
      ...(grade ? { grade } : {}),
      content: task.content.trim(),
      dueDate: task.dueDate || null,
    };
  });
  const homeworkText =
    legacyHomework || (homeworkAssignments.length > 0 ? buildHomeworkMirror(homeworkAssignments) : "");
  const homeworkDueDate = legacyHomework ? input.homeworkDueDate || null : null;

  // lesson_content(legacy 수업 내용)는 payload에서 제외 — 기존 값을 덮어쓰지 않고 보존하며,
  // 신규 저장의 canonical field는 default_progress(공통 진도) 하나다.
  const headerPayload = {
    user_id: user.id,
    group_id: input.groupId,
    class_date: input.classDate,
    title: input.title?.trim() || null,
    default_progress: input.defaultProgress?.trim() || null,
    memo: input.memo?.trim() || null,
    homework: homeworkText || null,
    homework_due_date: homeworkDueDate,
    next_lesson_plan: input.nextLessonPlan?.trim() || null,
    next_plan_date: input.nextPlanDate || null,
    // 해야 할 일 — 일지 row가 폼 복원의 source (Todo는 완료 시에만 sync).
    // 다중 항목(tasks jsonb)이 canonical이고, legacy task_* 컬럼에는 첫 항목을 미러한다
    // (tasks 미전송 legacy 경로에서는 기존 단일 필드 동작 그대로).
    tasks: taskItems.length > 0 ? taskItems : null,
    task_content: input.tasks
      ? taskItems[0]?.content ?? null
      : input.taskContent?.trim() || null,
    task_due_date: input.tasks
      ? taskItems[0]
        ? resolveDailyLogTaskDueDate(taskItems[0].dueDate, input.classDate)
        : null
      : input.taskContent?.trim()
        ? input.taskDate || null
        : null,
    task_textbook: input.tasks
      ? taskItems[0]?.textbook ?? null
      : input.taskContent?.trim()
        ? input.taskTextbook?.trim() || null
        : null,
    // 교재별 진도/계획 스냅샷 — default_progress/next_lesson_plan에는 폼이 합성한
    // "교재명 - 내용" mirror(+기타 메모)가 담겨 legacy 소비처와 호환된다
    textbook_progress: (input.textbookProgress ?? []).length > 0 ? input.textbookProgress : null,
    textbook_plans: (input.textbookPlans ?? []).length > 0 ? input.textbookPlans : null,
    school_progress: schoolProgressSections.length > 0 ? schoolProgressSections : null,
    school_plans: schoolPlanSections.length > 0 ? schoolPlanSections : null,
    vocab_total: vocabTotal,
    ...(sendAssessments ? { assessment_totals: assessments.length > 0 ? assessmentTotalsForSave(assessments) : null } : {}),
    reflection_good: input.reflectionGood?.trim() || null,
    reflection_hard: input.reflectionHard?.trim() || null,
    reflection_next: input.reflectionNext?.trim() || null,
    status: input.status,
  };

  let dailyLogId = input.dailyLogId ?? null;

  if (dailyLogId) {
    const { data: existing } = await supabase
      .from("daily_logs")
      .select("id")
      .eq("id", dailyLogId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!existing) {
      throw new Error("수업 일지를 찾을 수 없어요.");
    }

    const { error: updateError } = await supabase
      .from("daily_logs")
      .update(headerPayload)
      .eq("id", dailyLogId)
      .eq("user_id", user.id);

    if (updateError) {
      if (updateError.code === UNIQUE_VIOLATION) {
        throw new DuplicateDailyLogError(input.classDate);
      }
      console.error("saveDailyLog update error", updateError);
      throw new Error(
        schemaMismatchMessage(updateError) ?? "수업 기록을 저장하지 못했어요. 다시 시도해주세요.",
      );
    }
  } else {
    const { data: created, error: insertError } = await supabase
      .from("daily_logs")
      .insert(headerPayload)
      .select("id")
      .single();

    if (insertError || !created) {
      // pre-check를 동시에 통과한 race는 DB unique index가 막는다 → 같은 사용자 문구로
      if (insertError?.code === UNIQUE_VIOLATION) {
        throw new DuplicateDailyLogError(input.classDate);
      }
      console.error("saveDailyLog insert error", insertError);
      throw new Error(
        schemaMismatchMessage(insertError) ?? "수업 기록을 저장하지 못했어요. 다시 시도해주세요.",
      );
    }

    dailyLogId = created.id;
  }

  // linked 준비 항목(To Do) 동기화 (일지당 source별 1개 upsert — 중복/재시도 안전).
  // 다음 수업 계획은 이제 "계획 데이터" — legacy nlp Todo가 이미 있는 일지만 계속 갱신/제거하고
  // 새로 만들지 않는다 (Todo 생성은 아래 "해야 할 일"이 담당).
  await syncLinkedPreparation(
    supabase,
    user.id,
    input.groupId,
    dailyLogId!,
    "daily_log_next_plan",
    input.nextLessonPlan?.trim() ?? "",
    input.nextPlanDate || null,
    false,
  );
  await syncLinkedPreparation(
    supabase,
    user.id,
    input.groupId,
    dailyLogId!,
    "daily_log_homework",
    homeworkText,
    homeworkDueDate,
  );

  // 해야 할 일 → 공용 Todo. [수업 기록 완료]에서만 생성/갱신한다 —
  // 임시저장(draft)은 Todo side effect 없이 일지 데이터만 저장 (autosave는 애초에 이 경로를 안 탐).
  // 삭제된 항목은 dismissed tombstone이라 내용/날짜가 그대로면 단순 재저장으로 부활하지 않는다.
  if (input.status === "completed") {
    if (input.tasks) {
      // 다중 항목 경로: meaningful 항목당 Todo 1개 (stable id — Final Save에서만, idempotent)
      await syncDailyLogTaskTodos(
        supabase,
        user.id,
        input.groupId,
        dailyLogId!,
        input.classDate,
        taskItems,
      );
    } else {
      // legacy 단일 경로 (tasks 미전송 소비처 호환 — 기존 동작 그대로)
      const taskText = input.taskContent?.trim() ?? "";
      await syncLinkedPreparation(
        supabase,
        user.id,
        input.groupId,
        dailyLogId!,
        "daily_log_task",
        taskText,
        taskText ? input.taskDate || null : null,
        true,
        taskText ? input.taskTextbook?.trim() || null : null,
      );
    }
  }

  // 오늘 숙제(구조화) row sync — id 기반 idempotent (재시도/저장 버튼 중복에도 안전)
  await syncHomeworkAssignments(supabase, user.id, dailyLogId!, homeworkAssignments);

  // 학부모 전달 상태 보존: 이미 "전달 완료"한 기록을 일지 재저장이 pending으로
  // 되돌리지 않도록, 내용이 그대로면 completed 상태를 유지한다.
  const { data: existingLessonRows } = input.dailyLogId
    ? await supabase
        .from("student_lesson_logs")
        // *로 읽는다 — attendance_reason(20260924 migration) 유무와 무관하게 동작하고,
        // 컬럼이 있으면 이미 저장된 사유를 함께 받아 출석으로 바뀐 학생의 사유를 지울 수 있다
        .select("*")
        .eq("user_id", user.id)
        .eq("daily_log_id", dailyLogId)
    : { data: [] };

  const existingByStudent = new Map(
    (existingLessonRows ?? []).map((row) => [row.student_id as string, row]),
  );

  // 출결 사유 — 폼과 같은 규칙(normalizeAttendanceReason): 출석이면 null, 그 외는 trim(공백뿐이면 null).
  //
  // attendance_reason 컬럼은 20260924 migration 이후에만 존재한다. 그래서 컬럼을 "필요할 때만" 싣는다:
  //  - 이번 저장에 사유가 하나라도 있거나, 이미 저장된 사유가 있는 학생이 있으면 → 전원 payload에 포함
  //    (upsert 배열은 모든 row의 키가 같아야 하고, 출석으로 바뀐 학생의 예전 사유를 null로 지워야 한다)
  //  - 둘 다 없으면 → 컬럼을 보내지 않는다. migration 전에도 평소 저장이 그대로 되고, 사유를 실제로
  //    쓴 저장만 42703/PGRST204 → 기존 schemaMismatchMessage가 migration 안내를 보여준다.
  const attendanceReasonOf = (entry: (typeof input.students)[number]) =>
    normalizeAttendanceReason(entry.attendance, entry.attendanceReason);
  const sendAttendanceReason =
    input.students.some((entry) => attendanceReasonOf(entry) !== null) ||
    (existingLessonRows ?? []).some(
      (row) => ((row as { attendance_reason?: string | null }).attendance_reason ?? null) !== null,
    );

  const lessonPayload = input.students.map((entry) => {
    const isAbsent = entry.attendance === "absent";
    const parentNote = entry.parentNoteNeeded ? entry.parentNote?.trim() || null : null;
    const existing = existingByStudent.get(entry.studentId);
    const keepCompleted =
      parentNote !== null &&
      existing?.parent_note_status === "completed" &&
      (existing.parent_note ?? "") === parentNote;

    return {
      user_id: user.id,
      daily_log_id: dailyLogId,
      student_id: entry.studentId,
      attendance: entry.attendance,
      ...(sendAttendanceReason ? { attendance_reason: attendanceReasonOf(entry) } : {}),
      progress: entry.progress?.trim() || null,
      strengths: isAbsent ? null : entry.strengths?.trim() || null,
      improvements: isAbsent ? null : entry.improvements?.trim() || null,
      memo: entry.memo?.trim() || null,
      // 온라인 복습은 수업 출결과 독립적이며, 미평가는 NULL로 유지한다.
      online_review_completed: entry.onlineReviewCompleted ?? null,
      // 초등 quick check: 결석 학생은 그날 수업 기반 평가를 남기지 않는다.
      homework_status: isAbsent ? null : entry.homeworkStatus || null,
      vocab_correct: vocabScoreOf(entry)?.correct ?? null,
      vocab_retest: Boolean(vocabScoreOf(entry)?.retest),
      ...(sendAssessments
        ? { assessment_results: Object.keys(scoresOf(entry)).length > 0 ? scoresOf(entry) : null }
        : {}),
      focus_level: isAbsent ? null : entry.focusLevel || null,
      participation_level: isAbsent ? null : entry.participationLevel || null,
      question_level: isAbsent ? null : entry.questionLevel || null,
      kindness_level: isAbsent ? null : entry.kindnessLevel || null,
      effort_level: isAbsent ? null : entry.effortLevel || null,
      parent_note: parentNote,
      parent_note_status: parentNote === null ? null : keepCompleted ? "completed" : "pending",
      parent_note_completed_at: keepCompleted ? existing?.parent_note_completed_at ?? null : null,
    };
  });

  const { data: savedLessonLogs, error: lessonError } = await supabase
    .from("student_lesson_logs")
    .upsert(lessonPayload, { onConflict: "daily_log_id,student_id" })
    .select("id, student_id");

  if (lessonError || !savedLessonLogs) {
    console.error("saveDailyLog lesson upsert error", lessonError);
    throw new Error(schemaMismatchMessage(lessonError) ?? "학생 기록 일부를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
  }

  const lessonLogIdByStudent = new Map(savedLessonLogs.map((row) => [row.student_id, row.id]));

  const { data: existingMakeups, error: makeupReadError } = await supabase
    .from("makeup_lessons")
    .select("*")
    .eq("user_id", user.id)
    .in("student_lesson_log_id", savedLessonLogs.map((row) => row.id));

  if (makeupReadError) {
    console.error("saveDailyLog makeup read error", makeupReadError);
    throw new Error("보충수업 정보를 확인하지 못했어요. 저장 버튼을 다시 눌러주세요.");
  }

  const makeupByLessonLog = new Map(
    ((existingMakeups ?? []) as MakeupLessonRecord[]).map((row) => [row.student_lesson_log_id, row]),
  );

  for (const entry of input.students) {
    const lessonLogId = lessonLogIdByStudent.get(entry.studentId);

    if (!lessonLogId) {
      continue;
    }

    const existing = makeupByLessonLog.get(lessonLogId);
    const wantsMakeup = entry.attendance === "absent" && entry.needsMakeup;

    if (wantsMakeup) {
      // Completed makeups are history — never overwrite them from the log form.
      if (existing?.status === "completed") {
        continue;
      }

      const scheduledDate = entry.makeupScheduledDate || null;
      const makeupPayload = {
        user_id: user.id,
        student_id: entry.studentId,
        student_lesson_log_id: lessonLogId,
        original_class_date: input.classDate,
        // 직접 입력값 우선 — 비어 있으면 모드별 scope의 공통 진도 후보 (mixed: 교차 스냅샷 금지)
        missed_progress: entry.missedProgress?.trim() || missedProgressFallback(entry.studentId) || null,
        status: (scheduledDate ? "scheduled" : "required") as MakeupLessonRecord["status"],
        scheduled_date: scheduledDate,
      };

      const { error: makeupError } = existing
        ? await supabase
            .from("makeup_lessons")
            .update(makeupPayload)
            .eq("id", existing.id)
            .eq("user_id", user.id)
        : await supabase.from("makeup_lessons").insert(makeupPayload);

      if (makeupError) {
        console.error("saveDailyLog makeup upsert error", makeupError);
        throw new Error("보충수업 정보를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
      }
    } else if (existing && (existing.status === "required" || existing.status === "scheduled")) {
      // Attendance went back to present/late (or makeup no longer needed):
      // keep the record for history but mark it cancelled.
      const { error: cancelError } = await supabase
        .from("makeup_lessons")
        .update({ status: "cancelled" })
        .eq("id", existing.id)
        .eq("user_id", user.id);

      if (cancelError) {
        console.error("saveDailyLog makeup cancel error", cancelError);
        throw new Error("보충수업 정보를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
      }
    }
  }

  // 재시험 관리 sync — [수업 기록 완료]에서만 (임시저장/autosave는 운영 목록에 side effect 없음).
  // 재시험 1건 = (이 수업의 학생 기록, 시험 id). 다시 저장해도 같은 source면 같은 1건이고,
  // 미통과/통과는 그대로 둔다 (pending으로 되돌리지 않음). 진도는 보충 수업 snapshot과 같은 규칙
  // (학생 직접 입력 → 모드별 scope의 공통 진도 — mixed에서 다른 학교 진도가 섞이지 않게).
  if (input.status === "completed") {
    await syncDailyLogRetests(supabase, user.id, {
      lessonLogIds: savedLessonLogs.map((row) => row.id as string),
      classDate: input.classDate,
      groupId: input.groupId,
      sources: retestSourcesOf({
        assessments,
        students: input.students.map((entry) => ({
          studentId: entry.studentId,
          lessonLogId: lessonLogIdByStudent.get(entry.studentId),
          absent: entry.attendance === "absent",
          scores: scoresOf(entry),
          progress: entry.progress?.trim() || missedProgressFallback(entry.studentId) || null,
        })),
      }),
    });
  }

  // 칭찬 한표 동기화: 이 일지의 "코멘트 칭찬"만 폼 상태 그대로 교체한다 (멱등).
  // - 한 학생이 한 수업에서 칭찬을 여러 개 받을 수 있다 (row 단위 독립 record).
  // - 자동 생성 없음: 집중/참여/질문/배려/노력 등 관찰값은 Praise를 만들지 않는다.
  //   Praise는 Teacher가 [칭찬 한표]로 직접 남긴 comment가 있을 때만 저장된다.
  // - 예전 category chip 방식의 legacy 칭찬(comment null)은 건드리지 않고 보존한다.
  const praiseBaseTime = Date.now();
  const praiseRows = input.students.flatMap((entry) => {
    if (entry.attendance === "absent") {
      return [];
    }

    const comments = (entry.praiseComments ?? [])
      .map((comment) => comment.trim())
      .filter(Boolean);

    return comments.map((comment, index) => ({
      user_id: user.id,
      student_id: entry.studentId,
      daily_log_id: dailyLogId,
      category: "other" as const,
      comment,
      source: "manual_daily_log" as const,
      // batch insert는 created_at default가 전부 같은 값이라 Teacher가 적은 순서가
      // 뒤섞일 수 있어, ms 단위로 어긋난 timestamp를 명시해 입력 순서를 보존한다.
      created_at: new Date(praiseBaseTime + index).toISOString(),
    }));
  });

  const { error: praiseDeleteError } = await supabase
    .from("student_praises")
    .delete()
    .eq("user_id", user.id)
    .eq("daily_log_id", dailyLogId)
    .not("comment", "is", null);

  if (praiseDeleteError) {
    console.error("saveDailyLog praise delete error", praiseDeleteError);
    throw new Error("칭찬 기록을 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
  }

  if (praiseRows.length > 0) {
    const { error: praiseInsertError } = await supabase.from("student_praises").insert(praiseRows);

    if (praiseInsertError) {
      console.error("saveDailyLog praise insert error", praiseInsertError);
      throw new Error("칭찬 기록을 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
    }
  }

  // 틀린 단어 동기화: 이 일지의 오답 rows를 폼 상태 그대로 교체한다 (멱등 — 재저장에도 중복 없음).
  // Draft autosave는 daily_log_drafts payload에만 담기고, 실제 rows는 이 final 저장에서만 반영된다.
  // - 같은 일지 안에서는 정규화(소문자/공백) 기준 dedupe, 결석 학생은 기록하지 않는다.
  // - 다른 날짜 일지의 같은 단어는 별개 occurrence (반복 오답 집계용).
  const mistakeBaseTime = Date.now();
  const mistakeRows = input.students.flatMap((entry, studentIndex) => {
    if (entry.attendance === "absent") {
      return [];
    }

    return dedupeVocabWords(entry.vocabMistakes ?? []).map((word, index) => ({
      user_id: user.id,
      student_id: entry.studentId,
      daily_log_id: dailyLogId,
      word,
      // batch insert는 created_at default가 전부 같은 값이라 입력 순서 보존용 ms 오프셋
      // (단어는 시험당 최대 50개 — 학생 간 100ms 간격이면 겹치지 않는다)
      created_at: new Date(mistakeBaseTime + studentIndex * 100 + index).toISOString(),
    }));
  });

  // migration 미적용(테이블 없음)이어도 오답을 안 쓴 저장은 막지 않는다 — 지울 rows도 없기 때문.
  // 오답을 입력했다면 조용히 사라지지 않게 명확한 안내로 실패시킨다.
  const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
  const mistakeMigrationMessage =
    "틀린 단어 저장에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20260906000005_create_vocab_mistakes.sql을 실행한 뒤 다시 저장해주세요.";

  const { error: mistakeDeleteError } = await supabase
    .from("vocab_mistakes")
    .delete()
    .eq("user_id", user.id)
    .eq("daily_log_id", dailyLogId);

  if (mistakeDeleteError) {
    const missingTable = MISSING_TABLE.has(mistakeDeleteError.code ?? "");

    if (!missingTable || mistakeRows.length > 0) {
      console.error("saveDailyLog vocab mistake delete error", mistakeDeleteError);
      throw new Error(
        missingTable
          ? mistakeMigrationMessage
          : "틀린 단어를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.",
      );
    }
  } else if (mistakeRows.length > 0) {
    const { error: mistakeInsertError } = await supabase.from("vocab_mistakes").insert(mistakeRows);

    if (mistakeInsertError) {
      console.error("saveDailyLog vocab mistake insert error", mistakeInsertError);
      throw new Error(
        MISSING_TABLE.has(mistakeInsertError.code ?? "")
          ? mistakeMigrationMessage
          : "틀린 단어를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.",
      );
    }
  }

  // 참고: legacy manual 성장 체크(student_growth_checks)는 더 이상 저장/삭제하지 않는다.
  // 기존 데이터는 보존하되, 새 Achievement 판정에는 사용하지 않는다.

  return dailyLogId;
}

// 수업일지 안전 삭제. 실제 FK 정책 기준으로 처리한다:
// - student_lesson_logs.daily_log_id = ON DELETE CASCADE → 출결/평가는 DB가 함께 삭제
// - vocab_mistakes.daily_log_id = ON DELETE CASCADE → 그 시험의 오답도 자동 삭제
// - student_growth_checks.daily_log_id = ON DELETE CASCADE → legacy 체크도 자동 삭제
// - student_praises.daily_log_id = ON DELETE SET NULL → orphan 칭찬이 남지 않게 먼저 명시 삭제
// - makeup_lessons.student_lesson_log_id = ON DELETE SET NULL → 미처리(required/scheduled)
//   보충만 함께 삭제하고, 완료/취소된 보충 이력은 링크만 해제된 채 보존한다
// 학생/그룹/스케줄/교재/캘린더 일정은 건드리지 않는다.
// [임시저장 삭제] 전용: status='draft'인 일지 row만 삭제한다.
// 완료(completed)된 수업일지는 이 경로로 절대 삭제 불가 — UI에서 버튼을 숨기는 것과 별개로
// 서버에서 status를 재검증한다 (버튼을 누르는 사이 다른 탭에서 완료된 경우 포함).
// child 정리는 검증된 기존 deleteDailyLog 경로 재사용 (미처리 보충만 삭제, 완료 이력 보존).
export async function deleteDraftDailyLog(dailyLogId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { data: existing, error } = await supabase
    .from("daily_logs")
    .select("id, status")
    .eq("id", dailyLogId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("deleteDraftDailyLog read error", { code: error.code, message: error.message });
    throw new Error("임시저장을 삭제하지 못했어요. 다시 시도해주세요.");
  }
  if (!existing) {
    throw new Error("임시저장을 찾을 수 없어요.");
  }
  if (existing.status !== "draft") {
    throw new Error("이미 완료된 수업일지는 임시저장 삭제로 지울 수 없어요.");
  }

  return deleteDailyLog(dailyLogId);
}

export async function deleteDailyLog(dailyLogId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  // ownership 검증 — 다른 Teacher의 일지 id로는 삭제 불가 (RLS + 명시 확인)
  const { data: existing } = await supabase
    .from("daily_logs")
    .select("id, class_date, group_id")
    .eq("id", dailyLogId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existing) {
    throw new Error("수업일지를 찾을 수 없어요.");
  }

  // 이 일지에 종속된 lesson log id를 batch 1쿼리로 수집 (학생별 반복 쿼리 금지)
  const { data: lessonRows, error: lessonReadError } = await supabase
    .from("student_lesson_logs")
    .select("id")
    .eq("user_id", user.id)
    .eq("daily_log_id", dailyLogId);

  if (lessonReadError) {
    console.error("deleteDailyLog lesson read error", lessonReadError);
    throw new Error("수업일지를 삭제하지 못했어요. 다시 시도해주세요.");
  }

  const lessonLogIds = (lessonRows ?? []).map((row) => row.id as string);

  // 이 일지의 결석에서 생성된 "미처리" 보충만 함께 삭제 (완료/취소 이력은 보존)
  if (lessonLogIds.length > 0) {
    const { error: makeupError } = await supabase
      .from("makeup_lessons")
      .delete()
      .eq("user_id", user.id)
      .in("student_lesson_log_id", lessonLogIds)
      .in("status", ["required", "scheduled"]);

    if (makeupError) {
      console.error("deleteDailyLog makeup error", makeupError);
      throw new Error("보충 기록을 정리하지 못했어요. 다시 시도해주세요.");
    }
  }

  // 이 일지의 처리 전(대기/취소) 재시험만 함께 삭제 (미통과/통과 이력은 snapshot과 함께 보존)
  await deleteUnprocessedRetests(supabase, user.id, lessonLogIds);

  // 이 일지의 칭찬 한표 삭제 (FK가 SET NULL이라 명시적으로 지워 orphan 방지)
  const { error: praiseError } = await supabase
    .from("student_praises")
    .delete()
    .eq("user_id", user.id)
    .eq("daily_log_id", dailyLogId);

  if (praiseError) {
    console.error("deleteDailyLog praise error", praiseError);
    throw new Error("칭찬 기록을 정리하지 못했어요. 다시 시도해주세요.");
  }

  const { error: deleteError } = await supabase
    .from("daily_logs")
    .delete()
    .eq("id", dailyLogId)
    .eq("user_id", user.id);

  if (deleteError) {
    console.error("deleteDailyLog error", deleteError);
    throw new Error("수업일지를 삭제하지 못했어요. 다시 시도해주세요.");
  }

  // 이 일지에서 생성된 linked 준비 항목만 제거 (수동 항목은 보존)
  await syncLinkedPreparation(
    supabase,
    user.id,
    existing.group_id as string,
    dailyLogId,
    "daily_log_next_plan",
    "",
    null,
  );
  await syncLinkedPreparation(
    supabase,
    user.id,
    existing.group_id as string,
    dailyLogId,
    "daily_log_homework",
    "",
    null,
  );
  // 이 일지가 소유한 해야 할 일 Todo 전부 제거 (legacy 단일 + 다중 항목 — 수동 Todo는 불변)
  await syncDailyLogTaskTodos(
    supabase,
    user.id,
    existing.group_id as string,
    dailyLogId,
    existing.class_date as string,
    [],
  );

  return existing.class_date as string;
}

// 일지 수정/상세 화면에서 기존 칭찬을 복원할 때 사용 (쿼리 1번).
export type DailyLogPraiseRow = { student_id: string; category: string; comment: string | null };

export async function getPraisesForDailyLog(dailyLogId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [] as DailyLogPraiseRow[];
  }

  const { data, error } = await supabase
    .from("student_praises")
    .select("student_id, category, comment")
    .eq("user_id", user.id)
    .eq("daily_log_id", dailyLogId)
    .order("created_at", { ascending: true });

  if (error) {
    console.error("getPraisesForDailyLog error", error);
    return [] as DailyLogPraiseRow[];
  }

  return (data ?? []) as DailyLogPraiseRow[];
}

// ── 이전 수업 기록 패널 ────────────────────────────────────────────────

export type DailyLogHistorySummary = {
  id: string;
  class_date: string;
  group_id: string;
  status: DailyLogStatus;
  title: string | null;
  default_progress: string | null;
  lesson_content: string | null;
  // 구조화 진도/계획 — 이전 수업 기록 패널의 가져오기가 교재/학교 칸으로 routing하는 source
  textbook_progress: { name: string; text: string }[] | null;
  school_progress: { name: string; grade?: string | null; text: string }[] | null;
  textbook_plans: { name: string; text: string }[] | null;
  school_plans: { name: string; grade?: string | null; text: string }[] | null;
  homework: string | null;
  homework_due_date: string | null;
  next_lesson_plan: string | null;
  next_plan_date: string | null;
  memo: string | null;
  reflection_good: string | null;
  reflection_hard: string | null;
  reflection_next: string | null;
  updated_at: string;
  studentCount: number;
  // 오늘 숙제(구조화) — 패널이 교재·대상 칩으로 나눠 보여준다 (due_date·입력 순서 정렬)
  homeworkAssignments: HomeworkAssignmentWithAudience[];
};

// 같은 그룹의 이전(작성 날짜 미만) 일지를 가볍게 조회한다.
// daily_logs row의 공통 필드만 — 학생 기록/칭찬은 상세를 열 때 lazy 조회 (N+1 금지).
export async function getGroupHistoryLogs(
  groupId: string,
  beforeDate: string,
  offset = 0,
  limit = 10,
) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return { rows: [] as DailyLogHistorySummary[], hasMore: false };
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .select(
      // 숙제는 relation embed로 같은 쿼리에서 (일지 N개여도 추가 쿼리 0 — 브리핑과 같은 방식)
      "id, class_date, group_id, status, title, default_progress, lesson_content, textbook_progress, school_progress, textbook_plans, school_plans, homework, homework_due_date, next_lesson_plan, next_plan_date, memo, reflection_good, reflection_hard, reflection_next, updated_at, student_lesson_logs(count), daily_log_homework_assignments(*, assigned_student:students(name))",
    )
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .lt("class_date", beforeDate)
    .order("class_date", { ascending: false })
    .range(offset, offset + limit); // limit+1개 조회 — hasMore 판정용

  if (error) {
    console.error("getGroupHistoryLogs error", error);
    throw new Error("이전 수업 기록을 불러오지 못했어요.");
  }

  const rows = (data ?? []).map((row) => {
    const {
      student_lesson_logs: countRows,
      daily_log_homework_assignments: homeworkRows,
      ...rest
    } = row as unknown as Omit<DailyLogHistorySummary, "studentCount" | "homeworkAssignments"> & {
      student_lesson_logs: unknown;
      daily_log_homework_assignments:
        | (DailyLogHomeworkAssignmentRecord & {
            assigned_student?: { name: string } | { name: string }[] | null;
          })[]
        | null;
    };
    const countRow = pickOne<{ count: number }>(countRows);

    return {
      ...rest,
      studentCount: countRow?.count ?? 0,
      homeworkAssignments: (homeworkRows ?? [])
        .map(({ assigned_student: student, ...item }) => ({
          ...item,
          assignedStudentName: pickOne<{ name: string }>(student)?.name ?? null,
        }))
        .sort((a, b) => a.due_date.localeCompare(b.due_date) || a.sort_order - b.sort_order),
    } as DailyLogHistorySummary;
  });

  return { rows: rows.slice(0, limit), hasMore: rows.length > limit };
}

export type PreviousReflectionNext = { class_date: string; reflection_next: string };

// 같은 그룹의 "직전 completed 일지"(class_date < beforeDate)의 다짐(reflection_next).
// 직전 일지에 다짐이 없으면 null — 더 과거로 거슬러 올라가지 않는다(오래된 다짐의 stale 노출 방지).
// 그룹당 하루 1일지 제약 덕분에 수정 화면에서는 자기 날짜 미만 조건만으로 자기 자신이 제외된다.
// migration 미적용 등 조회 실패 시에도 null만 반환 — 작성 화면은 항상 동작해야 한다.
export async function getPreviousReflectionNext(
  groupId: string,
  beforeDate: string,
): Promise<PreviousReflectionNext | null> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .select("class_date, reflection_next")
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .eq("status", "completed")
    .lt("class_date", beforeDate)
    .order("class_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    // 0건은 maybeSingle이 error 없이 null을 주므로 여기는 진짜 쿼리 오류만 온다.
    // dev overlay에서 {}로 보이지 않게 구조화해서 남긴다 (사용자 UI에는 미노출).
    console.error("getPreviousReflectionNext error", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    return null;
  }

  const reflectionNext = (data?.reflection_next as string | null)?.trim();

  if (!data || !reflectionNext) {
    return null;
  }

  return { class_date: data.class_date as string, reflection_next: reflectionNext };
}

// ── 학생 평가 카드 "지난 수업 참고" ─────────────────────────────────
// 같은 그룹의 직전 Finalized 일지(현재 lesson_date 미만, class_date 최신 1개)에 저장된
// 학생 평가를 embed 1쿼리로 배치 조회한다 — 학생 수와 무관하게 쿼리 1회 (per-student 금지).
// read-only 참고 전용: 실패해도 작성 화면은 그대로 동작해야 하므로 에러는 null로 삼킨다.

export type PreviousStudentEvaluations = {
  classDate: string;
  entries: import("@/lib/previous-evaluation").PreviousEvaluationEntry[];
};

export async function getPreviousStudentEvaluations(
  groupId: string,
  beforeDate: string,
): Promise<PreviousStudentEvaluations | null> {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .select(
      "id, class_date, student_lesson_logs(student_id, attendance, homework_status, focus_level, participation_level, question_level, kindness_level, effort_level, online_review_completed, memo)",
    )
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .eq("status", "completed")
    .lt("class_date", beforeDate)
    .order("class_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("getPreviousStudentEvaluations error", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    return null;
  }

  if (!data) {
    return null;
  }

  const rows = Array.isArray(data.student_lesson_logs) ? data.student_lesson_logs : [];

  return {
    classDate: data.class_date as string,
    entries: rows.map((row) => ({
      studentId: row.student_id as string,
      attendance: row.attendance ?? null,
      homeworkStatus: row.homework_status ?? null,
      focusLevel: row.focus_level ?? null,
      participationLevel: row.participation_level ?? null,
      questionLevel: row.question_level ?? null,
      kindnessLevel: row.kindness_level ?? null,
      effortLevel: row.effort_level ?? null,
      onlineReviewCompleted: row.online_review_completed ?? null,
      memo: row.memo ?? null,
    })),
  };
}

// ── 수업 회고 모아보기 ─────────────────────────────────────────

export const REFLECTION_NOT_EMPTY =
  "reflection_good.not.is.null,reflection_hard.not.is.null,reflection_next.not.is.null";

// 이전 일지의 공통 필드만 update (학생 평가/칭찬은 기존 전체 수정 화면 재사용).
// group/date는 바꾸지 않으므로 중복 일지 가드와 충돌할 일이 없다.
export async function updateDailyLogFields(input: {
  dailyLogId: string;
  title: string;
  defaultProgress: string;
  memo: string;
  homework: string;
  homeworkDueDate: string | null;
  nextLessonPlan: string;
  nextPlanDate: string | null;
}) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요해요.");
  }

  // 다음 수업 계획은 내용+날짜 쌍 검증 (날짜는 수업일 이후)
  const planText = input.nextLessonPlan.trim();
  const planDate = input.nextPlanDate || null;
  if (planText && !planDate) {
    throw new Error("다음 수업 계획 날짜를 선택해주세요.");
  }
  const homeworkText = input.homework.trim();
  const homeworkDate = homeworkText ? input.homeworkDueDate || null : null;
  const { data: existingRow } = await supabase
    .from("daily_logs")
    .select("class_date")
    .eq("id", input.dailyLogId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!existingRow) {
    throw new Error("수업일지를 찾을 수 없어요.");
  }
  if (planDate && planDate <= (existingRow.class_date as string)) {
    throw new Error("다음 수업 계획 날짜는 수업일 이후로 선택해주세요.");
  }
  if (homeworkDate && homeworkDate <= (existingRow.class_date as string)) {
    throw new Error("숙제 날짜는 수업일 이후로 선택해주세요.");
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .update({
      title: input.title.trim() || null,
      default_progress: input.defaultProgress.trim() || null,
      memo: input.memo.trim() || null,
      homework: homeworkText || null,
      homework_due_date: homeworkDate,
      next_lesson_plan: planText || null,
      next_plan_date: planDate,
    })
    .eq("id", input.dailyLogId)
    .eq("user_id", user.id)
    .select(
      "id, class_date, group_id, status, title, default_progress, lesson_content, homework, homework_due_date, next_lesson_plan, next_plan_date, memo, reflection_good, reflection_hard, reflection_next, updated_at",
    )
    .single();

  if (error || !data) {
    console.error("updateDailyLogFields error", error);
    throw new Error("이전 수업 기록을 저장하지 못했어요. 다시 시도해주세요.");
  }

  // linked 준비 항목도 동일 identity로 갱신/제거 (nlp는 기존 항목이 있을 때만 — 신규 생성 없음)
  await syncLinkedPreparation(
    supabase,
    user.id,
    (data as { group_id: string }).group_id,
    input.dailyLogId,
    "daily_log_next_plan",
    planText,
    planDate,
    false,
  );
  await syncLinkedPreparation(
    supabase,
    user.id,
    (data as { group_id: string }).group_id,
    input.dailyLogId,
    "daily_log_homework",
    homeworkText,
    homeworkDate,
  );

  return data as unknown as Omit<DailyLogHistorySummary, "studentCount" | "homeworkAssignments">;
}
