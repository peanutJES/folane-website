// AI 요청 도우미(화면 쪽). 키와 실제 요청은 메인 프로세스(ai.js)가 맡고, 여기서는 조각을 받아 요청별로 나눠 준다.
import { el, uuid, iconEl } from "./util.js";
import { splitDiagrams, renderDiagram } from "./diagram.js";
import { splitStudio, renderMindMap, renderQuiz, renderCards, renderScript, renderTimeline, renderInfographic } from "./studio.js";

const handlers = new Map();
let wired = false;

/** thread를 보내고 { id, done, cancel }을 돌려준다. done은 { ok, value | code, error }로 끝난다. */
export function startAI(thread, onDelta) {
  if (!wired) {
    wired = true;
    window.yeobaek.on("ai:delta", ({ requestId, text }) => handlers.get(requestId)?.(text));
  }
  const id = uuid();
  // 원본과 화면 문서가 어긋난 창(쪽 편집 실패)에서는 어떤 경로로도 보내지 않는다. 창마다 문서는 하나다(아스트라 17차)
  if (window.__folaneDocMismatch) return { id, done: Promise.resolve({ ok: false, error: "문서를 닫았다가 다시 연 뒤 물으십시오" }), cancel: () => {} };
  handlers.set(id, onDelta);
  const done = window.yeobaek.ai.ask(id, thread).finally(() => handlers.delete(id));
  return { id, done, cancel: () => window.yeobaek.ai.cancel(id) };
}

/**
 * AI 답 신고(1.29, Microsoft Store 정책 11.16): 공개 저장소의 GitHub 이슈 쓰기 화면을 연다.
 * 문서 글·질문·답은 자동으로 넣지 않는다(이슈는 누구나 볼 수 있다). 어떤 AI였는지만 채운다
 */
export function reportAI(meta = {}) {
  const who = [meta.provider, meta.model].filter(Boolean).join(" · ") || "알 수 없음";
  const body = `어떤 AI: ${who}\n앱 버전: ${meta.version ?? ""}\n\n무엇이 문제였습니까? (부적절한 내용·사실과 다른 내용 등)\n\n⚠ 이 글은 누구나 볼 수 있습니다. 문서 내용이나 개인정보는 붙여 넣지 말고, 필요한 만큼만 설명하십시오.`;
  const url = `https://github.com/peanutJES/folane-releases/issues/new?title=${encodeURIComponent("AI 답 신고")}&labels=ai-report&body=${encodeURIComponent(body)}`;
  window.yeobaek.openExternal(url);
}

/** AI 회사 표시(1.16, 사용자 요청 “어떤 AI를 쓰는지 ChatGPT·Claude·Gemini 아이콘으로”). 내 컴퓨터 AI는 따로 그린 그림 */
const BRAND_ICON = { gemini: "brandGemini", openai: "brandOpenai", chatgpt: "brandOpenai", nano: "brandGemini", anthropic: "brandClaude", xai: "brandGrok", local: "brandLocal", apple: "sparkle" };
export function brandIcon(provider) {
  return iconEl(BRAND_ICON[provider] ?? "sparkle", `brand brand-${provider ?? "none"}`);
}
/** 여러 AI를 함께 쓰면 아이콘을 나란히 보인다(1.21.2 전에는 겹쳐서 옆 단추를 덮었다) */
export function brandIcons(providers) {
  return el("span.brand-stack", {}, providers.map((p) => brandIcon(p)));
}

export const PROVIDER_SHORT = { gemini: "Gemini", openai: "ChatGPT API", chatgpt: "ChatGPT 구독", nano: "기기 안 AI", anthropic: "Claude", xai: "Grok", local: "내 컴퓨터 AI", apple: "Apple Intelligence" };

export function providerLabel(thread) {
  if (!thread) return "AI";
  return `${PROVIDER_SHORT[thread.provider] ?? thread.provider ?? "AI"}${thread.model ? ` · ${thread.model}` : ""}`;
}

/** AI 답을 안전하게 그린다: 글자는 모두 텍스트로 넣고, **굵게**·목록·문단·표·제목만 알아본다. */
export function renderAnswer(text, { width = 300, title, tool = null, auto = false } = {}) {
  const box = el("div.md");
  const decorate = (node) => linkPages(node);
  // 1.38.15 문서로 만들기: ```마인드맵·```퀴즈·```카드·```대본은 움직이는 화면으로(lib/studio.js)
  // 1.38.16: ```연표·```인포그래픽은 그림으로. tool(문서로 만들기로 시킨 일)이 있으면 울타리 없이 온 답도 알아본다, auto면 팟캐스트 음성을 저절로 만든다
  for (const big of splitStudio(String(text || "").replace(/\r/g, ""), tool)) {
    if (big.studio === "mindmap") { box.append(renderMindMap(big.source, { title })); continue; }
    if (big.studio === "quiz") { box.append(renderQuiz(big.source, { decorate })); continue; }
    if (big.studio === "cards") { box.append(renderCards(big.source, { decorate, title })); continue; }
    if (big.studio === "script") { box.append(renderScript(big.source, { title, auto })); continue; }
    if (big.studio === "timeline") { box.append(renderTimeline(big.source, { title, decorate })); continue; }
    if (big.studio === "infographic") { box.append(renderInfographic(big.source, { title })); continue; }
    // ```도식 블록은 상자와 화살표로 그린다(알아볼 수 없으면 글 그대로)
    for (const part of splitDiagrams(big.text)) {
      if (part.diagram) box.append(el("figure.dg", {}, renderDiagram(part.diagram, width)));
      else if (part.source !== undefined) box.append(el("pre.dg-src", { text: part.source.trim() }));
      else renderBlocks(box, part.text);
    }
  }
  linkPages(box);
  return box;
}

/**
 * 답 속 쪽수·근거를 누를 수 있게(1.24, 2026-11-14 사용자 요청 “쪽수와 근거를 볼 수 있게, 누르면 그리로 이동”).
 * ‘222쪽’, ‘222–223쪽’, ‘(222쪽: “본문 구절”)’을 찾아 단추로 바꾼다. 누르면 folane:page-ref 알림(문서 화면이 그 쪽으로 가서 구절을 칠한다)
 */
// 1.38.15: 앞에 《파일 이름》이 붙으면 AI에 첨부한 문서의 쪽이다 → 그 문서를 옆 창에 열고 그리로 간다
const PAGE_REF = /(?:《([^》]{1,160})》\s*)?(\d{1,4})(?:\s*[-–~]\s*\d{1,4})?\s*쪽(?:\s*[:：,]\s*[“"‘']([^”"’']{4,240})[”"’'])?/g;
export function linkPages(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/\d\s*쪽/.test(n.data) && !n.parentElement?.closest(".page-ref, pre, figure")) nodes.push(n);
  for (const node of nodes) {
    const s = node.data;
    const frag = document.createDocumentFragment();
    let at = 0;
    for (const m of s.matchAll(PAGE_REF)) {
      if (m.index > at) frag.append(s.slice(at, m.index));
      const doc = m[1]?.trim() || null;
      // 단추(button)는 글 사이에서 줄바꿈이 안 돼 긴 근거 구절이 따로 떨어져 나온다. 글처럼 흐르게 링크로 둔다(1.40)
      const b = el("a.page-ref", { href: "#", role: "button", draggable: "false", title: doc ? `‘${doc}’을 열어 이 쪽의 근거 구절을 10초 동안 칠합니다` : m[3] ? "이 쪽으로 가서 근거 구절을 10초 동안 칠합니다" : "이 쪽으로 갑니다", text: m[0] });
      b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); window.dispatchEvent(new CustomEvent("folane:page-ref", { detail: { label: m[2], quote: m[3] ?? null, doc } })); });
      b.addEventListener("keydown", (e) => { if (e.key === " ") { e.preventDefault(); b.click(); } });
      frag.append(b);
      at = m.index + m[0].length;
    }
    if (!at) continue;
    if (at < s.length) frag.append(s.slice(at));
    node.replaceWith(frag);
  }
}

/**
 * 답을 줄 단위로 읽어 문단·목록·표·제목·구분선·인용으로 나눈다(1.35.10, 2026-11-26 사용자 “AI가 표로 설명할 때 표가 제대로 반영 안 돼”).
 * 맥판 AnswerText.parse(AIViews.swift)와 같은 규칙. 글은 모두 텍스트 노드로만 넣는다.
 */
const BULLET = /^(\s*)(?:[-*•+]|(\d+)[.)])\s+/;
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const NEXT_Q = /^[>*_]*다음\s*질문[\s*_]*[:：]/;

/** ‘| a | b |’ → ["a", "b"] (\| 는 글자 |) */
export function tableCells(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|").replace(/<br\s*\/?>/gi, "\n"));
}

function isTableStart(lines, i) {
  const head = lines[i], sep = lines[i + 1];
  if (sep == null || !head.includes("|") || !TABLE_SEP.test(sep) || !sep.includes("-")) return false;
  return tableCells(head).length >= 2 && tableCells(sep).length >= 2;
}

/** 답 → 덩어리 목록 [{t:"p"|"h"|"list"|"table"|"hr"|"quote", …}] */
export function parseAnswer(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const out = [];
  let para = null, list = null;
  const flush = () => { para = null; list = null; };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], line = raw.trim();
    if (!line) { flush(); continue; }
    if (NEXT_Q.test(line)) continue;
    if (isTableStart(lines, i)) {
      flush();
      const head = tableCells(lines[i]);
      const align = tableCells(lines[i + 1]).map((c) => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : ""));
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|") && !TABLE_SEP.test(lines[i])) rows.push(tableCells(lines[i++]));
      i--;
      const n = Math.max(head.length, ...rows.map((r) => r.length));
      const pad = (r) => r.concat(Array(n - r.length).fill(""));
      out.push({ t: "table", head: pad(head), rows: rows.map(pad), align: pad(align) });
      continue;
    }
    if (RULE.test(line)) { flush(); out.push({ t: "hr" }); continue; }
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    if (h) { flush(); out.push({ t: "h", text: h[1].replace(/\s+#+$/, "") }); continue; }
    const b = BULLET.exec(raw);
    if (b) {
      const ordered = b[2] != null, depth = Math.min(3, Math.floor(b[1].replace(/\t/g, "  ").length / 2));
      const item = { text: raw.slice(b[0].length).trim(), depth };
      if (list && list.ordered === ordered) list.items.push(item);
      else { para = null; list = { t: "list", ordered, start: ordered ? Number(b[2]) : 1, items: [item] }; out.push(list); }
      continue;
    }
    if (line.startsWith(">")) {
      const q = line.replace(/^>\s?/, "");
      const last = out[out.length - 1];
      if (last?.t === "quote" && !para && !list) last.text += "\n" + q;
      else { flush(); out.push({ t: "quote", text: q }); }
      continue;
    }
    // 목록 바로 아래 들여 쓴 줄은 앞 항목에 잇는다
    if (list && /^\s{2,}/.test(raw)) { const it = list.items[list.items.length - 1]; it.text += "\n" + line; continue; }
    if (para) { para.text += "\n" + line; continue; }
    list = null;
    para = { t: "p", text: line };
    out.push(para);
  }
  return out;
}

function renderBlocks(box, text) {
  for (const blk of parseAnswer(text)) {
    if (blk.t === "p") box.append(inline(el("p"), blk.text));
    else if (blk.t === "h") box.append(inline(el("p.md-h"), blk.text.replace(/^\*\*(.*)\*\*$/, "$1")));
    else if (blk.t === "hr") box.append(el("hr"));
    else if (blk.t === "quote") box.append(inline(el("blockquote"), blk.text));
    else if (blk.t === "list") {
      const list = el(blk.ordered ? "ol" : "ul");
      if (blk.ordered && blk.start !== 1) list.setAttribute("start", String(blk.start));
      for (const it of blk.items) {
        const li = inline(el("li"), it.text);
        if (it.depth) li.style.marginLeft = `${it.depth * 16}px`;
        list.append(li);
      }
      box.append(list);
    } else if (blk.t === "table") {
      const table = el("table"), thead = el("thead"), tbody = el("tbody"), hr = el("tr");
      blk.head.forEach((c, k) => { const th = inline(el("th"), c); if (blk.align[k]) th.style.textAlign = blk.align[k]; hr.append(th); });
      thead.append(hr);
      for (const row of blk.rows) {
        const tr = el("tr");
        row.forEach((c, k) => { const td = inline(el("td"), c); if (blk.align[k]) td.style.textAlign = blk.align[k]; tr.append(td); });
        tbody.append(tr);
      }
      table.append(thead, tbody);
      box.append(el("div.md-table", {}, table));
    }
  }
}

/** 굵게(**…**)·기울임(*…*)·둘 다(***…***) 조각(rail.js richRuns와 같은 규칙) */
export function richRuns(text) {
  const s = String(text ?? ""), out = [];
  const re = /\*\*\*(\S(?:[^*]*?\S)?)\*\*\*|\*\*(\S(?:[^*]*?\S)?)\*\*|\*(\S(?:[^*]*?\S)?)\*/g;
  let at = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > 0 && /[A-Za-z0-9*]/.test(s[m.index - 1])) { re.lastIndex = m.index + 1; continue; }
    if (m.index > at) out.push({ t: s.slice(at, m.index), b: false, i: false });
    if (m[1] != null) out.push({ t: m[1], b: true, i: true });
    else if (m[2] != null) out.push({ t: m[2], b: true, i: false });
    else out.push({ t: m[3], b: false, i: true });
    at = re.lastIndex;
  }
  if (at < s.length) out.push({ t: s.slice(at), b: false, i: false });
  return out.filter((r) => r.t);
}

function inline(node, text) {
  for (const r of richRuns(text)) {
    let n = document.createTextNode(r.t);
    if (r.i) n = el("em", {}, n);
    if (r.b) n = el("strong", {}, n);
    node.append(n);
  }
  return node;
}

/** 내가 보낸 질문도 굵게·기울임을 보인다 */
export function richText(tag, text) { return inline(el(tag), String(text ?? "")); }

/**
 * 입력 칸에서 Ctrl+B·⌘B(굵게)·Ctrl+I·⌘I(기울임): 고른 글을 **…**·*…*로 싸고, 이미 싸여 있으면 푼다.
 * 처리했으면 true(메모 칸 rail.js와 같은 규칙)
 */
export function styleShortcut(e, ta) {
  const mod = e.ctrlKey || e.metaKey;
  const key = /^Key[BI]$/.test(e.code || "") ? e.code.slice(3).toLowerCase() : String(e.key).toLowerCase();
  if (!mod || e.altKey || e.shiftKey || (key !== "b" && key !== "i")) return false;
  e.preventDefault();
  e.stopPropagation();
  const mark = key === "b" ? "**" : "*";
  const v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
  const around = v.slice(a - mark.length, a) === mark && v.slice(b, b + mark.length) === mark && (mark === "**" || (v[a - 2] !== "*" && v[b + 1] !== "*"));
  if (around) { ta.value = v.slice(0, a - mark.length) + v.slice(a, b) + v.slice(b + mark.length); ta.setSelectionRange(a - mark.length, b - mark.length); }
  else if (a === b) { ta.value = v.slice(0, a) + mark + mark + v.slice(b); ta.setSelectionRange(a + mark.length, a + mark.length); }
  else { ta.value = v.slice(0, a) + mark + v.slice(a, b) + mark + v.slice(b); ta.setSelectionRange(a + mark.length, b + mark.length); }
  ta.dispatchEvent(new Event("input"));
  return true;
}

/**
 * AI 답에서 글을 고르면 그 자리에 작은 단추 줄을 띄운다(1.21.27, 사용자 “AI가 답변한 것 중 내가 선택하면 또 묻고 싶을 수 있잖아”).
 * onAsk(고른 글, 미리 정한 질문|null). null이면 직접 물을 수 있게 입력 칸에 넣는다
 */
const SIDE_ASKS = [["더 쉽게", "이 부분을 더 쉬운 말로 풀어 줘"], ["예를 들어", "이 부분을 구체적인 예 하나로 설명해 줘"], ["왜 그런지", "왜 그렇게 말할 수 있는지 근거를 짚어 줘"]];
export function sideAsk(container, onAsk) {
  let bar = null;
  const hide = () => { bar?.remove(); bar = null; };
  const show = () => {
    const sel = window.getSelection();
    const text = sel && !sel.isCollapsed ? sel.toString().replace(/\s+/g, " ").trim() : "";
    const range = text ? sel.getRangeAt(0) : null;
    const host = range && (range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement)?.closest?.(".a");
    if (!text || !host || !container.contains(host) || text.length < 2) { hide(); return; }
    hide();
    const quote = text.length > 300 ? `${text.slice(0, 300)}…` : text;
    const pick = (q) => { hide(); sel.removeAllRanges(); onAsk(quote, q, host); };
    bar = el("div.side-ask.flyout", { role: "toolbar", "aria-label": "고른 부분 묻기" },
      el("button.sa-main", { type: "button", onmousedown: (e) => e.preventDefault(), onclick: () => pick(null) }, iconEl("chatSparkle"), "이 부분 묻기"),
      ...SIDE_ASKS.map(([label, q]) => el("button", { type: "button", onmousedown: (e) => e.preventDefault(), onclick: () => pick(q), text: label })));
    document.body.append(bar);
    const r = range.getBoundingClientRect();
    const w = bar.offsetWidth, h = bar.offsetHeight;
    bar.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8))}px`;
    bar.style.top = `${r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8}px`;
  };
  let timer = 0;
  // 마우스는 손을 뗄 때, 터치·키보드로 고를 때는 고른 범위가 멈추면 띄운다
  container.addEventListener("mouseup", () => setTimeout(show, 0));
  document.addEventListener("selectionchange", () => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!container.isConnected) return; const s = window.getSelection(); if (!s || s.isCollapsed) hide(); else if (matchMedia("(pointer: coarse)").matches) show(); }, 350);
  });
  container.addEventListener("scroll", hide, { passive: true, capture: true });
  document.addEventListener("mousedown", (e) => { if (bar && !bar.contains(e.target)) hide(); });
}
