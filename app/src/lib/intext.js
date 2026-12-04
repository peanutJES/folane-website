// 본문 인용 → 문서 뒤 참고문헌 항목(1.33, 사용자 “본문 인용 누르면 참고문헌 항목으로 가게도 해 줘”).
// (Habermas, 1989) · Habermas(1989) · (하버마스, 2001: 45) · (Bakshy et al., 2015; Pariser, 2011) · [12] · [3, 5]를 읽고,
// 참고문헌 쪽에서 그 저자·연도(또는 번호)로 시작하는 줄을 찾는다. 맥판 Lookup/InText.swift와 같은 규칙이다.

const YEAR = "(?:1[5-9]|20)\\d\\d[a-z]?";
const NAME = "(?:\\p{Lu}[\\p{L}'’\\-]+|[가-힣]{2,8})";
// 괄호 안: (이름 …, 1989 …; 이름, 2001)
const PAREN = new RegExp(`\\(([^()]{0,160}?${YEAR}[^()]{0,60})\\)`, "gu");
// 이름(1989) · 이름 (1989: 45) · 이름 외(2001)
const NARR = new RegExp(`(${NAME})(?:\\s+(?:et al\\.|and|&)\\s*(?:${NAME})?|\\s*(?:외|등))?\\s*\\(\\s*(${YEAR})[^()]{0,30}\\)`, "gu");
const NUM = /\[(\d{1,3}(?:\s*[,–-]\s*\d{1,3}){0,6})\]/g;

/** 괄호 안 글 → [{ name, year }] */
function parenItems(inner) {
  const out = [];
  for (const part of inner.split(/;/)) {
    const y = part.match(new RegExp(YEAR));
    const n = part.match(new RegExp(NAME, "u"));
    if (y && n && n.index < y.index) out.push({ name: n[0], year: y[0].slice(0, 4) });
  }
  return out;
}

/** 줄(또는 고른 글) 안의 본문 인용들 → [{ start, end, items:[{name,year}|{num}] }] */
export function findInText(text) {
  const s = String(text ?? "");
  const out = [];
  for (const m of s.matchAll(NARR)) out.push({ start: m.index, end: m.index + m[0].length, items: [{ name: m[1], year: m[2].slice(0, 4) }] });
  for (const m of s.matchAll(PAREN)) {
    if (out.some((o) => m.index >= o.start && m.index < o.end)) continue;
    const items = parenItems(m[1]);
    if (items.length) out.push({ start: m.index, end: m.index + m[0].length, items });
  }
  for (const m of s.matchAll(NUM)) {
    const nums = [];
    for (const piece of m[1].split(/\s*,\s*/)) {
      const r = piece.split(/\s*[–-]\s*/).map(Number);
      if (r.length === 2 && r[1] >= r[0] && r[1] - r[0] < 20) for (let k = r[0]; k <= r[1]; k++) nums.push(k); else nums.push(r[0]);
    }
    out.push({ start: m.index, end: m.index + m[0].length, items: nums.map((num) => ({ num })) });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** 고른 글이 본문 인용 하나(또는 그 안)인지 → 첫 항목 또는 null */
export function citationIn(text) {
  const t = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!t || [...t].length > 200) return null;
  const all = findInText(t);
  return all.length ? all[0] : null;
}

const fold = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const HEAD = /^\s*(?:\d+\.?\s*)?(참\s*고\s*문\s*헌|참고\s*자료|인용\s*문헌|references?|bibliography|works\s+cited|literature\s+cited|sources)\s*$/im;

/** 참고문헌이 시작하는 쪽(제목이 있는 마지막 쪽, 없으면 뒤 40%) */
export function referenceStart(pages) {
  for (let i = pages.length - 1; i >= 0; i--) if (HEAD.test(pages[i] ?? "")) return i;
  return Math.floor(pages.length * 0.6);
}

const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 항목이 끝나는 자리: 다음 항목(이름, … 연도 · [번호])이 시작하기 바로 앞. 길어도 400자까지 */
const NEXT = /(?:\n\s*|\.\s+)(?=\p{Lu}[\p{L}'’\-]+,\s|[가-힣]{2,8}[,(\s]|\[\d+\])/gu;
function entryEnd(text, start) {
  const limit = Math.min(text.length, start + 400);
  NEXT.lastIndex = start + 15;
  for (let m = NEXT.exec(text); m && m.index < limit; m = NEXT.exec(text)) {
    const next = m.index + m[0].length;
    // 다음 항목이면 그 앞 120자 안에 연도나 [번호]가 있다(학술지 이름 ‘Science, 348’은 건너뛴다)
    if (/^\[\d+\]/.test(text.slice(next)) || /(?:1[5-9]|20)\d\d/.test(text.slice(next, next + 120)) && !/^\p{Lu}[\p{L}'’\-]+,\s*\d/u.test(text.slice(next))) {
      const cut = m.index + (m[0].startsWith(".") ? 1 : 0);
      // 다음 항목의 연도가 이 항목보다 먼저 나오는 학술지 이름이 아닌지: 이름 뒤 40자 안에 ‘(연도)’나 ‘, 연도’가 있어야
      if (/^\[\d+\]/.test(text.slice(next)) || /\(\s*(?:1[5-9]|20)\d\d|,\s*(?:1[5-9]|20)\d\d|^[^.]{0,60}\.\s/.test(text.slice(next, next + 60))) return cut;
    }
  }
  return limit;
}

/** 항목 하나 → { page, start, end, line } 또는 null. pages: 쪽마다 글.
 *  PDF에 따라 참고문헌 줄바꿈이 합쳐져 있어(“…1132. Habermas, J. (1989)…”) 줄 맨 앞이 아니라 항목 경계(줄 처음·‘. ’·‘] ’ 뒤)에서 찾는다 */
export function findReference(pages, item) {
  const from = referenceStart(pages);
  for (let p = from; p < pages.length; p++) {
    const text = String(pages[p] ?? "");
    const re = item.num != null ? new RegExp(`\\[${item.num}\\]|(?:^|\\n)\\s*${item.num}[.)]\\s`, "g") : new RegExp(esc(item.name), "giu");
    for (const m of text.matchAll(re)) {
      let at = m.index;
      if (item.num != null) { at += m[0].length - m[0].trimStart().length; return { page: p, start: at, end: entryEnd(text, at), line: text.slice(at, entryEnd(text, at)) }; }
      const before = text.slice(Math.max(0, at - 4), at);
      if (!(at === 0 || /(?:^|\n|[.)\]]\s+|\n\s*)$/.test(before) || /\n\s*$/.test(text.slice(Math.max(0, at - 8), at)))) continue;
      if (item.year && !text.slice(at, at + 220).includes(item.year)) continue;
      const end = entryEnd(text, at);
      return { page: p, start: at, end, line: text.slice(at, end) };
    }
  }
  return null;
}

// ---------- 각주 번호 → 그 쪽 아래 각주(1.33.1, 사용자 “각주 번호도 누르면 각주로 가게 해 줘”) ----------
const SUP = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9" };

/** 고른 글이 각주 번호 하나(1~3자리 숫자, 위첨자 숫자, ‘12)’·‘*’ 없이)인지 → 번호 또는 null */
export function footnoteNumber(text) {
  const t = String(text ?? "").replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => SUP[c]).replace(/\s+/g, "").replace(/[)\].,]$/, "");
  return /^\d{1,3}$/.test(t) ? Number(t) : null;
}

const NOTES_HEAD = /^\s*(주|미주|각주|notes?|endnotes?|footnotes?)\s*$/im;

/** 각주 n이 적힌 줄 → { page, start, end, line } 또는 null.
 *  그 쪽(과 다음 쪽)에서 ‘n 글…’로 시작하는 마지막 줄(각주는 쪽 맨 아래라 글 순서로 뒤에 온다), 없으면 문서 뒤 ‘주·Notes’ 칸에서 찾는다 */
export function findFootnote(pages, pageIndex, n) {
  const re = new RegExp(`(?:^|\\n)[ \\t]*${n}(?!\\d)[.)]?[ \\t]*(?=\\S)`, "g");
  const lastOn = (p, from = 0) => {
    const text = String(pages[p] ?? "");
    let hit = null;
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) if (m.index >= from) hit = m;
    if (!hit) return null;
    const start = hit.index + (hit[0].startsWith("\n") ? 1 : 0);
    const nl = text.indexOf("\n", start + hit[0].length);
    const end = Math.min(nl < 0 ? text.length : nl, start + 300);
    return { page: p, start, end, line: text.slice(start, end) };
  };
  for (const p of [pageIndex, pageIndex + 1]) {
    if (p < 0 || p >= pages.length) continue;
    // 쪽 글의 뒤쪽 절반에서만(쪽 위 ‘1 Introduction’ 같은 제목을 고르지 않게)
    const text = String(pages[p] ?? "");
    const hit = lastOn(p, Math.floor(text.length * 0.4));
    if (hit) return hit;
  }
  for (let p = pages.length - 1; p > pageIndex; p--) {
    const m = String(pages[p] ?? "").match(NOTES_HEAD);
    if (!m) continue;
    for (let q = p; q < pages.length; q++) { const hit = lastOn(q, q === p ? m.index : 0); if (hit) return hit; }
    break;
  }
  return null;
}
