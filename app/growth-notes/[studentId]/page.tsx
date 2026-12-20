import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { AssessmentGrowthPanel } from "@/components/assessment-growth-panel";
import { addDaysStr, dayOfWeekOf } from "@/lib/calendar";
import { formatKoreanDate, toDateString, todayDateString } from "@/lib/dates";
import { buildAssessmentGrowthData, buildRetestOverlay } from "@/lib/assessment-growth";
import { monthlyTestStatsByStudent, recentVocabPercentsOf, scopeMakeupsToWeek, VOCAB_WINDOW_DAYS } from "@/lib/growth";
import { periodHomeworkFor } from "@/lib/growth-awards";
import { buildGrowthNoteViewModel, wordKingMonthFor } from "@/lib/growth-note";
import {
  getGrowthHomeworkRows,
  getGrowthLessonRows,
  getGrowthMakeupRows,
  getGrowthPraiseRows,
  getStudentAssessmentHistory,
} from "@/lib/supabase/queries/growth-notes";
import { getStudentVocabularyRetests } from "@/lib/supabase/queries/retests";
import {
  getStudentByIdForCurrentUser,
  getStudentGroupsForCurrentUser,
} from "@/lib/supabase/queries/students";
import { vocabularyStreakChallenge, vocabularyTestsOf } from "@/lib/vocabulary-streak";

// 한국 기준 주 시작(월요일). 날짜 문자열만으로 계산해 timezone 밀림이 없다.
function weekStartOf(ymd: string) {
  return addDaysStr(ymd, -((dayOfWeekOf(ymd) + 6) % 7));
}


// 학생에게 iPad로 그대로 보여주는 화면 — Teacher 관리 UI(수정/삭제/메모/학부모 전달)는
// 이 페이지에 렌더하지 않고, ViewModel에도 private 필드를 넣지 않는다.
export default async function GrowthNoteDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ studentId: string }>;
  searchParams?: Promise<{ week?: string; group?: string; view?: string; date?: string }>;
}) {
  const { studentId } = await params;
  const { week, group: groupParam, view: viewParam, date: dateParam } = (await searchParams) ?? {};

  const today = todayDateString();
  const currentWeekStart = weekStartOf(today);
  const requestedWeek =
    week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? weekStartOf(week) : currentWeekStart;
  const weekStart = requestedWeek > currentWeekStart ? currentWeekStart : requestedWeek;
  const weekEnd = addDaysStr(weekStart, 6);
  const windowStart = addDaysStr(weekStart, -VOCAB_WINDOW_DAYS);

  // 단어왕·문법왕·독해왕(월말 결산) — 이 주가 월말 주일 때만, 그 달 전체 완료 기록으로
  const wordKingMonth = wordKingMonthFor("week", { start: weekStart, end: weekEnd });
  // 확정 시험 이력은 1회만 조회해 시험 성장 그래프(오늘까지 전체)와 시험 성장왕(그 달)이 함께 쓴다.
  // 시험 성장왕은 그 달 1일~말일을 메모리에서 잘라 쓴다.
  const historyEnd = wordKingMonth && wordKingMonth.end > today ? wordKingMonth.end : today;
  // 숙제왕 — 이번 주 마감 배정 숙제, 진행 중인 주는 오늘까지만 (반 화면과 같은 effective 끝)
  const homeworkPeriod = { start: weekStart, end: weekEnd < today ? weekEnd : today };
  const [student, studentGroups, lessonRows, praiseRows, makeupRows, history, vocabularyRetests, homeworkRows] = await Promise.all([
    getStudentByIdForCurrentUser(studentId),
    getStudentGroupsForCurrentUser(studentId),
    getGrowthLessonRows(windowStart, weekEnd, [studentId]),
    getGrowthPraiseRows(weekStart, [studentId]),
    getGrowthMakeupRows(weekStart, weekEnd, [studentId]),
    getStudentAssessmentHistory(studentId, historyEnd),
    getStudentVocabularyRetests(studentId),
    getGrowthHomeworkRows(homeworkPeriod.start, homeworkPeriod.end, [studentId]),
  ]);

  if (!student) {
    notFound();
  }

  const monthHistory = wordKingMonth
    ? history.rows.filter((row) => row.class_date >= wordKingMonth.start && row.class_date <= wordKingMonth.end)
    : [];
  // 브라우저에는 그래프에 필요한 시험 필드만 (일지 전체 객체를 보내지 않는다)
  const assessmentGrowth = buildAssessmentGrowthData(history.rows, studentId, today, history.complete);
  // 단어 재시험 overlay — 정규 시험 데이터(assessmentGrowth)는 그대로 두고 별도로 넘긴다.
  // 조회 실패는 status "error"로 남겨 화면에서 "재시험 없음"과 구분한다.
  const retestOverlay = buildRetestOverlay(vocabularyRetests, assessmentGrowth.tests, studentId, today, (iso) =>
    toDateString(new Date(iso)),
  );

  const weekRows = lessonRows.filter((row) => row.class_date >= weekStart);
  const logDateById = new Map(lessonRows.map((row) => [row.daily_log_id, row.class_date]));
  // Teacher가 [칭찬 한표]로 직접 남긴 이번 주 코멘트만 (오래된 → 최신)
  const weekPraiseComments = praiseRows
    .filter((praise) => {
      const date =
        (praise.daily_log_id ? logDateById.get(praise.daily_log_id) : null) ??
        toDateString(new Date(praise.created_at));
      return date >= weekStart && date <= weekEnd && Boolean(praise.comment);
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((praise) => praise.comment!);

  const note = buildGrowthNoteViewModel({
    studentName: student.name,
    groupNames: studentGroups.map((group) => group.name),
    weekStart,
    weekEnd,
    weekRecords: weekRows.map((row) => ({
      attendance: row.attendance,
      homeworkStatus: row.homework_status,
      focusLevel: row.focus_level,
      participationLevel: row.participation_level,
      questionLevel: row.question_level,
      kindnessLevel: row.kindness_level,
      effortLevel: row.effort_level,
      onlineReviewCompleted: row.online_review_completed,
      vocabRetest: row.vocab_retest,
      strengths: row.strengths,
    })),
    // "단어 성장" 사실 문구 — 받은 수업 기록 전체의 단어시험 %
    recentVocabPercents: recentVocabPercentsOf(lessonRows),
    periodHomework: periodHomeworkFor(
      studentId,
      homeworkRows.map((row) => ({
        id: row.id,
        dueDate: row.due_date,
        completed: row.completed,
        completedAt: row.completed_at,
        assignedStudentId: row.assigned_student_id,
        attendeeStudentIds: row.attendee_student_ids,
      })),
      homeworkPeriod,
    ),
    // 시험마다 자기 category로 1회씩 (한 수업에 같은 종류 시험이 여러 개면 각각) — 확정 일지만
    periodTests: wordKingMonth ? monthlyTestStatsByStudent(monthHistory, wordKingMonth).get(studentId) ?? {} : undefined,
    testMonthLabel: wordKingMonth?.label ?? null,
    weekPraiseComments,
    weekMakeups: scopeMakeupsToWeek(makeupRows, weekStart, weekEnd),
    // 오늘이 이 주 안이면 진행 중 (주 시작은 이번 주 이후가 될 수 없다)
    ongoing: today <= weekEnd,
    // 단어 연속 만점 예고 — 이 주 끝(진행 중이면 오늘)까지의 확정 단어시험 기준. 이력 조회가 잘렸으면 streak를 믿을 수 없어 생략
    streakChallenge: history.complete
      ? vocabularyStreakChallenge(vocabularyTestsOf(history.rows).get(studentId) ?? [], homeworkPeriod.end)
      : null,
  });

  const prevWeek = addDaysStr(weekStart, -7);
  const nextWeek = addDaysStr(weekStart, 7);

  // "← 성장노트"는 들어온 반의 학생 목록으로 돌아간다 (반 선택 화면이 아니라).
  // 반은 이 학생이 속한 반일 때만 쓰고, 없으면 소속 반이 하나뿐일 때 그 반, 그 외에는 반 선택 화면.
  const backGroup =
    studentGroups.find((group) => group.id === groupParam) ??
    (studentGroups.length === 1 ? studentGroups[0] : null);
  const backView = viewParam === "month" ? "month" : "week";
  const backDate = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : null;
  const backParams = backGroup
    ? new URLSearchParams({
        group: backGroup.id,
        ...(backGroup.id === groupParam ? { view: backView, ...(backDate ? { date: backDate } : {}) } : {}),
      })
    : null;
  const backHref = backParams ? `/growth-notes?${backParams}` : "/growth-notes";
  // 주 이동 링크에도 돌아갈 반/기간을 유지한다
  const weekHref = (target: string) => {
    const query = new URLSearchParams(backParams ?? undefined);
    query.set("week", target);
    return `/growth-notes/${studentId}?${query}`;
  };

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 pb-[calc(2rem+env(safe-area-inset-bottom))] md:px-8">
        <div className="mx-auto max-w-2xl">
          <Link
            href={backHref}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6b6b74] transition hover:text-[#33333b]"
          >
            <ArrowLeft className="h-4 w-4" /> 성장노트
          </Link>

          <div className="mt-3">
            <h1 className="text-2xl font-bold tracking-[-0.01em] text-[#3a2f2c]">
              🌱 {note.studentName} 성장노트
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {note.groupNames.map((name) => (
                <span
                  key={name}
                  className="rounded-full bg-[#f3eefa] px-2.5 py-1 text-xs font-medium text-[#6d5aa8]"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-2xl border border-[#efe4de] bg-[#fffdfb] px-3 py-2 text-sm">
            <Link
              href={weekHref(prevWeek)}
              className="rounded-lg px-2 py-1 text-[#6b6b74] transition hover:bg-[#f4f0ec]"
            >
              ← 이전 주
            </Link>
            <span className="font-semibold tabular-nums text-[#3a2f2c]">
              {formatKoreanDate(note.weekStart)} ~ {formatKoreanDate(note.weekEnd)}
            </span>
            {weekStart < currentWeekStart ? (
              <Link
                href={weekHref(nextWeek)}
                className="rounded-lg px-2 py-1 text-[#6b6b74] transition hover:bg-[#f4f0ec]"
              >
                다음 주 →
              </Link>
            ) : (
              <span className="px-2 py-1 text-[#d5cbc6]">다음 주 →</span>
            )}
          </div>

          <div className="mt-5 space-y-4">
            {/* 1. 이번 주의 성장 배지 */}
            <section className="rounded-3xl border border-[#e5efe8] bg-[#f6fbf8] p-5">
              <h2 className="section-title text-[#2f6d54]">이번 주의 성장 배지</h2>
              {note.badges.length === 0 ? (
                <p className="body-text mt-3 text-[#37795e]">
                  이번 주에도 새로운 성장 기록이 차곡차곡 쌓이고 있어요 🌱
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {note.badges.map((badge) => (
                    <li key={badge.type} className="flex items-start gap-3">
                      <span aria-hidden className="text-2xl leading-8">
                        {badge.emoji}
                      </span>
                      <div>
                        <div className="card-title text-[#2f6d54]">{badge.label}</div>
                        <div className="text-sm leading-5 text-[#37795e]">{badge.sentence}</div>
                        {badge.detail ? (
                          <div className="mt-0.5 text-xs tabular-nums text-[#497764]">{badge.detail}</div>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 1.5. 조금만 더! — 아깝게 놓친 성장왕 + 단어 연속 만점 예고 (없으면 섹션 없음) */}
            {note.cheers.length > 0 ? (
              <section data-growth-cheers className="rounded-3xl border border-[#f3e6c4] bg-[#fffbef] p-5">
                <h2 className="section-title text-[#8a6418]">🌟 조금만 더!</h2>
                <p className="mt-1 text-sm text-[#85692a]">
                  {note.cheersOngoing ? "이번 주가 끝나기 전에 도전해 봐요" : "다음 주에 다시 도전해 봐요"}
                </p>
                <ul className="mt-3 space-y-2">
                  {note.cheers.map((cheer) => (
                    <li key={cheer.key} data-growth-cheer={cheer.key} className="flex items-start gap-3">
                      <span aria-hidden className="text-xl leading-7">
                        {cheer.emoji}
                      </span>
                      <span className="body-text font-medium text-[#6e5016]">{cheer.text}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* 2. 이번 주의 한마디 */}
            <section className="rounded-3xl border border-[#eae2f5] bg-[#faf7ff] p-5">
              <h2 className="section-title text-[#6d5aa8]">💜 이번 주의 한마디</h2>
              <p className="body-text mt-2 font-medium text-[#4d3f7a]">
                &ldquo;{note.encouragement}&rdquo;
              </p>
            </section>

            {/* 2.5. 이번 주 선생님의 칭찬 — Teacher가 [칭찬 한표]로 직접 남긴 코멘트 원문만 */}
            {note.teacherPraises.length > 0 ? (
              <section className="rounded-3xl border border-[#f0e3ea] bg-[#fffafc] p-5">
                <h2 className="section-title text-[#9c5577]">💌 이번 주 선생님의 칭찬</h2>
                {note.teacherPraises.length === 1 ? (
                  <p className="body-text mt-2 font-medium text-[#7a4a62]">
                    &ldquo;{note.teacherPraises[0]}&rdquo;
                  </p>
                ) : (
                  <ul className="body-text mt-3 space-y-2 text-[#7a4a62]">
                    {note.teacherPraises.map((text) => (
                      <li key={text}>💜 {text}</li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}

            {/* 3. 이번 주 잘한 일 */}
            {note.goodThings.length > 0 ? (
              <section className="rounded-3xl border border-[#f2e8d9] bg-[#fffaf1] p-5">
                <h2 className="section-title text-[#8a6828]">⭐ 이번 주 잘한 일</h2>
                <ul className="body-text mt-3 space-y-2 text-[#6d5420]">
                  {note.goodThings.map((text) => (
                    <li key={text}>⭐ {text}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* 4. 숙제 — 배정 숙제가 있으면 숙제왕과 같은 기록, 없으면 일지 숙제 검사 */}
            {note.homework ? (
              <section className="rounded-3xl border border-[#efe4de] bg-[#fffdfb] p-5">
                <h2 className="section-title text-[#4d3a3a]">📚 이번 주 숙제</h2>
                <div className="mt-2 text-xl font-bold tabular-nums text-[#3a2f2c]">
                  {note.homework.completed} / {note.homework.evaluated} 완료
                </div>
                <p className="mt-1 text-sm leading-5 text-[#6b5d58]">{note.homework.sentence}</p>
              </section>
            ) : null}

            {/* 5. 시험 성장 그래프 — 이전 "📝 단어 성장"(최근 단어시험 % 나열)을 대신한다.
                초기 기간 = 이 화면의 주. 그래프 안 기간 이동은 그래프 상태라 위아래 영역의 주는 바뀌지 않는다.
                key로 화면의 주가 바뀌면 그래프 상태도 새로 시작한다. */}
            <AssessmentGrowthPanel key={weekStart} data={assessmentGrowth} retests={retestOverlay} initialAnchor={weekStart} />

            {/* 6. 출석 */}
            {note.attendance ? (
              <section className="rounded-3xl border border-[#e5efe8] bg-[#fbfdfc] p-5">
                <h2 className="section-title text-[#2f6d54]">🏫 이번 주 출석</h2>
                <div className="mt-2 text-xl font-bold tabular-nums text-[#2f6d54]">
                  {note.attendance.attended} / {note.attendance.total}
                </div>
                {note.attendance.sentence ? (
                  <p className="mt-1 text-sm leading-5 text-[#37795e]">{note.attendance.sentence}</p>
                ) : null}
              </section>
            ) : null}

            {/* 7. 선생님이 발견한 멋진 모습 */}
            {note.teacherHighlights.length > 0 ? (
              <section className="rounded-3xl border border-[#f0e3ea] bg-[#fffafc] p-5">
                <h2 className="section-title text-[#9c5577]">💜 선생님이 발견한 멋진 모습</h2>
                <ul className="mt-3 space-y-2">
                  {note.teacherHighlights.map((text) => (
                    <li key={text} className="body-text text-[#7a4a62]">
                      &ldquo;{text}&rdquo;
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* 8. 다음 주 작은 목표 */}
            {note.nextGoals.length > 0 ? (
              <section className="rounded-3xl border border-[#efe4de] bg-[#fffdfb] p-5">
                <h2 className="section-title text-[#4d3a3a]">🎯 다음 주 작은 목표</h2>
                <ul className="body-text mt-3 space-y-2 text-[#6b5d58]">
                  {note.nextGoals.map((text) => (
                    <li key={text}>• {text}</li>
                  ))}
                </ul>
              </section>
            ) : null}

            {!note.hasWeekRecords ? (
              <p className="pb-4 text-center text-sm text-[#746d68]">
                이번 주 기록이 조금씩 쌓이고 있어요 🌱
              </p>
            ) : null}
          </div>
        </div>
      </main>
    </AppShell>
  );
}
