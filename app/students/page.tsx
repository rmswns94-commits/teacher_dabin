import Link from "next/link";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  Cake,
  ChevronRight,
  GraduationCap,
  Search,
} from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { StudentCreateDialog } from "@/components/student-create-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { addDaysStr } from "@/lib/calendar";
import { formatKoreanDate, formatShortMonthDay, todayDateString } from "@/lib/dates";
import { formatGrade, gradeValues } from "@/lib/grades";
import { computeStudentStatuses, emptyStudentStatus } from "@/lib/student-status";
import {
  lifecycleBadgeClasses,
  lifecycleLabels,
  studentLifecycleStatus,
} from "@/lib/student-lifecycle";
import { getCurrentUserGroups } from "@/lib/supabase/queries/groups";
import { getCurrentUserMakeups } from "@/lib/supabase/queries/makeups";
import { getRecentLessonRecords } from "@/lib/supabase/queries/student-history";
import { getCurrentUserMemberships, getCurrentUserStudents } from "@/lib/supabase/queries/students";
import type { StudentRecord } from "@/lib/supabase/types";
import { genderShortLabels } from "@/lib/validation/student";
import { cn } from "@/lib/utils";

const avatarTones = [
  "from-[#e8e1ff] to-[#f6dfe9]",
  "from-[#dcefe8] to-[#e8e1ff]",
  "from-[#fbe8df] to-[#f6dfe9]",
  "from-[#fdf3e4] to-[#e4f4ec]",
  "from-[#f4dfe5] to-[#fdeee3]",
];

function avatarTone(id: string) {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  }
  return avatarTones[hash % avatarTones.length];
}

const FILTERS = [
  { key: "", label: "전체" },
  { key: "attention", label: "관리 필요" },
  { key: "birthday", label: "이번 달 생일" },
  { key: "unassigned", label: "미배정" },
] as const;

// 정렬 카테고리 — 이름순(기본) / 학년순(초1→고1) / 반순(그룹 이름 가나다, 미배정 맨 뒤)
const SORTS = [
  { key: "", label: "이름순" },
  { key: "grade", label: "학년순" },
  { key: "group", label: "반순" },
] as const;

export default async function StudentsPage({
  searchParams,
}: {
  searchParams?: Promise<{ q?: string; filter?: string; sort?: string; status?: string; saved?: string; deleted?: string }>;
}) {
  const params = (await searchParams) ?? {};
  const q = (params.q ?? "").trim().toLowerCase();
  // 상태 필터: 기본은 재원(기존 동작과 동일). 휴원/퇴원/전체는 명시 선택 시에만.
  const statusFilter = ["paused", "withdrawn", "all"].includes(params.status ?? "")
    ? (params.status as "paused" | "withdrawn" | "all")
    : "";
  const activeFilter = ["attention", "birthday", "unassigned"].includes(params.filter ?? "")
    ? (params.filter as "attention" | "birthday" | "unassigned")
    : "";
  // 정렬 파라미터: 기준(이름/학년/반) + 방향. 활성 pill을 다시 누르면 역순으로 토글된다.
  const activeSortParam = [
    "name_desc",
    "grade",
    "grade_desc",
    "group",
    "group_desc",
  ].includes(params.sort ?? "")
    ? (params.sort as "name_desc" | "grade" | "grade_desc" | "group" | "group_desc")
    : "";
  const sortBase = activeSortParam.startsWith("grade")
    ? "grade"
    : activeSortParam.startsWith("group")
      ? "group"
      : "";
  const sortDesc = activeSortParam.endsWith("desc");

  const today = todayDateString();
  const since = addDaysStr(today, -30);

  const [students, groups, memberships, recentRecords, makeups] = await Promise.all([
    getCurrentUserStudents(true),
    getCurrentUserGroups(),
    getCurrentUserMemberships(),
    getRecentLessonRecords(since),
    getCurrentUserMakeups(),
  ]);

  const groupOptions = groups.map((group) => ({ id: group.id, name: group.name }));
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const activeStudents = students.filter((student) => !student.archived);
  // 휴원/퇴원 = soft status (archived 마스터 플래그 + status 구분, 기록은 전부 보존)
  const pausedStudents = students.filter((student) => studentLifecycleStatus(student) === "paused");
  const withdrawnStudents = students.filter(
    (student) => studentLifecycleStatus(student) === "withdrawn",
  );
  const baseStudents =
    statusFilter === "paused"
      ? pausedStudents
      : statusFilter === "withdrawn"
        ? withdrawnStudents
        : statusFilter === "all"
          ? students
          : activeStudents;

  // 학생별 소속 활성 그룹 badge
  const groupsByStudent = new Map<string, string[]>();
  for (const membership of memberships) {
    const group = groupById.get(membership.group_id);
    if (!group) {
      continue;
    }
    groupsByStudent.set(membership.student_id, [
      ...(groupsByStudent.get(membership.student_id) ?? []),
      group.name,
    ]);
  }

  const openMakeupIds = new Set(
    makeups
      .filter((makeup) => makeup.status === "required" || makeup.status === "scheduled")
      .map((makeup) => makeup.student?.id)
      .filter((id): id is string => Boolean(id)),
  );

  const statuses = computeStudentStatuses(recentRecords, openMakeupIds);
  const statusOf = (student: StudentRecord) => statuses.get(student.id) ?? emptyStudentStatus;

  const currentMonth = today.slice(5, 7);
  const isBirthdayMonth = (student: StudentRecord) =>
    Boolean(student.birth_date && student.birth_date.slice(5, 7) === currentMonth);
  const isUnassigned = (student: StudentRecord) => !(groupsByStudent.get(student.id)?.length);

  const counts = {
    all: activeStudents.length,
    attention: activeStudents.filter((student) => statusOf(student).attention).length,
    birthday: activeStudents.filter(isBirthdayMonth).length,
    unassigned: activeStudents.filter(isUnassigned).length,
  };

  // 텍스트 검색 대상은 학생 이름 + 학교 이름 두 가지뿐 (OR, 부분 일치).
  // 학년/그룹명/성별/생일/메모는 검색하지 않는다 — quick filter가 별도로 담당.
  const matchesSearch = (student: StudentRecord) => {
    if (!q) {
      return true;
    }

    const matchesName = student.name.trim().toLowerCase().includes(q);
    const matchesSchool = (student.school ?? "").trim().toLowerCase().includes(q);

    return matchesName || matchesSchool;
  };

  let visibleStudents = baseStudents.filter((student) => {
    if (activeFilter === "attention" && !statusOf(student).attention) return false;
    if (activeFilter === "birthday" && !isBirthdayMonth(student)) return false;
    if (activeFilter === "unassigned" && !isUnassigned(student)) return false;
    return matchesSearch(student);
  });

  const byName = (a: StudentRecord, b: StudentRecord) => a.name.localeCompare(b.name, "ko");
  const gradeRank = new Map(gradeValues.map((value, index) => [value as string, index]));
  // 반순 정렬 키: 소속 그룹 중 가나다순 첫 그룹 이름 (미배정 = null → 맨 뒤로)
  const groupSortKey = (student: StudentRecord) => {
    const names = groupsByStudent.get(student.id) ?? [];
    return names.length ? [...names].sort((a, b) => a.localeCompare(b, "ko"))[0] : null;
  };

  // 역순은 기준 키에만 적용 — 같은 학년/반 안에서 이름은 항상 가나다순, 미배정은 항상 맨 뒤
  visibleStudents = [...visibleStudents].sort((a, b) => {
    if (sortBase === "grade") {
      const diff = (gradeRank.get(a.grade) ?? 99) - (gradeRank.get(b.grade) ?? 99);
      return (sortDesc ? -diff : diff) || byName(a, b);
    }
    if (sortBase === "group") {
      const keyA = groupSortKey(a);
      const keyB = groupSortKey(b);
      if (keyA === null || keyB === null) {
        return keyA === keyB ? byName(a, b) : keyA === null ? 1 : -1;
      }
      const diff = keyA.localeCompare(keyB, "ko");
      return (sortDesc ? -diff : diff) || byName(a, b);
    }
    if (sortDesc) {
      return byName(b, a); // 이름 역순 (ㅎ→ㄱ)
    }
    // 이름순(기본) — 생일 필터에서는 생일 날짜순이 더 자연스러워 그대로 유지
    if (activeFilter === "birthday") {
      return (a.birth_date?.slice(8) ?? "").localeCompare(b.birth_date?.slice(8) ?? "");
    }
    return byName(a, b);
  });

  const buildHref = (next: { filter?: string; sort?: string; q?: string; status?: string }) => {
    const query = new URLSearchParams();
    if (next.filter) query.set("filter", next.filter);
    if (next.sort) query.set("sort", next.sort);
    if (next.q) query.set("q", next.q);
    if (next.status) query.set("status", next.status);
    const qs = query.toString();
    return qs ? `/students?${qs}` : "/students";
  };
  const filterHref = (key: string) =>
    buildHref({ filter: key, sort: activeSortParam, q: params.q, status: statusFilter });
  const statusHref = (key: string) =>
    buildHref({ filter: activeFilter, sort: activeSortParam, q: params.q, status: key });
  // 비활성 pill 클릭 → 그 기준 오름차순, 활성 pill 다시 클릭 → 역순 ↔ 오름차순 토글
  const sortHref = (key: string) => {
    const target =
      sortBase === key && !sortDesc
        ? key
          ? `${key}_desc`
          : "name_desc"
        : sortBase === key && sortDesc
          ? key
          : key;
    return buildHref({ filter: activeFilter, sort: target, q: params.q, status: statusFilter });
  };

  const emptyMessage =
    activeFilter === "attention"
      ? "현재 특별히 챙겨야 할 학생이 없어요 🌿"
      : activeFilter === "birthday"
        ? "이번 달에는 등록된 생일이 없어요."
        : activeFilter === "unassigned"
          ? "모든 학생이 수업 그룹에 배정되어 있어요."
          : q
            ? "검색 결과가 없어요. 학생 이름이나 학교 이름을 확인해 주세요."
            : statusFilter === "paused"
              ? "휴원 중인 학생이 없어요."
              : statusFilter === "withdrawn"
                ? "퇴원한 학생이 없어요."
                : "";

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
        <div className="mx-auto w-full max-w-[860px]">
          <PageHeader title="학생" description="학생 한 명 한 명의 최근 모습을 확인해요." />

          {params.saved ? (
            <div className="mb-4 rounded-2xl border border-[#d8ebe0] bg-[#f0faf5] px-4 py-3 secondary-text text-[#2f6d54]">
              학생 정보를 수정했어요.
            </div>
          ) : null}
          {params.deleted ? (
            <div className="mb-4 rounded-2xl border border-[#e9d8d3] bg-[#faf3f0] px-4 py-3 secondary-text text-[#7f5d57]">
              학생을 삭제했어요.
            </div>
          ) : null}

          <Card className="mb-3">
            <CardContent className="py-4">
              <form action="/students" className="flex items-center gap-3">
                {activeFilter ? <input type="hidden" name="filter" value={activeFilter} /> : null}
                {activeSortParam ? <input type="hidden" name="sort" value={activeSortParam} /> : null}
                {statusFilter ? <input type="hidden" name="status" value={statusFilter} /> : null}
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f6f0fb] text-[#5e4eb5]">
                  <Search className="h-4 w-4" aria-hidden />
                </div>
                <input
                  defaultValue={params.q ?? ""}
                  name="q"
                  aria-label="학생 이름 또는 학교 이름 검색"
                  className="min-w-0 flex-1 border-none bg-transparent text-base text-[#433d3d] outline-none placeholder:text-[#9b8e8a]"
                  placeholder="학생 이름 또는 학교 이름 검색"
                />
                <Button type="submit" variant="secondary" size="sm">
                  검색
                </Button>
                {q ? (
                  <Button variant="ghost" size="sm" asChild>
                    <Link href={buildHref({ filter: activeFilter, sort: activeSortParam })}>
                      전체 보기
                    </Link>
                  </Button>
                ) : null}
              </form>
            </CardContent>
          </Card>

          {/* 재원/휴원/퇴원 상태 필터 — 기본은 재원 (기존 목록과 동일). 검색과 함께 동작한다. */}
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {[
              { key: "", label: "재원", count: activeStudents.length },
              { key: "paused", label: "휴원", count: pausedStudents.length },
              { key: "withdrawn", label: "퇴원", count: withdrawnStudents.length },
              { key: "all", label: "전체", count: students.length },
            ].map((option) => {
              const isActive = statusFilter === option.key;
              return (
                <Link
                  key={option.key || "active"}
                  href={statusHref(option.key)}
                  aria-current={isActive ? "true" : undefined}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition",
                    isActive
                      ? "border-[#d3c8ec] bg-[#f2edf9] text-[#5c4ca8]"
                      : "border-[#ece0db] bg-white text-[#746d68] hover:bg-[#faf6f3]",
                  )}
                >
                  {option.label}
                  <span className="tabular-nums opacity-70">{option.count}</span>
                </Link>
              );
            })}
          </div>

          <div className="mb-4 flex flex-wrap gap-1.5">
            {FILTERS.map((filter) => {
              const count =
                filter.key === ""
                  ? counts.all
                  : filter.key === "attention"
                    ? counts.attention
                    : filter.key === "birthday"
                      ? counts.birthday
                      : counts.unassigned;

              const isActive = activeFilter === filter.key;

              return (
                <Link
                  key={filter.key}
                  href={filterHref(filter.key)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition",
                    isActive
                      ? "border-[#e3c9d6] bg-[#fbeff4] text-[#9d5779]"
                      : "border-[#ece0db] bg-white text-[#746d68] hover:bg-[#faf6f3]",
                  )}
                >
                  {filter.label}
                  <span className="tabular-nums opacity-70">{count}</span>
                </Link>
              );
            })}

            <span aria-hidden className="mx-1 self-center text-[#ddcfc9]">|</span>

            {SORTS.map((sortOption) => {
              const isActive = sortBase === sortOption.key;
              // 활성 pill: 현재 방향 화살표 (다시 누르면 반대로), 비활성: 양방향 아이콘
              const Icon = isActive ? (sortDesc ? ArrowDown : ArrowUp) : ArrowDownUp;

              return (
                <Link
                  key={sortOption.key}
                  href={sortHref(sortOption.key)}
                  title={isActive ? "다시 누르면 반대로 정렬돼요" : undefined}
                  className={cn(
                    "flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm font-medium transition",
                    isActive
                      ? "border-[#d3c8ec] bg-[#f2edf9] text-[#5c4ca8]"
                      : "border-[#ece0db] bg-white text-[#746d68] hover:bg-[#faf6f3]",
                  )}
                >
                  <Icon className="h-3 w-3 opacity-60" aria-hidden />
                  {sortOption.label}
                  {isActive && sortDesc ? <span className="opacity-70">역순</span> : null}
                </Link>
              );
            })}
          </div>

          {activeStudents.length === 0 && !q && !statusFilter ? (
            <Card>
              <CardContent className="body-text flex flex-col items-start gap-3 p-6 text-[#655d5d]">
                아직 등록된 학생이 없어요 🌱
                <br />첫 학생을 등록하고 수업 기록을 시작해볼까요?
                <StudentCreateDialog groups={groupOptions} label="첫 학생 등록하기" />
              </CardContent>
            </Card>
          ) : visibleStudents.length === 0 ? (
            <Card>
              <CardContent className="body-text p-6 text-[#655d5d]">{emptyMessage}</CardContent>
            </Card>
          ) : (
            <div className="space-y-2.5">
              {visibleStudents.map((student) => {
                const status = statusOf(student);
                const studentGroups = groupsByStudent.get(student.id) ?? [];

                return (
                  <Link key={student.id} href={`/students/${student.id}`} className="block">
                    <Card className="p-4 transition hover:-translate-y-0.5 hover:shadow-[0_12px_28px_rgba(150,100,130,0.1)]">
                      <div className="flex items-start gap-3">
                        <span
                          aria-hidden
                          className={cn(
                            "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-sm font-semibold text-[#4a3c52]",
                            avatarTone(student.id),
                          )}
                        >
                          {student.name.trim().charAt(0)}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-base font-semibold text-[#2d2928]">{student.name}</span>
                            {studentLifecycleStatus(student) !== "active" ? (
                              <span
                                className={cn(
                                  "rounded-full px-2 py-0.5 text-xs font-semibold",
                                  lifecycleBadgeClasses[studentLifecycleStatus(student)],
                                )}
                              >
                                {lifecycleLabels[studentLifecycleStatus(student)]}
                              </span>
                            ) : null}
                            <span className="secondary-text text-[#746d68]">
                              {[
                                formatGrade(student.grade),
                                student.gender ? genderShortLabels[student.gender] : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                            {student.birth_date ? (
                              <span className="flex items-center gap-0.5 text-sm tabular-nums text-[#836474]">
                                <Cake className="h-3 w-3" aria-hidden />
                                {formatShortMonthDay(student.birth_date)}
                              </span>
                            ) : null}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            {studentGroups.length > 0 ? (
                              studentGroups.map((name) => (
                                <span
                                  key={name}
                                  className="rounded-full bg-[#f2edf9] px-2 py-0.5 text-xs text-[#5f54b8]"
                                >
                                  {name}
                                </span>
                              ))
                            ) : (
                              <span className="rounded-full bg-[#f3ece3] px-2 py-0.5 text-xs text-[#806a56]">
                                미배정
                              </span>
                            )}
                            <span className="secondary-text text-[#746d68]">
                              {status.latestDate
                                ? `최근 수업 · ${formatKoreanDate(status.latestDate)}`
                                : "최근 30일 수업 기록 없음"}
                            </span>
                          </div>

                          {status.latestComment ? (
                            <p className="secondary-text mt-1.5 line-clamp-2 text-[#564d4d]">
                              “{status.latestComment}”
                            </p>
                          ) : null}

                          {status.badges.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {status.badges.map((badge) => (
                                <span
                                  key={badge.label}
                                  className={cn(
                                    "rounded-full px-2 py-0.5 text-xs font-medium tabular-nums",
                                    badge.className,
                                  )}
                                >
                                  {badge.label}
                                </span>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-[#c4b3ae]" aria-hidden />
                      </div>
                    </Card>
                  </Link>
                );
              })}
            </div>
          )}

          {/* 구 "보관된 학생 보기" 블록은 상태 필터([휴원]/[퇴원]/[전체])로 대체됐다 */}

          {/* 하단 고정 액션바 — 학생 등록/학기·학년 전환. 일지 화면의 액션바와 같은 패턴:
              sticky(bottom 0)라 목록이 길어도 항상 손에 닿고, 목록 끝에서는 자연 흐름 위치로
              돌아와 마지막 학생 카드를 가리지 않는다. z-30 = 다이얼로그(80) 아래·목록 위,
              safe-area 하단 패딩 포함(iPad/iPhone PWA). */}
          <div className="sticky bottom-0 z-30 mt-6 rounded-t-2xl border border-b-0 border-[#efe4dc] bg-[#fffdfb]/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(60,48,90,0.08)] backdrop-blur">
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="outline" className="gap-1.5" asChild>
                <Link href="/students/transition">
                  <GraduationCap className="h-4 w-4" aria-hidden /> 학기·학년 전환
                </Link>
              </Button>
              <StudentCreateDialog groups={groupOptions} />
            </div>
          </div>
        </div>
      </main>
    </AppShell>
  );
}
