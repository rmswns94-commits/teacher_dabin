"use client";

import { Check, Copy, Download, Link2, Loader2, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DragGrip, dialogDragHandleClass, useDraggableDialog } from "@/components/ui/draggable-dialog";
import { todayDateString } from "@/lib/dates";
import { capturePageSnapshot, SHARE_ROOT_SELECTOR, type PageSnapshot } from "@/lib/share/capture";
import {
  DEFAULT_SHARE_EXPIRY_DAYS,
  PDF_FORMAT_LABELS,
  PDF_FORMATS,
  pdfFileName,
  SHARE_EXPIRY_OPTIONS,
  shareExpiryLabel,
  type PdfFormat,
  type ShareExpiryDays,
} from "@/lib/share/constants";
import { cn } from "@/lib/utils";

// "이 페이지 공유" 다이얼로그 — 지금 보이는 본문 화면을 굳혀서
//   1) 보기 전용 링크(/s/<token>, 로그인 없이 열람·수정 불가)로 공유하거나
//   2) PDF 파일(A4 여러 장 / 긴 한 장)로 만들어 공유·저장한다.
// 스냅샷은 [링크 만들기]/[PDF 만들기]를 누른 "그 순간"의 화면이다 (다이얼로그는 body 포털이라 찍히지 않음).
// 파일/링크 공유(navigator.share)는 생성이 끝난 뒤 별도 버튼으로 — iOS는 비동기 작업 뒤의 공유를
// 사용자 탭 없이 허용하지 않기 때문이다.

type LinkState =
  | { status: "idle" }
  | { status: "busy" }
  // expiresAt null = 만료 없음
  | { status: "done"; url: string; expiresAt: string | null }
  | { status: "error"; message: string };

type PdfState =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "done"; file: File; objectUrl: string }
  | { status: "error"; message: string };

const PDF_FORMAT_HINTS: Record<PdfFormat, string> = {
  a4: "인쇄용 · 카드가 쪽 경계에서 잘리지 않아요",
  long: "폰으로 보기 좋게 · 쪽 나눔 없이 이어져요",
};

const expiryFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "long",
  day: "numeric",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

// 캡처 전에 한 프레임 양보 — "만드는 중" 표시가 먼저 그려지게
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

function readPageTitle(): string {
  const heading = document.querySelector(`${SHARE_ROOT_SELECTOR} h1`);
  return (heading?.textContent ?? "").replace(/\s+/g, " ").trim() || "현재 화면";
}

async function errorMessageOf(response: Response, fallback: string): Promise<string> {
  const data = (await response.json().catch(() => null)) as { error?: string } | null;
  return data?.error || fallback;
}

function takeSnapshot(): PageSnapshot | null {
  try {
    return capturePageSnapshot();
  } catch {
    return null;
  }
}

export function PageShareDialog({ onClose }: { onClose: () => void }) {
  const [pageTitle] = useState(readPageTitle);
  const [expiryDays, setExpiryDays] = useState<ShareExpiryDays>(DEFAULT_SHARE_EXPIRY_DAYS);
  const [format, setFormat] = useState<PdfFormat>("a4");
  const [link, setLink] = useState<LinkState>({ status: "idle" });
  const [pdf, setPdf] = useState<PdfState>({ status: "idle" });
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const linkInputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const { attachPanel, handleProps } = useDraggableDialog();

  // 만든 PDF의 object URL은 닫을 때 정리
  useEffect(
    () => () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    },
    [],
  );

  // Esc로 닫기 — 문서 전체에서 받는다. 링크/PDF를 만든 뒤에는 눌렀던 버튼이 사라져 포커스가
  // body로 빠지므로, 다이얼로그 요소의 onKeyDown만으로는 Esc가 닿지 않는다.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const busy = link.status === "busy" || pdf.status === "busy";

  const createLink = async () => {
    if (busy) return;
    setNotice(null);
    setLink({ status: "busy" });
    await nextFrame();
    const snapshot = takeSnapshot();
    if (!snapshot) {
      setLink({ status: "error", message: "화면을 읽지 못했어요. 페이지를 새로고침한 뒤 다시 시도해주세요." });
      return;
    }
    try {
      const response = await fetch("/api/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...snapshot, expiresInDays: expiryDays }),
      });
      if (!response.ok) {
        setLink({ status: "error", message: await errorMessageOf(response, "링크를 만들지 못했어요. 잠시 후 다시 시도해주세요.") });
        return;
      }
      const data = (await response.json()) as { token: string; expiresAt: string | null };
      setLink({ status: "done", url: `${window.location.origin}/s/${data.token}`, expiresAt: data.expiresAt });
    } catch {
      setLink({ status: "error", message: "인터넷 연결을 확인한 뒤 다시 시도해주세요." });
    }
  };

  const copyLink = async () => {
    if (link.status !== "done") return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setNotice("링크를 복사했어요. 카카오톡 등에 붙여넣어 보내세요.");
    } catch {
      // 클립보드 권한이 없으면 직접 복사할 수 있게 선택해 둔다
      linkInputRef.current?.select();
      setNotice("링크를 길게 눌러 복사해주세요.");
    }
  };

  const shareLink = async () => {
    if (link.status !== "done") return;
    try {
      await navigator.share({ title: `${pageTitle} · 강사 일지`, url: link.url });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      await copyLink();
    }
  };

  const createPdf = async () => {
    if (busy) return;
    setNotice(null);
    setPdf({ status: "busy" });
    await nextFrame();
    const snapshot = takeSnapshot();
    if (!snapshot) {
      setPdf({ status: "error", message: "화면을 읽지 못했어요. 페이지를 새로고침한 뒤 다시 시도해주세요." });
      return;
    }
    try {
      const response = await fetch("/api/share/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...snapshot, format }),
      });
      if (!response.ok) {
        setPdf({ status: "error", message: await errorMessageOf(response, "PDF를 만들지 못했어요. 잠시 후 다시 시도해주세요.") });
        return;
      }
      const blob = await response.blob();
      const file = new File([blob], pdfFileName(snapshot.title, todayDateString(), format), {
        type: "application/pdf",
      });
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      const objectUrl = URL.createObjectURL(file);
      objectUrlRef.current = objectUrl;
      setPdf({ status: "done", file, objectUrl });
    } catch {
      setPdf({ status: "error", message: "인터넷 연결을 확인한 뒤 다시 시도해주세요." });
    }
  };

  const canShareFile =
    pdf.status === "done" &&
    typeof navigator !== "undefined" &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [pdf.file] });

  const sharePdf = async () => {
    if (pdf.status !== "done") return;
    try {
      await navigator.share({ files: [pdf.file], title: pdf.file.name });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setNotice("공유 창을 열지 못했어요. [저장]으로 파일을 받은 뒤 보내주세요.");
    }
  };

  const savePdf = () => {
    if (pdf.status !== "done") return;
    const anchor = document.createElement("a");
    anchor.href = pdf.objectUrl;
    anchor.download = pdf.file.name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  };

  const segmentClass = (active: boolean) =>
    cn(
      "flex min-h-10 flex-1 items-center justify-center rounded-lg px-2 text-sm font-medium transition",
      active ? "bg-white text-[#232327] shadow-sm" : "text-[#6b6b74] hover:text-[#33333b]",
    );

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-[#2b2323]/40 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="이 페이지 공유"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        ref={attachPanel}
        className="max-h-[calc(100dvh-3rem)] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-[#e6e6ea] bg-white p-5 shadow-[0_22px_60px_rgba(40,40,60,0.28)]"
      >
        <div {...handleProps} className={cn("card-title flex items-center gap-2 text-[#232327]", dialogDragHandleClass)}>
          <DragGrip />
          이 페이지 공유
        </div>
        <p className="secondary-text mt-1 text-[#6b6b74]">
          <span className="font-medium text-[#33333b]">{pageTitle}</span> 화면을 지금 보이는 그대로 공유해요.
          접힌 내용은 펼친 뒤 공유하면 함께 담겨요.
        </p>

        {/* 1) 보기 전용 링크 */}
        <section className="mt-4 rounded-2xl border border-[#ececf0] bg-[#fafafb] p-4" aria-label="보기 전용 링크">
          <div className="flex items-center gap-2 text-base font-semibold text-[#232327]">
            <Link2 className="h-4 w-4 text-[#6d5aa8]" aria-hidden />
            보기 전용 링크
          </div>
          <p className="caption-text mt-1 text-[#8a8a93]">
            링크를 가진 누구나 로그인 없이 볼 수 있어요. 내용은 수정할 수 없어요.
          </p>

          {link.status === "done" ? (
            <div className="mt-3">
              <input
                ref={linkInputRef}
                readOnly
                value={link.url}
                aria-label="공유 링크"
                onFocus={(event) => event.currentTarget.select()}
                className="h-10 w-full rounded-xl border border-[#dcdce2] bg-white px-3 font-mono text-sm text-[#33333b] outline-none"
              />
              <div className="mt-2 flex gap-2">
                <Button type="button" variant="outline" size="sm" className="flex-1" onClick={copyLink}>
                  {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                  {copied ? "복사됨" : "링크 복사"}
                </Button>
                {typeof navigator !== "undefined" && typeof navigator.share === "function" ? (
                  <Button type="button" size="sm" className="flex-1" onClick={shareLink}>
                    <Share2 className="h-4 w-4" aria-hidden />
                    링크 보내기
                  </Button>
                ) : null}
              </div>
              <p className="caption-text mt-2 text-[#8a8a93]">
                {link.expiresAt ? `${expiryFormatter.format(new Date(link.expiresAt))}까지 열려요` : "만료 없이 계속 열려요"} · 설정
                &gt; 공유한 링크에서 언제든 해제할 수 있어요.
              </p>
            </div>
          ) : (
            <>
              <div className="mt-3 flex items-center gap-2">
                <span className="caption-text shrink-0 text-[#6b6b74]">공개 기간</span>
                <div className="flex flex-1 gap-1 rounded-xl bg-[#ececf0] p-1" role="radiogroup" aria-label="공개 기간">
                  {SHARE_EXPIRY_OPTIONS.map((days) => (
                    <button
                      key={days ?? "never"}
                      type="button"
                      role="radio"
                      aria-checked={expiryDays === days}
                      disabled={busy}
                      onClick={() => setExpiryDays(days)}
                      className={segmentClass(expiryDays === days)}
                    >
                      {shareExpiryLabel(days)}
                    </button>
                  ))}
                </div>
              </div>
              <Button type="button" className="mt-3 w-full" disabled={busy} onClick={createLink}>
                {link.status === "busy" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />}
                {link.status === "busy" ? "링크 만드는 중…" : "링크 만들기"}
              </Button>
            </>
          )}
          {link.status === "error" ? (
            <p role="alert" className="mt-2 rounded-xl border border-[#f0d9d5] bg-[#fff9f7] px-3 py-2 text-sm text-[#7f5d57]">
              {link.message}
            </p>
          ) : null}
        </section>

        {/* 2) PDF 파일 */}
        <section className="mt-3 rounded-2xl border border-[#ececf0] bg-[#fafafb] p-4" aria-label="PDF 파일">
          <div className="flex items-center gap-2 text-base font-semibold text-[#232327]">
            <Download className="h-4 w-4 text-[#6d5aa8]" aria-hidden />
            PDF 파일
          </div>
          <div className="mt-3 flex gap-1 rounded-xl bg-[#ececf0] p-1" role="radiogroup" aria-label="PDF 형식">
            {PDF_FORMATS.map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={format === option}
                disabled={busy}
                onClick={() => {
                  if (option === format) return;
                  setFormat(option);
                  // 형식을 바꾸면 이전 파일은 버리고 다시 만든다
                  setPdf({ status: "idle" });
                }}
                className={segmentClass(format === option)}
              >
                {PDF_FORMAT_LABELS[option]}
              </button>
            ))}
          </div>
          <p className="caption-text mt-1.5 text-[#8a8a93]">{PDF_FORMAT_HINTS[format]}</p>

          {pdf.status === "done" ? (
            <div className="mt-3">
              <div className="truncate rounded-xl border border-[#dcdce2] bg-white px-3 py-2 text-sm text-[#33333b]" title={pdf.file.name}>
                📄 {pdf.file.name}
              </div>
              <div className="mt-2 flex gap-2">
                {canShareFile ? (
                  <Button type="button" size="sm" className="flex-1" onClick={sharePdf}>
                    <Share2 className="h-4 w-4" aria-hidden />
                    PDF 보내기
                  </Button>
                ) : null}
                <Button type="button" variant={canShareFile ? "outline" : "default"} size="sm" className="flex-1" onClick={savePdf}>
                  <Download className="h-4 w-4" aria-hidden />
                  저장
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="outline" className="mt-3 w-full" disabled={busy} onClick={createPdf}>
              {pdf.status === "busy" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
              {pdf.status === "busy" ? "PDF 만드는 중… (몇 초 걸려요)" : "PDF 만들기"}
            </Button>
          )}
          {pdf.status === "error" ? (
            <p role="alert" className="mt-2 rounded-xl border border-[#f0d9d5] bg-[#fff9f7] px-3 py-2 text-sm text-[#7f5d57]">
              {pdf.message}
            </p>
          ) : null}
        </section>

        {notice ? (
          <p role="status" className="mt-3 rounded-xl border border-[#d8ebe0] bg-[#f0faf5] px-3 py-2 text-sm text-[#2f6d54]">
            {notice}
          </p>
        ) : null}

        <div className="mt-4 flex justify-end">
          <Button type="button" variant="ghost" onClick={onClose}>
            닫기
          </Button>
        </div>
      </div>
    </div>
  );
}
