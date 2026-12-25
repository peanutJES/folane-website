// 고른 범위를 화면의 읽는 순서로 다시 자른다(2026-12-14, 사용자 신고 “쪽 넘어가는 쪽을 드래그했는데 한 문단을 띄고 표까지 드래그됨”).
//
// 브라우저는 글자 층 조각을 PDF에 적힌 순서(DOM 순서)대로 고른다. 한글(HWP)에서 만든 PDF처럼 표·머리말·각주 글자가
// 본문보다 앞이나 뒤에 적힌 문서가 많아서, 쪽을 넘겨 드래그하면 끝 쪽의 표까지, 같은 쪽에서도 멀리 떨어진 칸까지 칠해졌다.
// 여기서는 드래그 시작 글자(A)와 끝 글자(B)를 기준으로, 시작 쪽에서는 A보다 앞에 보이는 조각을, 끝 쪽에서는 B보다 뒤에 보이는 조각을 뺀다.
// 앞뒤는 화면 자리로 정한다: 같은 단이면 위아래·같은 줄이면 왼쪽 오른쪽, 다른 단이면 왼쪽 단이 먼저(사이에 단을 가로지르는 줄이 있으면 위아래).
// 쪽을 넘겨 고를 때는 쪽 위 머리말·아래 쪽 번호처럼 본문과 떨어진 짧은 줄도 뺀다.
// 상자는 모두 PDF 좌표 [x0, y0, x1, y1](위가 크다). 맥판 ReadingOrder.swift와 같은 규칙.

const top = (r) => r[3];
const bottom = (r) => r[1];
const midX = (r) => (r[0] + r[2]) / 2;
const midY = (r) => (r[1] + r[3]) / 2;
const height = (r) => r[3] - r[1];

function median(list, fallback = 10) {
  const s = list.filter((v) => v > 0).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : fallback;
}

/** 같은 줄인지: 세로로 작은 쪽 높이의 절반 넘게 겹친다 */
export function sameRow(a, b) {
  return Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.5 * Math.min(height(a), height(b));
}

/**
 * 줄 조각: 같은 높이의 상자를 묶고, 줄 높이 1.5배 넘게 떨어진 곳에서 나눈다(단 사이·표 칸).
 * items: [{ box, len }] → [{ box, len, row }] (row = 위에서부터 줄 번호)
 */
export function segments(items) {
  // 조각마다 PDF에 적힌 차례(ord)를 둔다: 표는 줄마다 왼쪽·오른쪽 칸이 번갈아 적히고, 두 단 글은 한 단을 다 적은 뒤 다음 단을 적는다
  const ordOf = new Map(items.map((it, k) => [it, k]));
  const valid = items.filter((it) => height(it.box) > 0 && it.box[2] > it.box[0]);
  // 세로로 길게 쓴 글(여백의 다운로드 정보 워터마크 등)은 읽는 흐름이 아니므로 줄로 묶지 않는다
  const hs = valid.map((it) => height(it.box)).sort((a, b) => a - b);
  const medH = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
  const upright = (it) => !(height(it.box) > 4 * medH && height(it.box) > 3 * (it.box[2] - it.box[0]));
  const sorted = valid.filter(upright).sort((a, b) => midY(b.box) - midY(a.box));
  const similar = (a, b) => height(b) <= 2.5 * height(a) && height(a) <= 2.5 * height(b);
  const rows = [];
  for (const it of sorted) {
    // 줄은 처음 들어온 조각의 높이(core)로 견준다. 묶인 상자로 견주면 키 큰 조각 하나가 위아래 줄을 이어 붙여
    // 스무 줄이 한 줄로 뭉쳤다(쪽 가운데 워터마크 ‘www.earticle.net’이 있는 논문). 높이가 크게 다른 조각도 한 줄로 묶지 않는다
    const row = rows.find((w) => sameRow(w.core, it.box) && similar(w.core, it.box));
    if (row) { row.items.push(it); row.box = [Math.min(row.box[0], it.box[0]), Math.min(row.box[1], it.box[1]), Math.max(row.box[2], it.box[2]), Math.max(row.box[3], it.box[3])]; }
    else rows.push({ core: [...it.box], box: [...it.box], items: [it] });
  }
  rows.sort((a, b) => top(b.box) - top(a.box));
  const out = [];
  const w = (b) => b[2] - b[0];
  const overlapX = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  rows.forEach((row, ri) => {
    // 본문 위에 겹쳐 놓인 글(워터마크·도장 글씨·두 번 찍은 굵은 글씨)은 뺀다: 같은 줄의 다른 조각과 가로로 30% 넘게 겹치는 조각 가운데
    // 좁은 쪽(너비가 같으면 나중 것). 이런 글이 단 사이를 가로질러 단을 가로지르는 제목처럼 보였다
    const all = row.items;
    // 같은 줄 글보다 1.6배 넘게 큰 글이 다른 조각에 조금이라도 겹치면 그것도 겹쳐 찍은 글로 본다(표 칸 위에 찍힌 주소 워터마크).
    // 한 줄에 조각이 아주 많으면(글자마다 조각인 PDF) 겹침 찾기를 건너뛴다(아스트라 검수: 줄 하나에 조각 1만 개면 1초 가까이 멈춤)
    const overlay = all.length > 300 ? new Set() : new Set(all.filter((it, i) => all.some((o, j) => j !== i && (
      (overlapX(o.box, it.box) > 0.3 * w(it.box) && (w(it.box) < w(o.box) || (w(it.box) === w(o.box) && i > j))) ||
      (overlapX(o.box, it.box) > 0.5 && height(it.box) > 1.6 * height(o.box))))));
    const its = all.filter((it) => !overlay.has(it)).sort((a, b) => a.box[0] - b.box[0]);
    const h = median(its.map((it) => height(it.box)));
    let cur = null;
    for (const it of its) {
      if (cur && it.box[0] - cur.box[2] > 1.5 * h) { out.push(cur); cur = null; }
      if (!cur) cur = { box: [...it.box], len: 0, text: "", row: ri, parts: [], plen: [], pord: [] };
      cur.box = [Math.min(cur.box[0], it.box[0]), Math.min(cur.box[1], it.box[1]), Math.max(cur.box[2], it.box[2]), Math.max(cur.box[3], it.box[3])];
      cur.parts.push(it.box);
      cur.plen.push(it.len ?? 0);
      cur.pord.push(ordOf.get(it) ?? 0);
      cur.len += it.len ?? 0;
      cur.text += it.text ?? "";
    }
    if (cur) out.push(cur);
  });
  return out;
}

/**
 * 단 사이 빈 띠: 고른 범위 근처(위아래 줄 여섯 개쯤) 줄 조각 가운데 거의(12% 넘게) 덮지 않는 세로 띠.
 * 단을 가로지르는 제목·그림·표 한두 줄이 있어도 찾는다(전에는 한 줄만 가로질러도 단 사이를 못 찾았다).
 * 양쪽에 줄 조각이 넷 넘게 있어야 단으로 본다(낱말 사이 빈칸·표의 좁은 칸을 단으로 보지 않게).
 */
export function columnGutters(segs, y0, y1) {
  if (!segs.length) return [];
  const h = median(segs.map((s) => height(s.box)));
  const lo = Math.min(y0, y1) - 6 * h, hi = Math.max(y0, y1) + 6 * h;
  const near = segs.filter((s) => s.box[3] > lo && s.box[1] < hi);
  if (new Set(near.map((s) => s.row)).size < 4) return [];
  const minX = Math.min(...near.map((s) => s.box[0])), maxX = Math.max(...near.map((s) => s.box[2]));
  const step = Math.max(0.5, h / 4);
  const limit = Math.max(1, Math.floor(0.12 * near.length));
  const out = [];
  let start = null;
  // 덮는지는 줄 조각이 아니라 그 안의 글자 조각으로 본다: 단 사이가 좁은 문서는 같은 높이의 왼쪽·오른쪽 단 줄이 한 조각으로 묶여
  // 단 사이를 덮은 것처럼 보였다(두 단 논문에서 단을 넘겨 고르면 오른쪽 단 줄이 빠지던 까닭, 2026-12-14 한국어 논문 검사)
  const covers = (sg, x) => (sg.parts ?? [sg.box]).some((b) => b[0] < x && b[2] > x);
  for (let x = minX + step; x <= maxX - step; x += step) {
    let cover = 0;
    for (const sg of near) if (sg.box[0] < x && sg.box[2] > x && covers(sg, x)) { cover++; if (cover > limit) break; }
    if (cover <= limit) { if (start === null) start = x; }
    else if (start !== null) { out.push([start, x - step]); start = null; }
  }
  if (start !== null) out.push([start, maxX - step]);
  const allPieces = near.flatMap((sg) => sg.parts ?? [sg.box]);
  // 표본 간격(줄 높이의 1/4) 때문에 단 사이가 양쪽으로 한 칸씩 좁게 잡혔다(아스트라 검수: 줄 높이만 한 단 사이를 놓침).
  // 실제 글자 끝까지 한 칸 안에서 넓힌다
  const refined = out.map(([a, b]) => {
    const c = (a + b) / 2;
    const lefts = allPieces.filter((q) => q[2] <= c).map((q) => q[2]), rights = allPieces.filter((q) => q[0] >= c).map((q) => q[0]);
    const L = lefts.length ? Math.max(...lefts) : a, R = rights.length ? Math.min(...rights) : b;
    return [Math.min(a, Math.max(L, a - step)), Math.max(b, Math.min(R, b + step))];
  });
  return refined.filter(([a, b]) => {
    if (b - a < 0.8 * h) return false;
    const c = (a + b) / 2;
    const pieces = allPieces;
    const left = pieces.filter((b) => b[2] <= c + step).length, right = pieces.filter((b) => b[0] >= c - step).length;
    if (left < 4 || right < 4) return false;
    // 표를 두 단으로 보지 않는다(아스트라 검수: 행 순서로 적힌 2열 표에서 오른쪽 칸부터 아래 왼쪽 칸까지 고르면 가운데 행이 통째로 빠짐).
    // 두 단 글은 줄 대부분이 단 너비를 거의 채운다(문단 끝 줄만 짧다). 표 칸은 짧은 글이 많다
    const split = splitAtGutters(near, [[a, b]]);
    const full = (list, x0, x1) => list.length && list.filter((sg) => sg.box[2] - sg.box[0] >= 0.6 * (x1 - x0)).length / list.length;
    const L = split.filter((sg) => sg.box[2] <= c), R = split.filter((sg) => sg.box[0] >= c);
    // 단 사이는 단보다 훨씬 좁다(두 단 글은 단 너비의 몇 분의 일). 표는 칸 사이가 칸보다 넓은 일이 많다
    if (b - a > 0.6 * Math.min(a - minX, maxX - b)) return false;
    const chars = (list) => median(list.map((sg) => sg.len || 0), 0);
    if (chars(L) < 6 || chars(R) < 6) return false;
    // 표는 PDF에 줄마다 왼쪽 칸·오른쪽 칸이 번갈아 적힌다. 두 단 글은 한 단을 다 적고 다음 단으로 간다. 적힌 차례에서 왼쪽·오른쪽이
    // 줄 수만큼 번갈면 표로 보고 단 사이로 쓰지 않는다(아스트라 검수: 글자 수만으로는 칸 글이 긴 표와 줄이 짧은 신문 단을 못 가렸다)
    const seq = [...L.map((sg) => [Math.min(...(sg.pord?.length ? sg.pord : [Infinity])), 0]), ...R.map((sg) => [Math.min(...(sg.pord?.length ? sg.pord : [Infinity])), 1])]
      .filter(([o]) => Number.isFinite(o)).sort((x, y) => x[0] - y[0]);
    let flips = 0;
    for (let i = 1; i < seq.length; i++) if (seq[i][1] !== seq[i - 1][1]) flips++;
    // 줄마다 번갈아 적혔어도 양쪽 줄 대부분이 단 너비를 꽉 채우면(양쪽 맞춤 본문) 두 단 글로 본다. 글자 인식한 신문처럼 줄 단위로 적힌 문서가 있다(아스트라 4차).
    // 표 칸은 길이가 들쭉날쭉하다
    // 줄마다 번갈아 적힌 것은 줄 길이와 상관없이 표로 본다(줄 순서로 칠함). PDF를 만드는 프로그램은 두 단 본문을 단 순서로 적고, 줄 순서로 적는 것은 주로 표다.
    // 칸이 고르고 긴 표와 줄 단위로 적힌 두 단 글은 모양으로 가릴 수 없어, 표 내용을 잃지 않는 쪽을 고른다(아스트라 5차)
    if (Math.min(L.length, R.length) >= 3 && flips >= Math.min(L.length, R.length)) return false;
    return full(L, minX, a) >= 0.5 && full(R, b, maxX) >= 0.5;
  });
}

/**
 * 내어쓰기한 단(참고문헌·번호 붙은 주석)은 앞으로 나온 첫 줄이 적으면 단 사이가 본문 왼쪽 끝까지 넓게 잡힌다. 그러면 나온 줄이 단을 가로지르는
 * 제목으로 보여, 단을 넘겨 고를 때 사이 줄이 통째로 빠졌다(1.39). 앞이 비어 있고 오른쪽 단을 대부분 채우는 줄이 단 사이 안에서 시작하면 거기까지 좁힌다
 */
function tighten(segs, gs) {
  if (!gs.length) return gs;
  const h = median(segs.map((s) => height(s.box)));
  return gs.map(([a, b]) => {
    const width = median(segs.filter((s) => s.box[0] >= b - 1).map((s) => s.box[2] - s.box[0]), 0);
    let x = b;
    for (const sg of segs) {
      if (!(width > 0) || sg.box[2] - b < 0.6 * width) continue;
      const parts = sg.parts ?? [sg.box];
      for (const q of parts) {
        if (q[0] < a + 0.8 * h || q[0] >= x) continue;
        if (!parts.some((o) => o !== q && o[0] < q[0] && o[2] > q[0] - 0.8 * h)) x = q[0];
      }
    }
    return [a, x];
  });
}

/**
 * 시작·끝 글자 둘레에서 따로 찾은 단 사이. 두 곳에서 모두 찾으면 겹치는 띠, 한 곳에서만 찾으면 그 띠.
 * 멀리 떨어진 두 글자 사이를 한꺼번에 보면 쪽 위 제목·초록처럼 단을 가로지르는 줄이 많이 섞여 단 사이를 못 찾았다
 * (한국어 논문 검사: 왼쪽 단 아래에서 오른쪽 단 위까지 끌면 사이 줄이 다 빠짐)
 */
export function anchorGutters(segs, boxes) {
  // 참고문헌 번호(‘12.’)와 글 사이 빈칸은 단 사이가 아니다. 앞 단 사이에서 줄 높이 여섯 배도 떨어지지 않았으면 왼쪽 것만 쓴다(1.39: 번호를 앞으로
  // 내민 참고문헌이 있는 단은 번호 칸과 글 칸으로 나뉘어, 그 단의 다른 줄이 모두 가로지르는 줄로 보였다)
  const h = median(segs.map((s) => height(s.box)));
  const gs = guttersNear(segs, boxes).reduce((out, g) => (out.length && g[0] - out[out.length - 1][1] < 6 * h ? out : [...out, g]), []);
  return tighten(segs, gs);
}

function guttersNear(segs, boxes) {
  const whole = () => {
    const ys = segs.flatMap((s) => [s.box[1], s.box[3]]);
    return ys.length ? columnGutters(segs, Math.min(...ys), Math.max(...ys)) : [];
  };
  if (!boxes.length) return whole();
  const found = boxes.map((b) => columnGutters(segs, b[1], b[3])).filter((l) => l.length);
  // 옆 단이 먼저 끝난 자리(왼쪽 단 맨 아래)는 둘레에 옆 단 줄이 없어 단 사이를 못 찾는다. 그러면 쪽 전체에서 찾는다. 못 찾은 채로 쪽을 넘겨 끌면
  // 오른쪽 단이 통째로 빠졌다(1.39, 두 쪽을 한 면에 편 책)
  if (!found.length) return whole();
  if (found.length === 1) return found[0];
  const both = [];
  for (const [a, b] of found[0]) for (const [c, d] of found[1]) { const lo = Math.max(a, c), hi = Math.min(b, d); if (hi > lo) both.push([lo, hi]); }
  if (both.length) return both;
  return [...found[0], ...found[1]].sort((x, y) => x[0] - y[0]).reduce((out, g) => {
    const last = out[out.length - 1];
    if (last && g[0] <= last[1]) last[1] = Math.max(last[1], g[1]); else out.push([...g]);
    return out;
  }, []);
}

/** 단 밖으로 넘친 왼쪽 단 줄: 왼쪽 단에 길게 놓이고 옆 단 첫 글자 언저리(줄 높이 절반)에서 끝난다 */
const overflows = (box, a, b) => box[0] < a - 6 * height(box) && box[2] <= b + 0.5 * height(box);

/**
 * 단 사이를 가로지르는 줄 조각 가운데 왼쪽·오른쪽 단 줄이 묶인 것은 둘로 나눈다.
 * 나눈 뒤에도 가로지르는 조각만 ‘단을 가로지르는 줄’(제목·표·그림 설명)이다.
 * 전에는 단 사이 가운데 60%가 비어야 나눠, 낱말 하나가 단 끝을 5pt 넘기만 해도 가로지르는 제목으로 보고 그 아래 줄을 모두 뺐다(1.39)
 */
export function splitAtGutters(segs, gs) {
  if (!gs.length) return segs;
  const out = [];
  for (const sg of segs) {
    let pieces = [sg];
    for (const [a, b] of gs) {
      const mid = (a + b) / 2, w = b - a;
      pieces = pieces.flatMap((pc) => {
        if (!(pc.box[0] < mid && pc.box[2] > mid) || !pc.parts) return [pc];
        const L = [], R = [];
        let over = false;
        for (let i = 0; i < pc.parts.length; i++) {
          const q = pc.parts[i];
          if (q[2] <= mid) L.push(i);
          else if (q[0] >= mid) R.push(i);
          else if (overflows(q, a, b)) { L.push(i); over = true; }
          else return [pc];
        }
        if (L.length && R.length) {
          const r0 = Math.min(...R.map((k) => pc.parts[k][0])), l1 = Math.max(...L.map((k) => pc.parts[k][2]));
          // 넘친 줄 옆에는 오른쪽 단 줄이 단 왼쪽 끝에서 시작한다. 낱말마다 조각인 문서에서는 가로지르는 제목의 낱말 사이가 마침 단 사이에
          // 올 수 있으므로, 넘친 줄이 아니면 그 빈칸이 단 사이의 절반은 되어야 나눈다
          if (over ? Math.abs(r0 - b) > 0.5 * height(pc.box) : r0 - l1 < 0.5 * w) return [pc];
        }
        // 나눈 조각은 제 글자 수만 갖는다(아스트라 검수: 나눈 두 조각이 합친 글자 수를 그대로 물려받아 짧은 표 칸이 긴 줄처럼 보였다)
        const make = (is) => {
          const qs = is.map((i) => pc.parts[i]);
          const plen = is.map((i) => pc.plen?.[i] ?? 0);
          return { ...pc, parts: qs, plen, pord: is.map((i) => pc.pord?.[i] ?? 0), len: pc.plen ? plen.reduce((a, b) => a + b, 0) : pc.len,
            box: [Math.min(...qs.map((q) => q[0])), Math.min(...qs.map((q) => q[1])), Math.max(...qs.map((q) => q[2])), Math.max(...qs.map((q) => q[3]))] };
        };
        return [L, R].filter((is) => is.length).map(make);
      });
    }
    out.push(...pieces);
  }
  return out;
}

/**
 * 몇째 단인지(왼쪽 0부터). 단 사이를 가로지르면 -1.
 * 낱말을 나누지 못해 단 밖으로 넘친 줄은 옆 단 첫 글자 언저리(줄 높이 절반)에서 끝난다. 이런 줄은 제 단의 줄로 본다. 가로지르는 제목으로 보면
 * 단을 넘겨 고를 때 그 아래 줄이 모두 빠졌다(1.39, 영문 학회 논문). 가운데 놓인 짧은 제목은 왼쪽으로 길게 뻗지 않으므로 그대로 -1이다
 */
export function columnIndex(box, gs) {
  let c = 0;
  for (const [a, b] of gs) {
    const mid = (a + b) / 2;
    if (box[0] < mid && box[2] > mid) { if (overflows(box, a, b)) continue; return -1; }
    if (box[0] >= mid) c++;
  }
  return c;
}

/**
 * 상자가 든 줄 조각(단 사이에서 나눈 뒤)으로 몇째 단인지 정하는 함수. 단을 가로지르는 제목의 오른쪽 글자도 -1(가로지름)이 된다
 * (아스트라 검수: 가로지르는 제목의 오른쪽 글자부터 왼쪽 단으로 고르면 앞 여덟 줄이 빠짐)
 */
export function columnOf(segs, gs) {
  if (!gs.length) return () => 0;
  const split = splitAtGutters(segs, gs);
  return (b) => {
    const x = midX(b);
    const sg = split.find((s) => sameRow(s.box, b) && s.box[0] - 0.5 <= x && s.box[2] + 0.5 >= x);
    return columnIndex(sg ? sg.box : b, gs);
  };
}

/** 단을 가로지르는 줄들. 단 사이에만 든 좁은 글(가운데 쪽 번호, 책을 편 스캔본의 접힌 자리 얼룩)은 단을 가르지 않는다(1.39) */
function crossing(segs, gs) {
  if (!gs.length) return [];
  return splitAtGutters(segs, gs).filter((s) => columnIndex(s.box, gs) < 0 && !gs.some(([a, b]) => s.box[0] >= a && s.box[2] <= b)).map((s) => s.box);
}

/** 위·아래 첨자처럼 한쪽이 작고(0.8배 아래) 세로로 조금이라도(작은 쪽의 20% 넘게) 겹치면 같은 줄로 본다(아스트라 4차: E=mc²의 ²가 빠짐) */
function scriptOf(a, b) {
  const ha = height(a), hb = height(b), lo = Math.min(ha, hb), hi = Math.max(ha, hb);
  return lo < 0.8 * hi && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0.2 * lo;
}

/**
 * 읽는 순서로 r이 기준 글자 p보다 앞(-1)·같은 자리(0)·뒤(1)인지.
 * gs: 단 사이, wides: 단을 가로지르는 줄들(이 줄이 사이에 있으면 다른 단끼리도 위아래로 견준다)
 */
export function relation(r, p, gs, wides, colOf = (b) => columnIndex(b, gs)) {
  const rc = colOf(r), pc = colOf(p);
  if (rc >= 0 && pc >= 0 && rc !== pc) {
    const [upper, lower] = midY(r) > midY(p) ? [r, p] : [p, r];
    const tol = 0.2 * Math.min(height(r), height(p));
    const split = wides.some((w) => top(w) <= bottom(upper) + tol && bottom(w) >= top(lower) - tol);
    if (!split) return rc < pc ? -1 : 1;
  }
  if (sameRow(r, p) || scriptOf(r, p)) {
    // 겹치면 같은 자리(기준 글자가 든 조각). 마침표처럼 좁은 글자 하나짜리 조각도 버리지 않게 겹침으로만 본다
    if (Math.min(r[2], p[2]) - Math.max(r[0], p[0]) > 0) return 0;
    return midX(r) < midX(p) ? -1 : 1;
  }
  return midY(r) > midY(p) ? -1 : 1;
}

/**
 * 쪽 끝 줄 후보: 맨 위(아래)에서 본문과 줄 높이만큼 넘게 떨어진 짧은 줄 한두 개. { rows, gap, y0, y1 } 또는 null
 */
function edgeRows(segs, view, which) {
  const rows = [];
  for (const s of segs) {
    const r = rows.find((w) => w.row === s.row);
    if (r) { r.box = [Math.min(r.box[0], s.box[0]), Math.min(r.box[1], s.box[1]), Math.max(r.box[2], s.box[2]), Math.max(r.box[3], s.box[3])]; r.len += s.len; r.text += s.text ?? ""; r.ink += s.box[2] - s.box[0]; }
    else rows.push({ row: s.row, box: [...s.box], len: s.len, text: s.text ?? "", ink: s.box[2] - s.box[0] });
  }
  if (rows.length < 6 || !view) return [];
  rows.sort((a, b) => top(b.box) - top(a.box));
  const list = which === "head" ? rows : [...rows].reverse();
  const h = median(rows.map((r) => height(r.box)));
  const pageTop = Math.max(view[1], view[3]), pageBottom = Math.min(view[1], view[3]), ph = pageTop - pageBottom;
  const textWidth = Math.max(...rows.map((r) => r.box[2])) - Math.min(...rows.map((r) => r.box[0]));
  const found = [];
  for (let k = 1; k <= 2; k++) {
    const a = list[k - 1], b = list[k];
    const gap = Math.max(bottom(a.box) - top(b.box), bottom(b.box) - top(a.box));
    // 본문과 줄 간격 정도로만 떨어진 줄도 후보로 둔다(다른 쪽에 같은 글이 같은 자리에 있을 때만 꼬리말로 본다)
    if (gap < 0.4 * h) continue;
    const g = list.slice(0, k);
    // 짧은지는 글자가 실제로 있는 너비(조각 너비의 합)로 본다: 왼쪽 끝 과목명과 오른쪽 끝 이름처럼 양 끝으로 나뉜 머리말은
    // 줄 전체 너비가 본문만큼 넓어 머리말로 보지 못했다(한국어 논문·책 검사)
    // 양 끝 글을 합치면 80자가 넘는 머리말도 있다(왼쪽 논문 제목 48자, 오른쪽 학회 이름 47자). 이런 긴 줄은 앞뒤 쪽에 되풀이될 때만 머리말로 본다(1.39)
    const long = g.some((r) => r.len > 80);
    const short = g.every((r) => r.len <= 200 && r.ink <= 0.85 * textWidth);
    const y0 = Math.min(...g.map((r) => bottom(r.box))), y1 = Math.max(...g.map((r) => top(r.box)));
    const inEdge = which === "head" ? y0 >= pageTop - 0.15 * ph : y1 <= pageBottom + 0.15 * ph;
    if (!short || !inEdge) break;
    // 쪽 번호: 숫자만 있거나, 본문보다 크지 않은 글씨의 줄이 숫자로 시작·끝남("42 Max Horkheimer …", "… 학회지 13")
    const pure = (r) => /^[\s\-–—·.()\[\]0-9ivxlcdmIVXLCDM페이지쪽p]*$/.test(r.text) && /[0-9ivxIVX]/.test(r.text);
    // 글과 함께 쓴 쪽 번호("42 Max Horkheimer …", "… 학회지 13"). 연도(1900~2099)는 쪽 번호로 보지 않는다(아스트라 검수: ‘… began in 2024’)
    const lead = (t) => { const m = /^\s*([0-9]{1,4})(?![0-9.)])/.exec(t); return !!m && !/^(19|20)\d\d$/.test(m[1]); };
    const tail = (t) => { const m = /(?<![0-9.])([0-9]{1,4})\s*$/.exec(t); return !!m && !/^(19|20)\d\d$/.test(m[1]); };
    const mixed = (r) => height(r.box) <= 1.25 * h && (lead(r.text) || tail(r.text));
    const tiny = (r) => height(r.box) <= 0.92 * h;
    // 두 줄 띠는 두 줄 모두 쪽 번호·작은 글씨여야 한다: 쪽 번호 아래 본문 첫 줄이 쪽 번호에 딸려 빠졌다(아스트라 검수)
    const number = g.some((r) => pure(r) || mixed(r)) && g.every((r) => pure(r) || mixed(r) || tiny(r));
    // 숫자만 있는 쪽 번호 띠는 다른 줄도 모두 숫자이거나 작은 글씨일 때만(아스트라 4차: 쪽 번호 ‘42’ 밑 ‘1 Introduction’까지 지움)
    found.push({ rows: g, gap: gap / h, y0, y1, h, long, number, numberPure: g.some(pure) && g.every((r) => pure(r) || tiny(r)), pureRows: new Set(g.filter(pure)) });
  }
  return found;
}

/**
 * 쪽 위 머리말·아래 쪽 번호·꼬리말. 본문과 떨어진 짧은 줄이 다음 셋 가운데 하나면 머리말·꼬리말로 본다:
 * 본문과 줄 높이 1.8배 넘게 떨어짐 / 쪽 번호(숫자만) / 함께 펼친 다른 쪽에도 같은 높이에 그런 줄이 있음(쪽마다 되풀이되는 머리말)
 * 돌려주는 것: { header: 이 높이 위는 머리말(없으면 null), footer: 이 높이 아래는 쪽 번호·꼬리말(없으면 null) }
 */
/** 두 쪽의 머리말·꼬리말 줄이 같은 글인지: 숫자·띄어쓰기·문장 부호를 빼고 견준다(둘 다 쪽 번호뿐이면 같음) */
function sameFurniture(a, b) {
  const norm = (rows) => rows.map((r) => r.text).join("").normalize("NFKC").replace(/[\s\p{N}\p{P}\p{S}]/gu, "").toLowerCase();
  const x = norm(a), y = norm(b);
  if (!x && !y) return true;
  if (!x || !y) return false;
  if (x === y) return true;
  const pairs = (t) => { const m = new Map(); for (let i = 0; i + 1 < t.length; i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const px = pairs(x), py = pairs(y);
  let both = 0, nx = 0, ny = 0;
  for (const v of px.values()) nx += v;
  for (const v of py.values()) ny += v;
  for (const [k, v] of px) both += Math.min(v, py.get(k) || 0);
  return nx + ny > 0 && (2 * both) / (nx + ny) >= 0.7;
}

/**
 * 줄 앞·끝의 쪽 번호 후보(연도 아님)와 그것을 뺀 글(빈칸 없이). ‘21세기 … 비판 15’처럼 앞에도 숫자가 있으면 둘 다 후보다
 */
function edgeNumbers(text) {
  const out = [];
  for (const [tail, re] of [[false, /^\s*([0-9]{1,4})(?![0-9.)])/], [true, /(?<![0-9.])([0-9]{1,4})\s*$/]]) {
    const m = re.exec(text);
    if (!m || /^(19|20)\d\d$/.test(m[1])) continue;
    const at = m.index + m[0].indexOf(m[1]);
    out.push({ tail, n: Number(m[1]), rest: (text.slice(0, at) + text.slice(at + m[1].length)).replace(/\s/g, "") });
  }
  return out;
}

/** peers의 dist: 견주는 쪽이 이 쪽에서 몇 쪽 떨어졌는지(뒤가 +) */
export function marginBands(segs, view, peers = [], memo = null) {
  const res = { header: null, footer: null };
  for (const which of ["head", "foot"]) {
    // 쪽마다 끝 줄 후보는 한 번만 찾는다(memo: 쪽 번호·위아래로)
    const rowsOf = (p) => {
      if (!memo || p.page === undefined) return edgeRows(p.segs, p.view, which);
      const key = `${p.page}:${which}`;
      if (!memo.has(key)) memo.set(key, edgeRows(p.segs, p.view, which));
      return memo.get(key);
    };
    const peerRows = peers.map((p) => ({ list: rowsOf(p), dist: p.dist }));
    // 두 줄짜리 머리말이 먼저 맞으면 그것을 쓴다(더 넓게 뺀다)
    for (const c of edgeRows(segs, view, which).reverse()) {
      // 되풀이되는 머리말은 높이만이 아니라 글도 같아야 한다(쪽 번호만 다름). 높이만 보면 쪽마다 같은 자리에서 끝나는
      // 본문 마지막 줄(문단 끝이라 짧은 줄)을 꼬리말로 잘못 봐서, 쪽을 넘겨 칠할 때 그 줄이 빠졌다(한국어 논문 71편 검사)
      // 본문보다 큰 글씨(장 제목)는 다른 쪽에 같은 글이 되풀이될 때만 머리말로 본다(아스트라 검수: 다음 쪽 위 ‘제3장 연구 결과’가 지워짐).
      // 떨어져 있기만 한 줄은 본문보다 작은 글씨(각주)일 때만 뺀다. 본문과 같은 크기면 쪽 아래라도 본문이다(빈 줄로 띄운 참고문헌 마지막 항목이 빠짐, 71편 검사).
      // 본문과 줄 간격만큼만 떨어진 줄은 되풀이될 때만
      // 숫자만 있는 쪽 번호(‘- 3 -’)는 본문보다 조금 커도(1.4배까지) 큰 글씨로 보지 않는다(맥 검사: 13pt 쪽 번호가 11pt 본문보다 커서 칠해짐)
      const big = c.rows.some((r) => height(r.box) > (c.pureRows?.has(r) ? 1.4 : 1.15) * c.h);
      // 되풀이는 줄마다 따로 견준다(두 줄을 합쳐 견주면 같은 학술지 이름 아래 ‘Methods’·‘Results’도 70% 넘게 같아 둘 다 지워졌다).
      // 큰 글씨 줄은 숫자까지 같아야 한다(앞뒤 쪽의 ‘Experiment 4’ 때문에 이 쪽 제목 ‘Experiment 2’가 지워짐, 아스트라 검수)
      const flat = (r) => (r.text || "").replace(/\s/g, "");
      // 본문보다 글씨가 조금 큰 머리말(‘26 산업융합연구 제21권 제8호’)은 숫자까지 견주면 쪽 번호가 달라 되풀이를 놓쳤다(1.39). 앞뒤 쪽 번호가
      // 쪽 거리만큼 다르면 같은 글로 본다(맥판과 같은 규칙)
      const exact = (r, q, dist) => {
        if (flat(r) === flat(q)) return true;
        const near = edgeNumbers(q.text || "");
        return dist !== undefined && edgeNumbers(r.text || "").some((a) => near.some((b) => a.tail === b.tail && b.n - a.n === dist && a.rest === b.rest));
      };
      const rowsMatch = (a, b, dist) => a.length === b.length && a.every((r) => b.some((q) => sameFurniture([r], [q]) && (!big || exact(r, q, dist))));
      const repeated = peerRows.some(({ list, dist }) => list.some((o) => Math.abs(o.y0 - c.y0) < 0.6 * c.h && Math.abs(o.y1 - c.y1) < 0.6 * c.h && rowsMatch(c.rows, o.rows, dist)));
      const small = c.rows.every((r) => height(r.box) <= 0.92 * c.h);
      const apart = c.gap >= 1.0;
      // 표·그림 제목(‘[표 1] …’, ‘그림 2.’, ‘Table 3’)은 쪽 맨 위에 작은 글씨로 떨어져 있어도 본문이다(다음 쪽 위 표 제목이 빠짐, 71편 검사)
      const caption = c.rows.some((r) => /^[\s\[<〈(（]*(표|그림|도표|사진|Table|Figure|Fig\.?)\s*[\dⅠ-Ⅻ]/i.test((r.text || "").replace(/\u0000/g, "")));
      // 표 제목은 되풀이되어도 지우지 않는다(‘Table 1. Results’·‘Table 2. Results’는 숫자를 빼면 같은 글이라 되풀이로 보였다, 아스트라 검수)
      if (caption) continue;
      // 글과 함께 쓴 쪽 번호(‘42 Max Horkheimer …’)는 앞뒤 쪽에 되풀이될 때만 머리말로 본다. 떨어져 있기만 하면 ‘1 Introduction’ 같은 번호 붙은 제목일 수 있다(아스트라 검수)
      const numberOk = c.number && c.numberPure;
      if (!(repeated || (!c.long && apart && !big && (numberOk || (c.gap >= 1.8 && small))))) continue;
      if (which === "head") res.header = c.y0 - 0.1 * c.h;
      else res.footer = c.y1 + 0.1 * c.h;
      break;
    }
  }
  return res;
}

/**
 * 쪽마다 버릴 조각인지 묻는 함수를 만든다.
 * pages: 고른 범위가 걸친 쪽 번호들(오름차순), A·B: { page, box } 시작·끝 글자(읽는 순서로 A가 앞),
 * itemsOf(page): 그 쪽 글자 조각 [{ box, len }], viewOf(page): 쪽 테두리(PDF 좌표)
 * 돌려주는 것: Map(page → (box) => 버리면 true)
 */
export function orderDrops(pages, A, B, itemsOf, viewOf, near = null) {
  const drops = new Map();
  if (!A || !B) return drops;
  const multi = A.page !== B.page;
  const segsOf = new Map(pages.map((page) => [page, segments(itemsOf(page))]));
  // 머리말이 되풀이되는지는 고른 범위 밖 앞뒤 두 쪽과도 견준다(near: { count, itemsOf }). 범위 안 두 쪽만 보면 짝수·홀수 쪽 머리말이
  // 다르거나(왼쪽 쪽은 학술지 이름, 오른쪽 쪽은 글 제목) 첫 쪽에 머리말이 없을 때 되풀이로 못 봤다(맥 검사: 쪽 넘김 41건)
  const edgeMemo = new Map();
  const peerSegs = (q) => {
    if (!segsOf.has(q)) segsOf.set(q, near && q >= 0 && q < near.count ? segments(near.itemsOf(q) ?? []) : []);
    return segsOf.get(q);
  };
  for (const page of pages) {
    const segs = segsOf.get(page);
    if (!segs.length) continue;
    const anchors = [A, B].filter((x) => x.page === page).map((x) => x.box);
    const gs = anchorGutters(segs, anchors);
    const wides = crossing(segs, gs);
    const colOf = columnOf(segs, gs);
    // 견줄 쪽은 앞뒤 세 쪽까지만(아스트라 4차: 500쪽을 고르면 쪽마다 나머지 모든 쪽을 견줘 1.5초 넘게 멈춤)
    // 같은 쪽에서 왼쪽 단부터 오른쪽 단까지 고르면 왼쪽 단 아래 꼬리말과 오른쪽 단 위 머리말을 지나간다. 쪽을 넘길 때처럼 뺀다(1.39)
    const colA = page === A.page ? colOf(A.box) : -1, colB = page === B.page ? colOf(B.box) : -1;
    const turn = !multi && gs.length > 0 && colA >= 0 && colA < colB;
    // 쪽을 넘긴 고르기도 앞쪽에서는 다음 단의 위를, 뒤쪽에서는 앞 단의 아래를 지나간다
    const overTop = turn || (multi && colA >= 0 && colA < gs.length), overBottom = turn || (multi && colB > 0);
    const peerPages = multi || turn ? [page - 3, page - 2, page - 1, page + 1, page + 2, page + 3].filter((q) => q >= 0 && (pages.includes(q) || (near && q < near.count))) : [];
    const peers = peerPages.map((q) => ({ page: q, dist: q - page, segs: peerSegs(q), view: viewOf(q) ?? viewOf(page) })).filter((x) => x.segs.length);
    const band = multi || turn ? marginBands(segs, viewOf(page), peers, edgeMemo) : { header: null, footer: null };
    // 시작·끝 글자가 머리말·꼬리말 안이면 그 띠는 지우지 않는다
    const inHeader = (b) => band.header !== null && bottom(b) >= band.header;
    const inFooter = (b) => band.footer !== null && top(b) <= band.footer;
    const dropHeader = band.header !== null && (page > A.page || (overTop && !inHeader(A.box))) && !(B.page === page && inHeader(B.box));
    const dropFooter = band.footer !== null && (page < B.page || (overBottom && !inFooter(B.box))) && !(A.page === page && inFooter(A.box));
    const tests = [];
    // 여백에 세로로 쓴 글(쪽마다 찍힌 학술지 이름·논문 제목·주소)은 그 글 안에서 고른 것이 아니면 칠하지 않는다
    const hs = itemsOf(page).map((it) => height(it.box)).filter((h) => h > 0).sort((a, b) => a - b);
    const medH = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
    const vertical = (r) => medH > 0 && height(r) > 4 * medH && height(r) > 3 * (r[2] - r[0]);
    const touches = (r) => anchors.some((a) => Math.min(a[2], r[2]) - Math.max(a[0], r[0]) > 0 && Math.min(a[3], r[3]) - Math.max(a[1], r[1]) > 0);
    // 칠할 사각형은 글자마다 작게 나뉘어 오기도 하므로 그 사각형이 든 세로 글 조각으로 본다
    const vItems = itemsOf(page).map((it) => it.box).filter((v) => vertical(v) && !touches(v));
    const inside = (r, v) => { // 조각 가운데가 세로 글 상자 안(가로로는 상자 너비 절반까지 여유)이면. 돌린 글자 상자는 세로 글 상자보다 넓게 잡히곤 했다(윈도우: 주소 글)
      const vw = v[2] - v[0], cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, pad = Math.max(2, 0.5 * vw);
      return cx >= v[0] - pad && cx <= v[2] + pad && cy >= v[1] - 1 && cy <= v[3] + 1 && r[2] - r[0] <= 2.5 * vw + 4;
    };
    if (vItems.length) tests.push((r) => vItems.some((v) => inside(r, v)));
    if (page === A.page) tests.push((r) => relation(r, A.box, gs, wides, colOf) < 0);
    if (page === B.page) tests.push((r) => relation(r, B.box, gs, wides, colOf) > 0);
    if (dropHeader) tests.push((r) => midY(r) > band.header);
    if (dropFooter) tests.push((r) => midY(r) < band.footer);
    if (tests.length) drops.set(page, (r) => tests.some((t) => t(r)));
  }
  return drops;
}

/**
 * 단이 거꾸로 적힌 쪽(1.39). 편집 프로그램에서 단마다 글 상자를 따로 놓은 논문은 오른쪽 단이 왼쪽 단보다 먼저 적혀 있기도 하다. 그러면 브라우저가
 * 잡은 범위(적힌 차례)에 두 단 사이 줄이 들지 않아, 참고문헌을 왼쪽 단부터 오른쪽 단까지 끌어도 양 끝만 칠해졌다.
 * items: 그 쪽 조각(적힌 차례), a·b: 읽는 순서로 앞·뒤인 두 자리 { i: 조각 번호, box }(그 쪽에 없으면 null), dropOf: 그 쪽의 버릴 조각 함수를 주는 함수
 * 돌려주는 것: 넣을 조각 묶음 [[처음 번호, 끝 번호], …]을 읽는 순서로. 적힌 차례대로인 쪽이면 null.
 * 같은 쪽(a·b 모두 있음)이면 두 자리 사이 전부를, 쪽을 넘긴 고르기(하나만 있음)면 적힌 차례 범위에 통째로 빠진 단만 돌려준다
 */
export function reversedRuns(items, a, b, dropOf = () => null) {
  if (a && b && a.i <= b.i) return null;
  const segs = segments(items);
  const gs = anchorGutters(segs, [a, b].filter(Boolean).map((x) => x.box));
  const colOf = columnOf(segs, gs);
  let picks;
  if (a && b) {
    // 가로지르는 줄 때문에 오른쪽 단 위가 왼쪽 단 아래보다 앞이 된 것은 단이 거꾸로 적힌 것이 아니다
    const ca = colOf(a.box), cb = colOf(b.box);
    if (ca >= 0 && cb >= 0 && ca > cb) return null;
    const drop = dropOf() ?? (() => false);
    picks = items.map((_, k) => k).filter((k) => k === a.i || k === b.i || !drop(items[k].box));
  } else {
    const at = a ?? b, c = colOf(at.box);
    if (!gs.length || c < 0) return null;
    // 본문 단인지: 줄 너비가 고른 단의 줄 너비만큼 되는지로 본다(한 단을 통째로 차지한 표·그림 글은 넣지 않는다)
    const widthOf = (d) => median(segs.filter((s) => colOf(s.box) === d).map((s) => s.box[2] - s.box[0]));
    const cols = new Map();
    items.forEach((it, k) => {
      const d = colOf(it.box);
      if (d < 0 || (a ? d <= c : d >= c)) return;
      const e = cols.get(d) ?? { all: 0, out: 0, ks: [] };
      e.all += it.len;
      if (a ? k < at.i : k > at.i) { e.out += it.len; e.ks.push(k); }
      cols.set(d, e);
    });
    const missing = [...cols].filter(([d, e]) => e.all >= 200 && e.out >= 0.8 * e.all && widthOf(d) >= 0.6 * widthOf(c));
    if (!missing.length) return null;
    const drop = dropOf() ?? (() => false);
    picks = missing.flatMap(([, e]) => e.ks).filter((k) => !drop(items[k].box)).sort((x, y) => x - y);
  }
  if (!picks.length) return null;
  const wides = crossing(segs, gs);
  const rel = (x, y) => relation(items[x].box, items[y].box, gs, wides, colOf);
  // 적힌 차례로 이어진 조각끼리 묶되, 단이 바뀌거나 위로 되돌아가면 끊는다. 시작 자리 조각은 묶음의 처음, 끝 자리 조각은 묶음의 끝이 되게 한다
  const runs = [];
  for (const k of picks) {
    const last = runs[runs.length - 1], prev = last?.[1];
    if (last && prev === k - 1 && k !== a?.i && prev !== b?.i && colOf(items[k].box) === colOf(items[prev].box) && rel(k, prev) >= 0) last[1] = k;
    else runs.push([k, k]);
  }
  return runs.sort((x, y) => {
    if (x[0] === a?.i || y[1] === b?.i) return -1;
    if (y[0] === a?.i || x[1] === b?.i) return 1;
    return rel(x[0], y[0]) || x[0] - y[0];
  });
}

/** 읽는 순서로 a 글자가 b 글자보다 뒤에 있는지(같은 쪽일 때 시작·끝이 뒤바뀌었는지 볼 때) */
export function isAfter(a, b, items) {
  if (a.page !== b.page) return a.page > b.page;
  const segs = segments(items);
  const gs = anchorGutters(segs, [a.box, b.box]);
  const wides = crossing(segs, gs);
  return relation(a.box, b.box, gs, wides, columnOf(segs, gs)) > 0;
}
