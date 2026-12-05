// 노션 설정 창(1.37.3, 사용자 “노션은 누르면 왜 API 입력하는 게 없어? … AI 설정 창처럼 만들어”).
// 전에는 API 토큰 칸이 인용 노트 창 안에 접혀 있어서, 칠한 문장이 없으면 ‘노션으로 보내기’가 꺼져 칸을 열 수 없었다.
// AI 설정 창과 같은 틀(왼쪽 항목 · 오른쪽 내용)로 API 토큰 연결 · 보낼 곳 · 보내는 방식 · 개인정보를 한곳에 둔다.
// 맥은 Views/NotionSettings.swift가 같은 항목·문구를 쓴다.
import { el, iconEl } from "./lib/util.js";

const root = document.getElementById("app");
const y = window.yeobaek;
const api = y.notion;
const info = await y.info();
document.documentElement.classList.add(`platform-${info.platform}`);

const TABS = [["connect", "API 토큰 연결", "key"], ["dest", "보낼 곳", "folder"], ["send", "보내는 방식", "send"], ["privacy", "개인정보 보호 및 보안", "warning"]];
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* 이번만 */ } return null; };
const asked = new URLSearchParams(location.search).get("tab");
const state = {
  tab: TABS.some(([id]) => id === asked) ? asked : TABS.some(([id]) => id === store("folane.notionTab")) ? store("folane.notionTab") : "connect",
  st: null, replacing: false, busy: false, error: null, message: null, dests: null, chosen: null, searchError: null, anim: false,
  tokenDraft: "", linkDraft: "", linkOpen: false, focusToken: true, destSeq: 0,
};
// 웹판은 host가 android라고 답하므로 화면 표시(platform-web)로 가린다
const isWeb = () => document.documentElement.classList.contains("platform-web");
const where = () => isWeb()
  ? "API 토큰은 이 브라우저에만 저장하고, 노션에 보낼 때만 씁니다. 여러 사람이 함께 쓰는 기기에서는 넣지 마십시오."
  : info.platform === "android"
    ? "API 토큰은 이 기기에만 잠가 두고, 노션에 보낼 때만 씁니다."
    : "API 토큰은 이 컴퓨터에만 암호화해 두고, 노션에 보낼 때만 씁니다.";

const mark = (size = 20) => el("img.cn-notion-mark", { src: "assets/notion-mark.svg", alt: "", style: { width: `${size}px`, height: `${size}px` } });
const ownNote = () => el("p.cn-note.cn-own", { text: "노션 API 토큰은 각자 자기 노션 계정에서 만들어 넣습니다. 다른 사람의 API 토큰을 넣으면 그 사람 노션에 들어갑니다. 쓰는 기기마다 한 번 넣고, 노션 무료 요금제로도 됩니다." });
const connectGif = () => el("figure.cn-guide", {}, el("img", { src: "assets/notion-connect.gif", alt: "노션에서 새 연결을 만들고 API 토큰을 Folane에 붙여 넣은 뒤, 노션 페이지에 Folane 연결을 더하고 그 페이지 링크를 붙여 넣어 보내는 안내 그림" }));

async function refresh() {
  state.st = await api.state().catch(() => null) ?? state.st ?? { connected: false, parent: null };
  render();
}
function setTab(id) {
  if (state.tab !== id) { state.anim = true; state.focusToken = id === "connect"; }
  state.tab = id; state.error = null; state.message = null; store("folane.notionTab", id);
  render();
  if (id === "dest" && state.st?.connected && !state.st.parent && !state.dests) findDests();
}
y.on?.("notion:tab", (tab) => { if (TABS.some(([id]) => id === tab)) setTab(tab); });

/** 오래 걸리는 일(노션에 묻기) 동안 단추를 막고, 끝나면 결과를 보인다 */
async function run(fn, ok) {
  state.busy = true; state.error = null; state.message = "확인하는 중…"; render();
  const r = await fn().catch((err) => ({ ok: false, error: String(err?.message || err) }));
  state.busy = false;
  if (r && r.ok === false) { state.error = r.error || "하지 못했습니다."; state.message = null; render(); return false; }
  state.message = ok || null;
  await refresh();
  return true;
}

async function findDests() {
  const seq = ++state.destSeq;
  state.dests = null; state.chosen = null; state.searchError = null; render();
  const r = await api.search("");
  if (seq !== state.destSeq) return; // 늦게 온 옛 목록은 버린다
  if (!r?.ok) { state.dests = []; state.searchError = r?.error || "노션 목록을 받지 못했습니다."; }
  else state.dests = r.value;
  render();
}

function connectTab() {
  const st = state.st;
  const box = el("section.ai-fields.ns-box");
  box.append(el("div.af-head", {}, mark(24), el("h2", { text: "노션 API 토큰" }), st.connected ? el("span.badge", { text: "연결됨" }) : null));
  if (st.connected && !state.replacing) {
    const who = [st.workspace, st.who].filter(Boolean).join(" · ");
    box.append(
      el("div.ns-on", {}, el("span.dot.on"), el("div", {}, el("strong", { text: "노션에 연결됐습니다" }), el("div.hint", { text: who ? `연결한 곳: ${who}` : "이 기기에 API 토큰이 들어 있습니다." }))),
      el("p.af-note", { text: st.parent ? `보낼 곳은 ‘${st.parent.title}’입니다. 문서에서 도구 → 인용 노트 → ‘노션으로’를 누르면 칠한 문장이 그곳으로 갑니다.` : "이제 ‘보낼 곳’에서 인용을 모을 노션 페이지를 고르십시오." }),
      el("div.row.wrap", {},
        st.parent ? null : el("button.btn.primary", { type: "button", text: "보낼 곳 고르기", onclick: () => setTab("dest") }),
        el("button.btn", { type: "button", text: "API 토큰 바꾸기", onclick: () => { state.replacing = true; state.message = null; state.error = null; render(); } }),
        el("button.btn", { type: "button", text: "연결 끊기", onclick: () => run(async () => { await api.disconnect(); state.dests = null; return { ok: true }; }, "이 기기에서 노션 API 토큰을 지웠습니다.") })),
    );
  } else {
    const input = el("input", { id: "ns-token", type: "password", placeholder: "ntn_로 시작하는 노션 API 토큰", autocomplete: "off", spellcheck: "false", "aria-label": "노션 API 토큰" });
    // 다시 그려도 붙여 넣은 토큰이 남게(확인에 실패하면 고쳐서 다시 누를 수 있다)
    input.value = state.tokenDraft;
    input.addEventListener("input", () => { state.tokenDraft = input.value; });
    const check = el("button.btn.primary", { type: "button", text: state.busy ? "확인하는 중…" : "API 토큰 확인", disabled: state.busy });
    const go = () => run(async () => { state.tokenDraft = input.value; const r = await api.setToken(input.value); if (r?.ok) { state.replacing = false; state.dests = null; state.tokenDraft = ""; } return r; }, "API 토큰을 확인했습니다.");
    check.addEventListener("click", go);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !state.busy) go(); });
    // 붙여 넣으면 바로 확인한다(AI 설정의 키 칸과 같다)
    input.addEventListener("paste", () => setTimeout(() => { if (input.value.trim().length >= 20 && !state.busy) go(); }, 50));
    box.append(
      ownNote(), connectGif(),
      el("ol.cn-steps", {},
        el("li", { text: "노션 설정 → ‘연결’ 탭을 엽니다. 아래 ‘노션 연결 페이지 열기’를 누르면 바로 열립니다." }),
        el("li", { text: "‘+ 새로 만들기 연결’로 내부 연결을 만들고, 이름은 Folane처럼 적습니다." }),
        el("li", { text: "만든 연결 옆 ••• → ‘API 토큰 복사’로 복사해 아래 칸에 붙여 넣습니다." })),
      el("label", { for: "ns-token", text: "API 토큰" }),
      el("div.row", {}, input, el("button.btn", { type: "button", onclick: () => api.open("tokens") }, iconEl("key"), "노션 연결 페이지 열기")),
      el("div.row.wrap", {}, check, state.replacing ? el("button.btn", { type: "button", text: "취소", onclick: () => { state.replacing = false; state.error = null; render(); } }) : null),
      el("div.hint", { text: `${where()} 노션 개인 액세스 토큰도 그대로 넣을 수 있습니다.` }));
    if (state.focusToken) { state.focusToken = false; setTimeout(() => { if (state.tab === "connect" && !state.busy) input.focus(); }, 0); }
  }
  if (state.error) box.append(el("div.err", { text: state.error }));
  if (state.message) box.append(el("div.ok", { text: state.message }));
  return box;
}

function destTab() {
  const st = state.st;
  const box = el("section.ai-fields.ns-box", {}, el("div.af-head", {}, iconEl("folder"), el("h2", { text: "보낼 곳" })));
  if (!st.connected) {
    box.append(el("p.af-note", { text: "먼저 노션 API 토큰을 넣어야 보낼 곳을 고를 수 있습니다." }),
      el("div.row", {}, el("button.btn.primary", { type: "button", text: "API 토큰 넣으러 가기", onclick: () => setTab("connect") })));
    return box;
  }
  if (st.parent) {
    const isDb = st.parent.kind === "database";
    box.append(
      el("div.ns-dest-now", {}, el("span.cn-dest-ic", { text: isDb ? "🗂" : "📄" }),
        el("div", {}, el("strong", { text: st.parent.title }), el("div.hint", { text: isDb ? "데이터베이스 · 논문마다 한 줄이 생기고 제목·저자·연도 같은 칸이 채워집니다." : "페이지 · 그 아래에 논문마다 새 페이지가 생깁니다." }))),
      el("div.row.wrap", {},
        el("button.btn", { type: "button", text: "노션에서 열기", onclick: () => api.open("page") }),
        el("button.btn", { type: "button", text: "보낼 곳 바꾸기", onclick: () => run(async () => { await api.clearParent(); return { ok: true }; }).then((ok) => { if (ok) findDests(); }) })));
  } else {
    const list = el("div.cn-dest-list", { role: "listbox", "aria-label": "노션 페이지와 데이터베이스" });
    if (!state.dests) list.append(el("p.cn-note", { text: "노션에서 찾는 중…" }));
    else if (state.searchError) list.append(el("p.cn-note", { text: state.searchError }));
    else if (!state.dests.length) list.append(el("p.cn-note", { text: "Folane 연결이 볼 수 있는 노션 페이지가 없습니다. 노션에서 인용을 모을 페이지를 열고 ••• → ‘더 보기’ → ‘연결 추가’에서 Folane을 고른 뒤 ‘다시 찾기’를 누르십시오." }));
    else for (const d of state.dests) {
      list.append(el("button.cn-dest", { type: "button", role: "option", "aria-selected": String(state.chosen?.id === d.id), onclick: () => { state.chosen = d; render(); } },
        el("span.cn-dest-ic", { text: d.icon || (d.kind === "database" ? "🗂" : "📄") }),
        el("span.cn-dest-t", { text: d.title }), el("small", { text: d.kind === "database" ? "데이터베이스" : "페이지" })));
    }
    const link = el("input", { type: "url", placeholder: "https://www.notion.so/…", spellcheck: "false", "aria-label": "노션 페이지 링크" });
    link.value = state.linkDraft;
    link.addEventListener("input", () => { state.linkDraft = link.value; });
    box.append(
      el("p.af-note", { text: "Folane 연결을 더한 노션 페이지만 아래에 보입니다. 페이지 안에 ‘Folane 문헌’ 데이터베이스를 만들면 자료마다 한 줄씩 제목·종류·저자·연도·학술지·DOI·읽은 날짜·상태·인용 수가 채워집니다. 보내기는 도구 › 인용 노트 › 내보내기에서 합니다." }),
      el("figure.cn-guide", {}, el("img", { src: "assets/notion-library.gif", alt: "도구의 인용 노트를 열어 내보내기에서 노션 Folane 문헌에 보내면 노션 표에 논문 한 줄과 색이 칠해진 인용이 생기고, 다시 보내면 새로 칠한 문장만 덧붙는 안내 그림" })),
      list,
      el("div.row.wrap", {},
        el("button.btn.primary", { type: "button", text: "이 곳으로 보내기", disabled: !state.chosen || state.busy, onclick: () => run(() => api.setParent(state.chosen.id), "보낼 곳을 정했습니다.") }),
        el("button.btn", { type: "button", text: "이 페이지 안에 ‘Folane 문헌’ 데이터베이스 만들기", disabled: state.chosen?.kind !== "page" || state.busy, onclick: () => run(() => api.createLibrary(state.chosen.id), "‘Folane 문헌’ 데이터베이스를 만들고 보낼 곳으로 정했습니다.") }),
        el("button.btn", { type: "button", text: "다시 찾기", onclick: findDests })),
      el("details.cn-more", { open: state.linkOpen, ontoggle: (e) => { state.linkOpen = e.currentTarget.open; } }, el("summary", { text: "목록에 없으면: 링크로 고르기" }),
        el("ol.cn-steps", {},
          el("li", { text: "노션에서 인용 노트를 모을 페이지(또는 데이터베이스)를 엽니다." }),
          el("li", { text: "오른쪽 위 ••• → ‘더 보기’ → ‘연결’ 그룹의 ‘연결 추가’에서 Folane 연결을 고릅니다. 개인 액세스 토큰이면 이 단계는 건너뜁니다." }),
          el("li", { text: "••• → ‘링크 복사’로 얻은 주소를 아래 칸에 붙여 넣습니다." })),
        el("div.row", {}, link, el("button.btn", { type: "button", text: "이 페이지로", disabled: state.busy, onclick: () => run(() => api.setParent(link.value), "보낼 곳을 정했습니다.") }))));
  }
  if (state.error) box.append(el("div.err", { text: state.error }));
  if (state.message) box.append(el("div.ok", { text: state.message }));
  return box;
}

function sendTab() {
  const check = (key, label, def = true) => {
    const input = el("input", { type: "checkbox", checked: store(key) === null ? def : store(key) !== "0" });
    input.addEventListener("change", () => store(key, input.checked ? "1" : "0"));
    return el("label.cn-check", {}, input, el("span", { text: label }));
  };
  return el("section.ai-team", {},
    el("h2", { text: "보내는 방식" }),
    el("p", { text: "문서에서 도구 → 인용 노트 → ‘노션으로’를 누르면, 그 PDF에 칠한 문장이 ‘(쪽) 인용문’으로 보낼 곳에 들어갑니다. 같은 논문을 다시 보내면 새로 칠한 문장만 덧붙이고, 노션에서 직접 고친 글은 그대로 둡니다." }),
    check("folane.citeMemos", "칠한 곳에 단 메모도 넣기"),
    check("folane.notionAI", "AI 설명도 보내기(표시에 단 AI 대화를 접기 블록으로)"),
    el("p", { text: "인용마다 ‘↗ Folane’ 링크가 붙어, 노션에서 누르면 이 문서의 그 쪽이 열립니다(이 기기에 Folane이 있을 때). 형광펜 색은 노션 글자 바탕색으로 옮깁니다." }));
}

function privacyTab() {
  return el("section.ai-team", {},
    el("h2", { text: "개인정보 보호 및 보안" }),
    el("div.ai-privacy", {}, iconEl("warning"), el("div", {},
      el("p", { text: `${where()} Folane 서버는 없어서, 토큰과 보내는 글은 이 기기에서 노션(api.notion.com)으로만 갑니다.` }))),
    el("p", { text: "노션에 가는 것: 서지 줄, 칠한 문장과 쪽 번호, 형광펜 색, 고른 경우 메모와 AI 대화, 논문 정보(제목·저자·연도·학술지·DOI)입니다." }),
    el("p", { text: "‘↗ Folane’ 링크에는 이 기기에서 그 PDF가 있는 위치와 문서 번호가 들어갑니다. 노션 페이지를 다른 사람과 나누면 그 사람도 이 위치를 볼 수 있습니다." }),
    el("p", { text: "API 토큰을 다른 사람에게 보내지 마십시오. 그 토큰으로 연결한 노션 페이지를 읽고 쓸 수 있습니다. 더 쓰지 않으려면 여기서 ‘연결 끊기’를 누르고, 노션 설정 → ‘연결’에서 그 연결도 지우십시오." }),
    el("div.row", {}, el("button.btn", { type: "button", onclick: () => api.open("tokens") }, iconEl("key"), "노션 연결 페이지 열기")));
}

function render() {
  const st = state.st;
  const now = st.connected
    ? el("div.as-now.on", {}, el("span.dot.on"), el("span", {}, "노션에 연결됨", st.parent ? el("span", {}, " · 보낼 곳 ", el("strong", { text: st.parent.title })) : " · 보낼 곳을 아직 고르지 않았습니다"))
    : el("div.as-now", {}, el("span.dot"), el("span", { text: "아직 노션에 연결하지 않았습니다. ‘API 토큰 연결’에서 넣으십시오." }));
  const nav = el("nav.as-nav", { "aria-label": "노션 설정 항목" },
    TABS.map(([id, label, icon]) => el(`button.as-tab${state.tab === id ? ".on" : ""}`, { type: "button", "aria-current": state.tab === id ? "page" : null, onclick: () => setTab(id) }, iconEl(icon), el("span", { text: label }))),
    el("div.as-grow"));
  const content = state.tab === "dest" ? destTab() : state.tab === "send" ? sendTab() : state.tab === "privacy" ? privacyTab() : connectTab();
  root.replaceChildren(
    el("header.as-head", {}, el("h1.ns-title", {}, mark(22), "노션 설정"), now),
    el("div.as-body", {}, nav, el("main.as-content", { tabindex: "-1" }, content)));
  if (state.anim) { content.classList.add("enter"); state.anim = false; }
  // 다시 그려 포커스가 사라졌으면 고른 항목 단추로 돌려놓는다(키보드로 쓰는 사람, agy 검수)
  if (document.activeElement === document.body && render.keyboard) root.querySelector(".as-tab.on")?.focus();
}
addEventListener("keydown", (e) => { if (e.key === "Tab") render.keyboard = true; });

await refresh();
if (state.tab === "dest" && state.st.connected && !state.st.parent) findDests();
