// 문서로 만들기(1.38.15, 사용자 “제미나이 구글 노트북에서 되는 기능도 여기서… 팟캐스트, 마인드 맵”).
// AI 답 속 ```마인드맵·```연표·```인포그래픽·```퀴즈·```카드·```대본 블록을 그림·소리·움직이는 화면으로 그린다. 글자는 모두 텍스트 노드로만 넣는다.
// 1.38.16: 마인드맵·연표·인포그래픽은 그림(SVG)으로 그리고 PNG로 저장, 팟캐스트는 저절로 소리 파일까지, 카드는 CSV로 저장
// 맥판 StudioViews.swift와 같은 형식을 읽는다.
import { el } from "./util.js";

/**
 * 도구 목록. needs: voice = 무료 AI 목소리를 받아야 음성까지 만든다, long = 문서가 길면 큰 AI(Gemini·ChatGPT·Claude)가 낫다
 * label은 단추, ask는 대화에 남는 짧은 질문, note는 단추 아래 안내
 */
export const STUDIO_TOOLS = [
  { id: "podcast", label: "팟캐스트", ask: "팟캐스트 만들기", needs: ["voice", "long"], out: "소리 파일(WAV)", note: "두 사람이 이 문서를 이야기하는 소리 파일을 만듭니다. 무료 AI 목소리(약 410MB)를 처음 한 번 받아야 합니다." },
  { id: "mindmap", label: "마인드맵", ask: "마인드맵 만들기", needs: ["long"], out: "그림(PNG)", note: "가지를 펴고 접는 지도 그림입니다. 항목을 누르면 이어 묻고, 그림 파일로 저장합니다." },
  { id: "infographic", label: "인포그래픽", ask: "인포그래픽 만들기", needs: ["long"], out: "그림(PNG)", note: "핵심을 한 장 그림으로 정리해 그림 파일로 저장합니다." },
  { id: "timeline", label: "연표", ask: "연표 만들기", needs: ["long"], out: "그림(PNG)", note: "사건과 논의의 흐름을 연표 그림으로 그리고 그림 파일로 저장합니다." },
  { id: "quiz", label: "퀴즈", ask: "퀴즈 만들기", needs: ["long"], note: "보기를 누르면 맞았는지와 풀이가 나옵니다." },
  { id: "cards", label: "외우기 카드", ask: "외우기 카드 만들기", needs: ["long"], out: "카드 파일(CSV)", note: "카드를 뒤집으며 외우고, 카드 파일로 저장해 다른 암기 앱에서 씁니다." },
  { id: "guide", label: "학습 가이드", ask: "학습 가이드 만들기", needs: ["long"], note: "개념 정리와 스스로 확인할 질문을 만듭니다." },
  { id: "briefing", label: "브리핑", ask: "브리핑 문서 만들기", needs: ["long"], note: "처음 보는 사람에게 건넬 핵심 요약입니다." },
  { id: "faq", label: "자주 묻는 질문", ask: "자주 묻는 질문 만들기", needs: ["long"], note: "읽은 사람이 물을 만한 질문과 답입니다." },
];

const FENCE = /```\s*(마인드맵|퀴즈|카드|대본|연표|인포그래픽)[^\n]*\n([\s\S]*?)(?:```|$)/g;
const KIND = { 마인드맵: "mindmap", 퀴즈: "quiz", 카드: "cards", 대본: "script", 연표: "timeline", 인포그래픽: "infographic" };
const TOOL_KIND = { podcast: "script", mindmap: "mindmap", quiz: "quiz", cards: "cards", timeline: "timeline", infographic: "infographic" };

/**
 * 답을 [{ text } | { studio: "mindmap"|"quiz"|"cards"|"script"|"timeline"|"infographic", source }]로 나눈다.
 * tool: 문서로 만들기 단추로 시킨 일. AI가 ``` 울타리를 빼먹고 답했으면 그 꼴의 줄 묶음을 찾아 같은 화면으로 그린다(1.38.16)
 */
export function splitStudio(text, tool = null) {
  const out = [];
  let at = 0;
  const s = String(text || "");
  for (const m of s.matchAll(FENCE)) {
    if (m.index > at) out.push({ text: s.slice(at, m.index) });
    out.push({ studio: KIND[m[1]], source: m[2] });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  const want = TOOL_KIND[tool];
  if (!want || out.some((p) => p.studio)) return out;
  const found = findLooseBlock(s, want);
  return found ? [found.before && { text: found.before }, { studio: want, source: found.block }, found.after && { text: found.after }].filter(Boolean) : out;
}

/** 울타리 없이 온 답에서 그 꼴의 줄이 이어진 가장 긴 묶음(빈 줄은 사이에 끼어도 됨)을 찾는다 */
const LOOSE = {
  mindmap: (l) => /^\s*(?:[-*•+]|\d+[.)])\s+\S/.test(l),
  script: (l) => /^\s*\**\s*(?:A|B|진행자\s*[12AB]?)\s*\**\s*[:：]\s*\S/.test(l),
  quiz: (l) => /^\s*(?:(?:Q|문제)\s*\d*\s*[:.：)]|[A-D]\s*[).:：]|정답\s*[:：]|(?:풀이|해설)\s*[:：])/i.test(l),
  cards: (l) => /^\s*(?:앞|뒤)\s*[:：]/.test(l),
  timeline: (l) => /\|/.test(l),
  infographic: (l) => /^\s*(?:[-*•+]\s+)?(?:제목|요약|숫자|핵심|맺음)\s*[:：]/.test(l),
};
const LOOSE_MIN = { mindmap: 5, script: 4, quiz: 6, cards: 4, timeline: 3, infographic: 3 };
const LOOSE_OK = { mindmap: (b) => (parseMindMap(b)?.kids.length ?? 0) >= 2, script: (b) => parseScript(b).length >= 4, quiz: (b) => parseQuiz(b).length >= 1, cards: (b) => parseCards(b).length >= 2, timeline: (b) => parseTimeline(b).length >= 2, infographic: (b) => !!parseInfographic(b) };
function findLooseBlock(s, kind) {
  const lines = s.split("\n");
  let best = null;
  for (let i = 0; i < lines.length; i++) {
    if (!LOOSE[kind](lines[i])) continue;
    let j = i, hits = 0, last = i;
    while (j < lines.length && (LOOSE[kind](lines[j]) || (!lines[j].trim() && j + 1 < lines.length && (LOOSE[kind](lines[j + 1]) || kind === "quiz" || kind === "cards")) || ((kind === "quiz" || kind === "cards") && lines[j].trim() && !/^#{1,6}\s/.test(lines[j]) && j > i && LOOSE[kind](lines[j - 1])))) {
      if (LOOSE[kind](lines[j])) { hits++; last = j; }
      j++;
    }
    if (hits >= LOOSE_MIN[kind] && (!best || hits > best.hits)) best = { i, last, hits };
    i = Math.max(i, last);
  }
  if (!best) return null;
  const block = lines.slice(best.i, best.last + 1).join("\n");
  if (!LOOSE_OK[kind](block)) return null;
  return { before: lines.slice(0, best.i).join("\n").trim() ? lines.slice(0, best.i).join("\n") : "", block, after: lines.slice(best.last + 1).join("\n").trim() ? lines.slice(best.last + 1).join("\n") : "" };
}

const ask = (question) => window.dispatchEvent(new CustomEvent("folane:studio-ask", { detail: { question } }));
const clean = (s) => String(s || "").replace(/\*\*/g, "").replace(/^[\s>*_-]+|[\s*_]+$/g, "").trim();

// ---------- 그림 공통(1.38.16, 사용자 “글로만 나오고 실제로 음성 파일이라든가 이미지라든가 제공 안하던데”) ----------
// 마인드맵·연표·인포그래픽은 SVG로 그리고, ‘그림으로 저장’은 그 SVG를 PNG로 바꿔 저장한다. 글자는 모두 textContent로만 넣는다
const FONT = `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Apple SD Gothic Neo", "Segoe UI", "Malgun Gothic", "Noto Sans KR", sans-serif`;
const C = { text: "#1D1D1F", sub: "#6E6E73", accent: "#0071E3", fill: "#F5F5F7", line: "#C7C7CC", soft: "#E8F1FC", bg: "#FFFFFF" };
const NS = "http://www.w3.org/2000/svg";
let measureCtx = null;
function textWidth(s, size, weight = 400) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  measureCtx.font = `${weight} ${size}px ${FONT}`;
  return measureCtx.measureText(String(s)).width;
}
/** 띄어쓰기 단위로 줄을 나누고, 한 낱말이 너무 길면 글자 단위로 자른다. maxLines를 넘으면 마지막 줄 끝에 … */
export function wrapText(s, size, max, weight = 400, maxLines = 3) {
  const lines = [];
  let cur = "";
  const push = (t) => { if (t.trim()) lines.push(t.trim()); };
  for (const tok of String(s || "").split(/(\s+)/).filter((t) => t.length)) {
    if (textWidth(cur + tok, size, weight) <= max) { cur += tok; continue; }
    push(cur);
    cur = tok.trimStart();
    while (cur && textWidth(cur, size, weight) > max) {
      let k = cur.length - 1;
      while (k > 1 && textWidth(cur.slice(0, k), size, weight) > max) k--;
      lines.push(cur.slice(0, k));
      cur = cur.slice(k);
    }
  }
  push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last.length > 1 && textWidth(last + "…", size, weight) > max) last = last.slice(0, -1);
    lines[maxLines - 1] = last + "…";
  }
  return lines.length ? lines : [""];
}
function svgEl(tag, attrs = {}, kids = []) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, String(v));
  for (const k of [].concat(kids)) if (k != null) n.append(k);
  return n;
}
function svgText(lines, x, y, { size, weight = 400, fill = C.text, anchor = "start", lh = 1.32 }) {
  const t = svgEl("text", { x, y, "font-size": size, "font-weight": weight, fill, "text-anchor": anchor, "font-family": FONT });
  lines.forEach((line, i) => { const ts = svgEl("tspan", { x, dy: i ? Math.round(size * lh * 10) / 10 : 0 }); ts.textContent = line; t.append(ts); });
  return t;
}
const linesHeight = (n, size, lh = 1.32) => size + (n - 1) * size * lh;

/** SVG → PNG 바이트. data-noexport가 붙은 것(접기 단추 그림자 등)은 빼고, 흰 바탕을 깐다 */
export async function svgToPng(svg, scale = 2) {
  // 화면용 SVG는 width·height를 빼 두기도 하므로 viewBox로 크기를 잡는다
  const clone = svg.cloneNode(true);
  clone.querySelectorAll("[data-noexport]").forEach((n) => n.remove());
  const vb = svg.viewBox?.baseVal;
  const w = Math.ceil(vb?.width || svg.getBBox().width), h = Math.ceil(vb?.height || svg.getBBox().height);
  clone.setAttribute("xmlns", NS);
  clone.setAttribute("width", String(w));
  clone.setAttribute("height", String(h));
  clone.removeAttribute("style");
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("그림을 만들지 못했습니다")); img.src = url; });
    const cv = document.createElement("canvas");
    const k = Math.min(scale, 16000 / Math.max(w, h));
    cv.width = Math.ceil(w * k);
    cv.height = Math.ceil(h * k);
    const g = cv.getContext("2d");
    g.fillStyle = C.bg;
    g.fillRect(0, 0, cv.width, cv.height);
    g.drawImage(img, 0, 0, cv.width, cv.height);
    const blob = await new Promise((ok) => cv.toBlob(ok, "image/png"));
    if (!blob) throw new Error("그림을 만들지 못했습니다");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 파일 저장: 앱은 저장 창, 웹은 내려받기 */
export async function saveFile(bytes, name, mime) {
  const safe = String(name || "Folane").replace(/[\\/:*?"<>|]/g, " ").slice(0, 100);
  if (window.yeobaek?.saveBytes) return window.yeobaek.saveBytes(bytes, safe, mime);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = el("a", { href: url, download: safe });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { ok: true };
}
const baseName = (title) => String(title || "Folane").replace(/\.(pdf|hwpx?|epub)$/i, "").trim() || "Folane";

/** ‘그림으로 저장’ 단추: 누르면 make()가 준 SVG를 PNG로 저장하고 결과를 단추 옆 글로 알린다 */
function savePngButton(make, name, note) {
  const b = el("button.mm-tool", { type: "button", text: "그림으로 저장", title: "PNG 그림 파일로 저장합니다" });
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      const r = await saveFile(await svgToPng(make()), name, "image/png");
      if (r?.ok) note.textContent = r.path ? "저장했습니다" : "그림을 내려받았습니다";
      else if (r?.error) note.textContent = `저장하지 못했습니다: ${r.error}`;
    } catch (err) {
      note.textContent = `저장하지 못했습니다: ${err?.message ?? err}`;
    } finally {
      b.disabled = false;
    }
  });
  return b;
}

/** 크게 보기 창: body를 넣고 닫기·Esc·바깥 누르기로 닫는다. 이어 묻기를 하면 저절로 닫힌다 */
function openSheet(titleText, body, tools = []) {
  const close = el("button.btn", { type: "button", text: "닫기" });
  const over = el("div.mm-overlay", { role: "dialog", "aria-label": `${titleText} 크게 보기` },
    el("div.mm-sheet", {}, el("div.mm-sheet-head", {}, el("strong", { text: titleText }), el("span.mm-sp"), ...tools, close), body));
  const done = () => { over.remove(); document.removeEventListener("keydown", esc, true); };
  const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(); } };
  close.addEventListener("click", done);
  over.addEventListener("click", (e) => { if (e.target === over) done(); });
  over.addEventListener("folane:studio-close", done);
  document.addEventListener("keydown", esc, true);
  window.addEventListener("folane:studio-ask", done, { once: true });
  document.body.append(over);
  return over;
}

// ---------- 마인드맵 ----------
/** ‘- 중심’·‘  - 가지’ 들여쓰기 → { label, kids } (들여쓰기가 들쭉날쭉해도 앞 칸 수로 깊이를 잡는다) */
export function parseMindMap(src) {
  const rows = String(src || "").split("\n").map((l) => /^(\s*)(?:[-*•+]|\d+[.)])\s+(.+)$/.exec(l.replace(/\t/g, "  "))).filter(Boolean)
    .map((m) => ({ indent: m[1].length, label: clean(m[2]) })).filter((r) => r.label);
  if (!rows.length) return null;
  const levels = [...new Set(rows.map((r) => r.indent))].sort((a, b) => a - b);
  const root = { label: rows[0].label, kids: [] };
  const stack = [{ depth: 0, node: root }];
  for (const r of rows.slice(1)) {
    const depth = Math.max(1, levels.indexOf(r.indent));
    while (stack.length > 1 && stack.at(-1).depth >= depth) stack.pop();
    const node = { label: r.label, kids: [] };
    stack.at(-1).node.kids.push(node);
    stack.push({ depth, node });
  }
  return root;
}

// 가로 나무 그림: 가운데 주제가 왼쪽, 가지는 오른쪽으로 단마다 한 줄씩. 가지가 있는 칸은 오른쪽 끝 동그라미로 펴고 접는다
const MM = { gapX: 46, gapY: 12, padX: 12, padY: 8, chip: 9, margin: 20 };
function mmMetrics(n, depth) {
  const size = depth === 0 ? 15 : depth === 1 ? 13.5 : 13;
  const weight = depth <= 1 ? 600 : 400;
  const max = depth === 0 ? 200 : 176;
  const lines = wrapText(n.label, size, max, weight, 3);
  const w = Math.ceil(Math.max(...lines.map((l) => textWidth(l, size, weight)), 24) + MM.padX * 2);
  const h = Math.ceil(linesHeight(lines.length, size) + MM.padY * 2 + 4);
  return { size, weight, lines, w, h };
}

/** open: Set(노드) — 펼친 노드. 돌려주는 값 { width, height, items: [{ node, depth, x, y, m, parent }] } */
export function layoutMindMap(root, open) {
  const items = [];
  const colW = [];
  const walk = (n, depth, parent) => {
    const m = mmMetrics(n, depth);
    const it = { node: n, depth, m, parent, kids: [] };
    items.push(it);
    colW[depth] = Math.max(colW[depth] ?? 0, m.w);
    if (open.has(n)) it.kids = n.kids.map((k) => walk(k, depth + 1, it));
    return it;
  };
  const top = walk(root, 0, null);
  const colX = [MM.margin];
  for (let d = 1; d < colW.length; d++) colX[d] = colX[d - 1] + colW[d - 1] + MM.chip * 2 + MM.gapX;
  // 잎은 위에서부터 차례로 쌓고, 가지가 있는 칸은 자식들 가운데에 둔다. 같은 단에서 앞 칸과 겹치면 그 갈래 전체를 아래로 민다
  let cursor = MM.margin;
  const colBottom = [];
  const shift = (it, dy) => { it.y += dy; it.kids.forEach((k) => shift(k, dy)); };
  const bottoms = (it) => { colBottom[it.depth] = Math.max(colBottom[it.depth] ?? 0, it.y + it.m.h); it.kids.forEach(bottoms); };
  const place = (it) => {
    it.x = colX[it.depth];
    const minY = colBottom[it.depth] != null ? colBottom[it.depth] + MM.gapY : MM.margin;
    if (!it.kids.length) {
      it.y = Math.max(cursor, minY);
      cursor = it.y + it.m.h + MM.gapY;
      colBottom[it.depth] = it.y + it.m.h;
      return;
    }
    it.kids.forEach(place);
    const first = it.kids[0], last = it.kids.at(-1);
    it.y = (first.y + first.m.h / 2 + last.y + last.m.h / 2) / 2 - it.m.h / 2;
    if (it.y < minY) { const dy = minY - it.y; shift(it, dy); bottoms(it); cursor += dy; }
    colBottom[it.depth] = it.y + it.m.h;
    cursor = Math.max(cursor, it.y + it.m.h + MM.gapY);
  };
  place(top);
  const width = Math.ceil(Math.max(...items.map((it) => it.x + it.m.w + (it.node.kids.length ? MM.chip * 2 + 4 : 0))) + MM.margin);
  const height = Math.ceil(Math.max(...items.map((it) => it.y + it.m.h)) + MM.margin);
  return { width, height, items };
}

function drawMindMap(root, open, { onToggle, onAsk, interactive = true, keys = null } = {}) {
  const L = layoutMindMap(root, open);
  const svg = svgEl("svg", { viewBox: `0 0 ${L.width} ${L.height}`, width: L.width, height: L.height, class: "mm-svg", role: "img", "aria-label": `마인드맵: ${root.label}` });
  svg.append(svgEl("rect", { x: 0, y: 0, width: L.width, height: L.height, fill: C.bg }));
  const lines = svgEl("g", { fill: "none", stroke: C.line, "stroke-width": 1.5 });
  svg.append(lines);
  for (const it of L.items) {
    if (!it.parent) continue;
    const p = it.parent;
    // 저장하는 그림에는 펼친 가지의 동그라미를 그리지 않으므로 선을 칸 끝에서 바로 잇는다
    const x1 = p.x + p.m.w + (interactive ? MM.chip * 2 : 0), y1 = p.y + p.m.h / 2, x2 = it.x, y2 = it.y + it.m.h / 2;
    const mx = (x1 + x2) / 2;
    lines.append(svgEl("path", { d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}` }));
  }
  L.items.forEach((it, k) => {
    const { node: n, depth, m } = it;
    const g = svgEl("g", { class: `mm-g mm-d${Math.min(depth, 3)}`, transform: `translate(${it.x},${it.y})`, "data-key": keys?.get(n) });
    g.style.setProperty("--k", String(k));
    const root0 = depth === 0;
    const box = svgEl("rect", { width: m.w, height: m.h, rx: 10, fill: root0 ? C.accent : depth === 1 ? C.soft : C.fill, stroke: root0 ? "none" : depth === 1 ? "#B9D4F4" : "#E3E3E8", "stroke-width": 1 });
    const label = svgText(m.lines, MM.padX, MM.padY + m.size * 0.92 + 2, { size: m.size, weight: m.weight, fill: root0 ? "#FFFFFF" : C.text });
    const hit = svgEl("g", { class: "mm-hit" }, [box, label]);
    if (interactive) {
      hit.setAttribute("tabindex", "0");
      hit.setAttribute("role", "button");
      hit.setAttribute("aria-label", `${n.label} — 이어 묻기`);
      const go = () => onAsk?.(n, depth);
      hit.addEventListener("click", go);
      hit.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      const tip = svgEl("title");
      tip.textContent = n.label;
      hit.append(tip);
    }
    g.append(hit);
    if (n.kids.length && (interactive || !open.has(n))) {
      const isOpen = open.has(n);
      const cx = m.w + MM.chip + 2, cy = m.h / 2;
      const chip = svgEl("g", { class: "mm-chip", transform: `translate(${cx},${cy})` }, [
        svgEl("circle", { r: MM.chip, fill: C.bg, stroke: isOpen ? C.line : C.accent, "stroke-width": 1.2 }),
        svgText([isOpen ? "‹" : String(n.kids.length)], 0, isOpen ? 4.5 : 3.8, { size: isOpen ? 13 : 10.5, weight: 600, fill: isOpen ? C.sub : C.accent, anchor: "middle" }),
      ]);
      if (interactive) {
        chip.setAttribute("tabindex", "0");
        chip.setAttribute("role", "button");
        chip.setAttribute("aria-expanded", String(isOpen));
        chip.setAttribute("aria-label", isOpen ? `${n.label} 가지 접기` : `${n.label} 가지 ${n.kids.length}개 펴기`);
        const go = (e) => { e.stopPropagation(); onToggle?.(n); };
        chip.addEventListener("click", go);
        chip.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(e); } });
      }
      g.append(chip);
    }
    svg.append(g);
  });
  return { svg, layout: L };
}

const allNodes = (n, out = []) => { out.push(n); n.kids.forEach((k) => allNodes(k, out)); return out; };

/**
 * 마인드맵 화면: 처음엔 가운데 주제와 첫 가지만 펴 둔다. 동그라미를 누르면 펴고 접고, 칸을 누르면 그 내용을 이어 묻는다.
 * 크게 보기는 끌어서 옮기고 확대·축소한다. 그림으로 저장은 화면에 보이는 대로 PNG
 */
export function renderMindMap(src, { title } = {}) {
  const root = parseMindMap(src);
  if (!root) return el("pre.dg-src", { text: String(src || "").trim() });
  const open = new Set([root]);
  const views = new Set();
  const askNode = (n, depth) => ask(`‘${n.label}’${depth ? `(‘${root.label}’의 한 갈래)` : ""}을 문서 근거로 자세히 설명해 줘`);
  const note = el("span.mm-note", { "aria-live": "polite" });
  const keys = new Map(allNodes(root).map((n, i) => [n, `n${i}`]));
  const mount = (host, { zoom = () => 1 } = {}) => {
    // 다시 그린 뒤에도 누른 칸이 화면에서 제자리에 있게 스크롤을 맞춘다
    const paint = (focus = null) => {
      const before = focus ? host.querySelector(`[data-key="${focus}"]`)?.getBoundingClientRect() : null;
      const { svg } = drawMindMap(root, open, { onToggle: toggle, onAsk: askNode, keys });
      const z = zoom();
      svg.setAttribute("width", String(Math.round(svg.viewBox.baseVal.width * z)));
      svg.setAttribute("height", String(Math.round(svg.viewBox.baseVal.height * z)));
      host.replaceChildren(svg);
      if (before) {
        const after = host.querySelector(`[data-key="${focus}"]`)?.getBoundingClientRect();
        if (after) { host.scrollTop += after.top - before.top; host.scrollLeft += after.left - before.left; }
        host.querySelector(`[data-key="${focus}"] .mm-chip`)?.focus?.({ preventScroll: true });
      }
    };
    host._paint = paint;
    views.add(host);
    paint();
  };
  const repaintAll = (focus) => { for (const v of [...views]) { if (!v.isConnected) { views.delete(v); continue; } v._paint(focus); } };
  function toggle(n) { if (open.has(n)) open.delete(n); else open.add(n); repaintAll(keys.get(n)); }
  const setAll = (on) => { open.clear(); if (on) allNodes(root).forEach((n) => n.kids.length && open.add(n)); else open.add(root); repaintAll(null); };
  const inline = el("div.mm-canvas");
  mount(inline);
  const big = el("button.mm-tool", { type: "button", text: "크게 보기" });
  big.addEventListener("click", () => {
    let z = 1;
    const area = el("div.mm-canvas.mm-pan");
    const zoomLabel = el("span.mm-zoom", { text: "100%" });
    const setZoom = (next) => { z = Math.min(2.5, Math.max(0.35, next)); zoomLabel.textContent = `${Math.round(z * 100)}%`; area._paint(null); };
    const fit = () => { const L = layoutMindMap(root, open); setZoom(Math.min(1.4, (area.clientWidth - 24) / L.width, (area.clientHeight - 24) / L.height)); };
    const sheet = openSheet(root.label, area, [btn("모두 펴기", () => setAll(true)), btn("모두 접기", () => setAll(false)), btn("−", () => setZoom(z / 1.25)), zoomLabel, btn("+", () => setZoom(z * 1.25)), btn("맞춤", fit), savePngButton(() => drawMindMap(root, open, { interactive: false }).svg, `${baseName(title)} 마인드맵.png`, note)]);
    mount(area, { zoom: () => z });
    // 끌어서 옮기기(칸·동그라미를 누른 건 빼고), Ctrl·⌘ + 휠로 확대
    let drag = null;
    area.addEventListener("pointerdown", (e) => { if (e.button || e.target.closest(".mm-hit, .mm-chip")) return; drag = { x: e.clientX, y: e.clientY, l: area.scrollLeft, t: area.scrollTop }; area.setPointerCapture(e.pointerId); area.classList.add("dragging"); });
    area.addEventListener("pointermove", (e) => { if (!drag) return; area.scrollLeft = drag.l - (e.clientX - drag.x); area.scrollTop = drag.t - (e.clientY - drag.y); });
    const stop = () => { drag = null; area.classList.remove("dragging"); };
    area.addEventListener("pointerup", stop);
    area.addEventListener("pointercancel", stop);
    area.addEventListener("wheel", (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
    sheet.addEventListener("folane:studio-close", () => views.delete(area));
    requestAnimationFrame(fit);
  });
  const fig = el("figure.mm", {}, inline,
    el("div.mm-tools", {}, note, el("span.mm-sp"), btn("모두 펴기", () => setAll(true)), btn("모두 접기", () => setAll(false)), big,
      savePngButton(() => drawMindMap(root, open, { interactive: false }).svg, `${baseName(title)} 마인드맵.png`, note)));
  return fig;
}

function btn(text, on) {
  const b = el("button.mm-tool", { type: "button", text });
  b.addEventListener("click", on);
  return b;
}

// ---------- 연표 ----------
/** ‘- 시기 | 일어난 일 | 근거’ 줄이나 | 시기 | 일어난 일 | 근거 | 표 → [{ when, what, cite }] */
export function parseTimeline(src) {
  const out = [];
  for (const raw of String(src || "").split("\n")) {
    let line = raw.trim().replace(/^[-*•+]\s+/, "");
    if (!line.includes("|")) continue;
    if (/^\|?\s*:?-{2,}/.test(line)) continue;
    const cells = line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    if (cells.length < 2) continue;
    const [when, what, ...rest] = cells;
    if (/^(시기|때|연도|날짜)$/.test(clean(when)) && /^(일어난\s*일|사건|내용)$/.test(clean(what))) continue;
    if (!clean(what)) continue;
    out.push({ when: clean(when) || "시기 밝히지 않음", what: clean(what), cite: rest.join(" | ").trim() });
  }
  return out;
}

function drawTimeline(items, heading) {
  const W = 900, M = 40, whenW = 150, lineX = M + whenW + 22, textX = lineX + 24, textW = W - textX - M;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} 100`, width: W, height: 100, role: "img", "aria-label": heading });
  const bg = svgEl("rect", { x: 0, y: 0, width: W, height: 100, fill: C.bg });
  svg.append(bg);
  const headLines = wrapText(heading, 26, W - M * 2, 700, 2);
  svg.append(svgText(headLines, M, M + 24, { size: 26, weight: 700 }));
  let y = M + linesHeight(headLines.length, 26) + 34;
  const axisTop = y - 6;
  for (const it of items) {
    const whenLines = wrapText(it.when, 14, whenW, 600, 3);
    const whatLines = wrapText(it.what, 16, textW, 400, 6);
    const citeLines = it.cite ? wrapText(it.cite.replace(/^\(|\)$/g, ""), 12.5, textW, 400, 3) : [];
    svg.append(svgText(whenLines, lineX - 22, y + 14, { size: 14, weight: 600, fill: C.accent, anchor: "end" }));
    svg.append(svgEl("circle", { cx: lineX, cy: y + 9, r: 6, fill: C.bg, stroke: C.accent, "stroke-width": 2.5 }));
    svg.append(svgText(whatLines, textX, y + 15, { size: 16 }));
    let h = linesHeight(whatLines.length, 16) + 4;
    if (citeLines.length) { svg.append(svgText(citeLines, textX, y + 15 + h + 8, { size: 12.5, fill: C.sub })); h += linesHeight(citeLines.length, 12.5) + 10; }
    y += Math.max(h, linesHeight(whenLines.length, 14)) + 30;
  }
  svg.insertBefore(svgEl("line", { x1: lineX, y1: axisTop, x2: lineX, y2: y - 24, stroke: C.line, "stroke-width": 2 }), svg.children[1]);
  const H = Math.ceil(y + M - 24);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("height", String(H));
  bg.setAttribute("height", String(H));
  return svg;
}

export function renderTimeline(src, { title, decorate } = {}) {
  const items = parseTimeline(src);
  if (items.length < 2) return el("pre.dg-src", { text: String(src || "").trim() });
  const list = el("ol.tl", {}, items.map((it, k) => {
    const cite = it.cite ? el("div.tl-cite", { text: it.cite }) : null;
    const li = el("li.tl-item", {}, el("div.tl-when", { text: it.when }), el("div.tl-body", {}, el("div.tl-what", { text: it.what }), cite));
    li.style.setProperty("--k", String(k));
    if (cite) decorate?.(cite);
    return li;
  }));
  const note = el("span.mm-note", { "aria-live": "polite" });
  const heading = `${baseName(title)} 연표`;
  const big = btn("크게 보기", () => { const svg = drawTimeline(items, heading); svg.classList.add("tl-svg"); openSheet(heading, el("div.mm-canvas.mm-pan.tl-sheet", {}, svg), [savePngButton(() => drawTimeline(items, heading), `${heading}.png`, note)]); });
  return el("figure.tl-box", {}, list, el("div.mm-tools", {}, note, el("span.mm-sp"), big, savePngButton(() => drawTimeline(items, heading), `${heading}.png`, note)));
}

// ---------- 인포그래픽 ----------
/** 제목:·요약:·숫자: 값 | 설명·핵심: 소제목 | 설명·맺음: 꼴 → { title, summary, numbers, points, closing } */
export function parseInfographic(src) {
  const g = { title: "", summary: "", numbers: [], points: [], closing: "" };
  for (const raw of String(src || "").split("\n")) {
    const line = raw.trim().replace(/^[-*•+]\s+/, "");
    let m;
    if ((m = /^제목\s*[:：]\s*(.+)$/.exec(line))) g.title = clean(m[1]);
    else if ((m = /^요약\s*[:：]\s*(.+)$/.exec(line))) g.summary = clean(m[1]);
    else if ((m = /^숫자\s*[:：]\s*(.+)$/.exec(line))) { const [v, ...d] = m[1].split("|"); if (clean(v)) g.numbers.push({ value: clean(v), label: clean(d.join(" ")) }); }
    else if ((m = /^핵심\s*[:：]\s*(.+)$/.exec(line))) { const [h, ...d] = m[1].split("|"); if (clean(h)) g.points.push({ head: clean(h), body: clean(d.join(" ")) }); }
    else if ((m = /^맺음\s*[:：]\s*(.+)$/.exec(line))) g.closing = clean(m[1]);
  }
  g.numbers = g.numbers.slice(0, 3);
  g.points = g.points.slice(0, 6);
  return g.title && g.points.length ? g : null;
}

export function drawInfographic(g, source) {
  // 640 폭: 옆 칸(약 340px)에서도 글이 읽히고, PNG는 두 배(1280px)로 저장한다
  const W = 640, M = 44, inner = W - M * 2;
  const svg = svgEl("svg", { viewBox: `0 0 ${W} 100`, width: W, height: 100, role: "img", "aria-label": g.title });
  const bg = svgEl("rect", { x: 0, y: 0, width: W, height: 100, fill: C.bg });
  svg.append(bg);
  let y = M;
  if (source) { svg.append(svgText(wrapText(source, 14, inner, 500, 1), M, y + 13, { size: 14, weight: 500, fill: C.sub })); y += 32; }
  const tl = wrapText(g.title, 34, inner, 700, 3);
  svg.append(svgText(tl, M, y + 31, { size: 34, weight: 700, lh: 1.2 }));
  y += linesHeight(tl.length, 34, 1.2) + 18;
  if (g.summary) { const sl = wrapText(g.summary, 18, inner, 400, 4); svg.append(svgText(sl, M, y + 17, { size: 18, fill: "#424245", lh: 1.45 })); y += linesHeight(sl.length, 18, 1.45) + 28; }
  if (g.numbers.length) {
    const gap = 14, w = (inner - gap * (g.numbers.length - 1)) / g.numbers.length;
    let rowH = 0;
    const cells = g.numbers.map((n, i) => {
      const vl = wrapText(n.value, 38, w - 28, 700, 1), dl = wrapText(n.label, 14.5, w - 28, 400, 3);
      rowH = Math.max(rowH, 22 + 38 + 12 + linesHeight(dl.length, 14.5) + 22);
      return { x: M + i * (w + gap), vl, dl };
    });
    for (const c of cells) {
      svg.append(svgEl("rect", { x: c.x, y, width: w, height: rowH, rx: 16, fill: C.fill }));
      svg.append(svgText(c.vl, c.x + 14, y + 22 + 33, { size: 38, weight: 700, fill: C.accent }));
      svg.append(svgText(c.dl, c.x + 14, y + 22 + 38 + 12 + 12, { size: 14.5, fill: C.sub }));
    }
    y += rowH + 20;
  }
  for (const p of g.points) {
    const hl = wrapText(p.head, 20, inner - 44, 600, 2), bl = p.body ? wrapText(p.body, 16, inner - 44, 400, 5) : [];
    const h = 20 + linesHeight(hl.length, 20) + (bl.length ? 8 + linesHeight(bl.length, 16, 1.45) : 0) + 20;
    svg.append(svgEl("rect", { x: M, y, width: inner, height: h, rx: 16, fill: C.fill }));
    svg.append(svgEl("rect", { x: M + 18, y: y + 20, width: 4, height: Math.max(20, h - 40), rx: 2, fill: C.accent }));
    svg.append(svgText(hl, M + 34, y + 20 + 17, { size: 20, weight: 600 }));
    if (bl.length) svg.append(svgText(bl, M + 34, y + 20 + linesHeight(hl.length, 20) + 8 + 15, { size: 16, fill: "#424245", lh: 1.45 }));
    y += h + 12;
  }
  if (g.closing) {
    y += 10;
    svg.append(svgEl("line", { x1: M, y1: y, x2: W - M, y2: y, stroke: "#D2D2D7", "stroke-width": 1 }));
    const cl = wrapText(g.closing, 19, inner, 600, 3);
    svg.append(svgText(cl, M, y + 20 + 17, { size: 19, weight: 600, lh: 1.4 }));
    y += 20 + linesHeight(cl.length, 19, 1.4) + 6;
  }
  const H = Math.ceil(y + M);
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("height", String(H));
  bg.setAttribute("height", String(H));
  return svg;
}

export function renderInfographic(src, { title } = {}) {
  const g = parseInfographic(src);
  if (!g) return el("pre.dg-src", { text: String(src || "").trim() });
  const source = baseName(title);
  const pic = drawInfographic(g, source);
  pic.classList.add("ig-svg");
  pic.removeAttribute("width");
  pic.removeAttribute("height");
  const note = el("span.mm-note", { "aria-live": "polite" });
  const name = `${source} 인포그래픽.png`;
  const big = btn("크게 보기", () => { const s = drawInfographic(g, source); s.classList.add("ig-svg", "ig-big"); s.removeAttribute("width"); s.removeAttribute("height"); openSheet(g.title, el("div.mm-canvas.ig-sheet", {}, s), [savePngButton(() => drawInfographic(g, source), name, note)]); });
  const holder = el("button.ig-pic", { type: "button", "aria-label": `${g.title} 크게 보기` }, pic);
  holder.addEventListener("click", () => big.click());
  return el("figure.ig", {}, holder, el("div.mm-tools", {}, note, el("span.mm-sp"), big, savePngButton(() => drawInfographic(g, source), name, note)));
}

// ---------- 퀴즈 ----------
export function parseQuiz(src) {
  const out = [];
  for (const block of String(src || "").split(/\n\s*\n/)) {
    const q = { q: "", options: [], answer: null, why: "" };
    for (const raw of block.split("\n")) {
      const line = raw.trim();
      let m;
      if ((m = /^(?:Q|문제)\s*\d*\s*[:.：)]\s*(.+)$/i.exec(line))) q.q = clean(m[1]);
      else if ((m = /^([A-D])\s*[).:：]\s*(.+)$/.exec(line))) q.options.push({ key: m[1], text: clean(m[2]) });
      else if ((m = /^정답\s*[:：]\s*\(?([A-D])/.exec(line))) q.answer = m[1];
      else if ((m = /^(?:풀이|해설)\s*[:：]\s*(.+)$/.exec(line))) q.why = m[1].trim();
      else if (q.why && line) q.why += " " + line;
    }
    if (q.q && q.options.length >= 2 && q.answer) out.push(q);
  }
  return out;
}

export function renderQuiz(src, { decorate } = {}) {
  const items = parseQuiz(src);
  if (!items.length) return el("pre.dg-src", { text: String(src || "").trim() });
  let right = 0, done = 0;
  const score = el("div.qz-score", { text: `${items.length}문제 · 보기를 누르면 맞았는지와 풀이가 나옵니다` });
  const box = el("div.qz", {}, items.map((it, i) => {
    const why = el("div.qz-why.hidden");
    const opts = el("div.qz-opts", {}, it.options.map((o) => {
      const b = el("button.qz-opt", { type: "button" }, el("span.qz-key", { text: o.key }), el("span", { text: o.text }));
      b.addEventListener("click", () => {
        if (opts.dataset.done) return;
        opts.dataset.done = "1";
        const ok = o.key === it.answer;
        if (ok) right++;
        done++;
        opts.querySelectorAll(".qz-opt").forEach((x) => { const k = x.querySelector(".qz-key").textContent; if (k === it.answer) x.classList.add("right"); else if (x === b) x.classList.add("wrong"); x.disabled = true; });
        why.replaceChildren(el("strong", { text: ok ? "맞았습니다. " : `정답은 ${it.answer}입니다. ` }), document.createTextNode(it.why || ""));
        decorate?.(why);
        why.classList.remove("hidden");
        score.textContent = done === items.length ? `${items.length}문제 가운데 ${right}문제를 맞혔습니다` : `${done}/${items.length}문제 · 맞힌 문제 ${right}개`;
      });
      return b;
    }));
    return el("div.qz-item", {}, el("div.qz-q", {}, el("span.qz-n", { text: `${i + 1}` }), el("span", { text: it.q })), opts, why);
  }));
  return el("figure.qz-box", {}, box, score);
}

// ---------- 외우기 카드 ----------
export function parseCards(src) {
  const out = [];
  for (const block of String(src || "").split(/\n\s*\n/)) {
    let front = "", back = "";
    for (const raw of block.split("\n")) {
      const line = raw.trim();
      let m;
      if ((m = /^앞\s*[:：]\s*(.+)$/.exec(line))) front = clean(m[1]);
      else if ((m = /^뒤\s*[:：]\s*(.+)$/.exec(line))) back = m[1].trim();
      else if (back && line) back += " " + line;
    }
    if (front && back) out.push({ front, back });
  }
  return out;
}

export function renderCards(src, { decorate, title } = {}) {
  const cards = parseCards(src);
  if (!cards.length) return el("pre.dg-src", { text: String(src || "").trim() });
  let i = 0, flipped = false;
  const face = el("button.fc-card", { type: "button", "aria-live": "polite" });
  const count = el("span.fc-count");
  const show = () => {
    const c = cards[i];
    face.classList.toggle("back", flipped);
    face.replaceChildren(el("span.fc-side", { text: flipped ? "뒤" : "앞" }), el("span.fc-text", { text: flipped ? c.back : c.front }));
    if (flipped) decorate?.(face.querySelector(".fc-text"));
    face.setAttribute("aria-label", flipped ? `뒷면: ${c.back}` : `앞면: ${c.front}. 누르면 뒤집습니다`);
    count.textContent = `${i + 1} / ${cards.length}`;
  };
  face.addEventListener("click", (e) => { if (e.target.closest(".page-ref")) return; flipped = !flipped; show(); });
  const prev = el("button.mm-tool", { type: "button", text: "이전" });
  const next = el("button.mm-tool", { type: "button", text: "다음" });
  prev.addEventListener("click", () => { i = (i - 1 + cards.length) % cards.length; flipped = false; show(); });
  next.addEventListener("click", () => { i = (i + 1) % cards.length; flipped = false; show(); });
  show();
  const note = el("span.mm-note", { "aria-live": "polite" });
  const save = btn("카드 파일로 저장", async () => {
    // 첫 칸=앞, 둘째 칸=뒤. 엑셀·암기 앱이 한글을 바로 읽게 BOM을 붙인다
    const q = (t) => `"${String(t).replace(/"/g, '""')}"`;
    const csv = "\ufeff" + cards.map((c) => `${q(c.front)},${q(c.back)}`).join("\r\n") + "\r\n";
    const r = await saveFile(new TextEncoder().encode(csv), `${baseName(title)} 외우기 카드.csv`, "text/csv");
    if (r?.ok) note.textContent = r.path ? "저장했습니다" : "카드 파일을 내려받았습니다";
    else if (r?.error) note.textContent = `저장하지 못했습니다: ${r.error}`;
  });
  save.title = "앞면·뒷면 두 칸짜리 CSV로 저장합니다(Anki 같은 암기 앱에서 불러올 수 있습니다)";
  // 1.39: 앱 안의 복습 카드로 넣는다. 다음 날부터 잊을 만할 때 다시 묻는다
  const keep = btn("복습에 넣기", async () => {
    const { addStudioCards } = await import("../cards.js");
    const n = addStudioCards(cards, title || "");
    note.textContent = n ? `${n}장을 넣었습니다. 내일부터 묻습니다` : "이미 넣은 카드입니다";
  });
  keep.title = "복습 카드로 넣어 1일·3일·7일처럼 간격을 늘려 가며 다시 묻습니다";
  return el("figure.fc", {}, face, el("div.fc-nav", {}, prev, count, next), el("div.mm-tools", {}, note, el("span.mm-sp"), keep, save));
}

// ---------- 팟캐스트 대본 ----------
export function parseScript(src) {
  return String(src || "").split("\n").map((l) => /^\s*\**\s*(A|B|진행자\s*[12AB]?|[가-힣]{1,4})\s*\**\s*[:：]\s*(.+)$/.exec(l))
    .filter(Boolean).map((m) => ({ who: /^(A|진행자\s*(1|A)?)$/.test(m[1].replace(/\s+/g, " ").trim()) ? "A" : m[1] === "B" || /진행자\s*(2|B)/.test(m[1]) ? "B" : m[1], text: clean(m[2]) }))
    .filter((l) => l.text);
}

/** 화자 이름이 A/B가 아니면 처음 나온 순서로 A·B를 붙인다 */
function twoSpeakers(lines) {
  const names = [...new Set(lines.map((l) => l.who))];
  return lines.map((l) => ({ ...l, side: l.who === "A" || l.who === "B" ? l.who : names.indexOf(l.who) % 2 ? "B" : "A" }));
}

// 1.38.16: 새로 받은 답이면 목소리가 있을 때 저절로 음성을 만들고(사용자 “실제로 음성 파일… 제공 안하던데”), 다 되면 재생 위치에 맞춰 대본 줄을 칠한다.
// 만드는 일은 화면과 따로 돌게(pods) 해서, 답 화면을 다시 그려도 끊기지 않고 이어서 보인다
const OUT_RATE = 24000;
const pods = new Map();
/** 점검용: 만든 팟캐스트 음성 일감들 */
export const podcastJobs = () => pods;
const VOICE_PREF = "folane.podcastVoices";
const voicePref = () => { try { const v = JSON.parse(localStorage.getItem(VOICE_PREF) || "null"); return v?.a && v?.b ? v : { a: "F1", b: "M1" }; } catch { return { a: "F1", b: "M1" }; } };
const fmtTime = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}`;

function podFor(lines, a, b) {
  return pods.get(`${a}|${b}|${lines.map((l) => l.side + l.text).join("\n")}`) ?? null;
}

function startPod(mod, lines, a, b) {
  const key = `${a}|${b}|${lines.map((l) => l.side + l.text).join("\n")}`;
  const old = pods.get(key);
  if (old && (old.state === "making" || old.state === "ready")) return old;
  const job = { key, state: "making", done: 0, total: lines.length, starts: [], url: null, wav: null, seconds: 0, error: null, stop: false, startedAt: Date.now(), listeners: new Set() };
  pods.set(key, job);
  const emit = () => job.listeners.forEach((f) => { try { f(job); } catch { /* 화면이 사라짐 */ } });
  (async () => {
    try {
      const pcm = [];
      let at = 0;
      for (let i = 0; i < lines.length; i++) {
        if (job.stop) { job.state = "stopped"; emit(); return; }
        const r = await mod.freeVoice.synthesize(lines[i].text, { voice: lines[i].side === "A" ? a : b });
        const w = readWav(r.wav);
        const samples = resample(w.samples, w.rate, OUT_RATE);
        job.starts.push(at / OUT_RATE);
        pcm.push(samples);
        at += samples.length;
        const gap = new Int16Array(Math.round(OUT_RATE * 0.35));
        pcm.push(gap);
        at += gap.length;
        job.done = i + 1;
        emit();
      }
      job.wav = writeWav(pcm, OUT_RATE);
      job.url = URL.createObjectURL(new Blob([job.wav], { type: "audio/wav" }));
      job.seconds = at / OUT_RATE;
      job.state = "ready";
    } catch (err) {
      job.state = job.stop ? "stopped" : "error";
      job.error = err?.message ?? String(err);
    }
    emit();
  })();
  return job;
}

/** 말소리는 24kHz면 충분해서 파일 크기를 반 가까이 줄인다(구간 평균으로 줄여 거친 소리를 막는다) */
export function resample(src, from, to) {
  if (!from || from === to) return src;
  const ratio = from / to, n = Math.floor(src.length / ratio), out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const a = i * ratio, b = Math.min(src.length, a + ratio);
    let sum = 0, cnt = 0;
    for (let k = Math.floor(a); k < b; k++) { sum += src[k]; cnt++; }
    out[i] = cnt ? Math.round(sum / cnt) : 0;
  }
  return out;
}

export function renderScript(src, { title = "Folane 팟캐스트", auto = false } = {}) {
  const lines = twoSpeakers(parseScript(src));
  if (lines.length < 2) return el("pre.dg-src", { text: String(src || "").trim() });
  const rows = lines.map((l, i) => {
    const p = el("p.pc-line.pc-" + l.side, { dataset: { i: String(i) } }, el("span.pc-who", { text: l.side === "A" ? "진행자 1" : "진행자 2" }), el("span", { text: l.text }));
    return p;
  });
  const list = el("div.pc-lines", {}, rows);
  const panel = el("div.pc-make", { "aria-live": "polite" }, el("p.pc-note", { text: "목소리를 확인하는 중입니다" }));
  const minutes = Math.max(1, Math.round(lines.reduce((n, l) => n + l.text.length, 0) / 330));
  const fig = el("figure.pc", {}, el("div.pc-head", {}, el("strong", { text: "팟캐스트" }), el("span.pc-meta", { text: `${lines.length}줄 · 약 ${minutes}분` })), panel, list);
  setupPodcast({ fig, panel, list, rows, lines, title, auto });
  return fig;
}

async function loadVoice() {
  try { return await import("./freevoice.js"); } catch { return null; }
}

async function setupPodcast({ fig, panel, list, rows, lines, title, auto }) {
  const mod = await loadVoice();
  const st = mod ? await mod.freeVoice.state().catch(() => null) : null;
  let pref = voicePref();
  let job = null;
  const watch = (j) => {
    if (job) job.listeners.delete(show);
    job = j;
    if (job) job.listeners.add(show);
    show();
  };
  // 화면이 사라지면 더는 그리지 않는다
  const alive = () => fig.isConnected || !fig.dataset.mounted;
  const start = () => { localStorage.setItem(VOICE_PREF, JSON.stringify(pref)); watch(startPod(mod, lines, pref.a, pref.b)); };
  const pickers = () => {
    const make = (label, key) => {
      const s = el("select.pc-voice", { "aria-label": label });
      for (const v of mod.FREE_VOICES) s.append(el("option", { value: v.id, text: v.label }));
      s.value = pref[key];
      s.addEventListener("change", () => { pref = { ...pref, [key]: s.value }; });
      return el("label", {}, `${label} `, s);
    };
    return el("div.pc-row", {}, make("진행자 1", "a"), make("진행자 2", "b"));
  };
  function show() {
    if (!alive()) { job?.listeners.delete(show); return; }
    fig.dataset.mounted = "1";
    rows.forEach((r) => r.classList.remove("now", "seek"));
    list.classList.remove("pc-ready");
    if (!job || job.state === "stopped" || job.state === "error") {
      const go = el("button.btn.primary", { type: "button", text: job ? "다시 만들기" : "음성 만들기" });
      go.addEventListener("click", start);
      const msg = !job ? "두 사람의 목소리를 고르고 음성을 만듭니다. 이 기기 안에서 만들어 인터넷을 쓰지 않습니다."
        : job.state === "stopped" ? "음성 만들기를 멈췄습니다." : `음성을 만들지 못했습니다: ${job.error}`;
      panel.replaceChildren(el("p.pc-note", { text: msg }), pickers(), el("div.pc-row", {}, go));
      return;
    }
    if (job.state === "making") {
      const left = job.done ? ((Date.now() - job.startedAt) / job.done) * (job.total - job.done) / 1000 : 0;
      const stop = el("button.btn", { type: "button", text: "멈추기" });
      stop.addEventListener("click", () => { job.stop = true; mod.freeVoice.stop?.(); });
      const bar = el("div.pc-bar", { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(job.total), "aria-valuenow": String(job.done) }, el("i"));
      bar.firstChild.style.width = `${Math.round((job.done / job.total) * 100)}%`;
      panel.replaceChildren(el("div.pc-row", {}, el("strong.pc-state", { text: "음성을 만드는 중" }), el("span.pc-status", { text: `${job.done}/${job.total}줄${job.done ? ` · 남은 시간 약 ${Math.max(1, Math.round(left / 60))}분` : ""}` }), el("span.mm-sp"), stop), bar);
      rows.forEach((r, i) => r.classList.toggle("made", i < job.done));
      return;
    }
    // 다 됨: 듣기·줄 따라가기·저장
    const audio = el("audio.pc-audio", { controls: "", src: job.url, preload: "metadata" });
    const note = el("span.pc-status");
    const save = el("button.btn", { type: "button", text: "소리 파일로 저장" });
    save.addEventListener("click", async () => {
      const r = await saveFile(new Uint8Array(job.wav), `${baseName(title)} 팟캐스트.wav`, "audio/wav");
      if (r?.ok) note.textContent = r.path ? "저장했습니다" : "소리 파일을 내려받았습니다";
      else if (r?.error) note.textContent = `저장하지 못했습니다: ${r.error}`;
    });
    const again = el("button.btn", { type: "button", text: "목소리 바꾸기" });
    again.addEventListener("click", () => { panel.replaceChildren(pickers(), el("div.pc-row", {}, el("button.btn.primary", { type: "button", text: "이 목소리로 다시 만들기", onclick: start }))); });
    // 저장 결과 글은 윗줄에 두어, 글이 생겨도 단추가 움직이지 않는다
    panel.replaceChildren(audio,
      el("div.pc-row", {}, el("span.pc-status", { text: `${fmtTime(job.seconds)} · 줄을 누르면 그 대목부터 듣습니다` }), el("span.mm-sp"), note),
      el("div.pc-row", {}, again, save));
    list.classList.add("pc-ready");
    let now = -1;
    const follow = () => {
      const t = audio.currentTime;
      let k = 0;
      while (k + 1 < job.starts.length && job.starts[k + 1] <= t + 0.05) k++;
      if (k === now) return;
      rows[now]?.classList.remove("now");
      now = k;
      const r = rows[k];
      r.classList.add("now");
      if (r.offsetTop < list.scrollTop || r.offsetTop + r.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTo({ top: r.offsetTop - list.clientHeight / 3, behavior: "smooth" });
    };
    audio.addEventListener("timeupdate", follow);
    audio.addEventListener("seeked", follow);
    list.onclick = (e) => {
      const r = e.target.closest(".pc-line");
      if (!r || !list.classList.contains("pc-ready")) return;
      audio.currentTime = job.starts[Number(r.dataset.i)] ?? 0;
      audio.play().catch(() => {});
    };
  }
  if (!mod || st?.supported === false) {
    panel.replaceChildren(el("p.pc-note", { text: "이 기기에서는 음성을 만들 수 없습니다. 대본은 그대로 읽을 수 있습니다." }));
    return;
  }
  if (!st?.installed) {
    const get = el("button.btn.primary", { type: "button", text: "목소리 받고 음성 만들기" });
    const settings = el("button.link-btn", { type: "button", text: "목소리 설정" });
    settings.addEventListener("click", () => window.yeobaek.ai.openSettings?.(null, "speech"));
    const body = () => [el("p.pc-note", { text: `음성으로 만들려면 무료 AI 목소리(약 ${st?.sizeMB ?? 410}MB)를 한 번 받아야 합니다. 받은 뒤에는 인터넷 없이 이 기기 안에서 만듭니다. 대본은 지금도 읽을 수 있습니다.` }), el("div.pc-row", {}, get, settings)];
    get.addEventListener("click", async () => {
      const bar = el("div.pc-bar", { role: "progressbar" }, el("i"));
      const label = el("span.pc-status", { text: "받기를 준비하는 중" });
      const stop = el("button.btn", { type: "button", text: "멈추기", onclick: () => mod.freeVoice.cancel() });
      panel.replaceChildren(el("div.pc-row", {}, el("strong.pc-state", { text: "목소리를 받는 중" }), label, el("span.mm-sp"), stop), bar);
      const tick = setInterval(async () => {
        const s = await mod.freeVoice.state().catch(() => null);
        if (!s?.installing) return;
        label.textContent = `${s.progressMB}/${s.sizeMB}MB`;
        bar.firstChild.style.width = `${Math.round((s.progressMB / s.sizeMB) * 100)}%`;
      }, 600);
      const r = await mod.freeVoice.install(({ mb, totalMB }) => { label.textContent = `${mb}/${totalMB}MB`; bar.firstChild.style.width = `${Math.round((mb / totalMB) * 100)}%`; }).catch((err) => ({ ok: false, error: err?.message ?? String(err) }));
      clearInterval(tick);
      if (r?.ok) start();
      else { panel.replaceChildren(...body()); if (r?.error) panel.prepend(el("p.pc-note.pc-err", { text: r.cancelled ? "받기를 멈췄습니다. 다시 누르면 받은 데부터 이어서 받습니다." : r.error })); }
    });
    panel.replaceChildren(...body());
    return;
  }
  const existing = podFor(lines, pref.a, pref.b);
  if (existing) watch(existing);
  else if (auto) start();
  else watch(null);
}

/** 16비트 PCM WAV 읽기(무료 AI 목소리가 내는 꼴) */
export function readWav(buf) {
  const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  let at = 12, rate = 44100, channels = 1, data = null;
  while (at + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
    const size = v.getUint32(at + 4, true);
    if (id === "fmt ") { channels = v.getUint16(at + 10, true); rate = v.getUint32(at + 12, true); }
    if (id === "data") { data = new Int16Array(v.buffer.slice(at + 8, at + 8 + Math.min(size, v.byteLength - at - 8))); break; }
    at += 8 + size + (size % 2);
  }
  if (!data) throw new Error("음성 데이터를 읽지 못했습니다");
  if (channels > 1) data = data.filter((_, i) => i % channels === 0);
  return { rate, samples: data };
}

export function writeWav(parts, rate) {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
  let o = 44;
  for (const p of parts) { new Int16Array(buf, o, p.length).set(p); o += p.length * 2; }
  return buf;
}

// ---------- 만드는 동안 보이는 화면 ----------
// 1.38.15(사용자 “AI가 뭔가를 생성할 때 인터랙티브함이 있으면 좋겠음”): 블록이 다 올 때까지 무엇을 만드는지 움직이는 그림과 센 개수로 보인다.
// 같은 노드를 계속 써서(updateBuilding) 조각이 올 때마다 움직임이 처음부터 다시 돌지 않게 한다
const BUILD = {
  mindmap: { title: "마인드맵을 그리는 중", unit: "가지", count: (s) => (s.match(/^\s*[-*•+]\s+\S/gm) || []).length },
  quiz: { title: "퀴즈를 내는 중", unit: "문제", count: (s) => (s.match(/^\s*(?:Q|문제)\s*\d*\s*[:.：)]/gim) || []).length },
  cards: { title: "외우기 카드를 만드는 중", unit: "장", count: (s) => (s.match(/^\s*앞\s*[:：]/gm) || []).length },
  script: { title: "팟캐스트 대본을 쓰는 중", unit: "줄", count: (s) => (s.match(/^\s*\**\s*(?:A|B|진행자\s*[12AB]?|[가-힣]{1,4})\s*\**\s*[:：]/gm) || []).length },
  diagram: { title: "도식을 그리는 중", unit: "관계", count: (s) => (s.match(/->|→/g) || []).length },
  timeline: { title: "연표를 그리는 중", unit: "사건", count: (s) => (s.match(/^\s*(?:[-*•+]\s+)?[^|\n]+\|[^|\n]+/gm) || []).length },
  infographic: { title: "인포그래픽을 그리는 중", unit: "칸", count: (s) => (s.match(/^\s*(?:[-*•+]\s+)?(?:제목|요약|숫자|핵심|맺음)\s*[:：]/gm) || []).length },
};
const FENCE_KIND = { ...KIND, 도식: "diagram", diagram: "diagram" };

/** 흘러오는 답에서 아직 닫히지 않은 만들기 블록: { kind, before, inside } 또는 null(도구로 시켰으면 블록이 시작되기 전에도 kind를 준다) */
export function openBlock(text, studio = null) {
  const s = String(text || "");
  const re = /```\s*(마인드맵|퀴즈|카드|대본|연표|인포그래픽|도식|diagram)[^\n]*\n?/g;
  let m, last = null;
  while ((m = re.exec(s))) last = m;
  if (last) {
    const rest = s.slice(last.index + last[0].length);
    if (!rest.includes("```")) return { kind: FENCE_KIND[last[1]], before: s.slice(0, last.index), inside: rest };
    return null;
  }
  const want = TOOL_KIND[studio];
  return want ? { kind: want, before: s, inside: "" } : null;
}

export function buildingNode(kind) {
  const b = BUILD[kind] ?? BUILD.diagram;
  const art = el("div.bd-art.bd-" + kind, { "aria-hidden": "true" });
  const parts = { mindmap: 7, quiz: 3, cards: 3, script: 9, diagram: 5, timeline: 4, infographic: 4 }[kind] ?? 5;
  for (let i = 0; i < parts; i++) { const dot = el("i"); dot.style.setProperty("--i", String(i)); art.append(dot); }
  const node = el("div.bd", { role: "status", "aria-live": "polite", dataset: { kind } }, art,
    el("div.bd-text", {}, el("strong.bd-title", { text: b.title }), el("span.bd-count", { text: "곧 시작합니다" })));
  return node;
}

export function updateBuilding(node, inside) {
  const kind = node.dataset.kind;
  const b = BUILD[kind] ?? BUILD.diagram;
  const n = b.count(inside || "");
  node.querySelector(".bd-count").textContent = n ? `${b.unit === "장" || b.unit === "줄" ? `${n}${b.unit}` : `${b.unit} ${n}개`} 만들었습니다` : "내용을 읽고 짜는 중입니다";
  node.style.setProperty("--n", String(Math.min(n, 40)));
}
