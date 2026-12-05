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
    const title = clean(meta.title || tidyName(meta.name) || "");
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
      title: clean((meta && (meta.title || tidyName(meta.name))) || ""), authors: names.join(", "),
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
    return fixSpacedParticles(String(s).replace(/(\p{Ll})[-\u00AD]\s+(\p{Ll})/gu, "$1$2"));
  }

  // \uD55C\uAE00 \uC904\uBC14\uAFC8(1.38.7, \uC0AC\uC6A9\uC790 \u201C\uBBF8\uB798\uC640 \uC758 \uD611\uC0C1\u201D). \uD55C\uAE00 \uBB38\uC11C\uB294 \uB0B1\uB9D0 \uAC00\uC6B4\uB370\uC11C\uB3C4 \uC904\uC744 \uBC14\uAFB8\uB294\uB370,
  // PDF\uC5D0\uB294 \uC904 \uB05D\uC774 \uB744\uC5B4\uC4F0\uAE30\uC600\uB294\uC9C0 \uB0B1\uB9D0 \uAC00\uC6B4\uB370\uC600\uB294\uC9C0 \uD45C\uC2DC\uAC00 \uC5C6\uB2E4(pdf.js\u00B7PDFKit \uBAA8\uB450 \uC904 \uB05D \uBE48\uCE78 \uC5C6\uC74C, \uC624\uB978\uCABD \uB05D\uB3C4 \uAC19\uC74C).
  // \uADF8\uB798\uC11C \uB2E4\uC74C \uC904\uC774 \uC870\uC0AC\uB85C \uC2DC\uC791\uD558\uAC70\uB098, \uBD99\uC778 \uAF34\uC774 \uAC19\uC740 \uCABD\uC758 \uB2E4\uB978 \uACF3\uC5D0 \uB098\uC62C \uB54C\uB9CC \uBD99\uC774\uACE0 \uB098\uBA38\uC9C0\uB294 \uB744\uC6B4\uB2E4.
  const PARTICLE = "\uC758|\uC744|\uB97C|\uC740|\uB294|\uC5D0\uC11C|\uC5D0\uAC8C|\uC5D0\uB294|\uC5D0\uB3C4|\uC5D0|\uC640|\uACFC|\uC73C\uB85C\uC11C|\uC73C\uB85C\uC368|\uC73C\uB85C|\uB85C\uC11C|\uB85C\uC368|\uB85C|\uAE4C\uC9C0|\uBD80\uD130|\uCC98\uB7FC|\uBCF4\uB2E4|\uC774\uB2E4|\uC774\uBA70|\uC774\uACE0|\uC774\uB77C\uB294|\uB77C\uB294";
  const PARTICLE_START = new RegExp(`^(?:${PARTICLE})(?=$|[\\s.,\u00B7\u2026)\\]\u2019\u201D'"!?:;])`);
  const SPACED = /([\uAC00-\uD7A3]) ((?:\uC758|\uC744|\uB97C|\uC740|\uB294|\uC5D0\uC11C|\uC5D0\uAC8C|\uC5D0|\uC640|\uACFC|\uC73C\uB85C|\uB85C|\uAE4C\uC9C0|\uBD80\uD130)(?=$|[\s.,\u00B7\u2026)\]\u2019\u201D'"!?:;]))/g;
  /** \uC774\uBBF8 \uB744\uC5B4 \uC800\uC7A5\uB41C \uAE00: \uD640\uB85C \uB5A8\uC5B4\uC9C4 \uC870\uC0AC(\u2018\uBBF8\uB798\uC640 \uC758\u2019)\uB9CC \uC55E\uB9D0\uC5D0 \uBD99\uC778\uB2E4 */
  function fixSpacedParticles(s) {
    return String(s).replace(SPACED, "$1$2");
  }
  // 줄 앞말이 이 글자로 끝나면 낱말이 끝났다고 본다(조사·어미·관형형). 한 글자짜리 앞말은 낱말 조각으로 본다(‘비|롯한’, ‘지|속적’).
  // cn.pdf 1~4쪽 한글 줄바꿈 89곳을 손으로 맞춰 보고 정함(1.38.7): 예전 규칙은 근거가 없으면 띄워 ‘비 롯한’·‘캐 스팅’이 남았다.
  // 다른 논문 세 편(줄바꿈 240여 곳)으로 다시 맞춰 보고 더함: ‘AI가|필요한’(영문·숫자 뒤 한 글자는 조사), ‘수|있게’, ‘촬영|및’
  const WORD_END = /[를을은는이가에의와과도만로서고며면다지게한된인할될던운적들러자기여듯나진터른긴]$/;
  function koreanGlue(a, b, cur, page, before) {
    if (PARTICLE_START.test(cur) || /^다(?=[.,!?)\]’”"'])/.test(cur)) return "";
    if (page && (a + b).length >= 3 && page.includes(a + b)) return "";
    if (/^(?:있|없)/.test(b) || /^(?:및|또는|등)(?=\s|$)/.test(cur)) return " ";
    if (before && /[0-9A-Za-z%)\]’”"']$/.test(before)) return " ";
    // ‘그|서비스’는 띄우고 ‘그|러나’·‘그|리고’·‘그|것’은 붙인다
    if (a === "그") return /^(?:러|리|런|래|렇|럼|것|대|동|룹|림|녀|들|때|간|날|만|외|밖|뒤|곳|쪽|분|저|중)/.test(b) ? "" : " ";
    if (a.length === 1) return /^[될할등]$/.test(a) ? " " : "";
    return WORD_END.test(a) ? " " : "";
  }
  /** \uACE0\uB978 \uAE00(\uC904\uBC14\uAFC8 \n \uD3EC\uD568)\uC744 \uD55C \uC904\uB85C. pageText: \uAC19\uC740 \uCABD \uAE00(\uBD99\uC778 \uAF34\uC774 \uB2E4\uB978 \uACF3\uC5D0 \uC788\uB294\uC9C0 \uBCF4\uB294 \uB370\uB9CC \uC4F4\uB2E4) */
  function joinLines(raw, pageText) {
    const lines = String(raw || "").replace(/\r/g, "").split(/[ \t]*\n[ \t]*/);
    const page = pageText ? String(pageText).replace(/[ \t]*\n[ \t]*/g, "\n") : "";
    let out = "";
    for (const ln of lines) {
      const cur = ln.replace(/\s+/g, " ").trim();
      if (!cur) continue;
      if (!out) { out = cur; continue; }
      const a = /([\uAC00-\uD7A3]+)$/.exec(out)?.[1], b = /^([\uAC00-\uD7A3]+)/.exec(cur)?.[1];
      let glue = " ";
      if (/\p{Ll}[-\u00AD]$/u.test(out) && /^\p{Ll}/u.test(cur)) { out = out.slice(0, -1); glue = ""; }
      else if (a && b) glue = koreanGlue(a, b, cur, page, out.slice(0, out.length - a.length));
      out += glue + cur;
    }
    return out;
  }

  /**
   * \uC11C\uC9C0\uB97C \uB05D\uB0B4 \uBABB \uCC3E\uC558\uC744 \uB54C 1\uCABD \uAE00\uC5D0\uC11C \uC81C\uBAA9\u00B7\uC800\uC790\uB97C \uC77D\uB294\uB2E4(1.38.7, \uC0AC\uC6A9\uC790 \u201C\uD30C\uC77C \uC774\uB984\uC774 \uC11C\uC9C0 \uC904\uC5D0 \uB4E4\uC5B4\uAC04\uB2E4\u201D).
   * \uCCAB \uC904 = \uC81C\uBAA9, \uB2E4\uC74C \uC904\uC774 \uC774\uB984\uCC98\uB7FC \uC0DD\uACBC\uC73C\uBA74 \uC800\uC790. \uD559\uC220\uC9C0 \uBA38\uB9AC\uAE00\u00B7\uC8FC\uC18C\uCC98\uB7FC \uBCF4\uC774\uBA74 \uAC74\uB108\uB6F4\uB2E4. \uBABB \uCC3E\uC73C\uBA74 null
   */
  function firstPageMeta(text) {
    const lines = String(text || "").split(/\n/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, 8);
    const junk = /https?:|www\.|doi|issn|vol\.|pp\.|\u00A9|copyright|^\d+$|^\d+\s*[/|]\s*\d+$|\uD559\uD68C|\uD559\uC220\uC9C0|\uB17C\uBB38\uC9D1|\uC800\uB110|journal/i;
    const i = lines.findIndex((l) => !junk.test(l) && [...l].length >= 6 && [...l].length <= 120 && /[\p{L}]/u.test(l) && !/[.\u3002]$/.test(l));
    if (i < 0) return null;
    const title = lines[i];
    const next = lines[i + 1] || "";
    const kor = /^[\uAC00-\uD7A3]{2,4}(\s*[,\u00B7]\s*[\uAC00-\uD7A3]{2,4}){0,5}$/.test(next);
    const lat = /^\p{Lu}[\p{L}'\u2019-]+(\s+\p{Lu}\.?)*(\s+\p{Lu}[\p{L}'\u2019-]+)+(\s*(,|and|&)\s*\p{Lu}[\p{L}'\u2019.-]+(\s+\p{Lu}[\p{L}'\u2019.-]+)+)*$/u.test(next);
    const authors = kor ? next.split(/\s*[,\u00B7]\s*/) : lat ? next.split(/\s*(?:,|\band\b|&)\s*/).filter(Boolean) : [];
    return { title, authors };
  }

  /** \uD30C\uC77C \uC774\uB984\uC744 \uC11C\uC9C0 \uC904\uC5D0 \uC4F8 \uB54C: \uD655\uC7A5\uC790\u00B7\uBC11\uC904\uC744 \uAC77\uB294\uB2E4 */
  function tidyName(name) {
    return String(name || "").replace(/\.pdf$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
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

  const api = { build, apaCitation, apaAuthor, fromCrossref, fromPaper, fileNameMeta, joinBreaks, joinLines, fixSpacedParticles, firstPageMeta, tidyName, pageOf, notionColor, folaneLink, notionItemBlocks, notionLibrarySchema, notionRowProps };
  root.FolaneCiteNote = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
