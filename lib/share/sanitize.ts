import render from "dom-serializer";
import { Element, isTag, isText, type ChildNode } from "domhandler";
import { parseDocument } from "htmlparser2";

// 공유 스냅샷 HTML/CSS 정화 — 서버에서 저장·렌더링 전에 반드시 거친다.
// 브라우저 캡처(lib/share/capture.ts)가 이미 스크립트·링크·입력칸을 정리하지만, 요청 본문은
// 조작될 수 있으므로 여기서 다시 거른다. 공개 라우트는 CSP(script-src 'none' + sandbox)로
// 한 번 더 막고, PDF 렌더러는 외부 요청을 전부 차단한다 — 이 파일은 그 앞의 첫 번째 방어선이다.
//
// 원칙: 화면 모양(태그·class·style·SVG)은 그대로 두고, 실행/외부 요청/이동이 가능한 것만 없앤다.

// 자식까지 통째로 제거하는 태그 — 실행·외부 로드·문서 메타 성격
const DROP_TAGS = new Set([
  "script",
  "style",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "link",
  "meta",
  "base",
  "noscript",
  "template",
  "title",
  "head",
  "dialog",
  "portal",
  "audio",
  "video",
  "source",
  "track",
  "canvas",
]);

// 모양은 살리되 동작은 없는 태그로 바꾼다 (a = 이동, form = 전송)
const RENAME_TAGS: Record<string, string> = {
  a: "span",
  form: "div",
  area: "span",
};

// URL을 담는 속성 — 아래 허용 규칙에 맞을 때만 남긴다
const URL_ATTRS = new Set([
  "href",
  "xlink:href",
  "src",
  "srcset",
  "action",
  "formaction",
  "poster",
  "background",
  "ping",
  "data",
  "codebase",
  "cite",
  "longdesc",
  "manifest",
  "lowsrc",
  "dynsrc",
  "usemap",
]);

// 그 자체로 위험하거나 읽기 전용 화면에 필요 없는 속성
const DROP_ATTRS = new Set([
  "srcdoc",
  "http-equiv",
  "target",
  "formtarget",
  "autofocus",
  "contenteditable",
  "draggable",
  "is",
  "nonce",
  "integrity",
]);

const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

// 제어 문자·공백을 지운 뒤 소문자로 — "java\nscript:" 같은 우회를 잡기 위함
function compact(value: string): string {
  return value.replace(/[\u0000- \u007f-\u009f]+/g, "").toLowerCase();
}

function isDangerousValue(value: string): boolean {
  const normalized = compact(value);
  return (
    normalized.includes("javascript:") ||
    normalized.includes("vbscript:") ||
    normalized.includes("data:text/html")
  );
}

// style 속성/스타일시트 공통: 외부 url()·expression()·@import 등을 무력화한다.
// allowStaticPath = 같은 출처의 Next 정적 자산(/_next/static/…)은 허용 (스타일시트의 웹폰트 경로)
function sanitizeCssText(css: string, allowStaticPath: boolean): string {
  return css
    .replace(/@import[^;]*;?/gi, "")
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, _quote: string, rawUrl: string) => {
      const url = rawUrl.trim();
      if (/^data:(?:image|font|application\/font|application\/x-font)[^,]*,/i.test(url) && !isDangerousValue(url)) {
        return match;
      }
      if (url.startsWith("#")) {
        return match; // SVG 내부 참조 (fill: url(#gradient))
      }
      if (allowStaticPath && /^\/_next\/static\/[A-Za-z0-9._\-/]+$/.test(url)) {
        return `url("${url}")`;
      }
      return "none";
    })
    .replace(/expression\s*\(/gi, "invalid(")
    .replace(/(?:java|vb)script\s*:/gi, "invalid:")
    .replace(/-moz-binding/gi, "invalid")
    .replace(/behavior\s*:/gi, "invalid:");
}

export function sanitizeStyleAttribute(style: string): string {
  return sanitizeCssText(style, false);
}

// 스타일시트 전체 정화 + <style> 탈출 방지 ("</style" 이 HTML 토크나이저에 보이지 않게)
export function sanitizeStylesheet(css: string): string {
  return sanitizeCssText(css, true).replace(/<\/(style)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
}

function sanitizeAttributes(element: Element): void {
  const next: Record<string, string> = {};
  for (const [rawName, value] of Object.entries(element.attribs)) {
    const name = rawName.toLowerCase();
    if (name.startsWith("on") || DROP_ATTRS.has(name)) {
      continue;
    }
    if (URL_ATTRS.has(name)) {
      if ((name === "href" || name === "xlink:href") && value.trim().startsWith("#")) {
        next[rawName] = value;
      } else if (name === "src" && SAFE_DATA_IMAGE.test(value.trim())) {
        next[rawName] = value.trim();
      }
      continue;
    }
    if (name === "style") {
      next[rawName] = sanitizeStyleAttribute(value);
      continue;
    }
    if (isDangerousValue(value)) {
      continue;
    }
    next[rawName] = value;
  }
  element.attribs = next;
}

function sanitizeChildren(children: ChildNode[]): ChildNode[] {
  const kept: ChildNode[] = [];
  for (const node of children) {
    if (isText(node)) {
      kept.push(node);
      continue;
    }
    if (!isTag(node)) {
      // 주석, CDATA, <!doctype>, 처리 명령 — 화면에 필요 없음
      continue;
    }
    const tag = node.name.toLowerCase();
    if (DROP_TAGS.has(tag)) {
      continue;
    }
    if (RENAME_TAGS[tag]) {
      node.name = RENAME_TAGS[tag];
    }
    // img는 data: 이미지만 남는다 — src가 사라졌으면 빈 깨진 이미지 대신 제거
    sanitizeAttributes(node);
    if (tag === "img" && !node.attribs.src) {
      continue;
    }
    // svg <use>는 내부 참조(#id)만 허용 — 외부 참조가 지워졌으면 제거
    if (tag === "use" && !node.attribs.href && !node.attribs["xlink:href"]) {
      continue;
    }
    node.children = sanitizeChildren(node.children);
    for (const child of node.children) {
      child.parent = node;
    }
    kept.push(node);
  }
  // 형제 링크를 다시 맞춘다 (serializer는 children 배열만 쓰지만 일관성 유지)
  kept.forEach((node, index) => {
    node.prev = kept[index - 1] ?? null;
    node.next = kept[index + 1] ?? null;
  });
  return kept;
}

export function sanitizeSnapshotHtml(html: string): string {
  const document = parseDocument(html, {
    recognizeSelfClosing: true,
    lowerCaseAttributeNames: false,
  });
  document.children = sanitizeChildren(document.children);
  return render(document, { encodeEntities: "utf8" });
}

// <html>/<body> class 문자열 — 토큰 단위로 허용 문자만 남긴다 (Tailwind 임의값 [#2d2928] 포함)
export function sanitizeClassList(value: string, maxLength: number): string {
  return value
    .split(/\s+/)
    .filter((token) => token && /^[A-Za-z0-9_\-:[\]#().%/!.]+$/.test(token) && token !== "dark")
    .join(" ")
    .slice(0, maxLength);
}

export function sanitizeShareTitle(value: string, maxLength: number): string {
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}
