// AI 설정 창: 쓸 AI를 고르고, 키(또는 내 컴퓨터 AI 주소)를 넣어 연결을 확인하고, 모델을 고른다.
import { abilitiesSection } from "./aiabilities.js";
import { el, iconEl } from "./lib/util.js";
import { brandIcon } from "./lib/ai.js";
import { FREE_VOICES, FREE_VOICE_SIZE_MB, FREE_VOICE_LICENSE, freeVoice } from "./lib/freevoice.js";

const root = document.getElementById("app");
const api = window.yeobaek.ai;
let ORDER = ["gemini", "openai", "anthropic", "xai", "chatgpt", "nano", "local"];
// 1.30(사용자 요청 “답하는 AI에서 API 방식과 로그인 방식 분리”): 목록을 연결 방식별로 묶는다
const GROUPS = [
  ["API 키로 쓰기", "쓴 만큼 각 회사에 요금이 나갑니다", ["gemini", "openai", "anthropic", "xai"]],
  ["구독 계정으로 로그인", "내 구독 플랜 사용량으로 답합니다", ["chatgpt"]],
  ["내 기기에서 쓰기", "키도 인터넷도 필요 없습니다", ["nano", "local"]],
];
const ICON = { gemini: "sparkle", openai: "chatSparkle", anthropic: "chatSparkle", xai: "chatSparkle", local: "pdf" };

const SAMPLE = "안녕하십니까. 이 목소리로 문서를 읽어 드립니다. 밑줄 친 대목도, 메모도 이렇게 들을 수 있습니다.";
let preview = null;
let previewURL = null;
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
// 1.38.15: AI별로 되는 것(aiabilities.js)을 ‘답하는 AI’ 다음 칸으로
TABS.splice(1, 0, ["abilities", "AI별로 되는 것", "sparkle"]);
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
{ const t = new URLSearchParams(location.search).get("tab"); if (["local", "speech", "abilities", "translate", "team", "privacy"].includes(t)) state.tab = t; }
window.yeobaek.on("ai:tab", (tab) => { if (state.status && TABS.some(([id]) => id === tab)) setTab(tab); });
window.yeobaek.on("ai:spot", (spot) => { if (!state.status) return; applySpot(spot); pick(state.chosen); });
window.yeobaek.on("ai:pick", (provider) => { if (state.status && ORDER.includes(provider)) { state.tab = "connect"; pick(provider); } });
function setTab(id) { if (state.tab !== id) state.anim = true; state.tab = id; try { localStorage.setItem("folane.aiTab", id); } catch { /* 이번만 */ } render(); }
/** AI마다 한 줄 상태 */
function lineOf(v) {
  if (v.onDevice) return NANO_LINE[v.device?.status] ?? NANO_LINE.unavailable;
  if (v.signIn) return v.account?.signedIn ? (v.account.sharing ? `로그인됨 · ${v.account.email ?? "ChatGPT"}` : "로그인됨 · 플랜 사용 허락 전") : "로그인 전";
  if (v.needsKey) return v.hasKey ? `키 저장됨${v.model ? ` · ${v.model}` : ""}` : "키 없음";
  return v.model ? `모델: ${v.model}` : "아직 확인 전";
}
const connected = (v) => (v.onDevice ? v.device?.status === "available" : v.signIn ? !!(v.account?.signedIn && v.account?.sharing) : v.needsKey ? v.hasKey : !!v.model);
// AI 준비에서 모델을 받거나 앱을 이으면 ‘쓰는 중’을 새로 그린다
window.yeobaek.on("ai:changed", async () => { if (!state.status) return; state.status = await api.status(); const sp = await api.speechSettings?.(); if (sp?.ok) state.speech = sp.value; render(); });

async function load() {
  state.status = await api.status();
  // ChatGPT 구독 로그인은 데스크톱(맥·윈도우)에만 있다
  ORDER = ORDER.filter((id) => state.status.providers[id]);
  const sp = await api.speechSettings?.();
  state.speech = sp?.ok ? sp.value : null;
  await refreshFreeVoice();
  // 예전 유료 목소리(Gemini·ChatGPT) 설정: 받아 둔 파일이 있으면 무료 AI 목소리로, 없으면 기기 목소리로 바꿔 둔다
  if (state.speech?.legacy) {
    const r = await api.saveSpeech({ engine: state.fv.installed ? "free" : "device", voice: state.speech.voice });
    if (r?.ok) state.speech = r.value;
  }
  state.tr = await window.yeobaek.translate?.settings?.().catch(() => null);
  // 이 기기에 없는 AI(예: 웹·iOS에서 기기 안 AI)를 골라 열었으면 평소처럼 고른다(1.38.11, 없는 칸을 그리다 창이 비었다)
  if (!ORDER.includes(state.chosen)) state.chosen = null;
  state.chosen ??= ORDER.includes(state.status.provider) ? state.status.provider : "gemini";
  state.base = state.status.localBase;
  pick(state.chosen, true);
}

function pick(provider, keepMessage = false) {
  if (state.chosen !== provider) state.detailAnim = true;
  state.chosen = provider;
  const p = state.status.providers[provider];
  // 기기 안 AI는 쓸 수 있을 때만 모델 칸을 보인다(연결 확인이 채운다)
  state.models = p.model && !p.onDevice ? [p.model] : null;
  state.model = p.model;
  state.recommended = null;
  state.descriptions = {};
  state.key = "";
  if (!keepMessage) { state.message = null; state.error = null; }
  state.checkedLocal = false;
  render();
  // AI 준비에서 받은 모델을 쓰는 중이면 LM Studio 주소로 저절로 묻지 않는다(‘연결 확인’을 누르면 그쪽으로 바뀐다)
  if (provider === "local" && state.status.builtin) return;
  // 기기 안 AI는 쓸 수 있을 때만 확인한다(받기 전·지원 안 함은 아래 칸이 알려 준다)
  if (p.onDevice) { if (p.device?.status === "available") check(); else if (p.device?.status === "unknown" && !state.nanoAsked) nanoRefresh(); return; }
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
  // 목록을 받는 사이 다른 AI로 옮겼으면 버린다(다른 칸에 엉뚱한 모델이 들어가던 것)
  if (state.chosen !== p) { render(); return; }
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
  state.message = acc.sharing
    ? (state.status?.provider === "chatgpt"
      ? `${acc.email ?? "ChatGPT 계정"}으로 로그인해 바로 쓸 수 있습니다. 다른 모델을 쓰려면 골라서 저장하십시오.`
      : `${acc.email ?? "ChatGPT 계정"}으로 로그인했습니다. 이 AI로 답을 받으려면 ‘저장하고 이 AI 쓰기’를 누르십시오.`)
    : null;
  if (!acc.sharing) state.error = "로그인은 됐지만 Folane이 ChatGPT 플랜을 쓰도록 허락하지 않았습니다. ‘플랜 사용 허락하기’를 눌러 다시 허락하십시오.";
  pick("chatgpt", true);
}

async function chatgptSignOut() {
  const r = await api.chatgptSignOut();
  if (r.ok) { state.status = r.value.status; state.message = "ChatGPT에서 로그아웃했습니다. 이 기기의 로그인 정보를 지웠습니다."; state.models = null; pick("chatgpt", true); }
}

/** 기기 안 AI(1.38.11): 상태 한 줄 */
const NANO_LINE = { unknown: "확인하는 중", available: "이 휴대폰에서 쓸 수 있음", downloadable: "모델 받기 전", downloading: "모델 받는 중", unavailable: "이 휴대폰은 지원 안 함" };

/** Google ML Kit GenAI 추가 약관: 만 18세 이상만 쓴다. 이 기기에 한 번 확인받아 둔다(nano.js와 같은 키) */
const NANO_ADULT_KEY = "folane.nanoAdult";
function nanoAdult() { try { return localStorage.getItem(NANO_ADULT_KEY) === "1"; } catch { return false; } }
function nanoAgeRow() {
  const box = el("input", { type: "checkbox", checked: nanoAdult(), "aria-describedby": "nano-age-hint" });
  box.addEventListener("change", () => {
    try { if (box.checked) localStorage.setItem(NANO_ADULT_KEY, "1"); else localStorage.removeItem(NANO_ADULT_KEY); } catch { /* 저장 못 함 */ }
    render();
    api.nanoAdultChanged?.().then((r) => { if (r?.ok) { state.status = r.value; render(); } }).catch(() => {});
  });
  return el("div.nano-age", {},
    el("label.row", {}, box, el("span", { text: "만 18세 이상입니다" })),
    el("div.hint", { id: "nano-age-hint", text: "Google의 Gemini Nano 이용 약관에 따라 만 18세 이상만 쓸 수 있습니다." }));
}

/** 되는 휴대폰(2026-12 Google ML Kit GenAI 문서 기준). 모든 상태에서 보인다 */
const NANO_DEVICES = "되는 휴대폰: 갤럭시 S25·S25+·S25 엣지·S25 울트라, S26 시리즈, Z 플립7·폴드7 이후, 탭 S12+·S12 울트라, 픽셀 9·10·11 시리즈 등 Google이 정한 안드로이드 기종입니다. 갤럭시 S25 FE·Z 플립7 FE·픽셀 9a와 갤럭시 S24 이전 기종은 Google 목록에 없습니다.";
const nanoDevices = () => el("div.hint.nano-devices", { text: NANO_DEVICES });

let nanoPoll = null;
// 안드로이드 설정(Android AICore)에서 모델을 지우고 돌아오면 다시 찾는다
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.chosen === "nano" && state.status) nanoRefresh(); });
/** 바이트 → 사람이 읽는 크기 */
const nanoSize = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)}GB` : `${Math.max(1, Math.round(b / 1e6))}MB`);
/** 받을 때 잰 크기를 기억해 둔다(AICore는 받아 둔 모델의 크기를 알려 주지 않는다) */
const NANO_SIZE_KEY = "folane.nanoSize";
const nanoSavedSize = () => { try { return Number(localStorage.getItem(NANO_SIZE_KEY)) || 0; } catch { return 0; } };

/** 받아 둔 모델: 이름·크기와 지우기(사용자 “이미 받아졌는지 확인까지 해서 제거할 수도 있게”) */
function nanoInstalled(d) {
  const size = nanoSavedSize();
  const facts = [d.model || "Gemini Nano", d.variant, size ? `약 ${nanoSize(size)}` : null].filter(Boolean).join(" · ");
  const box = el("div.nano-installed", {},
    el("div.row", {}, el("strong", { text: "이 휴대폰에 받아 둠" }), el("span.hint", { text: facts })),
    el("div.row", {},
      el(`button.btn${state.nanoClearing ? ".busy" : ""}`, { type: "button", disabled: !!state.nanoClearing, onclick: nanoClearCache }, state.nanoClearing ? "지우는 중…" : "임시 기억 지우기"),
      el("button.btn", { type: "button", onclick: () => { state.nanoRemove = !state.nanoRemove; render(); } }, "모델 지우기…")));
  if (state.nanoRemove) {
    box.append(el("div.nano-remove", {},
      el("p", { text: "모델 파일은 Google AICore가 관리해 Folane이 직접 지울 수 없습니다. ‘설정 열기’를 누르면 Android AICore 앱 정보가 열립니다. 저장 공간 → 데이터 삭제를 누르면 모델이 지워지고, 이 휴대폰에서 Gemini Nano를 쓰는 다른 앱도 다시 받아야 합니다." }),
      el("div.row", {},
        el("button.btn.primary", { type: "button", onclick: nanoOpenAICore }, "설정 열기"),
        el("button.btn", { type: "button", onclick: () => { state.nanoRemove = false; render(); } }, "취소"))));
  }
  return box;
}

async function nanoClearCache() {
  state.nanoClearing = true; state.error = null; state.message = null; render();
  const r = await api.nanoClearCache().catch((err) => ({ ok: false, error: String(err?.message ?? err) }));
  state.nanoClearing = false;
  if (r.ok) state.message = "Folane이 기기 안 AI에 남긴 임시 기억을 지웠습니다. 모델은 그대로 있습니다."; else state.error = r.error;
  render();
}

async function nanoOpenAICore() {
  const r = await api.nanoOpenAICore().catch(() => ({ ok: false }));
  if (!r.ok || r.value === false) state.error = "Android AICore 설정을 열지 못했습니다. 설정 → 애플리케이션 → Android AICore → 저장 공간에서 지우십시오.";
  else { state.nanoRemove = false; state.message = "지운 뒤 Folane으로 돌아오면 이 칸이 ‘모델 받기 전’으로 바뀝니다."; }
  render();
}
/** 왜 따로 받는지(사용자 “이걸 왜 따로 받아야 하는 거지?”) */
const NANO_WHY = "Gemini Nano는 휴대폰의 Google AICore가 받아 두는 모델입니다. 이미 받아 둔 모델이 있으면 받지 않고 그대로 쓰고, 한 번 받으면 이 휴대폰의 다른 앱도 같이 씁니다. 크기는 받기를 시작하면 표시됩니다(보통 수 GB). 와이파이에서 받으십시오.";

/** 기기 안 AI 칸: 지금 상태와 ‘모델 받기’ */
function nanoBlock(d) {
  const status = d.status ?? "unavailable";
  if (status === "unknown") return el("div.nano-box", {}, el("div.row", {}, el("span.spin", { "aria-hidden": "true" }), el("span", { text: "이 휴대폰에서 Gemini Nano를 쓸 수 있는지 확인하는 중입니다…" })), nanoDevices());
  if (status === "available") return el("div.nano-box", {}, nanoAgeRow(), el("div.hint", { text: "이 휴대폰에 Gemini Nano가 준비돼 있습니다. ‘연결 확인’ 뒤 저장하면 이 AI로 답합니다. 긴 문서 전체 요약처럼 글이 많은 일은 앞부분만 보고 답합니다." }), nanoInstalled(d), nanoDevices());
  if (status === "downloading") {
    // 받는 중에는 5초마다 다시 물어 다 받았는지 본다(앱을 다시 열면 받기 완료 알림을 못 받는다)
    clearTimeout(nanoPoll);
    nanoPoll = setTimeout(() => { if (state.chosen === "nano") nanoRefresh(); }, 5000);
    const known = d.total > 0;
    if (known) { try { localStorage.setItem(NANO_SIZE_KEY, String(d.total)); } catch { /* 기억 못 함 */ } }
    const pct = known ? Math.min(100, Math.floor((d.done / d.total) * 100)) : null;
    return el("div.nano-box", {},
      el("div.row", {}, el("span.spin", { "aria-hidden": "true" }), el("strong", { text: known ? `Gemini Nano를 받는 중입니다 · ${pct}%` : "AICore가 받기를 준비하는 중입니다" })),
      el("div.nano-bar", { role: "progressbar", "aria-label": "Gemini Nano 받기", "aria-valuemin": "0", "aria-valuemax": "100", "aria-valuenow": known ? String(pct) : null },
        el(`span${known ? "" : ".wait"}`, { style: known ? { width: `${pct}%` } : {} })),
      el("div.hint", { text: known ? `${nanoSize(d.done)} / ${nanoSize(d.total)} 받음` : "아직 크기를 모릅니다. 와이파이에 연결돼 있고 저장 공간이 넉넉해야 AICore가 받기를 시작합니다. 시작하면 크기와 진행률이 여기 나옵니다." }),
      el("div.hint", { text: "받는 동안 다른 일을 해도 됩니다. 다 받으면 이 칸이 바뀌고 바로 쓸 수 있습니다." }), nanoDevices());
  }
  if (status === "downloadable") {
    return el("div.nano-box", {}, nanoAgeRow(),
      d.reason ? el("div.err", { text: d.reason }) : null,
      el("div.row", {},
        el(`button.btn.primary${state.nanoBusy ? ".busy" : ""}`, { type: "button", disabled: !!state.nanoBusy || !nanoAdult(), onclick: nanoDownload }, state.nanoBusy ? "요청하는 중…" : "모델 받기"),
        el("button.btn", { type: "button", disabled: !!state.nanoBusy, onclick: nanoRefresh }, "다시 찾기")),
      el("div.hint", { text: NANO_WHY }), nanoDevices());
  }
  return el("div.nano-box", {},
    el("div.err", { text: d.reason || "이 휴대폰에서는 Gemini Nano를 쓸 수 없습니다." }),
    nanoDevices(),
    el("div.hint", { text: "되는 휴대폰인데 이 문구가 보이면 설정 → Google → 모든 서비스 → 시스템 서비스에서 Android AICore를 업데이트하고 잠시 뒤 ‘다시 확인’을 누르십시오." }),
    el("div.row", {}, el("button.btn", { type: "button", onclick: nanoRefresh }, "다시 확인")));
}

async function nanoDownload() {
  state.nanoBusy = true; state.error = null; state.message = null; render();
  const r = await api.nanoDownload().catch((err) => ({ ok: false, error: String(err?.message ?? err) }));
  state.nanoBusy = false;
  if (!r.ok) state.error = r.error; else state.status = r.value;
  render();
}

async function nanoRefresh() {
  state.nanoAsked = true;
  const r = await api.nanoCheck().catch((err) => ({ ok: false, error: String(err?.message ?? err) }));
  // 묻는 사이 다른 AI로 옮겼으면 그 칸(입력 중인 키)을 건드리지 않는다
  if (state.chosen !== "nano") { if (r.ok) state.status = r.value; return; }
  if (!r.ok) state.error = r.error; else { state.status = r.value; state.error = null; }
  pick("nano", true);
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
        el("div.hint", { text: "기본 브라우저에서 OpenAI 로그인 화면이 열립니다. Folane은 비밀번호를 받지 않고, 허락받은 연결 정보만 이 기기에 암호화해 둡니다. ChatGPT Plus·Pro 등 플랜 사용량으로 답을 받고, 한도를 다 쓰면 멈춥니다(유료 API로 넘기지 않습니다)." }));
    } else {
      fields.append(el("div.siwc-on", {}, brandIcon("openai"),
        el("div", {}, el("strong", { text: acc.sharing ? (st.provider === "chatgpt" ? "ChatGPT 플랜으로 쓰는 중" : "ChatGPT 플랜 연결됨") : "로그인됨 · 플랜 사용 허락 전" }), el("div.hint", { text: [acc.name, acc.email].filter(Boolean).join(" · ") || "ChatGPT 계정" })),
        el("button.link-btn", { type: "button", text: "사용량 보기", title: "chatgpt.com 설정의 사용량 쪽을 엽니다", onclick: () => api.chatgptUsage() }),
        acc.sharing ? null : el("button.btn", { type: "button", onclick: () => chatgptSignIn(true) }, "플랜 사용 허락하기"),
        el("button.link-btn", { type: "button", text: "로그아웃", onclick: chatgptSignOut })));
    }
  } else if (p.onDevice) {
    fields.append(nanoBlock(p.device ?? {}));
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
  if ((!p.signIn || p.account?.sharing) && (!p.onDevice || p.device?.status === "available")) fields.append(el("div.row", {}, checkBtn));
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
    const noKey = (p.needsKey && !p.hasKey && !state.key) || (p.signIn && !p.account?.sharing) || (p.onDevice && (p.device?.status !== "available" || !nanoAdult()));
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
      el("p", { text: "AI를 쓰면 고른 말과 그 앞뒤 본문(인공지능에 물어보기 칸에서는 고른 범위의 본문)이 고른 인공지능 서비스 회사(Google·OpenAI·Anthropic·xAI)로 보내집니다. 내 컴퓨터 AI와 기기 안 AI(Gemini Nano)는 그 기기 밖으로 나가지 않습니다." }),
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
    : state.tab === "abilities" ? abilitiesSection(st)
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

/**
 * 소리로 읽기 목소리: 기기 목소리 또는 무료 AI 목소리(Supertonic 3, 이 기기 안에서 만듦). 2026-12-13에 유료 Gemini·ChatGPT 목소리를 뺐다.
 * 무료 AI 목소리는 처음 한 번 목소리 파일(약 410MB)을 받는다. 받는 동안 진행은 다시 그리지 않고 막대·글자만 바꾼다
 */
function speechSection() {
  const sp = state.speech;
  const fv = state.fv;
  if (!sp || !fv) return null;
  const free = sp.engine === "free" && fv.installed;
  const save = async (values) => {
    const r = await api.saveSpeech(values);
    if (r.ok) { state.speech = r.value; state.speechError = null; render(); }
  };
  const radio = (id, on, disabled) => {
    const input = el("input", { type: "radio", name: "speech-engine", value: id, checked: on, disabled });
    input.addEventListener("change", () => save({ engine: id }));
    return input;
  };
  const device = el(`div.sp-option${!free ? ".on" : ""}`, {},
    el("label.sp-main", {}, radio("device", !free, false), iconEl("speaker"),
      el("div", {}, el("div.sp-name", { text: "기기 목소리" }), el("div.sp-note", { text: "이 기기에 든 목소리로 읽습니다. 인터넷이 필요 없습니다." }))));
  let controls;
  if (fv.supported === false) controls = el("div.sp-note", { text: "이 기기에서는 무료 AI 목소리를 쓸 수 없습니다." });
  else if (fv.installed) {
    const select = el("select", { "aria-label": "목소리" }, FREE_VOICES.map((v) => el("option", { value: v.id, text: v.label, selected: v.id === sp.voice })));
    select.addEventListener("change", () => save({ engine: "free", voice: select.value }));
    controls = el("div.sp-ctl", {},
      el("label.sp-voice", {}, el("span", { text: "목소리" }), select),
      el("button.btn.small", { type: "button", text: "지우기", onclick: removeFreeVoice }));
  } else if (fv.installing) {
    controls = el("div.sp-ctl.col", {},
      el("div.fv-bar", { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(FREE_VOICE_SIZE_MB), "aria-valuenow": String(fv.mb) }, el("i", { style: `width:${Math.min(100, (fv.mb / FREE_VOICE_SIZE_MB) * 100)}%` })),
      el("div.sp-ctl", {},
        el("span.fv-mb", { text: `받는 중… ${fv.mb}MB / ${FREE_VOICE_SIZE_MB}MB` }),
        el("button.btn.small", { type: "button", text: "멈추기", onclick: () => freeVoice.cancel() })));
  } else {
    controls = el("div.sp-ctl", {}, el("button.btn.small.primary", { type: "button", text: "받기", onclick: installFreeVoice }));
  }
  const freeCard = el(`div.sp-option${free ? ".on" : ""}`, {},
    el("label.sp-main", {}, radio("free", free, !fv.installed), iconEl("sparkle"),
      el("div", {}, el("div.sp-name", { text: "무료 AI 목소리" }),
        el("div.sp-note", { text: `사람이 읽듯 자연스러운 목소리입니다. 처음 한 번 목소리 파일(약 ${FREE_VOICE_SIZE_MB}MB)을 받으면 그 뒤로는 인터넷 없이 이 기기 안에서 만듭니다. 읽는 글은 밖으로 나가지 않습니다.` }))),
    controls);
  const listen = el("button.btn", { type: "button", disabled: !!fv.installing || !!state.sampling, onclick: () => playSample(free) }, state.sampling ? "만드는 중…" : "들어 보기");
  return el("section.ai-team.sp", {},
    el("h2", { text: "소리로 읽기 목소리" }),
    el("p", { text: "‘이 쪽 소리로 읽기’, 막대의 스피커 단추, 메모 읽기에 쓸 목소리입니다." }),
    el("div.sp-options", {}, device, freeCard),
    el("div.row", {}, listen),
    state.speechError ? el("div.err", { text: state.speechError }) : null,
    el("p.sp-foot", {}, "Supertone의 Supertonic 3 모델(OpenRAIL-M)과 onnxruntime(MIT)으로 만듭니다. ",
      el("a", { href: FREE_VOICE_LICENSE, text: "라이선스", onclick: (e) => { e.preventDefault(); window.yeobaek.openExternal(FREE_VOICE_LICENSE); } })));
}

async function refreshFreeVoice() {
  const st = await freeVoice.state().catch(() => null);
  state.fv = { ...(state.fv ?? {}), installed: !!st?.installed, installing: !!st?.installing, supported: st?.supported ?? false, mb: st?.progressMB ?? state.fv?.mb ?? 0 };
}

async function installFreeVoice() {
  state.speechError = null;
  state.fv = { ...state.fv, installing: true, mb: 0 };
  render();
  const job = freeVoice.install(({ mb }) => {
    state.fv.mb = mb;
    // 다시 그리지 않고 막대와 글자만
    const bar = root.querySelector(".fv-bar");
    if (bar) { bar.firstChild.style.width = `${Math.min(100, (mb / FREE_VOICE_SIZE_MB) * 100)}%`; bar.setAttribute("aria-valuenow", String(mb)); }
    const t = root.querySelector(".fv-mb");
    if (t) t.textContent = `받는 중… ${mb}MB / ${FREE_VOICE_SIZE_MB}MB`;
  });
  render();
  const r = await job;
  await refreshFreeVoice();
  if (r.ok) {
    const saved = await api.saveSpeech({ engine: "free", voice: state.speech?.voice ?? "F1" });
    if (saved.ok) state.speech = saved.value;
  } else state.speechError = r.error;
  render();
}

async function removeFreeVoice() {
  if (!confirm(`받은 목소리 파일(약 ${FREE_VOICE_SIZE_MB}MB)을 지우겠습니까? 다시 쓰려면 다시 받아야 합니다.`)) return;
  const r = await freeVoice.remove();
  if (!r.ok) state.speechError = r.error;
  const saved = await api.saveSpeech({ engine: "device" });
  if (saved.ok) state.speech = saved.value;
  await refreshFreeVoice();
  render();
}

/** 들어 보기: 고른 목소리로 짧은 글을 읽는다(무료 AI 목소리는 이 기기에서 만든 뒤 튼다) */
async function playSample(free) {
  preview?.pause();
  speechSynthesis.cancel();
  state.speechError = null;
  if (!free) { const u = new SpeechSynthesisUtterance(SAMPLE); u.lang = "ko-KR"; speechSynthesis.speak(u); return; }
  state.sampling = true;
  render();
  try {
    const r = await freeVoice.synthesize(SAMPLE, { voice: state.speech?.voice ?? "F1" });
    if (previewURL) URL.revokeObjectURL(previewURL);
    previewURL = URL.createObjectURL(new Blob([r.wav], { type: "audio/wav" }));
    preview = new Audio(previewURL);
    preview.play().catch((err) => { state.speechError = `소리를 틀지 못했습니다. ${err?.message ?? err}`; render(); });
  } catch (err) {
    state.speechError = `무료 AI 목소리로 만들지 못했습니다. ${err?.message ?? err}`;
  }
  state.sampling = false;
  render();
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
