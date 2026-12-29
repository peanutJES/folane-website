// 분류 탭 툴바(1.36, 2026-12-03 사용자 “Folane도 문결처럼 디자인이 저런 형태면 좋겠다”).
// 윗줄: 문서 이름 · 분류 탭(표시·삽입·AI·번역·보기·도구) · 늘 쓰는 단추(찾기·공유·더 보기·AI에게 묻기)
// 가운데 줄: 고른 분류의 도구(배경 없는 아이콘 + 이름, 묶음 사이 구분선)
// 아랫줄: 고른 도구에 따라서만(펜 = 색·굵기, 지우개 = 방식·크기, 하이라이트·밑줄·취소선·글자·메모 = 색, 찾기 = 찾기 칸)
// 기존 단추 노드를 그대로 옮겨 쓰므로 켜짐 표시·단축키·메뉴 동작은 예전과 같다. 휴대폰·태블릿(안드로이드·iOS)은 예전 툴바 그대로.
import { season, winterOn, setWinter } from "./winter.js";
import { el, iconEl, store, save } from "./lib/util.js";
import { popMenu } from "./rail.js";
import { openTimer, timerPill } from "./studytimer.js";
import { openStudyLog } from "./studylog.js";
import { openReview } from "./cards.js";
import { S, data, subscribe, today } from "./lib/studystore.js";
import { COLORS, colorByKey, css } from "./lib/colors.js";
import { addColorButton, customColorMenu } from "./colorpick.js";
import { colorStrip } from "./penbar.js";
import { hiddenTabs, setTabHidden, onTabsChange } from "./lib/ribbontabs.js";

const android = () => document.documentElement.classList.contains("platform-android");

/**
 * 한 번만(1.36.1·1.36.2): 예전 한 줄 툴바가 좁아 숨겨 둔 도구·단추를 다시 보이고,
 * 휴대폰에서 처음 배치였던 ‘떠 있는 막대’를 분류 탭 툴바로 바꾼다(사용자 “모바일용은 작업을 안 했네?”)
 */
function migrate() {
  if (store("ribbonUnhid", false)) return;
  const saved = store("toolbarLayout", null);
  if (saved) {
    if (saved.tools) saved.tools.hidden = [];
    if (saved.buttons) saved.buttons.hidden = [];
    if (android() && saved.place) saved.place.tools = "bar";
    save("toolbarLayout", saved);
  }
  save("ribbonUnhid", true);
}

/** 분류 탭 툴바를 쓸지: 툴바 꾸미기에서 ‘떠 있는 막대(예전 툴바)’를 고르지 않았으면(맥·윈도우·휴대폰·태블릿 모두) */
export const ribbonMode = () => {
  migrate();
  return (store("toolbarLayout", null)?.place?.tools ?? "bar") !== "float";
};

/** 이름표(툴바 단추의 긴 설명 대신 짧은 이름) */
const LABEL = {
  select: "선택", highlight: "하이라이트", underline: "밑줄", strike: "취소선", pen: "펜", note: "메모", eraser: "지우개", text: "글자",
  color: "색", record: "음성 메모", dictate: "말로 메모", hide: "표시 숨기기", insert: "그림·서명", ruler: "자",
  translate: "문서 번역", ocr: "글자 인식", margin: "메모 칸", spread: "두 쪽 보기", zoomOut: "축소", zoomIn: "확대", fit: "폭 맞춤",
  back: "뒤로", forward: "앞으로", speak: "소리로 읽기", open: "열기", print: "인쇄", obsidian: "문헌 노트", citenote: "인용 노트", notion: "노션", notionSettings: "노션 설정", folder: "폴더에 넣기",
};

/** 툴바에 없던 일(예전엔 ⋯ 메뉴 안) — 이 툴바에서 새로 단추로 꺼낸다 */
function extras(reader) {
  const y = window.yeobaek;
  const b = (id, icon, label, title, run) => ({ id, label, node: el("button.icon-btn", { type: "button", title, "aria-label": title, onclick: run }, iconEl(icon)) });
  return [
    b("addPage", "add", "페이지 추가", "끝에 빈 페이지 추가 · 메모나 필기를 이어 씁니다", () => reader.addNotePage()),
    b("deletePage", "pageDelete", "페이지 삭제", "지금 보는 페이지 삭제 · 왼쪽 쪽 그림을 오른쪽 클릭하거나 길게 눌러도 됩니다", () => reader.deletePage()),
    b("movePage", "pageMove", "페이지 이동", "지금 보는 페이지를 다른 자리로 · 왼쪽 쪽 그림을 끌어 놓아도 됩니다", () => reader.askMovePage()),
    b("papers", "docSearch", "관련 문헌", "이 쪽과 관련된 논문·책 찾기 (Ctrl+Shift+D)", () => reader.findPapersForPage()),
    // 공부(1.39)
    b("timer", "timer", "집중 타이머", "집중 타이머 · 25분·50분·90분을 재고 끝나면 소리 없이 알립니다", (e) => openTimer(e.currentTarget)),
    b("studyLog", "stats", "공부 기록", "공부 기록 · 읽은 시간과 목표, 많이 읽은 문서", () => openStudyLog({ reader })),
    b("figures", "figures", "그림·표", "그림·표 모아 보기 · 본문의 ‘그림 3’을 눌러도 그 자리에서 보입니다", () => reader.toggleSide("figures")),
    b("outline", "outline", "목차", "목차 · 목차가 없는 PDF는 본문에서 제목을 찾아 만듭니다", () => reader.toggleSide("outline")),
    b("cards", "cards", "복습하기", "복습 카드 풀기 · 글을 끌어 고른 뒤 ‘복습 카드’를 누르면 카드가 생깁니다", () => openReview({ reader, toast: (...a) => reader.toast(...a) })),
    b("cardList", "book", "카드 보기", "만든 카드를 모아 보고 고칩니다", () => openStudyLog({ reader, tab: "cards" })),
    b("readLine", "readLine", "줄 따라 읽기", "줄 따라 읽기 (L) · 마우스가 있는 줄만 밝게 두고 위아래를 가립니다", () => reader.readLine.toggle()),
    b("aiSettings", "settings", "AI 설정", "AI 설정 · 쓸 AI와 키, 함께 묻기, 개인정보", () => y.ai.openSettings()),
    ...(y.openLocalAI ? [b("localAI", "desktop", "내 컴퓨터 AI", "내 컴퓨터 AI 받기 · 인터넷 없이 이 컴퓨터에서 도는 AI", () => y.openLocalAI())] : []),
    b("save", "save", "저장", "저장 (Ctrl+S)", () => reader.save.flush()),
    b("compress", "pdf", "용량 줄이기", "PDF 용량 줄이기 · 그림을 줄여 파일을 가볍게", () => reader.openCompress()),
    // 윈도우는 탭 줄 맨 앞에 라이브러리 탭이 늘 있어 도구 분류에서 뺐다(1.40)
    ...(android() ? [b("library", "library", "라이브러리", "내 기기의 라이브러리", () => y.openLibrary())] : []),
    ...(season() ? [b("snow", "snow", "눈 내리기", "문서 둘레에 눈 내리기 · 이번 겨울 동안 켜고 끕니다", () => {
      const on = !winterOn("reader");
      setWinter("reader", on);
      reader.toast(on ? "문서 둘레에 눈이 내립니다." : "이번 겨울 동안 문서 화면에 눈이 내리지 않습니다.");
    })] : []),
    ...(y.library?.drive?.open ? [b("drive", "cloud", "Google Drive", "Google Drive 연결·동기화", () => y.library.drive.open())] : []),
  ];
}

/** 분류마다 묶음(배열) 안의 단추 id. t:는 그리기 도구 묶음의 도구, 없는 id는 건너뛴다 */
const TABS = [
  { id: "mark", label: "표시", groups: [["t:select"], ["t:highlight", "t:underline", "t:strike", "t:pen", "t:eraser"], ["color"], ["t:note", "record", "dictate"], ["hide"]] },
  { id: "insert", label: "삽입", groups: [["t:text", "insert"], ["addPage", "deletePage", "movePage"], ["ruler"]] },
  { id: "ai", label: "AI·번역", groups: [["translate", "ocr"], ["papers"], ["aiSettings", "localAI"]] },
  { id: "study", label: "공부", groups: [["timer", "studyLog"], ["figures", "outline"], ["cards", "cardList"], ["readLine"]] },
  { id: "view", label: "보기", groups: [["margin"], ["spread", "zoomOut", "zoomIn", "fit"], ["back", "forward"], ["speak"], ["snow"]] },
  { id: "tools", label: "도구", groups: [["open", "save", "share", "print"], ["compress", "citenote", "obsidian", "notionSettings"], ["library"]] },
];
/** 툴바에서 뺀 단추(분류 탭 툴바, 1.38.3). 처음이면 예전 한 줄 툴바에서 뺀 것을 이어받는다 */
export function ribbonHidden() {
  const got = store("ribbonHidden", null);
  if (Array.isArray(got)) return got;
  const old = store("toolbarLayout", null);
  return [...(old?.buttons?.hidden ?? []).filter((id) => !NEVER_HIDE.includes(id)), ...(old?.tools?.hidden ?? []).map((k) => `t:${k}`)];
}
export function setRibbonHidden(ids) { save("ribbonHidden", [...new Set(ids)]); }
/** 감춘 분류 [{ id: "tab:study", label: "공부 분류" }] — ⋯ 메뉴의 ‘툴바에 다시 넣기’에 단추들과 함께 보인다 */
export const hiddenTabItems = () => TABS.filter((t) => hiddenTabs().includes(t.id)).map((t) => ({ id: `tab:${t.id}`, label: `${t.label} 분류` }));

/** 툴바 꾸미기가 보여 줄 분류별 단추 목록 [{ label, items: [{ id, label, icon }] }] */
export function ribbonCatalog(reader) {
  const r = reader.ribbon;
  if (!r) return [];
  return TABS.map((t) => ({ id: t.id, label: t.label, items: t.groups.flat().map((id) => {
    const node = r.node(id);
    if (!node) return null;
    const label = node.querySelector(":scope > .rb-label")?.textContent || LABEL[id.replace(/^t:/, "")] || id;
    return { id, label, icon: node.querySelector(".icon, .dot")?.cloneNode(true) ?? null };
  }).filter(Boolean) }));
}

/** 그리기 도구를 고르면 그 도구가 있는 분류로 */
const TOOL_TAB = { select: "mark", highlight: "mark", underline: "mark", strike: "mark", pen: "mark", eraser: "mark", note: "mark", text: "insert" };
/** 예전 한 줄 툴바에서 기본으로 숨겼던 것(열기·인쇄)은 이 툴바에서는 늘 보인다 */
const NEVER_HIDE = ["open", "print"];

/** 이름표를 단추 안에 붙인다(한 번만) */
function labelled(node, text) {
  if (!node.querySelector(":scope > .rb-label")) node.append(el("span.rb-label", { text }));
  node.classList.add("rb-btn");
  return node;
}

/** 색이 들어간 AI 별(맥판과 같은 모양) */
export function aiStar() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ai-star");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = '<defs><linearGradient id="fl-ai-g" x1="0" y1="1" x2="1" y2="0"><stop offset=".22" stop-color="#ff9f0a"/><stop offset=".42" stop-color="#ff375f"/><stop offset=".6" stop-color="#bf5af2"/><stop offset=".8" stop-color="#0a84ff"/></linearGradient></defs>' +
    '<path fill="url(#fl-ai-g)" d="M10.5 3.2c.5 4.3 3.9 7.7 8.2 8.2-4.3.5-7.7 3.9-8.2 8.2-.5-4.3-3.9-7.7-8.2-8.2 4.3-.5 7.7-3.9 8.2-8.2z"/>' +
    '<path fill="url(#fl-ai-g)" d="M18.6 1.6c.2 1.7 1.5 3 3.2 3.2-1.7.2-3 1.5-3.2 3.2-.2-1.7-1.5-3-3.2-3.2 1.7-.2 3-1.5 3.2-3.2z"/>';
  return svg;
}

export class Ribbon {
  constructor(reader) {
    this.reader = reader;
    this.tab = store("ribbonTab", "mark");
    if (!TABS.some((t) => t.id === this.tab)) this.tab = "mark";
    this.folded = store("ribbonFolded", false) === true;
    this.findOpen = false;
    this.extra = new Map(extras(reader).map((x) => [x.id, x]));
    const snow = this.extra.get("snow")?.node;
    if (snow) { const mark = () => { const on = winterOn("reader"); snow.classList.toggle("on", on); snow.setAttribute("aria-pressed", String(on)); }; mark(); window.addEventListener("folane:winter", mark); }
    for (const x of this.extra.values()) labelled(x.node, x.label);
    // 공부 탭의 켜짐 표시와 오늘 복습할 카드 수(1.39)
    const readLine = this.extra.get("readLine").node;
    window.addEventListener("folane:readline", (e) => { readLine.classList.toggle("on", e.detail); readLine.setAttribute("aria-pressed", String(e.detail)); });
    const due = () => { const n = S.dueCards(data(), today()).length; const b = this.extra.get("cards").node; b.dataset.n = n ? String(Math.min(99, n)) : ""; b.classList.toggle("has-n", n > 0); };
    due();
    subscribe(due);
    this.pill = timerPill();
    this.peek = null; // 감춘 분류를 따라 하기가 잠깐 보일 때
    if (hiddenTabs().includes(this.tab)) this.tab = this.shownTabs()[0].id;
    onTabsChange(() => { this.peek = null; if (this.resolve) this.render(); });
    this.tabsEl = el("div.rb-tabs", { role: "tablist", "aria-label": "툴바 분류", oncontextmenu: (e) => this.contextForTab(e) });
    this.toolsEl = el("div.rb-tools", { role: "toolbar", oncontextmenu: (e) => this.contextFor(e) });
    this.contextEl = el("div.rb-context");
    this.colorRow = el("div.rb-colors");
    // 늘 쓰는 단추(오른쪽 위)
    this.findButton = labelled(el("button.icon-btn", { type: "button", title: "문서에서 찾기 (Ctrl+F)", "aria-label": "문서에서 찾기", onclick: () => this.toggleFind() }, iconEl("search")), "찾기");
    this.shareButton = window.yeobaek.shareDoc ? labelled(el("button.icon-btn.rb-share", { type: "button", title: "공유 · 이 PDF를 다른 앱으로 보내기", "aria-label": "공유", onclick: () => window.yeobaek.shareDoc() }, iconEl("send")), "공유") : null;
    this.quickEl = el("div.rb-quick");
  }

  /** 툴바 전체를 다시 놓는다(applyLayout이 부른다) */
  apply(layout) {
    const r = this.reader;
    const bar = r.toolbarEl;
    bar.classList.add("ribbon");
    const items = new Map(r.toolbarItems.map((i) => [i.id, i]));
    const tools = new Map(r.toolItems.map((i) => [i.id, i]));
    // 숨김은 사용자가 툴바 꾸미기로 고른 것만(휴대폰 처음 배치의 기본 숨김은 한 줄 툴바용이라 따르지 않는다)
    const saved = store("toolbarLayout", null);
    const hiddenButtons = new Set((saved?.buttons?.hidden ?? []).filter((id) => !NEVER_HIDE.includes(id)));
    const hiddenTools = new Set(saved?.tools?.hidden ?? []);
    r.root.classList.remove("toolbar-bottom");
    void hiddenButtons; void hiddenTools;
    // 단추 자체(숨김과 상관없이). 툴바 꾸미기 목록도 이것으로 이름·아이콘을 얻는다
    this.node = (id) => {
      if (id.startsWith("t:")) {
        const k = id.slice(2);
        const t = tools.get(k);
        return t ? labelled(t.node, LABEL[k] ?? t.label) : null;
      }
      if (id === "margin") return this.marginSplit(items.get(id));
      if (this.extra.has(id)) return this.extra.get(id).node;
      const it = items.get(id);
      return it ? labelled(it.node, LABEL[id] ?? it.label) : null;
    };
    this.resolve = (id) => (ribbonHidden().includes(id) ? null : this.node(id));
    // 윗줄
    const more = labelled(r.moreButton, "더 보기");
    more.title = "더 보기 · 최근 파일·녹음·둘러보기·사용 방법·업데이트·툴바 꾸미기";
    r.aiButton.classList.add("ai-pill");
    this.quickEl.replaceChildren(this.pill, this.findButton, ...(this.shareButton ? [this.shareButton] : []), more, r.aiButton);
    const top = el("div.rb-top", {}, ...r.toolbarLead, this.tabsEl, this.quickEl);
    bar.replaceChildren(top, this.toolsEl, this.contextEl);
    r.toolbarShown = [];
    this.render();
  }

  /** 메모 칸 단추 + 옆의 ▾(메모 놓는 방식). 예전 ‘메모 놓는 곳’ 단추를 합쳤다(1.38.3, 지인 “중복 기능, 메모 칸만 살리기”) */
  marginSplit(it) {
    if (!it) return null;
    if (this.marginBox) return this.marginBox;
    const r = this.reader;
    const place = (packed) => {
      r.rail.setPacked(packed);
      if (!r.showMargin) r.setMargin(true);
      r.toast(packed ? "메모를 메모 칸 맨 위부터 차곡차곡 놓습니다" : "메모를 문서의 표시 옆에 맞춰 놓습니다");
    };
    const more = el("button.icon-btn.rb-split-more", { type: "button", title: "메모 놓는 방식", "aria-label": "메모 놓는 방식", "aria-haspopup": "menu",
      onclick: (e) => popMenu(e, [
        { label: "메모 놓는 방식", disabled: true },
        { label: "위에서부터 차곡차곡", checked: r.rail.packed, run: () => place(true) },
        { label: "문서의 표시 옆에", checked: !r.rail.packed, run: () => place(false) },
      ]) }, iconEl("chevronDown"));
    this.marginBox = el("div.rb-split", {}, labelled(it.node, LABEL.margin), more);
    return this.marginBox;
  }

  /** 단추를 오른쪽 클릭: 툴바에서 빼기·툴바 꾸미기 */
  contextFor(e) {
    const btn = e.target.closest?.(".rb-tools .rb-btn, .rb-tools .rb-split");
    if (!btn) return;
    const id = this.idOf(btn);
    if (!id) return;
    e.preventDefault();
    const name = btn.querySelector(".rb-label")?.textContent || "이 단추";
    const tab = TABS.find((t) => t.id === this.tab);
    popMenu(e, [
      { label: `‘${name}’ 툴바에서 빼기`, run: () => { setRibbonHidden([...ribbonHidden(), id]); this.renderTools(); this.reader.toast(`‘${name}’ 단추를 뺐습니다. ⋯ → 툴바 꾸미기에서 다시 넣을 수 있습니다.`); } },
      ...this.hideTabItem(tab),
      { label: "툴바 꾸미기…", run: () => this.reader.openToolbarCustomize() },
    ], btn);
  }

  /** 분류 이름을 오른쪽 클릭(길게 누르기): 그 분류 감추기 */
  contextForTab(e) {
    const btn = e.target.closest?.(".rb-tab[data-tab]");
    const tab = btn && TABS.find((t) => t.id === btn.dataset.tab);
    if (!tab) return;
    e.preventDefault();
    popMenu(e, [...this.hideTabItem(tab), { label: "툴바 꾸미기…", run: () => this.reader.openToolbarCustomize() }], btn);
  }

  hideTabItem(tab) {
    if (!tab || TABS.length - hiddenTabs().length < 2) return [];
    return [{ label: `‘${tab.label}’ 분류 감추기`, run: () => {
      if (setTabHidden(tab.id, true)) this.reader.toast(`‘${tab.label}’ 분류를 감췄습니다. ⋯ → ‘툴바에 다시 넣기’에서 되돌릴 수 있습니다.`, 5200);
    } }];
  }

  /** 지금 보이는 분류. 감춘 분류라도 따라 하기가 부르면(peek) 그동안만 보인다 */
  shownTabs() {
    const hidden = hiddenTabs();
    return TABS.filter((t) => !hidden.includes(t.id) || t.id === this.peek);
  }

  idOf(node) {
    for (const t of TABS) for (const id of t.groups.flat()) {
      const n = this.node(id);
      if (n && (n === node || n.contains(node))) return id;
    }
    return null;
  }

  setTab(id) {
    this.peek = hiddenTabs().includes(id) ? id : null;
    this.tab = id;
    save("ribbonTab", id);
    if (this.folded) { this.folded = false; save("ribbonFolded", false); }
    this.render();
  }

  /** 따라 하기가 잠깐 보인 감춘 분류를 다시 감춘다 */
  endPeek() {
    if (!this.peek) return;
    this.peek = null;
    this.render();
  }

  toggleFold() {
    this.folded = !this.folded;
    save("ribbonFolded", this.folded);
    this.render();
  }

  /** 그리기 도구를 고르면(단축키 포함) 그 도구가 있는 분류를 보이고 아랫줄을 맞춘다 */
  onTool(tool) {
    const want = TOOL_TAB[tool];
    if (want && want !== this.tab && tool !== "select" && !hiddenTabs().includes(want)) { this.tab = want; save("ribbonTab", want); this.renderTools(); this.renderTabs(); }
    this.renderContext();
  }

  toggleFind(open = !this.findOpen) {
    this.findOpen = open;
    this.findButton.classList.toggle("on", open);
    this.renderContext();
    if (open) { this.reader.searchInput.focus(); this.reader.searchInput.select(); }
    else { this.reader.searchInput.value = ""; this.reader.clearSearch?.(); }
  }

  render() {
    if (!this.shownTabs().some((t) => t.id === this.tab)) { this.tab = this.shownTabs()[0].id; save("ribbonTab", this.tab); }
    this.renderTabs();
    this.renderTools();
    this.renderContext();
  }

  renderTabs() {
    this.tabsEl.replaceChildren(
      ...this.shownTabs().map((t) => el(`button.rb-tab${t.id === this.tab && !this.folded ? ".on" : ""}`, {
        type: "button", role: "tab", text: t.label, dataset: { tab: t.id }, "aria-selected": String(t.id === this.tab), onclick: () => (t.id === this.tab && !this.folded ? null : this.setTab(t.id)),
      })),
      el("button.rb-tab.rb-fold", { type: "button", title: this.folded ? "도구 줄 펼치기" : "도구 줄 접기", "aria-label": this.folded ? "도구 줄 펼치기" : "도구 줄 접기", onclick: () => this.toggleFold() },
        iconEl("chevronDown", this.folded ? "" : "up")));
  }

  renderTools() {
    const tab = TABS.find((t) => t.id === this.tab) ?? TABS[0];
    const groups = tab.groups.map((g) => g.map((id) => this.resolve(id)).filter(Boolean)).filter((g) => g.length);
    const nodes = [];
    groups.forEach((g, k) => { if (k) nodes.push(el("span.rb-sep", { "aria-hidden": "true" })); nodes.push(el("div.rb-group", {}, ...g)); });
    this.toolsEl.replaceChildren(...nodes);
    this.toolsEl.classList.toggle("folded", this.folded);
  }

  renderContext() {
    const r = this.reader;
    const ctx = this.contextEl;
    let content = null;
    if (this.findOpen) content = el("div.rb-find", {}, r.searchBox, el("button.btn.small", { type: "button", text: "닫기", onclick: () => this.toggleFind(false) }));
    else if (r.tool === "pen" && r.penBar) { r.penBar.node.classList.add("in-ribbon"); content = r.penBar.node; }
    else if (r.tool === "eraser" && r.eraserBar) { r.eraserBar.node.classList.add("in-ribbon"); content = r.eraserBar.node; }
    else if (["highlight", "underline", "strike", "text", "note"].includes(r.tool)) content = this.colors();
    if (this.folded && !this.findOpen) content = null;
    ctx.replaceChildren(...(content ? [content] : []));
    ctx.classList.toggle("on", !!content);
  }

  colors() {
    const r = this.reader;
    this.colorRow.replaceChildren(el("span.rb-ctx-label", { text: "색" }), colorStrip([
      ...COLORS.map((c) => customColorMenu(el(`button.rb-swatch${c.key === r.colorKey ? ".on" : ""}`, {
        type: "button", title: c.name, "aria-label": c.name, "aria-pressed": String(c.key === r.colorKey), style: { background: css(c.base) },
        onclick: () => r.setColorKey(c.key),
      }), c.key, () => r.setColorKey(r.colorKey))),
      addColorButton((key) => r.setColorKey(key), { dot: true })], ".rb-strip"));
    return this.colorRow;
  }
}

export { colorByKey };
