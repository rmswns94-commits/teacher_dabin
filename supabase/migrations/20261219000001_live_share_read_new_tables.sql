-- 앱 둘러보기 링크(보기 전용)에서 수업 방식·교육 철학 노트가 비어 보이던 문제 보완.
--
-- 20261218000001_create_live_shares.sql은 익명 읽기 정책을 만들 때 "아직 없는 테이블"을 건너뛴다.
-- 운영 DB에는 그 migration이 수업 방식 테이블(20261216000002)보다 먼저 들어가서
-- teaching_method_sections / teaching_method_pages에 보기 링크용 읽기 정책이 생기지 않았다
-- → 보기 링크로 들어온 사람에게는 노트가 0개로 보이고 [노션 기록 가져오기] 빈 화면이 떴다.
--
-- 같은 목록으로 정책을 다시 만든다 (이미 있으면 지우고 다시 만들어서 여러 번 실행해도 같다).
-- 새 테이블을 만들 때는 보기 링크에서 보여야 하는지 정하고, 보여야 하면 같은 정책을 그 migration에 넣는다.

do $$
declare
  t text;
  readable_tables text[] := array[
    'academy_closures',
    'academy_profiles',
    'calendar_events',
    'class_group_schedules',
    'class_groups',
    'class_schedule_exceptions',
    'daily_log_homework_assignments',
    'daily_logs',
    'exam_prep_plans',
    'makeup_lessons',
    'pretty_words',
    'school_exam_details',
    'school_exam_students',
    'student_consultations',
    'student_group_memberships',
    'student_growth_checks',
    'student_lesson_logs',
    'student_praises',
    'student_retest_attempts',
    'student_retests',
    'student_weaknesses',
    'students',
    'teaching_method_pages',
    'teaching_method_sections',
    'vocab_mistakes'
  ];
begin
  foreach t in array readable_tables loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;
    execute format('grant select on table public.%I to anon', t);
    execute format('drop policy if exists %I on public.%I', t || '_live_share_select', t);
    execute format(
      'create policy %I on public.%I as permissive for select to anon using (user_id = (select public.live_share_owner()))',
      t || '_live_share_select',
      t
    );
  end loop;
end
$$;
