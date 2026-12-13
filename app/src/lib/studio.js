// 문서로 만들기(1.38.15, 사용자 “제미나이 구글 노트북에서 되는 기능도 여기서… 팟캐스트, 마인드 맵”).
// AI 답 속 ```마인드맵·```퀴즈·```카드·```대본 블록을 움직이는 화면으로 그린다. 글자는 모두 텍스트 노드로만 넣는다.
// 맥판 StudioViews.swift와 같은 형식을 읽는다.
import { el } from "./util.js";

/**
 * 도구 목록. needs: voice = 무료 AI 목소리를 받아야 음성까지 만든다, long = 문서가 길면 큰 AI(Gemini·ChatGPT·Claude)가 낫다
 * label은 단추, ask는 대화에 남는 짧은 질문, note는 단추 아래 안내
 */
export const STUDIO_TOOLS = [
  { id: "podcast", label: "팟캐스트", ask: "팟캐스트 만들기", needs: ["voice", "long"], note: "두 사람이 이 문서를 이야기합니다. 음성은 무료 AI 목소리를 받아야 만들 수 있습니다." },
  { id: "mindmap", label: "마인드맵", ask: "마인드맵 만들기", needs: ["long"], note: "가지를 눌러 접고 펴고, 항목을 누르면 그 내용을 이어 묻습니다." },
  { id: "guide", label: "학습 가이드", ask: "학습 가이드 만들기", needs: ["long"], note: "개념 정리와 스스로 확인할 질문을 만듭니다." },
  { id: "briefing", label: "브리핑", ask: "브리핑 문서 만들기", needs: ["long"], note: "처음 보는 사람에게 건넬 핵심 요약입니다." },
  { id: "faq", label: "자주 묻는 질문", ask: "자주 묻는 질문 만들기", needs: ["long"], note: "읽은 사람이 물을 만한 질문과 답입니다." },
  { id: "timeline", label: "연표", ask: "연표 만들기", needs: ["long"], note: "사건과 논의의 흐름을 시기 순으로 봅니다." },
  { id: "quiz", label: "퀴즈", ask: "퀴즈 만들기", needs: ["long"], note: "보기를 누르면 맞았는지와 풀이가 나옵니다." },
  { id: "cards", label: "외우기 카드", ask: "외우기 카드 만들기", needs: ["long"], note: "카드를 눌러 뒤집으며 외웁니다." },
];

const FENCE = /```\s*(마인드맵|퀴즈|카드|대본)[^\n]*\n([\s\S]*?)(?:```|$)/g;

/** 답을 [{ text } | { studio: "mindmap"|"quiz"|"cards"|"script", source }]로 나눈다 */
export function splitStudio(text) {
  const out = [];
  let at = 0;
  for (const m of String(text || "").matchAll(FENCE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ studio: { 마인드맵: "mindmap", 퀴즈: "quiz", 카드: "cards", 대본: "script" }[m[1]], source: m[2] });
    at = m.index + m[0].length;
  }
  if (at < String(text || "").length) out.push({ text: String(text).slice(at) });
  return out;
}

const ask = (question) => window.dispatchEvent(new CustomEvent("folane:studio-ask", { detail: { question } }));
const clean = (s) => String(s || "").replace(/\*\*/g, "").replace(/^[\s>*_-]+|[\s*_]+$/g, "").trim();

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

function mindNode(n, depth, root) {
  const open = depth < 2;
  const li = el("li.mm-li" + (open ? "" : ".mm-closed"));
  const label = el("button.mm-node.mm-d" + Math.min(depth, 3), { type: "button", title: "이 항목을 이어 묻습니다", text: n.label });
  label.addEventListener("click", () => ask(`‘${n.label}’${depth ? `(‘${root.label}’의 한 갈래)` : ""}을 문서 근거로 자세히 설명해 줘`));
  const row = el("div.mm-row", {}, label);
  if (n.kids.length) {
    const t = el("button.mm-toggle", { type: "button", "aria-expanded": String(open), "aria-label": open ? "가지 접기" : "가지 펴기", text: open ? "−" : String(n.kids.length) });
    t.addEventListener("click", () => {
      const now = li.classList.toggle("mm-closed");
      t.setAttribute("aria-expanded", String(!now));
      t.setAttribute("aria-label", now ? "가지 펴기" : "가지 접기");
      t.textContent = now ? String(n.kids.length) : "−";
    });
    row.append(t);
    li.append(row, el("ul.mm-ul", {}, n.kids.map((k) => mindNode(k, depth + 1, root))));
  } else li.append(row);
  return li;
}

export function renderMindMap(src) {
  const root = parseMindMap(src);
  if (!root) return el("pre.dg-src", { text: String(src || "").trim() });
  const tree = () => {
    const t = el("div.mm-scroll", {}, el("ul.mm-ul.mm-top", {}, mindNode(root, 0, root)));
    t.querySelectorAll(".mm-li").forEach((li, k) => li.style.setProperty("--k", String(k)));
    return t;
  };
  const all = (box, closed) => box.querySelectorAll(".mm-li").forEach((li) => {
    const t = li.querySelector(":scope > .mm-row > .mm-toggle");
    if (!t) return;
    li.classList.toggle("mm-closed", closed);
    t.textContent = closed ? String(li.querySelectorAll(":scope > .mm-ul > .mm-li").length) : "−";
    t.setAttribute("aria-expanded", String(!closed));
  });
  const fig = el("figure.mm", {}, tree());
  const big = el("button.mm-tool", { type: "button", text: "크게 보기" });
  big.addEventListener("click", () => {
    const body = tree();
    const close = el("button.btn", { type: "button", text: "닫기" });
    const over = el("div.mm-overlay", { role: "dialog", "aria-label": "마인드맵 크게 보기" },
      el("div.mm-sheet", {}, el("div.mm-sheet-head", {}, el("strong", { text: root.label }),
        el("span.mm-sp"), btn("모두 펴기", () => all(body, false)), btn("모두 접기", () => all(body, true)), close), body));
    const done = () => { over.remove(); document.removeEventListener("keydown", esc, true); };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); done(); } };
    close.addEventListener("click", done);
    over.addEventListener("click", (e) => { if (e.target === over) done(); });
    over.addEventListener("folane:studio-close", done);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("folane:studio-ask", done, { once: true });
    document.body.append(over);
  });
  fig.append(el("div.mm-tools", {}, btn("모두 펴기", () => all(fig, false)), btn("모두 접기", () => all(fig, true)), big));
  return fig;
}

function btn(text, on) {
  const b = el("button.mm-tool", { type: "button", text });
  b.addEventListener("click", on);
  return b;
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

export function renderCards(src, { decorate } = {}) {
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
  return el("figure.fc", {}, face, el("div.fc-nav", {}, prev, count, next));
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

export function renderScript(src, { title = "Folane 팟캐스트" } = {}) {
  const lines = twoSpeakers(parseScript(src));
  if (lines.length < 2) return el("pre.dg-src", { text: String(src || "").trim() });
  const list = el("div.pc-lines", {}, lines.map((l) => el("p.pc-line.pc-" + l.side, {}, el("span.pc-who", { text: l.side === "A" ? "진행자 1" : "진행자 2" }), el("span", { text: l.text }))));
  const panel = el("div.pc-make");
  const fig = el("figure.pc", {}, el("div.pc-head", {}, el("strong", { text: "팟캐스트 대본" }), el("span.pc-meta", { text: `${lines.length}줄 · 약 ${Math.max(1, Math.round(lines.reduce((n, l) => n + l.text.length, 0) / 330))}분` })), list, panel);
  setupPodcast(panel, lines, title);
  return fig;
}

async function loadVoice() {
  try { return await import("./freevoice.js"); } catch { return null; }
}

async function setupPodcast(panel, lines, title) {
  const mod = await loadVoice();
  const st = mod ? await mod.freeVoice.state().catch(() => null) : null;
  if (!mod || !st?.installed) {
    const open = el("button.btn", { type: "button", text: "무료 AI 목소리 받기" });
    open.addEventListener("click", () => window.yeobaek.ai.openSettings?.(null, "speech"));
    panel.replaceChildren(el("p.pc-note", { text: "음성으로 만들려면 무료 AI 목소리(약 410MB, 한 번만 받음)가 있어야 합니다. 받은 뒤에는 인터넷 없이 이 기기에서 만듭니다. 대본은 지금도 읽을 수 있습니다." }), open);
    return;
  }
  const voices = mod.FREE_VOICES;
  const pick = (id, def) => { const s = el("select.pc-voice", { "aria-label": id }); for (const v of voices) s.append(el("option", { value: v.id, text: v.label })); s.value = def; return s; };
  const va = pick("진행자 1 목소리", "F1"), vb = pick("진행자 2 목소리", "M1");
  const make = el("button.btn.primary", { type: "button", text: "음성 만들기" });
  const status = el("span.pc-status");
  const out = el("div.pc-out");
  panel.replaceChildren(el("div.pc-row", {}, el("label", {}, "진행자 1 ", va), el("label", {}, "진행자 2 ", vb)), el("div.pc-row", {}, make, status), out);
  let busy = false;
  make.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    make.disabled = true;
    out.replaceChildren();
    try {
      const pcm = [];
      let rate = 44100;
      for (let i = 0; i < lines.length; i++) {
        status.textContent = `만드는 중 ${i + 1}/${lines.length}`;
        const r = await mod.freeVoice.synthesize(lines[i].text, { voice: lines[i].side === "A" ? va.value : vb.value });
        const w = readWav(r.wav);
        rate = w.rate;
        pcm.push(w.samples, new Int16Array(Math.round(rate * 0.35)));
      }
      const wav = writeWav(pcm, rate);
      const blob = new Blob([wav], { type: "audio/wav" });
      const url = URL.createObjectURL(blob);
      const audio = el("audio.pc-audio", { controls: "", src: url, preload: "metadata" });
      const save = el("button.btn", { type: "button", text: "파일로 저장" });
      save.addEventListener("click", async () => {
        const name = `${String(title).replace(/\.(pdf|hwpx?)$/i, "")} 팟캐스트.wav`;
        if (window.yeobaek.saveBytes) { const r = await window.yeobaek.saveBytes(new Uint8Array(wav), name, "audio/wav"); if (r?.ok) status.textContent = "저장했습니다"; else if (r?.error) status.textContent = `저장하지 못했습니다: ${r.error}`; }
        else { const a = el("a", { href: url, download: name }); document.body.append(a); a.click(); a.remove(); }
      });
      out.replaceChildren(audio, save);
      status.textContent = `${Math.round(pcm.reduce((n, s) => n + s.length, 0) / rate / 60 * 10) / 10}분짜리 음성을 만들었습니다`;
    } catch (err) {
      status.textContent = `만들지 못했습니다: ${err?.message ?? err}`;
    } finally {
      busy = false;
      make.disabled = false;
    }
  });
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
};
const FENCE_KIND = { 마인드맵: "mindmap", 퀴즈: "quiz", 카드: "cards", 대본: "script", 도식: "diagram", diagram: "diagram" };
const STUDIO_FENCE_KIND = { podcast: "script", mindmap: "mindmap", quiz: "quiz", cards: "cards" };

/** 흘러오는 답에서 아직 닫히지 않은 만들기 블록: { kind, before, inside } 또는 null(도구로 시켰으면 블록이 시작되기 전에도 kind를 준다) */
export function openBlock(text, studio = null) {
  const s = String(text || "");
  const re = /```\s*(마인드맵|퀴즈|카드|대본|도식|diagram)[^\n]*\n?/g;
  let m, last = null;
  while ((m = re.exec(s))) last = m;
  if (last) {
    const rest = s.slice(last.index + last[0].length);
    if (!rest.includes("```")) return { kind: FENCE_KIND[last[1]], before: s.slice(0, last.index), inside: rest };
    return null;
  }
  const want = STUDIO_FENCE_KIND[studio];
  return want ? { kind: want, before: s, inside: "" } : null;
}

export function buildingNode(kind) {
  const b = BUILD[kind] ?? BUILD.diagram;
  const art = el("div.bd-art.bd-" + kind, { "aria-hidden": "true" });
  const parts = { mindmap: 7, quiz: 3, cards: 3, script: 9, diagram: 5 }[kind] ?? 5;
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
