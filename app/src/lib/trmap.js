// 번역본의 원문 보기(1.22, 사용자 요청 “영어 번역이 끝난 파일에서 어떤 원문 문장이 번역되었는지 밑줄 쳐서 볼 수 있게”).
// 번역할 때 translate-core.js가 번역본 PDF에 첨부한 folane-translation.json(쪽마다 [x0, y0, x1, y1, 원문, 번역문])을 읽어,
// 고른 번역 글이 어느 문단의 어느 문장인지 찾고 그 원문 문장을 짚는다. 맥판 TranslationSource.swift가 같은 규칙을 쓴다.

export const TRMAP_NAME = "folane-translation.json";

/** pdf.js 문서에서 원문 짝을 읽는다. 없거나 읽지 못하면 null */
export async function loadTrMap(pdf) {
  try {
    const list = await pdf.getAttachments();
    if (!list) return null;
    const entries = list instanceof Map ? [...list.entries()] : Object.entries(list);
    const hit = entries.find(([key, a]) => key === TRMAP_NAME || a?.filename === TRMAP_NAME);
    if (!hit) return null;
    const content = hit[1]?.content ?? (pdf.getAttachmentContent ? await pdf.getAttachmentContent(hit[0]) : null);
    if (!content) return null;
    return parseTrMap(new TextDecoder().decode(content));
  } catch {
    return null;
  }
}

export function parseTrMap(json) {
  try {
    const raw = JSON.parse(json);
    if (raw?.v !== 1 || typeof raw.pages !== "object") return null;
    const pages = new Map();
    for (const [k, list] of Object.entries(raw.pages)) {
      const blocks = (Array.isArray(list) ? list : [])
        .filter((b) => Array.isArray(b) && b.length >= 6 && typeof b[4] === "string" && typeof b[5] === "string")
        .map((b) => ({ rect: b.slice(0, 4).map(Number), source: b[4], translation: b[5] }));
      if (blocks.length) pages.set(Number(k), blocks);
    }
    return pages.size ? { from: raw.from || null, to: raw.to || null, pages } : null;
  } catch {
    return null;
  }
}

// 약어 뒤 마침표에서는 문장을 끊지 않는다
const ABBR = /(?:^|[\s(])(?:e\.g|i\.e|et al|etc|vs|cf|ca|approx|Fig|Figs|Eq|Eqs|Tab|No|Nos|Vol|Ch|Sec|pp|p|Dr|Mr|Mrs|Ms|Prof|St|Jr|Sr|U\.S|[A-Z]|[Ee]ds?|[Tt]rans|[Rr]ev|[Ii]bid|[Oo]p|[Cc]it|[Aa]rt|[Pp]ara)\.$/;

/** 문장 자리 [시작, 끝) 목록. 끝맺음 부호 뒤에 빈칸(또는 글 끝)이 오면 끊는다 */
export function sentences(text) {
  const out = [];
  const s = String(text || "");
  // 마침표 없이 따옴표로 끝나고 다음이 대문자로 시작해도 끊는다(… of feeling" Who is …)
  const re = /[.!?。！？…]+["”’»)\]]*(?=\s|$)|["”](?=\s+["“]?[A-Z])|[”"](?=\s+[가-힣])(?<=[가-힣.!?…]["”])/g;
  let start = 0, m;
  while ((m = re.exec(s))) {
    const end = m.index + m[0].length;
    if (ABBR.test(s.slice(start, end))) continue;
    // 괄호 안(문헌 표시 ‘(cf. Weber, 1922, pp. 975.)’)의 마침표에서는 끊지 않는다(2026-11-14 agy 검토 1-6)
    const inside = s.slice(start, m.index);
    if ((inside.match(/[(（[]/g) || []).length > (inside.match(/[)）\]]/g) || []).length && m.index - start < 600) continue;
    // 줄임표 뒤에 소문자·한글이 이어지면 인용 가운데 생략이다
    if (/^…|^\.\.\./.test(m[0]) && /^\s+[a-z가-힣]/.test(s.slice(end))) continue;
    if (s.slice(start, end).trim()) out.push([start, end]);
    start = end;
    while (start < s.length && /\s/.test(s[start])) start++;
  }
  if (s.slice(start).trim()) out.push([start, s.length]);
  return out.length ? out : [[0, s.length]];
}

/** 빈칸·줄바꿈·하이픈 끊김을 지운 글과, 지운 글의 자리 → 원래 자리 */
function squeeze(text) {
  const s = String(text || "");
  let out = "";
  const at = [];
  for (let k = 0; k < s.length; k++) {
    const c = s[k];
    if (/\s/.test(c) || c === "­") continue;
    out += c.toLowerCase();
    at.push(k);
  }
  at.push(s.length);
  return { out, at };
}

/** 지운 글 sel이 문단 글 tr의 어디인지 [a, b) (지운 글 자리). 고른 글이 앞뒤 문단으로 넘어가면 이 문단 쪽 끝까지 */
function locate(sel, tr) {
  if (!sel || !tr) return null;
  const i = tr.indexOf(sel);
  if (i >= 0) return [i, i + sel.length];
  if (sel.includes(tr)) return [0, tr.length];
  for (const n of [24, 14, 8]) {
    if (sel.length <= n) continue;
    const head = sel.slice(0, n);
    const h = tr.indexOf(head);
    // 고른 글이 이 문단 가운데서 시작해 다음 문단으로 넘어간 경우: 이 문단의 끝까지가 그 앞부분이어야 한다
    if (h >= 0 && sel.startsWith(tr.slice(h))) return [h, tr.length];
    const tail = sel.slice(-n);
    const t = tr.lastIndexOf(tail);
    if (t >= 0 && sel.endsWith(tr.slice(0, t + n))) return [0, t + n];
  }
  return null;
}

/** 같은 글이 문단에 여러 번 나오면 고른 줄의 높이(문단 안 비율)에 가장 가까운 것(2026-11-14 agy 검토 1-7) */
function locateNear(sel, tr, share) {
  const first = locate(sel, tr);
  if (!first || !share || first[1] - first[0] !== sel.length) return first;
  const all = [];
  for (let i = tr.indexOf(sel); i >= 0; i = tr.indexOf(sel, i + 1)) all.push(i);
  if (all.length < 2) return first;
  const want = (share[0] + share[1]) / 2;
  const best = all.reduce((p, i) => (Math.abs((i + sel.length / 2) / tr.length - want) < Math.abs((p + sel.length / 2) / tr.length - want) ? i : p));
  return [best, best + sel.length];
}

function overlaps(a, b, pad = 3) {
  return a[0] - pad < b[2] && a[2] + pad > b[0] && a[1] - pad < b[3] && a[3] + pad > b[1];
}

/** 고른 상자들이 문단 상자의 위에서 어디부터 어디까지인지(0~1) — 글로 못 찾을 때 쓴다 */
function verticalShare(block, rects) {
  const [, y0, , y1] = block.rect;
  const h = Math.max(1, y1 - y0);
  const hit = rects.filter((r) => overlaps(r, block.rect, 1));
  if (!hit.length) return null;
  const top = Math.max(...hit.map((r) => r[3])), bottom = Math.min(...hit.map((r) => r[1]));
  return [Math.max(0, Math.min(1, (y1 - top) / h)), Math.max(0, Math.min(1, (y1 - bottom) / h))];
}

/**
 * 번역문 문장과 원문 문장을 길이로 짝짓는다(게일·처치식). 두 언어의 길이 비는 문단 전체 길이에서 잡는다.
 * 1:1, 2:1, 1:2, 3:1, 1:3 짝을 허락하고, 짝마다 길이 비가 문단 비에서 벗어난 만큼 비용을 매긴다.
 * → 번역문 문장 k가 짝지어진 원문 문장 번호들
 */
export function alignSentences(trLens, srLens) {
  const T = trLens.length, S = srLens.length;
  const ratio = (srLens.reduce((a, b) => a + b, 0) || 1) / (trLens.reduce((a, b) => a + b, 0) || 1);
  const moves = [[1, 1, 0], [2, 1, 0.6], [1, 2, 0.6], [3, 1, 1.4], [1, 3, 1.4], [1, 0, 2.5], [0, 1, 2.5]];
  const cost = Array.from({ length: T + 1 }, () => new Array(S + 1).fill(Infinity));
  const back = Array.from({ length: T + 1 }, () => new Array(S + 1).fill(null));
  cost[0][0] = 0;
  const sum = (arr, from, n) => { let t = 0; for (let k = from; k < from + n; k++) t += arr[k]; return t; };
  for (let i = 0; i <= T; i++) for (let j = 0; j <= S; j++) {
    if (!Number.isFinite(cost[i][j])) continue;
    for (const [di, dj, pen] of moves) {
      const ni = i + di, nj = j + dj;
      if (ni > T || nj > S) continue;
      const a = sum(trLens, i, di) * ratio, b = sum(srLens, j, dj);
      const c = cost[i][j] + pen + (di && dj ? Math.abs(Math.log((b + 4) / (a + 4))) * 2 : 0);
      if (c < cost[ni][nj]) { cost[ni][nj] = c; back[ni][nj] = [i, j]; }
    }
  }
  const map = Array.from({ length: T }, () => []);
  let i = T, j = S;
  while (i > 0 || j > 0) {
    const prev = back[i][j];
    if (!prev) break;
    const [pi, pj] = prev;
    for (let a = pi; a < i; a++) for (let b = pj; b < j; b++) map[a].push(b);
    i = pi; j = pj;
  }
  return map;
}

/** 문장 안의 마디(쉼표·쌍점·쌍반점·대시·괄호·따옴표에서 끊음) [시작, 끝) — 원래 글 자리 */
export function clauses(text, [s, e]) {
  const out = [];
  const re = /[,;:—–"“”]/g;
  re.lastIndex = s;
  let at = s, m;
  while ((m = re.exec(text)) && m.index < e) {
    const cut = m.index + 1;
    if (text.slice(at, cut).replace(/[\s,;:—–"“”]/g, "").length) out.push([at, cut]);
    at = cut;
  }
  if (at < e && text.slice(at, e).trim()) out.push([at, e]);
  // 쉼표 없이 긴 마디는 한 번 더 나눈다(2026-11-14 agy 검토 1-3): 한국어는 연결어미, 영어는 접속사·관계사·전치사구 앞
  return (out.length ? out : [[s, e]]).flatMap((r) => splitLong(text, r));
}

const KO_JOIN = /(?:하며|하고|지만|으나|는데|은데|므로|아서|어서|니까|면서|도록|거나|으로써|함으로써|하여|해서|에 따르면|에 의하면|와 달리|과 달리|에도 불구하고|라는 점에서|기 위해|기 때문에|반면|며|고)(?=\s)/g;
const EN_JOIN = /\s(?=(?:although|because|whereas|while|since|unless|whether|which|who|where|whereby|that|by|through|into|in order to|so that|rather than|as well as|according to|without|across|within)\b)/gi;
function splitLong(text, [s, e]) {
  const piece = text.slice(s, e);
  if (piece.replace(/\s/g, "").length < 36) return [[s, e]];
  const ko = /[가-힣]/.test(piece);
  const re = new RegExp(ko ? KO_JOIN.source : EN_JOIN.source, ko ? "g" : "gi");
  const cuts = [];
  for (const m of piece.matchAll(re)) {
    const at = ko ? m.index + m[0].length : m.index;
    const prev = cuts.length ? cuts[cuts.length - 1] : 0;
    if (piece.slice(prev, at).replace(/\s/g, "").length >= 10 && piece.slice(at).replace(/\s/g, "").length >= 10) cuts.push(at);
  }
  if (!cuts.length) return [[s, e]];
  const out = [];
  let at = 0;
  for (const c of cuts) { out.push([s + at, s + c]); at = c; }
  out.push([s + at, e]);
  return out;
}

const ANCHOR = /[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’-]{2,}|\d{2,}/g;
/** 견주기용: 소문자, 악센트 떼기 */
const plain = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** 고른 글에서 원문에 그대로 있을 법한 낱말(로마자 이름·영어 낱말·숫자) */
function anchors(text) {
  return [...new Set((String(text || "").match(ANCHOR) || []).map(plain))];
}
const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** 낱말 경계로 견준다(‘art’가 ‘part’·‘practical’에 걸리지 않게, 2026-11-14 agy 검토 1-7). 6자 넘는 낱말은 앞 경계만(어미 변화) */
export function hasWord(hay, w) {
  const re = new RegExp(`(^|[^a-z0-9])${escapeRe(w)}${w.length > 5 ? "" : "(?=$|[^a-z0-9])"}`);
  return re.test(hay);
}
/** 고른 글 + 바로 뒤 괄호 속 원어(‘부르디외(Pierre Bourdieu)’에서 ‘부르디외’만 골라도) */
function withParen(block, trSpan, selText) {
  const tq = squeeze(block.translation);
  let text = String(selText || "");
  const end = trSpan[1] > 0 && trSpan[1] <= tq.at.length ? tq.at[trSpan[1] - 1] + 1 : -1;
  if (end > 0) {
    const m = block.translation.slice(end).match(/^\s*[(（]([^()（）]{2,80})[)）]/);
    if (m) text += ` ${m[1]}`;
  }
  return text;
}

/**
 * 고른 번역 글 가운데 원문 문단에 없는 로마자 낱말(이름·영어 낱말·숫자). 고른 글 바로 뒤 괄호 속 원어
 * (‘부르디외(Pierre Bourdieu)’에서 ‘부르디외’만 골라도)까지 본다. 번역이 원문에 없는 이름을 지어 넣은 경우를 가려낸다
 * (2026-11-11 사용자 “번역본에서 선택한 부분이 원서의 문장이 아님에도 선택되게끔 되어 있는 게 있네”).
 */
export function missingWords(block, trSpan, selText) {
  const text = withParen(block, trSpan, selText);
  const src = plain(block.source);
  const out = [];
  let last = null;
  for (const m of text.matchAll(ANCHOR)) {
    if (hasWord(src, plain(m[0]))) { last = null; continue; }
    // 띄어쓰기로만 떨어진 이웃 낱말은 한 말로(‘Pierre Bourdieu’)
    if (last && /^\s+$/.test(text.slice(last.end, m.index))) { last.text += text.slice(last.end, m.index) + m[0]; last.end = m.index + m[0].length; continue; }
    last = { text: m[0], end: m.index + m[0].length };
    out.push(last);
  }
  return [...new Set(out.map((x) => x.text))];
}

/**
 * 번역문 [a, b)(지운 글 자리)에 든 번역 문장들과 그 짝인 원문 문장들.
 * 고른 글이 문장의 일부면 원문 문장 안에서도 그 부분(마디)을 짚는다(focus). 고른 글의 로마자 낱말·숫자가 원문에 있으면 그 마디를,
 * 없으면 번역 문장 안의 자리 비율로 짐작한다(2026-11-11 사용자 “부르디외 부분만 골랐는데 왜 전체가 나와요”).
 */
function pickSource(block, trSpan, selText = "") {
  const trS = sentences(block.translation);
  const srS = sentences(block.source);
  const tq = squeeze(block.translation);
  const sq = squeeze(block.source);
  const span = (q, [s, e]) => [q.at.findIndex((k) => k >= s), q.at.findIndex((k) => k >= e)];
  const trRanges = trS.map((r) => span(tq, r));
  const srLens = srS.map((r) => { const [a, b] = span(sq, r); return Math.max(1, b - a); });
  // 번역문 길이는 괄호 속 원어 병기(‘아비투스(habitus)’)를 빼고 잰다 — 원문에는 한 번만 있는 말이라 길이 짝짓기가 밀린다(agy 검토 2-1)
  const gloss = (x, y) => { let n = 0; for (const m of block.translation.slice(x, y).matchAll(/[(（][^()（）]*[A-Za-zÀ-ÿ][^()（）]*[)）]/g)) n += m[0].replace(/\s/g, "").length; return n; };
  const trLen = ([x, y]) => { const [a, b] = span(tq, [x, y]); return Math.max(1, b - a - gloss(x, y)); };
  const selLen = Math.max(1, trSpan[1] - trSpan[0]);
  const touch = (r) => Math.min(r[1], trSpan[1]) - Math.max(r[0], trSpan[0]);
  let chosen = trRanges.map((r, k) => (touch(r) > 0 ? k : -1)).filter((k) => k >= 0);
  // 이웃 문장 끝을 한두 글자 스친 것은 빼다(2026-11-14 agy 검토 4-2)
  if (chosen.length > 1) { const kept = chosen.filter((k) => touch(trRanges[k]) > 2 || touch(trRanges[k]) >= selLen * 0.15); if (kept.length) chosen = kept; }
  if (!chosen.length) chosen.push(0);
  const pairs = alignSentences(trS.map(trLen), srLens);
  const picks = [...new Set(chosen.flatMap((k) => pairs[k] || []))].sort((a, b) => a - b);
  // 같은 원문 문장을 나눠 옮긴 번역 문장들(1:2)과 원문 두 문장을 합친 번역 문장(2:1)은 한 묶음으로 보고 그 안에서 마디를 짚는다
  const group = [...new Set([...chosen, ...trRanges.map((_, k) => k).filter((k) => (pairs[k] || []).some((p) => picks.includes(p)))])].sort((a, b) => a - b);
  const merged = group.length > 1 || picks.length > 1;
  let focus = [];
  let how = "sentence";
  if (picks.length) {
    const t0 = Math.min(...group.map((k) => trRanges[k][0])), t1 = Math.max(...group.map((k) => trRanges[k][1]));
    const a = Math.max(0, (Math.max(trSpan[0], t0) - t0) / Math.max(1, t1 - t0));
    const b = Math.min(1, (Math.min(trSpan[1], t1) - t0) / Math.max(1, t1 - t0));
    if (b - a < 0.85 || (merged && b - a < 0.999)) {
      const s0 = srS[picks[0]][0], s1 = srS[picks[picks.length - 1]][1];
      const parts = picks.flatMap((k) => clauses(block.source, srS[k]));
      const words = anchors(withParen(block, trSpan, selText));
      // 1) 원문에 그대로 있는 낱말이 든 마디(낱말 경계로)
      focus = words.length ? parts.filter(([x, y]) => { const c = plain(block.source.slice(x, y)); return words.some((w) => hasWord(c, w)); }) : [];
      how = "anchor";
      // 2) 없으면 번역 마디와 원문 마디를 문장처럼 길이로 짝지어, 고른 글이 든 번역 마디의 짝을 짚는다
      if (!focus.length) {
        how = "length";
        const trParts = group.flatMap((k) => clauses(block.translation, trS[k]));
        const sqLen = (q, [x, y]) => { const r = span(q, [x, y]); return Math.max(1, r[1] - r[0]); };
        const map = alignSentences(trParts.map(trLen), parts.map((r) => sqLen(sq, r)));
        const hit = trParts.map((r, k) => { const [x, y] = span(tq, r); return Math.min(y, trSpan[1]) - Math.max(x, trSpan[0]) > Math.min(3, (y - x) / 2) ? k : -1; }).filter((k) => k >= 0);
        focus = [...new Set(hit.flatMap((k) => map[k] || []))].sort((x, y) => x - y).map((k) => parts[k]);
        if (!focus.length) {
          how = "position";
          const len = s1 - s0, mid = s0 + ((a + b) / 2) * len;
          focus = [parts.reduce((best, p) => (Math.abs((p[0] + p[1]) / 2 - mid) < Math.abs((best[0] + best[1]) / 2 - mid) ? p : best))];
        }
      }
      // 마디가 문장의 대부분이면 굳이 따로 짚지 않는다(묶음이면 한 문장이라도 짚는다)
      const covered = focus.reduce((n, [x, y]) => n + (y - x), 0);
      if (covered > 0.88 * (s1 - s0)) { focus = []; how = "sentence"; }
    }
  }
  // 원문에 없는 말을 골랐으면 짚은 마디는 ‘같은 자리 짐작’일 뿐이다(guess). 카드에서 점선으로, 알림과 함께
  const missing = missingWords(block, trSpan, selText);
  // 믿을 만한가(2026-11-14): 낱말로 찾았거나 문장 1:1로 문장째 고른 것만 높다. 낮으면 화면이 AI로 다시 짚어 볼 수 있다
  const confident = !missing.length && (how === "anchor" || (how === "sentence" && !merged && trS.length === srS.length));
  return {
    source: block.source,
    translation: block.translation,
    marks: picks.map((k) => srS[k]).filter(Boolean),
    focus,
    missing,
    how,
    confident,
    trSpanText: block.translation.slice(tq.at[trSpan[0]] ?? 0, (tq.at[Math.max(0, trSpan[1] - 1)] ?? block.translation.length - 1) + 1),
    trRange: [tq.at[trSpan[0]] ?? 0, (tq.at[Math.max(0, trSpan[1] - 1)] ?? block.translation.length - 1) + 1],
    trMarks: chosen.map((k) => trS[k]).filter(Boolean),
    whole: chosen.length === trS.length && trS.length > 1,
  };
}

/**
 * 고른 글(또는 표시)의 원문을 찾는다.
 * map: loadTrMap 결과. parts: [{ page, rects: [[x0, y0, x1, y1]] }] (PDF 좌표). text: 고른 글.
 * → [{ page, source, translation, marks: [[시작, 끝)], trMarks, whole }] (원문 문단 차례). 못 찾으면 빈 목록
 */
export function sourceFor(map, parts, text) {
  if (!map) return [];
  const sel = squeeze(text).out;
  const out = [];
  for (const part of parts || []) {
    const blocks = map.pages.get(part.page) || [];
    const rects = part.rects || [];
    const near = blocks.filter((b) => rects.some((r) => overlaps(r, b.rect, 6)));
    // 1) 글로 찾는다. 짧은 글이 여러 문단에 있으면 고른 자리와 겹치는 문단만
    let hits = blocks.map((b) => ({ b, q: squeeze(b.translation).out })).map((x) => ({ ...x, span: locateNear(sel, x.q, verticalShare(x.b, rects)) })).filter((x) => x.span);
    if (hits.length > 1 && near.length) {
      const inNear = hits.filter((x) => near.includes(x.b));
      if (inNear.length) hits = inNear;
    }
    if (hits.length) {
      for (const h of hits) out.push({ page: part.page, ...pickSource(h.b, h.span, text), rect: h.b.rect });
      continue;
    }
    // 2) 글자 층이 달라 글로 못 찾으면 고른 자리로(문단 안의 높이 비율)
    for (const b of near) {
      const share = verticalShare(b, rects);
      if (!share) continue;
      const len = squeeze(b.translation).out.length;
      out.push({ page: part.page, ...pickSource(b, [Math.floor(share[0] * len), Math.ceil(share[1] * len)], text), rect: b.rect });
    }
  }
  // 차례: 쪽, 문단 위에서 아래로
  out.sort((a, b) => a.page - b.page || b.rect[3] - a.rect[3] || a.rect[0] - b.rect[0]);
  return out;
}

/** 원문을 조각으로: hi 0 = 그냥, 1 = 짝지은 문장, 2 = 고른 부분(focus) → [{ t, hi }] */
export function markedRuns(text, marks, focus = []) {
  const level = new Uint8Array(text.length);
  for (const [s, e] of marks) for (let k = s; k < e && k < text.length; k++) level[k] = Math.max(level[k], 1);
  for (const [s, e] of focus) for (let k = s; k < e && k < text.length; k++) level[k] = 2;
  const runs = [];
  for (let k = 0; k < text.length;) {
    let j = k + 1;
    while (j < text.length && level[j] === level[k]) j++;
    runs.push({ t: text.slice(k, j), hi: level[k] });
    k = j;
  }
  return runs;
}

/** 메모·복사할 글: 고른 부분이 있으면 그 부분, 없으면 짚은 원문 문장들(그것도 없으면 문단 전체) */
export function sourceQuote(results) {
  const cut = (r, list) => list.map(([s, e]) => r.source.slice(s, e).trim().replace(/^[,;:—–\s]+|[,;:—–\s]+$/g, "")).filter(Boolean).join(" … ");
  return results.map((r) => (r.focus?.length ? cut(r, r.focus) : r.marks.length && !r.whole ? r.marks.map(([s, e]) => r.source.slice(s, e).trim()).join(" ") : r.source)).join("\n");
}

/**
 * 옛 번역본(1.22.1): 번역본 쪽의 글줄을 원서 문단 자리에 나눠 담는다 → 문단마다 번역문.
 * 번역 글은 원문 문단 자리에서 시작해 길면 그 아래로 흘러넘치므로, 상자 안에 든 줄은 그 문단에,
 * 상자 밖의 줄은 같은 단(가로가 겹치는)에서 바로 위에 있는 문단에 붙인다.
 * blocks: [{ rect: [x0, y0, x1, y1] }], lines: [{ text, x0, x1, y0, y1 }] (PDF 좌표, y가 위로)
 */
export function assignLines(blocks, lines) {
  const out = blocks.map(() => []);
  for (const l of lines) {
    if (!String(l.text || "").trim()) continue;
    const cx = (l.x0 + l.x1) / 2, cy = (l.y0 + l.y1) / 2;
    let best = -1, bestD = Infinity;
    blocks.forEach((b, i) => {
      const [x0, y0, x1, y1] = b.rect;
      if (cx < x0 - 6 || cx > x1 + 6) return;
      let d;
      if (cy >= y0 - 3 && cy <= y1 + 3) d = 0;
      else if (cy < y0) d = y0 - cy; // 문단 아래로 넘친 줄
      else return;
      if (d < bestD) { bestD = d; best = i; }
    });
    if (best >= 0 && bestD < 240) out[best].push(l);
  }
  return out.map((ls) => ls.sort((a, b) => b.y1 - a.y1 || a.x0 - b.x0).map((l) => l.text).join(" ").replace(/\s+/g, " ").trim());
}

/**
 * AI로 원문 구절 짚기(1.24, 2026-11-14 사용자 “원문 대조가 아직 그 원문만 찾아주지 않는다. AI로 검증하든지”, 설계: agy 검토 3장).
 * 앱이 덜 믿을 만할 때(pickSource의 confident가 false)만 부른다. AI 답은 원문에 실제로 있는 글이어야만 쓴다(verifySubstring).
 */
export function alignPrompt(r) {
  const [a, b] = r.trRange;
  const marked = `${r.translation.slice(0, a)}⟪${r.translation.slice(a, b)}⟫${r.translation.slice(b)}`;
  return [
    "아래 [번역 문단]에서 ⟪ ⟫로 표시한 [고른 번역 구절]에 정확히 대응하는 원문 구절을 [원문 문단]에서 찾아 그대로 베껴 적습니다.",
    "규칙:",
    "1. [원문 문단]의 글자·철자·문장 부호를 한 글자도 바꾸지 말고 그대로(연속된 부분 문자열) 적습니다.",
    "2. 문장 전체가 아니라 [고른 번역 구절]의 뜻에 해당하는 원문 부분(절·구·낱말)만 과부족 없이 적습니다.",
    "3. 어순이 바뀌었거나 의역했어도 뜻이 대응하는 원문 부분을 찾습니다.",
    "4. [고른 번역 구절]이 번역할 때 덧붙인 말이라 원문에 대응하는 부분이 전혀 없으면 NONE 한 단어만 적습니다.",
    "5. 설명·따옴표·번호 없이 원문 부분만 적습니다. 떨어진 두 부분이면 줄을 바꿔 둘을 적습니다.",
    "",
    `[원문 문단]\n${r.source}`,
    "",
    `[번역 문단]\n${marked}`,
    "",
    `[고른 번역 구절]\n${r.translation.slice(a, b)}`,
  ].join("\n");
}

/**
 * AI 답을 원문 자리로: 그대로 → 빈칸·대소문자 무시 → 앞뒤 12자 순서 맞춤(가운데를 줄였을 때). "NONE"이면 "none", 못 찾으면 null(환각 — 버린다)
 */
export function verifySubstring(source, answer) {
  const text = String(answer || "").replace(/^```\w*|```$/g, "").trim();
  if (!text) return null;
  if (/^none\.?$/i.test(text)) return "none";
  const sq = squeeze(source);
  const out = [];
  for (const raw of text.split(/\n+/).map((x) => x.trim().replace(/^["“'‘]+|["”'’]+$/g, "")).filter(Boolean).slice(0, 2)) {
    const i = source.indexOf(raw);
    if (i >= 0) { out.push([i, i + raw.length]); continue; }
    const aq = squeeze(raw).out;
    if (aq.length < 3) continue;
    const j = sq.out.indexOf(aq);
    if (j >= 0) { out.push([sq.at[j], sq.at[j + aq.length - 1] + 1]); continue; }
    if (aq.length >= 30) {
      const h = sq.out.indexOf(aq.slice(0, 12)), t = h >= 0 ? sq.out.indexOf(aq.slice(-12), h) : -1;
      if (h >= 0 && t > h && (t + 12 - h) >= aq.length * 0.7 && (t + 12 - h) <= aq.length * 1.4) out.push([sq.at[h], sq.at[t + 11] + 1]);
    }
  }
  return out.length ? out.sort((x, y) => x[0] - y[0]) : null;
}
