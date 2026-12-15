-- 앱 둘러보기 링크(실시간 보기 전용) — additive, idempotent.
--
-- 설계
-- - 링크(/v/<token>)를 연 사람은 로그인 없이 "실제 앱"을 읽기 전용으로 돌아다닌다. 스냅샷이 아니라
--   지금 데이터가 보인다. 왼쪽 메뉴 중 공유한 사람이 잠근 메뉴(locked_menus)는 열 수 없다.
-- - 데이터는 익명(anon) 역할로 읽는다. 익명이 읽을 수 있는 조건은 요청 헤더 x-dabin-live 가
--   유효한 링크의 서명과 맞을 때뿐이다:
--     header = HMAC-SHA256(서버 비밀값 SHARE_VIEW_SECRET, token)  ← 서버만 계산할 수 있다
--     DB에는 sha256(header)만 저장 (signature_hash)
--   토큰(링크)만으로는 DB API를 직접 부를 수 없다 — 서버 비밀값이 있어야 헤더를 만들 수 있으므로,
--   메뉴 잠금·비밀번호 가림 같은 앱 규칙을 건너뛰어 데이터를 읽을 길이 없다.
-- - 링크는 만든 순간의 학원(workspace) 하나만 보여준다. 학원을 옮겨도 링크가 보여주는 학원은 그대로.
-- - 쓰기는 구조적으로 불가능하다: 익명에게는 select 정책만 추가한다 (insert/update/delete 정책 없음,
--   쓰기 RPC는 기존대로 anon 실행 권한 없음). 앱 서버도 보기 모드에서는 쓰기 요청을 보내지 않는다.
-- - 해제 = row 삭제 → 즉시 아무것도 읽을 수 없다. 만료(expires_at)가 지나도 마찬가지.
-- - 읽기 허용 테이블은 아래 목록에 이름으로 적은 것만이다. 임시 저장(daily_log_drafts), 피드백,
--   학원 목록(workspaces), 공유 테이블은 넣지 않는다. 새 테이블은 이 목록에 추가해야 보인다.
--
-- 기존 동작 변화
-- - current_workspace_id(): 로그인 사용자는 이전과 똑같다. 로그인하지 않은 요청일 때만 유효한
--   보기 링크의 학원을 돌려준다 (아니면 null → 아무 행도 통과하지 못함).
-- - 상담/재시험/재시험 기록의 "부모 소유 확인" restrictive 정책 3개를 authenticated 전용으로 바꾼다
--   (auth.uid()로 비교하는 정책이라 익명 읽기를 모두 막기 때문). 이 정책은 쓰기 정합성용이고,
--   익명은 쓰기가 없으므로 영향이 없다. 로그인 사용자에게는 이전과 똑같이 적용된다.
--   ※ 그 정책을 만든 migration을 다시 실행하면 대상이 public으로 돌아가 보기 링크에서 상담/재시험만
--     비어 보인다 (안전한 쪽으로 실패). 그때는 이 파일을 한 번 더 실행하면 된다.
--
-- 기존 데이터: 새 테이블/함수/정책 추가뿐. 기존 row 변경/삭제 없음. 다시 실행해도 안전하다.

create table if not exists public.live_shares (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  -- 24바이트 난수 base64url (32자) — 링크 주소. 설정에서 다시 복사할 수 있게 보관한다.
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  -- sha256(HMAC 헤더) hex — DB가 헤더를 확인하는 값
  signature_hash text not null unique check (signature_hash ~ '^[0-9a-f]{64}$'),
  title text not null check (char_length(title) between 1 and 100),
  -- 보는 사람에게 보여줄 이름 ("○○ 선생님의 강사 일지")
  owner_name text not null default '' check (char_length(owner_name) <= 60),
  -- 링크를 열면 처음 보여줄 화면 (앱 경로)
  start_path text not null check (start_path ~ '^/[A-Za-z0-9/_-]*$' and char_length(start_path) <= 300),
  -- 잠근 왼쪽 메뉴 (앱의 메뉴 키). 설정에서 바꿀 수 있다.
  locked_menus text[] not null default '{}',
  -- null = 만료 없음
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint live_shares_locked_menus_known check (
    locked_menus <@ array[
      'dashboard', 'daily-logs', 'todos', 'groups', 'exams', 'retests', 'makeups',
      'students', 'attendance', 'growth-notes', 'pretty-words', 'reflections',
      'academy', 'teaching-methods'
    ]::text[]
  ),
  constraint live_shares_expiry_window check (
    expires_at is null or (expires_at > created_at and expires_at <= created_at + interval '31 days')
  )
);

create index if not exists live_shares_user_created_idx
  on public.live_shares (user_id, created_at desc);

alter table public.live_shares enable row level security;

-- 본인 링크만 목록/생성/잠금 변경/해제. 익명은 테이블 권한 없음 (아래 함수로만 확인).
revoke all on table public.live_shares from anon;
revoke all on table public.live_shares from authenticated;
grant select, insert, delete on table public.live_shares to authenticated;
grant update (locked_menus, title) on table public.live_shares to authenticated;

drop policy if exists "live_shares_select_own" on public.live_shares;
create policy "live_shares_select_own" on public.live_shares
for select to authenticated using (auth.uid() = user_id);

-- 만드는 학원은 본인 학원이어야 한다
drop policy if exists "live_shares_insert_own" on public.live_shares;
create policy "live_shares_insert_own" on public.live_shares
for insert to authenticated with check (
  auth.uid() = user_id
  and exists (
    select 1 from public.workspaces w
    where w.id = live_shares.workspace_id and w.user_id = auth.uid()
  )
);

drop policy if exists "live_shares_update_own" on public.live_shares;
create policy "live_shares_update_own" on public.live_shares
for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "live_shares_delete_own" on public.live_shares;
create policy "live_shares_delete_own" on public.live_shares
for delete to authenticated using (auth.uid() = user_id);

-- ── 요청 헤더로 유효한 보기 링크 찾기 ─────────────────────────────────────────────
-- 로그인하지 않은 요청(auth.uid() null)에서만 동작한다. 헤더가 없거나 형식이 틀리거나,
-- 해제·만료된 링크면 0행. security definer: live_shares는 익명이 직접 읽을 수 없다.
create or replace function public.live_share_current()
returns table (
  share_id uuid,
  owner_id uuid,
  workspace_id uuid,
  title text,
  owner_name text,
  start_path text,
  locked_menus text[],
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  with h as (
    select (nullif(current_setting('request.headers', true), '')::json ->> 'x-dabin-live') as sig
  )
  select l.id, l.user_id, l.workspace_id, l.title, l.owner_name, l.start_path, l.locked_menus, l.expires_at
  from h
  join public.live_shares l
    on l.signature_hash = encode(sha256(convert_to(h.sig, 'UTF8')), 'hex')
  join public.workspaces w
    on w.id = l.workspace_id and w.user_id = l.user_id
  where auth.uid() is null
    and h.sig ~ '^[0-9a-f]{64}$'
    and (l.expires_at is null or l.expires_at > now())
  limit 1
$$;

revoke all on function public.live_share_current() from public;
revoke all on function public.live_share_current() from anon;
revoke all on function public.live_share_current() from authenticated;

create or replace function public.live_share_owner()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.owner_id from public.live_share_current() c
$$;

create or replace function public.live_share_workspace()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.workspace_id from public.live_share_current() c
$$;

-- 정책/current_workspace_id() 안에서 불리므로 실행 권한이 필요하다 (로그인 사용자에게는 항상 null).
revoke all on function public.live_share_owner() from public;
revoke all on function public.live_share_workspace() from public;
grant execute on function public.live_share_owner() to anon, authenticated;
grant execute on function public.live_share_workspace() to anon, authenticated;

-- 앱 서버가 보기 모드를 시작할 때 부르는 확인 함수 — 유효하면 1행 (잠금 메뉴·시작 화면 등).
create or replace function public.get_live_share_session()
returns table (
  share_id uuid,
  owner_id uuid,
  workspace_id uuid,
  title text,
  owner_name text,
  start_path text,
  locked_menus text[],
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.live_share_current()
$$;

revoke all on function public.get_live_share_session() from public;
grant execute on function public.get_live_share_session() to anon;

-- ── 현재 학원: 로그인 사용자는 이전과 동일, 익명은 보기 링크의 학원 ─────────────────
create or replace function public.current_workspace_id()
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when auth.uid() is not null then (
      select w.id
      from public.workspaces w
      where w.user_id = auth.uid()
      order by w.activated_at desc, w.created_at asc
      limit 1
    )
    else public.live_share_workspace()
  end
$$;

revoke all on function public.current_workspace_id() from public;
grant execute on function public.current_workspace_id() to authenticated, anon;

-- ── 익명 읽기 정책 (보기 링크의 주인 데이터만, 학원 범위는 기존 restrictive 정책이 좁힌다) ──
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
    -- 아직 만들지 않은 테이블(해당 기능 migration 미적용)은 건너뛴다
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

-- 부모 소유 확인 정책은 로그인 사용자 전용으로 (위 "기존 동작 변화" 참고)
do $$
begin
  if to_regclass('public.student_consultations') is not null and exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'student_consultations' and policyname = 'student_consultations_student_scope'
  ) then
    alter policy "student_consultations_student_scope" on public.student_consultations to authenticated;
  end if;

  if to_regclass('public.student_retests') is not null and exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'student_retests' and policyname = 'student_retests_source_scope'
  ) then
    alter policy "student_retests_source_scope" on public.student_retests to authenticated;
  end if;

  if to_regclass('public.student_retest_attempts') is not null and exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'student_retest_attempts' and policyname = 'student_retest_attempts_parent_scope'
  ) then
    alter policy "student_retest_attempts_parent_scope" on public.student_retest_attempts to authenticated;
  end if;
end
$$;

-- 수업 방식 이미지: 보기 링크의 학원 폴더만 읽기 (signed URL 발급용)
drop policy if exists "teaching_method_images_live_share_select" on storage.objects;
create policy "teaching_method_images_live_share_select" on storage.objects
for select to anon
using (
  bucket_id = 'teaching-method-images'
  and (storage.foldername(name))[1] = (select public.live_share_workspace())::text
);
