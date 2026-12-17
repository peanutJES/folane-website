// AI가 읽을 범위(1.38.18, 사용자 “전체 페이지 중에 어디가 궁금한지 찾아서 … 사용자가 커스텀해서 볼 수 있게”).
// 문서가 길어 한 번에 다 보낼 수 없을 때 질문과 맞는 쪽을 문서 전체에서 골라 낸다(낱말 겹침, BM25).
// 모델이 한 번에 읽을 수 있는 글자 수도 여기서 어림한다.
// 윈도우·휴대폰·웹은 ES 모듈로 불러 쓰고, 맥은 JavaScriptCore에서 같은 파일을 읽어 globalThis.FolaneScope로 쓴다.
(function (root) {
  "use strict";

  const HANGUL = /[가-힣]/g;
  const CJK = /[぀-ヿ㐀-鿿가-힣]/g;

  /** 글 한 글자가 토큰 몇 개쯤인지 넉넉하게 어림한다. 한글·한자·가나는 1.6, 그 밖은 0.45 */
  function tokensPerChar(sample) {
    const s = String(sample || "").replace(/\s+/g, "");
    if (!s.length) return 1.6;
    const share = (s.match(CJK) || []).length / s.length;
    return 0.45 + 1.15 * share;
  }

  /**
   * 모델이 한 번에 읽을 수 있는 본문 글자 수. ctx는 모델의 입력 한도(토큰), 모르면 null.
   * 답·지시문·질문 몫을 남기고 나머지를 글자 수로 바꾼다. 한도를 모르는 모델은 fallback을 쓴다.
   */
  function budgetChars(ctx, sample, { fallback = 120000, cap = 1500000, min = 30000 } = {}) {
    if (!ctx || !Number.isFinite(ctx)) return fallback;
    const usable = ctx * 0.85 - 16000;
    return Math.max(min, Math.min(cap, Math.floor(usable / tokensPerChar(sample))));
  }

  const STOP_EN = new Set(("the a an of and or to in is are was were be been what which who whom how why when where this that these those for on with as by it its from at do does did about "
    + "please explain summarize summary describe tell give show me my i you we they he she can could would should will may might document paper page pages part section text article book author authors").split(" "));
  // 질문에 흔히 붙는 말: 문서의 내용과 상관없이 어디에나 맞아 쪽을 가르지 못한다
  const STOP_KO = new Set(("이것 그것 저것 여기 거기 이거 그거 무엇 뭐야 뭔지 어떤 어떻게 어디 언제 누가 얼마나 대해 대한 관해 관한 설명 요약 정리 알려 말해 해줘 해주세요 주세요 줘 부분 문서 논문 "
    + "글쓴이 저자 내용 쪽에서 페이지 다섯 여섯 일곱 하나 한줄 줄로 문장 문단 문장으로 간단 간단히 자세 자세히 짧게 길게 쉽게 한국어 영어 우리말 장에서 절에서 주장 근거 압축 압축해 짜임 짜임대 짜임대로 맥락 전제 이유 의미 뜻이 뜻을 무슨 있는 없는 하는 되는 한다 된다 있다 없다 같은 위해 통해 그리고 그러나 하지만 또는 그래서 때문 경우 정도 이런 그런 저런").split(" "));
  // 묻는 말·시키는 말(무엇인가요, 말하는, 알려줘, 설명해, 정리해줘 …)
  const ASK_KO = /^(무엇|뭐|뭔|어떤|어떻|어디|언제|누구|왜)|^(말하|말한|이야기하|얘기하|다루|나오|나온|알려|설명|요약|정리|번역|찾아|보여|가르쳐|비교해|분석해|정했|정한)|(인가요|인지|일까|나요|습니까|해줘|해주세요|주세요|하세요|할까)$/;
  const JOSA = /(으로부터|에서부터|이라는|이라고|에서는|에서도|으로는|으로써|으로서|에게서|이었다|입니다|이다|에서|으로|에게|부터|까지|처럼|보다|이나|이란|라는|라고|하는|하다|했다|하며|하고|한다|되는|된다|된|은|는|이|가|을|를|의|에|도|로|와|과|만|란|들)$/;

  /** 한글 낱말에서 조사·어미를 대강 떼어 낸다(두 글자는 남긴다) */
  function stemKo(w) {
    let s = w;
    for (let k = 0; k < 2; k++) {
      const m = JOSA.exec(s);
      if (!m || s.length - m[0].length < 2) break;
      s = s.slice(0, -m[0].length);
    }
    return s;
  }

  /**
   * 질문에서 찾을 낱말을 뽑는다. [{ t, w, latin }]: t 찾을 글(소문자), w 무게, latin 로마자 낱말인지(낱말 경계를 본다).
   * 한글은 조사를 뗀 낱말 통째(무게 1)와 두 글자씩 자른 조각(합쳐 무게 1)을 함께 쓴다. 띄어쓰기·활용이 달라도 맞게 하려는 것이다.
   */
  function terms(text, weight = 1) {
    const out = new Map();
    const add = (t, w, latin) => { if (!t) return; const k = (latin ? "L:" : "K:") + t; const cur = out.get(k); if (cur) cur.w = Math.max(cur.w, w); else out.set(k, { t, w, latin }); };
    const s = String(text || "");
    for (const m of s.matchAll(/[A-Za-z][A-Za-z0-9'’-]*[A-Za-z0-9]|[A-Za-z]/g)) {
      let w = m[0].toLowerCase().replace(/[’']s$/, "");
      if (w.length < 2 || STOP_EN.has(w)) continue;
      // 복수형·활용은 앞부분으로 맞춘다(limitation ↔ limitations, argue ↔ argued)
      if (w.length > 5) w = w.replace(/(ies|ing|ed|es|s)$/, "");
      add(w, weight, true);
    }
    for (const m of s.matchAll(/\d{2,}(?:[.,]\d+)?/g)) add(m[0], weight * 0.6, true);
    for (const m of s.matchAll(/[가-힣]{2,}/g)) {
      if (STOP_KO.has(m[0]) || ASK_KO.test(m[0])) continue;
      const w = stemKo(m[0]);
      if (w.length < 2 || STOP_KO.has(w) || ASK_KO.test(w)) continue;
      add(w, weight, false);
      if (w.length > 2) { const n = w.length - 1; for (let i = 0; i < n; i++) add(w.slice(i, i + 2), weight / n, false); }
    }
    for (const m of s.matchAll(/[぀-ヿ㐀-鿿]{2,}/g)) {
      const w = m[0];
      add(w, weight, false);
      if (w.length > 2) { const n = w.length - 1; for (let i = 0; i < n; i++) add(w.slice(i, i + 2), weight / n, false); }
    }
    return [...out.values()];
  }

  const isLetter = (c) => !!c && /[A-Za-z0-9]/.test(c);
  /** 쪽 글에서 낱말이 몇 번 나오는지. 로마자는 낱말 앞 경계만 본다(뒤는 활용이 붙을 수 있다) */
  function count(hay, term) {
    let n = 0, at = 0;
    for (;;) {
      const i = hay.indexOf(term.t, at);
      if (i < 0) break;
      if (!term.latin || !isLetter(hay[i - 1])) n++;
      at = i + term.t.length;
    }
    return n;
  }

  /**
   * 쪽마다 질문과 얼마나 맞는지 점수를 낸다(BM25). pages: 쪽 글 배열(빈 쪽은 ""), query: terms()가 준 낱말.
   * 돌려주는 값: [{ page, score, hits }] (쪽 차례 그대로)
   */
  function rank(pages, query) {
    const N = pages.length;
    const low = pages.map((p) => String(p || "").toLowerCase());
    const lens = low.map((p) => p.length);
    const avg = Math.max(1, lens.reduce((a, b) => a + b, 0) / Math.max(1, lens.filter((l) => l > 0).length));
    const tf = query.map((q) => low.map((p) => (p ? count(p, q) : 0)));
    const df = tf.map((row) => row.filter((n) => n > 0).length);
    const k = 1.2, b = 0.6;
    return low.map((_, i) => {
      let score = 0, hits = 0;
      query.forEach((q, j) => {
        const f = tf[j][i];
        if (!f) return;
        hits++;
        const idf = Math.log(1 + (N - df[j] + 0.5) / (df[j] + 0.5));
        score += q.w * idf * (f * (k + 1)) / (f + k * (1 - b + b * lens[i] / avg));
      });
      return { page: i, score, hits };
    });
  }

  /**
   * 보낼 쪽을 고른다. lens: 쪽마다 보낼 글자 수(머리표 포함), ranked: rank()의 값, focus: 지금 보는 쪽, budget: 보낼 수 있는 글자 수.
   * 지금 보는 쪽과 그 앞뒤를 먼저 넣고, 점수 높은 쪽부터 넣은 다음, 남는 자리에 그 쪽들의 다음·앞 쪽을 넣는다(문단이 쪽을 넘어가므로).
   * 맞는 쪽이 둘이 안 되면 match가 false다: 부르는 쪽이 쪽마다 앞부분만 보내는 길(sampleQuota)로 간다.
   */
  function choose({ lens, ranked, focus, budget }) {
    const N = lens.length;
    const picked = new Set();
    let used = 0;
    const take = (i) => {
      if (i < 0 || i >= N || picked.has(i) || !lens[i]) return false;
      if (used + lens[i] > budget) return false;
      picked.add(i); used += lens[i];
      return true;
    };
    const scored = ranked.filter((r) => r.score > 0 && lens[r.page]).sort((a, b) => b.score - a.score || a.page - b.page);
    const match = scored.length >= 2;
    take(focus);
    if (!match) return { pages: [...picked].sort((a, b) => a - b), used, match: false, matched: scored.length };
    take(focus + 1); take(focus - 1);
    const top = scored[0].score;
    // 점수가 가장 높은 쪽의 8%에 못 미치는 쪽은 스치기만 한 쪽이라 넣지 않는다
    const strong = scored.filter((r) => r.score >= top * 0.08);
    for (const r of strong) take(r.page);
    for (const r of strong.slice(0, 24)) { take(r.page + 1); }
    for (const r of strong.slice(0, 12)) { take(r.page - 1); }
    return { pages: [...picked].sort((a, b) => a - b), used, match: true, matched: strong.length };
  }

  /** 쪽마다 앞부분만 보낼 때 한 쪽에 줄 글자 수(문서 전체를 훑는 길). 160자보다 적게는 주지 않는다 */
  function sampleQuota(pagesWithText, budget, overhead = 14) {
    if (!pagesWithText) return 0;
    return Math.max(160, Math.floor(budget / pagesWithText) - overhead);
  }

  /** 글을 quota 글자 안에서 문장·줄 끝에 맞춰 자른다 */
  function head(text, quota) {
    const s = String(text || "");
    if (s.length <= quota) return s;
    const cut = s.slice(0, quota);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("다. "), cut.lastIndexOf("다.\n"), cut.lastIndexOf("\n"));
    return (end > quota * 0.5 ? cut.slice(0, end + 1) : cut).trimEnd() + " …";
  }

  /** 질문과 문서의 말이 다른지(한국어 질문 + 영어 문서처럼). 다르면 낱말이 겹치지 않아 AI에게 찾을 낱말을 먼저 묻는다 */
  function crossLingual(question, docSample) {
    const share = (t) => { const s = String(t || "").replace(/[\s\d\p{P}]/gu, ""); return s.length ? (s.match(HANGUL) || []).length / s.length : 0; };
    const q = share(question), d = share(docSample);
    return (q > 0.5 && d < 0.15) || (q < 0.15 && d > 0.5);
  }

  const OVERVIEW = /요약|정리|개요|핵심|요점|줄거리|목차|구성|짜임|흐름|전체|소개|한눈|summar|overview|outline|main (point|idea|argument)s?|key (point|idea|takeaway)s?|tl;?dr|gist/i;
  /** 문서 전체를 훑어 달라는 질문인지(요약·개요·핵심). 그렇고 따로 찾을 낱말이 거의 없으면 쪽마다 앞부분을 보내는 편이 낫다 */
  function overview(question) {
    if (!OVERVIEW.test(String(question || ""))) return false;
    const strong = terms(question).filter((t) => t.w >= 0.6 && !OVERVIEW.test(t.t) && !/^\d+$/.test(t.t));
    return strong.length <= 1;
  }

  /** 쪽 번호 묶음을 ‘3~5, 9, 12~14’ 꼴로. label(i)는 쪽에 인쇄된 번호 */
  function spans(pages, label = (i) => String(i + 1)) {
    const out = [];
    for (let i = 0; i < pages.length; i++) {
      let j = i;
      while (j + 1 < pages.length && pages[j + 1] === pages[j] + 1) j++;
      out.push(j > i ? `${label(pages[i])}~${label(pages[j])}` : label(pages[i]));
      i = j;
    }
    return out.join(", ");
  }

  const api = { tokensPerChar, budgetChars, terms, rank, choose, sampleQuota, head, crossLingual, overview, spans, stemKo };
  root.FolaneScope = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
