-- 학원 정보(학원 기본 정보 시트) — additive, idempotent.
--
-- 설계
-- - 학원(workspace) 하나에 row 하나. 다른 학원으로 전환하면 그 학원의 정보가 보인다.
-- - 노션 "학원 기본 정보 시트"의 5개 영역을 영역별 jsonb 컬럼으로 둔다:
--     basics        기본 정보        [{label, value, secret}]
--     facility      출입 · 시설      [{label, value, secret}]
--     accounts      업무 사이트 · 계정 [{site, purpose, loginId, password}]
--     grade_tables  평가 · 등급 기준  [{title, rules, rows:[{grade, range, ratio}], note}]
--     procedures    데스크 · 행정 절차 [{title, steps}]
--   항목(행)을 자유롭게 추가/삭제해야 해서 정규화된 컬럼 대신 jsonb다. 영역을 컬럼으로
--   나눠 두었기 때문에 한 영역만 저장해도 다른 영역을 덮어쓰지 않는다 (read-modify-write 없음).
--   모양 검증은 앱(zod)이 하고, DB는 "배열이어야 한다"만 강제한다.
-- - 비밀번호·출입 비번이 들어가는 표다. 다른 업무 테이블과 같은 RLS(본인 + 현재 학원)로만
--   읽고 쓴다. 로그에 값을 남기지 않는다 (앱 쪽 규약).
-- - 데이터 초기화(reset_teacher_workspace)에는 넣지 않는다 — 수업 데이터 초기화와 별개로
--   학원 정보는 남겨 둔다 (함수 본문을 다시 정의하지 않으므로 기존 동작에 영향 없음).
--
-- 기존 데이터: 새 테이블 추가뿐. 기존 row 변경/삭제 없음.
-- 선행: 20260920000001_create_workspaces.sql

create table if not exists public.academy_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- 학원(Workspace) 단위 격리 — 다른 업무 테이블과 같은 방식
  workspace_id uuid not null default public.current_workspace_id()
    references public.workspaces(id) on delete cascade,
  basics jsonb not null default '[]'::jsonb check (jsonb_typeof(basics) = 'array'),
  facility jsonb not null default '[]'::jsonb check (jsonb_typeof(facility) = 'array'),
  accounts jsonb not null default '[]'::jsonb check (jsonb_typeof(accounts) = 'array'),
  grade_tables jsonb not null default '[]'::jsonb check (jsonb_typeof(grade_tables) = 'array'),
  procedures jsonb not null default '[]'::jsonb check (jsonb_typeof(procedures) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 학원당 하나. 앱은 이 제약으로 upsert(on conflict workspace_id)한다.
create unique index if not exists academy_profiles_workspace_key
  on public.academy_profiles (workspace_id);

drop trigger if exists academy_profiles_updated_at on public.academy_profiles;
create trigger academy_profiles_updated_at
  before update on public.academy_profiles
  for each row execute function public.handle_updated_at();

alter table public.academy_profiles enable row level security;

-- 본인 기록만 읽고 쓴다.
drop policy if exists "academy_profiles_select_own" on public.academy_profiles;
create policy "academy_profiles_select_own" on public.academy_profiles
for select using (auth.uid() = user_id);

drop policy if exists "academy_profiles_insert_own" on public.academy_profiles;
create policy "academy_profiles_insert_own" on public.academy_profiles
for insert with check (auth.uid() = user_id);

drop policy if exists "academy_profiles_update_own" on public.academy_profiles;
create policy "academy_profiles_update_own" on public.academy_profiles
for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "academy_profiles_delete_own" on public.academy_profiles;
create policy "academy_profiles_delete_own" on public.academy_profiles
for delete using (auth.uid() = user_id);

-- 학원 격리 (다른 업무 테이블과 동일한 restrictive 정책).
-- 활성 학원이 아닌 학원의 정보는 읽지도 쓰지도 못한다.
drop policy if exists "academy_profiles_workspace_scope" on public.academy_profiles;
create policy "academy_profiles_workspace_scope" on public.academy_profiles
as restrictive
for all
using (workspace_id = public.current_workspace_id())
with check (workspace_id = public.current_workspace_id());
