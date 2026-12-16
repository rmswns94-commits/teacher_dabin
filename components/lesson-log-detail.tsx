import Link from "next/link";
import {
  assessmentMeta,
  assessmentOrdinals,
  assessmentPercentRaw,
  assessmentRanksOfLog,
  assessmentScale,
  formatAssessmentValue,
  lessonAssessmentsOf,
  studentScoreFor,
  type LessonAssessment,
} from "@/lib/assessments";
import { BookOpen, CheckCheck, CircleArrowRight, NotebookTabs, PencilLine } from "lucide-react";
import { parseNoteItems } from "@/lib/constants/lesson-comments";

import { DailyLogDeleteButton } from "@/components/daily-log-delete-button";
import { MixedContextList, SavedLessonSections } from "@/components/mixed-context-display";
import { dailyLogTaskTodoId, resolveDailyLogTaskDueDate } from "@/lib/daily-log-tasks";
import { AttendanceBadge, DailyLogStatusBadge, MakeupStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatKoreanDate } from "@/lib/dates";
import {
  formatHomeworkDisplay,
  homeworkAudienceLabel,
  isDerivedHomeworkMirror,
} from "@/lib/homework-assignments";
import {
  formatTextbookLinked,
  linkedContextLabel,
} from "@/lib/textbooks";
import { mergeLegacyLessonContent } from "@/lib/progress";
import {
  effortLevelLabels,
  focusLevelLabels,
  homeworkStatusLabels,
  kindnessLevelLabels,
  participationLevelLabels,
  praiseCategoryLabels,
  questionLevelLabels,
} from "@/lib/elementary";
import type { DailyLogDetail } from "@/lib/supabase/queries/daily-logs";
import type { PraiseCategory } from "@/lib/supabase/types";

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-5 border-t border-dashed border-[#f0dae2] pt-4 section-title text-[#8f5470]">
      {children}
    </div>
  );
}

// 캘린더 Master-Detail 오른쪽에 embed되는 수업 일지 상세 뷰 (읽기 전용).
// "그날 이 반에서 실제로 무엇을 했는지" 일지를 펼쳐보듯 상세하게 보여준다.
export function LessonLogDetail({
  detail,
  timeRange,
  praises = [],
}: {
  detail: DailyLogDetail;
  timeRange: string | null;
  praises?: { student_id: string; category: string; comment?: string | null }[];
}) {
  const counts = { present: 0, late: 0, early_leave: 0, absent: 0 };
  for (const log of detail.lessonLogs) {
    counts[log.attendance] += 1;
  }

  const makeupByLessonLog = new Map(
    detail.makeups
      .filter((makeup) => makeup.student_lesson_log_id)
      .map((makeup) => [makeup.student_lesson_log_id, makeup]),
  );

  // 칭찬 한표(comment)는 문장 chip으로, legacy category 칭찬은 라벨 chip으로
  // 학생 이름 옆에 표시 (기존 표기 방식)
  const praisesByStudent = new Map<string, string[]>();
  for (const praise of praises) {
    const label = praise.comment
      ? `💜 ${praise.comment}`
      : `⭐ ${praiseCategoryLabels[praise.category as PraiseCategory] ?? praise.category}`;
    praisesByStudent.set(praise.student_id, [
      ...(praisesByStudent.get(praise.student_id) ?? []),
      label,
    ]);
  }

  // 오늘 시험 목록 (추가한 순서) — 시험마다 섹션 1개. 이전 형식(단어 컬럼 + 문법/독해 객체)도 목록으로 읽는다
  const lessonAssessments = lessonAssessmentsOf(detail as { vocab_total: number | null; assessment_totals?: unknown });
  const assessmentNameOf = assessmentOrdinals(lessonAssessments);
  type ScoreSource = { vocab_correct: number | null; vocab_retest: boolean | null; assessment_results?: unknown };
  const assessmentSections = lessonAssessments
    .map((assessment) => ({
      assessment,
      name: assessmentNameOf(assessment).name,
      rows: detail.lessonLogs
        .map((lessonLog) => ({ lessonLog, result: studentScoreFor(lessonLog as ScoreSource, assessment) }))
        .filter((item) => item.result),
    }))
    .filter((section) => section.rows.length > 0);
  // 월말평가 석차 — 이 일지의 학생 기록 전체(당시 응시자)에서 맞은 개수로 자동 계산 (저장 값 아님)
  const ranksByAssessment = new Map(
    lessonAssessments
      .filter((assessment) => assessmentMeta(assessment.category).rankedByScore)
      .map((assessment) => [
        assessment.id,
        assessmentRanksOfLog(
          detail.lessonLogs.map((lessonLog) => ({
            ...(lessonLog as ScoreSource),
            student_id: lessonLog.student_id,
            class_date: detail.class_date,
            daily_log_id: detail.id,
            vocab_total: detail.vocab_total,
          })),
          assessment,
        ),
      ]),
  );
  const rankOf = (assessmentId: string, studentId: string) => ranksByAssessment.get(assessmentId)?.get(studentId) ?? null;
  // 칩 표시 (이전 형식 그대로) — 개수: "21.5/24 (90%)", 점수(월말평가 점수 입력): "92.5/100점" (%는 개수 방식만)
  const resultTextOf = (assessment: LessonAssessment, value: number) =>
    assessment.scoring === "count"
      ? `${formatAssessmentValue(value)}/${assessment.total} (${assessmentPercentRaw(value, assessment.total)}%)`
      : `${formatAssessmentValue(value)}/${assessment.total}점`;
  const scoreChipsOf = (lessonLog: unknown) =>
    lessonAssessments.flatMap((assessment) => {
      const result = studentScoreFor(lessonLog as ScoreSource, assessment);
      return result
        ? [`${assessmentNameOf(assessment).name.replace("시험", "")} ${resultTextOf(assessment, result.value)}${rankOf(assessment.id, (lessonLog as { student_id: string }).student_id) ? ` · ${rankOf(assessment.id, (lessonLog as { student_id: string }).student_id)}등` : ""}${result.retest ? " · 재시험 필요" : ""}`]
        : [];
    });
  const parentNoteRows = detail.lessonLogs.filter((log) => log.parent_note);

  const mergedProgress = mergeLegacyLessonContent(detail.default_progress, detail.lesson_content) ?? "";
  const hasPlans = Boolean(detail.next_lesson_plan) ||
    [...(detail.school_plans ?? []), ...(detail.textbook_plans ?? [])].some((item) => item.text.trim());
  // Saved task content/context is historical. Linked Todo supplies only current completion.
  const linkedById = new Map(detail.linkedTasks.map((item) => [item.id, item]));
  const savedTasks = (detail.tasks ?? []).filter((item) => item.content.trim());
  const tasks: (Omit<DailyLogDetail["linkedTasks"][number], "completed"> & { completed: boolean | null })[] = savedTasks.length > 0 ? savedTasks.map((item) => ({
    ...item,
    textbook: item.textbook ?? null,
    school: item.school ?? null,
    dueDate: resolveDailyLogTaskDueDate(item.dueDate, detail.class_date),
    text: item.content,
    completed: linkedById.get(dailyLogTaskTodoId(detail.id, item.id))?.completed ?? null,
  })) : detail.linkedTasks.length > 0 ? detail.linkedTasks : detail.task_content ? [{
    id: "legacy", text: detail.task_content, textbook: detail.task_textbook, school: null,
    dueDate: detail.task_due_date, completed: null,
  }] : [];

  return (
    <Card>
      <CardContent className="p-5">
        {/* 수업 정보 */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-lg font-semibold text-[#2d2928]">
              {detail.group?.name ?? "수업 그룹"}
            </div>
            <div className="secondary-text mt-0.5 tabular-nums text-[#7b746f]">
              {formatKoreanDate(detail.class_date, true)}
              {timeRange ? ` · ${timeRange}` : ""}
            </div>
            {detail.group ? (
              <div className="mt-1.5">
                <Link
                  href={`/groups/${detail.group.id}`}
                  className="secondary-text text-[#5c4ca8] hover:underline"
                >
                  반 보기
                </Link>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" className="gap-1.5" asChild>
              <Link href={`/daily-logs/${detail.id}/edit`}>
                <PencilLine className="h-3.5 w-3.5" /> 수정하기
              </Link>
            </Button>
            <DailyLogDeleteButton
              dailyLogId={detail.id}
              groupName={detail.group?.name ?? "수업 그룹"}
              dateLabel={formatKoreanDate(detail.class_date, true)}
              timeRange={timeRange}
            />
          </div>
        </div>

        {/* 수업 요약 — 상태 · 수업 제목 · 공통 진도 (수업 내용은 공통 진도로 통합됨) */}
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-2xl bg-[#f8f3ef] p-3.5">
            <div className="section-title text-[#8b7b77]">
              상태
            </div>
            <div className="mt-2">
              <DailyLogStatusBadge status={detail.status} />
            </div>
          </div>
          <div className="rounded-2xl bg-[#f5f2ff] p-3.5">
            <div className="section-title text-[#8b7b77]">
              수업 제목
            </div>
            <div className="body-text mt-1.5 font-medium text-[#2a2323]">
              {detail.title || "입력된 제목이 없어요."}
            </div>
          </div>
          <div className="rounded-2xl bg-[#edf9f3] p-3.5">
            <div className="flex items-center gap-1.5 section-title text-[#3e7d6b]">
              <BookOpen className="h-3.5 w-3.5" aria-hidden /> 공통 진도
            </div>
            <div className="mt-1.5 min-w-0 text-[#2a2323]">
              <SavedLessonSections school={detail.school_progress} textbook={detail.textbook_progress}
                raw={mergedProgress || (!(detail.school_progress?.length || detail.textbook_progress?.length) ? "기록된 진도가 없어요." : "")} />
            </div>
          </div>
        </div>

        {detail.homework || hasPlans || detail.homeworkAssignments.length > 0 || tasks.length > 0 ? (
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {detail.homeworkAssignments.length > 0 ? (
              // 오늘 숙제(구조화) — 완료일 오름차순, 원문 전체(줄바꿈 보존, truncate 없음)
              <div className="rounded-2xl bg-[#fdf6ec] p-3.5">
                <div className="flex items-center gap-1.5 section-title text-[#94702f]">
                  <NotebookTabs className="h-3.5 w-3.5" aria-hidden /> 오늘 숙제
                  <span className="secondary-text font-normal text-[#ad8c53]">
                    · {detail.homeworkAssignments.length}개
                  </span>
                </div>
                {/* 목록형 preview: 7개 초과면 접기 — 개수 표시(N개)는 전체 기준 그대로 */}
                <div className="mt-1.5">
                <MixedContextList items={detail.homeworkAssignments} expandable renderItem={(hw) => (
                    <div key={hw.id} className="min-w-0">
                      <div className="text-sm font-semibold text-[#ad8c53]">
                        {formatKoreanDate(hw.due_date)}까지
                      </div>
                      {/* 대상(공통/학생) + 교재·학교 context — 공용 formatter 하나로 조립 */}
                      <div className="body-text mt-0.5 whitespace-pre-wrap break-words text-[#5c4a2e]">
                        {formatHomeworkDisplay({
                          audienceLabel: homeworkAudienceLabel(hw.assignedStudentName),
                          contextLabel: linkedContextLabel(hw),
                          content: hw.content,
                        })}
                      </div>
                    </div>
                  )} />
                </div>
              </div>
            ) : null}
            {detail.homework &&
            // 구조화 숙제의 파생 mirror 텍스트는 중복이라 숨긴다 (진짜 legacy 메모만 표시).
            // 대상 라벨이 없던 옛 mirror 형식도 인식한다 — 과거 일지에 중복 블록이 생기지 않게.
            !isDerivedHomeworkMirror(
              detail.homework,
              detail.homeworkAssignments.map((hw) => ({
                content: hw.content,
                dueDate: hw.due_date,
                textbook: hw.textbook,
                school: hw.school,
                // 저장 mirror가 학년 라벨까지 포함하므로 같은 기준으로 재구성해야 일치한다
                grade: hw.grade ?? null,
                assignedStudentName: hw.assignedStudentName,
              })),
            ) ? (
              <div className="rounded-2xl bg-[#fdf6ec] p-3.5">
                <div className="flex items-center gap-1.5 section-title text-[#94702f]">
                  <NotebookTabs className="h-3.5 w-3.5" aria-hidden />
                  {detail.homeworkAssignments.length > 0 ? "숙제 메모" : "오늘 숙제"}
                  {detail.homework_due_date ? (
                    <span className="secondary-text font-normal text-[#ad8c53]">· {formatKoreanDate(detail.homework_due_date)}</span>
                  ) : null}
                </div>
                <div className="body-text mt-1.5 whitespace-pre-line text-[#5c4a2e]">
                  {detail.homework}
                </div>
              </div>
            ) : null}
            {hasPlans ? (
              <div className="rounded-2xl bg-[#eef7f2] p-3.5">
                <div className="flex items-center gap-1.5 section-title text-[#3e7d6b]">
                  <CircleArrowRight className="h-3.5 w-3.5" aria-hidden /> 다음 수업 계획
                  {detail.next_plan_date ? (
                    <span className="secondary-text font-normal text-[#5f9683]">· {formatKoreanDate(detail.next_plan_date)}</span>
                  ) : null}
                </div>
                <div className="mt-1.5 min-w-0 text-[#33473f]">
                  <SavedLessonSections school={detail.school_plans} textbook={detail.textbook_plans} raw={detail.next_lesson_plan} />
                </div>
              </div>
            ) : null}
            {tasks.length > 0 ? (
              // 저장된 할 일 내용/context + 연결된 Todo의 완료 상태 (조회만, 복제 없음)
              <div className="rounded-2xl bg-[#f5f1fb] p-3.5">
                <div className="flex items-center gap-1.5 section-title text-[#5d4ba5]">
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden /> 해야 할 일
                  <span className="secondary-text font-normal text-[#8a7ba8]">
                    · {tasks.length}개
                  </span>
                </div>
                <div className="mt-1.5">
                <MixedContextList items={tasks} expandable renderItem={(task) => (
                    <div key={task.id} className="min-w-0">
                      <div className="secondary-text flex flex-wrap items-center gap-1.5 text-[#8a7ba8]">
                        {task.dueDate ? (
                          <span className="tabular-nums">{formatKoreanDate(task.dueDate)}</span>
                        ) : null}
                        {task.completed !== null ? <span
                          className={
                            task.completed
                              ? "rounded-full bg-[#e4f4ec] px-2 py-0.5 text-[#3d7f64]"
                              : "rounded-full bg-[#f0eae4] px-2 py-0.5 text-[#8a7b77]"
                          }
                        >
                          {task.completed ? "완료됨" : "미완료"}
                        </span> : null}
                      </div>
                      <div className="body-text mt-0.5 whitespace-pre-wrap break-words text-[#4a4160]">
                        {formatTextbookLinked(linkedContextLabel(task), task.text)}
                      </div>
                    </div>
                  )} />
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {detail.memo ? (
          <div className="body-text mt-3 whitespace-pre-wrap break-words rounded-2xl bg-[#f8f3ef] p-3.5 text-[#564d4d]">
            <span className="font-semibold text-[#4d3a3a]">수업 메모</span> · {detail.memo}
          </div>
        ) : null}

        {/* 수업 회고 (강사 전용 화면이므로 노출 무방) — 값 있는 항목만 */}
        {detail.reflection_good || detail.reflection_hard || detail.reflection_next ? (
          <div className="mt-3 rounded-2xl bg-[#f5f2ff] p-3.5">
            <div className="section-title text-[#6d5aa8]">
              오늘 수업 회고
            </div>
            <div className="body-text mt-1.5 space-y-1.5 text-[#4a4160]">
              {detail.reflection_good ? (
                <div>
                  <span className="font-medium text-[#3e7d6b]">잘된 점</span> ·{" "}
                  <span className="whitespace-pre-line">{detail.reflection_good}</span>
                </div>
              ) : null}
              {detail.reflection_hard ? (
                <div>
                  <span className="font-medium text-[#8a5d52]">아쉬웠던 점</span> ·{" "}
                  <span className="whitespace-pre-line">{detail.reflection_hard}</span>
                </div>
              ) : null}
              {detail.reflection_next ? (
                <div>
                  <span className="font-medium text-[#5c4ca8]">다음에 다르게</span> ·{" "}
                  <span className="whitespace-pre-line">{detail.reflection_next}</span>
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* 출결 + 학생별 기록 */}
        <SectionHeading>출결 · 학생 기록</SectionHeading>
        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
          <span className="rounded-full bg-[#e4f4ec] px-2 py-1 tabular-nums text-[#3d7f64]">출석 {counts.present}</span>
          <span className="rounded-full bg-[#fdf3e4] px-2 py-1 tabular-nums text-[#94702f]">지각 {counts.late}</span>
          <span className="rounded-full bg-[#f3eefc] px-2 py-1 tabular-nums text-[#614ea7]">조퇴 {counts.early_leave}</span>
          <span className="rounded-full bg-[#f9e7e5] px-2 py-1 tabular-nums text-[#a26660]">결석 {counts.absent}</span>
        </div>

        <div className="mt-2 divide-y divide-dashed divide-[#f4e2e8]">
          {detail.lessonLogs.map((lessonLog) => {
            const makeup = makeupByLessonLog.get(lessonLog.id);
            const studentPraises = lessonLog.student
              ? (praisesByStudent.get(lessonLog.student.id) ?? [])
              : [];

            return (
              <div key={lessonLog.id} className="py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-semibold text-[#2d2928]">
                    {lessonLog.student?.name ?? "학생"}
                  </span>
                  <AttendanceBadge status={lessonLog.attendance} />
                  {studentPraises.map((label, praiseIndex) => (
                    <span
                      key={`${label}-${praiseIndex}`}
                      className="rounded-full bg-[#fdf3e4] px-1.5 py-0.5 text-xs text-[#8a6828]"
                    >
                      {label}
                    </span>
                  ))}
                </div>

                {/* 출결 사유 — 지각/조퇴/결석에 사유가 있을 때만 (없으면 줄 자체를 만들지 않는다) */}
                {lessonLog.attendance !== "present" && lessonLog.attendance_reason ? (
                  <div className="secondary-text mt-1 whitespace-pre-wrap break-words text-[#564d4d]">
                    <span className="font-semibold text-[#8a7b77]">사유 </span>
                    {lessonLog.attendance_reason}
                  </div>
                ) : null}

                {typeof lessonLog.online_review_completed === "boolean" ? (
                  <div className="secondary-text mt-1 text-[#564d4d]">
                    온라인 복습 {lessonLog.online_review_completed ? "완료" : "미완료"}
                  </div>
                ) : null}
                {lessonLog.attendance === "absent" ? (
                  <div className="body-text mt-1.5 rounded-xl bg-[#fff5f2] p-2.5 text-[#8a5d52]">
                    {/* Teacher가 입력한 줄바꿈 그대로 전체 표시 (truncate/clamp 없음) */}
                    <div className="whitespace-pre-line break-words">
                      놓친 진도: {makeup?.missed_progress || "기록 없음"}
                    </div>
                    {makeup ? (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <MakeupStatusBadge status={makeup.status} />
                        {makeup.status === "required" ? <span>보충 일정 미정</span> : null}
                        {makeup.status === "scheduled" ? (
                          <span className="tabular-nums">
                            보충 예정 {formatKoreanDate(makeup.scheduled_date)}
                            {makeup.start_time ? ` ${makeup.start_time.slice(0, 5)}` : ""}
                          </span>
                        ) : null}
                        {makeup.status === "completed" ? (
                          <span>{formatKoreanDate(makeup.completed_date)} 보충 완료</span>
                        ) : null}
                      </div>
                    ) : (
                      <div className="mt-1">보충 없이 넘어가기로 했어요.</div>
                    )}
                  </div>
                ) : (
                  <div className="secondary-text mt-1 space-y-0.5">
                    {lessonLog.progress ? (
                      <div className="whitespace-pre-line break-words text-[#564d4d]">진도 · {lessonLog.progress}</div>
                    ) : null}
                    {lessonLog.homework_status ||
                    scoreChipsOf(lessonLog).length > 0 ||
                    lessonLog.focus_level ||
                    lessonLog.participation_level ? (
                      <div className="tabular-nums text-[#564d4d]">
                        {[
                          lessonLog.homework_status
                            ? `숙제 ${homeworkStatusLabels[lessonLog.homework_status]}`
                            : null,
                          ...scoreChipsOf(lessonLog),
                          lessonLog.focus_level ? `집중 ${focusLevelLabels[lessonLog.focus_level]}` : null,
                          lessonLog.participation_level
                            ? `참여 ${participationLevelLabels[lessonLog.participation_level]}`
                            : null,
                          lessonLog.question_level
                            ? `질문 ${questionLevelLabels[lessonLog.question_level]}`
                            : null,
                          lessonLog.kindness_level
                            ? `배려 ${kindnessLevelLabels[lessonLog.kindness_level]}`
                            : null,
                          lessonLog.effort_level
                            ? `노력 ${effortLevelLabels[lessonLog.effort_level]}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </div>
                    ) : null}
                    {lessonLog.strengths ? (
                      <div className="text-[#3d6d58]">잘한 점 · {lessonLog.strengths}</div>
                    ) : null}
                    {lessonLog.improvements ? (
                      <div className="text-[#8a5d52]">보완 · {parseNoteItems(lessonLog.improvements).join(" · ")}</div>
                    ) : null}
                    {lessonLog.memo ? (
                      <div className="whitespace-pre-line break-words text-[#8a7b77]">메모 · {lessonLog.memo}</div>
                    ) : null}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* 오늘 시험 (기록이 있는 시험만, 추가한 순서) — 같은 종류가 여러 개면 번호로 구분 */}
        {assessmentSections.map((section) => (
          <div
            key={section.assessment.id}
            data-assessment-section={section.assessment.id}
            data-assessment-category={section.assessment.category}
          >
            <SectionHeading>
              {section.name} · {assessmentScale(section.assessment).scaleText}
            </SectionHeading>
            <div className="mt-2 space-y-1">
              {section.rows.map(({ lessonLog, result }) => (
                <div
                  key={`${section.assessment.id}-${lessonLog.id}`}
                  className="secondary-text flex flex-wrap items-center gap-2 rounded-xl bg-[#f8f6fc] px-3 py-1.5 tabular-nums"
                >
                  <span className="w-16 truncate font-medium text-[#2d2928]">{lessonLog.student?.name ?? "학생"}</span>
                  <span className="text-[#564d4d]">
                    {assessmentScale(section.assessment).fraction(formatAssessmentValue(result!.value))}
                  </span>
                  {section.assessment.scoring === "count" ? (
                    <span className="text-[#54479c]">{assessmentPercentRaw(result!.value, section.assessment.total)}%</span>
                  ) : null}
                  {rankOf(section.assessment.id, lessonLog.student_id) ? (
                    <span className="rounded-full bg-[#fdf6e0] px-1.5 py-0.5 text-xs font-semibold text-[#8a6a25]" data-assessment-rank-chip>
                      {rankOf(section.assessment.id, lessonLog.student_id)}등
                    </span>
                  ) : null}
                  {result!.retest ? (
                    <span className="rounded-full bg-[#efe8fb] px-1.5 py-0.5 text-xs text-[#5d4ba5]">재시험 필요</span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ))}

        {/* 학부모 전달 (기록이 있는 날만) */}
        {parentNoteRows.length > 0 ? (
          <>
            <SectionHeading>학부모 전달</SectionHeading>
            <div className="mt-2 space-y-1.5">
              {parentNoteRows.map((lessonLog) => (
                <div
                  key={`parent-${lessonLog.id}`}
                  className="secondary-text rounded-xl bg-[#fff5f2] px-3 py-2"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="font-medium text-[#8a5d52]">
                      {lessonLog.student?.name ?? "학생"}
                    </span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-xs ${
                        lessonLog.parent_note_status === "completed"
                          ? "bg-[#e4f4ec] text-[#3d7f64]"
                          : "bg-[#f9e7e5] text-[#a25a54]"
                      }`}
                    >
                      {lessonLog.parent_note_status === "completed" ? "전달 완료" : "전달 필요"}
                    </span>
                  </div>
                  <div className="mt-0.5 whitespace-pre-line text-[#564d4d]">{lessonLog.parent_note}</div>
                </div>
              ))}
            </div>
          </>
        ) : null}

      </CardContent>
    </Card>
  );
}
