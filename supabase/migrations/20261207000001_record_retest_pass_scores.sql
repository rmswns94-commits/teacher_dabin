-- 재시험 통과 점수 기록 — 통과 시도도 점수와 함께 student_retest_attempts에 남긴다. additive, idempotent.
--
-- 왜 (RETEST_PASS_SCORE_STORAGE)
-- - 지금은 [미통과 저장]만 시도 row(점수)를 남기고, [통과]는 student_retests.status/passed_at만 바꾼다.
--   그래서 "65% → 재시험 100% 통과" 같은 재시험 성적을 어디에도 남길 수 없다 (성장노트 재시험 그래프의 전제).
-- - 새 테이블 없이 기존 시도 이력(append-only)에 result = 'passed' 시도 1개를 더하는 것으로 충분하다.
--
-- 변경
-- 1) student_retest_attempts.result CHECK: ('failed') → ('failed', 'passed')
--    기존 CHECK는 컬럼 정의에 붙은 이름 없는 제약이라(자동 이름) 정의(result 컬럼을 검사하는 CHECK)로 찾아 교체한다.
--    correct_count <= total_questions 같은 다른 CHECK는 건드리지 않는다. 기존 row는 전부 'failed'라 새 제약을 만족한다.
-- 2) record_retest_pass(): [성적 저장 및 통과] — 통과 시도 insert + 재시험 status=passed/passed_at을 한 트랜잭션으로.
--    record_retest_failure()와 같은 방식: SECURITY INVOKER(두 테이블 RLS 그대로), auth.uid()만 사용,
--    parent 재시험 행 FOR UPDATE 잠금(시도 번호 직렬화 + 미통과/통과 동시 요청 직렬화),
--    request id 멱등성(기존 unique (retest_id, request_id) 제약 + 같은 id 재요청 시 처음 시도 반환).
--    통과는 되돌릴 수 없는 상태 변경이라 request id를 필수로 받는다 (null이면 거부).
--
-- 바뀌지 않는 것
-- - [점수 없이 통과](기존 앱의 status 직접 update)는 그대로 쓴다 — 통과 점수는 선택 입력이다.
-- - 기존 미통과 시도/통과 재시험/원래 시험 결과(student_lesson_logs)는 수정·삭제·backfill하지 않는다.
--   과거 통과 기록에 점수를 만들지 않는다.
-- - record_retest_failure()는 그대로다. 성장왕/단어왕/연속 만점 계산은 재시험 테이블을 읽지 않는다.
--
-- 이전 앱 버전과의 호환: 이전 앱은 이 함수를 부르지 않으므로 통과 시도가 생기지 않는다 (CHECK 확장만으로는 동작 변화 없음).
-- 선행: 20261020000001_create_student_retest_attempts.sql

-- 1) result CHECK 확장 — result 컬럼을 검사하는 CHECK만 찾아 교체 (몇 번 실행해도 결과가 같다)
do $$
declare
  v_constraint record;
begin
  for v_constraint in
    select con.conname
      from pg_constraint con
     where con.conrelid = 'public.student_retest_attempts'::regclass
       and con.contype = 'c'
       and pg_get_constraintdef(con.oid) ~ '\mresult\M'
  loop
    execute format('alter table public.student_retest_attempts drop constraint %I', v_constraint.conname);
  end loop;
end;
$$;

alter table public.student_retest_attempts
  add constraint student_retest_attempts_result_check check (result in ('failed', 'passed'));

comment on column public.student_retest_attempts.result is
  '시도 결과: failed = [미통과 저장], passed = [성적 저장 및 통과] (점수 없이 통과는 시도 row 없음)';

-- 2) [성적 저장 및 통과]
create or replace function public.record_retest_pass(
  p_retest_id uuid,
  p_correct_count integer,
  p_total_questions integer,
  p_request_id uuid
)
returns public.student_retest_attempts
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_retest public.student_retests;
  v_attempt public.student_retest_attempts;
  v_next integer;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;
  if p_request_id is null then
    raise exception 'request_id_required';
  end if;
  if p_total_questions is null or p_total_questions < 1
     or p_correct_count is null or p_correct_count < 0
     or p_correct_count > p_total_questions then
    raise exception 'invalid_retest_score';
  end if;

  -- parent 잠금: 같은 재시험에 대한 통과/미통과/점수 없이 통과 요청이 동시에 와도 하나씩 처리된다
  select * into v_retest
    from public.student_retests
   where id = p_retest_id and user_id = v_user
   for update;

  if not found then
    raise exception 'retest_not_found';
  end if;

  -- 같은 요청의 재전송(더블 클릭/네트워크 재시도) → 처음 만든 통과 시도를 그대로 돌려준다
  select * into v_attempt
    from public.student_retest_attempts
   where retest_id = p_retest_id and request_id = p_request_id;
  if found then
    if v_attempt.result = 'passed' then
      return v_attempt;
    end if;
    raise exception 'request_conflict';
  end if;

  if v_retest.status not in ('pending', 'failed') then
    raise exception 'retest_not_active';
  end if;

  select coalesce(max(attempt_no), 0) + 1 into v_next
    from public.student_retest_attempts
   where retest_id = p_retest_id;

  insert into public.student_retest_attempts (
    user_id, workspace_id, retest_id, attempt_no, result, correct_count, total_questions, request_id
  ) values (
    v_user, v_retest.workspace_id, p_retest_id, v_next, 'passed', p_correct_count, p_total_questions, p_request_id
  )
  returning * into v_attempt;

  update public.student_retests
     set status = 'passed', passed_at = v_attempt.attempted_at, last_checked_at = v_attempt.attempted_at
   where id = p_retest_id and user_id = v_user;

  return v_attempt;
end;
$$;

revoke all on function public.record_retest_pass(uuid, integer, integer, uuid) from public;
revoke all on function public.record_retest_pass(uuid, integer, integer, uuid) from anon;
grant execute on function public.record_retest_pass(uuid, integer, integer, uuid) to authenticated;
