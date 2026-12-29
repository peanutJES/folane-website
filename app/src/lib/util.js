// 작은 도우미들
import { icon } from "../icons.js";

/** el("div.card", {onclick}, child, ...) 식으로 요소를 만든다. */
export function el(spec, attrs = {}, ...children) {
  const [tag, ...classes] = spec.split(".");
  const node = document.createElement(tag || "div");
  if (classes.length) node.className = classes.join(" ");
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2), value);
    else if (key === "html") node.innerHTML = value;
    else if (key === "text") node.textContent = value;
    else if (key === "style" && typeof value === "object") Object.assign(node.style, value);
    else if (key === "dataset") Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** PDF 사각형 → 뷰포트 좌표 [x1, y1, x2, y2]. pdf.js 6에는 convertToViewportRectangle이 없다 */
export function viewportRect(vp, r) {
  const [ax, ay] = vp.convertToViewportPoint(r[0], r[1]);
  const [bx, by] = vp.convertToViewportPoint(r[2], r[3]);
  return [ax, ay, bx, by];
}

export function iconEl(name, cls = "") {
  // 옵시디언(1.26): 옵시디언 공식 앱 아이콘 그림을 그대로 쓴다(Fluent 아이콘 묶음에 없고, 상표 그림은 고치지 않는다)
  // 노션(1.37): Folane이 직접 그린 표시(흰 종이 위 굵은 N, 공식 로고 아님)
  if (name === "notion") return el(`span.icon.notion-icon${cls ? "." + cls : ""}`, {}, el("img", { src: "assets/notion-mark.svg", alt: "", width: 20, height: 20, draggable: "false" }));
  if (name === "obsidian") return el(`span.icon.ob-icon${cls ? "." + cls : ""}`, {}, el("img", { src: "assets/obsidian.svg", alt: "", width: 20, height: 20, draggable: "false" }));
  return el(`span.icon${cls ? "." + cls : ""}`, { html: icon(name) });
}

/** 아이콘 버튼. title은 툴팁과 화면 읽기 이름으로 같이 쓴다. */
export function iconButton(name, title, onclick, extra = {}) {
  return el("button.icon-btn", { type: "button", title, "aria-label": title, onclick, ...extra }, iconEl(name));
}

export function debounce(fn, ms) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(...args); }, ms);
  };
  wrapped.flush = (...args) => {
    if (timer) { clearTimeout(timer); timer = null; fn(...args); }
  };
  wrapped.pending = () => timer !== null;
  wrapped.cancel = () => { clearTimeout(timer); timer = null; };
  return wrapped;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function uuid() {
  return crypto.randomUUID().toUpperCase();
}

export function cleanText(s) {
  return (s || "").split(/\s+/).filter(Boolean).join(" ");
}

export function store(key, fallback) {
  try {
    const v = localStorage.getItem(`yeobaek.${key}`);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

export function save(key, value) {
  try { localStorage.setItem(`yeobaek.${key}`, JSON.stringify(value)); } catch { /* 무시 */ }
}

// 자간을 벌린 PDF는 ‘합 목 적 성’처럼 글자마다 띄어 읽힌다. 한글·한자 낱자만 띄어져 있으면 붙인다(끝의 조사 하나는 허용). 맥판 TermText와 같은 규칙.
const HANGUL_CJK = /^[\uAC00-\uD7A3\u3130-\u318F\u4E00-\u9FFF]+$/;
export function joinSpacedLetters(s) {
  const tokens = String(s ?? "").split(" ").filter(Boolean);
  if (tokens.length < 2 || !tokens.every((t) => HANGUL_CJK.test(t))) return s;
  const singles = tokens.filter((t) => [...t].length === 1).length;
  const ok = singles === tokens.length || (tokens.length >= 3 && singles === tokens.length - 1 && [...tokens.at(-1)].length <= 2);
  return ok ? tokens.join("") : s;
}

/** 화면·AI·찾아보기에 쓰는 낱말 */
export function termText(raw) {
  return joinSpacedLetters(cleanText(raw));
}

/** 본문에서 낱말 위치 { at, length }. 본문 쪽이 띄어 읽혀 있어도 찾는다. */
export function findTerm(text, term) {
  if (!text || !term) return null;
  const at = text.indexOf(term);
  if (at >= 0) return { at, length: term.length };
  const letters = [...term.replace(/\s+/g, "")].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (letters.length < 2) return null;
  const m = new RegExp(letters.join("\\s*")).exec(text);
  return m ? { at: m.index, length: m[0].length } : null;
}

/** 쪽 번호를 m.page에 두는 표시 종류(나머지는 글자 위 표시라 parts에 쪽이 있다) */
export const PAGED = new Set(["ink", "note", "image", "signature", "textbox"]);
export const PICTURE = new Set(["image", "signature"]);

/** 닫기 시작한 화면: 저장을 마친 뒤에 새로 칠하거나 적은 것이 말없이 사라지지 않게 입력을 막는다(시작한 닫기는 되돌리지 않는다, 아스트라 1.40 4차) */
export function lockForClose() {
  if (lockForClose.on) return;
  lockForClose.on = true;
  const stop = (e) => { e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
  for (const ev of ["pointerdown", "mousedown", "touchstart", "click", "dblclick", "contextmenu", "keydown", "beforeinput", "paste", "drop"]) window.addEventListener(ev, stop, { capture: true, passive: false });
}
