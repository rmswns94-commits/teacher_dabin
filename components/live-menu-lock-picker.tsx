"use client";

import { Eye, Lock } from "lucide-react";

import { LIVE_MENUS, normalizeLockedMenus, type LiveMenuKey } from "@/lib/share/live-menus";
import { cn } from "@/lib/utils";

// 앱 둘러보기 링크의 메뉴 잠금 선택 — 왼쪽 사이드바 메뉴마다 보여줄지(👁) 잠글지(🔒) 누르면 바뀐다.
// 모든 메뉴를 잠글 수는 없다 (마지막 하나는 잠기지 않음).
export function LiveMenuLockPicker({
  locked,
  onChange,
  disabled = false,
}: {
  locked: readonly LiveMenuKey[];
  onChange: (next: LiveMenuKey[]) => void;
  disabled?: boolean;
}) {
  const toggle = (key: LiveMenuKey) => {
    const isLocked = locked.includes(key);
    if (!isLocked && locked.length >= LIVE_MENUS.length - 1) {
      return;
    }
    onChange(normalizeLockedMenus(isLocked ? locked.filter((item) => item !== key) : [...locked, key]));
  };

  return (
    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="보여줄 메뉴">
      {LIVE_MENUS.map((menu) => {
        const isLocked = locked.includes(menu.key);
        return (
          <button
            key={menu.key}
            type="button"
            aria-pressed={!isLocked}
            disabled={disabled}
            onClick={() => toggle(menu.key)}
            className={cn(
              "flex min-h-10 items-center gap-2 rounded-xl border px-3 text-left text-sm transition disabled:opacity-60",
              isLocked
                ? "border-[#ececf0] bg-[#f4f4f6] text-[#9a9aa3]"
                : "border-[#dcdce2] bg-white font-medium text-[#33333b] hover:bg-[#f8f8fa]",
            )}
          >
            {isLocked ? (
              <Lock className="h-4 w-4 shrink-0 text-[#9a9aa3]" aria-hidden />
            ) : (
              <Eye className="h-4 w-4 shrink-0 text-[#6d5aa8]" aria-hidden />
            )}
            <span className={cn("min-w-0 truncate", isLocked && "line-through decoration-[#c4c4cc]")}>{menu.label}</span>
            <span className="sr-only">{isLocked ? " (잠금)" : " (보여줌)"}</span>
          </button>
        );
      })}
    </div>
  );
}
