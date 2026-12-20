import { BookOpenText, ChevronDown, MessageCircleHeart, Quote, Sparkles } from "lucide-react";

import { Card, CardContent } from "@/components/ui/card";
import {
  attitudeQuote,
  examPrepRules,
  gradeGuides,
  parentNote,
  philosophyAnchor,
  readingQuestionTypes,
  speakingMethod,
  studentPrinciples,
  teacherAttitudes,
} from "@/lib/constants/teaching-philosophy";

// 교육 철학의 처음 모양 — 코드에 고정된 내용(lib/constants/teaching-philosophy.ts)을 읽기 전용으로 보여준다.
// [편집 가능한 페이지로 옮기기] 전이거나 migration 적용 전에만 쓰인다. 옮긴 뒤에는 노트 엔진 화면이 대신한다.

export function PhilosophySectionTitle({ children, sub }: { children: React.ReactNode; sub?: string }) {
  return (
    <div className="mb-3">
      <h2 className="card-title text-[#3a2f2c]">{children}</h2>
      {sub ? <p className="mt-0.5 text-sm text-[#746d68]">{sub}</p> : null}
    </div>
  );
}

const SectionTitle = PhilosophySectionTitle;

export function PhilosophyLegacy() {
  return (
    <>
      {/* 빠른 이동 */}
      <div className="mb-6 flex flex-wrap gap-1.5">
        {[
          ["#attitude", "강사로서의 태도"],
          ["#principles", "13가지 원칙"],
          ["#grades", "학년별 눈높이"],
          ["#design", "수업 설계 참고"],
          ["#my-words", "마음에 남은 문장 ♥"],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="rounded-full border border-[#ece0db] bg-white px-3 py-1.5 text-xs font-medium text-[#746d68] transition hover:bg-[#faf6f3]"
          >
            {label}
          </a>
        ))}
      </div>

      {/* 앵커 문장 — 이 페이지의 심장 */}
      <Card className="mb-8 overflow-hidden border-[#f0dbe2] bg-gradient-to-br from-[#fdf7f9] via-[#fbf5fb] to-[#f4f8f4]">
        <CardContent className="relative p-6 md:p-8">
          <Quote aria-hidden className="absolute left-5 top-5 h-5 w-5 text-[#e3c3cf]" />
          <p className="mx-auto max-w-2xl text-center text-lg leading-relaxed text-[#4a3c47]">
            {philosophyAnchor.headline}
          </p>
          <p className="mt-3 text-center text-sm text-[#746d68]">{philosophyAnchor.sub}</p>
        </CardContent>
      </Card>

      {/* 1. 강사로서의 태도 */}
      <section id="attitude" className="mb-8 scroll-mt-6">
        <SectionTitle>1. 강사로서의 태도</SectionTitle>
        <Card className="p-5">
          <ul className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
            {teacherAttitudes.map((item) => (
              <li key={item} className="flex items-start gap-2 text-sm leading-5 text-[#4a4140]">
                <Sparkles className="mt-1 h-3.5 w-3.5 shrink-0 text-[#c9a9de]" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
          <blockquote className="mt-4 whitespace-pre-line rounded-2xl border-l-4 border-[#d9b8c8] bg-[#fbf4f7] px-4 py-3 text-sm leading-7 text-[#6d5560]">
            {attitudeQuote}
          </blockquote>
        </Card>
      </section>

      {/* 2. 학생을 대하는 13가지 원칙 */}
      <section id="principles" className="mb-8 scroll-mt-6">
        <SectionTitle sub="번호가 아니라 마음의 순서예요 — 하나씩 몸에 배게.">
          2. 학생을 대하는 13가지 원칙
        </SectionTitle>
        <div className="grid gap-3 sm:grid-cols-2">
          {studentPrinciples.map((principle, index) => (
            <Card key={principle.title} className="p-4">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f2edf9] text-xs font-bold tabular-nums text-[#6852b8]"
                >
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold leading-5 text-[#2d2928]">
                    {principle.title}
                  </div>
                  {principle.detail ? (
                    <p className="secondary-text mt-0.5 text-[#6f6260]">
                      {principle.detail}
                    </p>
                  ) : null}
                </div>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* 3. 학년별 눈높이 */}
      <section id="grades" className="mb-8 scroll-mt-6">
        <SectionTitle>3. 학년별 눈높이</SectionTitle>
        <div className="space-y-2.5">
          {gradeGuides.map((guide) => (
            <Card key={guide.target} className="p-4">
              <div className="flex flex-col gap-2 md:flex-row md:items-start md:gap-4">
                <span className="w-fit shrink-0 rounded-full bg-[#f2edf9] px-3 py-1 text-xs font-semibold text-[#5f54b8] md:mt-0.5 md:w-16 md:text-center">
                  {guide.target}
                </span>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm leading-5 text-[#4a4140]">{guide.core}</p>
                  <p className="secondary-text text-[#985d58]">
                    <span className="font-medium">주의</span> · {guide.caution}
                  </p>
                </div>
              </div>
            </Card>
          ))}
        </div>
        <div className="mt-3 flex items-start gap-2 rounded-2xl border border-[#dcebe2] bg-[#f4faf7] px-4 py-3 text-sm leading-5 text-[#3f6b58]">
          <MessageCircleHeart className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {parentNote}
        </div>
      </section>

      {/* 4. 수업 설계 참고 — 접이식 참고 자료 */}
      <section id="design" className="mb-10 scroll-mt-6">
        <SectionTitle sub="필요할 때 펼쳐 보는 수업 도구 상자">4. 수업 설계 참고</SectionTitle>
        <div className="space-y-2.5">
          <details className="group rounded-3xl border border-[#efe4dc] bg-[#fffdfb] open:shadow-sm">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 text-sm font-semibold text-[#2d2928] [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <BookOpenText className="h-4 w-4 text-[#397967]" aria-hidden />
                {speakingMethod.title}
              </span>
              <ChevronDown className="h-4 w-4 text-[#746d68] transition group-open:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-3 px-5 pb-5 text-sm leading-7 text-[#4a4140]">
              <p>{speakingMethod.intro}</p>
              <div className="rounded-2xl bg-[#f4faf7] px-4 py-3 font-medium text-[#33574a]">
                {speakingMethod.example}
                <div className="mt-1 font-normal text-[#4f7565]">{speakingMethod.connect}</div>
              </div>
              <ol className="space-y-1.5">
                {speakingMethod.steps.map((step, index) => (
                  <li key={step} className="flex items-start gap-2">
                    <span
                      aria-hidden
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#e4f4ec] text-xs font-bold tabular-nums text-[#37795e]"
                    >
                      {index + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              <p className="secondary-text font-medium text-[#5c4ca8]">⇒ {speakingMethod.outcome}</p>
            </div>
          </details>

          <details className="group rounded-3xl border border-[#efe4dc] bg-[#fffdfb] open:shadow-sm">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 text-sm font-semibold text-[#2d2928] [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <BookOpenText className="h-4 w-4 text-[#6852b8]" aria-hidden />
                내신 · 수능 독해 15가지 문제 유형
              </span>
              <ChevronDown className="h-4 w-4 text-[#746d68] transition group-open:rotate-180" aria-hidden />
            </summary>
            <div className="px-5 pb-5">
              <ol className="grid gap-x-6 gap-y-1.5 text-sm leading-5 text-[#4a4140] sm:grid-cols-2 lg:grid-cols-3">
                {readingQuestionTypes.map((type, index) => (
                  <li key={type} className="flex items-center gap-2">
                    <span className="w-5 shrink-0 text-right text-sm tabular-nums text-[#746d68]">
                      {index + 1}
                    </span>
                    {type}
                  </li>
                ))}
              </ol>
            </div>
          </details>

          <details className="group rounded-3xl border border-[#efe4dc] bg-[#fffdfb] open:shadow-sm">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-5 py-3.5 text-sm font-semibold text-[#2d2928] [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2">
                <BookOpenText className="h-4 w-4 text-[#985d58]" aria-hidden />
                시험 대비 운영 원칙
              </span>
              <ChevronDown className="h-4 w-4 text-[#746d68] transition group-open:rotate-180" aria-hidden />
            </summary>
            <div className="px-5 pb-5">
              <ul className="space-y-1.5 text-sm leading-5 text-[#4a4140]">
                {examPrepRules.map((rule) => (
                  <li key={rule} className="flex items-start gap-2">
                    <span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#d9a79a]" />
                    {rule}
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </div>
      </section>
    </>
  );
}
