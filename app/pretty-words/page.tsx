import Link from "next/link";
import { Heart } from "lucide-react";

import { AppShell } from "@/components/app-shell";
import { Doodle } from "@/components/doodle";
import { PhilosophyLegacy, PhilosophySectionTitle as SectionTitle } from "@/components/philosophy-legacy";
import { PrettyWordCard, PrettyWordCreateButton, PrettyWordsHero } from "@/components/pretty-words";
import { TeachingMethodsBoard } from "@/components/teaching-methods/board";
import { PhilosophyImportBanner } from "@/components/teaching-methods/philosophy-import-button";
import { getCurrentUserPrettyWords, pickRandomHeroIndex } from "@/lib/supabase/queries/pretty-words";
import {
  TEACHING_METHODS_MIGRATION_MESSAGE,
  getTeachingMethodsOverview,
} from "@/lib/supabase/queries/teaching-methods";
import { getViewerSession } from "@/lib/supabase/server";
import { resolveNotebookView } from "@/lib/teaching-methods/notebooks";
import {
  prettyWordCategoryLabels,
  type PrettyWordCategory,
} from "@/lib/validation/pretty-word";
import { cn } from "@/lib/utils";

export default async function PhilosophyPage({
  searchParams,
}: {
  searchParams?: Promise<{ filter?: string; category?: string; view?: string }>;
}) {
  const params = (await searchParams) ?? {};
  const favoriteOnly = params.filter === "favorite";
  const categoryFilter = params.category || null;
  // 교육 철학 본문은 노트 엔진(구역 > 페이지 > 블록)이 그린다. 기본은 펼쳐 읽기.
  const view = resolveNotebookView("philosophy", params.view);

  const [words, notebook, viewer] = await Promise.all([
    getCurrentUserPrettyWords(),
    getTeachingMethodsOverview("philosophy", { full: view === "read" }),
    getViewerSession(),
  ]);
  // 앱 둘러보기 링크(보기 전용)로 보는 중 — 옮기기 안내 같은 설정용 화면은 숨긴다
  const readOnly = Boolean(viewer);
  // 요청마다 서버에서 한 번만 고르므로 페이지 내 상태 변화에 영향받지 않는다.
  const heroIndex = pickRandomHeroIndex(words.length);

  const usedCategories = [...new Set(words.map((word) => word.category).filter(Boolean))] as string[];

  const visibleWords = words.filter((word) => {
    if (favoriteOnly && !word.is_favorite) {
      return false;
    }

    if (categoryFilter && word.category !== categoryFilter) {
      return false;
    }

    return true;
  });

  const chipClass = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1.5 text-xs font-medium transition",
      active
        ? "border-[#e3c9d6] bg-[#fbeff4] text-[#9d5779]"
        : "border-[#ece0db] bg-white text-[#746d68] hover:bg-[#faf6f3]",
    );

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
        <div className="mx-auto w-full max-w-[1000px]">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="page-title flex items-center gap-2 text-[#2d2928]">
                교육 철학
                <Doodle kind="flower" className="h-5 w-5 text-[#dcb3c2]" />
              </h1>
              <p className="mt-1.5 text-sm text-[#746d68]">흔들릴 때 다시 읽는 나의 지도 원칙</p>
            </div>
          </div>

          {notebook.status === "ok" && notebook.sections.length > 0 ? (
            <TeachingMethodsBoard
              notebook="philosophy"
              view={view}
              sections={notebook.sections}
              pages={notebook.pages}
              imageUrls={notebook.imageUrls}
              workspaceId={notebook.workspaceId}
              readOnly={readOnly}
              extraNav={[{ href: "#my-words", label: "마음에 남은 문장 ♥" }]}
            />
          ) : (
            <>
              {readOnly ? null : notebook.status === "ok" ? (
                <PhilosophyImportBanner />
              ) : notebook.status === "missing-table" ? (
                <p className="mb-6 rounded-2xl bg-[#f7f7f9] px-4 py-3 text-sm leading-6 text-[#6b6b74]">
                  ✏️ 편집 기능은 준비 중이에요. {TEACHING_METHODS_MIGRATION_MESSAGE}
                </p>
              ) : null}
              <PhilosophyLegacy />
            </>
          )}

          {/* 5. 마음에 남은 문장 — 계속 쌓아가는 기록 (기존 이쁜 말 컬렉션) */}
          <section id="my-words" className="scroll-mt-6 border-t border-dashed border-[#e9dcd4] pt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <SectionTitle sub="수업하며 만난 문장과 생각을 여기에 계속 쌓아가요.">
                마음에 남은 문장 <span aria-hidden className="text-[#aa5170]">♥</span>
              </SectionTitle>
              {words.length > 0 ? <PrettyWordCreateButton label="문장 기록하기" /> : null}
            </div>

            {words.length === 0 ? (
              <div className="relative">
                <div className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-[28px] border border-[#f0dbe2] bg-gradient-to-br from-[#fdf7f9] to-[#fdfaf5] px-6 py-12 text-center">
                  <div className="body-text text-[#4a3f47]">아직 모아둔 문장이 없어요.</div>
                  <p className="text-sm leading-5 text-[#746d68]">
                    오늘 마음에 남은 한마디를
                    <br />첫 페이지에 적어볼까요?
                  </p>
                  <PrettyWordCreateButton label="첫 문장 남기기" />
                </div>
              </div>
            ) : (
              <>
                <PrettyWordsHero
                  words={words.map((word) => ({ id: word.id, content: word.content, author: word.author }))}
                  initialIndex={heroIndex}
                />

                <div className="mt-6 flex flex-wrap items-center gap-1.5">
                  <Link href="/pretty-words#my-words" className={chipClass(!favoriteOnly && !categoryFilter)}>
                    전체
                  </Link>
                  <Link
                    href="/pretty-words?filter=favorite#my-words"
                    className={cn(chipClass(favoriteOnly), "inline-flex items-center gap-1")}
                  >
                    <Heart className="h-3 w-3" aria-hidden /> 좋아하는 말
                  </Link>
                  {usedCategories.map((category) => (
                    <Link
                      key={category}
                      href={`/pretty-words?category=${category}#my-words`}
                      className={chipClass(categoryFilter === category)}
                    >
                      {prettyWordCategoryLabels[category as PrettyWordCategory] ?? category}
                    </Link>
                  ))}
                </div>

                {visibleWords.length === 0 ? (
                  <div className="mt-6 rounded-2xl bg-[#faf5f0] p-6 text-center text-sm text-[#655d5d]">
                    {favoriteOnly ? "아직 좋아요한 문장이 없어요 ♡" : "이 분류에는 아직 문장이 없어요."}
                  </div>
                ) : (
                  <div className="mt-6 grid gap-4 pb-10 sm:grid-cols-2 xl:grid-cols-3">
                    {visibleWords.map((word) => (
                      <PrettyWordCard key={word.id} word={word} />
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </main>
    </AppShell>
  );
}
