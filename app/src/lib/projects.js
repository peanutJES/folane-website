// 프로젝트(1.38): 문서 묶음의 저장 형식 합치기 · 찾기 · 메모 모아 보기 · AI 자료 고르기.
// 윈도우·안드로이드·웹 화면(ES import)과 main/host(require), 맥(JavaScriptCore, globalThis.FolaneProjects)이 같은 코드를 쓴다.
// 명세: scripts/specs/1.38-projects.md
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FolaneProjects = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const COLORS = ["blue", "purple", "pink", "red", "orange", "yellow", "green", "gray"];
  const TOMBSTONE_DAYS = 30;
  const DAY = 86400000;

  const nfc = (s) => String(s ?? "").normalize("NFC");
  /** 찾기용으로 고른 글: NFC, 소문자(한국어 규칙), 공백 하나로 */
  const norm = (s) => nfc(s).toLocaleLowerCase("ko").replace(/\s+/g, " ").trim();
  /** 경로 비교용(검색용 norm과 다르다, agy 검수): NFC, 구분자 '/', 앞 '/' 없앰, 대소문자 무시(윈도우·맥 기본 파일 시스템). 공백은 그대로 */
  const pathKey = (rel) => nfc(rel).replace(/\\/g, "/").replace(/^\/+/, "").toLocaleLowerCase("ko");
  const relKey = (place, rel) => `${place || "library"}:${pathKey(rel)}`;
  const cleanRel = (rel) => nfc(rel).replace(/\\/g, "/").replace(/^\/+/, "");
  const time = (s) => { const t = Date.parse(s || ""); return Number.isFinite(t) ? t : 0; };

  function newId(now = Date.now()) {
    return `p-${now}-${Math.random().toString(36).slice(2, 6)}`;
  }

  function newProject(name, now = new Date()) {
    const at = now.toISOString();
    return { id: newId(now.getTime()), name: nfc(name).trim() || "새 프로젝트", note: "", color: "blue", created: at, updated: at, deleted: false, docs: [], gone: [] };
  }

  /** 한 프로젝트를 고칠 때 쓰는 도우미: 고친 시각을 새로 찍는다 */
  /** 고친 시각을 적는다. 합칠 때 늦은 쪽이 남으므로, 다른 기기의 시계가 앞서 있어도 이번에 고친 것이 남게 그 시각보다 늦게 적는다(1.40) */
  function touch(p, now = new Date()) {
    const last = Date.parse(p.updated) || 0;
    return { ...p, updated: new Date(Math.max(now.getTime(), last + 1)).toISOString() };
  }

  /**
   * docs: 들어 있는 문서, gone: 뺀 문서의 자리와 뺀 시각(agy 검수: 두 기기가 같은 프로젝트를 고칠 때 한쪽이 넣은 문서가
   * 사라지지 않게, 문서 목록은 프로젝트째가 아니라 문서마다 늦은 쪽을 남긴다). gone은 30일 뒤 정리한다
   */
  function clean(p) {
    if (!p || typeof p !== "object" || typeof p.id !== "string" || !p.id) return null;
    const docs = Array.isArray(p.docs) ? p.docs.filter((d) => d && typeof d.rel === "string" && d.rel).map((d) => ({
      place: d.place === "drive" ? "drive" : "library", rel: cleanRel(d.rel), name: nfc(d.name || d.rel.split("/").pop()),
      size: Number(d.size) || 0, added: d.added || null,
    })) : [];
    const seen = new Set();
    const uniq = docs.filter((d) => { const k = relKey(d.place, d.rel); if (seen.has(k)) return false; seen.add(k); return true; });
    const gone = Array.isArray(p.gone) ? p.gone.filter((g) => g && typeof g.rel === "string" && g.rel).map((g) => ({ place: g.place === "drive" ? "drive" : "library", rel: cleanRel(g.rel), at: g.at || null })) : [];
    return {
      id: p.id, name: nfc(p.name || "새 프로젝트"), note: nfc(p.note || ""), color: COLORS.includes(p.color) ? p.color : "blue",
      created: p.created || p.updated || null, updated: p.updated || p.created || null, deleted: !!p.deleted, docs: uniq, gone,
    };
  }

  /** 파일 내용(문자열·객체) → { version, projects } (망가진 파일이면 빈 것) */
  function parse(text) {
    let v = text;
    if (typeof text === "string") { try { v = JSON.parse(text); } catch { v = null; } }
    const list = Array.isArray(v?.projects) ? v.projects.map(clean).filter(Boolean) : [];
    return { version: 1, projects: list };
  }
  /**
   * 저장 직전 디스크 읽기용(agy 검수): 비었거나 없으면 빈 것, 내용이 있는데 깨졌으면 예외를 던진다.
   * 동기화 중 반쯤 받은 파일을 빈 목록으로 읽고 덮어써 다른 기기의 프로젝트를 지우지 않게 한다
   */
  function parseStrict(text) {
    if (text == null || (typeof text === "string" && !text.trim())) return { version: 1, projects: [] };
    let v = text;
    if (typeof text === "string") { try { v = JSON.parse(text); } catch { throw new Error("프로젝트 파일(.folane/projects.json)을 읽지 못했습니다. 다른 기기에서 아직 받는 중일 수 있으니 잠시 뒤 다시 하십시오."); } }
    if (!v || typeof v !== "object" || (v.projects != null && !Array.isArray(v.projects))) throw new Error("프로젝트 파일(.folane/projects.json)의 형식이 맞지 않습니다.");
    return parse(v);
  }

  /** 두 사본의 문서 목록을 문서마다 합친다: 넣은 시각(added)과 뺀 시각(gone.at) 중 늦은 쪽 */
  function mergeDocs(a, b, now) {
    const docs = new Map(), gone = new Map();
    for (const d of [...a.docs, ...b.docs]) { const k = relKey(d.place, d.rel); const had = docs.get(k); if (!had || time(d.added) > time(had.added)) docs.set(k, d); }
    for (const g of [...a.gone, ...b.gone]) { const k = relKey(g.place, g.rel); const had = gone.get(k); if (!had || time(g.at) > time(had.at)) gone.set(k, g); }
    const outDocs = [], outGone = [];
    for (const [k, d] of docs) { const g = gone.get(k); if (!g || time(d.added) > time(g.at)) outDocs.push(d); }
    for (const [k, g] of gone) { const d = docs.get(k); if ((!d || time(g.at) >= time(d.added)) && now - time(g.at) <= TOMBSTONE_DAYS * DAY) outGone.push(g); }
    // 처음 넣은 순서를 지킨다(먼저 있던 사본 순서 → 새로 들어온 것)
    const order = [...a.docs, ...b.docs].map((d) => relKey(d.place, d.rel));
    outDocs.sort((x, y) => order.indexOf(relKey(x.place, x.rel)) - order.indexOf(relKey(y.place, y.rel)));
    return { docs: outDocs, gone: outGone };
  }

  /**
   * 디스크에 있는 것(disk)과 이 기기가 쓰려는 것(mine)을 합친다. 이름·설명·색·지움은 updated가 늦은 쪽, 문서 목록은 문서마다 늦은 쪽.
   * 지운 프로젝트(deleted)는 30일 동안 남겨 다른 기기에서 되살아나지 않게 하고, 그 뒤에는 뺀다.
   */
  function merge(disk, mine, now = Date.now()) {
    const a = parse(disk).projects, b = parse(mine).projects;
    const byId = new Map();
    for (const p of [...a, ...b]) {
      const had = byId.get(p.id);
      if (!had) { byId.set(p.id, p); continue; }
      // 시각이 같으면 지운 쪽을 남긴다. 시계가 늦은 두 기기에서 고치기와 지우기가 같은 시각으로 적힐 수 있다(touch)
      const later = time(p.updated) - time(had.updated);
      const newer = later > 0 || (later === 0 && !had.deleted) ? p : had;
      byId.set(p.id, { ...newer, ...mergeDocs(had, p, now) });
    }
    const projects = [...byId.values()]
      .filter((p) => !(p.deleted && now - time(p.updated) > TOMBSTONE_DAYS * DAY))
      .sort((x, y) => time(x.created) - time(y.created) || x.id.localeCompare(y.id));
    return { version: 1, projects };
  }

  function serialize(data) { return JSON.stringify(parse(data), null, 2) + "\n"; }

  const visible = (data) => parse(data).projects.filter((p) => !p.deleted);

  /**
   * 프로젝트 문서 하나를 지금 파일 목록에서 찾는다: ① place+rel ② 같은 place의 이름+크기(옮겨진 문서).
   * files: [{ place, rel, path, name, size, modified }]. 돌려줌: { file, moved } 또는 null
   */
  function resolveDoc(doc, files, cache) {
    const map = cache || indexFiles(files);
    const hit = map.byRel.get(relKey(doc.place, doc.rel));
    if (hit) return { file: hit, moved: false };
    const cand = map.byName.get(`${doc.place || "library"}:${pathKey(doc.name)}`) || [];
    // 크기를 모르면(0) 이름만으로 옮겨진 문서라고 정하지 않는다(Grok 검수)
    const same = doc.size ? cand.filter((f) => f.size === doc.size) : [];
    if (same.length === 1) return { file: same[0], moved: true };
    return null;
  }
  function indexFiles(files) {
    const byRel = new Map(), byName = new Map();
    for (const f of files || []) {
      byRel.set(relKey(f.place, f.rel), f);
      const k = `${f.place || "library"}:${pathKey(f.name)}`;
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k).push(f);
    }
    return { byRel, byName };
  }

  /** 프로젝트에 문서 넣기·빼기(이미 있으면 그대로) */
  function addDocs(p, files, now = new Date()) {
    const have = new Set(p.docs.map((d) => relKey(d.place, d.rel)));
    const add = files.filter((f) => !have.has(relKey(f.place, f.rel))).map((f) => ({ place: f.place || "library", rel: cleanRel(f.rel), name: nfc(f.name), size: f.size || 0, added: now.toISOString() }));
    if (!add.length) return p;
    const keys = new Set(add.map((d) => relKey(d.place, d.rel)));
    return touch({ ...p, docs: [...p.docs, ...add], gone: (p.gone || []).filter((g) => !keys.has(relKey(g.place, g.rel))) }, now);
  }
  function removeDoc(p, place, rel, now = new Date()) {
    const k = relKey(place, rel);
    const docs = p.docs.filter((d) => relKey(d.place, d.rel) !== k);
    if (docs.length === p.docs.length) return p;
    return touch({ ...p, docs, gone: [...(p.gone || []).filter((g) => relKey(g.place, g.rel) !== k), { place: place || "library", rel: cleanRel(rel), at: now.toISOString() }] }, now);
  }
  /** 라이브러리에서 문서나 분류를 옮기거나 지웠을 때 모든 프로젝트를 따라 고친다(to가 null이면 뺀다). 경로는 ‘/’ 마디로 견준다 */
  function followMove(data, place, fromRel, toRel, now = new Date()) {
    const pl = place || "library";
    const from = cleanRel(fromRel).split("/").filter(Boolean);
    const fromK = from.map(pathKey);
    let changed = false;
    const projects = parse(data).projects.map((p) => {
      let hit = false;
      const docs = [], gone = [...(p.gone || [])];
      for (const d of p.docs) {
        const parts = d.rel.split("/");
        const under = (d.place || "library") === pl && parts.length >= fromK.length && fromK.every((k, i) => pathKey(parts[i]) === k);
        if (!under) { docs.push(d); continue; }
        hit = true;
        gone.push({ place: pl, rel: d.rel, at: now.toISOString() });
        if (toRel != null) {
          const rel = [...cleanRel(toRel).split("/").filter(Boolean), ...parts.slice(fromK.length)].join("/");
          docs.push({ ...d, rel, name: rel.split("/").pop(), added: now.toISOString() });
        }
      }
      if (!hit) return p;
      changed = true;
      return touch({ ...p, docs, gone }, now);
    });
    return { changed, data: { version: 1, projects } };
  }

  // ---------- 색인 한 줄 ----------
  const SKIP_KINDS = new Set(["ink", "image", "signature", "eraser"]);
  /** marks.js readMarks(또는 맥 PDFKit)가 돌려준 표시 → 색인에 넣을 가벼운 줄(글이 없는 펜·그림·서명은 뺀다) */
  function fromMarks(marks) {
    const out = [];
    for (const m of marks || []) {
      if (!m || SKIP_KINDS.has(m.kind)) continue;
      const text = nfc(m.text || (m.kind === "textbox" ? m.content || "" : "")).replace(/\s+/g, " ").trim();
      const memo = nfc(m.memo || "").trim();
      if (!text && !memo) continue;
      const page = Number.isInteger(m.page) ? m.page : (m.parts?.[0]?.page ?? 0);
      const r = m.parts?.[0]?.rects?.[0];
      out.push({ id: m.id || null, kind: m.kind || "highlight", page, text, memo, color: Array.isArray(m.color) ? m.color.slice(0, 3) : null, y: Array.isArray(r) ? -Math.max(r[1], r[3]) : 0, ai: !!m.ai?.messages?.length });
    }
    return out.sort((a, b) => a.page - b.page || a.y - b.y);
  }
  /** 쪽 번호 붙이기: labels[page]가 있으면 인쇄된 번호, 없으면 page+1 */
  const withLabels = (marks, labels) => (marks || []).map((m) => ({ ...m, label: labels?.[m.page] || String(m.page + 1) }));

  // ---------- 색 ----------
  /** [r,g,b](0~1) → 색 이름(걸러 보기 칩) */
  function colorKey(rgb) {
    if (!Array.isArray(rgb) || rgb.length < 3) return "yellow";
    const [r, g, b] = rgb.map(Number), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 0.12) return "gray";
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
    if (h < 15 || h >= 345) return "red";
    if (h < 40) return "orange";
    if (h < 70) return "yellow";
    if (h < 165) return "green";
    if (h < 255) return "blue";
    if (h < 290) return "purple";
    return "pink";
  }
  const COLOR_LABEL = { red: "빨강", orange: "주황", yellow: "노랑", green: "초록", blue: "파랑", purple: "보라", pink: "분홍", gray: "회색" };

  // ---------- 메모 모아 보기 ----------
  /**
   * docs: [{ key, title, marks }] → 걸러 본 묶음. opts.colors(Set|배열), opts.memoOnly
   * 돌려줌: { groups: [{ key, title, items }], colors: [쓰인 색], total }
   */
  function memoGroups(docs, opts = {}) {
    const want = opts.colors && [...opts.colors].length ? new Set(opts.colors) : null;
    const used = new Set();
    let total = 0;
    const groups = [];
    for (const d of docs || []) {
      const items = [];
      for (const m of d.marks || []) {
        if (!m.text && !m.memo) continue;
        const c = colorKey(m.color);
        used.add(c);
        if (want && !want.has(c)) continue;
        if (opts.memoOnly && !m.memo) continue;
        items.push({ ...m, colorKey: c });
      }
      items.sort((x, y) => (x.page ?? 0) - (y.page ?? 0) || (x.y ?? 0) - (y.y ?? 0));
      if (items.length) { groups.push({ key: d.key, title: d.title, items }); total += items.length; }
    }
    return { groups, colors: COLORS.filter((c) => used.has(c)), total };
  }

  // ---------- 찾기 ----------
  const terms = (q) => [...new Set(norm(q).split(" ").filter(Boolean))];

  /** 원문에서 낱말 자리를 찾아 앞뒤 radius자 조각으로(원문 글자를 그대로 보인다) */
  function snippet(text, ts, radius = 40) {
    const src = nfc(text).replace(/\s+/g, " ");
    const low = src.toLocaleLowerCase("ko");
    let at = -1, len = 0;
    for (const t of ts) { const i = low.indexOf(t); if (i >= 0 && (at < 0 || i < at)) { at = i; len = t.length; } }
    if (at < 0) return { before: "", match: "", after: src.slice(0, radius * 2) };
    const s = Math.max(0, at - radius), e = Math.min(src.length, at + len + radius);
    return { before: (s > 0 ? "…" : "") + src.slice(s, at), match: src.slice(at, at + len), after: src.slice(at + len, e) + (e < src.length ? "…" : "") };
  }
  const hasAll = (text, ts) => { const n = norm(text); return ts.every((t) => n.includes(t)); };

  /**
   * docs: [{ key, title, name, marks, text: [쪽별 본문] | null, labels }]
   * opts: { names: true, marks: true, body: false, perDoc: 30 }
   * 돌려줌: { groups: [{ key, title, hits: [{ kind: "name"|"mark"|"body", page, label, markId, snippet }] }], docs, hits, noText }
   */
  function search(docs, q, opts = {}) {
    const ts = terms(q);
    const o = { names: true, marks: true, body: false, perDoc: 30, ...opts };
    const out = { groups: [], docs: 0, hits: 0, noText: 0 };
    if (!ts.length) return out;
    for (const d of docs || []) {
      const hits = [];
      if (o.names && hasAll(`${d.title || ""} ${d.name || ""}`, ts)) hits.push({ kind: "name", page: null, label: null, markId: null, snippet: snippet(ts.some((t) => norm(d.title).includes(t)) ? d.title : d.name, ts) });
      if (o.marks) for (const m of d.marks || []) {
        const both = `${m.text || ""} ${m.memo || ""}`;
        if (!hasAll(both, ts)) continue;
        const inText = m.text && ts.some((t) => norm(m.text).includes(t));
        hits.push({ kind: "mark", page: m.page ?? 0, label: m.label ?? String((m.page ?? 0) + 1), markId: m.id || null, memo: !inText, snippet: snippet(inText ? m.text : m.memo, ts), color: m.color || null });
        if (hits.length >= o.perDoc) break;
      }
      if (o.body) {
        if (!Array.isArray(d.text) || !d.text.some((t) => t && t.trim())) out.noText++;
        else d.text.forEach((pageText, i) => {
          if (hits.length >= o.perDoc || !pageText || !hasAll(pageText, ts)) return;
          hits.push({ kind: "body", page: i, label: d.labels?.[i] || String(i + 1), markId: null, snippet: snippet(pageText, ts) });
        });
      }
      if (hits.length) { out.groups.push({ key: d.key, title: d.title || d.name, hits }); out.docs++; out.hits += hits.length; }
    }
    return out;
  }

  // ---------- AI에게 묻기 ----------
  const AI_NOTE = "아래는 사용자가 한 프로젝트로 묶은 논문들에서 칠한 문장·메모·본문 조각이에요. 자료에 있는 내용만으로 답하고, 문장마다 근거 번호를 [S1]처럼 달아요. 자료에 없으면 없다고 말해요. 여러 문서가 서로 다르게 말하면 그 차이를 밝혀요. 답은 한국어 해요체로 써요.";
  const LIMIT = 60000;

  /**
   * 질문에 보낼 자료를 고른다. project: { name, note }, docs: [{ key, title, marks, text, labels }]
   * 칠한 글·메모를 모두 넣되 넘치면 질문 낱말과 겹치는 것부터. 본문은 질문 낱말이 든 쪽 조각(쪽당 600자, 12개까지).
   * 돌려줌: { sources: [{ n, key, title, page, label, markId, kind, text }], text, chars, cut }
   */
  // 질문 낱말의 조사·어미를 떼어 본문과 견준다(‘알고리즘을’ → ‘알고리즘’). 두 글자보다 짧아지면 떼지 않는다
  const TAILS = ["에서는", "으로는", "이라는", "라는", "에서", "으로", "에게", "까지", "부터", "처럼", "보다", "하고", "이나", "나요", "인가요", "인가", "을", "를", "이", "가", "은", "는", "의", "에", "로", "와", "과", "도", "만", "요"].sort((a, b) => b.length - a.length);
  function stem(t) {
    for (const tail of TAILS) if (t.endsWith(tail) && t.length - tail.length >= 2) return t.slice(0, -tail.length);
    return t;
  }
  function aiContext(project, docs, question, limit = LIMIT) {
    const ts = [...new Set(terms(question).map(stem))].filter((t) => t.length >= 2);
    const score = (s) => { const n = norm(s); return ts.reduce((k, t) => k + (n.includes(t) ? 1 : 0), 0); };
    const marks = [];
    for (const d of docs || []) for (const m of d.marks || []) {
      if (!m.text && !m.memo) continue;
      const text = [m.text ? `“${nfc(m.text).replace(/\s+/g, " ").trim()}”` : null, m.memo ? `메모: ${nfc(m.memo).trim()}` : null].filter(Boolean).join(" ");
      marks.push({ key: d.key, title: d.title, page: m.page ?? 0, label: m.label ?? String((m.page ?? 0) + 1), markId: m.id || null, kind: "mark", text, score: score(text) });
    }
    const bodies = [];
    if (ts.length) for (const d of docs || []) {
      if (!Array.isArray(d.text)) continue;
      d.text.forEach((pageText, i) => {
        const sc = score(pageText || "");
        if (!sc) return;
        const sn = snippet(pageText, ts, 280);
        bodies.push({ key: d.key, title: d.title, page: i, label: d.labels?.[i] || String(i + 1), markId: null, kind: "body", text: `${sn.before}${sn.match}${sn.after}`.slice(0, 600), score: sc });
      });
    }
    bodies.sort((a, b) => b.score - a.score);
    const head = `프로젝트: ${nfc(project?.name || "")}${project?.note ? `\n설명·연구 질문: ${nfc(project.note).trim()}` : ""}`;
    let budget = limit - head.length - 20 - Math.min(400, Math.floor(limit / 10)); // 머리·자료 제목 줄 자리
    const pick = [];
    // 칠한 글: 낱말이 겹치는 것 먼저, 같으면 문서·쪽 순
    const ordered = marks.map((m, i) => ({ m, i })).sort((a, b) => b.m.score - a.m.score || a.i - b.i).map((x) => x.m);
    let cut = 0;
    for (const s of ordered) { const len = s.text.length + s.title.length + 24; if (len > budget) { cut++; continue; } budget -= len; pick.push(s); }
    for (const s of bodies.slice(0, 12)) { const len = s.text.length + s.title.length + 24; if (len > budget) { cut++; continue; } budget -= len; pick.push(s); }
    // 문서·쪽 순으로 다시 늘어놓고 번호를 매긴다(근거 번호가 읽기 쉽게)
    const docOrder = new Map((docs || []).map((d, i) => [d.key, i]));
    pick.sort((a, b) => (docOrder.get(a.key) ?? 0) - (docOrder.get(b.key) ?? 0) || a.page - b.page || (a.kind === "mark" ? 0 : 1) - (b.kind === "mark" ? 0 : 1));
    const sources = pick.map((s, i) => ({ n: i + 1, key: s.key, title: s.title, page: s.page, label: s.label, markId: s.markId, kind: s.kind, text: s.text }));
    const lines = sources.map((s) => `[S${s.n}] (${s.title}, ${s.label}쪽${s.kind === "body" ? ", 본문" : ""}) ${s.text}`);
    const text = `${head}\n\n자료:\n${lines.join("\n")}`;
    return { sources, text, chars: text.length, cut };
  }

  /** AI 답 글에서 [S3]·[S1, S4] 자리를 나눠 준다 → [{ text } | { cite: 3 }] */
  function splitCites(answer, max = Infinity) {
    const out = [];
    const re = /\[(S\d+(?:\s*[,，、]\s*S?\d+)*)\]/g;
    let last = 0, m;
    const s = String(answer ?? "");
    while ((m = re.exec(s))) {
      if (m.index > last) out.push({ text: s.slice(last, m.index) });
      const nums = m[1].split(/\s*[,，、]\s*/).map((part) => Number(part.replace(/^S/, "")));
      // 자료에 없는 번호(AI가 지어낸 [S99])는 글 그대로 남긴다(agy 검수)
      if (nums.every((n) => n >= 1 && n <= max)) for (const n of nums) out.push({ cite: n });
      else out.push({ text: m[0] });
      last = re.lastIndex;
    }
    if (last < s.length) out.push({ text: s.slice(last) });
    return out;
  }

  return { parseStrict, pathKey, stem, fromMarks, withLabels, COLORS, COLOR_LABEL, AI_NOTE, LIMIT, norm, terms, newProject, touch, parse, merge, serialize, visible, resolveDoc, indexFiles, addDocs, removeDoc, followMove, colorKey, memoGroups, snippet, search, aiContext, splitCites, relKey };
});
