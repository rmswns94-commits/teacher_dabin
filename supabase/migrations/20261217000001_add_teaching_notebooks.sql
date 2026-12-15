-- 노트 구분: 수업 방식 / 교육 철학이 같은 "구역 > 페이지 > 블록" 엔진을 쓴다 — additive, idempotent.
--
-- 설계
-- - teaching_method_sections.notebook 으로 어느 메뉴의 구역인지 나눈다.
--     'methods'    강사 기록 > 수업 방식 (/teaching-methods)
--     'philosophy' 강사 기록 > 교육 철학 (/pretty-words)
--   페이지는 구역을 따라가므로 페이지 테이블은 바꾸지 않는다.
--   다른 노트의 구역으로 페이지를 옮기는 것은 앱이 막는다 (같은 계정·같은 학원 데이터라 RLS 범위는 그대로).
-- - RLS/Storage 정책은 20261216 그대로 (본인 + 현재 학원).
--
-- 기존 데이터: 지금 있는 구역은 모두 'methods'(수업 방식)가 된다. 다른 row 변경/삭제 없음.
-- 선행: 20261216000002_create_teaching_methods.sql (먼저 실행)

alter table public.teaching_method_sections
  add column if not exists notebook text not null default 'methods';

alter table public.teaching_method_sections
  drop constraint if exists teaching_method_sections_notebook_check;
alter table public.teaching_method_sections
  add constraint teaching_method_sections_notebook_check
  check (notebook in ('methods', 'philosophy'));

create index if not exists teaching_method_sections_workspace_notebook_order_idx
  on public.teaching_method_sections (workspace_id, notebook, sort_order);
