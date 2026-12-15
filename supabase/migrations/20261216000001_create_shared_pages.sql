-- 페이지 공유(보기 전용 링크) — additive, idempotent.
--
-- 설계
-- - [공유] 버튼을 누른 순간의 화면을 정화된 HTML/CSS 스냅샷으로 저장하고, 추측 불가능한 토큰
--   링크(/s/<token>)로 로그인 없이 "읽기만" 할 수 있게 한다. 스냅샷은 굳은 HTML이라 받은 사람이
--   앱 데이터에 접근하거나 수정할 방법이 구조적으로 없다 (공개 라우트는 CSP로 스크립트도 차단).
-- - 원본을 고쳐도 링크 내용은 그대로다 (공유 시점의 화면). 다시 공유하면 새 링크가 생긴다.
-- - 기본은 만료 없음(expires_at null) — 해제하기 전까지 계속 볼 수 있다. 기간을 고르면 최대 31일
--   (앱 선택지 1/7/30일). 해제 = row 삭제 (즉시 볼 수 없게 됨).
-- - 학생 이름·점수 등 개인정보가 담길 수 있으므로 본인만 목록/삭제할 수 있고,
--   익명(anon)은 테이블을 직접 읽지 못하며 get_shared_page(token) RPC로 "유효한 토큰 1건"만 받는다.
-- - 학원(workspace) 단위가 아니라 계정 단위다: 학원을 옮겨도 내가 만든 링크 목록은 그대로 보인다.
--   데이터 초기화(reset_teacher_workspace)와도 무관하다 (함수 본문을 다시 정의하지 않음).
--
-- 기존 데이터: 새 테이블/함수 추가뿐. 기존 row 변경/삭제 없음.
-- 다시 실행해도 안전하다: 만료 없는 링크 지원 전 버전을 이미 적용한 DB도 이 파일을 한 번 더 실행하면
-- expires_at이 null 허용으로 바뀐다 (아래 "만료 없음 지원" 블록).

create table if not exists public.shared_pages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- 24바이트 난수 base64url (32자) — 링크 그 자체가 열람 권한이다
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{32}$'),
  title text not null check (char_length(title) between 1 and 100),
  -- 공유한 화면 경로 (목록 표시용, 예: /students/…)
  source_path text not null check (char_length(source_path) between 1 and 500),
  content_html text not null check (octet_length(content_html) <= 3000000),
  css text not null check (octet_length(css) <= 1000000),
  -- 캡처 당시 본문 폭(px) — PDF 레이아웃 폭 기준
  capture_width integer not null check (capture_width between 320 and 2400),
  html_class text not null default '' check (char_length(html_class) <= 1000),
  body_class text not null default '' check (char_length(body_class) <= 1000),
  font_size text check (font_size in ('large', 'xlarge')),
  -- null = 만료 없음
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  constraint shared_pages_expiry_window check (
    expires_at is null or (expires_at > created_at and expires_at <= created_at + interval '31 days')
  )
);

-- 만료 없음 지원 (이전 버전으로 이미 만든 테이블 갱신 — 새로 만든 테이블에는 변화 없음)
alter table public.shared_pages alter column expires_at drop not null;
alter table public.shared_pages drop constraint if exists shared_pages_expiry_window;
alter table public.shared_pages add constraint shared_pages_expiry_window check (
  expires_at is null or (expires_at > created_at and expires_at <= created_at + interval '31 days')
);

create index if not exists shared_pages_user_created_idx
  on public.shared_pages (user_id, created_at desc);

alter table public.shared_pages enable row level security;

-- 테이블 권한도 명시한다 (RLS와 이중 방어): 로그인 사용자는 select/insert/delete만,
-- 익명은 테이블 권한 없음 — 아래 get_shared_page RPC로만 읽는다.
revoke all on table public.shared_pages from anon;
revoke update, truncate, references, trigger on table public.shared_pages from authenticated;
grant select, insert, delete on table public.shared_pages to authenticated;

-- 본인 링크만 목록/생성/삭제. 수정(update)은 없다 — 내용을 바꾸려면 새로 공유한다.
drop policy if exists "shared_pages_select_own" on public.shared_pages;
create policy "shared_pages_select_own" on public.shared_pages
for select using (auth.uid() = user_id);

drop policy if exists "shared_pages_insert_own" on public.shared_pages;
create policy "shared_pages_insert_own" on public.shared_pages
for insert with check (auth.uid() = user_id);

drop policy if exists "shared_pages_delete_own" on public.shared_pages;
create policy "shared_pages_delete_own" on public.shared_pages
for delete using (auth.uid() = user_id);

-- 공개 열람: 토큰이 정확히 일치하고 만료 없음이거나 기간이 남은 1건만. 없거나 만료면 0행
-- (만료/해제/없음을 구분하지 않는다 — 토큰 존재 여부를 알려주지 않기 위해).
create or replace function public.get_shared_page(p_token text)
returns table (
  title text,
  source_path text,
  content_html text,
  css text,
  capture_width integer,
  html_class text,
  body_class text,
  font_size text,
  created_at timestamptz,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    s.title,
    s.source_path,
    s.content_html,
    s.css,
    s.capture_width,
    s.html_class,
    s.body_class,
    s.font_size,
    s.created_at,
    s.expires_at
  from public.shared_pages s
  where p_token ~ '^[A-Za-z0-9_-]{32}$'
    and s.token = p_token
    and (s.expires_at is null or s.expires_at > now())
  limit 1;
$$;

revoke all on function public.get_shared_page(text) from public;
grant execute on function public.get_shared_page(text) to anon, authenticated;
