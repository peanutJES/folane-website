// 글자 도구(1.11, 맥판 Model/TextEdit.swift·Views/ReaderView.swift TextEditBox와 같은 규칙) — 화면 쪽.
// 사용자: “pdf 안 글자를 본문에서 직접 고치고, 글을 새로 넣을 수 있게. 메모 말고 본문 자체에서”.
// - 빈 곳을 누르면 그 자리에 글상자(표시 종류 textbox, 파일에는 FreeText 주석). 끌어 옮기고, 두 번 누르면 다시 고친다.
// - 본문 글자를 누르거나 고른 글의 막대에서 ‘본문 글자 고치기’: 걸친 줄 전체를 고친다(PDF는 한 줄을 글자 조각 하나로 쓰는 일이 많아
//   일부만 걷어 낼 수 없다). 원래 글자를 걷어 내고 새 글을 얹는 일은 메인 프로세스(textedit.js)가 한다. 실행 취소는 지우개와 같은 원본 맞바꿈.
import { pdfjsLib } from "./pdfjs-setup.js";
import { el, uuid, cleanText } from "./lib/util.js";
import { linesFromItems, sampleRect } from "./translate.js";

// 글상자 모양: 안쪽 여백·글자 위 높이·줄 높이(글자 크기 배수). 메인 프로세스 textedit.js의 BOX와 같은 값이어야 한다.
export const BOX = { padX: 4, padY: 3, ascent: 1.0, line: 1.3 };
export const BOX_FONT = `"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", sans-serif`;

// ---------- 글 재기·줄 나누기 ----------

let measureCtx = null;
function widthAt(str, size) {
  measureCtx = measureCtx ?? document.createElement("canvas").getContext("2d");
  measureCtx.font = `${size}px ${BOX_FONT}`;
  return measureCtx.measureText(str).width;
}

/** 폭에 맞춰 줄 나누기(줄 바꿈은 지키고, 빈칸에서 끊되 긴 낱말은 글자마다). 메인 textedit.js wrapText와 같은 규칙 */
export function wrapText(str, maxWidth, widthOf) {
  const out = [];
  for (const para of String(str).split("\n")) {
    const words = para.split(/(\s+)/).filter((w) => w.length);
    let line = "";
    const push = () => { out.push(line.replace(/\s+$/, "")); line = ""; };
    const chars = (w) => { for (const ch of [...w]) { if (line && widthOf(line + ch) > maxWidth) push(); line += ch; } };
    for (const w of words) {
      if (/^\s+$/.test(w)) { if (line) line += w; continue; }
      if (!line) { if (widthOf(w) > maxWidth) chars(w); else line = w; continue; }
      if (widthOf(line + w) <= maxWidth) { line += w; continue; }
      push();
      if (widthOf(w) > maxWidth) chars(w); else line = w;
    }
    out.push(line.replace(/\s+$/, ""));
  }
  return out;
}

// ---------- 서식 있는 글(1.31) ----------
// 사용자: “글자 기능 그 안에서 텍스트를 굵기, 포인트 크기 등 조절할 수 있게”. 글상자 글을 조각(runs)으로 둔다:
// [{ t: 글, b: 굵게(있을 때만), s: 글자 크기 pt(바탕 크기와 다를 때만) }]. 파일에는 /YBRuns(JSON), /Contents는 이어 붙인 글.
// 굵게는 화면·파일 모두 같은 글꼴에 테두리를 덧그려 낸다(줄 나눔이 기기마다 같게). 맥판 RichTextBox와 같은 규칙.
export const BOLD_STROKE = 0.045; // 굵게 테두리 두께(글자 크기 배수). 메인 textedit.js와 같은 값

/** 글상자의 조각들. 조각이 없으면 글 전체를 한 조각으로 */
export function runsOf(m) {
  return Array.isArray(m?.runs) && m.runs.length ? m.runs : [{ t: m?.content || "" }];
}
export const plainOfRuns = (runs) => runs.map((r) => r.t).join("");

/** 같은 꼴 조각 합치기, 빈 조각·바탕 크기와 같은 s 빼기. 모두 바탕 꼴이면 null(서식 없음) */
export function tidyRuns(runs, base) {
  const out = [];
  for (const r of runs) {
    if (!r.t) continue;
    const b = !!r.b, sz = r.s && Math.abs(r.s - base) > 0.01 ? Math.round(r.s * 10) / 10 : null;
    const last = out[out.length - 1];
    if (last && !!last.b === b && (last.s ?? null) === sz) { last.t += r.t; continue; }
    out.push({ t: r.t, ...(b ? { b: true } : {}), ...(sz ? { s: sz } : {}) });
  }
  // 앞뒤 빈칸·줄 바꿈은 지운다(예전처럼 trim)
  while (out.length && !out[0].t.replace(/^\s+/, "")) out.shift();
  if (out.length) out[0].t = out[0].t.replace(/^\s+/, "");
  while (out.length && !out[out.length - 1].t.replace(/\s+$/, "")) out.pop();
  if (out.length) out[out.length - 1].t = out[out.length - 1].t.replace(/\s+$/, "");
  if (!out.length) return [];
  return out.some((r) => r.b || r.s) ? out : null;
}

/**
 * 조각들을 폭에 맞춰 줄로 나눈다(줄 바꿈은 지키고, 빈칸에서 끊되 긴 낱말은 글자마다).
 * widthOf(글, 크기) → 폭. 돌려주는 줄: { segs: [{ t, b, s, x }], size(그 줄 가장 큰 글자), width }
 * 메인 textedit.js layoutRuns와 같은 규칙
 */
export function layoutRuns(runs, base, maxWidth, widthOf) {
  const tokens = [];
  for (const r of runs) {
    const st = { b: !!r.b, s: r.s || base };
    for (const piece of String(r.t).split(/(\n|[^\S\n]+)/)) if (piece) tokens.push({ t: piece, ...st });
  }
  const lines = [];
  let cur = { segs: [], width: 0 };
  const push = () => {
    while (cur.segs.length && /^\s+$/.test(cur.segs[cur.segs.length - 1].t)) cur.width -= cur.segs.pop().w;
    cur.size = cur.segs.length ? Math.max(...cur.segs.map((g) => g.s)) : base;
    lines.push(cur);
    cur = { segs: [], width: 0 };
  };
  const add = (t, st) => { const w = widthOf(t, st.s); cur.segs.push({ t, b: st.b, s: st.s, x: cur.width, w }); cur.width += w; };
  for (const tk of tokens) {
    if (tk.t === "\n") { push(); continue; }
    if (/^\s+$/.test(tk.t)) { if (cur.segs.length) add(tk.t, tk); continue; }
    const w = widthOf(tk.t, tk.s);
    if (cur.width + w <= maxWidth || !cur.segs.length && w <= maxWidth) { add(tk.t, tk); continue; }
    if (cur.segs.length) push();
    if (w <= maxWidth) { add(tk.t, tk); continue; }
    for (const ch of [...tk.t]) { if (cur.segs.length && cur.width + widthOf(ch, tk.s) > maxWidth) push(); add(ch, tk); }
  }
  push();
  return lines;
}

/** 줄들의 글자 위치(글상자 위에서 잰 거리)와 전체 높이 */
export function lineTops(lines) {
  let y = BOX.padY;
  const base = lines.map((l) => { const b = y + BOX.ascent * l.size; y += BOX.line * l.size; return b; });
  return { base, height: y + BOX.padY };
}

/** 글상자 크기: 글 폭 + 여백(오른쪽은 쪽 끝 18pt 안에서 줄을 바꾼다). 맥판 textBoxBounds와 같은 꼴 */
function boxRect(runs, size, topLeft, pageRight) {
  const maxWidth = Math.max(60, pageRight - topLeft[0] - 18) - 2 * BOX.padX;
  const lines = layoutRuns(runs, size, maxWidth, widthAt);
  const w = Math.ceil(Math.max(...lines.map((l) => l.width), size)) + 2 * BOX.padX;
  const h = Math.ceil(lineTops(lines).height);
  return [topLeft[0], topLeft[1] - h, topLeft[0] + w, topLeft[1]].map((v) => Math.round(v * 100) / 100);
}

/** 쪽 그림(SVG)에 글상자 글을 그린다. add(tag, attrs) → 요소, b: 뷰포트 사각형 {x, y, w, h} */
export function drawTextBox(add, m, b) {
  const size = m.size || 12;
  // b는 화면 좌표(쪽 pt와 같은 배율)라 그대로 pt로 쓴다
  const lines = layoutRuns(runsOf(m), size, Math.max(10, b.w - 2 * BOX.padX + 0.5), widthAt);
  const { base } = lineTops(lines);
  const t = add("text", { "font-size": size, "font-family": BOX_FONT, fill: "#000", style: "white-space: pre", class: "yb-textbox" });
  lines.forEach((line, i) => {
    for (const g of line.segs) {
      const span = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
      span.setAttribute("x", String(b.x + BOX.padX + g.x));
      span.setAttribute("y", String(b.y + base[i]));
      if (g.s !== size) span.setAttribute("font-size", String(g.s));
      if (g.b) { span.setAttribute("stroke", "#000"); span.setAttribute("stroke-width", String(g.s * BOLD_STROKE)); span.setAttribute("stroke-linejoin", "round"); }
      span.textContent = g.t;
      t.append(span);
    }
  });
}

// ---------- 쪽 글줄 ----------

/** 그 쪽의 글줄(PDF 좌표). 문서가 바뀌면(본문 고치기·지우개) 새로 읽는다 */
async function pageLines(reader, index) {
  if (reader.lineCache?.pdf !== reader.pdf) reader.lineCache = { pdf: reader.pdf, map: new Map() };
  const cache = reader.lineCache.map;
  if (!cache.has(index)) {
    const page = await reader.pdf.getPage(index + 1);
    const tc = await page.getTextContent();
    cache.set(index, linesFromItems(tc.items, { gap: 1.5 }).map((l) => ({ ...l, base: l.y0 + 0.22 * l.size })));
  }
  return cache.get(index);
}

/** 누른 자리 둘레 본문 글자 크기(가운데값). 없으면 null. 맥판 nearbyTextSize와 같은 범위 */
async function nearbyTextSize(reader, index, [x, y]) {
  const sizes = (await pageLines(reader, index))
    .filter((l) => l.x1 > x - 200 && l.x0 < x + 200 && l.y1 > y - 80 && l.y0 < y + 80 && l.size > 3)
    .map((l) => l.size).sort((a, b) => a - b);
  if (!sizes.length) return null;
  return Math.max(7, Math.min(28, sizes[Math.floor(sizes.length / 2)]));
}

const median = (xs) => { const v = [...xs].sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };

// ---------- 시작 ----------

/** 빈 곳: 그 자리에 새 글상자. 글자 크기는 둘레 본문을 따른다 */
export async function beginNewTextBox(reader, index, point) {
  if (reader.textEditBusy) return;
  const size = (await nearbyTextSize(reader, index, point)) ?? 12;
  const rect = [point[0], point[1] - size * 1.4, point[0] + Math.max(120, size * 12), point[1] + size * 0.2];
  open(reader, { mode: "new", page: index, point, rect, text: "", size });
}

/** 글상자 다시 고치기 */
export function beginEditTextBox(reader, id) {
  const m = reader.mark(id);
  if (!m || m.kind !== "textbox" || reader.textEditBusy) return;
  open(reader, { mode: "box", id, page: m.page, rect: m.rect, text: m.content || "", size: m.size || 12, runs: m.runs ?? null });
}

/** 본문: 고른 글(selectionInfo 꼴 { text, parts })이 걸친 줄 전체를 편집 칸으로 */
export async function beginBodyEdit(reader, info) {
  if (reader.textEditBusy || !info?.parts?.length) return;
  // 고른 글의 쪽 번호는 고른 때의 쪽 차례다. 그 뒤 쪽 차례가 바뀌었거나 줄을 읽는 사이 바뀌면 열지 않는다(아스트라 28차)
  const gen = reader.orderGen ?? 0;
  if (info.gen != null && info.gen !== gen) { reader.toast?.("페이지가 바뀌어 고치지 않았습니다. 다시 고르십시오"); return; }
  const part = info.parts[0];
  const lines = await pageLines(reader, part.page);
  if ((reader.orderGen ?? 0) !== gen) return;
  const picked = [];
  for (const r of part.rects) {
    for (const l of lines) {
      const ov = Math.min(l.y1, r[3]) - Math.max(l.y0, r[1]);
      if (ov <= 0.5 * Math.min(l.y1 - l.y0, r[3] - r[1])) continue;
      if (Math.min(l.x1, r[2]) - Math.max(l.x0, r[0]) <= 0) continue;
      if (!picked.includes(l) && l.text.trim()) picked.push(l);
    }
  }
  startBody(reader, part.page, picked, part.rects, info.text, gen);
}

function startBody(reader, page, picked, fallbackRects, fallbackText, gen) {
  let rect, text, size, pitch = null;
  if (picked.length) {
    picked.sort((a, b) => b.base - a.base || a.x0 - b.x0);
    text = picked.map((l) => cleanText(l.text)).join(" ");
    rect = [Math.min(...picked.map((l) => l.x0)), Math.min(...picked.map((l) => l.y0)), Math.max(...picked.map((l) => l.x1)), Math.max(...picked.map((l) => l.y1))];
    size = Math.max(6, median(picked.map((l) => l.size)));
    if (picked.length >= 2) pitch = (picked[0].base - picked[picked.length - 1].base) / (picked.length - 1);
  } else {
    // 글줄을 못 찾았으면 고른 자리 그대로(맥판도 같다)
    text = cleanText(fallbackText);
    const rs = fallbackRects;
    rect = [Math.min(...rs.map((r) => r[0])), Math.min(...rs.map((r) => r[1])), Math.max(...rs.map((r) => r[2])), Math.max(...rs.map((r) => r[3]))];
    size = Math.max(6, Math.min(...rs.map((r) => r[3] - r[1])) / 1.2);
  }
  if (!text || rect[2] - rect[0] <= 1 || rect[3] - rect[1] <= 1) return;
  reader.hideBar();
  reader.clearSelection();
  // 고치기를 시작한 때의 쪽 차례를 적어 둔다: 그사이 쪽 차례가 바뀌면 page 번호가 다른 쪽을 가리킨다(아스트라 27·28차)
  open(reader, { mode: "body", page, rect, text, original: text, size, pitch, gen });
}

/**
 * 글자 도구로 누른 곳(화면 좌표): 글상자면 고치기, 본문 글자 위면 그 줄 고치기, 빈 곳이면 새 글상자.
 * 맥판 textToolClick과 같은 차례.
 */
export async function textToolClick(reader, x, y) {
  const hit = reader.hitTest(x, y);
  if (hit?.kind === "textbox") { beginEditTextBox(reader, hit.id); return; }
  const page = reader.pageAt(x, y, true);
  if (page < 0) return;
  // 누른 때의 쪽 차례. 줄을 읽는 사이 바뀌면 열지 않는다(아스트라 28·29차)
  const gen = reader.orderGen ?? 0;
  const p = reader.clientToPdf(page, x, y);
  const line = (await pageLines(reader, page)).find((l) => l.text.trim() && p[0] >= l.x0 - 2 && p[0] <= l.x1 + 2 && p[1] >= l.y0 - 2 && p[1] <= l.y1 + 2);
  if ((reader.orderGen ?? 0) !== gen) return;
  if (line) startBody(reader, page, [line], [], "", gen);
  else await beginNewTextBox(reader, page, p);
}

// ---------- 편집 칸 ----------

/** 쪽 위 그 자리에 편집 칸을 띄우고 키 초점을 준다(초점이 없으면 친 글자가 한 글자 단축키로 가 도구가 바뀐다) */
function open(reader, state) {
  if (reader.textEdit) commitTextEdit(reader);
  reader.hideBar();
  const body = state.mode === "body";
  // 글상자는 서식(굵게·글자 크기)을 고를 수 있는 칸(1.31), 본문 고치기는 한 줄 입력
  const input = body
    ? el("input.textedit-input", { type: "text", spellcheck: "false", "aria-label": "본문 글자 고치기" })
    : el("div.textedit-input.textedit-rich", { contenteditable: "true", spellcheck: "false", role: "textbox", "aria-multiline": "true", "aria-label": "글상자" });
  if (body) input.value = state.text;
  else fillRich(input, state.runs ?? [{ t: state.text }], state.size);
  const done = () => commitTextEdit(reader);
  const cancel = () => cancelTextEdit(reader);
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    // 한글 조합 중의 Enter는 글자를 마치는 키라 완료로 받지 않는다
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") { e.preventDefault(); cancel(); return; }
    if (e.key === "Enter" && (body || e.ctrlKey || e.metaKey)) { e.preventDefault(); done(); return; }
    if (!body && e.key === "Enter") { e.preventDefault(); document.execCommand("insertLineBreak"); fitInput(reader); return; }
    if (!body && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "b") { e.preventDefault(); toggleBold(reader); }
  });
  input.addEventListener("input", () => { fitInput(reader); syncFormatBar(reader); });
  if (!body) {
    // 붙여 넣은 글은 서식 없이(다른 곳의 글꼴·색이 따라오지 않게)
    input.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData?.getData("text/plain") ?? "").replace(/\r/g, "")); });
    document.addEventListener("selectionchange", reader.textEditSelWatch = () => syncFormatBar(reader));
  }
  const bar = body ? null : formatBar(reader);
  const card = el("div.textedit-card.flyout", { onmousedown: (e) => e.stopPropagation() },
    bar,
    input,
    el("div.textedit-row", {},
      el("span.textedit-hint", { text: body ? "본문 글자 고치기 · ↩ 완료 · Esc 그만두기" : "글상자 · Ctrl+↩ 완료 · Esc 그만두기" }),
      el("button.btn.small", { type: "button", text: "그만두기", onclick: cancel }),
      el("button.btn.small.primary", { type: "button", text: "완료", onclick: done })));
  // 밖을 누르면 고친 내용으로 마친다(맥판과 같다). 쪽 위를 누른 것이면 그 누름은 여기서 끝낸다(새 글상자·글 고르기로 이어지지 않게).
  const outside = (e) => {
    if (card.contains(e.target)) return;
    if (reader.stage.contains(e.target)) { e.preventDefault(); e.stopPropagation(); }
    done();
  };
  document.addEventListener("pointerdown", outside, true);
  reader.textEdit = { ...state, input, card, outside, bar };
  reader.floatLayer.append(card);
  positionTextEdit(reader);
  if (state.mode === "box") reader.drawPage(state.page); // 고치는 동안 쪽의 그 글상자 글은 감춘다
  requestAnimationFrame(() => { input.focus(); caretToEnd(input); syncFormatBar(reader); });
  input.focus();
}

// ---------- 서식 칸(1.31) ----------

const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48];

function caretToEnd(input) {
  if (input.setSelectionRange) { input.setSelectionRange(input.value.length, input.value.length); return; }
  const r = document.createRange();
  r.selectNodeContents(input);
  r.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

/** 조각들을 편집 칸에 채운다. 크기는 바탕 크기에 견준 em이라 쪽 확대와 함께 바뀐다 */
function fillRich(div, runs, base) {
  div.replaceChildren();
  for (const r of runs) {
    const parts = String(r.t).split("\n");
    parts.forEach((part, i) => {
      if (i > 0) div.append(document.createElement("br"));
      if (!part) return;
      if (!r.b && !(r.s && r.s !== base)) { div.append(document.createTextNode(part)); return; }
      let node = document.createTextNode(part);
      if (r.s && r.s !== base) { const sp = el("span", { "data-s": String(r.s) }); sp.style.fontSize = `${r.s / base}em`; sp.append(node); node = sp; }
      if (r.b) { const b = document.createElement("b"); b.append(node); node = b; }
      div.append(node);
    });
  }
}

/** 편집 칸 → 조각들(굵게·크기). 줄 바꿈은 \n */
function readRich(root, base) {
  const runs = [];
  const walk = (node, st) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { if (c.data) runs.push({ t: c.data.replace(/\u00a0/g, " "), ...st }); continue; }
      if (c.nodeType !== 1) continue;
      if (c.tagName === "BR") { runs.push({ t: "\n", ...st }); continue; }
      const ns = { ...st };
      const fw = c.style?.fontWeight;
      if (c.tagName === "B" || c.tagName === "STRONG" || fw === "bold" || Number(fw) >= 600) ns.b = true;
      if (fw === "normal" || (fw && Number(fw) < 600 && Number(fw) > 0)) ns.b = false;
      if (c.dataset?.s) ns.s = Number(c.dataset.s);
      const block = c.tagName === "DIV" || c.tagName === "P";
      if (block && runs.length && !runs[runs.length - 1].t.endsWith("\n")) runs.push({ t: "\n", ...st });
      walk(c, ns);
    }
  };
  walk(root, { b: false, s: base });
  return runs;
}

function formatBar(reader) {
  const bold = el("button.btn.small.textedit-b", { type: "button", title: "굵게 (Ctrl+B)", "aria-label": "굵게", "aria-pressed": "false", text: "B", onmousedown: (e) => e.preventDefault(), onclick: () => toggleBold(reader) });
  const size = el("select.textedit-size", { "aria-label": "글자 크기(pt)", title: "글자 크기(pt). 고른 글이 없으면 글상자 전체" },
    SIZES.map((n) => el("option", { value: String(n), text: `${n}pt` })));
  size.addEventListener("change", () => { applySize(reader, Number(size.value)); });
  const step = (d) => el("button.btn.small", { type: "button", text: d > 0 ? "A+" : "A−", title: d > 0 ? "글자 크게" : "글자 작게", "aria-label": d > 0 ? "글자 크게" : "글자 작게",
    onmousedown: (e) => e.preventDefault(), onclick: () => { const cur = currentSize(reader); const next = d > 0 ? SIZES.find((n) => n > cur + 0.01) ?? cur + 4 : [...SIZES].reverse().find((n) => n < cur - 0.01) ?? Math.max(6, cur - 1); applySize(reader, next); } });
  return el("div.textedit-fmt", { role: "toolbar", "aria-label": "글자 서식" }, bold, step(-1), size, step(1), el("span.textedit-hint", { text: "글을 고른 뒤 바꿉니다. 고른 글이 없으면 글상자 전체" }));
}

/** 고른 자리(없으면 글 끝)의 글자 크기 pt */
function currentSize(reader) {
  const e = reader.textEdit;
  const sel = getSelection();
  let n = sel.rangeCount && e.input.contains(sel.anchorNode) ? sel.anchorNode : null;
  if (n?.nodeType === 3) n = n.parentElement;
  while (n && n !== e.input) { if (n.dataset?.s) return Number(n.dataset.s); n = n.parentElement; }
  return e.size;
}

function selectionInside(reader) {
  const sel = getSelection();
  return sel.rangeCount > 0 && reader.textEdit.input.contains(sel.anchorNode) && reader.textEdit.input.contains(sel.focusNode) ? sel : null;
}

function toggleBold(reader) {
  const e = reader.textEdit;
  if (!e?.bar) return;
  e.input.focus();
  const sel = selectionInside(reader);
  if (sel && sel.isCollapsed) {
    // 고른 글이 없으면 글상자 전체를 굵게/보통으로
    const all = readRich(e.input, e.size);
    const on = !all.filter((r) => r.t.trim()).every((r) => r.b);
    fillRich(e.input, all.map((r) => ({ ...r, b: on })), e.size);
    caretToEnd(e.input);
  } else {
    document.execCommand("styleWithCSS", false, false);
    document.execCommand("bold");
  }
  fitInput(reader);
  syncFormatBar(reader);
}

function applySize(reader, pt) {
  const e = reader.textEdit;
  if (!e?.bar || !(pt > 0)) return;
  e.input.focus();
  const sel = selectionInside(reader);
  if (!sel || sel.isCollapsed) {
    // 고른 글이 없으면 글상자 전체 크기(바탕 크기)를 바꾼다. 따로 정한 크기는 지운다
    const all = readRich(e.input, e.size);
    e.size = pt;
    fillRich(e.input, all.map((r) => ({ t: r.t, b: r.b })), pt);
    positionTextEdit(reader);
    caretToEnd(e.input);
  } else {
    document.execCommand("styleWithCSS", false, false);
    document.execCommand("fontSize", false, "7");
    for (const f of e.input.querySelectorAll('font[size="7"]')) {
      const sp = el("span", { "data-s": String(pt) });
      sp.style.fontSize = `${pt / e.size}em`;
      // 안쪽에 남은 다른 크기는 새 크기로 덮는다
      for (const inner of f.querySelectorAll("[data-s]")) { inner.removeAttribute("data-s"); inner.style.fontSize = ""; }
      sp.append(...f.childNodes);
      f.replaceWith(sp);
    }
  }
  fitInput(reader);
  syncFormatBar(reader);
}

function syncFormatBar(reader) {
  const e = reader.textEdit;
  if (!e?.bar) return;
  const [bold, , size] = e.bar.children;
  let on = false;
  try { on = document.queryCommandState("bold"); } catch { /* 이번만 */ }
  bold.setAttribute("aria-pressed", String(on));
  bold.classList.toggle("on", on);
  const cur = Math.round(currentSize(reader) * 10) / 10;
  if (![...size.options].some((o) => Number(o.value) === cur)) size.append(el("option", { value: String(cur), text: `${cur}pt` }));
  size.value = String(cur);
}

/** 쪽을 움직이거나 확대하면 편집 칸도 따라간다(reader.relayout이 부른다) */
export function positionTextEdit(reader) {
  const e = reader.textEdit;
  if (!e) return;
  const r = reader.pdfRectToClient(e.page, e.rect);
  const pv = reader.pageView(e.page);
  const vp = reader.baseViewport(e.page);
  if (!r || !pv?.div || !vp) { e.card.style.display = "none"; return; }
  e.card.style.display = "";
  const stage = reader.stage.getBoundingClientRect();
  const pxPerPt = pv.div.getBoundingClientRect().width / vp.width;
  const fontPx = Math.max(9, e.size * pxPerPt);
  e.input.style.fontSize = `${fontPx}px`;
  e.input.style.fontFamily = BOX_FONT;
  e.input.style.width = `${Math.max(r.right - r.left, 220)}px`;
  e.minHeight = Math.max(r.bottom - r.top, fontPx * 1.6);
  e.card.style.left = `${r.left - stage.left - 8}px`;
  e.card.style.top = `${r.top - stage.top - 8}px`;
  fitInput(reader);
}

function fitInput(reader) {
  const e = reader.textEdit;
  if (!e || e.mode === "body") return;
  e.input.style.height = "auto";
  e.input.style.height = `${Math.max(e.minHeight ?? 0, e.input.scrollHeight + 2)}px`;
}

function finish(reader) {
  const e = reader.textEdit;
  if (!e) return null;
  reader.textEdit = null;
  document.removeEventListener("pointerdown", e.outside, true);
  if (reader.textEditSelWatch) { document.removeEventListener("selectionchange", reader.textEditSelWatch); reader.textEditSelWatch = null; }
  e.card.remove();
  if (e.mode === "box") reader.drawPage(e.page);
  reader.container.focus({ preventScroll: true });
  return e;
}

export function cancelTextEdit(reader) {
  finish(reader);
}

/** 완료: 새 글상자 넣기 / 글상자 고치기(비우면 지운다) / 본문 고치기 */
export function commitTextEdit(reader) {
  const e = finish(reader);
  if (!e) return;
  let clean, runs = null;
  if (e.mode === "body") clean = e.input.value.trim();
  else {
    const raw = readRich(e.input, e.size);
    const tidy = tidyRuns(raw, e.size);
    runs = tidy?.length ? tidy : null;
    clean = runs ? plainOfRuns(runs) : plainOfRuns(raw).trim();
  }
  const runsFor = (text) => runs ?? [{ t: text }];
  if (e.mode === "new") {
    if (!clean) return;
    const vp = reader.pageView(e.page)?.pdfPage?.view ?? [0, 0, 612, 792];
    const m = reader.addMark({
      id: uuid(), kind: "textbox", color: [0, 0, 0], text: null, memo: "", lookup: null, ai: null,
      parts: [], paths: [], width: 2, page: e.page, point: null,
      rect: boxRect(runsFor(clean), e.size, e.point, vp[2]), content: clean, size: e.size, ...(runs ? { runs } : {}),
    });
    reader.setTool("select");
    reader.selectMark(m.id);
  } else if (e.mode === "box") {
    const m = reader.mark(e.id);
    if (!m) return;
    if (!clean) { reader.remove(e.id); return; }
    if (clean === m.content && JSON.stringify(runs) === JSON.stringify(m.runs ?? null) && e.size === (m.size || 12)) return;
    const vp = reader.pageView(m.page)?.pdfPage?.view ?? [0, 0, 612, 792];
    const topLeft = [Math.min(m.rect[0], m.rect[2]), Math.max(m.rect[1], m.rect[3])];
    // 글상자 고치기(실행 취소 한 번)
    reader.change(() => {
      m.content = clean;
      m.size = e.size;
      if (runs) m.runs = runs; else delete m.runs;
      m.rect = boxRect(runsFor(clean), e.size, topLeft, vp[2]);
    });
  } else if (e.mode === "body") {
    if (!clean || clean === e.original) return;
    return rewriteBody(reader, e, clean);
  }
}

// ---------- 본문 고치기 ----------

/** 고칠 자리의 배경색·글자색을 쪽 그림에서 잰다(스캔 쪽이면 메인이 이 색으로 칠해 덮는다) */
async function sampleAt(reader, index, rect) {
  try {
    const page = await reader.pdf.getPage(index + 1);
    const vp = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.DISABLE }).promise;
    const [ax, ay] = vp.convertToViewportPoint(rect[0] - 1.5, rect[1] - 1.5);
    const [bx, by] = vp.convertToViewportPoint(rect[2] + 1.5, rect[3] + 1.5);
    return sampleRect(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height,
      [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]);
  } catch {
    return null;
  }
}

async function rewriteBody(reader, e, text) {
  reader.textEditBusy = true;
  reader.textEditError = null;
  const capsule = el("div.textedit-busy.flyout", { role: "status" }, el("span.spinner"), el("span", { text: "글자를 고치는 중…" }));
  reader.floatLayer.append(capsule);
  try {
    // 쪽 작업·PDF로 저장이 끝난 뒤에 원본을 고친다: 그사이 원본이 바뀌면 고친 글자가 사라진다(아스트라 26차)
    if (!(await reader.settled())) throw new Error("문서를 닫았다가 다시 여십시오");
    // 그사이 쪽 차례가 바뀌었으면 고치지 않는다(아스트라 27차)
    if ((reader.orderGen ?? 0) !== (e.gen ?? 0)) throw new Error("페이지가 바뀌어 고치지 않았습니다. 다시 고치십시오");
    // 원본에 쓰는 동안은 쪽 작업으로 친다: PDF로 저장·쪽 편집·자동 저장이 끼어들지 않는다
    reader.hostEditing = (reader.hostEditing ?? 0) + 1;
    try {
      const sample = await sampleAt(reader, e.page, e.rect);
      const r = await window.yeobaek.rewriteText({ page: e.page, rect: e.rect, text, original: e.original, fontSize: e.size, pitch: e.pitch, sample });
      if (!r?.ok) {
        reader.textEditError = `글자를 고치지 못했습니다: ${r?.error ?? "알 수 없는 오류"}`;
        reader.toast(reader.textEditError);
        return;
      }
      reader.lastRewrite = r.info;
      // 글자 고치기(실행 취소 한 번 = 고치기 전 원본으로 맞바꿈). 화면에 들이지 못하면 원본도 되돌린다
      await reader.installHostEdit(r);
    } finally {
      reader.hostEditing--;
    }
  } catch (err) {
    reader.textEditError = `글자를 고치지 못했습니다: ${err?.message ?? err}`;
    reader.toast(reader.textEditError);
  } finally {
    capsule.remove();
    reader.textEditBusy = false;
  }
}

// ---------- 글상자 옮기기 ----------

/** 글상자: 끌면 옮긴다(놓을 때 실행 취소 한 번 — 글상자 옮기기). 두 번 누르면 고친다. */
export function beginTextBoxDrag(reader, e, hit) {
  e.preventDefault();
  if (e.detail >= 2) { beginEditTextBox(reader, hit.id); return true; }
  const page = hit.page;
  const start = reader.clientToPdf(page, e.clientX, e.clientY);
  const orig = [...hit.rect];
  const before = reader.holdSnapshot();
  let moved = false;
  reader.selectedId = hit.id;
  const move = (ev) => {
    if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
    if (!moved) { moved = true; reader.hideBar(); }
    const p = reader.clientToPdf(page, ev.clientX, ev.clientY);
    const dx = p[0] - start[0], dy = p[1] - start[1];
    hit.rect = [orig[0] + dx, orig[1] + dy, orig[2] + dx, orig[3] + dy].map((v) => Math.round(v * 100) / 100);
    reader.drawPage(page);
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    if (moved) {
      if (reader.pushHeld(before)) reader.redoStack = [];
      reader.changed();
    }
    reader.selectMark(hit.id);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  return true;
}
