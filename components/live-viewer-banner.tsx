import { Eye, LogOut } from "lucide-react";

// 앱 둘러보기 링크(보기 전용)로 들어온 사람에게 사이드바 위쪽에 늘 보이는 안내.
// [나가기]는 일반 <a> — 보기 모드 cookie를 지우는 라우트로 전체 페이지 이동해야 한다.
export function LiveViewerBanner({ ownerName }: { ownerName: string }) {
  return (
    <div className="px-3 pt-3">
      <div className="rounded-xl border border-[#d9e3f7] bg-[#f3f7ff] px-3 py-2.5">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-[#2f4a80]">
          <Eye className="h-4 w-4" aria-hidden />
          보기 전용
        </div>
        <p className="caption-text mt-0.5 text-[#5b6b8c]">
          {ownerName ? `${ownerName} 선생님이 공유한 강사 일지예요. ` : "공유받은 강사 일지예요. "}
          둘러볼 수만 있고 저장·수정은 안 돼요.
        </p>
        {/* 전체 페이지 이동이어야 한다 — 보기 모드에서 받아 둔 화면 캐시를 버리고 cookie를 지운다 */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          href="/v/exit"
          className="mt-2 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-xs font-medium text-[#3d5a99] transition hover:bg-[#e6eefc]"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden />
          나가기
        </a>
      </div>
    </div>
  );
}
