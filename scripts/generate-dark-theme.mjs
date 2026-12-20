// 다크 테마 오버라이드 CSS 생성기
//
// 라이트 화면은 색을 hex로 직접 쓴다(600개 넘게). 예전 생성기는 hex마다 밝기만 뒤집어
// 다크 색도 600개가 되었고, 검은 버튼은 밝은 회색이 되고 크림·베이지 바탕은 갈색이 됐다.
//
// 지금 규칙: 라이트 색 하나하나를 "역할(바탕/글씨/선) + 색 계열"로 분류해
// 아래 다크 팔레트(약 40색)의 정해진 칸에만 대응시킨다.
//   - 무채색·옅은 베이지  → 중립 단계 (바탕: 페이지<카드<상자<올림<올림2, 글씨 4단계, 선 3단계)
//   - 의미 색 6계열       → 보라(주요)·초록(완료)·노랑(숙제·주의)·빨강(결석·오류)·파랑(정보)·분홍(칭찬)
//                            계열마다 옅은 바탕·진한 바탕·선·강한 선·글씨·채운 버튼
//   - 검은 버튼 바탕      → 보라 채운 버튼 (흰 글씨 유지 — 다크에서 밝은 버튼이 생기지 않게)
// 라이트 코드는 바꾸지 않는다. 새 hex를 쓰면 이 스크립트를 다시 돌리면 된다.
//
// 실행: node scripts/generate-dark-theme.mjs            → app/theme-dark.generated.css 갱신
//       node scripts/generate-dark-theme.mjs --report   → 파일은 그대로, hex별 배정 결과만 출력
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, "app/theme-dark.generated.css");
const REPORT = process.argv.includes("--report");

// ── OKLab / OKLCH ────────────────────────────────────────────────────────
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export function hexToOklch(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}
function oklchToRgb(L, C, h) {
  const A = C * Math.cos((h * Math.PI) / 180), B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}
// sRGB 밖이면 채도만 줄여서 넣는다 (밝기·색상은 유지)
export function oklchToHex(L, C, h) {
  let c = C, rgb = oklchToRgb(L, c, h);
  while (c > 0 && rgb.some((v) => v < -1e-4 || v > 1 + 1e-4)) { c -= 0.002; rgb = oklchToRgb(L, c, h); }
  return "#" + rgb.map((v) => Math.round(Math.min(1, Math.max(0, toGam(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, "0")).join("");
}
const luminance = (hex) => {
  const [r, g, b] = [0, 2, 4].map((i) => toLin(parseInt(hex.slice(i + 1, i + 3), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// ── 다크 팔레트 (OKLCH로 정의 — 같은 단계는 모든 계열이 같은 밝기) ─────────
const NEUTRAL = { h: 290, c: 0.008 };
const NEUTRAL_STEPS = {
  page: 0.2, card: 0.235, box: 0.265, raised: 0.295, raised2: 0.33,
  line1: 0.315, line2: 0.365, line3: 0.46,
  text1: 0.95, text2: 0.87, text3: 0.78, text4: 0.69,
};
const FAMILIES = { purple: 295, green: 160, amber: 80, red: 25, blue: 245, pink: 350 };
const FAMILY_SLOTS = {
  tint1: [0.27, 0.026], // 큰 영역의 옅은 바탕 (진도 상자, 숙제 상자…) — 카드보다 한 단계 밝게
  tint2: [0.315, 0.042], // 선택된 칩·배지 바탕
  line: [0.4, 0.04], // 계열 테두리 — 어두운 바탕에선 옅은 색 선도 진하게 보여 채도를 낮게
  lineStrong: [0.58, 0.1], // 선택 테두리·진한 구분선
  text: [0.86, 0.075], // 계열 글씨·아이콘
  solid: [0.52, 0.12], // 채운 버튼·점 (흰 글씨)
  solidHover: [0.56, 0.12],
};
// 노랑은 어두운 바탕에서 채도가 조금만 있어도 갈색·올리브로 보여서 바탕·선 채도를 낮춘다
const TINT_CHROMA_SCALE = { amber: 0.7 };
export const PALETTE = {};
for (const [k, L] of Object.entries(NEUTRAL_STEPS)) PALETTE[k] = oklchToHex(L, NEUTRAL.c, NEUTRAL.h);
for (const [fam, h] of Object.entries(FAMILIES))
  for (const [slot, [L, C]] of Object.entries(FAMILY_SLOTS)) {
    const scale = ["tint1", "tint2", "line"].includes(slot) ? (TINT_CHROMA_SCALE[fam] ?? 1) : 1;
    PALETTE[`${fam}-${slot}`] = oklchToHex(L, C * scale, h);
  }

// ── 분류: 라이트 hex + 역할 → 팔레트 칸 ──────────────────────────────────
function familyOf({ L, C, h }, role) {
  let fam;
  if (h >= 275 && h < 330) fam = "purple";
  else if (h >= 330 || h < 10) fam = "pink";
  else if (h < 40) fam = "red";
  else if (h < 105) fam = "amber";
  else if (h < 200) fam = "green";
  else fam = "blue";
  // 무채색 판정 기준. 따뜻한 계열(베이지·웜그레이)은 라이트 디자인의 "중립"이라 기준을 높게,
  // 275~292°는 차가운 회색(#6b6b74 등)이 사는 구간이라 보라로 보려면 채도가 더 필요하다.
  // 수치는 실제 사용처를 보고 정했다: #fdf1f0(오류 안내)=빨강, #fdf6ec(숙제 상자)=노랑,
  // #efe6df·#f3ece3(베이지 바탕)=중립, #7f5d57·#a08d97(웜그레이 글씨)=중립.
  const warm = fam === "red" || fam === "amber";
  const grayZone = h >= 275 && h < 292;
  let min = {
    bg: fam === "amber" ? 0.015 : warm || fam === "blue" || grayZone ? 0.012 : 0.006,
    text: warm ? 0.05 : fam === "blue" || fam === "pink" ? 0.04 : grayZone ? 0.03 : 0.025,
    line: warm ? 0.03 : fam === "blue" || fam === "pink" || grayZone ? 0.02 : 0.012,
  }[role];
  // 진한 바탕(검은·짙은 회색 버튼)은 살짝 붉거나 푸른 기가 있어도 중립으로 본다 (#2b2323 등)
  if (role === "bg" && L < 0.7) min = Math.max(min, 0.04);
  return C >= min ? fam : null;
}

export function slotFor(hex, role, { placeholder = false } = {}) {
  const lc = hexToOklch(hex);
  const { L } = lc;
  if (role === "text" && placeholder) return "text4";
  // 포커스 테두리는 선, 체크박스 강조색은 글씨와 같은 기준으로 색 계열을 판정한다
  const fam = familyOf(lc, role === "focus" ? "line" : role === "accent" ? "text" : role);
  if (role === "bg") {
    if (fam) return L >= 0.955 ? `${fam}-tint1` : L >= 0.88 ? `${fam}-tint2` : L >= 0.7 ? `${fam}-line` : `${fam}-solid`;
    if (L >= 0.985) return "card";
    if (L >= 0.965) return "box";
    if (L >= 0.935) return "raised";
    if (L >= 0.88) return "raised2";
    if (L >= 0.6) return "line3";
    return L < 0.33 ? "purple-solid" : "purple-solidHover"; // 검은 버튼 → 보라 버튼
  }
  if (role === "text") {
    if (L >= 0.9) return "text1"; // 진한 바탕 위의 밝은 글씨
    if (fam) return `${fam}-text`;
    return L < 0.36 ? "text1" : L < 0.5 ? "text2" : L < 0.64 ? "text3" : "text4";
  }
  if (role === "line") {
    if (fam) return L >= 0.88 ? `${fam}-line` : `${fam}-lineStrong`;
    return L >= 0.93 ? "line1" : L >= 0.86 ? "line2" : "line3";
  }
  if (role === "accent") return fam ? `${fam}-solid` : "purple-solid";
  if (role === "focus") return fam ? `${fam}-lineStrong` : "purple-lineStrong"; // 포커스 테두리는 늘 또렷하게
  throw new Error(`unknown role ${role}`);
}

// ── 소스에서 색상 utility 추출 ───────────────────────────────────────────
const files = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith(".tsx") || name.endsWith(".ts")) files.push(p);
  }
};
walk(join(ROOT, "app"));
walk(join(ROOT, "components"));
walk(join(ROOT, "lib")); // 배지·일정 색 표 (student-status, school-exam-display 등)

const TOKEN_RE = /(?<![\w-])((?:[a-z-]+:)*)(bg|text|border(?:-[trblxy])?|from|via|to|divide|ring|outline|decoration|accent|fill|stroke)-(\[#([0-9a-fA-F]{6})\]|white)(?:\/(\d{1,3}))?(?![\w-])/g;
const tokens = new Map();
// bg-[radial-gradient(circle_at_top,_#f7f1eb,_...)] 처럼 색이 박힌 임의 그라데이션 (로그인 배경 등)
const GRADIENT_RE = /(?<![\w-])bg-\[(?:radial|linear|conic)-gradient\([^\]]*\)\](?![\w-])/g;
const gradients = new Set();
for (const file of files) {
  const src = readFileSync(file, "utf8");
  for (const m of src.matchAll(TOKEN_RE)) {
    const [full, variants, prop, colorPart, hex, alpha] = m;
    if (colorPart === "white" && prop !== "bg" && !prop.startsWith("border") && !["from", "via", "to"].includes(prop)) continue; // 흰 글씨는 그대로
    tokens.set(full, {
      variants: variants ? variants.slice(0, -1).split(":") : [],
      prop, hex: hex ? hex.toLowerCase() : "ffffff", alpha: alpha ? Number(alpha) : null, raw: full,
    });
  }
  for (const m of src.matchAll(GRADIENT_RE)) gradients.add(m[0]);
}

const roleOf = (prop, hex, variants) => {
  if (prop === "bg" || prop === "from" || prop === "via" || prop === "to") return "bg";
  if (prop === "text" || prop === "decoration") return "text";
  if (prop === "accent") return "accent";
  if (prop === "fill" || prop === "stroke") return hexToOklch(hex).L >= 0.85 ? "bg" : "text";
  // 포커스 표시(focus:/focus-visible:/focus-within:)만 강한 색 — 장식용 ring은 일반 선과 같다
  if ((prop === "ring" || prop === "outline") && variants.some((v) => v.startsWith("focus"))) return "focus";
  return "line"; // border*, divide, ring, outline
};

// ── selector/declaration 조립 ────────────────────────────────────────────
const esc = (cls) => cls.replace(/[:[\]#/.%]/g, (ch) => `\\${ch}`);
const PSEUDO = { hover: ":hover", focus: ":focus", "focus-visible": ":focus-visible", "focus-within": ":focus-within", active: ":active", disabled: ":disabled", first: ":first-child", last: ":last-child", placeholder: "::placeholder" };
const MEDIA = { sm: "(min-width: 40rem)", md: "(min-width: 48rem)", lg: "(min-width: 64rem)", xl: "(min-width: 80rem)", "max-sm": "(max-width: 39.999rem)", "max-md": "(max-width: 47.999rem)", "max-lg": "(max-width: 63.999rem)", "max-xl": "(max-width: 79.999rem)" };
const PROPS = {
  bg: (c) => `background-color: ${c}`,
  text: (c) => `color: ${c}`,
  border: (c) => `border-color: ${c}`,
  "border-t": (c) => `border-top-color: ${c}`,
  "border-b": (c) => `border-bottom-color: ${c}`,
  "border-l": (c) => `border-left-color: ${c}`,
  "border-r": (c) => `border-right-color: ${c}`,
  "border-x": (c) => `border-left-color: ${c}; border-right-color: ${c}`,
  "border-y": (c) => `border-top-color: ${c}; border-bottom-color: ${c}`,
  from: (c) => `--tw-gradient-from: ${c}`,
  via: (c) => `--tw-gradient-via: ${c}`,
  to: (c) => `--tw-gradient-to: ${c}`,
  ring: (c) => `--tw-ring-color: ${c}`,
  outline: (c) => `outline-color: ${c}`,
  decoration: (c) => `text-decoration-color: ${c}`,
  divide: (c) => `border-color: ${c}`,
  accent: (c) => `accent-color: ${c}`,
  fill: (c) => `fill: ${c}`,
  stroke: (c) => `stroke: ${c}`,
};

const rules = [];
const skipped = [];
const assigned = new Map(); // `${role}:${hex}` → slot (보고용)
for (const t of tokens.values()) {
  const role = roleOf(t.prop, t.hex, t.variants);
  // border-white 등 흰 선은 카드와 같은 색 (색 바탕 위의 "오려낸" 테두리)
  const slot = t.hex === "ffffff" && role !== "bg" ? "card" : slotFor(t.hex, role, { placeholder: t.variants.includes("placeholder") });
  assigned.set(`${role}:${t.hex}${t.variants.includes("placeholder") ? ":ph" : ""}`, slot);
  const v = `var(--dk-${slot})`;
  const color = t.alpha === null ? v : `color-mix(in srgb, ${v} ${t.alpha}%, transparent)`;
  const decl = PROPS[t.prop]?.(color);
  if (!decl) { skipped.push(t.raw); continue; }

  let selector = `.${esc(t.raw)}`;
  let media = null;
  let prefix = ".dark ";
  let ok = true;
  for (const v of t.variants) {
    if (PSEUDO[v]) selector += PSEUDO[v];
    else if (MEDIA[v]) media = MEDIA[v];
    else if (v === "group-hover") prefix = ".dark .group:hover ";
    else { ok = false; break; }
  }
  if (!ok) { skipped.push(t.raw); continue; }
  if (t.prop === "divide") selector += " > :not(:last-child)";

  const rule = `${prefix}${selector} { ${decl}; }`;
  rules.push(media ? `@media ${media} { ${rule} }` : rule);
}
rules.sort();

// ── 임의 그라데이션: 색 정지점마다 바탕 칸으로 바꾼다 (rgba는 투명도 유지) ──
// hex 정지점 그라데이션은 로그인·첫 화면의 전체 배경이라 무채색 칸은 page로 둔다 —
// 그래야 가운데 카드(card)가 배경보다 떠 보인다 (라이트에서 흰 카드가 크림 배경 위에 뜨듯).
const NEUTRAL_SLOTS = new Set(["card", "box", "raised", "raised2"]);
const escAll = (cls) => cls.replace(/[^a-zA-Z0-9_-]/g, (ch) => `\\${ch}`);
for (const cls of [...gradients].sort()) {
  const value = cls.slice("bg-[".length, -1).replace(/_/g, " ")
    .replace(/#([0-9a-fA-F]{6})\b/g, (_, hex) => {
      const slot = slotFor(hex.toLowerCase(), "bg", {});
      return `var(--dk-${NEUTRAL_SLOTS.has(slot) ? "page" : slot})`;
    })
    .replace(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/g, (_, r, g, b, a) => {
      const hex = [r, g, b].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
      const v = `var(--dk-${slotFor(hex, "bg", {})})`;
      return a === undefined || Number(a) >= 1 ? v : `color-mix(in srgb, ${v} ${Math.round(Number(a) * 100)}%, transparent)`;
    });
  rules.push(`.dark .${escAll(cls)} { background-image: ${value}; }`);
}

// ── 거의 흰 바탕(크림·연회색 카드) 안의 흰 상자 ─────────────────────────
// 라이트에서는 "크림 카드 안의 흰 줄"처럼 흰색이 한 단계 떠 있는 면인데, 둘 다 card 칸이 되면
// 다크에서 줄 바탕이 사라진다. 그런 카드 안의 흰 바탕만 box(한 단계 밝은 면)로 올린다.
const offWhiteCards = [...tokens.values()]
  .filter((t) => t.prop === "bg" && t.variants.length === 0 && t.alpha === null && t.hex !== "ffffff"
    && slotFor(t.hex, "bg", {}) === "card")
  .map((t) => `.${esc(t.raw)}`);
const whiteFills = [...tokens.values()].filter((t) => t.prop === "bg" && t.hex === "ffffff");
if (offWhiteCards.length) {
  const within = `.dark :is(${[...new Set(offWhiteCards)].sort().join(", ")})`;
  for (const t of whiteFills) {
    const base = t.variants.includes("hover") ? "raised" : "box";
    const v = `var(--dk-${base})`;
    const color = t.alpha === null ? v : `color-mix(in srgb, ${v} ${t.alpha}%, transparent)`;
    const pseudo = t.variants.map((x) => PSEUDO[x] ?? "").join("");
    if (t.variants.some((x) => !PSEUDO[x])) continue;
    rules.push(`${within} .${esc(t.raw)}${pseudo} { background-color: ${color}; }`);
  }
}

// ── 대비 점검 (팔레트를 바꿨을 때 글씨가 안 읽히게 되면 바로 실패) ─────────
const checks = [
  ["text1", "card"], ["text2", "box"], ["text3", "raised"], ["text4", "card"], ["text4", "box"],
  ...Object.keys(FAMILIES).flatMap((f) => [[`${f}-text`, `${f}-tint2`], [`${f}-text`, "raised"]]),
];
const fails = checks.filter(([fg, bg]) => contrast(PALETTE[fg], PALETTE[bg]) < 4.5);
for (const f of Object.keys(FAMILIES)) if (contrast("#ffffff", PALETTE[`${f}-solid`]) < 4.5) fails.push(["#fff", `${f}-solid`]);
if (fails.length) {
  console.error("대비 4.5:1 미달:", fails.map(([a, b]) => `${a} on ${b}`).join(", "));
  process.exit(1);
}

if (REPORT) {
  const bySlot = new Map();
  for (const [k, slot] of assigned) bySlot.set(slot, [...(bySlot.get(slot) ?? []), k]);
  for (const [slot, list] of [...bySlot].sort()) console.log(`${slot.padEnd(18)} ${PALETTE[slot]}  (${list.length}) ${list.join(" ")}`);
  console.log(`tokens: ${tokens.size}, palette used: ${bySlot.size}/${Object.keys(PALETTE).length}`);
  process.exit(0);
}

const vars = Object.entries(PALETTE).map(([k, v]) => `  --dk-${k}: ${v};`).join("\n");
const header = `/* ⚠ 자동 생성 파일 — 직접 수정하지 말 것. 재생성: node scripts/generate-dark-theme.mjs
 * 다크 모드: 라이트 화면의 hex 색을 역할(바탕/글씨/선)과 색 계열로 분류해
 * 아래 팔레트(--dk-*)의 정해진 칸에만 대응시킨다. 팔레트·규칙은 생성기 안에 있다.
 * unlayered 규칙이라 Tailwind utility layer보다 우선한다. */
.dark {
${vars}
}
`;
writeFileSync(OUT, header + rules.join("\n") + "\n", "utf8");
console.log(`tokens: ${tokens.size}, rules: ${rules.length}, skipped: ${skipped.length}, palette: ${Object.keys(PALETTE).length}`);
if (skipped.length) console.log("skipped:", [...new Set(skipped)].join(", "));
