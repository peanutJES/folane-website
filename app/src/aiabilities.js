// AI별로 되는 것(1.38.15, 사용자 “각 ai들이 어느 정도 성능인지… 해당 모델이 어디까지 가능한지(folane 내에서) 설명이 필요”).
// Folane 안에서 실제로 정해 둔 한도(보내는 본문 길이·그림 읽기 등)를 기준으로 쓴다. 회사가 밝히지 않은 점수는 쓰지 않는다. 맥판 AIAbilities.swift와 같은 표
import { el } from "./lib/util.js";
import { brandIcon } from "./lib/ai.js";
import "./lib/scope.js";

const Scope = globalThis.FolaneScope;
const EFFORT_NAMES = { low: "낮음", medium: "보통", high: "높음", xhigh: "매우 높음", max: "최대" };
/** 지금 고른 모델이 한 번에 읽는 양과 생각 깊이 단계(1.38.18): 회사가 알려 준 한도에서 계산한다 */
function modelLine(p) {
  if (!p?.model) return null;
  const out = [];
  const chars = p.ctx ? Math.min(Scope.budgetChars(p.ctx, "한글 문서"), p.maxChars ?? Infinity) : p.maxChars ?? null;
  if (chars) out.push(`지금 고른 모델은 한글 문서를 한 번에 약 ${chars >= 10000 ? `${Math.round(chars / 10000)}만` : `${Math.round(chars / 1000)}천`} 자까지 읽습니다.`);
  const levels = p.effort?.levels ?? [];
  if (levels.length > 1) out.push(`생각 깊이는 ${EFFORT_NAMES[levels[0]]}부터 ${EFFORT_NAMES[levels.at(-1)]}까지 ${levels.length}단계입니다.`);
  return out.join(" ") || null;
}

const Y = "됨", P = "일부", N = "안 됨";
// [provider, 이름, 한 줄 성능, 긴 문서, 그림 읽기, 문서로 만들기, 비용, 덧붙임]
const ROWS = [
  ["gemini", "Google Gemini", "Pro 계열은 긴 논문 정리와 논증 따지기에 정확하고, Flash 계열은 빠르고 무료 한도가 넉넉합니다.", Y, Y, Y, "무료로 시작 · 한도 있음", ""],
  ["openai", "ChatGPT (API 키)", "상위 GPT 모델은 정리·추론·번역이 고르게 좋고, mini·nano는 빠르고 저렴합니다.", Y, Y, Y, "쓴 만큼 요금", "ChatGPT 구독과 요금이 따로입니다."],
  ["chatgpt", "ChatGPT 구독", "구독 플랜이 주는 모델로 답합니다. 쓸 수 있는 양은 플랜 한도를 따릅니다.", Y, Y, Y, "구독에 포함", ""],
  ["anthropic", "Claude", "Opus는 긴 글의 논증을 따지고 글을 다듬는 데 강하고, Haiku는 빠르고 저렴합니다.", Y, Y, Y, "쓴 만큼 요금", ""],
  ["xai", "Grok", "긴 문서를 한 번에 읽고 빠르게 답합니다.", Y, Y, Y, "쓴 만큼 요금", ""],
  ["local", "내 컴퓨터 AI", "인터넷 없이 이 컴퓨터에서 답합니다. 모델이 작을수록 긴 논증이나 쪽수 근거가 틀릴 수 있습니다.", P, N, P, "무료", "본문은 앞에서 약 1만 4천 자까지 읽습니다."],
  ["apple", "Apple Intelligence", "이 맥 안에서 무료로 답합니다. 한 번에 읽는 양이 아주 적어 짧은 대목을 설명할 때 맞습니다.", P, N, P, "무료", "본문은 약 2,500자까지 읽습니다."],
  ["nano", "기기 안 AI (Gemini Nano)", "휴대폰 안에서 답합니다. 짧은 대목 설명과 요약에 맞습니다.", P, N, P, "무료", "지원하는 휴대폰에서만 보입니다."],
];

export function abilitiesSection(st) {
  const have = new Set(Object.keys(st?.providers ?? {}));
  const rows = ROWS.filter(([id]) => have.has(id));
  const mark = (v) => el(`span.ab-mark.ab-${v === Y ? "y" : v === P ? "p" : "n"}`, { text: v });
  const table = el("table.ab-table", {},
    el("thead", {}, el("tr", {}, ["AI", "긴 문서", "그림 읽기", "문서로 만들기", "비용"].map((h) => el("th", { text: h })))),
    el("tbody", {}, rows.map(([id, name, line, long, img, make, cost, extra]) => el("tr", {},
      el("th", { scope: "row" }, el("div.ab-name", {}, brandIcon(id), el("strong", { text: name }),
        st.provider === id && st.ready ? el("span.ab-now", { text: "· 쓰는 중" }) : null), el("p.ab-line", { text: line }), extra ? el("p.ab-extra", { text: extra }) : null,
        modelLine(st.providers?.[id]) ? el("p.ab-extra", { text: modelLine(st.providers[id]) }) : null),
      el("td", {}, mark(long)), el("td", {}, mark(img)), el("td", {}, mark(make)), el("td.ab-cost", { text: cost })))));
  return el("section.ai-team.ab", {},
    el("h2", { text: "AI별로 되는 것" }),
    el("p", { text: "Folane 안에서 AI마다 어디까지 되는지 정리했습니다. 같은 회사 안에서도 모델에 따라 정확도와 속도가 다르니, 모델 고르기 목록의 설명도 함께 보십시오." }),
    el("div.ab-scroll", {}, table),
    el("ul.ab-notes", {},
      el("li", { text: "긴 문서는 AI에게 묻기 칸의 ‘읽을 범위’에서 문서 전체, 질문과 맞는 쪽, 지금 보는 쪽, 쪽 범위 가운데 골라 읽게 합니다. 한 번에 읽는 양은 모델마다 다르고, 넘치면 Folane이 어느 범위를 읽을지 묻습니다." }),
      el("li", { text: "생각 깊이를 고를 수 있는 모델은 AI에게 묻기 칸 아래 ‘생각 깊이’에서 바꿉니다. 깊게 할수록 더 따져 보고 답하지만 답이 늦고 사용량이 늘어납니다. ‘자동’은 모델의 기본값입니다." }),
      el("li", { text: "‘일부’는 문서가 길면 앞부분만 읽고 답하거나, 마인드맵·퀴즈처럼 형식을 지켜야 하는 결과가 덜 정확할 수 있다는 뜻입니다. 긴 논문은 Gemini·ChatGPT·Claude·Grok이 낫습니다." }),
      el("li", { text: "마인드맵·연표·인포그래픽 그림(PNG)과 카드 파일(CSV)은 어느 AI로 만들든 Folane이 이 기기에서 그립니다. 팟캐스트 대본은 모든 AI가 쓰고, 음성(WAV)은 어떤 AI를 쓰든 무료 AI 목소리를 한 번 받아 두어야 만듭니다." }),
      el("li", { text: "답은 질문의 범위를 정하고, 본문 근거를 찾고, 그 근거가 결론까지 받치는지 따진 뒤 냅니다. 근거에는 쪽과 구절이 붙고, 누르면 그 자리를 10초 동안 칠해 보여 줍니다." }),
      el("li", { text: "회사가 종료를 알린 모델은 종료일부터 목록에서 빠집니다. 쓰던 모델이 종료되면 같은 회사의 최신 모델로 바꾸고 알려 드립니다." })));
}
