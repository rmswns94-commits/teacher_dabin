"use client";

import { useState } from "react";

import { cn } from "@/lib/utils";
import type { CalloutTone } from "@/lib/validation/teaching-methods";

// 수업 방식 화면 공용 스타일·작은 컴포넌트

export const inputClass =
  "w-full min-w-0 rounded-xl border border-[#dcdce2] bg-white px-3 py-2 text-base text-[#232327] outline-none transition focus:border-[#9a9aa3]";

export const iconButtonClass =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#7a7a84] transition hover:bg-[#f4f4f6] hover:text-[#33333b] disabled:pointer-events-none disabled:opacity-30";

export const calloutToneClass: Record<CalloutTone, string> = {
  gray: "border-[#ececf0] bg-[#f7f7f9]",
  yellow: "border-[#f2e4d3] bg-[#fdf6e9]",
  blue: "border-[#dbe9f4] bg-[#eef6fb]",
  green: "border-[#d9efe3] bg-[#edf8f2]",
  pink: "border-[#f9e4e6] bg-[#faf0f2]",
  purple: "border-[#e5dff5] bg-[#f3eefc]",
};

// 색 고르기 동그라미
export const calloutToneDotClass: Record<CalloutTone, string> = {
  gray: "bg-[#dedee6]",
  yellow: "bg-[#f2e4d3]",
  blue: "bg-[#dbe9f4]",
  green: "bg-[#d9efe3]",
  pink: "bg-[#f9e4e6]",
  purple: "bg-[#e5dff5]",
};

export const SECTION_ICON_CHOICES = ["📘", "📗", "📙", "📕", "💻", "📱", "📝", "🧾", "🎓", "🗂️", "📌", "✨", "🌱", "🧰", "💗"];
export const PAGE_ICON_CHOICES = [
  "📄",
  "🎓",
  "🗣️",
  "📖",
  "✏️",
  "💿",
  "📱",
  "💻",
  "🧾",
  "📊",
  "✅",
  "📋",
  "🥕",
  "🎧",
  "🧠",
  "📌",
  "🌷",
  "🤝",
  "🎒",
  "💬",
];

// 이모지 아이콘 고르기: 자주 쓰는 것 몇 개 + 직접 입력
export function IconPicker({
  value,
  onChange,
  choices,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  choices: string[];
  label: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={`${label} 바꾸기`}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#dcdce2] bg-white text-2xl leading-none transition hover:bg-[#f4f4f6]"
      >
        <span aria-hidden>{value || "📄"}</span>
      </button>
      {open ? (
        <div className="absolute left-0 top-12 z-30 w-64 rounded-2xl border border-[#e6e6ea] bg-white p-3 shadow-lg">
          <div className="grid grid-cols-6 gap-1">
            {choices.map((choice) => (
              <button
                key={choice}
                type="button"
                aria-label={`${choice} 아이콘`}
                onClick={() => {
                  onChange(choice);
                  setOpen(false);
                }}
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-lg text-xl transition hover:bg-[#f4f4f6]",
                  choice === value && "bg-[#f0f0f3] ring-1 ring-[#e2e2e8]",
                )}
              >
                {choice}
              </button>
            ))}
          </div>
          <label className="mt-2 block text-xs text-[#6b6b74]">
            직접 입력
            <input
              value={value}
              onChange={(event) => onChange(event.target.value)}
              maxLength={16}
              className={cn(inputClass, "mt-1 py-1.5")}
            />
          </label>
        </div>
      ) : null}
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) {
    return null;
  }
  return (
    <div
      role="alert"
      className="rounded-xl border border-[#f0d9d5] bg-[#fff9f7] px-3 py-2 text-sm leading-6 text-[#7f5d57]"
    >
      {message}
    </div>
  );
}

// 서버 액션이 결과 대신 예외를 던지면(연결이 끊김, 배포 직후 옛 화면 등) 화면 전체가 오류 화면으로
// 바뀌지 않게, 그 자리의 오류 문구로 보여줄 수 있는 결과로 바꾼다.
export const ACTION_FAILED_MESSAGE = "서버와 연결하지 못했어요. 인터넷 연결을 확인하고 다시 시도해주세요.";

export async function callAction<R>(run: () => Promise<R>): Promise<R | { error: string }> {
  try {
    return await run();
  } catch {
    return { error: ACTION_FAILED_MESSAGE };
  }
}

export function formatUpdatedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
  }).format(date);
}
