// 도식(1.12): AI 답 끝의 ```도식 블록(한 줄에 `A -> B: 관계`)을 상자와 화살표로 그린다.
// 차례(층)는 들어오는 화살표 없는 상자부터 가장 긴 길로 정한다. 맥판 Diagram.swift와 같은 규칙.

const NS = "http://www.w3.org/2000/svg";
const ARROW = /\s*(?:->|→|=>|⟶)\s*/;

/** 도식 블록 글 → { nodes: [이름], edges: [{ from, to, label }] }. 알아볼 줄이 없으면 null */
export function parseDiagram(text) {
  const nodes = [];
  const edges = [];
  const add = (name) => {
    const n = name.replace(/^[\s\-*•"“”'`[\]]+|[\s"“”'`[\]]+$/g, "").slice(0, 40);
    if (n && !nodes.includes(n)) nodes.push(n);
    return n;
  };
  for (const raw of String(text || "").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("```")) continue;
    // ‘A -> B -> C: 관계’처럼 이어 적어도 된다. 관계 말은 마지막 화살표에 붙인다
    const [chain, ...rest] = line.split(/\s*[:：]\s*/);
    const label = rest.join(": ").trim().slice(0, 24);
    const parts = chain.split(ARROW).map(add).filter(Boolean);
    if (parts.length === 1 && !ARROW.test(chain)) continue;
    for (let k = 0; k + 1 < parts.length; k++) {
      if (parts[k] !== parts[k + 1]) edges.push({ from: parts[k], to: parts[k + 1], label: k + 2 === parts.length ? label : "" });
    }
  }
  if (!edges.length) return null;
  // 상자가 너무 많으면 앞의 12개만 그린다
  const kept = nodes.slice(0, 12);
  return { nodes: kept, edges: edges.filter((e) => kept.includes(e.from) && kept.includes(e.to)) };
}

/** 글을 ```도식 블록과 나머지로 나눈다: [{ text } | { diagram, source }] */
export function splitDiagrams(text) {
  const out = [];
  const re = /```\s*(?:도식|diagram)[^\n]*\n([\s\S]*?)(?:```|$)/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ diagram: parseDiagram(m[1]), source: m[1] });
    at = re.lastIndex;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** 층 나누기: 화살표를 따라 가장 긴 길로 층을 정한다. 되돌아가는 화살표(고리)는 층을 정할 때 뺀다 */
export function layoutDiagram(d, width = 300) {
  const index = new Map(d.nodes.map((n, i) => [n, i]));
  const out = d.nodes.map(() => []);
  for (const e of d.edges) out[index.get(e.from)].push(index.get(e.to));
  // 깊이 우선으로 돌며 되돌아가는 화살표를 찾는다
  const state = d.nodes.map(() => 0);
  const back = new Set();
  const visit = (i) => {
    state[i] = 1;
    for (const j of out[i]) {
      if (state[j] === 1) back.add(`${i}>${j}`);
      else if (!state[j]) visit(j);
    }
    state[i] = 2;
  };
  // 적힌 차례대로 돈다: 고리가 있으면 먼저 적힌 상자가 위로 간다(AI는 글의 흐름대로 적는다)
  d.nodes.forEach((_, i) => { if (!state[i]) visit(i); });
  const level = d.nodes.map(() => 0);
  for (let round = 0; round < d.nodes.length; round++) {
    let moved = false;
    out.forEach((list, i) => list.forEach((j) => {
      if (!back.has(`${i}>${j}`) && level[j] < level[i] + 1) { level[j] = level[i] + 1; moved = true; }
    }));
    if (!moved) break;
  }
  const rows = [];
  level.forEach((l, i) => (rows[l] ??= []).push(i));
  const rowsClean = rows.filter(Boolean);
  // 1.16: 같은 층 상자는 이어진 위층 상자들의 평균 자리 순으로 놓는다(선이 서로 엇갈리거나 상자를 가로지르는 일을 줄인다)
  const inn = d.nodes.map(() => []);
  d.edges.forEach((e) => { const a = index.get(e.from), b = index.get(e.to); inn[b].push(a); out[a].includes(b) || out[a].push(b); });
  for (let sweep = 0; sweep < 2; sweep++) {
    for (let r = 1; r < rowsClean.length; r++) {
      const pos = new Map(rowsClean[r - 1].map((i, k) => [i, k]));
      const key = (i) => { const ps = inn[i].filter((p) => pos.has(p)).map((p) => pos.get(p)); return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : Infinity; };
      rowsClean[r] = rowsClean[r].map((i, k) => ({ i, k, v: key(i) })).sort((a, b) => (a.v === b.v ? a.k - b.k : a.v - b.v)).map((o) => o.i);
    }
  }
  // 층을 건너뛰는 화살표·되돌아가는 화살표는 양옆 길로 돌리므로 그 길만큼 가장자리를 비운다
  const lane = d.edges.some((e) => level[index.get(e.to)] - level[index.get(e.from)] !== 1) ? 18 : 0;
  // 상자 크기: 한 줄에 놓인 상자 수로 너비를 나누고, 글은 너비에 맞춰 줄을 바꾼다(최대 3줄)
  const font = 12, lineH = 15, padX = 8, padY = 7, gapX = 12, gapY = d.edges.some((e) => e.label) ? 42 : 32;
  const charW = (c) => (/[ᄀ-ᇿ㄰-㆏가-힣　-鿿]/.test(c) ? font : font * 0.58);
  const wrap = (text, max) => {
    const lines = [];
    let cur = "", w = 0;
    for (const word of text.split(/(\s+)/)) {
      const ww = [...word].reduce((s, c) => s + charW(c), 0);
      if (w + ww > max && cur.trim()) { lines.push(cur.trim()); cur = ""; w = 0; }
      if (ww > max) {
        for (const c of word) { if (w + charW(c) > max && cur) { lines.push(cur); cur = ""; w = 0; } cur += c; w += charW(c); }
      } else { cur += word; w += ww; }
    }
    if (cur.trim()) lines.push(cur.trim());
    return lines.length > 3 ? [...lines.slice(0, 2), `${lines[2].slice(0, -1)}…`] : lines;
  };
  const boxes = [];
  // 되돌아가는 화살표는 맨 위 상자 위로 들어오므로 그 자리를 비워 둔다
  let y = back.size ? 18 : 4;
  for (const row of rowsClean) {
    const slot = (width - lane * 2 - gapX * (row.length - 1)) / row.length;
    const items = row.map((i) => {
      const natural = [...d.nodes[i]].reduce((s, c) => s + charW(c), 0) + padX * 2;
      const w = Math.max(56, Math.min(slot, natural, 168));
      const lines = wrap(d.nodes[i], w - padX * 2);
      return { i, w, lines, h: lines.length * lineH + padY * 2 };
    });
    const h = Math.max(...items.map((b) => b.h));
    const used = items.reduce((s, b) => s + b.w, 0) + gapX * (items.length - 1);
    let x = (width - used) / 2;
    for (const b of items) { boxes[b.i] = { x, y: y + (h - b.h) / 2, w: b.w, h: b.h, lines: b.lines, level: level[b.i] }; x += b.w + gapX; }
    y += h + gapY;
  }
  const edges = d.edges.map((e) => ({ ...e, a: boxes[index.get(e.from)], b: boxes[index.get(e.to)] }));
  return { width, height: y - gapY + 6, boxes, edges, font, lineH, padY, lane };
}

/** 도식 → SVG 노드. 색은 CSS 변수(--dg-*)를 따른다 */
export function renderDiagram(d, width = 300) {
  const L = layoutDiagram(d, width);
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${L.width} ${L.height}`);
  svg.setAttribute("class", "diagram");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", d.edges.map((e) => `${e.from}에서 ${e.to}${e.label ? `(${e.label})` : ""}`).join(", "));
  const mk = (tag, attrs, parent = svg) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    parent.append(n);
    return n;
  };
  const defs = mk("defs", {});
  const marker = mk("marker", { id: "dg-arrow", viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "7", markerHeight: "7", orient: "auto-start-reverse" }, defs);
  mk("path", { d: "M0,1 L10,5 L0,9 z", class: "dg-head" }, marker);
  const labels = [];
  const boxes = L.boxes.filter(Boolean);
  const between = (lo, hi) => boxes.filter((o) => o.y > lo && o.y + o.h < hi);
  // 되돌아가는 화살표는 늘 오른쪽 길을 쓰므로, 층을 건너뛰는 화살표는 덜 붐비는 쪽 길로 보낸다
  const backCount = L.edges.filter((e) => e.b.y + e.b.h <= e.a.y).length;
  const sideUse = { left: 0, right: 0 };
  let backUsed = 0;
  for (const e of L.edges) {
    const { a, b } = e;
    let path, mid;
    const nextRow = b.y > a.y + a.h && !between(a.y + a.h, b.y).length;
    if (nextRow) {
      // 바로 아래 층으로: 아래 가운데 → 위 가운데, 부드럽게 휜다
      const x1 = a.x + a.w / 2, y1 = a.y + a.h, x2 = b.x + b.w / 2, y2 = b.y;
      const cy = (y1 + y2) / 2;
      path = `M${x1},${y1} C${x1},${cy} ${x2},${cy} ${x2},${y2 - 1}`;
      mid = [(x1 + x2) / 2, cy];
    } else if (b.y > a.y + a.h) {
      // 층을 건너뛰어 아래로(1.16): 사이 상자를 가로지르지 않게 가까운 쪽 옆길로 내려가 받는 상자 옆구리로 들어간다
      const mids = between(a.y + a.h, b.y);
      const nearLeft = (a.x + a.w / 2 + b.x + b.w / 2) / 2 < L.width / 2;
      const rightLoad = sideUse.right + backCount;
      const leftSide = sideUse.left < rightLoad ? true : sideUse.left > rightLoad ? false : nearLeft;
      const off = 6 + 6 * (leftSide ? sideUse.left++ : sideUse.right++);
      const edgeX = leftSide ? Math.max(3, Math.min(a.x, b.x, ...mids.map((o) => o.x)) - off) : Math.min(L.width - 3, Math.max(a.x + a.w, b.x + b.w, ...mids.map((o) => o.x + o.w)) + off);
      const x1 = leftSide ? a.x : a.x + a.w, y1 = a.y + a.h / 2;
      const x2 = leftSide ? b.x : b.x + b.w, y2 = b.y + b.h / 2, r = 7, dir = leftSide ? -1 : 1;
      path = `M${x1},${y1} L${edgeX - dir * r},${y1} Q${edgeX},${y1} ${edgeX},${y1 + r} L${edgeX},${y2 - r} Q${edgeX},${y2} ${edgeX - dir * r},${y2} L${x2 + dir * 1},${y2}`;
      mid = [edgeX, (y1 + y2) / 2, leftSide ? "left" : "right"];
    } else if (Math.abs(b.y - a.y) < 1) {
      const right = b.x > a.x;
      const lo = Math.min(a.x + a.w, b.x + b.w), hi = Math.max(a.x, b.x);
      const blocked = boxes.some((o) => o !== a && o !== b && Math.abs(o.y - a.y) < 1 && o.x >= lo - 1 && o.x + o.w <= hi + 1);
      if (!blocked) {
        // 같은 층 이웃: 옆으로 곧게
        const x1 = right ? a.x + a.w : a.x, x2 = right ? b.x : b.x + b.w, yy = a.y + a.h / 2;
        path = `M${x1},${yy} L${x2 + (right ? -1 : 1)},${yy}`;
        mid = [(x1 + x2) / 2, yy - 10];
      } else {
        // 같은 층인데 사이에 상자가 있으면(1.16) 상자 위로 둥글게 넘어간다
        const x1 = a.x + a.w / 2, x2 = b.x + b.w / 2, y1 = a.y, top = Math.max(2, a.y - 16);
        path = `M${x1},${y1} C${x1},${top} ${x2},${top} ${x2},${b.y - 1}`;
        mid = [(x1 + x2) / 2, top + 2];
      }
    } else {
      // 위로 되돌아가는 화살표: 사이에 있는 상자들 오른쪽 바깥으로 올라가, 받는 상자 위에서 내려 꽂는다(옆 상자를 지나지 않게)
      const right = Math.max(...boxes.filter((o) => o.y < a.y + a.h && o.y + o.h > b.y).map((o) => o.x + o.w));
      const out = Math.min(L.width - 2, right + 6 + 6 * (sideUse.right + backUsed++));
      const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x + b.w / 2, top = b.y - 12, r = 8;
      path = `M${x1},${y1} L${out - r},${y1} Q${out},${y1} ${out},${y1 - r} L${out},${top + r} Q${out},${top} ${out - r},${top} L${x2 + r},${top} Q${x2},${top} ${x2},${top + r} L${x2},${b.y - 1}`;
      mid = [out, (y1 + top) / 2, "right"];
    }
    mk("path", { d: path, class: "dg-edge", "marker-end": "url(#dg-arrow)" });
    if (e.label) labels.push({ text: e.label, x: mid[0], y: mid[1], side: mid[2] });
  }
  L.boxes.forEach((b) => {
    if (!b) return;
    mk("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: "8", class: `dg-box dg-l${Math.min(b.level, 3)}` });
    const t = mk("text", { x: b.x + b.w / 2, y: b.y + L.padY + L.lineH * 0.78, class: "dg-text", "text-anchor": "middle" });
    b.lines.forEach((line, k) => { const s = mk("tspan", { x: b.x + b.w / 2, dy: k ? L.lineH : 0 }, t); s.textContent = line; });
  });
  // 관계 말은 맨 위에, 배경을 깔아 선과 겹쳐도 읽히게. 1.16: 상자·다른 말과 겹치면 위아래·옆으로 비켜 놓는다
  const taken = boxes.map((o) => ({ x1: o.x - 2, y1: o.y - 2, x2: o.x + o.w + 2, y2: o.y + o.h + 2 }));
  const hits = (r) => taken.some((t) => r.x1 < t.x2 && r.x2 > t.x1 && r.y1 < t.y2 && r.y2 > t.y1);
  for (const l of labels) {
    const w = Math.min(L.width - 4, [...l.text].reduce((s, c) => s + (/[가-힣]/.test(c) ? 10.5 : 6), 0) + 10);
    // 옆길 화살표의 말은 길 바깥쪽이 아니라 안쪽으로 붙인다
    const baseX = l.side === "left" ? l.x + w / 2 + 3 : l.side === "right" ? l.x - w / 2 - 3 : l.x;
    let best = null;
    for (const [dx, dy] of [[0, 0], [0, -12], [0, 12], [w / 2 + 6, 0], [-w / 2 - 6, 0], [0, -22], [0, 22], [w / 2 + 6, -12], [-w / 2 - 6, 12]]) {
      const x = Math.min(L.width - w / 2 - 2, Math.max(w / 2 + 2, baseX + dx)), y = Math.min(L.height - 9, Math.max(9, l.y + dy));
      const r = { x1: x - w / 2, y1: y - 8, x2: x + w / 2, y2: y + 8 };
      if (!hits(r)) { best = { x, y, r }; break; }
      best ??= { x, y, r };
    }
    taken.push(best.r);
    mk("rect", { x: best.x - w / 2, y: best.y - 8, width: w, height: 16, rx: "8", class: "dg-label-bg" });
    const t = mk("text", { x: best.x, y: best.y + 3.5, class: "dg-label", "text-anchor": "middle" });
    t.textContent = l.text;
  }
  return svg;
}
