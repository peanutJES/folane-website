import { gutters, columnOf } from "./columns.js";

// 끄는 손을 뗀 자리의 글자 사이(1.26.12, 사용자 “드래그한 만큼만 골라지지 않고 그 뒤까지”, 모든 기기).
// pdf.js 글자 층은 조각(span)을 절대 위치로 늘어놓아서, 줄 사이·줄 끝 바깥 빈 곳을 짚으면 브라우저가
// 엉뚱한 줄(앞 문단이나 다음 문장)의 글자를 돌려준다. 그래서 짚은 높이의 줄을 직접 찾는다:
// 그 높이에 줄이 있으면 그 줄, 줄 사이 빈 곳이면 바로 위 줄. 그 줄 안에서 가로 자리로 글자 사이를 정한다.

/** x,y 아래의 글자 사이 Range 또는 null. hide: 잠깐 끌 입력 층(있으면) */
/** strict: 시작점처럼 줄 위(또는 줄 옆 가까이)를 짚었을 때만 */
/**
 * toward: 끈 반대쪽 끝 [x, y](1.38.2, 사용자 “하이라이트가 우측 면까지 되어 버린다”).
 * 단 사이처럼 양옆에 글이 있는 빈 곳이면 그쪽 글을 고르고, 같은 높이의 옆 단까지 손이 넘어갔으면(앞으로 끌며 아래·옆으로,
 * 뒤로 끌며 위·옆으로) 누른 단의 그 줄에서 멈춘다. 다음 단 위쪽으로 이어 고르는 것은 그대로 둔다
 * from: 끈 반대쪽 끝이 있는 쪽 요소. 다른 쪽에서 끌어 와 옆 단 글 위에서 떼면 그 단까지 고르겠다는 뜻이므로, 단 사이에서 살짝 넘은 것만
 * 누른 단에 묶는다(1.39: 왼쪽 단에서 다음 쪽 오른쪽 단까지 끌면 다음 쪽 왼쪽 단 가운데에서 끊겼다)
 */
export function caretNear(x, y, root, hide = null, strict = false, toward = null, from = null) {
  const prev = hide?.style.pointerEvents;
  if (hide) hide.style.pointerEvents = "none";
  try {
    const el = document.elementFromPoint(x, y);
    const page = el?.closest?.(".page") ?? nearestPage(root, y);
    const layer = page?.querySelector(".textLayer");
    if (!layer) return null;
    const spans = [];
    for (const s of layer.querySelectorAll("span")) {
      const t = s.firstChild;
      if (!t || t.nodeType !== Node.TEXT_NODE || !t.length || !t.data.trim()) continue;
      const b = s.getBoundingClientRect();
      if (b.width && b.height) spans.push({ t, b });
    }
    if (!spans.length) return null;
    // 짚은 높이를 덮는 줄, 없으면 바로 위 줄(줄 사이 빈 곳), 그것도 없으면 가장 가까운 줄
    const covers = spans.filter((s) => y >= s.b.top - 1 && y <= s.b.bottom + 1);
    let row = covers;
    if (toward && row.length) {
      const gs = gutters(spans.map((s) => [s.b.left, s.b.top, s.b.right, s.b.bottom]), y, y);
      const ca = columnOf(toward[0], gs), cp = columnOf(x, gs);
      if (gs.length && ca !== cp) {
        const h = row[0].b.height;
        const over = cp > ca ? y >= toward[1] - 0.5 * h : y <= toward[1] + 0.5 * h;
        const own = row.filter((s) => columnOf((s.b.left + s.b.right) / 2, gs) === ca);
        const inside = cp > ca ? x - gs[cp - 1][1] : gs[cp][0] - x;
        if (over && own.length && (!from || from === page || inside < 1.5 * h)) row = own;
      }
    }
    if (!row.length && strict) return null;
    if (!row.length) {
      const above = spans.filter((s) => s.b.bottom <= y);
      const pool = above.length ? above : spans;
      const key = above.length ? Math.max(...above.map((s) => s.b.bottom)) : Math.min(...spans.map((s) => s.b.top));
      row = pool.filter((s) => Math.abs((above.length ? s.b.bottom : s.b.top) - key) < Math.max(3, 0.5 * s.b.height));
    }
    // 그 줄에서 가로로 가장 가까운 조각
    let best = null, bestD = Infinity;
    for (const s of row) {
      const d = x < s.b.left ? s.b.left - x : x > s.b.right ? x - s.b.right : 0;
      if (d < bestD) { bestD = d; best = s; }
    }
    if (!best) return null;
    if (bestD > 0 && toward) {
      const left = row.filter((s) => s.b.right <= x).sort((a, b) => b.b.right - a.b.right)[0];
      const right = row.filter((s) => s.b.left >= x).sort((a, b) => a.b.left - b.b.left)[0];
      if (left && right) { best = toward[0] < x ? left : right; bestD = toward[0] < x ? x - left.b.right : right.b.left - x; }
    }
    if (strict && bestD > 2 * best.b.height) return null;
    const r = document.createRange();
    if (x <= best.b.left) { r.setStart(best.t, 0); return r; }
    if (x >= best.b.right) { r.setStart(best.t, best.t.length); return r; }
    // 조각 안: 글자마다 가운데를 견줘 자리를 정한다(브라우저 caretRangeFromPoint는 줄 사이에서 믿을 수 없다)
    const one = document.createRange();
    let off = best.t.length;
    for (let i = 0; i < best.t.length; i++) {
      one.setStart(best.t, i); one.setEnd(best.t, i + 1);
      const cb = one.getBoundingClientRect();
      if (x < (cb.left + cb.right) / 2) { off = i; break; }
    }
    r.setStart(best.t, off);
    return r;
  } finally {
    if (hide) hide.style.pointerEvents = prev;
  }
}

function nearestPage(root, y) {
  let best = null, d = Infinity;
  for (const p of root.querySelectorAll(".page")) {
    const b = p.getBoundingClientRect();
    const dd = y < b.top ? b.top - y : y > b.bottom ? y - b.bottom : 0;
    if (dd < d) { d = dd; best = p; }
  }
  return best;
}
