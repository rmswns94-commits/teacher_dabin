-- 노트 첨부 파일 (수업 방식 · 교육 철학 페이지의 "파일" 블록) — additive, idempotent.
--
-- 설계
-- - 한글·워드·엑셀·파워포인트·PDF 등 파일을 페이지에 붙인다. 파일 정보(원래 이름·크기)는 페이지 블록(jsonb)에
--   들어가고, 파일 자체는 비공개 Storage bucket "teaching-method-files"에 둔다.
--   경로 = {학원 id}/{uuid}.{확장자} — 이미지 bucket(teaching-method-images)과 같은 규칙.
-- - 로그인 사용자: 현재 학원 폴더만 읽고/올리고/지울 수 있다 (이미지와 같은 정책).
-- - 앱 둘러보기 링크(보기 전용, anon): 링크의 학원 폴더만 "읽기"(signed URL 발급). 올리기·지우기 정책 없음.
--   메뉴 잠금은 앱이 지킨다 — 파일은 앱 주소(/teaching-methods/{페이지}/files/{파일})로만 열고,
--   서버가 그 페이지가 잠기지 않은 노트에 있고 블록에 그 파일이 있을 때만 signed URL을 만든다.
-- - 한 파일 50MB (Supabase Free 플랜의 파일당 최대 크기). 허용 형식은 앱의 확장자 표와 같다
--   (lib/validation/teaching-methods.ts TM_FILE_TYPES).
--
-- 기존 데이터: 새 bucket/policy 추가뿐. 기존 row 변경/삭제 없음. 다시 실행해도 같다.
-- 선행: 20261216000002_create_teaching_methods.sql, 20261218000001_create_live_shares.sql (live_share_workspace)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'teaching-method-files',
  'teaching-method-files',
  false,
  52428800,
  array[
    'application/x-hwp',
    'application/vnd.hancom.hwpx',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/pdf',
    'text/plain',
    'application/zip',
    'audio/mpeg',
    'audio/mp4',
    'audio/wav',
    'video/mp4',
    'video/quicktime',
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/heic'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- 로그인 사용자 — 경로 첫 폴더 = 현재 학원 id
drop policy if exists "teaching_method_files_select" on storage.objects;
create policy "teaching_method_files_select" on storage.objects
for select to authenticated
using (
  bucket_id = 'teaching-method-files'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);

drop policy if exists "teaching_method_files_insert" on storage.objects;
create policy "teaching_method_files_insert" on storage.objects
for insert to authenticated
with check (
  bucket_id = 'teaching-method-files'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);

drop policy if exists "teaching_method_files_update" on storage.objects;
create policy "teaching_method_files_update" on storage.objects
for update to authenticated
using (
  bucket_id = 'teaching-method-files'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
)
with check (
  bucket_id = 'teaching-method-files'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);

drop policy if exists "teaching_method_files_delete" on storage.objects;
create policy "teaching_method_files_delete" on storage.objects
for delete to authenticated
using (
  bucket_id = 'teaching-method-files'
  and (storage.foldername(name))[1] = (select public.current_workspace_id())::text
);

-- 앱 둘러보기 링크(보기 전용) — 링크의 학원 폴더만 읽기 (signed URL 발급용)
drop policy if exists "teaching_method_files_live_share_select" on storage.objects;
create policy "teaching_method_files_live_share_select" on storage.objects
for select to anon
using (
  bucket_id = 'teaching-method-files'
  and (storage.foldername(name))[1] = (select public.live_share_workspace())::text
);
