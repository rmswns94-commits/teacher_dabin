import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export const metadata: Metadata = {
  title: "볼 수 없는 링크 · 강사 일지",
  robots: { index: false, follow: false },
};

// 앱 둘러보기 링크가 해제됐거나 기간이 끝났거나 잘못된 주소일 때 (셋을 구분하지 않는다).
export default function LiveEndedPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f7f3ee] px-4">
      <Card className="w-full max-w-sm">
        <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
          <div className="card-title text-[#2a2323]">이 링크는 더 이상 볼 수 없어요</div>
          <p className="text-sm leading-5 text-[#655d5d]">
            공유한 분이 링크를 해제했거나 공개 기간이 끝났어요.
            <br />
            계속 보려면 새 링크를 요청해주세요.
          </p>
          {/* 보기 cookie를 지우고 첫 화면으로 — 전체 페이지 이동 */}
          <Button variant="secondary" size="sm" asChild>
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/v/exit">첫 화면으로</a>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
