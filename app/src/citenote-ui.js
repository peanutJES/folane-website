// 인용 노트 창(1.36.3, 사용자 지인 요청: “하이라이트해 둔 걸 노션에 복붙 정리하는데, 편집 가능한 문서로 자동으로 만들 수 없나”).
// 이 PDF의 형광펜·밑줄 글을 ‘서지 한 줄 + (쪽) 인용문’으로 모아 보여 주고, 복사(노션·워드·한글에 붙여 넣기)·파일 저장·노션으로 보내기를 한다.
// 글은 lib/citenote.js가 만들고(맥도 같은 파일), 노션 토큰·요청은 메인 프로세스(notion.js)에만 있다.
import { el, iconEl } from "./lib/util.js";
import { popMenu } from "./rail.js";
import "./lib/citenote.js";
import { metaOf, docIdOf } from "./obsidian-ui.js";

const CN = () => globalThis.FolaneCiteNote;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { return null; } return null; };

/** 클립보드에 HTML과 글을 함께(노션은 제목·문단을 살리고, 메모장 같은 곳은 글만) */
async function copyNote(built) {
  const y = window.yeobaek;
  if (y?.cite?.copy) return y.cite.copy({ text: built.markdown, html: built.html });
  if (window.ClipboardItem && navigator.clipboard?.write) {
    await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([built.html], { type: "text/html" }), "text/plain": new Blob([built.markdown], { type: "text/plain" }) })]);
    return true;
  }
  await navigator.clipboard.writeText(built.markdown);
  return true;
}

// ---------- 서지 찾기(1.38.2, 사용자 “n.d 표시 안 뜨게”, “api로 찾는 건데 왜 못 찾아”, “안 되면 AI 토큰을 써서라도”) ----------
const bibKey = (id) => `folane.bib.${id}`;
const asName = (a) => (typeof a === "string" ? a : [a.given, a.family].filter(Boolean).join(" ") || a.name || "");
/**
 * 문서 서지를 채운다: 이 기기에 찾아 둔 것이 있으면 그것, 없으면 DOI → 파일 이름 → 제목으로 Crossref·OpenAlex 등에서 찾고,
 * 거기에도 없으면(ai가 켜져 있고 AI를 연결했으면) AI에게 묻는다. 못 찾으면 meta 그대로(파일 이름에서 읽은 저자·연도는 들어 있다)
 */
export async function resolveBib(meta, { ai = true, fresh = false } = {}) {
  const y = window.yeobaek;
  const id = meta.docId || meta.path || meta.name;
  if (!fresh && id) {
    try {
      const c = JSON.parse(store(bibKey(id)) || "null");
      if (c?.found) return { ...meta, ...c.found };
      // 못 찾은 문서는 하루 동안 다시 묻지 않는다(AI 요금이 거듭 들지 않게)
      if (c?.miss && Date.now() - c.miss < 864e5) return meta;
    } catch { /* 깨진 기록은 무시 */ }
  }
  if (!y?.cite?.resolve) return meta;
  const r = await y.cite.resolve({ doi: meta.doi, fileName: meta.name, title: meta.title, authors: (meta.authors || []).map(asName).filter(Boolean), year: meta.year, ai }).catch(() => null);
  const paper = r?.ok ? r.value : null;
  if (!paper) { if (id && r?.ok) store(bibKey(id), JSON.stringify({ miss: Date.now() })); return meta; }
  const out = CN().fromPaper(paper, meta);
  const keep = ["type", "title", "authors", "year", "journal", "publisher", "volume", "issue", "pages", "doi", "source", "bookTitle", "institution"];
  if (id) store(bibKey(id), JSON.stringify({ found: Object.fromEntries(keep.map((k) => [k, out[k] ?? null])) }));
  return out;
}

/** 도구 → 노션(1.37.3): 연결이나 보낼 곳이 아직이면 노션 설정 창을 열고, 다 되어 있으면 인용 노트를 연다(보내기는 내보내기 메뉴에서) */
export async function openNotion(reader) {
  const y = window.yeobaek;
  const st = await y?.notion?.state?.().catch(() => null);
  if (st && y.notion.openSettings && (!st.connected || !st.parent)) { y.notion.openSettings(st.connected ? "dest" : "connect"); return; }
  return openCiteNote(reader);
}

// ---------- 서지 칸(1.38.8): 자료 종류마다 필요한 칸만. w = 넓은 화면 6칸 격자에서 차지하는 칸 수 ----------
const FIELD = {
  authors: { label: "저자", w: 4, ph: "예: 홍길동, 김영희 · Jane Doe", note: "여러 명은 쉼표로 나눕니다" },
  year: { label: "연도", w: 2, ph: "예: 2024", mode: "numeric" },
  date: { label: "게시일", w: 2, ph: "예: 2024-03-15" },
  title: { label: "제목", w: 6 },
  journal: { label: "학술지", w: 6, ph: "예: 한국언론학보" },
  volume: { label: "권", w: 2, mode: "numeric" }, issue: { label: "호", w: 2 }, pages: { label: "쪽", w: 2, ph: "예: 12-34" },
  doi: { label: "DOI", w: 6, ph: "예: 10.1000/xyz123" },
  publisher: { label: "출판사", w: 3 }, place: { label: "출판 도시", w: 3, ph: "예: 서울" }, edition: { label: "판", w: 2, ph: "예: 2" },
  bookTitle: { label: "책 제목", w: 6 }, editors: { label: "엮은이", w: 4, ph: "쉼표로 나눕니다" },
  institution: { label: "기관", w: 4 }, degree: { label: "학위", w: 2, select: [["phd", "박사"], ["ma", "석사"]] },
  number: { label: "번호", w: 2 }, site: { label: "사이트·매체", w: 3, ph: "예: 연합뉴스" },
  accessed: { label: "검색일", w: 3, ph: "예: 2026-12-06" }, url: { label: "URL", w: 6, ph: "https://" },
};
const LAYOUT = {
  article: ["authors", "year", "title", "journal", "volume", "issue", "pages", "doi"],
  book: ["authors", "year", "title", "publisher", "place", "edition", ["doi", 4]],
  chapter: ["authors", "year", "title", "bookTitle", "editors", "pages", "publisher", ["doi", 3]],
  thesis: ["authors", "year", "title", ["institution", 4, "학교"], "degree", "url"],
  report: ["authors", "year", "title", ["institution", 4, "발행 기관"], ["number", 2, "보고서 번호"], "url"],
  web: ["authors", "date", "title", "site", "accessed", "url"],
  document: ["authors", "year", "title", ["institution", 4, "기관·부서"], ["number", 2, "문서 번호"], "url"],
};
const listText = (v) => (Array.isArray(v) ? v.map(asName).filter(Boolean).join(", ") : String(v ?? ""));

/** 인용 노트 창 안의 작은 메뉴(종류·스타일·내보내기). up이면 단추 위로 연다 */
function chipMenu(btn, items, { up = false } = {}) {
  popMenu({ stopPropagation() {}, currentTarget: btn }, items);
  const m = document.querySelector(".menu-pop");
  if (!m) return;
  m.classList.add("cn-menu");
  const r = btn.getBoundingClientRect();
  if (up) { m.style.top = `${Math.max(8, r.top - m.offsetHeight - 6)}px`; m.style.transformOrigin = "bottom left"; }
  btn.setAttribute("aria-expanded", "true");
  const mo = new MutationObserver(() => { if (!m.isConnected) { btn.setAttribute("aria-expanded", "false"); mo.disconnect(); } });
  mo.observe(document.body, { childList: true });
  (m.querySelector('[aria-checked="true"]') || m.querySelector("button"))?.focus();
}

const MARK_COLORS = { yellow: "#ffcc00", green: "#34c759", blue: "#0a84ff", red: "#ff3b30", purple: "#af52de", pink: "#ff2d55", orange: "#ff9500", gray: "#8e8e93", brown: "#a2845e" };

/**
 * 인용 노트 창(1.38.7 다시 짬, 사용자 “순서가 이상해… 디자인 좀 제발 신경 써”, 코덱스·agy·그록 두 차례 검토, 맥 CiteNoteSheet와 같은 구조):
 * 서지 칸과 미리 보기를 한 장의 카드로 합쳐 보이는 그대로 복사되게 하고, 아래 줄은 [내보내기 ▾] …… [닫기] [복사]만.
 * 노션 칸은 없앴다(보낼 곳은 메뉴 항목 이름에, AI 설명을 함께 보낼지는 노션 설정 ‘보내는 방식’에). 연결 설정은 ⋯ 메뉴에, 옵시디언 문헌 노트는 도구 탭 단추에
 */
export async function openCiteNote(reader) {
  if (document.querySelector(".cn-overlay")) return;
  const y = window.yeobaek;
  const meta = await metaOf(reader);
  const docId = await docIdOf(reader).catch(() => meta.docId);
  const labels = await reader.pageLabels().catch(() => []);
  const key = `folane.citeLine.${docId}`;
  // 인용 스타일은 모든 문서에 같이, 칸에서 고친 서지는 문서마다(1.38.8)
  const metaKey = `folane.bibMeta.${docId}`;
  let style = CN().STYLES.some((x) => x.id === store("folane.citeStyle")) ? store("folane.citeStyle") : "apa";
  let over = (() => { try { const o = JSON.parse(store(metaKey) || "null"); return o && typeof o === "object" ? o : {}; } catch { return {}; } })();
  let found = meta;
  const cur = () => ({ ...found, ...over });
  const typeNow = () => CN().guessType(cur());
  const cite = () => CN().formatCitation(cur(), style);
  let memos = store("folane.citeMemos") !== "0";
  let edited = false;
  const sendAI = () => store("folane.notionAI") !== "0";

  const line = el("textarea.cn-cite", { rows: 1, spellcheck: false, "aria-label": "참고문헌", title: "눌러서 고칠 수 있습니다. 고친 서지는 이 문서에 기억합니다" });
  line.value = store(key) || cite();
  const canFind = !!(y?.cite?.resolve || (meta.doi && y?.cite?.lookup));
  const findBtn = el("button.cn-find", { type: "button", hidden: !canFind, title: "Crossref·OpenAlex·국립중앙도서관에서 서지를 다시 찾습니다. 못 찾으면 연결한 AI에게 묻습니다" },
    el("span.cn-find-ic", { "aria-hidden": "true", text: "↻" }), el("span.cn-find-t", { text: "다시 찾기" }));
  const bibNote = el("p.cn-bibnote");
  const setBib = (text, warn = false) => { bibNote.replaceChildren(...(warn ? [el("span.cn-warn", { "aria-hidden": "true", text: "⚠" })] : []), text); bibNote.hidden = !text; };
  const memoBox = el("input", { type: "checkbox", checked: memos });
  const list = el("div.cn-list", { tabindex: "0", "aria-label": "인용문 미리 보기" });
  const count = el("span.cn-count");
  const banner = el("div.cn-banner", { role: "status", hidden: true });
  const built = () => CN().build({ ...cur(), docId, path: meta.path }, reader.marks, { labels, memos, citation: line.value, style, ai: sendAI() });

  // 종류·스타일 단추
  const chip = (cap, title) => el("button.cn-chip", { type: "button", "aria-haspopup": "menu", "aria-expanded": "false", title },
    el("small", { text: cap }), el("span.cn-chip-v"), iconEl("chevronDown", "cn-chev"));
  const typeChip = chip("종류", "자료 종류: 책·보고서·사내 문서도 고를 수 있습니다");
  const styleChip = chip("스타일", "인용 스타일: APA·MLA·Chicago·국내 인문·사회 등");
  const syncChips = () => {
    typeChip.querySelector(".cn-chip-v").textContent = CN().TYPES.find((t) => t.id === typeNow())?.name || "기타 문서";
    styleChip.querySelector(".cn-chip-v").textContent = CN().STYLES.find((t) => t.id === style)?.name || "APA 7판";
  };
  /** 서지 줄을 칸·스타일에서 다시 만든다. swap이면 바뀐 것이 보이게 살짝 움직인다 */
  function regen({ swap = false, why = "" } = {}) {
    if (store(key)) { store(key, null); edited = false; }
    line.value = cite();
    fit(); syncChips(); draw();
    if (swap) { line.classList.remove("swap"); void line.offsetWidth; line.classList.add("swap"); }
    if (why) setBib(why);
  }
  typeChip.addEventListener("click", () => chipMenu(typeChip, CN().TYPES.map((t) => ({ label: t.name, hint: t.hint, checked: t.id === typeNow(),
    run: () => { over.type = t.id; saveOver(); regen({ swap: true, why: `‘${t.name}’ 형식으로 바꿨습니다. 빈 칸은 아래에서 채우십시오.` }); openEdit(true); } }))));
  styleChip.addEventListener("click", () => chipMenu(styleChip, CN().STYLES.map((t) => ({ label: t.name, hint: t.hint, checked: t.id === style,
    run: () => { style = t.id; store("folane.citeStyle", style); regen({ swap: true, why: `‘${t.name}’ 스타일로 바꿨습니다. 다른 문서에도 이 스타일을 씁니다.` }); } }))));

  // 칸별로 고치기(접고 펴기)
  const saveOver = () => store(metaKey, Object.keys(over).length ? JSON.stringify(over) : null);
  const form = el("div.cn-form");
  const resetBtn = el("button.cn-link.cn-reset", { type: "button", text: "찾은 서지로 되돌리기" });
  const edit = el("div.cn-edit", { "aria-hidden": "true" }, el("div.cn-edit-in", {}, form, el("div.cn-edit-foot", {},
    el("small", { text: "저자를 비우면 기관이 저자 자리에 들어갑니다." }), resetBtn)));
  const editBtn = el("button.cn-editbtn", { type: "button", "aria-expanded": "false" }, iconEl("textEdit"), el("span", { text: "칸별로 고치기" }), iconEl("chevronDown", "cn-chev"));
  function renderForm() {
    const t = typeNow();
    const c = cur();
    let i = 0;
    form.replaceChildren(...LAYOUT[t].map((spec) => {
      const [k, w, label] = Array.isArray(spec) ? spec : [spec];
      const f = FIELD[k];
      const v = k === "authors" || k === "editors" ? listText(c[k]) : String(c[k] ?? "");
      const input = f.select
        ? el("select", {}, ...f.select.map(([val, name]) => el("option", { value: val, text: name, selected: (/석사|master|ma\b/i.test(v) ? "ma" : "phd") === val })))
        : el("input", { type: "text", value: v, placeholder: f.ph || "", spellcheck: false, autocomplete: "off", ...(f.mode ? { inputmode: f.mode } : {}) });
      input.addEventListener(f.select ? "change" : "input", () => {
        const val = input.value.trim();
        over[k] = k === "authors" || k === "editors" ? val.split(/\s*[,;\n]\s*/).filter(Boolean) : val;
        if (k === "date" && /^\d{4}/.test(val)) over.year = val.slice(0, 4);
        saveOver(); regen({ why: "칸에서 고친 서지입니다. 이 문서에 기억합니다." });
        resetBtn.hidden = false;
      });
      return el(`label.cn-f.w${w || f.w}`, { style: `--i: ${i++}` }, el("span", { text: label || f.label }), input, ...(f.note ? [el("small", { text: f.note })] : []));
    }));
    resetBtn.hidden = !Object.keys(over).length;
  }
  function openEdit(on = !edit.classList.contains("open")) {
    if (on) renderForm();
    edit.classList.toggle("open", on);
    edit.setAttribute("aria-hidden", String(!on));
    editBtn.setAttribute("aria-expanded", String(on));
    for (const n of form.querySelectorAll("input, select")) n.tabIndex = on ? 0 : -1;
  }
  editBtn.addEventListener("click", () => { openEdit(); if (edit.classList.contains("open")) setTimeout(() => form.querySelector("input")?.focus({ preventScroll: true }), 120); });
  resetBtn.addEventListener("click", () => { over = {}; saveOver(); regen({ swap: true, why: "찾은 서지로 되돌렸습니다." }); renderForm(); });

  const copy = el("button.btn.primary.cn-copy", { type: "button" }, el("span.cn-copy-t", { text: "복사" }));
  const exportBtn = el("button.btn.cn-export", { type: "button", "aria-haspopup": "menu", "aria-expanded": "false" }, iconEl("share"), el("span", { text: "내보내기" }), iconEl("chevronDown", "cn-chev"));

  function draw() {
    const b = built();
    list.replaceChildren(...(b.items.length ? b.items.map((it) => el("div.cn-item", {},
      el("span.cn-page", { text: `(${it.page})` }),
      el("div.cn-q", { style: `--mk: ${MARK_COLORS[it.color] || MARK_COLORS.yellow}` },
        el("p", { text: it.text || `메모: ${it.memo}` }),
        ...(it.text && it.memo ? [el("p.cn-memo", { text: `메모 · ${it.memo}` })] : []))))
      : [el("div.cn-empty", {}, el("span.cn-empty-ic", { "aria-hidden": "true", text: "✎" }), el("b", { text: "칠한 문장이 없습니다" }),
        el("span", { text: "문서에서 형광펜이나 밑줄로 문장을 칠하면 여기에 모입니다." }))]));
    count.textContent = b.items.length ? `인용 ${b.items.length}개` : "";
    count.hidden = !b.items.length;
    copy.disabled = exportBtn.disabled = !b.items.length;
  }

  let bannerTimer = 0;
  /** 창 아래 알림 한 줄: kind = ok·busy·warn, action = { label, run } */
  function say(kind, text, action) {
    clearTimeout(bannerTimer);
    banner.className = `cn-banner ${kind}`;
    banner.replaceChildren(kind === "busy" ? el("span.spinner") : el("span.cn-banner-ic", { "aria-hidden": "true", text: kind === "ok" ? "✓" : "!" }),
      el("span.cn-banner-t", { text }),
      ...(action ? [el("button.cn-link", { type: "button", text: action.label, onclick: action.run })] : []),
      ...(kind === "busy" ? [] : [el("button.cn-x", { type: "button", "aria-label": "알림 닫기", text: "✕", onclick: () => { banner.hidden = true; } })]));
    banner.hidden = false;
  }

  /** 서지를 못 찾았을 때 무엇으로 채웠는지 */
  const fallbackNote = (missed) => {
    const from = meta.titleFrom;
    if (from === "firstPage") setBib(`${missed ? "서지를 찾지 못해 " : ""}첫 쪽 제목으로 채웠습니다. 눌러서 고칠 수 있습니다.`, missed);
    else if (from === "fileName") setBib(`${missed ? "서지를 찾지 못해 " : ""}파일 이름으로 채웠습니다. 눌러서 고치십시오.`, missed);
    else setBib(missed ? "Crossref·OpenAlex·국립중앙도서관에서 찾지 못했습니다. 눌러서 고치십시오." : "", missed);
  };

  async function lookup(quiet) {
    if (!canFind) return;
    findBtn.disabled = true; findBtn.classList.add("busy"); findBtn.lastChild.textContent = "찾는 중…";
    let hit = null, error = "";
    if (y.cite.resolve) {
      const got = await resolveBib(meta, { fresh: !quiet });
      if (got !== meta && (got.year || got.doi)) hit = got;
    } else {
      const r = await y.cite.lookup(meta.doi);
      if (r?.ok) hit = CN().fromCrossref(r.value, meta); else error = r?.error || "";
    }
    findBtn.disabled = false; findBtn.classList.remove("busy"); findBtn.lastChild.textContent = "다시 찾기";
    if (!hit) { if (error) setBib(error, true); else if (!quiet || bibNote.hidden) fallbackNote(true); return; }
    // 자동 조회가 늦게 오는 동안 사용자가 서지 줄을 고쳤으면 덮지 않는다(Codex 검토)
    found = hit;
    if (edit.classList.contains("open")) renderForm();
    syncChips();
    if (quiet && edited) return;
    const looked = cur();
    line.value = cite();
    fit();
    store(key, null);
    draw();
    const roman = (looked.authors || []).some((a) => /[A-Za-z]/.test(a.family || a.name || "")) && /[가-힣]/.test(looked.title || "");
    if (roman) setBib("찾은 서지에 저자 이름이 영문으로만 있습니다. 한글 이름은 눌러서 고치십시오.", true);
    else if (/^AI/.test(looked.source || "")) setBib("AI가 알려 준 서지입니다. 목록에서 확인하지 못했으니 맞는지 보십시오.", true);
    else setBib(`${(looked.source || "Crossref").split(" ")[0]}에서 찾은 서지입니다. 틀린 곳은 눌러서 고치십시오.`);
  }

  const fit = () => { line.style.height = "auto"; line.style.height = `${Math.min(line.scrollHeight + 2, 120)}px`; };
  line.addEventListener("input", fit);
  line.addEventListener("input", () => { edited = true; store(key, line.value.trim() ? line.value : null); setBib("직접 고친 서지입니다. 이 문서에 기억합니다."); draw(); });
  findBtn.addEventListener("click", () => lookup(false));
  memoBox.addEventListener("change", () => { memos = memoBox.checked; store("folane.citeMemos", memos ? "1" : "0"); draw(); });

  let copiedTimer = 0;
  copy.addEventListener("click", async () => {
    try {
      await copyNote(built());
      clearTimeout(copiedTimer);
      copy.classList.add("done"); copy.firstChild.textContent = "✓ 복사됨";
      copiedTimer = setTimeout(() => { copy.classList.remove("done"); copy.firstChild.textContent = "복사"; }, 1600);
    } catch { say("warn", "복사하지 못했습니다."); }
  });
  const saveFile = async () => {
    const b = built();
    const r = await y.cite.save({ name: cur().title || meta.name, markdown: b.markdown, text: b.text, html: b.html });
    if (r?.ok && r.value) say("ok", `‘${String(r.value).split(/[\\/]/).pop()}’로 저장했습니다.`, y.showInFolder ? { label: "폴더에서 보기", run: () => y.showInFolder(r.value) } : null);
    else if (!r?.ok) say("warn", r?.error || "저장하지 못했습니다.");
  };

  // 노션(토큰은 화면에 돌려받지 않는다)
  async function sendNotion() {
    const st = await y.notion.state();
    if (!st.connected || !st.parent) { y.notion.openSettings?.(st.connected ? "dest" : "connect"); return; }
    const isDb = st.parent.kind === "database";
    const b = built();
    if (!b.items.length) { say("warn", "노션으로 보낼 칠한 문장이 없습니다."); return; }
    exportBtn.disabled = true;
    say("busy", `노션 ‘${st.parent.title}’에 보내는 중…`);
    const today = new Date().toISOString().slice(0, 10);
    const r = await y.notion.send({ docKey: docId, citation: b.citation, paper: b.paper, items: b.items, today });
    exportBtn.disabled = false;
    if (!r?.ok) { say("warn", r?.error || "보내지 못했습니다.", y.notion.openSettings ? { label: "노션 설정", run: () => y.notion.openSettings() } : null); return; }
    const v = r.value;
    const text = v.updated
      ? (v.count ? `노션의 같은 ${isDb ? "줄" : "페이지"}에 새로 칠한 문장 ${v.count}개를 덧붙였습니다.` : "새로 칠한 문장이 없습니다. 노션에 이미 다 있습니다.")
      : `노션 ‘${st.parent.title}’에 인용 ${v.count}개를 보냈습니다.`;
    say("ok", text, v.url ? { label: "노션에서 열기", run: () => y.notion.openUrl(v.url) } : null);
  }

  exportBtn.addEventListener("click", async () => {
    const items = [];
    if (y?.cite?.save) items.push({ label: "파일로 저장…", run: saveFile });
    if (y?.notion) {
      const st = await y.notion.state().catch(() => null);
      const sent = st?.parent ? await y.notion.docState?.(docId).catch(() => null) : null;
      items.push(st?.connected && st?.parent
        ? { label: sent ? "노션에 새로 칠한 문장 보내기" : `노션 ‘${st.parent.title}’에 보내기`, run: sendNotion }
        : { label: "노션으로 보내기…", run: () => y.notion.openSettings?.(st?.connected ? "dest" : "connect") });
    }
    if (y?.notion?.openSettings) items.push({ sep: true }, { label: "노션 설정…", run: async () => { const st = await y.notion.state().catch(() => null); y.notion.openSettings(st?.connected ? (st.parent ? undefined : "dest") : "connect"); } });
    if (!items.length) items.push({ label: "이 기기에서는 복사만 됩니다", disabled: true });
    // 아래 줄에 붙은 단추라 메뉴는 위로 연다
    chipMenu(exportBtn, items, { up: true });
  });

  // 쓰는 법(1.38.8, 사용자 “gif 잘 넣어서 설명이 빠르게 납득”): 처음 열 때는 단추에 점을 찍어 알리고, 누르면 안내 그림이 펼쳐진다
  const howtoSeen = store("folane.citeHowto") === "1";
  const helpBtn = el(`button.cn-help${howtoSeen ? "" : ".new"}`, { type: "button", "aria-expanded": "false", title: "책·사내 문서·다른 인용 스타일을 쓰는 법" }, el("span", { text: "쓰는 법" }));
  const howto = el("div.cn-howto", { "aria-hidden": "true" }, el("div.cn-howto-in", {},
    el("figure", {}, el("img", { alt: "인용 노트에서 종류를 책으로 바꿔 출판사·연도를 채우고, 스타일을 국내 인문·사회로 바꾸고, 사내 문서를 기타 문서로 정리하는 안내 그림", width: 840, height: 520 }),
      el("figcaption", { text: "책·보고서·사내 문서는 ‘종류’에서, APA 말고 다른 형식은 ‘스타일’에서 고릅니다. 빈 칸은 ‘칸별로 고치기’에서 채웁니다." }))));
  helpBtn.addEventListener("click", () => {
    const on = !howto.classList.contains("open");
    const img = howto.querySelector("img");
    if (on && !img.src) img.src = "assets/citenote-types.gif";
    howto.classList.toggle("open", on); howto.setAttribute("aria-hidden", String(!on));
    helpBtn.setAttribute("aria-expanded", String(on)); helpBtn.classList.remove("new");
    store("folane.citeHowto", "1");
  });

  const close = () => { overlay.classList.add("leaving"); setTimeout(() => overlay.remove(), 150); document.removeEventListener("keydown", onKey, true); document.querySelectorAll(".menu-pop").forEach((n) => n.remove()); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); if (document.querySelector(".menu-pop")) document.querySelectorAll(".menu-pop").forEach((n) => n.remove()); else close(); }
    // 서지 칸 밖에서 Enter = 복사(한글 조합 중에는 넘긴다)
    else if (e.key === "Enter" && !e.isComposing && e.target !== line && !(e.target instanceof HTMLButtonElement) && !copy.disabled) { e.preventDefault(); copy.click(); }
  };
  document.addEventListener("keydown", onKey, true);
  const overlay = el("div.sig-overlay.cn-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
    el("div.sig-dialog.tr-dialog.flyout.cn-dialog", { role: "dialog", "aria-label": "인용 노트" },
      el("div.cn-head", {}, el("h3", { text: "인용 노트" }), count, el("span.cn-gap"), helpBtn),
      el("p.cn-lead", { text: "칠한 문장을 쪽 번호와 함께 모아 복사하거나 파일·노션으로 내보냅니다." }),
      howto,
      el("div.cn-card", {},
        el("div.cn-card-top", {}, el("div.cn-chips", {}, typeChip, styleChip), findBtn),
        line,
        el("div.cn-bibrow", {}, bibNote, editBtn),
        edit,
        list),
      el("div.cn-foot", {}, el("label.cn-check", {}, memoBox, el("span", { text: "메모 포함" })), el("span.cn-hint", { text: "쪽 번호는 인쇄된 쪽수, 없으면 PDF 순서입니다." })),
      banner,
      el("div.cn-actions", {}, exportBtn, el("span.cn-gap"), el("button.btn", { type: "button", text: "닫기", onclick: close }), copy)));
  reader.root.append(overlay);
  bibNote.hidden = true;
  if (store(key)) setBib("직접 고친 서지입니다. 이 문서에 기억합니다."); else fallbackNote(false);
  syncChips();
  if (Object.keys(over).length && !store(key)) setBib("칸에서 고친 서지입니다. 이 문서에 기억합니다.");
  draw();
  openEdit(false);
  requestAnimationFrame(fit);
  copy.focus();
  // 서지 줄을 고친 적이 없으면 바로 찾아 채운다(DOI가 없어도 파일 이름·제목으로, 1.38.2)
  if (!store(key)) lookup(true);
}
