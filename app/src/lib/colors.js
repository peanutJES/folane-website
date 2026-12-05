// 표시 색 (맥판 MarkColor와 같은 값). PDF에 저장되는 색이 기기마다 같아야 한다.
export const COLORS = [
  { key: "yellow", name: "노랑", base: [1.0, 0.8, 0.0], ink: [1.0, 0.58, 0.0] },
  { key: "green", name: "초록", base: [0.2, 0.78, 0.35] },
  { key: "blue", name: "파랑", base: [0.0, 0.48, 1.0] },
  { key: "pink", name: "분홍", base: [1.0, 0.18, 0.33] },
  { key: "purple", name: "보라", base: [0.69, 0.32, 0.87] },
  { key: "graphite", name: "흑연", base: [0.42, 0.42, 0.44], ink: [0.23, 0.23, 0.24], strength: 0.28 },
];

/** 펜 굵기(pt). 맥판 PenWidth와 같은 단계·범위·로그 눈금 막대. */
export const PEN = {
  presets: [0.5, 1, 2, 3, 5, 8, 12],
  min: 0.3,
  max: 20,
  standard: 2,
  clamp(w) { return Math.min(Math.max(Number(w) || 2, PEN.min), PEN.max); },
  /** 막대 위치(0~1) → 굵기. 가는 쪽을 세밀하게 고르게 로그 눈금 */
  widthAt(t) { return Math.round(PEN.min * Math.pow(PEN.max / PEN.min, Math.min(Math.max(t, 0), 1)) * 10) / 10; },
  positionOf(w) { return Math.log(PEN.clamp(w) / PEN.min) / Math.log(PEN.max / PEN.min); },
  label(w) { return Number.isInteger(w) ? `${w}pt` : `${w.toFixed(1)}pt`; },
  /** [ ] 키: 다음 단계로 */
  step(w, up) { return up ? (PEN.presets.find((p) => p > w + 0.05) ?? PEN.presets.at(-1)) : ([...PEN.presets].reverse().find((p) => p < w - 0.05) ?? PEN.presets[0]); },
  /** 단추에 그리는 짧은 선의 두께 */
  sample(w) { return Math.min(14, Math.max(1, w * 1.1)); },
};

// ---------- 내 색(1.38.5, 사용자 “색깔 사용자가 선택해서 저장할 수 있게”) ----------
// 기본 여섯 색 뒤에 사용자가 고른 색을 붙인다. COLORS 배열 자체에 넣어, 색 줄·가까운 색 찾기·옵시디언 색 이름이 모두 같은 목록을 본다.
// 열쇠는 "custom:#rrggbb". 이 기기 설정(localStorage)에 저장한다. PDF에는 색 값 자체가 들어가 다른 기기에서도 같은 색으로 보인다.
export const CUSTOM_MAX = 6;
const CUSTOM_STORE = "yeobaek.customColors";
const BUILTIN = COLORS.length;

export function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round((v / 255) * 1000) / 1000);
}

export function rgbToHex(rgb) {
  return "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("");
}

function customEntry(hex) {
  const base = hexToRgb(hex);
  if (!base) return null;
  const h = rgbToHex(base);
  return { key: `custom:${h}`, name: `내 색 ${h.toUpperCase()}`, base, custom: true };
}

export function isCustom(key) { return String(key).startsWith("custom:"); }

export function customColors() { return COLORS.slice(BUILTIN); }

function persist() {
  try { localStorage.setItem(CUSTOM_STORE, JSON.stringify(customColors().map((c) => rgbToHex(c.base)))); } catch { /* 저장 못 해도 이번 실행에서는 쓴다 */ }
}

/** 저장해 둔 내 색을 목록에 다시 넣는다(앱이 켜질 때 한 번) */
export function loadCustomColors() {
  COLORS.length = BUILTIN;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(CUSTOM_STORE) || "[]"); } catch { list = []; }
  for (const hex of Array.isArray(list) ? list.slice(0, CUSTOM_MAX) : []) {
    const e = customEntry(hex);
    if (e && !COLORS.some((c) => c.key === e.key)) COLORS.push(e);
  }
}

/** 내 색을 더한다. 이미 있으면 그 색을, 꽉 찼으면 가장 오래된 내 색을 빼고 넣는다. 열쇠를 돌려준다. */
export function addCustomColor(hex) {
  const e = customEntry(hex);
  if (!e) return null;
  const same = COLORS.find((c) => c.key === e.key);
  if (same) return same.key;
  if (customColors().length >= CUSTOM_MAX) COLORS.splice(BUILTIN, 1);
  COLORS.push(e);
  persist();
  return e.key;
}

export function removeCustomColor(key) {
  const i = COLORS.findIndex((c) => c.key === key && c.custom);
  if (i < 0) return;
  COLORS.splice(i, 1);
  persist();
}

if (typeof localStorage !== "undefined") loadCustomColors();

export function colorByKey(key) {
  if (isCustom(key) && !COLORS.some((c) => c.key === key)) { const e = customEntry(String(key).slice(7)); if (e) return e; }
  return COLORS.find((c) => c.key === key) ?? COLORS[0];
}

/** 하이라이트는 흰색과 미리 섞은 불투명 색 (PDF에 투명도가 저장되지 않아 다시 열면 진해지는 것을 막는다) */
export function highlightColor(c) {
  const s = c.strength ?? 0.42;
  return c.base.map((v) => 1 - s * (1 - v));
}

export function inkColor(c) {
  return c.ink ?? c.base;
}

export function colorFor(kind, c) {
  return kind === "highlight" ? highlightColor(c) : kind === "note" ? c.base : inkColor(c);
}

export function css(rgb, alpha = 1) {
  const [r, g, b] = rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255));
  return alpha === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** 저장된 색에서 가장 가까운 팔레트 색 */
export function nearest(rgb) {
  let best = COLORS[0], bestD = Infinity;
  for (const c of COLORS) {
    for (const v of [c.base, highlightColor(c), inkColor(c)]) {
      const d = (v[0] - rgb[0]) ** 2 + (v[1] - rgb[1]) ** 2 + (v[2] - rgb[2]) ** 2;
      if (d < bestD) { bestD = d; best = c; }
    }
  }
  return best;
}

/** 카드 띠·아이콘에 쓰는 또렷한 색 */
export function strongColor(mark) {
  return mark.kind === "highlight" ? nearest(mark.color).base : mark.color;
}
