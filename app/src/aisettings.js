// AI 설정 창: 쓸 AI를 고르고, 키(또는 내 컴퓨터 AI 주소)를 넣어 연결을 확인하고, 모델을 고른다.
import { el, iconEl } from "./lib/util.js";
import { brandIcon } from "./lib/ai.js";

const root = document.getElementById("app");
const api = window.yeobaek.ai;
let ORDER = ["gemini", "openai", "anthropic", "xai", "chatgpt", "local"];
// 1.30(사용자 요청 “답하는 AI에서 API 방식과 로그인 방식 분리”): 목록을 연결 방식별로 묶는다
const GROUPS = [
  ["API 키로 쓰기", "쓴 만큼 각 회사에 요금이 나갑니다", ["gemini", "openai", "anthropic", "xai"]],
  ["구독 계정으로 로그인", "내 구독 플랜 사용량으로 답합니다", ["chatgpt"]],
  ["내 기기에서 쓰기", "키도 인터넷도 필요 없습니다", ["local"]],
];
const ICON = { gemini: "sparkle", openai: "chatSparkle", anthropic: "chatSparkle", xai: "chatSparkle", local: "pdf" };

const SAMPLE = "안녕하십니까. 이 목소리로 문서를 읽어 드립니다. 밑줄 친 대목도, 메모도 이렇게 들을 수 있습니다.";
let preview = null;
// 1.25 새 배치(사용자 요청 “AI 설정 창 디자인과 배치를 바꿔 줘, UI·UX를 신경 써”): 왼쪽 항목 목록 + 오른쪽 내용.
// ‘답하는 AI’는 AI를 한 줄씩 짧게 늘어놓고 고른 AI의 연결·모델·저장을 바로 옆에 둔다(전에는 카드 아래로 밀려 스크롤해야 보였다)
/** 웹사이트 개인정보 처리방침 4번 표와 같은 내용(2026-11-21 각 회사 공식 문서 확인) */
const PROVIDER_POLICIES = [
  ["Google Gemini · 무료 키", "보낸 내용과 답이 Google 제품 개선에 쓰일 수 있고 사람이 검토할 수 있습니다.", "Gemini API 추가 약관", "https://ai.google.dev/gemini-api/terms"],
  ["Google Gemini · 결제 연결 키", "제품 개선에 쓰지 않는다고 밝힙니다. 정책 위반 확인과 법적 의무를 위해 얼마 동안 기록할 수 있습니다.", "Gemini API 추가 약관", "https://ai.google.dev/gemini-api/terms"],
  ["OpenAI · API 키", "기본으로 학습에 쓰지 않습니다. 대시보드에서 직접 공유를 켜면 쓰일 수 있습니다.", "비즈니스 데이터 개인정보", "https://openai.com/business-data/"],
  ["OpenAI · ChatGPT 구독 로그인", "ChatGPT 설정의 ‘모두를 위한 모델 개선’을 끄면 새 대화가 학습에 쓰이지 않습니다.", "데이터 제어 FAQ", "https://help.openai.com/en/articles/7730893-data-controls-faq"],
  ["Anthropic Claude · API 키", "API로 받은 내용으로 모델을 학습시키지 않는다고 밝힙니다.", "상업용 약관", "https://www.anthropic.com/legal/commercial-terms"],
  ["xAI Grok · API 키", "명시적 허락 없이는 학습에 쓰지 않고, 남용 확인을 위해 기본 30일 보관한 뒤 지운다고 밝힙니다.", "API 보안 FAQ", "https://docs.x.ai/docs/resources/faq-api/security"],
];
const PRIVACY_URL = "https://peanutjes.github.io/folane-website/privacy.html";
const TABS = [["connect", "답하는 AI", "chatSparkle"], ["local", "내 컴퓨터 AI", "desktop"], ["speech", "소리로 읽기", "speaker"], ["translate", "고른 글 번역", "translate"], ["team", "여러 AI 함께 쓰기", "sparkle"], ["privacy", "개인정보 보호 및 보안", "warning"]];
const savedTab = (() => { try { return localStorage.getItem("folane.aiTab"); } catch { return null; } })();
const state = { tab: TABS.some(([id]) => id === savedTab) ? savedTab : "connect", speech: null, status: null, chosen: null, models: null, recommended: null, descriptions: {}, model: null, checking: false, message: null, error: null, key: "", base: "" };
let keyTimer = null;

const info = await window.yeobaek.info();
document.documentElement.classList.add(`platform-${info.platform}`);
// 휴대폰·태블릿에서는 LM Studio·Ollama를 돌릴 수 없어서 ‘내 컴퓨터 AI’를 보이지 않는다(2026-11-02 사용자 요청)
if (info.platform === "android") ORDER = ORDER.filter((id) => id !== "local");
// 휴대폰은 내 컴퓨터 AI를 받을 수 없어 그 칸을 뺀다(1.26.1)
if (info.platform === "android") TABS.splice(TABS.findIndex(([id]) => id === "local"), 1);
// AI 준비의 ‘키 넣기’로 열면 그 회사가 골라진 채로(aisettings.html?provider=openai)
const asked = new URLSearchParams(location.search).get("provider");
if (ORDER.includes(asked)) { state.chosen = asked; state.tab = "connect"; }
// 바뀐 점의 ‘직접 보기’(1.25): 그 자리(AI 줄·항목)에 움직이는 테두리
function applySpot(spot) {
  if (!spot) return;
  if (TABS.some(([id]) => id === spot)) { state.tab = spot; state.spot = `tab:${spot}`; }
  else { state.tab = "connect"; state.chosen = spot; state.spot = `ai:${spot}`; }
  state.anim = true;
  clearTimeout(state.spotTimer);
  state.spotTimer = setTimeout(() => { state.spot = null; document.querySelectorAll(".spot").forEach((n) => n.classList.remove("spot")); document.querySelector(".spot-tag")?.remove(); }, 7000);
}
applySpot(new URLSearchParams(location.search).get("spot"));
if (new URLSearchParams(location.search).get("tab") === "local") state.tab = "local";
window.yeobaek.on("ai:tab", (tab) => { if (state.status && TABS.some(([id]) => id === tab)) setTab(tab); });
window.yeobaek.on("ai:spot", (spot) => { if (!state.status) return; applySpot(spot); pick(state.chosen); });
window.yeobaek.on("ai:pick", (provider) => { if (state.status && ORDER.includes(provider)) { state.tab = "connect"; pick(provider); } });
function setTab(id) { if (state.tab !== id) state.anim = true; state.tab = id; try { localStorage.setItem("folane.aiTab", id); } catch { /* 이번만 */ } render(); }
/** AI마다 한 줄 상태 */
function lineOf(v) {
  if (v.signIn) return v.account?.signedIn ? (v.account.sharing ? `로그인됨 · ${v.account.email ?? "ChatGPT"}` : "로그인됨 · 플랜 사용 허락 전") : "로그인 전";
  if (v.needsKey) return v.hasKey ? `키 저장됨${v.model ? ` · ${v.model}` : ""}` : "키 없음";
  return v.model ? `모델: ${v.model}` : "아직 확인 전";
}
const connected = (v) => (v.signIn ? !!(v.account?.signedIn && v.account?.sharing) : v.needsKey ? v.hasKey : !!v.model);
// AI 준비에서 모델을 받거나 앱을 이으면 ‘쓰는 중’을 새로 그린다
window.yeobaek.on("ai:changed", async () => { if (!state.status) return; state.status = await api.status(); const sp = await api.speechSettings?.(); if (sp?.ok) state.speech = sp.value; render(); });

async function load() {
  state.status = await api.status();
  // ChatGPT 구독 로그인은 데스크톱(맥·윈도우)에만 있다
  ORDER = ORDER.filter((id) => state.status.providers[id]);
  const sp = await api.speechSettings?.();
  state.speech = sp?.ok ? sp.value : null;
  state.tr = await window.yeobaek.translate?.settings?.().catch(() => null);
  state.chosen ??= ORDER.includes(state.status.provider) ? state.status.provider : "gemini";
  state.base = state.status.localBase;
  pick(state.chosen, true);
}

function pick(provider, keepMessage = false) {
  if (state.chosen !== provider) state.detailAnim = true;
  state.chosen = provider;
  const p = state.status.providers[provider];
  state.models = p.model ? [p.model] : null;
  state.model = p.model;
  state.recommended = null;
  state.descriptions = {};
  state.key = "";
  if (!keepMessage) { state.message = null; state.error = null; }
  state.checkedLocal = false;
  render();
  // AI 준비에서 받은 모델을 쓰는 중이면 LM Studio 주소로 저절로 묻지 않는다(‘연결 확인’을 누르면 그쪽으로 바뀐다)
  if (provider === "local" && state.status.builtin) return;
  // ChatGPT 구독은 로그인하고 플랜 사용을 허락했을 때만 모델 목록을 불러온다
  if (p.signIn) { if (p.account?.signedIn && p.account?.sharing) check(); return; }
  // 키가 이미 있거나(내 컴퓨터 AI는 키가 필요 없다) 하면 바로 모델 목록을 불러온다
  if (!p.needsKey || p.hasKey) check();
}

async function check() {
  const p = state.chosen;
  state.checking = true;
  state.error = null;
  state.message = null;
  render();
  let r;
  try {
    r = await api.models(p, state.key || undefined, p === "local" ? state.base : undefined);
  } catch (err) {
    r = { ok: false, error: `연결을 확인하지 못했습니다. ${err?.message ?? err}` };
  }
  state.checking = false;
  if (!r.ok) { state.error = r.error; render(); return; }
  state.models = r.value.models;
  state.recommended = r.value.recommended;
  state.descriptions = r.value.descriptions ?? {};
  state.model = state.models.includes(state.model) ? state.model : r.value.recommended;
  if (p === "local") state.checkedLocal = true;
  state.message = `연결됐습니다. 모델 ${r.value.models.length}개를 찾았습니다.`;
  render();
}

async function saveChoice() {
  const p = state.chosen;
  // 받은 모델을 쓰는 중에 주소 확인 없이 저장하면 받은 모델을 그대로 쓴다(주소로 바꾸지 않는다)
  if (p === "local" && state.status.builtin && !state.checkedLocal) {
    state.message = `이제 ${state.status.label}로 답합니다.`;
    render();
    return;
  }
  const values = { provider: p, model: state.model };
  if (state.key) values.key = state.key;
  if (p === "local") values.localBase = state.base;
  let r;
  try { r = await api.save(values); } catch (err) { r = { ok: false, error: `저장하지 못했습니다. ${err?.message ?? err}` }; }
  if (!r.ok) { state.error = r.error; render(); return; }
  state.status = r.value;
  state.key = "";
  state.message = `이제 ${r.value.label}로 답합니다.`;
  render();
}

/** ChatGPT 구독으로 로그인(1.25): 브라우저에서 OpenAI 로그인 화면이 열리고, 끝나면 이 창으로 돌아온다 */
async function chatgptSignIn(reconsent = false) {
  state.signingIn = true;
  state.error = null;
  state.message = "브라우저에서 ChatGPT 로그인 화면을 열었습니다. 로그인하고 Folane이 플랜을 쓰도록 허락하십시오.";
  render();
  const r = await api.chatgptSignIn({ reconsent }).catch((err) => ({ ok: false, error: String(err?.message ?? err) }));
  state.signingIn = false;
  if (!r.ok) { state.message = null; state.error = r.error; render(); return; }
  state.status = r.value.status;
  const acc = r.value.account;
  state.message = acc.sharing ? `${acc.email ?? "ChatGPT 계정"}으로 로그인했습니다. 모델을 고르고 저장하십시오.` : null;
  if (!acc.sharing) state.error = "로그인은 됐지만 Folane이 ChatGPT 플랜을 쓰도록 허락하지 않았습니다. ‘플랜 사용 허락하기’를 눌러 다시 허락하십시오.";
  pick("chatgpt", true);
}

async function chatgptSignOut() {
  const r = await api.chatgptSignOut();
  if (r.ok) { state.status = r.value.status; state.message = "ChatGPT에서 로그아웃했습니다. 이 기기의 로그인 정보를 지웠습니다."; state.models = null; pick("chatgpt", true); }
}

async function clearKey() {
  const r = await api.save({ provider: state.chosen, key: "" });
  if (r.ok) { state.status = r.value; state.message = "이 기기에서 키를 지웠습니다."; pick(state.chosen, true); }
}

function render() {
  const st = state.status;
  const p = st.providers[state.chosen];
  const card = (id) => {
    const v = st.providers[id];
    const using = st.provider === id && st.ready;
    return el(`button.ai-card${id === state.chosen ? ".on" : ""}`, { type: "button", role: "option", "aria-selected": String(id === state.chosen), onclick: () => pick(id) },
      brandIcon(id),
      el("span.ai-card-text", {}, el("span.name", { text: v.label }), el("span.state", { text: lineOf(v) })),
      using ? el("span.badge", { text: "쓰는 중" }) : el(`span.dot${connected(v) ? ".on" : ""}`, { title: connected(v) ? "연결됨" : "연결 전" }));
  };
  const cards = el("div.ai-cards", { role: "listbox", "aria-label": "답하는 AI" }, GROUPS.map(([title, sub, ids]) => {
    const here = ids.filter((id) => ORDER.includes(id));
    if (!here.length) return null;
    return el("div.ai-group", { role: "group", "aria-label": title }, el("div.ai-group-head", {}, el("span.ai-group-title", { text: title }), el("span.ai-group-sub", { text: sub })), here.map(card));
  }));
  const fields = el("div.ai-fields");
  fields.append(el("div.af-head", {}, brandIcon(state.chosen), el("h2", { text: p.label }), st.provider === state.chosen && st.ready ? el("span.badge", { text: "쓰는 중" }) : null),
    el("p.af-note", { text: p.note }));
  if (p.signIn) {
    const acc = p.account ?? {};
    if (!acc.signedIn) {
      // OpenAI 안내: 단추 이름은 ‘Continue with ChatGPT’, 다른 로그인 방법과 비슷한 크기로
      fields.append(
        el("div.row", {}, el(`button.btn.siwc${state.signingIn ? ".busy" : ""}`, { type: "button", disabled: state.signingIn, onclick: () => chatgptSignIn(false) }, state.signingIn ? el("span.spin", { "aria-hidden": "true" }) : el("img.siwc-logo", { src: "assets/chatgpt-logo-white.svg", alt: "", width: 18, height: 18 }), state.signingIn ? "브라우저에서 로그인하는 중…" : "Continue with ChatGPT"),
          state.signingIn ? el("button.link-btn", { type: "button", text: "멈추기", onclick: () => api.chatgptCancel() }) : null),
        el("div.hint", { text: "기본 브라우저에서 OpenAI 로그인 화면이 열립니다. Folane은 비밀번호를 받지 않고, 허락받은 연결 정보만 이 기기에 암호화해 둡니다. ChatGPT Plus·Pro 등 플랜 사용량으로 답을 받고, 한도를 다 쓰면 멈춥니다(유료 API로 넘기지 않습니다). 소리로 읽기의 AI 목소리는 이 연결로 만들 수 없습니다." }));
    } else {
      fields.append(el("div.siwc-on", {}, brandIcon("openai"),
        el("div", {}, el("strong", { text: acc.sharing ? "ChatGPT 플랜으로 쓰는 중" : "로그인됨 · 플랜 사용 허락 전" }), el("div.hint", { text: [acc.name, acc.email].filter(Boolean).join(" · ") || "ChatGPT 계정" })),
        el("button.link-btn", { type: "button", text: "사용량 보기", title: "chatgpt.com 설정의 사용량 쪽을 엽니다", onclick: () => api.chatgptUsage() }),
        acc.sharing ? null : el("button.btn", { type: "button", onclick: () => chatgptSignIn(true) }, "플랜 사용 허락하기"),
        el("button.link-btn", { type: "button", text: "로그아웃", onclick: chatgptSignOut })));
    }
  } else if (p.needsKey) {
    const input = el("input", { type: "password", value: state.key, placeholder: p.hasKey ? "저장된 키가 있습니다 (바꾸려면 새 키를 붙여 넣기)" : `${p.label} API 키 붙여 넣기`, autocomplete: "off", spellcheck: "false", "aria-label": "API 키" });
    // 키를 붙여 넣는 동안은 다시 그리지 않고(입력 칸 포커스 유지) 단추만 살린다
    input.addEventListener("input", () => {
      state.key = input.value.trim();
      syncButtons();
      // 새 키를 붙여 넣으면 잠깐 뒤 저절로 모델 목록을 불러온다(‘연결 확인’을 따로 안 눌러도)
      clearTimeout(keyTimer);
      if (state.key.length >= 20) keyTimer = setTimeout(() => { if (!state.checking) check(); }, 700);
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !checkBtn.disabled) check(); });
    fields.append(el("label", { text: "API 키" }),
      el("div.row", {}, input, el("button.btn", { type: "button", onclick: () => api.openKeyPage(state.chosen) }, iconEl("key"), "키 받으러 가기")));
  } else {
    if (st.builtin) fields.append(el("div.hint", { text: `AI 준비에서 받은 모델(${st.builtin})을 쓰는 중입니다. 아래에서 LM Studio·Ollama 주소로 연결 확인을 하면 그쪽으로 바뀝니다.` }));
    const input = el("input", { type: "text", value: state.base, spellcheck: "false", "aria-label": "내 컴퓨터 AI 주소" });
    input.addEventListener("input", () => { state.base = input.value.trim(); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !checkBtn.disabled) check(); });
    fields.append(el("label", { text: "내 컴퓨터 AI 주소 (OpenAI 호환)" }), input,
      el("div.hint", { text: "LM Studio: http://localhost:1234/v1 · Ollama: http://localhost:11434/v1" }));
  }
  const checkBtn = el("button.btn", { type: "button", onclick: check }, state.checking ? "확인하는 중…" : "연결 확인");
  if (!p.signIn || p.account?.sharing) fields.append(el("div.row", {}, checkBtn));
  if (state.models) {
    const label = (m) => `${m}${m === state.recommended ? " (추천)" : ""}${state.descriptions[m] ? ` — ${state.descriptions[m]}` : ""}`;
    const select = el("select", { "aria-label": "모델" }, state.models.map((m) => el("option", { value: m, text: label(m), selected: m === state.model })));
    const note = el("div.hint", { text: state.descriptions[state.model] ?? "" });
    select.addEventListener("change", () => { state.model = select.value; note.textContent = state.descriptions[select.value] ?? ""; });
    fields.append(el("label", { text: "모델" }), select, note);
  }
  const saveBtn = el("button.btn.primary", { type: "button", onclick: saveChoice }, "저장하고 이 AI 쓰기");
  if (state.error) fields.append(el("div.err", { text: state.error }));
  if (state.message) fields.append(el("div.ok", { text: state.message }));
  fields.append(el("div.row.end", {},
    p.needsKey && p.hasKey ? el("button.link-btn", { type: "button", text: "이 기기에서 키 지우기", onclick: clearKey }) : el("span"),
    saveBtn));
  function syncButtons() {
    const noKey = (p.needsKey && !p.hasKey && !state.key) || (p.signIn && !p.account?.sharing);
    checkBtn.disabled = state.checking || noKey;
    saveBtn.disabled = !state.model || noKey;
  }
  syncButtons();
  // 맨 위: 지금 쓰는 AI(늘 보인다)
  const now = st.ready
    ? el("div.as-now.on", {}, el("span.dot.on"), el("span", {}, "지금 답하는 AI ", el("strong", { text: st.label })))
    : el("div.as-now", {}, el("span.dot"), el("span", { text: "아직 답할 AI를 고르지 않았습니다. ‘답하는 AI’에서 하나를 연결하십시오." }));
  const nav = el("nav.as-nav", { "aria-label": "AI 설정 항목" },
    TABS.map(([id, label, icon]) => el(`button.as-tab${state.tab === id ? ".on" : ""}`, { type: "button", "aria-current": state.tab === id ? "page" : null, onclick: () => setTab(id) }, iconEl(icon), el("span", { text: label }))),
    el("div.as-grow"));
  const privacy = el("section.ai-team", {},
    el("h2", { text: "개인정보 보호 및 보안" }),
    el("p", { text: "글을 고르고 ✦를 누르면 이 문서 문맥에 맞춰 설명하고, 툴바의 AI 단추로 문서에 대해 물어볼 수 있습니다." }),
    el("div.ai-privacy", {}, iconEl("warning"), el("div", {},
      el("p", { text: "AI를 쓰면 고른 말과 그 앞뒤 본문(인공지능에 물어보기 칸에서는 고른 범위의 본문)이 고른 인공지능 서비스 회사(Google·OpenAI·Anthropic·xAI)로 보내집니다. 내 컴퓨터 AI는 이 컴퓨터 밖으로 나가지 않습니다." }),
      el("p", { text: "키와 ChatGPT 로그인 정보는 이 기기에만 암호화해 둡니다. 앱을 다른 사람에게 줘도 함께 가지 않습니다. Folane은 ChatGPT 비밀번호를 받지 않습니다." }))),
    // 회사마다 보낸 내용을 학습·보관에 쓰는지와 그 출처(1.35.9, 사용자 “각 플랫폼사의 수집 방식이 나온 출처가 하이퍼링크로”)
    el("div.ai-policies", {},
      el("h3", { text: "회사마다 보낸 내용을 다루는 방식" }),
      ...PROVIDER_POLICIES.map(([name, text, source, url]) => el("div.ai-policy", {},
        el("b", { text: name }), el("p", { text }),
        el("a", { href: url, text: `출처: ${source}`, title: url, onclick: (e) => { e.preventDefault(); window.yeobaek.openExternal(url); } }))),
      el("p.note", { text: "2026년 11월 21일 각 회사 공식 문서에서 확인한 내용을 줄인 것입니다. 언제든 바뀔 수 있으니 링크한 원문을 확인하십시오." }),
      el("a", { href: PRIVACY_URL, text: "Folane 개인정보 처리방침", onclick: (e) => { e.preventDefault(); window.yeobaek.openExternal(PRIVACY_URL); } })));
  const content = state.tab === "speech" ? speechSection()
    : state.tab === "translate" ? translateSection()
    : state.tab === "team" ? teamSection()
    : state.tab === "privacy" ? privacy
    : state.tab === "local" ? localSection()
    : el("div.as-connect", {}, cards, fields);
  root.replaceChildren(
    el("header.as-head", {}, el("h1", { text: "AI 설정" }), now),
    el("div.as-body", {}, nav, el("main.as-content", { tabindex: "-1" }, content)));
  // 반응(1.25, 사용자 “누르면 반응하는 효과”): 항목을 바꾸면 내용이 부드럽게 들어오고, AI를 바꾸면 오른쪽 칸이 바뀌는 게 보이게
  if (state.anim) { content.classList.add("enter"); state.anim = false; }
  if (state.detailAnim && state.tab === "connect") { fields.classList.add("enter"); state.detailAnim = false; }
  placeLocal();
  // 짚어 보여 주기: 움직이는 테두리 + ‘여기예요’ 꼬리표
  if (state.spot) {
    // 짚은 항목에 있을 때만(다른 칸으로 옮기면 꼬리표가 따라가지 않게)
    const spotTab = state.spot.startsWith("tab:") ? state.spot.slice(4) : "connect";
    const target = spotTab !== state.tab ? null : state.spot.startsWith("tab:") ? root.querySelector(`.as-tab.on`) : root.querySelector(".ai-card.on");
    const also = state.spot.startsWith("ai:") && target ? fields : null;
    for (const n of [target, also]) n?.classList.add("spot");
    if (target && !document.querySelector(".spot-tag")) {
      const tag = el("div.spot-tag", { text: "새로 바뀐 곳입니다" });
      target.append(tag);
    }
  }
}

/**
 * 내 컴퓨터 AI(1.26.1, 사용자 “AI 준비 창을 AI 설정 창에 통합해서, 로컬 AI 받기·컴퓨터 성능 점검이 되게”).
 * AI 준비 화면(ai-setup.html)을 그대로 끼워 넣는다(embed=1: 머리·바닥·클라우드 갈래를 뺀 모양). 칸을 오갈 때 받기가 끊기지 않게
 * 끼워 넣은 화면은 한 번만 만들어 본문 밖(body)에 두고, 이 칸이 보일 때 그 자리에 겹쳐 놓는다(옮기면 다시 읽혀 받기가 끊긴다)
 */
let localHost = null;
function localSection() {
  return el("section.as-local", {},
    el("h2", { text: "내 컴퓨터 AI" }),
    el("p.as-local-lead", { text: "이 컴퓨터의 칩·메모리·저장 공간을 살펴 돌릴 수 있는 AI 모델을 골라 줍니다. 받으면 인터넷 없이 무료로 쓰고, 고른 글이 이 컴퓨터 밖으로 나가지 않습니다. LM Studio·Ollama를 쓰고 있다면 ‘이미 있는 AI 앱 연결’에서 잇습니다." }),
    el("div.as-local-slot"));
}
function placeLocal() {
  const slot = root.querySelector(".as-local-slot");
  if (!slot) { if (localHost) localHost.style.display = "none"; return; }
  if (!localHost) {
    localHost = el("div.as-local-host", {}, el("iframe", { src: `ai-setup.html?embed=1&platform=${info.platform}&from=settings`, title: "내 컴퓨터 AI 받기" }));
    document.body.append(localHost);
    new ResizeObserver(() => placeLocal()).observe(document.body);
    root.addEventListener("scroll", () => placeLocal(), true);
  }
  const r = slot.getBoundingClientRect();
  const main = root.querySelector(".as-content").getBoundingClientRect();
  const top = Math.max(r.top, main.top);
  Object.assign(localHost.style, { display: "block", left: `${r.left}px`, top: `${top}px`, width: `${r.width}px`, height: `${Math.max(200, main.bottom - top - 12)}px` });
}

/** 고른 글·밑줄 번역 언어(1.16): 기본 한국어. 글이 이미 그 말이면 영어로(영어로 골랐으면 한국어로) 옮긴다 */
function translateSection() {
  const t = state.tr;
  if (!t) return null;
  const select = el("select", { "aria-label": "고른 글 번역 언어" }, t.langs.map((l) => el("option", { value: l.code, text: l.name, selected: l.code === t.selTarget })));
  select.addEventListener("change", async () => { state.tr = await window.yeobaek.translate.saveSettings({ selTarget: select.value }); state.tr.langs = t.langs; render(); });
  return el("section.ai-team", {},
    el("h2", { text: "고른 글 번역" }),
    el("p", { text: "글을 고르거나 밑줄을 긋고 막대의 번역 단추를 누르면 이 말로 옮깁니다. 글이 이미 이 말이면 영어로(영어로 골랐으면 한국어로) 옮깁니다. 메모 카드의 ‘→ 한국어’ 칸에서도 바꿀 수 있습니다. 문서 전체 번역의 언어는 번역 창에서 따로 고릅니다." }),
    el("div.row", {}, el("span", { text: "번역할 말 " }), select));
}

/** 소리로 읽기 목소리(1.15): 기기 목소리·Gemini·ChatGPT 가운데 고르고 요금을 보여 준다. Claude는 목소리 기능이 없다 */
function speechSection() {
  const sp = state.speech;
  const st0 = state.status;
  if (!sp) return null;
  const save = async (values) => {
    const r = await api.saveSpeech(values);
    if (r.ok) { state.speech = r.value; state.speechError = null; render(); }
  };
  const won = (usd) => Math.round(usd * sp.wonPerUSD);
  const options = ["device", "gemini", "openai", "anthropic"].map((id) => {
    const e = sp.engines[id];
    const on = sp.engine === id;
    const input = el("input", { type: "radio", name: "speech-engine", value: id, checked: on, disabled: !!e.unavailable || (!e.ready && id !== "device") });
    input.addEventListener("change", () => save({ engine: id, voice: null, model: null }));
    const cheapest = e.models ? Math.min(...e.models.map((m) => m.perMinuteUSD)) : 0;
    const price = id === "device" ? "무료" : e.unavailable ? "쓸 수 없음" : `1분 약 ${won(cheapest)}원부터${e.models.some((m) => m.free) ? " · 무료 키 한도 안에서는 무료" : ""}`;
    const why = e.unavailable ? null : !e.ready && id !== "device" ? el("button.link-btn", { type: "button", text: `${id === "gemini" ? "Gemini" : "ChatGPT"} 키 넣으러 가기`, onclick: () => pick(id) }) : null;
    return el(`label.sp-option${on ? ".on" : ""}${input.disabled ? ".off" : ""}`, {},
      input,
      id === "device" ? iconEl("speaker") : brandIcon(id),
      el("div", {},
        el("div.sp-head", {}, el("span.sp-name", { text: e.label }), el("span.sp-price", { text: price })),
        el("div.sp-note", { text: e.note }), why));
  });
  const eng = sp.engines[sp.engine];
  // 모델(1.16)·목소리: 모델마다 값이 다르고, 고른 모델이 낼 수 있는 목소리만 보인다
  const voiceRow = sp.engine !== "device" ? (() => {
    const model = el("select", { "aria-label": "목소리 모델" }, eng.models.map((m) => el("option", { value: m.id, text: `${m.label} — 1분 약 ${won(m.perMinuteUSD)}원`, selected: m.id === sp.model })));
    model.addEventListener("change", () => save({ model: model.value, voice: null }));
    const select = el("select", { "aria-label": "목소리" }, sp.voices.map((v) => el("option", { value: v.id, text: v.label, selected: v.id === sp.voice })));
    select.addEventListener("change", () => save({ voice: select.value }));
    return el("div.sp-pick", {},
      el("label", {}, el("span", { text: "모델" }), model),
      el("label", {}, el("span", { text: "목소리" }), select),
      el("div.sp-now", { text: `지금 고른 것: ${sp.price}` }));
  })() : null;
  const listen = el("button.btn", { type: "button", onclick: async () => {
    preview?.pause(); speechSynthesis.cancel();
    if (sp.engine === "device") { const u = new SpeechSynthesisUtterance(SAMPLE); u.lang = "ko-KR"; speechSynthesis.speak(u); return; }
    listen.disabled = true; listen.textContent = "목소리 받는 중…";
    const r = await api.synthesize(SAMPLE, { engine: sp.engine, voice: sp.voice, model: sp.model });
    listen.disabled = false; listen.textContent = "미리 듣기";
    if (!r.ok) { state.speechError = r.error; render(); return; }
    preview = new Audio(`data:${r.value.mime};base64,${r.value.data}`);
    preview.play().catch((err) => { state.speechError = `소리를 틀지 못했습니다. ${err?.message ?? err}`; render(); });
  } }, "미리 듣기");
  return el("section.ai-team.sp", {},
    el("h2", { text: "소리로 읽기 목소리" }),
    el("p", { text: "‘이 쪽 소리로 읽기’, 막대의 스피커 단추, 메모 읽기에 쓸 목소리입니다. AI 목소리는 사람이 읽듯 자연스럽지만 글을 그 회사로 보내고, 유료 키는 읽은 길이만큼 요금이 나갑니다. AI 목소리가 안 되면(한도·인터넷) 남은 글은 기기 목소리로 읽습니다." }),
    st0.providers.chatgpt ? el("p.sp-foot", { text: "‘ChatGPT 구독 (로그인)’으로는 목소리를 만들 수 없습니다. OpenAI가 다른 앱에 글 답변만 열어 두었기 때문입니다. ChatGPT 목소리는 OpenAI API 키가 있어야 하고, 무료로 쓰려면 기기 목소리나 Gemini 무료 키를 고르십시오." }) : null,
    el("div.sp-options", {}, options),
    voiceRow,
    el("div.row", {}, listen),
    state.speechError ? el("div.err", { text: state.speechError }) : null,
    el("p.sp-foot", { text: `요금은 ${sp.checked} 기준 각 회사 공개 가격을 1달러 ${sp.wonPerUSD.toLocaleString("ko-KR")}원으로 셈한 값입니다. 한국어는 1분에 300자 남짓 읽어서, 한 쪽(약 2분)을 읽으면 추천 모델로 Gemini 약 ${won(sp.engines.gemini.models[0].perMinuteUSD * 2)}원, ChatGPT 약 ${won(sp.engines.openai.models[0].perMinuteUSD * 2)}원입니다. ‘파일로 저장…’도 고른 목소리로 만듭니다.` }));
}

/** 여러 AI 함께 쓰기(1.12): 키·모델을 넣은 AI 가운데 함께 쓸 것을 고르고, 답을 합칠지와 정리 맡을 AI를 정한다 */
function teamSection() {
  const st = state.status;
  const t = st.team ?? { members: [], chosen: null, editor: null, merge: false };
  const ready = st.readyIds ?? [];
  // 저장된 목록과 같은 규칙: 고른 적이 없으면(null) 준비된 AI 모두
  const chosen = new Set(Array.isArray(t.chosen) ? t.chosen : ready);
  const save = async (values) => {
    const r = await api.saveTeam(values);
    if (r.ok) { state.status = r.value; render(); }
  };
  const boxes = ORDER.map((id) => {
    const ok = ready.includes(id);
    const input = el("input", { type: "checkbox", checked: ok && chosen.has(id), disabled: !ok });
    input.addEventListener("change", () => {
      const next = ORDER.filter((x) => ready.includes(x) && (x === id ? input.checked : chosen.has(x)));
      save({ members: next });
    });
    if (ok) return el("label", {}, input, st.providers[id].short);
    // 1.26: 왜 못 고르는지와 고치러 가는 단추(전에는 흐린 글씨만 있어 ChatGPT 구독이 왜 꺼졌는지 알 수 없었다)
    const v = st.providers[id];
    const why = v.signIn ? (v.account?.signedIn ? "플랜 사용 허락 필요" : "로그인 필요") : v.needsKey && !v.hasKey ? "키 필요" : "모델 필요";
    return el("label.off", { title: `${why} · 눌러서 연결하러 갑니다` }, input, st.providers[id].short,
      el("button.linkish", { type: "button", text: why, onclick: (e) => { e.preventDefault(); state.tab = "connect"; state.anim = true; pick(id); } }));
  });
  const members = t.members;
  const merge = el("input", { type: "checkbox", checked: t.merge, disabled: members.length < 2 });
  merge.addEventListener("change", () => save({ merge: merge.checked, members: members.length ? members : ready }));
  const editor = el("select", { "aria-label": "정리 맡을 AI", disabled: members.length < 2 }, members.map((id) => el("option", { value: id, text: st.providers[id].short, selected: id === t.editor })));
  editor.addEventListener("change", () => save({ editor: editor.value }));
  return el("section.ai-team", {},
    el("h2", { text: "여러 AI 함께 쓰기" }),
    el("p", { text: ready.length >= 2
      ? "키를 넣은 AI를 여럿 골라 함께 쓸 수 있습니다. 문서 번역은 번역 창에서 AI마다 쪽을 나눠 맡기고, 아래를 켜면 설명·풀이·질문·고른 글 번역도 모두에게 물은 뒤 한 AI가 답들을 대조해 좋은 표현만 골라 하나로 정리합니다."
      : "AI를 둘 넘게 연결하면(키와 모델 저장) 여기서 함께 쓸 수 있습니다. 문서 번역을 쪽마다 나눠 맡기거나, 여러 AI의 답을 합쳐 더 나은 답을 받을 수 있습니다." }),
    el("div.members", {}, boxes),
    el("label", {}, merge, "설명·풀이·질문에 함께 쓴 AI의 답을 합치기"),
    el("div.row", {}, el("span", { text: "정리 맡을 AI " }), editor),
    el("p", { text: "함께 물으면 고른 AI 수만큼 요청이 나가서 유료 AI는 그만큼 요금이 늘고, 답도 조금 늦게 옵니다." }),
    teamHow(st, t, ready));
}

/**
 * 함께 쓰는 원리(1.38.2, 사용자 “여러 AI 쓸 때 밑에 원리를 설명해 주면 좋겠음… 인터랙티브하게”).
 * 고른 AI가 줄마다 보이고 ‘질문 보내 보기’를 누르면 보내기 → 따로 답하기 → 견주기 → 답 하나를 차례로 보여 준다.
 * 실제로 묻지 않는 보기다(요금 없음). 설명은 ai.js askAuto·mergeNote가 실제로 하는 일만 적는다
 */
let howTimer = null;
function teamHow(st, t, ready) {
  clearTimeout(howTimer);
  const short = (id) => st.providers[id]?.short ?? id;
  const lanes = t.members.length >= 2 ? t.members : ready.length >= 2 ? ready : null;
  const editor = lanes ? (lanes.includes(t.editor) ? t.editor : lanes[0]) : null;
  const names = lanes ? lanes.map(short) : ["AI 1", "AI 2"];
  const ed = editor ? short(editor) : "정리 맡은 AI";
  const joined = names.length > 1 ? `${names.slice(0, -1).join("·")}와 ${names[names.length - 1]}` : names[0];
  const lead = !lanes ? "AI를 둘 넘게 연결해 고르면 아래처럼 함께 답합니다."
    : !t.merge ? `지금은 답을 합치지 않아서 ${short(st.provider) || ed} 하나만 답합니다. 위에서 답을 합치기를 켜면 아래처럼 바뀝니다.`
    : `질문 하나를 ${joined}에 동시에 따로 보냅니다. 답이 다 오면 ${ed}가 답들을 대조해 맞는 내용과 좋은 표현만 골라 답 하나로 다시 씁니다.`;
  const STEPS = [
    ["보내기", "같은 질문과 본문을 고른 AI마다 따로 보냅니다. 차례를 기다리지 않고 한꺼번에 보내므로, 기다리는 시간은 가장 늦게 답하는 AI 하나만큼입니다."],
    ["따로 답하기", "AI마다 서로의 답을 보지 않고 씁니다. 그래서 같은 질문에도 설명하는 방식과 예시가 다르게 나옵니다. 한 AI가 본문에 없는 연도나 이름을 지어내면 다른 답과 어긋나 정리 단계에서 걸러집니다."],
    ["대조·정리", `${ed}가 답들을 문장 단위로 맞대어 봅니다. 같은 내용을 다르게 쓴 곳은 더 정확하고 알기 쉬운 표현을 고르고, 한 답에만 있는 좋은 설명·예시는 살립니다. 겹치는 말은 한 번만 씁니다. 답끼리 어긋나면 본문에 근거가 있는 쪽을 따르고, 근거가 없으면 확실하지 않다고 적습니다.`],
    ["답 하나", "화면에는 정리한 답 하나만 나옵니다. 답 아래 모델 이름 옆에 함께 답한 AI가 적힙니다."],
  ];
  const lane = (name, k) => el("div.th-lane", { style: { "--d": `${0.9 + ((k * 37) % 5) * 0.22}s` } },
    el("span.th-name", { text: name }), el("span.th-bar", {}, el("i")), el("span.th-done", { text: "답 도착" }));
  const diagram = el("div.th-diagram", { "data-step": "0", "aria-hidden": "true" },
    el("div.th-node.th-q", {}, el("b", { text: "내 질문" })),
    el("div.th-arrow"),
    el("div.th-lanes", {}, names.map(lane)),
    el("div.th-arrow"),
    el("div.th-node.th-ed", {}, el("b", { text: ed }), el("small", { text: "대조하여 좋은 표현 정리" })),
    el("div.th-arrow"),
    el("div.th-node.th-ans", {}, el("b", { text: "답 하나" })));
  const say = el("p.th-say", { role: "status" });
  const tabs = el("div.th-steps", { role: "tablist", "aria-label": "함께 답하는 순서" });
  const show = (i) => {
    diagram.dataset.step = String(i + 1);
    for (const [k, b] of [...tabs.children].entries()) { b.classList.toggle("on", k === i); b.setAttribute("aria-selected", String(k === i)); }
    say.textContent = STEPS[i][1];
  };
  STEPS.forEach(([name], i) => tabs.append(el("button.th-step", { type: "button", role: "tab", "aria-selected": "false", onclick: () => { clearTimeout(howTimer); play.textContent = "질문 보내 보기"; show(i); } },
    el("span.th-num", { text: String(i + 1) }), name)));
  const play = el("button.btn.th-play", { type: "button", text: "질문 보내 보기", disabled: !lanes });
  play.addEventListener("click", () => {
    clearTimeout(howTimer);
    play.textContent = "다시 보기";
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let i = 0;
    const next = () => { show(i); if (++i < STEPS.length) howTimer = setTimeout(next, still ? 1400 : 2200); };
    diagram.dataset.step = "0";
    requestAnimationFrame(next);
  });
  say.textContent = "아래 단계를 누르거나 ‘질문 보내 보기’를 누르면 차례대로 보여 줍니다.";
  return el("div.team-how", {},
    el("h3", { text: "함께 쓰면 이렇게 답합니다" }),
    el("p", { text: lead }),
    diagram, tabs, say,
    el("div.row.th-row", {}, play, el("span.th-free", { text: "실제로 보내지 않는 보기라서 요금이 들지 않습니다." })),
    el("div.th-more", {},
      el("div", {}, el("b", { text: "어느 AI가 답하지 못하면" }), el("p", { text: "그 AI만 빼고 나머지 답으로 정리합니다. 정리 맡은 AI가 답하지 못하면 답한 AI 가운데 하나가 대신 정리합니다." })),
      el("div", {}, el("b", { text: "AI끼리 토론하지는 않습니다" }), el("p", { text: "AI마다 한 번씩 따로 답하고, 정리 맡은 AI가 한 번 대조해 고릅니다. 그래서 질문 하나에 ‘함께 쓰는 AI 수 + 1’번 묻는 요금이 듭니다." })),
      el("div", {}, el("b", { text: "문서 번역은 다르게 나눕니다" }), el("p", { text: "번역 창에서 쪽 범위를 AI마다 나눠 맡깁니다. 같은 쪽을 두 번 옮기지 않고, 여러 AI가 동시에 옮겨서 한 AI가 다 옮길 때보다 빨리 끝납니다." }))));
}

await load();
