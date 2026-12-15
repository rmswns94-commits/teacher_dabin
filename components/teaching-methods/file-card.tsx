"use client";

import { Download, ExternalLink, Eye, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { OverlayPortal } from "@/components/ui/overlay-portal";
import {
  fileKindMeta,
  fileKindOfPath,
  formatFileSize,
  storedFileExtension,
} from "@/lib/teaching-methods/file-types";
import { cn } from "@/lib/utils";
import type { BlockOf } from "@/lib/validation/teaching-methods";

// 노트의 첨부 파일 카드 — [열기] [다운로드].
// 버튼 주소는 앱 주소(/teaching-methods/{페이지}/files/{파일})이고, 서버가 권한을 확인한 뒤 1시간짜리
// 임시 주소(signed URL)로 보낸다 — 페이지를 오래 열어 둬도 링크가 깨지지 않고, 앱 둘러보기 링크에서도 같다.
// 열기: 사진·영상·소리는 앱 안 미리보기, PDF·텍스트는 새 창(브라우저 뷰어),
//       워드·엑셀·PPT는 iPhone/iPad에서만 새 창(Safari 미리보기 → Word·Excel 앱으로 넘기기),
//       한글·압축은 [다운로드]만 (기기의 한컴오피스 등으로 열기).

// iPhone/iPad(Safari·홈 화면 앱) — 오피스 문서를 브라우저가 바로 보여 준다.
// iPadOS는 데스크톱 Safari처럼 "Macintosh"로 알리므로 터치 지점 수로 구분한다.
function detectAppleTouch() {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

const noopSubscribe = () => () => {};

export function useAppleTouchDevice() {
  return useSyncExternalStore(noopSubscribe, detectAppleTouch, () => false);
}

export function FileBadge({ path, className }: { path: string; className?: string }) {
  const kind = fileKindOfPath(path);
  const ext = storedFileExtension(path) ?? "";
  return (
    <span
      aria-hidden
      className={cn(
        "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[0.7rem] font-bold uppercase tracking-tight",
        fileKindMeta[kind].badgeClass,
        className,
      )}
    >
      {ext.length > 4 ? ext.slice(0, 4) : ext}
    </span>
  );
}

function FilePreview({
  block,
  src,
  onClose,
}: {
  block: BlockOf<"file">;
  src: string;
  onClose: () => void;
}) {
  const kind = fileKindOfPath(block.path);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <OverlayPortal>
      <div
        className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-[#26262b]/90 p-4"
        role="dialog"
        aria-modal="true"
        aria-label={`${block.name} 미리보기`}
        onClick={onClose}
      >
        <button
          type="button"
          aria-label="닫기"
          onClick={onClose}
          className="absolute right-4 top-4 flex h-11 w-11 items-center justify-center rounded-full bg-white/90 text-[#33333b]"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
        {/* 미리보기 안을 눌러도 닫히지 않게 (영상 조작) */}
        <div className="flex max-h-[85vh] max-w-full flex-col items-center" onClick={(event) => event.stopPropagation()}>
          {kind === "image" ? (
            // signed URL(비공개 Storage)로 이어지는 주소라 next/image 최적화를 쓰지 않는다
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt={block.name} className="max-h-[80vh] max-w-full rounded-lg object-contain" />
          ) : kind === "video" ? (
            <video src={src} controls playsInline autoPlay className="max-h-[80vh] max-w-full rounded-lg bg-black" />
          ) : (
            <div className="w-[min(28rem,calc(100vw-2rem))] rounded-2xl bg-white p-5">
              <audio src={src} controls autoPlay className="w-full" />
            </div>
          )}
        </div>
        <div className="mt-3 flex max-w-full items-center gap-3 text-sm text-white" onClick={(event) => event.stopPropagation()}>
          <span className="min-w-0 truncate">{block.name}</span>
          <a
            href={`${src}?download=1`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/90 px-3 py-1.5 font-medium text-[#33333b]"
          >
            <Download className="h-4 w-4" aria-hidden /> 다운로드
          </a>
        </div>
      </div>
    </OverlayPortal>
  );
}

const actionClass =
  "inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#e6e6ea] bg-white px-3 text-sm font-medium text-[#33333b] transition hover:bg-[#f4f4f6]";

export function FileAttachment({
  block,
  href,
}: {
  block: BlockOf<"file">;
  // 이 파일을 여는 앱 주소 (없으면 이름만 보여 준다 — 아직 저장 안 된 편집 중 파일)
  href: string | null;
}) {
  const [previewing, setPreviewing] = useState(false);
  const appleTouch = useAppleTouchDevice();
  const kind = fileKindOfPath(block.path);
  const meta = fileKindMeta[kind];
  const canOpen = meta.open === "inline" || meta.open === "tab" || (meta.open === "office" && appleTouch);

  return (
    <div className="my-2 flex flex-col gap-3 rounded-xl border border-[#e6e6ea] bg-white px-3 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <FileBadge path={block.path} />
        <div className="min-w-0">
          <div className="break-all font-medium leading-6 text-[#232327]">{block.name}</div>
          <div className="text-xs text-[#8a8a93]">
            {meta.label} · {formatFileSize(block.size)}
          </div>
        </div>
      </div>
      {href ? (
        <div className="flex shrink-0 gap-1.5 pl-14 sm:pl-0" data-share-exclude>
          {canOpen ? (
            meta.open === "inline" ? (
              <button type="button" className={actionClass} onClick={() => setPreviewing(true)}>
                <Eye className="h-4 w-4" aria-hidden /> 열기
              </button>
            ) : (
              <a href={href} target="_blank" rel="noopener" className={actionClass}>
                <ExternalLink className="h-4 w-4" aria-hidden /> 열기
              </a>
            )
          ) : null}
          <a href={`${href}?download=1`} className={actionClass}>
            <Download className="h-4 w-4" aria-hidden /> 다운로드
          </a>
        </div>
      ) : null}
      {previewing && href ? <FilePreview block={block} src={href} onClose={() => setPreviewing(false)} /> : null}
    </div>
  );
}
