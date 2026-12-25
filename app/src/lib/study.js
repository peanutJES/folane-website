// 공부 도구(1.39): 복습 카드 간격 · 읽은 시간과 진도 · 여러 기기 합치기 · 본문에서 그림·표와 제목 찾기.
// 윈도우·안드로이드·웹 화면(ES import)과 main/host(require), 맥(JavaScriptCore, globalThis.FolaneStudy)이 같은 코드를 쓴다.
// 화면도 저장도 하지 않는다. 명세: scripts/specs/1.39-winter-study.md
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FolaneStudy = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DAY = 86400000;
  const CARD_TOMB_DAYS = 60, KEEP_DAYS = 400;
  /** 복습 간격(일). 새 카드는 다음 날 처음 묻는다 */
  const STEPS = [1, 3, 7, 16, 35, 75, 150];

  const nfc = (s) => String(s ?? "").normalize("NFC");
  const time = (s) => { const t = Date.parse(s || ""); return Number.isFinite(t) ? t : 0; };
  const isDay = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ""));
  const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const pad = (n) => String(n).padStart(2, "0");

  /** 문서 열쇠: 파일 이름(기기마다 경로가 달라도 이어지게) */
  const docKey = (name) => nfc(name).trim().toLocaleLowerCase("ko");
  /** 이 기기 날짜 → "2026-12-25" */
  function dayKey(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function addDays(day, n) {
    const [y, m, d] = String(day).split("-").map(Number);
    const t = new Date(Date.UTC(y, m - 1, d) + n * DAY);
    return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
  }
  const daysBetween = (a, b) => Math.round((Date.UTC(...ymd(b)) - Date.UTC(...ymd(a))) / DAY);
  function ymd(day) { const [y, m, d] = String(day).split("-").map(Number); return [y, m - 1, d]; }

  // ---------- 저장 형식 ----------

  const empty = () => ({ version: 1, cards: [], docs: {}, days: {}, goal: { minutes: 60, updated: null } });

  function cleanCard(c) {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !c.id) return null;
    return {
      id: c.id, kind: c.kind === "qa" ? "qa" : "blank", front: nfc(c.front), back: nfc(c.back), nth: Math.floor(num(c.nth)),
      doc: nfc(c.doc), page: Number.isInteger(c.page) && c.page >= 0 ? c.page : null, quote: nfc(c.quote),
      created: c.created || c.updated || null, updated: c.updated || c.created || null, deleted: !!c.deleted,
      due: isDay(c.due) ? c.due : null, step: Math.min(STEPS.length - 1, Math.floor(num(c.step))), last: isDay(c.last) ? c.last : null,
      reviews: Math.floor(num(c.reviews)), lapses: Math.floor(num(c.lapses)),
    };
  }
  const HEX = /^[0-9a-f]*$/;
  function cleanDoc(d) {
    if (!d || typeof d !== "object") return null;
    return { name: nfc(d.name), pages: Math.floor(num(d.pages)), page: Math.floor(num(d.page)), seen: HEX.test(String(d.seen ?? "")) ? String(d.seen ?? "") : "", updated: d.updated || null };
  }
  function cleanDays(days) {
    const out = {};
    for (const [day, devs] of Object.entries(days && typeof days === "object" ? days : {})) {
      if (!isDay(day) || !devs || typeof devs !== "object") continue;
      for (const [dev, v] of Object.entries(devs)) {
        if (!v || typeof v !== "object") continue;
        const read = {};
        for (const [k, s] of Object.entries(v.read && typeof v.read === "object" ? v.read : {})) if (num(s)) read[k] = Math.round(num(s));
        ((out[day] ??= {})[dev]) = { read, focus: Math.floor(num(v.focus)), focusSec: Math.round(num(v.focusSec)), reviews: Math.floor(num(v.reviews)) };
      }
    }
    return out;
  }

  /** 파일 내용(문자열·객체) → 자료. 망가진 파일이면 빈 것 */
  function parse(text) {
    let v = text;
    if (typeof text === "string") { try { v = JSON.parse(text); } catch { v = null; } }
    if (!v || typeof v !== "object") return empty();
    const docs = {};
    for (const [k, d] of Object.entries(v.docs && typeof v.docs === "object" ? v.docs : {})) { const c = cleanDoc(d); if (c) docs[nfc(k)] = c; }
    const min = Math.round(num(v.goal?.minutes));
    return {
      version: 1, cards: Array.isArray(v.cards) ? v.cards.map(cleanCard).filter(Boolean) : [], docs, days: cleanDays(v.days),
      goal: { minutes: min ? Math.min(600, Math.max(5, min)) : 60, updated: v.goal?.updated || null },
    };
  }
  /** 저장 직전 디스크 읽기용: 비었으면 빈 것, 내용이 있는데 깨졌으면 예외(반쯤 받은 파일을 빈 것으로 읽고 덮어쓰지 않게) */
  function parseStrict(text) {
    if (text == null || (typeof text === "string" && !text.trim())) return empty();
    let v = text;
    if (typeof text === "string") { try { v = JSON.parse(text); } catch { throw new Error("공부 기록 파일(.folane/study.json)을 읽지 못했습니다. 다른 기기에서 아직 받는 중일 수 있으니 잠시 뒤 다시 하십시오."); } }
    if (!v || typeof v !== "object" || Array.isArray(v) || (v.cards != null && !Array.isArray(v.cards))) throw new Error("공부 기록 파일(.folane/study.json)의 형식이 맞지 않습니다.");
    return parse(v);
  }
  /** 열쇠 차례를 늘 같게 적는다(두 기기가 같은 내용을 서로 다른 글자로 되풀이해 저장하지 않게) */
  const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  function serialize(data) {
    const d = parse(data);
    const days = sorted(d.days);
    for (const k of Object.keys(days)) { days[k] = sorted(days[k]); for (const v of Object.values(days[k])) v.read = sorted(v.read); }
    return JSON.stringify({ ...d, docs: sorted(d.docs), days }) + "\n";
  }

  /** 두 사본을 합친다: 카드·문서·목표는 늦게 고친 쪽(읽은 쪽 표시는 합집합), 날 기록은 기기별 값마다 큰 쪽 */
  function merge(a0, b0, now = Date.now()) {
    const a = parse(a0), b = parse(b0);
    const cards = new Map();
    for (const c of [...a.cards, ...b.cards]) { const had = cards.get(c.id); if (!had || time(c.updated) >= time(had.updated)) cards.set(c.id, c); }
    const docs = { ...a.docs };
    for (const [k, d] of Object.entries(b.docs)) {
      const had = docs[k];
      if (!had) { docs[k] = d; continue; }
      const late = time(d.updated) >= time(had.updated) ? d : had;
      // 쪽수가 다른 사본(다른 판)이면 늦은 쪽만 따른다
      docs[k] = had.pages && d.pages && had.pages !== d.pages ? late : { ...late, seen: orHex(had.seen, d.seen) };
    }
    const days = {};
    const oldest = dayKey(new Date(now - KEEP_DAYS * DAY));
    for (const src of [a.days, b.days]) for (const [day, devs] of Object.entries(src)) {
      if (day < oldest) continue;
      for (const [dev, v] of Object.entries(devs)) {
        const t = ((days[day] ??= {})[dev] ??= { read: {}, focus: 0, focusSec: 0, reviews: 0 });
        for (const [k, s] of Object.entries(v.read)) t.read[k] = Math.max(t.read[k] ?? 0, s);
        t.focus = Math.max(t.focus, v.focus); t.focusSec = Math.max(t.focusSec, v.focusSec); t.reviews = Math.max(t.reviews, v.reviews);
      }
    }
    return {
      version: 1,
      cards: [...cards.values()].filter((c) => !(c.deleted && now - time(c.updated) > CARD_TOMB_DAYS * DAY)).sort((x, y) => time(x.created) - time(y.created) || (x.id < y.id ? -1 : 1)),
      docs, days, goal: time(b.goal.updated) >= time(a.goal.updated) ? b.goal : a.goal,
    };
  }

  // ---------- 읽은 쪽 표시(쪽마다 1비트, 16진 글자) ----------

  function orHex(x, y) {
    let out = "";
    for (let i = 0; i < Math.max(x.length, y.length); i++) out += ((parseInt(x[i] || "0", 16) || 0) | (parseInt(y[i] || "0", 16) || 0)).toString(16);
    return out;
  }
  function markSeen(hex, page) {
    const i = page >> 2;
    const h = hex.padEnd(i + 1, "0");
    return h.slice(0, i) + ((parseInt(h[i], 16) || 0) | (1 << (page & 3))).toString(16) + h.slice(i + 1);
  }
  const isSeen = (hex, page) => !!((parseInt(hex[page >> 2] || "0", 16) || 0) & (1 << (page & 3)));
  function seenCount(hex, pages = Infinity) {
    let n = 0;
    for (let i = 0; i < hex.length; i++) { const v = parseInt(hex[i], 16) || 0; for (let k = 0; k < 4; k++) if (v & (1 << k) && i * 4 + k < pages) n++; }
    return n;
  }
  /** 문서 진도 { read, pages, done, page } — 읽은 쪽이 하나도 없으면 null */
  function progressOf(data, name) {
    const d = data.docs[docKey(name)];
    if (!d || !d.pages) return null;
    const read = Math.min(d.pages, seenCount(d.seen, d.pages));
    return read ? { read, pages: d.pages, done: read >= d.pages, page: d.page } : null;
  }

  // ---------- 적기 ----------

  function slot(data, day, device) { return ((data.days[day] ??= {})[device] ??= { read: {}, focus: 0, focusSec: 0, reviews: 0 }); }
  /** 읽은 시간(초)과 본 쪽을 더한다. data를 고쳐 돌려준다 */
  function addReading(data, { name, pages, page = 0, seen = [], sec = 0, device, now = new Date() }) {
    const k = docKey(name);
    if (!k) return data;
    if (sec > 0) { const s = slot(data, dayKey(now), device); s.read[k] = (s.read[k] ?? 0) + Math.round(sec); }
    const had = data.docs[k];
    const base = had && (!pages || !had.pages || had.pages === pages) ? had : { seen: "" };
    let hex = base.seen;
    for (const p of seen) if (p >= 0 && (!pages || p < pages)) hex = markSeen(hex, p);
    data.docs[k] = { name: nfc(name), pages: pages || base.pages || 0, page, seen: hex, updated: now.toISOString() };
    return data;
  }
  function addFocus(data, { sec, done, device, now = new Date() }) {
    const s = slot(data, dayKey(now), device);
    s.focusSec += Math.round(sec);
    if (done) s.focus += 1;
    return data;
  }
  function addReview(data, { n = 1, device, now = new Date() }) { slot(data, dayKey(now), device).reviews += n; return data; }
  function setGoal(data, minutes, now = new Date()) { data.goal = { minutes: Math.min(600, Math.max(5, Math.round(minutes))), updated: now.toISOString() }; return data; }

  // ---------- 보기 ----------

  function dayStats(data, day) {
    const out = { day, readSec: 0, focus: 0, focusSec: 0, reviews: 0, docs: {} };
    for (const v of Object.values(data.days[day] ?? {})) {
      for (const [k, s] of Object.entries(v.read)) { out.readSec += s; out.docs[k] = (out.docs[k] ?? 0) + s; }
      out.focus += v.focus; out.focusSec += v.focusSec; out.reviews += v.reviews;
    }
    return out;
  }
  /** 오늘까지 n일(앞이 옛날) */
  function recentDays(data, today, n = 7) { return Array.from({ length: n }, (_, i) => dayStats(data, addDays(today, i - n + 1))); }
  /** 이어 온 날: 1분 넘게 읽었거나 복습·집중을 한 날이 끊이지 않은 수. 오늘 아직 안 했으면 어제까지 센다 */
  function streak(data, today) {
    const did = (day) => { const s = dayStats(data, day); return s.readSec >= 60 || s.reviews > 0 || s.focus > 0; };
    let day = did(today) ? today : addDays(today, -1), n = 0;
    while (n < KEEP_DAYS && did(day)) { n++; day = addDays(day, -1); }
    return n;
  }
  /** 요즘 n일 동안 많이 읽은 문서 [{ key, name, sec, progress }] */
  function topDocs(data, today, n = 7, max = 6) {
    const sum = {};
    for (const d of recentDays(data, today, n)) for (const [k, s] of Object.entries(d.docs)) sum[k] = (sum[k] ?? 0) + s;
    return Object.entries(sum).filter(([, s]) => s >= 20).sort((a, b) => b[1] - a[1]).slice(0, max)
      .map(([key, sec]) => ({ key, name: data.docs[key]?.name || key, sec, progress: progressOf(data, key) }));
  }

  // ---------- 복습 카드 ----------

  const newId = (now) => `c-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  function newCard({ kind = "blank", front, back, nth = 0, doc = "", page = null, quote = "" }, now = new Date()) {
    const at = now.toISOString();
    return cleanCard({ id: newId(now), kind, front: nfc(front).trim(), back: nfc(back).trim(), nth, doc, page, quote, created: at, updated: at, due: addDays(dayKey(now), 1), step: 0, last: null, reviews: 0, lapses: 0 });
  }
  const liveCards = (data) => data.cards.filter((c) => !c.deleted);
  /** 같은 앞면·뒷면·문서의 카드가 이미 있는지 */
  function findSame(data, c) { const f = nfc(c.front).trim(), b = nfc(c.back).trim(); return liveCards(data).find((x) => x.front === f && x.back === b && (x.kind !== "blank" || (x.nth || 0) === (c.nth || 0)) && docKey(x.doc) === docKey(c.doc)) ?? null; }
  const isDue = (c, today) => !c.deleted && (c.due == null || c.due <= today);
  /** 오늘 복습할 카드(오래 밀린 것부터) */
  function dueCards(data, today, docName = null) {
    const k = docName == null ? null : docKey(docName);
    return data.cards.filter((c) => isDue(c, today) && (k == null || docKey(c.doc) === k)).sort((a, b) => ((a.due ?? "") < (b.due ?? "") ? -1 : (a.due ?? "") > (b.due ?? "") ? 1 : time(a.created) - time(b.created)));
  }
  /**
   * 카드를 풀고 난 뒤의 다음 자리. result: "good" 알았음 | "hard" 애매함 | "again" 몰랐음.
   * 날이 되지 않은 카드를 미리 풀거나 같은 날 다시 푼 것으로는 간격을 늘리지 않는다. 몰랐으면 언제든 처음부터
   */
  function grade(card, result, now = new Date()) {
    const today = dayKey(now), c = { ...card, reviews: card.reviews + 1, updated: now.toISOString() };
    if (result === "again") return { ...c, step: 0, due: addDays(today, 1), last: today, lapses: card.last === today && card.step === 0 ? card.lapses : card.lapses + 1 };
    if (card.last === today || !isDue(card, today)) return c;
    const step = result === "good" ? Math.min(card.step + 1, STEPS.length - 1) : card.step;
    const days = result === "good" ? STEPS[step] : Math.max(1, Math.round(STEPS[step] / 2));
    return { ...c, step, due: addDays(today, days), last: today };
  }
  /** 단추에 보일 다음 간격(일) */
  function nextDays(card, result, now = new Date()) { return daysBetween(dayKey(now), grade(card, result, now).due); }
  function putCard(data, card) { const i = data.cards.findIndex((c) => c.id === card.id); if (i >= 0) data.cards[i] = card; else data.cards.push(card); return data; }
  function removeCard(data, id, now = new Date()) { const c = data.cards.find((x) => x.id === id); if (c) { c.deleted = true; c.updated = now.toISOString(); } return data; }
  /** 답이 앞면에 여러 번 나올 때, 글자 자리 at의 것이 몇 번째인지(0부터) */
  function nthOf(front, back, at) { let n = 0; for (let i = front.indexOf(back); back && i >= 0 && i < at; i = front.indexOf(back, i + 1)) n++; return n; }
  /** 빈칸의 글자 자리. 없으면 -1 */
  function blankAt(card) {
    if (!card.back) return -1;
    let at = card.front.indexOf(card.back);
    for (let n = card.nth || 0, i = at; n > 0 && i >= 0; n--) { i = card.front.indexOf(card.back, i + 1); if (i >= 0) at = i; }
    return at;
  }
  /** 빈칸 카드의 앞면을 셋으로: [앞, 답, 뒤] — 답이 앞면에 없으면 null */
  function blankParts(card) { const i = blankAt(card); return i < 0 ? null : [card.front.slice(0, i), card.back, card.front.slice(i + card.back.length)]; }

  // ---------- 카드에 담을 문장 ----------

  /** 고른 자리가 로마자 낱말 가운데서 끝나면 낱말 끝까지 넓힌다(손가락으로 끌면 자주 그렇다). 한글은 조사를 떼고 고를 수 있게 그대로 둔다 */
  function wholeWords(text, from, to) {
    const letter = (c) => !!c && /[A-Za-z0-9\u00C0-\u024F]/.test(c);
    while (from > 0 && letter(text[from]) && letter(text[from - 1])) from--;
    while (to < text.length && letter(text[to - 1]) && letter(text[to])) to++;
    return [from, to];
  }
  /**
   * 글에서 찾는 말의 자리 → { at, length }. 같은 말이 여러 번 나오면 letters(그 자리 앞의 글자 수, 빈칸은 세지 않음)에 가장 가까운 것.
   * letters가 0보다 작으면 처음 것. 띄어쓰기는 보지 않는다
   */
  function locate(text, term, letters = -1) {
    const chars = [...String(term || "").replace(/\s+/g, "")].map((c) => c.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&"));
    if (!text || !chars.length) return null;
    const re = new RegExp(chars.join("\\s*"), "g");
    let best = null, off = Infinity, seen = 0, from = 0, m;
    while ((m = re.exec(text))) {
      if (letters < 0) return { at: m.index, length: m[0].length };
      seen += text.slice(from, m.index).replace(/\s+/g, "").length; from = m.index;
      const d = Math.abs(seen - letters);
      if (d < off) { off = d; best = { at: m.index, length: m[0].length }; } else break; // 뒤로 갈수록 멀어진다
      re.lastIndex = m.index + 1;
    }
    return best;
  }
  const ABBR = /(?:^|[\s([“"‘'])(?:al|e\.g|i\.e|etc|cf|vs|viz|figs?|nos?|vols?|pp?|eds?|trans|dr|mrs?|ms|prof|st|jr|sr|inc|ltd|co|corp|ca|approx|op|cit|ibid|eqs?|secs?|chs?|arts?|dept|univ|[a-z]|(?:[a-z]\.)+[a-z])$/i;
  /** 자리 at부터 len 글자가 든 문장 → [처음, 끝]. ‘et al.’·‘Fig.’·머리글자·목록 번호의 마침표에서는 끊지 않는다. 아주 긴 문장은 고른 말 둘레만 */
  function sentenceAt(text, at, len = 0, max = 420) {
    const END = /[.!?。…]+([”"’'」』)\]]*)(?:\d{1,3}\)?)?(?=\s|$)/g;
    let from = 0, to = text.length, m;
    while ((m = END.exec(text))) {
      const stop = m.index + m[0].length;
      if (m[0][0] === "." && (ABBR.test(text.slice(Math.max(0, m.index - 14), m.index)) || /^\s*\d{1,2}$/.test(text.slice(from, m.index)))) continue;
      if (/^\s*[a-z,;:)]/.test(text.slice(stop, stop + 3))) continue;
      if (stop <= at) { from = stop; continue; }
      if (m.index >= at + len - 1) { to = m.index + /^[.!?。…]+/.exec(m[0])[0].length + m[1].length; break; }
    }
    while (from < at && /\s/.test(text[from])) from++;
    if (to - from > max) {
      const room = Math.max(40, Math.floor((max - len) / 2));
      const a = Math.max(from, at - room), b = Math.min(to, at + len + room);
      if (a > from) { const s = text.indexOf(" ", a); from = s >= 0 && s < at ? s + 1 : a; }
      if (b < to) { const s = text.lastIndexOf(" ", b); to = s > at + len ? s : b; }
    }
    return [from, Math.max(to, at + len)];
  }

  // ---------- 본문의 줄 ----------

  /** pdf.js 글 조각(getTextContent().items)과 쪽 변환(viewport.transform) → linesOf가 받는 조각. 돌려 찍은 글(여백의 세로 글)은 뺀다 */
  function itemsOf(textItems, t) {
    const out = [];
    for (const it of textItems) {
      if (!it.str?.trim() || !it.transform) continue;
      const b = it.transform, m = [t[0] * b[0] + t[2] * b[1], t[1] * b[0] + t[3] * b[1], t[0] * b[2] + t[2] * b[3], t[1] * b[2] + t[3] * b[3], t[0] * b[4] + t[2] * b[5] + t[4], t[1] * b[4] + t[3] * b[5] + t[5]];
      if (Math.abs(m[1]) > 0.2 * Math.abs(m[0])) continue;
      out.push({ str: it.str, x: m[4], y: m[5], w: it.width, size: Math.hypot(m[2], m[3]), font: it.fontName });
    }
    return out;
  }
  /**
   * 글 조각 → 줄 조각. items: [{ str, x, y, w, size, font, bold }] (y는 글자 밑줄 자리, 쪽 위에서 아래로 커지는 좌표. font는 글꼴을 가르는 아무 이름)
   * 한 줄에서 글자 크기 1.7배 넘게 떨어진 곳은 나눈다(단·표 칸). 돌려줌: [{ text, x0, y0, x1, y1, size, font, bold, lead, row }]
   * lead: 첫머리 짧은 말만 글꼴이 다른 줄(‘그림 2’만 굵은 제목 줄)
   */
  function linesOf(items) {
    const list = (items || []).filter((it) => it && String(it.str).trim() && it.size > 0 && it.w >= 0).sort((a, b) => a.y - b.y || a.x - b.x);
    const rows = [];
    for (const it of list) {
      let row = null;
      for (let i = rows.length - 1; i >= 0 && i >= rows.length - 6; i--) if (Math.abs(rows[i].y - it.y) <= 0.32 * Math.min(rows[i].size, it.size) + 0.3) { row = rows[i]; break; }
      if (row) { row.items.push(it); if (it.size > row.size) { row.size = it.size; row.y = it.y; } } else rows.push({ y: it.y, size: it.size, items: [it] });
    }
    for (const row of rows) row.items.sort((a, b) => a.x - b.x);
    const gutter = gutterOf(rows);
    const out = [];
    rows.forEach((row, ri) => {
      let cur = null;
      const push = () => { if (cur && cur.text.trim()) { const n = cur.chars || 1, main = [...cur.fonts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ""; out.push({ text: nfc(cur.text).replace(/\s+/g, " ").trim(), x0: cur.x0, x1: cur.x1, y0: row.y - cur.size * 0.86, y1: row.y + cur.size * 0.24, size: cur.size, font: main, bold: cur.boldChars / n > 0.6, lead: !!cur.first && cur.first[0] !== main && cur.first[1] <= 14, row: ri }); } };
      for (const it of row.items) {
        const len = String(it.str).trim().length;
        if (cur && (it.x - cur.x1 > 1.7 * Math.max(cur.size, it.size) || (gutter && cur.x1 <= gutter + 1 && it.x >= gutter - 1 && it.x - cur.x1 > 0.5 * it.size))) { push(); cur = null; }
        if (!cur) cur = { text: "", x0: it.x, x1: it.x, size: 0, chars: 0, boldChars: 0, weight: 0, fonts: new Map() };
        else if (it.x - cur.x1 > 0.16 * it.size && !/\s$/.test(cur.text)) cur.text += " ";
        cur.text += it.str;
        cur.x1 = Math.max(cur.x1, it.x + it.w);
        if (len > cur.weight) { cur.weight = len; cur.size = it.size; }
        cur.chars += len; if (it.bold) cur.boldChars += len;
        if (it.font) { cur.fonts.set(it.font, (cur.fonts.get(it.font) ?? 0) + len); if (!cur.first) cur.first = [it.font, len, true]; else if (cur.first[2] && cur.first[0] === it.font) cur.first[1] += len; else cur.first[2] = false; }
      }
      push();
    });
    return out;
  }

  /**
   * 두 단 사이 빈 자리(x). 단 사이가 글자 크기 1.7배보다 좁은 논문은 왼쪽 단과 오른쪽 단이 한 줄로 붙는다.
   * 여러 줄이 쪽 가운데쯤 같은 자리를 비워 두었고, 그 자리를 가로지르는 줄은 드물 때만
   */
  function gutterOf(rows) {
    const gaps = [], ends = [];
    for (const row of rows) for (let i = 0; i < row.items.length; i++) {
      const a = row.items[i], b = row.items[i + 1];
      ends.push(a.x, a.x + a.w);
      if (b && b.x - (a.x + a.w) > 0.6 * Math.max(a.size, b.size)) gaps.push([a.x + a.w, b.x]);
    }
    if (gaps.length < 8) return 0;
    ends.sort((a, b) => a - b);
    const lo = ends[Math.floor(ends.length * 0.02)], hi = ends[Math.min(ends.length - 1, Math.floor(ends.length * 0.98))];
    let best = 0, most = 0;
    for (const [from, to] of gaps) {
      const x = (from + to) / 2, at = (x - lo) / (hi - lo || 1);
      if (at < 0.38 || at > 0.62) continue;
      const open = gaps.filter((g) => g[0] <= x + 0.5 && g[1] >= x - 0.5).length;
      if (open > most) { most = open; best = x; }
    }
    if (most < 8) return 0;
    const cross = rows.filter((r) => r.items.some((it) => it.x < best - 3 && it.x + it.w > best + 3)).length;
    return most >= cross * 1.5 ? best : 0;
  }

  /** 문서의 모든 줄(필요할 때 한 번만 만든다) */
  function corpusOf(pages) { let all = null; return () => (all ??= pages.map((p) => p.lines.map((l) => l.text).join("\n")).join("\n")); }
  /** 두 줄로 나뉜 제목 잇기. 한글은 낱말 가운데서도 줄이 바뀌므로, 붙인 꼴이 문서의 다른 곳에 있으면 띄지 않는다 */
  function joinTwo(a, b, corpus) {
    if (/[-‐]$/.test(a)) return /[a-z][-‐]$/.test(a) && /^[a-z]/.test(b) ? a.slice(0, -1) + b : a + b;
    const last = /[가-힣]+$/.exec(a)?.[0], first = /^[가-힣]+/.exec(b)?.[0];
    if (last && first && last.length + first.length >= 3 && corpus().includes(last + first.slice(0, 2))) return a + b;
    return `${a} ${b}`;
  }

  /** 본문 글자 크기: 글자 수가 가장 많은 크기(0.5 단위) */
  function bodySize(pages) {
    const count = new Map();
    for (const p of pages) for (const l of p.lines) { const k = Math.round(l.size * 2) / 2; count.set(k, (count.get(k) ?? 0) + l.text.length); }
    return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  }
  /**
   * 본문에 쓰인 글꼴이 아닌 줄인지 알려 주는 함수. 굵기를 모르는 곳(pdf.js)에서도 제목은 대개 다른 글꼴이다.
   * 본문 글꼴 = 문서 전체 본문 크기 글자의 12% 넘게 쓰인 것(한글·영문 글꼴이 따로인 문서가 많다). 쪽마다 글꼴 이름이 다른 문서는 그 쪽에서 많이 쓴 것
   */
  function oddFont(pages, size) {
    const all = new Map(), byPage = new Map();
    let total = 0;
    for (const p of pages) {
      const mine = new Map(); let n = 0;
      for (const l of p.lines) {
        if (!l.font || Math.abs(l.size - size) > 0.7) continue;
        all.set(l.font, (all.get(l.font) ?? 0) + l.text.length); mine.set(l.font, (mine.get(l.font) ?? 0) + l.text.length);
        total += l.text.length; n += l.text.length;
      }
      byPage.set(p.page, new Set([...mine.entries()].filter(([, c]) => c > n * 0.3).map(([f]) => f)));
    }
    const body = new Set([...all.entries()].filter(([, c]) => c > total * 0.12).map(([f]) => f));
    return (l, p) => !!l.font && !body.has(l.font) && !byPage.get(p.page)?.has(l.font);
  }
  /** 쪽마다 되풀이되는 머리말·꼬리말: 위아래 12% 안에서 숫자를 뺀 글이 세 쪽 넘게(짧은 문서는 두 쪽) 같다 */
  function runningTexts(pages) {
    const count = new Map();
    for (const p of pages) {
      const seen = new Set();
      for (const l of p.lines) {
        if (l.y1 > p.height * 0.12 && l.y0 < p.height * 0.88) continue;
        const k = l.text.replace(/[\d\s|·•\-–—]+/g, "").toLowerCase();
        if (k.length >= 3) seen.add(k);
      }
      for (const k of seen) count.set(k, (count.get(k) ?? 0) + 1);
    }
    const need = pages.length <= 6 ? 2 : 3;
    return new Set([...count.entries()].filter(([, n]) => n >= need).map(([k]) => k));
  }
  const runKey = (l) => l.text.replace(/[\d\s|·•\-–—]+/g, "").toLowerCase();
  function isRunning(l, p, running) {
    const edge = l.y1 <= p.height * 0.12 || l.y0 >= p.height * 0.88;
    return edge && (running.has(runKey(l)) || /^[\s\d\-–—|·•]+$/.test(l.text));
  }

  /**
   * 글자 정보가 깨진 문서인지(글자표가 틀려 ‘잃엇을었는3분’처럼 읽히는 PDF). 한국어 글이면 조사·어미로 쓰이는 글자가 18~35%인데 깨진 글은 한 자릿수다.
   * 이런 문서에서 찾은 제목·그림은 모두 엉터리라 아예 내놓지 않는다(글자 인식을 하면 달라진다)
   */
  function readable(pages) {
    let ko = 0, hit = 0;
    for (const p of pages) for (const l of p.lines) { ko += (l.text.match(/[가-힣]/g) ?? []).length; hit += (l.text.match(/[의는을를에이가하고은로도]/g) ?? []).length; }
    return ko < 400 || hit / ko >= 0.13;
  }

  // ---------- 그림·표 ----------

  const OPEN = "<〈《\\[【(「『‹«＜［（", CLOSE = ">〉》\\]】)」』›»＞］）";
  const KO_CAP = new RegExp(`^([${OPEN}]*)\\s*(그림|표|도표|사진|도판|도)\\s*[-–]?\\s*((?:\\d{1,3}|[IVX]{1,5}|[Ⅰ-Ⅻ])(?:\\s?[-–.]\\s?\\d{1,3}){0,3})\\s*([${CLOSE}]?)([.:：．|]?)(\\s*)(.*)$`);
  const EN_CAP = /^([[(]?)(Figure|FIGURE|Fig\.?|FIG\.?|Table|TABLE|Chart|CHART|Exhibit|EXHIBIT|Box|BOX|Diagram|Scheme|Map|Plate|Photo)\s*((?:[SABC]?\d{1,3}(?:[.\-–]\d{1,3}){0,3}[a-z]?|[IVX]{1,5}))(?![A-Za-z\d])([\])]?)([.:|–—]?)(\s*)(.*)$/;
  const PARTICLE = /^(은|는|이|가|을|를|에|의|과|와|로|으로|에서|처럼|및|부터|까지|도|만|이다|이며|참조|참고)/;
  const LEADER = /(\.\s?){4,}|(·\s?){4,}|…{2,}|(⋯){2,}/;

  /** 한 줄이 그림·표 제목으로 시작하는지. 본문 속 언급(‘표 1은…’, ‘Table 2 shows…’)이면 null */
  function captionOf(text) {
    let m = KO_CAP.exec(text);
    if (m) {
      const [, open, word, no, close, dot, gap, rest] = m;
      const bracket = !!open && !!close;
      if (word === "도" && !bracket) return null;
      if (!gap && PARTICLE.test(rest)) return null; // 그림 3은
      if (gap && !dot && !bracket && /^(와|과|및|에서|참조|참고)(\s|$)/.test(rest)) return null;
      if (/^[,;)]/.test(rest) || LEADER.test(rest) || /^\s*~/.test(rest)) return null;
      const kind = /^표|도표/.test(word) ? "table" : "figure";
      return { kind, no: no.replace(/\s/g, ""), label: `${word === "도판" || word === "도" ? "도판" : word} ${no.replace(/\s/g, "")}`, title: rest.trim(), sure: (bracket ? 2 : 0) + (dot ? 2 : 0) };
    }
    m = EN_CAP.exec(text);
    if (m) {
      const [, open, word, no, close, dot, , rest] = m;
      if (/^[,;)]/.test(rest) || LEADER.test(rest)) return null;
      if (!dot && !close && /^[a-z(]/.test(rest)) return null; // Table 2 shows
      if (open && !close && !dot) return null;
      const table = /^t/i.test(word);
      const name = /^fig/i.test(word) ? "Figure" : word[0].toUpperCase() + word.slice(1).toLowerCase();
      return { kind: table ? "table" : "figure", no, label: `${name} ${no}`, title: rest.trim(), sure: (dot ? 2 : 0) + (/^[A-Z]{3}/.test(word) ? 1 : 0) };
    }
    return null;
  }

  /** 쪽의 단: 본문 줄이 대부분 반쪽 안에 들면 두 단 */
  function columnsOf(p, size) {
    const body = p.lines.filter((l) => Math.abs(l.size - size) <= 0.8 && l.text.length >= 12);
    if (!body.length) { const m = p.width * 0.08; return { x0: m, x1: p.width - m, mid: p.width / 2, two: false }; }
    const xs = body.map((l) => l.x0).sort((a, b) => a - b), xe = body.map((l) => l.x1).sort((a, b) => a - b);
    const x0 = xs[Math.floor(xs.length * 0.04)], x1 = xe[Math.min(xe.length - 1, Math.floor(xe.length * 0.96))], mid = (x0 + x1) / 2;
    const half = body.filter((l) => l.x1 <= mid + 6 || l.x0 >= mid - 6).length;
    const right = body.filter((l) => l.x0 >= mid - 6).length;
    return { x0, x1, mid, two: half / body.length > 0.72 && right / body.length > 0.2 };
  }

  /**
   * 제목 한 줄에서 그림·표가 차지한 자리를 어림한다(그림은 제목 위, 표는 제목 아래를 먼저) → [x0, y0, x1, y1]
   * tables: 같은 쪽 표들이 끝나는 자리 [{ y0, y1 }] — 그림 위에 표가 있으면 표 아래부터가 그림이다
   */
  function regionOf(p, cap, line, capBox, size, running, tables = []) {
    const col = columnsOf(p, size), halfW = (col.x1 - col.x0) / 2;
    let cx0 = col.x0, cx1 = col.x1, half = 0;
    if (col.two && capBox[2] <= col.mid + 8) { cx1 = col.mid - 3; half = -1; } else if (col.two && capBox[0] >= col.mid - 8) { cx0 = col.mid + 3; half = 1; }
    // 두 단 쪽에서 제목은 한쪽에 있어도 그림·표가 쪽을 가로지르는 일이 많다: 제목 바로 곁(표는 아래, 그림은 위) 반대쪽 단에 본문이 없으면 쪽 전체로
    if (half) {
      const other = p.lines.filter((l) => (half < 0 ? l.x0 >= col.mid - 8 : l.x1 <= col.mid + 8));
      const near = cap.kind === "table" ? other.filter((l) => l.y0 > capBox[1] - 4 && l.y0 < capBox[3] + 70) : other.filter((l) => l.y1 < capBox[3] + 4 && l.y1 > capBox[1] - 70);
      const body = (l) => Math.abs(l.size - size) <= 0.6 && l.x1 - l.x0 >= halfW * 0.7;
      // 반대쪽 단에 다른 그림·표가 따로 있으면(제목이 있다) 단 사이를 가로지르는 글이 둘 넘게 있을 때만
      const taken = other.some((l) => (captionOf(l.text)?.sure ?? 0) >= 2 && Math.abs(l.y0 - capBox[1]) < 300);
      const cross = p.lines.filter((l) => l.x0 < col.mid - 10 && l.x1 > col.mid + 10 && !/www\.|\.(kr|com|org)\b/i.test(l.text) && (cap.kind === "table" ? l.y0 > capBox[3] - 2 && l.y0 < capBox[3] + 130 : l.y1 < capBox[1] + 2 && l.y1 > capBox[1] - 180)).length;
      if (!near.some(body) && (!taken || cross >= 2)) { cx0 = col.x0; cx1 = col.x1; half = 0; }
    }
    const width = cx1 - cx0;
    const inCol = p.lines.filter((l) => l.x1 > cx0 + 2 && l.x0 < cx1 - 2);
    const sideOf = (l) => (l.x1 <= col.mid + 8 ? -1 : l.x0 >= col.mid - 8 ? 1 : 0);
    const alone = (l) => !inCol.some((o) => o !== l && o.row === l.row && !(col.two && sideOf(o) && sideOf(l) && sideOf(o) !== sideOf(l)));
    // 경계: 단을 거의 채우는 본문 줄, 두 단 쪽의 한 단 본문 줄, 다른 그림·표 제목, 번호 붙은 절 제목, 첫 쪽의 논문 제목·소속
    const wall = (l) => {
      if (l === line || (l.y0 >= capBox[1] - 1 && l.y1 <= capBox[3] + 1)) return false;
      if ((captionOf(l.text)?.sure ?? 0) >= 2) return true;
      if (/^(legend|notes?|source|주\s*[:：)]|주\)|자료|출처|[*†※])/i.test(l.text)) return false; // 표에 딸린 줄
      const w = l.x1 - l.x0, same = Math.abs(l.size - size) <= 0.6;
      if (same && l.text.length >= 18 && alone(l) && (w >= width * 0.62 || (col.two && !half && w >= halfW * 0.8))) return true;
      if (l.size >= size - 0.2 && l.text.length < 60 && Math.abs(l.x0 - cx0) < 14 && alone(l) && numbering(l.text) && !/^\d+\)?$/.test(l.text)) return true;
      return p.page === 0 && ((l.size >= size + 3 && l.text.length > 8) || /University|Institute|대학교|연구원/.test(l.text));
    };
    const top = p.height * 0.055, bottom = p.height * 0.95;
    const head = Math.max(top, ...inCol.filter((l) => l.y1 < p.height * 0.14 && isRunning(l, p, running)).map((l) => l.y1 + 2));
    const foot = Math.min(bottom, ...inCol.filter((l) => l.y0 > p.height * 0.86 && isRunning(l, p, running)).map((l) => l.y0 - 2));
    let up = head, down = foot;
    let last = null; // 위쪽 경계가 된 줄
    for (const l of inCol) {
      if (!wall(l)) continue;
      if (l.y1 <= capBox[1] + 1 && l.y1 + 4 > up) { up = l.y1 + 4; last = l; }
      if (l.y0 >= capBox[3] - 1) down = Math.min(down, l.y0 - 4);
    }
    // 문단의 짧은 마지막 줄(‘있었다.’)도 본문이다: 경계 줄 바로 밑에 같은 크기로 왼쪽 끝에서 시작한다
    if (last && Math.abs(last.size - size) <= 0.6 && last.text.length >= 18) {
      const tail = inCol.find((l) => l !== line && l.y0 >= last.y1 - size * 0.5 && l.y0 - last.y1 < size * 1.1 && Math.abs(l.size - last.size) <= 0.4 && l.x0 <= last.x0 + 3 && l.x0 >= last.x0 - size * 3 && l.x1 - l.x0 < width * 0.7 && l.y1 <= capBox[1] - size && alone(l) && !captionOf(l.text));
      if (tail) up = Math.max(up, tail.y1 + 4);
    }
    for (const t of tables) if (t.y1 <= capBox[1] - 40 && t.x1 > cx0 && t.x0 < cx1) up = Math.max(up, t.y1 + 2);
    const rowsIn = (y0, y1) => { const n = new Map(); for (const l of inCol) if (l.y0 >= y0 - 1 && l.y1 <= y1 + 1) n.set(l.row, (n.get(l.row) ?? 0) + 1); return [...n.values()].filter((v) => v > 1).length; };
    const hUp = capBox[1] - up, hDown = down - capBox[3];
    let side = cap.kind === "table" ? "down" : "up";
    if (side === "up") { if (hDown > hUp && (hUp < 46 || (hUp < p.height * 0.15 && hDown > hUp * 2.2 && down < foot - 1))) side = "down"; }
    else if (hUp >= 60 && hDown < 80 && rowsIn(capBox[3], down) < 2 && (rowsIn(up, capBox[1]) >= 2 || (hDown < 34 && hUp >= 90 && inCol.filter((l) => l.y0 >= up && l.y1 <= capBox[1]).length < 8))) side = "up";
    let y0 = side === "up" ? up : capBox[1], y1 = side === "up" ? capBox[3] : down;
    // 표는 줄이 이어지는 데까지: 큰 빈 자리가 나오면 거기서 끝난다
    if (side === "down" && cap.kind === "table") { const end = tableEnd(inCol, capBox, down); if (end) y1 = Math.min(y1, end + 6); }
    if (y1 - y0 < 60 && !(side === "down" && cap.kind === "table" && rowsIn(capBox[3], y1) >= 2)) {
      y0 = Math.max(top, capBox[1] - (side === "up" ? p.height * 0.26 : 6)); y1 = Math.min(bottom, capBox[3] + (side === "up" ? 6 : p.height * 0.26));
    }
    // 단 밖으로 나간 넓은 그림·표: 자리 안 글 조각까지 넓힌다
    let x0 = cx0, x1 = cx1;
    if (!half) for (const l of p.lines) if (l.y0 >= y0 - 1 && l.y1 <= y1 + 1) { x0 = Math.min(x0, l.x0); x1 = Math.max(x1, l.x1); }
    return [Math.max(0, x0 - 6), Math.max(0, y0 - 4), Math.min(p.width, x1 + 6), Math.min(p.height, y1 + 4)].map((v) => Math.round(v * 10) / 10);
  }
  /** 표 제목 아래로 줄이 이어지는 끝(y). 두 줄도 안 이어지면 0 */
  function tableEnd(lines, capBox, down) {
    const below = lines.filter((l) => l.y0 >= capBox[3] - 1 && l.y1 <= down + 2).sort((a, b) => a.y0 - b.y0);
    let y = capBox[3], n = 0;
    for (const l of below) { if (l.y0 - y > Math.max(n ? 27 : 40, l.size * 2.6)) break; y = Math.max(y, l.y1); n++; }
    return n >= 2 ? y : 0;
  }

  /**
   * 문서의 그림·표. pages: [{ page, width, height, lines }] → [{ kind, no, label, title, page, box }] (쪽 차례)
   */
  function findFigures(pages) {
    if (!readable(pages)) return [];
    const size = bodySize(pages), running = runningTexts(pages), corpus = corpusOf(pages);
    const best = new Map();
    for (const p of pages) {
      const caps = p.lines.map((l) => [l, captionOf(l.text)]).filter(([l, c]) => c && !isRunning(l, p, running));
      // 표 목차·그림 목차 쪽: 제목 줄이 여덟 넘게 몰려 있고 쪽 끝 숫자로 끝난다
      if (caps.length >= 6 && caps.filter(([, c]) => /\d\s*$/.test(c.title)).length >= caps.length * 0.6) continue;
      for (const [l, c] of caps) {
        const col = p.lines.filter((o) => o !== l && Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) > 4);
        const above = col.filter((o) => o.y1 <= l.y0 + l.size * 0.5).sort((a, b) => b.y1 - a.y1)[0] ?? null;
        const below = col.filter((o) => o.y0 >= l.y1 - l.size * 0.5).sort((a, b) => a.y0 - b.y0)[0] ?? null;
        const gapUp = above ? l.y0 - above.y1 : 99;
        // 앞줄에서 이어지는 본문 문장이면 제목이 아니다: 바로 윗줄이 같은 크기로 단을 채우고 마침표로 끝나지 않는다
        if (above && gapUp < l.size * 0.75 && Math.abs(above.size - l.size) < 0.5 && above.x1 >= l.x1 - 4 && above.x1 - above.x0 > 120 && !/[.!?:”"’')\]]$/.test(above.text) && c.sure < 4) continue;
        let score = c.sure + (Math.abs(l.size - size) > 0.4 ? 1 : 0) + (l.bold ? 1 : 0) + (l.lead ? 1.5 : 0) + (gapUp > l.size * 0.9 ? 1 : 0) + (l.text.length < 60 ? 0.5 : 0);
        let title = c.title, box = [l.x0, l.y0, l.x1, l.y1];
        const same = p.lines.find((o) => o.row === l.row && o.x0 > l.x1 && o.x0 - l.x1 < 60);
        if (!title && same) { title = same.text; box = [box[0], box[1], same.x1, box[3]]; }
        // 제목이 다음 줄에 있거나(APA 표) 두 줄로 이어진다
        let next = below, joined = 0;
        while (next && joined < 3 && next.y0 - box[3] < l.size * 0.9 && !captionOf(next.text) && (!title || (Math.abs(next.size - l.size) < 0.6 && next.bold === l.bold && (joined || box[2] - box[0] > 90) && !/[.。]$/.test(title)))) {
          if (title && c.kind === "table" && !/[a-z,(가-힣]$/.test(title)) break;
          const wide = p.lines.filter((o) => o.row === next.row).length > 1;
          if (wide) break; // 표 머리글(칸이 여럿)
          title = title ? joinTwo(title, next.text, corpus) : next.text;
          box = [Math.min(box[0], next.x0), box[1], Math.max(box[2], next.x1), next.y1];
          joined++;
          const n = next;
          next = col.filter((o) => o.y0 >= n.y1 - n.size * 0.5 && o !== n).sort((a, b) => a.y0 - b.y0)[0] ?? null;
        }
        if (!title && c.sure < 2) score -= 1;
        // 본문 크기에 길고 구두점도 없으면 언급일 때가 많다
        if (c.sure === 0 && l.text.length > 70 && Math.abs(l.size - size) <= 0.4) score -= 1.5;
        const key = `${c.kind}:${c.no.toLowerCase()}`;
        const had = best.get(key);
        // 국문 제목 바로 밑에 영문 제목(‘표 1 …’ / ‘Table 1. …’)이 붙어 있으면 위의 것을 쓴다
        if (had && had.page === p.page && Math.abs(l.y0 - had.y) < l.size * 5) continue;
        if (score >= 1 && (!had || score > had.score)) best.set(key, { score, kind: c.kind, no: c.no, label: c.label, title: title.replace(/\s+/g, " ").replace(/^[\s|.:–—-]+/, "").trim().slice(0, 160), page: p.page, y: l.y0, cap: c, line: l, box, p });
      }
    }
    const list = [...best.values()].sort((a, b) => a.page - b.page || a.y - b.y);
    // 표를 먼저 재서, 표 바로 아래 있는 그림의 윗끝으로 쓴다
    const boxes = new Map(), tables = new Map();
    for (const f of list) if (f.kind === "table") { const b = regionOf(f.p, f.cap, f.line, f.box, size, running); boxes.set(f, b); if (!tables.has(f.page)) tables.set(f.page, []); tables.get(f.page).push({ x0: b[0], y0: b[1], x1: b[2], y1: b[3] }); }
    for (const f of list) if (f.kind !== "table") boxes.set(f, regionOf(f.p, f.cap, f.line, f.box, size, running, tables.get(f.page)));
    return list.map((f) => ({ kind: f.kind, no: f.no, label: f.label, title: f.title, page: f.page, box: boxes.get(f) }));
  }

  /** 본문에서 누른 자리(글 전체와 글자 자리)의 ‘그림 3’·‘Table 2’ → { kind, no } */
  function figureRefAt(text, at) {
    const re = new RegExp(`(그림|표|도표|사진|도판|Figures?|FIGURE|Figs?\\.?|FIG\\.?|Tables?|TABLE|Chart|Exhibit|Box|Diagram|Scheme|Map|Plate|Photo)\\s*[-–]?\\s*((?:[SABC]?\\d{1,3}(?:[.\\-–]\\d{1,3}){0,3}[a-z]?|[IVX]{1,5}|[Ⅰ-Ⅻ]))(?![A-Za-z\\d])`, "g");
    let m;
    while ((m = re.exec(text))) if (at >= m.index && at <= m.index + m[0].length) return { kind: /^(표|도표|Table|TABLE)/.test(m[1]) ? "table" : "figure", no: m[2].replace(/\s/g, ""), text: m[0], start: m.index, end: m.index + m[0].length };
    return null;
  }
  /** 언급 → 찾아 둔 그림·표(‘3a’처럼 갈래가 붙으면 ‘3’으로도 찾는다) */
  function findFigure(list, ref) {
    const same = (f, no) => f.kind === ref.kind && f.no.toLowerCase() === no.toLowerCase();
    return list.find((f) => same(f, ref.no)) ?? list.find((f) => same(f, ref.no.replace(/[a-z]$/, ""))) ?? null;
  }

  // ---------- 제목(목차) ----------

  const KNOWN = [
    /^(국문\s*)?(초\s*록|요\s*약|개\s*요)$/, /^(영문|국문)\s*(초록|요약)$/, /^논문\s*요약$/, /^(서\s*론|머리말|들어가며|들어가는\s*(말|글)|시작하며|문제\s*제기)$/, /^(결\s*론|맺음말|맺는\s*말|나가며|나오며|나가는\s*(말|글)|마치며)$/,
    /^(이론적\s*(배경|논의|자원)|선행\s*연구(\s*검토)?|연구\s*(방법|문제|결과|대상|설계)|분석\s*(결과|방법)|논\s*의|결론\s*및\s*(제언|논의|함의)|논의\s*및\s*(결론|제언))$/, /^(참고\s*문헌|인용\s*문헌|참고\s*자료|부\s*록|감사의\s*글)$/,
    /^(abstract|summary|introduction|background|related works?|literature review|theoretical (background|framework)|methods?|methodology|materials and methods|data( and methods)?|results?|findings|analysis|discussion|general discussion|limitations?|conclusions?|conclusions? and .{3,40}|discussion and conclusions?|references|bibliography|works cited|appendix( [a-z0-9])?|acknowledge?ments?|notes|funding|declaration of .{5,60}|author biograph(y|ies)|keywords)$/i,
  ];
  const REF_HEAD = /^(참고\s*문헌|인용\s*문헌|references|bibliography|works cited)$/i;
  const ROMAN = /^([Ⅰ-Ⅻ]|[IVX]{1,5})\s*[.．,]\s*(\S.*)$/;
  const CHAPTER = /^제?\s*(\d{1,2}|[일이삼사오육칠팔구십])\s*장\.?\s*(.*)$/;
  const SECTION = /^제\s*(\d{1,2})\s*절\.?\s*(.*)$/;
  const DECIMAL = /^((?!0)\d{1,2}(?:[.\-–]\d{1,2}){0,3})\s*([.)．]?)\s+(\S.*)$/;
  const DECIMAL_TIGHT = /^(\d{1,2}(?:\.\d{1,2}){0,3})([.．)])(\D.*)$/;
  const PAREN = /^\((\d{1,2})\)\s*(\S.*)$/;
  const HANGUL_NO = /^([가-하])\s*[.)]\s+(\S.*)$/;

  /** 글자마다 띄어 찍은 제목(‘정 보 기 술 혁 명’)은 한글 사이 빈칸을 없앤다 */
  function tidy(t) {
    const words = t.trim().split(/\s+/);
    const single = words.filter((w) => /^[가-힣]$/.test(w)).length;
    return words.length >= 5 && single >= words.length * 0.5 ? t.replace(/\s+(?=[가-힣,.:)’”])/g, "") : t;
  }
  const stripNo = (s) => s.replace(/^([Ⅰ-Ⅻ]|[IVX]{1,5})\s*[.．,]\s*|^\d{1,2}(\.\d{1,2}){0,3}\s*[.)．]?\s*|^제?\s*\d{1,2}\s*[장절]\.?\s*/, "").trim();
  const isKnown = (s) => { const t = stripNo(s).replace(/[:：.\s]+$/, ""); return KNOWN.some((re) => re.test(t)); };

  /** 번호 꼴 → { style, depth, n, rest } (제목이 아닌 숫자 줄이면 null) */
  function numbering(text) {
    let m;
    if ((m = CHAPTER.exec(text)) && text.length < 60) return { style: "chapter", depth: 1, rest: m[2] };
    if ((m = SECTION.exec(text))) return { style: "section", depth: 2, rest: m[2] };
    if ((m = ROMAN.exec(text))) return { style: "roman", depth: 1, rest: m[2] };
    if ((m = DECIMAL.exec(text)) || (m = DECIMAL_TIGHT.exec(text))) {
      const parts = m[1].split(/[.\-–]/).length;
      return { style: parts > 1 ? "decimal" : m[2] === ")" ? "paren1" : "digit", depth: parts, n: m[1], rest: m[3] };
    }
    if ((m = PAREN.exec(text))) return { style: "paren2", depth: 1, rest: m[2] };
    if ((m = HANGUL_NO.exec(text))) return { style: "hangul", depth: 1, rest: m[2] };
    return null;
  }

  /**
   * 본문에서 제목을 찾아 목차를 만든다. pages: findFigures와 같은 꼴 → [{ title, level(1~4), page, y }]
   * 글자 크기·굵기·번호·위아래 빈 자리를 함께 본다. 확실하지 않으면 넣지 않는다
   */
  /** 두 단 쪽을 읽는 차례로: 왼쪽 단 → 오른쪽 단. 단을 가로지르는 줄이 나오면 거기서 끊는다 */
  function readingOrder(lines, col) {
    const list = [...lines].sort((a, b) => a.y0 - b.y0 || a.x0 - b.x0);
    if (!col.two) return list;
    let band = 0;
    const key = new Map();
    for (const l of list) {
      const across = l.x0 < col.mid - 12 && l.x1 > col.mid + 12;
      if (across) key.set(l, [++band, -1]); else key.set(l, [band, l.x0 >= col.mid - 8 ? 1 : 0]);
    }
    return list.sort((a, b) => { const x = key.get(a), y = key.get(b); return x[0] - y[0] || x[1] - y[1] || a.y0 - b.y0 || a.x0 - b.x0; });
  }
  function findHeadings(pages, figures = []) {
    if (!readable(pages)) return [];
    const size = bodySize(pages), running = runningTexts(pages), odd = oddFont(pages, size), corpus = corpusOf(pages);
    const cand = [];
    let refs = false;
    for (const p of pages) {
      const col = columnsOf(p, size);
      const lines = readingOrder(p.lines.filter((l) => !isRunning(l, p, running)), col);
      const pics = figures.filter((f) => f.page === p.page && f.kind === "figure").map((f) => f.box);
      const rowCount = new Map();
      for (const l of lines) rowCount.set(l.row, (rowCount.get(l.row) ?? 0) + 1);
      const caps = lines.filter((l) => (captionOf(l.text)?.sure ?? 0) >= 2);
      const used = new Set(); // 앞 제목에 이어 붙인 줄
      const sideOf = (l) => (!col.two || (l.x0 < col.mid - 12 && l.x1 > col.mid + 12) ? -1 : l.x0 >= col.mid - 8 ? 1 : 0);
      const found = [];
      for (const l of lines) {
        let t = l.text;
        if (used.has(l) || t.length < 2 || t.length > 130 || LEADER.test(t) || captionOf(t)) continue;
        if (!/[A-Za-z가-힣]/.test(t) || /@|https?:|doi\.org/i.test(t)) continue;
        const known = isKnown(t);
        if (refs && !known && !CHAPTER.test(t)) continue; // 참고문헌 목록 안
        if (l.size < size - 1.2 && !known) continue;
        // 그림 안의 글(차트 위 ‘Introduction’ 같은 칸 이름)
        // (어림한 자리의 맨 위, 단 왼쪽 끝에서 시작하는 줄은 그림 위에 놓인 진짜 제목일 수 있어 남긴다)
        const pic = l.size < size + 0.8 && !numbering(t) && pics.find((b) => (l.x0 + l.x1) / 2 > b[0] && (l.x0 + l.x1) / 2 < b[2] && l.y0 > b[1] && l.y1 < b[3]);
        if (pic && !(Math.min(Math.abs(l.x0 - col.x0), Math.abs(l.x0 - col.mid)) < 14 && !lines.some((o) => o !== l && o.y0 > pic[1] && o.y1 <= l.y1 + 1 && o.x1 > pic[0] && o.x0 < pic[2]))) continue;
        const width = l.x1 - l.x0, full = (col.two ? (col.x1 - col.x0) / 2 : col.x1 - col.x0);
        const colLines = lines.filter((o) => o !== l && Math.min(o.x1, l.x1) - Math.max(o.x0, l.x0) > Math.min(8, width * 0.3));
        const above = colLines.filter((o) => o.y1 <= l.y0 + l.size * 0.45).reduce((x, o) => (!x || o.y1 > x.y1 ? o : x), null);
        const under = (from) => colLines.filter((o) => o !== from && o.y0 >= from.y1 - from.size * 0.45 && o.y0 > from.y0 + 1).reduce((x, o) => (!x || o.y0 < x.y0 ? o : x), null);
        const below = under(l);
        const gapUp = above ? l.y0 - above.y1 : l.size * 2, gapDown = below ? below.y0 - l.y1 : l.size * 2;
        const no = numbering(t);
        const big = l.size - size, solo = rowCount.get(l.row) === 1 || (col.two && !lines.some((o) => o !== l && o.row === l.row && (o.x0 < col.mid) === (l.x0 < col.mid)));
        // 같은 줄에 다른 칸이 있으면 표의 칸
        if (!solo && !(no && big > 0.8)) continue;
        const cjk = /[가-힣]/.test(t);
        // 본문 문장: 마침표로 끝난다(번호 붙은 짧은 제목은 빼고)
        const sentence = /[.。,;][\s"”'’*)\]]*\d{0,2}$/.test(t) && !/^\S{1,4}\.$/.test(t) && !(no && t.length < 40);
        const strong = l.bold || odd(l, p);
        let score = 0;
        if (big >= 0.8) score += big >= 2 ? 2.5 : 1.8;
        if (strong) score += 1.6;
        if (known) score += t.length < 40 ? 2.4 : 0.6;
        if (no) score += no.style === "roman" || no.style === "chapter" || no.style === "section" ? 1.8 : no.style === "decimal" ? 1.3 : no.style === "digit" ? 0.9 : 0.6;
        if (gapUp > l.size * 0.8) score += 0.8;
        if (gapDown > l.size * 0.55) score += 0.4;
        if (width < full * 0.72) score += 0.4; else if (width > full * 0.86 && !no) score -= 1.1;
        if (/[다요]\.\s*\S/.test(t)) score -= 2; // 문장이 끝나고 다음 문장이 이어진다
        const open = (t.match(/[(（[]/g) ?? []).length, shut = (t.match(/[)）\]]/g) ?? []).length;
        if (shut > open && !/^\(?\d+\)/.test(t)) { // 윗줄에서 열린 괄호가 여기서 닫힌다: 앞 제목의 끝이면 이어 붙이고 아니면 버린다
          const prev = found[found.length - 1];
          if (prev && l.y0 - prev.y < l.size * 3.4 && (prev.title.match(/[(（[]/g) ?? []).length > (prev.title.match(/[)）\]]/g) ?? []).length) prev.title = tidy(`${prev.title} ${t}`);
          continue;
        }
        if (strong && !no && t.length < 60 && gapUp > l.size * 0.8 && /\?$/.test(t)) score += 0.4; // ‘What counts as a theme?’
        if (sentence) score -= 1.8;
        if (/^[a-z]/.test(t)) score -= 2;
        // 문단 가운데 줄: 위아래 줄과 바짝 붙고 크기·글꼴이 같다(다른 글꼴의 영문 초록, 번호로 시작하는 문장)
        const kin = (o, gap) => o && gap < l.size * 0.62 && Math.abs(o.size - l.size) < 0.3 && o.font === l.font && o.bold === l.bold;
        const wide = width > full * 0.86;
        if (kin(above, gapUp) && kin(below, gapDown)) score -= 1.6;
        else if (wide && kin(below, gapDown) && below.x1 - below.x0 > full * 0.8 && big < 0.8) score -= 1.6;
        const long = cjk ? 46 : 72;
        if (t.length > long) score -= wide || sentence ? 1.6 : 0.8;
        else if (no?.style === "digit" && wide && t.length > (cjk ? 34 : 60)) score -= 1.2; // 번호 붙은 주석·목록 문장
        // 표·그림 자리 바로 곁의 굵은 머리글
        if (caps.some((c) => c.y1 <= l.y0 && l.y0 - c.y1 < 40 && !no)) score -= 1.6;
        if (no && !no.rest.trim()) continue;
        if (known && REF_HEAD.test(stripNo(t).replace(/[:：.\s]+$/, "")) && score >= 2.4) refs = true;
        else if (refs && known && !/^(notes|keywords)$/i.test(t)) refs = false;
        if (score < 2.9) continue;
        // 줄을 꽉 채운 제목은 다음 줄로 이어진다(크기·글꼴이 같은 바로 아랫줄, 두 줄까지)
        let last = l, y1 = l.y1;
        if ((big >= 0.8 || strong) && !known) for (let k = 0, n = below; k < 2 && n; k++) {
          if (n.y0 - last.y1 > l.size * 0.62 || Math.abs(n.size - l.size) > 0.3 || n.font !== l.font || n.bold !== l.bold || numbering(n.text) || isKnown(n.text) || captionOf(n.text) || last.x1 - last.x0 < full * 0.5) break;
          t = joinTwo(t, n.text, corpus); used.add(n); last = n; y1 = n.y1; n = under(n);
        }
        // 제목 뒤에 본문이 이어지는 줄(‘3.3.1 Data. Our 319 …’)은 제목까지만
        const run = no && /^(\S+\s.{3,90}?[a-z가-힣)”’])\.\s+[A-Z가-힣“‘(]/.exec(t);
        if (run) t = run[1];
        if (t.length > 150) continue;
        found.push({ page: p.page, y: l.y0, title: tidy(t), size: l.size, bold: strong, no, known, score, side: sideOf(l), first: p.page === pages[0].page });
      }
      // 두 단 쪽: 왼쪽 단을 다 읽고 오른쪽 단(단을 가로지르는 제목은 그 자리에서 나눈다)
      const cuts = found.filter((c) => c.side < 0).map((c) => c.y);
      const band = (c) => cuts.filter((y) => y <= c.y).length;
      found.sort((x, z) => band(x) - band(z) || (x.side < 0 ? -1 : 0) - (z.side < 0 ? -1 : 0) || x.side - z.side || x.y - z.y);
      cand.push(...found);
    }
    // 첫 쪽의 논문 제목·저자(초록·서론보다 위, 번호 없음)는 목차에서 뺀다
    const firstReal = cand.find((c) => c.first && (c.known || c.no));
    let list = cand.filter((c) => !(c.first && !c.known && !c.no && (!firstReal || c.y < firstReal.y || c.size >= firstReal.size + 2)));
    // 같은 제목이 되풀이될 때: 뒤에 다시 나오는 제목이 한 쪽에 둘 넘게 몰려 있으면 그 쪽은 논문 앞의 차례이므로 뒤의 것을 쓴다. 아니면 처음 것
    const keyOf = (c) => c.title.replace(/[\s.．·]+/g, "").toLowerCase();
    const lastPage = new Map();
    for (const c of list) lastPage.set(keyOf(c), c.page);
    const again = new Map();
    for (const c of list) if (lastPage.get(keyOf(c)) > c.page) again.set(c.page, (again.get(c.page) ?? 0) + 1);
    const seen = new Set();
    list = list.filter((c) => {
      const k = keyOf(c);
      if (lastPage.get(k) > c.page && (again.get(c.page) ?? 0) >= 2) return false;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // 번호 붙은 제목이 넉넉한 문서에서는, 표나 그림 안에 홀로 놓인 ‘Analysis’ 같은 낱말을 뺀다(본문과 같은 크기·글꼴)
    if (list.filter((c) => c.no).length >= 4) list = list.filter((c) => c.no || c.bold || c.size >= size + 0.8 || REF_HEAD.test(c.title.trim()) || /초\s*록|abstract|요약/i.test(c.title));
    // 글자 인식이 고르지 않은 스캔 문서처럼 제목이 터무니없이 많으면 믿을 만한 것(번호·잘 아는 제목)만, 그래도 많으면 만들지 않는다
    const limit = Math.max(14, pages.length * 2.4);
    if (list.length > limit) list = list.filter((c) => c.known || (c.no && c.score >= 3.6));
    if (list.length > limit) return [];
    if (list.length < 2) return [];
    // 단계: 로마 숫자·장이 있으면 그것이 1단계. 번호 없는 제목은 번호 있는 제목의 글자 크기에 맞춘다
    const has = (s) => list.some((c) => c.no?.style === s);
    const top = has("chapter") || has("roman");
    const sizes = [...new Set(list.filter((c) => !c.no).map((c) => Math.round(c.size * 2) / 2 + (c.bold ? 0.25 : 0)))].sort((a, b) => b - a);
    const levelOf = (c) => {
      const s = c.no?.style;
      if (s === "chapter" || s === "roman") return 1;
      if (s === "section") return 2;
      if (s === "digit") return top ? 2 : 1;
      if (s === "decimal") return Math.min(4, c.no.depth + (top && !list.some((d) => d.no?.style === "digit") && !has("roman") ? 0 : 0));
      if (s === "hangul") return top ? 3 : 2;
      if (s === "paren1") return top ? 3 : 2;
      if (s === "paren2") return top ? 4 : 3;
      if (c.known) return 1;
      const near = list.filter((d) => d.no && Math.abs(d.size - c.size) < 0.4 && d.bold === c.bold).map(levelOf);
      if (near.length) return Math.min(...near);
      const i = sizes.indexOf(Math.round(c.size * 2) / 2 + (c.bold ? 0.25 : 0));
      const knownSize = Math.max(0, ...list.filter((d) => d.known).map((d) => d.size));
      return Math.min(3, knownSize && c.size < knownSize - 0.4 ? 2 : i + 1);
    };
    const result = list.map((c) => ({ title: c.title.replace(/\s+/g, " ").trim(), level: levelOf(c), page: c.page, y: Math.round(c.y * 10) / 10, side: c.side }));
    const min = Math.min(...result.map((r) => r.level));
    return result.map((r) => ({ ...r, level: r.level - min + 1 }));
  }

  /** 지금 자리(쪽, 쪽 위에서부터의 y)가 든 절의 번호(-1이면 첫 제목 앞). 두 단 쪽의 오른쪽 단 제목은 그 쪽을 반 넘게 내려왔을 때부터 */
  function headingAt(list, page, y = Infinity, height = 0) {
    let hit = -1;
    for (let i = 0; i < list.length; i++) if (list[i].page < page || (list[i].page === page && (list[i].side === 1 && height ? y > height * 0.5 : list[i].y <= y))) hit = i;
    return hit;
  }

  return {
    STEPS, docKey, dayKey, addDays, daysBetween, empty, parse, parseStrict, serialize, merge, markSeen, isSeen, seenCount, progressOf,
    addReading, addFocus, addReview, setGoal, dayStats, recentDays, streak, topDocs, newCard, liveCards, findSame, isDue, dueCards, grade, nextDays, putCard, removeCard, nthOf, blankAt, blankParts, wholeWords, locate, sentenceAt,
    itemsOf, linesOf, bodySize, captionOf, findFigures, figureRefAt, findFigure, findHeadings, headingAt,
  };
});
