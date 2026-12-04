// 인용 노트 창(1.36.3, 사용자 지인 요청: “하이라이트해 둔 걸 노션에 복붙 정리하는데, 편집 가능한 문서로 자동으로 만들 수 없나”).
// 이 PDF의 형광펜·밑줄 글을 ‘서지 한 줄 + (쪽) 인용문’으로 모아 보여 주고, 복사(노션·워드·한글에 붙여 넣기)·파일 저장·노션으로 보내기를 한다.
// 글은 lib/citenote.js가 만들고(맥도 같은 파일), 노션 토큰·요청은 메인 프로세스(notion.js)에만 있다.
import { el } from "./lib/util.js";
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

// 2026-12-05 사용자 “노션처럼 어려운 것도 GIF로”: 연결 만들기 → 토큰 → 페이지에 연결 더하기 → 링크 붙여 넣고 보내기(scripts/guide-gif/notion-connect.html)
// 노션 표시(2026-12-05 사용자 “노션 아이콘도, 공식 말고 직접 만든 그림으로”): 흰 종이 위 굵은 N(assets/notion-mark.svg)
const notionMark = () => el("img.cn-notion-mark", { src: "assets/notion-mark.svg", alt: "" });
const notionHead = (text) => el("h3.cn-notion-h", {}, notionMark(), text);
// 토큰은 각자(2026-12-05 사용자 “각자 넣는다는 안내도 당연히 있어야 함”)
const notionOwn = () => el("p.cn-note.cn-own", { text: "노션 API 토큰은 각자 자기 노션 계정에서 만들어 넣습니다. 다른 사람의 API 토큰을 넣으면 그 사람 노션에 들어갑니다. 쓰는 기기마다 한 번 넣고, 노션 무료 요금제로도 됩니다." });
const notionGif = () => el("figure.cn-guide", {}, el("img", { src: "assets/notion-connect.gif", alt: "노션에서 새 연결을 만들고 API 토큰을 Folane에 붙여 넣은 뒤, 노션 페이지에 Folane 연결을 더하고 그 페이지 링크를 붙여 넣어 보내는 안내 그림" }));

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
  const lookupBtn = el("button.btn", { type: "button", text: meta.doi ? "DOI로 서지 채우기" : "DOI 없음", disabled: !meta.doi || !y?.cite?.lookup });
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
    if (!meta.doi || !y?.cite?.lookup) return;
    lookupBtn.disabled = true; lookupBtn.textContent = "서지 받는 중…";
    const r = await y.cite.lookup(meta.doi);
    lookupBtn.disabled = false; lookupBtn.textContent = "DOI로 서지 채우기";
    if (!r?.ok) { if (!quiet) status.textContent = r?.error || "서지 정보를 받지 못했습니다."; return; }
    // 자동 조회가 늦게 오는 동안 사용자가 서지 줄을 고쳤으면 덮지 않는다(Codex 검토)
    if (quiet && edited) return;
    looked = CN().fromCrossref(r.value, meta);
    line.value = CN().apaCitation(looked);
    store(key, null);
    draw();
    const roman = (looked.authors || []).some((a) => /[A-Za-z]/.test(a.family || a.name || "")) && /[가-힣]/.test(looked.title || "");
    status.textContent = roman ? "Crossref에는 저자 이름이 영문으로만 있습니다. 한글 이름이 필요하면 위 칸에서 고치십시오(이 문서에 기억합니다)." : "DOI로 서지를 채웠습니다. 틀린 곳은 위 칸에서 고칠 수 있습니다.";
  }

  line.addEventListener("input", () => { edited = true; store(key, line.value.trim() ? line.value : null); draw(); });
  lookupBtn.addEventListener("click", () => lookup(false));
  memoBox.addEventListener("change", () => { memos = memoBox.checked; store("folane.citeMemos", memos ? "1" : "0"); draw(); });

  const copy = el("button.btn.primary", { type: "button", text: "복사" });
  // 지원하지 않는 기기(안드로이드)에는 단추를 만들지 않는다(.btn의 display가 hidden을 덮는다, Codex 검토)
  const save = y?.cite?.save ? el("button.btn", { type: "button", text: "파일로 저장…" }) : null;
  const toNotion = y?.notion ? el("button.btn.cn-to-notion", { type: "button" }, notionMark(), "노션으로 보내기") : null;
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
    const tokenIn = el("input.cn-input", { type: "password", placeholder: "ntn_로 시작하는 노션 API 토큰", autocomplete: "off", spellcheck: false });
    const pageIn = el("input.cn-input", { type: "url", placeholder: "https://www.notion.so/…", spellcheck: false });
    const note = el("p.cn-note");
    const run = async (btn, fn) => {
      btn.disabled = true; note.textContent = "확인하는 중…";
      const r = await fn();
      btn.disabled = false;
      if (!r?.ok) { note.textContent = r?.error || "하지 못했습니다."; return; }
      note.textContent = "";
      drawNotion();
    };
    if (!st.connected) {
      const ok = el("button.btn.primary", { type: "button", text: "API 토큰 확인" });
      ok.addEventListener("click", () => run(ok, () => y.notion.setToken(tokenIn.value)));
      notionBox.replaceChildren(notionHead("노션 연결 (처음 한 번)"), notionOwn(), notionGif(),
        el("ol.cn-steps", {},
          el("li", {}, "노션 설정 → ‘연결’ 탭을 엽니다. ", el("button.btn.small", { type: "button", text: "연결 페이지 열기", onclick: () => y.notion.open("tokens") })),
          el("li", { text: "‘+ 새로 만들기 연결’로 내부 연결을 만들고, 이름은 Folane처럼 적습니다." }),
          el("li", { text: "만든 연결 옆 ••• → ‘API 토큰 복사’로 복사해 아래 칸에 붙여 넣습니다." })),
        el("div.cn-row", {}, tokenIn, ok), note,
        el("p.cn-note", { text: document.documentElement.classList.contains("platform-web")
          ? "API 토큰은 이 브라우저에만 저장하고, 노션에 보낼 때만 씁니다. 여러 사람이 함께 쓰는 기기에서는 넣지 마십시오. 노션 개인 액세스 토큰도 그대로 넣을 수 있습니다."
          : document.documentElement.classList.contains("platform-android")
            ? "API 토큰은 이 기기에만 잠가 두고, 노션에 보낼 때만 씁니다. 노션 개인 액세스 토큰도 그대로 넣을 수 있습니다."
            : "API 토큰은 이 컴퓨터에만 암호화해 두고, 노션에 보낼 때만 씁니다. 노션 개인 액세스 토큰도 그대로 넣을 수 있습니다." }));
      return;
    }
    if (!st.parent) {
      // 보낼 곳 고르기(1.37): Folane 연결이 볼 수 있는 페이지·데이터베이스 목록에서 고른다. 링크 붙여 넣기는 접어 둔다
      const list = el("div.cn-dest-list", { role: "listbox", "aria-label": "노션 페이지와 데이터베이스" }, el("p.cn-note", { text: "노션에서 찾는 중…" }));
      let chosen = null;
      const use = el("button.btn.primary", { type: "button", text: "이 곳으로 보내기", disabled: true });
      const mkdb = el("button.btn", { type: "button", text: "이 페이지 안에 ‘Folane 문헌’ 데이터베이스 만들기", disabled: true });
      const again = el("button.btn.small", { type: "button", text: "다시 찾기" });
      const pick = (d, row) => {
        chosen = d;
        for (const n of list.querySelectorAll(".cn-dest")) n.setAttribute("aria-selected", n === row ? "true" : "false");
        use.disabled = false; mkdb.disabled = d.kind !== "page";
      };
      const load = async () => {
        chosen = null; use.disabled = true; mkdb.disabled = true;
        list.replaceChildren(el("p.cn-note", { text: "노션에서 찾는 중…" }));
        const r = await y.notion.search("");
        if (!r?.ok) { list.replaceChildren(el("p.cn-note", { text: r?.error || "노션 목록을 받지 못했습니다." })); return; }
        if (!r.value.length) {
          list.replaceChildren(el("p.cn-note", { text: "Folane 연결이 볼 수 있는 노션 페이지가 없습니다. 노션에서 인용을 모을 페이지를 열고 ••• → ‘더 보기’ → ‘연결 추가’에서 Folane을 고른 뒤 ‘다시 찾기’를 누르십시오." }));
          return;
        }
        list.replaceChildren(...r.value.map((d) => {
          const row = el("button.cn-dest", { type: "button", role: "option", "aria-selected": "false" },
            el("span.cn-dest-ic", { text: d.icon || (d.kind === "database" ? "🗂" : "📄") }),
            el("span.cn-dest-t", { text: d.title }), el("small", { text: d.kind === "database" ? "데이터베이스" : "페이지" }));
          row.addEventListener("click", () => pick(d, row));
          return row;
        }));
      };
      use.addEventListener("click", () => run(use, () => y.notion.setParent(chosen.id)));
      mkdb.addEventListener("click", () => run(mkdb, () => y.notion.createLibrary(chosen.id)));
      again.addEventListener("click", load);
      const ok = el("button.btn", { type: "button", text: "이 페이지로" });
      ok.addEventListener("click", () => run(ok, () => y.notion.setParent(pageIn.value)));
      notionBox.replaceChildren(notionHead("노션에서 보낼 곳 고르기"),
        el("p.cn-note", { text: "Folane 연결을 더한 노션 페이지만 아래에 보입니다. 데이터베이스를 만들면 논문마다 한 줄씩 제목·저자·연도·학술지·DOI·읽은 날짜·상태·인용 수가 채워집니다." }),
        // 1.37.1(사용자 “새 흐름 GIF”): 노션 → 목록에서 고르기 → 문헌 데이터베이스 → 보내기 → 노션 표 → 다시 보내기(scripts/guide-gif/notion-library.html)
        el("figure.cn-guide", {}, el("img", { src: "assets/notion-library.gif", alt: "도구의 노션을 눌러 목록에서 페이지를 고르고 Folane 문헌 데이터베이스를 만든 뒤 보내면 노션 표에 논문 한 줄과 색이 칠해진 인용이 생기고, 다시 보내면 새로 칠한 문장만 덧붙는 안내 그림" })),
        list, el("div.cn-row.wrap", {}, use, mkdb, again), note,
        el("details.cn-more", {}, el("summary", { text: "목록에 없으면: 링크로 고르기" }),
          notionGif(),
          el("ol.cn-steps", {},
            el("li", { text: "노션에서 인용 노트를 모을 페이지(또는 데이터베이스)를 엽니다." }),
            el("li", { text: "오른쪽 위 ••• → ‘더 보기’ → ‘연결’ 그룹의 ‘연결 추가’에서 방금 만든 연결(Folane)을 고릅니다. 개인 액세스 토큰이면 이 단계는 건너뜁니다." }),
            el("li", { text: "••• → ‘링크 복사’로 얻은 주소를 아래 칸에 붙여 넣습니다." })),
          el("div.cn-row", {}, pageIn, ok)),
        el("button.btn.small", { type: "button", text: "노션 연결 끊기", onclick: async () => { await y.notion.disconnect(); drawNotion(); } }));
      load();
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
  toNotion?.addEventListener("click", async () => {
    notionBox.hidden = !notionBox.hidden;
    if (!notionBox.hidden) { await drawNotion(); notionBox.scrollIntoView({ block: "start", behavior: "smooth" }); }
  });

  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  const overlay = el("div.sig-overlay.cn-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
    el("div.sig-dialog.tr-dialog.flyout.cn-dialog", { role: "dialog", "aria-label": "인용 노트" },
      el("h3", { text: "인용 노트" }),
      el("p.sig-lead", { text: "이 PDF에 칠한 문장을 ‘(쪽) 인용문’으로 모읍니다. 노션·워드·한글에 그대로 붙여 넣거나, 노션 페이지로 바로 보낼 수 있습니다." }),
      el("div.cn-field", {}, el("div.cn-label", {}, el("span", { text: "맨 위 서지 줄 (APA)" }), lookupBtn), line),
      el("label.cn-check", {}, memoBox, el("span", { text: "칠한 곳에 단 메모도 넣기" })),
      preview, status, notionBox,
      el("div.sig-row.end", {}, el("button.btn", { type: "button", text: "닫기", onclick: close }), save, toNotion, copy)));
  reader.root.append(overlay);
  draw();
  copy.focus();
  if (openNotion && toNotion && !toNotion.disabled) toNotion.click();
  else if (openNotion && toNotion) status.textContent = "노션으로 보낼 형광펜·밑줄이 아직 없습니다. 문서에서 문장을 칠한 뒤 다시 누르십시오.";
  // 서지 줄을 고친 적이 없고 DOI가 있으면 바로 채운다
  if (!store(key) && meta.doi) lookup(true);
}
