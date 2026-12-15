import { ShieldAlert } from "lucide-react";

import { ACADEMY_SECTION_ICONS, AcademyInfoBoard } from "@/components/academy-info";
import { AppShell } from "@/components/app-shell";
import { PageHeader } from "@/components/page-header";
import { Card } from "@/components/ui/card";
import {
  ACADEMY_INFO_MIGRATION_MESSAGE,
  getCurrentAcademyInfo,
} from "@/lib/supabase/queries/academy-info";
import { academySectionTitles, academySectionValues } from "@/lib/validation/academy-info";

// 학원 정보 — 노션 "학원 기본 정보 시트"를 앱 안으로 옮긴 페이지.
// 지금 선택된 학원(workspace)의 정보만 보인다. 학원을 바꾸면 그 학원의 시트가 보인다.

export default async function AcademyInfoPage() {
  const result = await getCurrentAcademyInfo();

  return (
    <AppShell>
      <main className="h-screen overflow-y-auto px-5 py-6 md:px-8">
        <div className="mx-auto w-full max-w-[1000px]">
          <PageHeader
            title="🏫 학원 정보"
            description="학원 기본 정보, 출입 비번, 업무 계정, 등급 기준, 행정 절차를 한곳에 모아 둬요."
          />

          <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[#f0d9d5] bg-[#fff9f7] px-4 py-3 text-sm leading-6 text-[#7f5d57]">
            <ShieldAlert className="mt-1 h-4 w-4 shrink-0" aria-hidden />
            <p>
              <span className="font-semibold">보안 주의.</span> 비밀번호·계정 정보가 들어 있어요. 화면을
              공유할 때 조심하고, 퇴사·이직할 때는 다른 곳에 복사본을 남기지 마세요. 비밀번호는 가리지
              않고 그대로 보여요 — 공유 링크·PDF에도 그대로 담겨요.
            </p>
          </div>

          {result.status === "ok" ? (
            <>
              <nav aria-label="학원 정보 영역" className="mb-5 flex flex-wrap gap-1.5">
                {academySectionValues.map((section) => (
                  <a
                    key={section}
                    href={`#academy-${section}`}
                    className="rounded-full border border-[#e6e6ea] bg-white px-3 py-1.5 text-sm font-medium text-[#4c4c55] transition hover:bg-[#f4f4f6]"
                  >
                    <span aria-hidden>{ACADEMY_SECTION_ICONS[section]} </span>
                    {academySectionTitles[section]}
                  </a>
                ))}
              </nav>

              {!result.saved ? (
                <p className="mb-4 text-sm text-[#6b6b74]">
                  아직 저장된 학원 정보가 없어요. 영역마다 [수정]을 눌러 채운 뒤 저장해 주세요.
                </p>
              ) : null}

              <AcademyInfoBoard initial={result.info} />
            </>
          ) : (
            <Card className="p-6 text-sm leading-6 text-[#7f5d57]">
              {result.status === "missing-table"
                ? ACADEMY_INFO_MIGRATION_MESSAGE
                : "학원 정보를 불러오지 못했어요. 잠시 후 다시 시도해주세요."}
            </Card>
          )}
        </div>
      </main>
    </AppShell>
  );
}
