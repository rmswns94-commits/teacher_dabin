"use client";

import { ChevronRight, ExternalLink, ImageOff, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { FileAttachment } from "@/components/teaching-methods/file-card";
import { InlineText } from "@/components/teaching-methods/inline-text";
import { calloutToneClass } from "@/components/teaching-methods/shared";
import { OverlayPortal } from "@/components/ui/overlay-portal";
import { storedFileId } from "@/lib/teaching-methods/file-types";
import { cn } from "@/lib/utils";
import type { BlockOf, TeachingBlock } from "@/lib/validation/teaching-methods";

// 수업 방식 페이지 읽기 화면 — 노션처럼 블록을 차례로 그린다.
// - 번호 목록은 이어지는 번호를 매기고, 사이에 이미지(단계별 스크린샷)가 끼어도 번호가 이어진다.
// - 반쪽 너비 이미지가 연달아 있으면 두 장씩 나란히 놓는다 (폰 화면 스크린샷).
// - 이미지를 누르면 크게 본다.
// - 첨부 파일은 카드로 — [열기] [다운로드] (filesHref가 있을 때).

export function headingAnchorId(blockId: string) {
  return `tm-h-${blockId}`;
}

// 번호 목록의 번호: 번호 목록 또는 이미지가 아닌 블록이 나오면 1부터 다시
export function numberedIndexes(blocks: TeachingBlock[]) {
  const numbers = new Map<string, number>();
  let counter = 0;
  for (const block of blocks) {
    if (block.type === "numbered") {
      counter += 1;
      numbers.set(block.id, counter);
    } else if (block.type !== "image") {
      counter = 0;
    }
  }
  return numbers;
}

type Group =
  | { kind: "block"; block: TeachingBlock }
  | { kind: "images"; blocks: BlockOf<"image">[] };

function groupBlocks(blocks: TeachingBlock[]) {
  const groups: Group[] = [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    if (block.type === "image" && block.width === "half") {
      if (last?.kind === "images") {
        last.blocks.push(block);
      } else {
        groups.push({ kind: "images", blocks: [block] });
      }
      continue;
    }
    groups.push({ kind: "block", block });
  }
  return groups;
}

function ListRow({ marker, children }: { marker: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 py-0.5">
      <span aria-hidden className="flex min-w-6 shrink-0 justify-center pt-[3px] text-[#6b6b74]">
        {marker}
      </span>
      <div className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-7">{children}</div>
    </div>
  );
}

function ImageFigure({
  block,
  url,
  onOpen,
  onBroken,
}: {
  block: BlockOf<"image">;
  url: string | undefined;
  onOpen: (src: string, caption: string) => void;
  onBroken?: () => void;
}) {
  return (
    <figure className="my-2">
      {url ? (
        <button
          type="button"
          onClick={() => onOpen(url, block.caption)}
          aria-label={block.caption ? `${block.caption} 크게 보기` : "이미지 크게 보기"}
          className="block w-full overflow-hidden rounded-xl border border-[#ececf0] bg-[#f7f7f9] transition hover:border-[#dcdce2]"
        >
          {/* signed URL(비공개 Storage)이라 next/image 최적화를 쓰지 않는다 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={block.caption || ""}
            loading="lazy"
            onError={onBroken}
            className="mx-auto block h-auto max-h-[80vh] w-auto max-w-full"
          />
        </button>
      ) : (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-[#dcdce2] px-4 py-10 text-sm text-[#8a8a93]">
          <ImageOff className="h-4 w-4" aria-hidden /> 이미지를 불러오지 못했어요
        </div>
      )}
      {block.caption ? (
        <figcaption className="mt-1.5 text-center text-sm text-[#8a8a93]">{block.caption}</figcaption>
      ) : null}
    </figure>
  );
}

function Lightbox({ src, caption, onClose }: { src: string; caption: string; onClose: () => void }) {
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
        aria-label="이미지 크게 보기"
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
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={caption} className="max-h-[88vh] max-w-full rounded-lg object-contain" />
        {caption ? <p className="mt-3 text-sm text-white">{caption}</p> : null}
      </div>
    </OverlayPortal>
  );
}

function TableView({ block }: { block: BlockOf<"table"> }) {
  const [head, ...body] = block.hasHeader ? block.rows : [null, ...block.rows];

  return (
    <div className="my-2 overflow-x-auto rounded-xl border border-[#e6e6ea]">
      {/* 긴 칸은 줄바꿈 — 칸마다 최소 너비만 두고, 그보다 좁은 화면에서는 가로로 스크롤 */}
      <table className="w-full text-left text-sm">
        {head ? (
          <thead className="bg-[#f7f7f9] text-[#33333b]">
            <tr>
              {head.map((cell, index) => (
                <th key={index} scope="col" className="min-w-[6rem] whitespace-pre-wrap break-words px-3 py-2.5 font-semibold">
                  <InlineText text={cell} />
                </th>
              ))}
            </tr>
          </thead>
        ) : null}
        <tbody>
          {body.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-[#ececf0] align-top first:border-t-0">
              {(row ?? []).map((cell, cellIndex) => (
                <td key={cellIndex} className="min-w-[6rem] whitespace-pre-wrap break-words px-3 py-2 leading-6 text-[#33333b]">
                  <InlineText text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function hostOf(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function BlockList({
  blocks,
  imageUrls,
  filesHref,
  onToggleTodo,
  onImageBroken,
}: {
  blocks: TeachingBlock[];
  imageUrls: Record<string, string>;
  // 이 페이지 첨부 파일 주소의 앞부분 ("/teaching-methods/{페이지 id}/files") — 뒤에 /{파일 id}
  filesHref?: string;
  // 보기 화면에서 체크리스트를 바로 체크 (없으면 읽기 전용)
  onToggleTodo?: (blockId: string, checked: boolean) => void;
  // signed URL이 만료돼 이미지가 깨지면 새로 받아 온다
  onImageBroken?: () => void;
}) {
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);
  const numbers = numberedIndexes(blocks);
  const open = (src: string, caption: string) => setLightbox({ src, caption });

  const renderBlock = (block: TeachingBlock): ReactNode => {
    switch (block.type) {
      case "heading": {
        const Tag = block.level === 1 ? "h2" : block.level === 2 ? "h3" : "h4";
        return (
          <Tag
            id={headingAnchorId(block.id)}
            className={cn(
              "scroll-mt-6 break-words font-semibold text-[#232327]",
              block.level === 1 && "mt-8 border-b border-[#ececf0] pb-1.5 text-[1.45rem] leading-snug",
              block.level === 2 && "mt-6 text-[1.2rem] leading-snug",
              block.level === 3 && "mt-4 text-[1.05rem] leading-snug text-[#33333b]",
            )}
          >
            <InlineText text={block.text} />
          </Tag>
        );
      }
      case "text":
        return (
          <p className="whitespace-pre-wrap break-words py-0.5 leading-7">
            <InlineText text={block.text} />
          </p>
        );
      case "bulleted":
        return (
          <ListRow marker={<span className="mt-[9px] h-1.5 w-1.5 rounded-full bg-[#6b6b74]" />}>
            <InlineText text={block.text} />
          </ListRow>
        );
      case "numbered":
        return (
          <ListRow marker={<span className="font-semibold tabular-nums">{numbers.get(block.id) ?? 1}.</span>}>
            <InlineText text={block.text} />
          </ListRow>
        );
      case "todo":
        return (
          <div className="flex items-start gap-2.5 py-0.5">
            <input
              type="checkbox"
              checked={block.checked}
              disabled={!onToggleTodo}
              onChange={(event) => onToggleTodo?.(block.id, event.target.checked)}
              aria-label={block.text || "체크 항목"}
              className="mt-1.5 h-[18px] w-[18px] shrink-0 accent-[#2b2b31]"
            />
            <div
              className={cn(
                "min-w-0 flex-1 whitespace-pre-wrap break-words leading-7",
                block.checked && "text-[#9a9aa3] line-through",
              )}
            >
              <InlineText text={block.text} />
            </div>
          </div>
        );
      case "callout":
        return (
          <div className={cn("my-2 flex items-start gap-3 rounded-xl border px-4 py-3", calloutToneClass[block.tone])}>
            <span aria-hidden className="pt-0.5 text-xl leading-6">
              {block.icon}
            </span>
            <div className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-7 text-[#33333b]">
              <InlineText text={block.text} />
            </div>
          </div>
        );
      case "quote":
        return (
          <blockquote className="my-2 whitespace-pre-wrap break-words border-l-[3px] border-[#33333b] py-0.5 pl-4 text-[1.05rem] leading-7 text-[#33333b]">
            <InlineText text={block.text} />
          </blockquote>
        );
      case "toggle":
        return (
          <details className="group my-1 rounded-lg">
            <summary className="flex cursor-pointer list-none items-start gap-1.5 rounded-lg py-1 pr-2 font-medium text-[#232327] hover:bg-[#f7f7f9] [&::-webkit-details-marker]:hidden">
              <ChevronRight
                className="mt-1.5 h-4 w-4 shrink-0 text-[#6b6b74] transition-transform group-open:rotate-90"
                aria-hidden
              />
              <span className="min-w-0 break-words leading-7">
                <InlineText text={block.title || "제목 없는 토글"} />
              </span>
            </summary>
            {block.text ? (
              <div className="whitespace-pre-wrap break-words pb-1 pl-6 leading-7 text-[#33333b]">
                <InlineText text={block.text} />
              </div>
            ) : null}
          </details>
        );
      case "divider":
        return <hr className="my-5 border-[#e6e6ea]" />;
      case "table":
        return <TableView block={block} />;
      case "image":
        return (
          <ImageFigure block={block} url={imageUrls[block.path]} onOpen={open} onBroken={onImageBroken} />
        );
      case "file":
        return (
          <FileAttachment block={block} href={filesHref ? `${filesHref}/${storedFileId(block.path)}` : null} />
        );
      case "link":
        return (
          <a
            href={block.url}
            target="_blank"
            rel="noopener noreferrer"
            className="my-2 flex items-center gap-3 rounded-xl border border-[#e6e6ea] px-4 py-3 transition hover:bg-[#f7f7f9]"
          >
            <ExternalLink className="h-4 w-4 shrink-0 text-[#6b6b74]" aria-hidden />
            <span className="min-w-0">
              <span className="block truncate font-medium text-[#232327]">{block.label || hostOf(block.url)}</span>
              <span className="block truncate text-xs text-[#8a8a93]">{hostOf(block.url)}</span>
            </span>
          </a>
        );
    }
  };

  return (
    <div className="text-base text-[#33333b] [&>*:first-child>*]:mt-0">
      {groupBlocks(blocks).map((group) =>
        group.kind === "images" ? (
          <div
            key={group.blocks[0].id}
            className={cn("grid gap-3", group.blocks.length > 1 && "grid-cols-2")}
          >
            {group.blocks.map((block) => (
              <ImageFigure
                key={block.id}
                block={block}
                url={imageUrls[block.path]}
                onOpen={open}
                onBroken={onImageBroken}
              />
            ))}
          </div>
        ) : (
          <div key={group.block.id}>{renderBlock(group.block)}</div>
        ),
      )}

      {lightbox ? (
        <Lightbox src={lightbox.src} caption={lightbox.caption} onClose={() => setLightbox(null)} />
      ) : null}
    </div>
  );
}
