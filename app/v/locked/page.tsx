import type { Metadata } from "next";
import Link from "next/link";
import { Lock } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { isLiveMenuKey, liveMenuLabel, resolveLiveStartPath } from "@/lib/share/live-menus";
import { getViewerSession } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "잠긴 화면 · 강사 일지",
  robots: { index: false, follow: false },
};

// 앱 둘러보기 링크에서 열 수 없는 화면으로 갔을 때 — 잠근 메뉴, 설정, 작성/수정 화면.
// 보기 모드면 사이드바와 함께 보여줘서 열린 메뉴로 바로 이동할 수 있게 한다.
export default async function LiveLockedPage({
  searchParams,
}: {
  searchParams: Promise<{ menu?: string }>;
}) {
  const { menu } = await searchParams;
  const viewer = await getViewerSession();
  const menuLabel = isLiveMenuKey(menu) ? liveMenuLabel(menu) : null;

  const message = (
    <Card className="w-full max-w-sm">
      <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#f2f2f4] text-[#5c5c66]">
          <Lock className="h-5 w-5" aria-hidden />
        </span>
        <div className="card-title text-[#2a2323]">
          {menuLabel ? `'${menuLabel}' 메뉴는 잠겨 있어요` : "보기 전용 링크에서는 열 수 없는 화면이에요"}
        </div>
        <p className="text-sm leading-5 text-[#655d5d]">
          {menuLabel
            ? "공유한 분이 이 메뉴는 보여주지 않기로 했어요."
            : "설정이나 작성·수정 화면은 보기 전용 링크에서 열리지 않아요."}
        </p>
        {viewer ? (
          <Button variant="secondary" size="sm" asChild>
            <Link href={resolveLiveStartPath(viewer.startPath, viewer.lockedMenus) ?? "/v/exit"}>처음 화면으로</Link>
          </Button>
        ) : (
          <Button variant="secondary" size="sm" asChild>
            <Link href="/">첫 화면으로</Link>
          </Button>
        )}
      </CardContent>
    </Card>
  );

  if (!viewer) {
    return <div className="flex min-h-screen items-center justify-center bg-[#f7f3ee] px-4">{message}</div>;
  }

  return (
    <AppShell>
      <main className="flex h-screen items-center justify-center overflow-y-auto px-5 py-6">{message}</main>
    </AppShell>
  );
}
