import Link from "next/link";
import { Suspense } from "react";
import {
  BookCheck,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CirclePlay,
  Clock3,
  FastForward,
  FileText,
  GraduationCap,
  ListTodo,
  NotebookPen,
  UserCheck,
} from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { ClassBriefing, ClassBriefingSkeleton, loadClassBriefingData } from "@/components/class-briefing";
import { HeroQuickChecks } from "@/components/hero-quick-checks";
import { TodayRefresher } from "@/components/today-refresher";
import { Doodle, Tape } from "@/components/doodle";
import { EncouragementCard } from "@/components/encouragement-card";
import { ClassStatusPanel } from "@/components/current-class-remaining";
import { NextClassCountdown } from "@/components/next-class-countdown";
import { DailyLogStatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { addDaysStr, dayOfWeekOf, daysBetween } from "@/lib/calendar";
import { formatKoreanDate, formatShortDateWithWeekday, todayDateString } from "@/lib/dates";
import { groupIconOf } from "@/lib/group-icons";
import { getKoreanHolidaysInRange } from "@/lib/korean-holidays";
import { DashboardTodoCard } from "@/components/dashboard-todo-card";
import { ExamPeriodMark } from "@/components/exam-period-mark";
import { ExpandableList } from "@/components/expandable-list";
import { activePreparationItems, isCompletedToday } from "@/lib/preparation";
import { formatTextbookLinked, linkedContextLabel } from "@/lib/textbooks";
import { currentEpochMs } from "@/lib/todo-window";
import { getUpcomingExamEvents } from "@/lib/supabase/queries/calendar-events";
import {
  DAY_LABELS,
  formatTimeRange,
  getDayClassWindows,
  getScheduleOverview,
  occurrenceKey,
  previousLessonSourceCutoff,
  type ClassOccurrence,
} from "@/lib/schedule";
import { buildScheduleExceptionIndex } from "@/lib/schedule-exceptions";
import { getAcademyClosuresInRange } from "@/lib/supabase/queries/academy-closures";
import { getScheduleExceptionsInRange } from "@/lib/supabase/queries/schedule-exceptions";
import { getSupplementsInRange } from "@/lib/supabase/queries/supplements";
import { deriveUnfinishedLogCandidates } from "@/lib/unfinished-logs";
import { CancelledClassNotice } from "@/components/cancelled-class-notice";
import { UnfinishedLogCard } from "@/components/unfinished-log-card";
import { getDisplayName } from "@/lib/supabase/auth";
import { getDashboardOverview, getDashboardStats } from "@/lib/supabase/queries/dashboard";
import { getCurrentUserGroups } from "@/lib/supabase/queries/groups";
import { getTodayScheduledMakeups } from "@/lib/supabase/queries/makeups";
import { TodayMakeupsCard } from "@/components/today-makeups-card";
import { getDueWeaknessesForCurrentUser } from "@/lib/supabase/queries/weaknesses";
import { weaknessCategoryLabels } from "@/lib/validation/weakness";
import type { PreparationItem } from "@/lib/supabase/types";
import { getCurrentUserSchedulesWithGroup, type ScheduleGroupInfo } from "@/lib/supabase/queries/schedules";
import { getServerUser } from "@/lib/supabase/server";

// 시험 D-day 노출 윈도우 (오늘 포함 D-30까지 — 시험 안내 전용, To Do와 무관)
const EXAM_DISPLAY_DAYS = 30;

// 현재/다음 수업 탐색 범위(일) — 1회 예외 조회 범위와 동일하게 맞춘다
const SCHEDULE_HORIZON_DAYS = 7;

// 대시보드 카드 공통 톤 — 시안(라벤더빛 단일 열): 더 둥근 모서리 + 연보라 테두리 + 아주 옅은 그림자.
// 다른 화면의 Card 기본값은 건드리지 않는다 (이 페이지에서만 className으로 덮어씀).
const DASH_CARD = "rounded-3xl border-[#ece6f2] bg-white shadow-[0_2px_12px_rgba(90,70,120,0.06)]";

// 시험 일정 제목에서 학교 이름 추출 (예: "문경중학교 기말시험" → 문경중학교, "한울중 시험" → 한울중).
// 확신할 수 없으면 null을 돌려주고 카드에는 일정 제목을 그대로 쓴다 — 이름을 지어내지 않는다.
function extractSchoolName(title: string) {
  const tokens = title.split(/[\s·,\-()[\]/]+/).filter(Boolean);

  const fullName = tokens.find((token) => /(초등학교|중학교|고등학교|학교)$/.test(token));
  if (fullName) {
    return fullName;
  }

  // "문경중" · "가산고" 같은 축약 표기 (시험/고사 단어 자체는 제외)
  return (
    tokens.find(
      (token) =>
        token.length >= 2 &&
        !token.includes("시험") &&
        !token.includes("고사") &&
        /^[가-힣]+(초|중|고)$/.test(token),
    ) ?? null
  );
}

function occurrenceDateLabel(occ: ClassOccurrence<ScheduleGroupInfo>) {
  if (occ.daysFromNow === 0) {
    return "오늘";
  }

  if (occ.daysFromNow === 1) {
    return "내일";
  }

  return formatKoreanDate(occ.date, true);
}

export default async function DashboardPage() {
  const user = await getServerUser();
  const today = todayDateString();
  const [
    stats,
    overview,
    schedules,
    examEvents,
    allGroups,
    dueWeaknesses,
    todayMakeups,
    scheduleExceptions,
    academyClosures,
    supplements,
    publicHolidays,
  ] = await Promise.all([
    getDashboardStats(),
    getDashboardOverview(),
    getCurrentUserSchedulesWithGroup(),
    // '시험' 일정은 D-day 30일 전부터 카드로 보여준다 (진행 중 포함)
    getUpcomingExamEvents(today, addDaysStr(today, EXAM_DISPLAY_DAYS)),
    // 다음 수업 계획 To Do(전체 그룹의 dated 준비 항목) 계산용 — group/icon batch, N+1 없음
    getCurrentUserGroups(),
    // 복습 큐: due 지난 active 약점만 batch 1쿼리 (학생별 쿼리 금지)
    getDueWeaknessesForCurrentUser(today, 6),
    // 오늘 보충 수업 카드 — 학생/원래 반까지 embed한 1쿼리 (보충 건마다 조회하지 않는다)
    getTodayScheduledMakeups(today),
    // 정규수업 1회 예외(휴강/시간 변경) — 오늘~다음 수업 탐색 범위 1쿼리 (schedule마다 조회 금지)
    getScheduleExceptionsInRange(today, addDaysStr(today, SCHEDULE_HORIZON_DAYS)),
    // 학원 전체 휴강일 — 같은 범위 1쿼리 (수업마다 "이 날 휴강인가?"를 묻지 않는다)
    getAcademyClosuresInRange(today, addDaysStr(today, SCHEDULE_HORIZON_DAYS)),
    // 보강(1회성 그룹 수업) — 같은 범위 1쿼리
    getSupplementsInRange(today, addDaysStr(today, SCHEDULE_HORIZON_DAYS)),
    // 대한민국 공휴일 — DB가 아니라 달력 사실(연 단위 로컬 조회)
    getKoreanHolidaysInRange(today, addDaysStr(today, SCHEDULE_HORIZON_DAYS)),
  ]);
  const exceptionMap = buildScheduleExceptionIndex(
    scheduleExceptions,
    academyClosures,
    supplements,
    publicHolidays,
  );
  const displayName = getDisplayName(user);

  const upcomingExams = examEvents.map((event) => {
    const inPeriod = event.start_date <= today && today <= event.end_date;
    const dday = daysBetween(today, event.start_date);

    return {
      id: event.id,
      school: extractSchoolName(event.title),
      title: event.title,
      groupId: event.group_id ?? null,
      groupName: event.group?.name ?? null,
      dateLabel:
        event.end_date > event.start_date
          ? `${formatKoreanDate(event.start_date, true)} ~ ${formatKoreanDate(event.end_date)}`
          : formatKoreanDate(event.start_date, true),
      badge: inPeriod ? "시험 기간 중" : dday === 0 ? "D-DAY" : `D-${dday}`,
      inPeriod,
    };
  });

  const slots = schedules
    .filter((row) => row.group)
    .map((row) => ({ schedule: row, group: row.group! }));
  // 1회 예외 반영: 휴강 occurrence는 현재/다음/끝난 수업 어디에도 나타나지 않고,
  // 시간 변경은 effective start/end로 정렬·판정된다 (class-end lock도 이 endEpoch를 쓴다).
  // 보강은 반복 시간표가 없는 반에도 붙을 수 있어, 그런 반의 정보는 slots에 없다 — 전체 그룹에서 찾는다
  const groupsById = new Map<string, ScheduleGroupInfo>(
    allGroups.map((group) => [
      group.id,
      {
        id: group.id,
        name: group.name,
        grade: group.grade,
        archived: group.archived,
        is_exam_period: Boolean(group.is_exam_period),
      },
    ]),
  );
  const scheduleOverview = getScheduleOverview(
    slots,
    new Date(),
    SCHEDULE_HORIZON_DAYS,
    exceptionMap,
    groupsById,
  );
  const hero = scheduleOverview.current ?? scheduleOverview.next;
  const followUp = scheduleOverview.current ? scheduleOverview.next : scheduleOverview.nextAfter;
  const isCurrentClass = Boolean(scheduleOverview.current);
  const allDoneToday =
    !scheduleOverview.current &&
    scheduleOverview.endedToday.length > 0 &&
    (!scheduleOverview.next || scheduleOverview.next.daysFromNow > 0);

  // 같은 페이지에서 이미 받은 allGroups에서 찾는다 — schedules embed로 preparation_items
  // jsonb를 중복 전송하지 않기 위해 (스케줄 쿼리는 모든 페이지의 AppShell에서도 돈다)
  const focusGroup = hero ? allGroups.find((group) => group.id === hero.group.id) ?? null : null;

  // 수업 카드의 "(시험)" 표시 — 이미 받은 allGroups의 is_exam_period를 그대로 본다
  // (그룹 metadata라 시각과 무관, 추가 쿼리/타이머 없음). occurrence마다 자기 그룹을
  // 조회하므로 수업이 바뀌면 이전 그룹의 상태가 남지 않는다.
  const examPeriodByGroupId = new Map(allGroups.map((group) => [group.id, group.is_exam_period]));
  const isExamPeriodGroup = (groupId: string) => examPeriodByGroupId.get(groupId) ?? false;

  // 오늘의 실제 수업 occurrence 전부 (start ASC) — 수업 브리핑 카드의 이전/다음 탐색·자동 전환 source.
  // 같은 resolver(getScheduleOverview)의 결과라 휴강/학원 휴강/공휴일 휴강/이동 source는 이미 빠져 있고,
  // 이동 destination·보강·공휴일 정상수업 override·시간 변경은 실제 시각으로 들어 있다.
  const todayOccurrences = scheduleOverview.todayOccurrences;
  const renderNow = currentEpochMs();

  // 직전 수업 데이터(오늘 수업 계획/지난 숙제/브리핑) source cutoff — Final Save 시점이 아니라
  // "occurrence가 끝났는가" 기준(previousLessonSourceCutoff). 브리핑 본문은 아직 끝나지 않은 오늘
  // occurrence에만 보이고(끝난 수업은 마무리 모드), 그런 occurrence의 cutoff는 전부 오늘 날짜라
  // 첫 미종료 occurrence 기준 cutoff 하나를 오늘 브리핑 batch 전체에 쓴다. 오늘 일지를 수업 전에
  // 미리 완료해도 그 그룹의 수업 종료 전에는 직전 수업이 그대로 고정된다 (class-end lock 그대로 —
  // 종료 후 다음 occurrence(내일 등)에서는 오늘 일지가 lesson_date < cutoff를 만족해 새 previous source).
  const briefingAnchor = todayOccurrences.find((occ) => renderNow < occ.endEpoch) ?? null;
  const previousBefore = briefingAnchor ? previousLessonSourceCutoff(briefingAnchor, renderNow) : today;

  // To do list는 read-only summary: 수업 그룹 상세에서 Teacher가 실제 등록한
  // preparation_items만 보여준다 (Dashboard 직접 입력/추천 생성 없음).
  // 수동 체크리스트만 (날짜 있는 다음 수업 계획 항목은 아래 섹션에서 due 날짜에 노출)
  const prepItems = activePreparationItems(focusGroup?.preparation_items).filter(
    (item) => !item.dueDate,
  );

  // 그룹별 오늘 수업 window — schedules를 이미 갖고 있어 추가 쿼리 없음 (N+1 금지).
  // 하루 여러 slot이면 [가장 이른 시작, 가장 늦은 종료) 합집합을 쓴다.
  // 1회 예외 반영 — 휴강인 수업은 window 자체가 없어 To Do 노출/미작성 알림 대상에서 빠지고,
  // 시간 변경은 변경된 시각이 window가 된다 (canonical helper 하나만 사용).
  const todayWindowByGroup = getDayClassWindows(schedules, today, exceptionMap);

  // 날짜 있는 To Do(다음 수업 계획 연동 + 직접 등록 dated 항목): due가 "오늘"인 것만 후보로 (노출 시각은 client에서
  // 수업 window 기준 판단 — 수업 종료 후엔 숨기고, DB row는 그대로 둔다).
  // 시험 일정과는 무관 (source = daily_log_next_plan/daily_log_homework 항목).
  const duePlanItems = allGroups
    .flatMap((planGroup) =>
      (activePreparationItems(planGroup.preparation_items) as PreparationItem[])
        .filter(
          (item) =>
            Boolean(item.dueDate) &&
            item.dueDate === today &&
            // 완료된 항목은 오늘(KST) 완료한 것만 취소선으로 유지 (legacy 완료 이력 제외)
            (!item.completed || isCompletedToday(item, today)),
        )
        .map((item) => ({ planGroup, item })),
    )
    .sort((a, b) => {
      const windowA = todayWindowByGroup.get(a.planGroup.id)?.start ?? "99:99";
      const windowB = todayWindowByGroup.get(b.planGroup.id)?.start ?? "99:99";
      return windowA.localeCompare(windowB);
    });

  const heroTodayLog = hero
    ? overview.todayLogs.find((log) => log.group_id === hero.group.id)
    : undefined;
  // 빠른 실행(출결/진도/수업일지)의 공용 목적지 — 하나의 resolver만 쓴다.
  // 오늘 이 그룹 일지가 있으면 그 일지 수정 화면(draft/완료 모두 기존 정책 그대로),
  // 없으면 그룹+오늘 날짜가 지정된 새 작성 화면 (기존 "수업일지 열기" CTA와 동일 규칙).
  // 출결/진도는 같은 주소에 hash만 붙여 섹션 위치만 다르다 — 별도 판별 로직 없음.
  const heroLogHref = hero
    ? heroTodayLog
      ? `/daily-logs/${heroTodayLog.id}/edit`
      : `/daily-logs/new?groupId=${hero.group.id}&date=${today}`
    : null;

  // 오늘 휴강된 수업 안내 — "원래 이 시간에 수업이 있었다"는 사실만 알린다.
  // 실제 수업이 아니므로 현재 수업/다음 수업/To Do window/미작성 알림 어디에도 들어가지 않는다.
  // 표시 여부(지금이 원래 수업 시간인가)는 카드가 local clock으로 판단한다 — 추가 쿼리 0.
  const cancelledRows = scheduleOverview.cancelledToday.map((occ) => ({
    groupId: occ.group.id,
    groupName: occ.group.name,
    groupIcon: groupIconOf(allGroups.find((group) => group.id === occ.group.id)?.icon),
    timeLabel: formatTimeRange(occ.startTime, occ.endTime),
    startEpoch: occ.startEpoch,
    endEpoch: occ.endEpoch,
    reason: occ.reason,
    // 옮긴 날짜/시각은 저장된 구조화 값에서 만든다 (화면 문구를 다시 파싱하지 않는다)
    movedLabel: occ.movedToDate ? formatShortDateWithWeekday(occ.movedToDate) : null,
    holidayLabel: occ.holidayNames?.[0] ?? null,
  }));

  // 마무리가 필요한 수업(미작성 수업일지 알림) 후보 — 오늘(KST) 요일 schedule이 있는
  // active 그룹 전부를 서버가 파생해 내려보내고, "수업이 끝났는가"는 카드(client)가
  // 현재 시각으로 판정한다: 페이지를 열어둔 채 종료 시각이 지나면 F5/DB polling 없이 나타난다.
  // - 데이터는 전부 이미 가진 것 재사용: todayWindowByGroup(schedules) + overview.todayLogs
  //   batch + allGroups — 그룹별 추가 쿼리 0 (N+1 없음).
  // - Finalized(completed)만 작성 완료: 여기서 제외. Draft는 미작성 → [이어쓰기]로 그 draft를,
  //   일지 없음 → [작성하기]로 새 작성을 연다 — 빠른 실행(heroLogHref)과 같은 resolver 규칙.
  // - 오늘 일지 조회가 실패했으면 후보를 비운다 (전부 미작성 false alarm 금지).
  // - 보충 수업(Makeup)은 대상이 아니다 — 정규 schedule 그룹만. class-end lock/브리핑
  //   resolver(previousLessonSourceCutoff)와는 무관한 별도 파생 표시.
  const unfinishedLogRows = deriveUnfinishedLogCandidates({
    today,
    windowsByGroup: todayWindowByGroup,
    todayLogs: overview.todayLogs,
    groups: allGroups,
    todayLogsFailed: overview.todayLogsFailed,
  });

  // 수업 브리핑 카드(Smart Briefing) 입력 — occurrence마다 이미 가진 데이터만 조립한다:
  // 그룹 metadata(allGroups: 아이콘/준비 항목/시험 기간), 시험 D-day(upcomingExams),
  // 오늘 일지 batch(overview.todayLogs — canonical identity user+group+오늘, Finalized 판정과
  // 마무리 체크리스트 source). occurrence/탐색별 추가 쿼리 0.
  const briefingOccurrences = todayOccurrences.map((occ) => {
    const group = allGroups.find((item) => item.id === occ.group.id) ?? null;
    const log = overview.todayLogs.find((item) => item.group_id === occ.group.id) ?? null;
    return {
      key: occurrenceKey(occ),
      groupId: occ.group.id,
      groupName: occ.group.name,
      groupIcon: group?.icon ?? null,
      examPeriod: isExamPeriodGroup(occ.group.id),
      source: occ.source,
      startTime: occ.startTime,
      endTime: occ.endTime,
      startEpoch: occ.startEpoch,
      endEpoch: occ.endEpoch,
      exams: upcomingExams
        .filter((exam) => exam.groupId === occ.group.id)
        .map((exam) => ({ id: exam.id, title: exam.title, badge: exam.badge })),
      prepTexts: activePreparationItems(group?.preparation_items)
        .filter((item) => !item.completed && (!item.dueDate || item.dueDate <= today))
        .map((item) => formatTextbookLinked(linkedContextLabel(item), item.text)),
      log: log
        ? { id: log.id, status: log.status, completeness: log.completeness, lessonRows: log.lessonRows }
        : null,
    };
  });
  // 브리핑 batch + autosave 존재 여부 — 여기서 한 번 시작해 hero 빠른 실행(출결/숙제 확인)과 브리핑 카드가
  // 같은 promise를 기다린다 (Suspense 안에서 await — hero 첫 렌더는 막지 않고, 중복 조회 0).
  const briefingLoaded =
    briefingOccurrences.length > 0
      ? loadClassBriefingData({ occurrences: briefingOccurrences, today, previousBefore })
      : null;
  // hero가 실제 현재 수업이면 그 occurrence(브리핑 카드와 같은 key) — 빠른 체크 Dialog의 identity source
  const heroOccurrence =
    scheduleOverview.current && briefingLoaded
      ? briefingOccurrences.find((occ) => occ.key === occurrenceKey(scheduleOverview.current!)) ?? null
      : null;
  const wrapUpOccurrences = todayOccurrences.map((occ) => ({
    key: occurrenceKey(occ),
    groupId: occ.group.id,
    startEpoch: occ.startEpoch,
    endEpoch: occ.endEpoch,
  }));

  const draftToday = overview.todayLogs.filter((log) => log.status === "draft");

  // 밀린 일에는 실제 미완료 업무(작성 중 일지)만 — 보충 수업 관련 항목(일정 미정/오늘 예정)은
  // Makeup row를 synthetic item으로 변환하던 표시였고 이제 넣지 않는다 (문자열 필터가 아니라
  // 변환 자체를 제거 — Makeup 데이터/workflow는 보충 수업 탭·사이드바 badge에서 기존 그대로).
  const backlog = draftToday.map((log) => ({
    key: `draft-${log.id}`,
    href: `/daily-logs/${log.id}/edit`,
    title: `${log.group?.name ?? "수업"} 일지 마저 작성하기`,
    badge: "작성 중",
    badgeClass: "bg-[#fdf3e4] text-[#8b6725]",
  }));

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
        <div className="mx-auto w-full max-w-[1150px]">
          {/* 자정이 지나거나 PWA가 복귀하면 새 날짜 기준으로 갱신 — CTA의 date=오늘 링크가
              어제 날짜로 남지 않게 한다 (오늘 할 일 페이지와 같은 공용 컴포넌트) */}
          <TodayRefresher />
          {/* 오늘의 한마디 — 페이지 맨 위, 상단 바(강사 일지 Beta · 이번 주 보기 · 오늘 수업 기록하기)보다 먼저 */}
          <div className="mb-6">
            <EncouragementCard />
          </div>
          {/* 상단 바 — 시안의 "☰ 강사 일지 Beta | 이번 주 보기 · 오늘 수업 기록하기".
              브랜드는 lg+ 에서만 (모바일/iPad 세로는 사이드바의 고정 상단 바가 이미 같은 브랜드를 보여준다). */}
          <div
            className="mb-6 flex items-center gap-3 lg:rounded-3xl lg:border lg:border-[#ece6f2] lg:bg-white lg:px-4 lg:py-2.5 lg:shadow-[0_2px_12px_rgba(90,70,120,0.06)]"
            data-dashboard-topbar
          >
            <div className="hidden items-center gap-2 lg:flex">
              <span className="card-title whitespace-nowrap text-[#232327]">강사 일지</span>
              <span className="rounded-full bg-[#f3eefc] px-2 py-0.5 text-[11px] font-semibold text-[#6d5aa8]">
                Beta
              </span>
            </div>
            {/* 좁은 화면: 버튼 2개를 같은 줄에 반씩 (세로로 쌓이지 않게) / sm+: 우측 정렬 */}
            <div className="grid w-full grid-cols-[auto_minmax(0,1fr)] gap-2 sm:ml-auto sm:flex sm:w-auto sm:items-center sm:justify-end">
              {/* 주간 일정 진입 — read-only weekly view (편의성 PHASE 4) */}
              <Button variant="secondary" className="gap-1.5 max-sm:px-2.5 max-sm:text-sm" asChild>
                <Link href="/week">
                  <CalendarDays className="h-4 w-4 shrink-0" />
                  이번 주 보기
                </Link>
              </Button>
              <Button className="gap-1.5 max-sm:w-full max-sm:px-2.5 max-sm:text-sm" asChild>
                {/* 오늘 탭의 CTA는 항상 "오늘(KST)" 일지 작성으로 — date를 명시해
                    bare 진입의 최신 draft resume(다른 날짜일 수 있음)을 타지 않는다.
                    오늘 identity의 draft/일지는 그룹 선택 시 그대로 이어쓰기 된다. */}
                <Link href={`/daily-logs/new?date=${today}`}>
                  <NotebookPen className="h-4 w-4 shrink-0" />
                  오늘 수업 기록하기
                </Link>
              </Button>
            </div>
          </div>

          <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="page-title text-[#2d2928]">
                안녕하세요,
                <br />
                {displayName} 선생님 <span aria-hidden>🌷</span>
              </h1>
              <p className="secondary-text mt-2 flex items-center gap-1.5 text-[#746d68]">
                오늘도 하나씩 준비해볼까요?
                <Doodle kind="leaf" className="h-4 w-4 text-[#9dbfa8]" />
              </p>
            </div>
            {/* 우측 감성 문구 + 장식 — 정보가 아니라 장식(aria-hidden), 좁은 화면에서는 숨긴다 */}
            <div aria-hidden className="relative hidden items-center gap-5 pr-2 md:flex">
              <p className="text-right text-base italic leading-7 text-[#7364aa]">
                좋은 수업이
                <br />
                좋은 하루를 만들어요.
              </p>
              <span className="relative text-5xl leading-none drop-shadow-sm">
                <span className="absolute -inset-4 -z-10 rounded-full bg-[#eeeafb] blur-2xl" />
                🌷
              </span>
              <Doodle kind="sparkle" className="absolute -top-2 right-16 h-4 w-4 text-[#c5b6e3]" />
            </div>
          </div>

          {allGroups.length === 0 && stats.students === 0 ? (
            <div className="relative mb-5">
              <Tape />
            <Card className="border-[#e8ddf3] bg-gradient-to-br from-[#fbf8ff] to-[#fdf9f4]">
              <CardContent className="p-5">
                <div className="card-title text-[#2a2323]">환영해요 🌷</div>
                <p className="body-text mt-2 text-[#564d4d]">
                  먼저 수업 그룹을 만들면 나머지가 자연스럽게 이어져요.
                </p>
                <ol className="body-text mt-3 space-y-1 text-[#655d5d]">
                  <li>① 수업 그룹 만들기 (요일·시간·교재까지 한 번에)</li>
                  <li>② 학생 등록하고 그룹에 추가하기</li>
                  <li>③ 오늘 수업 기록하기</li>
                </ol>
                <div className="mt-4">
                  <Button className="gap-2" asChild>
                    <Link href="/groups">첫 수업 그룹 만들기</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
            </div>
          ) : null}

          {slots.length === 0 ? (
            <Card className="rounded-[28px] border-[#e2d8f3] bg-gradient-to-br from-[#eeeafb] via-[#f8f4fd] to-[#fdfaf5]">
              <CardContent className="flex flex-col items-start gap-3 p-6 text-sm text-[#564d4d]">
                <div className="flex items-center gap-2 font-medium text-[#3d3450]">
                  <Clock3 className="h-4 w-4 text-[#6852b8]" /> 아직 등록된 수업 시간이 없어요.
                </div>
                수업 그룹에서 시간을 등록하면 다음 수업을 자동으로 알려드려요.
                <Button variant="secondary" size="sm" asChild>
                  <Link href="/groups">수업 그룹 설정</Link>
                </Button>
              </CardContent>
            </Card>
          ) : hero ? (
            <div className="relative overflow-hidden rounded-[28px] border border-[#e2d8f3] bg-gradient-to-br from-[#eeeafb] via-[#f8f4fd] to-[#fdfaf5] shadow-[0_10px_30px_rgba(139,122,230,0.08)]">
              <div aria-hidden className="dot-pattern absolute inset-y-0 right-0 w-1/3 opacity-60" />
              <Doodle kind="sparkle" className="absolute bottom-16 right-9 h-5 w-5 text-[#d9cdf0] max-md:hidden" />

              <div className="relative p-6 md:p-7">
                {allDoneToday ? (
                  <div className="secondary-text mb-3 inline-block rounded-full bg-white/75 px-3 py-1.5 text-[#3d6d58]">
                    오늘 수업은 모두 끝났어요 ✨
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="caption-text flex items-center gap-2 font-semibold uppercase tracking-[0.06em] text-[#715ec8]">
                    {isCurrentClass ? (
                      <>
                        <CirclePlay className="h-3.5 w-3.5" /> Current class
                      </>
                    ) : (
                      <>
                        <Clock3 className="h-3.5 w-3.5" /> Next class
                      </>
                    )}
                    <Doodle kind="sparkle" className="h-4 w-4 text-[#c5b6e3]" />
                  </div>
                  {/* 오늘 날짜 — 카드 우측 상단 */}
                  <span className="secondary-text rounded-full bg-white/70 px-2.5 py-1 font-medium tabular-nums text-[#6d5aa8]">
                    {formatKoreanDate(today)} ({DAY_LABELS[dayOfWeekOf(today)]})
                  </span>
                </div>

                {/* 좌: 수업 정보 · 우: (수업 중일 때) 남은 수업 시간 블록 — 좁으면 아래로 wrap */}
                <div className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
                  <div className="min-w-[230px] max-w-full flex-shrink-0">
                    <div className="flex flex-wrap items-center gap-3">
                      {/* 반 이름 + 시험 기간 표시 — Current/Next 어느 상태든 같은 그룹이면 유지 */}
                      <span className="flex min-w-0 items-baseline gap-1.5">
                        <Link
                          href={`/groups/${hero.group.id}`}
                          className="min-w-0 truncate text-2xl font-bold tracking-[-0.01em] text-[#2d2928] hover:underline"
                        >
                          {hero.group.name}
                        </Link>
                        <ExamPeriodMark show={isExamPeriodGroup(hero.group.id)} className="text-sm" />
                        {hero.source === "supplement" ? (
                          <span className="shrink-0 rounded-full bg-[#e4f4ec] px-2 py-0.5 text-xs font-semibold text-[#37795e]">
                            보강
                          </span>
                        ) : null}
                      </span>
                      <NextClassCountdown
                        startEpoch={hero.startEpoch}
                        endEpoch={hero.endEpoch}
                        initialNow={currentEpochMs()}
                      />
                    </div>

                    <div className="secondary-text mt-1.5 tabular-nums text-[#665b5a]">
                      {occurrenceDateLabel(hero)} · {formatTimeRange(hero.startTime, hero.endTime)}
                    </div>

                    <div className="mt-5">
                      {isCurrentClass && heroLogHref ? (
                        // 빠른 실행 — 수업 중 핵심 작업 4개로 1클릭 이동.
                        // 이미 계산된 hero.group.id + today만 쓰므로 버튼 표시를 위한 추가 쿼리 0.
                        // 표시 조건은 기존 Current Class 판정(isCurrentClass) 그대로 — 다음 수업에는 안 뜬다.
                        <div>
                          <div className="mb-2 flex items-center gap-2">
                            <span className="caption-text font-semibold uppercase tracking-[0.06em] text-[#715ec8]">
                              빠른 실행
                            </span>
                            {/* 일지 상태 — 이미 조회된 todayLogs만 사용 (추가 쿼리 없음) */}
                            {heroTodayLog ? (
                              <DailyLogStatusBadge status={heroTodayLog.status} />
                            ) : (
                              <span className="caption-text text-[#746d68]">일지 미작성</span>
                            )}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {/* [출결 X/Y][숙제 확인 X/Y] — 페이지 이동 없이 Quick Dialog (브리핑 batch 공유, Suspense fallback은 기존 링크) */}
                            {heroOccurrence && briefingLoaded ? (
                              <Suspense
                                fallback={
                                  <>
                                    <Button variant="secondary" size="sm" className="gap-1.5" asChild>
                                      <Link href={`${heroLogHref}#attendance`}>
                                        <UserCheck className="h-4 w-4" aria-hidden /> 출결
                                      </Link>
                                    </Button>
                                    <Button variant="secondary" size="sm" className="gap-1.5" asChild>
                                      <Link href="/todos">
                                        <BookCheck className="h-4 w-4" aria-hidden /> 숙제 확인
                                      </Link>
                                    </Button>
                                  </>
                                }
                              >
                                <HeroQuickChecks
                                  occurrence={heroOccurrence}
                                  loaded={briefingLoaded}
                                  today={today}
                                  initialNow={renderNow}
                                />
                              </Suspense>
                            ) : (
                              <>
                                <Button variant="secondary" size="sm" className="gap-1.5" asChild>
                                  <Link href={`${heroLogHref}#attendance`}>
                                    <UserCheck className="h-4 w-4" aria-hidden /> 출결
                                  </Link>
                                </Button>
                                <Button variant="secondary" size="sm" className="gap-1.5" asChild>
                                  <Link href="/todos">
                                    <BookCheck className="h-4 w-4" aria-hidden /> 숙제 확인
                                  </Link>
                                </Button>
                              </>
                            )}
                            <Button variant="secondary" size="sm" className="gap-1.5" asChild>
                              <Link href={`${heroLogHref}#progress`}>
                                <BookOpen className="h-4 w-4" aria-hidden /> 진도 기록
                              </Link>
                            </Button>
                            <Button size="sm" className="gap-1.5" asChild>
                              <Link href={heroLogHref}>
                                <NotebookPen className="h-4 w-4" aria-hidden /> 수업일지
                              </Link>
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <Button className="gap-2" asChild>
                          <Link href={`/groups/${hero.group.id}`}>
                            <ListTodo className="h-4 w-4" /> 수업 준비 열기 →
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* 넓은 수업 상태 패널 — 수업 중/수업 사이/하루 종료 전환은 client에서 */}
                  <ClassStatusPanel
                    startEpoch={hero.startEpoch}
                    endEpoch={hero.endEpoch}
                    startLabel={hero.startTime}
                    daysFromNow={hero.daysFromNow}
                    initialNow={currentEpochMs()}
                    next={
                      followUp
                        ? {
                            startEpoch: followUp.startEpoch,
                            startLabel: followUp.startTime,
                            daysFromNow: followUp.daysFromNow,
                          }
                        : null
                    }
                    allDone={allDoneToday}
                  />
                </div>
              </div>
            </div>
          ) : (
            <Card className="rounded-[28px]">
              <CardContent className="p-6 text-sm text-[#655d5d]">
                다음 7일 안에 예정된 수업이 없어요. 수업 그룹에서 시간을 확인해주세요.
              </CardContent>
            </Card>
          )}

          {/* 휴강 안내 — 실제 현재 수업 카드 아래의 보조 표시.
              진행 중인 수업이 따로 있으면 그 카드가 그대로 주인공이고, 이건 옆에 덧붙는 상태 안내다. */}
          <CancelledClassNotice rows={cancelledRows} initialNow={currentEpochMs()} />

          {/* 수업 브리핑 카드 (Smart Briefing) — 오늘 실제 수업이 하나라도 있으면 표시. 기존 데이터 정리(AI 없음).
              카드 하나가 오늘 수업 흐름을 따라간다: 수업 전/중 = 브리핑, 종료 = 수업 마무리(Finalized 여부),
              다음 실제 수업 시작 = 그 수업 브리핑 (전환은 카드 내부 local tick — DB polling 없음).
              [← 이전]/[다음 →]로 오늘 다른 수업도 같은 카드에서 본다 (local state만, DB mutation 0).
              마지막 수업이 끝나도 그 수업의 마무리를 유지한다 (hero의 "오늘 수업 끝" 패널과 공존).
              Suspense로 감싸 hero 첫 렌더를 막지 않는다 (브리핑 batch 쿼리는 스트리밍으로 뒤에 채워짐). */}
          {briefingOccurrences.length > 0 ? (
            <Suspense fallback={<ClassBriefingSkeleton />}>
              <ClassBriefing
                occurrences={briefingOccurrences}
                today={today}
                loaded={briefingLoaded!}
                // 학생 체크의 "오늘 보충 예정" — 이미 조회된 오늘 보충 batch 재사용 (추가 쿼리 0),
                // exact group relation 매칭은 briefing 내부 helper가 groupId로만 한다
                todayMakeups={todayMakeups.map((makeup) => ({
                  studentId: makeup.studentId,
                  groupId: makeup.groupId,
                  startTime: makeup.startTime,
                }))}
                initialNow={renderNow}
                logsUnavailable={overview.todayLogsFailed}
              />
            </Suspense>
          ) : null}

          {/* 수업 종료 후 미작성 수업일지 알림 — 기존 단건 nudge를 다건 compact 카드로 확장.
              종료 판정은 카드 내부 local clock (표시/숨김만 client, 데이터는 서버 파생).
              방금 끝난 가장 최근 수업은 위 브리핑 카드의 마무리가 primary라 여기서 중복 경고하지 않는다. */}
          <UnfinishedLogCard
            rows={unfinishedLogRows}
            initialNow={renderNow}
            wrapUpOccurrences={wrapUpOccurrences}
          />

          {/* 아래는 한 열(single column)로 쌓는다 — 시안 순서: To do → 시험 → Today class → 그 다음 →
              보충 → 밀린 일 → 복습 필요. (오늘의 한마디는 페이지 맨 위로 이동) 카드 내용/기능은 그대로, 톤만 정리. */}
          <div className="mt-4 space-y-4 pb-8">
            {/* To do list — 수업 시간 기반 노출 (client에서 시간만 갱신, DB polling 없음) */}
            <DashboardTodoCard
              focusGroup={focusGroup ? { id: focusGroup.id, name: focusGroup.name } : null}
              checklistItems={prepItems.map((item) => ({
                id: item.id,
                // 교재/학교 연결 할 일은 "이름 - 내용"으로 (표시 시점 합성 — 저장은 분리)
                text: formatTextbookLinked(linkedContextLabel(item), item.text),
                completed: item.completed,
              }))}
              checklistWindow={focusGroup ? (todayWindowByGroup.get(focusGroup.id) ?? null) : null}
              planItems={duePlanItems.map(({ planGroup, item }) => ({
                groupId: planGroup.id,
                groupName: planGroup.name,
                groupIcon: planGroup.icon ?? null,
                id: item.id,
                text: formatTextbookLinked(linkedContextLabel(item), item.text),
                completed: item.completed,
                dueDate: item.dueDate!,
                window: todayWindowByGroup.get(planGroup.id) ?? null,
              }))}
              initialNow={currentEpochMs()}
            />

            {/* 시험 일정 D-day 카드 — 30일 전부터, 일정 없으면 카드 숨김 */}
            {upcomingExams.length > 0 ? (
              <Card className={DASH_CARD}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2">
                    <CalendarDays className="h-4 w-4 text-[#9d5779]" /> 다가오는 시험
                    <span className="text-sm font-normal text-[#746d68]">
                      · {upcomingExams.length}건
                    </span>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ExpandableList className="space-y-2">
                  {upcomingExams.map((exam) => (
                    <div
                      key={exam.id}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-2xl bg-[#fbf6f3] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-base font-semibold text-[#2b2323]">
                            {exam.school ?? exam.title}
                          </span>
                          {exam.school ? (
                            <span className="secondary-text text-[#746d68]">{exam.title}</span>
                          ) : null}
                        </div>
                        <div className="secondary-text mt-0.5 tabular-nums text-[#746d68]">
                          {exam.dateLabel}
                          {exam.groupName ? ` · ${exam.groupName}` : ""}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
                          exam.inPeriod
                            ? "bg-[#fbeef3] text-[#9d5779]"
                            : "bg-[#efe8fb] text-[#5d4ba5]"
                        }`}
                      >
                        {exam.badge}
                      </span>
                    </div>
                  ))}
                  </ExpandableList>
                </CardContent>
              </Card>
            ) : null}

            {/* 오늘 수업 계획 / 지난 숙제는 독립 카드 대신 수업 브리핑 안에서 함께 본다
                (같은 직전 수업 source — 중복 표시 제거). 일지의 다음 수업 계획 기능 자체는 그대로. */}

            <Card className={DASH_CARD}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-3">
                  <CardTitle className="flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 text-[#6852b8]" /> Today class
                  </CardTitle>
                  {overview.todayLogs.length > 0 ? (
                    <span className="secondary-text tabular-nums text-[#746d68]">{overview.todayLogs.length}개</span>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent>
                {overview.todayLogs.length === 0 ? (
                  // 빈 상태도 바로 작성으로 이어지게 — 오늘(KST) 일지 작성 CTA와 같은 목적지
                  <Link
                    href={`/daily-logs/new?date=${today}`}
                    className="flex min-h-12 items-center gap-3 rounded-2xl bg-[#fbf6f3] px-4 py-3 transition hover:bg-[#f7efe9]"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-[#9c5e36]" aria-hidden />
                    <span className="body-text min-w-0 flex-1 text-[#655d5d]">아직 오늘 작성한 수업일지가 없어요 ☁️</span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#c4b6b0]" aria-hidden />
                  </Link>
                ) : (
                  <ExpandableList className="space-y-1.5">
                  {overview.todayLogs.map((log) => (
                    <Link key={log.id} href={`/daily-logs/${log.id}`} className="block">
                      <div className="flex items-start gap-3 rounded-xl px-2 py-2.5 transition hover:bg-[#f2edf9]">
                        <span
                          aria-hidden
                          className={
                            log.status === "completed"
                              ? "mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-[#8fc7ab]"
                              : "mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-[#c9bce8] bg-white"
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-base font-medium text-[#2d2928]">{log.group?.name ?? "수업"}</span>
                            <DailyLogStatusBadge status={log.status} />
                          </div>
                          <div className="mt-1 flex items-center gap-1.5 text-sm">
                            <span className="rounded-full bg-[#e4f4ec] px-2 py-0.5 tabular-nums text-[#37795e]">
                              출석 {log.attendanceCounts.present}
                            </span>
                            {log.attendanceCounts.early_leave > 0 ? (
                              <span className="rounded-full bg-[#f3eefc] px-2 py-0.5 tabular-nums text-[#614ea7]">
                                조퇴 {log.attendanceCounts.early_leave}
                              </span>
                            ) : null}
                            {log.attendanceCounts.absent > 0 ? (
                              <span className="rounded-full bg-[#f9e7e5] px-2 py-0.5 tabular-nums text-[#985d58]">
                                결석 {log.attendanceCounts.absent}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </Link>
                  ))}
                  </ExpandableList>
                )}
              </CardContent>
            </Card>

            {/* 그 다음 — compact 한 줄 (그룹 상세로) */}
            {followUp ? (
              <Link
                href={`/groups/${followUp.group.id}`}
                className={`${DASH_CARD} flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border px-5 py-3 transition hover:bg-[#fdfbff]`}
              >
                <FastForward className="h-4 w-4 shrink-0 text-[#715ec8]" aria-hidden />
                <span className="caption-text shrink-0 font-semibold uppercase tracking-[0.06em] text-[#746d68]">
                  그 다음
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="min-w-0 truncate text-base font-semibold text-[#2b2323]">{followUp.group.name}</span>
                  <ExamPeriodMark show={isExamPeriodGroup(followUp.group.id)} />
                  {followUp.source === "supplement" ? (
                    <span className="shrink-0 rounded-full bg-[#e4f4ec] px-2 py-0.5 text-xs font-semibold text-[#37795e]">
                      보강
                    </span>
                  ) : null}
                </span>
                <span className="secondary-text basis-full tabular-nums text-[#665b5a] sm:basis-auto">
                  {occurrenceDateLabel(followUp)} · {formatTimeRange(followUp.startTime, followUp.endTime)}
                </span>
                <ChevronRight className="hidden h-4 w-4 shrink-0 text-[#c4b6b0] sm:block" aria-hidden />
              </Link>
            ) : null}

            {/* 오늘 보충 수업 — 오늘 잡혀 있는 미완료 보충만, 없으면 카드 자체가 렌더되지 않는다 */}
            <TodayMakeupsCard makeups={todayMakeups} today={today} />

            {backlog.length > 0 ? (
              <Card className={DASH_CARD}>
                <CardHeader className="pb-2">
                  <CardTitle>밀린 일</CardTitle>
                </CardHeader>
                <CardContent>
                  <ExpandableList className="space-y-1.5">
                  {backlog.map((item) => (
                    <Link key={item.key} href={item.href} className="block">
                      <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-3 py-2 transition hover:bg-[#f2edf9]">
                        <span className="body-text text-[#2d2928]">{item.title}</span>
                        <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${item.badgeClass}`}>
                          {item.badge}
                        </span>
                      </div>
                    </Link>
                  ))}
                  </ExpandableList>
                </CardContent>
              </Card>
            ) : null}

            {/* 복습 필요 — 학생 약점 노트 중 다시 확인할 날짜가 오늘이거나 지난 것 (compact) */}
            {dueWeaknesses.length > 0 ? (
              <Card className={DASH_CARD}>
                <CardHeader className="pb-2">
                  <CardTitle>복습 필요</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1.5">
                  {dueWeaknesses.map((weakness) => (
                    <Link key={weakness.id} href={`/students/${weakness.student_id}`} className="block">
                      <div className="flex min-h-11 items-center justify-between gap-3 rounded-xl px-3 py-2 transition hover:bg-[#f2edf9]">
                        <span className="body-text min-w-0 truncate text-[#2d2928]">
                          <span className="font-medium">{weakness.student?.name ?? "학생"}</span>
                          <span className="text-[#746d68]"> · {weakness.title}</span>
                        </span>
                        <span className="shrink-0 rounded-full bg-[#fdf3e4] px-2 py-1 text-xs font-medium text-[#8b6725]">
                          {weaknessCategoryLabels[weakness.category]}
                        </span>
                      </div>
                    </Link>
                  ))}
                </CardContent>
              </Card>
            ) : null}

          </div>
        </div>
      </main>
    </AppShell>
  );
}
