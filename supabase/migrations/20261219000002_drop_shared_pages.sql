-- 보기 전용 화면 링크(/s/<token>) 기능 종료 — 화면 사본 테이블과 공개 열람 함수를 지운다.
--
-- - 공유는 이제 앱 둘러보기 링크(live_shares)와 PDF 파일만 남는다. 앱은 shared_pages를 더 이상 쓰지 않고,
--   예전 /s/... 주소는 DB를 보지 않고 "더 이상 볼 수 없어요" 안내만 보여준다.
-- - 되돌릴 수 없다: 저장돼 있던 화면 사본(학생 이름·기록이 담겼을 수 있음)이 모두 지워진다.
--   2026-12-16 사용자가 삭제를 확인했다.
-- - 정책·인덱스·권한은 테이블과 함께 지워진다. 다른 테이블·함수는 이 테이블을 참조하지 않는다.
-- - 여러 번 실행해도 같다 (if exists).

drop function if exists public.get_shared_page(text);
drop table if exists public.shared_pages;
