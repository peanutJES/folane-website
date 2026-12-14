// 두 단(여러 단) 쪽에서 고른 글·칠한 줄이 단 사이 빈 곳을 넘지 않게(1.38.2, 사용자 신고 “하이라이트가 우측 면까지 되어 버린다”).
// 상자는 모두 PDF 좌표 [x0, y0, x1, y1](위가 크다). 맥판 ReaderModel.columnGuard와 같은 규칙.

/** 고른 줄 높이 근처(위아래로 줄 여섯 개쯤) 글자 상자들이 가로로 한 번도 덮지 않는 빈 띠 = 단 사이. [[gx0, gx1], …] */
export function gutters(boxes, y0, y1) {
  if (!boxes.length) return [];
  const hs = boxes.map((b) => b[3] - b[1]).filter((h) => h > 0).sort((a, b) => a - b);
  const h = hs[Math.floor(hs.length / 2)] || 10;
  const lo = Math.min(y0, y1) - 6 * h, hi = Math.max(y0, y1) + 6 * h;
  const near = boxes.filter((b) => b[3] > lo && b[1] < hi && b[2] - b[0] > 0).sort((a, b) => a[0] - b[0]);
  // 줄이 몇 개 안 되면 낱말 사이 빈칸을 단 사이로 잘못 본다
  if (new Set(near.map((b) => Math.round(b[1] / (0.5 * h)))).size < 4) return [];
  const out = [];
  let end = near[0][2];
  for (const b of near.slice(1)) {
    if (b[0] - end >= 0.8 * h) out.push([end, b[0]]);
    end = Math.max(end, b[2]);
  }
  return out;
}

/** x가 몇 번째 단에 있는지(왼쪽 0부터) */
export function columnOf(x, gs) {
  let c = 0;
  for (const g of gs) if (x >= g[1] - 0.5) c++;
  return c;
}

const sameRow = (a, b) => Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.5 * Math.min(a[3] - a[1], b[3] - b[1]);
const mid = (r) => (r[0] + r[2]) / 2;

/**
 * 다른 단에 엉뚱하게 딸려 온 조각을 고른다: 같은 높이에 본래 단의 줄이 있고, 그 단 혼자 있는 줄은 하나도 없고,
 * 본래 단보다 줄 수가 절반도 안 되는 단의 조각. 표처럼 여러 칸을 고르게 고른 경우는 건드리지 않는다.
 * 돌려주는 것: 버릴 상자인지 묻는 함수(없으면 null)
 */
export function strayTest(rects, gs) {
  if (!gs.length || rects.length < 2) return null;
  const rows = [];
  for (const r of rects) {
    const row = rows.find((w) => sameRow(w.box, r));
    if (row) { row.cols.add(columnOf(mid(r), gs)); row.box = [Math.min(row.box[0], r[0]), Math.min(row.box[1], r[1]), Math.max(row.box[2], r[2]), Math.max(row.box[3], r[3])]; }
    else rows.push({ box: [...r], cols: new Set([columnOf(mid(r), gs)]) });
  }
  const count = new Map(), alone = new Map();
  for (const w of rows) for (const c of w.cols) {
    count.set(c, (count.get(c) ?? 0) + 1);
    if (w.cols.size === 1) alone.set(c, (alone.get(c) ?? 0) + 1);
  }
  const main = [...count.entries()].sort((a, b) => b[1] - a[1] || (alone.get(b[0]) ?? 0) - (alone.get(a[0]) ?? 0))[0][0];
  const stray = new Set([...count.keys()].filter((c) => c !== main && !(alone.get(c) > 0) && count.get(c) * 2 < count.get(main)));
  if (!stray.size) return null;
  return (r) => stray.has(columnOf(mid(r), gs)) && rows.some((w) => sameRow(w.box, r) && w.cols.has(main));
}

/**
 * 같은 줄의 사각형을 하나로 합친다. 단 사이 빈 곳을 넘어서는 합치지 않는다.
 * 같은 줄이라도 조각 사이가 글자 두 개 넘게 떨어져 있으면(줄 번호·각주 표시·표 칸) 따로 둔다(2026-12-06, 사이 여백까지 칠하던 것)
 */
export function mergeLines(rects, gs = []) {
  const sorted = [...rects].sort((a, b) => b[3] - a[3] || a[0] - b[0]);
  const rows = [];
  for (const r of sorted) {
    const col = columnOf(mid(r), gs);
    const row = rows.find((l) => l.col === col && sameRow(l.box, r));
    if (row) {
      const b = row.box;
      b[0] = Math.min(b[0], r[0]); b[1] = Math.min(b[1], r[1]);
      b[2] = Math.max(b[2], r[2]); b[3] = Math.max(b[3], r[3]);
      row.items.push(r);
    } else {
      rows.push({ col, box: [...r], items: [r] });
    }
  }
  const out = [];
  for (const row of rows) {
    const items = row.items.sort((a, b) => a[0] - b[0]);
    const hs = items.map((r) => r[3] - r[1]).sort((a, b) => a - b);
    const h = hs[Math.floor(hs.length / 2)] || 10;
    let cur = [...items[0]], last = items[0];
    for (const r of items.slice(1)) {
      // 줄 높이 0.8배 넘게 떨어진 조각이 높이까지 어긋나 있으면 다른 줄(단 사이를 못 찾은 쪽에서 왼쪽 단 줄과 오른쪽 단 줄이
      // 한 막대로 이어졌다. 안드로이드 웹뷰는 글자 층 줄이 높게 잡혀 같은 줄로 묶이기 쉬웠다)
      const gap = r[0] - cur[2], off = Math.abs((r[1] + r[3]) / 2 - (last[1] + last[3]) / 2);
      if (gap > 2 * h || (gap > 0.8 * h && off > 0.12 * h)) { out.push(cur); cur = [...r]; last = r; continue; }
      cur = [Math.min(cur[0], r[0]), Math.min(cur[1], r[1]), Math.max(cur[2], r[2]), Math.max(cur[3], r[3])];
      last = r;
    }
    out.push(cur);
  }
  return out.map((r) => r.map((v) => Math.round(v * 100) / 100));
}
