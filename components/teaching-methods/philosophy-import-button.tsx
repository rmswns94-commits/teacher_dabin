"use client";

import { SquarePen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { importPhilosophyAction } from "@/app/teaching-methods/actions";
import { ErrorNote, callAction } from "@/components/teaching-methods/shared";
import { Button } from "@/components/ui/button";

// 교육 철학을 노트 엔진 페이지로 옮기는 안내 — 지금 보이는 내용 그대로 구역 2개·페이지 6개가 된다.
export function PhilosophyImportBanner() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  const run = () => {
    setError("");
    startTransition(async () => {
      const result = await callAction(() => importPhilosophyAction());
      if ("error" in result) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="mb-6 rounded-2xl border border-[#e6e6ea] bg-white px-4 py-3.5 shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <p className="min-w-0 flex-1 text-sm leading-6 text-[#4c4c55]">
          <span className="font-semibold text-[#232327]">✏️ 노션처럼 고치고 페이지를 더하고 싶다면</span>
          <br className="hidden sm:block" /> 아래 내용을 그대로 편집 가능한 페이지로 옮겨 드려요. 수업 방식과 같은 편집기를 써요.
        </p>
        <Button type="button" onClick={run} disabled={isPending} className="shrink-0 gap-1.5">
          <SquarePen className="h-4 w-4" aria-hidden />
          {isPending ? "옮기는 중..." : "편집 가능한 페이지로 옮기기"}
        </Button>
      </div>
      {error ? (
        <div className="mt-3">
          <ErrorNote message={error} />
        </div>
      ) : null}
    </div>
  );
}
