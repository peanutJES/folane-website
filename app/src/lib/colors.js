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

export function colorByKey(key) {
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
