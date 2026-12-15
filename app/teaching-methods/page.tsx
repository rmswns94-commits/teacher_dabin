import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { TeachingMethodsBoard } from "@/components/teaching-methods/board";
import { Card } from "@/components/ui/card";
import {
  TEACHING_METHODS_MIGRATION_MESSAGE,
  getTeachingMethodsOverview,
} from "@/lib/supabase/queries/teaching-methods";
import { getViewerSession } from "@/lib/supabase/server";
import { resolveNotebookView } from "@/lib/teaching-methods/notebooks";

// 수업 방식 — 노션에 적어 두던 교재 수업 방식·프로그램 사용법·업무 매뉴얼을
// "구역 > 페이지 > 블록"으로 옮겨 온 곳. 지금 선택된 학원(workspace)의 기록만 보인다.

export default async function TeachingMethodsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const view = resolveNotebookView("methods", (await searchParams).view);
  const [result, viewer] = await Promise.all([
    getTeachingMethodsOverview("methods", { full: view === "read" }),
    getViewerSession(),
  ]);

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
        <div className="mx-auto w-full max-w-[1100px]">
          <PageHeader
            title="📚 수업 방식"
            description="교재별 수업 방식, 온라인 프로그램 사용법, 성적표 작성법을 노션처럼 페이지로 모아 둬요."
          />

          {result.status === "ok" ? (
            <TeachingMethodsBoard
              notebook="methods"
              view={view}
              sections={result.sections}
              pages={result.pages}
              imageUrls={result.imageUrls}
              workspaceId={result.workspaceId}
              readOnly={Boolean(viewer)}
            />
          ) : (
            <Card className="p-6 text-sm leading-6 text-[#7f5d57]">
              {result.status === "missing-table"
                ? TEACHING_METHODS_MIGRATION_MESSAGE
                : "수업 방식을 불러오지 못했어요. 잠시 후 다시 시도해주세요."}
            </Card>
          )}
        </div>
      </main>
    </AppShell>
  );
}
