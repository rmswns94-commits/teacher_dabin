import Link from "next/link";
import { notFound } from "next/navigation";

import { AppShell } from "@/components/app-shell";
import { TeachingMethodPageDetail } from "@/components/teaching-methods/page-detail";
import { Card } from "@/components/ui/card";
import {
  TEACHING_METHODS_MIGRATION_MESSAGE,
  getTeachingMethodPage,
} from "@/lib/supabase/queries/teaching-methods";

// 교육 철학 페이지 하나 — 수업 방식과 같은 노트 엔진. 읽기 화면이 기본이고 [수정]으로 블록 편집기를 연다.
// 새 페이지를 만든 직후·목록의 ✏️ 로 들어오면 ?edit=1로 바로 편집 상태로 열린다.

export default async function PhilosophyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ pageId: string }>;
  searchParams: Promise<{ edit?: string }>;
}) {
  const [{ pageId }, { edit }] = await Promise.all([params, searchParams]);
  const result = await getTeachingMethodPage(pageId, "philosophy");

  if (result.status === "not-found") {
    notFound();
  }

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
        <div className="mx-auto w-full max-w-[860px]">
          {result.status === "ok" ? (
            <TeachingMethodPageDetail
              notebook="philosophy"
              // 다른 페이지로 옮겨 가면 편집 상태를 새로 시작
              key={result.page.id}
              page={result.page}
              sections={result.sections}
              imageUrls={result.imageUrls}
              workspaceId={result.workspaceId}
              startEditing={edit === "1"}
            />
          ) : (
            <Card className="p-6 text-sm leading-6 text-[#7f5d57]">
              {result.status === "missing-table"
                ? TEACHING_METHODS_MIGRATION_MESSAGE
                : "페이지를 불러오지 못했어요. 잠시 후 다시 시도해주세요."}
              <div className="mt-3">
                <Link href="/pretty-words" className="font-medium underline underline-offset-2">
                  교육 철학으로 돌아가기
                </Link>
              </div>
            </Card>
          )}
        </div>
      </main>
    </AppShell>
  );
}
