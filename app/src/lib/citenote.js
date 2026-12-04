// 인용 노트(1.36.3, 사용자 지인 요청 “하이라이트해 둔 걸 노션에 복붙하듯 편집 가능한 문서로”).
// 한 문헌의 형광펜·밑줄 글을 APA 서지 한 줄 + ‘(쪽) 인용문’ 문단으로 모은다.
// 윈도우·휴대폰은 ES 모듈로 불러 쓰고, 맥은 JavaScriptCore에서 같은 파일을 읽어 globalThis.FolaneCiteNote로 쓴다.
(function (root) {
  "use strict";

  const SKIP = new Set(["image", "signature", "stamp", "ink"]);
  const hangul = (s) => /[가-힣]/.test(String(s || ""));
  const clean = (s) => String(s ?? "").replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, " ").trim();

  /** 표시가 놓인 쪽(0부터) */
  function pageOf(m) {
    if (m.kind === "note" || m.kind === "textbox" || m.parts?.length === 0) return m.page ?? 0;
    return m.parts?.[0]?.page ?? m.page ?? 0;
  }
  function topOf(m) {
    const r = m.parts?.[0]?.rects?.[0] ?? m.rect ?? (m.point ? [m.point[0], m.point[1], m.point[0], m.point[1]] : null);
    return r ? -Math.max(r[1], r[3]) : 0;
  }

  /** 저자 한 사람을 APA 꼴로. 한글 이름은 그대로, 로마자는 ‘성, 이니셜.’ */
  function apaAuthor(a) {
    if (!a) return "";
    if (typeof a === "string") return a.trim();
    const family = String(a.family || "").trim(), given = String(a.given || "").trim();
    if (!family) return String(a.name || given).trim();
    if (hangul(family) || hangul(given)) return `${family}${given}`;
    const initials = given.split(/[\s-]+/).filter(Boolean).map((g) => `${g[0].toUpperCase()}.`).join(" ");
    return initials ? `${family}, ${initials}` : family;
  }

  /** APA 7판 서지 한 줄. 한글 문헌은 이름을 쉼표로만 잇고(‘&’ 없음), 로마자 문헌은 마지막 앞에 ‘&’ */
  function apaCitation(meta) {
    const names = (meta.authors || []).map(apaAuthor).filter(Boolean);
    const korean = hangul(meta.title) || names.some(hangul);
    let who = "";
    if (names.length === 1) who = names[0];
    else if (names.length > 1 && korean) who = names.join(", ");
    else if (names.length > 20) who = `${names.slice(0, 19).join(", ")}, … ${names[names.length - 1]}`;
    else if (names.length > 1) who = `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
    const year = meta.year ? `(${meta.year}).` : "(n.d.).";
    const title = clean(meta.title || meta.name || "");
    const parts = [who ? `${who.replace(/\.$/, "")}.` : null, year, title ? `${title.replace(/[.。]$/, "")}.` : null];
    if (meta.journal) {
      let src = clean(meta.journal);
      if (meta.volume) src += `, ${meta.volume}${meta.issue ? `(${meta.issue})` : ""}`;
      else if (meta.issue) src += `, (${meta.issue})`;
      if (meta.pages) src += `, ${String(meta.pages).replace(/-/g, "–")}`;
      parts.push(`${src}.`);
    }
    if (meta.doi) parts.push(`https://doi.org/${String(meta.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "")}`);
    return parts.filter(Boolean).join(" ");
  }

  /** 노트에 담을 표시: 글이 있는 형광펜·밑줄·구절, 그리고 (켜면) 메모 */
  function pick(marks, opts) {
    const memos = opts.memos !== false;
    return (marks || []).filter((m) => {
      if (SKIP.has(m.kind)) return false;
      if (m.kind === "note" || m.kind === "textbox") return memos && clean(m.memo || m.text);
      return clean(m.text) || (memos && clean(m.memo));
    }).sort((a, b) => pageOf(a) - pageOf(b) || topOf(a) - topOf(b));
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  /**
   * 인용 노트를 만든다.
   * meta: { title, authors[], year, journal, volume, issue, pages, doi, name }
   * opts: { labels[](인쇄된 쪽 번호), memos: true, citation(사용자가 고친 서지 줄) }
   * 돌려주는 것: { citation, items[{page, text, memo}], markdown, html, text, count }
   */
  function build(meta, marks, opts = {}) {
    const labels = opts.labels || [];
    const label = (i) => String(labels[i] ?? i + 1);
    const citation = clean(opts.citation) || apaCitation(meta || {});
    const items = pick(marks, opts).map((m) => {
      const note = m.kind === "note" || m.kind === "textbox";
      return { page: label(pageOf(m)), text: note ? "" : clean(m.text), memo: opts.memos === false ? "" : clean(note ? (m.memo || m.text) : m.memo) };
    });
    const line = (it) => (it.text ? `(${it.page}) ${it.text}` : `(${it.page}) 메모: ${it.memo}`);
    const memoLine = (it) => (it.text && it.memo ? `메모: ${it.memo}` : null);
    const md = [`## ${citation}`, ""];
    const txt = [citation, ""];
    const html = [`<h2>${esc(citation)}</h2>`];
    for (const it of items) {
      md.push(line(it), "");
      txt.push(line(it), "");
      html.push(`<p>${esc(line(it))}</p>`);
      const memo = memoLine(it);
      if (memo) { md.push(`> ${memo}`, ""); txt.push(`  ${memo}`, ""); html.push(`<blockquote>${esc(memo)}</blockquote>`); }
    }
    return {
      citation, items, count: items.length,
      markdown: md.join("\n").trim() + "\n",
      text: txt.join("\n").trim() + "\n",
      html: `<meta charset="utf-8">${html.join("")}`,
    };
  }

  /** Crossref 응답(message)을 meta로. 없는 값은 비워 둔다(지어내지 않는다) */
  function fromCrossref(msg, base = {}) {
    if (!msg) return base;
    const year = msg.issued?.["date-parts"]?.[0]?.[0] ?? msg.published?.["date-parts"]?.[0]?.[0] ?? null;
    const authors = (msg.author || []).map((a) => (a.family || a.given ? { family: a.family || "", given: a.given || "" } : { name: a.name || "" }));
    return {
      ...base,
      // 한국 학술지는 Crossref에 영문 제목을 올리고 한글 제목은 original-title에 둔다 → 한글 제목이 있으면 그것을
      title: clean((msg["original-title"] || []).find(hangul)) || clean(msg.title?.[0]) || base.title,
      authors: authors.length ? authors : base.authors,
      year: year || base.year,
      journal: clean(msg["container-title"]?.[0]) || base.journal || null,
      volume: msg.volume || base.volume || null,
      issue: msg.issue || base.issue || null,
      pages: msg.page || base.pages || null,
      doi: msg.DOI || base.doi || null,
    };
  }

  const api = { build, apaCitation, apaAuthor, fromCrossref, pageOf };
  root.FolaneCiteNote = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
