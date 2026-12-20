"use client";

import { Check, Copy, Lock } from "lucide-react";
import { useState, useTransition } from "react";

import { revokeLiveShareAction, updateLiveShareLocksAction } from "@/app/settings/live-share-actions";
import { LiveMenuLockPicker } from "@/components/live-menu-lock-picker";
import { Button } from "@/components/ui/button";
import { liveMenuLabel, type LiveMenuKey } from "@/lib/share/live-menus";

// 설정 > 공유한 링크 > 앱 둘러보기 링크 — 복사 / 잠금 메뉴 바꾸기 / 해제.
// 잠금을 바꾸면 이미 링크를 연 사람에게도 다음 화면 이동부터 바로 적용된다.

export type LiveShareItem = {
  id: string;
  token: string;
  title: string;
  lockedMenus: LiveMenuKey[];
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

export function LiveSharesManager({ items, now }: { items: LiveShareItem[]; now: number }) {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLocks, setDraftLocks] = useState<LiveMenuKey[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (items.length === 0) {
    return (
      <p className="secondary-text text-[#6b6b74]">
        아직 없어요. 각 화면의 [공유] → 앱 둘러보기 링크로 만들 수 있어요.
      </p>
    );
  }

  const copy = async (item: LiveShareItem) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/v/${item.token}`);
      setCopiedId(item.id);
      setError(null);
    } catch {
      setError("링크를 복사하지 못했어요.");
    }
  };

  const startEdit = (item: LiveShareItem) => {
    setEditingId(item.id);
    setDraftLocks(item.lockedMenus);
    setError(null);
  };

  const saveLocks = (item: LiveShareItem) => {
    setPendingId(item.id);
    startTransition(async () => {
      const result = await updateLiveShareLocksAction(item.id, draftLocks);
      setPendingId(null);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setError(null);
      setEditingId(null);
    });
  };

  const revoke = (item: LiveShareItem, expired: boolean) => {
    const message = expired
      ? `"${item.title}" 만료된 둘러보기 링크를 목록에서 지울까요?`
      : `"${item.title}" 둘러보기 링크를 해제할까요?\n해제하면 이 링크를 받은 사람은 바로 볼 수 없어요.`;
    if (!window.confirm(message)) {
      return;
    }
    setPendingId(item.id);
    startTransition(async () => {
      const result = await revokeLiveShareAction(item.id);
      setPendingId(null);
      setError("error" in result ? result.error : null);
    });
  };

  return (
    <div>
      <ul className="divide-y divide-[#ececf0]">
        {items.map((item) => {
          const expired = item.expiresAt !== null && new Date(item.expiresAt).getTime() <= now;
          const busy = isPending && pendingId === item.id;
          const editing = editingId === item.id;
          return (
            <li key={item.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-base font-medium text-[#232327]">{item.title}에서 시작</span>
                    {expired ? (
                      <span className="shrink-0 rounded-full bg-[#f0f0f3] px-2 py-0.5 text-xs text-[#6b6b74]">만료</span>
                    ) : null}
                  </div>
                  <div className="caption-text text-[#6b6b74]">
                    {dateFormatter.format(new Date(item.createdAt))} 공유 ·{" "}
                    {expired
                      ? "만료됨"
                      : item.expiresAt
                        ? `${dateFormatter.format(new Date(item.expiresAt))}까지`
                        : "해제할 때까지 계속"}
                  </div>
                  <div className="caption-text mt-0.5 flex items-start gap-1 text-[#6b6b74]">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    {item.lockedMenus.length > 0
                      ? `잠금: ${item.lockedMenus.map(liveMenuLabel).join(", ")}`
                      : "잠근 메뉴 없음 (모든 메뉴 공개)"}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {!expired ? (
                    <>
                      <Button type="button" variant="outline" size="sm" onClick={() => copy(item)}>
                        {copiedId === item.id ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                        {copiedId === item.id ? "복사됨" : "복사"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        aria-expanded={editing}
                        onClick={() => (editing ? setEditingId(null) : startEdit(item))}
                      >
                        잠금 변경
                      </Button>
                    </>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => revoke(item, expired)}
                    className="text-[#96534c] hover:bg-[#fff4f2]"
                  >
                    {expired ? "지우기" : "해제"}
                  </Button>
                </div>
              </div>
              {editing ? (
                <div className="mt-3 rounded-xl border border-[#ececf0] bg-[#fafafb] p-3">
                  <LiveMenuLockPicker locked={draftLocks} onChange={setDraftLocks} disabled={busy} />
                  <div className="mt-3 flex justify-end gap-2">
                    <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditingId(null)}>
                      취소
                    </Button>
                    <Button type="button" size="sm" disabled={busy} onClick={() => saveLocks(item)}>
                      {busy ? "저장 중…" : "잠금 저장"}
                    </Button>
                  </div>
                </div>
              ) : null}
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
