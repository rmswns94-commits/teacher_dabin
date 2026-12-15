"use client";

import { Eye } from "lucide-react";
import { useEffect, useRef, useState } from "react";

// 앱 둘러보기 링크(보기 전용)에서 저장·수정 버튼을 눌렀을 때 이유를 알려준다.
// 쓰기는 서버(Supabase 클라이언트·DB)에서 이미 막혀 각 화면의 오류 문구가 뜨는데, 그것만으로는
// "왜 안 되는지" 알기 어렵다. 서버가 쓰기를 막으면 짧은 cookie(dabin_view_blocked)를 남기므로,
// 서버 액션 응답 직후 그 표시를 보고 안내를 띄운 뒤 지운다.
// (읽기용 서버 액션 — 기록 더 보기 등 — 에는 표시가 없어 안내가 뜨지 않는다)

const BLOCKED_COOKIE = "dabin_view_blocked";
const MESSAGE = "보기 전용 링크라 저장되지 않았어요. 둘러보기만 할 수 있어요.";

function isServerActionRequest(input: RequestInfo | URL, init?: RequestInit): boolean {
  try {
    if (init?.headers && new Headers(init.headers).has("next-action")) {
      return true;
    }
    return input instanceof Request && input.headers.has("next-action");
  } catch {
    return false;
  }
}

function takeBlockedMark(): boolean {
  if (!document.cookie.split(/;\s*/).some((part) => part.startsWith(`${BLOCKED_COOKIE}=`))) {
    return false;
  }
  document.cookie = `${BLOCKED_COOKIE}=; Max-Age=0; path=/; SameSite=Lax`;
  return true;
}

export function LiveViewerGuard() {
  const [visible, setVisible] = useState(false);
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    const show = () => {
      setVisible(true);
      if (hideTimer.current !== null) {
        window.clearTimeout(hideTimer.current);
      }
      hideTimer.current = window.setTimeout(() => setVisible(false), 4000);
    };

    const originalFetch = window.fetch;
    const guardedFetch: typeof fetch = async (input, init) => {
      const response = await originalFetch(input, init);
      if (isServerActionRequest(input, init) && takeBlockedMark()) {
        show();
      }
      return response;
    };
    window.fetch = guardedFetch;

    return () => {
      if (window.fetch === guardedFetch) {
        window.fetch = originalFetch;
      }
      if (hideTimer.current !== null) {
        window.clearTimeout(hideTimer.current);
      }
    };
  }, []);

  if (!visible) {
    return null;
  }

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-6 z-[90] flex justify-center px-4"
    >
      <div className="flex items-center gap-2 rounded-2xl bg-[#2b2b31] px-4 py-3 text-sm font-medium text-white shadow-lg">
        <Eye className="h-4 w-4 shrink-0" aria-hidden />
        {MESSAGE}
      </div>
    </div>
  );
}
