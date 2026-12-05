// 인용 노트 창(1.36.3, 사용자 지인 요청: “하이라이트해 둔 걸 노션에 복붙 정리하는데, 편집 가능한 문서로 자동으로 만들 수 없나”).
// 이 PDF의 형광펜·밑줄 글을 ‘서지 한 줄 + (쪽) 인용문’으로 모아 보여 주고, 복사(노션·워드·한글에 붙여 넣기)·파일 저장·노션으로 보내기를 한다.
// 글은 lib/citenote.js가 만들고(맥도 같은 파일), 노션 토큰·요청은 메인 프로세스(notion.js)에만 있다.
import { el } from "./lib/util.js";
import "./lib/citenote.js";
import { metaOf, docIdOf, openObsidianSheet, OBSIDIAN_ICON } from "./obsidian-ui.js";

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

// 연결 안내 GIF(notion-connect)·보낼 곳 고르기는 1.37.3부터 노션 설정 창(notionsettings.js)에 있다
// 노션 표시(2026-12-05 사용자 “노션 아이콘도, 공식 말고 직접 만든 그림으로”): 흰 종이 위 굵은 N(assets/notion-mark.svg)
const notionMark = () => el("img.cn-notion-mark", { src: "assets/notion-mark.svg", alt: "" });
const notionHead = (text) => el("h3.cn-notion-h", {}, notionMark(), text);
// 토큰은 각자(2026-12-05 사용자 “각자 넣는다는 안내도 당연히 있어야 함”)
const notionOwn = () => el("p.cn-note.cn-own", { text: "노션 API 토큰은 각자 자기 노션 계정에서 만들어 넣습니다. 다른 사람의 API 토큰을 넣으면 그 사람 노션에 들어갑니다. 쓰는 기기마다 한 번 넣고, 노션 무료 요금제로도 됩니다." });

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
  const keep = ["title", "authors", "year", "journal", "publisher", "volume", "issue", "pages", "doi", "source"];
  if (id) store(bibKey(id), JSON.stringify({ found: Object.fromEntries(keep.map((k) => [k, out[k] ?? null])) }));
  return out;
}

/** 도구 → 노션(1.37.3): 연결이나 보낼 곳이 아직이면 노션 설정 창을 열고, 다 되어 있으면 인용 노트를 노션 칸 펼친 채로 */
export async function openNotion(reader) {
  const y = window.yeobaek;
  const st = await y?.notion?.state?.().catch(() => null);
  if (st && y.notion.openSettings && (!st.connected || !st.parent)) { y.notion.openSettings(st.connected ? "dest" : "connect"); return; }
  return openCiteNote(reader, { notion: true });
}

export async function openCiteNote(reader, { notion: openNotion = false } = {}) {
  if (document.querySelector(".cn-overlay")) return;
  const y = window.yeobaek;
  const meta = await metaOf(reader);
  const docId = await docIdOf(reader).catch(() => meta.docId);
  const labels = await reader.pageLabels().catch(() => []);
  const key = `folane.citeLine.${docId}`;
  let looked = meta;
  let memos = store("folane.citeMemos") !== "0";
  let edited = false;

  const line = el("textarea.cn-cite", { rows: 2, spellcheck: false, "aria-label": "서지 줄" });
  line.value = store(key) || CN().apaCitation(meta);
  const canFind = !!(y?.cite?.resolve || (meta.doi && y?.cite?.lookup));
  const lookupBtn = el("button.btn", { type: "button", text: "서지 다시 찾기", disabled: !canFind });
  const memoBox = el("input", { type: "checkbox", checked: memos });
  const preview = el("div.cn-preview", { tabindex: "0", "aria-label": "미리 보기" });
  const status = el("p.cn-status", { role: "status" });
  let sendAI = store("folane.notionAI") !== "0";
  const built = () => CN().build({ ...looked, docId, path: meta.path }, reader.marks, { labels, memos, citation: line.value, ai: sendAI });

  function draw() {
    const b = built();
    preview.replaceChildren(el("h2", { text: b.citation }),
      ...(b.items.length ? b.items.flatMap((it) => [
        el("p", {}, el("span.cn-page", { text: `(${it.page})` }), ` ${it.text || `메모: ${it.memo}`}`),
        ...(it.text && it.memo ? [el("blockquote", { text: `메모: ${it.memo}` })] : []),
      ]) : [el("p.cn-empty", { text: "아직 형광펜·밑줄이 없습니다. 문서에서 문장을 칠한 뒤 다시 열면 여기에 모입니다." })]));
    status.textContent = b.items.length ? `인용 ${b.items.length}개 · 쪽 번호는 문서에 인쇄된 번호를 따릅니다` : "";
    for (const btn of [copy, save, toNotion]) if (btn) btn.disabled = !b.items.length;
  }

  async function lookup(quiet) {
    if (!canFind) return;
    lookupBtn.disabled = true; lookupBtn.textContent = "서지 찾는 중…";
    if (!quiet) status.textContent = "Crossref·OpenAlex에서 찾고, 없으면 연결한 AI에게 묻습니다…";
    let found = null, error = "";
    if (y.cite.resolve) {
      const got = await resolveBib(meta, { fresh: !quiet });
      if (got !== meta && (got.year || got.doi)) found = got;
    } else {
      const r = await y.cite.lookup(meta.doi);
      if (r?.ok) found = CN().fromCrossref(r.value, meta); else error = r?.error || "";
    }
    lookupBtn.disabled = false; lookupBtn.textContent = "서지 다시 찾기";
    if (!found) {
      if (!quiet) status.textContent = error || "Crossref·OpenAlex·국립중앙도서관에서 이 문서를 찾지 못했습니다. 위 칸에서 서지를 직접 고칠 수 있습니다.";
      return;
    }
    // 자동 조회가 늦게 오는 동안 사용자가 서지 줄을 고쳤으면 덮지 않는다(Codex 검토)
    if (quiet && edited) return;
    looked = found;
    line.value = CN().apaCitation(looked);
    store(key, null);
    draw();
    const roman = (looked.authors || []).some((a) => /[A-Za-z]/.test(a.family || a.name || "")) && /[가-힣]/.test(looked.title || "");
    const from = /^AI/.test(looked.source || "") ? "AI가 알려 준 서지라 목록에서 확인하지 못했습니다. 맞는지 꼭 보십시오." : `${(looked.source || "Crossref").split(" ")[0]}에서 서지를 찾았습니다. 틀린 곳은 위 칸에서 고칠 수 있습니다.`;
    status.textContent = roman ? "찾은 서지에는 저자 이름이 영문으로만 있습니다. 한글 이름이 필요하면 위 칸에서 고치십시오(이 문서에 기억합니다)." : from;
  }

  line.addEventListener("input", () => { edited = true; store(key, line.value.trim() ? line.value : null); draw(); });
  lookupBtn.addEventListener("click", () => lookup(false));
  memoBox.addEventListener("change", () => { memos = memoBox.checked; store("folane.citeMemos", memos ? "1" : "0"); draw(); });

  const copy = el("button.btn.primary", { type: "button", text: "복사" });
  // 지원하지 않는 기기(안드로이드)에는 단추를 만들지 않는다(.btn의 display가 hidden을 덮는다, Codex 검토)
  const save = y?.cite?.save ? el("button.btn", { type: "button", text: "파일로 저장…" }) : null;
  const toNotion = y?.notion ? el("button.btn.cn-to-notion", { type: "button" }, notionMark(), "노션으로") : null;
  // 옵시디언도 여기서(1.38.3, 지인 “연결 서비스는 기능 안으로”): 툴바의 옵시디언 단추를 뺐다. 문헌 노트 창은 그대로 연다
  const toObsidian = y?.obsidian ? el("button.btn.cn-to-notion", { type: "button", onclick: () => { close(); openObsidianSheet(reader); } },
    el("img.cn-notion-mark", { src: OBSIDIAN_ICON, alt: "" }), "옵시디언으로") : null;
  copy.addEventListener("click", async () => {
    try { await copyNote(built()); status.textContent = "복사했습니다. 노션·워드·한글에 붙여 넣으면 제목과 문단이 그대로 들어갑니다."; }
    catch { status.textContent = "복사하지 못했습니다."; }
  });
  save?.addEventListener("click", async () => {
    const b = built();
    const r = await y.cite.save({ name: looked.title || meta.name, markdown: b.markdown, text: b.text, html: b.html });
    if (r?.ok && r.value) status.textContent = `저장했습니다: ${r.value}`;
    else if (!r?.ok) status.textContent = r?.error || "저장하지 못했습니다.";
  });

  // 노션(토큰은 화면에 돌려받지 않는다)
  const notionBox = el("section.cn-notion", { hidden: true });
  async function drawNotion() {
    const st = await y.notion.state();
    const note = el("p.cn-note");
    // 1.37.3(사용자 “노션은 누르면 왜 API 입력하는 게 없어? … AI 설정 창처럼”): API 토큰 넣기와 보낼 곳 고르기는 노션 설정 창에서 한다.
    // 여기서는 무엇이 남았는지 말하고 그 칸을 연다. 설정 창에서 돌아오면(창 포커스) 다시 그린다
    if (!st.connected || !st.parent) {
      const tab = st.connected ? "dest" : "connect";
      notionBox.replaceChildren(notionHead(st.connected ? "노션에서 보낼 곳을 아직 고르지 않았습니다" : "노션에 아직 연결하지 않았습니다"),
        ...(st.connected ? [] : [notionOwn()]),
        el("p.cn-note", { text: st.connected
          ? "노션 설정 → ‘보낼 곳’에서 인용을 모을 페이지를 고르거나 ‘Folane 문헌’ 데이터베이스를 만드십시오. 고른 뒤 이 창으로 돌아오면 바로 보낼 수 있습니다."
          : "노션 설정 → ‘API 토큰 연결’에서 자기 노션의 API 토큰을 넣고, ‘보낼 곳’에서 페이지를 고르십시오. 끝내고 이 창으로 돌아오면 바로 보낼 수 있습니다." }),
        el("div.cn-row", {}, el("button.btn.primary", { type: "button", text: "노션 설정 열기", onclick: () => y.notion.openSettings?.(tab) })));
      return;
    }
    const isDb = st.parent.kind === "database";
    const sent = await y.notion.docState?.(docId);
    const send = el("button.btn.primary", { type: "button", text: sent ? "새로 칠한 문장 보내기" : "보내기" });
    const aiBox = el("input", { type: "checkbox", checked: sendAI });
    aiBox.addEventListener("change", () => { sendAI = aiBox.checked; store("folane.notionAI", sendAI ? "1" : "0"); });
    send.addEventListener("click", async () => {
      send.disabled = true; note.textContent = "노션에 보내는 중…";
      const b = built();
      const today = new Date().toISOString().slice(0, 10);
      const r = await y.notion.send({ docKey: docId, citation: b.citation, paper: b.paper, items: b.items, today });
      send.disabled = false;
      if (!r?.ok) { note.textContent = r?.error || "보내지 못했습니다."; return; }
      const v = r.value;
      const msg = v.updated
        ? (v.count ? `노션의 같은 ${isDb ? "줄" : "페이지"}에 새로 칠한 문장 ${v.count}개를 덧붙였습니다. ` : "새로 칠한 문장이 없습니다. 노션에 이미 다 있습니다. ")
        : `노션에 새 ${isDb ? "줄" : "페이지"}을 만들고 인용 ${v.count}개를 넣었습니다. `;
      note.replaceChildren(msg, ...(v.url ? [el("button.btn.small", { type: "button", text: "노션에서 열기", onclick: () => y.notion.openUrl(v.url) })] : []));
      send.textContent = "새로 칠한 문장 보내기";
    });
    notionBox.replaceChildren(notionHead("노션으로 보내기"),
      el("p.cn-note", {}, isDb
        ? `보낼 곳: 데이터베이스 ‘${st.parent.title}’ — 논문마다 한 줄이 생기고 제목·저자·연도 같은 칸이 채워집니다.`
        : `보낼 곳: 페이지 ‘${st.parent.title}’ — 그 아래에 논문마다 새 페이지가 생깁니다.`),
      ...(sent ? [el("p.cn-note.cn-own", {}, "이 논문은 노션에 있습니다. 다시 보내면 새로 칠한 문장만 덧붙이고, 노션에서 직접 고친 글은 그대로 둡니다. ",
        ...(sent.url ? [el("button.btn.small", { type: "button", text: "노션에서 열기", onclick: () => y.notion.openUrl(sent.url) })] : []))] : []),
      el("label.cn-check", {}, aiBox, el("span", { text: "AI 설명도 보내기(표시에 단 AI 대화를 접기 블록으로)" })),
      el("div.cn-row.wrap", {}, send,
        el("button.btn.small", { type: "button", text: "보낼 곳 바꾸기", onclick: async () => { await y.notion.clearParent(); drawNotion(); } }),
        el("button.btn.small", { type: "button", text: "연결 끊기", onclick: async () => { await y.notion.disconnect(); drawNotion(); } })),
      note,
      el("p.cn-note", { text: "인용마다 ‘↗ Folane’ 링크가 붙어, 노션에서 누르면 이 문서의 그 쪽이 열립니다(이 기기에 Folane이 있을 때). 형광펜 색은 노션 글자 바탕색으로 옮깁니다." }));
  }
  const onBack = () => { if (!notionBox.hidden && document.visibilityState === "visible") drawNotion(); };
  window.addEventListener("focus", onBack);
  document.addEventListener("visibilitychange", onBack);
  toNotion?.addEventListener("click", async () => {
    notionBox.hidden = !notionBox.hidden;
    if (!notionBox.hidden) { await drawNotion(); notionBox.scrollIntoView({ block: "start", behavior: "smooth" }); }
  });

  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); window.removeEventListener("focus", onBack); document.removeEventListener("visibilitychange", onBack); };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  const overlay = el("div.sig-overlay.cn-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
    el("div.sig-dialog.tr-dialog.flyout.cn-dialog", { role: "dialog", "aria-label": "인용 노트" },
      el("h3", { text: "인용 노트" }),
      el("p.sig-lead", { text: "이 PDF에 칠한 문장을 ‘(쪽) 인용문’으로 모읍니다. 노션·워드·한글에 그대로 붙여 넣거나, 노션 페이지나 옵시디언 노트로 바로 보낼 수 있습니다." }),
      el("div.cn-field", {}, el("div.cn-label", {}, el("span", { text: "맨 위 서지 줄 (APA)" }), lookupBtn), line),
      el("label.cn-check", {}, memoBox, el("span", { text: "칠한 곳에 단 메모도 넣기" })),
      preview, status, notionBox,
      el("div.sig-row.end", {}, el("button.btn", { type: "button", text: "닫기", onclick: close }), save, toObsidian, toNotion, copy)));
  reader.root.append(overlay);
  draw();
  copy.focus();
  if (openNotion && toNotion && !toNotion.disabled) toNotion.click();
  else if (openNotion && toNotion) status.textContent = "노션으로 보낼 형광펜·밑줄이 아직 없습니다. 문서에서 문장을 칠한 뒤 다시 누르십시오.";
  // 서지 줄을 고친 적이 없으면 바로 찾아 채운다(DOI가 없어도 파일 이름·제목으로, 1.38.2)
  if (!store(key)) lookup(true);
}
