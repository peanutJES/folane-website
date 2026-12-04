// 밑줄 친 말을 위키백과 문서로 이어 준다 (맥판 LookupService.swift와 같은 순서·같은 결과 형식).
// 1) 한국어 위키백과에 같은 제목 (영화·음반 같은 작품 문서면 학술 뜻을 더 찾는다)
// 2) 한국어 검색에서 제목이 같은 학술 문서 (아비투스 → 아비투스 (사회학))
// 3) 영어 후보로 영어 위키백과를 찾고 연결된 한국어 문서로 돌아온다. 윈도우에는 온디바이스 AI·번역이 없어
//    후보는 본문 괄호 속 영어(에코챔버(echo chamber))와 영어 낱말 밑줄뿐이다. 후보는 발음·제목으로 검증한다.
// 4) 그래도 없으면 위키백과 본문에서 이 말을 글자로 단 링크를 따른다([[반향실 효과|에코챔버]] → 반향실 효과).
// 5) 확정하지 못하면 ‘가장 가까운 문서’로 표시하고 다른 후보를 함께 준다.
// 결과 JSON은 맥판 LookupResult(Codable)와 같은 키를 모두 채워야 맥에서도 읽힌다.
import { academicScore } from "./academic.js";
import { phoneticMatches } from "./phonetic.js";
import { joinSpacedLetters } from "./util.js";

const API_UA = "Yeobaek/1.6.3 (Windows PDF reader)";

const SUMMARY = {
  prop: "extracts|description|info|pageprops|pageimages",
  exintro: "1",
  explaintext: "1",
  exsentences: "4",
  exlimit: "max",
  inprop: "url",
  ppprop: "disambiguation",
  piprop: "thumbnail",
  pithumbsize: "160",
  redirects: "1",
};

const PARTICLES = [
  "이라고", "이라는", "에서는", "으로는", "에게서", "이란", "라고", "라는", "에서", "에게", "으로", "로서", "로써",
  "까지", "부터", "처럼", "보다", "이나", "이다", "와는", "과는",
  "은", "는", "이", "가", "을", "를", "에", "의", "와", "과", "로", "도", "만", "란",
];

const isHangul = (ch) => {
  const v = ch.codePointAt(0);
  return v >= 0xac00 && v <= 0xd7a3;
};

export function normalize(raw) {
  const collapsed = (raw || "").split(/\s+/).filter(Boolean).join(" ");
  return joinSpacedLetters(collapsed).replace(/^[\s\p{P}“”‘’"'()\[\]{}<>《》〈〉「」『』·…–—\-*•※]+|[\s\p{P}“”‘’"'()\[\]{}<>《》〈〉「」『』·…–—\-*•※]+$/gu, "").slice(0, 80);
}

export function stripParticles(term) {
  if (!term || !isHangul(term[term.length - 1])) return term;
  for (const p of PARTICLES) {
    if (term.endsWith(p) && term.length > p.length + 1) return term.slice(0, -p.length).trim();
  }
  return term;
}

const unique = (items) => [...new Set(items.filter(Boolean))];
const base = (title) => title.replace(/\s*\(.*\)$/, "");
const compact = (s) => s.replace(/ /g, "");

export function titleEquals(term, title) {
  const a = compact(term), b = compact(base(title));
  return a.length >= 2 && a === b;
}

export function sameTitle(a, b) {
  const norm = (s) => {
    let t = base(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    if (t.endsWith("s") && t.length > 3) t = t.slice(0, -1);
    return t;
  };
  const x = norm(a);
  return x.length > 0 && x === norm(b);
}

export function syllableOverlap(term, title) {
  const a = new Set([...term].filter(isHangul));
  if (!a.size) return 0;
  const b = new Set([...title].filter(isHangul));
  let shared = 0;
  for (const ch of a) if (b.has(ch)) shared++;
  return shared / a.size;
}

/** 본문에 ‘에코챔버(echo chamber)’처럼 괄호 속 영어가 있으면 그것을 쓴다. */
export function englishHint(terms, context) {
  if (!context) return null;
  for (const term of terms) {
    if (!term) continue;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped + "\\s*[(（]\\s*(?:영어?\\s*[:：]\\s*)?([A-Za-z][A-Za-z .'\\-]{2,60}?)\\s*[,)）]");
    const m = re.exec(context);
    if (m) return m[1].trim();
  }
  return null;
}

async function api(lang, params) {
  const url = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  const all = { action: "query", format: "json", formatversion: "2", origin: "*", ...params };
  for (const key of Object.keys(all).sort()) url.searchParams.set(key, all[key]);
  let res = await fetch(url, { headers: { "Api-User-Agent": API_UA } });
  if (res.status === 429) {
    // 요청이 몰리면 위키백과가 잠시 막는다. 알려 준 시간(최대 6초)만큼 기다렸다가 한 번 더 묻는다.
    const wait = Math.min(6, Number(res.headers.get("retry-after")) || 2);
    await new Promise((r) => setTimeout(r, wait * 1000));
    res = await fetch(url, { headers: { "Api-User-Agent": API_UA } });
  }
  if (!res.ok) throw new Error(`위키백과 응답 ${res.status}`);
  return res.json();
}

async function query(lang, params) {
  const json = await api(lang, params);
  return (json?.query?.pages ?? [])
    .map((p) => ({
      title: p.title ?? "",
      index: p.index ?? 0,
      missing: "missing" in p || "invalid" in p,
      disambiguation: !!p.pageprops && "disambiguation" in p.pageprops,
      description: p.description ?? null,
      extract: (p.extract ?? "").trim(),
      url: p.fullurl ?? null,
      thumbnail: p.thumbnail?.source ?? null,
      koreanTitle: p.langlinks?.[0]?.title ?? null,
    }))
    .sort((a, b) => a.index - b.index);
}

const usable = (p) => !p.missing && !p.disambiguation && p.extract.length > 0;

function rank(pages, q) {
  return pages
    .map((p, i) => ({ p, i, k0: sameTitle(q, p.title) ? 1 : 0, k1: academicScore(p.title, p.description) }))
    .sort((a, b) => (b.k0 - a.k0) || (b.k1 - a.k1) || (a.i - b.i))
    .map((x) => x.p);
}

function summaryOf(page, lang) {
  const s = {
    title: page.title,
    extract: page.extract,
    url: page.url ?? `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, "_"))}`,
    lang,
  };
  if (page.description) s.description = page.description;
  if (page.thumbnail) s.thumbnail = page.thumbnail;
  return s;
}

async function exactPage(lang, titles) {
  const pages = await query(lang, { ...SUMMARY, titles: titles.join("|") });
  return rank(pages.filter(usable), titles[0] ?? "")[0] ?? null;
}

async function search(lang, text, limit) {
  const pages = await query(lang, { ...SUMMARY, generator: "search", gsrsearch: text, gsrlimit: String(limit) });
  return rank(pages.filter(usable), text);
}

async function englishRoute(english) {
  const pages = rank(
    (await query("en", { ...SUMMARY, prop: SUMMARY.prop + "|langlinks", lllang: "ko", generator: "search", gsrsearch: english, gsrlimit: "5" })).filter(usable),
    english,
  );
  const top = pages[0];
  if (!top) return null;
  const others = pages.slice(1).filter((p) => academicScore(p.title, p.description) > 0).map((p) => p.koreanTitle).filter(Boolean);
  if (top.koreanTitle) {
    const ko = await exactPage("ko", [top.koreanTitle]).catch(() => null);
    if (ko) return { summary: summaryOf(ko, "ko"), englishTitle: top.title, candidates: others };
  }
  return { summary: summaryOf(top, "en"), englishTitle: top.title, candidates: others };
}

/**
 * 한국어 위키백과 본문에서 이 말을 글자로 단 링크([[반향실 효과|에코챔버]])를 모아, 편집자들이 가장 많이 이어 둔 문서를 고른다.
 * 온디바이스 AI가 없는 윈도우에서 외래어 학술 용어(에코챔버 → 반향실 효과)를 찾는 길이다.
 */
async function anchorRoute(terms) {
  const keys = new Set(terms.map(compact).filter((t) => t.length >= 2));
  if (!keys.size) return null;
  // 위키 원문에서 ‘|에코챔버]]’(띄어쓰기는 아무래도 좋게)를 찾는다. 정규식 검색이 막히면 낱말 검색으로 대신한다.
  const word = [...keys][0];
  const pattern = [...word].map((ch) => ch.replace(/[.*+?^${}()|[\]\\/"<>#@&~]/g, "\\$&")).join(" ?");
  let hits = [];
  try {
    hits = (await api("ko", { list: "search", srsearch: `${word} insource:/\\|${pattern}\\]\\]/`, srlimit: "6", srprop: "" }))?.query?.search ?? [];
  } catch {}
  if (!hits.length) hits = (await api("ko", { list: "search", srsearch: `insource:"${word}"`, srlimit: "6", srprop: "" }))?.query?.search ?? [];
  const titles = hits.map((h) => h.title);
  if (!titles.length) return null;
  const pages = (await api("ko", { prop: "revisions", rvprop: "content", rvslots: "main", titles: titles.join("|") }))?.query?.pages ?? [];
  const votes = new Map();
  const link = /\[\[([^\[\]|#]+)(?:#[^\[\]|]*)?\|([^\[\]]+)\]\]/g;
  for (const page of pages) {
    const text = page.revisions?.[0]?.slots?.main?.content ?? "";
    const seen = new Set();
    for (const m of text.matchAll(link)) {
      const target = m[1].trim(), label = compact(m[2].replace(/'''?/g, "").trim());
      if (!keys.has(label) || seen.has(target)) continue;
      seen.add(target);
      votes.set(target, (votes.get(target) ?? 0) + 1);
    }
  }
  const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
  for (const target of ranked.slice(0, 2)) {
    const page = await exactPage("ko", [target]).catch(() => null);
    if (page && academicScore(page.title, page.description) >= 0) {
      return { page, others: ranked.filter((t) => t !== target && t !== page.title) };
    }
  }
  return null;
}

function result(term, extra = {}) {
  return { term, candidates: [], approximate: false, canImproveWithTranslation: false, failed: false, ...extra };
}

/** @param context 밑줄 친 말이 들어 있는 문장(괄호 속 영어를 찾는 데 쓴다) */
export async function resolve(raw, context) {
  const term = normalize(raw);
  if (!term) return result(term, { failed: true });
  const stripped = stripParticles(term);
  const variants = unique([term, compact(term), stripped, compact(stripped)]);

  let mediaExact = null;
  try {
    const page = await exactPage("ko", variants);
    if (page) {
      if (academicScore(page.title, page.description) >= 0) return result(term, { summary: summaryOf(page, "ko") });
      mediaExact = page;
    }
  } catch {
    return result(term, { failed: true });
  }

  const hasHangul = [...term].some(isHangul);
  const hasLatin = /[A-Za-z]/.test(term);
  if (!hasHangul && hasLatin) {
    const hit = await englishRoute(term).catch(() => null);
    if (hit) return result(term, { summary: hit.summary, englishTitle: hit.englishTitle, candidates: hit.candidates });
  }

  const pages = await search("ko", stripped, 8).catch(() => []);
  const first = pages[0];
  if (first && titleEquals(stripped, first.title) && academicScore(first.title, first.description) >= 0) {
    return result(term, { summary: summaryOf(first, "ko"), candidates: pages.slice(1).map((p) => p.title) });
  }

  let best = null;
  if (hasHangul) {
    const hint = englishHint([term, stripped], context);
    const candidates = hint ? [[hint, "document"]] : [];
    for (const [english, source] of candidates) {
      const hit = await englishRoute(english).catch(() => null);
      if (!hit) continue;
      let score = source === "document" ? 3 : 1;
      let verified = source === "document";
      if (hit.summary.lang === "ko") {
        const t0 = compact(stripped), t1 = compact(base(hit.summary.title));
        if (t0 === t1) { score += 3; verified = true; }
        else if (t1.length > t0.length && t1.includes(t0) && t1.length - t0.length <= 3) score += 1;
        else if (t0.length > t1.length && t0.includes(t1)) score -= 1;
      }
      if (phoneticMatches(stripped, base(hit.englishTitle))) { score += 2; verified = true; }
      const exactName = sameTitle(english, hit.englishTitle);
      if (exactName) {
        score += 1;
        if (hit.summary.lang === "ko" && syllableOverlap(stripped, hit.summary.title) >= 0.5) verified = true;
      } else if (!hit.englishTitle.toLowerCase().includes(english.toLowerCase())) score -= 1;
      if (hit.summary.lang !== "ko") score -= 1;
      if (academicScore(hit.summary.title, hit.summary.description) > 0) score += 1;
      if (!verified) score = Math.min(score, 1);
      if (!best || score > best.score) best = { ...hit, english, score, exactName };
    }
    if (best && best.score >= 2) {
      return result(term, { summary: best.summary, via: best.english, englishTitle: best.englishTitle, candidates: best.candidates });
    }
  }

  const anchored = await anchorRoute(unique([stripped, term])).catch(() => null);
  if (anchored) {
    return result(term, {
      summary: summaryOf(anchored.page, "ko"),
      candidates: unique([...anchored.others, mediaExact?.title, ...pages.map((p) => p.title)]).filter((t) => t !== anchored.page.title),
    });
  }

  if (mediaExact) {
    return result(term, {
      summary: summaryOf(mediaExact, "ko"),
      candidates: unique([best?.summary.title, ...pages.map((p) => p.title)]).filter((t) => t !== mediaExact.title),
    });
  }
  const overlapping = pages
    .map((p) => ({ p, o: syllableOverlap(stripped, p.title) }))
    .filter((x) => x.o > 0)
    .sort((a, b) => b.o - a.o)[0]?.p;
  if (best && (best.exactName || !overlapping)) {
    return result(term, {
      summary: best.summary, via: best.english, englishTitle: best.englishTitle, approximate: true,
      candidates: unique([...best.candidates, ...pages.map((p) => p.title)]).filter((t) => t !== best.summary.title),
    });
  }
  if (overlapping) {
    return result(term, {
      summary: summaryOf(overlapping, "ko"), approximate: true,
      candidates: unique([best?.summary.title, ...pages.map((p) => p.title)]).filter((t) => t !== overlapping.title),
    });
  }
  if (first) {
    return result(term, { summary: summaryOf(first, "ko"), approximate: true, candidates: pages.slice(1).map((p) => p.title) });
  }
  return result(term, { failed: true });
}

/** 후보 문서를 고르면 그 제목으로 바로 가져온다. */
export async function resolveTitle(title, term) {
  const page = await exactPage("ko", [title]).catch(() => null);
  return page ? result(term, { summary: summaryOf(page, "ko") }) : result(term, { failed: true });
}

export function links(r) {
  const q = (u, k, v) => { const url = new URL(u); url.searchParams.set(k, v); return url.toString(); };
  const wiki = r.summary?.url ?? q("https://ko.wikipedia.org/w/index.php", "search", r.term);
  const namuQuery = r.summary && r.summary.lang === "ko" && !r.approximate ? base(r.summary.title) : r.term;
  return {
    wikipedia: wiki,
    namu: q("https://namu.wiki/Go", "q", namuQuery),
    google: q("https://www.google.com/search", "q", r.term),
  };
}

export function isLookupTerm(s) {
  const t = (s || "").trim();
  return !!t && t.length <= 40 && t.split(/\s+/).length <= 6;
}
