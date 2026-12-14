"use client";

import { Check, Copy } from "lucide-react";
import { useState, useTransition } from "react";

import { revokeSharedPageAction } from "@/app/settings/share-actions";
import { Button } from "@/components/ui/button";

// 설정 > 공유한 링크 — 내가 만든 보기 전용 링크 목록. 복사 / 해제(삭제)만 있다.
// 기본은 만료 없는 링크(해제할 때까지 계속). 기간을 둔 링크가 만료되면 "만료" 표시 후 목록에서 지울 수 있다
// (만료 30일 뒤에는 새 링크를 만들 때 자동 정리).

export type SharedLinkItem = {
  id: string;
  token: string;
  title: string;
  createdAt: string;
  // null = 만료 없음
  expiresAt: string | null;
};

const dateFormatter = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function SharedLinksManager({ items, now }: { items: SharedLinkItem[]; now: number }) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (items.length === 0) {
    return (
      <p className="secondary-text text-[#8a8a93]">
        아직 공유한 링크가 없어요. 각 화면의 [공유] 버튼으로 만들 수 있어요.
      </p>
    );
  }

  const copy = async (item: SharedLinkItem) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/s/${item.token}`);
      setCopiedId(item.id);
      setError(null);
    } catch {
      setError("링크를 복사하지 못했어요.");
    }
  };

  const revoke = (item: SharedLinkItem, expired: boolean) => {
    const message = expired
      ? `"${item.title}" 만료된 링크를 목록에서 지울까요?`
      : `"${item.title}" 링크를 해제할까요?\n해제하면 이 링크를 받은 사람은 더 이상 볼 수 없어요.`;
    if (!window.confirm(message)) {
      return;
    }
    setPendingId(item.id);
    startTransition(async () => {
      const result = await revokeSharedPageAction(item.id);
      setPendingId(null);
      setError("error" in result ? result.error : null);
    });
  };

  return (
    <div>
      <ul className="divide-y divide-[#ececf0]">
        {items.map((item) => {
          const expired = item.expiresAt !== null && new Date(item.expiresAt).getTime() <= now;
          return (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-base font-medium text-[#232327]">{item.title}</span>
                  {expired ? (
                    <span className="shrink-0 rounded-full bg-[#f0f0f3] px-2 py-0.5 text-xs text-[#8a8a93]">만료</span>
                  ) : null}
                </div>
                <div className="caption-text text-[#8a8a93]">
                  {dateFormatter.format(new Date(item.createdAt))} 공유 ·{" "}
                  {expired
                    ? "만료됨"
                    : item.expiresAt
                      ? `${dateFormatter.format(new Date(item.expiresAt))}까지`
                      : "해제할 때까지 계속"}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                {!expired ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => copy(item)}>
                    {copiedId === item.id ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                    {copiedId === item.id ? "복사됨" : "복사"}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isPending && pendingId === item.id}
                  onClick={() => revoke(item, expired)}
                  className="text-[#96534c] hover:bg-[#fff4f2]"
                >
                  {expired ? "지우기" : "해제"}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {error ? (
        <p role="alert" className="mt-3 rounded-xl border border-[#f0d9d5] bg-[#fff9f7] px-3 py-2 text-sm text-[#7f5d57]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
