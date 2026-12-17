// 인공지능에 물어보기(옛 이름 ‘문서에 묻기’): 이 쪽·앞뒤 쪽·문서 전체를 AI에게 보여 주고 요약·개념 정리·질문을 한다. 답은 메모로 남길 수 있다.
import { el, iconEl, iconButton, store, save as saveSetting, cleanText, uuid, findTerm } from "./lib/util.js";
import { colorByKey } from "./lib/colors.js";
import { startAI, providerLabel, renderAnswer, brandIcon, brandIcons, PROVIDER_SHORT, richText, styleShortcut, sideAsk, reportAI } from "./lib/ai.js";
import { pdfjsLib, PDF_RESOURCES } from "./pdfjs-setup.js";
import { preparePicture } from "./picture.js";
import { popMenu } from "./rail.js";
import { extractOffice } from "./lib/docread.js";
import { AskPopup } from "./askpop.js";
import { obsidianMode, logAIThread, openObsidianSheet, OBSIDIAN_ICON } from "./obsidian-ui.js";
import { STUDIO_TOOLS, openBlock, buildingNode, updateBuilding } from "./lib/studio.js";
import "./lib/scope.js";
/** 읽을 범위·질문과 맞는 쪽 고르기(lib/scope.js, 맥도 같은 파일) */
const Scope = globalThis.FolaneScope;

/** + 메뉴의 자료 종류(1.21.26, 사용자 요청 “한글·PDF·엑셀·워드 아이콘이 나오게”). 색은 각 프로그램이 쓰는 색에 맞췄다 */
export const ATTACH_KINDS = [
  { key: "pdf", label: "PDF", badge: "PDF", color: "#E5252A", hint: ".pdf", exts: ["pdf"], mimes: ["application/pdf"] },
  { key: "hwp", label: "한글", badge: "HWP", color: "#1F7BE0", hint: ".hwp · .hwpx", exts: ["hwp", "hwpx"], mimes: ["*/*"] },
  { key: "word", label: "워드", badge: "DOC", color: "#2B579A", hint: ".docx", exts: ["docx"], mimes: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"] },
  { key: "excel", label: "엑셀", badge: "XLS", color: "#1D7044", hint: ".xlsx", exts: ["xlsx"], mimes: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] },
  { key: "ppt", label: "파워포인트", badge: "PPT", color: "#C4401C", hint: ".pptx", exts: ["pptx"], mimes: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"] },
  { key: "image", label: "그림", badge: "IMG", color: "#7A5AF8", hint: "사진·캡처", exts: ["png", "jpg", "jpeg", "gif", "webp"], mimes: ["image/*"] },
  { key: "text", label: "텍스트", badge: "TXT", color: "#667085", hint: ".txt · .md · .csv", exts: ["txt", "md", "markdown", "csv", "json", "html", "htm"], mimes: ["text/*", "application/json"] },
];

// 진짜 프로그램 아이콘(사용자 요청 “그 아이콘을 실제로”): 그 파일을 여는 프로그램(한컴오피스·워드·엑셀 등)의 아이콘을
// 기기 운영체제에서 받아 쓴다. 상표 로고를 앱에 넣지 않으려는 것이고, 여는 프로그램이 없는 기기에서는 그린 아이콘을 쓴다
const ICON_ASK = {
  pdf: ["pdf", "application/pdf"], hwp: ["hwp", "application/x-hwp"],
  word: ["docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  excel: ["xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  ppt: ["pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  image: ["png", "image/png"], text: ["txt", "text/plain"],
};
let systemIcons = {};
let iconsAsked = null;
export function loadFileIcons() {
  if (!iconsAsked) {
    const ask = window.yeobaek?.ai?.fileIcons;
    // PDF·그림·텍스트는 기본 아이콘이 흐린 종이인 기기가 많아 그린 색 아이콘을 쓴다
    iconsAsked = (ask ? ask(ATTACH_KINDS.filter((k) => ["hwp", "word", "excel", "ppt"].includes(k.key)).map((k) => ({ key: k.key, ext: ICON_ASK[k.key][0], mime: ICON_ASK[k.key][1] }))) : Promise.resolve({}))
      .then((v) => { systemIcons = v || {}; return systemIcons; }, () => ({}));
  }
  return iconsAsked;
}

/** 자료 종류 아이콘: 기기의 진짜 프로그램 아이콘, 없으면 귀퉁이 접힌 종이 + 종류 띠 */
export function fileBadge(kindOrName, size = 28) {
  const ext = String(kindOrName || "").toLowerCase().split(".").pop();
  const k = ATTACH_KINDS.find((x) => x.key === kindOrName || x.exts.includes(ext)) ?? ATTACH_KINDS.at(-1);
  if (systemIcons[k.key]) {
    return el("img.file-badge.sys", { src: systemIcons[k.key], alt: "", width: String(size), height: String(size), draggable: "false" });
  }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 32 40");
  svg.setAttribute("width", String(size * 0.8));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("file-badge");
  svg.innerHTML = `<path d="M5 1.5h16.5l9 9V36a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 36V4A2.5 2.5 0 0 1 5 1.5z" fill="var(--surface)" stroke="${k.color}" stroke-width="1.6"/>`
    + `<path d="M21.5 1.5V8a2.5 2.5 0 0 0 2.5 2.5h6.5" fill="none" stroke="${k.color}" stroke-width="1.6"/>`
    + `<rect x="0" y="19" width="25" height="12" rx="2.5" fill="${k.color}"/>`
    + `<text x="12.5" y="27.8" text-anchor="middle" font-size="8.2" font-weight="800" font-family="system-ui, sans-serif" fill="#fff" letter-spacing=".2">${k.badge}</text>`;
  return svg;
}

// 1.21.26(사용자 “범위 고르기는 굳이, AI가 맥락을 보려면 어차피 문서를 다 봐야 하잖아”): 범위 단추를 없애고 늘 문서 전체를 보낸다.
// 글을 골라 두었으면 그 대목을, 아니면 지금 보는 쪽을 ‘이 부분’으로 함께 알린다.
const TRANSLATE = "이 부분을 번역해 줘";
const QUICK = [
  "이 부분을 다섯 줄로 요약해 줘",
  "핵심 개념을 뽑아 각각 한 줄로 설명해 줘",
  "글쓴이가 왜 이렇게 주장하는지 맥락과 전제를 짚어 줘",
  "이 대목이 어디서 왜 이해하기 어려운지 짚고 풀어 줘",
  TRANSLATE,
];
/** 답하기 방식(1.38.15). AI는 질문을 보고 알아서 고르고(ai.js SKILL_RULE), 여기서는 바로 시킬 수 있게 단추로도 둔다 */
const SKILL_ASKS = [
  { label: "핵심만 압축", q: "이 문서의 핵심 주장과 근거를 짜임대로 압축해 정리해 줘" },
  { label: "비유로 풀기", q: "이 부분의 어려운 개념을 일상 비유로 풀어 주고, 비유가 어긋나는 곳도 짚어 줘" },
  { label: "단계로 이해", q: "이 부분을 내가 아는 것에서 시작해 한 단계씩 이해하도록 설명해 줘" },
  { label: "주장 따져 보기", q: "이 부분의 주장을 근거·전제로 나누고, 반례와 다른 해석으로 따져 봐 줘" },
  { label: "내 글 다듬기", q: "아래 내 글을 뜻과 말투는 그대로 두고 매끄럽게 다듬어 줘:\n" },
  { label: "30초 소개", q: "이 문서를 처음 듣는 사람에게 30초 안에 소개하는 말로 정리해 줘" },
];
/**
 * 본문 글자 수의 기준 둘(1.38.18부터). cloud: 이보다 긴 문서는 전체를 보내기 전에 읽을 범위를 묻는다(답이 늦고 사용량이 많이 들어서).
 * 모델이 실제로 읽을 수 있는 양은 capacity()가 모델마다 따로 잰다. local: 내 컴퓨터 AI·기기 안 AI가 한 번에 읽는 양.
 */
const LIMIT = { cloud: 120000, local: 14000 };
/** 읽을 범위 이름(메뉴·줄에 쓴다) */
const SCOPE_NAMES = { whole: "문서 전체", find: "질문과 맞는 쪽", page: "지금 보는 쪽", range: "쪽 범위" };
const SCOPE_HINTS = { whole: "처음부터 끝까지 읽습니다", find: "문서 전체에서 찾아 그 쪽만 읽습니다", page: "한 쪽만 읽어 빨리 답합니다", range: "정한 쪽만 읽습니다" };
/** 생각 깊이 이름(1.38.18) */
const EFFORT_NAMES = { auto: "자동", low: "낮음", medium: "보통", high: "높음", xhigh: "매우 높음", max: "최대" };

export class AIPanel {
  constructor(reader) {
    this.reader = reader;
    this.node = el("aside.ai-panel.hidden", { "aria-label": "인공지능에 물어보기" });
    this.thread = null;
    this.job = null;
    this.status = null;
    this.notice = null;
    /** 다음 질문과 함께 보낼 첨부: { name, text } 또는 { name, image: { mime, data } } */
    this.attachments = [];
    /** 첨부한 문서 이름 → 파일 자리(답의 ‘《이름》 N쪽’ 단추가 그 문서를 옆 창에 연다, 1.38.15) */
    this.attachedPaths = {};
    /** 읽을 범위(1.38.18): 칸에서 고른 것. 긴 문서 카드에서 고른 것은 그 문서에만 적어 둔다(docScope) */
    this.scopePref = { mode: "whole" };
    this.docScope = new Map();
    // 마인드맵 항목을 누르면 그 내용을 이어 묻는다(lib/studio.js)
    window.addEventListener("folane:studio-ask", (e) => { if (!this.node.classList.contains("hidden") && e.detail?.question) this.ask(e.detail.question); });
    // 답에서 글을 고르면 그 부분을 이어 묻는다: 정한 질문이면 바로 보내고, 아니면 입력 칸에 인용을 넣는다
    // 1.24(사용자 요청): 채팅 창에 잇지 않고 옮기고 크기를 바꿀 수 있는 따로 창(AskPopup)에서 묻는다. 그 창에서 더 묻고 메모로 남긴다
    sideAsk(this.node, (quote, q) => {
      if (this.thread) { new AskPopup(this.reader, this.thread, quote, q); return; }
      if (q) { this.ask(`“${quote}”\n${q}`); return; }
      if (!this.input) return;
      this.input.value = `“${quote}”\n`;
      this.input.dispatchEvent(new Event("input"));
      this.input.focus();
    });
    this.node.addEventListener("dragover", (e) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); });
    this.node.addEventListener("drop", async (e) => {
      const paths = [...(e.dataTransfer?.files ?? [])].map((f) => window.yeobaek.pathForFile(f)).filter(Boolean);
      if (!paths.length) return;
      e.preventDefault();
      this.attach(await window.yeobaek.ai.readAttachments(paths));
    });
  }

  /** PDF는 글을 뽑고, 그림은 줄여 담는다. 내 컴퓨터 AI는 그림을 못 읽고 글도 짧게만 받는다. */
  async attach(items) {
    const limit = this.status?.provider === "local" ? 12000 : 40000;
    const beside = [];
    for (const it of items) {
      if (it.error) { this.reader.toast(`‘${it.name}’: ${it.error}`, 4200); continue; }
      try {
        if (it.kind === "pdf") {
          const bytes = Uint8Array.from(atob(it.data), (c) => c.charCodeAt(0));
          const pdf = await pdfjsLib.getDocument({ data: bytes, ...PDF_RESOURCES }).promise;
          let text = "";
          for (let i = 1; i <= pdf.numPages && text.length < limit; i++) {
            const tc = await (await pdf.getPage(i)).getTextContent();
            text += `[${i}쪽] ${tc.items.map((x) => x.str).join(" ")}\n\n`;
          }
          pdf.loadingTask.destroy();
          if (!cleanText(text.replace(/\[\d+쪽\]/g, ""))) { this.reader.toast(`‘${it.name}’에서 글을 읽지 못했습니다. 스캔한 PDF면 Folane에서 열어 글자 인식을 먼저 하십시오.`, 5200); continue; }
          this.attachments.push({ name: it.name, text: text.slice(0, limit) });
          if (it.path) { beside.push(it.path); this.attachedPaths[it.name] = it.path; }
        } else if (it.kind === "office") {
          const bytes = Uint8Array.from(atob(it.data), (c) => c.charCodeAt(0));
          // 줄·탭(엑셀 칸)은 살린다
          const text = (await extractOffice(bytes, it.ext)).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
          if (!text) { this.reader.toast(`‘${it.name}’에 글이 없습니다.`, 4200); continue; }
          if (text.length > limit) this.reader.toast(`‘${it.name}’ 문서가 길어 앞에서 ${limit.toLocaleString()}자까지만 보냅니다.`, 4200);
          this.attachments.push({ name: it.name, text: text.slice(0, limit) });
          if (it.path) { beside.push(it.path); this.attachedPaths[it.name] = it.path; }
        } else if (it.kind === "text") {
          this.attachments.push({ name: it.name, text: it.text.slice(0, limit) });
        } else if (it.kind === "image") {
          const pic = await preparePicture(`data:${it.mime};base64,${it.data}`);
          const [head, data] = pic.dataURL.split(";base64,");
          this.attachments.push({ name: it.name, image: { mime: head.slice(5), data } });
          if (this.status?.provider === "local") this.reader.toast("내 컴퓨터 AI는 그림을 읽지 못합니다. 그림은 Gemini·ChatGPT·Claude에서 읽습니다.", 4800);
        }
      } catch (err) {
        this.reader.toast(`‘${it.name}’을 읽지 못했습니다: ${err.message ?? err}`, 4200);
      }
    }
    this.render();
    // 첨부한 PDF·한글 문서는 옆 창에 열어 견주어 보게 한다(맥·윈도우. 휴대폰·웹은 파일 자리를 몰라 열지 않는다)
    if (beside.length && window.yeobaek.ai.openBeside) {
      const n = await window.yeobaek.ai.openBeside(beside, null).catch(() => 0);
      if (n) this.reader.toast(n > 1 ? `첨부한 문서 ${n}개를 옆 창에 열었습니다.` : "첨부한 문서를 옆 창에 열었습니다.", 3200);
    }
  }

  async chooseAttachments(kind) {
    this.attach(await window.yeobaek.ai.chooseAttachments(kind ? { key: kind.key, label: kind.label, exts: kind.exts, mimes: kind.mimes } : undefined));
  }

  /** + 단추: 자료 종류를 아이콘으로 고르는 작은 판(누르면 그 종류만 보이는 파일 고르기 창) */
  async openAttachMenu(anchor) {
    if (document.querySelector(".attach-pop")) { document.querySelectorAll(".attach-pop").forEach((n) => n.remove()); anchor.setAttribute("aria-expanded", "false"); return; }
    await Promise.race([loadFileIcons(), new Promise((r) => setTimeout(r, 600))]);
    const close = () => { pop.classList.add("closing"); anchor.setAttribute("aria-expanded", "false"); setTimeout(() => pop.remove(), 140); document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", esc, true); };
    const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
    const esc = (e) => {
      const items = [...pop.querySelectorAll("button")];
      const at = items.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); close(); anchor.focus(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowRight") { e.preventDefault(); items[(at + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp" || e.key === "ArrowLeft") { e.preventDefault(); items[(at - 1 + items.length) % items.length].focus(); }
    };
    const pop = el("div.attach-pop.flyout", { role: "menu", "aria-label": "첨부할 자료 종류" },
      el("div.attach-title", { text: "AI에게 함께 보낼 자료" }),
      el("div.attach-grid", {}, ATTACH_KINDS.map((k, i) => {
        const b = el("button.attach-kind", { type: "button", role: "menuitem", title: `${k.label} 문서 첨부 (${k.hint})`,
          onclick: () => { close(); this.chooseAttachments(k); } },
        fileBadge(k.key, 34), el("span.ak-label", { text: k.label }), el("span.ak-hint", { text: k.hint }));
        b.style.setProperty("--k", k.color);
        b.style.setProperty("--i", String(i));
        return b;
      })),
      el("div.attach-foot", { text: "파일을 이 창으로 끌어 놓아도 됩니다" }));
    document.body.append(pop);
    anchor.setAttribute("aria-expanded", "true");
    const r = anchor.getBoundingClientRect();
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = `${Math.max(8, Math.min(r.left - 6, window.innerWidth - w - 8))}px`;
    pop.style.top = `${Math.max(8, r.top - h - 8)}px`;
    setTimeout(() => { document.addEventListener("mousedown", outside, true); document.addEventListener("keydown", esc, true); pop.querySelector("button")?.focus({ preventScroll: true }); }, 0);
  }

  /** 보낼 때 첨부를 질문에 붙이고 비운다 */
  takeAttachments() {
    if (!this.attachments.length) return {};
    const files = this.attachments.map((a) => a.name);
    const text = this.attachments.filter((a) => a.text).map((a) => `[${a.name}]\n"""\n${a.text}\n"""`).join("\n\n");
    const images = this.status?.provider === "local" ? [] : this.attachments.filter((a) => a.image).map((a) => a.image);
    const items = this.attachments;
    const paths = Object.fromEntries(files.filter((n) => this.attachedPaths[n]).map((n) => [n, this.attachedPaths[n]]));
    this.attachments = [];
    return { files, text: text || undefined, images: images.length ? images : undefined, items, paths: Object.keys(paths).length ? paths : undefined };
  }

  get open() { return !this.node.classList.contains("hidden"); }

  /**
   * 1.38.17(사용자 “AI로 뭔가 만들 때 애플 시리 쓰는 것처럼 효과가 있어야”): AI가 일하는 동안 창 가장자리에 빛 테두리를 두른다.
   * 답을 쓰는 동안은 AI 칸 둘레만, 마인드맵·인포그래픽·팟캐스트처럼 결과물을 만드는 동안은 창 전체 가장자리까지 빛난다
   */
  get job() { return this._job ?? null; }
  set job(v) {
    this._job = v;
    this.node.classList.toggle("ai-working", !!v);
    if (!this.edgeGlow) {
      this.edgeGlow = el("div.ai-edge-glow", { "aria-hidden": "true" });
      document.body.append(this.edgeGlow);
    }
    document.body.classList.toggle("ai-making", !!v?.studio);
  }

  async toggle(force) {
    const show = force ?? !this.open;
    this.node.classList.toggle("hidden", !show);
    this.reader.bodyEl.classList.toggle("ai-open", show);
    this.reader.aiButton.classList.toggle("on", show);
    if (show) { loadFileIcons(); await this.refresh(); }
    this.reader.scheduleRelayout();
    if (show) setTimeout(() => this.input?.focus(), 30);
  }

  async refresh() {
    this.status = await window.yeobaek.ai.status();
    this.obMode = await obsidianMode(this.reader).catch(() => null);
    if (this.open) this.render();
  }

  /** 키와 모델이 준비된 AI 목록(쓰는 것에 ✓) → 고르면 그 AI로 바꾼다 */
  switchMenu(e) {
    const st = this.status;
    const usable = Object.entries(st.providers).filter(([, v]) => v.model && (!v.needsKey || v.hasKey));
    const merge = !!st.team?.merge;
    const members = st.team?.members ?? [];
    const apply = (r) => { if (r.ok) { this.status = r.value; this.render(); this.reader.refreshAIBadge(); } else this.reader.toast(r.error); };
    popMenu(e, [
      { label: "AI 하나로 묻기", disabled: true },
      ...usable.map(([id, v]) => ({
        label: `${id === st.provider && !merge ? "✓ " : "　"}${v.short} · ${v.model}`,
        run: async () => {
          await window.yeobaek.ai.saveTeam({ merge: false });
          apply(await window.yeobaek.ai.save({ provider: id }));
        },
      })),
      // 여럿 함께 묻기(1.12.1): 둘 넘게 고르면 모두에게 묻고 정리 맡은 AI가 답을 합친다
      { label: "여러 AI에게 함께 묻기", disabled: true },
      ...(usable.length >= 2 ? usable.map(([id, v]) => {
        const on = merge && members.includes(id);
        return {
          label: `${on ? "✓ " : "　"}${v.short}`,
          run: async () => {
            let set = merge ? [...members] : [st.provider].filter(Boolean);
            set = on ? set.filter((x) => x !== id) : set.includes(id) ? set : [...set, id];
            const r = await window.yeobaek.ai.saveTeam({ members: set, merge: set.length >= 2 });
            if (set.length === 1) apply(await window.yeobaek.ai.save({ provider: set[0] })); else apply(r);
          },
        };
      }) : [{ label: "　AI를 둘 넘게 연결하면 함께 물을 수 있습니다", disabled: true }]),
      { label: "모델 바꾸기·AI 설정…", run: () => window.yeobaek.ai.openSettings() },
    ]);
  }

  render() {
    const st = this.status;
    const merged = st?.team?.merge && st.team.members.length > 1;
    const head = el("div.ai-head", {},
      st?.ready ? (merged ? brandIcons(st.team.members) : brandIcon(st.provider)) : iconEl("chatSparkle"),
      el("div.t", {}, el("div.t1", {}, el("span", { text: st?.ready ? "지금 쓰는 AI" : "인공지능에 물어보기" }), this.obsidianChip()), st?.ready
        // 키를 넣어 둔 AI끼리 바로 바꾼다(모델은 AI 설정에서)
        ? el("button.t2.ai-switch", { type: "button", title: "쓰는 AI 바꾸기 · 여러 AI에게 함께 묻기", onclick: (e) => this.switchMenu(e) },
          `${st.team?.merge ? `${st.team.members.map((id) => st.providers[id].short).join("·")} 함께` : st.label} ▾`)
        : el("div.t2", { text: "AI가 아직 설정되지 않았습니다" })),
      iconButton("settings", "AI 설정", () => window.yeobaek.ai.openSettings()),
      // 사이드바처럼 접는다(툴바의 ‘인공지능에 물어보기’ 단추·Ctrl+Shift+A로 다시 펼친다)
      iconButton("margin", "접기 (Ctrl+Shift+A)", () => this.toggle(false)));
    if (!st?.ready) {
      this.node.replaceChildren(head, el("div.ai-setup", {},
        iconEl("sparkle", "big"),
        el("h3", { text: "AI를 연결하십시오" }),
        el("p", { text: "제미나이 무료 키, ChatGPT·Claude 키, 또는 이 컴퓨터의 AI(LM Studio·Ollama) 가운데 하나를 고르면 됩니다. 키는 이 기기에만 암호화해 둡니다." }),
        el("button.btn.primary", { type: "button", onclick: () => window.yeobaek.ai.openSettings() }, iconEl("settings"), "AI 설정 열기")));
      if (this.node.grip) this.node.append(this.node.grip);
      this.input = null;
      return;
    }
    const picked = this.reader.pickedText();
    const cur = this.reader.viewer?.currentPageNumber ?? 1;
    const scopes = this.scopeNote(picked, cur);
    const log = el("div.ai-log");
    if (!this.thread && !this.job && !this.rangeAsk) {
      const hint = picked ? "‘이 부분’은 고른 글을 가리킵니다. 자주 쓰는 질문:" : "‘이 부분’은 지금 보는 쪽을 가리킵니다. 글을 드래그해 고르면 그 대목을 중심으로 답합니다. 자주 쓰는 질문:";
      log.append(el("div.ai-hint", {}, el("p", { text: hint }),
        el("div.ai-quick", {}, QUICK.map((q) => el("button.chip", { type: "button", onclick: () => this.ask(q) }, q))),
        el("p.ai-skill-head", { text: "이렇게 답하게 하기" }),
        el("div.ai-quick.ai-skills", {}, SKILL_ASKS.map((k) => el("button.chip", { type: "button", title: k.q.trim(), onclick: () => {
          // 글을 붙여 넣어야 하는 것은 입력 칸에 넣어 두고, 나머지는 바로 묻는다
          if (k.q.endsWith("\n")) { if (this.input) { this.input.value = k.q; this.input.focus(); this.input.dispatchEvent(new Event("input")); } return; }
          this.ask(k.q);
        } }, k.label)))), this.studioTiles(st));
    }
    if (this.thread) {
      const first = { role: "user", text: this.thread.question, files: this.thread.attachedFiles, studio: this.thread.studio ?? null };
      const all = [first, ...this.thread.messages];
      all.forEach((msg, i) => log.append(this.bubble(msg, i === all.length - 1 && msg.role === "assistant" && this.justAnswered, all[i - 1]?.role === "user" ? all[i - 1].studio : null)));
      this.justAnswered = false;
    }
    if (this.job) {
      log.append(richText("div.q.fresh", this.job.question));
      this.streamNode = el("div.a.streaming");
      this.liveNode = this.liveStatus(st);
      log.append(this.streamNode, this.liveNode);
      this.paintStream(this.job, false);
    }
    if (this.rangeAsk && !this.job && !this.thread) log.append(richText("div.q.fresh", this.rangeAsk.question), this.rangeCard());
    if (this.error) log.append(el("div.err", { text: this.error }));
    if (this.notice) log.append(el("div.ai-notice", { text: this.notice }));
    // 1.38.15: 쓰던 모델이 종료돼 다른 모델로 바꿨으면 한 번 알린다
    const rn = this.status?.retiredNotice;
    if (rn) log.append(el("div.ai-retired", { role: "status" },
      el("p", {}, el("strong", { text: `‘${rn.model}’ 모델은 ${rn.caught ? `${rn.fromText}부터 ${rn.label}에서 더 쓸 수 없습니다` : `${rn.fromText}부터 종료되어 쓸 수 없습니다`}.` }),
        document.createTextNode(rn.now ? ` 같은 회사의 ‘${rn.now}’로 바꿨습니다. 다른 모델을 쓰려면 AI 설정에서 고르십시오.` : " AI 설정에서 다른 모델을 고르십시오.")),
      el("div.row", {},
        el("button.link-btn", { type: "button", text: "AI 설정", onclick: () => window.yeobaek.ai.openSettings?.() }),
        el("button.link-btn", { type: "button", text: "확인", onclick: async () => { this.status = await window.yeobaek.ai.dismissRetired(); this.render(); } }))));
    // 비어 있으면 권하는 다음 질문을 회색으로 보여 주고 Tab으로 받는다. 보내면 칸을 비운다.
    const hint = this.job ? null : this.suggestion();
    this.input = el("textarea.ai-input", { rows: "1", placeholder: hint ? `${hint}   ⇥ Tab` : this.thread ? "이어서 묻기… (Enter 보내기, Shift+Enter 줄 바꿈)" : "이 문서에 대해 묻기… (Enter 보내기)", "aria-label": "AI에게 묻기" });
    this.input.addEventListener("keydown", (e) => {
      if (styleShortcut(e, this.input)) return;
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); const q = this.input.value; this.input.value = ""; this.ask(q); }
      if (e.key === "Tab" && !e.shiftKey && !this.input.value && hint) { e.preventDefault(); this.input.value = hint; this.input.dispatchEvent(new Event("input")); }
    });
    this.input.addEventListener("keydown", (e) => { if (e.key === "Escape" && this.job) { e.preventDefault(); this.stopJob(); } });
    // 채팅처럼: + 첨부 · 입력 칸 · 보내기(답하는 중에는 멈추기)
    const send = el("button.ai-send", { type: "button", title: "보내기 (Enter)", "aria-label": "보내기", disabled: true, onclick: () => { const q = this.input.value; this.input.value = ""; this.ask(q); } }, iconEl("arrowUpBold"));
    const stop = el("button.ai-stop", { type: "button", title: "멈추기 (Esc)", "aria-label": "멈추기", onclick: () => this.stopJob() }, iconEl("stop"));
    this.input.addEventListener("input", () => {
      send.disabled = !this.input.value.trim();
      this.input.style.height = "auto";
      this.input.style.height = `${Math.min(120, this.input.scrollHeight)}px`;
    });
    const action = this.job ? stop : send;
    const plus = el("button.ai-plus", { type: "button", title: "자료 첨부 (PDF·한글·워드·엑셀·파워포인트·그림·텍스트) · 파일을 이 칸으로 끌어 놓아도 됩니다", "aria-label": "자료 첨부", "aria-haspopup": "menu", "aria-expanded": "false" }, iconEl("add"));
    plus.addEventListener("click", () => this.openAttachMenu(plus));
    const chips = this.attachments.length ? el("div.ai-chips", {}, this.attachments.map((a, i) => el("span.ai-chip", {},
      fileBadge(a.image ? "image" : a.name, 18), el("span", { text: a.name }),
      el("button", { type: "button", title: "빼기", "aria-label": "빼기", onclick: () => { this.attachments.splice(i, 1); this.render(); } }, iconEl("close"))))) : null;
    const foot = el("div.ai-foot", {},
      this.thread ? el("button.link-btn", { type: "button", text: "새 대화", onclick: () => this.reset() }) : el("span"),
      this.effortChip(st),
      el("span.who", { text: st.team?.merge
        ? `${st.team.members.map((id) => st.providers[id].short).join("·")} 함께 · ${st.providers[st.team.editor]?.short ?? ""} 정리`
        : providerLabel({ provider: st.provider, model: st.providers[st.provider]?.model }) }));
    this.node.replaceChildren(head, scopes, log, el("div.ai-composer", {}, chips, el("div.ai-compose", {}, plus, this.input, action)), foot);
    if (this.node.grip) this.node.append(this.node.grip);
    log.scrollTop = log.scrollHeight;
  }

  // ---------- 읽을 범위·생각 깊이(1.38.18) ----------

  docKey() { return this.reader.doc?.path ?? this.reader.doc?.name ?? ""; }
  /** 이 문서에서 쓸 읽을 범위: 긴 문서 카드에서 고른 것이 있으면 그것, 없으면 칸에서 고른 것 */
  scopeNow() { return this.docScope.get(this.docKey()) ?? this.scopePref; }

  /**
   * 지금 쓰는 AI가 한 번에 읽을 수 있는 본문 글자 수. 모델의 입력 한도와 문서의 말(한글이 토큰을 더 쓴다)로 잰다.
   * 여럿에게 함께 물으면 가장 적게 읽는 AI에 맞춘다. 내 컴퓨터 AI·기기 안 AI는 LIMIT.local
   */
  capacity(sample) {
    if (this.limitOverride) return this.limitOverride;
    const st = this.status;
    const ids = st?.team?.merge && st.team.members.length > 1 ? st.team.members : [st?.provider];
    let cap = Infinity;
    for (const id of ids) {
      const pv = st?.providers?.[id];
      let c = id === "local" || pv?.onDevice ? LIMIT.local : Scope.budgetChars(pv?.ctx, sample, { fallback: LIMIT.cloud });
      if (pv?.maxChars) c = Math.min(c, pv.maxChars);
      cap = Math.min(cap, c);
    }
    return Number.isFinite(cap) ? cap : LIMIT.cloud;
  }
  /** 이 글자 수를 넘는 문서는 전체를 보내기 전에 읽을 범위를 묻는다 */
  askOver() {
    // askOverOverride: 자동 점검에서 ‘모델은 다 읽을 수 있지만 긴 문서’를 짧은 문서로 시험할 때만
    if (this.askOverOverride) return this.askOverOverride;
    if (this.limitOverride) return this.limitOverride;
    const st = this.status;
    return st?.provider === "local" || st?.providers?.[st?.provider]?.onDevice ? LIMIT.local : LIMIT.cloud;
  }

  /** ‘읽을 범위’ 줄: 대화를 시작하기 전에는 누구나 범위를 바꿀 수 있다(사용자 “사용자가 커스텀해서 볼 수 있게”) */
  scopeNote(picked, cur) {
    if (this.thread?.scope) return el("div.ai-scope-note", { text: `AI가 읽은 본문: ${this.thread.scope}` });
    const now = this.scopeNow();
    // 쪽 번호는 문서에 인쇄된 쪽수로 적는다(AI가 읽은 본문 줄·카드와 같게). 아직 읽지 않았으면 읽은 뒤 다시 그린다
    const pdf = this.reader.pdf;
    const labels = this.reader.labelCache?.pdf === pdf ? this.reader.labelCache.labels : [];
    if (pdf && this.reader.labelCache?.pdf !== pdf && this.labelsAsked !== pdf) {
      this.labelsAsked = pdf;
      this.reader.pageLabels().then(() => { if (this.open && !this.job && !this.thread && this.reader.pdf === pdf) this.render(); }).catch(() => {});
    }
    const lab = (i) => labels[i] ?? String(i + 1);
    const at = picked ? `고른 부분(${lab(picked.page)}쪽)` : `지금 보는 ${lab(cur - 1)}쪽`;
    const set = (mode) => {
      this.docScope.delete(this.docKey());
      this.scopePref = mode === "range" ? { mode, range: this.scopePref.range ?? [cur - 1, cur - 1] } : { mode };
      this.render();
    };
    const btn = el("button.ai-scope-btn", { type: "button", title: "AI가 읽을 범위 고르기", "aria-haspopup": "menu", "aria-label": `읽을 범위: ${SCOPE_NAMES[now.mode]}`,
      onclick: (e) => popMenu(e, [
        { label: "AI가 읽을 범위", disabled: true },
        ...Object.keys(SCOPE_NAMES).map((m) => ({ label: SCOPE_NAMES[m], hint: SCOPE_HINTS[m], checked: now.mode === m, run: () => set(m) })),
      ]) }, `${SCOPE_NAMES[now.mode]} ▾`);
    let tail;
    if (now.mode === "range") {
      const count = this.reader.pdf?.numPages ?? 1;
      const toIndex = (v) => {
        const t = String(v).trim();
        const k = labels.findIndex((x) => String(x) === t);
        if (k >= 0) return k;
        const n = parseInt(t, 10);
        return Number.isFinite(n) ? Math.min(count - 1, Math.max(0, n - 1)) : null;
      };
      const r = now.range ?? [cur - 1, cur - 1];
      const from = el("input.ai-range-num", { type: "text", inputmode: "numeric", value: lab(r[0]), "aria-label": "시작 쪽" });
      const to = el("input.ai-range-num", { type: "text", inputmode: "numeric", value: lab(r[1]), "aria-label": "끝 쪽" });
      const keep = () => {
        const a = toIndex(from.value), b = toIndex(to.value);
        if (a == null || b == null) return;
        this.scopePref = { mode: "range", range: [Math.min(a, b), Math.max(a, b)] };
      };
      [from, to].forEach((x) => { x.addEventListener("change", keep); x.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); keep(); this.input?.focus(); } }); });
      tail = el("span.ai-scope-range", {}, from, el("span", { text: "~" }), to, el("span", { text: "쪽만 읽습니다" }));
    } else {
      tail = el("span.ai-scope-say", { text: now.mode === "find" ? "문서 전체에서 찾아 읽습니다" : now.mode === "page" ? `${at}만 읽습니다` : picked ? `${at}과 문서 전체를 읽습니다` : "문서를 모두 읽습니다" });
    }
    return el("div.ai-scope-note.pick", {}, el("span.ai-scope-lab", { text: "읽을 범위" }), btn, tail);
  }

  /**
   * 생각 깊이(1.38.18, 사용자 “AI 모델들 중에서도 깊이를 선택할 수 있게”): 지금 쓰는 모델이 받는 단계만 보여 준다.
   * 받지 않는 모델(내 컴퓨터 AI 등)이나 여럿에게 함께 물을 때는 단추를 두지 않는다.
   */
  effortChip(st) {
    if (st.team?.merge && st.team.members.length > 1) return null;
    const pv = st.providers?.[st.provider];
    const levels = pv?.effort?.levels ?? [];
    if (!levels.length) return null;
    const value = pv.effort.value ?? "auto";
    return el("button.ai-effort", { type: "button", title: "생각 깊이 고르기 · 깊을수록 답이 늦고 사용량이 늘어납니다", "aria-haspopup": "dialog", "aria-label": `생각 깊이: ${EFFORT_NAMES[value]}`,
      onclick: (e) => this.effortPop(e.currentTarget, st.provider, levels, value) }, `생각 깊이 ${EFFORT_NAMES[value]} ▾`);
  }

  /** 생각 깊이 고르는 작은 창: 미끄럼 막대 하나(자동 → 낮음 … 최대) */
  effortPop(anchor, provider, levels, value) {
    document.querySelectorAll(".ai-effort-pop").forEach((n) => n.remove());
    const steps = ["auto", ...levels];
    const at = Math.max(0, steps.indexOf(value));
    const name = el("b.ai-effort-name", { text: EFFORT_NAMES[steps[at]] });
    const SAY = {
      auto: "따로 정하지 않고 모델의 기본값으로 답합니다.",
      low: "빨리 답합니다. 간단한 질문에 맞습니다.",
      medium: "대부분의 질문에 맞습니다.",
      high: "더 따져 보고 답합니다. 답이 늦어집니다.",
      xhigh: "오래 따져 봅니다. 어려운 논증·비교에 씁니다.",
      max: "가장 오래 생각합니다. 답이 많이 늦고 사용량이 크게 늘어납니다.",
    };
    const say = el("p.ai-effort-say", { text: SAY[steps[at]] });
    const range = el("input.ai-effort-range", { type: "range", min: "0", max: String(steps.length - 1), step: "1", value: String(at), "aria-label": "생각 깊이", "aria-valuetext": EFFORT_NAMES[steps[at]] });
    const paint = () => {
      const k = steps[Number(range.value)];
      name.textContent = EFFORT_NAMES[k];
      say.textContent = SAY[k];
      range.setAttribute("aria-valuetext", EFFORT_NAMES[k]);
      range.style.setProperty("--fill", `${steps.length > 1 ? (Number(range.value) / (steps.length - 1)) * 100 : 0}%`);
    };
    const apply = async () => {
      const k = steps[Number(range.value)];
      const r = await window.yeobaek.ai.save({ provider, effort: k });
      if (r?.ok) { this.status = r.value; this.reader.refreshAIBadge?.(); }
      else if (r?.error) this.reader.toast?.(r.error);
    };
    range.addEventListener("input", paint);
    range.addEventListener("change", apply);
    const pop = el("div.ai-effort-pop", { role: "dialog", "aria-label": "생각 깊이" },
      el("div.ai-effort-top", {}, el("span", { text: "생각 깊이" }), name),
      range,
      el("div.ai-effort-ends", { "aria-hidden": "true" }, el("span", { text: "빠르게" }), el("span", { text: "깊게" })),
      say,
      el("p.ai-effort-foot", { text: "이 모델이 받는 단계만 보입니다. 번역·낱말 찾기에는 쓰지 않습니다." }));
    document.body.append(pop);
    paint();
    const r = anchor.getBoundingClientRect();
    pop.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8))}px`;
    pop.style.top = `${Math.max(8, r.top - pop.offsetHeight - 6)}px`;
    const close = (ev) => {
      if (ev.type === "keydown" ? ev.key !== "Escape" : pop.contains(ev.target)) return;
      pop.remove();
      document.removeEventListener("mousedown", close, true);
      document.removeEventListener("keydown", close, true);
      if (this.open) this.render();
    };
    setTimeout(() => { document.addEventListener("mousedown", close, true); document.addEventListener("keydown", close, true); range.focus(); }, 0);
  }

  /**
   * 질문과 문서의 말이 다를 때(한국어 질문에 영어 문서): 문서에서 찾아볼 낱말을 AI에게 문서의 말로 받는다.
   * 낱말이 겹치지 않으면 질문과 맞는 쪽을 찾을 수 없어서다. 12초 안에 못 받으면 질문의 낱말만으로 찾는다.
   */
  async scopeWords(question, sample) {
    const prompt = `아래 질문에 답하려면 문서에서 어떤 낱말을 찾아봐야 할까요? 아래 본문 조각과 같은 언어로, 본문에 실제로 나올 법한 낱말·구를 12개까지 쉼표로만 적어요. 설명은 붙이지 않아요.\n\n질문: ${question}\n\n본문 조각:\n${sample.slice(0, 1200)}`;
    try {
      const h = startAI({ kind: "keywords", prompt, messages: [] }, () => {});
      const r = await Promise.race([h.done, new Promise((res) => setTimeout(() => res(null), 12000))]);
      if (!r) h.cancel?.();
      return r?.ok ? String(r.value?.text ?? "").slice(0, 600) : "";
    } catch { return ""; }
  }

  /**
   * 답을 기다리는 동안의 줄(2026-11-03 사용자 요청 “AI 대화도 인터랙티브하게, 얼마나 됐는지 보이게”):
   * 어느 AI가 · 지금 무엇을 하는지(본문 모으기 → 보내기 → 생각 → 쓰기) · 흐른 시간 · 번역은 나눈 조각 진행 막대
   */
  liveStatus(st) {
    const who = st?.team?.merge ? brandIcons(st.team.members) : brandIcon(st?.provider);
    const node = el("div.ai-live", { role: "status", "aria-live": "polite" },
      el("div.ai-live-row", {}, who, el("span.ai-dots", { "aria-hidden": "true" }, el("i"), el("i"), el("i")),
        el("span.ai-live-text"), el("span.ai-live-time"), el("span.ai-live-esc", { text: "Esc 멈추기" })),
      el("div.ai-live-bar", { hidden: true }, el("div.ai-live-fill")));
    clearInterval(this.liveTimer);
    this.liveTimer = setInterval(() => { if (this.job) this.tickStatus(); else clearInterval(this.liveTimer); }, 250);
    return node;
  }

  tickStatus() {
    const job = this.job, node = this.liveNode;
    if (!job || !node?.isConnected) return;
    const secs = (Date.now() - job.startedAt) / 1000;
    const len = job.text.replace(/\n\n\(\d+\/\d+\)$/, "").length;
    const text = job.stage ? job.stage
      : !len ? (secs < 1.2 ? "보내는 중" : "생각하는 중")
        : job.part ? `번역하는 중 · ${job.part.i + 1}/${job.part.n}조각 · ${len.toLocaleString()}자`
          : `답을 쓰는 중 · ${len.toLocaleString()}자`;
    const t = node.querySelector(".ai-live-text");
    if (t.textContent !== text) t.textContent = text;
    node.querySelector(".ai-live-time").textContent = secs < 60 ? `${secs.toFixed(secs < 10 ? 1 : 0)}초` : `${Math.floor(secs / 60)}분 ${Math.floor(secs % 60)}초`;
    node.classList.toggle("writing", len > 0);
    const bar = node.querySelector(".ai-live-bar");
    bar.hidden = !job.part || job.part.n < 2;
    if (job.part) node.querySelector(".ai-live-fill").style.width = `${Math.round(((job.part.i + (len ? 0.5 : 0.1)) / job.part.n) * 100)}%`;
  }

  /** 흘러 들어온 답을 그리고 끝에 깜빡이는 글자 자리를 둔다. 맨 아래를 보고 있을 때만 따라 내려간다 */
  paintStream(job, follow = true) {
    if (this.job !== job || !this.streamNode) return;
    const log = this.node.querySelector(".ai-log");
    const atBottom = !log || log.scrollHeight - log.scrollTop - log.clientHeight < 60;
    const body = job.text.replace(/\n\n\(\d+\/\d+\)$/, "");
    // 1.38.15: 마인드맵·퀴즈·카드·대본·도식은 다 올 때까지 움직이는 ‘만드는 중’ 화면과 센 개수를 보인다(같은 노드를 계속 써서 움직임이 끊기지 않게)
    const open = openBlock(body, job.studio);
    if (open) {
      if (this.buildNode?.dataset.kind !== open.kind) this.buildNode = buildingNode(open.kind);
      updateBuilding(this.buildNode, open.inside);
      this.streamNode.replaceChildren(...(open.before.trim() ? [renderAnswer(open.before)] : []), this.buildNode);
      this.tickStatus();
      if (follow && atBottom && log) log.scrollTop = log.scrollHeight;
      return;
    }
    this.buildNode = null;
    this.streamNode.replaceChildren(...(body ? [renderAnswer(body)] : []));
    if (body) {
      const last = this.streamNode.querySelector(".md > :last-child") ?? this.streamNode;
      (last.matches("ul, ol") ? last.lastElementChild ?? last : last).append(el("span.ai-caret", { "aria-hidden": "true" }));
    }
    this.tickStatus();
    if (follow && atBottom && log) log.scrollTop = log.scrollHeight;
  }

  bubble(msg, fresh = false, tool = null) {
    if (msg.role === "user") {
      return msg.files?.length
        ? el("div.q-wrap", {}, richText("div.q", msg.text), el("div.q-files", { text: msg.files.map((f) => `📎 ${f}`).join("  ") }))
        : richText("div.q", msg.text);
    }
    const copy = iconButton("copy", "복사", () => { navigator.clipboard.writeText(msg.text); this.reader.toast("복사했습니다"); });
    const keep = el("button.link-btn", { type: "button", text: "메모로 남기기", onclick: () => this.keepAsNote(msg.text) });
    const meta = msg.ms ? el("span.a-meta", { text: `${msg.who ? `${msg.who} · ` : ""}${(msg.ms / 1000).toFixed(1)}초` }) : null;
    const report = el("button.link-btn.a-report", { type: "button", text: "신고", title: "부적절하거나 틀린 AI 답을 알리십시오", onclick: () => reportAI({ provider: this.thread?.provider, model: this.thread?.model, version: this.reader.info?.version }) });
    return el(`div.a${fresh ? ".fresh" : ""}`, {}, renderAnswer(msg.text, { title: this.reader.doc?.name, tool, auto: fresh }), el("div.a-tools", {}, keep, copy, meta, report));
  }

  /** 멈추기: 본문을 모으는 중(아직 보내기 전)이면 그냥 그만둔다 */
  stopJob() {
    if (!this.job) return;
    if (this.job.handle) this.job.handle.cancel();
    else { this.job = null; this.render(); }
  }

  /** 밑줄 친 말을 AI 창에서 처음 묻는다(reader.aiExplain): 메모는 접고, 묻는 줄과 진행 줄을 먼저 보인다 */
  async beginMark(id, question, scope) {
    this.reader.rail.toggleCard(id, true);
    this.job?.handle?.cancel();
    this.thread = null;
    this.error = null;
    this.notice = null;
    const job = { question, text: "", handle: null, startedAt: Date.now(), stage: "고른 글 둘레를 읽는 중", markId: id, scope };
    this.job = job;
    await this.toggle(true);
    this.render();
    return job;
  }

  /** beginMark 다음: 준비한 대화로 묻고, 답은 이 창과 그 메모에 남긴다 */
  async runMark(job, thread) {
    if (this.job !== job) return;
    job.stage = null;
    const base = { ...thread, question: job.question, scope: job.scope, markId: job.markId };
    job.handle = startAI(base, (piece) => {
      job.text += piece;
      this.paintStream(job);
    });
    this.render();
    const r = await job.handle.done;
    if (this.job !== job) return;
    this.job = null;
    if (!r.ok) {
      this.error = r.code === "cancelled" ? null : r.error;
      if (r.code === "cancelled" && job.text) this.commit(base, job.text + "\n\n(멈춤)");
      this.render();
      return;
    }
    this.commit(base, r.value.text, r.value, Date.now() - job.startedAt);
    this.render();
  }

  /** 메모의 AI 대화를 이어 받는다(reader.aiToPanel) */
  openMarkThread(thread) {
    this.job?.handle?.cancel();
    this.job = null;
    this.thread = thread;
    this.error = null;
    this.notice = null;
    this.attachments = [];
    this.render();
    setTimeout(() => this.input?.focus(), 30);
  }

  reset() {
    this.rangeAsk = null;
    this.job?.handle?.cancel();
    this.job = null;
    this.thread = null;
    this.error = null;
    this.notice = null;
    this.render();
  }

  /**
   * 문서 전체 본문을 모은다. 상한을 넘는 긴 문서는 지금 보는 쪽(또는 고른 글이 있는 쪽)에서 앞뒤로 넓혀 가며 채우고 알린다.
   * 맨 앞에 ‘이 부분’(고른 글, 없으면 지금 보는 쪽)을 따로 적어 질문이 어디를 가리키는지 알게 한다.
   */
  async scopeText(range = null, opts = {}) {
    const reader = this.reader;
    // 읽을 범위(1.38.18): whole 문서 전체 · find 질문과 맞는 쪽 · page 지금 보는 쪽. range를 주면 그 쪽들
    const mode = range ? "range" : opts.mode ?? "whole";
    const job = this.job;
    // 문서를 바꾸는 중이면 다 바뀐 뒤에 읽는다(아스트라 6차: 바꾸는 사이 옛 문서 글을 보냄)
    // 쪽을 더하거나 옮기는 중이면 끝날 때까지 기다린다(아스트라 11차: 되돌리는 사이 보이는 쪽과 다른 쪽 글을 보냄)
    if (reader.docMismatch) throw new Error("문서를 닫았다가 다시 연 뒤 물으십시오");
    const waitFrom = Date.now();
    for (let w = 0; (reader.pageEditing || reader.swapping) && w < 600; w++) await new Promise((r) => setTimeout(r, 100));
    if (reader.pageEditing || reader.swapping) throw new Error("쪽 편집이 끝나지 않아 질문을 보내지 않았습니다");
    // 기다리는 사이 문서를 다시 읽다 실패했으면 그만둔다(아스트라 12차: 실패 뒤 화면과 다른 쪽의 인식 글을 보냄)
    if ((reader.loadFailedAt ?? 0) >= waitFrom || reader.docMismatch) throw new Error("문서를 다시 여는 데 실패해 질문을 보내지 않았습니다");
    if (job && this.job !== job) return { text: "", label: "" };
    const count = reader.pdf.numPages;
    // 고른 글은 기다리기 전에 붙잡아 둔다(아스트라 검수: 준비하는 사이 다른 글을 고르면 그 글이 갔다)
    const selInfo = reader.selectionInfo();
    const picked = reader.pickedText();
    const current = picked ? picked.page : Math.min(count - 1, Math.max(0, (reader.viewer.currentPageNumber ?? 1) - 1));
    // 모델이 한 번에 읽을 수 있는 양(1.38.18): 전에는 모델과 상관없이 12만 자였다. limitOverride: 자동 점검에서 짧은 문서로 긴 문서 흐름을 시험할 때만
    const limit = this.capacity(cleanText(await reader.pageText(current).catch(() => "")).slice(0, 4000));
    const askOver = Math.min(limit, this.askOver());
    // 쪽 번호는 문서에 인쇄된 쪽수로(1.24, 사용자 “PDF상 1쪽이지만 222쪽이면 222쪽이라고 말해야”)
    // 아스트라 검수: 멈춘 뒤에도 남은 쪽을 계속 글자 인식했고, 인식에 실패한 쪽은 깨진 글을 그대로 보냈다. 문서가 바뀌어도 멈춘다
    const pdf = reader.pdf, gen = reader.docGen ?? 0;
    const gone = () => (job && this.job !== job) || reader.pdf !== pdf || (reader.docGen ?? 0) !== gen;
    const labels = await reader.pageLabels(gone);
    if (gone()) return { text: "", label: "" };
    const lab = (i) => labels[i] ?? String(i + 1);
    // 1.38.17: 글자 층이 깨진 PDF는 쪽마다 글자 인식한 글을 보낸다(깨진 글을 보내면 AI가 엉뚱한 글자를 근거로 옮겨 적었다)
    const broken = (await reader.ensureLayerVerdict?.(gone)) === true;
    if (gone()) return { text: "", label: "" };
    // 고른 글도 깨진 글자 층에서 왔으면 화면 글자로 다시 읽는다. 못 읽으면 글은 빼고 자리만 알린다(아스트라 검수: 본문에서 뺀 쪽의 깨진 글이 ‘이 부분’으로 갔다)
    let pickedText = picked?.text ?? "";
    // 고른 글이 걸친 쪽 모두를 본다(아스트라 4차: 멀쩡한 6쪽에서 깨진 7쪽까지 고르면 7쪽의 깨진 글이 그대로 감)
    const info = picked && selInfo && selInfo.text === picked.text ? selInfo : null;
    // 입력 칸으로 옮겨 가 고르기가 풀려도 고른 글이 걸친 쪽을 모두 안다(pickedText의 pages, 아스트라 5차)
    const selPages = new Set(info ? info.parts.map((q) => q.page) : picked ? picked.pages ?? [picked.page] : []);
    const BAD = /[\uFFFD\uE000-\uF8FF]/;
    const pickedBroken = !!picked && (reader.strongBroken?.(pickedText) || BAD.test(pickedText) || [...selPages].some((q) => reader.brokenPages?.has(q)));
    if (picked && (broken || pickedBroken)) {
      // 문서가 깨진 것으로 판정됐거나 고른 글 자체가 깨졌으면 고른 자리를 화면 글자로 읽는다(한 쪽 안에서 고른 것만). 못 읽으면 글은 빼고 자리만 알린다
      const seen = info && selPages.size === 1 ? await reader.screenText(info, { force: true }).catch(() => null) : null;
      if (gone()) return { text: "", label: "" };
      pickedText = seen && seen !== info.text && !reader.strongBroken?.(seen) && !BAD.test(seen) ? seen : "";

    }
    const focusOf = (txt) => picked
      ? txt
        ? `이 부분(질문의 ‘이 부분’·‘여기’는 이 글을 가리켜요. ${lab(picked.page)}쪽에서 고른 글):\n${txt}`
        : `이 부분: 읽는 사람이 ${lab(picked.page)}쪽에서 글을 골랐어요(글자 정보가 깨져 고른 글은 옮기지 못했어요). 질문의 ‘이 부분’·‘여기’는 그 쪽을 가리켜요.`
      : `이 부분: 읽는 사람이 지금 ${lab(current)}쪽을 보고 있어요. 질문의 ‘이 부분’·‘여기’는 ${lab(current)}쪽을 가리켜요.`;
    let focus = focusOf(pickedText);
    const bodies = new Map();
    // 인식한 글을 보낸 쪽: 실제로 보낸 쪽만 대화에 적어 두고, 근거 찾기는 그 쪽에서만 인식한 낱말을 쓴다
    const ocrHit = new Set();
    let used = focus.length;
    let cut = false;
    // 지금 쪽 → 다음 쪽 → 앞쪽 → … 순서로 채운다(다 들어가면 결국 문서 전체). 고른 범위가 있으면 그 범위를 앞에서부터, ‘지금 보는 쪽’이면 그 쪽만
    if (range) range = [Math.min(count - 1, Math.max(0, range[0])), Math.min(count - 1, Math.max(0, range[1]))];
    const order = range ? Array.from({ length: range[1] - range[0] + 1 }, (_, k) => range[0] + k) : [current];
    for (let d = 1; !range && mode !== "page" && order.length < count; d++) {
      if (current + d < count) order.push(current + d);
      if (current - d >= 0) order.push(current - d);
    }
    // 질문과 맞는 쪽을 찾을 때는 문서 전체의 글을 모은 뒤 고른다. 글자 층이 깨진 문서는 쪽마다 글자 인식을 해야 해 전처럼 둘레만 읽는다
    const findAll = mode === "find" && !broken;
    /** 쪽 글(머리표 없이): 질문과 맞는 쪽을 고르고, 쪽마다 앞부분만 보낼 때 쓴다 */
    const raw = new Map();
    let read = 0, missed = 0, imageOnly = 0, noText = 0, scanLeft = 0;
    const missedPages = new Set();
    // 스캔한 쪽을 한 질문에 몇 쪽까지 글자 인식할지(1.38.18): 전에는 10쪽이라 스캔한 책은 보던 쪽 둘레 10쪽만 갔다.
    // 쪽 범위를 정했으면 그 범위는 다 인식한다. 그 밖에는 40쪽 또는 90초까지 하고, 남은 쪽은 몇 쪽인지 알린다
    const scanCap = this.scanCapOverride ?? (range ? Infinity : 40), scanUntil = range ? Infinity : Date.now() + 90000;
    for (const i of order) {
      if (gone()) return { text: "", label: "" };
      let body;
      if (findAll && job && (read++ % 25 === 0)) { job.stage = `문서 전체에서 질문과 맞는 쪽을 찾는 중(${read}/${count}쪽)`; this.render(); }
      if (broken) {
        if (job) job.stage = `글자 정보가 깨진 PDF라 화면의 글자를 인식하는 중(${++read}/${order.length}쪽)`;
        this.render();
        const ok = await reader.contextPage(i, true, gone);
        if (gone()) return { text: "", label: "" };
        if (ok === false) { missed++; missedPages.add(i); continue; }
        body = cleanText(reader.pageTextNow(i) ?? "");
        // 인식했는데 글이 없는 쪽도 센다(‘문서 전체’라고 적지 않게, 아스트라 6차)
        if (!body.replace(/[\s\uFFFD\uE000-\uF8FF]/g, "")) { noText++; continue; }
        ocrHit.add(i);
      } else {
        body = cleanText(await reader.pageText(i));
        if (gone()) return { text: "", label: "" };
        // 깨졌는지는 글자 층 글만 보고 정한다(인식한 글을 덧붙인 뒤 보면 그 글의 깨진 글자 때문에 다시 인식해 글자 층 글을 잃었다, 아스트라 6차).
        // 문서 판정은 앞 6쪽만 본다. 뒤쪽에 깨진 쪽이 있으면 그 쪽만 글자 인식해 보낸다(아스트라 검수: 7쪽의 � 글자가 그대로 감)
        // 짧은 쪽(20글자 아래)은 깨진 글자가 섞여도 바꾸지 않고 아래에서 인식한 글을 덧붙인다(아스트라 7차: ‘N=50��’의 50이 사라지고 인식한 500만 감)
        const nativeBroken = body.replace(/\s/g, "").length >= 20 && reader.strongBroken?.(body);
        if (nativeBroken) {
          if (job) job.stage = `글자 정보가 깨진 쪽이라 화면의 글자를 인식하는 중(${lab(i)}쪽)`;
          this.render();
          const seen = await reader.ocrPageText(i);
          if (gone()) return { text: "", label: "" };
          if (seen == null) { missed++; missedPages.add(i); continue; }
          (reader.brokenPages ??= new Set()).add(i);
          body = cleanText(seen);
          ocrHit.add(i);
        }
        // 글자 층이 없는 쪽(스캔한 그림만 있는 쪽)은 글자 인식한 글을 보낸다(아스트라 4차: 둘째 쪽이 그림뿐이면 첫 쪽만 보내고 ‘문서 전체’라고 적음).
        // 이미 인식해 둔 글이 있으면 그것을, 없으면 scanCap쪽까지 인식한다. 그 뒤의 글자 없는 쪽은 빼고 몇 쪽 뺐는지 알린다.
        // 글자 층에 있던 글은 버리지 않는다: 인식한 글은 덧붙이기만 하고, 인식에 실패해도 있던 글은 보낸다(아스트라 5차: ‘Conclusion’ 쪽이 빠지고 ‘Total: 10’이 ‘1000’으로 바뀜)
        if (!nativeBroken && body.replace(/\s/g, "").length < 20) {
          let seen = reader.ocrText?.get(i) ?? null;
          const capped = imageOnly >= scanCap || Date.now() > scanUntil;
          if (seen == null && capped && !body) { scanLeft++; continue; }
          if (seen == null && !capped) {
            imageOnly++;
            if (job) job.stage = `글자가 없는 쪽이라 화면의 글자를 인식하는 중(${lab(i)}쪽 · ${imageOnly}번째)`;
            this.render();
            seen = await reader.ocrPageText(i);
            if (gone()) return { text: "", label: "" };
            if (seen == null && !body) { missed++; missedPages.add(i); continue; }
          }
          const extra = cleanText(seen ?? "");
          const nb = body.replace(/[\s\uFFFD\uE000-\uF8FF]/g, ""), ne = extra.replace(/[\s\uFFFD\uE000-\uF8FF]/g, "");
          // 인식한 글이 글자 층 글보다 더 있으면 따로 표시해 덧붙인다(글자 층 글은 그대로). 근거 찾기도 인식한 낱말에서 찾게 표시해 둔다
          if (ne && ne !== nb && ne.length > nb.length) {
            body = nb ? `${body}\n[화면 글자 인식] ${extra}` : extra;
            ocrHit.add(i);
          }
          if (!body) { noText++; continue; }
        }
      }
      if (gone()) return { text: "", label: "" };
      // 깨진 글자(� 등)가 몇 개 섞인 쪽은 그 글자만 빼고 보낸다(아스트라 5차: 멀쩡한 쪽의 � 한 글자가 그대로 감)
      // 빈칸으로 바꾼다: 그냥 빼면 ‘1�5’가 ‘15’라는 새 수가 됐다(아스트라 6차)
      body = body.replace(/[\uFFFD\uE000-\uF8FF]/g, " ").replace(/[ \t]{2,}/g, " ");
      // 깨진 글자만 있던 쪽은 빈칸만 남는다: 글자 없는 쪽으로 센다(아스트라 8차: ‘문서 전체’라고 적음)
      if (!body.trim()) { ocrHit.delete(i); noText++; continue; }
      const chunk = `[${lab(i)}쪽]\n${body}\n\n`;
      if (!findAll && used + chunk.length > limit) { cut = true; break; }
      bodies.set(i, chunk);
      raw.set(i, body);
      used += chunk.length;
    }
    if (job && this.job === job && /글자를 인식하는 중|맞는 쪽을 찾는 중/.test(job.stage || "")) job.stage = "문서를 읽는 중";
    // ---- 질문과 맞는 쪽 고르기(1.38.18): 문서가 한 번에 보낼 양에 다 들어가면 그대로 다 보낸다
    let partial = range ? "range" : null, found = null;
    if (findAll && used > askOver) {
      const question = String(opts.question ?? "");
      const texts = Array.from({ length: count }, (_, i) => raw.get(i) ?? "");
      const budget = askOver - focus.length;
      let pick = { match: false };
      if (!Scope.overview(question)) {
        let query = Scope.terms(question);
        if (pickedText) query = query.concat(Scope.terms(pickedText.slice(0, 400), 0.5));
        const docSample = texts.filter(Boolean).slice(0, 3).join(" ").slice(0, 3000);
        if (question && Scope.crossLingual(question, docSample)) {
          if (job) { job.stage = "문서에서 찾아볼 낱말을 고르는 중"; this.render(); }
          query = query.concat(Scope.terms(await this.scopeWords(question, docSample)));
          if (gone()) return { text: "", label: "" };
        }
        pick = Scope.choose({ lens: texts.map((t, i) => (t ? bodies.get(i).length : 0)), ranked: Scope.rank(texts, query), focus: current, budget });
      }
      if (pick.match && pick.pages.length) {
        for (const i of [...bodies.keys()]) if (!pick.pages.includes(i)) bodies.delete(i);
        partial = "find";
        found = { kind: "find", pages: pick.pages.length };
      } else {
        // 맞는 쪽을 가리지 못하면(요약해 달라는 질문 등) 쪽마다 앞부분만 보내 문서 전체를 훑게 한다
        const quota = Scope.sampleQuota(bodies.size, budget);
        for (const i of [...bodies.keys()]) bodies.set(i, `[${lab(i)}쪽]\n${Scope.head(raw.get(i), quota)}\n\n`);
        // 쪽이 아주 많아 그래도 넘치면 고르게 건너뛰며 넣는다
        const keys = [...bodies.keys()].sort((x, y) => x - y);
        let total = keys.reduce((n, i) => n + bodies.get(i).length, 0);
        for (let step = 2; total > budget && step < 64; step++) {
          for (const [k, i] of keys.entries()) if (k % step && i !== current && bodies.has(i)) { total -= bodies.get(i).length; bodies.delete(i); if (total <= budget) break; }
        }
        partial = "sample";
        found = { kind: "sample", pages: bodies.size };
      }
      used = focus.length + [...bodies.values()].reduce((n, c) => n + c.length, 0);
    }
    // 고른 쪽을 본문에서 뺐거나(인식 실패) 그 쪽이 깨진 쪽이면, 화면 글자로 읽지 못한 고른 글은 보내지 않는다
    if (picked && pickedText && pickedText === picked.text && [...selPages].some((q) => missedPages.has(q) || reader.brokenPages?.has(q))) focus = focusOf("");
    if (missed) this.notice = `글자를 인식하지 못한 ${missed}쪽은 AI에게 보내지 않았습니다. 그 쪽을 다시 보내려면 같은 질문을 한 번 더 보내십시오.`;
    else if (scanLeft) this.notice = `스캔한 쪽이 많아 ${imageOnly}쪽만 글자를 인식해 보냈습니다. 남은 ${scanLeft}쪽은 ‘읽을 범위’에서 쪽 범위를 정해 묻거나, ‘글자 인식’으로 문서 전체를 인식한 뒤 물으십시오.`;
    else if (noText) this.notice = `글자가 없는 ${noText}쪽은 AI에게 보내지 않았습니다.`;
    const pages = [...bodies.keys()].sort((x, y) => x - y);
    if (!pages.length) return { text: "", label: "" };
    const text = `${focus}\n\n본문:\n${pages.map((i) => bodies.get(i)).join("").trim()}`;
    const span = `${lab(pages[0])}~${lab(pages.at(-1))}쪽`;
    // 문서가 한 번에 보낼 양을 넘으면 보내지 않고 어느 쪽을 읽을지 묻는다(2026-11-15 사용자: “문서가 길면 선택을 하게 해서 보게끔”)
    // 1.38.18: 모델이 다 읽을 수 있어도 긴 문서(askOver를 넘는 것)는 한 번 묻는다. 전체를 보내면 답이 늦고 사용량이 많이 들기 때문이다.
    // 물어서 고른 뒤(opts.confirmed)에는 다시 묻지 않는다. 글자 층이 깨진 문서의 ‘질문과 맞는 쪽’은 둘레만 읽으므로 넘치면 여기로 온다
    const tooLong = cut || (mode === "whole" && used > askOver && !opts.confirmed);
    if (tooLong && !range && (mode === "whole" || (mode === "find" && cut))) {
      let fromStart = 0, room = askOver - focus.length;
      for (let i = 0; i < count; i++) {
        if (gone()) return { text: "", label: "" };
        const n = cleanText(await reader.pageText(i)).length + 12;
        if (n > room) break;
        room -= n; fromStart = i;
      }
      if (gone()) return { text: "", label: "" };
      // ‘지금 보는 쪽 둘레’: 지금 쪽에서 앞뒤로 넓혀 askOver에 들어가는 만큼
      const lenOf = (i) => bodies.get(i)?.length ?? Infinity;
      let a = bodies.has(current) ? current : pages[0], b = a, left = askOver - focus.length - lenOf(a);
      for (let moved = true; moved;) {
        moved = false;
        if (b + 1 < count && lenOf(b + 1) <= left) { b++; left -= lenOf(b); moved = true; }
        if (a - 1 >= 0 && lenOf(a - 1) <= left) { a--; left -= lenOf(a); moved = true; }
      }
      return { choose: { total: count, around: [a, b], fits: b - a + 1, fromStart: [0, fromStart], current, labels, wholeFits: !cut, canFind: !broken, chars: used } };
    }
    if (cut) this.notice = `고른 범위가 한 번에 보낼 양을 넘어 ${span}까지만 AI에게 보냈습니다. 나머지는 ‘새 대화’에서 그 범위를 골라 물으십시오.`;
    // 글자를 인식하지 못해 뺀 쪽이 있으면 ‘문서 전체’라고 적지 않는다
    const left = missed + noText + scanLeft;
    // 읽지 못해 빠진 쪽이 있으면 AI에게도 문서 일부라고 알린다(1.38.18)
    if (left && !partial) partial = "some";
    const whole = left ? `문서 ${count}쪽 중 ${count - left}쪽` : count === 1 ? "문서 전체(1쪽)" : `문서 전체(${count}쪽)`;
    // 고른 글만 인식한 쪽은 넣지 않는다: 쪽 전체의 인식 낱말은 AI에게 보내지 않았다(아스트라 9차)
    const label = range ? `${span}${cut ? ", 고른 범위 일부" : ""}${left ? `, ${left}쪽 빠짐` : ""}`
      : found?.kind === "find" ? `문서 ${count}쪽 가운데 질문과 맞는 ${found.pages}쪽(${Scope.spans(pages, lab)}쪽)`
      : found?.kind === "sample" ? `문서 ${count}쪽을 쪽마다 앞부분만`
      : mode === "page" && count > 1 ? `${lab(pages[0])}쪽` : whole;
    if (found?.kind === "sample" && !this.notice) this.notice = "질문과 맞는 쪽을 가려내지 못해 쪽마다 앞부분만 보냈습니다. 자세히 물으려면 ‘읽을 범위’에서 쪽 범위를 정하십시오.";
    return { text, ocrPages: pages.filter((i) => ocrHit.has(i)), ocrDoc: reader.structKey, label, ...(partial && (partial !== "range" || count > 1) ? { partial } : {}) };
  }

  /**
   * 긴 문서: 어느 쪽을 AI에게 보낼지 고르는 카드(2026-11-15). 지금 쪽 둘레 · 처음부터 · 직접 정하기.
   * 쪽 칸은 문서에 인쇄된 쪽수로 적고 읽는다(없으면 PDF 쪽 순서).
   */
  rangeCard() {
    const R = this.rangeAsk;
    const lab = (i) => R.labels[i] ?? String(i + 1);
    const toIndex = (v) => {
      const t = String(v).trim();
      const k = R.labels.findIndex((x) => String(x) === t);
      if (k >= 0) return k;
      const n = parseInt(t, 10);
      return Number.isFinite(n) ? Math.min(R.total - 1, Math.max(0, n - 1)) : null;
    };
    const from = el("input.ai-range-num", { type: "text", inputmode: "numeric", value: lab(R.around[0]), "aria-label": "시작 쪽" });
    const to = el("input.ai-range-num", { type: "text", inputmode: "numeric", value: lab(R.around[1]), "aria-label": "끝 쪽" });
    const option = (id, title, sub) => el(`button.ai-range-opt${R.pick === id ? ".on" : ""}`, { type: "button", "aria-pressed": String(R.pick === id), onclick: () => { R.pick = id; this.render(); } },
      el("span.ai-range-check", { "aria-hidden": "true" }), el("span.ai-range-txt", {}, el("b", { text: title }), sub ? el("small", { text: sub }) : null));
    const go = () => {
      // 질문과 맞는 쪽·문서 전체를 고르면 이 문서에서는 계속 그렇게 읽는다(‘읽을 범위’에서 바꾼다)
      if (R.pick === "find" || R.pick === "whole") {
        this.docScope.set(this.docKey(), { mode: R.pick });
        this.notice = null;
        return this.ask(R.question, { mode: R.pick, confirmed: true, att: R.att, studio: R.studio });
      }
      let range = R.pick === "start" ? R.fromStart : R.around;
      if (R.pick === "custom") {
        const a = toIndex(from.value), b = toIndex(to.value);
        if (a == null || b == null) { this.notice = "쪽 번호를 숫자로 적으십시오"; this.render(); return; }
        range = [Math.min(a, b), Math.max(a, b)];
      }
      this.notice = null;
      this.ask(R.question, { range, att: R.att, studio: R.studio });
    };
    const custom = el(`div.ai-range-opt.custom${R.pick === "custom" ? ".on" : ""}`, { role: "button", tabindex: "0", "aria-pressed": String(R.pick === "custom"), onclick: (e) => { if (e.target.tagName !== "INPUT" && R.pick !== "custom") { R.pick = "custom"; this.render(); } } },
      el("span.ai-range-check", { "aria-hidden": "true" }),
      el("span.ai-range-txt", {}, el("b", { text: "직접 정하기" }), el("span.ai-range-row", {}, from, el("span", { text: "~" }), to, el("span", { text: "쪽" }))));
    [from, to].forEach((x) => x.addEventListener("focus", () => { if (R.pick !== "custom") { R.pick = "custom"; custom.classList.add("on"); custom.parentNode?.querySelectorAll(".ai-range-opt").forEach((o) => o !== custom && o.classList.remove("on")); } }));
    [from, to].forEach((x) => x.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } }));
    return el("div.ai-range", { role: "group", "aria-label": "AI에게 보낼 쪽 고르기" },
      el("p.ai-range-head", { text: R.wholeFits
        ? `이 문서는 ${R.total}쪽으로 깁니다. 전체를 보내면 답이 늦고 사용량이 많이 듭니다. AI가 읽을 범위를 고르십시오.`
        : `이 문서는 ${R.total}쪽이라 한 번에 다 보낼 수 없습니다. AI가 읽을 범위를 고르십시오.` }),
      el("div.ai-range-list", {},
        R.canFind ? option("find", "질문과 맞는 쪽", "문서 전체에서 찾아 그 쪽만 읽습니다") : null,
        R.wholeFits ? option("whole", "문서 전체", `${R.total}쪽을 모두 읽습니다`) : null,
        option("around", `지금 보는 쪽 둘레`, `${lab(R.around[0])}~${lab(R.around[1])}쪽`),
        option("start", `처음부터`, `${lab(R.fromStart[0])}~${lab(R.fromStart[1])}쪽`),
        custom),
      el("div.ai-range-foot", {},
        el("button.btn", { type: "button", text: "취소", onclick: () => { if (R.att?.items) this.attachments.push(...R.att.items); this.rangeAsk = null; this.render(); } }),
        el("button.btn.primary", { type: "button", text: "이 범위로 묻기", onclick: go })));
  }

  /** 번역할 글: 고른 글, 없으면 지금 보는 쪽(문서 전체 번역은 ‘문서 번역’에서) */
  async translateText() {
    const reader = this.reader;
    const picked = reader.pickedText();
    if (picked) return { text: picked.text, label: `고른 부분, ${picked.page + 1}쪽` };
    const i = (reader.viewer.currentPageNumber ?? 1) - 1;
    return { text: cleanText(await reader.pageText(i)), label: `${i + 1}쪽` };
  }

  /** 고른 범위를 번역한다. 긴 본문은 나눠 차례로 옮기며 흘러나오는 대로 보여 준다. */
  async translateScope() {
    if (this.job || this.thread) return;
    this.error = null;
    this.notice = null;
    const { text: body, label } = await this.translateText();
    if (!body) {
      this.error = "이 쪽에는 글자가 없습니다. 스캔한 PDF라면 먼저 글자 인식을 하십시오.";
      this.render();
      return;
    }
    const chunks = splitText(body, 6000);
    const job = { question: TRANSLATE, text: "", handle: null, startedAt: Date.now(), part: { i: 0, n: chunks.length } };
    this.job = job;
    this.render();
    let done = "";
    let meta = null;
    for (let i = 0; i < chunks.length; i++) {
      if (this.job !== job) return;
      const part = { kind: "translate", title: this.reader.doc.name, scope: label, text: chunks[i], messages: [] };
      let chunkText = "";
      job.part = { i, n: chunks.length };
      job.handle = startAI(part, (piece) => {
        chunkText += piece;
        job.text = done + (done && chunkText ? "\n\n" : "") + chunkText;
        this.paintStream(job);
      });
      const r = await job.handle.done;
      if (this.job !== job) return;
      if (!r.ok) {
        this.error = r.code === "cancelled" ? null : r.error;
        if (done) this.commit({ kind: "translate", title: this.reader.doc.name, scope: label, text: body, question: TRANSLATE, messages: [] }, `${done}\n\n(여기까지 옮겼습니다)`);
        this.job = null;
        this.render();
        return;
      }
      done += (done ? "\n\n" : "") + r.value.text;
      meta = r.value;
    }
    this.job = null;
    this.commit({ kind: "translate", title: this.reader.doc.name, scope: label, text: body, question: TRANSLATE, messages: [] }, done, meta, Date.now() - job.startedAt);
    this.render();
  }

  /**
   * 문서로 만들기(1.38.15): 팟캐스트·마인드맵·학습 가이드 등. 대화에는 짧은 이름만 남기고 자세한 지시는 메인(ai.js STUDIO)이 붙인다.
   * 고른 AI·무료 AI 목소리에 따라 되는 것과 안내를 함께 보인다
   */
  studioTiles(st) {
    const small = ["local", "apple", "nano"].includes(st?.provider);
    const box = el("div.st-box", {}, el("div.st-title", { text: "문서로 만들기" }),
      el("div.st-grid", {}, STUDIO_TOOLS.map((t) => {
        const b = el("button.st-tile", { type: "button", title: t.note, "data-tool": t.id }, el("span.st-label", { text: t.label }), el("span.st-sub", { text: t.note }));
        b.addEventListener("click", () => this.ask(t.ask, { studio: t.id }));
        return b;
      })));
    const notes = el("div.st-notes");
    if (small) notes.append(el("p", { text: `지금 고른 ${PROVIDER_SHORT[st.provider] ?? "AI"}는 한 번에 읽는 양이 적어 긴 문서는 앞부분만 보고 만듭니다. 긴 문서는 Gemini·ChatGPT·Claude가 낫습니다.` }));
    box.append(notes);
    import("./lib/freevoice.js").then((m) => m.freeVoice.state()).catch(() => null).then((v) => {
      if (v?.installed) return;
      const tile = box.querySelector('[data-tool="podcast"] .st-sub');
      if (tile) tile.textContent = "대본은 바로 만듭니다. 음성은 무료 AI 목소리(약 410MB)를 받아야 합니다.";
    });
    return box;
  }

  async ask(raw, opts = {}) {
    const question = (raw || "").trim();
    if (question === TRANSLATE && !this.thread && !this.attachments.length) return this.translateScope();
    if (!question || this.job) return;
    // 원본과 화면 문서가 어긋난 뒤에는 이어 묻는 질문도 보내지 않는다(아스트라 17차)
    if (this.reader?.docMismatch) { this.error = "문서를 닫았다가 다시 연 뒤 물으십시오"; this.render(); return; }
    this.error = null;
    this.rangeAsk = null;
    const att = opts.att ?? this.takeAttachments();
    const job = { question, text: "", handle: null, startedAt: Date.now(), stage: null, studio: opts.studio ?? null };
    let thread;
    if (!this.thread) {
      this.notice = null;
      // 본문을 모으는 동안에도 보낸 질문과 진행 줄을 먼저 보여 준다(문서 전체는 몇 초 걸린다)
      job.stage = "문서를 읽는 중";
      this.job = job;
      this.render();
      let scope;
      // 읽을 범위(1.38.18): 카드에서 방금 고른 것(opts) → 이 문서에 적어 둔 것 → 칸에서 고른 것
      const pref = opts.range || opts.mode ? null : this.scopeNow();
      const range = opts.range ?? (pref?.mode === "range" ? pref.range ?? null : null);
      const mode = opts.mode ?? (pref?.mode === "range" ? "whole" : pref?.mode ?? "whole");
      const confirmed = !!opts.confirmed || (mode === "whole" && this.docScope.get(this.docKey())?.mode === "whole");
      try { scope = await this.scopeText(range, { mode, question, confirmed }); }
      catch (err) {
        if (this.job === job) { this.job = null; this.error = `문서를 읽지 못했습니다: ${err?.message || err}`; this.render(); }
        return;
      }
      if (this.job !== job) return;
      job.stage = null;
      if (scope.choose) {
        this.job = null;
        this.rangeAsk = { question, att, studio: opts.studio ?? null, ...scope.choose, pick: scope.choose.canFind ? "find" : "around" };
        this.render();
        return;
      }
      const { text, label, ocrPages, ocrDoc, partial } = scope;
      if (!text) {
        this.job = null;
        this.error = "문서에서 글자를 읽지 못했습니다. 스캔한 PDF라면 먼저 글자 인식을 하십시오.";
        this.render();
        return;
      }
      thread = { kind: "document", id: uuid(), at: Date.now(), page: (this.reader.viewer?.currentPageNumber ?? 1) - 1, title: this.reader.doc.name, scope: label, text, question, messages: [], ...(partial ? { partial } : {}), ...(ocrPages?.length ? { ocrPages, ocrDoc } : {}), ...(opts.studio ? { studio: opts.studio } : {}),
        ...(att.files ? { attachedFiles: att.files, attachedText: att.text, attachedImages: att.images } : {}), ...(att.paths ? { attachedPaths: att.paths } : {}) };
    } else {
      thread = { ...this.thread, ...(att.paths ? { attachedPaths: { ...(this.thread.attachedPaths ?? {}), ...att.paths } } : {}), messages: [...this.thread.messages, { role: "user", text: question, ...(opts.studio ? { studio: opts.studio } : {}), ...(att.files ? { files: att.files, attachedText: att.text, images: att.images } : {}) }] };
    }
    this.job = job;
    this.render();
    let r;
    try {
      job.handle = startAI(thread, (piece) => {
        job.text += piece;
        this.paintStream(job);
      });
      r = await job.handle.done;
    } catch (err) {
      r = { ok: false, error: `AI에게 보내지 못했습니다: ${err?.message || err}` };
    }
    if (this.job !== job) return;
    this.job = null;
    if (!r.ok) {
      // 1.38.18: AI가 본문이 너무 길다고 거절하면(모델 한도를 어림한 값이 실제보다 컸을 때) 줄어든 한도로 읽을 범위를 다시 묻는다
      if (r.code === "context" && !this.thread && !opts.shrunk && !job.text) {
        this.status = await window.yeobaek.ai.status().catch(() => this.status);
        this.docScope.delete(this.docKey());
        this.notice = "이 AI가 한 번에 읽을 수 있는 양을 넘어 읽을 범위를 다시 묻습니다.";
        this.render();
        return this.ask(question, { att, studio: opts.studio, shrunk: true });
      }
      this.error = r.code === "cancelled" ? null : r.error;
      if (r.code === "cancelled" && job.text) this.commit(thread, job.text + "\n\n(멈춤)");
      this.render();
      return;
    }
    this.commit(thread, r.value.text, r.value, Date.now() - job.startedAt);
    this.render();
  }

  commit(thread, text, meta, ms = 0) {
    this.justAnswered = true;
    const who = meta?.provider ? (PROVIDER_SHORT[meta.provider] ?? meta.provider) : null;
    this.thread = { ...thread, messages: [...thread.messages, { role: "assistant", text, ...(ms ? { ms, who } : {}) }], ...(meta ? { provider: meta.provider, model: meta.model, suggestion: meta.suggestion ?? null } : {}) };
    if (this.thread.markId) this.reader.syncMarkAI(this.thread.markId, this.thread);
    // 문서에 물은 대화는 PDF에 남지 않으니, 옵시디언 자동 남기기가 켜져 있으면 노트의 ‘AI 대화’ 칸에 바로 쓴다(1.28)
    else if (this.thread.kind === "document" && this.thread.id) logAIThread(this.reader, this.thread);
  }

  /** AI 창 머리의 ‘옵시디언’ 표시를 다시 그린다(1.28). 볼트를 고르지 않았으면 보이지 않는다 */
  async refreshObsidian() {
    const mode = await obsidianMode(this.reader).catch(() => null);
    const before = JSON.stringify(this.obMode ?? null);
    this.obMode = mode;
    if (JSON.stringify(mode ?? null) !== before && this.node.isConnected) this.render();
  }

  obsidianChip() {
    const m = this.obMode;
    if (!m) return null;
    const what = [m.memos ? "메모·표시" : null, m.ai ? "AI 대화" : null].filter(Boolean).join("·") || "남길 것 없음";
    const title = m.auto ? `옵시디언 ‘${m.vault}’ 볼트에 ${what}를 자동으로 남깁니다 · 눌러서 설정`
      : `옵시디언 ‘${m.vault}’ 볼트에 연결돼 있습니다 · 이 문서는 자동으로 남기지 않습니다(보내기 창에서 켭니다)`;
    return el(`button.ai-ob${m.auto ? "" : ".off"}`, { type: "button", title, "aria-label": title, onclick: () => openObsidianSheet(this.reader) },
      el("img", { src: OBSIDIAN_ICON, alt: "", width: 14, height: 14, draggable: "false" }), m.auto ? "옵시디언에 남기는 중" : "옵시디언");
  }

  /** 입력 칸에 회색으로 보여 줄 다음 질문: AI가 권한 것, 없으면 아직 안 물은 빠른 질문 */
  suggestion() {
    if (this.thread?.suggestion) return this.thread.suggestion;
    const asked = new Set([this.thread?.question, ...(this.thread?.messages ?? []).filter((m) => m.role === "user").map((m) => m.text)]);
    return QUICK.find((q) => !asked.has(q) && q !== TRANSLATE) ?? null;
  }

  /** 답을 지금 보는 쪽 오른쪽 위 메모로 붙인다 */
  keepAsNote(text) {
    const reader = this.reader;
    const index = (reader.viewer.currentPageNumber ?? 1) - 1;
    const vp = reader.baseViewport(index);
    if (!vp) return;
    const [x, y] = vp.convertToPdfPoint(vp.width - 28, 36);
    const who = providerLabel(this.thread ?? null);
    reader.addMark({
      id: uuid(), kind: "note", color: colorByKey(reader.colorKey).base, text: null, memo: `${who}: ${text}`, lookup: null, ai: null,
      parts: [], paths: [], width: 2, page: index, point: [x, y],
    });
    reader.rail.render();
    reader.toast("답을 이 쪽 메모로 남겼습니다");
  }
}

/** 문단 경계에서 size자 안팎으로 나눈다 */
function splitText(text, size) {
  const chunks = [];
  let current = "";
  for (let para of text.split("\n\n")) {
    if (!para) continue;
    while (para.length > size) {
      if (current) { chunks.push(current); current = ""; }
      chunks.push(para.slice(0, size));
      para = para.slice(size);
    }
    if (current && current.length + para.length + 2 > size) { chunks.push(current); current = ""; }
    current += (current ? "\n\n" : "") + para;
  }
  if (current) chunks.push(current);
  return chunks;
}
