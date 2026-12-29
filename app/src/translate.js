// 문서 번역(화면): 언어·범위를 고르는 창, 진행 표시, 쪽 글줄 뽑기, 배경 색 재기.
// 번역과 PDF 만들기는 메인 프로세스(translate.js)가 한다. 원본은 그대로 두고 번역본을 새로 연다.
import { pdfjsLib } from "./pdfjs-setup.js";
import { el, iconEl, iconButton } from "./lib/util.js";
import { runOCR } from "./ocr.js";
import * as ocrState from "./ocr.js";

/** a의 영어 낱말(세 글자 이상) 가운데 b에도 있는 비율 */
function wordAgreement(a, b) {
  const words = (t) => String(t).toLowerCase().match(/[a-z]{3,}/g) || [];
  const left = new Map();
  for (const w of words(b)) left.set(w, (left.get(w) || 0) + 1);
  let hit = 0, n = 0;
  for (const w of words(a)) { n++; const c = left.get(w) || 0; if (c) { hit++; left.set(w, c - 1); } }
  return n >= 15 ? hit / n : 0;
}

/**
 * 쪽에 깔린 보이지 않는 글자 층이 누구 것인지 { kind, words, rest }
 * kind: "folane"(윈도우·안드로이드 글자 인식) · "folane-mac"(맥 글자 인식) · "apple"(macOS가 화면에 띄운 스캔 쪽을 저장할 때 넣는 투명도 0 글자) · "foreign"(다른 프로그램) · null(없음).
 * words: 맥이 저장한 층의 글을 글자 인식 줄([{ text, box }])로 읽은 것. rest: Folane 층과 겹쳐 있는 macOS 글자 층의 줄(없으면 null)
 * Folane 층은 3 Tr로 쓴 한글 글꼴 하나뿐이다. pdf-lib는 글꼴 이름 뒤에 번호를 붙인다(‘MalgunGothic-9742’·‘NanumGothic-9742’).
 * 1.39.1까지는 앞에 ‘ABCDEF+’가 붙는다고 보고 찾아서 Folane이 읽은 스캔을 늘 다른 프로그램의 층으로 알았다
 */
async function ocrLayer(pdf, index) {
  const none = { kind: null };
  try {
    const page = await pdf.getPage(index + 1);
    const ops = await page.getOperatorList();
    const OPS = pdfjsLib.OPS, I = [1, 0, 0, 1, 0, 0];
    const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
    let g = { ctm: I, mode: 0, alpha: 1, font: null, size: 1, tc: 0, tw: 0, th: 1, lead: 0, rise: 0 }, tm = I, tlm = I, marked = false, shown = 0;
    const saved = [], fonts = new Set(), mode3 = [], alpha0 = [];
    const set = (m) => { tm = tlm = m; };
    const move = (x, y) => set(mul([1, 0, 0, 1, x, y], tlm));
    // 글자 조각 하나. 맥이 저장한 층은 글자 너비의 합(width)이 낱말 상자와 맞고, 글자 사이 값(Tc·TJ)까지 더한 끝(next)은 상자를 벗어난다.
    // 한 낱말이 조각 여럿으로 적힌 때는 다음 조각이 next에서 시작한다
    const show = (glyphs) => {
      const M = mul([g.size * g.th, 0, 0, g.size, 0, g.rise], mul(tm, g.ctm)), sum = (f) => glyphs.reduce((n, q) => n + f(q), 0);
      const solid = sum((q) => (q?.width || 0) / 1000), step = sum((q) => (typeof q === "number" ? -q / 1000 : (q?.width || 0) / 1000 + (g.tc + (q?.isSpace ? g.tw : 0)) / (g.size || 1)));
      const to = g.mode === 3 ? mode3 : g.alpha < 0.05 ? alpha0 : null;
      if (!to) shown++;
      else if (Math.abs(M[1]) < 0.02 * Math.abs(M[0])) to.push({ text: glyphs.map((q) => q?.unicode ?? "").join("").replace(/\0/g, ""), font: g.font,
        x: M[4], y: M[5], width: solid * M[0], next: M[4] + step * M[0], size: Math.hypot(M[2], M[3]), wide: Math.hypot(M[0], M[1]) });
      tm = mul([1, 0, 0, 1, step * g.size * g.th, 0], tm);
    };
    for (let k = 0; k < ops.fnArray.length; k++) {
      const a = ops.argsArray[k];
      switch (ops.fnArray[k]) {
        case OPS.save: saved.push({ ...g }); break;
        case OPS.paintFormXObjectBegin: saved.push({ ...g }); if (a?.[0]) g.ctm = mul(a[0], g.ctm); break;
        case OPS.restore: case OPS.paintFormXObjectEnd: g = saved.pop() ?? g; break;
        case OPS.transform: g.ctm = mul(a, g.ctm); break;
        case OPS.setGState: for (const [key, v] of a?.[0] ?? []) if (key === "ca") g.alpha = v; break;
        case OPS.setTextRenderingMode: g.mode = a?.[0]; if (g.mode === 3) marked = true; break;
        case OPS.setFont: fonts.add(g.font = a?.[0]); g.size = a?.[1] ?? 1; break;
        case OPS.setCharSpacing: g.tc = a[0]; break;
        case OPS.setWordSpacing: g.tw = a[0]; break;
        case OPS.setHScale: g.th = a[0] / 100; break;
        case OPS.setLeading: g.lead = a[0]; break;
        case OPS.setTextRise: g.rise = a[0]; break;
        case OPS.beginText: set(I); break;
        case OPS.setTextMatrix: set([...(a[0]?.length ? a[0] : a)]); break;
        case OPS.moveText: move(a[0], a[1]); break;
        case OPS.setLeadingMoveText: g.lead = -a[1]; move(a[0], a[1]); break;
        case OPS.nextLine: move(0, -g.lead); break;
        case OPS.showText: show(a[0]); break;
      }
    }
    const name = (id) => { try { return page.commonObjs.get(id)?.name ?? ""; } catch { return ""; } };
    const every = (ids, re) => { const list = [...new Set(ids)]; return list.length > 0 && list.every((id) => re.test(name(id))); };
    // 스캔에서 읽은 글자는 낱말 너비에 맞춰 늘이거나 줄여 쓴다. 제 너비대로 쓴 투명 글자(글자를 그림으로 그린 문서)는 자리가 정확해 보통 글처럼 읽는다
    const letters = (runs) => runs.reduce((n, r) => n + r.text.trim().length, 0);
    const apple = letters(alpha0) > 0 && letters(alpha0.filter((r) => Math.abs(r.wide / (r.size || 1) - 1) > 0.03)) >= 0.3 * letters(alpha0);
    if (!marked) return apple && shown <= 0.05 * alpha0.length ? { kind: "apple", words: macWords(alpha0, false) } : none;
    if (!shown && every(mode3.map((r) => r.font), /^([A-Z]{6}\+)?AppleSDGothicNeo/)) return { kind: "folane-mac", words: macWords(mode3, true), rest: apple ? macWords(alpha0, false) : null };
    if (!shown && every(mode3.map((r) => r.font), /^(MalgunGothic|NanumGothic|AppleGothic)-\d+$/)) return { kind: "folane" };
    return every(fonts, /^[A-Z]{6}\+(MalgunGothic|NanumGothic|AppleSDGothicNeo)|^AppleSDGothicNeo/) ? none : { kind: "foreign" };
  } catch { return none; }
}

/**
 * 맥이 저장한 글자 층의 조각들을 글자 인식 줄([{ text, box }])로 묶는다. PDF.js의 글 조각은 글자 사이 값 때문에 ‘J u r g e n’, ‘현 재진 행 중’처럼 띄어져 나온다.
 * strict: 빈칸은 모두 낱말 사이다(Folane 층). macOS가 넣은 층은 글자마다 빈칸을 붙여 쓰므로 실제로 벌어진 자리만 낱말 사이로 본다
 */
function macWords(runs, strict) {
  const hangul = (c) => /\p{Script=Hangul}/u.test(c), lines = [];
  let line = null, cur = null, space = false;
  for (const r of runs) {
    let at = 0;
    // 조각 안의 빈칸에서도 나눈다. 자리는 글자 수로 나눠 짐작한다
    for (const part of r.text.split(/(\s+)/)) {
      if (!part) continue;
      const x = r.x + r.width * at / r.text.length, w = r.width * part.length / r.text.length;
      at += part.length;
      if (!part.trim()) { space = true; continue; }
      const level = cur && Math.abs(r.y - cur.y) < 0.35 * r.size, gap = level ? x - cur.x1 : 0;
      // Folane 층은 줄 안의 낱말 사이마다 빈칸이 있다 → 빈칸 없이 이어진 조각은 다음 줄이다(단 사이가 좁은 논문에서 옆 단의 줄이 이어졌다)
      const near = level && gap > -0.5 * r.size && (strict ? space && gap < 2.5 * r.size : gap < 0.9 * r.size);
      // 한글과 로마자가 붙은 낱말(‘공론장Öffentlichkeit에’)은 글자 종류마다 조각이 갈린다
      const mixed = cur && hangul(cur.text[cur.text.length - 1]) !== hangul(part[0]);
      if (level && !space && mixed && Math.abs(x - cur.next) < 0.35 * r.size) { cur.text += part; cur.x1 += w; }
      else if (near && !strict && gap < (space ? 0.06 : 0.25) * r.size) { cur.text += part; cur.x1 = Math.max(cur.x1, x + w); }
      else {
        if (!near) lines.push(line = []);
        line.push(cur = { text: part, x, x1: x + w, y: r.y, size: r.size });
      }
      cur.next = at >= r.text.length ? r.next : x + w;
      cur.size = Math.max(cur.size, r.size);
      space = false;
    }
  }
  // 층은 낱말 상자 높이의 0.9배 크기로, 상자 바닥에서 0.16배 올려 쓴다
  return lines.map((ws) => ws.map((w) => { const h = w.size / 0.9, y = w.y - 0.16 * h; return { text: w.text, box: [w.x, y, w.x1, y + h] }; }));
}

/** lines 가운데 seen의 어느 줄과도 겹치지 않는 줄(글자 least자부터) */
const unread = (lines, seen, least) => lines.filter((l) => letterCount(l.text) >= least && seen.every((f) =>
  Math.max(0, Math.min(f.x1, l.x1) - Math.max(f.x0, l.x0)) * Math.max(0, Math.min(f.y1, l.y1) - Math.max(f.y0, l.y0)) < 0.2 * (l.x1 - l.x0) * (l.y1 - l.y0)));

/**
 * Folane이 깐 글자 층(marks.js addTextLayer)을 글자 인식 줄([{ text, box }])로 되돌린다.
 * 보통 글처럼 읽으면(linesFromItems) 두 단 사이가 글자 크기의 2.5배보다 좁을 때 옆 단과 한 줄로 이어져, 번역 글이 쪽을 가로질러 겹쳤다(1.39.1)
 */
function layerWords(items) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (!("str" in it)) continue;
    const text = it.str.replace(/\0/g, "").trim();
    if (text && it.width > 0) {
      // 층은 낱말 상자 높이의 0.9배 크기로, 상자 바닥에서 0.16배 올려 쓴다
      const h = Math.hypot(it.transform[2], it.transform[3]) / 0.9, x = it.transform[4], y = it.transform[5] - 0.16 * h;
      if (!cur) lines.push(cur = []);
      cur.push({ text, box: [x, y, x + it.width, y + h] });
    }
    if (it.hasEOL) cur = null;
  }
  return lines;
}

/** 번역 진행 창의 단계 */
const STAGES = [["read", "글 읽기"], ["check", "글자 정보 확인"], ["translate", "번역"], ["place", "제자리에 넣기"]];

/** PDF.js 글 조각 → 읽는 차례의 글줄 [{ text, x0, y0, x1, y1, size, font, spans }] (PDF 좌표). spans는 낱말마다 굵기를 읽는 데 쓴다.
 *  gap: 같은 줄로 이을 조각 사이 최대 빈칸(글자 크기 배수). 글자 도구는 단 사이를 잇지 않게 좁게(1.5) 쓴다. */
export function linesFromItems(items, { gap = 2.5, sup = false } = {}) {
  const lines = [];
  let cur = null;
  for (const it of items) {
    if (!("str" in it)) continue;
    const [, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01) { cur = null; continue; } // 돌아간 글은 건너뛴다
    const size = Math.hypot(c, d) || it.height;
    if (!it.str.trim()) { if (cur) cur.space = true; if (it.hasEOL) cur = null; continue; }
    const x0 = e, x1 = e + it.width;
    // 위첨자(1.21.18, 11주차 논문 “Jinᵃ,ᵇ”·소속 a·b·c가 본문 글자로 붙고 저자 줄이 갈렸다): 작고 위로 뜬 짧은 조각은 ^{…}로 표시해 같은 줄에 붙인다
    const supOf = (ref, refSize) => size < 0.8 * refSize && f - ref > 0.18 * refSize && f - ref < 0.9 * refSize && /^[\w,*†‡§¶∗–-]{1,8}$/.test(it.str.trim());
    if (sup && cur && supOf(cur.base, cur.size) && x0 - cur.x1 < gap * cur.size && x0 > cur.x0 - 0.5 * cur.size) {
      cur.text += `^{${it.str.trim()}}`;
      cur.x1 = Math.max(cur.x1, x1);
      cur.spans.push({ text: it.str, x0, x1 });
      cur.space = false;
      if (it.hasEOL) cur = null;
      continue;
    }
    // 줄 첫머리의 위첨자 다음에 오는 본문 조각: 위첨자만 있던 줄을 본문 줄로 바꾼다
    if (sup && cur?.supOnly && size > 1.2 * cur.size && cur.base - f > 0.18 * size && cur.base - f < 0.9 * size && x0 - cur.x1 < gap * size) {
      cur.text += it.str; cur.x1 = Math.max(cur.x1, x1); cur.base = f; cur.size = size; cur.supOnly = false;
      cur.spans.push({ text: it.str, x0, x1 });
      if (it.hasEOL) cur = null;
      continue;
    }
    const same = cur && Math.abs(cur.base - f) < 0.35 * size && x0 - cur.x1 < gap * size && x0 > cur.x0 - 0.5 * size;
    if (same) {
      cur.text += (cur.space || x0 - cur.x1 > 0.15 * size) && !/\s$/.test(cur.text) && !/^\s/.test(it.str) ? ` ${it.str}` : it.str;
      cur.x1 = Math.max(cur.x1, x1);
      cur.size = Math.max(cur.size, size);
      cur.space = false;
      cur.spans.push({ text: it.str, x0, x1 });
    } else {
      const lone = sup && /^[a-z0-9*†‡§¶∗]{1,3}$/.test(it.str.trim()) && size < 8;
      cur = { text: lone ? `^{${it.str.trim()}}` : it.str, x0, x1, base: f, size, font: it.fontName, space: false, supOnly: lone, spans: [{ text: it.str, x0, x1 }] };
      lines.push(cur);
    }
    if (it.hasEOL) cur = null;
  }
  return lines.map((l) => ({ text: l.text, x0: l.x0, x1: l.x1, y0: l.base - 0.22 * l.size, y1: l.base + 0.78 * l.size, size: l.size, font: l.font, spans: l.spans }));
}

/**
 * 옆 단과 한 줄로 읽힌 줄을 단 사이에서 나눈다(1.39.2). Tesseract는 두 단을 한 줄로 읽곤 하는데, 단 사이가 글자 높이의 2.2배보다 좁거나
 * 그 사이에 잡티(‘|’·‘.’)를 글자로 읽으면 낱말 사이 너비만으로는 나눌 수 없어 두 단의 글이 섞여 번역되거나 옆 단을 덮었다.
 * 오른쪽 단의 왼쪽 끝 = 다섯 줄 넘게 같은 x에서 줄이 시작하거나, 앞이 넉넉히 빈 낱말이 시작하는 자리. rows: 줄마다 왼쪽부터 늘어놓은 낱말 [{ text, box }]
 */
function splitAtGutters(rows) {
  const mid = (v) => { const a = [...v].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
  const wide = rows.filter((ws) => ws.length >= 3);
  if (wide.length < 8) return rows;
  const h = mid(wide.map((ws) => mid(ws.map((w) => w.box[3] - w.box[1])))) || 8;
  // 큰 제목은 낱말 사이도 넓다 → 그 줄의 글자 높이로 잰다
  const need = (ws) => 1.1 * Math.max(h, mid(ws.map((w) => w.box[3] - w.box[1])));
  const starts = wide.flatMap((ws) => { const g = need(ws); return ws.filter((w, k) => k === 0 || w.box[0] - ws[k - 1].box[2] >= g).map((w) => w.box[0]); }).sort((a, b) => a - b), edges = [];
  for (let i = 0; i < starts.length;) {
    let j = i;
    while (j + 1 < starts.length && starts[j + 1] - starts[i] <= 0.9 * h) j++;
    if (j - i >= 4) edges.push(mid(starts.slice(i, j + 1)));
    i = j + 1;
  }
  const short = (w) => w.text.replace(/[^\p{L}\p{N}]/gu, "").length <= 2;
  let out = rows;
  for (const e of edges) {
    out = out.flatMap((ws) => {
      if (ws[0].box[0] > e - 4 * h || ws[ws.length - 1].box[2] < e + 2 * h) return [ws];
      const k = ws.findIndex((w) => w.box[0] >= e - 0.7 * h);
      if (k < 1 || ws[k].box[0] > e + 0.9 * h) return [ws];
      // 단 사이에 낀 잡티는 글이 아니다
      let n = k;
      while (n > 1 && short(ws[n - 1]) && ws[n - 1].box[0] > e - 3 * h && ws[n - 1].box[0] - ws[n - 2].box[2] > 0.5 * h) n--;
      return ws[k].box[0] - ws[n - 1].box[2] >= need(ws) ? [ws.slice(0, n), ws.slice(k)] : [ws];
    });
  }
  return out;
}

/** 글자 인식 줄([{ text, box }]) → 번역용 글줄. 크기는 낱말 상자 높이로 짐작한다 */
function linesFromOCR(ocrLines) {
  // 낱말 사이가 크게 벌어진 곳(단 사이·그림 이름표)에서 줄을 나눈다(1.21.22: Tesseract가 두 단을 한 줄로 읽어 번역이 쪽을 가로질렀다)
  const split = [];
  for (const words of ocrLines) {
    const ws = [...words].sort((a, b) => a.box[0] - b.box[0]);
    const hs = ws.map((w) => w.box[3] - w.box[1]).sort((a, b) => a - b);
    const h = hs[Math.floor(hs.length / 2)] || 10;
    let cur = [];
    for (const w of ws) {
      if (cur.length && w.box[0] - cur[cur.length - 1].box[2] > 2.2 * h) { split.push(cur); cur = []; }
      cur.push(w);
    }
    if (cur.length) split.push(cur);
  }
  // 가로줄을 글자로 읽은 줄(‘S————————————’)은 글이 아니다: 그 자리까지 칠하고 번역 글을 얹어 줄과 옆 글(DOI)이 지워졌다(1.39.2)
  const ruled = (ws) => ws.reduce((n, w) => n + (/[—–―_=~-]{4,}/.test(w.text) ? w.box[2] - w.box[0] : 0), 0) >= 0.35 * (ws[ws.length - 1].box[2] - ws[0].box[0]);
  // 그림·로고를 글자로 잘못 읽은 줄(확신 40 아래: ‘Heaps a Eze ===_ S22’)은 원문 그림을 그대로 둔다. 윈도우 내장 인식기는 확신을 주지 않는다
  const sure = (ws) => ws.some((w) => w.conf == null) || ws.reduce((n, w) => n + w.conf * w.text.length, 0) >= 40 * ws.reduce((n, w) => n + w.text.length, 0);
  const cut = splitAtGutters(split.filter((ws) => !ruled(ws)));
  // 버린 줄의 자리도 알려 준다(dropped): 원래 글자 층에 같은 줄이 있어도 다시 보태지 않게
  const dropped = [...split.filter(ruled), ...cut.filter((ws) => !sure(ws))].map((ws) => ({ x0: Math.min(...ws.map((w) => w.box[0])), y0: Math.min(...ws.map((w) => w.box[1])), x1: Math.max(...ws.map((w) => w.box[2])), y1: Math.max(...ws.map((w) => w.box[3])) }));
  const lines = cut.filter(sure).map((words) => {
    const box = words.reduce((r, w) => [Math.min(r[0], w.box[0]), Math.min(r[1], w.box[1]), Math.max(r[2], w.box[2]), Math.max(r[3], w.box[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    const heights = words.map((w) => w.box[3] - w.box[1]).sort((a, b) => a - b);
    const h = heights[Math.floor(heights.length / 2)] || box[3] - box[1];
    // 윗줄까지 물고 온 낱말 하나 때문에 줄이 두 배로 높아지면 이웃 줄과 겹쳐 문단이 줄마다 끊겼다(1.39.2) → 세 글자 넘는 낱말의 보통 높이로 줄 높이를 잰다
    const real = words.filter((w) => w.text.replace(/[^\p{L}\p{N}]/gu, "").length >= 3), tall = (w) => w.box[3] - w.box[1];
    if (real.length >= 4) {
      const usual = [...real].sort((a, b) => tall(a) - tall(b)), hr = tall(usual[Math.floor(usual.length / 2)]), fit = real.filter((w) => tall(w) <= 1.6 * hr);
      if (fit.length < real.length && !(words[0].text.length <= 2 && tall(words[0]) > 1.6 * hr)) { box[1] = Math.min(...fit.map((w) => w.box[1])); box[3] = Math.max(...fit.map((w) => w.box[3])); }
    }
    // 낱말 자리(spans): 단 끝을 넘어 붙은 그림 이름표를 떼어 낼 때 쓴다(translate-core splitAtColumns, 1.21.22)
    return { text: words.map((w) => w.text).join(" "), x0: box[0], y0: box[1], x1: box[2], y1: box[3], size: h * 1.15, spans: words.map((w) => ({ text: w.text, x0: w.box[0], x1: w.box[2] })) };
  }).filter((l) => l.text.trim());
  return Object.assign(lines, { dropped });
}

const letterCount = (text) => (String(text || "").match(/\p{L}/gu) || []).length;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 문단 자리의 배경색(가장자리에서 가장 흔한 색)과 글자색(배경과 다른 색의 평균) */
export function sampleRect(img, w, h, r) {
  const x0 = Math.max(0, Math.floor(r[0])), y0 = Math.max(0, Math.floor(r[1]));
  const x1 = Math.min(w - 1, Math.ceil(r[2])), y1 = Math.min(h - 1, Math.ceil(r[3]));
  if (x1 <= x0 || y1 <= y0) return null;
  const px = (x, y) => { const k = (y * w + x) * 4; return [img[k], img[k + 1], img[k + 2]]; };
  const counts = new Map();
  const ring = 3;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (x - x0 >= ring && x1 - x >= ring && y - y0 >= ring && y1 - y >= ring) continue;
      const c = px(x, y);
      const key = c.map((v) => v >> 4).join(",");
      const slot = counts.get(key) ?? { n: 0, sum: [0, 0, 0] };
      slot.n++; slot.sum[0] += c[0]; slot.sum[1] += c[1]; slot.sum[2] += c[2];
      counts.set(key, slot);
    }
  }
  const top = [...counts.values()].sort((a, b) => b.n - a.n)[0];
  if (!top) return null;
  const bg = top.sum.map((v) => v / top.n);
  // 글자색은 획 가운데(배경과 가장 다른 3분의 1)로 잰다. 가장자리의 흐린 점까지 평균 내면 스캔한 검은 글자가 회색으로 옮겨졌다(1.39.1)
  const hist = new Uint32Array(45);
  let ink = 0;
  for (let y = y0; y <= y1; y += 1) for (let x = x0; x <= x1; x += 1) { const d = dist(px(x, y), bg); if (d > 90) { hist[Math.min(44, Math.floor(d / 10))]++; ink++; } }
  let cut = 44;
  for (let left = ink / 3; cut > 9 && (left -= hist[cut]) > 0;) cut--;
  const fg = [0, 0, 0];
  let n = 0;
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) {
      const c = px(x, y), d = dist(c, bg);
      if (d > 90 && d >= cut * 10) { fg[0] += c[0]; fg[1] += c[1]; fg[2] += c[2]; n++; }
    }
  }
  return { bg, fg: n ? fg.map((v) => v / n) : (bg[0] + bg[1] + bg[2] > 384 ? [0, 0, 0] : [255, 255, 255]) };
}

export class DocTranslator {
  constructor(reader) {
    this.reader = reader;
    this.job = null;
    this.banner = null;
    window.yeobaek.on("translate:progress", (p) => this.onProgress(p));
  }

  get running() { return !!this.job; }

  /** 툴바 ‘번역’: 언어와 범위를 고르는 창 */
  async openDialog() {
    if (this.running) { this.reader.toast("번역본을 만드는 중입니다"); return; }
    const r = this.reader;
    if (!r.pdf) return;
    const [settings, status] = await Promise.all([window.yeobaek.translate.settings(), window.yeobaek.ai.status()]);
    const total = r.pdf.numPages;
    const current = (r.viewer?.currentPageNumber ?? 1);
    const option = (l, selected) => el("option", { value: l.code, selected: l.code === selected }, l.name);
    const source = el("select.tr-select", { "aria-label": "원문 언어" }, el("option", { value: "auto", selected: settings.source === "auto" }, "자동으로 알아보기"), ...settings.langs.map((l) => option(l, settings.source)));
    const target = el("select.tr-select", { "aria-label": "번역할 언어" }, ...settings.langs.map((l) => option(l, settings.target)));
    const scope = (value, label, checked) => el("label.tr-radio", {}, el("input", { type: "radio", name: "tr-scope", value, checked }), label);
    const from = el("input.tr-num", { type: "number", min: "1", max: String(total), value: String(current), "aria-label": "시작 쪽" });
    const to = el("input.tr-num", { type: "number", min: "1", max: String(total), value: String(Math.min(total, current + 9)), "aria-label": "끝 쪽" });
    const msg = el("p.sig-msg");
    // 받을 파일(1.17): 번역한 쪽만, 또는 번역 안 한 쪽까지 든 문서 전체
    const output = (value, label) => el("label.tr-radio", {}, el("input", { type: "radio", name: "tr-output", value, checked: (settings.output ?? "range") === value }), label);
    const outputRow = el("div.tr-row.tr-output", {}, el("span.tr-label", { text: "받을 파일" }),
      output("range", "번역한 쪽만"), output("all", "문서 전체(나머지 쪽은 원문 그대로)"));
    // 번역 규칙·용어집: ‘원어 = 번역어’ 한 줄씩, 또는 문체 규칙. 이 컴퓨터에 저장된다
    const rules = el("textarea.tr-rules", { rows: "4", spellcheck: false, "aria-label": "내 용어집" });
    rules.value = settings.rules ?? settings.defaultRules;
    // 분야별 용어집(1.23, 사용자 요청 “학회마다 번역하는 용어가 달라서 선택할 수 있게”): 여러 개를 고를 수 있고, 먼저 고른 분야가 앞선다
    const fieldList = settings.fieldList ?? [];
    let chosen = (settings.fields ?? settings.defaultFields ?? []).filter((id) => fieldList.some((f) => f.id === id));
    const preview = el("div.tr-field-lines");
    // 출처(2026-11-12 사용자 요청 “어디 기준인지 써 줘”): 고른 분야마다 대조한 사전
    const sources = el("ul.tr-sources");
    const previewBox = el("details.tr-field-preview", {}, el("summary"), preview);
    const chips = fieldList.map((f) => el("button.tr-field", { type: "button", title: f.hint, "data-id": f.id,
      onclick: () => { chosen = chosen.includes(f.id) ? chosen.filter((x) => x !== f.id) : [...chosen, f.id]; syncFields(); } },
      el("span", { text: f.name })));
    const syncFields = () => {
      for (const c of chips) c.setAttribute("aria-pressed", String(chosen.includes(c.dataset.id)));
      const picked = chosen.map((id) => fieldList.find((f) => f.id === id));
      previewBox.querySelector("summary").textContent = picked.length ? `고른 분야의 번역어 ${picked.reduce((n, f) => n + f.lines.length, 0)}개와 출처 보기` : "고른 분야가 없습니다. 내 용어집만 씁니다";
      // 번역어마다 출처 링크(1.31.1, 사용자: “각 출처는 무조건 있어야 해, url로 접속이 가능하게”)
      const link = (r) => el("a.tr-src-link", { href: r.url, text: r.name, title: r.url, onclick: (e) => { e.preventDefault(); window.yeobaek.openExternal(r.url); } });
      preview.replaceChildren(...picked.map((f) => el("div.tr-field-group", {},
        el("div.tr-field-group-name", { text: f.name }),
        el("ul.tr-term-list", {}, f.lines.map((l, i) => el("li", {}, el("span.tr-term", { text: l }), f.refs?.[i] ? link(f.refs[i]) : el("span.tr-src-none", { text: "출처 없음" })))))));
      previewBox.hidden = !picked.length;
      sources.replaceChildren(...picked.map((f) => el("li", {}, el("b", { text: f.name }), ` — ${f.source}`,
        ...(f.docs ?? []).flatMap((d) => [" · 표기 기준: ", link(d)]))));
    };
    syncFields();
    // 2026-11-12 사용자 요청: 접어 두지 말고 펼쳐 둔다
    const rulesBox = el("details.tr-rules-box", { open: true },
      el("summary", { text: "번역 규칙·용어집" }),
      el("div.tr-sub", {}, el("span.tr-sub-title", { text: "분야 용어집" }),
        el("p.tr-note", { text: "논문 분야를 고르면 그 분야에서 쓰는 번역어로 옮깁니다. 여러 개를 고르면 먼저 고른 분야가 앞섭니다." }),
        el("div.tr-fields", { role: "group", "aria-label": "분야 용어집" }, chips),
        el("span.tr-sources-title", { text: "출처" }), sources,
        previewBox),
      el("div.tr-sub", {}, el("span.tr-sub-title", { text: "내 용어집" }),
        el("p.tr-note", { text: "‘원어 = 번역어’를 한 줄에 하나씩 적으면 분야 용어집보다 먼저 그 말로 옮깁니다. 투고할 학회가 다르게 쓰는 말도 여기에 적습니다." }),
        rules,
        el("button.btn.small", { type: "button", text: "기본값으로", onclick: () => { rules.value = settings.defaultRules; } })));
    // 여러 AI로 나눠 번역(1.12): 준비된 AI가 둘 넘으면 쪽 범위를 AI마다 나눠 맡긴다(처음엔 고르게)
    // 1.38.13: ChatGPT 구독으로 로그인해 둔 상태에서 예전 OpenAI API 키도 남아 있으면, 따로 고르지 않은 한 유료 API 키는 기본 분담에서 뺀다
    const ready = status.readyIds ?? [];
    const defaultUse = (id) => (status.team?.chosen?.length ? status.team.chosen.includes(id) : !(id === "openai" && ready.includes("chatgpt")));
    const shareRows = ready.length >= 2 ? ready.map((id) => ({
      id, use: el("input", { type: "checkbox", checked: defaultUse(id) }),
      from: el("input.tr-num", { type: "number", min: "1", max: String(total), "aria-label": `${status.providers[id].short} 시작 쪽` }),
      to: el("input.tr-num", { type: "number", min: "1", max: String(total), "aria-label": `${status.providers[id].short} 끝 쪽` }),
    })) : null;
    const share = shareRows ? { on: el("input", { type: "checkbox", checked: shareRows.filter((r) => r.use.checked).length >= 2 }), rows: shareRows } : null;
    const range = () => {
      const mode = overlay.querySelector("input[name=tr-scope]:checked")?.value ?? "all";
      if (mode === "page") return [current, current];
      if (mode === "range") { const a = Math.max(1, Math.min(total, Number(from.value) || 1)); return [a, Math.max(a, Math.min(total, Number(to.value) || a))]; }
      return [1, total];
    };
    const evenSplit = () => {
      if (!share) return;
      const [a, b] = range();
      const used = share.rows.filter((r) => r.use.checked);
      const n = b - a + 1;
      let at = a;
      used.forEach((r, k) => {
        const size = Math.floor(n / used.length) + (k < n % used.length ? 1 : 0);
        r.from.value = String(size ? at : ""); r.to.value = String(size ? at + size - 1 : "");
        at += size;
      });
      for (const r of share.rows) if (!r.use.checked) { r.from.value = ""; r.to.value = ""; }
    };
    const shareBox = share ? el("div.tr-share", {},
      el("label.tr-check", {}, share.on, "여러 AI가 쪽을 나눠 번역"),
      el("p.tr-note", { text: "AI마다 맡을 쪽을 정합니다. 동시에 옮겨서 빨라지고, 한 회사의 요청 한도에 덜 걸립니다. 처음엔 고르게 나눠 두니 필요하면 고치십시오." }),
      el("div.tr-share-rows", {}, share.rows.map((r) => el("div.tr-share-row", {},
        el("label.tr-check", {}, r.use, status.providers[r.id].short), r.from, "–", r.to, "쪽"))),
      el("button.btn.small", { type: "button", text: "고르게 나누기", onclick: evenSplit })) : null;
    const close = () => overlay.remove();
    const start = el("button.btn.primary", { type: "button", text: "번역본 만들기", disabled: !status.ready });
    const overlay = el("div.sig-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
      el("div.sig-dialog.tr-dialog.flyout", { role: "dialog", "aria-label": "문서 번역" },
        el("h3", { text: "문서 번역" }),
        el("p.sig-lead", { text: "번역한 글을 원문이 있던 자리에 넣은 새 PDF를 만들어 엽니다. 그림·표·배경 같은 디자인은 그대로 두고, 원본 파일은 바뀌지 않습니다." }),
        el("div.tr-row", {}, el("span.tr-label", { text: "원문" }), source, iconEl("chevronRight"), el("span.tr-label", { text: "번역" }), target),
        el("div.tr-row", {}, el("span.tr-label", { text: "범위" }),
          scope("all", `전체 ${total}쪽`, true), scope("page", `이 쪽(${current}쪽)`, false),
          el("label.tr-radio", {}, el("input", { type: "radio", name: "tr-scope", value: "range" }), from, "–", to, "쪽")),
        outputRow,
        rulesBox,
        shareBox,
        el("p.tr-note", { text: status.ready
          ? `${status.label}로 옮깁니다. 유료 AI는 쓴 만큼 요금이 나갑니다. 쪽이 많으면 몇 분 걸릴 수 있습니다.`
          : "먼저 AI 설정에서 쓸 AI를 고르십시오." }),
        msg,
        el("div.sig-row.end", {},
          status.ready ? null : el("button.btn", { type: "button", text: "AI 설정…", onclick: () => { close(); window.yeobaek.ai.openSettings(); } }),
          el("button.btn", { type: "button", text: "취소", onclick: close }),
          start)));
    for (const input of [from, to]) input.addEventListener("focus", () => { overlay.querySelector("input[value=range]").checked = true; syncOutput(); });
    // 전체를 옮길 때는 고를 것이 없다
    const syncOutput = () => {
      const whole = (overlay.querySelector("input[name=tr-scope]:checked")?.value ?? "all") === "all"
        || (overlay.querySelector("input[name=tr-scope]:checked")?.value === "range" && Number(from.value) <= 1 && Number(to.value) >= total);
      outputRow.classList.toggle("off", whole);
      for (const i of outputRow.querySelectorAll("input")) i.disabled = whole;
    };
    for (const input of overlay.querySelectorAll("input[name=tr-scope]")) input.addEventListener("change", syncOutput);
    for (const input of [from, to]) input.addEventListener("input", syncOutput);
    syncOutput();
    if (share) {
      evenSplit();
      for (const input of overlay.querySelectorAll("input[name=tr-scope]")) input.addEventListener("change", evenSplit);
      for (const input of [from, to]) input.addEventListener("change", evenSplit);
      for (const r of share.rows) r.use.addEventListener("change", evenSplit);
    }
    start.addEventListener("click", () => {
      const mode = overlay.querySelector("input[name=tr-scope]:checked")?.value ?? "all";
      let a = 1, b = total;
      if (mode === "page") a = b = current;
      if (mode === "range") {
        a = Math.max(1, Math.min(total, Number(from.value) || 1));
        b = Math.max(a, Math.min(total, Number(to.value) || a));
      }
      close();
      const mine = rules.value.trim() === settings.defaultRules.trim() ? null : rules.value;
      const assign = share?.on.checked ? share.rows.filter((x) => x.use.checked && Number(x.from.value) && Number(x.to.value))
        .map((x) => ({ provider: x.id, from: Math.max(a, Number(x.from.value)), to: Math.min(b, Number(x.to.value)) })).filter((x) => x.from <= x.to) : null;
      if (share) window.yeobaek.ai.saveTeam({ members: share.rows.filter((x) => x.use.checked).map((x) => x.id) });
      const out = overlay.querySelector("input[name=tr-output]:checked")?.value ?? "range";
      this.run({ target: target.value, source: source.value, from: a, to: b, rules: mine, fields: chosen, assign: assign?.length >= 2 ? assign : null, output: out });
    });
    r.root.append(overlay);
    start.focus();
  }

  setBanner(parts) {
    this.banner?.remove();
    this.banner = parts ? el("div.banner.tr-banner.flyout", {}, parts) : null;
    if (this.banner) this.reader.floatLayer.append(this.banner);
  }

  /**
   * 번역 진행 창(2026-11-03 사용자 요청 “기능 전체를 인터랙티브하게”): 단계(글 읽기 → 글자 정보 확인 → 번역 → 제자리에 넣기),
   * 막대, 문단·쪽·남은 시간, 방금 옮긴 문단 미리 보기, 흐른 시간, 멈추기. stage를 안 주면 지금 단계를 그대로 둔다
   */
  progressBanner(text, done = null, total = null, stage = null) {
    const job = this.job;
    if (!job) return;
    if (stage) job.stage = stage;
    if (!this.card?.isConnected) this.buildCard();
    const card = this.card;
    const at = STAGES.findIndex(([k]) => k === (job.stage ?? "read"));
    card.querySelectorAll(".tp-step").forEach((n, k) => { n.classList.toggle("done", k < at); n.classList.toggle("on", k === at); });
    card.querySelector(".tp-text").textContent = text;
    const fill = card.querySelector(".tp-fill"), bar = card.querySelector(".tp-bar");
    bar.classList.toggle("indeterminate", !total);
    fill.style.width = total ? `${Math.round(((done ?? 0) / Math.max(1, total)) * 100)}%` : "";
    this.tickCard();
  }

  buildCard() {
    const lang = this.reader.langs?.find((l) => l.code === this.job?.target)?.name;
    this.card = el("div.banner.tr-banner.flyout.tp-card", { role: "status", "aria-live": "polite" },
      el("div.tp-head", {}, iconEl("translate"), el("div.t1.tp-title", { text: lang ? `문서 번역 · ${lang}로` : "문서 번역" }),
        el("span.tp-time"), el("button.btn.small.tp-stop", { type: "button", text: "멈추기", onclick: () => this.cancel() })),
      el("ol.tp-steps", {}, STAGES.map(([, label]) => el("li.tp-step", {}, el("span.tp-dot"), el("span", { text: label })))),
      el("div.tp-bar", {}, el("div.tp-fill")),
      el("div.t2.tp-text"),
      el("div.tp-preview", { hidden: true }, el("div.tp-pv-head"), el("div.tp-src"), el("div.tp-dst")));
    this.setBanner(null);
    this.banner = this.card;
    // 떠 있는 도구 막대(.tool-float) 위로 보이게 쪽 칸에 바로 둔다(휴대폰에서 막대가 미리 보기를 가렸다)
    (this.reader.floatLayer.parentNode ?? this.reader.floatLayer).append(this.card);
    clearInterval(this.cardTimer);
    this.cardTimer = setInterval(() => { if (this.job && this.card?.isConnected) this.tickCard(); else clearInterval(this.cardTimer); }, 500);
  }

  tickCard() {
    const job = this.job;
    if (!job || !this.card) return;
    const secs = (Date.now() - job.startedAt) / 1000;
    this.card.querySelector(".tp-time").textContent = secs < 60 ? `${Math.floor(secs)}초` : `${Math.floor(secs / 60)}분 ${Math.floor(secs % 60)}초`;
  }

  onProgress(p) {
    if (!this.job || (this.job.id && p.id !== this.job.id)) return;
    this.job.id = p.id;
    if (p.phase === "translating") {
      const job = this.job;
      if (!job.trStart) job.trStart = { at: Date.now(), done: p.done };
      // 남은 시간은 문단을 조금 옮긴 뒤부터, 지금까지의 빠르기로 어림한다
      const moved = p.done - job.trStart.done, took = (Date.now() - job.trStart.at) / 1000;
      const left = moved > 0 && p.done < p.total && took > 3 ? (took / moved) * (p.total - p.done) : null;
      const who = { gemini: "Gemini", openai: "ChatGPT API", chatgpt: "ChatGPT 구독", nano: "기기 안 AI", anthropic: "Claude", xai: "Grok", local: "내 컴퓨터 AI", apple: "Apple Intelligence" }[p.provider] ?? null;
      this.progressBanner([`문단 ${p.done}/${p.total}`, p.page != null ? `${p.page + 1}쪽까지` : null,
        left !== null ? `약 ${left < 60 ? `${Math.max(1, Math.round(left))}초` : `${Math.round(left / 60)}분`} 남음` : p.done ? null : "AI에게 보내는 중", who].filter(Boolean).join(" · "), p.done, p.total, "translate");
      if (p.last) {
        const pv = this.card?.querySelector(".tp-preview");
        if (pv) {
          pv.hidden = false;
          pv.querySelector(".tp-pv-head").textContent = `방금 옮긴 문단 · ${p.last.page + 1}쪽`;
          pv.querySelector(".tp-src").textContent = p.last.src;
          const dst = pv.querySelector(".tp-dst");
          dst.textContent = p.last.dst;
          dst.classList.remove("fresh"); void dst.offsetWidth; dst.classList.add("fresh");
        }
      }
    }
    if (p.phase === "composing") this.progressBanner("번역 글을 원문 자리에 넣고 새 PDF로 묶는 중…", null, null, "place");
  }

  /** 범위 쪽의 글줄을 뽑아 번역본을 만든다. 끝나면 { ok, path } */
  async run({ target, source = "auto", from = 1, to = null, rules, fields, assign = null, output = "range" }) {
    const r = this.reader;
    if (!r.pdf || this.running) return { ok: false, error: "busy" };
    to = to ?? r.pdf.numPages;
    this.job = { id: null, cancelled: false, target, startedAt: Date.now(), stage: "read" };
    await window.yeobaek.translate.saveSettings({ target, source, output, ...(rules === undefined ? {} : { rules }), ...(Array.isArray(fields) ? { fields } : {}) });
    const only = output !== "all" && (from > 1 || to < r.pdf.numPages);
    this.progressBanner(`${to - from + 1}쪽의 글을 읽는 중…`, 0, to - from + 1, "read");
    try {
      const pages = [];
      for (let i = from - 1; i < to; i++) {
        if (i > from - 1 && (i - from + 1) % 5 === 0) this.progressBanner(`${to - from + 1}쪽의 글을 읽는 중… ${i - from + 1}/${to - from + 1}`, i - from + 1, to - from + 1);
        const page = await r.pdf.getPage(i + 1);
        const tc = await page.getTextContent();
        pages.push({ index: i, lines: linesFromItems(tc.items, { sup: true }) });
      }
      if (this.job.cancelled) throw Object.assign(new Error("멈췄습니다"), { code: "cancelled" });
      // 화면 글자는 맞는데 글자 정보가 깨진 PDF: 글자 인식 결과로 읽는다(쪽 두 개로 확인)
      const stop = () => this.job?.cancelled;
      const cancelled = () => Object.assign(new Error("멈췄습니다"), { code: "cancelled" });
      this.job.brokenLayer = await this.checkLayer(pages);
      if (this.job.cancelled) throw cancelled();
      if (this.job.brokenLayer) {
        // 범위 쪽을 모두 글자 인식하고(확인 때 읽은 쪽은 다시 읽지 않는다), 쪽마다 견줘 실제로 깨진 쪽만 글자 인식 줄로 바꾼다
        const cache = this.ocrCache ?? new Map();
        const rest = pages.map((p) => p.index).filter((i) => !cache.has(i));
        const fresh = rest.length ? await runOCR(r.pdf, rest, (d, t, info) => this.progressBanner(`글자 정보가 깨진 PDF라 글자 인식으로 읽는 중 ${d}/${t}쪽${info?.reading != null ? ` · ${info.reading + 1}쪽` : ""}`, d, t, "check"), stop) : [];
        for (const o of fresh) cache.set(o.page, o);
        const pairs = pages.map((p) => ({ p, o: cache.get(p.index) })).filter((x) => x.o);
        const check = await window.yeobaek.translate.layerCheck(pairs.map(({ o, p }) => ({
          layer: p.lines.map((l) => l.text).join("\n"),
          ocr: o.lines.map((ws) => ws.map((w) => w.text).join(" ")).join("\n"),
        })), 0.5);
        pairs.forEach(({ o, p }, k) => {
          const layerLetters = letterCount(p.lines.map((l) => l.text).join(" "));
          const ocrLetters = letterCount(o.lines.map((ws) => ws.map((w) => w.text).join(" ")).join(" "));
          if (ocrLetters < 20 && layerLetters >= 20) return; // 글자 인식이 거의 빈 쪽은 글자 층을 지우지 않는다
          if (layerLetters < 20 || check.each[k]) { p.lines = linesFromOCR(o.lines); p.ocr = true; }
        });
        this.job.ocrPages = pages.filter((p) => p.ocr).length;
      }
      // 다른 프로그램이 스캔 위에 깐 보이지 않는 글자 층(학술 DB의 옛 스캔 논문 등, 1.21.21): 글자가 틀리고 낱말이 조각나 번역이 흩어졌다
      // (사용자 “스캔해서 ocr이 잘 안 된 문서도 잘 되게”). Folane 글자 인식으로 다시 읽어 스캔 쪽처럼 칠해 옮긴다. Folane이 깐 층은 그대로 쓴다
      const foreign = [], own = [];
      for (const p of pages) {
        if (p.ocr || !p.lines.length) continue;
        const { kind, words, rest } = await ocrLayer(r.pdf, p.index);
        if (kind === "foreign") foreign.push(p);
        if (!kind || kind === "foreign") continue;
        const lines = linesFromOCR(words ?? layerWords((await (await r.pdf.getPage(p.index + 1)).getTextContent()).items));
        if (!lines.length) continue;
        // 두 층이 겹친 쪽: Folane 층에 없는 줄은 macOS 층에서 가져온다
        p.lines = [...lines, ...unread(rest ? linesFromOCR(rest) : [], lines, 4)].sort((a, b) => b.y1 - a.y1 || a.x0 - b.x0);
        p.ocr = true;
        if (kind === "folane") own.push(p);
      }
      const english = (ps) => {
        const text = ps.flatMap((p) => p.lines.map((l) => l.text)).join(" "), all = letterCount(text);
        return all > 0 && (text.match(/[A-Za-z]/g) || []).length / all > 0.8;
      };
      // Folane 글자 인식은 한국어 인식기로 읽어 영어 문서에서 이름·제목을 놓친다 → 영어 문서만 영어 인식기로 한 번 더 읽는다(맥 층은 이미 정확하다)
      const mine = new Set(english(own) ? own : []);
      if (mine.size) foreign.push(...mine);
      if (foreign.length && !this.job.cancelled) {
        // 기존 글자 층이 거의 라틴 글자면 영어 인식기로(윈도우 내장 인식기)
        const lang = english(foreign) ? "en" : "ko";
        const why = mine.size === foreign.length ? "영어 문서라 영어 글자 인식으로 다시 읽는 중" : "스캔 위 글자 층이 부정확해 글자 인식으로 다시 읽는 중";
        // 이미 글자가 있는 쪽을 더 정확히 읽으려는 것이라, 인식기가 실패하면 있던 글자로 번역한다(1.39.2)
        let got = [];
        try { got = await runOCR(r.pdf, foreign.map((p) => p.index), (d, t, info) => this.progressBanner(`${why} ${d}/${t}쪽${info?.reading != null ? ` · ${info.reading + 1}쪽` : ""}`, d, t, "check"), stop, lang); } catch (e) { if (e?.code === "cancelled" || this.job.cancelled) throw e; }
        for (const o of got) {
          const p = foreign.find((x) => x.index === o.page);
          if (p && letterCount(o.lines.map((ws) => ws.map((w) => w.text).join(" ")).join(" ")) >= 20) {
            const fresh = linesFromOCR(o.lines);
            // 글자 인식이 원래 층과 거의 같은 글을 읽었으면 층이 정확한 것이다(ABBYY로 만든 전자책 스캔 등) → 층을 그대로 쓴다(1.26.4).
            // 그러지 않으면 정확한 층의 자리·크기를 버리고 들쭉날쭉한 인식 줄로 옮겨 목차 글씨가 작아지거나 어긋났다
            const layerText = p.lines.map((l) => l.text).join(" "), ocrText = fresh.map((l) => l.text).join(" ");
            if (!mine.has(p) && wordAgreement(layerText, ocrText) >= 0.85 && wordAgreement(ocrText, layerText) >= 0.85) continue;
            // 글자 인식이 통째로 놓친 줄(‘Seizo Morita***’)은 원래 글자 층의 줄을 그대로 보탠다(1.21.22) — 안 그러면 그 자리만 영어로 남았다
            // Folane 층에서는 글다운 줄만 보탠다(로고를 한글로 읽은 ‘으레’ 같은 조각은 빼고)
            const seen = mine.has(p) ? [...fresh, ...fresh.dropped] : fresh;
            const missed = unread(p.lines, seen, mine.has(p) ? 12 : 2);
            p.lines = [...fresh, ...missed.map((l) => ({ ...l, sup: undefined }))].sort((a, b) => b.y1 - a.y1 || a.x0 - b.x0);
            p.ocr = true;
          }
        }
        this.job.ocrPages = pages.filter((p) => p.ocr).length;
        this.job.enOCRMissing = lang === "en" && /^ko/i.test(ocrState.lastEngineLang || "");
      }
      if (this.job.cancelled) throw Object.assign(new Error("멈췄습니다"), { code: "cancelled" });
      const prep = await window.yeobaek.translate.prepare({ pages, target, source, assign, only, title: r.doc.name.replace(/\.pdf$/i, "") });
      if (!prep.ok) throw Object.assign(new Error(prep.error), { code: prep.code });
      this.job.id = prep.value.id;
      const samples = await this.sample(prep.value.fills);
      if (this.job.cancelled) throw Object.assign(new Error("멈췄습니다"), { code: "cancelled" });
      const done = await window.yeobaek.translate.finish(prep.value.id, samples);
      if (!done.ok) throw Object.assign(new Error(done.error), { code: done.code });
      const name = done.value.path.split(/[\\/]/).pop();
      const missing = prep.value.blocks - prep.value.translated;
      const secs = (Date.now() - this.job.startedAt) / 1000;
      this.card = null;
      this.setBanner([el("span.ocr-done-mark", {}, iconEl("check")), el("div", {},
        el("div.t1", { text: `${prep.value.translated}문단을 옮긴 번역본을 새 창으로 열었습니다 · ${name}` }),
        el("div.t2", { text: [this.job.brokenLayer ? "글자 정보가 깨진 PDF라 글자 인식으로 읽어 번역했습니다." : null,
          this.job.enOCRMissing ? "이 PC에는 영어 글자 인식기가 없어 한국어 인식기로 읽었습니다. 영어 이름·낱말을 놓친 곳은 원문으로 남습니다(윈도우 설정 › 시간 및 언어 › 언어에서 English를 추가하면 정확해집니다)." : null,
          only ? `번역한 ${done.value.kept}쪽만 담았습니다.` : null,
          missing ? `${missing}문단은 AI가 답하지 않아 원문 그대로 뒀습니다.` : "원본 파일은 그대로입니다.",
          `${secs < 60 ? `${Math.round(secs)}초` : `${Math.floor(secs / 60)}분 ${Math.round(secs % 60)}초`} 걸렸습니다.`].filter(Boolean).join(" ") })),
        iconButton("close", "닫기", () => this.setBanner(null))]);
      setTimeout(() => { if (this.banner?.querySelector(".t1")?.textContent.includes(name)) this.setBanner(null); }, 9000);
      return { ok: true, ...done.value, blocks: prep.value.blocks, translated: prep.value.translated, fills: prep.value.fills, brokenLayer: this.job.brokenLayer, layerScores: this.layerScores, ocrPages: this.job.ocrPages ?? 0 };
    } catch (err) {
      this.card = null;
      const cancelled = err.code === "cancelled" || this.job?.cancelled;
      if (cancelled) this.setBanner(null);
      else this.setBanner([iconEl("warning"), el("div.t1", { text: `번역본을 만들지 못했습니다: ${err.message ?? err}` }), iconButton("close", "닫기", () => this.setBanner(null))]);
      if (cancelled) r.toast("번역을 멈췄습니다");
      return { ok: false, error: String(err.message ?? err), code: err.code };
    } finally {
      this.job = null;
    }
  }

  /** 글자가 넉넉한 쪽(처음과 가운데) 두 개를 글자 인식해 글자 층과 견준다. 깨졌으면 true */
  async checkLayer(pages) {
    this.layerScores = null;
    this.ocrCache = new Map();
    const rich = pages.filter((p) => letterCount(p.lines.map((l) => l.text).join(" ")) >= 100);
    if (!rich.length) return false;
    // 처음·가운데 쪽 + 값싼 신호로 의심되는 쪽(최대 3개)
    const cheap = await window.yeobaek.translate.cheapCheck(rich.map((p) => p.lines.map((l) => l.text).join("\n")));
    const suspects = rich.filter((_, k) => cheap[k]).slice(0, 3);
    const picks = [...new Set([rich[0], rich[Math.floor(rich.length / 2)], ...suspects])];
    this.progressBanner("글자 정보가 화면 글자와 맞는지 확인하는 중…", null, null, "check");
    let ocr;
    try { ocr = await runOCR(this.reader.pdf, picks.map((p) => p.index), null, () => this.job?.cancelled); } catch { return false; }
    for (const o of ocr) this.ocrCache.set(o.page, o);
    const samples = picks.map((p) => ({
      layer: p.lines.map((l) => l.text).join("\n"),
      ocr: (ocr.find((o) => o.page === p.index)?.lines ?? []).map((ws) => ws.map((w) => w.text).join(" ")).join("\n"),
    })).filter((x) => letterCount(x.ocr) >= 50);
    if (!samples.length) return false;
    const r = await window.yeobaek.translate.layerCheck(samples);
    this.layerScores = r.scores;
    return r.broken;
  }

  /** 배경을 칠할 문단(글자가 그림에 박힌 스캔 문서 등)의 배경색·글자색을 쪽 그림에서 잰다 */
  async sample(fills) {
    const out = {};
    const scale = 2;
    for (const f of fills ?? []) {
      const page = await this.reader.pdf.getPage(f.index + 1);
      // 돌린 쪽(/Rotate)도 쪽 좌표 그대로 그린다: 문단 자리와 칠하는 자리가 모두 쪽 좌표다
      const vp = page.getViewport({ scale, rotation: 0 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.DISABLE }).promise;
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      out[f.index] = {};
      for (const { id, rect, size = 10, lines = 1, cover = null } of f.rects) {
        const [ax, ay] = vp.convertToViewportPoint(rect[0] - 1.5, rect[1] - 1.5);
        const [bx, by] = vp.convertToViewportPoint(rect[2] + 1.5, rect[3] + 1.5);
        const box = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
        const s = sampleRect(img, canvas.width, canvas.height, box);
        if (!s) continue;
        // 글자 인식 상자가 낱말 끝까지 닿지 않으면(윈도우 한국어 인식기가 영어 이름을 짧게 잡음: ‘Seizo Morita***’) 잉크가 이어지는 데까지 칠한다(1.21.22).
        // 낱말 사이보다 넓은 빈 곳(글자 크기의 0.6배)이 나오면 멈추고, 문단 너비의 40%와 옆 글 자리(cover)를 넘지 않는다(1.39.1).
        // 예전에는 한 줄 높이(19.6pt)까지 건너뛰어, 단 사이가 그보다 좁은 두 단 논문에서 옆 단의 번역 글을 덮었다
        const top = Math.max(0, Math.round(box[1])), end = Math.min(canvas.height, Math.round(box[3]));
        const ink = (x) => {
          if (x < 0 || x >= canvas.width) return false;
          let hit = 0;
          for (let y = top; y < end; y += 1) {
            const k = (y * canvas.width + x) * 4;
            if (Math.abs(img[k] - s.bg[0]) + Math.abs(img[k + 1] - s.bg[1]) + Math.abs(img[k + 2] - s.bg[2]) > 150) hit++;
          }
          // 문단 높이를 거의 다 덮는 열은 글자가 아니라 세로줄(단 가름줄·표 테두리)이나 그림 가장자리다
          return hit > 0 && hit < (lines > 1 ? 0.75 : 0.95) * (end - top);
        };
        // 위아래로 넉넉히 덮는 자리(overlayHTML의 padY) 안에 가로줄(제목 위아래 괘선·표 줄)이 있으면 그 앞까지만 칠한다(1.39.1)
        const pad = Math.max(1.5, 0.3 * size) * scale, edge = 1.5 * scale, need = Math.min(40 * scale, 0.6 * (box[2] - box[0]));
        const long = (y) => {
          if (y < 0 || y >= canvas.height) return false;
          for (let x = Math.max(0, Math.round(box[0])), run = 0; x < Math.min(canvas.width, box[2]); x++) {
            const k = (y * canvas.width + x) * 4;
            run = Math.abs(img[k] - s.bg[0]) + Math.abs(img[k + 1] - s.bg[1]) + Math.abs(img[k + 2] - s.bg[2]) > 150 ? run + 1 : 0;
            if (run >= need) return true;
          }
          return false;
        };
        // 2.5pt보다 두꺼운 것은 줄이 아니라 로고·그림의 테두리다: 거기서 멈추면 글자 윗부분이 실처럼 남았다
        const rule = (y) => { if (!long(y)) return false; let n = 1; for (let k = 1; n <= 2.5 * scale && long(y - k); k++) n++; for (let k = 1; n <= 2.5 * scale && long(y + k); k++) n++; return n <= 2.5 * scale; };
        const clear = (from, dir) => { for (let d = 0; d <= pad + 1; d++) if (rule(Math.round(from) + dir * d)) return Math.max(0, d - 1) / scale; return null; };
        // 스캔 잡티 한두 점은 세지 않는다
        const filled = (y) => { let n = 0; for (let x = Math.max(0, Math.round(box[0])); x < Math.min(canvas.width, box[2]) && n < 4; x++) { const k = (y * canvas.width + x) * 4; if (Math.abs(img[k] - s.bg[0]) + Math.abs(img[k + 1] - s.bg[1]) + Math.abs(img[k + 2] - s.bg[2]) > 150) n++; } return n >= 4; };
        // 넉넉히 덮는 자리에 이웃 줄의 글자가 시작하면 그 앞 빈 줄까지만 칠한다(1.39.2): 번역하지 않고 남는 아랫줄(‘October-December 2019’)의 윗부분이 잘렸다
        const quiet = (from, dir) => { let blank = -1; for (let d = 0; d <= pad + 1; d++) { const y = Math.round(from) + dir * d; if (y < 0 || y >= canvas.height) break; if (!filled(y)) blank = d; else if (blank >= 0) return blank / scale; } return null; };
        const near = (from, dir) => { const v = [clear(from, dir), quiet(from, dir)].filter((n) => n != null); return v.length ? Math.min(...v) : null; };
        s.up = near(box[1] + edge, -1); s.down = near(box[3] - edge, 1);
        // 상자가 넉넉해 아랫줄 글자 윗부분까지 들어온 때(맥이 읽은 글자 층의 이메일 줄)는 상자 안의 빈 줄까지만 칠한다. 제 글자는 아래로 삐친 획까지 빈 줄 없이 이어진다
        const foot = Math.round(box[3] - edge);
        if (filled(foot)) for (let d = 1; d <= 0.35 * size * scale; d++) if (!filled(foot - d)) { s.down = -d / scale; break; }
        // 글자 인식 상자가 위 가로줄까지 잡으면(Tesseract) 번역 글이 그 줄에 걸쳤다 → 줄 아래에서 글자가 시작하는 높이를 첫 줄 자리로 쓰고, 줄은 덮지 않는다
        const first = Math.round(box[1] + edge);
        let under = -1;
        if (box[2] - box[0] >= 40 * scale) for (let y = first - 1; y <= first + 0.5 * size * scale; y++) if (rule(y)) under = y;
        const dark = (y) => { for (let x = Math.max(0, Math.round(box[0])); x < Math.min(canvas.width, box[2]); x++) { const k = (y * canvas.width + x) * 4; if (Math.abs(img[k] - s.bg[0]) + Math.abs(img[k + 1] - s.bg[1]) + Math.abs(img[k + 2] - s.bg[2]) > 150) return true; } return false; };
        if (under >= 0) {
          let y = under + 1;
          while (y < end && !dark(y)) y++;
          if (y < end) s.top = vp.convertToPdfPoint(0, y)[1];
          s.up = Math.min(s.up ?? 0, (first - under - 1) / scale);
        }
        // 바로 앞 문단과의 사이에 가로줄이 있으면 이어 흘리지 않는다: 앞 문단의 번역 글이 짧으면 이 문단이 줄 위로 올라왔다.
        // 로고·그림이나 번역하지 않은 글이 끼어 있어도 마찬가지다(1.39.2: 번역 글이 CC 표시 위로 올라와 겹쳤다)
        const before = f.rects.find((r) => r.id === id - 1);
        if (before && before.rect[1] > rect[3] - 0.3 * size && before.rect[1] - rect[3] < 8 * size) {
          const y0 = Math.round(vp.convertToViewportPoint(0, before.rect[1])[1]), side = 0.4 * size * scale;
          for (let y = y0; y <= Math.max(first, under); y++) if (rule(y)) { s.cut = true; break; }
          let rows = 0;
          for (let y = Math.ceil(y0 + side); y < first - side; y++) if (filled(y)) rows++;
          if (rows >= 0.5 * size * scale) s.cut = true;
        }
        const stop = Math.max(5, 0.6 * size * scale), far = 0.4 * (box[2] - box[0]);
        const wall = (x) => vp.convertToViewportPoint(x, 0)[0];
        // 속이 찬 덩어리(그래프 범례의 색 네모·아이콘)는 글자가 아니다: 글자 크기의 절반 넘게 이어진 세로 획이 0.4배 넓이로 붙어 있으면 그 앞에서 멈춘다
        const tall = 0.5 * size * scale, wide = Math.ceil(0.4 * size * scale);
        const full = (x) => {
          if (x < 0 || x >= canvas.width) return false;
          for (let y = top, run = 0; y < end; y++) {
            const k = (y * canvas.width + x) * 4;
            run = Math.abs(img[k] - s.bg[0]) + Math.abs(img[k + 1] - s.bg[1]) + Math.abs(img[k + 2] - s.bg[2]) > 150 ? run + 1 : 0;
            if (run >= tall) return true;
          }
          return false;
        };
        const block = (x, dir) => { for (let d = 0; d < wide; d++) if (!full(x + dir * d)) return false; return true; };
        const grow = (from, dir, bound) => {
          let x = Math.round(from), last = x, gap = 0;
          while (Math.abs(x - from) < far && gap < stop) { x += dir; if (dir * (x - bound) > 0 || block(x, dir)) break; if (ink(x)) { last = x; gap = 0; } else gap++; }
          return last;
        };
        const nx0 = grow(box[0], -1, cover ? wall(cover[0]) : 0), nx1 = grow(box[2], 1, cover ? wall(cover[1]) : canvas.width);
        if (nx0 < box[0] - 1 || nx1 > box[2] + 1) {
          const [px0, py0] = vp.convertToPdfPoint(nx0 - 1, box[3]);
          const [px1, py1] = vp.convertToPdfPoint(nx1 + 1, box[1]);
          s.rect = [Math.min(px0, px1), Math.min(py0, py1), Math.max(px0, px1), Math.max(py0, py1)];
        }
        out[f.index][id] = s;
      }
    }
    return out;
  }

  cancel() {
    if (!this.job) return;
    this.job.cancelled = true;
    if (this.job.id) window.yeobaek.translate.cancel(this.job.id);
    this.progressBanner("멈추는 중…");
    const stop = this.card?.querySelector(".tp-stop");
    if (stop) { stop.disabled = true; stop.textContent = "멈추는 중…"; }
  }
}
