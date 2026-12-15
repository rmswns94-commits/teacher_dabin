-- 수업 방식 (강사 기록 > 수업 방식) — additive, idempotent.
--
-- 설계
-- - 노션처럼 "구역(section) > 페이지(page) > 블록(blocks)" 구조로 수업 방식·매뉴얼을 적는다.
--     teaching_method_sections  구역 (예: 📘 교재 수업 방식, 💻 온라인 프로그램, 📝 성적 · 평가)
--     teaching_method_pages     페이지 하나 = 노션 페이지 하나. 본문은 블록 배열(jsonb)
--   블록 종류(제목/본문/목록/체크/강조/토글/표/이미지/링크…)는 자주 늘어나서 정규화하지 않고
--   jsonb 배열로 둔다. 모양 검증은 앱(zod)이 하고, DB는 "배열이어야 한다"만 강제한다.
--   페이지 단위로 저장하므로 한 페이지를 고쳐도 다른 페이지는 건드리지 않는다.
-- - 학원(workspace)마다 따로 — 다른 업무 테이블과 같은 RLS(본인 + 현재 학원)로만 읽고 쓴다.
--   페이지의 구역은 같은 학원의 구역이어야 한다 (복합 FK).
-- - 구역에 페이지가 남아 있으면 구역을 지울 수 없다 (on delete restrict) — 앱은 비어 있을 때만 삭제한다.
-- - 이미지: 비공개 Storage bucket "teaching-method-images". 경로 첫 폴더가 학원 id
--   ({workspace_id}/{파일}.webp)이고, 현재 학원 폴더만 읽고/올리고/지울 수 있다.
--   화면은 짧게 만료되는 signed URL로만 보여준다.
-- - 데이터 초기화(reset_teacher_workspace)에는 넣지 않는다 — 학원 정보처럼 매뉴얼은 남겨 둔다
--   (함수 본문을 다시 정의하지 않으므로 기존 동작에 영향 없음).
--
-- 기존 데이터: 새 테이블/bucket/policy 추가뿐. 기존 row 변경/삭제 없음.
-- 선행: 20260920000001_create_workspaces.sql

/* ------------------------------------------------------------------ */
/* 구역                                                                 */

create table if not exists public.teaching_method_sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null default public.current_workspace_id()
    references public.workspaces(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 40),
  icon text not null default '📘' check (char_length(icon) between 1 and 16),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 페이지의 복합 FK(section_id, workspace_id)가 참조할 키
create unique index if not exists teaching_method_sections_id_workspace_key
  on public.teaching_method_sections (id, workspace_id);

create index if not exists teaching_method_sections_workspace_order_idx
  on public.teaching_method_sections (workspace_id, sort_order);

drop trigger if exists teaching_method_sections_updated_at on public.teaching_method_sections;
create trigger teaching_method_sections_updated_at
  before update on public.teaching_method_sections
  for each row execute function public.handle_updated_at();

alter table public.teaching_method_sections enable row level security;

drop policy if exists "teaching_method_sections_select_own" on public.teaching_method_sections;
create policy "teaching_method_sections_select_own" on public.teaching_method_sections
for select using (auth.uid() = user_id);

drop policy if exists "teaching_method_sections_insert_own" on public.teaching_method_sections;
create policy "teaching_method_sections_insert_own" on public.teaching_method_sections
for insert with check (auth.uid() = user_id);

drop policy if exists "teaching_method_sections_update_own" on public.teaching_method_sections;
create policy "teaching_method_sections_update_own" on public.teaching_method_sections
for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "teaching_method_sections_delete_own" on public.teaching_method_sections;
create policy "teaching_method_sections_delete_own" on public.teaching_method_sections
for delete using (auth.uid() = user_id);

drop policy if exists "teaching_method_sections_workspace_scope" on public.teaching_method_sections;
create policy "teaching_method_sections_workspace_scope" on public.teaching_method_sections
as restrictive
for all
using (workspace_id = public.current_workspace_id())
with check (workspace_id = public.current_workspace_id());

/* ------------------------------------------------------------------ */
/* 페이지                                                               */

create table if not exists public.teaching_method_pages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid not null default public.current_workspace_id()
    references public.workspaces(id) on delete cascade,
  section_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  icon text not null default '📄' check (char_length(icon) between 1 and 16),
  blocks jsonb not null default '[]'::jsonb check (jsonb_typeof(blocks) = 'array'),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 같은 학원의 구역에만 들어간다. 구역에 페이지가 있으면 구역 삭제 불가.
  constraint teaching_method_pages_section_fkey
    foreign key (section_id, workspace_id)
    references public.teaching_method_sections (id, workspace_id)
    on delete restrict
);

create index if not exists teaching_method_pages_section_order_idx
  on public.teaching_method_pages (section_id, sort_order);

create index if not exists teaching_method_pages_workspace_idx
  on public.teaching_method_pages (workspace_id);

drop trigger if exists teaching_method_pages_updated_at on public.teaching_method_pages;
create trigger teaching_method_pages_updated_at
  before update on public.teaching_method_pages
  for each row execute function public.handle_updated_at();

alter table public.teaching_method_pages enable row level security;

drop policy if exists "teaching_method_pages_select_own" on public.teaching_method_pages;
create policy "teaching_method_pages_select_own" on public.teaching_method_pages
for select using (auth.uid() = user_id);

drop policy if exists "teaching_method_pages_insert_own" on public.teaching_method_pages;
create policy "teaching_method_pages_insert_own" on public.teaching_method_pages
for insert with check (auth.uid() = user_id);

drop policy if exists "teaching_method_pages_update_own" on public.teaching_method_pages;
create policy "teaching_method_pages_update_own" on public.teaching_method_pages
for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "teaching_method_pages_delete_own" on public.teaching_method_pages;
create policy "teaching_method_pages_delete_own" on public.teaching_method_pages
for delete using (auth.uid() = user_id);

drop policy if exists "teaching_method_pages_workspace_scope" on public.teaching_method_pages;
create policy "teaching_method_pages_workspace_scope" on public.teaching_method_pages
as restrictive
for all
using (workspace_id = public.current_workspace_id())
with check (workspace_id = public.current_workspace_id());

/* ------------------------------------------------------------------ */
/* 이미지 (Storage)                                                     */

-- 비공개 bucket. 한 장 5MB까지 (앱이 올리기 전에 1600px WebP/JPEG로 줄인다).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'teaching-method-images',
  'teaching-method-images',
  false,
  5242880,
  array['image/webp', 'image/png', 'image/jpeg', 'image/gif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 경로 첫 폴더 = 현재 학원 id. 학원은 계정 한 명의 것이므로 본인 + 현재 학원만 접근한다.
drop policy if exists "teaching_method_images_select" on storage.objects;
create policy "teaching_method_images_select" on storage.objects
for select to authenticated
using (
  bucket_id = 'teaching-method-images'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);

drop policy if exists "teaching_method_images_insert" on storage.objects;
create policy "teaching_method_images_insert" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'teaching-method-images'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);

drop policy if exists "teaching_method_images_update" on storage.objects;
create policy "teaching_method_images_update" on storage.objects
for update to authenticated
using (
  bucket_id = 'teaching-method-images'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
)
with check (
  bucket_id = 'teaching-method-images'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);

drop policy if exists "teaching_method_images_delete" on storage.objects;
create policy "teaching_method_images_delete" on storage.objects
for delete to authenticated
using (
  bucket_id = 'teaching-method-images'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);
