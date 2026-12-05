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
    if (typeof a === "string") {
      const t = a.trim();
      // PDF 정보의 ‘Ana Levordashka’ 같은 로마자 이름은 ‘성, 이니셜.’로(1.38.2)
      if (!hangul(t) && !t.includes(",") && /^[\p{L}.'’-]+(\s+[\p{L}.'’-]+)+$/u.test(t)) {
        const w = t.split(/\s+/);
        return apaAuthor({ family: w[w.length - 1], given: w.slice(0, -1).join(" ") });
      }
      const m = /^([^,]+),\s*(.+)$/.exec(t);
      return m && !hangul(t) ? apaAuthor({ family: m[1], given: m[2] }) : t;
    }
    const family = String(a.family || "").trim(), given = String(a.given || "").trim();
    if (!family) return String(a.name || given).trim();
    if (hangul(family) || hangul(given)) return `${family}${given}`;
    const initials = given.split(/[\s.-]+/).filter(Boolean).map((g) => `${g[0].toUpperCase()}.`).join(" ");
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
    // 연도를 끝내 못 찾으면 ‘(n.d.)’(no date, 연도 없음)를 넣지 않고 비운다(1.38.2, 사용자 “n.d 표시 안 뜨게”)
    const year = meta.year ? `(${meta.year}).` : null;
    const title = clean(meta.title || meta.name || "");
    const parts = [who ? `${who.replace(/\.$/, "")}.` : null, year, title ? `${title.replace(/[.。]$/, "")}.` : null];
    if (meta.journal) {
      let src = clean(meta.journal);
      if (meta.volume) src += `, ${meta.volume}${meta.issue ? `(${meta.issue})` : ""}`;
      else if (meta.issue) src += `, (${meta.issue})`;
      if (meta.pages) src += `, ${String(meta.pages).replace(/-/g, "–")}`;
      parts.push(`${src}.`);
    }
    else if (meta.publisher) parts.push(`${clean(meta.publisher).replace(/[.]$/, "")}.`);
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
      const it = { page: label(pageOf(m)), text: note ? "" : joinBreaks(clean(m.text)), memo: opts.memos === false ? "" : clean(note ? (m.memo || m.text) : m.memo) };
      // 노션(1.37): 다시 보낼 때 이미 보낸 표시를 알아보는 열쇠, 형광펜 색, Folane으로 돌아오는 링크, AI 설명
      it.key = m.id ? `id:${m.id}` : `t:${it.page}|${it.text}|${it.memo}`;
      it.color = notionColor(m.color);
      it.link = meta && (meta.docId || meta.path) ? folaneLink(meta, pageOf(m), m.id) : null;
      it.ai = opts.ai ? ((m.ai && m.ai.messages) || []).map((x) => ({ role: x.role, text: clean(x.text) })).filter((x) => x.text) : [];
      return it;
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
    const names = ((meta && meta.authors) || []).map(apaAuthor).filter(Boolean);
    const paper = {
      title: clean((meta && (meta.title || meta.name)) || "").replace(/\.pdf$/i, ""), authors: names.join(", "),
      year: meta && meta.year ? String(meta.year) : "", journal: clean(meta && meta.journal), doi: meta && meta.doi ? String(meta.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "") : "",
      link: meta && (meta.docId || meta.path) ? folaneLink(meta, null, null) : null,
    };
    return {
      citation, items, count: items.length, paper,
      markdown: md.join("\n").trim() + "\n",
      text: txt.join("\n").trim() + "\n",
      html: `<meta charset="utf-8">${html.join("")}`,
    };
  }

  /** 줄 끝 하이픈으로 나뉜 낱말을 잇는다(‘unprece- dented’ → ‘unprecedented’) */
  function joinBreaks(s) {
    return String(s).replace(/(\p{Ll})[-\u00AD]\s+(\p{Ll})/gu, "$1$2");
  }

  /**
   * 파일 이름에서 서지(1.38.2, 사용자 지인 “파일 저장할 때 APA 인용대로 저장하거든… 파일명도 같이 인식하게”).
   * ‘Levordashka, A., & Utz, S. (2016). 제목. 학술지, 60(1), 147-154’, ‘Guo(2017), 제목’, ‘Goldman_Heath_Smith1991제목’ 꼴.
   * 연도를 못 찾으면 null
   */
  function fileNameMeta(name) {
    const s = String(name || "").replace(/\.pdf$/i, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
    const m = /^(.{2,160}?)\s*[([]?\s*((?:1[5-9]|20)\d\d)[a-z]?\s*[)\]]?\s*[.,:]?\s*(.*)$/.exec(s);
    if (!m) return null;
    const who = m[1].replace(/[,(\s]+$/, "").trim();
    let authors = [];
    if (/,/.test(who)) {
      authors = who.split(/\s*(?:,\s*&\s*|&\s*|;\s*|,\s*(?=[\p{Lu}가-힣][\p{L}'’-]+,))/u).map((x) => x.trim()).filter(Boolean).map((x) => {
        const k = /^([^,]+),\s*(.*)$/.exec(x);
        return hangul(x) ? x : k ? { family: k[1].trim(), given: k[2].replace(/[.\s]+$/, ".").replace(/^\.$/, "").trim() } : { family: x, given: "" };
      });
    } else if (who && !/\d/.test(who)) {
      authors = hangul(who) ? who.split(/\s*[·・]\s*|\s+/).filter(Boolean) : who.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).map((w) => ({ family: w, given: "" }));
    }
    if (authors.length > 12 || authors.some((a) => typeof a === "object" && !/^\p{L}/u.test(a.family))) authors = [];
    const rest = m[3].trim();
    const segs = rest.split(/\.\s+(?=[\p{Lu}가-힣“"『「])/u);
    const title = (segs[0] || "").replace(/[.\s]+$/, "").trim();
    const out = { authors, year: Number(m[2]), title: [...title].length >= 4 ? title : "" };
    const j = /^(.+?),\s*(\d+)\s*(?:\((\d+)\))?\s*,?\s*([\d]+\s*[-–]\s*[\d]*)?/.exec(segs[1] || "");
    if (j) { out.journal = j[1].trim(); out.volume = j[2]; out.issue = j[3] || null; out.pages = j[4] && /\d[-–]\s*\d/.test(j[4]) ? j[4].replace(/\s+/g, "") : null; }
    return out;
  }

  /** 문헌 찾기 결과(dbpia.js resolveCite·findCitation의 paper)를 meta로. 없는 값은 base 그대로 */
  function fromPaper(p, base = {}) {
    if (!p) return base;
    const year = Number.parseInt(String(p.yymm || "").slice(0, 4), 10);
    const authors = (p.authors || []).map((a) => {
      const t = String(a).trim();
      if (hangul(t)) return t;
      const k = /^([^,]+),\s*(.*)$/.exec(t);
      return k ? { family: k[1].trim(), given: k[2].trim() } : t;
    }).filter(Boolean);
    const vol = /(\d+)\s*권/.exec(p.issue || ""), iss = /(\d+)\s*호/.exec(p.issue || "");
    const doi = p.doi ? encodeURIComponent(p.doi) : (/doi\.org\/(.+)$/.exec(p.link || "") || [])[1];
    return {
      ...base,
      title: clean(p.title) || base.title,
      authors: authors.length ? authors : base.authors,
      year: year || base.year || null,
      journal: p.book ? base.journal || null : clean(p.publication) || base.journal || null,
      publisher: p.book ? clean(p.publisher) || null : base.publisher || null,
      volume: vol ? vol[1] : base.volume || null,
      issue: iss ? iss[1] : base.issue || null,
      pages: p.pages && !/쪽/.test(p.pages) ? p.pages : base.pages || null,
      doi: doi ? decodeURIComponent(doi) : base.doi || null,
      source: p.source || "",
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

  // ---------- 노션(1.37): 맥(JavaScriptCore)·윈도우·안드로이드·웹이 같은 블록·속성을 만든다 ----------
  // Folane으로 돌아오는 링크. 노션은 http(s) 링크만 받으므로 웹사이트 open.html이 folane://open으로 넘겨 준다
  const OPEN_BASE = "https://peanutjes.github.io/folane-website/open.html?go=";
  function folaneLink(meta, page0, markId) {
    const q = [];
    if (meta.path) q.push(`path=${encodeURIComponent(meta.path)}`);
    if (meta.docId) q.push(`doc=${encodeURIComponent(meta.docId)}`);
    if (page0 != null) q.push(`page=${page0 + 1}`);
    if (markId) q.push(`mark=${encodeURIComponent(markId)}`);
    return OPEN_BASE + encodeURIComponent(`folane://open?${q.join("&")}`);
  }
  /** [r,g,b](0~1) → 노션 색 이름(형광펜 색과 가까운 것) */
  function notionColor(rgb) {
    if (!Array.isArray(rgb) || rgb.length < 3) return "yellow";
    const [r, g, b] = rgb.map(Number), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 0.12) return "gray";
    let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
    if (h < 15 || h >= 345) return "red";
    if (h < 40) return "orange";
    if (h < 70) return "yellow";
    if (h < 170) return "green";
    if (h < 250) return "blue";
    if (h < 290) return "purple";
    return "pink";
  }
  const nText = (text, extra = {}) => {
    const out = [], str = String(text == null ? "" : text);
    for (let i = 0; i < str.length; i += 1900) out.push(Object.assign({ type: "text", text: { content: str.slice(i, i + 1900) } }, extra));
    return out.length ? out : [{ type: "text", text: { content: "" } }];
  };
  const para = (text) => ({ object: "block", type: "paragraph", paragraph: { rich_text: nText(text) } });
  /** 표시 하나 → 노션 블록들: ‘(쪽) 인용문’(형광펜 색 바탕) + ‘↗ Folane’ 링크, 메모·AI 설명은 접기 블록 */
  function notionItemBlocks(it) {
    const rich = [{ type: "text", text: { content: `(${it.page}) ` }, annotations: { color: "gray" } }];
    if (it.text) rich.push(...nText(it.text, { annotations: { color: `${it.color || "yellow"}_background` } }));
    else rich.push(...nText(`메모: ${it.memo}`));
    if (it.link) rich.push({ type: "text", text: { content: "  ↗ Folane", link: { url: it.link } }, annotations: { color: "gray" } });
    const out = [{ object: "block", type: "paragraph", paragraph: { rich_text: rich } }];
    if (it.text && it.memo) out.push({ object: "block", type: "toggle", toggle: { rich_text: nText("메모"), children: [para(it.memo)] } });
    if (it.ai && it.ai.length) out.push({ object: "block", type: "toggle", toggle: { rich_text: nText("AI 설명"), children: it.ai.slice(0, 40).map((x) => para(`${x.role === "user" ? "물음" : "AI"}: ${x.text}`)) } });
    return out;
  }
  /** ‘Folane 문헌’ 데이터베이스의 칸 */
  function notionLibrarySchema() {
    return {
      "제목": { title: {} }, "저자": { rich_text: {} }, "연도": { number: { format: "number" } }, "학술지": { rich_text: {} },
      "DOI": { url: {} }, "읽은 날짜": { date: {} },
      "상태": { select: { options: [{ name: "읽는 중", color: "blue" }, { name: "다 읽음", color: "green" }] } },
      "태그": { multi_select: { options: [] } }, "인용 수": { number: { format: "number" } }, "Folane": { url: {} },
    };
  }
  /**
   * 데이터베이스 한 줄의 속성. schema: { 칸 이름: 종류 }. 그 데이터베이스에 같은 이름·종류의 칸이 있을 때만 채운다
   * note: { citation, paper, count, today }, first: 처음 보내는 줄이면 true(제목·상태를 이때만 채워 사용자가 고친 값을 덮지 않는다)
   */
  function notionRowProps(schema, note, first) {
    const p = {}, has = (n, t) => schema && schema[n] === t, pp = note.paper || {};
    const titleName = Object.keys(schema || {}).find((n) => schema[n] === "title");
    if (first && titleName) p[titleName] = { title: nText((pp.title || note.citation || "Folane 인용 노트").slice(0, 1900)) };
    if (first && has("저자", "rich_text") && pp.authors) p["저자"] = { rich_text: nText(pp.authors) };
    if (first && has("연도", "number") && Number(pp.year)) p["연도"] = { number: Number(pp.year) };
    if (first && has("학술지", "rich_text") && pp.journal) p["학술지"] = { rich_text: nText(pp.journal) };
    if (first && has("DOI", "url") && pp.doi) p["DOI"] = { url: `https://doi.org/${pp.doi}` };
    if (first && has("상태", "select")) p["상태"] = { select: { name: "읽는 중" } };
    if (first && has("Folane", "url") && pp.link) p["Folane"] = { url: pp.link };
    if (has("읽은 날짜", "date") && note.today) p["읽은 날짜"] = { date: { start: note.today } };
    if (has("인용 수", "number") && note.count != null) p["인용 수"] = { number: note.count };
    return p;
  }

  const api = { build, apaCitation, apaAuthor, fromCrossref, fromPaper, fileNameMeta, joinBreaks, pageOf, notionColor, folaneLink, notionItemBlocks, notionLibrarySchema, notionRowProps };
  root.FolaneCiteNote = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
