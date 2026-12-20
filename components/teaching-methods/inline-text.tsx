import { Fragment, type ReactNode } from "react";

// 블록 글 안의 가벼운 서식: **굵게**, ==빨간 강조==, 주소(https://…)는 자동 링크.
// HTML을 해석하지 않고 React 요소로만 만든다 (입력값이 그대로 화면에 주입되지 않음).

const TOKEN_RE = /(\*\*[^*\n]+?\*\*|==[^=\n]+?==|https?:\/\/[^\s<>"'()]*[^\s<>"'().,!?;:])/g;

export function renderInline(value: string, keyPrefix = "t"): ReactNode[] {
  const nodes: ReactNode[] = [];
  let last = 0;
  let index = 0;

  for (const match of value.matchAll(TOKEN_RE)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > last) {
      nodes.push(<Fragment key={`${keyPrefix}-s${index}`}>{value.slice(last, start)}</Fragment>);
    }
    const key = `${keyPrefix}-${index}`;

    if (token.startsWith("**")) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#232327]">
          {renderInline(token.slice(2, -2), key)}
        </strong>,
      );
    } else if (token.startsWith("==")) {
      nodes.push(
        <mark key={key} className="bg-transparent font-medium text-[#c34139]">
          {renderInline(token.slice(2, -2), key)}
        </mark>,
      );
    } else {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="break-all text-[#3d6fa3] underline decoration-[#bcd2e8] underline-offset-2 hover:decoration-[#3d6fa3]"
        >
          {token}
        </a>,
      );
    }

    last = start + token.length;
    index += 1;
  }

  if (last < value.length) {
    nodes.push(<Fragment key={`${keyPrefix}-end`}>{value.slice(last)}</Fragment>);
  }
  return nodes;
}

export function InlineText({ text }: { text: string }) {
  return <>{renderInline(text)}</>;
}
