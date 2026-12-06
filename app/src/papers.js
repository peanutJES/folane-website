// 관련 논문 (DBpia) 창(1.11, 맥판 PapersView와 같다). 검색은 메인 프로세스(dbpia.js)가 하고, 이 창은 상태를 받아 그린다.
import { el } from "./lib/util.js";

const root = document.getElementById("app");
document.documentElement.classList.add(`platform-${window.papers.platform}`);

/** 책인지 논문인지(1.33.4): 목록이 알려 준 종류, 없으면 책 표시·학술지 이름으로 */
const kindLabel = (p) => p.kind || (p.book ? "책" : p.publication ? "논문" : "");

function meta(p) {
  const authors = p.authors.slice(0, 3).join(", ") + (p.authors.length > 3 ? " 외" : "");
  return [authors, [p.publication, p.issue].filter(Boolean).join(" ") || p.publisher, /^\d{4}$/.test(String(p.yymm ?? "")) && String(p.issue ?? "").includes(String(p.yymm)) ? null : p.yymm, p.pages].filter(Boolean).join(" · ");
}

/** 초록(1.20.1): 두세 줄만 보이고 누르면 다 펼친다. 초록이 없으면 그렇다고 적는다. */
function abstractBox(p) {
  const text = String(p.abstract ?? "").trim();
  if (!text) return el("div.pabs.none", { text: p.book ? "책 소개가 목록에 없습니다." : "초록이 목록에 없습니다." });
  const box = el("div.pabs", { text, title: "누르면 초록을 다 펼칩니다" });
  box.addEventListener("click", () => box.classList.toggle("open"));
  return box;
}

/** 한국어 제목이고 이미 DBpia 주소가 아니면 DBpia 검색 화면으로 가는 링크(DBpia API는 쓰지 않는다) */
const dbpiaLink = (p) => !/^책/.test(p.kind || (p.book ? "책" : "")) && /[가-힣]/.test(p.title ?? "") && !/dbpia\.co\.kr/i.test(p.link ?? "") ? `https://www.dbpia.co.kr/search/topSearch?searchOption=all&query=${encodeURIComponent(p.title)}` : null;

/** 책 표지·논문 첫 쪽 그림(1.33.5, 사용자 “책 이미지도… 논문도 마찬가지”).
 *  책은 ISBN으로 교보문고·Open Library 표지를, 논문은 무료 원문 PDF가 있으면 첫 쪽을 작게 그린다.
 *  목록은 상태가 올 때마다 다시 그려지므로 그림은 열쇠마다 한 번만 받고, 다 받으면 같은 열쇠의 칸에 넣는다 */
const thumbs = new Map(); // 열쇠 → data URL | null(없음) | "…"(받는 중)
let pdfThumbs = 0;
const pdfOf = (p) => p.pdfUrl || (/\.pdf(\?|$)/i.test(p.pdf ?? "") ? p.pdf : "");
const thumbKey = (p) => p.isbn ? `isbn:${p.isbn}` : p.cover ? `img:${p.cover}` : pdfOf(p) ? `pdf:${pdfOf(p)}` : "";
function fillThumbs(key) {
  const v = thumbs.get(key);
  for (const box of document.querySelectorAll(`.pthumb[data-key="${CSS.escape(key)}"]`)) {
    if (v && v !== "…") { box.replaceChildren(el("img", { src: v, alt: "" })); box.classList.add("on"); }
    else if (v === null) box.remove();
  }
}
async function renderPdfThumb(url) {
  const bytes = await window.papers.pdf(url);
  if (!bytes) return null;
  const { pdfjsLib, PDF_RESOURCES } = await import("./pdfjs-setup.js");
  const task = pdfjsLib.getDocument({ data: bytes, ...PDF_RESOURCES });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 180 / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally { task.destroy?.(); }
}
function thumbBox(p) {
  // 1.38.10: 잡지 한 호처럼 ISBN 없이 표지 그림만 있는 것도
  const book = /^책/.test(p.kind ?? "") || p.book || !!p.isbn || !!p.cover;
  const key = thumbKey(p);
  if (!key || (!book && !pdfOf(p))) return null;
  if (thumbs.get(key) === null) return null;
  const box = el("div.pthumb", { "data-key": key });
  if (!thumbs.has(key)) {
    thumbs.set(key, "…");
    // 논문 첫 쪽은 PDF를 통째로 받아야 해서 한 화면에 다섯 편까지만
    const job = key.startsWith("pdf:") ? (pdfThumbs++ < 5 ? renderPdfThumb(pdfOf(p)) : Promise.resolve(null)) : window.papers.cover({ isbn: p.isbn, cover: p.cover, title: p.title });
    job.catch((err) => { (window.__thumbErr ??= []).push(String(err?.message || err)); return null; }).then((v) => { thumbs.set(key, v || null); fillThumbs(key); });
  } else if (thumbs.get(key) !== "…") { box.append(el("img", { src: thumbs.get(key), alt: "" })); box.classList.add("on"); }
  return box;
}

function row(p, query, why = null) {
  const copy = el("button.link-btn", { type: "button", text: "링크 복사" });
  copy.addEventListener("click", async () => { await window.papers.copy(p.link); copy.textContent = "복사했습니다"; setTimeout(() => { copy.textContent = "링크 복사"; }, 1400); });
  const dbpia = dbpiaLink(p);
  const kind = kindLabel(p);
  const thumb = thumbBox(p);
  return el(`div.paper${thumb ? ".has-thumb" : ""}`, {},
    thumb,
    kind ? el("div.pkind", { text: kind }) : null,
    el("a.ptitle", { href: "#", title: p.link, text: p.title, onclick: (e) => { e.preventDefault(); if (p.link) window.papers.open(p.link); } }),
    el("div.pmeta", { text: meta(p) }),
    why ? el("div.pwhy", { text: why }) : null,
    abstractBox(p),
    el("div.pfoot", {},
      p.byAuthor ? el("span", { text: `${p.byAuthor}의 글` }) : null,
      query ? el("span", { text: query }) : null,
      dbpia ? el("a", { href: "#", text: "DBpia에서 찾기", onclick: (e) => { e.preventDefault(); window.papers.open(dbpia); } }) : null,
      p.cited && p.cited !== "0" ? el("span", { text: `피인용 ${p.cited}` }) : null,
      p.free ? el("span.free", { text: "무료 원문" }) : null,
      el("span.grow"),
      copy));
}

const clock = (t) => { const secs = Math.max(0, (Date.now() - t) / 1000); return secs < 60 ? `${Math.floor(secs)}초` : `${Math.floor(secs / 60)}분 ${Math.floor(secs % 60)}초`; };
// 흐른 시간은 0.5초마다 고친다(상태가 안 바뀌어도)
setInterval(() => { for (const n of document.querySelectorAll("[data-since]")) n.textContent = clock(Number(n.dataset.since)); }, 500);

/** 검색어 칩(2026-11-03): 검색어마다 기다림·찾는 중·찾은 편 수·실패 */
function queryChips(s) {
  const qs = s.prog?.queries?.length ? s.prog.queries : s.queries.map((q) => ({ q, state: "done", found: null }));
  if (!qs.length) return null;
  return el("div.queries", {}, el("span.lbl", { text: "검색어" }), qs.map((x) => el(`span.chip.q-${x.state}`, {},
    x.state === "on" ? el("span.spinner.small") : null,
    el("span", { text: x.q }),
    x.state === "done" && x.found != null ? el("span.q-n", { text: `${x.found}편` }) : x.state === "fail" ? el("span.q-n", { text: "검색 안 됨" }) : null)));
}

/** 진행(2026-11-03 사용자 요청 “기능 전체를 인터랙티브하게”): 단계 · 막대 · 지금 하는 일 · 흐른 시간 */
function progressBlock(s) {
  const p = s.prog;
  const qs = p?.queries ?? [];
  const searching = qs.length > 0;
  const frac = searching ? (qs.filter((x) => x.state === "done" || x.state === "fail").length + 0.5 * qs.filter((x) => x.state === "on").length) / qs.length : null;
  return el("div.pg", { role: "status", "aria-live": "polite" },
    p && p.steps.length > 1 ? el("ol.pg-steps", {}, p.steps.map((label, k) => el(`li${k < p.step ? ".done" : k === p.step ? ".on" : ""}`, {}, el("span.pg-dot"), el("span", { text: label })))) : null,
    el(`div.pg-bar${frac === null ? ".indeterminate" : ""}`, {}, el("div.pg-fill", { style: { width: frac === null ? "" : `${Math.round(frac * 100)}%` } })),
    el("div.pg-row", {}, el("span.spinner.small"), el("span.pg-text", { text: searching ? `${s.busy} ${qs.filter((x) => x.state === "done").length}/${qs.length} · 찾은 문헌 ${s.papers.length}편` : s.busy }),
      p ? el("span.pg-time", { "data-since": String(p.startedAt), text: clock(p.startedAt) }) : null));
}

/** 새로 들어온 논문만 살짝 떠오르게(상태가 올 때마다 목록을 다시 그려서, 이미 본 것은 그대로 둔다) */
let shown = new Set(), shownFor = "";
function fresh(node, p) {
  const key = p.link || p.title;
  if (!shown.has(key)) { node.classList.add("fresh"); shown.add(key); }
  return node;
}

/** 설정 앱식 묶음(1.33 애플식): 회색 바탕 위 흰 둥근 상자, 위에 작은 회색 이름 */
const group = (label, ...rows) => el("section.grp-wrap", {}, label ? el("h2.grp-label", { text: label }) : null, el("div.grp", {}, ...rows.flat().filter(Boolean)));

/** 고른 참고문헌·각주 표기가 가리키는 문헌(1.32.7). 1.34.1(사용자 “문헌 찾기 창도 좀 디자인 잘 해 봐”):
 *  찾은 문헌을 큰 카드 하나로 — 큰 표지·첫 쪽, 제목, 저자·출판사·연도, 파란 주 단추(무료 원문 또는 그 책 서점 쪽)와 회색 단추들 */
const openLink = (url) => (e) => { e.preventDefault(); window.papers.open(url); };
function heroThumb(p) {
  const box = thumbBox(p);
  if (box) { box.classList.add("big"); return box; }
  // 그림이 없으면 종류 글자로 자리를 채운다
  return el("div.pthumb.big.blank", {}, el("span", { text: /^책/.test(kindLabel(p)) ? "책" : "논문" }));
}
function hero(c) {
  const p = c.paper;
  const links = c.links ?? [];
  const free = links.filter((x) => x.kind === "free");
  const buy = links.filter((x) => x.kind === "buy");
  const find = links.filter((x) => x.kind !== "free" && x.kind !== "buy");
  // 주 단추: 무료 원문 → 책이면 첫 서점(찾은 서점이면 그 책 쪽) → 문헌 페이지
  const main = free[0] ? { label: free[0].label, url: free[0].url } : buy[0] ? { label: `${buy[0].label}에서 보기`, url: buy[0].url } : p.link ? { label: "문헌 페이지 열기", url: p.link } : null;
  const rest = [...free.slice(1), ...(free[0] ? buy : buy.slice(1))];
  const copy = el("button.ghost", { type: "button", text: "링크 복사" });
  copy.addEventListener("click", async () => { await window.papers.copy(p.link); copy.textContent = "복사했습니다"; setTimeout(() => { copy.textContent = "링크 복사"; }, 1400); });
  return el("article.hero", {},
    heroThumb(p),
    el("div.hero-body", {},
      el("div.hero-kind", {}, el("span", { text: kindLabel(p) || "문헌" }), el("span.hero-src", { text: `${p.source}에서 확인했습니다` })),
      el("a.hero-title", { href: "#", title: p.link, text: p.title, onclick: openLink(p.link) }),
      el("div.hero-meta", { text: meta(p) }),
      p.inside ? el("div.hero-inside", { text: `「${p.inside}」 수록` }) : null,
      p.note ? el("div.hero-note", { text: p.note }) : null,
      abstractBox(p),
      el("div.hero-actions", {},
        main ? el("a.pill", { href: "#", text: main.label, onclick: openLink(main.url) }) : null,
        rest.map((x) => el("a.pill.soft", { href: "#", text: x.label, onclick: openLink(x.url) })),
        copy),
      find.length ? el("div.hero-find", {}, el("span", { text: "다른 곳에서 찾기" }), find.map((x) => el("a", { href: "#", text: x.label, onclick: openLink(x.url) }))) : null));
}
function heroLoading(text) {
  return el("article.hero.loading", { role: "status", "aria-live": "polite" },
    el("div.pthumb.big.blank.shimmer"),
    el("div.hero-body", {},
      el("div.sk.sk-s.shimmer"), el("div.sk.sk-l.shimmer"), el("div.sk.sk-m.shimmer"),
      el("div.hero-wait", {}, el("span.spinner.small"), el("span", { text }))));
}
function citeSection(s) {
  const c = s.cite;
  if (!c) return null;
  const quote = el("blockquote.cite-quote", {}, el("span.cq-label", { text: "고른 표기" }), el("span", { text: c.raw }));
  if (c.busy) return el("section.cite-wrap", {}, quote, heroLoading("이 문헌을 찾는 중…"));
  if (c.paper) return el("section.cite-wrap", {}, quote, hero(c));
  if (c.aiBusy) return el("section.cite-wrap", {}, quote, heroLoading("목록에 바로 맞는 기록이 없어, AI가 서지를 정리해 다시 찾는 중…"));
  // 1.33.3: ‘없다’고 단정하지 않는다 — AI가 찾은 후보(확인 필요) / 바로 찾아보기
  const cands = (c.aiWorks ?? []).map((w) => el("div.grp-row.ai-cand", {},
    el("div.pkind", { text: "AI가 찾은 후보 · 목록에서 확인 못 했습니다" }),
    el("div.ptitle", { text: w.title_ko || w.original_title }),
    el("div.pmeta", { text: [w.title_ko && w.original_title ? w.original_title : "", w.authors.join(", "), w.publisher || w.journal, w.year ? String(w.year) : "", w.isbn ? `ISBN ${w.isbn}` : ""].filter(Boolean).join(" · ") }),
    el("div.hero-actions", {}, ...(w.links ?? []).filter((x) => x.kind === "buy" || /국립중앙|학술/.test(x.label)).slice(0, 6).map((x) => el("a.pill.soft", { href: "#", text: x.label, onclick: openLink(x.url) })))));
  const note = cands.length ? null : el("div.grp-row.note", { text: c.aiReady === false
    ? "자동 목록에서는 바로 맞는 서지를 못 찾았습니다. 아래 서점·도서관에서 바로 찾아볼 수 있습니다. AI를 연결하면 AI가 서지를 정리해 한 번 더 찾습니다."
    : "자동 목록과 AI 모두 이 표기와 맞는 서지를 확인하지 못했습니다. 아래 서점·도서관에서 바로 찾아볼 수 있습니다." });
  const links = (c.links ?? []).length ? el("div.grp-row.hero-actions.wrap", {}, (c.links ?? []).map((x) => el("a.pill.soft", { href: "#", text: x.label, onclick: openLink(x.url) }))) : null;
  return el("section.cite-wrap", {}, quote, el("div.grp", {}, note, ...cands, links));
}

const norm = (t) => [...String(t ?? "").normalize("NFC").toLowerCase()].filter((c) => /[\p{L}\p{N}]/u.test(c)).join("");

function render(s) {
  if (s.heading !== shownFor) { shown = new Set(); shownFor = s.heading; }
  const many = s.queries.length > 1;
  const list = s.papers.filter((it) => !s.cite?.paper || norm(it.paper.title) !== norm(s.cite.paper.title));
  // 1.19.1: 찾은 것이 없을 때 빈 창만 보이던 것
  const empty = !s.busy && !s.error && !list.length && s.queries.length ? el("div.grp-row.note", { text: s.cite ? "비슷한 문헌을 더 찾지 못했습니다." : "찾은 문헌이 없습니다. 다른 낱말로 찾아보십시오." }) : null;
  root.replaceChildren(
    el("div.bar"),
    el("main.papers", {},
      el("header.phead", {}, el("h1", { text: s.heading }), s.cite ? null : queryChips(s)),
      citeSection(s),
      s.busy ? progressBlock(s) : null,
      s.error ? el("div.perr", { text: s.error }) : null,
      list.length || empty ? group(s.cite ? "비슷한 문헌" : s.queries.length ? `찾은 문헌 ${list.length}편` : null, empty, list.map((it) => fresh(row(it.paper, many ? `검색어: ${it.query}` : null), it.paper))) : null,
      refsSection(s),
      el("p.pnote", { text: "OpenAlex(전 세계 학술 논문 목록)에서 찾았습니다. 한국 학술지 논문은 제목을 누르면 DBpia나 KCI 페이지가, 그 밖의 논문은 출판사 페이지가 열립니다. ‘무료 원문’ 표시가 없는 원문은 소속 기관 구독이나 구매로 봅니다." })));
}

const refsCount = (r) => {
  const all = r.verified.length + r.unverified.length;
  if (!r.verified.length) return `AI가 고른 ${all}개 가운데 실제로 있는 문헌을 찾지 못했습니다. 다시 추천받아 보십시오.`;
  return r.unverified.length ? `AI가 고른 ${all}개 가운데 실제로 찾은 ${r.verified.length}개만 보여 줍니다` : `AI가 고른 ${all}개 모두 실제로 찾았습니다`;
};

/** AI 참고문헌 추천(1.20): 단추 → AI가 고른 문헌 가운데 실제로 찾은 것만 ‘확인됨’ */
function refsSection(s) {
  if (!s.context || s.busy) return null;
  const r = s.refs;
  if (!r) {
    return group("AI 추천 참고문헌",
      el("div.grp-row.refs-intro", {},
        el("p", { text: "연결한 AI가 이 내용과 이어지는 논문·책을 고르고, Folane이 OpenAlex·Crossref·Open Library에서 실제로 있는지 하나씩 찾아 맞춥니다. 찾은 것만 보여 줍니다." }),
        el("button.pill", { type: "button", text: "AI에게 참고문헌 추천받기", onclick: () => window.papers.recommend() })));
  }
  return group("AI 추천 참고문헌",
    r.busy ? el("div.grp-row", {}, el("div.pg", { role: "status", "aria-live": "polite" },
      el("ol.pg-steps", {}, ["AI가 문헌 고르기", "실제로 있는지 확인"].map((label, k) => el(`li${k < (r.stage ?? 0) ? ".done" : k === (r.stage ?? 0) ? ".on" : ""}`, {}, el("span.pg-dot"), el("span", { text: label })))),
      el(`div.pg-bar${r.total ? "" : ".indeterminate"}`, {}, el("div.pg-fill", { style: { width: r.total ? `${Math.round((r.done / r.total) * 100)}%` : "" } })),
      el("div.pg-row", {}, el("span.spinner.small"), el("span.pg-text", { text: r.total ? `${r.busy} · 찾은 문헌 ${r.verified.length}개` : r.busy }),
        r.startedAt ? el("span.pg-time", { "data-since": String(r.startedAt), text: clock(r.startedAt) }) : null))) : null,
    r.error ? el("div.grp-row.perr", { text: r.error }) : null,
    // 1.20.3: 공개 목록에서 못 찾은 문헌은 아예 보여 주지 않는다(사용자: “아예 빼”). 몇 개를 뺐는지만 적는다.
    !r.busy && !r.error ? el("div.grp-row.note", { text: refsCount(r) }) : null,
    r.verified.map(({ cand, paper }) => fresh(row(paper, `${paper.book ? "책" : "논문"} · ${paper.source}에서 확인`, cand.why), paper)),
    !r.busy ? el("div.grp-row.refs-again", {}, el("button.link-btn", { type: "button", text: "다시 추천받기", onclick: () => window.papers.recommend() })) : null);
}

window.papers.onState(render);
render(await window.papers.state());
