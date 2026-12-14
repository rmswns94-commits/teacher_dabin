import {
  MAX_CAPTURE_WIDTH,
  MAX_SHARE_CLASS_LENGTH,
  MAX_SHARE_TITLE_LENGTH,
  MIN_CAPTURE_WIDTH,
} from "@/lib/share/constants";

// 현재 화면(본문 <main>)을 "보기 전용 스냅샷"으로 굳힌다 — 브라우저 전용 (공유 다이얼로그에서만 호출).
//
// 원본 DOM은 건드리지 않고 cloneNode 사본만 고친다:
//   · 입력값/체크/선택 상태를 속성으로 고정 (cloneNode는 현재 값을 복사하지 않는다)
//   · textarea는 내용이 다 보이는 div로, 링크(a)는 이동 없는 span으로
//   · 수정/삭제/추가 같은 동작 버튼과 아이콘 전용 버튼은 제거 (상태를 보여주는 토글·탭은 유지)
//   · position: fixed 오버레이, 스크립트, 다이얼로그 제거
//   · 비밀 값([data-share-secret] — 학원 정보 비밀번호 등)은 ●●●로 가림, 비밀번호 입력칸 값은 절대 담지 않음
//   · 이미지/canvas는 data: URL로 굳혀 링크·PDF에서 외부 요청 없이 보이게
//   · 반응형 class는 그대로 둔다 — 보는 사람 화면 폭에 맞춰 레이아웃이 다시 잡힌다
// 서버(lib/share/sanitize.ts)가 저장 전에 다시 정화한다.

export type PageSnapshot = {
  title: string;
  sourcePath: string;
  html: string;
  css: string;
  width: number;
  htmlClass: string;
  bodyClass: string;
  fontSize: "large" | "xlarge" | null;
};

export const SHARE_ROOT_SELECTOR = ".app-main > main";

// 읽기 전용 화면에서 의미 없는 "동작" 라벨 (짧은 버튼/링크 텍스트 기준)
const ACTION_LABEL =
  /^(?:[+＋]\s*)?(?:.*\s)?(?:추가|수정|편집|삭제|저장|임시\s?저장|취소|공유|공유하기|불러오기|내보내기|다운로드|인쇄|새로고침|변경|복사|기록\s?완료|작성|작성하기|시작|정리|선택|닫기|열기)$/;

// 상태를 보여주는 컨트롤 — 아이콘만 있어도 지우지 않는다
const STATEFUL_ROLES = new Set(["switch", "tab", "radio", "checkbox", "option", "menuitemradio", "menuitemcheckbox"]);

function isStatefulControl(element: Element): boolean {
  const role = element.getAttribute("role");
  return (
    (role !== null && STATEFUL_ROLES.has(role)) ||
    element.hasAttribute("aria-pressed") ||
    element.hasAttribute("aria-selected") ||
    element.hasAttribute("aria-checked") ||
    element.hasAttribute("aria-current")
  );
}

function controlLabel(element: Element): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

// 동작 버튼/링크인가 — 아이콘만 있는 버튼(✏️ 🗑 ← ⋯ ‹ ›)과 동작 라벨 버튼
function isActionControl(element: Element): boolean {
  if (element.closest("[data-share-keep]")) {
    return false;
  }
  if (isStatefulControl(element)) {
    return false;
  }
  const label = controlLabel(element);
  if (!label) {
    return true;
  }
  return label.length <= 16 && ACTION_LABEL.test(label);
}

function copyAttributes(from: Element, to: Element, skip: readonly string[] = []) {
  for (const attribute of Array.from(from.attributes)) {
    if (!skip.includes(attribute.name)) {
      to.setAttribute(attribute.name, attribute.value);
    }
  }
}

function replaceTag(element: Element, tagName: string, skip: readonly string[] = []): HTMLElement {
  const replacement = document.createElement(tagName);
  copyAttributes(element, replacement, skip);
  while (element.firstChild) {
    replacement.appendChild(element.firstChild);
  }
  element.replaceWith(replacement);
  return replacement;
}

function imageToDataUrl(image: HTMLImageElement): string | null {
  if (!image.complete || !image.naturalWidth) {
    return null;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    canvas.getContext("2d")?.drawImage(image, 0, 0);
    return canvas.toDataURL("image/png");
  } catch {
    return null; // 다른 출처 이미지(tainted canvas) — 제외
  }
}

function canvasToDataUrl(canvas: HTMLCanvasElement): string | null {
  try {
    return canvas.toDataURL("image/png");
  } catch {
    return null;
  }
}

// 스타일시트 전체를 텍스트로 모은다. url()은 같은 출처 경로만 남기고(웹폰트) 나머지는 지운다.
export function collectStylesheetText(): string {
  const parts: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue; // 다른 출처 스타일시트는 읽을 수 없다
    }
    const base = sheet.href ?? window.location.href;
    for (const rule of Array.from(rules)) {
      parts.push(
        rule.cssText.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/g, (match, _quote: string, rawUrl: string) => {
          const url = rawUrl.trim();
          if (url.startsWith("data:") || url.startsWith("#")) {
            return match;
          }
          try {
            const absolute = new URL(url, base);
            return absolute.origin === window.location.origin ? `url("${absolute.pathname}")` : "none";
          } catch {
            return "none";
          }
        }),
      );
    }
  }
  return parts.join("\n");
}

function pageTitle(root: HTMLElement): string {
  const heading = root.querySelector("h1");
  const text = (heading?.textContent ?? "").replace(/\s+/g, " ").trim();
  return (text || document.title || "강사 일지").slice(0, MAX_SHARE_TITLE_LENGTH);
}

export function capturePageSnapshot(root: HTMLElement | null = document.querySelector(SHARE_ROOT_SELECTOR)): PageSnapshot {
  if (!root) {
    throw new Error("SHARE_ROOT_NOT_FOUND");
  }

  const originals = [root, ...Array.from(root.querySelectorAll<Element>("*"))];
  const clone = root.cloneNode(true) as HTMLElement;
  const clones = [clone, ...Array.from(clone.querySelectorAll<Element>("*"))];
  if (originals.length !== clones.length) {
    throw new Error("SHARE_CLONE_MISMATCH");
  }

  const removals: Element[] = [];
  const toSpan: Element[] = [];
  const textareas: { copy: Element; value: string; minHeight: number }[] = [];
  const selects: { copy: HTMLSelectElement; selectedIndex: number }[] = [];

  originals.forEach((original, index) => {
    const copy = clones[index];
    if (index > 0 && original.matches("[data-share-exclude], script, noscript, template, dialog, iframe")) {
      removals.push(copy);
      return;
    }

    if (index > 0 && original instanceof HTMLElement) {
      const style = getComputedStyle(original);
      if (style.position === "fixed") {
        removals.push(copy); // 플로팅 버튼·하단 저장 바·토스트 — 보기 화면/PDF 위에 겹친다
        return;
      }
      // 내부 스크롤 영역 표시 — PDF에서는 펼쳐서 잘리지 않게 (lib/share/document.ts)
      if (/(auto|scroll)/.test(style.overflowY) && original.scrollHeight > original.clientHeight + 2) {
        copy.setAttribute("data-share-scroll", "");
      }
      if (/(auto|scroll)/.test(style.overflowX) && original.scrollWidth > original.clientWidth + 2) {
        copy.setAttribute("data-share-scroll-x", "");
      }
    }

    if (original.matches("[data-share-secret]")) {
      // React는 value 속성/textarea 초기 텍스트에도 값을 남기므로 요소 종류별로 덮어쓴다
      if (copy instanceof HTMLInputElement) {
        copy.setAttribute("value", "●●●●●●");
        copy.setAttribute("readonly", "");
        copy.setAttribute("tabindex", "-1");
      } else if (original instanceof HTMLTextAreaElement) {
        textareas.push({ copy, value: "●●●●●●", minHeight: original.offsetHeight });
      } else {
        copy.textContent = "●●●●●●";
      }
      return;
    }

    const tag = original.tagName.toLowerCase();

    if (tag === "button" || original.getAttribute("role") === "button") {
      if (isActionControl(original)) {
        removals.push(copy);
        return;
      }
      copy.setAttribute("tabindex", "-1");
      copy.removeAttribute("type");
    } else if (tag === "a") {
      if (isActionControl(original)) {
        removals.push(copy);
        return;
      }
      toSpan.push(copy);
    } else if (original instanceof HTMLInputElement && copy instanceof HTMLInputElement) {
      const type = original.type;
      if (type === "checkbox" || type === "radio") {
        if (original.checked) copy.setAttribute("checked", "");
        else copy.removeAttribute("checked");
      } else if (type === "password" || type === "file" || type === "hidden") {
        copy.setAttribute("value", ""); // 비밀번호/파일 값은 절대 담지 않는다
      } else {
        copy.setAttribute("value", original.value);
      }
      copy.setAttribute("readonly", "");
      copy.setAttribute("tabindex", "-1");
      copy.removeAttribute("placeholder");
      if (!original.value && type !== "checkbox" && type !== "radio") {
        copy.setAttribute("placeholder", original.placeholder);
      }
    } else if (original instanceof HTMLTextAreaElement) {
      textareas.push({ copy, value: original.value, minHeight: original.offsetHeight });
    } else if (original instanceof HTMLSelectElement && copy instanceof HTMLSelectElement) {
      selects.push({ copy, selectedIndex: original.selectedIndex });
    } else if (original instanceof HTMLImageElement) {
      const dataUrl = imageToDataUrl(original);
      if (dataUrl) {
        copy.setAttribute("src", dataUrl);
        copy.removeAttribute("srcset");
        copy.removeAttribute("loading");
      } else {
        removals.push(copy);
      }
    } else if (original instanceof HTMLCanvasElement) {
      const dataUrl = canvasToDataUrl(original);
      if (dataUrl) {
        const image = document.createElement("img");
        copyAttributes(original, image, ["width", "height"]);
        image.setAttribute("src", dataUrl);
        image.setAttribute("width", String(original.clientWidth || original.width));
        image.setAttribute("height", String(original.clientHeight || original.height));
        copy.replaceWith(image);
      } else {
        removals.push(copy);
      }
    } else if (original instanceof SVGSVGElement && !original.parentElement?.closest("svg")) {
      // JS가 폭을 계산해 그린 차트(svg width=…)는 viewBox를 붙여 좁은 화면에서도 비율대로 줄어들게
      const width = Number(original.getAttribute("width"));
      const height = Number(original.getAttribute("height"));
      if (width > 120 && height > 0) {
        if (!original.getAttribute("viewBox")) {
          copy.setAttribute("viewBox", `0 0 ${width} ${height}`);
        }
        copy.setAttribute("data-share-fluid", "");
      }
    }

    // 인라인 이벤트 속성 제거 (React는 쓰지 않지만 혹시 모를 값까지)
    for (const attribute of Array.from(copy.attributes)) {
      if (attribute.name.toLowerCase().startsWith("on")) {
        copy.removeAttribute(attribute.name);
      }
    }
  });

  for (const { copy, selectedIndex } of selects) {
    Array.from(copy.options).forEach((option, optionIndex) => {
      if (optionIndex === selectedIndex) option.setAttribute("selected", "");
      else option.removeAttribute("selected");
    });
    copy.setAttribute("tabindex", "-1");
  }
  for (const { copy, value, minHeight } of textareas) {
    const replacement = replaceTag(copy, "div", ["rows", "cols", "placeholder", "name", "maxlength", "readonly"]);
    replacement.textContent = value;
    replacement.setAttribute("data-share-textarea", "");
    if (minHeight > 0) {
      replacement.style.minHeight = `${minHeight}px`;
    }
  }
  for (const element of toSpan) {
    if (element.isConnected || element.parentNode) {
      replaceTag(element, "span", ["href", "target", "rel", "download", "ping", "hreflang", "referrerpolicy"]);
    }
  }
  for (const element of removals) {
    element.remove();
  }

  clone.setAttribute("data-share-root", "");
  clone.removeAttribute("id");

  const width = Math.round(root.getBoundingClientRect().width);
  const fontSize = document.documentElement.dataset.fontSize;

  return {
    title: pageTitle(root),
    sourcePath: window.location.pathname,
    html: clone.outerHTML,
    css: collectStylesheetText(),
    width: Math.min(MAX_CAPTURE_WIDTH, Math.max(MIN_CAPTURE_WIDTH, width || window.innerWidth)),
    htmlClass: Array.from(document.documentElement.classList)
      .filter((name) => name !== "dark")
      .join(" ")
      .slice(0, MAX_SHARE_CLASS_LENGTH),
    bodyClass: document.body.className.slice(0, MAX_SHARE_CLASS_LENGTH),
    fontSize: fontSize === "large" || fontSize === "xlarge" ? fontSize : null,
  };
}
