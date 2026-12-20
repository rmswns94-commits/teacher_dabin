import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BookOpen, Sparkles, Target } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { parseNoteItems } from "@/lib/constants/lesson-comments";
import { wordKingMonthFor } from "@/lib/growth-note";
import { PageHeader } from "@/components/page-header";
import { AttendanceBadge, MakeupStatusBadge } from "@/components/status-badge";
import { StudentDeleteButton } from "@/components/student-delete-button";
import { StudentEditDialog } from "@/components/student-edit-dialog";
import { StudentLifecycleActions } from "@/components/student-lifecycle-actions";
import { StudentConsultations } from "@/components/student-consultations";
import { StudentTimeline, StudentTimelineSkeleton } from "@/components/student-timeline";
import {
  StudentDetailTabs,
  StudentTimelineFilter,
} from "@/components/student-timeline-controls";
import { StudentVocabCard } from "@/components/student-vocab-card";
import { StudentWeaknessesCard } from "@/components/student-weaknesses-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PendingButton } from "@/components/pending-button";
import { addDaysStr, dayOfWeekOf } from "@/lib/calendar";
import { formatKoreanDate, formatKoreanDateFull, todayDateString } from "@/lib/dates";
import {
  effortLevelLabels,
  focusLevelLabels,
  homeworkStatusLabels,
  kindnessLevelLabels,
  participationLevelLabels,
  praiseCategoryLabels,
  questionLevelLabels,
  vocabPercent,
} from "@/lib/elementary";
import { gradeDisplay, isElementaryGrade } from "@/lib/grades";
import {
  computeWeeklyGrowth,
  growthAchievedSentences,
  growthBadgeDetail,
  growthEmojis,
  growthLabels,
  growthNearMisses,
  growthNearMissShort,
  monthlyTestStatsByStudent,
  recentVocabPercentsOf,
  scopeMakeupsToWeek,
} from "@/lib/growth";
import { periodHomeworkFor } from "@/lib/growth-awards";
import { getGrowthHomeworkRows, getStudentAssessmentHistory } from "@/lib/supabase/queries/growth-notes";
import { vocabularyStreakChallenge, vocabularyTestsOf } from "@/lib/vocabulary-streak";
import { nextClassDateAfter } from "@/lib/schedule";
import {
  TIMELINE_PAGE_SIZE,
  parseTimelineCategory,
  parseTimelineRange,
} from "@/lib/student-timeline";
import {
  lifecycleBadgeClasses,
  lifecycleLabels,
  studentLifecycleStatus,
} from "@/lib/student-lifecycle";
import { genderLabels } from "@/lib/validation/student";
import { getStudentConsultations } from "@/lib/supabase/queries/consultations";
import { getCurrentUserGroups } from "@/lib/supabase/queries/groups";
import { getCurrentUserSchedulesWithGroup } from "@/lib/supabase/queries/schedules";
import { getStudentVocabMistakes } from "@/lib/supabase/queries/vocab-mistakes";
import { getStudentWeaknessesForCurrentUser } from "@/lib/supabase/queries/weaknesses";
import { aggregateVocabMistakes } from "@/lib/vocab";
import {
  getStudentLessonHistory,
  getStudentMakeups,
  getStudentPraises,
  summarizeAttendance,
} from "@/lib/supabase/queries/student-history";
import { getStudentByIdForCurrentUser, getStudentGroupsForCurrentUser } from "@/lib/supabase/queries/students";
import type {
  FocusLevel,
  GrowthAchievementType,
  HomeworkStatus,
  ParticipationLevel,
  PraiseCategory,
} from "@/lib/supabase/types";
import { completeParentNoteAction } from "../actions";

// 한국 기준 주 시작(월요일). 날짜 문자열만으로 계산해 timezone 밀림이 없다.
function weekStartOf(ymd: string) {
  return addDaysStr(ymd, -((dayOfWeekOf(ymd) + 6) % 7));
}


export default async function StudentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ week?: string; tab?: string; c?: string; r?: string; n?: string }>;
}) {
  const { id } = await params;
  const { week, tab, c, r, n } = (await searchParams) ?? {};

  // 상담 기록 탭 — 학생 1명 기준으로만 조회한다 (다른 화면에서는 읽지 않는다).
  if (tab === "consultations") {
    const [student, consultations] = await Promise.all([
      getStudentByIdForCurrentUser(id),
      getStudentConsultations(id),
    ]);

    if (!student) {
      notFound();
    }

    return (
      <AppShell>
        <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
          <PageHeader
            backHref="/students"
            title={student.name}
            description={[
              gradeDisplay[student.grade as keyof typeof gradeDisplay],
              student.gender ? genderLabels[student.gender] : "",
              student.school || "학교 미입력",
            ]
              .filter(Boolean)
              .join(" · ")}
          />

          <div className="mx-auto w-full max-w-[860px] pb-8">
            <StudentDetailTabs
              studentId={id}
              active="consultations"
              timelineHref={`/students/${id}?tab=timeline`}
            />
            <StudentConsultations
              studentId={id}
              studentName={student.name}
              items={consultations.map((row) => ({
                id: row.id,
                consultationDate: row.consultation_date,
                consultationTime: row.consultation_time ? row.consultation_time.slice(0, 5) : null,
                target: row.target,
                method: row.method,
                summary: row.summary,
                content: row.content,
                followUpNote: row.follow_up_note,
              }))}
            />
          </div>
        </main>
      </AppShell>
    );
  }

  // 타임라인 탭 — 기본 정보 탭의 조회를 그대로 두고, 필요한 source만 따로 읽는다.
  // (학생 소유 확인은 기존 쿼리 그대로라 다른 학원 학생 id로 열면 404다)
  if (tab === "timeline") {
    const student = await getStudentByIdForCurrentUser(id);

    if (!student) {
      notFound();
    }

    const category = parseTimelineCategory(c);
    const range = parseTimelineRange(r);
    const parsedLimit = Number(n);
    const limit =
      Number.isFinite(parsedLimit) && parsedLimit > 0
        ? Math.min(parsedLimit, TIMELINE_PAGE_SIZE * 20)
        : TIMELINE_PAGE_SIZE;
    const timelineHref = (nextLimit: number) => {
      const query = new URLSearchParams({ tab: "timeline" });
      if (category !== "all") query.set("c", category);
      if (range !== "3m") query.set("r", range);
      if (nextLimit !== TIMELINE_PAGE_SIZE) query.set("n", String(nextLimit));
      return `/students/${id}?${query.toString()}`;
    };

    return (
      <AppShell>
        <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
          <PageHeader
            backHref="/students"
            title={student.name}
            description={[
              gradeDisplay[student.grade as keyof typeof gradeDisplay],
              student.gender ? genderLabels[student.gender] : "",
              student.school || "학교 미입력",
            ]
              .filter(Boolean)
              .join(" · ")}
          />

          <div className="mx-auto w-full max-w-[860px] pb-8">
            <StudentDetailTabs studentId={id} active="timeline" timelineHref={timelineHref(TIMELINE_PAGE_SIZE)} />
            <StudentTimelineFilter studentId={id} category={category} range={range} />

            <Suspense fallback={<StudentTimelineSkeleton />}>
              <StudentTimeline
                studentId={id}
                studentName={student.name}
                category={category}
                range={range}
                limit={limit}
                moreHref={timelineHref}
              />
            </Suspense>
          </div>
        </main>
      </AppShell>
    );
  }

  const today = todayDateString();
  const currentWeekStart = weekStartOf(today);
  const requestedWeek =
    week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? weekStartOf(week) : currentWeekStart;
  // 미래 주는 데이터가 없으므로 이번 주까지만
  const weekStart = requestedWeek > currentWeekStart ? currentWeekStart : requestedWeek;
  const weekEnd = addDaysStr(weekStart, 6);

  // 칭찬은 (이번 달 집계 + 선택한 주) 를 덮는 기간만 조회
  const monthStart = `${today.slice(0, 7)}-01`;
  const praiseSince = weekStart < monthStart ? weekStart : monthStart;
  // 숙제왕 — 선택 주 마감 배정 숙제, 진행 중인 주는 오늘까지만 (성장노트와 같은 effective 끝)
  const homeworkPeriod = { start: weekStart, end: weekEnd < today ? weekEnd : today };

  const [
    student,
    groups,
    studentGroups,
    history,
    makeups,
    praises,
    weaknesses,
    schedules,
    vocabMistakes,
    homeworkRows,
    assessmentHistory,
  ] = await Promise.all([
      getStudentByIdForCurrentUser(id),
      getCurrentUserGroups(),
      getStudentGroupsForCurrentUser(id),
      // 학생 상세는 최근 기록 중심(30일 출결/최근 5건/단어 6건) — 180일이면 충분히 커버
      getStudentLessonHistory(id, addDaysStr(today, -180)),
      getStudentMakeups(id),
      getStudentPraises(id, praiseSince),
      getStudentWeaknessesForCurrentUser(id),
      // AppShell도 같은 쿼리를 쓰므로 요청당 1번으로 dedupe — 약점 due 기본값(다음 수업일) 계산용
      getCurrentUserSchedulesWithGroup(),
      // 단어시험 오답 occurrence — history와 같은 180일 창으로 batch 1쿼리 (N+1 금지)
      getStudentVocabMistakes(id, addDaysStr(today, -180)),
      // 숙제왕 — 선택 주 배정 숙제 (학생 1명 batch 1쿼리)
      getGrowthHomeworkRows(homeworkPeriod.start, homeworkPeriod.end, [id]),
      // 단어 연속 만점 예고 — streak는 180일 창 밖에서 이어질 수 있어 확정 시험 이력 전체로 센다 (성장노트와 같은 source)
      getStudentAssessmentHistory(id, today),
    ]);

  if (!student) {
    notFound();
  }

  // 출결 요약은 최근 30일 기준 (오래된 결석이 계속 표시되지 않게)
  const since = addDaysStr(today, -30);
  const attendanceSummary = summarizeAttendance(
    history.filter((item) => (item.dailyLog?.class_date ?? "") >= since),
  );
  const recentLessons = history.slice(0, 5);
  const recentComments = history
    .filter((item) => item.strengths || item.improvements)
    .slice(0, 5);
  const openMakeups = makeups.filter((makeup) => makeup.status === "required" || makeup.status === "scheduled");
  const pastMakeups = makeups.filter((makeup) => makeup.status === "completed" || makeup.status === "cancelled");

  // 약점 "다시 확인" 기본값: 학생이 속한 반들의 시간표에서 오늘 이후 가장 빠른 수업일.
  // 시간표가 없으면 강제로 추측하지 않고 날짜 선택 상태로 둔다.
  const studentGroupIds = new Set(studentGroups.map((group) => group.id));
  const studentScheduleDays = [
    ...new Set(
      schedules
        .filter((slot) => studentGroupIds.has(slot.group_id))
        .map((slot) => slot.day_of_week),
    ),
  ];
  const weaknessDefaultDueDate = nextClassDateAfter(studentScheduleDays, today) ?? "";

  const isElementary = isElementaryGrade(student.grade);
  const logDateById = new Map(
    history.filter((item) => item.dailyLog).map((item) => [item.dailyLog!.id, item.dailyLog!.class_date]),
  );
  // 칭찬 한표(comment)는 문장으로, legacy category 칭찬은 기존 라벨로 표시
  const praiseLabel = (praise: { category: string; comment: string | null }) =>
    praise.comment
      ? `💜 ${praise.comment}`
      : `⭐ ${praiseCategoryLabels[praise.category as PraiseCategory] ?? praise.category}`;

  const praisesByLog = new Map<string, string[]>();
  for (const praise of praises) {
    if (praise.daily_log_id) {
      praisesByLog.set(praise.daily_log_id, [
        ...(praisesByLog.get(praise.daily_log_id) ?? []),
        praiseLabel(praise),
      ]);
    }
  }
  const monthPraiseCount = praises.filter(
    (praise) => (praise.daily_log_id ? logDateById.get(praise.daily_log_id) ?? praise.created_at.slice(0, 10) : praise.created_at.slice(0, 10)) >= monthStart,
  ).length;

  // 단어시험 최근 결과 (데이터가 있는 기록만)
  const vocabHistory = history
    .filter((item) => item.vocab_correct !== null && (item.dailyLog?.vocab_total ?? 0) > 0)
    .slice(0, 6);

  // 시험(일지)별 틀린 단어 — 조회는 최신순이라 뒤집어서 입력 순서(오름차순)로 담는다
  const mistakesByLog = new Map<string, string[]>();
  for (const mistake of [...vocabMistakes].reverse()) {
    mistakesByLog.set(mistake.daily_log_id, [
      ...(mistakesByLog.get(mistake.daily_log_id) ?? []),
      mistake.word,
    ]);
  }
  // 자주 틀리는 단어 = 다른 날짜 시험에서 2회 이상 (같은 시험 안은 저장 시 이미 dedupe)
  const frequentMistakes = aggregateVocabMistakes(vocabMistakes)
    .filter((item) => item.count >= 2)
    .slice(0, 8)
    .map((item) => ({ word: item.word, count: item.count }));

  // 학부모 전달
  const pendingParentNotes = history.filter((item) => item.parent_note_status === "pending");
  const completedParentNotes = history
    .filter((item) => item.parent_note_status === "completed")
    .slice(0, 5);

  // ---- 주간 리포트 집계 (이미 불러온 history/praises에서 deterministic 계산) ----
  const weekRecords = history
    .filter((item) => {
      const date = item.dailyLog?.class_date ?? "";
      return date >= weekStart && date <= weekEnd;
    })
    .sort((a, b) => (a.dailyLog?.class_date ?? "").localeCompare(b.dailyLog?.class_date ?? ""));
  const weekAttendance = summarizeAttendance(weekRecords);
  const weekHomework = {
    completed: weekRecords.filter((item) => item.homework_status === "completed").length,
    partial: weekRecords.filter((item) => item.homework_status === "partial").length,
    missing: weekRecords.filter((item) => item.homework_status === "missing").length,
  };
  // 배정 숙제(마감일이 이번 주) — 숙제왕 판정과 "숙제 완료" 칸이 같은 숫자를 쓴다.
  // 배정 숙제가 없는 반은 예전처럼 수업 기록의 숙제 검사(완료/일부/미제출)로 센다.
  const weekAssignedHomework = periodHomeworkFor(
    id,
    homeworkRows.map((row) => ({
      id: row.id,
      dueDate: row.due_date,
      completed: row.completed,
      completedAt: row.completed_at,
      assignedStudentId: row.assigned_student_id,
      attendeeStudentIds: row.attendee_student_ids,
    })),
    homeworkPeriod,
  );
  const weekHomeworkSummary =
    weekAssignedHomework.total > 0
      ? { completed: weekAssignedHomework.completed, total: weekAssignedHomework.total }
      : {
          completed: weekHomework.completed,
          total: weekHomework.completed + weekHomework.partial + weekHomework.missing,
        };
  const weekVocab = weekRecords
    .filter((item) => item.vocab_correct !== null && (item.dailyLog?.vocab_total ?? 0) > 0)
    .map((item) => vocabPercent(item.vocab_correct!, item.dailyLog!.vocab_total!));
  const countLevels = (values: (string | null)[]) => {
    const counts = new Map<string, number>();
    for (const value of values) {
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return counts;
  };
  const weekFocus = countLevels(weekRecords.map((item) => item.focus_level));
  const weekParticipation = countLevels(weekRecords.map((item) => item.participation_level));
  const weekPraiseCount = praises.filter((praise) => {
    const date = praise.daily_log_id
      ? logDateById.get(praise.daily_log_id) ?? praise.created_at.slice(0, 10)
      : praise.created_at.slice(0, 10);
    return date >= weekStart && date <= weekEnd;
  }).length;
  const weekStrengths = [
    ...new Set(weekRecords.map((item) => item.strengths?.trim()).filter(Boolean) as string[]),
  ].slice(0, 3);
  const weekChecks = [
    ...new Set(weekRecords.map((item) => item.improvements?.trim()).filter(Boolean) as string[]),
  ].slice(0, 3);
  if (weekRecords.some((item) => item.vocab_retest)) weekChecks.push("단어 재시험 필요");
  if (weekHomework.missing > 0) weekChecks.push("숙제 확인 필요");
  if (openMakeups.length > 0) weekChecks.push("보충 일정 확인");
  if (pendingParentNotes.length > 0) weekChecks.push("학부모 전달 확인");
  const prevWeek = addDaysStr(weekStart, -7);
  const nextWeek = addDaysStr(weekStart, 7);

  // ---- 이번 주 성장 성취 자동 판정 (Teacher가 왕을 고르지 않음 — 관찰값 기반 rule, 성장노트와 같은 엔진) ----
  // 시험 점수 — 전체 최근 기록 (오래된 → 최신). 이전 형식(단어 컬럼 + 문법/독해 객체)도 시험 목록으로 읽는다.
  const assessmentRows = [...history]
    .sort((a, b) => (a.dailyLog?.class_date ?? "").localeCompare(b.dailyLog?.class_date ?? ""))
    .map((item) => ({
      student_id: id,
      daily_log_id: (item.dailyLog as { id?: string } | null)?.id ?? "",
      class_date: item.dailyLog?.class_date ?? "",
      log_created_at: (item.dailyLog as { created_at?: string } | null)?.created_at ?? null,
      log_status: (item.dailyLog as { status?: string } | null)?.status ?? null,
      attendance: item.attendance,
      vocab_correct: item.vocab_correct,
      vocab_retest: item.vocab_retest,
      vocab_total: item.dailyLog?.vocab_total ?? null,
      assessment_results: (item as { assessment_results?: unknown }).assessment_results,
      assessment_totals: (item.dailyLog as { assessment_totals?: unknown } | null)?.assessment_totals,
    }));
  // 단어왕·문법왕·독해왕(월말 결산) — 이 주가 월말 주일 때만, 그 달 완료된 일지의 시험 통과율 (이미 불러온 180일 기록에서)
  const testMonth = wordKingMonthFor("week", { start: weekStart, end: weekEnd });
  const weeklyGrowth = computeWeeklyGrowth({
    mode: "week",
    weekRecords: weekRecords.map((item) => ({
      attendance: item.attendance,
      focusLevel: item.focus_level,
      participationLevel: item.participation_level,
      questionLevel: item.question_level,
      kindnessLevel: item.kindness_level,
      effortLevel: item.effort_level,
      onlineReviewCompleted: item.online_review_completed ?? null,
    })),
    // 단어시험 추이는 전체 최근 기록 기준 (오래된 → 최신)
    recentVocabPercents: recentVocabPercentsOf(assessmentRows),
    // 숙제왕 — 배정 숙제 마감일 수 + 완료율
    periodHomework: weekAssignedHomework,
    periodTests: testMonth
      ? monthlyTestStatsByStudent(
          assessmentRows.filter((row) => row.log_status === "completed"),
          testMonth,
        ).get(id) ?? {}
      : undefined,
    // 틈새왕: 이미 불러온 보충 기록에서 선택 주에 귀속되는 것만
    weekMakeups: scopeMakeupsToWeek(makeups, weekStart, weekEnd),
  });
  // 응원 문구 "조금만 더!" — 학생 성장노트와 같은 규칙. 교사 화면은 개수 제한 없이 전부 보여 준다.
  const weekNearMisses = growthNearMisses(weeklyGrowth, { mode: "week", ongoing: today <= weekEnd });
  const weekStreakChallenge = assessmentHistory.complete
    ? vocabularyStreakChallenge(vocabularyTestsOf(assessmentHistory.rows).get(id) ?? [], homeworkPeriod.end)
    : null;
  const weekCheers = [
    ...weekNearMisses.map(growthNearMissShort),
    ...(weekStreakChallenge
      ? [`✨ 단어 만점 ${weekStreakChallenge.current}연속 (다음 만점이면 ${weekStreakChallenge.milestone}연속)`]
      : []),
  ];

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
        <PageHeader
          backHref="/students"
          title={student.name}
          description={[
            gradeDisplay[student.grade as keyof typeof gradeDisplay],
            student.gender ? genderLabels[student.gender] : "",
            student.school || "학교 미입력",
            student.birth_date ? `🎂 ${formatKoreanDateFull(student.birth_date)}` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
        />

        <StudentDetailTabs
          studentId={id}
          active="info"
          timelineHref={`/students/${id}?tab=timeline`}
        />

        <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-5">
            {/* 기본 정보는 read-only — 수정은 아래 [학생 정보 수정하기] Dialog에서만 */}
            <Card>
              <CardHeader>
                <CardTitle>기본 정보</CardTitle>
              </CardHeader>
              <CardContent>
                {/* 1. 학생 identity — 이름(크게) + 학년 badge */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="page-title text-[#2b2323]">
                    {student.name}
                  </span>
                  <span className="rounded-full bg-[#f3eefa] px-2.5 py-0.5 text-xs font-medium text-[#6d5aa8]">
                    {gradeDisplay[student.grade as keyof typeof gradeDisplay]}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${lifecycleBadgeClasses[studentLifecycleStatus(student)]}`}
                  >
                    {lifecycleLabels[studentLifecycleStatus(student)]}
                  </span>
                </div>

                {/* 2. 성별 · 생일 · 학교 — compact info grid (wide에서 벌어지지 않게 max-w 제한) */}
                <div className="mt-5 grid max-w-xl grid-cols-2 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl bg-[#faf7f3] px-3.5 py-2.5 text-center">
                    <div className="secondary-text text-[#746d68]">성별</div>
                    <div className="body-text mt-0.5 font-medium text-[#2b2323]">
                      {student.gender ? (
                        <>
                          <span aria-hidden>{student.gender === "male" ? "👦 " : "👧 "}</span>
                          {genderLabels[student.gender]}
                        </>
                      ) : (
                        "미등록"
                      )}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#faf7f3] px-3.5 py-2.5 text-center">
                    <div className="secondary-text text-[#746d68]">생일</div>
                    <div className="body-text mt-0.5 font-medium tabular-nums text-[#2b2323]">
                      {student.birth_date ? `🎂 ${student.birth_date.replaceAll("-", ".")}` : "미등록"}
                    </div>
                  </div>
                  <div className="col-span-2 min-w-0 rounded-2xl bg-[#faf7f3] px-3.5 py-2.5 text-center sm:col-span-1">
                    <div className="secondary-text text-[#746d68]">학교</div>
                    <div className="body-text mt-0.5 break-words font-medium text-[#2b2323]">
                      {student.school ? `🏫 ${student.school}` : "미등록"}
                    </div>
                  </div>
                </div>

                {/* 3. 수업 그룹 */}
                <div className="mt-5">
                  <div className="form-label font-semibold text-[#746d68]">수업 그룹</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {studentGroups.length === 0 ? (
                      <span className="text-sm text-[#746d68]">미배정</span>
                    ) : (
                      studentGroups.map((group) => (
                        <span
                          key={group.id}
                          className="rounded-full bg-[#f3eefa] px-2.5 py-1 text-xs font-medium text-[#6d5aa8]"
                        >
                          {group.name}
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* 3.5 재원/휴원/퇴원/반 이동 — soft 상태 관리 (기록은 전부 보존) */}
                <StudentLifecycleActions
                  studentId={id}
                  studentName={student.name}
                  status={studentLifecycleStatus(student)}
                  memberGroups={studentGroups.map((group) => ({ id: group.id, name: group.name }))}
                  allGroups={groups
                    .filter((group) => !group.archived)
                    .map((group) => ({ id: group.id, name: group.name }))}
                />

                {/* 4. 수정 (secondary action — 카드 하단 오른쪽) */}
                <div className="mt-5 flex justify-end border-t border-dashed border-[#f0e7e2] pt-4">
                  <StudentEditDialog
                    studentId={id}
                    groups={groups.map((group) => ({ id: group.id, name: group.name }))}
                    initial={{
                      name: student.name,
                      grade: student.grade,
                      school: student.school ?? "",
                      memo: student.memo ?? "",
                      gender: student.gender ?? "",
                      birthDate: student.birth_date ?? "",
                      groupIds: studentGroups.map((group) => group.id),
                    }}
                  />
                </div>
              </CardContent>
            </Card>

            {/* 약점 노트 + 복습 큐 — Teacher가 직접 등록한 것만 (관찰값 자동 생성 없음) */}
            <StudentWeaknessesCard
              studentId={id}
              studentName={student.name}
              weaknesses={weaknesses}
              today={today}
              defaultReviewDueDate={weaknessDefaultDueDate}
            />

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <CardTitle>최근 수업</CardTitle>
                  {attendanceSummary.total > 0 ? (
                    <div className="flex items-center gap-1.5 text-sm" title="최근 30일 출결">
                      <span className="rounded-full bg-[#edf9f3] px-2 py-1 text-[#37795e]">
                        출석 {attendanceSummary.present}
                      </span>
                      <span className="rounded-full bg-[#fdf3e4] px-2 py-1 text-[#8b6725]">
                        지각 {attendanceSummary.late}
                      </span>
                      <span className="rounded-full bg-[#f3eefc] px-2 py-1 text-[#614ea7]">
                        조퇴 {attendanceSummary.early_leave}
                      </span>
                      <span className="rounded-full bg-[#fff0ef] px-2 py-1 text-[#985d58]">
                        결석 {attendanceSummary.absent}
                      </span>
                    </div>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {recentLessons.length === 0 ? (
                  <div className="rounded-2xl bg-[#f8f3ef] p-4 text-sm text-[#564d4d]">
                    아직 작성된 수업 기록이 없어요.
                  </div>
                ) : (
                  recentLessons.map((lesson) => (
                    <Link
                      key={lesson.id}
                      href={lesson.dailyLog ? `/daily-logs/${lesson.dailyLog.id}` : "/daily-logs"}
                      className="block"
                    >
                      <div className="rounded-2xl border border-[#eee0dc] bg-[#fffdfb] p-3 transition hover:bg-[#faf6f3]">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-medium text-[#2b2323]">
                            {formatKoreanDate(lesson.dailyLog?.class_date)}
                          </span>
                          {lesson.dailyLog?.group ? (
                            <span className="text-sm text-[#786d6b]">{lesson.dailyLog.group.name}</span>
                          ) : null}
                          <AttendanceBadge status={lesson.attendance} />
                        </div>
                        {/* 출결 사유 — 지각/조퇴/결석에 사유가 있을 때만 (없으면 표시 없음) */}
                        {lesson.attendance !== "present" && lesson.attendance_reason ? (
                          <div className="mt-1 whitespace-pre-wrap break-words text-sm text-[#564d4d]">
                            <span className="font-semibold text-[#746d68]">사유 </span>
                            {lesson.attendance_reason}
                          </div>
                        ) : null}
                        {lesson.progress ? (
                          <div className="mt-1.5 flex items-start gap-1.5 text-sm text-[#564d4d]">
                            <BookOpen className="mt-0.5 h-3 w-3 shrink-0 text-[#746d68]" />
                            <span className="min-w-0 whitespace-pre-line break-words">{lesson.progress}</span>
                          </div>
                        ) : null}
                        {typeof lesson.online_review_completed === "boolean" ? (
                          <div className="mt-1 text-sm text-[#564d4d]">
                            온라인 복습 {lesson.online_review_completed ? "완료" : "미완료"}
                          </div>
                        ) : null}
                        {lesson.homework_status ||
                        lesson.vocab_correct !== null ||
                        lesson.focus_level ||
                        lesson.participation_level ? (
                          <div className="mt-1 text-sm tabular-nums text-[#564d4d]">
                            {[
                              lesson.homework_status
                                ? `숙제 ${homeworkStatusLabels[lesson.homework_status as HomeworkStatus]}`
                                : null,
                              lesson.vocab_correct !== null && lesson.dailyLog?.vocab_total
                                ? `단어 ${lesson.vocab_correct}/${lesson.dailyLog.vocab_total} (${vocabPercent(lesson.vocab_correct, lesson.dailyLog.vocab_total)}%)${lesson.vocab_retest ? " · 재시험 필요" : ""}`
                                : null,
                              lesson.focus_level
                                ? `집중 ${focusLevelLabels[lesson.focus_level as FocusLevel]}`
                                : null,
                              lesson.participation_level
                                ? `참여 ${participationLevelLabels[lesson.participation_level as ParticipationLevel]}`
                                : null,
                              lesson.question_level
                                ? `질문 ${questionLevelLabels[lesson.question_level]}`
                                : null,
                              lesson.kindness_level
                                ? `배려 ${kindnessLevelLabels[lesson.kindness_level]}`
                                : null,
                              lesson.effort_level
                                ? `노력 ${effortLevelLabels[lesson.effort_level]}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        ) : null}
                        {lesson.dailyLog && (praisesByLog.get(lesson.dailyLog.id) ?? []).length > 0 ? (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {(praisesByLog.get(lesson.dailyLog.id) ?? []).map((label, praiseIndex) => (
                              <span
                                key={`${label}-${praiseIndex}`}
                                className="rounded-full bg-[#fdf3e4] px-1.5 py-0.5 text-xs text-[#8a6828]"
                              >
                                {label}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {lesson.parent_note ? (
                          <div className="mt-1 whitespace-pre-line break-words text-sm text-[#96534c]">
                            학부모 전달{lesson.parent_note_status === "completed" ? " (완료)" : ""} ·{" "}
                            {lesson.parent_note}
                          </div>
                        ) : null}
                        {lesson.strengths ? (
                          <div className="mt-1 text-sm text-[#3d6d58]">잘한 점 · {lesson.strengths}</div>
                        ) : null}
                        {lesson.improvements ? (
                          <div className="mt-1 text-sm text-[#8a5d52]">보완 · {parseNoteItems(lesson.improvements).join(" · ")}</div>
                        ) : null}
                        {lesson.memo ? (
                          <div className="mt-1 whitespace-pre-line break-words text-sm text-[#746d68]">메모 · {lesson.memo}</div>
                        ) : null}
                      </div>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>

            {recentComments.length > 0 ? (
              <Card>
                <CardHeader>
                  <CardTitle>최근 코멘트</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-[#2f5d4b]">
                      <Sparkles className="h-3.5 w-3.5" /> 잘한 부분
                    </div>
                    {recentComments.filter((item) => item.strengths).length === 0 ? (
                      <div className="rounded-2xl bg-[#f8f3ef] p-3 text-sm text-[#655d5d]">기록이 없어요.</div>
                    ) : (
                      recentComments
                        .filter((item) => item.strengths)
                        .map((item) => (
                          <div key={`s-${item.id}`} className="rounded-2xl bg-[#edf8f2] p-3 text-sm text-[#2f5d4b]">
                            <span className="font-medium">{formatKoreanDate(item.dailyLog?.class_date)}</span> ·{" "}
                            {item.strengths}
                          </div>
                        ))
                    )}
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-sm font-semibold text-[#8a5d52]">
                      <Target className="h-3.5 w-3.5" /> 보완할 부분
                    </div>
                    {recentComments.filter((item) => item.improvements).length === 0 ? (
                      <div className="rounded-2xl bg-[#f8f3ef] p-3 text-sm text-[#655d5d]">기록이 없어요.</div>
                    ) : (
                      recentComments
                        .filter((item) => item.improvements)
                        .map((item) => (
                          <div key={`i-${item.id}`} className="rounded-2xl bg-[#fff3ef] p-3 text-sm text-[#8a5d52]">
                            <span className="font-medium">{formatKoreanDate(item.dailyLog?.class_date)}</span> ·{" "}
                            {parseNoteItems(item.improvements).join(" · ")}
                          </div>
                        ))
                    )}
                  </div>
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle>주간 리포트</CardTitle>
                  <div className="flex items-center gap-1 text-sm">
                    <Link
                      href={`/students/${id}?week=${prevWeek}`}
                      className="rounded-lg px-2 py-1 text-[#6b6b74] transition hover:bg-[#f4f4f6]"
                    >
                      ← 이전 주
                    </Link>
                    <span className="tabular-nums font-medium text-[#33333b]">
                      {formatKoreanDate(weekStart)} ~ {formatKoreanDate(weekEnd)}
                    </span>
                    {weekStart < currentWeekStart ? (
                      <Link
                        href={`/students/${id}?week=${nextWeek}`}
                        className="rounded-lg px-2 py-1 text-[#6b6b74] transition hover:bg-[#f4f4f6]"
                      >
                        다음 주 →
                      </Link>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {weekRecords.length === 0 ? (
                  <div className="rounded-2xl bg-[#f8f3ef] p-4 text-sm text-[#655d5d]">
                    이 주에는 수업 기록이 없어요.
                  </div>
                ) : (
                  <div className="space-y-3 text-sm">
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                      <div className="rounded-2xl bg-[#edf9f3] p-3 text-center">
                        <div className="text-sm text-[#37795e]">출석</div>
                        <div className="mt-0.5 font-semibold tabular-nums text-[#2f6d54]">
                          {weekAttendance.present + weekAttendance.late} / {weekAttendance.total}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[#fdf3e4] p-3 text-center">
                        <div className="text-sm text-[#8b6725]">숙제 완료</div>
                        <div className="mt-0.5 font-semibold tabular-nums text-[#8a6828]">
                          {weekHomeworkSummary.completed} / {weekHomeworkSummary.total}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[#f0ecfb] p-3 text-center">
                        <div className="text-sm text-[#54479c]">단어시험</div>
                        <div className="mt-0.5 font-semibold tabular-nums text-[#54479c]">
                          {weekVocab.length > 0 ? weekVocab.map((p) => `${p}`).join(" → ") : "-"}
                        </div>
                      </div>
                      <div className="rounded-2xl bg-[#fdf8ec] p-3 text-center">
                        <div className="text-sm text-[#8a6828]">칭찬</div>
                        <div className="mt-0.5 font-semibold tabular-nums text-[#8a6828]">
                          ⭐ {weekPraiseCount}
                        </div>
                      </div>
                    </div>

                    {weekFocus.size > 0 || weekParticipation.size > 0 ? (
                      <div className="text-sm text-[#564d4d]">
                        {[
                          ...[...weekFocus.entries()].map(
                            ([level, count]) =>
                              `집중 ${focusLevelLabels[level as FocusLevel]} ${count}회`,
                          ),
                          ...[...weekParticipation.entries()].map(
                            ([level, count]) =>
                              `참여 ${participationLevelLabels[level as ParticipationLevel]} ${count}회`,
                          ),
                        ].join(" · ")}
                      </div>
                    ) : null}

                    {weeklyGrowth.achieved.length > 0 ? (
                      <div className="rounded-2xl bg-[#e9f6ef] p-3">
                        <div className="text-sm font-semibold text-[#2f6d54]">이번 주 성장 🌱</div>
                        <ul className="mt-1 space-y-0.5 text-sm leading-5 text-[#2f6d54]">
                          {weeklyGrowth.achieved.map((type) => (
                            <li key={type}>
                              {growthEmojis[type]}{" "}
                              <span className="font-semibold">{growthLabels[type]}</span> ·{" "}
                              {growthAchievedSentences[type]}
                              {(() => {
                                const detail = growthBadgeDetail(type, weeklyGrowth, testMonth?.label ?? null);
                                return detail ? <span className="text-[#497764]"> · {detail}</span> : null;
                              })()}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {weeklyGrowth.vocabTrend ? (
                      <div className="rounded-2xl bg-[#f0ecfb] p-3 text-sm text-[#54479c]">
                        📝 단어 성장 · {weeklyGrowth.vocabTrend.from}점 →{" "}
                        {weeklyGrowth.vocabTrend.to}점 ({weeklyGrowth.vocabTrend.rise}점 성장했어요!)
                      </div>
                    ) : null}
                    {Object.entries(weeklyGrowth.stats).some(
                      ([, stat]) => (stat?.evaluated ?? 0) > 0,
                    ) ? (
                      <div className="secondary-text text-[#746d68]">
                        이번 주 관찰:{" "}
                        {Object.entries(weeklyGrowth.stats)
                          .filter(([, stat]) => (stat?.evaluated ?? 0) > 0)
                          .map(
                            ([type, stat]) =>
                              `${growthLabels[type as GrowthAchievementType]} ${stat!.positive}/${stat!.evaluated}`,
                          )
                          .join(" · ")}
                      </div>
                    ) : null}
                    {weekCheers.length > 0 ? (
                      <div data-week-cheers className="secondary-text text-[#8a6418]">
                        🌟 조금만 더: {weekCheers.join(" · ")}
                      </div>
                    ) : null}

                    {weekStrengths.length > 0 ? (
                      <div className="rounded-2xl bg-[#edf8f2] p-3">
                        <div className="text-sm font-semibold text-[#2f5d4b]">잘한 점</div>
                        <ul className="mt-1 space-y-0.5 text-sm leading-5 text-[#2f5d4b]">
                          {weekStrengths.map((text) => (
                            <li key={text}>• {text}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {weekChecks.length > 0 ? (
                      <div className="rounded-2xl bg-[#fff3ef] p-3">
                        <div className="text-sm font-semibold text-[#8a5d52]">다음 주 체크</div>
                        <ul className="mt-1 space-y-0.5 text-sm leading-5 text-[#8a5d52]">
                          {[...new Set(weekChecks)].map((text) => (
                            <li key={text}>• {text}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* 오른쪽 칸의 작은 카드들(학부모 전달·칭찬·소속 그룹·보충·메모) — 한 칸으로 쌓이는
              태블릿 폭(md~xl)에서는 두 개씩 나란히 놓아 빈 카드가 길게 이어지지 않게 한다 */}
          <div className="grid content-start items-start gap-5 md:grid-cols-2 xl:grid-cols-1">
            {pendingParentNotes.length > 0 || completedParentNotes.length > 0 ? (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-3">
                    <CardTitle>학부모 전달</CardTitle>
                    {pendingParentNotes.length > 0 ? (
                      <span className="rounded-full bg-[#fff0ef] px-2.5 py-1 text-xs font-medium text-[#985d58]">
                        전달 필요 {pendingParentNotes.length}
                      </span>
                    ) : null}
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  {pendingParentNotes.length === 0 ? (
                    <div className="rounded-2xl bg-[#f8f3ef] p-3 text-sm text-[#655d5d]">
                      전달할 내용이 없어요.
                    </div>
                  ) : (
                    pendingParentNotes.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-2xl border border-[#f0ddd8] bg-[#fff9f7] p-3 text-sm"
                      >
                        <div className="font-medium text-[#8a5d52]">
                          {formatKoreanDate(item.dailyLog?.class_date)}
                        </div>
                        <div className="mt-1 whitespace-pre-wrap break-words leading-5 text-[#564d4d]">{item.parent_note}</div>
                        <form action={completeParentNoteAction.bind(null, item.id, id)} className="mt-2">
                          <PendingButton variant="secondary" size="sm" pendingText="처리 중...">
                            전달 완료
                          </PendingButton>
                        </form>
                      </div>
                    ))
                  )}
                  {completedParentNotes.length > 0 ? (
                    <details>
                      <summary className="cursor-pointer text-sm text-[#6b6b74]">
                        전달 완료 기록 {completedParentNotes.length}건 보기
                      </summary>
                      <div className="mt-2 space-y-2">
                        {completedParentNotes.map((item) => (
                          <div key={item.id} className="whitespace-pre-line break-words rounded-2xl bg-[#f8f3ef] p-3 text-sm text-[#655d5d]">
                            {formatKoreanDate(item.dailyLog?.class_date)} · {item.parent_note}
                          </div>
                        ))}
                      </div>
                    </details>
                  ) : null}
                </CardContent>
              </Card>
            ) : null}

            {isElementary || vocabHistory.length > 0 || vocabMistakes.length > 0 ? (
              <StudentVocabCard
                studentId={id}
                rows={vocabHistory.map((item) => ({
                  id: item.id,
                  date: item.dailyLog?.class_date ?? null,
                  correct: item.vocab_correct!,
                  total: item.dailyLog!.vocab_total!,
                  retest: item.vocab_retest,
                  words: item.dailyLog ? mistakesByLog.get(item.dailyLog.id) ?? [] : [],
                }))}
                frequentWords={frequentMistakes}
                defaultDueDate={weaknessDefaultDueDate}
              />
            ) : null}

            {isElementary || praises.length > 0 ? (
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-3">
                    <CardTitle>칭찬 기록</CardTitle>
                    <span className="rounded-full bg-[#fdf8ec] px-2.5 py-1 text-xs font-medium text-[#8a6828]">
                      이번 달 ⭐ {monthPraiseCount}
                    </span>
                  </div>
                </CardHeader>
                <CardContent>
                  {praises.length === 0 ? (
                    <div className="rounded-2xl bg-[#f8f3ef] p-3 text-sm text-[#655d5d]">
                      수업일지에서 ⭐ 칭찬을 기록하면 여기에 모여요.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {praises.slice(0, 6).map((praise) => (
                        <div key={praise.id} className="flex items-start gap-2 text-sm text-[#564d4d]">
                          <span className="tabular-nums text-[#6b6b74]">
                            {formatKoreanDate(
                              praise.daily_log_id
                                ? logDateById.get(praise.daily_log_id) ?? praise.created_at.slice(0, 10)
                                : praise.created_at.slice(0, 10),
                            )}
                          </span>
                          <span className="min-w-0">{praiseLabel(praise)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : null}

            <Card>
              <CardHeader>
                <CardTitle>소속 수업 그룹</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {studentGroups.length === 0 ? (
                  <div className="rounded-2xl bg-[#f8f3ef] p-4 text-sm text-[#655d5d]">
                    현재 등록된 수업 그룹이 없습니다.
                  </div>
                ) : (
                  studentGroups.map((group) => (
                    <div key={group.id} className="rounded-2xl border border-[#eee0dc] bg-[#fffdfb] p-3">
                      <div className="font-medium text-[#2b2323]">{group.name}</div>
                      <div className="mt-1 text-sm text-[#786d6b]">
                        {gradeDisplay[group.grade as keyof typeof gradeDisplay]}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <CardTitle>보충수업</CardTitle>
                  {openMakeups.length > 0 ? (
                    <span className="rounded-full bg-[#fff0ef] px-2.5 py-1 text-xs font-medium text-[#985d58]">
                      보충 필요 {openMakeups.length}건
                    </span>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {makeups.length === 0 ? (
                  <div className="rounded-2xl bg-[#f8f3ef] p-4 text-sm text-[#655d5d]">
                    보충수업 기록이 없어요.
                  </div>
                ) : (
                  <>
                    {openMakeups.map((makeup) => (
                      <div key={makeup.id} className="rounded-2xl border border-[#f0ddd8] bg-[#fff9f7] p-3 text-sm">
                        <div className="flex items-center gap-2">
                          <MakeupStatusBadge status={makeup.status} />
                          <span className="tabular-nums text-[#655d5d]">
                            {makeup.source === "manual"
                              ? "직접 등록"
                              : `결석 ${formatKoreanDate(makeup.original_class_date)}`}{" "}
                            ·{" "}
                            {makeup.scheduled_date
                              ? `보충 ${formatKoreanDate(makeup.scheduled_date)}${
                                  makeup.start_time ? ` ${makeup.start_time.slice(0, 5)}` : ""
                                }`
                              : "일정 미정"}
                          </span>
                        </div>
                        {makeup.missed_progress ? (
                          <div className="mt-1.5 whitespace-pre-line break-words text-[#564d4d]">
                            놓친 진도: {makeup.missed_progress}
                          </div>
                        ) : null}
                      </div>
                    ))}
                    {pastMakeups.map((makeup) => (
                      <div key={makeup.id} className="rounded-2xl border border-[#eee0dc] bg-[#fffdfb] p-3 text-sm">
                        <div className="flex items-center gap-2">
                          <MakeupStatusBadge status={makeup.status} />
                          <span className="text-[#655d5d]">
                            {makeup.source === "manual"
                              ? "직접 등록"
                              : `결석 ${formatKoreanDate(makeup.original_class_date)}`}
                            {makeup.status === "completed"
                              ? ` · ${formatKoreanDate(makeup.completed_date)} 완료`
                              : ""}
                          </span>
                        </div>
                        {makeup.status === "completed" && makeup.completed_progress ? (
                          <div className="mt-1.5 text-[#564d4d]">보충한 진도: {makeup.completed_progress}</div>
                        ) : null}
                      </div>
                    ))}
                    <Link href="/makeups" className="block pt-1 text-sm text-[#5c4ca8] hover:underline">
                      보충수업 관리로 이동
                    </Link>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>학생 메모</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="whitespace-pre-wrap break-words rounded-2xl bg-[#f8f3ef] p-4 text-sm leading-5 text-[#564d4d]">
                  {student.memo || "등록된 메모가 아직 없어요."}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* 삭제는 수정과 분리된 destructive 영역 (기능은 기존 그대로) */}
        <div className="mt-8 border-t border-dashed border-[#f0ddd8] pt-5 pb-8">
          <div className="text-sm font-semibold text-[#8a5d52]">학생 삭제</div>
          <p className="mt-1 text-sm leading-5 text-[#806964]">
            학생과 연결된 수업 기록·보충 기록·약점 노트가 함께 삭제되며 되돌릴 수 없어요.
          </p>
          <div className="mt-3">
            <StudentDeleteButton studentId={id} studentName={student.name} />
          </div>
        </div>
      </main>
    </AppShell>
  );
}
