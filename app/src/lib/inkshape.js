// 펜 선 모양(1.32, 사용자: “스타일러스로 뭔가를 쓰면 되게 깨진다”, “원을 그리면 원으로 보정해야 하는데 도형 보정은 안 되고 선만 보정”).
// - outline: 누르는 힘이 있는 선을 마디마다 따로 그리던 것(조각이 겹쳐 얼룩지고 계단처럼 보였다)을, 굵기가 바뀌는 한 덩어리 윤곽으로 만든다.
// - recognize: 긋다가 꾹 누르면 그린 모양을 보고 직선·원·타원·사각형·삼각형으로 바꾼다. 맞는 도형이 없으면 null.
// 화면(reader.js)·파일 모양(marks.js)·안드로이드·아이폰이 같이 쓴다. 맥판 InkShape.swift와 같은 규칙.

/** 누르는 힘(0~1) → 굵기 배수. reader.js pressureFactor와 같다 */
export const pressureFactor = (p) => 0.35 + 1.3 * Math.max(0, Math.min(1, p ?? 0.5));

/** 가운데 선을 고르게(이웃 둘과 평균을 두 번), 힘도 함께 */
function relax(pts, rounds = 2) {
  let cur = pts.map((p) => [p[0], p[1], p[2] ?? 0.5]);
  for (let r = 0; r < rounds && cur.length > 2; r++) {
    const out = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      const a = cur[i - 1], b = cur[i], c = cur[i + 1];
      out.push([(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4, (a[2] + 2 * b[2] + c[2]) / 4]);
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

/** 너무 촘촘한 점은 뺀다(gap 미만 거리) */
function thin(pts, gap) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const l = out[out.length - 1];
    if (Math.hypot(pts[i][0] - l[0], pts[i][1] - l[1]) >= gap || i === pts.length - 1) out.push(pts[i]);
  }
  return out;
}

/**
 * 굵기가 바뀌는 선의 윤곽(닫힌 다각형). pts: [x, y, 힘] (좌표계는 부르는 쪽 것 그대로), width: 바탕 굵기.
 * 양 끝은 반원으로 둥글게. 돌려주는 값: [[x, y], …]
 */
export function outline(pts, width) {
  if (!pts.length) return [];
  const half = (p) => (width * pressureFactor(p)) / 2;
  let c = thin(pts, Math.max(0.3, width * 0.15));
  c = relax(c, c.length > 6 ? 2 : 1);
  if (c.length === 1 || (c.length === 2 && Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) < 0.01)) {
    const [x, y, p] = c[0], r = half(p);
    return Array.from({ length: 16 }, (_, i) => [x + r * Math.cos((i / 16) * 2 * Math.PI), y + r * Math.sin((i / 16) * 2 * Math.PI)]);
  }
  const left = [], right = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[Math.max(0, i - 1)], b = c[Math.min(c.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const r = half(c[i][2]);
    left.push([c[i][0] - dy * r, c[i][1] + dx * r]);
    right.push([c[i][0] + dy * r, c[i][1] - dx * r]);
  }
  const cap = (center, from, steps = 8) => {
    // center를 중심으로 from에서 반대편까지 반원
    const r = Math.hypot(from[0] - center[0], from[1] - center[1]);
    const a0 = Math.atan2(from[1] - center[1], from[0] - center[0]);
    return Array.from({ length: steps - 1 }, (_, k) => {
      const a = a0 + (Math.PI * (k + 1)) / steps;
      return [center[0] + r * Math.cos(a), center[1] + r * Math.sin(a)];
    });
  };
  const end = c[c.length - 1], start = c[0];
  return [...left, ...cap(end, left[left.length - 1]), ...right.reverse(), ...cap(start, right[right.length - 1])];
}

/** 윤곽 → SVG 길(점 사이를 가운데점 2차 곡선으로 이어 부드럽게) */
export function outlinePath(poly, fmt = (v) => v.toFixed(2)) {
  if (poly.length < 3) return "";
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let d = `M${fmt(mid(poly[poly.length - 1], poly[0])[0])} ${fmt(mid(poly[poly.length - 1], poly[0])[1])}`;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i], m = mid(p, poly[(i + 1) % poly.length]);
    d += ` Q${fmt(p[0])} ${fmt(p[1])} ${fmt(m[0])} ${fmt(m[1])}`;
  }
  return d + " Z";
}

// ---------- 도형 알아보기 ----------

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function pathLength(pts) {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += dist(pts[i - 1], pts[i]);
  return n;
}

/** 선분 ab에서 p까지 거리 */
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (!l2) return dist(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** 라머-더글러스-포커 단순화 */
function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  let idx = -1, max = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = segDist(pts[i], pts[0], pts[pts.length - 1]);
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [pts[0], pts[pts.length - 1]];
  const a = rdp(pts.slice(0, idx + 1), eps), b = rdp(pts.slice(idx), eps);
  return [...a.slice(0, -1), ...b];
}

/** 닫힌 다각형의 꼭짓점(가까운 점은 하나로, 거의 곧게 이어지는 점은 뺀다) */
function corners(pts, diag) {
  let v = rdp([...pts, pts[0]], diag * 0.07).slice(0, -1);
  // 가까운 꼭짓점 합치기
  v = v.filter((p, i) => i === 0 || dist(p, v[i - 1]) > diag * 0.12);
  if (v.length > 2 && dist(v[0], v[v.length - 1]) < diag * 0.12) v.pop();
  // 각이 거의 펴진(150도 넘는) 점 빼기
  let changed = true;
  while (changed && v.length > 3) {
    changed = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i - 1 + v.length) % v.length], b = v[i], c = v[(i + 1) % v.length];
      const ang = Math.abs(Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0]));
      const deg = (Math.min(ang, 2 * Math.PI - ang) * 180) / Math.PI;
      if (deg > 150) { v.splice(i, 1); changed = true; break; }
    }
  }
  return v;
}

/**
 * 그린 점들(쪽 좌표 [x, y, …])을 보고 도형으로 바꾼다.
 * 돌려주는 값: { kind: "line" | "circle" | "ellipse" | "rect" | "triangle", points: [[x, y], …] } 또는 null(그대로 둔다)
 * 닫힌 도형은 points 처음과 끝이 같은 점이다.
 */
export function recognize(raw) {
  const pts = raw.map((p) => [p[0], p[1]]);
  if (pts.length < 2) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = maxX - minX, h = maxY - minY, diag = Math.hypot(w, h);
  if (diag < 4) return null;
  const len = pathLength(pts);
  const gap = dist(pts[0], pts[pts.length - 1]);
  const closed = gap < Math.max(diag * 0.22, 6) && len > diag * 1.6;
  if (!closed) {
    // 거의 곧으면 직선(모든 점이 처음~끝 선에서 짧은 거리 안)
    const far = Math.max(...pts.map((p) => segDist(p, pts[0], pts[pts.length - 1])));
    if (far <= Math.max(3, dist(pts[0], pts[pts.length - 1]) * 0.08)) return { kind: "line", points: [pts[0], pts[pts.length - 1]] };
    return null;
  }
  // 타원 맞추기: 상자 가운데, 반지름 = 상자 반
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, rx = Math.max(w / 2, 1), ry = Math.max(h / 2, 1);
  const err = pts.reduce((n, p) => n + Math.abs(Math.hypot((p[0] - cx) / rx, (p[1] - cy) / ry) - 1), 0) / pts.length;
  const v = corners(pts, diag);
  const ellipseLike = err < 0.11;
  if (v.length === 3 && !(ellipseLike && err < 0.06)) {
    return { kind: "triangle", points: [...v, v[0]] };
  }
  if (v.length === 4 && !(ellipseLike && err < 0.06)) {
    // 변이 거의 가로·세로면 상자에 맞춘 반듯한 사각형, 아니면 그린 네 꼭짓점 그대로
    const axis = v.every((p, i) => {
      const q = v[(i + 1) % 4];
      const deg = Math.abs((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI) % 90;
      return deg < 12 || deg > 78;
    });
    const box = [[minX, minY], [maxX, minY], [maxX, maxY], [minX, maxY]];
    const q = axis ? box : v;
    return { kind: "rect", points: [...q, q[0]] };
  }
  if (ellipseLike || v.length >= 5) {
    if (!ellipseLike && err > 0.2) return null;
    const round = Math.abs(rx - ry) / Math.max(rx, ry) < 0.15;
    const R = (rx + ry) / 2;
    const ax = round ? R : rx, ay = round ? R : ry;
    const n = 128;
    const ring = Array.from({ length: n }, (_, i) => [cx + ax * Math.cos((i / n) * 2 * Math.PI), cy + ay * Math.sin((i / n) * 2 * Math.PI)]);
    return { kind: round ? "circle" : "ellipse", points: [...ring, ring[0]] };
  }
  return null;
}
