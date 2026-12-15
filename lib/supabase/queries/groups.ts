import { notFound } from "next/navigation";
import { cache } from "react";

import { createServerSupabaseClient, getServerUser } from "@/lib/supabase/server";
import { normalizeExamTargets } from "@/lib/school-scope";
import type {
  ClassGroupRecord,
  ExamTextbook,
  PreparationItem,
  StudentGrade,
  StudentRecord,
} from "@/lib/supabase/types";

// cache(): AppShell(사이드바)과 페이지가 같은 요청 안에서 그룹 목록을 각각 조회해도
// 실제 쿼리는 1회만 나간다. cache는 인자별로 엔트리가 갈리므로(false/true가 각각 1쿼리)
// 내부에서는 인자 없이 전체를 한 번만 읽고, archived 필터는 JS에서 적용한다.
const getAllUserGroups = cache(async () => {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [] as ClassGroupRecord[];
  }

  const { data, error } = await supabase
    .from("class_groups")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("getCurrentUserGroups error", error);
    return [] as ClassGroupRecord[];
  }

  return (data ?? []) as ClassGroupRecord[];
});

export async function getCurrentUserGroups(includeArchived = false) {
  const all = await getAllUserGroups();
  return includeArchived ? all : all.filter((group) => !group.archived);
}

// 그룹별 학생 수를 쿼리 1번으로 모두 계산한다 (그룹당 count 쿼리 N+1 방지).
export async function getAllGroupStudentCounts() {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();
  const counts = new Map<string, number>();

  if (!supabase || !user) {
    return counts;
  }

  const { data, error } = await supabase
    .from("student_group_memberships")
    .select("group_id")
    .eq("user_id", user.id);

  if (error) {
    console.error("getAllGroupStudentCounts error", error);
    return counts;
  }

  for (const row of data ?? []) {
    counts.set(row.group_id, (counts.get(row.group_id) ?? 0) + 1);
  }

  return counts;
}

export async function getGroupByIdForCurrentUser(groupId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("class_groups")
    .select("*")
    .eq("id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("getGroupByIdForCurrentUser error", error);
    return null;
  }

  return data as ClassGroupRecord | null;
}

export async function getGroupStudentsForCurrentUser(groupId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [];
  }

  const { data, error } = await supabase
    .from("student_group_memberships")
    .select("student_id, students(*)")
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("getGroupStudentsForCurrentUser error", error);
    return [];
  }

  return (data ?? [])
    .map((row) => {
      const students = row.students as unknown;
      const student = Array.isArray(students) ? students[0] : students;
      return student as StudentRecord | null;
    })
    .filter(Boolean) as StudentRecord[];
}

export async function getAvailableStudentsForGroup() {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [];
  }

  const { data, error } = await supabase
    .from("students")
    .select("*")
    .eq("user_id", user.id)
    .eq("archived", false)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("getAvailableStudentsForGroup error", error);
    return [] as StudentRecord[];
  }

  return (data ?? []) as StudentRecord[];
}

export async function createGroup(input: {
  name: string;
  grade: StudentGrade;
  memo?: string | null;
  textbook?: string | null;
  icon?: string | null;
}) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { data, error } = await supabase
    .from("class_groups")
    .insert({
      user_id: user.id,
      name: input.name.trim(),
      grade: input.grade,
      memo: input.memo?.trim() || null,
      textbook: input.textbook?.trim() || null,
      icon: input.icon || null,
    })
    .select()
    .single();

  if (error || !data) {
    console.error("createGroup error", error);
    throw new Error("수업 그룹을 만들지 못했어요. 다시 시도해주세요.");
  }

  return data;
}

// Creates the group and its weekly schedules together. If schedule insertion
// fails, the freshly created (still empty) group row is removed again so a
// retry never leaves a half-configured group behind.
export async function createGroupWithDetails(input: {
  name: string;
  grade: StudentGrade;
  memo?: string | null;
  textbook?: string | null;
  icon?: string | null;
  schedules: { dayOfWeek: number; startTime: string; endTime: string }[];
}) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const group = await createGroup(input);

  if (input.schedules.length > 0) {
    const { error } = await supabase.from("class_group_schedules").insert(
      input.schedules.map((slot) => ({
        user_id: user.id,
        group_id: group.id,
        day_of_week: slot.dayOfWeek,
        start_time: slot.startTime,
        end_time: slot.endTime,
      })),
    );

    if (error) {
      console.error("createGroupWithDetails schedule error", error);
      await supabase.from("class_groups").delete().eq("id", group.id).eq("user_id", user.id);
      throw new Error("수업 시간을 저장하지 못했어요. 다시 시도해주세요.");
    }
  }

  return group;
}

export async function updateGroupHighlight(groupId: string, highlightMemo: string | null) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("class_groups")
    .update({ highlight_memo: highlightMemo })
    .eq("id", groupId)
    .eq("user_id", user.id);

  if (error) {
    console.error("updateGroupHighlight error", error);
    throw new Error("하이라이트를 저장하지 못했어요.");
  }

  return true;
}

export async function updateGroup(groupId: string, input: {
  name: string;
  grade: StudentGrade;
  memo?: string | null;
  textbook?: string | null;
  highlightMemo?: string | null;
  icon?: string | null;
}) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("class_groups")
    .update({
      name: input.name.trim(),
      grade: input.grade,
      memo: input.memo?.trim() || null,
      textbook: input.textbook?.trim() || null,
      highlight_memo: input.highlightMemo?.trim() || null,
      icon: input.icon || null,
    })
    .eq("id", groupId)
    .eq("user_id", user.id);

  if (error) {
    console.error("updateGroup error", error);
    throw new Error("수업 그룹 정보를 저장하지 못했어요.");
  }

  return true;
}

// 시험 기간 ON/OFF — Teacher가 직접 해제할 때까지 유지 (자동 종료 없음).
// 시험 대상 scope(학교+학년) 저장. activate=true면 is_exam_period도 같은 UPDATE 한 번으로
// 켠다 — "대상 저장은 됐는데 토글은 실패" 같은 반쪽 상태가 생기지 않게 한 문장으로 쓴다.
// canonical은 exam_targets jsonb [{school, grade}]이고, legacy 컬럼 exam_target_schools에는
// 학교 이름 목록 mirror를 같이 써서 아직 legacy 컬럼만 읽는 소비처와의 호환을 유지한다
// (fallback 읽기는 exam_targets가 null일 때만 동작하므로 mirror가 의미를 바꾸지 않는다).
// 배열은 액션에서 이미 정규화(trim/빈값 제거/scope 중복 제거)된 값만 들어온다.
// user_id 조건으로 남의 그룹은 절대 못 바꾼다 (RLS와 별개로 한 번 더).
export async function updateGroupExamTargets(
  groupId: string,
  targets: { school: string; grade: string | null }[],
  options: { activate?: boolean } = {},
) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const legacyMirror = [...new Set(targets.map((target) => target.school.trim()))];

  const { error } = await supabase
    .from("class_groups")
    .update({
      exam_targets: targets,
      exam_target_schools: legacyMirror,
      ...(options.activate ? { is_exam_period: true } : {}),
    })
    .eq("id", groupId)
    .eq("user_id", user.id);

  if (error) {
    console.error("updateGroupExamTargets error", { code: error.code, message: error.message });
    throw new Error(
      error.code === "PGRST204" || error.code === "42703"
        ? "데이터베이스에 최신 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 대기 중인 migration을 실행해주세요."
        : "시험 대상 학교를 저장하지 못했어요. 다시 시도해주세요.",
    );
  }

  return true;
}

// 그룹의 시험 대상 scope 정규화 조회 — exam_targets(신규) 우선, legacy exam_target_schools
// fallback. migration 미적용(컬럼 없음)이어도 legacy 컬럼으로 동작한다 (조회가 깨지지 않게).
export async function getGroupExamTargets(groupId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return null;
  }

  const { data, error } = await supabase
    .from("class_groups")
    .select("exam_targets, exam_target_schools")
    .eq("id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    if (error.code === "42703" || error.code === "PGRST204") {
      // migration 미적용 — legacy 컬럼만으로 fallback
      const { data: legacy } = await supabase
        .from("class_groups")
        .select("exam_target_schools")
        .eq("id", groupId)
        .eq("user_id", user.id)
        .maybeSingle();
      return legacy ? normalizeExamTargets(legacy as { exam_target_schools: string[] | null }) : null;
    }
    console.error("getGroupExamTargets error", { code: error.code, message: error.message });
    return null;
  }

  return data
    ? normalizeExamTargets(
        data as {
          exam_targets?: { school: string; grade: string | null }[] | null;
          exam_target_schools: string[] | null;
        },
      )
    : null;
}

// 상태 변경만 하며 Todo/플래너/일정 등 side effect는 일절 만들지 않는다.
export async function setGroupExamPeriod(groupId: string, isExamPeriod: boolean) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("class_groups")
    .update({ is_exam_period: isExamPeriod })
    .eq("id", groupId)
    .eq("user_id", user.id);

  if (error) {
    console.error("setGroupExamPeriod error", { code: error.code, message: error.message });
    throw new Error("시험 기간 상태를 저장하지 못했어요. 다시 시도해주세요.");
  }

  return true;
}

// ── 시험 대비용 교재 (class_groups.exam_textbooks jsonb) ─────────────────
// 일반 교재(textbook text)와 저장 위치가 분리돼 서로를 건드리지 않는다.
// 읽기 → 수정 → 쓰기 한 벌로 처리하고, 항상 소유자(user_id) 조건을 함께 건다.
const EXAM_TEXTBOOK_MISSING_COLUMN = new Set(["42703", "PGRST204"]);
const EXAM_TEXTBOOK_MIGRATION_MESSAGE =
  "시험 대비용 교재 기능의 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20260911000001_add_exam_textbooks.sql을 실행한 뒤 다시 시도해주세요.";

async function loadExamTextbooks(groupId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { data, error } = await supabase
    .from("class_groups")
    .select("exam_textbooks")
    .eq("id", groupId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("loadExamTextbooks error", { code: error.code, message: error.message });
    throw new Error(
      EXAM_TEXTBOOK_MISSING_COLUMN.has(error.code ?? "")
        ? EXAM_TEXTBOOK_MIGRATION_MESSAGE
        : "시험 대비용 교재를 불러오지 못했어요. 다시 시도해주세요.",
    );
  }

  if (!data) {
    throw new Error("수업 그룹을 찾을 수 없어요.");
  }

  const books = ((data as { exam_textbooks: ExamTextbook[] | null }).exam_textbooks ?? []).filter(
    (book): book is ExamTextbook => Boolean(book?.id && typeof book.name === "string"),
  );

  return { supabase, user, books };
}

async function saveExamTextbooks(
  supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>,
  userId: string,
  groupId: string,
  books: ExamTextbook[],
) {
  const { error } = await supabase
    .from("class_groups")
    .update({ exam_textbooks: books })
    .eq("id", groupId)
    .eq("user_id", userId);

  if (error) {
    console.error("saveExamTextbooks error", { code: error.code, message: error.message });
    throw new Error(
      EXAM_TEXTBOOK_MISSING_COLUMN.has(error.code ?? "")
        ? EXAM_TEXTBOOK_MIGRATION_MESSAGE
        : "시험 대비용 교재를 저장하지 못했어요. 다시 시도해주세요.",
    );
  }

  return true;
}

// 같은 그룹 안에서 같은 이름(공백/대소문자 무시)은 한 번만 — 중복 등록 방지
const sameBookName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

export async function addExamTextbook(groupId: string, name: string) {
  const trimmed = name.trim();

  if (!trimmed) {
    throw new Error("교재 이름을 입력해주세요.");
  }

  const { supabase, user, books } = await loadExamTextbooks(groupId);

  if (books.some((book) => sameBookName(book.name, trimmed))) {
    throw new Error("이미 등록된 교재예요.");
  }

  await saveExamTextbooks(supabase, user.id, groupId, [
    ...books,
    { id: globalThis.crypto.randomUUID(), name: trimmed },
  ]);

  return true;
}

export async function renameExamTextbook(groupId: string, bookId: string, name: string) {
  const trimmed = name.trim();

  if (!trimmed) {
    throw new Error("교재 이름을 입력해주세요.");
  }

  const { supabase, user, books } = await loadExamTextbooks(groupId);

  if (!books.some((book) => book.id === bookId)) {
    throw new Error("교재를 찾을 수 없어요.");
  }

  if (books.some((book) => book.id !== bookId && sameBookName(book.name, trimmed))) {
    throw new Error("이미 등록된 교재예요.");
  }

  await saveExamTextbooks(
    supabase,
    user.id,
    groupId,
    books.map((book) => (book.id === bookId ? { ...book, name: trimmed } : book)),
  );

  return true;
}

// id가 정확히 일치하는 항목만 제거 — 일반 교재/다른 그룹에는 영향이 없다
export async function removeExamTextbook(groupId: string, bookId: string) {
  const { supabase, user, books } = await loadExamTextbooks(groupId);

  await saveExamTextbooks(
    supabase,
    user.id,
    groupId,
    books.filter((book) => book.id !== bookId),
  );

  return true;
}

export async function archiveGroup(groupId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("class_groups")
    .update({ archived: true })
    .eq("id", groupId)
    .eq("user_id", user.id);

  if (error) {
    throw new Error("수업 그룹을 보관하지 못했어요.");
  }

  return true;
}

export async function restoreGroup(groupId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("class_groups")
    .update({ archived: false })
    .eq("id", groupId)
    .eq("user_id", user.id);

  if (error) {
    throw new Error("수업 그룹을 복원하지 못했어요.");
  }

  return true;
}

export async function addStudentToGroup(groupId: string, studentId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase.from("student_group_memberships").insert({
    user_id: user.id,
    student_id: studentId,
    group_id: groupId,
  });

  if (error) {
    if (error.message.includes("duplicate key") || error.message.includes("already exists")) {
      throw new Error("이미 그룹에 포함된 학생입니다.");
    }

    throw new Error("학생을 그룹에 추가하지 못했어요.");
  }

  return true;
}

export async function removeStudentFromGroup(groupId: string, studentId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("student_group_memberships")
    .delete()
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .eq("student_id", studentId);

  if (error) {
    throw new Error("학생을 그룹에서 제외하지 못했어요.");
  }

  return true;
}

export type GroupRecentLog = {
  id: string;
  class_date: string;
  title: string | null;
  lesson_content: string | null;
  default_progress: string | null;
  status: "draft" | "completed";
  // 초등 quick check 집계용 embed — 추가 쿼리 없이 최신 일지의 학생 상태를 함께 받는다
  student_lesson_logs: {
    homework_status: string | null;
    vocab_retest: boolean;
    parent_note_status: string | null;
  }[];
};

export async function getGroupRecentLogs(groupId: string, limit = 5) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [] as GroupRecentLog[];
  }

  const { data, error } = await supabase
    .from("daily_logs")
    .select(
      "id, class_date, title, lesson_content, default_progress, status, student_lesson_logs(homework_status, vocab_retest, parent_note_status)",
    )
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .order("class_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    console.error("getGroupRecentLogs error", error);
    return [] as GroupRecentLog[];
  }

  return (data ?? []) as GroupRecentLog[];
}

// beforeDate(exclusive, YYYY-MM-DD)를 주면 lesson_date가 그 이전인 completed 일지만 —
// Dashboard가 "아직 끝나지 않은 오늘 수업 occurrence"를 직전 수업 source에서 제외할 때 쓴다
// (previousLessonSourceCutoff 참고). 생략하면 기존 그대로 최신 completed 일지.
export async function getGroupLatestProgress(groupId: string, beforeDate?: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return null;
  }

  let query = supabase
    .from("daily_logs")
    .select("id, class_date, default_progress, title, homework, next_lesson_plan")
    .eq("user_id", user.id)
    .eq("group_id", groupId)
    .eq("status", "completed");

  if (beforeDate) {
    query = query.lt("class_date", beforeDate);
  }

  const { data, error } = await query
    .order("class_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("getGroupLatestProgress error", error);
    return null;
  }

  return data as {
    id: string;
    class_date: string;
    default_progress: string | null;
    title: string | null;
    homework: string | null;
    next_lesson_plan: string | null;
  } | null;
}

export async function updateGroupPreparationItems(
  groupId: string,
  items: PreparationItem[],
) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { error } = await supabase
    .from("class_groups")
    .update({ preparation_items: items })
    .eq("id", groupId)
    .eq("user_id", user.id);

  if (error) {
    console.error("updateGroupPreparationItems error", error);
    throw new Error("수업 준비 내용을 저장하지 못했어요.");
  }

  return true;
}

export type GroupLatestLogSummary = {
  id: string;
  class_date: string;
  status: "draft" | "completed";
  default_progress: string | null;
  title: string | null;
};

function pickLatestLog(value: unknown): GroupLatestLogSummary | null {
  const rows = Array.isArray(value) ? value : value ? [value] : [];
  return (rows[0] ?? null) as GroupLatestLogSummary | null;
}

// 그룹별 "가장 최근 수업일지 1건"을 쿼리 1번으로 가져온다.
// PostgREST embedded limit은 부모 행마다 적용되므로 그룹당 쿼리(N+1)가 없다.
export async function getLatestLogPerGroup(onlyCompleted = false) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();
  const result = new Map<string, GroupLatestLogSummary>();

  if (!supabase || !user) {
    return result;
  }

  let query = supabase
    .from("class_groups")
    .select("id, daily_logs(id, class_date, status, default_progress, title)")
    .eq("user_id", user.id)
    .eq("archived", false)
    .order("class_date", { referencedTable: "daily_logs", ascending: false })
    .order("created_at", { referencedTable: "daily_logs", ascending: false })
    .limit(1, { referencedTable: "daily_logs" });

  if (onlyCompleted) {
    query = query.eq("daily_logs.status", "completed");
  }

  const { data, error } = await query;

  if (error) {
    console.error("getLatestLogPerGroup error", error);
    return result;
  }

  for (const row of data ?? []) {
    const log = pickLatestLog(row.daily_logs);

    if (log) {
      result.set(row.id as string, log);
    }
  }

  return result;
}

export type AttendanceSummary = {
  present: number;
  late: number;
  early_leave: number;
  absent: number;
};

// 주어진 일지들의 출결 집계를 쿼리 1번으로 계산한다 (일지당 쿼리 금지).
export async function getAttendanceSummaryForLogs(logIds: string[]) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();
  const result = new Map<string, AttendanceSummary>();

  if (!supabase || !user || logIds.length === 0) {
    return result;
  }

  const { data, error } = await supabase
    .from("student_lesson_logs")
    .select("daily_log_id, attendance")
    .eq("user_id", user.id)
    .in("daily_log_id", logIds);

  if (error) {
    console.error("getAttendanceSummaryForLogs error", error);
    return result;
  }

  for (const row of data ?? []) {
    const summary =
      result.get(row.daily_log_id) ?? { present: 0, late: 0, early_leave: 0, absent: 0 };

    if (row.attendance === "present") summary.present += 1;
    else if (row.attendance === "late") summary.late += 1;
    else if (row.attendance === "early_leave") summary.early_leave += 1;
    else if (row.attendance === "absent") summary.absent += 1;

    result.set(row.daily_log_id, summary);
  }

  return result;
}

export type GroupExamSummary = {
  group_id: string;
  title: string;
  start_date: string;
  end_date: string;
};

// 오늘~toDate와 겹치는, 그룹에 연결된 시험 일정만 조회한다.
// (group_id 없는 전체 일정은 특정 반의 시험으로 보지 않는다 — 전체 history 조회 금지)
export async function getUpcomingGroupExams(fromDate: string, toDate: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return [] as GroupExamSummary[];
  }

  const { data, error } = await supabase
    .from("calendar_events")
    .select("group_id, title, start_date, end_date")
    .eq("user_id", user.id)
    .eq("event_type", "exam")
    .not("group_id", "is", null)
    .lte("start_date", toDate)
    .gte("end_date", fromDate)
    .order("start_date", { ascending: true });

  if (error) {
    console.error("getUpcomingGroupExams error", error);
    return [] as GroupExamSummary[];
  }

  return (data ?? []) as GroupExamSummary[];
}

export async function getGroupOrThrow(groupId: string) {
  const group = await getGroupByIdForCurrentUser(groupId);

  if (!group) {
    notFound();
  }

  return group;
}
