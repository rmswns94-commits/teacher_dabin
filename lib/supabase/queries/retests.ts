import { createServerSupabaseClient, getServerUser } from "@/lib/supabase/server";
import type { AssessmentCategory } from "@/lib/assessments";
import {
  ACTIVE_RETEST_STATUSES,
  planRetestSync,
  type ExistingRetest,
  type RetestAttempt,
  type RetestSource,
  type RetestStatus,
} from "@/lib/retests";

// 재시험 관리 조회·저장 (student_retests — 20261019 migration).
// - 학원 격리와 소유 확인은 RLS가 강제한다 — 여기서는 user_id를 명시해 범위를 한 번 더 좁힌다.
// - 모든 조회는 batch다: 반/학생/재시험마다 따로 쿼리하지 않는다.
// - migration 미적용(테이블 없음)은 읽기에서는 "기능 꺼짐"으로 조용히 처리하고,
//   재시험 관리 화면과 상태 변경에서만 안내한다. 일지 저장은 막지 않는다.

const MISSING_TABLE_CODES = new Set(["42P01", "PGRST205"]);

function isMissingTable(error: { code?: string } | null | undefined) {
  return Boolean(error?.code && MISSING_TABLE_CODES.has(error.code));
}

export const RETEST_ATTEMPT_MIGRATION_MESSAGE =
  "재시험 점수 기록에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20261020000001_create_student_retest_attempts.sql을 실행한 뒤 다시 시도해주세요.";

// 함수(RPC)가 아직 없을 때의 코드 (PostgREST / Postgres)
const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);

export const RETEST_MIGRATION_MESSAGE =
  "재시험 관리에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20261019000001_create_student_retests.sql을 실행한 뒤 다시 시도해주세요.";

type ServerSupabase = NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>>;

export type RetestRecord = {
  id: string;
  student_id: string;
  student_lesson_log_id: string | null;
  assessment_id: string;
  category: AssessmentCategory;
  status: RetestStatus;
  group_id: string | null;
  class_date: string;
  total_questions: number | null;
  correct_count: number | null;
  progress_snapshot: string | null;
  last_checked_at: string | null;
  passed_at: string | null;
  created_at: string;
  // source 수업일지 (일지가 삭제됐으면 null)
  student_lesson_logs: { daily_log_id: string } | { daily_log_id: string }[] | null;
};

const COLUMNS =
  "id, student_id, student_lesson_log_id, assessment_id, category, status, group_id, class_date, total_questions, correct_count, progress_snapshot, last_checked_at, passed_at, created_at, student_lesson_logs(daily_log_id)";

export function dailyLogIdOf(row: RetestRecord) {
  const link = Array.isArray(row.student_lesson_logs) ? row.student_lesson_logs[0] : row.student_lesson_logs;
  return link?.daily_log_id ?? null;
}

// 진행중 재시험 (pending + failed). scope를 주면 "등록 당시 반 = groupId 이거나 그 반 학생"만 —
// 반 배정(현재 소속 기준)은 화면이 assignRetestGroups로 마저 거른다.
export async function getActiveRetestRows(scope?: { groupId: string; studentIds: readonly string[] }) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return { available: true, rows: [] as RetestRecord[] };
  }

  let query = supabase
    .from("student_retests")
    .select(COLUMNS)
    .eq("user_id", user.id)
    .in("status", [...ACTIVE_RETEST_STATUSES])
    .order("class_date", { ascending: true })
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (scope) {
    const ids = scope.studentIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    query =
      ids.length > 0
        ? query.or(`group_id.eq.${scope.groupId},student_id.in.(${ids.join(",")})`)
        : query.eq("group_id", scope.groupId);
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingTable(error)) {
      return { available: false, rows: [] as RetestRecord[] };
    }
    console.error("getActiveRetestRows error", { code: error.code, message: error.message });
    throw new Error("재시험 목록을 불러오지 못했어요. 잠시 후 다시 시도해주세요.");
  }

  return { available: true, rows: (data ?? []) as unknown as RetestRecord[] };
}

// 통과 기록 — 최근 통과순, limit 단위 더 보기 (전체 이력을 한 번에 읽지 않는다)
export async function getPassedRetestRows(limit: number) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return { available: true, rows: [] as RetestRecord[], hasMore: false };
  }

  const { data, error } = await supabase
    .from("student_retests")
    .select(COLUMNS)
    .eq("user_id", user.id)
    .eq("status", "passed")
    .order("passed_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .limit(limit + 1);

  if (error) {
    if (isMissingTable(error)) {
      return { available: false, rows: [] as RetestRecord[], hasMore: false };
    }
    console.error("getPassedRetestRows error", { code: error.code, message: error.message });
    throw new Error("통과 기록을 불러오지 못했어요. 잠시 후 다시 시도해주세요.");
  }

  const rows = (data ?? []) as unknown as RetestRecord[];
  return { available: true, rows: rows.slice(0, limit), hasMore: rows.length > limit };
}

// [통과] — 진행중(pending/failed)인 것만 통과로 바꾼다. 이미 통과한 재시험은 되돌리지 않는다.
// 시도 점수 이력과 원래 시험 점수(student_lesson_logs)는 건드리지 않는다.
export async function passRetest(retestId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("student_retests")
    .update({ status: "passed", passed_at: now, last_checked_at: now })
    .eq("id", retestId)
    .eq("user_id", user.id)
    .in("status", [...ACTIVE_RETEST_STATUSES])
    .select("id, status")
    .maybeSingle();

  if (error) {
    if (isMissingTable(error)) {
      throw new Error(RETEST_MIGRATION_MESSAGE);
    }
    console.error("passRetest error", { code: error.code, message: error.message });
    throw new Error("재시험 결과를 저장하지 못했어요. 다시 시도해주세요.");
  }
  if (!data) {
    throw new Error("이미 통과 처리됐거나 찾을 수 없는 재시험이에요. 화면을 새로고침해주세요.");
  }

  return data as { id: string; status: RetestStatus };
}

type AttemptRow = {
  id: string;
  retest_id: string;
  attempt_no: number;
  result: RetestAttempt["result"];
  correct_count: number;
  total_questions: number;
  attempted_at: string;
};

const toAttempt = (row: AttemptRow): RetestAttempt => ({
  id: row.id,
  retestId: row.retest_id,
  attemptNo: row.attempt_no,
  result: row.result,
  correctCount: row.correct_count,
  totalQuestions: row.total_questions,
  attemptedAt: row.attempted_at,
});

// 화면에 보이는 재시험들의 시도 이력 — 재시험 id를 모아 한 번에 (재시험마다 쿼리하지 않는다).
// migration 전(테이블 없음)이면 이력 없이 그대로 보여준다.
export async function getRetestAttempts(retestIds: readonly string[]) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user || retestIds.length === 0) {
    return [] as RetestAttempt[];
  }

  const { data, error } = await supabase
    .from("student_retest_attempts")
    .select("id, retest_id, attempt_no, result, correct_count, total_questions, attempted_at")
    .eq("user_id", user.id)
    .in("retest_id", [...retestIds])
    .order("attempt_no", { ascending: true });

  if (error) {
    if (!isMissingTable(error)) {
      console.error("getRetestAttempts error", { code: error.code, message: error.message });
    }
    return [] as RetestAttempt[];
  }

  return ((data ?? []) as AttemptRow[]).map(toAttempt);
}

// [미통과 저장] — 시도 1개 추가 + 재시험 status=failed (DB 함수 한 번 = 한 트랜잭션).
// requestId가 같으면 두 번 와도 시도는 1개다.
export async function recordRetestFailure(input: {
  retestId: string;
  correctCount: number;
  totalQuestions: number;
  requestId: string;
}) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { data, error } = await supabase.rpc("record_retest_failure", {
    p_retest_id: input.retestId,
    p_correct_count: input.correctCount,
    p_total_questions: input.totalQuestions,
    p_request_id: input.requestId,
  });

  if (error) {
    if (MISSING_FUNCTION_CODES.has(error.code ?? "") || isMissingTable(error)) {
      throw new Error(RETEST_ATTEMPT_MIGRATION_MESSAGE);
    }
    if (error.message?.includes("retest_not_active") || error.message?.includes("retest_not_found")) {
      throw new Error("이미 통과 처리됐거나 찾을 수 없는 재시험이에요. 화면을 새로고침해주세요.");
    }
    if (error.message?.includes("invalid_retest_score") || error.code === "23514") {
      throw new Error("재시험 점수를 확인해주세요. 맞은 개수는 총 문항 수를 넘을 수 없어요.");
    }
    console.error("recordRetestFailure error", { code: error.code, message: error.message });
    throw new Error("재시험 결과를 저장하지 못했어요. 다시 시도해주세요.");
  }

  const row = (Array.isArray(data) ? data[0] : data) as AttemptRow | null;
  if (!row?.id) {
    throw new Error("재시험 결과를 저장하지 못했어요. 다시 시도해주세요.");
  }
  return toAttempt(row);
}

export const RETEST_PASS_SCORE_MIGRATION_MESSAGE =
  "통과 점수 기록에 필요한 데이터베이스 변경(migration)이 아직 적용되지 않았어요. Supabase SQL Editor에서 20261207000001_record_retest_pass_scores.sql을 실행한 뒤 다시 시도해주세요. ([점수 없이 통과]는 지금도 쓸 수 있어요)";

// [성적 저장 및 통과] — 통과 시도 1개(점수) 추가 + 재시험 status=passed (DB 함수 한 번 = 한 트랜잭션).
// requestId가 같으면 두 번 와도 시도는 1개 (같은 시도를 돌려받는다).
export async function recordRetestPass(input: {
  retestId: string;
  correctCount: number;
  totalQuestions: number;
  requestId: string;
}) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    throw new Error("로그인이 필요합니다.");
  }

  const { data, error } = await supabase.rpc("record_retest_pass", {
    p_retest_id: input.retestId,
    p_correct_count: input.correctCount,
    p_total_questions: input.totalQuestions,
    p_request_id: input.requestId,
  });

  if (error) {
    if (MISSING_FUNCTION_CODES.has(error.code ?? "") || isMissingTable(error)) {
      throw new Error(RETEST_PASS_SCORE_MIGRATION_MESSAGE);
    }
    if (error.message?.includes("retest_not_active") || error.message?.includes("retest_not_found")) {
      throw new Error("이미 통과 처리됐거나 찾을 수 없는 재시험이에요. 화면을 새로고침해주세요.");
    }
    if (error.message?.includes("invalid_retest_score") || error.code === "23514") {
      throw new Error("재시험 점수를 확인해주세요. 맞은 개수는 총 문항 수를 넘을 수 없어요.");
    }
    console.error("recordRetestPass error", { code: error.code, message: error.message });
    throw new Error("재시험 결과를 저장하지 못했어요. 다시 시도해주세요.");
  }

  const row = (Array.isArray(data) ? data[0] : data) as AttemptRow | null;
  if (!row?.id) {
    throw new Error("재시험 결과를 저장하지 못했어요. 다시 시도해주세요.");
  }
  return toAttempt(row);
}

// ── 학생 성장노트 재시험 overlay용 (학생 1명) ──
// 단어시험 재시험(취소 제외)과 그 시도 이력을 batch로 — 재시험마다/시험마다 조회하지 않는다 (2종 쿼리).
// complete = false면 일부를 못 읽은 것 — 화면은 "재시험 없음"이 아니라 조회 실패로 보여준다.
export type StudentRetestRow = {
  id: string;
  studentId: string;
  status: RetestStatus;
  assessmentId: string;
  classDate: string;
  passedAt: string | null;
  // 최초 시험의 학생 기록 → 일지 (일지가 삭제됐으면 null — 그래프 위치를 알 수 없어 overlay 제외)
  lessonLogStudentId: string | null;
  dailyLogId: string | null;
};

const OVERLAY_PAGE = 1000;
const ATTEMPT_ID_CHUNK = 100;

export async function getStudentVocabularyRetests(studentId: string) {
  const supabase = await createServerSupabaseClient();
  const user = await getServerUser();

  if (!supabase || !user) {
    return { complete: false, retests: [] as StudentRetestRow[], attempts: [] as RetestAttempt[] };
  }

  const retests: StudentRetestRow[] = [];
  let afterId: string | null = null;
  for (;;) {
    let query = supabase
      .from("student_retests")
      .select("id, student_id, status, assessment_id, class_date, passed_at, student_lesson_logs(student_id, daily_log_id)")
      .eq("user_id", user.id)
      .eq("student_id", studentId)
      .eq("category", "vocabulary")
      .neq("status", "cancelled")
      .order("id", { ascending: true })
      .limit(OVERLAY_PAGE);
    if (afterId) {
      query = query.gt("id", afterId);
    }
    const { data, error } = await query;
    if (error) {
      console.error("getStudentVocabularyRetests error", { code: error.code, message: error.message });
      return { complete: false, retests, attempts: [] as RetestAttempt[] };
    }
    type Raw = {
      id: string;
      student_id: string;
      status: RetestStatus;
      assessment_id: string;
      class_date: string;
      passed_at: string | null;
      student_lesson_logs: { student_id: string; daily_log_id: string } | { student_id: string; daily_log_id: string }[] | null;
    };
    const page = (data ?? []) as unknown as Raw[];
    for (const row of page) {
      const link = Array.isArray(row.student_lesson_logs) ? row.student_lesson_logs[0] : row.student_lesson_logs;
      retests.push({
        id: row.id,
        studentId: row.student_id,
        status: row.status,
        assessmentId: row.assessment_id,
        classDate: row.class_date,
        passedAt: row.passed_at,
        lessonLogStudentId: link?.student_id ?? null,
        dailyLogId: link?.daily_log_id ?? null,
      });
    }
    if (page.length < OVERLAY_PAGE) {
      break;
    }
    afterId = page[page.length - 1].id;
  }

  const attempts: RetestAttempt[] = [];
  for (let index = 0; index < retests.length; index += ATTEMPT_ID_CHUNK) {
    const ids = retests.slice(index, index + ATTEMPT_ID_CHUNK).map((retest) => retest.id);
    const { data, error } = await supabase
      .from("student_retest_attempts")
      .select("id, retest_id, attempt_no, result, correct_count, total_questions, attempted_at")
      .eq("user_id", user.id)
      .in("retest_id", ids)
      .order("retest_id", { ascending: true })
      .order("attempt_no", { ascending: true })
      .limit(OVERLAY_PAGE);
    // 재시험 100건의 시도가 1000개를 넘는 경우는 없지만, 넘으면 일부만 읽은 것이므로 불완전으로 둔다
    if (error || (data ?? []).length >= OVERLAY_PAGE) {
      if (error) {
        console.error("getStudentVocabularyRetests attempts error", { code: error.code, message: error.message });
      }
      return { complete: false, retests, attempts };
    }
    attempts.push(...((data ?? []) as AttemptRow[]).map(toAttempt));
  }

  return { complete: true, retests, attempts };
}

// 수업일지 Final Save sync — 이 일지의 학생 기록들에 대해 "재시험 필요" 표시와 재시험 목록을 맞춘다.
// 멱등: 같은 source는 unique라 다시 저장해도 1건. 미통과/통과는 상태·snapshot 모두 그대로 둔다.
// 해제된 표시는 아직 대기(pending)인 것만 cancelled로 (삭제 아님, 보충 수업 취소와 같은 의미).
export async function syncDailyLogRetests(
  supabase: ServerSupabase,
  userId: string,
  input: { lessonLogIds: readonly string[]; sources: readonly RetestSource[]; classDate: string; groupId: string },
) {
  if (input.lessonLogIds.length === 0) {
    return;
  }

  const { data: existingRows, error: readError } = await supabase
    .from("student_retests")
    .select(
      "id, student_lesson_log_id, assessment_id, status, class_date, group_id, category, total_questions, correct_count, progress_snapshot",
    )
    .eq("user_id", userId)
    .in("student_lesson_log_id", [...input.lessonLogIds]);

  if (readError) {
    if (isMissingTable(readError)) {
      // migration 전: 재시험 관리 기능만 꺼진 상태 — 일지 저장은 그대로 성공시킨다.
      return;
    }
    console.error("syncDailyLogRetests read error", { code: readError.code, message: readError.message });
    throw new Error("재시험 정보를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
  }

  const plan = planRetestSync({
    sources: input.sources,
    existing: (existingRows ?? []) as ExistingRetest[],
    classDate: input.classDate,
    groupId: input.groupId,
  });

  if (plan.inserts.length > 0) {
    // 동시에 두 번 저장돼도 중복이 생기지 않게 (unique 충돌은 무시)
    const { error } = await supabase
      .from("student_retests")
      .upsert(
        plan.inserts.map((row) => ({ ...row, user_id: userId })),
        { onConflict: "student_lesson_log_id,assessment_id", ignoreDuplicates: true },
      );
    if (error) {
      console.error("syncDailyLogRetests insert error", { code: error.code, message: error.message });
      throw new Error("재시험 정보를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
    }
  }

  // 대기 중인 등록의 source 정보 갱신 / 취소됐던 등록의 재등록 — 상태 조건을 걸어
  // 그 사이 다른 화면에서 통과/미통과로 바뀐 row는 건드리지 않는다. (보통 0~몇 건 — 바뀐 것만)
  for (const update of plan.updates) {
    const { error } = await supabase
      .from("student_retests")
      .update(update.values)
      .eq("id", update.id)
      .eq("user_id", userId)
      .eq("status", update.fromStatus);
    if (error) {
      console.error("syncDailyLogRetests update error", { code: error.code, message: error.message });
      throw new Error("재시험 정보를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
    }
  }

  if (plan.cancelIds.length > 0) {
    const { error } = await supabase
      .from("student_retests")
      .update({ status: "cancelled" })
      .eq("user_id", userId)
      .in("id", plan.cancelIds)
      .eq("status", "pending");
    if (error) {
      console.error("syncDailyLogRetests cancel error", { code: error.code, message: error.message });
      throw new Error("재시험 정보를 저장하지 못했어요. 저장 버튼을 다시 눌러주세요.");
    }
  }
}

// 수업일지 삭제 전: 처리 전(대기/취소) 재시험만 함께 지운다. 미통과/통과 이력은 FK set null로
// 링크만 풀린 채 snapshot과 함께 남는다 (보충 수업 삭제 규칙과 같다).
export async function deleteUnprocessedRetests(supabase: ServerSupabase, userId: string, lessonLogIds: readonly string[]) {
  if (lessonLogIds.length === 0) {
    return;
  }
  const { error } = await supabase
    .from("student_retests")
    .delete()
    .eq("user_id", userId)
    .in("student_lesson_log_id", [...lessonLogIds])
    .in("status", ["pending", "cancelled"]);

  if (error && !isMissingTable(error)) {
    console.error("deleteUnprocessedRetests error", { code: error.code, message: error.message });
    throw new Error("재시험 기록을 정리하지 못했어요. 다시 시도해주세요.");
  }
}
