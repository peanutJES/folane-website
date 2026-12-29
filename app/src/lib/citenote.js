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

  // ---------- 자료 종류·인용 스타일(1.38.8, 사용자 “인용 노트는 논문만 되는 거야? 책, 학술지, 기타 문서는… 사무용일 수도”,
  // “APA 말고 다른 스타일도 선택할 수 있게”). 맥(JavaScriptCore)·윈도우·안드로이드·웹이 이 한 곳을 쓴다 ----------
  const TYPES = [
    { id: "article", name: "학술지 논문", hint: "학술지·학회지에 실린 글" },
    { id: "book", name: "책", hint: "단행본·번역서·교재" },
    { id: "chapter", name: "책의 한 장", hint: "엮은 책에 실린 글 한 편" },
    { id: "thesis", name: "학위논문", hint: "석사·박사 학위논문" },
    { id: "report", name: "보고서", hint: "연구 보고서·정책 자료·백서" },
    { id: "web", name: "웹 문서·기사", hint: "누리집 글·신문·잡지 기사" },
    { id: "document", name: "기타 문서", hint: "회의 자료·사내 문서·제안서·매뉴얼" },
  ];
  const STYLES = [
    { id: "apa", name: "APA 7판", hint: "심리학·교육학·사회과학" },
    { id: "mla", name: "MLA 9판", hint: "어문학·인문학" },
    { id: "chicago", name: "Chicago 저자-연도", hint: "사회과학·역사" },
    { id: "chicago-note", name: "Chicago 각주식", hint: "역사·예술·인문학 참고문헌" },
    { id: "harvard", name: "Harvard", hint: "경영·영국식 보고서" },
    { id: "ieee", name: "IEEE", hint: "공학·컴퓨터" },
    { id: "vancouver", name: "Vancouver", hint: "의학·보건" },
    { id: "kr", name: "국내 인문·사회", hint: "「논문」 『책·학술지』, 쪽" },
  ];
  /** 종류를 정하지 않았으면 들어 있는 칸으로 짐작한다 */
  function guessType(meta) {
    if (!meta) return "document";
    if (TYPES.some((t) => t.id === meta.type)) return meta.type;
    if (meta.journal) return "article";
    if (meta.bookTitle) return "chapter";
    if (meta.degree) return "thesis";
    if (meta.number) return "report";
    if (meta.url && !meta.publisher) return "web";
    if (meta.publisher) return "book";
    return "document";
  }
  const doiOf = (meta) => (meta.doi ? String(meta.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "") : "");
  const linkOf = (meta) => (doiOf(meta) ? `https://doi.org/${doiOf(meta)}` : clean(meta.url));
  const dash = (p) => String(p || "").replace(/\s*[-–~]\s*/g, "–");
  const endDot = (t) => (t && !/[.?!。」』”"]$/.test(t) ? `${t}.` : t);
  const noDot = (t) => String(t || "").replace(/[.。]+$/, "");
  const join = (...a) => a.filter((x) => x != null && String(x).trim() !== "").join(" ");
  // 영어 제목은 MLA·Chicago·IEEE(책)에서 머리글자를 크게(headline style, agy 검토 1.38.8). 한글 제목·약어·iPhone 같은 낱말은 그대로
  const SMALL = new Set("a an the and but or nor for so yet as at by in of on to up via per vs from with into onto over than off out".split(" "));
  function headline(t) {
    if (!t || hangul(t) || !/[A-Za-z]/.test(t)) return t;
    const w = t.split(/(\s+)/);
    const real = w.map((x, i) => (/\S/.test(x) ? i : -1)).filter((i) => i >= 0);
    const first = real[0], last = real[real.length - 1];
    let start = true;
    return w.map((x, i) => {
      if (!/\S/.test(x)) return x;
      const force = start || i === first || i === last;
      start = /[:?!—]$/.test(x);
      if (/[A-Z]/.test(x.slice(1)) || !/[a-z]/i.test(x) || /^(https?:|www\.|\d)/.test(x)) return x;
      if (!force && SMALL.has(x.toLowerCase().replace(/[^a-z]/g, ""))) return x.toLowerCase();
      return x.split("-").map((part) => part.replace(/^([^A-Za-z]*)([a-z])/, (m, a, b) => a + b.toUpperCase())).join("-");
    }).join("");
  }
  /** 쪽 범위 줄이기: MLA·Chicago 147–54(두 자리 이상), Vancouver 147-54·123-8(바뀐 자리만, 붙임표) */
  function elide(p, min, hy = "–") {
    const m = /^(\d+)\s*[–-]\s*(\d+)$/.exec(String(p || "").trim());
    if (!m) return p ? String(p).replace(/\s*[-–~]\s*/g, hy) : p;
    const [a, b] = [m[1], m[2]];
    if (a.length !== b.length || a.length < 3 || (min === 2 && Number(a) % 100 === 0)) return `${a}${hy}${b}`;
    let k = 0; while (k < a.length && a[k] === b[k]) k++;
    const keep = Math.max(a.length - k, min);
    return `${a}${hy}${b.slice(b.length - keep)}`;
  }
  const noScheme = (u) => String(u || "").replace(/^https?:\/\//i, "");
  /** 이름 하나 → { family, given, korean, org }. 문자열이면 ‘성, 이름’·‘이름 성’·한글 이름·기관명을 가린다 */
  function personOf(a) {
    if (!a) return null;
    if (typeof a === "object") {
      // 기관 저자(UI의 ‘기관이 저자’): 이름을 나누지 않는다
      if (a.org) return { family: clean(a.name || a.family), given: "", korean: hangul(a.name || a.family), whole: true, org: true };
      const family = clean(a.family), given = clean(a.given);
      if (!family && !given) return a.name ? personOf(String(a.name)) : null;
      return { family, given, korean: hangul(family + given) };
    }
    const t = clean(a);
    if (!t) return null;
    if (hangul(t)) return { family: t, given: "", korean: true, whole: true };
    const m = /^([^,]+),\s*(.+)$/.exec(t);
    if (m) return { family: m[1].trim(), given: m[2].trim(), korean: false };
    const w = t.split(/\s+/);
    // ‘TBM Korea’·‘OECD’처럼 대문자 약어가 든 이름이나 기관 낱말이 든 이름은 기관으로 본다
    if (w.some((x) => /^[A-Z0-9&]{2,}$/.test(x)) || /\b(Inc|Ltd|LLC|Corp|Co|Company|University|Institute|Association|Society|Ministry|Department|Agency|Council|Foundation|Center|Centre|Organization|Organisation|Team|Group|Office|Bank|Committee|Press)\b\.?/i.test(t)) return { family: t, given: "", korean: false, whole: true, org: true };
    if (w.length >= 2 && w.length <= 4 && w.every((x) => /^[\p{Lu}][\p{L}.'’-]*$/u.test(x))) return { family: w[w.length - 1], given: w.slice(0, -1).join(" "), korean: false };
    return { family: t, given: "", korean: false, whole: true }; // 기관명 등
  }
  const initials = (given, sep = " ", dot = ".") => given.split(/[\s.-]+/).filter(Boolean).map((g) => `${g[0].toUpperCase()}${dot}`).join(sep);
  const kname = (p) => (p.korean ? `${p.family}${p.given}` : null);
  /** 저자 줄을 스타일마다 */
  function authorsFor(style, list) {
    const ps = (list || []).map(personOf).filter(Boolean);
    if (!ps.length) return "";
    const allKo = ps.every((p) => p.korean);
    if (allKo) {
      const names = ps.map(kname);
      if (style === "kr") return names.length > 3 ? `${names[0]} 외` : names.join("·");
      if (style === "ieee" || style === "vancouver") return (names.length > 6 ? [...names.slice(0, 6), "외"] : names).join(", ");
      if (style === "mla") return names.length > 2 ? `${names[0]} 외` : names.join(" and ");
      // Chicago·Harvard·IEEE는 마지막 사람 앞에 and(agy 검토)
      if (["chicago", "chicago-note", "harvard", "ieee"].includes(style) && names.length > 1) return names.length === 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
      return names.join(", ");
    }
    const inv = (p) => (p.whole ? p.family : p.given ? `${p.family}, ${p.given}` : p.family);
    const nat = (p) => (p.whole || !p.given ? p.family : `${p.given} ${p.family}`);
    switch (style) {
      case "mla":
        if (ps.length === 1) return inv(ps[0]);
        if (ps.length === 2) return `${inv(ps[0])}, and ${nat(ps[1])}`;
        return `${inv(ps[0])}, et al.`;
      case "chicago": case "chicago-note":
        if (ps.length === 1) return inv(ps[0]);
        if (ps.length > 10) return `${[inv(ps[0]), ...ps.slice(1, 7).map(nat)].join(", ")}, et al.`;
        return `${[inv(ps[0]), ...ps.slice(1, -1).map(nat)].join(", ")}, and ${nat(ps[ps.length - 1])}`;
      case "harvard": {
        const h = (p) => (p.whole || !p.given ? p.family : `${p.family}, ${initials(p.given, "", ".")}`);
        if (ps.length === 1) return h(ps[0]);
        if (ps.length > 3) return `${h(ps[0])} et al.`;
        return `${ps.slice(0, -1).map(h).join(", ")} and ${h(ps[ps.length - 1])}`;
      }
      case "ieee": {
        const i = (p) => (p.whole || !p.given ? p.family : `${initials(p.given, " ", ".")} ${p.family}`);
        if (ps.length > 6) return `${i(ps[0])} et al.`;
        if (ps.length === 1) return i(ps[0]);
        if (ps.length === 2) return `${i(ps[0])} and ${i(ps[1])}`;
        return `${ps.slice(0, -1).map(i).join(", ")}, and ${i(ps[ps.length - 1])}`;
      }
      case "vancouver": {
        const v = (p) => (p.whole || !p.given ? p.family : `${p.family} ${initials(p.given, "", "")}`);
        return ps.length > 6 ? `${ps.slice(0, 6).map(v).join(", ")}, et al` : ps.map(v).join(", ");
      }
      case "kr": {
        const names = ps.map((p) => kname(p) || nat(p));
        return names.length > 3 ? `${names[0]} et al.` : names.join("·");
      }
      default: { // apa
        const a = ps.map((p) => kname(p) || (p.whole || !p.given ? p.family : `${p.family}, ${initials(p.given)}`));
        if (a.length === 1) return a[0];
        if (a.length > 20) return `${a.slice(0, 19).join(", ")}, … ${a[a.length - 1]}`;
        return `${a.slice(0, -1).join(", ")}, & ${a[a.length - 1]}`;
      }
    }
  }
  /** 엮은이(책의 한 장) */
  function editorsFor(style, list) {
    const ps = (list || []).map(personOf).filter(Boolean);
    if (!ps.length) return "";
    const nat = (p) => kname(p) || (p.whole || !p.given ? p.family : `${p.given} ${p.family}`);
    const many = ps.length > 1;
    if (style === "kr") return `${ps.map(nat).join("·")} 엮음`;
    if (ps.every((p) => p.korean) && style === "apa") return `${ps.map(nat).join(", ")} (편)`;
    if (style === "apa") {
      const a = ps.map((p) => kname(p) || (p.whole || !p.given ? p.family : `${initials(p.given)} ${p.family}`));
      return `${a.length > 1 ? `${a.slice(0, -1).join(", ")}${a.length > 2 ? "," : ""} & ${a[a.length - 1]}` : a[0]} (${many ? "Eds." : "Ed."})`;
    }
    if (style === "harvard") return `${ps.map((p) => kname(p) || (p.whole || !p.given ? p.family : `${p.family}, ${initials(p.given, "", ".")}`)).join(" and ")} (${many ? "eds" : "ed."})`;
    if (style === "vancouver") return `${ps.map((p) => kname(p) || (p.whole || !p.given ? p.family : `${p.family} ${initials(p.given, "", "")}`)).join(", ")}, ${many ? "editors" : "editor"}`;
    if (style === "ieee") {
      const a = ps.map((p) => kname(p) || (p.whole || !p.given ? p.family : `${initials(p.given, " ", ".")} ${p.family}`));
      return `${a.length > 2 ? `${a.slice(0, -1).join(", ")}, and ${a[a.length - 1]}` : a.join(" and ")}, ${many ? "Eds." : "Ed."}`;
    }
    return ps.map(nat).join(" and ");
  }
  const DEGREE = { phd: { ko: "박사학위논문", apa: "Doctoral dissertation", mla: "PhD dissertation", chi: "PhD diss.", ieee: "Ph.D. dissertation" }, ma: { ko: "석사학위논문", apa: "Master's thesis", mla: "MA thesis", chi: "Master's thesis", ieee: "M.S. thesis" } };
  const degreeOf = (meta) => DEGREE[/석사|master|ma\b|m\.s/i.test(String(meta.degree || "")) ? "ma" : "phd"];
  const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const MON3 = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];
  const MON_IEEE = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "Jun.", "Jul.", "Aug.", "Sep.", "Oct.", "Nov.", "Dec."];
  const MON_NLM = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  function dateParts(d) {
    const m = /^(\d{4})(?:[-./](\d{1,2})(?:[-./](\d{1,2}))?)?/.exec(String(d || "").trim());
    return m ? { y: m[1], m: m[2] ? Number(m[2]) : null, d: m[3] ? Number(m[3]) : null } : null;
  }
  /** 날짜를 스타일마다: apa ‘2025, March 4’, mla ‘4 Mar. 2025’, kr ‘2025. 3. 4.’ */
  function dateFor(style, d) {
    const p = dateParts(d);
    if (!p) return "";
    if (style === "kr") return [p.y, p.m, p.d].filter(Boolean).join(". ") + ".";
    if (style === "mla") return [p.d, p.m ? MON3[p.m - 1] : null, p.y].filter(Boolean).join(" ");
    if (style === "apa") return p.m ? `${p.y}, ${MON[p.m - 1]}${p.d ? ` ${p.d}` : ""}` : p.y;
    if (style === "ieee") return p.m ? `${MON_IEEE[p.m - 1]} ${p.d ? `${p.d}, ` : ""}${p.y}` : p.y;
    if (style === "vancouver") return [p.y, p.m ? MON_NLM[p.m - 1] : null, p.m && p.d ? p.d : null].filter(Boolean).join(" ");
    if (style === "harvard") return [p.d, p.m ? MON[p.m - 1] : null, p.y].filter(Boolean).join(" ");
    return p.m ? `${MON[p.m - 1]} ${p.d ? `${p.d}, ` : ""}${p.y}` : p.y;
  }
  const yearOf = (meta) => (meta.year ? String(meta.year) : dateParts(meta.date)?.y || "");

  /**
   * 서지 한 줄. style: apa·mla·chicago·chicago-note·harvard·ieee·vancouver·kr. 모르는 값은 비워 둔다(지어내지 않는다)
   * meta: { type, title, authors[], year, date, journal, volume, issue, pages, doi, url, accessed, publisher, place,
   *         edition, bookTitle, editors[], institution, degree, number, site, name }
   */
  function formatCitation(meta, style = "apa") {
    // 제목이 ?·!로 끝나면 뒤에 붙는 쉼표·마침표는 뺀다(‘오라!, 2판’ → ‘오라! 2판’, agy 검토)
    return formatRaw(meta, style).replace(/([!?])[,.](?=[\s”’」』)]|$)/g, "$1");
  }
  function formatRaw(meta, style) {
    meta = meta || {};
    if (style === "apa" && !meta.type && !meta.bookTitle && !meta.degree && !meta.number && !meta.url) return apaCitation(meta);
    const type = guessType(meta);
    const ko = hangul(meta.title) || (meta.authors || []).some((a) => hangul(typeof a === "string" ? a : `${a.family || ""}${a.given || ""}${a.name || ""}`));
    const who = authorsFor(style, meta.authors);
    const org = clean(meta.institution || meta.publisher);
    const author = who || (type === "report" || type === "document" || type === "web" ? org : "");
    const year = yearOf(meta);
    const title = noDot(clean(meta.title || tidyName(meta.name) || ""));
    const journal = clean(meta.journal), vol = clean(meta.volume), iss = clean(meta.issue), pages = dash(meta.pages);
    const pub = clean(meta.publisher), place = clean(meta.place), ed = clean(meta.edition);
    const book = noDot(clean(meta.bookTitle)), eds = editorsFor(style, meta.editors);
    const inst = clean(meta.institution || meta.publisher), num = clean(meta.number), site = clean(meta.site || meta.journal);
    const link = linkOf(meta), doi = doiOf(meta);
    const deg = degreeOf(meta);
    const pubSame = (!!pub && author === pub) || (!!inst && author === inst); // 기관이 저자이자 발행처면 발행처는 한 번만
    // 한글 문헌은 ‘2판’, 아니면 ‘2nd’
    const edN = ed ? (/^\d+$/.test(ed) ? (ko ? `${ed}판` : `${ed}${["th", "st", "nd", "rd"][(ed % 100 > 10 && ed % 100 < 14) ? 0 : Math.min(ed % 10, 4) % 4] || "th"}`) : ed) : "";
    const edTxt = (suffix) => (!ed ? "" : /판$/.test(edN) ? edN : `${edN} ${suffix}`);

    if (style === "kr") {
      const q = (t) => (hangul(t) ? `「${t}」` : `“${t}”`), b = (t) => (hangul(t) ? `『${t}』` : t);
      const pg = pages ? (hangul(title) ? `${pages}쪽` : `pp. ${pages}`) : "";
      const vi = vol ? `${vol}${iss ? `(${iss})` : ""}` : iss ? `(${iss})` : "";
      const parts = {
        article: [author, title && q(title), journal && join(b(journal), vi), year, pg],
        book: [author, title && b(title), ed && (hangul(title) ? `${ed}${/판$/.test(ed) ? "" : "판"}` : `${/^\d+$/.test(ed) ? `${ed}${["th", "st", "nd", "rd"][Math.min(ed % 10, 4) % 4] || "th"}` : ed} ed.`), pub, year],
        chapter: [author, title && q(title), eds, book && b(book), pub, year, pg],
        thesis: [author, title && q(title), join(inst, deg.ko), year],
        report: [author, title && b(title), num, !pubSame && inst, year, link],
        web: [author, title && q(title), site && b(site), dateFor("kr", meta.date) || year, link],
        document: [author, title && q(title), !pubSame && inst, num, year, link],
      }[type];
      const line = endDot(parts.filter(Boolean).join(", "));
      return type === "web" && meta.accessed ? `${line.replace(/\.$/, "")} (검색일: ${dateFor("kr", meta.accessed)}).` : line;
    }
    const t = type;
    if (style === "mla") {
      // MLA 9: 제목 머리글자 크게, 쪽 줄이기(147–54), DOI·URL은 쉼표 뒤(URL은 https:// 뺌), 출간 안 된 학위논문·문서 제목은 따옴표(agy 검토)
      const T = headline(title), B = headline(book), P = elide(pages, 2);
      const q = `“${T}.”`;
      const loc = doi ? `https://doi.org/${doi}` : /doi\.org\//i.test(link) ? link : noScheme(link);
      const cont = (...a) => a.filter(Boolean).join(", ");
      const out = {
        article: [endDot(author), title && q, endDot(cont(journal, vol && `vol. ${vol}`, iss && `no. ${iss}`, year, P && `pp. ${P}`, loc))],
        book: [endDot(author), title && endDot(T), endDot(cont(ed && edTxt("ed."), pub, year, loc))],
        chapter: [endDot(author), title && q, endDot(cont(B, eds && `edited by ${eds}`, pub, year, P && `pp. ${P}`, loc))],
        thesis: [endDot(author), title && (loc ? endDot(T) : q), year && endDot(year), endDot(cont(inst, deg.mla, loc))],
        report: [endDot(author), title && endDot(T), endDot(cont(num, !pubSame && inst, year, loc))],
        web: [endDot(author), title && q, endDot(cont(site, dateFor("mla", meta.date) || year, loc)), meta.accessed && `Accessed ${dateFor("mla", meta.accessed)}.`],
        document: [endDot(author), title && q, endDot(cont(num, !pubSame && inst, year, loc))],
      }[t];
      return out.filter(Boolean).join(" ");
    }
    if (style === "chicago" || style === "chicago-note") {
      const ad = style === "chicago";
      // 제목 머리글자 크게·쪽 줄이기(CMOS 8.159·9.61), 문서 제목은 따옴표(agy 검토)
      const T = headline(title), BK = headline(book), PG = elide(pages, 2);
      const q = `“${T}.”`;
      const pp = place && pub ? `${place}: ${pub}` : pub || place;
      const out = {
        article: ad
          ? [endDot(author), year && endDot(year), title && q, endDot(join(journal, vol, iss && `(${iss})`) + (PG ? `: ${PG}` : "")), link && endDot(link)]
          : [endDot(author), title && q, endDot(join(journal, vol, iss && `, no. ${iss}`).replace(" ,", ",") + (year ? ` (${year})` : "") + (PG ? `: ${PG}` : "")), link && endDot(link)],
        book: ad ? [endDot(author), year && endDot(year), title && endDot(T), ed && endDot(edTxt("ed.")), pp && endDot(pp)]
          : [endDot(author), title && endDot(T), ed && endDot(edTxt("ed.")), endDot([pp, year].filter(Boolean).join(", "))],
        chapter: ad ? [endDot(author), year && endDot(year), title && q, endDot(["In " + BK, eds && `edited by ${eds}`, PG].filter(Boolean).join(", ")), pp && endDot(pp)]
          : [endDot(author), title && q, endDot(["In " + BK, eds && `edited by ${eds}`, PG].filter(Boolean).join(", ")), endDot([pp, year].filter(Boolean).join(", "))],
        thesis: ad ? [endDot(author), year && endDot(year), title && q, endDot([deg.chi, inst].filter(Boolean).join(", "))]
          : [endDot(author), title && q, endDot([deg.chi, inst, year].filter(Boolean).join(", "))],
        report: ad ? [endDot(author), year && endDot(year), title && endDot(T), num && endDot(num), !pubSame && pp && endDot(pp), link && endDot(link)]
          : [endDot(author), title && endDot(T), ...(!pubSame && pp ? [num && endDot(num), endDot([pp, year].join(", "))] : [endDot([num, year].filter(Boolean).join(", "))]), link && endDot(link)],
        web: ad ? [endDot(author), year && endDot(year), title && q, site && endDot(site), meta.date && endDot(dateFor("chicago", meta.date)), link && endDot(link)]
          : [endDot(author), title && q, site && endDot(site), endDot(meta.date ? dateFor("chicago", meta.date) : year), link && endDot(link)],
        document: ad ? [endDot(author), year && endDot(year), title && q, endDot([num, !pubSame && inst].filter(Boolean).join(". "))]
          : [endDot(author), title && q, endDot([num, !pubSame && inst, year].filter(Boolean).join(", "))],
      }[t];
      return out.filter(Boolean).join(" ");
    }
    if (style === "harvard") {
      const y = `(${year || "n.d."})`.replace("(n.d.)", "");
      const pp = place && pub ? `${place}: ${pub}` : pub || place;
      const out = {
        article: [join(author, y), `‘${title}’,`, join(journal + ",", vol && `${vol}${iss ? `(${iss})` : ""}${pages ? "," : "."}`, pages && `pp. ${pages}.`), link && `Available at: ${link}.`],
        book: [join(author, y), title && endDot(title), ed && endDot(edTxt("edn.")), pp && endDot(pp)],
        chapter: [join(author, y), `‘${title}’,`, `in ${join(eds, book)}.`, endDot([pp, pages && `pp. ${pages}`].filter(Boolean).join(", "))],
        thesis: [join(author, y), title && endDot(title), endDot(deg.chi.replace("diss.", "thesis")), inst && endDot(inst)],
        report: [join(author, y), title && endDot(title), num && endDot(num), !pubSame && pp && endDot(pp), link && `Available at: ${link}.`],
        // 날짜가 있는 기사·글: ‘제목’, 매체, 4 March.(Cite Them Right, agy 검토)
        web: meta.date && site
          ? [join(author, y), `‘${title}’,`, `${site},`, endDot(dateFor("harvard", meta.date).replace(/\s\d{4}$/, "")), link && `Available at: ${link}`,
            meta.accessed && `(Accessed: ${dateFor("harvard", meta.accessed)}).`]
          : [join(author, y), title && endDot(title), site && endDot(site), link && `Available at: ${link}`, meta.accessed && `(Accessed: ${(() => { const p = dateParts(meta.accessed); return p ? [p.d, p.m ? MON[p.m - 1] : null, p.y].filter(Boolean).join(" ") : ""; })()}).`],
        document: [join(author, y), title && endDot(title), num && endDot(num), !pubSame && inst && endDot(inst)],
      }[t];
      return out.filter(Boolean).join(" ").replace(/,\s*$/, ".");
    }
    if (style === "ieee") {
      const q = `“${title},”`;
      const pp = place && pub ? `${place}: ${pub}` : pub || place;
      const BT = headline(title), BK = headline(book), rep = num.replace(/^(rep(ort)?\.?|no\.?)\s*/i, "");
      const ol = doi ? `doi: ${doi}` : "";
      const out = {
        article: [author && `${author},`, q, endDot([journal, vol && `vol. ${vol}`, iss && `no. ${iss}`, pages && `pp. ${pages}`, year, doi && `doi: ${doi}`].filter(Boolean).join(", "))],
        book: [author && `${author},`, title && endDot(ed ? `${BT}, ${edTxt("ed")}` : BT), endDot([pp, year, ol].filter(Boolean).join(", "))],
        chapter: [author && `${author},`, q, endDot([`in ${BK}`, eds].filter(Boolean).join(", ")), endDot([pp, year, pages && `pp. ${pages}`, ol].filter(Boolean).join(", "))],
        thesis: [author && `${author},`, q, endDot([deg.ieee, inst, place, year].filter(Boolean).join(", "))],
        report: [author && `${author},`, q, endDot([!pubSame && inst, place, rep && `Rep. ${rep}`, year, ol].filter(Boolean).join(", ")), !ol && link && `[Online]. Available: ${link}`],
        web: [author && `${author},`, q, endDot([site, meta.date && dateFor("ieee", meta.date)].filter(Boolean).join(", ")), meta.accessed && `Accessed: ${dateFor("ieee", meta.accessed)}.`, link && `[Online]. Available: ${link}`],
        document: [author && `${author},`, q, endDot([!pubSame && inst, num, year].filter(Boolean).join(", "))],
      }[t];
      return out.filter(Boolean).join(" ");
    }
    if (style === "vancouver") {
      // NLM: ‘Stanford (CA)’, 쪽은 붙임표로 줄여 147-54, 보고서 번호 ‘Report No.:’, 날짜 ‘2025 Mar 4’, 발행처는 저자와 같아도 적는다(agy 검토)
      const pl = place.replace(/^(.+?),\s*([A-Z]{2})$/, "$1 ($2)");
      const pp = pl && pub ? `${pl}: ${pub}` : pub || pl;
      const PV = elide(pages, 1, "-");
      const rep = num.replace(/^(report\s*no\.?:?|rep\.?|no\.?)\s*/i, "");
      const out = {
        article: [author && endDot(author), title && endDot(title), journal && endDot(journal), `${year}${vol ? `;${vol}` : ""}${iss ? `(${iss})` : ""}${PV ? `:${PV}` : ""}.`.replace(/^\.$/, ""), doi && `doi:${doi}`],
        book: [author && endDot(author), title && endDot(title), ed && endDot(edTxt("ed.")), endDot([pp, year].filter(Boolean).join("; "))],
        chapter: [author && endDot(author), title && endDot(title), `In: ${eds ? `${eds}. ` : ""}${endDot(book)}`, endDot([pp, year].filter(Boolean).join("; ")), PV && `p. ${PV}.`],
        thesis: [author && endDot(author), title && `${title} [${deg === DEGREE.ma ? "master's thesis" : "dissertation"}].`, endDot([place && inst ? `${place}: ${inst}` : inst, year].filter(Boolean).join("; "))],
        report: [author && endDot(author), title && endDot(title), endDot([pp || inst, year].filter(Boolean).join("; ")), rep && `Report No.: ${rep}.`, link && `Available from: ${link}`],
        web: [author && endDot(author), title && `${title} [Internet].`, endDot([site, `${meta.date ? dateFor("vancouver", meta.date) : year}${meta.accessed ? ` [cited ${dateFor("vancouver", meta.accessed)}]` : ""}`].filter(Boolean).join("; ")), link && `Available from: ${link}`],
        document: [author && endDot(author), title && endDot(num ? `${title} [${num}]` : title), endDot([inst, year].filter(Boolean).join("; ")), link && `Available from: ${link}`],
      }[t];
      return out.filter(Boolean).join(" ");
    }
    // APA 7판
    const y = year ? `(${t === "web" && meta.date ? dateFor("apa", meta.date) : year}).` : null;
    const pp = pub && !pubSame ? endDot(noDot(pub)) : null;
    const out = {
      article: [author && endDot(noDot(author)), y, title && endDot(title), endDot([journal, vol ? `${vol}${iss ? `(${iss})` : ""}` : iss && `(${iss})`, pages].filter(Boolean).join(", ")), link],
      book: [author && endDot(noDot(author)), y, title && endDot(ed ? `${title} (${edTxt("ed.")})` : title), pp, link],
      chapter: [author && endDot(noDot(author)), y, title && endDot(title), endDot(`${ko ? "" : "In "}${eds ? `${eds}, ` : ""}${book}${pages ? ` (pp. ${pages})` : ""}`), pp, link],
      // 저장소 주소가 있으면 [학위, 학교]. 주소, 없으면 [미간행 학위]. 학교.(APA 10.6, agy 검토)
      thesis: link
        ? [author && endDot(noDot(author)), y, title && `${title} [${ko ? deg.ko : deg.apa}${inst ? `, ${inst}` : ""}].`, link]
        : [author && endDot(noDot(author)), y, title && `${title} [${ko ? `미간행 ${deg.ko}` : `Unpublished ${deg.apa.replace(/^D/, "d").replace(/^M/, "m")}`}].`, inst && endDot(inst)],
      report: [author && endDot(noDot(author)), y, title && endDot(num ? `${title} (${num})` : title), pp, link],
      web: [author && endDot(noDot(author)), y, title && endDot(title), site && site !== author && endDot(site), link],
      document: [author && endDot(noDot(author)), y, title && endDot(num ? `${title} [${num}]` : title), inst && !pubSame && endDot(inst), link],
    }[t];
    return out.filter(Boolean).join(" ");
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
    const citation = clean(opts.citation) || formatCitation(meta || {}, opts.style || "apa");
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
      year: meta && meta.year ? String(meta.year) : "", journal: clean(meta && (meta.journal || meta.bookTitle || meta.site || meta.publisher || meta.institution)),
      type: (TYPES.find((t) => t.id === guessType(meta)) || {}).name || "", doi: meta && meta.doi ? String(meta.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, "") : "",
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
  // 파일 이름에 쓸 수 없는 ‘:’·‘?’는 받을 때 밑줄로 바뀐다. 제목 속 밑줄을 되돌린다(1.40): ‘tag me_! Social’ → ‘tag me?! Social’,
  // ‘Hong Kong Youth_ Exploratory’ → ‘Hong Kong Youth: Exploratory’, ‘실증 분석_「2021…’ → ‘실증 분석: 「2021…’. 낱말 사이의 밑줄(Goldman_Heath)은 빈칸
  const ASKS = /^(?:what|why|how|who|whom|whose|where|when|which|is|are|was|were|do|does|did|can|could|should|will|would|has|have)\b/i;
  function unscore(t) {
    const mark = (before) => {
      const part = before.split(/[.:?!]\s+/).pop().trim();
      return ASKS.test(part) || /(?:[는은인던]가|까|냐|[왔했있없는었았였겠]나)$/.test(part) ? "?" : ":";
    };
    return String(t)
      .replace(/_(?=!)/g, "?")
      .replace(/(\S)_\s+(?=\S)/g, (m, c, i, all) => `${c}${mark(all.slice(0, i + 1))} `)
      .replace(/(\S)_(?=[「『“"([])(?![([]\s*(?:1[5-9]|20)\d\d)/g, (m, c, i, all) => `${c}${mark(all.slice(0, i + 1))} `)
      .replace(/(\S)_$/, (m, c, i, all) => (mark(all.slice(0, i + 1)) === "?" ? `${c}?` : c))
      .replace(/_/g, " ");
  }
  /** 붙여 쓴 영어 제목(CommodityFeminism)을 낱말로. 두 조각이면 모두 일곱 글자 이상, 셋부터는 네 글자 이상일 때만(McDonald·YouTube·WordPress·PowerPoint는 그대로) */
  function splitCamel(t) {
    if (!/^[A-Za-z]{9,}$/.test(t)) return t;
    const parts = t.replace(/([a-z])([A-Z])/g, "$1 $2").split(" "); // 뒤돌아보기 정규식은 옛 macOS(JavaScriptCore)에서 파일 전체를 못 읽게 한다
    return parts.length > 1 && parts.every((x) => x.length >= (parts.length === 2 ? 7 : 4)) ? parts.join(" ") : t;
  }
  // 연도를 괄호로 묶지 않은 이름(회의자료_2024_최종본)은 앞말이 사람 이름인지 성씨로 가린다
  const SURNAME = /^[김이박최정강조윤장임한오서신권황안송류유전홍고문양손배백허남심노하곽성차주우구민진지엄채원천방공현함변염여추도소석선설마길연왕옥육맹탁은편][\uAC00-\uD7A3]{1,3}$/;
  const PUBLISHER = /^(?:\(주\)|㈜)|(?:학회|협회|학술원|연구소|연구원|연구회|연구|대학교?|학교|센터|재단|위원회|포럼|기관|출판부?|학보|논총|논집|저널|리뷰|공사|공단|진흥원|도서관)$/;
  const lettersOf = (t) => String(t || "").normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  /**
   * PDF에 적힌 제목과 파일 이름 제목 가운데 고르기(1.40). 파일 이름을 ‘저자(연도), 제목’으로 정리해 두었으면 그쪽을 믿는다:
   * PDF 안의 제목은 조판 파일 이름이나 다른 글 제목인 때가 많다. 둘이 같은 제목이면 물음표·쌍점이 살아 있는 PDF 쪽을 쓴다
   */
  function pickTitle(pdfTitle, fm) {
    const inside = String(pdfTitle || "").trim(), named = fm && fm.title ? fm.title : "";
    if (!named || !(fm.authors && fm.authors.length) || !fm.year || !fm.sure) return inside || named;
    const a = lettersOf(inside), b = lettersOf(named);
    if (a && (a === b || (Math.min(a.length, b.length) >= 12 && (a.startsWith(b) || b.startsWith(a))))) return inside;
    return named;
  }
  function fileNameMeta(name) {
    // 저자와 연도를 먼저 떼고, 밑줄 되돌리기는 제목에만 한다(‘Lee_(2024)_Media’의 저자가 ‘Lee:’가 되지 않게)
    const s = String(name || "").replace(/\.pdf$/i, "").replace(/\s+/g, " ").trim();
    const m = /^(.{2,160}?)[\s_]*([([]?)\s*((?:1[5-9]|20)\d\d)[a-z]?\s*([)\]]?)[\s_]*[.,:]?[\s_]*(.*)$/.exec(s);
    if (!m) return null;
    const who = m[1].replace(/_/g, " ").replace(/[,(\s]+$/, "").replace(/\s+/g, " ").trim();
    // 연도를 괄호로 묶었거나 ‘Smith1991제목’처럼 붙여 썼으면 일부러 서지 꼴로 적은 이름이다
    const sure = !!(m[2] && m[4]) || /^\p{Lu}\p{Ll}+(?:_\p{Lu}\p{Ll}+)*(?:1[5-9]|20)\d\d[\p{Lu}가-힣]/u.test(s);
    let authors = [];
    if (/,/.test(who)) {
      authors = who.split(/\s*(?:,\s*&\s*|&\s*|;\s*|,\s*(?=[\p{Lu}가-힣][\p{L}'’-]+,))/u).map((x) => x.trim()).filter(Boolean).map((x) => {
        const k = /^([^,]+),\s*(.*)$/.exec(x);
        return hangul(x) ? x : k ? { family: k[1].trim(), given: k[2].replace(/[.\s]+$/, ".").replace(/^\.$/, "").trim() } : { family: x, given: "" };
      });
    } else if (who && !/\d/.test(who)) {
      authors = hangul(who) ? who.split(/\s*[·・]\s*|\s+/).filter(Boolean) : who.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w)).map((w) => ({ family: w, given: "" }));
    }
    if (authors.length > 12 || authors.some((a) => (typeof a === "object" ? !/^\p{L}/u.test(a.family) : !/^[\p{L}\p{N}\s.()'’-]+$/u.test(a)))) authors = [];
    if (!sure && authors.some((a) => typeof a === "string" && !SURNAME.test(a))) authors = [];
    const rest = unscore(m[5]).replace(/\s+/g, " ").trim();
    const segs = rest.split(/\.\s+(?=[\p{Lu}가-힣“"『「])/u);
    // DBpia에서 받은 이름 꼴 ‘제목, 학술지, 12(3), 1-20’ · ‘제목, 발행 기관, 211-244’: 뒤쪽 칸을 제목에서 떼어 낸다(1.40)
    const tail = segs.length === 1 && /^(.+?),\s*([^,]{2,50}),\s*(?:(\d+)\s*권?\s*(?:\(\s*(\d+)\s*\)|\s*(\d+)\s*호)?\s*,\s*)?(\d+)\s*[-–~]\s*(\d+)\s*쪽?[.\s]*$/.exec(rest);
    // 권호가 없으면 가운데 칸이 기관·학술지 이름일 때만 떼고, ‘1990-2020’처럼 연도로 읽히는 끝은 제목의 일부로 둔다
    const years = tail && [tail[6], tail[7]].every((x) => /^(?:1[5-9]|20)\d\d$/.test(x));
    const cut = tail && hangul(tail[2]) && (tail[3] || (!years && PUBLISHER.test(tail[2].trim()))) ? tail : null;
    const title = splitCamel((cut ? cut[1] : segs[0] || "").replace(/[.\s]+$/, "").trim());
    const out = { authors, year: Number(m[3]), title: [...title].length >= 4 ? title : "", sure };
    if (cut) {
      out.pages = `${cut[6]}-${cut[7]}`;
      if (cut[3]) { out.journal = cut[2].trim(); out.volume = cut[3]; out.issue = cut[4] || cut[5] || null; }
      return out; // 권호가 없으면 가운데 칸은 학술지가 아니라 발행 기관이다. 학술지는 서지 찾기가 채운다
    }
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
      ...(p.book ? { type: "book" } : base.type ? {} : p.publication ? { type: "article" } : {}),
    };
  }
  const CROSSREF_TYPE = { "journal-article": "article", "proceedings-article": "article", book: "book", monograph: "book", "edited-book": "book", "reference-book": "book", "book-chapter": "chapter", "book-section": "chapter", "book-part": "chapter", dissertation: "thesis", report: "report", "report-component": "report", standard: "report", "posted-content": "web" };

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
      ...(CROSSREF_TYPE[msg.type] ? { type: CROSSREF_TYPE[msg.type] } : {}),
      ...(/book|monograph|chapter|report|dissertation/.test(msg.type || "") && msg.publisher ? { [msg.type === "dissertation" || /report/.test(msg.type) ? "institution" : "publisher"]: clean(msg.publisher) } : {}),
      ...(msg.type === "book-chapter" && msg["container-title"]?.[0] ? { bookTitle: clean(msg["container-title"][0]), journal: base.journal || null } : {}),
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
      "종류": { select: { options: TYPES.map((t) => ({ name: t.name, color: "default" })) } },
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
    if (first && has("종류", "select") && pp.type) p["종류"] = { select: { name: pp.type } };
    if (first && has("DOI", "url") && pp.doi) p["DOI"] = { url: `https://doi.org/${pp.doi}` };
    if (first && has("상태", "select")) p["상태"] = { select: { name: "읽는 중" } };
    if (first && has("Folane", "url") && pp.link) p["Folane"] = { url: pp.link };
    if (has("읽은 날짜", "date") && note.today) p["읽은 날짜"] = { date: { start: note.today } };
    if (has("인용 수", "number") && note.count != null) p["인용 수"] = { number: note.count };
    return p;
  }

  const api = { build, apaCitation, formatCitation, guessType, TYPES, STYLES, personOf, apaAuthor, fromCrossref, fromPaper, fileNameMeta, pickTitle, joinBreaks, joinLines, fixSpacedParticles, firstPageMeta, tidyName, pageOf, notionColor, folaneLink, notionItemBlocks, notionLibrarySchema, notionRowProps };
  root.FolaneCiteNote = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
