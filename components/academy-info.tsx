"use client";

import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Eye,
  EyeOff,
  Plus,
  SquarePen,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";

import { saveAcademySectionAction } from "@/app/academy/actions";
import {
  ConfirmDiscardDialog,
  registerDirtyCheck,
  useBeforeUnloadWarning,
} from "@/components/unsaved-guard";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  ACADEMY_LABEL_MAX,
  ACADEMY_TEXT_MAX,
  ACADEMY_VALUE_MAX,
  academySectionTitles,
  type AcademyAccount,
  type AcademyGradeRow,
  type AcademyGradeTable,
  type AcademyInfo,
  type AcademyKeyValue,
  type AcademyProcedure,
  type AcademySection,
} from "@/lib/validation/academy-info";
import { cn } from "@/lib/utils";

// 학원 정보 — 노션 "학원 기본 정보 시트"의 5개 영역을 그대로 옮긴 화면.
// 영역마다 [수정] → 그 자리에서 편집 → [저장]. 한 영역을 저장해도 다른 영역은 그대로다.
// 비밀번호·출입 비번은 기본으로 가려 보여주고, 눈 아이콘으로 잠깐 보거나 복사한다.

export const ACADEMY_SECTION_ICONS: Record<AcademySection, string> = {
  basics: "🏢",
  facility: "🔑",
  accounts: "💻",
  grade_tables: "📏",
  procedures: "🧾",
};

const inputClass =
  "w-full min-w-0 rounded-xl border border-[#dcdce2] bg-white px-3 py-2 text-base text-[#232327] outline-none transition focus:border-[#9a9aa3]";

const iconButtonClass =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#7a7a84] transition hover:bg-[#f4f4f6] hover:text-[#33333b] disabled:pointer-events-none disabled:opacity-30";

function moveItem<T>(items: T[], index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= items.length) {
    return items;
  }
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function splitLines(text: string) {
  return text
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-•·*]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
}

/* ------------------------------------------------------------------ */
/* 공용: 복사 버튼 / 가려진 값                                          */

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  if (!value) {
    return null;
  }

  return (
    <button
      type="button"
      aria-label={`${label} 복사`}
      title="복사"
      className={iconButtonClass}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1500);
        } catch {
          // 클립보드를 못 쓰는 환경(권한 거부 등)이면 조용히 둔다 — 값은 눈 아이콘으로 볼 수 있다
        }
      }}
    >
      {copied ? <Check className="h-4 w-4 text-[#3f7d54]" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
    </button>
  );
}

function SecretValue({ value, label }: { value: string; label: string }) {
  const [shown, setShown] = useState(false);

  if (!value) {
    return <span className="text-[#b4b4bc]">—</span>;
  }

  return (
    <span className="flex min-w-0 items-center gap-0.5">
      {/* data-share-secret: 페이지 공유(링크/PDF) 스냅샷에서는 "보기"를 눌러 둔 상태여도 가린다 */}
      <span
        data-share-secret
        className={cn(
          "min-w-0 break-all font-mono text-sm",
          shown ? "text-[#232327]" : "tracking-[0.2em] text-[#8a8a93]",
        )}
      >
        {shown ? value : "••••••"}
      </span>
      <button
        type="button"
        data-share-exclude
        aria-label={shown ? `${label} 가리기` : `${label} 보기`}
        aria-pressed={shown}
        title={shown ? "가리기" : "보기"}
        className={iconButtonClass}
        onClick={() => setShown((prev) => !prev)}
      >
        {shown ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
      </button>
      <CopyButton value={value} label={label} />
    </span>
  );
}

function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl bg-[#f7f7f9] px-4 py-5 text-center text-sm text-[#8a8a93]">{children}</div>
  );
}

/* ------------------------------------------------------------------ */
/* 영역 카드: 보기 ↔ 편집                                               */

function SectionCard<S extends AcademySection>({
  section,
  value,
  onSaved,
  renderView,
  renderEditor,
}: {
  section: S;
  value: AcademyInfo[S];
  onSaved: (value: AcademyInfo[S]) => void;
  renderView: (value: AcademyInfo[S]) => ReactNode;
  renderEditor: (draft: AcademyInfo[S], setDraft: (next: AcademyInfo[S]) => void) => ReactNode;
}) {
  const [draft, setDraft] = useState<AcademyInfo[S] | null>(null);
  const [error, setError] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [isPending, startTransition] = useTransition();
  const title = academySectionTitles[section];

  const editing = draft !== null;
  const isDirty = editing && JSON.stringify(draft) !== JSON.stringify(value);

  useBeforeUnloadWarning(isDirty);

  // 뒤로가기 버튼 등 화면 밖 navigation도 작성 중인지 물을 수 있게 등록한다
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = isDirty;
  }, [isDirty]);
  useEffect(() => registerDirtyCheck(() => dirtyRef.current), []);

  const close = () => {
    setDraft(null);
    setError("");
    setConfirmDiscard(false);
  };

  const requestCancel = () => {
    if (isPending) {
      return;
    }
    if (isDirty) {
      setConfirmDiscard(true);
      return;
    }
    close();
  };

  const save = () => {
    if (draft === null) {
      return;
    }
    setError("");
    startTransition(async () => {
      const result = await saveAcademySectionAction(section, draft);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      onSaved(result.value as AcademyInfo[S]);
      close();
    });
  };

  return (
    <section id={`academy-${section}`} className="scroll-mt-6">
      <Card className={cn("p-5", editing && "ring-1 ring-[#cfcfd6]")}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="card-title flex items-center gap-2 text-[#232327]">
            <span aria-hidden>{ACADEMY_SECTION_ICONS[section]}</span>
            {title}
          </h2>
          {editing ? (
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={requestCancel}>
                취소
              </Button>
              <Button type="button" size="sm" disabled={isPending || !isDirty} onClick={save}>
                {isPending ? "저장 중..." : "저장"}
              </Button>
            </div>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              aria-label={`${title} 수정`}
              // 편집은 사본으로 — 취소하면 원래 값이 그대로 남는다
              onClick={() => setDraft(structuredClone(value))}
            >
              <SquarePen className="h-3.5 w-3.5" aria-hidden /> 수정
            </Button>
          )}
        </div>

        {draft !== null ? renderEditor(draft, (next) => setDraft(next)) : renderView(value)}

        {error ? (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-[#f0d9d5] bg-[#fff9f7] px-3 py-2 text-sm text-[#7f5d57]"
          >
            {error}
          </div>
        ) : null}

        {editing ? (
          <div className="mt-4 flex justify-end gap-2 border-t border-[#ececf0] pt-4">
            <Button type="button" variant="outline" size="sm" disabled={isPending} onClick={requestCancel}>
              취소
            </Button>
            <Button type="button" size="sm" disabled={isPending || !isDirty} onClick={save}>
              {isPending ? "저장 중..." : "저장"}
            </Button>
          </div>
        ) : null}
      </Card>

      <ConfirmDiscardDialog
        open={confirmDiscard}
        onKeepEditing={() => setConfirmDiscard(false)}
        onDiscard={close}
      />
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* 행 편집 공용 컨트롤                                                  */

function RowControls({
  index,
  count,
  label,
  onMove,
  onRemove,
}: {
  index: number;
  count: number;
  label: string;
  onMove: (delta: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label={`${label} 위로`}
        className={iconButtonClass}
        disabled={index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp className="h-4 w-4" aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`${label} 아래로`}
        className={iconButtonClass}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown className="h-4 w-4" aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`${label} 삭제`}
        className={cn(iconButtonClass, "hover:text-[#a2564d]")}
        onClick={onRemove}
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function AddRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="mt-2 gap-1.5" onClick={onClick}>
      <Plus className="h-4 w-4" aria-hidden /> {label}
    </Button>
  );
}

function FieldLabel({ children }: { children: ReactNode }) {
  return <span className="mb-1 block text-xs font-medium text-[#6b6b74]">{children}</span>;
}

/* ------------------------------------------------------------------ */
/* 기본 정보 / 출입 · 시설 (항목 — 값)                                  */

function KeyValueView({ rows }: { rows: AcademyKeyValue[] }) {
  if (rows.length === 0) {
    return <EmptyNote>아직 적어 둔 항목이 없어요. [수정]을 눌러 추가해 주세요.</EmptyNote>;
  }

  return (
    <dl className="overflow-hidden rounded-xl border border-[#e6e6ea]">
      {rows.map((row, index) => (
        <div
          key={`${row.label}-${index}`}
          className="grid grid-cols-[minmax(7rem,11rem)_1fr] border-b border-[#ececf0] last:border-b-0"
        >
          <dt className="flex items-center bg-[#f7f7f9] px-3 py-2.5 text-sm font-medium text-[#4c4c55]">{row.label || "—"}</dt>
          <dd className="flex min-w-0 items-center px-3 py-1.5 text-sm text-[#232327]">
            {row.secret ? (
              <SecretValue value={row.value} label={row.label || "값"} />
            ) : row.value ? (
              <span className="min-w-0 whitespace-pre-wrap break-words py-1">{row.value}</span>
            ) : (
              <span className="text-[#b4b4bc]">—</span>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function KeyValueEditor({
  rows,
  onChange,
}: {
  rows: AcademyKeyValue[];
  onChange: (rows: AcademyKeyValue[]) => void;
}) {
  const update = (index: number, patch: Partial<AcademyKeyValue>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  return (
    <div>
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div
            key={index}
            className="flex flex-col gap-2 rounded-xl border border-[#ececf0] bg-[#fbfbfc] p-2.5 sm:flex-row sm:items-start"
          >
            <input
              value={row.label}
              onChange={(event) => update(index, { label: event.target.value })}
              maxLength={ACADEMY_LABEL_MAX}
              placeholder="항목 이름"
              aria-label={`${index + 1}번째 항목 이름`}
              className={cn(inputClass, "sm:w-44 sm:shrink-0")}
            />
            <textarea
              value={row.value}
              onChange={(event) => update(index, { value: event.target.value })}
              data-share-secret={row.secret ? "" : undefined}
              maxLength={ACADEMY_VALUE_MAX}
              rows={Math.min(4, Math.max(1, row.value.split("\n").length))}
              placeholder="내용"
              aria-label={`${row.label || `${index + 1}번째 항목`} 내용`}
              className={cn(inputClass, "resize-y leading-6")}
            />
            <div className="flex items-center justify-between gap-2 sm:justify-end">
              <label className="flex min-h-9 cursor-pointer items-center gap-1.5 whitespace-nowrap px-1 text-sm text-[#4c4c55]">
                <input
                  type="checkbox"
                  checked={row.secret}
                  onChange={(event) => update(index, { secret: event.target.checked })}
                  className="h-4 w-4 accent-[#2b2b31]"
                />
                가리기
              </label>
              <RowControls
                index={index}
                count={rows.length}
                label={row.label || `${index + 1}번째 항목`}
                onMove={(delta) => onChange(moveItem(rows, index, delta))}
                onRemove={() => onChange(rows.filter((_, i) => i !== index))}
              />
            </div>
          </div>
        ))}
      </div>
      <AddRowButton
        label="항목 추가"
        onClick={() => onChange([...rows, { label: "", value: "", secret: false }])}
      />
      <p className="mt-1 text-xs text-[#8a8a93]">
        비밀번호처럼 남에게 보이면 안 되는 값은 [가리기]를 켜 두세요. 비어 있는 줄은 저장할 때 빠져요.
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 업무 사이트 · 계정                                                   */

function AccountsView({ rows }: { rows: AcademyAccount[] }) {
  if (rows.length === 0) {
    return <EmptyNote>아직 적어 둔 사이트가 없어요. [수정]을 눌러 추가해 주세요.</EmptyNote>;
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-[#e6e6ea]">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="bg-[#f7f7f9] text-[#4c4c55]">
          <tr>
            <th scope="col" className="px-3 py-2.5 font-medium">사이트</th>
            <th scope="col" className="px-3 py-2.5 font-medium">용도</th>
            <th scope="col" className="px-3 py-2.5 font-medium">ID</th>
            <th scope="col" className="px-3 py-2.5 font-medium">PW</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={`${row.site}-${index}`} className="border-t border-[#ececf0] align-middle">
              <td className="px-3 py-2 font-medium text-[#232327]">{row.site || <span className="text-[#b4b4bc]">—</span>}</td>
              <td className="px-3 py-2 text-[#4c4c55]">{row.purpose || <span className="text-[#b4b4bc]">—</span>}</td>
              <td className="px-3 py-1">
                {row.loginId ? (
                  <span className="flex items-center gap-0.5">
                    <span className="break-all font-mono text-sm text-[#232327]">{row.loginId}</span>
                    <CopyButton value={row.loginId} label={`${row.site || "사이트"} ID`} />
                  </span>
                ) : (
                  <span className="text-[#b4b4bc]">—</span>
                )}
              </td>
              <td className="px-3 py-1">
                <SecretValue value={row.password} label={`${row.site || "사이트"} 비밀번호`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AccountsEditor({
  rows,
  onChange,
}: {
  rows: AcademyAccount[];
  onChange: (rows: AcademyAccount[]) => void;
}) {
  const update = (index: number, patch: Partial<AcademyAccount>) =>
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const fields: { key: keyof AcademyAccount; label: string; placeholder: string; mono?: boolean }[] = [
    { key: "site", label: "사이트", placeholder: "이그잼포유" },
    { key: "purpose", label: "용도", placeholder: "기출문제 출력" },
    { key: "loginId", label: "ID", placeholder: "아이디", mono: true },
    { key: "password", label: "PW", placeholder: "비밀번호", mono: true },
  ];

  return (
    <div>
      <div className="space-y-2">
        {rows.map((row, index) => (
          <div key={index} className="rounded-xl border border-[#ececf0] bg-[#fbfbfc] p-2.5">
            <div className="grid gap-2 sm:grid-cols-4">
              {fields.map((field) => (
                <label key={field.key} className="block min-w-0">
                  <FieldLabel>{field.label}</FieldLabel>
                  <input
                    value={row[field.key]}
                    onChange={(event) => update(index, { [field.key]: event.target.value })}
                    maxLength={field.key === "site" || field.key === "purpose" ? ACADEMY_LABEL_MAX : 200}
                    placeholder={field.placeholder}
                    data-share-secret={field.key === "password" ? "" : undefined}
                    autoComplete="off"
                    spellCheck={false}
                    className={cn(inputClass, field.mono && "font-mono text-sm")}
                  />
                </label>
              ))}
            </div>
            <div className="mt-1 flex justify-end">
              <RowControls
                index={index}
                count={rows.length}
                label={row.site || `${index + 1}번째 사이트`}
                onMove={(delta) => onChange(moveItem(rows, index, delta))}
                onRemove={() => onChange(rows.filter((_, i) => i !== index))}
              />
            </div>
          </div>
        ))}
      </div>
      <AddRowButton
        label="사이트 추가"
        onClick={() => onChange([...rows, { site: "", purpose: "", loginId: "", password: "" }])}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 평가 · 등급 기준                                                     */

function GradeTablesView({ tables }: { tables: AcademyGradeTable[] }) {
  if (tables.length === 0) {
    return <EmptyNote>아직 적어 둔 등급표가 없어요. [수정]을 눌러 추가해 주세요.</EmptyNote>;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {tables.map((table, index) => {
        const rules = splitLines(table.rules);

        return (
          <div key={`${table.title}-${index}`} className="rounded-xl border border-[#e6e6ea] p-4">
            <h3 className="text-base font-semibold text-[#232327]">{table.title || "등급표"}</h3>

            {rules.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm leading-6 text-[#4c4c55]">
                {rules.map((rule, ruleIndex) => (
                  <li key={ruleIndex} className="flex items-start gap-2">
                    <span aria-hidden className="mt-2.5 h-1 w-1 shrink-0 rounded-full bg-[#9a9aa3]" />
                    {rule}
                  </li>
                ))}
              </ul>
            ) : null}

            {table.rows.length > 0 ? (
              <table className="mt-3 w-full text-left text-sm">
                <thead className="bg-[#f7f7f9] text-[#4c4c55]">
                  <tr>
                    <th scope="col" className="rounded-l-lg px-3 py-2 font-medium">등급</th>
                    <th scope="col" className="px-3 py-2 font-medium">기준</th>
                    <th scope="col" className="rounded-r-lg px-3 py-2 font-medium">비율</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {table.rows.map((row, rowIndex) => (
                    <tr key={rowIndex} className="border-b border-[#ececf0] last:border-b-0">
                      <td className="px-3 py-2 font-semibold text-[#232327]">{row.grade}</td>
                      <td className="px-3 py-2 text-[#33333b]">{row.range}</td>
                      <td className="px-3 py-2 text-[#6b6b74]">{row.ratio}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}

            {table.note ? (
              <p className="mt-3 whitespace-pre-wrap rounded-lg bg-[#fdf6e9] px-3 py-2 text-sm leading-6 text-[#7a5a26]">
                {table.note}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function GradeTablesEditor({
  tables,
  onChange,
}: {
  tables: AcademyGradeTable[];
  onChange: (tables: AcademyGradeTable[]) => void;
}) {
  const update = (index: number, patch: Partial<AcademyGradeTable>) =>
    onChange(tables.map((table, i) => (i === index ? { ...table, ...patch } : table)));

  const updateRow = (tableIndex: number, rowIndex: number, patch: Partial<AcademyGradeRow>) =>
    update(tableIndex, {
      rows: tables[tableIndex].rows.map((row, i) => (i === rowIndex ? { ...row, ...patch } : row)),
    });

  return (
    <div>
      <div className="space-y-3">
        {tables.map((table, index) => (
          <div key={index} className="rounded-xl border border-[#ececf0] bg-[#fbfbfc] p-3">
            <div className="flex items-end gap-2">
              <label className="block min-w-0 flex-1">
                <FieldLabel>등급표 이름</FieldLabel>
                <input
                  value={table.title}
                  onChange={(event) => update(index, { title: event.target.value })}
                  maxLength={ACADEMY_LABEL_MAX}
                  placeholder="당근 등급표 (개수 환산)"
                  className={inputClass}
                />
              </label>
              <RowControls
                index={index}
                count={tables.length}
                label={table.title || `${index + 1}번째 등급표`}
                onMove={(delta) => onChange(moveItem(tables, index, delta))}
                onRemove={() => onChange(tables.filter((_, i) => i !== index))}
              />
            </div>

            <label className="mt-2 block">
              <FieldLabel>규칙 설명 (선택 · 한 줄에 하나)</FieldLabel>
              <textarea
                value={table.rules}
                onChange={(event) => update(index, { rules: event.target.value })}
                maxLength={ACADEMY_TEXT_MAX}
                rows={Math.max(2, table.rules.split("\n").length)}
                className={cn(inputClass, "resize-y leading-6")}
              />
            </label>

            <div className="mt-2">
              <FieldLabel>등급 · 기준 · 비율</FieldLabel>
              <div className="space-y-1.5">
                {table.rows.map((row, rowIndex) => (
                  <div key={rowIndex} className="flex items-center gap-1.5">
                    <input
                      value={row.grade}
                      onChange={(event) => updateRow(index, rowIndex, { grade: event.target.value })}
                      maxLength={20}
                      placeholder="A"
                      aria-label={`${rowIndex + 1}번째 등급`}
                      className={cn(inputClass, "w-16 shrink-0")}
                    />
                    <input
                      value={row.range}
                      onChange={(event) => updateRow(index, rowIndex, { range: event.target.value })}
                      maxLength={ACADEMY_LABEL_MAX}
                      placeholder="40 ~ 90개"
                      aria-label={`${row.grade || rowIndex + 1} 등급 기준`}
                      className={inputClass}
                    />
                    <input
                      value={row.ratio}
                      onChange={(event) => updateRow(index, rowIndex, { ratio: event.target.value })}
                      maxLength={ACADEMY_LABEL_MAX}
                      placeholder="65 ~ 100%"
                      aria-label={`${row.grade || rowIndex + 1} 등급 비율`}
                      className={inputClass}
                    />
                    <button
                      type="button"
                      aria-label={`${row.grade || `${rowIndex + 1}번째`} 등급 줄 삭제`}
                      className={cn(iconButtonClass, "hover:text-[#a2564d]")}
                      onClick={() =>
                        update(index, { rows: table.rows.filter((_, i) => i !== rowIndex) })
                      }
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                ))}
              </div>
              <AddRowButton
                label="등급 줄 추가"
                onClick={() => update(index, { rows: [...table.rows, { grade: "", range: "", ratio: "" }] })}
              />
            </div>

            <label className="mt-1 block">
              <FieldLabel>메모 (선택)</FieldLabel>
              <textarea
                value={table.note}
                onChange={(event) => update(index, { note: event.target.value })}
                maxLength={ACADEMY_TEXT_MAX}
                rows={2}
                placeholder="확인이 필요한 점, 예외 규칙 등"
                className={cn(inputClass, "resize-y leading-6")}
              />
            </label>
          </div>
        ))}
      </div>
      <AddRowButton
        label="등급표 추가"
        onClick={() =>
          onChange([
            ...tables,
            {
              title: "",
              rules: "",
              rows: ["A", "B", "C", "D", "E"].map((grade) => ({ grade, range: "", ratio: "" })),
              note: "",
            },
          ])
        }
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 데스크 · 행정 절차                                                   */

function ProceduresView({ items }: { items: AcademyProcedure[] }) {
  if (items.length === 0) {
    return <EmptyNote>아직 적어 둔 절차가 없어요. [수정]을 눌러 추가해 주세요.</EmptyNote>;
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {items.map((item, index) => {
        const steps = splitLines(item.steps);

        return (
          <div key={`${item.title}-${index}`} className="rounded-xl border border-[#e6e6ea] p-4">
            <h3 className="text-base font-semibold text-[#232327]">{item.title || "절차"}</h3>
            {steps.length > 0 ? (
              <ol className="mt-2 space-y-1.5 text-sm leading-6 text-[#33333b]">
                {steps.map((step, stepIndex) => (
                  <li key={stepIndex} className="flex items-start gap-2">
                    <span
                      aria-hidden
                      className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f0f3] text-xs font-semibold tabular-nums text-[#4c4c55]"
                    >
                      {stepIndex + 1}
                    </span>
                    <span className="min-w-0 break-words">{step}</span>
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function ProceduresEditor({
  items,
  onChange,
}: {
  items: AcademyProcedure[];
  onChange: (items: AcademyProcedure[]) => void;
}) {
  const update = (index: number, patch: Partial<AcademyProcedure>) =>
    onChange(items.map((item, i) => (i === index ? { ...item, ...patch } : item)));

  return (
    <div>
      <div className="space-y-3">
        {items.map((item, index) => (
          <div key={index} className="rounded-xl border border-[#ececf0] bg-[#fbfbfc] p-3">
            <div className="flex items-end gap-2">
              <label className="block min-w-0 flex-1">
                <FieldLabel>절차 이름</FieldLabel>
                <input
                  value={item.title}
                  onChange={(event) => update(index, { title: event.target.value })}
                  maxLength={ACADEMY_LABEL_MAX}
                  placeholder="결제 처리"
                  className={inputClass}
                />
              </label>
              <RowControls
                index={index}
                count={items.length}
                label={item.title || `${index + 1}번째 절차`}
                onMove={(delta) => onChange(moveItem(items, index, delta))}
                onRemove={() => onChange(items.filter((_, i) => i !== index))}
              />
            </div>
            <label className="mt-2 block">
              <FieldLabel>단계 (한 줄에 하나씩)</FieldLabel>
              <textarea
                value={item.steps}
                onChange={(event) => update(index, { steps: event.target.value })}
                maxLength={ACADEMY_TEXT_MAX}
                rows={Math.max(3, item.steps.split("\n").length)}
                placeholder={"금액 입력 → 입력 버튼\n할부 여부 입력"}
                className={cn(inputClass, "resize-y leading-6")}
              />
            </label>
          </div>
        ))}
      </div>
      <AddRowButton label="절차 추가" onClick={() => onChange([...items, { title: "", steps: "" }])} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 페이지 본문                                                          */

export function AcademyInfoBoard({ initial }: { initial: AcademyInfo }) {
  const [info, setInfo] = useState<AcademyInfo>(initial);

  const setSection =
    <S extends AcademySection>(section: S) =>
    (value: AcademyInfo[S]) =>
      setInfo((prev) => ({ ...prev, [section]: value }));

  return (
    <div className="space-y-5 pb-10">
      <SectionCard
        section="basics"
        value={info.basics}
        onSaved={setSection("basics")}
        renderView={(rows) => <KeyValueView rows={rows} />}
        renderEditor={(rows, setRows) => <KeyValueEditor rows={rows} onChange={setRows} />}
      />
      <SectionCard
        section="facility"
        value={info.facility}
        onSaved={setSection("facility")}
        renderView={(rows) => <KeyValueView rows={rows} />}
        renderEditor={(rows, setRows) => <KeyValueEditor rows={rows} onChange={setRows} />}
      />
      <SectionCard
        section="accounts"
        value={info.accounts}
        onSaved={setSection("accounts")}
        renderView={(rows) => <AccountsView rows={rows} />}
        renderEditor={(rows, setRows) => <AccountsEditor rows={rows} onChange={setRows} />}
      />
      <SectionCard
        section="grade_tables"
        value={info.grade_tables}
        onSaved={setSection("grade_tables")}
        renderView={(tables) => <GradeTablesView tables={tables} />}
        renderEditor={(tables, setTables) => <GradeTablesEditor tables={tables} onChange={setTables} />}
      />
      <SectionCard
        section="procedures"
        value={info.procedures}
        onSaved={setSection("procedures")}
        renderView={(items) => <ProceduresView items={items} />}
        renderEditor={(items, setItems) => <ProceduresEditor items={items} onChange={setItems} />}
      />
    </div>
  );
}
