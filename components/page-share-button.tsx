"use client";

import { Share2 } from "lucide-react";
import { usePathname } from "next/navigation";
import { useState } from "react";

import { PageShareDialog } from "@/components/page-share-dialog";
import { OverlayPortal } from "@/components/ui/overlay-portal";
import { isShareablePath } from "@/lib/share/constants";

// 전역 "이 페이지 공유" 버튼 — AppShell의 Sidebar가 화면 폭별로 한 곳씩 렌더한다:
//   sidebar  : lg+ 사이드바 상단 (전체 폭 버튼)
//   topbar   : lg 미만 상단 바 오른쪽
//   floating : lg+ 사이드바를 접었을 때 좌상단 펼치기 버튼 아래
// 설정·작성/수정 화면에서는 숨긴다 (lib/share/constants의 isShareablePath).
// 다이얼로그는 body 포털 — 본문(<main>) 스냅샷에 찍히지 않는다.

type Variant = "sidebar" | "topbar" | "floating";

export function PageShareButton({ variant }: { variant: Variant }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  if (!isShareablePath(pathname)) {
    return null;
  }

  const button =
    variant === "sidebar" ? (
      <div className="hidden px-3 pt-3 lg:block">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#dcdce2] bg-white text-sm font-medium text-[#33333b] transition hover:bg-[#f4f4f6]"
        >
          <Share2 className="h-4 w-4 text-[#6d5aa8]" aria-hidden />
          이 페이지 공유
        </button>
      </div>
    ) : variant === "topbar" ? (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="이 페이지 공유"
        className="ml-auto flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-[#4c4c55] transition hover:bg-[#f4f4f6]"
      >
        <Share2 className="h-[18px] w-[18px] text-[#6d5aa8]" aria-hidden />
        공유
      </button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="이 페이지 공유"
        title="이 페이지 공유"
        className="fixed left-3 top-16 z-30 hidden h-11 w-11 items-center justify-center rounded-xl border border-[#e6e6ea] bg-white/95 text-[#6d5aa8] shadow-sm backdrop-blur-sm transition hover:bg-[#f4f4f6] lg:flex"
      >
        <Share2 className="h-5 w-5" aria-hidden />
      </button>
    );

  return (
    <>
      {button}
      {open ? (
        <OverlayPortal>
          <PageShareDialog onClose={() => setOpen(false)} />
        </OverlayPortal>
      ) : null}
    </>
  );
}
