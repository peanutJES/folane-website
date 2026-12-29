// 문서 창 하나: PDF 보기, 표시(하이라이트·밑줄·취소선·펜·메모), 떠 있는 막대, 자, 메모 카드, 사이드바, 자동 저장.
// 표시의 좌표는 PDF 좌표(왼쪽 아래 원점, pt)로 들고 있고, 그릴 때만 화면 좌표로 바꾼다.
import { pdfjsLib, PDF_RESOURCES } from "./pdfjs-setup.js";
import { watchToolbar } from "./glass.js";
import { PDFViewer, EventBus, PDFLinkService, PDFFindController } from "../node_modules/pdfjs-dist/web/pdf_viewer.mjs";
import { el, iconEl, iconButton, viewportRect, debounce, uuid, cleanText, termText, findTerm, store, save as saveSetting, save, PAGED, PICTURE, lockForClose } from "./lib/util.js";
import { preparePicture, initialSize, openInsertMenu } from "./picture.js";
import { COLORS, PEN, colorByKey, colorFor, css, nearest } from "./lib/colors.js";
import { PenBar, EraserBar, widthButtons, widthControl } from "./penbar.js";
import { caretNear } from "./lib/caret.js";
import { gutters, strayTest, mergeLines } from "./lib/columns.js";
import { orderDrops, isAfter, reversedRuns } from "./lib/readorder.js";
import { citationIn, findInText, findReference, footnoteNumber, findFootnote } from "./lib/intext.js";
import { resolve, resolveTitle, isLookupTerm } from "./lib/lookup.js";
import { icon } from "./icons.js";
import { Rail, popMenu } from "./rail.js";
import { Sidebar } from "./sidebar.js";
import { Ruler } from "./ruler.js";
import { runOCR } from "./ocr.js";
import { FolderLinkButton } from "./folderlink.js";
import { AIPanel } from "./aipanel.js";
import { startAI } from "./lib/ai.js";
import * as voice from "./lib/voice.js";
import { openObsidianSheet, copyMarkForObsidian, watchSaves, OBSIDIAN_ICON } from "./obsidian-ui.js";
import { openCiteNote } from "./citenote-ui.js";
import { LiveCaption } from "./lib/livecaption.js";
import { applyLayout, openCustomize, fitToolbar } from "./toolbarlayout.js";
import { addColorButton, customColorMenu } from "./colorpick.js";
import { remapMarks, confirmPage, askMoveTarget } from "./pageops.js";
import { Ribbon, ribbonMode, aiStar, ribbonCatalog, ribbonHidden, setRibbonHidden, hiddenTabItems } from "./ribbon.js";
import { setTabHidden, studyHidden } from "./lib/ribbontabs.js";
import { Guide } from "./guide.js";
import { readableText } from "./lib/readable.js";
import { brandIcon, brandIcons } from "./lib/ai.js";
import { installTouchInput, wantsTouchMode, isIOSTouch } from "./lib/touchinput.js";
import { DocTranslator, linesFromItems } from "./translate.js";
import { loadTrMap, parseTrMap, sourceFor, markedRuns, sourceQuote, assignLines, alignPrompt, verifySubstring } from "./lib/trmap.js";
import { outline, outlinePath, recognize } from "./lib/inkshape.js";
import { trackReading } from "./studytrack.js";
import { openTimer, watchTimer } from "./studytimer.js";
import { openStudyLog } from "./studylog.js";
import { figureMentionAt, previewFigure } from "./figures.js";
import { ReadLine } from "./readline.js";
import { openCardEditor, openReview } from "./cards.js";
import { textToolClick, beginEditTextBox, beginBodyEdit, beginTextBoxDrag, drawTextBox, positionTextEdit } from "./textedit.js";

// 사양 낮은 기기: 메모리 4GB 이하(안드로이드 크롬이 알려 준다) 또는 코어 4개 이하
const weakDevice = () => (navigator.deviceMemory ?? 8) <= 4 || (navigator.hardwareConcurrency ?? 8) <= 4;
const letterCount = (text) => (String(text || "").match(/\p{L}/gu) || []).length;

export const TOOLS = [
  { key: "select", title: "선택", icon: "select", short: "V", help: "선택 (V) · 글을 드래그하면 바로 쓸 수 있는 막대가 뜹니다" },
  { key: "highlight", title: "하이라이트", icon: "highlight", short: "H", help: "하이라이트 (H) · 드래그한 글에 바로 칠합니다" },
  { key: "underline", title: "밑줄", icon: "underline", short: "U", help: "밑줄 (U)" },
  { key: "strike", title: "취소선", icon: "strike", short: "X", help: "취소선 (X)" },
  { key: "pen", title: "펜", icon: "pen", short: "P", help: "펜 (P) · 긋다가 꾹 누르면 직선이, 원·사각형·삼각형을 그리고 꾹 누르면 반듯한 도형이 됩니다" },
  { key: "note", title: "메모", icon: "note", short: "N", help: "메모 (N) · 원하는 곳을 누르면 메모가 붙습니다" },
  { key: "eraser", title: "지우개", icon: "eraser", short: "E", help: "지우개 (E) · 표시·메모·서명이나 문서에 그려 넣어진 밑줄·하이라이트를 눌러 지웁니다. 끌면 지나간 것을 모두 지웁니다" },
  { key: "text", title: "글자", icon: "textTool", short: "T", help: "글자 (T) · 빈 곳을 누르면 글상자를 넣고, 본문 글자를 누르면 그 줄을 고칩니다" },
];

const KIND_LABEL = { highlight: "하이라이트", underline: "밑줄", strike: "취소선", ink: "펜", note: "메모", image: "이미지", signature: "서명", textbox: "글상자" };
const KIND_ICON = { highlight: "highlight", underline: "underline", strike: "strike", ink: "pen", note: "memo", image: "image", signature: "signature", textbox: "textTool" };
const HOLD_MS = 500;

// 표시 숨기기 종류(맥판 HideKind와 같은 이름). 그림은 이미지·서명을 함께 다룬다.
// 다른 앱이 남긴 표시는 PDF 그림에 함께 그려져서 윈도우판에서는 숨길 수 없다.
const HIDE_KINDS = [["highlight", "하이라이트"], ["underline", "밑줄"], ["strike", "취소선"], ["ink", "펜"], ["note", "메모"], ["cards", "찾아본 내용·AI 답"], ["picture", "이미지·서명"], ["textbox", "글상자"]];
const hideKey = (kind) => (kind === "image" || kind === "signature" ? "picture" : kind);

/**
 * 문서마다 마지막으로 보던 쪽(1.26.9, 사용자 “다시 문서 열면 그전에 열어놨던 페이지로”).
 * 파일 경로를 열쇠로 이 기기에만 남긴다. ‘최근에 연 문서 보이기’를 끄면 남기지 않고 지운다.
 */
const LAST_PAGES = "lastPages";
let recentOn = true;
window.yeobaek?.recentEnabled?.()?.then?.((v) => { recentOn = v !== false; if (!recentOn) save(LAST_PAGES, {}); }).catch?.(() => {});
function lastPageOf(path) {
  if (!path || !recentOn) return 0;
  const v = store(LAST_PAGES, {})?.[path]?.p;
  return Number.isInteger(v) && v > 0 ? v : 0;
}
const rememberLastPage = debounce((path, page) => {
  if (!path || !recentOn) return;
  const all = store(LAST_PAGES, {}) || {};
  all[path] = { p: page, t: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > 300) keys.sort((a, b) => all[a].t - all[b].t).slice(0, keys.length - 300).forEach((k) => delete all[k]);
  save(LAST_PAGES, all);
}, 600);

const TEXT_TOOLS_UP = new Set(["select", "highlight", "underline", "strike"]);


/**
 * 고른 범위에서 실제 글자가 있는 자리만(2026-12-06 지인 신고 “드래그한 거보다 오바해서 됨”).
 * range.getClientRects()는 줄 끝 빈칸 조각이나 통째로 들어간 조각의 상자까지 돌려준다. PDF에 따라 그 빈칸 조각이
 * 줄 끝에서 오른쪽 여백까지 길게 잡혀 있어, 칠한 자리가 고른 글보다 길어졌다. 글자 조각마다 앞뒤 빈칸을 덜어 내고 잰다.
 */
export function glyphRects(range, fit = null) {
  const root = range.commonAncestorContainer.nodeType === Node.TEXT_NODE ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const piece = document.createRange();
  const out = [];
  let sawText = false;
  for (let n = w.currentNode.nodeType === Node.TEXT_NODE ? w.currentNode : w.nextNode(); n; n = w.nextNode()) {
    if (!range.intersectsNode(n)) continue;
    if (n.parentElement?.closest(".endOfContent")) continue;
    sawText = true;
    let a = n === range.startContainer ? range.startOffset : 0;
    let b = n === range.endContainer ? range.endOffset : n.length;
    while (a < b && /\s/.test(n.data[a])) a++;
    while (b > a && /\s/.test(n.data[b - 1])) b--;
    if (b <= a) continue;
    piece.setStart(n, a); piece.setEnd(n, b);
    for (const r of piece.getClientRects()) if (r.width > 0.3 && r.height > 1) out.push(fit ? fit(n, r) : r);
  }
  // 글자 조각이 하나도 없는 범위(글자 층 밖)일 때만 예전 방식으로
  return sawText ? out : [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 2);
}

/**
 * 고른 범위가 낱말 처음에서 시작하는지·낱말 끝에서 끝나는지와 그 글자 자리(화면 좌표). 앞(뒤) 글자가 빈칸이거나,
 * 다른 줄이거나, 떨어진 조각이면 낱말 경계로 본다. "(K." 의 K처럼 붙은 문장 부호 뒤에서 시작하면 맞추지 않는다(null)
 */
export function wordEdges(range, container, fit = null) {
  const root = range.commonAncestorContainer.nodeType === Node.TEXT_NODE ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
  const inRange = [];
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.currentNode.nodeType === Node.TEXT_NODE ? w.currentNode : w.nextNode(); n; n = w.nextNode()) {
    if (!range.intersectsNode(n) || n.parentElement?.closest(".endOfContent")) continue;
    let a = n === range.startContainer ? range.startOffset : 0;
    let b = n === range.endContainer ? range.endOffset : n.length;
    while (a < b && /\s/.test(n.data[a])) a++;
    while (b > a && /\s/.test(n.data[b - 1])) b--;
    if (b > a) inRange.push([n, a, b]);
  }
  if (!inRange.length) return null;
  const piece = document.createRange();
  const box = (n, o) => { piece.setStart(n, o); piece.setEnd(n, o + 1); return piece.getBoundingClientRect(); };
  const step = (n, back) => { const t = document.createTreeWalker(container, NodeFilter.SHOW_TEXT); t.currentNode = n; return back ? t.previousNode() : t.nextNode(); };
  // 바로 이웃 글자(빈칸이면 빈칸 그대로). 이웃 조각이 다른 줄이거나 띄어 있으면 빈칸으로 친다
  const neighbor = (n, o, back) => {
    if (back ? o > 0 : o < n.length - 1) return n.data[back ? o - 1 : o + 1];
    const m = step(n, back);
    if (!m || !m.length) return " ";
    const k = back ? m.length - 1 : 0;
    const here = box(n, o), there = box(m, k), h = Math.max(here.height, 1);
    if (Math.abs((here.top + here.bottom) / 2 - (there.top + there.bottom) / 2) > 0.5 * h) return " ";
    if ((back ? here.left - there.right : there.left - here.right) > 0.15 * h) return " ";
    return m.data[k];
  };
  const [sn, sa] = inRange[0];
  const [en, , eb] = inRange[inRange.length - 1];
  // 조각(span) 안에서 몇째 낱말인지: 조각 상자는 PDF 자리와 맞으므로, 그림에서 조각 안 낱말을 세어 같은 차례의 낱말에 맞춘다
  const edge = (n, o, back) => {
    if (!/\s/.test(neighbor(n, o, back))) return null;
    // fit: 칠할 사각형과 같은 기준(PDF에 적힌 글자 너비)으로 옮긴다
    const r = fit ? fit(n, box(n, o)) : box(n, o);
    const words = [...n.data.matchAll(/\S+/g)];
    const index = back ? words.findIndex((m) => m.index === o) : words.findIndex((m) => m.index + m[0].length === o + 1);
    const sb0 = n.parentElement?.getBoundingClientRect();
    const sb = sb0 && fit ? fit(n, sb0) : sb0;
    return { x: back ? r.left : r.right, y: (r.top + r.bottom) / 2, index, count: words.length, span: sb ? { left: sb.left, right: sb.right } : null };
  };
  return { start: edge(sn, sa, true), end: edge(en, eb - 1, false) };
}

export class Reader {
  constructor(root, doc, info) {
    this.root = root;
    this.doc = doc;
    this.info = info;
    this.marks = (doc.marks || []).map(normalizeMark);
    this.lookups = new Map();
    /** 진행 중인 AI 설명: 표시 id → { text, question?, error?, code?, job } */
    this.aiJobs = new Map();
    this.tool = "select";
    this.colorKey = store("color", "yellow");
    this.penWidth = PEN.clamp(store("penWidth", PEN.standard));
    // S펜 옆 단추를 누르고 있는 동안(안드로이드가 알린다): 삼성 노트처럼 그동안만 지우개
    window.yeobaek.on?.("pen:button", (down) => { this.penButtonDown = !!down; if (!down && !this.erasing) this.hideEraserCursor?.(); });
    this.eraserMode = store("eraserMode", "area") === "stroke" ? "stroke" : "area";
    this.eraserScale = Math.max(0.5, Math.min(3, Number(store("eraserScale", 1)) || 1));
    // 휴대폰(1.16): 메모 칸이 문서를 다 덮어서 처음에는 접어 두고, 툴바의 메모 칸 단추로 연다
    const phone = document.documentElement.classList.contains("platform-android") && Math.min(window.innerWidth, window.innerHeight) <= 600;
    this.showMargin = phone ? false : store("margin", true);
    this.showSidebar = phone && doc.jump ? false : store("sidebar", true); // 휴대폰은 사이드바가 쪽을 덮어서, 찾아간 자리를 보이려고 접고 연다(1.39)
    this.twoPages = store("twoPages", false);
    this.undoStack = [];
    this.redoStack = [];
    this.memoSession = null;
    this.activeId = null;
    this.selectedId = null;
    this.bar = null;
    this.scanned = [];
    this.ocrState = "none";
    this.textCache = new Map();
    /** 글자 층이 깨진 문서인지(1.19.2, 맥판 brokenLayer와 같다). null = 아직 모름 */
    this.brokenLayer = null;
    /** 글자 층이 깨진 문서에서 글자 인식한 쪽 본문(문맥용) */
    this.ocrText = new Map();
    /** 마지막으로 다시 읽은 고른 글(물어보기 칸의 ‘고른 부분’이 바로 쓴다) */
    this.screenCache = null;
    this.status = "";
    // 자동 저장은 그사이 다른 저장(PDF로 저장 등)이 이미 다 담았으면 쓰지 않는다(아스트라 29차)
    this.save = debounce(() => this.saveNow({ auto: true }), 800);
    this.relayout = this.relayout.bind(this);
    this.pendingFrame = 0;
  }

  // ---------- 화면 틀 ----------

  async init() {
    watchSaves(this);
    this.buildUI();
    this.setupViewer();
    await this.loadPdf(this.doc.bytes);
    this.aiPanel?.refreshObsidian?.(); // 문서를 읽은 뒤에야 이 문서가 옵시디언에 이어져 있는지 안다(1.28)
    this.bindKeys();
    this.bindMenu();
    this.updateTitle();
    if (this.doc.encrypted) this.toast("암호화된 PDF라 표시를 이 파일에 저장할 수 없습니다");
    if (this.doc.source) this.renderBanner();
    this.voiceBusy = new Map();
    voice.onSpeech((s) => { this.renderSpeaking(s); this.followSpeaking(s); });
    voice.onSpeechProgress?.((f) => this.followProgress(f));
    window.addEventListener("folane:page-ref", (e) => this.openCited(e.detail));
    // 공부 도구(1.39): 읽은 시간·진도, 집중 타이머 알림
    trackReading(this);
    watchTimer();
    voice.onSpeechNotice((m) => this.toast(m));
    window.yeobaek.on("ai:transcribe-progress", (p) => {
      for (const [id, job] of this.voiceBusy ?? []) {
        if (job?.requestId !== p.requestId) continue;
        // 받아 적기 시작한 때부터 속도를 잰다(올리기·기다리기 시간은 빼고)
        if (p.step === "받아 적는 중" && !job.writing) job.writing = { at: Date.now(), from: p.done ?? 0 };
        Object.assign(job, { done: p.done ?? job.done, step: p.step ?? job.step });
        this.rail.refreshVoice?.(id);
      }
    });
    // 터치 기기(안드로이드): 펜·손가락 입력을 직접 나눈다(lib/touchinput.js)
    this.touchMode = wantsTouchMode();
    installTouchInput(this);
    this.refreshChrome();
    // 새 기능 따라 하기(1.15): 새 판을 처음 열면 한 번 묻는다(자동 점검 중에는 묻지 않는다)
    this.guide = new Guide(this);
    this.refreshAIBadge();
    window.yeobaek.translate?.settings?.().then((t) => { this.langs = t.langs; this.selTarget = t.selTarget ?? "ko"; }).catch(() => {});
    if (!this.info?.selftest && !this.info?.checking) setTimeout(() => this.guide.offer(), 1500);
  }

  emitGuide(name) { this.guide?.emit(name); }

  /** 툴바 AI 단추에 지금 쓰는 AI 회사 아이콘을 보이고, 툴팁에 이름·모델을 적는다(1.16) */
  async refreshAIBadge() {
    const st = await window.yeobaek.ai.status().catch(() => null);
    const b = this.aiButton;
    const merged = st?.team?.merge && st.team.members.length > 1;
    const now = !st?.ready ? "AI가 아직 연결되지 않았습니다" : merged ? `${st.team.members.map((id) => st.providers[id].short).join("·")} 함께` : st.label;
    if (this.ribbon) b.replaceChildren(aiStar(), el("span.ai-pill-text", { text: "AI에게 묻기" }));
    else b.replaceChildren(st?.ready ? (merged ? brandIcons(st.team.members) : brandIcon(st.provider)) : iconEl("chatSparkle"));
    b.classList.toggle("ai-many", Boolean(!this.ribbon && st?.ready && merged));
    fitToolbar(this);
    b.title = `인공지능에 물어보기 (Ctrl+Shift+A) · 지금 쓰는 AI: ${now}`;
    b.setAttribute("aria-label", b.title);
  }

  openToolbarCustomize() { return openCustomize(this); }

  /** 따라 하기의 ‘대신 고르기’: 지금 보는 쪽의 첫 글줄을 골라 막대를 띄운다 */
  selectFirstLine() {
    const page = this.viewer?.getPageView?.((this.viewer.currentPageNumber ?? 1) - 1)?.div ?? this.viewerDiv;
    const span = [...page.querySelectorAll(".textLayer span")].find((x) => x.textContent.trim().length > 3);
    if (!span) { this.toast("이 쪽에는 고를 글이 없습니다. 글이 있는 쪽으로 넘기십시오."); return; }
    const range = document.createRange();
    range.selectNodeContents(span);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    const b = span.getBoundingClientRect();
    this.downPoint = [b.left, b.top];
    this.container.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: b.right, clientY: b.bottom, button: 0 }));
  }

  buildUI() {
    this.root.innerHTML = "";
    this.root.className = "reader";
    const toolButtons = TOOLS.map((t) => {
      const b = iconButton(t.icon, t.help, () => this.setTool(t.key));
      b.dataset.tool = t.key;
      return b;
    });
    this.toolItems = TOOLS.map((t, k) => ({ id: t.key, label: t.title, icon: t.icon, node: toolButtons[k] }));
    this.toolGroup = el("div.tool-group", {}, toolButtons);
    this.colorDot = el("span.dot");
    this.insertButton = iconButton("imageAdd", "이미지·서명 넣기 · 그림 파일을 문서 위로 끌어 놓거나 Ctrl+V로 붙여 넣어도 됩니다", () => openInsertMenu(this, this.insertButton));
    this.colorButton = el("button.icon-btn.color-btn", { type: "button", title: "색과 펜 굵기", "aria-label": "색과 펜 굵기", onclick: () => this.togglePalette() }, this.colorDot);
    this.rulerButton = iconButton("ruler", "자 꺼내기 (R) · 자 가장자리에 대고 펜으로 그으면 곧게 그어집니다", () => this.ruler.toggle());
    this.marginButton = iconButton("margin", "메모 칸 보기·숨기기", () => this.setMargin(!this.showMargin));
    this.sidebarButton = iconButton("sidebar", "사이드바 보기·숨기기", () => this.setSidebar(!this.showSidebar));
    this.ocrButton = iconButton("scan", "글자 인식 (OCR) · 스캔한 쪽의 글자를 읽어 찾기·밑줄·찾아보기를 쓸 수 있게 합니다", () => this.ocrButtonPressed());
    this.translator = new DocTranslator(this);
    this.translateButton = iconButton("translate", "문서 번역 (Ctrl+Shift+T) · 번역한 글을 원문 자리에 넣은 PDF를 새로 만듭니다. 디자인은 그대로입니다", () => this.translator.openDialog());
    // 표시 숨기기(1.10): 화면에서만 감춘다. 파일에 저장하는 표시 목록은 그대로다.
    this.hidden = new Set();
    this.hideButton = iconButton("eyeOff", "표시 숨기기 (Ctrl+Shift+H) · 원본만 보거나 종류를 골라 숨깁니다", (e) => this.openHideMenu(e));
    this.spreadButton = iconButton("book", "두 쪽씩 보기 (Ctrl+Shift+2) · 다시 누르면 한 쪽씩", () => this.setTwoPages(!this.twoPages));
    this.searchInput = el("input", { type: "search", placeholder: "문서에서 찾기", "aria-label": "문서에서 찾기",
      onkeydown: (e) => { if (e.key === "Enter") this.runSearch(this.searchInput.value); if (e.key === "Escape") { this.searchInput.value = ""; this.clearSearch(); } },
      oninput: () => { if (!this.searchInput.value) this.clearSearch(); } });
    this.folderLink = new FolderLinkButton(this);
    this.aiPanel = new AIPanel(this);
    this.aiButton = iconButton("chatSparkle", "인공지능에 물어보기 칸 펼치기·접기 (Ctrl+Shift+A) · 글을 고르면 막대의 ✦로 그 말을 물어봅니다", () => this.aiPanel.toggle(), { class: "icon-btn ai-btn" });
    // 1.18: 누르면 읽을 곳을 고른다(이 쪽·여기부터 끝까지·쪽 범위). 읽는 중에 누르면 멈춘다
    this.speakButton = iconButton("speaker", "소리로 읽기 · 이 쪽, 여기부터 끝까지, 쪽 범위를 골라 읽습니다 · 읽는 중에 누르면 멈춥니다", (e) => (voice.speechState().label ? voice.stopSpeaking() : this.speakMenu(e)));
    this.recordButton = iconButton("mic", "음성 메모 녹음 · 지금 보는 쪽에 메모를 붙이고 바로 녹음합니다. 녹음 중에 누르면 멈춥니다", () => (voice.recording() ? this.stopRecording() : this.voiceNoteHere(false)));
    this.dictateButton = iconButton("dictate", "말로 메모 쓰기 · 녹음하고 멈추면 글로 받아 씁니다(Gemini·ChatGPT 키 필요, 맥은 맥 받아쓰기)", () => (voice.recording() ? this.stopRecording() : this.voiceNoteHere(true)));
    this.titleName = el("div.name", { text: this.doc.name });
    this.titleSub = el("div.sub");
    // 툴바(1.15): 사용자가 단추를 숨기고 자리를 옮긴다(toolbarlayout.js). 사이드바·문서 이름·⋯은 늘 같은 자리
    const sep = () => el("div.sep");
    // 1.38.7: 툴바에서 뺀 단추를 ⋯ 맨 위 ‘툴바에 다시 넣기’로 보여 준다(맥과 같다)
    this.moreButton = iconButton("more", "더 보기 · 최근 파일·연결 설정·툴바 꾸미기·도움말", () => window.yeobaek.moreMenu({ hidden: this.hiddenRibbon(), ribbon: !!this.ribbon }));
    // 빈 칸(spacer)은 이제 찾기 칸 뒤에 둔다(applyLayout). 문서 이름 뒤에 두면 도구가 모두 오른쪽 구석으로 몰렸다(1.21.2)
    this.toolbarLead = [this.sidebarButton, el("div.title", {}, this.titleName, this.titleSub)];
    this.toolbarSpacer = el("div.spacer");
    this.searchBox = el("label.search-box", {}, iconEl("search"), this.searchInput);
    this.toolbarItems = [
      // 1.21.1(사용자 요청 “안드로이드에서 다른 PDF 열기”): ⋯ 메뉴 안쪽에만 있던 열기를 툴바 맨 앞에. 윈도우는 Ctrl+O·새 탭이 있어 처음엔 숨김
      // 뒤로·앞으로(1.21.20): 목차·링크·쪽 그림·찾기로 건너뛰기 전 자리로
      { id: "back", label: "뒤로", icon: "back", node: (this.backButton = iconButton("back", "뒤로 · 건너뛰기 전 자리로 (Alt+←)", () => this.goBack())) },
      { id: "forward", label: "앞으로", icon: "forward", node: (this.forwardButton = iconButton("forward", "앞으로 (Alt+→)", () => this.goForward())) },
      { id: "open", label: "다른 PDF 열기", icon: "open", node: iconButton("open", "다른 PDF 열기 (Ctrl+O)", () => window.yeobaek.openDialog()) },
      { id: "tools", label: "그리기 도구 묶음", icon: "pen", node: this.toolGroup },
      { id: "color", label: "색과 펜 굵기", icon: "highlight", node: this.colorButton },
      { id: "insert", label: "이미지·서명 넣기", icon: "imageAdd", node: this.insertButton },
      { id: "sep-a", label: "구분선", sep: true, node: sep() },
      { id: "ruler", label: "자", icon: "ruler", node: this.rulerButton },
      { id: "ocr", label: "글자 인식", icon: "scan", node: this.ocrButton },
      { id: "translate", label: "문서 번역", icon: "translate", node: this.translateButton },
      // 인쇄·공유(2026-11-03, 사용자 요청 “⋯ 안의 인쇄·공유를 도구창에서도”). 공유는 보내기 창이 있는 휴대폰·태블릿만. 윈도우는 처음엔 인쇄를 숨긴다
      { id: "print", label: "인쇄", icon: "print", node: iconButton("print", "인쇄 (Ctrl+P)", () => this.printDocument()) },
      ...(window.yeobaek.shareDoc ? [{ id: "share", label: "공유(보내기)", icon: "send", node: iconButton("send", "공유 · 이 PDF를 다른 앱으로 보내기", () => window.yeobaek.shareDoc()) }] : []),
      { id: "sep-b", label: "구분선", sep: true, node: sep() },
      { id: "zoomOut", label: "축소", icon: "zoomOut", node: iconButton("zoomOut", "축소 (Ctrl -)", () => this.zoom(1 / 1.15)) },
      { id: "zoomIn", label: "확대", icon: "zoomIn", node: iconButton("zoomIn", "확대 (Ctrl +)", () => this.zoom(1.15)) },
      { id: "fit", label: "폭에 맞추기", icon: "fit", node: iconButton("fit", "폭에 맞추기 (Ctrl 0)", () => this.fitWidth()) },
      { id: "spread", label: "두 쪽씩 보기", icon: "book", node: this.spreadButton },
      { id: "hide", label: "표시 숨기기", icon: "eyeOff", node: this.hideButton },
      { id: "margin", label: "메모 칸", icon: "margin", node: this.marginButton },
      { id: "search", label: "문서에서 찾기", icon: "search", node: this.searchBox },
      // 소리로 읽기·녹음·받아쓰기(1.16, 사용자 요청 “AI 녹음·읽어 주기를 도구 모음에 넣어야 바로 쓴다”)
      { id: "speak", label: "이 쪽 소리로 읽기", icon: "speaker", node: this.speakButton },
      { id: "record", label: "음성 메모 녹음", icon: "mic", node: this.recordButton },
      { id: "dictate", label: "말로 메모 쓰기 (받아쓰기)", icon: "dictate", node: this.dictateButton },
      { id: "ai", label: "인공지능에 물어보기", icon: "chatSparkle", node: this.aiButton },
      // 옵시디언으로 보내기(1.26.1, 사용자 요청 “도구 창에도 있어야”): 맥·윈도우만(휴대폰은 볼트에 못 쓴다)
      ...(window.yeobaek.obsidian ? [{ id: "obsidian", label: "문헌 노트", icon: "obsidian", node: iconButton("obsidian", "옵시디언 문헌 노트 · 표시·메모·AI 설명을 옵시디언 노트 하나로 모읍니다 (Ctrl+Shift+O)", () => openObsidianSheet(this)) }] : []),
      // 인용 노트(1.36.3): 칠한 문장을 ‘(쪽) 인용문’으로 모아 복사·저장·노션으로
      { id: "citenote", label: "인용 노트", icon: "quote", node: iconButton("quote", "인용 노트 · 칠한 문장을 쪽 번호와 함께 모아 복사·파일·노션으로", () => openCiteNote(this)) },
      // 1.38.3: 따로 있던 ‘노션’ 단추는 인용 노트와 같은 창을 열어 하나로 합쳤다(지인 “중복 기능 같아서, 기능을 내세우고 연결은 뒤로”).
      // 노션으로 보내기는 인용 노트 창 안, 연결은 메뉴 ‘노션 설정…’과 그 창의 ‘노션 설정 열기’에서
      // 1.38.8 사용자 “노션 설정하는 거 버튼은 왜 없니?”: 노션 연결·보낼 곳 설정 창을 따로 여는 단추(보내기는 인용 노트 → 내보내기)
      ...(window.yeobaek.notion?.openSettings ? [{ id: "notionSettings", label: "노션 설정", icon: "notion", node: iconButton("notion", "노션 설정 · 노션 연결(API 토큰)과 인용을 보낼 페이지를 정합니다", async () => {
        const st = await window.yeobaek.notion.state().catch(() => null);
        window.yeobaek.notion.openSettings(st?.connected ? (st.parent ? undefined : "dest") : "connect");
      }) }] : []),
      { id: "folder", label: "라이브러리 폴더 연결", icon: "folder", node: this.folderLink.button },
    ];
    const toolbar = el("header.toolbar", { oncontextmenu: (e) => { if (e.target.closest("input")) return; e.preventDefault(); openCustomize(this); } });
    this.toolbarEl = toolbar;
    // 1.36: 데스크톱(윈도우)은 분류 탭 툴바(ribbon.js), 휴대폰·태블릿은 예전 한 줄 툴바와 유리 캡슐
    if (ribbonMode()) this.ribbon = new Ribbon(this);
    applyLayout(this);
    this.uiBuilt = true;
    if (!this.ribbon) watchToolbar(toolbar);
    // lang(1.40): pdf.js는 글자 층 너비를 PDF에 적힌 언어(없으면 빈 값)의 글꼴로 잰다. 화면 언어(ko)를 물려받으면 serif·sans-serif가 한글 글꼴로 그려져
    // 글자 층이 실제 글자보다 36%까지 넓거나 좁아졌다(논문 86편 검사). 그래서 끌어 고른 끝 글자가 빠지거나 옆 글자까지 칠해졌다. 문서를 열면 loadPdf가 그 문서의 언어로 바꾼다
    this.viewerDiv = el("div.pdfViewer", { id: "viewer", lang: "" });
    this.container = el("div", { id: "viewerContainer", tabindex: "0" }, this.viewerDiv);
    this.capture = el("div.capture");
    this.floatLayer = el("div.float-layer");
    this.hideBanner = el("div.hide-banner.hidden", { role: "status" });
    this.stage = el("main.stage", {}, this.container, this.capture, this.floatLayer, this.hideBanner);
    this.sidebarEl = el("aside.sidebar");
    this.railEl = el("aside.rail");
    this.bodyEl = el("div.body", {}, this.sidebarEl, this.stage, this.railEl, this.aiPanel.node);
    this.root.append(toolbar, this.bodyEl);
    this.rail = new Rail(this, this.railEl);
    this.sidebar = new Sidebar(this, this.sidebarEl);
    this.ruler = new Ruler(this, this.floatLayer);
    this.readLine = new ReadLine(this);
    this.penBar = new PenBar(this, this.stage);
    this.eraserBar = new EraserBar(this, this.stage);
    // 메모 칸·문서에 묻기 칸: 왼쪽 가장자리를 끌어 너비를 바꾼다(기기마다 기억)
    // 끝까지 밀면 사이드바처럼 접힌다
    attachResizer(this.railEl, "railWidth", 304, () => { this.rail.render(); this.scheduleRelayout(); }, () => this.setMargin(false));
    attachResizer(this.aiPanel.node, "aiWidth", 380, () => this.scheduleRelayout(), () => this.aiPanel.toggle(false));
    this.railEl.append(el("button.pane-fold", { type: "button", title: "메모 칸 접기 (Ctrl+Alt+M)", "aria-label": "메모 칸 접기", onclick: () => this.setMargin(false) }, iconEl("margin")));
    this.refreshChrome();
    this.bindCapture();
    this.bindPictureDrops();
    window.addEventListener("resize", () => this.scheduleRelayout());
    // 접는 폰을 펼치거나 접을 때(갤럭시 폴드·접는 아이폰), 화면을 돌릴 때, 창 크기를 바꿀 때
    // 폭에 맞춰 보던 중이면 새 폭에 다시 맞춘다. 키보드가 올라와 높이만 줄 때는 그대로 둔다(2026-11-09)
    new ResizeObserver(() => this.refitToBox()).observe(this.container);
    new ResizeObserver(() => fitToolbar(this)).observe(this.toolbarEl);
  }

  refreshChrome() {
    for (const { node: b } of this.toolItems) b.classList.toggle("on", b.dataset.tool === this.tool);
    this.colorDot.style.background = css(colorByKey(this.colorKey).base);
    this.rulerButton.classList.toggle("on", this.ruler?.visible ?? false);
    this.marginButton.classList.toggle("on", this.showMargin);
    this.sidebarButton.classList.toggle("on", this.showSidebar);
    this.spreadButton.classList.toggle("on", this.twoPages);
    this.spreadButton.title = this.twoPages ? "두 쪽씩 보는 중 · 누르면 한 쪽씩 (Ctrl+Shift+2)" : "두 쪽씩 보기 (Ctrl+Shift+2) · 다시 누르면 한 쪽씩";
    // 화면 읽기 프로그램에도 켜짐·꺼짐을 알린다
    for (const b of [...this.toolItems.map((t) => t.node), this.rulerButton, this.marginButton, this.sidebarButton, this.spreadButton]) {
      b.setAttribute("aria-pressed", String(b.classList.contains("on")));
    }
    this.railEl.classList.toggle("hidden", !this.showMargin);
    this.sidebarEl.classList.toggle("hidden", !this.showSidebar);
    this.capture.classList.toggle("active", this.touchMode || this.tool === "pen" || this.tool === "note" || this.tool === "eraser" || this.tool === "text");
    this.capture.classList.toggle("eraser", this.tool === "eraser");
    this.capture.classList.toggle("text-tool", this.tool === "text");
    this.penBar?.render();
    this.eraserBar?.render();
    this.ribbon?.renderContext();
    this.backButton?.toggleAttribute("disabled", !this.history?.back.length);
    this.forwardButton?.toggleAttribute("disabled", !this.history?.forward.length);
  }

  /** 지우는 방식: area(지나간 자리만) · stroke(닿은 획 통째로) */
  setEraserMode(mode, opts = {}) { this.eraserMode = mode === "stroke" ? "stroke" : "area"; saveSetting("eraserMode", this.eraserMode); if (!opts.keepBar) this.eraserBar?.render(); }

  /** 지우개 크기(0.5~3배) */
  setEraserScale(v, { quiet = false } = {}) {
    this.eraserScale = Math.max(0.5, Math.min(3, Number(v) || 1));
    saveSetting("eraserScale", this.eraserScale);
    if (!quiet) this.eraserBar?.render();
  }

  /** 지금 보는 쪽의 펜 필기를 모두 지운다(되돌리기 한 번으로 살린다) */
  clearPageInk() {
    const page = (this.viewer?.currentPageNumber ?? 1) - 1;
    const ink = this.marksOnPage(page).filter((m) => m.kind === "ink" && this.isShown(m));
    if (!ink.length) { this.toast("이 쪽에는 지울 펜 필기가 없습니다"); return; }
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    const gone = new Set(ink.map((m) => m.id));
    this.marks = this.marks.filter((m) => !gone.has(m.id));
    this.changed();
    this.drawAll();
    this.toast(`${page + 1}쪽의 펜 필기 ${ink.length}개를 지웠습니다. 되돌리려면 Ctrl+Z`);
  }

  // ---------- 뒤로·앞으로(1.21.20, 사용자 요청 “뒤로가기 앞으로가기 키도 있어야”) ----------
  // 목차·링크·쪽 그림·찾기 결과·표시로 건너뛸 때 그 전 자리를 기억해 두고, 뒤로 단추(Alt+←)로 돌아간다

  viewSpot() { return { top: this.container.scrollTop, left: this.container.scrollLeft, scale: this.viewer?.currentScale }; }

  /** 건너뛰기 직전에 부른다 */
  rememberSpot() {
    if (!this.history) this.history = { back: [], forward: [] };
    const spot = this.viewSpot(), last = this.history.back[this.history.back.length - 1];
    if (last && Math.abs(last.top - spot.top) < 40 && last.scale === spot.scale) return;
    this.history.back.push(spot);
    if (this.history.back.length > 50) this.history.back.shift();
    this.history.forward = [];
    this.refreshChrome();
  }

  goSpot(spot) {
    if (spot.scale && this.viewer && Math.abs(this.viewer.currentScale - spot.scale) > 1e-3) this.viewer.currentScale = spot.scale;
    requestAnimationFrame(() => { this.container.scrollTop = spot.top; this.container.scrollLeft = spot.left; });
  }

  goBack() {
    const h = this.history;
    if (!h?.back.length) return;
    h.forward.push(this.viewSpot());
    this.goSpot(h.back.pop());
    this.refreshChrome();
  }

  goForward() {
    const h = this.history;
    if (!h?.forward.length) return;
    h.back.push(this.viewSpot());
    this.goSpot(h.forward.pop());
    this.refreshChrome();
  }

  /** 펜 색 고르기(펜 막대) */
  setColorKey(key) {
    this.colorKey = key;
    saveSetting("color", key);
    this.refreshChrome();
    if (this.paletteEl) { this.togglePalette(); this.togglePalette(); }
  }

  /** 펜 굵기. quiet면 막대를 끄는 중이라 막대·단추를 다시 그리지 않는다. */
  setPenWidth(w, { quiet = false } = {}) {
    this.penWidth = PEN.clamp(w);
    saveSetting("penWidth", this.penWidth);
    if (quiet) return;
    this.penBar?.render();
    if (this.paletteEl) { this.togglePalette(); this.togglePalette(); }
  }

  /** 이미 그은 펜 선의 굵기를 바꾼다(실행 취소 가능) */
  setWidth(id, w) {
    const m = this.mark(id);
    if (!m || m.kind !== "ink") return;
    const width = PEN.clamp(w);
    this.change(() => { m.width = width; });
    this.setPenWidth(width);
    if (this.bar?.type === "mark") this.positionBar(true);
  }

  setTool(key) {
    const was = this.tool;
    this.tool = key;
    if (key !== was) this.ribbon?.onTool(key);
    if (key !== "select") this.hideBar();
    if (key === "pen" || key === "note" || key === "eraser" || key === "text") window.getSelection()?.removeAllRanges();
    if (key !== "eraser" && was === "eraser") { this.eraserHover = null; this.erasing = null; this.hideEraserCursor?.(); this.drawAll(); }
    this.refreshChrome();
  }

  setMargin(on) { this.showMargin = on; saveSetting("margin", on); this.refreshChrome(); this.scheduleRelayout(); }
  /** 사이드바의 그 칸을 펴고, 이미 펴져 있으면 접는다(공부 탭의 그림·표, 목차) */
  toggleSide(mode) {
    if (this.showSidebar && this.sidebar.mode === mode) this.setSidebar(false); else this.sidebar.open(mode);
  }
  setSidebar(on) { this.showSidebar = on; saveSetting("sidebar", on); this.refreshChrome(); this.scheduleRelayout(); }
  /** 휴대폰: 사이드바에서 갈 곳을 눌렀으면 접는다(쪽을 덮고 있어 간 자리가 안 보인다) */
  foldDrawer() { if (this.showSidebar && document.documentElement.classList.contains("phone")) this.setSidebar(false); }

  /** 두 쪽씩 보기 ↔ 한 쪽씩 보기. 보던 쪽을 그대로 두고 폭에 다시 맞춘다. */
  setTwoPages(on) {
    this.twoPages = on;
    saveSetting("twoPages", on);
    const page = this.viewer.currentPageNumber;
    this.viewer.spreadMode = on ? 1 : 0;
    this.viewer.currentScaleValue = "page-width";
    if (page) this.viewer.currentPageNumber = page;
    this.refreshChrome();
    this.scheduleRelayout();
  }

  updateTitle() {
    const page = this.viewer?.currentPageNumber ?? 1;
    const count = this.pdf?.numPages ?? 0;
    this.titleSub.textContent = count ? `${page} / ${count}쪽${this.status ? " · " + this.status : ""}` : "";
    window.yeobaek.setTitle(`${this.doc.name} — Folane`);
  }

  toast(text, ms = 3200, action = null) {
    this.stage.querySelectorAll(".toast.has-action").forEach((n) => n.remove());
    const t = el(`div.toast.flyout${action ? ".has-action" : ""}`, { role: "status" }, el("span", { text }));
    // 1.38.8: ‘되돌리기’ 같은 단추 하나를 붙일 수 있다
    if (action) t.append(el("button.toast-act", { type: "button", text: action.label, onclick: () => { t.remove(); action.run(); } }));
    this.stage.append(t);
    setTimeout(() => { t.classList.add("leaving"); setTimeout(() => t.remove(), 180); }, ms);
  }

  // ---------- PDF 보기 ----------

  setupViewer() {
    this.eventBus = new EventBus();
    this.linkService = new PDFLinkService({ eventBus: this.eventBus });
    this.findController = new PDFFindController({ eventBus: this.eventBus, linkService: this.linkService });
    this.viewer = new PDFViewer({
      container: this.container,
      viewer: this.viewerDiv,
      eventBus: this.eventBus,
      linkService: this.linkService,
      findController: this.findController,
      textLayerMode: 1,
      // 휴대폰·태블릿(안드로이드·iOS)은 쪽 그림 크기 상한을 낮춘다: 큰 그림은 메모리를 많이 써서 느린 기기가 넘길 때마다 멈췄다(2026-11-03)
      // 메모리 4GB 이하·코어 4개 이하인 기기(구형 갤럭시 탭·저가 안드로이드·옛 아이패드)는 절반으로 더 낮춘다(2026-11-08 “사양 낮은 기기에서 버벅임”)
      ...(document.documentElement.classList.contains("platform-android") ? { maxCanvasPixels: weakDevice() ? 2 ** 22 : 2 ** 23 } : {}),
      annotationMode: pdfjsLib.AnnotationMode.DISABLE,
      annotationEditorMode: pdfjsLib.AnnotationEditorType.DISABLE,
      removePageBorders: false,
    });
    // 두 쪽씩: 1·2쪽, 3·4쪽처럼 나란히(SpreadMode.ODD)
    this.viewer.spreadMode = this.twoPages ? 1 : 0;
    this.linkService.setViewer(this.viewer);
    // 문서 안 링크·목차로 건너뛸 때도 뒤로 단추로 돌아올 수 있게
    const goDest = this.linkService.goToDestination.bind(this.linkService);
    this.linkService.goToDestination = (dest) => { this.rememberSpot(); return goDest(dest); };
    this.eventBus.on("pagesinit", () => {
      if (this.restore) {
        this.viewer.currentScaleValue = this.restore.scale;
        this.container.scrollTop = this.restore.top;
        this.restore = null;
      } else {
        this.viewer.currentScaleValue = "page-width";
        // 1.26.9: 다시 열면 지난번에 보던 쪽으로(사용자 요청). 처음 한 번만
        if (!this.resumed) {
          this.resumed = true;
          const last = lastPageOf(this.doc.path);
          if (last > 0 && this.pdf && last < this.pdf.numPages && !this.doc.jump) setTimeout(() => { this.viewer.currentPageNumber = last + 1; }, 0);
        }
      }
    });
    // 글자 층이 그려지면 PDF에 적힌 글자 조각 자리도 미리 읽어 둔다(읽는 순서 자르기용, loadTextGeo)
    // 앞뒤 두 쪽 글 자리도 미리 읽어 둔다(머리말이 쪽마다 되풀이되는지 견줄 때 화면에 없는 쪽도 쓴다)
    this.eventBus.on("textlayerrendered", ({ pageNumber }) => { for (let d = -2; d <= 2; d++) if (pageNumber - 1 + d >= 0 && pageNumber - 1 + d < (this.pdf?.numPages ?? 0)) this.loadTextGeo(pageNumber - 1 + d); });
    this.eventBus.on("pagerendered", ({ pageNumber }) => {
      this.drawPage(pageNumber - 1);
      this.drawLinks(pageNumber - 1);
      this.scheduleRelayout();
    });
    this.eventBus.on("pagechanging", (e) => { if (e?.pageNumber && this.resumed) rememberLastPage(this.doc.path, e.pageNumber - 1); this.updateTitle(); this.sidebar.currentChanged(); if (e?.pageNumber) (this.visitedPages ??= new Set()).add(e.pageNumber - 1); });
    this.eventBus.on("scalechanging", () => { this.boxWidth = this.container.clientWidth; this.ruler.render(); this.scheduleRelayout(); });
    this.container.addEventListener("scroll", () => this.scheduleRelayout(true), { passive: true });
    this.container.addEventListener("mousedown", (e) => { this.downPoint = [e.clientX, e.clientY]; });
    this.container.addEventListener("mouseup", (e) => this.onMouseUp(e));
    this.container.addEventListener("mousedown", () => this.hideBar());
    // S펜 옆 단추는 오른쪽 클릭으로도 와서 메뉴(막대)가 떴다: 펜을 막 쓴 뒤의 오른쪽 클릭은 무시한다(지우개로 쓴다)
    this.container.addEventListener("contextmenu", (e) => {
      if (this.touchMode && performance.now() - (this.lastPenAt || 0) < 1500) { e.preventDefault(); return; }
      this.onContextMenu(e);
    });
    document.addEventListener("selectionchange", () => {
      if (this.swapping) return;
      const info = this.selectionInfo({ fast: true });
      this.showFlow(info ? this.flowNow : null);
      if (info) this.lastPicked = { text: info.text, page: info.parts[0].page, pages: [...new Set(info.parts.map((q) => q.page))] };
    });
    this.container.addEventListener("mousedown", () => { this.lastPicked = null; });
    // 거꾸로 적힌 단(1.39): 복사도 읽는 순서로 잡은 글로 한다(브라우저는 적힌 차례 범위를 복사한다).
    // pdf.js 글자 층도 복사를 받아 브라우저가 고른 글을 넣고 멈추므로, 그보다 먼저(잡기 단계에서) 받는다
    document.addEventListener("copy", (e) => {
      const info = e.clipboardData && !(document.activeElement?.matches?.("input, textarea, [contenteditable]")) ? this.selectionInfo() : null;
      if (!info || !this.flowNow) return;
      e.clipboardData.setData("text/plain", info.text);
      e.preventDefault();
      e.stopPropagation();
    }, true);
    // 메모 쪽지(와 그림)는 눌러 끌면 옮겨진다. 글자 선택보다 먼저 받는다.
    this.container.addEventListener("mousedown", (e) => {
      if (e.button === 0 && this.tool !== "pen" && this.beginMarkDrag(e)) e.stopImmediatePropagation();
    }, true);
  }

  /** 메모 쪽지를 끌어 옮긴다(놓을 때 실행 취소 한 번). 잡히지 않으면 false. */
  beginMarkDrag(e) {
    const hit = this.hitTest(e.clientX, e.clientY);
    if (hit?.kind === "textbox" && this.tool !== "note") return beginTextBoxDrag(this, e, hit);
    if (hit && PICTURE.has(hit.kind) && this.tool !== "note") return this.beginPictureDrag(e, hit);
    if (!hit || hit.kind !== "note" || !hit.point) return false;
    e.preventDefault();
    // 잡은 자리와 쪽지 가운데의 거리(화면 점)를 지켜 끈다. 다른 쪽 위로 끌면 그 쪽으로 옮긴다
    // (1.21.28, 사용자 “2쪽 메모를 1쪽으로 옮기면 아이콘이 안 보인다”: 전에는 원래 쪽 밖 좌표가 되어 가려졌다)
    const c0 = this.pdfToClient(hit.page, hit.point[0], hit.point[1]);
    const grab = c0 ? [c0[0] - e.clientX, c0[1] - e.clientY] : [0, 0];
    const before = this.holdSnapshot();
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      if (!moved) { moved = true; this.hideBar(); }
      const tx = ev.clientX + grab[0], ty = ev.clientY + grab[1];
      const page = this.pageAt(tx, ty, true);
      if (page < 0) return;
      const [px, py] = this.clientToPdf(page, tx, ty);
      // 쪽 안에 머물게 한다(아이콘 반 너비만큼 안쪽)
      const view = this.pageView(page)?.pdfPage?.view ?? [0, 0, 612, 792];
      const pt = [Math.min(Math.max(px, Math.min(view[0], view[2]) + 11), Math.max(view[0], view[2]) - 11),
        Math.min(Math.max(py, Math.min(view[1], view[3]) + 11), Math.max(view[1], view[3]) - 11)];
      const old = hit.page;
      hit.page = page;
      hit.point = pt;
      if (old !== page) this.drawPage(old);
      this.drawPage(page);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) {
        if (this.pushHeld(before)) this.redoStack = [];
        this.changed();
      }
      if (this.tool === "note") this.setTool("select");
      this.selectMark(hit.id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return true;
  }

  /** 그림: 끌면 옮기고, 이미 고른 그림의 모서리를 끌면 가로세로 비율을 지켜 크기를 바꾼다 */
  beginPictureDrag(e, hit) {
    e.preventDefault();
    const page = hit.page;
    const start = this.clientToPdf(page, e.clientX, e.clientY);
    const [x1, y1, x2, y2] = hit.rect;
    const orig = [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
    let anchor = null;
    if (this.selectedId === hit.id) {
      // 모서리를 잡는 넓이: 손가락은 마우스보다 넓게(2026-11-03 사용자 신고 “그림 크기가 안 줄고 안 커짐”)
      const tol = (this.touchMode ? 28 : 10) / (this.viewer.currentScale || 1);
      const corners = [[orig[0], orig[1], orig[2], orig[3]], [orig[2], orig[1], orig[0], orig[3]], [orig[0], orig[3], orig[2], orig[1]], [orig[2], orig[3], orig[0], orig[1]]];
      const c = corners.find(([cx, cy]) => Math.hypot(cx - start[0], cy - start[1]) < tol);
      if (c) anchor = [c[2], c[3]];
    }
    const before = this.holdSnapshot();
    const aspect = (orig[3] - orig[1]) / Math.max(orig[2] - orig[0], 1);
    let moved = false;
    this.selectedId = hit.id;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
      if (!moved) { moved = true; this.hideBar(); }
      const p = this.clientToPdf(page, ev.clientX, ev.clientY);
      if (anchor) {
        const w = Math.max(16, Math.abs(p[0] - anchor[0]), Math.abs(p[1] - anchor[1]) / Math.max(aspect, 0.01));
        const h = w * aspect;
        const nx = p[0] < anchor[0] ? anchor[0] - w : anchor[0];
        const ny = p[1] < anchor[1] ? anchor[1] - h : anchor[1];
        hit.rect = [nx, ny, nx + w, ny + h];
      } else {
        const dx = p[0] - start[0], dy = p[1] - start[1];
        hit.rect = [orig[0] + dx, orig[1] + dy, orig[2] + dx, orig[3] + dy];
      }
      this.drawPage(page);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (moved) {
        if (this.pushHeld(before)) this.redoStack = [];
        this.changed();
      }
      this.selectMark(hit.id);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return true;
  }

  /** 그림을 지금 보는 쪽 가운데(또는 놓은 자리)에 넣고 고른다 */
  async insertPicture(src, { signature = false, page = null, at = null } = {}) {
    let pic;
    try { pic = await preparePicture(src, { forcePNG: signature }); } catch (err) { this.toast(err.message); return null; }
    const index = page ?? (this.viewer.currentPageNumber ?? 1) - 1;
    const vp = this.baseViewport(index);
    if (!vp) return null;
    const [px1, py1, px2, py2] = this.pageView(index).pdfPage.view;
    const size = initialSize(pic, signature, px2 - px1, py2 - py1);
    let center = at;
    if (!center) {
      // 화면에 보이는 쪽 부분의 가운데
      const pr = this.pageView(index).div.getBoundingClientRect(), cr = this.container.getBoundingClientRect();
      const vx = (Math.max(pr.left, cr.left) + Math.min(pr.right, cr.right)) / 2;
      const vy = (Math.max(pr.top, cr.top) + Math.min(pr.bottom, cr.bottom)) / 2;
      center = this.clientToPdf(index, vx, vy);
    }
    const m = this.addMark({
      id: uuid(), kind: signature ? "signature" : "image", color: [0, 0, 0], text: null, memo: "", lookup: null, ai: null,
      parts: [], paths: [], width: 2, page: index, point: null, image: pic.dataURL,
      rect: [center[0] - size.w / 2, center[1] - size.h / 2, center[0] + size.w / 2, center[1] + size.h / 2],
    });
    if (this.tool === "pen" || this.tool === "note") this.setTool("select");
    this.selectMark(m.id);
    return m;
  }

  async chooseImage() {
    const url = await window.yeobaek.pictures.choose();
    if (url) await this.insertPicture(url);
  }

  insertSignature(dataURL) {
    return this.insertPicture(dataURL, { signature: true });
  }

  bindPictureDrops() {
    const stage = this.container;
    const imageFile = (dt) => [...(dt?.files ?? [])].find((f) => f.type.startsWith("image/"));
    stage.addEventListener("dragover", (e) => { if ([...(e.dataTransfer?.items ?? [])].some((i) => i.type.startsWith("image/"))) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    stage.addEventListener("drop", async (e) => {
      const file = imageFile(e.dataTransfer);
      if (!file) return;
      e.preventDefault();
      e.stopPropagation();
      const page = this.pageAt(e.clientX, e.clientY, true);
      const url = await readAsDataURL(file);
      await this.insertPicture(url, { page, at: page >= 0 ? this.clientToPdf(page, e.clientX, e.clientY) : null });
    });
    document.addEventListener("paste", async (e) => {
      const t = e.target;
      if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement || t?.isContentEditable) return;
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (!file) return;
      e.preventDefault();
      await this.insertPicture(await readAsDataURL(file));
    });
  }

  /** 지금 고른 글: 문서에서 드래그한 글(입력 칸으로 옮겨 가도 기억), 없으면 고른 표시의 글 */
  pickedText() {
    const info = this.selectionInfo();
    if (info) {
      const c = this.screenCache;
      const text = c && c.layer === info.text && c.page === info.parts[0].page ? c.text : info.text;
      return { text, page: info.parts[0].page, pages: [...new Set(info.parts.map((q) => q.page))] };
    }
    if (this.lastPicked) return this.lastPicked;
    const m = this.selectedId ? this.mark(this.selectedId) : null;
    if (m?.text) return { text: m.text, page: PAGED.has(m.kind) ? m.page : m.parts[0]?.page ?? 0 };
    return null;
  }

  async loadPdf(bytes, keepPosition = false, onInstall = null) {
    this.bumpDocGen(!keepPosition);
    // 바꾸는 동안 시작한 읽기·인식은 이 세대 번호를 갖는다. 끝나도 버린다(아스트라 5차: 바꾸기 전에 끝난 인식 결과가 이미 옮긴 칸에 들어감)
    this.reloadGen = this.docGen;
    // 옛 문서에서 고른 글도 버린다(아스트라 5차: 다시 읽은 뒤 옛 고른 글이 ‘이 부분’으로 감). 바꾸는 동안 고른 글도 기억하지 않는다(6차)
    this.lastPicked = null;
    let swapped;
    // 바꾸기가 끝나면 true, 실패하면 false: 기다리던 AI 질문은 실패하면 그만둔다(아스트라 7차: 실패한 뒤 옛 문서 글을 보냄)
    this.swapping = new Promise((r) => { swapped = r; });
    if (keepPosition) this.restore = { scale: this.viewer.currentScaleValue, top: this.container.scrollTop };
    // fontExtraProperties: 글꼴 실제 이름(번역에서 다른 프로그램의 글자 인식 층을 알아보는 데 쓴다, 1.21.21)
    let pdf;
    try {
      const task = pdfjsLib.getDocument({ data: bytes.slice(0), ...PDF_RESOURCES, fontExtraProperties: true });
      pdf = await task.promise;
    } catch (err) {
      // 쪽 편집 뒤 새 PDF를 못 읽었으면 쪽마다 둔 인식 결과는 화면 쪽과 어긋날 수 있다: 버리고, 기다리던 AI 질문은 그만두게 실패 시각을 남긴다(아스트라 12차)
      // 쪽 상태(표시·인식 결과·되돌리기 목록)는 새 PDF가 들어올 때 바꾸므로 여기서는 그대로다(아스트라 19차)
      this.loadFailedAt = Date.now();
      this.swapping = null; this.structPending = false; swapped(false);
      // 화면 문서는 그대로다: 세대를 올려 이제부터 하는 인식은 받게 한다(아스트라 15차: 실패 뒤 새 인식 결과까지 버림)
      this.bumpDocGen(false);
      throw err;
    }
    const old = this.pdf;
    this.pdf = pdf;
    if (!keepPosition) { this.docMismatch = false; window.__folaneDocMismatch = false; }
    // 쪽 편집의 표시·인식 결과 옮기기와 되돌리기 목록은 화면 문서가 바뀌는 바로 이때 한다. 그 전에 바꾸면 기다리는 사이 칠한 표시가
    // 화면과 다른 쪽 차례로 저장된다(아스트라 19차). 쪽 차례 세대도 올려, 끄는 동안 잡아 둔 옛 차례 되돌리기 상태를 넣지 않게 한다(20차)
    if (onInstall && this.structPending) {
      this.orderGen = (this.orderGen ?? 0) + 1;
      // 쪽 차례가 바뀌면 떠 있는 고른 글 막대와 고른 글을 버린다: 옛 쪽 번호로 칠하거나 고치면 다른 쪽에 들어간다(아스트라 28차)
      this.hideBar();
      this.clearSelection?.();
    }
    onInstall?.();
    // 쪽 편집으로 바뀐 PDF가 들어오는 바로 그때 쪽 차례 열쇠를 바꾼다(아스트라 10차: 들어온 뒤 열쇠를 바꾸기 전까지 옛 질문의 인식 근거로 칠함)
    if (this.structPending) { this.structPending = false; this.bumpStructKey(); }
    this.lastPicked = null;
    this.swapping = null;
    swapped(true);
    // 새 PDF로 바꾼 뒤에도 한 번 더 올린다: 옛 PDF를 읽는 사이(올린 뒤·바꾸기 전)에 시작한 읽기가 새 문서에 들어가지 않게(아스트라 4차). 쪽 차례 열쇠는 그대로
    this.bumpDocGen(false);
    this.textCache.clear();
    this.textGeoJobs?.clear(); this.textGeoReady?.clear();
    // 쪽 번호로 기억한 판정·인식 실패는 쪽을 지우거나 옮기면 다른 쪽을 가리킨다(아스트라 검수). 새 문서면 문서 판정도 다시
    this.layerJudges?.clear(); this.ocrFailed?.clear(); this.brokenPages?.clear();
    // 다른 문서를 열면 글자 인식 결과도 비운다(쪽을 지우거나 옮길 때는 부르는 쪽에서 새 차례로 옮겨 둔다)
    if (!keepPosition) { this.docLayerVerdict = undefined; this.verdictJob = null; this.verdictFailAt = 0; this.ocrText = new Map(); this.ocrWords = new Map(); }
    // 문서를 다시 읽으면 칠해 보이던 근거 자리와 기다리던 근거 찾기를 거둔다
    this.citeSeq = (this.citeSeq ?? 0) + 1;
    clearTimeout(this.citeTimer); clearTimeout(this.citeRetry);
    this.citeFlash = null;
    this.readCache?.clear();
    this.erasableCache?.clear();
    this.viewer.setDocument(pdf);
    this.linkService.setDocument(pdf, null);
    if (old) old.loadingTask.destroy();
    await this.sidebar.documentChanged();
    this.rail.render();
    // 새 노트(2026-11-03): Folane 노트면 마지막 쪽 아래에 ‘쪽 더하기’ 단추. 노트는 글자 없는 종이라 스캔 PDF로 보지 않는다
    const md = await pdf.getMetadata().catch(() => null);
    if (this.pdf === pdf) this.viewerDiv.lang = md?.info?.Language || "";
    // 1.22: Folane 번역본이면 원문·번역 문단 짝(고른 글 막대의 ‘원문 보기’)
    this.closeSourceCard?.();
    this.sourceCardPlace = null;
    this.trMap = await loadTrMap(pdf);
    // 1.22.1: 옛 번역본(짝 첨부 없음). 전에 원서로 다시 만든 짝은 정보 칸 YBTrMap에 있고, 없으면 원서 이름(YBTranslatedFrom)으로 나중에 만든다
    this.trOld = null;
    if (!this.trMap) {
      const c = md?.info?.Custom;
      const get = (k) => (c instanceof Map ? c.get(k) : c?.[k]);
      const saved = get("YBTrMap");
      if (typeof saved === "string") this.trMap = parseTrMap(saved);
      if (!this.trMap && get("YBTranslatedFrom")) this.trOld = { name: String(get("YBTranslatedFrom")), to: String(get("YBTranslatedTo") || "ko"), pages: get("YBTranslatedPages") || null };
    }
    const note = /^Folane 노트: /.test(md?.info?.Subject || "");
    this.setNoteMode(note);
    if (note) { this.scanned = []; this.ocrState = "none"; this.renderBanner(); } else this.detectScanned();
  }

  setNoteMode(on) {
    this.isNote = on;
    if (!on) { this.noteAddRow?.remove(); return; }
    if (!this.noteAddRow) {
      this.noteAddRow = el("div.note-add-row", {},
        el("button.btn", { type: "button", onclick: () => this.addNotePage() }, iconEl("add"), "페이지 추가"));
    }
    this.container.append(this.noteAddRow);
  }

  /**
   * 쪽 더하기·지우기·옮기기에서 원본은 바뀌었는데 새 PDF를 화면에 넣지 못한 때: 원본을 한 번 더 맞바꿔 화면에 남은 문서로 돌리고
   * 표시·인식 결과·되돌리기 목록을 편집 전으로 돌려놓는다. 원본도 못 돌리면 이 문서의 인식 근거와 쪽 편집을 막는다(아스트라 16차)
   */
  async rollbackForward(token) {
    // 쪽 상태는 새 PDF가 들어올 때만 바뀌므로 그대로다. 원본만 화면에 남은 문서로 돌린다(아스트라 19차)
    const again = await Promise.resolve(window.yeobaek.baseSwap(token)).catch(() => null);
    if (!again?.ok) this.markMismatch();
    this.toast(again?.ok ? "페이지를 바꾸지 못했습니다" : "문서를 닫았다가 다시 여십시오");
  }

  /** 원본과 화면 문서가 어긋났다: 쪽마다 둔 인식 결과를 버리고, 인식 근거·쪽 편집·AI 질문을 다시 열 때까지 막는다 */
  markMismatch() {
    this.ocrText.clear(); this.ocrWords?.clear();
    this.docMismatch = true;
    window.__folaneDocMismatch = true;
    // 저장을 멈춘다: 원본 쪽 차례와 표시 자리가 어긋나 저장하면 엉뚱한 쪽에 남는다(아스트라 17차)
    clearTimeout(this.lightTimer);
    this.status = "저장 안 됨 · 문서를 닫았다가 다시 여십시오";
    this.updateTitle?.();
  }

  /** 노트(또는 PDF) 끝에(after가 있으면 그 페이지 뒤에) 같은 종이 한 페이지를 더한다. 되돌리기는 지우개처럼 원본 맞바꾸기 */
  async addNotePage({ after = null } = {}) {
    if (!this.pdf || !window.yeobaek.appendPages || this.pageEditing || this.swapping || this.docMismatch) return;
    if (this.ocrState === "running") { this.toast("글자 인식이 끝난 뒤 다시 하십시오"); return; }
    this.bumpDocGen();
    this.addingPage = true;
    try {
      const n = this.pdf.numPages;
      const at = Number.isInteger(after) && after < n - 1 ? after + 1 : null;
      const r = await window.yeobaek.appendPages(1, at);
      if (!r?.ok) { this.toast(r?.error || "페이지를 추가하지 못했습니다"); return; }
      // 새 PDF가 들어오는 때: 그때까지 칠한 표시까지 담아 되돌리기 항목을 만들고 뒤 페이지의 표시를 한 칸씩 민다
      const install = () => {
        // 끝에 더해도 표시를 함께 담는다: 되돌리면 새 쪽에 단 메모도 빠지고, 다시 하면 돌아온다(아스트라 20차: 남은 메모가 다음에 더한 쪽에 붙음)
        const entry = { base: r.token, marks: this.snapshot(), ocr: [...this.ocrText] };
        if (at != null) {
          const map = new Map(Array.from({ length: n }, (_, i) => [i, i < at ? i : i + 1]));
          this.marks = remapMarks(this.marks, map);
          this.ocrText = new Map([...this.ocrText].map(([i, t]) => [map.get(i), t]));
          this.ocrWords = new Map([...(this.ocrWords ?? [])].map(([i, w]) => [map.get(i), w]));
        }
        this.undoStack.push(entry);
        this.redoStack = [];
      };
      this.structPending = true;
      const shown = this.pdf;
      try {
        await this.loadPdf(r.bytes, true, install);
      } catch {
        if (this.pdf === shown) { await this.rollbackForward(r.token); return; }
      }
      this.changed();
      const target = at ?? this.pdf.numPages - 1;
      setTimeout(() => this.goToPage(target), 250);
      this.toast(`${target + 1}페이지에 빈 페이지를 추가했습니다`, 4200, { label: "되돌리기", run: () => this.undo() });
    } finally {
      this.addingPage = false;
    }
  }

  /**
   * 페이지 삭제·이동(1.38.8). order = 새 문서에 들어갈 옛 페이지 번호(0부터) 차례, 빠진 번호는 지운 페이지.
   * 표시·글자 인식 결과도 같은 차례로 옮기고, 되돌리기 한 번에 PDF와 표시가 함께 돌아온다
   */
  async reorderPages(order, { focus = 0, done = "" } = {}) {
    if (!this.pdf || !window.yeobaek.reorderPages || this.pageEditing || this.swapping || this.docMismatch) return false;
    if (this.ocrState === "running") { this.toast("글자 인식이 끝난 뒤 다시 하십시오"); return false; }
    this.pageBusy = true;
    this.bumpDocGen();
    document.body.classList.add("page-busy");
    try {
      const r = await window.yeobaek.reorderPages(order);
      if (!r?.ok) { this.toast(r?.error || "페이지를 바꾸지 못했습니다"); return false; }
      // 새 PDF가 들어오는 때: 그때까지 칠한 표시까지 담아 되돌리기 항목을 만들고 표시·인식 결과를 새 차례로 옮긴다
      const install = () => {
        const entry = { base: r.token, marks: this.snapshot(), ocr: [...this.ocrText] };
        const map = new Map(order.map((old, k) => [old, k]));
        this.marks = remapMarks(this.marks, map);
        this.ocrText = new Map([...this.ocrText].filter(([i]) => map.has(i)).map(([i, t]) => [map.get(i), t]));
        this.ocrWords = new Map([...(this.ocrWords ?? [])].filter(([i]) => map.has(i)).map(([i, w]) => [map.get(i), w]));
        this.undoStack.push(entry);
        this.redoStack = [];
        this.memoSession = null;
      };
      this.hideBar?.();
      this.structPending = true;
      const shown = this.pdf;
      try {
        await this.loadPdf(r.bytes, true, install);
      } catch {
        if (this.pdf === shown) { await this.rollbackForward(r.token); return false; }
      }
      this.changed();
      const go = Math.max(0, Math.min(focus, this.pdf.numPages - 1));
      setTimeout(() => { this.goToPage(go); this.sidebar.flash?.(go); }, 120);
      if (done) this.toast(done, 4200, { label: "되돌리기", run: () => this.undo() });
      return true;
    } finally {
      this.pageBusy = false;
      document.body.classList.remove("page-busy");
    }
  }

  /** index 페이지를 지운다(묻고 나서). 한 페이지뿐이면 지우지 않는다 */
  async deletePage(index = this.viewer.currentPageNumber - 1, { ask = true } = {}) {
    const n = this.pdf?.numPages ?? 0;
    if (n < 2) { this.toast("한 페이지뿐이라 삭제할 수 없습니다"); return false; }
    const count = this.marksOnPage(index).length;
    if (ask && !(await confirmPage(`${index + 1}페이지를 삭제하겠습니까?`,
      count ? `이 페이지에 있는 표시와 메모 ${count}개도 함께 지워집니다. 삭제한 뒤 ‘되돌리기’로 다시 살릴 수 있습니다.` : "삭제한 뒤 ‘되돌리기’로 다시 살릴 수 있습니다.",
      "삭제", true))) return false;
    const order = Array.from({ length: n }, (_, i) => i).filter((i) => i !== index);
    return this.reorderPages(order, { focus: Math.min(index, n - 2), done: `${index + 1}페이지를 삭제했습니다` });
  }

  /** from 페이지를 to 자리로(둘 다 0부터) */
  async movePage(from, to) {
    const n = this.pdf?.numPages ?? 0;
    if (from === to || from < 0 || to < 0 || from >= n || to >= n) return false;
    const order = Array.from({ length: n }, (_, i) => i);
    order.splice(from, 1);
    order.splice(to, 0, from);
    return this.reorderPages(order, { focus: to, done: `${from + 1}페이지를 ${to + 1}번째 자리로 옮겼습니다` });
  }

  async askMovePage(from = this.viewer.currentPageNumber - 1) {
    const n = this.pdf?.numPages ?? 0;
    if (n < 2) { this.toast("한 페이지뿐이라 옮길 자리가 없습니다"); return; }
    const to = await askMoveTarget(from, n);
    if (to != null) await this.movePage(from, to);
  }

  pageView(index) {
    return this.viewer.getPageView(index);
  }

  /** 화면 1배율·회전 반영 뷰포트 (SVG viewBox와 같은 단위) */
  baseViewport(index) {
    const pv = this.pageView(index);
    if (!pv?.pdfPage) return null;
    return pv.pdfPage.getViewport({ scale: 1, rotation: pv.viewport.rotation });
  }

  /** 화면 좌표(client)가 어느 쪽 위인지. 없으면 -1. nearest면 가장 가까운 쪽 */
  pageAt(x, y, nearest = false) {
    let best = -1, bestD = Infinity;
    // 고른 범위 하나를 칠할 자리로 바꾸는 동안은 쪽 상자를 한 번만 잰다(아스트라 검수: 500쪽 문서에서 글자마다 모든 쪽을 다시 잼)
    const memo = this.fitMemo;
    let boxes = memo?.get("pages");
    if (memo && !boxes) { boxes = Array.from({ length: this.pdf?.numPages ?? 0 }, (_, i) => this.pageView(i)?.div?.getBoundingClientRect() ?? null); memo.set("pages", boxes); }
    for (let i = 0; i < (this.pdf?.numPages ?? 0); i++) {
      const r = boxes ? boxes[i] : this.pageView(i)?.div?.getBoundingClientRect();
      if (!r) continue;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return i;
      if (nearest) {
        const d = Math.max(r.top - y, 0, y - r.bottom) + Math.max(r.left - x, 0, x - r.right);
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return best;
  }

  clientToPdf(index, x, y) {
    const pv = this.pageView(index);
    const vp = this.baseViewport(index);
    const r = pv.div.getBoundingClientRect();
    const sx = vp.width / r.width, sy = vp.height / r.height;
    return vp.convertToPdfPoint((x - r.left) * sx, (y - r.top) * sy);
  }

  pdfToClient(index, x, y) {
    const pv = this.pageView(index);
    const vp = this.baseViewport(index);
    if (!pv?.div || !vp) return null;
    const r = pv.div.getBoundingClientRect();
    const [vx, vy] = vp.convertToViewportPoint(x, y);
    return [r.left + vx * (r.width / vp.width), r.top + vy * (r.height / vp.height)];
  }

  /** PDF 사각형 → 화면(client) 사각형 */
  pdfRectToClient(index, rect) {
    const a = this.pdfToClient(index, rect[0], rect[1]);
    const b = this.pdfToClient(index, rect[2], rect[3]);
    if (!a || !b) return null;
    return { left: Math.min(a[0], b[0]), top: Math.min(a[1], b[1]), right: Math.max(a[0], b[0]), bottom: Math.max(a[1], b[1]) };
  }

  clientRectToPdf(index, r) {
    const a = this.clientToPdf(index, r.left, r.top);
    const b = this.clientToPdf(index, r.right, r.bottom);
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  }

  zoom(factor) {
    this.viewer.currentScale = Math.max(0.25, Math.min(6, this.viewer.currentScale * factor));
  }

  // Ctrl(맥 키보드면 ⌘)+휠로 확대·축소(1.21.2). 트랙패드 오므리기도 크롬에서는 Ctrl 휠로 온다.
  // 휠 한 번에 여러 번 오니 한 그림마다 모아서 한 번만 바꾸고, 커서 아래 글자가 그 자리에 남게 한다.
  bindWheelZoom() {
    let pending = 1, at = null, frame = 0;
    this.stage.addEventListener("wheel", (e) => {
      if (!(e.ctrlKey || e.metaKey) || !this.viewer.pdfDocument) return;
      e.preventDefault();
      e.stopPropagation();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      pending *= Math.exp(-Math.max(-100, Math.min(100, dy)) * 0.001); // 휠 한 칸(100) ≈ 10%, 맥과 같게
      at = [e.clientX, e.clientY];
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const c = this.container, r = c.getBoundingClientRect();
        const midX = at[0] - r.left, midY = at[1] - r.top;
        const x = c.scrollLeft + midX, y = c.scrollTop + midY;
        const before = this.viewer.currentScale;
        this.zoom(pending);
        pending = 1;
        const real = this.viewer.currentScale / before;
        if (real !== 1) { c.scrollLeft = x * real - midX; c.scrollTop = y * real - midY; }
      });
    }, { capture: true, passive: false });
  }

  refitToBox() {
    clearTimeout(this.refitTimer);
    this.refitTimer = setTimeout(() => {
      const w = this.container.clientWidth;
      if (!w || !this.viewer || !this.pdf) return;
      // 배율을 마지막으로 정할 때의 폭(scalechanging에서 적어 둔다)과 비교한다
      if (!this.boxWidth || Math.abs(w - this.boxWidth) < 2) return;
      this.boxWidth = w;
      const s = this.viewer.currentScaleValue;
      // pdf.js가 보던 자리(쪽 안 위치까지)를 지켜 다시 그린다
      if (s === "page-width" || s === "page-fit" || s === "auto") this.viewer.currentScaleValue = s;
      this.scheduleRelayout();
    }, 120);
  }

  fitWidth() {
    this.viewer.currentScaleValue = "page-width";
  }

  /**
   * scrollOnly: 넘기기만 했을 때는 메모 카드를 다시 만들지 않고 자리만 옮긴다(보이는 카드가 바뀔 때만 다시 만든다).
   * 넘길 때마다 모든 카드의 아이콘·글·AI 답을 다시 그려, 구형 갤럭시 탭·느린 아이패드에서 넘기기가 버벅였다(2026-11-08)
   */
  scheduleRelayout(scrollOnly = false) {
    if (!scrollOnly) this.pendingFull = true;
    if (this.pendingFrame) return;
    this.pendingFrame = requestAnimationFrame(() => {
      this.pendingFrame = 0;
      const full = this.pendingFull;
      this.pendingFull = false;
      this.relayout(!full);
    });
  }

  relayout(scrollOnly = false) {
    if (scrollOnly) this.rail.scrolled(); else this.rail.render();
    this.positionBar();
    positionTextEdit(this);
    this.updateTitle();
  }

  visiblePages() {
    const out = [];
    const cr = this.container.getBoundingClientRect();
    // 지금 쪽에서 위아래로 화면을 벗어날 때까지만 잰다(쪽이 수백 개인 책에서 넘길 때마다 모든 쪽 자리를 재지 않게, 2026-11-08)
    const n = this.pdf?.numPages ?? 0;
    const cur = Math.min(Math.max(0, (this.viewer?.currentPageNumber ?? 1) - 1), Math.max(0, n - 1));
    const seen = (i) => {
      const div = this.pageView(i)?.div;
      if (!div) return null;
      const r = div.getBoundingClientRect();
      return { above: r.bottom <= cr.top - 200, below: r.top >= cr.bottom + 200 };
    };
    // 두 쪽씩 볼 때 옆 쪽이 같은 줄에 있으니 두 쪽 더 넘겨 본 뒤 멈춘다
    for (let i = cur, miss = 0; i >= 0 && miss < 3; i--) { const v = seen(i); if (!v) continue; if (v.above) miss++; else if (!v.below) { out.push(i); miss = 0; } }
    for (let i = cur + 1, miss = 0; i < n && miss < 3; i++) { const v = seen(i); if (!v) continue; if (v.below) miss++; else if (!v.above) { out.push(i); miss = 0; } }
    return out.sort((a, b) => a - b);
  }

  // ---------- 표시 그리기 ----------

  marksOnPage(index) {
    return this.marks.filter((m) => PAGED.has(m.kind) ? m.page === index : m.parts.some((p) => p.page === index));
  }

  drawPage(index) {
    const pv = this.pageView(index);
    const vp = this.baseViewport(index);
    if (!pv?.div || !vp) return;
    let overlay = pv.div.querySelector(":scope > .yb-overlay");
    if (!overlay) {
      overlay = el("div.yb-overlay");
      pv.div.append(overlay);
    }
    overlay.replaceChildren(this.buildOverlay(index, vp));
  }

  /** 한 쪽의 표시를 SVG로 그린다. print면 고른 표시 테두리·그리는 중인 선은 빼고 그림 크기를 정해 둔다(인쇄용). */
  buildOverlay(index, vp, print = false) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", `0 0 ${vp.width} ${vp.height}`);
    svg.setAttribute("preserveAspectRatio", "none");
    if (print) {
      svg.setAttribute("xmlns", ns);
      svg.setAttribute("width", String(vp.width));
      svg.setAttribute("height", String(vp.height));
    }
    const add = (tag, attrs) => {
      const node = document.createElementNS(ns, tag);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      svg.append(node);
      return node;
    };
    const rectOf = (r) => {
      const [x1, y1, x2, y2] = viewportRect(vp, r);
      return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
    };
    for (const m of this.marksOnPage(index).filter((x) => this.isShown(x))) {
      const color = css(m.color);
      if (PICTURE.has(m.kind)) {
        if (m.image && m.rect) {
          const b = rectOf(m.rect);
          add("image", { href: m.image, x: b.x, y: b.y, width: b.w, height: b.h, preserveAspectRatio: "none" });
          if (m.id === this.selectedId && !print) {
            add("rect", { x: b.x, y: b.y, width: b.w, height: b.h, class: "pic-frame" });
            for (const [cx, cy] of [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]]) {
              add("rect", { x: cx - 4.5, y: cy - 4.5, width: 9, height: 9, rx: 2, class: "pic-handle" });
            }
          }
        }
        continue;
      }
      if (m.kind === "textbox") {
        // 글상자(1.11): 쪽 위 글. 고치는 동안은 편집 칸이 그 자리에 있으니 감춘다
        if (m.rect && m.id !== this.textEdit?.id) drawTextBox(add, m, rectOf(m.rect));
      } else if (m.kind === "ink") {
        for (const pts of m.paths) inkPath(add, vp, pts, m.width || 2, color);
      } else if (m.kind === "note" && m.point) {
        const [x, y] = vp.convertToViewportPoint(m.point[0], m.point[1]);
        const g = add("g", { transform: `translate(${x - 11} ${y - 11})`, class: "yb-note-icon" });
        const bubble = document.createElementNS(ns, "path");
        bubble.setAttribute("d", "M3 2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H3a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z");
        bubble.setAttribute("fill", color);
        bubble.setAttribute("stroke", "rgba(0,0,0,0.35)");
        bubble.setAttribute("stroke-width", "0.8");
        g.append(bubble);
        for (const ly of [6.5, 10]) {
          const line = document.createElementNS(ns, "path");
          line.setAttribute("d", `M5 ${ly}h12`);
          line.setAttribute("stroke", "rgba(255,255,255,0.85)");
          line.setAttribute("stroke-width", "1.4");
          line.setAttribute("stroke-linecap", "round");
          g.append(line);
        }
      } else {
        for (const part of m.parts.filter((p) => p.page === index)) {
          for (const r of part.rects) {
            const b = rectOf(r);
            if (m.kind === "highlight") add("rect", { x: b.x, y: b.y, width: b.w, height: b.h, fill: color, class: "hl", rx: 1 });
            else if (m.kind === "underline") add("rect", { x: b.x, y: b.y + b.h - Math.max(1, b.h * 0.07), width: b.w, height: Math.max(1, b.h * 0.07), fill: color });
            else add("rect", { x: b.x, y: b.y + b.h * 0.48, width: b.w, height: Math.max(1, b.h * 0.07), fill: color });
          }
        }
      }
      if (m.id === this.selectedId && !print) {
        const box = this.markBox(m, index);
        if (box) {
          const b = rectOf(box);
          add("rect", { x: b.x - 3, y: b.y - 3, width: b.w + 6, height: b.h + 6, rx: 4, class: "sel-mark" });
        }
      }
    }
    // 지우개: 지울 것을 빨간 테두리로(끄는 동안 모은 것은 진하게)
    if (!print && this.tool === "eraser") {
      const outline = (t, pending) => {
        let box = null;
        if (t.type === "mark") { const m = this.mark(t.id); box = m ? this.markBox(m, index) : null; }
        else if (t.page === index) box = t.rect;
        if (!box) return;
        const b = rectOf(box);
        add("rect", { x: b.x - 2, y: b.y - 2, width: Math.max(b.w, 4) + 4, height: Math.max(b.h, 4) + 4, class: pending ? "eraser-pending" : "eraser-hover" });
      };
      for (const t of this.erasing?.targets ?? []) outline(t, true);
      if (this.eraserHover && !(this.erasing?.targets ?? []).some((o) => this.sameTarget(o, this.eraserHover))) outline(this.eraserHover, false);
    }
    if (this.preview && this.preview.page === index && !print && !this.preview.live) {
      const pts = this.preview.points;
      const d = pts.map((p, i) => {
        const [x, y] = vp.convertToViewportPoint(p[0], p[1]);
        return `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`;
      }).join(" ");
      if (this.preview.glow) add("path", { d, fill: "none", stroke: css(this.penColor(), 0.25), "stroke-width": this.penWidth + 6, "stroke-linecap": "round" });
      inkPath(add, vp, pts, this.penWidth, css(this.penColor()));
    }
    // AI 근거 구절(10초 동안): 하이라이트와 같은 자리에 파란 띠
    if (!print && this.citeFlash?.page === index) {
      for (const r of this.citeFlash.rects) {
        const b = rectOf(r);
        add("rect", { x: b.x - 1, y: b.y - 1, width: b.w + 2, height: b.h + 2, rx: 3, class: "cite-flash" });
      }
    }
    return svg;
  }

  // ---------- 인쇄 ----------

  /** 쪽마다 PDF를 그리고 그 위에 표시·메모 쪽지·그림을 얹은 그림을 만들어 윈도우 인쇄 창으로 보낸다 */
  async printDocument() {
    if (!this.pdf || this.printing) return;
    if (window.yeobaek.printPdf) {
      this.printing = true;
      try { await window.yeobaek.printPdf(this.marks.map((m) => ({ ...m })), this.doc.name); } finally { this.printing = false; }
      return;
    }
    this.printing = true;
    const status = el("div.toast.flyout", { text: "인쇄할 쪽을 준비하는 중…" });
    this.stage.append(status);
    try {
      const pages = [];
      for (let i = 0; i < this.pdf.numPages; i++) {
        status.textContent = `인쇄할 쪽을 준비하는 중… ${i + 1}/${this.pdf.numPages}`;
        const page = await this.pdf.getPage(i + 1);
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: 2 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.DISABLE }).promise;
        if (this.marksOnPage(i).length) {
          const svg = new XMLSerializer().serializeToString(this.buildOverlay(i, vp1, true));
          const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
          try {
            const img = await new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = url; });
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        pages.push({ data: canvas.toDataURL("image/jpeg", 0.92), w: vp1.width, h: vp1.height });
      }
      status.textContent = "인쇄 창을 여는 중…";
      const r = await window.yeobaek.printPages(pages, this.doc.name);
      if (r && r.ok === false && r.error && r.error !== "cancelled") this.toast(`인쇄하지 못했습니다: ${r.error}`);
      return r;
    } catch (err) {
      this.toast(`인쇄하지 못했습니다: ${err.message ?? err}`);
      return { ok: false, error: String(err) };
    } finally {
      status.remove();
      this.printing = false;
    }
  }

  drawAll() {
    for (let i = 0; i < (this.pdf?.numPages ?? 0); i++) {
      if (this.pageView(i)?.div?.querySelector(".canvasWrapper")) this.drawPage(i);
    }
  }

  async drawLinks(index) {
    const pv = this.pageView(index);
    const vp = this.baseViewport(index);
    if (!pv?.div || !vp || pv.div.querySelector(":scope > .yb-links")) return;
    const layer = el("div.yb-links");
    pv.div.append(layer);
    let annotations = [];
    try { annotations = await pv.pdfPage.getAnnotations({ intent: "display" }); } catch { return; }
    for (const a of annotations) {
      if (a.subtype !== "Link" || (!a.url && !a.dest)) continue;
      const [x1, y1, x2, y2] = viewportRect(vp, a.rect);
      const left = Math.min(x1, x2) / vp.width * 100, top = Math.min(y1, y2) / vp.height * 100;
      const link = el("a", {
        title: a.url || "문서 안 이동",
        style: { left: `${left}%`, top: `${top}%`, width: `${Math.abs(x2 - x1) / vp.width * 100}%`, height: `${Math.abs(y2 - y1) / vp.height * 100}%` },
        onclick: (e) => {
          e.preventDefault();
          if (a.url) window.yeobaek.openExternal(a.url);
          else this.linkService.goToDestination(a.dest);
        },
      });
      layer.append(link);
    }
  }

  markBox(m, index) {
    if (m.kind === "ink") {
      const all = m.paths.flat();
      if (!all.length) return null;
      const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
      const pad = (m.width || 2) + 1;
      return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
    }
    if (m.kind === "note") return m.point ? [m.point[0] - 11, m.point[1] - 11, m.point[0] + 11, m.point[1] + 11] : null;
    if (PICTURE.has(m.kind) || m.kind === "textbox") return m.rect ?? null;
    const rects = m.parts.filter((p) => index === undefined || p.page === index).flatMap((p) => p.rects);
    if (!rects.length) return null;
    return [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
  }

  /** 카드·막대 위치에 쓰는 표시의 화면 사각형 */
  markClientRect(m) {
    const page = PAGED.has(m.kind) ? m.page : m.parts[0]?.page;
    if (page === undefined) return null;
    const box = this.markBox(m, page);
    return box ? this.pdfRectToClient(page, box) : null;
  }

  // ---------- 바꾸기 (모두 실행 취소 가능) ----------

  snapshot() {
    return JSON.stringify(this.marks);
  }

  change(fn, page = null) {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    fn();
    if (page == null) { this.changed(); return; }
    // 펜 한 획(1.21.21, 사용자 “갤럭시 탭에서 글씨 쓸 때 버벅임”): 그 쪽만 바로 다시 그리고, 메모 칸·사이드바·저장은
    // 손을 멈춘 뒤(0.7초) 한 번에. 전에는 획마다 모든 쪽·메모 칸·쪽 그림을 다시 만들어 다음 획이 늦게 시작됐다
    this.drawPage(page);
    this.status = "편집됨";
    clearTimeout(this.lightTimer);
    this.lightTimer = setTimeout(() => { this.lightTimer = 0; this.rail.render(); this.sidebar.marksChanged(); this.updateTitle(); this.save(); }, 700);
  }

  changed() {
    this.drawAll();
    this.rail.render();
    this.sidebar.marksChanged();
    this.status = "편집됨";
    this.updateTitle();
    this.save();
  }

  /**
   * 원본을 맞바꾸는 되돌리기·다시 하기(쪽 더하기·옮기기·지우개). 한 번에 하나만 한다: 겹치면 늦게 끝난 쪽이 화면을 덮어 보이는 쪽과 인식 결과가 엇갈린다.
   * 맞바꾸기가 실패하면 쪽 상태와 되돌리기 목록을 그대로 돌려놓는다(아스트라 13차)
   */
  swapEntry(top, isUndo) {
    const pages = top.marks != null;
    // 맞바꾸기를 부른 때부터 새 PDF가 들어올 때까지는 다른 맞바꾸기·쪽 편집을 받지 않고, 글자 인식 결과를 두지 않고, AI 질문도 기다린다(아스트라 11·14차)
    this.pageUndoing = (this.pageUndoing ?? 0) + 1;
    // 새 PDF가 들어오는 때에만 쪽 상태를 맞바꾸고 항목을 옮긴다. 기다리는 사이 칠한 표시는 화면 그대로의 쪽 차례로 남고 맞바꾸면 그 상태와 함께 간다.
    // 그사이 쌓인 되돌리기 항목은 옛 쪽 차례로 만든 것이라 뺀다(아스트라 19차)
    const install = () => {
      const from = isUndo ? this.undoStack : this.redoStack;
      const k = from.lastIndexOf(top);
      if (k >= 0) from.splice(k);
      this.swapPageState(top);
      (isUndo ? this.redoStack : this.undoStack).push(top);
      this.memoSession = null;
    };
    return (async () => {
      let r;
      try { r = await window.yeobaek.baseSwap(top.base); } catch { r = null; }
      if (!r?.ok) { this.toast(r?.error || "되돌리지 못했습니다"); return false; }
      if (pages) this.structPending = true;
      const shown = this.pdf;
      try {
        await this.loadPdf(r.bytes, true, install);
      } catch {
        // 새 PDF가 이미 화면에 들어간 뒤의 실패(쪽 목록 그리기 등)면 맞바꾸기는 된 것이다(아스트라 15차)
        if (this.pdf !== shown) { this.changed(); return true; }
        // 원본은 이미 맞바꿨으니 한 번 더 맞바꿔 화면에 남은 문서와 맞춘다. 쪽 상태는 바뀌지 않았다. 그것도 안 되면 막는다
        const again = await Promise.resolve(window.yeobaek.baseSwap(top.base)).catch(() => null);
        if (!again?.ok) { this.markMismatch(); if (top.ocr) top.ocr = []; }
        this.toast(again?.ok ? "문서를 다시 읽지 못했습니다" : "문서를 닫았다가 다시 여십시오");
        return false;
      }
      this.changed();
      return true;
    })().finally(() => { this.pageUndoing--; });
  }


  /** 끄는 동작(쪽지·그림·글상자 옮기기, 지우개)이 시작할 때 되돌리기 상태를 잡아 둔다 */
  holdSnapshot() { return { snap: this.snapshot(), gen: this.orderGen ?? 0 }; }

  /** 잡아 둔 상태를 되돌리기 목록에 넣는다. 그사이 쪽 편집이 화면에 들어와 쪽 차례가 바뀌었으면 옛 차례라 넣지 않는다(아스트라 20차) */
  pushHeld(h) {
    if ((this.orderGen ?? 0) !== h.gen) return false;
    this.undoStack.push(h.snap);
    if (this.undoStack.length > 200) this.undoStack.shift();
    return true;
  }

  /**
   * 쪽 편집·문서 다시 읽기가 끝날 때까지 기다린다. 원본은 새 쪽 차례인데 표시는 아직 옛 차례인 사이에 저장·내보내기를 하면
   * 표시가 다른 쪽에 남는다(아스트라 20차). 끝나지 않거나 원본과 화면이 어긋났으면 false
   */
  async settled(timeout = 30000) {
    const t0 = Date.now();
    while ((this.pageEditing || this.swapping) && Date.now() - t0 < timeout) await new Promise((r) => setTimeout(r, 50));
    return !(this.pageEditing || this.swapping) && !this.docMismatch;
  }

  /**
   * 바뀐 차례(rev)는 ‘편집됨’이 될 때마다 하나씩 오르고, 저장이 끝나면 그 저장을 시작할 때의 차례를 ‘저장한 차례’로 남긴다.
   * 저장하지 않은 것이 있는지는 상태 글이 아니라 이 두 차례로 본다: 늦게 끝난 옛 저장이 ‘저장됨’을 띄워도 그 뒤 고친 것이 남는다(아스트라 23차)
   */
  get status() { return this._status ?? ""; }
  set status(v) {
    if (v === "편집됨") this.rev = (this.rev ?? 0) + 1;
    this._status = v;
  }

  /** 저장하지 않은 표시가 있는가(암호 걸린 PDF·원본 파일처럼 저장할 수 없는 문서도 바뀐 것이 있으면 참: 떠날 때 묻는다) */
  dirty() {
    return (this.rev ?? 0) !== (this.savedRev ?? 0);
  }

  /** 저장했다고 알렸던 쓰기가 나중에 실패했다(웹 저장소): 다시 저장할 것으로 둔다 */
  markUnsaved() {
    this.savedRev = -1;
    this.status = "저장 못 함";
    this.updateTitle?.();
  }

  /**
   * 원본을 바꾼 결과(글자 고치기·지우개, 되돌리기 번호 r.token)를 화면에 들인다. 들이는 동안은 저장을 기다리게 하고,
   * 새 PDF가 들어오기 전에 실패하면 원본도 되돌린다: 실패했다고 알린 편집이 닫을 때 저장되면 안 된다(아스트라 22차)
   */
  async installHostEdit(r) {
    this.pageUndoing = (this.pageUndoing ?? 0) + 1;
    try {
      const shown = this.pdf;
      try {
        await this.loadPdf(r.bytes, true, () => { this.undoStack.push({ base: r.token }); this.redoStack = []; });
      } catch (err) {
        if (this.pdf !== shown) { this.changed(); return true; }
        const again = await Promise.resolve(window.yeobaek.baseSwap(r.token)).catch(() => null);
        if (!again?.ok) this.markMismatch();
        throw err;
      }
      this.changed();
      return true;
    } finally {
      this.pageUndoing--;
    }
  }

  /** 쪽을 바꾸거나 문서를 다시 읽는 중이면 되돌리기·다시 하기를 받지 않는다 */
  pageWorkBusy() {
    if (this.docMismatch) { this.toast("문서를 닫았다가 다시 여십시오"); return true; }
    if (this.ocrState === "running") { this.toast("글자 인식이 끝난 뒤 다시 하십시오"); return true; }
    if (!(this.pageEditing || this.swapping)) return false;
    this.toast(this.savingAs ? "PDF로 저장이 끝난 뒤 다시 하십시오" : "페이지 작업이 끝난 뒤 다시 하십시오");
    return true;
  }

  undo() {
    if (!this.undoStack.length) return;
    const top = this.undoStack[this.undoStack.length - 1];
    // 원본을 맞바꾸는 항목만 쪽 작업·글자 인식이 끝나기를 기다린다. 표시만 되돌리는 것은 언제든 된다(아스트라 19차)
    if (typeof top === "object" && top?.base != null) return this.pageWorkBusy() ? undefined : this.swapEntry(top, true);
    this.redoStack.push(this.snapshot());
    this.marks = JSON.parse(this.undoStack.pop());
    this.memoSession = null;
    this.changed();
  }

  redo() {
    if (!this.redoStack.length) return;
    const top = this.redoStack[this.redoStack.length - 1];
    if (typeof top === "object" && top?.base != null) return this.pageWorkBusy() ? undefined : this.swapEntry(top, false);
    this.undoStack.push(this.snapshot());
    this.marks = JSON.parse(this.redoStack.pop());
    this.changed();
  }

  /** 페이지 삭제·이동의 되돌리기: 원본과 함께 표시·글자 인식 결과도 맞바꾼다(1.38.8) */
  swapPageState(entry) {
    if (entry.marks == null) return;
    this.bumpDocGen();
    const marks = this.snapshot(), ocr = [...this.ocrText];
    this.marks = JSON.parse(entry.marks);
    this.ocrText = new Map(entry.ocr || []);
    this.ocrWords = new Map();
    entry.marks = marks;
    entry.ocr = ocr;
    this.memoSession = null;
  }

  mark(id) {
    return this.marks.find((m) => m.id === id);
  }

  addMark(mark, { light = false } = {}) {
    // 숨긴 종류를 새로 그으면 그 종류는 다시 보인다(그리자마자 사라지지 않게)
    const key = hideKey(mark.kind);
    if (this.hidden.has(key)) { this.hidden.delete(key); this.applyHidden(false); light = false; }
    this.change(() => this.marks.push(mark), light ? mark.page : null);
    return mark;
  }

  applyMarkup(kind, sel, colorKey) {
    const c = colorByKey(colorKey ?? this.colorKey);
    return this.addMark({
      id: uuid(), kind, color: colorFor(kind, c), text: termText(sel.text), memo: "", lookup: null,
      parts: sel.parts, paths: [], width: 2, page: sel.parts[0].page, point: null,
    });
  }

  remove(id) {
    this.removeMarks([id]);
  }

  /** 여러 표시를 지운다(넣기 메뉴의 ‘서명 모두 지우기’ 등). 되돌리기 한 번에 모두 돌아온다. */
  removeMarks(ids) {
    const gone = new Set(ids.filter((id) => this.mark(id)));
    if (!gone.size) return;
    this.change(() => { this.marks = this.marks.filter((m) => !gone.has(m.id)); });
    if (gone.has(this.selectedId)) this.selectedId = null;
    if (gone.has(this.activeId)) this.activeId = null;
    for (const id of gone) this.lookups.delete(id);
    this.hideBar();
  }

  setColor(id, key) {
    const m = this.mark(id);
    if (!m) return;
    const c = colorByKey(key);
    this.colorKey = key;
    saveSetting("color", key);
    this.change(() => { m.color = colorFor(m.kind, c); });
    this.refreshChrome();
  }

  addNote(index, point) {
    const m = this.addMark({
      id: uuid(), kind: "note", color: colorByKey(this.colorKey).base, text: null, memo: "", lookup: null,
      parts: [], paths: [], width: 2, page: index, point,
    });
    this.setMargin(true);
    this.activeId = m.id;
    this.rail.render();
    this.rail.focus(m.id);
    this.setTool("select");
  }

  beginMemo(id) {
    this.setMargin(true);
    this.activeId = id;
    this.rail.render();
    this.rail.focus(id);
  }

  memoStarted(id) {
    if (this.memoSession === id) return;
    this.memoSession = id;
    this.undoStack.push(this.snapshot());
    this.redoStack = [];
    this.activeId = id;
  }

  memoChanged(id, value) {
    const m = this.mark(id);
    if (!m) return;
    m.memo = value;
    this.status = "편집됨";
    this.updateTitle();
    this.save();
    this.sidebar.marksChanged();
  }

  memoEnded(id) {
    if (this.memoSession === id) this.memoSession = null;
    if (this.activeId === id) this.activeId = null;
    const m = this.mark(id);
    // 녹음만 있는 메모(1.14)나 녹음·받아쓰는 중인 메모는 글이 비어도 지우지 않는다(코덱스 검수)
    if (m && m.kind === "note" && !m.memo.trim() && !m.voice && !this.voiceBusy?.has(id)) this.remove(id);
    else this.rail.render();
  }

  // ---------- AI 설명 ----------

  /** 고른 말 둘레의 본문(앞뒤 radius자). AI에게 문맥으로 준다. */
  contextAround(m, radius = 900) {
    const page = PAGED.has(m.kind) ? m.page : m.parts[0]?.page;
    const flat = cleanText(this.pageTextNow(page));
    if (!flat || !m.text) return flat.slice(0, radius * 2);
    const hit = findTerm(flat, m.text) ?? findTerm(flat, m.text.split(" ")[0]);
    if (!hit) return flat.slice(0, radius * 2);
    return flat.slice(Math.max(0, hit.at - radius), hit.at + hit.length + radius);
  }

  /**
   * 고른 말을 AI에게 처음 묻는다(이미 대화가 있으면 새로 시작).
   * 뜻은 위키백과 첫머리를 근거로 함께 보낸다. 작은 모델이 문맥 속 일화를 뜻으로 착각하거나 뜻을 지어내는 일을 막는다.
   */
  /**
   * 고른 말을 AI에게 처음 묻는다(이미 대화가 있으면 새로 시작).
   * 1.21.27(사용자 “밑줄 쳐서 나오는 도구 창에서 AI에게 물어보기를 고르면 메모에 남겨지는데”): 답은 넓은 AI 창에 나오고,
   * 메모는 접어 두며 대화는 메모에도 남긴다.
   * 뜻은 위키백과 첫머리를 근거로 함께 보낸다. 작은 모델이 문맥 속 일화를 뜻으로 착각하거나 뜻을 지어내는 일을 막는다.
   */
  async aiExplain(id) {
    const m = this.mark(id);
    if (!m?.text) return;
    const page = PAGED.has(m.kind) ? m.page : m.parts[0]?.page ?? m.page;
    const term = termText(m.text);
    // 한 문장 넘게 고른 대목은 낱말 풀이가 아니라 대목 풀이(요지·이 글에서·막히는 곳)로 묻는다
    const kind = isLookupTerm(term) ? "explain" : "passage";
    this.aiJobs.get(id)?.job?.cancel();
    this.aiJobs.delete(id);
    const job = await this.aiPanel.beginMark(id, markQuestion(kind, term), `${(page ?? 0) + 1}쪽에서 고른 글과 앞뒤 문맥`);
    await this.contextPage(page);
    if (kind === "passage") {
      this.aiPanel.runMark(job, { kind: "passage", term, context: this.contextAround(m, 900), title: this.doc.name, messages: [] });
      return;
    }
    const thread = { kind: "explain", term, context: this.contextAround(m), title: this.doc.name, messages: [] };
    let found = m.lookup;
    if (!found?.summary) {
      job.stage = "위키백과에서 뜻을 먼저 찾는 중";
      const timeout = new Promise((r) => setTimeout(() => r(null), 8000));
      found = await Promise.race([resolve(term, this.sentenceAround(m)).catch(() => null), timeout]);
      if (found?.summary && !found.approximate) this.storeLookup(id, found);
    }
    const ref = referenceText(found);
    if (ref) thread.reference = ref;
    this.aiPanel.runMark(job, thread);
  }

  aiFollowUp(id, question) {
    const m = this.mark(id);
    const q = (question || "").trim();
    if (!m?.ai || !q || this.aiJobs.get(id)?.job) return;
    const thread = { ...m.ai, messages: [...m.ai.messages, { role: "user", text: q }] };
    this.runAI(id, thread, q);
  }

  /** 메모의 AI 대화를 AI 창으로 옮겨 이어 한다(1.21.26). 메모는 접고, 창에서 이어 물은 답은 메모에도 남긴다 */
  async aiToPanel(id) {
    const m = this.mark(id);
    if (!m?.ai) return;
    this.aiJobs.get(id)?.job?.cancel();
    this.aiJobs.delete(id);
    const question = markQuestion(m.ai.kind, m.ai.term ?? m.text);
    const page = (PAGED.has(m.kind) ? m.page : m.parts?.[0]?.page) ?? 0;
    this.rail.toggleCard(id, true);
    await this.aiPanel.toggle(true);
    this.aiPanel.openMarkThread({ ...m.ai, question, scope: `${page + 1}쪽에서 고른 글과 앞뒤 문맥 (메모에서 이어 옴)`, markId: id });
  }

  /** AI 창에서 이어 물은 대화를 그 메모에 다시 적는다(첨부 내용·걸린 시간은 빼고) */
  syncMarkAI(id, thread) {
    const m = this.mark(id);
    if (!m) return;
    const { question, markId, scope, attachedFiles, attachedText, attachedImages, ...rest } = thread;
    m.ai = { ...rest, at: new Date().toISOString(), messages: thread.messages.map((x) => ({ role: x.role, text: x.text })) };
    this.status = "편집됨";
    this.updateTitle();
    this.save();
    this.rail.render();
    this.sidebar.marksChanged();
  }

  runAI(id, thread, question) {
    this.aiJobs.get(id)?.job?.cancel();
    // 접어 둔 메모에 새로 물으면 답이 보이게 편다
    this.rail.toggleCard(id, false);
    const entry = { text: "", question, job: null, kind: thread.kind };
    this.aiJobs.set(id, entry);
    this.setMargin(true);
    this.rail.render();
    entry.job = startAI(thread, (piece) => {
      entry.text += piece;
      this.rail.refreshAI(id);
    });
    entry.job.done.then((r) => {
      if (this.aiJobs.get(id) !== entry) return;
      if (!r.ok) {
        Object.assign(entry, { job: null, error: r.error, code: r.code });
        this.rail.render();
        return;
      }
      this.aiJobs.delete(id);
      const m = this.mark(id);
      if (!m) return;
      const { kind, term, context, reference, title } = thread;
      m.ai = {
        kind, term, context, ...(reference ? { reference } : {}), ...(r.value.suggestion ? { suggestion: r.value.suggestion } : {}), title, provider: r.value.provider, model: r.value.model, at: r.value.at,
        messages: [...thread.messages, { role: "assistant", text: r.value.text }],
      };
      this.rail.render();
      this.sidebar.marksChanged();
      this.status = "편집됨";
      this.updateTitle();
      this.save();
    });
  }

  /** 실패한 요청을 다시: 이어 묻던 중이었으면 그 질문으로, 아니면 처음부터 */
  aiRetry(id) {
    const entry = this.aiJobs.get(id);
    const m = this.mark(id);
    this.aiJobs.delete(id);
    if (m?.ai && entry?.question) this.aiFollowUp(id, entry.question);
    else this.aiExplain(id);
  }

  aiStop(id) {
    const entry = this.aiJobs.get(id);
    entry?.job?.cancel();
    this.aiJobs.delete(id);
    this.rail.render();
  }

  aiRemove(id) {
    const m = this.mark(id);
    if (!m) return;
    this.aiStop(id);
    this.change(() => { m.ai = null; });
  }

  // ---------- 위키백과 찾아보기 ----------

  sentenceAround(m) {
    const page = PAGED.has(m.kind) ? m.page : m.parts[0]?.page;
    const text = this.pageTextNow(page);
    if (!text || !m.text) return "";
    const flat = cleanText(text);
    const hit = findTerm(flat, m.text) ?? findTerm(flat, m.text.split(" ")[0]);
    if (!hit) return "";
    const at = hit.at;
    const start = Math.max(flat.lastIndexOf(".", at) + 1, 0);
    let end = flat.indexOf(".", at + hit.length);
    end = end < 0 ? flat.length : end + 1;
    return flat.slice(start, end).trim().slice(0, 320);
  }

  async lookup(id, term) {
    const m = this.mark(id);
    if (!m) return;
    const t = term ?? m.text;
    if (!t) return;
    // 깨진 문서면 쪽 글자 인식을 시작만 한다(찾아보기는 기다리지 않는다)
    await this.contextPage(PAGED.has(m.kind) ? m.page : m.parts[0]?.page ?? m.page, false);
    this.lookups.set(id, { loading: true, term: t });
    this.setMargin(true);
    this.rail.render();
    const result = await resolve(t, this.sentenceAround(m)).catch(() => ({ term: t, candidates: [], approximate: false, canImproveWithTranslation: false, failed: true }));
    this.storeLookup(id, result);
  }

  async chooseCandidate(id, title, term) {
    this.lookups.set(id, { loading: true, term: title });
    this.rail.render();
    this.storeLookup(id, await resolveTitle(title, term));
  }

  storeLookup(id, result) {
    this.lookups.delete(id);
    const m = this.mark(id);
    if (!m) return;
    m.lookup = result;
    this.rail.render();
    this.sidebar.marksChanged();
    this.status = "편집됨";
    this.updateTitle();
    this.save();
  }

  removeLookup(id) {
    const m = this.mark(id);
    if (!m) return;
    this.change(() => { m.lookup = null; });
  }

  openLink(url) {
    window.yeobaek.openWeb(url);
  }

  // ---------- 글 선택 ----------

  /** fast: 드래그 중 selectionchange처럼 글만 필요할 때 — 쪽 그림을 읽어 줄 끝을 맞추는 일은 건너뛴다 */
  selectionInfo({ fast = false } = {}) {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const raw = sel.toString();
    if (!cleanText(raw)) return null;
    const range = sel.getRangeAt(0);
    if (!this.container.contains(range.commonAncestorContainer)) return null;
    return this.withFitMemo(() => {
      const flow = this.readingFlow(sel);
      this.flowNow = flow;
      return this.partsForRangeNow(range, raw, { fast, flow });
    });
  }

  /**
   * 단이 거꾸로 적힌 쪽에서 고른 글을 읽는 순서대로 다시 잡는다(1.39, readorder.js reversedRuns). 고칠 것이 없으면 null.
   * 누른 자리와 뗀 자리(선택의 anchor·focus)로만 판단한다: 범위만 보면 아래에서 위로 끈 것과 구별되지 않는다.
   * 돌려주는 것: { A, B: 읽는 순서로 앞·뒤 자리, ranges: 읽는 순서의 DOM 범위들 }
   */
  readingFlow(sel) {
    if (this.noReadOrder || !sel?.rangeCount || sel.isCollapsed) return null;
    try {
      // 줄 처음을 누르면 브라우저가 글자가 아니라 그 앞 빈 조각(span)을 자리로 주기도 한다. 앞뒤 글자 가운데 그 조각에 가까운 쪽으로 옮긴다
      const onText = (node, off) => {
        if (node?.nodeType === Node.TEXT_NODE) return [node, off];
        const layer = node?.nodeType === Node.ELEMENT_NODE ? node.closest(".textLayer") : null;
        if (!layer) return null;
        const here = node.childNodes[off] ?? node;
        const w = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT, (n) => (n.data.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT));
        w.currentNode = here;
        const next = w.nextNode();
        w.currentNode = here;
        const prev = w.previousNode();
        const e = (here.nodeType === Node.ELEMENT_NODE ? here : node).getBoundingClientRect(), one = document.createRange();
        const away = (n, o, x) => { one.setStart(n, o); one.setEnd(n, o + 1); const r = one.getBoundingClientRect(); return 4 * Math.abs((r.top + r.bottom - e.top - e.bottom) / 2) + Math.abs(r[x] - e.left); };
        if (next && (!prev || away(next, 0, "left") <= away(prev, prev.length - 1, "right"))) return [next, 0];
        return prev ? [prev, prev.length] : null;
      };
      const caret = (rawNode, rawOff) => {
        const [node, off] = onText(rawNode, rawOff) ?? [];
        const pv = node?.length ? node.parentElement?.closest(".textLayer")?.closest(".page[data-page-number]") : null;
        if (!pv) return null;
        const page = Number(pv.dataset.pageNumber) - 1;
        if ((this.pageView(page)?.viewport?.rotation ?? 0) % 360) return null;
        const items = this.pageTextItems(page), i = items.findIndex((it) => it.el?.contains(node));
        if (i < 0) return null;
        const o = Math.min(off, node.length - 1), one = document.createRange();
        one.setStart(node, o); one.setEnd(node, o + 1);
        const r = one.getBoundingClientRect();
        return { page, i, node, off, box: r.width > 0 && r.height > 0 ? this.clientRectToPdf(page, this.fitToGlyphs(node, r)) : items[i].box };
      };
      let A = caret(sel.anchorNode, sel.anchorOffset), B = caret(sel.focusNode, sel.focusOffset);
      if (!A || !B || (A.page === B.page && A.i === B.i)) return null;
      const itemsOf = (p) => this.pageTextItems(p);
      const same = A.page === B.page;
      const fromA = !(same ? isAfter(A, B, itemsOf(A.page)) : A.page > B.page); // 누른 자리가 읽는 순서로 앞인지
      if (!fromA) [A, B] = [B, A];
      let drops = null;
      const dropOf = (page) => () => {
        const pages = [];
        for (let p = A.page; p <= B.page; p++) pages.push(p);
        return (drops ??= this.readOrderDrops(null, pages, { A, B })).get(page);
      };
      const span = (sn, so, en, eo) => { const r = document.createRange(); r.setStart(sn, so); r.setEnd(en, eo); return r; };
      const texts = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = []; for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n); return out; };
      const toRanges = (page, runs) => runs.map(([x, y]) => {
        const its = itemsOf(page), from = texts(its[x].el)[0], to = texts(its[y].el).at(-1);
        const s = same && x === A.i ? [A.node, A.off] : [from, 0], e = same && y === B.i ? [B.node, B.off] : [to, to.length];
        return span(s[0], s[1], e[0], e[1]);
      });
      if (same) {
        const runs = reversedRuns(itemsOf(A.page), A, B, dropOf(A.page));
        return runs ? { A, B, fromA, ranges: toRanges(A.page, runs) } : null;
      }
      const head = reversedRuns(itemsOf(A.page), A, null, dropOf(A.page)), tail = reversedRuns(itemsOf(B.page), null, B, dropOf(B.page));
      if (!head && !tail) return null;
      const layerOf = (p) => this.pageView(p)?.div?.querySelector(".textLayer");
      const first = layerOf(A.page), last = layerOf(B.page);
      const ranges = [span(A.node, A.off, first, first.childNodes.length), ...toRanges(A.page, head ?? [])];
      for (let p = A.page + 1; p < B.page; p++) { const l = layerOf(p); if (l) ranges.push(span(l, 0, l, l.childNodes.length)); }
      return { A, B, fromA, ranges: [...ranges, ...toRanges(B.page, tail ?? []), span(last, 0, B.node, B.off)] };
    } catch (err) {
      console.warn("거꾸로 적힌 단 다시 잡기 실패", err);
      return null;
    }
  }

  /** 거꾸로 적힌 단을 고르는 동안에는 브라우저의 파란 표시(적힌 차례라 엉뚱한 단이 칠해진다) 대신 읽는 순서로 잡은 범위를 보여 준다 */
  showFlow(flow) {
    const marks = globalThis.CSS?.highlights, on = !!(flow && marks && globalThis.Highlight);
    if (on) marks.set("folane-flow", new Highlight(...flow.ranges));
    else marks?.delete("folane-flow");
    this.container.classList.toggle("flow-select", on);
  }

  /** 글자 층 범위 → 칠할 쪽별 사각형과 글(고른 글·AI 근거 구절이 같이 쓴다) */
  partsForRange(range, raw = range.toString(), opts = {}) {
    return this.withFitMemo(() => this.partsForRangeNow(range, raw, opts));
  }

  partsForRangeNow(range, raw, { fast = false, flow = null } = {}) {
    const fit = (n, r) => this.fitToGlyphs(n, r);
    const ranges = flow?.ranges ?? [range];
    const rects = ranges.flatMap((r) => glyphRects(r, fit));
    const wordEnds = (r) => wordEdges(r, this.container, fit);
    const edges = fast || this.noWordSnap ? null // noWordSnap: 시험에서 예전 방식과 견줄 때만
      : flow ? { start: wordEnds(ranges[0])?.start ?? null, end: wordEnds(ranges[ranges.length - 1])?.end ?? null } : wordEnds(range);
    const byPage = new Map();
    for (const r of rects) {
      const page = this.pageAt(r.left + r.width / 2, r.top + r.height / 2);
      if (page < 0) continue;
      if (!byPage.has(page)) byPage.set(page, []);
      byPage.get(page).push(this.clientRectToPdf(page, r));
    }
    // 읽는 순서로 다시 자르기(1.38.17): 시작 글자보다 앞, 끝 글자보다 뒤에 보이는 조각(엉뚱하게 적힌 표·다른 단)과
    // 쪽을 넘길 때의 머리말·쪽 번호를 뺀다. noReadOrder: 시험에서 예전 방식과 견줄 때만
    const order0 = this.noReadOrder ? new Map() : this.readOrderDrops(range, [...byPage.keys()], flow && { A: flow.A, B: flow.B });
    // 고른 범위의 처음·끝 글자는 어느 단계에서도 빼지 않는다(아스트라 검수: 읽는 순서로는 남긴 오른쪽 단 끝 글자를 다른 단 조각 빼기가 지웠다)
    const ends = this.noReadOrder ? null : this.readOrderLast?.ends;
    const isEnd = (page, r) => !!ends && [ends.A, ends.B].some((e) => e && e.page === page &&
      Math.min(r[2], e.box[2]) - Math.max(r[0], e.box[0]) > 0.3 * Math.min(r[2] - r[0], e.box[2] - e.box[0]) &&
      Math.min(r[3], e.box[3]) - Math.max(r[1], e.box[1]) > 0.3 * Math.min(r[3] - r[1], e.box[3] - e.box[1]));
    const order = new Map([...order0].map(([page, test]) => [page, (r) => !isEnd(page, r) && test(r)]));
    // 여러 단 쪽: 단 사이 빈 곳을 넘어 한 줄로 칠하지 않고, 다른 단에서 딸려 온 조각은 뺀다(1.38.2)
    const drop = new Map();
    const parts = [...byPage.entries()].sort((a, b) => a[0] - b[0]).map(([page, all]) => {
      const out = order.get(page);
      const list = out ? all.filter((r) => !out(r)) : all;
      if (!list.length) { if (out) drop.set(page, out); return { page, rects: [] }; }
      const gs = gutters(this.pageTextBoxes(page), Math.min(...list.map((r) => r[1])), Math.max(...list.map((r) => r[3])));
      // 읽는 순서로 자른 쪽에는 예전의 ‘다른 단 조각 빼기’를 쓰지 않는다. 읽는 순서가 일부러 남긴 다른 단 줄(왼쪽 단 끝까지 고르고 오른쪽 단 위로 넘어감)과
      // 표의 드문 칸을 빼 버렸다(아스트라 4차). 읽는 순서를 못 쓴 쪽(돌린 쪽·오른쪽부터 쓰는 글·오류)에만 쓴다
      const stray0 = ends && !this.readOrderLast?.skipped ? null : strayTest(list, gs);
      const stray = stray0 && ((r) => !isEnd(page, r) && stray0(r));
      if (stray || out) drop.set(page, (r) => !!(out?.(r) || stray?.(r)));
      const merged = mergeLines(stray ? list.filter((r) => !stray(r)) : list, gs);
      return { page, rects: fast ? merged : this.trimToInk(page, merged, edges) };
    }).filter((p) => p.rects.length);
    if (!parts.length) return null;
    // 줄바꿈 자리: 낱말 가운데서 바뀐 한글 줄은 붙이고 나머지는 띄운다(1.38.7, citenote.js joinLines)
    const join = (t) => cleanText(globalThis.FolaneCiteNote?.joinLines ? globalThis.FolaneCiteNote.joinLines(t, this.pageTextNow(parts[0].page)) : t);
    const text = join(raw);
    // 쪽을 넘겨 고르면 범위가 그 사이 쪽의 표시 층(글상자 글)도 지나므로 글자 층 글만 다시 모은다
    const kept = flow || drop.size || byPage.size > 1 ? join(ranges.map((r) => this.rangeTextWithout(r, drop)).join("\n")) : text;
    // 쪽을 넘겨 골랐으면 쪽마다의 글도 준다: 글자 정보가 깨진 PDF에서 쪽마다 따로 읽어 잇는다(screenTextNow, 1.40)
    const partTexts = !fast && parts.length > 1 ? parts.map((p) => join(ranges.map((r) => this.rangeTextWithout(r, drop, p.page)).join("\n"))) : null;
    return { text: kept || text, parts, ...(partTexts ? { partTexts } : {}) };
  }

  /**
   * 칠할 줄 사각형을 쪽 그림에 실제로 그려진 글자 끝까지로 줄인다(2026-12-06 지인 신고 “드래그한 거보다 오바해서 됨”, 여러 문서).
   * pdf.js 글자 층은 PDF에 적힌 조각 너비에 맞춰 글자를 가로로 늘려 깐다. 그 너비가 실제 글자보다 넓은 PDF가 많아(줄 끝 빈칸·자간 값),
   * 줄 끝까지 고르면 칠한 자리가 마지막 글자를 지나 여백까지 갔다. 그림의 바탕색과 다른 점이 있는 마지막 세로줄을 찾아 그 바깥만 잘라 낸다.
   * 줄이기만 하고 늘리지 않는다. 그림이 없거나 글자 점을 못 찾으면 그대로 둔다.
   */
  trimToInk(page, rects, edges = null) {
    const pv = this.pageView(page), c = pv?.canvas;
    if (!c?.width || !rects.length) return rects;
    // 쪽 그림을 다 그리기 전(확대 직후·느린 기기)이면 그림을 믿지 않고 그대로 둔다(안드로이드 에뮬레이터: 덜 그린 검은 쪽에서 줄이 통째로 빠짐)
    if (pv.renderingState !== undefined && pv.renderingState !== 3) return rects;
    const cr = c.getBoundingClientRect();
    if (cr.width < 2 || cr.height < 2) return rects;
    let ctx;
    try { ctx = c.getContext("2d"); } catch { return rects; }
    if (!ctx) return rects;
    const sx = c.width / cr.width, sy = c.height / cr.height;
    const BLANK = Symbol("blank");
    const out = rects.map((q) => {
      const r = this.pdfRectToClient(page, q);
      if (!r) return q;
      const h = r.bottom - r.top;
      // 낱말 처음·끝에 맞출 쪽은 그 바깥까지 넓혀 읽는다(글자 층 자리가 실제 글자보다 앞서거나 뒤처져 있을 수 있다)
      const near = (e, x) => e && e.y >= r.top && e.y <= r.bottom && Math.abs(e.x - x) < 1.5 * h;
      const snapL = near(edges?.start, r.left), snapR = near(edges?.end, r.right);
      const ox0 = Math.max(0, Math.floor((r.left - cr.left) * sx)), ox1 = Math.min(c.width, Math.ceil((r.right - cr.left) * sx));
      const spanL = snapL && edges.start.span ? edges.start.span.left : r.left, spanR = snapR && edges.end.span ? edges.end.span.right : r.right;
      const x0 = snapL ? Math.max(0, Math.floor((Math.min(r.left, spanL) - 1.5 * h - cr.left) * sx)) : ox0;
      const x1 = snapR ? Math.min(c.width, Math.ceil((Math.max(r.right, spanR) + 1.5 * h - cr.left) * sx)) : ox1;
      const y0 = Math.max(0, Math.floor((r.top + 0.12 * h - cr.top) * sy)), y1 = Math.min(c.height, Math.ceil((r.bottom - 0.12 * h - cr.top) * sy));
      const w = x1 - x0, hh = y1 - y0;
      if (ox1 - ox0 < 3 || hh < 2) return q;
      let d;
      try { d = ctx.getImageData(x0, y0, w, hh).data; } catch { return q; }
      // 바탕: 가장 흔한 밝기 칸. 글자: 바탕과 밝기 차가 큰 점
      const lum = (i) => 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      const hist = new Array(16).fill(0);
      for (let i = 0; i < d.length; i += 16) hist[Math.min(15, lum(i) >> 4)]++;
      const bg = hist.indexOf(Math.max(...hist)) * 16 + 8;
      const isInk = (x) => { for (let y = 0; y < hh; y++) { const i = (y * w + x) * 4; if (Math.abs(lum(i) - bg) > 60) return true; } return false; };
      const col = new Uint8Array(w);
      for (let x = 0; x < w; x++) col[x] = isInk(x) ? 1 : 0;
      const a = ox0 - x0, b = ox1 - x0;
      let first = -1, last = -1;
      for (let x = a; x < b; x++) if (col[x]) { first = x; break; }
      // 바탕이 어두운데 글자 점이 없으면 덜 그린 그림일 수 있어 줄을 빼지 않는다(흰 종이의 빈칸만 뺀다)
      if (first < 0 && !snapL && !snapR) return bg < 96 ? q : BLANK;
      if (first < 0 && bg < 96) return q;
      if (first >= 0) for (let x = b - 1; x >= first; x--) if (col[x]) { last = x; break; }
      const pad = 0.08 * h;
      let left = r.left, right = r.right;
      if (first >= 0) {
        const inkL = cr.left + (x0 + first) / sx, inkR = cr.left + (x0 + last + 1) / sx;
        if (right - inkR > 0.3 * h) right = inkR + pad;
        if (inkL - left > 0.3 * h) left = inkL - pad;
      }
      // 낱말 처음·끝 맞추기(2026-12-13 사용자 캡처: 'young 앞 "rs: "까지 칠하고, while의 w는 빠짐).
      // 글자 층은 PDF 글꼴 대신 깐 글꼴의 글자 폭으로 조각 안 글자 자리를 나눠서, 줄 가운데에서 시작·끝나면 자리가 반 낱말쯤 밀린다.
      // 고른 글이 낱말 처음(앞이 빈칸)에서 시작하면 쪽 그림에서 가장 가까운 낱말 처음(앞에 빈칸 폭만큼 바탕이 있는 첫 글자 세로줄)에 맞춘다. 끝도 같다
      const gap = Math.max(2, Math.round(0.14 * h * sx)), reach = 1.2 * h * sx;
      const blankRun = (x, dir) => { let n = 0; for (let i = x + dir; i >= 0 && i < w && !col[i]; i += dir) n++; return n; };
      const edgeOf = (dir) => {
        if (dir < 0 ? x0 === 0 : x1 === c.width) return true;
        return false;
      };
      const pick = (target, isEdge) => {
        let best = -1;
        for (let x = 0; x < w; x++) if (isEdge(x) && Math.abs(x - target) <= reach && (best < 0 || Math.abs(x - target) < Math.abs(best - target))) best = x;
        return best;
      };
      // 조각 안 낱말 덩어리(그림): 조각 상자 안에서 빈칸 폭 이상 바탕이 이어지면 낱말이 나뉜다
      const segsIn = (sp) => {
        if (!sp) return null;
        const a0 = Math.max(0, Math.floor((sp.left - cr.left) * sx) - x0), b0 = Math.min(w, Math.ceil((sp.right - cr.left) * sx) - x0);
        const out = []; let x = a0;
        while (x < b0) {
          if (!col[x]) { x++; continue; }
          let e = x, run = 0, k = x;
          while (k < b0) { if (col[k]) { e = k; run = 0; } else if (++run >= gap) break; k++; }
          out.push([x, e]); x = e + 1 + run;
        }
        return out;
      };
      let doneL = false, doneR = false;
      if (snapL && edges.start.index >= 0) {
        const segs = segsIn(edges.start.span);
        if (segs && segs.length === edges.start.count) { left = cr.left + (x0 + segs[edges.start.index][0]) / sx - pad; doneL = true; }
      }
      if (snapR && edges.end.index >= 0) {
        const segs = segsIn(edges.end.span);
        if (segs && segs.length === edges.end.count) { right = cr.left + (x0 + segs[edges.end.index][1] + 1) / sx + pad; doneR = true; }
      }
      if (snapL && !doneL) {
        const sx0 = pick((r.left - cr.left) * sx - x0, (x) => col[x] && (blankRun(x, -1) >= gap || (blankRun(x, -1) === x && edgeOf(-1))));
        if (sx0 >= 0) left = cr.left + (x0 + sx0) / sx - pad;
      }
      if (snapR && !doneR) {
        const sx1 = pick((r.right - cr.left) * sx - x0, (x) => col[x] && (blankRun(x, 1) >= gap || (blankRun(x, 1) === w - 1 - x && edgeOf(1))));
        if (sx1 >= 0) right = cr.left + (x0 + sx1 + 1) / sx + pad;
      }
      if (first < 0 && left === r.left && right === r.right) return BLANK;
      if (right - left < 0.3 * h) return q;
      if (left === r.left && right === r.right) return q;
      return this.clientRectToPdf(page, { left, right, top: r.top, bottom: r.bottom }).map((v) => Math.round(v * 100) / 100);
    });
    // 글자 점이 하나도 없는 조각(줄 사이 빈 곳에 걸린 빈 글자 조각)은 빈 자리만 칠하므로 뺀다.
    // 다른 조각에서 글자를 찾았을 때만 뺀다: 쪽 그림이 아직 그려지지 않았으면 모두 비어 보이기 때문이다.
    const inked = out.some((q) => q !== BLANK);
    return out.map((q, i) => (q === BLANK ? (inked ? null : rects[i]) : q)).filter(Boolean);
  }

  /** 쪽 글자 층 조각들의 자리(PDF 좌표) */
  pageTextBoxes(page) {
    // 1.38.2 단 사이 지키기: 칠할 사각형도 PDF 글자 너비로 맞추므로(fitToGlyphs) 같은 기준의 상자로 견준다
    return this.pageTextItems(page).map((it) => it.box);
  }

  /**
   * PDF에 적힌 글자 조각 자리(PDF 좌표). 글자 층 span과 같은 차례(빈 글 조각은 span이 없으므로 뺀다).
   * 글자 층 span의 너비는 대신 쓰는 글꼴로 잰 것이라, 영문이 섞인 줄은 실제 글자보다 30pt 넘게 넓게 잡혀 옆 단까지 덮기도 했다
   * (한국어 논문 검사: 두 단 사이를 못 찾아 단을 넘겨 끈 줄이 모두 빠짐). 읽는 순서 자르기는 이 자리로 한다
   */
  loadTextGeo(page) {
    if (!this.pdf || page < 0) return null;
    const jobs = (this.textGeoJobs ??= new Map()), ready = (this.textGeoReady ??= new Map());
    if (jobs.has(page)) return jobs.get(page);
    const pdf = this.pdf;
    const job = (async () => {
      const pg = await pdf.getPage(page + 1);
      const tc = await pg.getTextContent({ includeMarkedContent: true, disableNormalization: true });
      return tc.items.filter((it) => it.str !== undefined && it.str !== "").map((it) => {
        const [a, b, c, d, e, f] = it.transform;
        if (Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || a <= 0 || d <= 0 || !(it.width > 0)) return null;
        return { str: it.str, box: [e, f - 0.2 * d, e + it.width, f + 0.8 * d] };
      });
    })().then((geo) => { if (this.pdf === pdf) ready.set(page, geo); return geo; }, () => { if (jobs.get(page) === job) jobs.delete(page); return null; });
    jobs.set(page, job);
    return job;
  }

  /**
   * 고른 범위 하나를 칠할 자리로 바꾸는 동안 글자 층 조각 목록·맞춘 너비를 한 번만 잰다(아스트라 검수: 글자마다 쪽 전체 span을
   * 다시 세어, 5천 글자를 고르면 끄는 동안 멈칫했다)
   */
  withFitMemo(fn) {
    if (this.fitMemo) return fn();
    this.fitMemo = new Map();
    try { return fn(); } finally { this.fitMemo = null; }
  }

  /** 머리말 견주기용 다른 쪽 글 조각: 글자 층이 있으면 그것, 없으면 PDF에서 읽어 둔 글 자리(가로 글만) */
  peerTextItems(page) {
    const dom = this.pageTextItems(page);
    if (dom.length) return dom;
    const geo = this.textGeoReady?.get(page);
    if (geo === undefined) { this.loadTextGeo(page); return []; }
    return (geo ?? []).filter(Boolean).map((g) => ({ box: g.box, dom: g.box, len: g.str.trim().length, text: g.str.trim(), dir: "ltr" })).filter((it) => it.len);
  }

  /** 쪽 글자 층 조각들의 자리(PDF 좌표)와 글자 수. 글자 층이 다시 그려지면(확대 포함) 새로 잰다 */
  pageTextItems(page) {
    const memo = this.fitMemo, key = `items:${page}`;
    if (memo?.has(key)) return memo.get(key);
    const pv = this.pageView(page);
    const layer = pv?.div?.querySelector(".textLayer");
    if (!layer) return [];
    const leaf = itemSpans(layer);
    const rotation = pv.viewport?.rotation ?? 0, scale = pv.viewport?.scale ?? 1;
    const geo = this.textGeoReady?.get(page);
    if (geo === undefined) this.loadTextGeo(page);
    const aligned = !!geo && geo.length === leaf.length;
    const cached = (this.textItemCache ??= new WeakMap()).get(layer);
    // 확대하면 pdf.js가 같은 글자 층의 span을 고쳐 그려, 수만 보면 전 배율의 자리를 그대로 썼다(아스트라 검수). 같은 배율로 다시 깔 때도 있어 span 몇 개의 너비도 견준다
    // 모든 span의 너비로 만든 지문(아스트라 4차: 처음·가운데·끝 셋만 보면 둘째 span만 바뀐 것을 놓침)
    let sig = 0;
    for (let i = 0; i < leaf.length; i++) sig = (Math.imul(sig, 31) + Math.round(leaf[i].getBoundingClientRect().width * 2)) | 0;
    if (cached && cached.count === leaf.length && cached.rotation === rotation && cached.scale === scale && cached.aligned === aligned && cached.sig === sig) { memo?.set(key, cached.items); return cached.items; }
    const items = [];
    leaf.forEach((s, k) => {
      const t = s.textContent.trim();
      if (!t) return;
      const b = s.getBoundingClientRect();
      if (!(b.width > 0 && b.height > 0)) return;
      const dom = this.clientRectToPdf(page, b);
      const g = aligned && geo[k] && geo[k].str === s.textContent ? geo[k].box : null;
      items.push({ box: g ? [g[0], dom[1], g[2], dom[3]] : dom, dom, len: t.length, text: t, dir: s.dir || "ltr", el: s });
    });
    if (items.length) this.textItemCache.set(layer, { count: leaf.length, rotation, scale, aligned, sig, items });
    memo?.set(key, items);
    return items;
  }

  /** 쪽 글자 층의 span → PDF에 적힌 그 조각의 글자 상자. 글자 층이 다시 그려지면 새로 맞춘다 */
  spanGlyphBoxes(page) {
    const memo = this.fitMemo, key = `glyph:${page}`;
    if (memo?.has(key)) return memo.get(key);
    const layer = this.pageView(page)?.div?.querySelector(".textLayer");
    if (!layer) return null;
    const geo = this.textGeoReady?.get(page);
    if (!geo) { if (geo === undefined) this.loadTextGeo(page); return null; }
    const leaf = itemSpans(layer);
    const cached = (this.spanGlyphCache ??= new WeakMap()).get(layer);
    let map = cached && cached.count === leaf.length && cached.geo === geo ? cached.map : null;
    if (!map) {
      map = new Map();
      if (geo.length === leaf.length) leaf.forEach((s, k) => { if (geo[k] && geo[k].str === s.textContent) map.set(s, geo[k].box); });
      this.spanGlyphCache.set(layer, { count: leaf.length, geo, map });
    }
    memo?.set(key, map);
    return map;
  }

  /**
   * 칠할 화면 사각형을 PDF에 적힌 글자 너비에 맞춘다. 한글·영문이 섞인 줄에서 글자 층 span이 실제 글자보다 넓게 잡혀
   * 왼쪽 단 줄을 칠하면 오른쪽 단 첫 글자 몇 개까지 칠해졌다(쪽 그림으로 끝을 맞추는 일도 거기 있는 오른쪽 단 글자에 걸려 못 줄였다).
   * 넓거나 좁게 잡힌 span만 그 안에서 같은 비율로 맞춘다
   */
  fitToGlyphs(node, r) {
    // 찾기 강조(pdf.js가 글 조각 span 안에 끼우는 span) 안의 글자도 그 글 조각으로 맞춘다(아스트라 검수)
    let s = node.parentElement;
    while (s?.parentElement && s.parentElement.tagName === "SPAN" && !s.parentElement.classList.contains("markedContent")) s = s.parentElement;
    const pageEl = s?.closest(".page[data-page-number]");
    if (!pageEl) return r;
    const page = Number(pageEl.dataset.pageNumber) - 1;
    if ((this.pageView(page)?.viewport?.rotation ?? 0) % 360) return r;
    const memo = this.fitMemo;
    let fit = memo?.get(s);
    if (fit === undefined) {
      fit = null;
      const g = this.spanGlyphBoxes(page)?.get(s);
      const sb = g && s.getBoundingClientRect();
      if (sb && sb.width > 0) {
        const dom = this.clientRectToPdf(page, sb);
        const c = this.pdfRectToClient(page, [g[0], dom[1], g[2], dom[3]]);
        const k = c && c.right > c.left ? (c.right - c.left) / sb.width : 1;
        // 비율이 작아도 긴 줄은 몇 점씩 넘친다(안드로이드: 0.979인데 5점 넘침). 1.5px 넘게 넓으면 줄이고, 좁으면 늘린다(아스트라 검수: 좁게 잡힌 span은 끝 글자를 덜 칠함)
        if (Math.abs(sb.width * (1 - k)) > 1.5 && k < 1.6) fit = { k, from: sb.left, to: c.left };
      }
      memo?.set(s, fit);
    }
    if (!fit) return r;
    const L = fit.to + (r.left - fit.from) * fit.k, R = fit.to + (r.right - fit.from) * fit.k;
    return { left: L, right: R, top: r.top, bottom: r.bottom, width: R - L, height: r.height, x: L, y: r.top };
  }


  /**
   * 고른 범위의 시작·끝 글자(빈칸 아닌 첫 글자와 마지막 글자)의 쪽과 자리(PDF 좌표). 읽는 순서로 앞뒤가 바뀌어 있으면 바꿔 준다
   * (PDF에 적힌 순서가 화면과 달라, 아래에서 위로 고른 것처럼 범위가 뒤집혀 잡히는 문서).
   */
  rangeAnchors(range) {
    const root = range.commonAncestorContainer.nodeType === Node.TEXT_NODE ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let first = null, last = null;
    for (let n = w.currentNode.nodeType === Node.TEXT_NODE ? w.currentNode : w.nextNode(); n; n = w.nextNode()) {
      if (!range.intersectsNode(n) || !n.parentElement?.closest(".textLayer") || n.parentElement.closest(".endOfContent")) continue;
      let a = n === range.startContainer ? range.startOffset : 0;
      let b = n === range.endContainer ? range.endOffset : n.length;
      while (a < b && /\s/.test(n.data[a])) a++;
      while (b > a && /\s/.test(n.data[b - 1])) b--;
      if (b <= a) continue;
      if (!first) first = [n, a];
      last = [n, b - 1];
    }
    if (!first) return null;
    const piece = document.createRange();
    const at = ([n, o]) => {
      piece.setStart(n, o); piece.setEnd(n, o + 1);
      const r = [...piece.getClientRects()].find((q) => q.width > 0 && q.height > 0) ?? piece.getBoundingClientRect();
      if (!r || r.width <= 0) return null;
      // 쪽은 글자가 든 쪽 요소로 정한다: 줄 끝 글자 상자가 쪽 밖으로 조금 삐져나온 PDF가 있어 자리로 찾으면 놓친다
      const pv = n.parentElement?.closest(".page[data-page-number]");
      const page = pv ? Number(pv.dataset.pageNumber) - 1 : this.pageAt(r.left + r.width / 2, r.top + r.height / 2);
      // 칠할 사각형과 같은 기준: 그 글자가 든 조각(span)의 PDF 글자 너비로 맞춘다
      return page < 0 || !Number.isFinite(page) ? null : { page, box: this.clientRectToPdf(page, this.fitToGlyphs(n, r)) };
    };
    let A = at(first), B = at(last);
    if (!A || !B) return null;
    if (A.page === B.page && isAfter(A, B, this.pageTextItems(A.page))) [A, B] = [B, A];
    return { A, B };
  }

  /** 읽는 순서로 고른 범위 밖인 조각을 쪽마다 묻는 함수(readorder.js orderDrops). given: 이미 아는 시작·끝 글자(거꾸로 적힌 단) */
  readOrderDrops(range, pages, given = null) {
    try {
      const ends = given ?? this.rangeAnchors(range);
      this.readOrderLast = { ends };
      if (!ends) return new Map();
      const list = [...new Set([...pages, ends.A.page, ends.B.page])].sort((a, b) => a - b);
      const odd = list.some((page) => {
        if ((this.pageView(page)?.viewport?.rotation ?? 0) % 360) return true;
        const its = this.pageTextItems(page);
        return its.length && its.filter((it) => it.dir !== "ltr").length > 0.3 * its.length;
      });
      if (odd) { this.readOrderLast = { ends, skipped: "rotated-or-rtl" }; return new Map(); }
      const near = { count: this.pdf.numPages, itemsOf: (q) => this.peerTextItems(q) };
      const drops = orderDrops(list, ends.A, ends.B, (page) => this.pageTextItems(page), (page) => this.pageView(page)?.pdfPage?.view ?? null, near);
      // 견주는 사각형은 부르는 쪽에서 이미 글자 너비로 맞춰 온다(fitToGlyphs). 여기서 다시 옮기면 겹친 조각 기준으로 잘못 옮겨졌다(여백 세로 글)
      return drops;
    } catch (err) {
      this.readOrderLast = { err: String(err) };
      console.warn("읽는 순서 자르기 실패", err);
      return new Map();
    }
  }

  /** 고른 범위의 글 가운데 drop(쪽마다 버릴 상자인지 묻는 함수)에 걸린 조각을 뺀 글 */
  rangeTextWithout(range, drop, only = null) {
    const w = document.createTreeWalker(range.commonAncestorContainer.nodeType === Node.TEXT_NODE ? range.commonAncestorContainer.parentNode : range.commonAncestorContainer, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let out = "";
    const piece = document.createRange();
    for (let n = w.currentNode; n; n = w.nextNode()) {
      if (!range.intersectsNode(n)) continue;
      if (n.nodeType === Node.ELEMENT_NODE) { if (n.tagName === "BR" && n.closest(".textLayer")) out += "\n"; continue; }
      if (!n.parentElement?.closest(".textLayer") || n.parentElement.closest(".endOfContent")) continue;
      const a = n === range.startContainer ? range.startOffset : 0;
      const b = n === range.endContainer ? range.endOffset : n.length;
      if (b <= a) continue;
      piece.setStart(n, a); piece.setEnd(n, b);
      const r0 = piece.getBoundingClientRect();
      const page = this.pageAt(r0.left + r0.width / 2, r0.top + r0.height / 2);
      if (only !== null && page !== only) continue;
      const test = drop.get(page);
      if (test && r0.width > 0 && test(this.clientRectToPdf(page, this.fitToGlyphs(n, r0)))) continue;
      out += n.data.slice(a, b);
    }
    return out;
  }

  /**
   * 끌어 고른 글의 처음·끝 글자 챙기기(2026-11-03 사용자 신고 “드래그할 때 앞글자가 인식이 제대로 안 됨”, 모든 기기).
   * 브라우저는 누른 자리에서 가까운 글자 사이부터 고른다. 그래서 첫 글자의 오른쪽 절반을 누르고 끌면 그 글자가 빠졌다.
   * 누른 곳·뗀 곳 바로 아래 글자가 고른 범위 바로 바깥에 붙어 있으면 범위에 넣는다(맥판 ReaderPDFView.snapEnds와 같은 규칙)
   */
  snapSelection(points) {
    const sel = window.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return;
    const range = sel.getRangeAt(0).cloneRange();
    if (!this.container.contains(range.commonAncestorContainer)) return;
    const flow = this.withFitMemo(() => this.readingFlow(sel));
    if (flow && flow.A.page === flow.B.page) return this.snapFlow(sel, flow, points);
    // 입력 층이 글자 위를 덮고 있어 ‘이 자리의 글자’를 묻지 못한다. 범위 바로 앞·뒤 글자의 자리를 직접 견준다
    const walker = (from, back) => {
      const w = document.createTreeWalker(this.container, NodeFilter.SHOW_TEXT);
      w.currentNode = from;
      return back ? w.previousNode() : w.nextNode();
    };
    const before = () => {
      let n = range.startContainer, o = range.startOffset;
      if (n.nodeType !== Node.TEXT_NODE || o === 0) { n = n.nodeType === Node.TEXT_NODE ? walker(n, true) : walker(n.childNodes[o] ?? n, true); o = n ? n.length : 0; }
      return n && o > 0 ? { node: n, o: o - 1 } : null;
    };
    const hit = (c) => {
      if (!c || /\s/.test(c.node.data[c.o])) return false;
      const r = document.createRange();
      r.setStart(c.node, c.o);
      r.setEnd(c.node, c.o + 1);
      const b = r.getBoundingClientRect();
      return points.some(([x, y]) => x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1);
    };
    let changed = false;
    const head = before();
    if (hit(head)) { range.setStart(head.node, head.o); changed = true; }
    // 낱말 가운데에서 시작하거나 끝나면 그 낱말을 끝까지 고른다(1.21.22, 사용자 “앞뒤 맥락을 읽어 집어 줘야 하는데 한 칸씩만 붙는다”).
    // pdf.js는 한 낱말을 조각 여럿으로 나눠 그리기도 해서, 같은 줄의 이웃 조각까지 이어 본다(띄어쓰기·문장 부호에서 멈춘다)
    const WORD = /[\p{L}\p{N}]/u;
    const inner = (c) => c === "'" || c === "’" || c === "-" || c === "·";
    // a가 b 바로 앞(같은 줄, 사이가 거의 붙은) 조각인지: 띄어 쓴 다른 낱말 조각은 잇지 않는다
    const sameLine = (a, b) => {
      const ra = a.parentElement?.getBoundingClientRect(), rb = b.parentElement?.getBoundingClientRect();
      if (!ra || !rb) return false;
      const h = Math.min(ra.height, rb.height);
      const [l, r] = ra.left <= rb.left ? [ra, rb] : [rb, ra];
      return Math.abs(ra.top - rb.top) < Math.max(4, 0.5 * h) && r.left - l.right < 0.25 * h;
    };
    const charAt = (n, o) => (n && o >= 0 && o < n.length ? n.data[o] : "");
    // 앞으로: 시작 글자와 그 앞 글자가 모두 낱말 글자면 낱말 처음까지
    let n = range.startContainer, o = range.startOffset;
    if (n.nodeType === Node.TEXT_NODE && WORD.test(charAt(n, o))) {
      for (let steps = 0; steps < 40; steps++) {
        if (o > 0) {
          const c = charAt(n, o - 1);
          if (WORD.test(c) || (inner(c) && WORD.test(charAt(n, o - 2)))) { o--; continue; }
          break;
        }
        const prev = walker(n, true);
        if (!prev || !prev.length || !sameLine(prev, n) || !WORD.test(prev.data[prev.length - 1])) break;
        n = prev; o = prev.length;
      }
      if (n !== range.startContainer || o !== range.startOffset) { range.setStart(n, o); changed = true; }
    }
    // 끝은 손을 뗀 자리 그대로 둔다(2026-11-08 사용자 “앞글자 보정은 좋은데 뒷글자 보정은 싫음”)
    if (changed) { sel.removeAllRanges(); sel.addRange(range); }
  }

  /** snapSelection의 거꾸로 적힌 단판: 읽는 순서로 앞자리는 누른 글자와 낱말 처음까지 앞으로, 뒷자리는 뗀 글자까지만 뒤로 옮긴다 */
  snapFlow(sel, flow, points) {
    const hit = (n, o) => {
      if (!n.data[o] || /\s/.test(n.data[o])) return false;
      const r = document.createRange();
      r.setStart(n, o); r.setEnd(n, o + 1);
      const b = r.getBoundingClientRect();
      return points.some(([x, y]) => x >= b.left - 1 && x <= b.right + 1 && y >= b.top - 1 && y <= b.bottom + 1);
    };
    const WORD = /[\p{L}\p{N}]/u;
    let a = flow.A.off, b = flow.B.off;
    const an = flow.A.node, bn = flow.B.node;
    if (a > 0 && hit(an, a - 1)) a--;
    while (a > 0 && WORD.test(an.data[a] ?? "") && WORD.test(an.data[a - 1])) a--;
    if (b < bn.length && hit(bn, b)) b++;
    if (a === flow.A.off && b === flow.B.off) return;
    // 누른 자리와 뗀 자리의 앞뒤는 그대로 둔다(어느 쪽이 먼저였는지로 거꾸로 적힌 단을 알아본다)
    if (flow.fromA) sel.setBaseAndExtent(an, a, bn, b);
    else sel.setBaseAndExtent(bn, b, an, a);
  }

  onMouseUp(event) {
    if (this.tool === "pen" || this.tool === "note") return;
    setTimeout(() => {
      // 1.26.12(사용자 “드래그한 만큼만 안 되고 그 뒤까지”, “여백을 눌러도 안 풀림”):
      // 끝 자리를 짚은 높이의 줄에서 다시 정하고(lib/caret.js), 끌지 않고 쪽 빈 곳을 누르면 고른 글을 푼다
      if (TEXT_TOOLS_UP.has(this.tool) && this.downPoint && event.button === 0) {
        const moved = Math.hypot(event.clientX - this.downPoint[0], event.clientY - this.downPoint[1]) > 3;
        const sel = window.getSelection();
        if (moved) {
          // 단 사이 빈 곳에서 떼거나 누르면 끈 쪽의 단에서 고른다(1.38.2): 끝은 누른 곳 쪽, 처음은 뗀 곳 쪽
          const inside = sel?.rangeCount && this.container.contains(sel.anchorNode);
          const pageOf = (n) => (n?.nodeType === Node.ELEMENT_NODE ? n : n?.parentElement)?.closest(".page") ?? null;
          // 주소·인용 링크 위에서 누르면 브라우저가 글을 고르지 않는다. 그때도 누른 쪽은 누른 자리로 안다
          const from = inside ? pageOf(sel.anchorNode) : pageOf(document.elementFromPoint(...this.downPoint));
          const end = caretNear(event.clientX, event.clientY, this.container, this.capture ?? null, false, this.downPoint, from);
          const start = inside ? null : caretNear(this.downPoint[0], this.downPoint[1], this.container, null, true, [event.clientX, event.clientY], pageOf(end?.startContainer));
          if (end && (inside || start)) {
            try {
              if (inside) sel.setBaseAndExtent(sel.anchorNode, sel.anchorOffset, end.startContainer, end.startOffset);
              else sel.setBaseAndExtent(start.startContainer, start.startOffset, end.startContainer, end.startOffset);
            } catch { /* 문서가 바뀌는 중 */ }
          }
        } else if (event.detail < 2 && !event.shiftKey && event.target?.closest?.(".page") && sel && !sel.isCollapsed && !this.hitTest(event.clientX, event.clientY)) {
          sel.removeAllRanges();
        }
      }
      const dragged = !!this.downPoint && Math.hypot(event.clientX - this.downPoint[0], event.clientY - this.downPoint[1]) > 3;
      if (dragged) this.snapSelection([this.downPoint, [event.clientX, event.clientY]]);
      const info = this.selectionInfo();
      if (info) {
        // 글자 층이 깨진 PDF면 표시의 글을 화면 글자로 고친다(1.19.2)
        if (this.tool === "highlight") { const m = this.applyMarkup("highlight", info); this.clearSelection(); this.fixMarkText(m.id, info); }
        else if (this.tool === "underline") { const m = this.applyMarkup("underline", info); this.clearSelection(); this.fixMarkText(m.id, info); }
        else if (this.tool === "strike") { const m = this.applyMarkup("strike", info); this.clearSelection(); this.fixMarkText(m.id, info); }
        else {
          this.showBar({ type: "text", ...info });
          // 깨졌는지 아직 모르는 문서면 미리 견줘 둔다
          if (this.brokenLayer === null) this.screenText(info);
        }
        return;
      }
      // 글을 고르려고 끌었는데 그 쪽에 고를 글자가 없으면(본문이 그림·선인 PDF) 글자 인식을 권한다
      const moved = this.downPoint && Math.hypot(event.clientX - this.downPoint[0], event.clientY - this.downPoint[1]) > 3;
      // 1.33: 본문 인용을 한 번 누르면 그 인용을 골라 막대(참고문헌으로 가기)를 띄운다
      if (!moved && this.tool === "select" && event.button === 0 && event.detail === 1 && !this.hitTest(event.clientX, event.clientY)) {
        const range = this.citationAt(event.clientX, event.clientY);
        if (range) {
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(range);
          const picked = this.selectionInfo();
          if (picked) { this.showBar({ type: "text", ...picked }); return; }
        }
      }
      if (moved) this.suggestOCR(this.pageAt(event.clientX, event.clientY, true));
      const hit = this.hitTest(event.clientX, event.clientY);
      // 1.39: 본문의 ‘그림 3’·‘Table 2’를 누르면 그 자리에서 보여 준다
      if (!moved && !hit && this.tool === "select" && event.button === 0 && event.detail <= 1 && !event.target?.closest?.("a")) {
        const fig = figureMentionAt(event.clientX, event.clientY, this.capture);
        if (fig) { this.selectedId = null; previewFigure(this, fig); return; }
      }
      if (hit) this.selectMark(hit.id);
      else if (this.selectedId) { this.selectedId = null; this.drawAll(); }
    }, 0);
  }

  async suggestOCR(index) {
    if (index < 0 || this.ocrState === "running" || this.ocrState === "finished") return;
    if (letterCount(await this.pageText(index)) >= 200) return;
    await this.detectScanned();
    if (!this.scanned.length) return;
    // 1.38.18(사용자 “드래그한 곳이 정보가 안 잡히면 그 부분을 다시 읽어”): 전에는 알림 띠만 띄웠다.
    // 이제 끈 쪽만 바로 글자 인식한다(쪽마다 한 번). 끝나면 그 쪽에서 글을 고를 수 있다
    if (this.scanned.includes(index) && !this.ocrDragAsked?.has(index) && !this.docMismatch && !this.pageEditing) {
      (this.ocrDragAsked ??= new Set()).add(index);
      this.toast("글자 정보가 없는 쪽입니다. 이 쪽의 글자를 인식합니다. 끝나면 다시 끌어 고르십시오.", 4200);
      this.startOCR([index]);
      return;
    }
    this.ocrState = "needed";
    this.renderBanner();
  }

  clearSelection() {
    window.getSelection()?.removeAllRanges();
  }

  hitTest(x, y) {
    const page = this.pageAt(x, y);
    if (page < 0) return null;
    const [px, py] = this.clientToPdf(page, x, y);
    const marks = this.marksOnPage(page).filter((x) => this.isShown(x)).reverse();
    for (const m of marks) {
      if (m.kind === "textbox" && m.rect) {
        const pad = 3 / (this.viewer.currentScale || 1);
        const [x1, y1, x2, y2] = m.rect;
        if (px >= Math.min(x1, x2) - pad && px <= Math.max(x1, x2) + pad && py >= Math.min(y1, y2) - pad && py <= Math.max(y1, y2) + pad) return m;
        continue;
      }
      if (PICTURE.has(m.kind) && m.rect) {
        // 손가락은 고른 그림의 모서리를 조금 밖에서 잡기 쉬워서 터치 기기는 넓게 본다(2026-11-03)
        const pad = (this.touchMode && m.id === this.selectedId ? 26 : 6) / (this.viewer.currentScale || 1);
        const [x1, y1, x2, y2] = m.rect;
        if (px >= Math.min(x1, x2) - pad && px <= Math.max(x1, x2) + pad && py >= Math.min(y1, y2) - pad && py <= Math.max(y1, y2) + pad) return m;
        continue;
      }
      if (m.kind === "note" && m.point && Math.hypot(m.point[0] - px, m.point[1] - py) < 14) return m;
      if (m.kind === "ink") {
        const tol = (m.width || 2) + 4;
        for (const pts of m.paths) {
          for (let i = 1; i < pts.length; i++) if (distToSegment([px, py], pts[i - 1], pts[i]) < tol) return m;
          if (pts.length === 1 && Math.hypot(pts[0][0] - px, pts[0][1] - py) < tol) return m;
        }
      }
      if (m.parts) {
        for (const part of m.parts.filter((p) => p.page === page)) {
          for (const r of part.rects) if (px >= r[0] - 1 && px <= r[2] + 1 && py >= r[1] - 2 && py <= r[3] + 2) return m;
        }
      }
    }
    // 앞뒤 쪽에서 넘쳐 들어온 펜 선(1.38.9 전에 그린 것)도 이 자리에서 고르고 지운다
    for (const pg of this.inkPagesNear(page)) {
      if (pg === page) continue;
      const [qx, qy] = this.clientToPdf(pg, x, y);
      for (const m of this.marksOnPage(pg).filter((mm) => mm.kind === "ink" && this.isShown(mm)).reverse()) {
        const tol = (m.width || 2) + 4;
        for (const pts of m.paths) {
          for (let i = 1; i < pts.length; i++) if (distToSegment([qx, qy], pts[i - 1], pts[i]) < tol) return m;
        }
      }
    }
    return null;
  }

  /** 칠한 표시의 종류 바꾸기(같은 id·색·메모·찾아본 내용 그대로, 되돌리기 한 번) */
  setKind(id, kind) {
    const m = this.mark(id);
    if (!m || m.kind === kind || !["highlight", "underline", "strike"].includes(m.kind)) return;
    this.change(() => { m.kind = kind; });
    this.selectMark(id);
  }

  selectMark(id) {
    this.selectedId = id;
    this.drawAll();
    this.showBar({ type: "mark", id });
  }

  // ---------- 떠 있는 막대 ----------

  showBar(target) {
    // 막대를 띄운 때의 쪽 차례를 적어 둔다(아스트라 28차)
    if (target && typeof target === "object") target.gen = this.orderGen ?? 0;
    this.bar = target;
    this.positionBar(true);
    this.emitGuide("bar:shown");
  }

  hideBar() {
    this.bar = null;
    this.barEl?.remove();
    this.barEl = null;
  }

  barRect() {
    if (!this.bar) return null;
    if (this.bar.type === "mark") {
      const m = this.mark(this.bar.id);
      return m ? this.markClientRect(m) : null;
    }
    let out = null;
    for (const part of this.bar.parts) {
      for (const r of part.rects) {
        const c = this.pdfRectToClient(part.page, r);
        if (!c) continue;
        out = out ? { left: Math.min(out.left, c.left), top: Math.min(out.top, c.top), right: Math.max(out.right, c.right), bottom: Math.max(out.bottom, c.bottom) } : c;
      }
    }
    return out;
  }

  positionBar(rebuild = false) {
    if (!this.bar) return;
    const rect = this.barRect();
    const stage = this.stage.getBoundingClientRect();
    if (!rect || rect.bottom < stage.top || rect.top > stage.bottom) {
      if (this.barEl) this.barEl.style.display = "none";
      return;
    }
    if (rebuild || !this.barEl) {
      this.barEl?.remove();
      this.barEl = this.buildBar();
      // 떠 있는 도구 막대(z 35)보다 위에 놓는다. 표시 층(z 10) 안에 두면 휴대폰에서 가운데 줄이 도구 막대 뒤에 가려졌다(1.35.5)
      this.stage.append(this.barEl);
    }
    this.barEl.style.display = "";
    const midX = (rect.left + rect.right) / 2 - stage.left;
    // 막대가 화면보다 넓으면(휴대폰) 화면 폭에 맞춰 옆으로 밀어 보게 하고, 양 끝이 잘리지 않게 놓는다(1.14.2)
    if (rebuild || !this.barEl.dataset.fit) this.barEl.style.maxWidth = `${Math.max(120, stage.width - 16)}px`;
    // 줄이 바뀌었으면 줄마다 단추 수가 고르게 되도록 폭을 좁힌다(1.34, 이름표를 달면 막대가 길다)
    if (rebuild || !this.barEl.dataset.fit) {
      this.barEl.dataset.fit = "1";
      const edges = () => {
        // 줄 맨 앞·맨 끝에 걸린 구분선은 숨긴다
        const seps = [...this.barEl.querySelectorAll(".sep")];
        for (const s of seps) s.classList.remove("row-edge");
        for (const s of seps) {
          const items = [...this.barEl.querySelectorAll("button, .sep")].filter((n) => n.offsetParent && !n.classList.contains("row-edge"));
          const k = items.indexOf(s), prev = items[k - 1], next = items[k + 1];
          if (!prev || !next || Math.abs(prev.offsetTop - s.offsetTop) > 8 || Math.abs(next.offsetTop - s.offsetTop) > 8) s.classList.add("row-edge");
        }
      };
      const h0 = this.barEl.offsetHeight;
      let w = this.barEl.offsetWidth;
      if (h0 > 70) {
        while (w > 160) {
          this.barEl.style.maxWidth = `${w - 20}px`;
          if (this.barEl.offsetHeight > h0) { this.barEl.style.maxWidth = `${w}px`; break; }
          w -= 20;
        }
      }
      edges();
    }
    const half = Math.min(this.barEl.offsetWidth || 400, stage.width - 16) / 2;
    const x = Math.min(Math.max(midX, half + 8), Math.max(half + 8, stage.width - half - 8));
    // 고른 글을 가리지 않게: 위에 막대 높이만큼 자리가 있으면 위, 없으면 아래(1.34)
    const h = this.barEl.offsetHeight || 44;
    const above = rect.top - stage.top > h + 16;
    const y = above ? rect.top - stage.top - 8 : Math.min(rect.bottom - stage.top + 8 + h, stage.height - 8);
    this.barEl.style.left = `${x}px`;
    this.barEl.style.top = `${y}px`;
  }

  /** 막대를 만들고, 설정이 켜져 있으면 단추마다 짧은 이름을 단다(1.34, 사용자 “각 기능들의 이름이 나오게… 기본 값으로, 선택으로 안 나오게”) */
  buildBar() {
    const bar = this.buildBarTools();
    if (store("selbarLabels", true)) {
      bar.classList.add("labeled");
      for (const b of bar.querySelectorAll("button.icon-btn")) {
        const name = barLabel(b.getAttribute("aria-label") || b.title || "");
        if (name && !b.querySelector(".lbl")) b.append(el("span.lbl", { text: name }));
      }
    }
    return bar;
  }

  buildBarTools() {
    const isMark = this.bar.type === "mark";
    const m = isMark ? this.mark(this.bar.id) : null;
    if (m?.kind === "textbox") {
      // 글상자: 고치기·지우기만(맥판 SelectionBar와 같다)
      const id = m.id;
      return el("div.selbar.flyout", { onmousedown: (e) => e.preventDefault() },
        iconButton("edit", "글상자 고치기 (두 번 누르기)", () => beginEditTextBox(this, id)),
        iconButton("trash", "지우기 (Delete)", () => this.remove(id)));
    }
    if (m && PICTURE.has(m.kind)) {
      // 막대를 그린 때의 그림을 지운다(누르는 사이 막대 대상이 비어도 지워지게)
      const id = m.id;
      return el("div.selbar.flyout", { onmousedown: (e) => e.preventDefault() },
        iconButton("memo", "메모 남기기", () => this.barMemo()),
        iconButton("trash", "지우기 (Delete)", () => this.remove(id)));
    }
    const current = m ? nearest(m.color).key : null;
    const bar = el("div.selbar.flyout", { onmousedown: (e) => e.preventDefault() });
    const hasText = !isMark || !!m?.text;
    // 도구마다 만드는 법. 표시를 눌렀을 때 맞지 않는 도구는 null(빠진다)
    const make = {
      colors: () => {
        const box = el("span.swatches");
        for (const c of COLORS) {
          const title = isMark ? `${c.name} 색으로 바꾸기` : `${c.name} 하이라이트`;
          box.append(customColorMenu(el("button.swatch-btn", { type: "button", title, "aria-label": title, onclick: () => this.barColor(c.key) },
            el(`span.swatch${current === c.key ? ".on" : ""}`, { style: { background: css(c.base) } })), c.key, () => this.hideBar()));
        }
        // 색 고르기 창이 떠 있는 동안 휴대폰에서 고른 글이 풀려 막대가 닫혀도, 연 때의 막대로 칠한다(1.38.8)
        let snap = null;
        const addBtn = addColorButton((key) => {
          if (this.bar) return this.barColor(key);
          if (!snap) return;
          if (snap.type === "mark") { this.setColor(snap.id, key); return; }
          // 색을 고르는 사이 쪽 차례가 바뀌었으면 옛 쪽 번호로 칠하지 않는다(아스트라 28차)
          if ((snap.gen ?? 0) !== (this.orderGen ?? 0)) { this.toast("페이지가 바뀌어 칠하지 않았습니다. 다시 고르십시오"); return; }
          this.bar = snap; this.barColor(key);
        });
        addBtn.addEventListener("click", () => { snap = this.bar; }, true);
        box.append(addBtn);
        if (m?.kind === "ink") box.append(el("span.sep"), widthButtons(m.width || PEN.standard, m.color, (w) => this.setWidth(m.id, w)));
        // 칠한 표시는 하이라이트·밑줄·취소선 가운데 다른 것으로 바꾼다(1.32.1, 사용자 “이 창에서 하이라이트로 바꿀지 밑줄로 바꿀지 선택”)
        if (m && ["highlight", "underline", "strike"].includes(m.kind)) {
          box.append(el("span.sep"));
          for (const [k, icon, name, to] of [["highlight", "highlight", "하이라이트", "하이라이트로"], ["underline", "underline", "밑줄", "밑줄로"], ["strike", "strike", "취소선", "취소선으로"]]) {
            const btn = iconButton(icon, m.kind === k ? `${name} (지금)` : `${to} 바꾸기`, () => this.setKind(m.id, k));
            if (m.kind === k) btn.classList.add("on");
            box.append(btn);
          }
        }
        return [box, el("span.sep")];
      },
      // 1.32.2(사용자 “처음에 밑줄 그었을 때 하이라이트 선택하는 건 없네”): 색 동그라미 말고도 하이라이트 단추. 꾸민 툴바에도 나오게 밑줄과 한 칸에
      underline: () => isMark ? null : [iconButton("highlight", "하이라이트 (지금 색)", () => this.barMarkup("highlight")), iconButton("underline", "밑줄", () => this.barMarkup("underline"))],
      strike: () => isMark ? null : iconButton("strike", "취소선", () => this.barMarkup("strike")),
      memo: () => iconButton("memo", "메모 남기기", () => this.barMemo()),
      // 1.33: 고른 글이 본문 인용이면 문서 뒤 참고문헌 항목으로
      refjump: () => {
        const t = isMark ? m?.text : this.bar.text;
        if (!hasText) return null;
        if (footnoteNumber(t) != null) return iconButton("moveTo", "각주로 가기", () => this.barRefJump());
        return citationIn(t) ? iconButton("moveTo", "참고문헌 항목으로 가기", () => this.barRefJump()) : null;
      },
      // 1.39: 고른 말이 답이 되는 빈칸 카드, 또는 묻고 답하기 카드
      card: () => hasText && !studyHidden() ? iconButton("cards", "복습 카드 만들기 (고른 말을 가리고 나중에 다시 묻습니다)", () => this.barCard()) : null,
      lookup: () => hasText ? iconButton("lookup", "위키백과에서 찾아보기", () => this.barLookup()) : null,
      papers: () => hasText ? iconButton("docSearch", "관련 논문 찾기 (참고문헌·각주 표기를 고르면 그 문헌을 찾습니다)", () => this.barPapers()) : null,
      ai: () => hasText ? iconButton("sparkle", "인공지능에 물어보기 (이 문서 문맥으로 설명)", () => this.barAI()) : null,
      translate: () => hasText ? iconButton("translate", "AI로 번역 (문서 표현을 그대로, 맥락을 읽어)", () => this.barTranslate()) : null,
      source: () => hasText && (this.trMap || this.trOld) ? iconButton("book", "원문 보기 (번역하기 전 문장)", () => this.barSource()) : null,
      speak: () => hasText ? iconButton("speaker", "소리로 읽기", () => this.barSpeak()) : null,
      voice: () => iconButton("mic", "음성 메모 녹음 (여기에 목소리 남기기)", () => this.barVoice()),
      edit: () => isMark ? null : iconButton("textEdit", "본문 글자 고치기", () => this.barEditText()),
      // 칠한 표시의 막대에도 복사(1.32: 끌면 바로 칠해지므로)
      copy: () => isMark ? (hasText ? iconButton("copy", "복사", () => { const t = this.mark(this.bar.id)?.text ?? ""; this.hideBar(); navigator.clipboard.writeText(t); }) : null) : iconButton("copy", "복사", () => {
        // 글자 층이 깨진 PDF면 화면에 보이는 글을 복사한다(1.19.2)
        const sel = this.bar;
        this.hideBar();
        this.clearSelection();
        if (this.brokenLayer === false) { navigator.clipboard.writeText(sel.text); return; }
        this.screenText(sel).then((t) => navigator.clipboard.writeText(t)).catch(() => navigator.clipboard.writeText(sel.text));
      }),
      // 칠한 표시를 옵시디언 인용으로 복사. 1.38.5부터 막대 꾸미기에서 끌 수 있다(지인 “옵시디언 끄는 기능이 없대”)
      obsidian: () => {
        if (!isMark || !window.yeobaek.obsidian) return null;
        const b = iconButton("copy", "옵시디언 인용 복사 (Folane으로 돌아오는 링크 포함)", () => { const id = this.bar.id; this.hideBar(); copyMarkForObsidian(this, id); });
        const ic = b.querySelector("svg"); if (ic) ic.replaceWith(el("img.ob-gem", { src: OBSIDIAN_ICON, alt: "", width: 20, height: 20, draggable: "false" }));
        return b;
      },
    };
    // 툴바 꾸미기의 ‘고른 글 막대’ 순서대로, 끈 도구는 빼고(1.21)
    const layout = this.layout?.selbar ?? { order: Object.keys(make), hidden: [] };
    for (const id of layout.order) {
      if (layout.hidden.includes(id) || !make[id]) continue;
      const node = make[id]();
      if (Array.isArray(node)) bar.append(...node); else if (node) bar.append(node);
    }
    if (bar.lastElementChild?.classList.contains("sep")) bar.lastElementChild.remove();
    if (isMark) bar.append(iconButton("trash", "지우기", () => this.remove(this.bar.id)));
    // 막대 끝의 꾸미기 단추: 이 막대 도구의 자리·보이기를 바로 고친다
    bar.append(iconButton("settings", "막대 꾸미기 (도구 자리 바꾸기·숨기기)", () => { this.hideBar(); openCustomize(this); }));
    return bar;
  }

  barColor(key) {
    if (!this.bar) return;
    if (this.bar.type === "mark") { this.setColor(this.bar.id, key); this.positionBar(true); return; }
    this.colorKey = key;
    saveSetting("color", key);
    const sel = this.bar, made = this.applyMarkup("highlight", sel, key);
    this.refreshChrome();
    this.hideBar();
    this.clearSelection();
    this.fixMarkText(made.id, sel); // 글자 정보가 깨진 문서면 화면 글자로 고친다(다른 칠하기와 같게, 1.40)
  }

  /** 고른 글이 걸친 줄을 본문에서 고친다(글자 도구, 1.11) */
  barEditText() {
    if (this.bar?.type !== "text") return;
    const info = { text: this.bar.text, parts: this.bar.parts, gen: this.bar.gen };
    this.hideBar();
    this.clearSelection();
    beginBodyEdit(this, info);
  }

  /** 본문 인용 → 문서 뒤 참고문헌 항목으로 가서 그 줄을 짚는다(1.33, 사용자 “본문 인용 누르면 참고문헌 항목으로 가게”) */
  async barRefJump() {
    if (!this.bar) return;
    const text = this.bar.type === "text" ? this.bar.text : this.mark(this.bar.id)?.text;
    const mk = this.bar.type === "mark" ? this.mark(this.bar.id) : null;
    const at = this.bar.type === "text" ? this.bar.parts?.[0]?.page : (mk ? (PAGED.has(mk.kind) ? mk.page : mk.parts[0]?.page) : undefined);
    this.hideBar();
    this.clearSelection();
    const pages = [];
    const n = footnoteNumber(text);
    const c = n == null ? citationIn(text) : null;
    if (n == null && !c) return;
    for (let i = 0; i < this.pdf.numPages; i++) pages.push(await this.pageText(i));
    // 1.33.1: 각주 번호 → 그 쪽 아래(또는 다음 쪽·문서 뒤 ‘주’)의 각주
    if (n != null) {
      const hit = findFootnote(pages, at ?? (this.viewer.currentPageNumber - 1), n);
      if (!hit) { this.toast?.(`이 쪽 아래와 문서 뒤 ‘주’에서 각주 ${n}을 찾지 못했습니다.`); return; }
      this.goToPage(hit.page);
      const q = [...hit.line].slice(0, 48).join("").trim();
      setTimeout(() => this.eventBus.dispatch("find", { source: this, type: "", query: q, caseSensitive: false, entireWord: false, highlightAll: false, findPrevious: false, matchDiacritics: true }), 250);
      this.toast?.(`각주 ${n}으로 왔습니다. ‘뒤로’를 누르면 읽던 곳으로 돌아갑니다.`);
      return;
    }
    for (const item of c.items) {
      const hit = findReference(pages, item);
      if (!hit) continue;
      this.goToPage(hit.page);
      // 그 줄을 찾기 강조로 짚는다(지금 쪽부터 찾으니 그 항목에 멈춘다)
      const q = [...hit.line].slice(0, 48).join("").trim();
      setTimeout(() => this.eventBus.dispatch("find", { source: this, type: "", query: q, caseSensitive: false, entireWord: false, highlightAll: false, findPrevious: false, matchDiacritics: true }), 250);
      this.toast?.(`참고문헌 ${hit.page + 1}쪽으로 왔습니다. ‘뒤로’를 누르면 읽던 곳으로 돌아갑니다.`);
      return;
    }
    const who = c.items[0].num != null ? `[${c.items[0].num}]` : `${c.items[0].name} ${c.items[0].year ?? ""}`.trim();
    this.toast?.(`이 문서의 참고문헌에서 ‘${who}’ 항목을 찾지 못했습니다. ‘관련 논문 찾기’로 바깥에서 찾아볼 수 있습니다.`);
  }

  /** 누른 자리의 본문 인용을 골라 준다(끌지 않고 한 번 눌렀을 때) → 고른 Range 또는 null.
   *  pdf.js는 낱말마다 조각(span)을 나누므로, 누른 줄의 조각을 이어 붙여 인용을 찾고 다시 조각 자리로 되돌린다 */
  citationAt(x, y) {
    const r = document.caretRangeFromPoint?.(x, y);
    const node = r?.startContainer;
    const layer = node?.nodeType === 3 ? node.parentElement?.closest(".textLayer") : null;
    if (!layer) return null;
    const own = node.parentElement.getBoundingClientRect();
    const mid = (own.top + own.bottom) / 2;
    const parts = [];
    let text = "", clickAt = -1, prevRight = null;
    const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const b = n.parentElement.getBoundingClientRect();
      // 누른 줄과 그 앞뒤 줄(인용이 줄 끝에서 꺾이기도 한다): 조각 가운데 높이가 글자 높이의 1.6배 안
      if (!b.height || Math.abs((b.top + b.bottom) / 2 - mid) > own.height * 1.6) continue;
      const newLine = prevRight !== null && b.left < prevRight - 2;
      if (text && !/\s$/.test(text) && !/^\s/.test(n.data) && prevRight !== null && (newLine || b.left - prevRight > 1)) text += " ";
      if (n === node) clickAt = text.length + r.startOffset;
      parts.push({ n, start: text.length });
      text += n.data;
      prevRight = b.right;
    }
    const hit = findInText(text).find((h) => clickAt >= h.start && clickAt <= h.end) ?? this.superscriptAt(node, r.startOffset, own, parts);
    if (!hit) return null;
    const startPart = parts.find((p) => hit.start < p.start + p.n.length && hit.start >= p.start) ?? parts.find((p) => p.start >= hit.start);
    const endPart = [...parts].reverse().find((p) => hit.end > p.start && hit.end <= p.start + p.n.length) ?? [...parts].reverse().find((p) => p.start + p.n.length <= hit.end);
    if (!startPart || !endPart) return null;
    const range = document.createRange();
    range.setStart(startPart.n, Math.max(0, hit.start - startPart.start));
    range.setEnd(endPart.n, Math.min(endPart.n.length, hit.end - endPart.start));
    return range;
  }

  /** 누른 글자가 각주 번호면 그 숫자 덩어리 → { start, end }(이어 붙인 글 기준) 또는 null (1.33.1, 맥판 superscript와 같은 규칙).
   *  ① ¹²³ 같은 위첨자 글자이거나, 같은 줄 다른 조각보다 글자 높이가 0.8배 아래이거나, 낱말·닫는 문장부호 바로 뒤에 붙은 1~3자리 숫자이고
   *  ② 그 쪽 글을 이미 읽어 두었으면 그 번호의 각주가 그 쪽 아래·다음 쪽·문서 뒤 ‘주’에 있고 누른 자리가 그 각주 줄이 아닐 때 */
  superscriptAt(node, offset, own, parts) {
    const data = node.data;
    const isDigit = (c) => /[0-9⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(c ?? "");
    let a = offset, b = offset;
    if (!isDigit(data[a]) && isDigit(data[a - 1])) a--, b--;
    if (!isDigit(data[a])) return null;
    while (a > 0 && isDigit(data[a - 1])) a--;
    while (b < data.length && isDigit(data[b])) b++;
    if (b - a > 3) return null;
    const part = parts.find((p) => p.n === node);
    if (!part) return null;
    const text = parts.reduce((t, p) => t.padEnd(p.start, " ") + p.n.data, "");
    const start = part.start + a, end = part.start + b;
    const unicode = /[⁰¹²³⁴⁵⁶⁷⁸⁹]/.test(data.slice(a, b));
    let ok = unicode;
    if (!ok) {
      const heights = parts.map((p) => p.n.parentElement.getBoundingClientRect()).filter((x) => x.height && x.bottom > own.top - own.height && x.top < own.bottom + own.height).map((x) => x.height).sort((x, y) => x - y);
      const median = heights[Math.floor(heights.length / 2)] ?? own.height;
      ok = own.height < median * 0.8;
      // pdf.js 조각의 글자 크기(--font-height)로도 본다: 앞뒤 조각보다 0.85배 아래면 위첨자
      const fh = (el) => parseFloat(el?.style?.getPropertyValue("--font-height")) || 0;
      const mine = fh(node.parentElement);
      const others = parts.filter((p) => p.n !== node).map((p) => fh(p.n.parentElement)).filter(Boolean).sort((x, y) => x - y);
      if (!ok && mine && others.length) ok = mine < others[Math.floor(others.length / 2)] * 0.85;
    }
    if (!ok) {
      // 낱말·닫는 문장부호 바로 뒤(빈칸 없이)에 붙은 숫자: ‘modernity1’, ‘history.2’ (‘p. 12’, ‘chapter 3’은 아님)
      const prev = text[start - 1];
      ok = !!prev && /[\p{L}.,;:)」』"”’]/u.test(prev) && !/[0-9]/.test(text[end] ?? "");
    }
    if (!ok) return null;
    // 그 쪽 글을 읽어 두었으면 각주가 실제로 있는지 본다(아직이면 읽어 두고 통과)
    const pageIndex = Number(node.parentElement.closest(".page")?.dataset.pageNumber ?? 0) - 1;
    const cached = (i) => this.textCache.get(i)?.text;
    if (pageIndex >= 0 && cached(pageIndex) != null) {
      const pages = Array.from({ length: this.pdf.numPages }, (_, i) => cached(i) ?? "");
      const n = Number(data.slice(a, b).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (c) => "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(c)));
      const note = findFootnote(pages, pageIndex, n);
      if (!note) return null;
    } else if (pageIndex >= 0) this.pageText(pageIndex);
    return { start, end };
  }

  /** 고른 글(또는 밑줄 친 표시의 글)과 관련된 논문을 찾는다(AI 없이, 1.11) */
  async barPapers() {
    if (!this.bar) return;
    const bar = this.bar;
    const mark = bar.type === "text" ? null : this.mark(bar.id);
    let text = bar.type === "text" ? bar.text : mark?.text;
    this.hideBar();
    this.clearSelection();
    // 1.19.1: 글자 정보가 깨진 PDF면 고른 자리를 글자 인식으로 다시 읽는다(맥판 barPapers와 같다)
    if (bar.type === "text" && bar.parts?.[0] && this.pdf && this.brokenLayer !== false) {
      this.toast?.("고른 글을 확인하는 중…");
      text = await this.screenText(bar);
    }
    // 1.38.18(사용자 “참고문헌 밑줄 그으면 인식이 안 된다”): 표시에 글이 없거나 깨졌으면 아무 일도 없이 끝났다.
    // 그 자리를 글자 인식으로, 안 되면 AI에게 그림을 보내 다시 읽는다. 그래도 못 읽으면 알린다
    const sel = bar.type === "text" ? { text, parts: bar.parts } : { text, parts: mark?.parts };
    if (this.needsReread(sel)) {
      this.toast?.("고른 곳의 글자를 다시 읽는 중…");
      const r = await this.rereadSelection(sel);
      text = r.text;
      if (text && mark && r.how !== "layer" && this.mark(mark.id)) { this.mark(mark.id).text = text; this.save?.(); }
    }
    if (!text) { this.toast?.("고른 곳에서 글자를 읽지 못했습니다. ‘글자 인식’을 먼저 하십시오.", 4200); return; }
    // AI 참고문헌 추천이 쓸 앞뒤 본문(1.20)
    const page = bar.type === "text" ? bar.parts?.[0]?.page : (() => { const m = this.mark(bar.id); return m ? (PAGED.has(m.kind) ? m.page : m.parts[0]?.page) : undefined; })();
    let body = null;
    if (page !== undefined) {
      await this.pageText(page);
      const flat = cleanText(this.pageTextNow(page));
      const hit = findTerm(flat, text);
      body = hit ? flat.slice(Math.max(0, hit.at - 1200), hit.at + hit.length + 1200) : flat.slice(0, 2400);
    }
    window.yeobaek.papers.term(text, { body, title: this.doc.name.replace(/\.pdf$/i, "") });
  }

  /** 지금 보는 쪽의 본문으로 관련 논문을 찾는다(AI가 검색어를 고른다, 1.11) */
  async findPapersForPage() {
    const index = (this.viewer?.currentPageNumber ?? 1) - 1;
    const text = await this.pageText(index);
    window.yeobaek.papers.page(text, this.doc.name.replace(/\.pdf$/i, ""));
  }

  barMarkup(kind) {
    if (this.bar?.type !== "text") return;
    const sel = this.bar;
    const m = this.applyMarkup(kind, sel);
    this.hideBar();
    this.clearSelection();
    // 밑줄 바로 찾아보기는 없앴다(2026-11-03 사용자 요청): 찾아보기·메모는 막대·카드에서 직접 누를 때만
    this.fixMarkText(m.id, sel);
  }

  async barAI() {
    if (!this.bar) return;
    const sel = this.bar;
    let id = sel.id;
    if (sel.type === "text") id = this.applyMarkup("underline", sel).id;
    this.hideBar();
    this.clearSelection();
    if (sel.type === "text") await this.fixMarkText(id, sel);
    this.aiExplain(id);
  }

  /** 고른 글을 AI로 번역해 메모 카드에 둔다(문서 표현을 그대로, 맥락을 읽어) */
  async aiTranslate(id) {
    const m = this.mark(id);
    if (!m?.text) return;
    await this.contextPage(PAGED.has(m.kind) ? m.page : m.parts[0]?.page ?? m.page);
    // AI 설정 창에서 바꿨을 수 있어 번역할 때마다 다시 읽는다
    const t = await window.yeobaek.translate?.settings?.().catch(() => null);
    if (t) { this.langs = t.langs; this.selTarget = t.selTarget ?? "ko"; }
    this.runAI(id, { kind: "translate", term: cleanText(m.text), context: this.contextAround(m, 400), title: this.doc.name, target: this.selTarget ?? "ko", messages: [] }, null);
  }

  /** 고른 글 번역 언어(1.16): 저장하고, 카드에서 바꿨으면 그 카드를 다시 번역한다 */
  async setSelTarget(code, id = null) {
    this.selTarget = code;
    await window.yeobaek.translate.saveSettings({ selTarget: code });
    if (id) this.aiTranslate(id);
  }

  // ---------- 음성(1.14): 녹음·받아쓰기·소리로 읽기 ----------

  async startRecording(id, dictate) {
    this.voiceBusy ??= new Map();
    if (!this.showMargin) this.setMargin(true);
    this.voiceBusy.set(id, "녹음 중");
    this.rail.render();
    const err = await voice.startRecording(id, dictate, () => this.stopRecording());
    if (err) this.voiceBusy.set(id, err);
    else await this.beginCaptions(id, voice.recording()?.stream, { dictate });
    this.markRecording();
    this.rail.render();
  }

  /**
   * 녹음 중 실시간 자막(1.18, 사용자 요청 “녹음 중 실시간 글자 번역”).
   * 말이 끊길 때마다 토막을 AI에 보내 받아 적고 옮긴 글을 카드에 띄운다. 녹음을 마치면 ‘■ 실시간 자막’으로 메모에 쌓는다.
   * stream: 녹음하는 마이크 소리(시험은 만든 소리)
   */
  async beginCaptions(id, stream, { dictate = false, force = false } = {}) {
    this.captions?.live?.stop();
    this.captions = null;
    if (!stream) return;
    const [settings, status] = await Promise.all([window.yeobaek.ai.captionSettings(), window.yeobaek.ai.status()]);
    const ready = ["gemini", "openai"].some((p) => status.readyIds?.includes(p));
    const cap = { id, dictate, on: settings.on && ready, ready, target: settings.target, lines: [], chain: Promise.resolve(), prev: "", error: null, stream };
    this.captions = cap;
    if (cap.on || force) this.startCaptionStream(cap);
  }

  startCaptionStream(cap) {
    cap.on = true;
    cap.live = new LiveCaption(cap.stream, {
      onSegment: (seg) => {
        const line = { at: seg.start, text: "", tr: "", pending: true };
        cap.lines.push(line);
        this.rail.refreshCaptions?.(cap.id);
        cap.chain = cap.chain.then(async () => {
          if (this.captions !== cap && !cap.closing) return;
          const r = await window.yeobaek.ai.caption(seg.data, { target: cap.target || null, prev: cap.prev });
          line.pending = false;
          if (r.ok) { Object.assign(line, { text: r.value.text, tr: r.value.tr }); if (r.value.text) cap.prev = r.value.text; }
          else {
            line.error = r.error;
            // 키·설정 문제면 더 보내지 않는다
            if (["setup", "key"].includes(r.code)) { cap.error = r.error; this.toggleCaptions(false); }
          }
          this.rail.refreshCaptions?.(cap.id);
        });
      },
    });
  }

  /** 녹음 중 자막 켜고 끄기(카드의 단추) */
  async toggleCaptions(on) {
    const cap = this.captions;
    if (!cap) return;
    if (on && !cap.live) { cap.error = null; this.startCaptionStream(cap); }
    if (!on && cap.live) { cap.live.stop(); cap.live = null; cap.on = false; }
    window.yeobaek.ai.saveCaptions({ on: !!on });
    this.rail.refreshCaptions?.(cap.id, true);
  }

  async setCaptionTarget(code) {
    if (!this.captions) return;
    this.captions.target = code;
    await window.yeobaek.ai.saveCaptions({ target: code });
  }

  /** 녹음을 마칠 때: 남은 토막까지 받은 뒤 메모에 ‘■ 실시간 자막’으로 붙인다(말로 메모 쓰기는 녹음 전체를 다시 받아 적으므로 붙이지 않는다) */
  async endCaptions() {
    const cap = this.captions;
    if (!cap) return;
    cap.closing = true;
    cap.live?.stop();
    cap.live = null;
    await Promise.race([cap.chain, new Promise((r) => setTimeout(r, 20000))]);
    if (this.captions === cap) this.captions = null;
    const lines = cap.lines.filter((l) => l.text);
    if (cap.dictate || !lines.length) { this.rail.render(); return; }
    const body = lines.map((l) => `[${voice.clock(l.at)}] ${l.text}${l.tr ? `\n→ ${l.tr}` : ""}`).join("\n");
    const m = this.mark(cap.id);
    if (m) this.putMemo(cap.id, `${m.memo ? `${m.memo}\n\n` : ""}■ 실시간 자막\n${body}`);
    this.rail.render();
  }

  /** 툴바의 녹음·받아쓰기 단추에 녹음 중임을 보인다(1.16) */
  markRecording() {
    const r = voice.recording();
    this.recordButton?.classList.toggle("on", !!r && !r.dictate);
    this.dictateButton?.classList.toggle("on", !!r?.dictate);
  }

  async stopRecording() {
    const ending = this.endCaptions();
    const r = await voice.stopRecording();
    this.markRecording();
    for (const [k, v] of this.voiceBusy ?? []) if (v === "녹음 중") this.voiceBusy.delete(k);
    if (!r) { this.rail.render(); return; }
    this.setVoice(r.id, r.clip);
    if (r.dictate) this.transcribe(r.id);
    await ending;
  }

  setVoice(id, clip) {
    const m = this.mark(id);
    if (!m) return;
    m.voice = clip;
    this.status = "편집됨";
    this.updateTitle();
    this.save();
    this.rail.render();
  }

  /**
   * 녹음을 글로 받아 메모에 붙인다. 받는 동안 카드에 진행·지난 시간·남은 시간을 보인다(1.17, 사용자 요청 “얼마나 걸리는지 보여야 해”).
   * voiceBusy 값: 글(멈춘 까닭) 또는 { job: "transcribe", started, seconds, done, step, requestId }
   */
  async transcribe(id) {
    const clip = this.mark(id)?.voice;
    if (!clip || this.voiceBusy?.get(id)?.job) return;
    this.voiceBusy ??= new Map();
    const job = { job: "transcribe", started: Date.now(), seconds: clip.seconds || 0, done: 0, step: "녹음을 보내는 중", requestId: `tr-${id}-${Date.now()}` };
    this.voiceBusy.set(id, job);
    this.rail.render();
    const r = await window.yeobaek.ai.transcribe(clip.data, clip.mime, { seconds: job.seconds, requestId: job.requestId });
    if (this.voiceBusy.get(id) !== job) return; // 멈춤
    const m = this.mark(id);
    if (!r.ok) { this.voiceBusy.set(id, r.code === "cancelled" ? "받아쓰기를 멈췄습니다" : r.error); this.rail.render(); return; }
    this.voiceBusy.delete(id);
    const took = Math.round((Date.now() - job.started) / 1000);
    if (m) this.putMemo(id, m.memo ? `${m.memo}\n\n${r.value.text}` : r.value.text);
    this.toast(`녹음을 글로 받았습니다 · ${took >= 60 ? `${Math.floor(took / 60)}분 ${took % 60}초` : `${took}초`} 걸렸습니다`);
    this.rail.render();
  }

  /** 메모(받아 적은 글)를 AI에게 요약시킨다. 답은 카드의 AI 칸에 나오고 ‘메모에 넣기’로 메모 맨 위에 넣는다(1.17) */
  summarizeVoice(id) {
    const m = this.mark(id);
    const text = (m?.memo ?? "").replace(/^■ 요약[\s\S]*?\n■ 받아 적은 글\n/, "").trim();
    if (!text) { this.toast("요약할 글이 없습니다. 먼저 ‘글로 받아쓰기’를 하십시오."); return; }
    this.runAI(id, { kind: "voice-summary", term: "녹음 요약", context: text, title: this.doc.name, messages: [] }, null);
  }

  /** 카드의 마지막 AI 답을 메모에 넣는다. 녹음 요약은 메모 맨 위 ‘■ 요약’ 자리에(있으면 바꿔), 다른 답은 메모 끝에(1.17) */
  answerToMemo(id) {
    const m = this.mark(id);
    const last = [...(m?.ai?.messages ?? [])].reverse().find((x) => x.role === "assistant");
    if (!last) return;
    const answer = last.text.trim();
    const memo = m.memo ?? "";
    let next;
    if (m.ai.kind === "voice-summary") {
      const body = memo.replace(/^■ 요약[\s\S]*?\n■ 받아 적은 글\n/, "");
      next = `■ 요약\n${answer}\n\n■ 받아 적은 글\n${body}`.trim();
    } else {
      next = memo ? `${memo}\n\n${answer}` : answer;
    }
    this.putMemo(id, next);
    this.rail.render();
    this.toast(m.ai.kind === "voice-summary" ? "요약을 메모 맨 위에 넣었습니다" : "답을 메모에 넣었습니다");
  }

  /** 받아쓰기·요약처럼 밖에서 메모를 바꾼다. 메모 칸에 글쇠가 있어도 바뀐 글이 보이게 칸에도 넣는다 */
  putMemo(id, value) {
    this.memoChanged(id, value);
    const area = this.rail.cards.get(id)?.textarea;
    if (area) area.value = value;
  }

  stopTranscribe(id) {
    const job = this.voiceBusy?.get(id);
    if (!job?.job) return;
    window.yeobaek.ai.cancel(job.requestId);
    this.voiceBusy.set(id, "받아쓰기를 멈췄습니다");
    this.rail.render();
  }

  removeVoice(id) { this.setVoice(id, null); }

  /** 카드에서 읽을 글: 메모, 없으면 AI의 마지막 답(도식 블록 빼고), 없으면 표시한 글 */
  speakableText(id) {
    const m = this.mark(id);
    if (!m) return "";
    if (m.memo) return m.memo;
    const last = [...(m.ai?.messages ?? [])].reverse().find((x) => x.role === "assistant");
    if (last) return last.text.replace(/```[\s\S]*?(```|$)/g, "");
    return m.text ?? "";
  }

  speakMark(id) { if (!voice.speak(this.speakableText(id), "메모")) this.toast("읽을 글이 없습니다"); }

  barSpeak() {
    const text = this.bar?.text ?? (this.bar?.id ? this.mark(this.bar.id)?.text : "");
    this.hideBar();
    if (!voice.speak(text, "고른 글")) this.toast("읽을 글이 없습니다");
  }

  /** 소리로 읽을 본문(1.16): 쪽수·머리말·꼬리말·각주·ISSN·DOI·과제 번호 같은 줄은 빼고 읽는다(lib/readable.js) */
  async readablePageText(index) {
    this.readCache ??= new Map();
    if (this.readCache.has(index)) return this.readCache.get(index);
    const page = await this.pdf.getPage(index + 1);
    const content = await page.getTextContent();
    let text = readableText(content.items, page.view[3] - page.view[1]);
    // 글자 조각 자리를 알 수 없는 쪽(글자 인식한 쪽 등)은 걸러 낸 글이 너무 짧으면 원래 글을 쓴다
    const all = await this.pageText(index);
    if (text.length < all.replace(/\s+/g, "").length * 0.3) text = all;
    this.readCache.set(index, text);
    return text;
  }

  async speakPage() {
    const i = (this.viewer.currentPageNumber ?? 1) - 1;
    if (!voice.speak([{ page: i, text: await this.readablePageText(i) }], `${i + 1}쪽`)) this.toast("이 쪽에는 읽을 글이 없습니다. 스캔한 쪽이면 먼저 글자 인식을 하십시오.");
  }

  async speakDocument() {
    const from = (this.viewer.currentPageNumber ?? 1) - 1;
    if (!voice.speak(await this.rangeSegments(from + 1, this.pdf.numPages), `${from + 1}쪽부터 끝까지`)) this.toast("읽을 글이 없습니다");
  }

  /**
   * 쪽마다 문서에 인쇄된 쪽수(1.24, 사용자 “PDF상 1쪽이지만 222쪽이면 222쪽”). PDF의 쪽 이름표가 있으면 그것,
   * 없으면 쪽 위·아래 끝의 숫자만 있는 글 조각을 읽어 PDF 순서와의 차이(대부분 같은 값)를 모든 쪽에 맞춘다. 못 찾으면 PDF 순서
   */
  async pageLabels(cancel = null) {
    if (this.labelCache?.pdf === this.pdf) return this.labelCache.labels;
    const pdf = this.pdf;
    const labels0 = await this.pageLabelsOf(pdf, cancel);
    // 읽는 사이 다른 문서로 바뀌었으면 기억하지 않는다(아스트라 4차: 늦게 끝난 이름표가 새 문서에 붙음)
    if (this.pdf === pdf && !cancel?.()) this.labelCache = { pdf, labels: labels0 };
    return labels0;
  }

  async pageLabelsOf(pdf, cancel) {
    const n = pdf.numPages;
    let labels = null;
    try {
      const l = await pdf.getPageLabels();
      if (l && l.length === n && l.some((x, i) => x && x !== String(i + 1))) labels = l.map((x, i) => (x && x.trim()) || String(i + 1));
    } catch { /* 이름표 없음 */ }
    if (!labels) {
      const votes = new Map();
      const seen = [];
      for (let i = 0; i < Math.min(n, 60); i++) {
        // 멈추면 그만 읽고 기억하지 않는다(아스트라 검수: 멈춘 뒤에도 60쪽을 다 읽음)
        if (cancel?.()) return Array.from({ length: n }, (_, k) => String(k + 1));
        try {
          const page = await pdf.getPage(i + 1);
          const h = page.view[3] - page.view[1];
          const tc = await page.getTextContent();
          const nums = tc.items.filter((it) => /^\d{1,4}$/.test(String(it.str).trim()) && (it.transform[5] > h * 0.9 || it.transform[5] < h * 0.1)).map((it) => Number(it.str.trim()));
          for (const v of new Set(nums)) { const d = v - (i + 1); votes.set(d, (votes.get(d) ?? 0) + 1); }
          seen.push(nums.length > 0);
        } catch { /* 이 쪽은 건너뛴다 */ }
      }
      const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0];
      const found = seen.filter(Boolean).length;
      if (best && best[0] !== 0 && best[1] >= Math.max(2, found * 0.5)) labels = Array.from({ length: n }, (_, i) => String(i + 1 + best[0]));
    }
    return labels ?? Array.from({ length: n }, (_, i) => String(i + 1));
  }

  /** AI 답의 쪽수 단추: 인쇄된 쪽수 label의 쪽으로 가서 근거 구절(quote)을 칠한다 */
  /**
   * 답 속 근거 단추(1.38.15): ‘《첨부 이름》 N쪽’이면 첨부한 그 문서를 옆 창에 열어 그 쪽으로 가고, 아니면 이 문서에서 찾는다.
   * 첨부 쪽 번호는 첨부를 읽을 때 붙인 차례 번호(1부터)라 인쇄된 쪽수가 아니라 차례로 찾는다
   */
  openCited({ label, quote, doc }) {
    const same = !doc || doc === this.doc?.name;
    if (same) return this.goToCited(label, quote);
    const where = this.aiPanel?.attachedPaths?.[doc] ?? this.aiPanel?.thread?.attachedPaths?.[doc]
      ?? this.marks.map((m) => m.ai?.attachedPaths?.[doc]).find(Boolean);
    if (!where || !window.yeobaek.ai.openBeside) { this.toast(`‘${doc}’ 파일 자리를 몰라 열지 못했습니다. 그 문서를 직접 열어 ${label}쪽을 보십시오`, 4800); return; }
    window.yeobaek.ai.openBeside([where], { label, quote, byIndex: true }).then((n) => { if (!n) this.toast(`‘${doc}’ 파일을 찾지 못했습니다. 옮기거나 지웠는지 확인하십시오`, 4800); });
  }

  async goToCited(label, quote, { byIndex = false } = {}) {
    if (!this.pdf) return;
    const seq = (this.citeSeq = (this.citeSeq ?? 0) + 1);
    clearTimeout(this.citeRetry);
    const labels = byIndex ? [] : await this.pageLabels();
    if (seq !== this.citeSeq) return;
    const here = (this.viewer.currentPageNumber ?? 1) - 1;
    const hits = labels.map((l, i) => (l === String(label) ? i : -1)).filter((i) => i >= 0);
    const i = hits.length ? hits.reduce((p, k) => (Math.abs(k - here) < Math.abs(p - here) ? k : p)) : Number(label) - 1;
    if (!(i >= 0 && i < this.pdf.numPages)) { this.toast(`${label}쪽을 이 문서에서 찾지 못했습니다`); return; }
    this.viewer.scrollPageIntoView({ pageNumber: i + 1 });
    if (!quote) return;
    let tries = 0;
    const later = () => { this.citeRetry = setTimeout(paint, 250); };
    const paint = async () => {
      if (seq !== this.citeSeq || !this.pdf) return;
      const pv = this.viewer.getPageView(i);
      const layer = pv?.div?.querySelector(".textLayer");
      const spans = !!layer?.querySelector("span");
      // 글자 층이 다 그려졌는지(pdf.js가 끝에 endOfContent를 붙인다). 글자 층이 없는 그림 쪽은 글자 인식으로 찾는다
      const layerDone = spans || !!layer?.querySelector(".endOfContent") || tries >= 8;
      if (!pv?.canvas?.width || !layerDone) { if (++tries < 16) later(); else this.toast("그 쪽을 그리지 못해 근거 구절을 표시하지 못했습니다"); return; }
      // 1.38.17(사용자 “AI가 이상하게 출처 잡고, 실제 페이지 어느 부분인지 짚어 주는 것도 이상함”):
      // 글자 층이 깨진 문서는 AI가 받은 글이 글자 인식한 글이라 글자 층에서 찾지 않고 인식한 낱말 자리에서 찾는다.
      // 칠할 자리는 하이라이트와 같은 방식(글자 조각 → 쪽 그림의 글자 끝에 맞춤)으로 정해, 글자 층 상자가 실제 글자와 어긋난 PDF에서도 맞게 짚는다
      let rects = null;
      // 인식한 낱말로 찾는 것은 지금 대화가 AI에게 보낸 글에 이 쪽의 인식한 글이 들어 있고, 그 뒤로 쪽 차례가 그대로일 때만(아스트라 7·8차:
      // 보내지 않은 쪽, 다른 질문의 인식 글, 쪽을 옮긴 뒤 다른 쪽 인식 글로 칠함). 아니면 글자 층에서만 찾고, 못 찾으면 쪽만 연다
      const thread = this.aiPanel?.thread;
      const ocrOk = !!thread?.ocrPages?.includes(i) && thread.ocrDoc === this.structKey && !this.pageEditing && !this.swapping && !this.docMismatch;
      if (ocrOk && (this.brokenLayer === true || this.brokenPages?.has(i) || !spans)) rects = await this.ocrQuoteRects(i, quote);
      if (seq !== this.citeSeq) return;
      if (!rects && spans) {
        const range = findRange(layer, quote);
        const part = range && this.partsForRange(range)?.parts.find((p) => p.page === i);
        rects = part?.rects ?? null;
      }
      // AI가 이 쪽의 글자 인식 글을 받았으면(그림 위주 쪽) 인식한 낱말에서도 찾는다(아스트라 5차: AI가 받은 근거를 찾지 못함)
      // 지금 대화가 AI에게 보낸 글에 이 쪽의 인식한 글이 들어 있을 때만(아스트라 7차: 다른 질문에서 인식했거나, 범위를 골라 보내지 않은 쪽의 인식 글로 칠함)
      if (!rects && spans && ocrOk && !(this.brokenLayer === true || this.brokenPages?.has(i))) {
        rects = await this.ocrQuoteRects(i, quote);
        if (seq !== this.citeSeq) return;
      }
      if (!rects?.length) { this.toast("그 쪽에서 근거 구절을 찾지 못했습니다. 쪽만 열었습니다"); return; }
      this.flashCite(i, rects);
    };
    paint();
  }

  /** 근거 구절 자리를 잠깐 칠한다(10초 뒤 저절로 꺼짐, 2026-12-13 “누르고 10초 뒤 자동으로 그 부분 꺼지는 방식”) */
  flashCite(page, rects) {
    const old = this.citeFlash?.page;
    this.citeFlash = { page, rects };
    if (old != null && old !== page) this.drawPage(old);
    this.drawPage(page);
    const top = Math.max(...rects.map((r) => r[3]));
    const c = this.pdfToClient(page, rects[0][0], top);
    const box = this.container.getBoundingClientRect();
    if (c) this.container.scrollBy({ top: c[1] - box.top - box.height * 0.4, behavior: "smooth" });
    clearTimeout(this.citeTimer);
    this.citeTimer = setTimeout(() => { const p = this.citeFlash?.page; this.citeFlash = null; if (p != null) this.drawPage(p); }, 10000);
  }

  /**
   * 문서 세대: 쪽을 지우거나 옮기거나 더하거나 다른 문서를 열면 올린다. 그 전에 시작한 글자 인식·쪽 글 읽기 결과는 버린다
   * (아스트라 검수: 쪽을 옮기는 동안 새 PDF를 읽기 전에 끝난 인식 결과가 이미 옮긴 쪽 번호에 들어갔다)
   */
  /** 쪽 차례 열쇠만 새로(쪽 편집이 끝나 새 PDF가 들어온 뒤: 편집하는 사이에 시작한 질문의 인식 근거를 버리게, 아스트라 9차) */
  bumpStructKey() { this.structKey = `${READER_SESSION}:${(this.structSeq = (this.structSeq ?? 0) + 1)}`; }

  bumpDocGen(structural = true) {
    this.docGen = (this.docGen ?? 0) + 1;
    this.ocrDragAsked = null;
    // 쪽 차례가 바뀌는 일(다른 문서·쪽 더하기·지우기·옮기기)마다 새 열쇠. AI 대화에 적어 둔 인식 근거 쪽은 열쇠가 같을 때만 쓴다(아스트라 8차: 쪽을 옮긴 뒤 다른 쪽 인식 글로 칠함)
    if (structural || !this.structKey) this.structKey = `${READER_SESSION}:${(this.structSeq = (this.structSeq ?? 0) + 1)}`;
    this.layerJudges?.clear(); this.ocrFailed?.clear(); this.brokenPages?.clear(); this.ocrPages?.clear();
  }

  /**
   * 글자 인식 결과를 둔다. 인식하는 사이 문서가 바뀌었으면(쪽 삭제·이동·다른 문서) 버린다(아스트라 검수: 지운 쪽의 인식 결과가
   * 새 문서의 같은 번호 쪽에 들어가 AI에게 갔다). gen: 인식을 시작할 때의 문서 세대. 돌려주는 것: 쪽 글(버렸으면 null)
   */
  /** 쪽을 더하거나 옮기거나 그 되돌리기를 하는 중인지(보이는 쪽과 쪽마다 둔 결과가 잠깐 어긋난다) */
  // PDF로 저장(원본 바꾸기)도 쪽 작업으로 친다: 그동안 쪽 편집·되돌리기를 받지 않고, 저장·닫기는 끝나기를 기다린다(아스트라 26차)
  // 원본 글자 고치기·지우개처럼 원본에 쓰는 중(hostEditing)도 같다(아스트라 27차)
  get pageEditing() { return !!(this.pageBusy || this.addingPage || (this.pageUndoing ?? 0) > 0 || this.structPending || this.savingAs || (this.hostEditing ?? 0) > 0); }

  keepOcr(gen, index, r, pdf = this.pdf) {
    if ((this.docGen ?? 0) !== gen || this.pdf !== pdf || gen === this.reloadGen || this.pageEditing || this.docMismatch) return null;
    const lines = r?.lines ?? [];
    const text = lines.map((l) => l.map((w) => w.text).join(" ")).join("\n").normalize("NFC");
    this.ocrText.set(index, text);
    (this.ocrWords ??= new Map()).set(index, lines.flatMap((l, li) => l.map((w) => ({ ...w, line: li }))));
    return text;
  }

  /** 쪽 하나를 글자 인식한다(문맥·근거 찾기). 돌려주는 것: 쪽 글, 실패하거나 문서가 바뀌었으면 null */
  async ocrPageText(index) {
    const pdf = this.pdf, gen = this.docGen ?? 0;
    if (!pdf) return null;
    try {
      const { runOCR } = await import("./ocr.js");
      const [r] = await runOCR(pdf, [index]);
      return this.keepOcr(gen, index, r, pdf);
    } catch { return null; }
  }

  /** 글자 층이 깨진 쪽: 글자 인식한 낱말에서 근거 구절을 찾아 줄마다 사각형(PDF 좌표) */
  async ocrQuoteRects(index, quote) {
    const pdf = this.pdf, gen = this.docGen ?? 0;
    try {
      let words = this.ocrWords?.get(index);
      const failed = this.ocrFailed?.get(index);
      if (!words && failed && Date.now() - failed < 30000) return null;
      if (!words) {
        const { runOCR } = await import("./ocr.js");
        const [r] = await runOCR(pdf, [index]);
        if (this.keepOcr(gen, index, r, pdf) == null) return null;
        words = this.ocrWords.get(index);
      }
      let flat = "";
      const at = [];
      words.forEach((w, k) => { for (const ch of String(w.text).normalize("NFC")) { const c = normChar(ch); flat += c; for (let j = 0; j < c.length; j++) at.push(k); } });
      const hit = fuzzyFind(flat, normText(quote), ocrEq);
      if (!hit) return null;
      // 낱말 가운데서 시작하고 그 앞이 부정 접두어면 다른 문장이다(아스트라 4차)
      const w0 = at[hit.start], from = at.indexOf(w0);
      if (/^[\p{L}]/u.test(normText(quote))) {
        // 낱말 안 앞 글자들의 끝 부분 어디든 부정 접두어면 거부(‘영구비공개’의 ‘비’, 아스트라 15차)
        if (hit.start > from) { const pre = flat.slice(from, hit.start); for (let k = 0; k < pre.length; k++) if (NEG_PREFIX.test(pre.slice(k).toLowerCase())) return null; }
        // 글자 인식이 한 낱말을 둘로 나눈 것(‘un safe’). 영어 낱말 in은 따로 쓰이므로 보지 않는다
        if (hit.start === from && w0 > 0 && /^(un|non|dis|im|il|ir|불|비|무|미|반|몰)$/i.test(String(words[w0 - 1].text).normalize("NFC")) && words[w0 - 1].line === words[w0].line) return null;
        // 한글은 앞 줄 끝에 남은 부정 접두어도 본다(줄 끝 ‘미’ + 다음 줄 ‘승인’, 아스트라 9차)
        // 앞 줄 끝 낱말이 부정 접두어 글자로 끝나면 한 낱말이 줄에서 나뉜 것인지 알 수 없다(‘영구비’ / ‘공개’, 아스트라 13차)
        if (hit.start === from && w0 > 0 && words[w0 - 1].line !== words[w0].line && /[불비무미반몰]$/.test(String(words[w0 - 1].text).normalize("NFC").trim()) && /^\p{Script=Hangul}/u.test(String(words[w0].text).normalize("NFC"))) return null;
      }
      // 수는 찾은 낱말 사이의 문장 부호 낱말까지 넣어 견주고, 따로 인식된 앞 부호(‘−’)와 뒤 기호(‘%’)도 본다(아스트라 8차: 따로 떨어진 −·%를 버린 채 견줌)
      const idx = [...new Set(at.slice(hit.start, hit.start + hit.len))];
      const k0 = Math.min(...idx), k1 = Math.max(...idx);
      const wt = (w) => String(w?.text ?? "").normalize("NFC").trim();
      const span = words.slice(k0, k1 + 1);
      const pw = words[k0 - 1], ppw = words[k0 - 2];
      // 수 앞에 따로 선 붙임표·빼기는 부호로 본다(글자 인식은 빼기를 붙임표로 읽는다). 앞 낱말이 수로 끝나면 범위(‘3 - 5’)
      // 줄 끝에 남은 부호도 본다(아스트라 10차: 앞 줄 끝 ‘−’). 부호 앞 낱말이 수로 끝나면(‘3 - 5’, ‘Group 5 − 5’) 범위인지 음수인지 몰라 칠하지 않는다(아스트라 11차)
      const signW = /^\.?\d/.test(wt(words[k0])) && pw && /^[-+\u2212\u2013\u2014]$/.test(wt(pw));
      if (signW && ppw && /\p{N}$/u.test(wt(ppw))) return null;
      // 부호가 붙은 낱말(‘–5’, ‘−5’) 앞 낱말이 수로 끝나도 범위인지 음수인지 모른다(‘3 –5’, ‘Group 5 −5’, 아스트라 12차)
      if (/^[-+\u2212\u2013\u2014]\.?\d/.test(wt(words[k0])) && pw && /\p{N}$/u.test(wt(pw))) return null;
      const leadW = signW ? pw : null;
      const tailW = [];
      for (let k = k1 + 1; k <= k1 + 2 && words[k] && words[k].line === words[k1].line && !/[\p{L}\p{N}]/u.test(wt(words[k])); k++) tailW.push(words[k]);
      // 찾은 낱말과 구절을 같은 규칙으로 읽고 견준다(ocrNumbers: 따로 선 붙임표는 앞이 수가 아니면 빼기, 글자에 붙은 붙임표도 양쪽 같게. 아스트라 9~11차)
      const seq = [...span, ...tailW];
      const found = (leadW ? (wt(leadW) === "+" ? "+" : "\u2212") : "") + ocrNumbers(seq.map(wt).join(" "));
      const q = ocrNumbers(quote);
      if (!numbersAgree(q, found)) return null;
      const used = [...span];
      if (leadW && /^[-+]/.test(numberTokens(q)[0] ?? "")) used.unshift(leadW);
      if (/[%‰]/.test(quote)) used.push(...tailW.filter((w) => /[%‰]/.test(wt(w))));
      const lines = new Map();
      for (const w of used) { const b = lines.get(w.line); lines.set(w.line, b ? [Math.min(b[0], w.box[0]), Math.min(b[1], w.box[1]), Math.max(b[2], w.box[2]), Math.max(b[3], w.box[3])] : [...w.box]); }
      return [...lines.values()];
    } catch { if ((this.docGen ?? 0) === gen) (this.ocrFailed ??= new Map()).set(index, Date.now()); return null; }
  }

  /** a~b쪽(1부터)을 쪽마다 [{ page, text }]로(‘읽는 곳 따라가기’가 쪽을 알게) */
  async rangeSegments(a, b) {
    const out = [];
    for (let i = a - 1; i < b; i++) out.push({ page: i, text: await this.readablePageText(i) });
    return out;
  }

  /**
   * 읽는 곳 따라가기(1.24, 사용자 요청 “읽을 때 지금 읽는 부분이 문서에 표시되게, 선택해서”):
   * 켜 두면 지금 읽는 토막을 그 쪽의 글자 층에서 찾아 노랗게 칠하고 그 쪽으로 넘긴다. 끄면 칠하지 않는다
   */
  followSpeaking(s) {
    const clear = () => { try { globalThis.CSS?.highlights?.delete("folane-speak"); } catch { /* 없음 */ } };
    const p = s.piece;
    if (!s.label || !p || p.page == null || !voice.speakFollow() || !this.viewer) { clear(); return; }
    const key = `${p.page}:${p.raw.slice(0, 40)}`;
    if (this.followKey === key) return;
    this.followKey = key;
    const view = this.viewer.getPageView(p.page);
    const box = view?.div?.getBoundingClientRect();
    const host = this.container;
    const shown = box && host && box.bottom > host.getBoundingClientRect().top + 40 && box.top < host.getBoundingClientRect().bottom - 40;
    if (!shown) this.viewer.scrollPageIntoView({ pageNumber: p.page + 1 });
    let tries = 0;
    this.followSpan = null;
    clear();
    const find = () => {
      if (this.followKey !== key) return;
      const layer = this.viewer.getPageView(p.page)?.div?.querySelector(".textLayer");
      const span = layer && findSpan(layer, p.raw);
      if (!span) { if (++tries < 8) setTimeout(find, 250); return; }
      // 1.26: 토막 전체를 칠하지 않고, 읽는 위치가 오면 그 낱말 몇 개만 칠한다(followProgress)
      this.followSpan = { key, span, raw: p.raw, say: s.piece.say ?? p.raw };
      this.followProgress(this.followAt ?? 0);
    };
    this.followAt = 0;
    find();
  }

  /** 읽는 위치(토막 안 0~1)의 낱말 몇 개를 칠하고, 그 줄이 화면 밖이면 보이게 한다 */
  followProgress(f) {
    this.followAt = f;
    const fs = this.followSpan;
    if (!fs || fs.key !== this.followKey || !voice.speakFollow()) return;
    let range = null;
    try { range = wordWindow(fs.span, fs.raw, fs.say, f); } catch { /* 글자 층이 다시 그려졌다 */ }
    if (!range) return;
    const k = `${range.startContainer.data?.length}:${range.startOffset}:${range.endOffset}`;
    if (this.followWordKey === k) return;
    this.followWordKey = k;
    try { globalThis.CSS?.highlights?.set("folane-speak", new Highlight(range)); } catch { /* 칠하기를 못 하는 웹뷰 */ }
    const r = range.getBoundingClientRect(), h = this.container?.getBoundingClientRect();
    if (h && r.height && (r.top < h.top + 40 || r.bottom > h.bottom - 40)) range.startContainer.parentElement?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  /** 툴바 스피커 단추의 메뉴(1.18) */
  /** 툴바에서 뺀 분류 탭 단추 [{ id, label }](이 화면에 실제로 있는 것만) */
  hiddenRibbon() {
    if (!this.ribbon) return [];
    const names = new Map(ribbonCatalog(this).flatMap((t) => t.items.map((it) => [it.id, it.label])));
    return [...hiddenTabItems(), ...ribbonHidden().filter((id) => names.has(id)).map((id) => ({ id, label: names.get(id) }))];
  }

  speakMenu(event) {
    const i = this.viewer.currentPageNumber ?? 1;
    popMenu(event, [
      { label: `이 쪽(${i}쪽) 읽기`, run: () => this.speakPage() },
      { label: `${i}쪽부터 끝까지 읽기`, run: () => this.speakDocument() },
      { label: "읽을 범위 고르기…", run: () => this.openSpeakRange() },
      // 1.38.7: ⋯ › 도구에만 있던 것을 소리로 읽기 메뉴로(⋯에서 툴바와 겹치는 묶음을 뺐다)
      ...(window.yeobaek.ai?.speechSettings ? [{ label: "읽은 소리를 파일로 저장…", run: () => this.saveSpeech() }] : []),
      { sep: true },
      { label: `${voice.speakFollow() ? "✓ " : ""}읽는 곳 따라가기(문서에 칠하기)`, run: () => { voice.setSpeakFollow(!voice.speakFollow()); this.toast(voice.speakFollow() ? "읽는 문장을 문서에 칠하며 따라갑니다" : "문서에 칠하지 않고 소리만 읽습니다"); } },
    ]);
  }

  /** a~b쪽(1부터)의 본문을 이어 붙인다(파일로 저장할 때) */
  async rangeText(a, b) {
    const parts = [];
    for (let i = a - 1; i < b; i++) parts.push(await this.readablePageText(i));
    return parts.join("\n\n");
  }

  async speakRange(a, b) {
    const label = a === b ? `${a}쪽` : `${a}–${b}쪽`;
    if (!voice.speak(await this.rangeSegments(a, b), label)) this.toast("고른 쪽에는 읽을 글이 없습니다. 스캔한 쪽이면 먼저 글자 인식을 하십시오.");
  }

  /**
   * 읽을 범위 고르기(1.18, 사용자 요청 “음성으로 읽어 주는 거 범위 선택할 수 있게”).
   * 쪽 범위를 정해 소리로 읽거나 소리 파일로 저장한다.
   */
  openSpeakRange() {
    if (!this.pdf) return;
    const total = this.pdf.numPages;
    const current = this.viewer.currentPageNumber ?? 1;
    const num = (value, label) => el("input.tr-num", { type: "number", min: "1", max: String(total), value: String(value), "aria-label": label });
    const from = num(current, "시작 쪽");
    const to = num(Math.min(total, current + 4), "끝 쪽");
    const scope = (value, label, checked) => el("label.tr-radio", {}, el("input", { type: "radio", name: "sp-scope", value, checked }), label);
    const range = () => {
      const mode = overlay.querySelector("input[name=sp-scope]:checked")?.value ?? "range";
      if (mode === "page") return [current, current];
      if (mode === "rest") return [current, total];
      if (mode === "all") return [1, total];
      const a = Math.max(1, Math.min(total, Number(from.value) || 1));
      return [a, Math.max(a, Math.min(total, Number(to.value) || a))];
    };
    const close = () => overlay.remove();
    const go = async (save) => {
      const [a, b] = range();
      close();
      if (!save) { this.speakRange(a, b); return; }
      const label = a === b ? `${a}쪽` : `${a}–${b}쪽`;
      this.toast(`${label}의 글을 모으는 중…`, 2000);
      await this.saveSpeech(await this.rangeText(a, b), `${this.doc.name.replace(/\.pdf$/i, "")} ${label} 읽기`);
    };
    const overlay = el("div.sig-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
      el("div.sig-dialog.tr-dialog.flyout", { role: "dialog", "aria-label": "읽을 범위" },
        el("h3", { text: "읽을 범위" }),
        el("p.sig-lead", { text: "고른 쪽의 본문을 소리로 읽거나 소리 파일로 만듭니다. 쪽수·머리말·각주·서지 줄은 건너뜁니다." }),
        el("div.tr-row.sp-scopes", {},
          scope("page", `이 쪽(${current}쪽)`, false), scope("rest", `${current}쪽부터 끝까지`, false), scope("all", `문서 전체 ${total}쪽`, false),
          el("label.tr-radio", {}, el("input", { type: "radio", name: "sp-scope", value: "range", checked: true }), from, "–", to, "쪽")),
        el("div.sig-row.end", {},
          el("button.btn", { type: "button", text: "취소", onclick: close }),
          el("button.btn", { type: "button", text: "파일로 저장…", onclick: () => go(true) }),
          el("button.btn.primary", { type: "button", text: "소리로 읽기", onclick: () => go(false) }))));
    for (const input of [from, to]) input.addEventListener("focus", () => { overlay.querySelector("input[value=range]").checked = true; });
    this.root.append(overlay);
    overlay.querySelector(".btn.primary").focus();
  }

  /**
   * PDF 용량 줄이기(2026-11-03, 사용자 요청 “Adobe처럼 PDF 압축”): 표시를 넣은 지금 문서에서 큰 그림만 줄여 새 PDF로 저장한다.
   * 글자·표시는 그대로라 찾기·밑줄은 그대로 된다. 원본 파일은 바꾸지 않는다.
   */
  openCompress() {
    if (this.docMismatch) { this.toast("문서를 닫았다가 다시 여십시오"); return; }
    if (!this.pdf || !window.yeobaek.compressPdf) return;
    // 2026-11-03 사용자 요청 “얼마나 압축돼 얼마나 줄었는지 보이게, 진행 바로 인터랙티브하게”: 열면 바로 줄여 보고, 단계를 바꾸면 다시 계산해
    // 전·후 크기 막대와 줄어든 비율을 보여 준 뒤 저장한다. 계산한 결과는 저장할 때 그대로 쓴다
    const mb = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)}MB` : `${(n / 1024).toFixed(n < 10240 ? 1 : 0)}KB`);
    const marks = () => this.marks.map((m) => ({ ...m }));
    let level = "normal", result = null, busy = false, first = true, closed = false;
    const close = () => { closed = true; overlay.remove(); this.compressProgress = null; };
    const card = (value, label, sub) => el(`button.cp-level${value === level ? ".on" : ""}`, { type: "button", "data-v": value, "aria-pressed": String(value === level), onclick: () => {
      if (busy || value === level) return;
      level = value;
      for (const b of levels.children) { const on = b.dataset.v === value; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
      run();
    } }, el("b", { text: label }), el("span", { text: sub }));
    const levels = el("div.cp-levels", {}, card("normal", "보통", "화면·인쇄 둘 다 무난합니다"), card("small", "작게", "화면용, 더 많이 줄입니다"));
    const beforeBar = el("div.cp-bar.before"), afterBar = el("div.cp-bar.after");
    const beforeVal = el("span.cp-val", { text: "…" }), afterVal = el("span.cp-val", { text: "…" });
    const pct = el("div.cp-pct", { text: "" });
    const gauge = el("div.cp-gauge", {},
      el("div.cp-line", {}, el("span.cp-name", { text: "지금" }), el("div.cp-track", {}, beforeBar), beforeVal),
      el("div.cp-line", {}, el("span.cp-name", { text: "줄인 뒤" }), el("div.cp-track", {}, afterBar), afterVal));
    const progFill = el("div.cp-prog-fill");
    const prog = el("div.cp-prog.indeterminate", { role: "progressbar", "aria-label": "줄이는 중" }, progFill);
    const status = el("p.cp-status", { text: "그림을 살펴보는 중…" });
    this.compressProgress = (k, n) => {
      prog.classList.remove("indeterminate");
      progFill.style.width = `${Math.round((k / n) * 100)}%`;
      prog.setAttribute("aria-valuenow", String(Math.round((k / n) * 100)));
      status.textContent = k < n ? `그림 ${k + 1}/${n}개를 줄이는 중…` : "새 PDF로 묶는 중…";
    };
    const countTo = (to) => {
      const from = Number(pct.dataset.v || 0), t0 = performance.now();
      const step = (t) => {
        const p = Math.min(1, (t - t0) / 600), v = Math.round(from + (to - from) * (1 - (1 - p) ** 3));
        pct.dataset.v = String(v);
        pct.textContent = v > 0 ? `−${v}%` : "그대로";
        if (p < 1 && !closed) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const run = async () => {
      busy = true; result = null;
      save.disabled = true;
      overlay.classList.add("busy");
      prog.hidden = false; prog.classList.add("indeterminate"); progFill.style.width = "0%";
      status.textContent = "그림을 살펴보는 중…";
      afterBar.style.width = "0%"; afterVal.textContent = "…";
      try {
        if (!(await this.settled())) throw new Error("문서를 닫았다가 다시 여십시오");
        const r = await window.yeobaek.compressPdf(marks(), level, { preview: true, fresh: first });
        first = false;
        if (closed) return;
        if (!r?.ok) { status.textContent = r?.error || "줄이지 못했습니다"; return; }
        result = r;
        beforeVal.textContent = mb(r.before);
        afterVal.textContent = mb(r.after);
        beforeBar.style.width = "100%";
        requestAnimationFrame(() => { afterBar.style.width = `${Math.max(2, (r.after / r.before) * 100)}%`; });
        const saved = Math.max(0, Math.round((1 - r.after / r.before) * 100));
        countTo(saved);
        overlay.classList.toggle("nochange", r.after >= r.before);
        status.textContent = r.after < r.before
          ? `${mb(r.before - r.after)} 줄었습니다 · ${r.changed ? `그림 ${r.images}개 가운데 ${r.changed}개를 줄였고` : "그림은 그대로 두고 파일 안 짜임만 정리했고"}, 글자와 표시는 그대로입니다`
          : r.images ? "그림이 이미 충분히 작아서 더 줄일 게 없습니다" : "줄일 그림이 없는 문서입니다(글자만 있으면 이미 가볍습니다)";
        save.disabled = false;
      } catch (err) {
        status.textContent = String(err.message || err);
      } finally {
        busy = false;
        prog.hidden = true;
        overlay.classList.remove("busy");
      }
    };
    const save = el("button.btn.primary", { type: "button", text: "저장…", disabled: true, onclick: async () => {
      if (!result) return;
      save.disabled = true;
      status.textContent = "저장할 곳을 고르는 중…";
      const r = (await this.settled())
        ? await window.yeobaek.compressPdf(marks(), level).catch((e) => ({ ok: false, error: String(e.message || e) }))
        : { ok: false, error: "문서를 닫았다가 다시 여십시오" };
      if (r?.ok) {
        close();
        this.toast(r.after < r.before ? `${mb(r.before)} → ${mb(r.after)} (${Math.round((1 - r.after / r.before) * 100)}% 작게) · ${r.name}에 저장했습니다` : `크기는 그대로입니다 · ${r.name}에 저장했습니다`, 6000);
      } else if (r?.canceled) { status.textContent = "저장을 그만뒀습니다. 다시 ‘저장…’을 누르면 됩니다"; save.disabled = false; }
      else { status.textContent = r?.error || "저장하지 못했습니다"; save.disabled = false; }
    } });
    const overlay = el("div.sig-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
      el("div.sig-dialog.tr-dialog.flyout.cp-dialog", { role: "dialog", "aria-label": "PDF 용량 줄이기" },
        el("div.cp-head", {}, el("h3", { text: "PDF 용량 줄이기" }), pct),
        el("p.sig-lead", { text: "스캔한 쪽·사진 같은 큰 그림만 줄입니다. 글자·밑줄·메모는 그대로이고, 원본은 두고 ‘이름 (압축).pdf’로 따로 저장합니다." }),
        levels, gauge, prog, status,
        el("div.sig-row.end", {}, el("button.btn", { type: "button", text: "닫기", onclick: close }), save)));
    this.root.append(overlay);
    window.yeobaek.docSize?.().then((n) => { if (n && !result) { beforeVal.textContent = mb(n); beforeBar.style.width = "100%"; } }).catch(() => {});
    run();
  }

  /**
   * 읽은 소리를 WAV 파일로(지금 읽는 글, 없으면 이 쪽).
   * 무료 AI 목소리를 골라 두었으면 저장할 곳을 먼저 고르고 이 기기 안에서 만든다. 못 만들면 같은 곳에 기기 목소리로 저장한다
   */
  async saveSpeech(text = null, name = null) {
    const i = (this.viewer.currentPageNumber ?? 1) - 1;
    const body = text ?? (voice.speechState().label ? voice.speechState().text : voice.cleanForSpeech(await this.readablePageText(i)));
    if (!String(body || "").trim()) { this.toast("읽을 글이 없습니다"); return null; }
    const fileName = name ?? `${this.doc.name.replace(/\.pdf$/i, "")} ${i + 1}쪽 읽기`;
    const engine = await voice.currentEngine();
    let r;
    if (engine.engine === "free") {
      // 데스크톱은 저장할 곳을 먼저 고른다(만든 뒤에 고르기를 취소하면 몇 분 만든 것이 버려지므로). 휴대폰·웹은 만든 뒤 고른다
      const pick = window.yeobaek.chooseSpeechFile ? await window.yeobaek.chooseSpeechFile(fileName) : { ok: true, token: null };
      if (!pick?.ok) return pick ?? { ok: false, canceled: true };
      this.toast("무료 AI 목소리로 소리 파일을 만드는 중입니다. 글이 길면 몇 분 걸립니다", 6000);
      let fellBack = null, made = null;
      try {
        const { freeVoice, voiceLabel } = await import("./lib/freevoice.js");
        made = await freeVoice.synthesize(body, { voice: engine.voice, onPiece: (k, n) => { if (n > 2 && k > 0) this.toast(`무료 AI 목소리로 만드는 중… ${k + 1}/${n}`, 4000); } });
        r = await window.yeobaek.saveSpeech(body, fileName, { token: pick.token, wav: new Uint8Array(made.wav), voice: `무료 AI 목소리 · ${voiceLabel(engine.voice)}` });
      } catch (err) {
        fellBack = err?.message ?? String(err);
      }
      if (!made) r = await window.yeobaek.saveSpeech(body, fileName, { token: pick.token, fellBack });
    } else {
      this.toast("읽은 소리를 파일로 저장하는 중…", 6000);
      r = await window.yeobaek.saveSpeech(body, fileName);
    }
    if (r.canceled) return r;
    if (!r.ok) { this.toast(r.error); return r; }
    this.toast(r.ai ? "무료 AI 목소리로 저장했습니다" : r.fellBack ? `무료 AI 목소리로 만들지 못해 기기 목소리로 저장했습니다 · ${r.fellBack}` : "소리 파일로 저장했습니다", r.fellBack ? 6000 : 3200);
    if (!this.info.selftest) window.yeobaek.revealFile(r.path);
    return r;
  }

  /** 소리로 읽는 동안 위쪽에 뜨는 막대 */
  renderSpeaking(s) {
    this.speakButton?.classList.toggle("on", !!s.label);
    this.speakEl?.remove();
    this.speakEl = null;
    if (!s.label) return;
    this.speakEl = el("div.banner.speak-banner.flyout", {},
      iconEl("speaker"),
      el("div.t1", { text: `${s.label} 읽는 중${s.paused ? " (잠깐 멈춤)" : ""}` }),
      el("button.btn.small", { type: "button", text: s.paused ? "이어 읽기" : "잠깐 멈추기", onclick: () => voice.pauseOrResume() }),
      el("button.btn.small", { type: "button", text: "끝내기", onclick: () => voice.stopSpeaking() }),
      // 읽기 속도(2026-11-04): 누를 때마다 1 → 1.2 → … → 2 → 1배
      el("button.btn.small.speak-rate", { type: "button", title: "읽기 속도 · 누를 때마다 0.2배씩 빨라집니다(2배 다음은 1배)", "aria-label": `읽기 속도 ${voice.speakRate()}배`,
        text: `${voice.speakRate().toFixed(1)}×`, onclick: () => { const r = voice.RATES; voice.setSpeakRate(r[(r.indexOf(voice.speakRate()) + 1) % r.length]); } }),
      el("button.btn.small.speak-follow", { type: "button", "aria-pressed": String(voice.speakFollow()), title: "읽는 곳 따라가기 · 켜면 지금 읽는 문장을 문서에 칠하고 그 쪽으로 넘깁니다",
        text: voice.speakFollow() ? "따라가기 켬" : "따라가기 끔", onclick: () => voice.setSpeakFollow(!voice.speakFollow()) }),
      el("button.btn.small", { type: "button", text: "파일로 저장…", onclick: () => this.saveSpeech(s.text, `${this.doc.name.replace(/\.pdf$/i, "")} ${s.label}`) }));
    this.floatLayer.append(this.speakEl);
  }

  async barTranslate() {
    if (!this.bar) return;
    const sel = this.bar;
    let id = sel.id;
    if (sel.type === "text") id = this.applyMarkup("underline", sel).id;
    this.hideBar();
    this.clearSelection();
    if (sel.type === "text") await this.fixMarkText(id, sel);
    this.aiTranslate(id);
  }

  /** 번역본에서 고른 글(또는 표시)의 원문 문장을 보여 준다(1.22) */
  async barSource() {
    if (!this.bar || !(this.trMap || this.trOld)) return;
    const sel = this.bar;
    const m = sel.type === "mark" ? this.mark(sel.id) : null;
    const ctx = { sel, parts: m ? m.parts : sel.parts, text: m ? (m.text || "") : sel.text };
    // 카드는 고른 글 바로 아래(자리가 없으면 위)에 둔다. 막대 자리에 두면 고른 글을 가린다
    ctx.anchor = this.barRect() ?? this.barEl?.getBoundingClientRect() ?? null;
    this.hideBar();
    if (!this.trMap && this.trOld && !(await this.rebuildTrMap(false))) { this.showSourceMissing(ctx); return; }
    this.openSource(ctx);
  }

  openSource(ctx) {
    const found = sourceFor(this.trMap, ctx.parts, ctx.text);
    if (!found.length) { this.toast("이 부분의 원문을 찾지 못했습니다. 번역된 문단 안의 글을 고르십시오."); return; }
    this.showSourceCard(found, ctx.anchor, ctx.sel);
  }

  /** 옛 번역본: 원서를 못 찾았을 때. ‘원서 고르기’로 직접 고르게 한다 */
  showSourceMissing(ctx) {
    this.closeSourceCard();
    const name = this.trOld?.name || "원서";
    const msg = el("p.src-note", { text: `1.22.0 전에 만든 번역본이라 원문 짝이 없습니다. 원서 ‘${name}’를 번역본 폴더·라이브러리에서 찾지 못했습니다. 원서를 한 번 골라 주면 짝을 만들어 이 번역본에 저장하고, 다음부터는 원서 없이도 됩니다.` });
    const pick = el("button.btn", { type: "button", onclick: async () => {
      pick.disabled = true;
      pick.textContent = "원서를 읽는 중…";
      const ok = await this.rebuildTrMap(true);
      if (ok) { this.closeSourceCard(); this.openSource(ctx); return; }
      pick.disabled = false;
      pick.replaceChildren(iconEl("open"), "원서 고르기…");
    } }, iconEl("open"), "원서 고르기…");
    const card = el("div.src-card.flyout", { role: "dialog", "aria-label": "원문", tabindex: "-1" },
      el("div.src-head", {}, el("strong", { text: "원문" }), el("span.src-sub", { text: "원서가 필요합니다" }), iconButton("close", "닫기 (Esc)", () => this.closeSourceCard())),
      msg, el("div.src-actions", {}, pick));
    let moved = this.placeSourceCard(card, ctx.anchor).moved;
    this.wireSourceCard(card, () => moved, (v) => { moved = v; });
  }

  /**
   * 옛 번역본의 원문 짝을 원서로 다시 만든다(1.22.1). pick이면 고르는 창, 아니면 가까운 곳에서 찾는다.
   * 원서 글줄을 번역할 때처럼 문단으로 묶고(translate.js groupOriginal), 번역본 같은 쪽의 글줄을 그 문단 자리에 나눠 담는다.
   * 만든 짝은 번역본 정보 칸(YBTrMap)에 넣어 저장한다 → 다음부터는 원서가 없어도 된다.
   */
  async rebuildTrMap(pick) {
    const old = this.trOld;
    if (!old || !this.pdf) return false;
    const n = this.pdf.numPages;
    const listed = String(old.pages || "").split(",").map((x) => parseInt(x, 10) - 1).filter((x) => x >= 0);
    const orig = listed.length === n ? listed : Array.from({ length: n }, (_, k) => k);
    const got = await window.yeobaek.trmap.original(old.name, pick, orig).catch(() => null);
    if (!got) return false;
    if (got.error) { this.toast(got.error, 5000); return false; }
    let task = null;
    try {
      task = pdfjsLib.getDocument({ data: got.bytes.slice(0), ...PDF_RESOURCES });
      const odoc = await task.promise;
      const linesOf = async (doc, i) => linesFromItems((await (await doc.getPage(i + 1)).getTextContent()).items, { sup: true });
      const origLines = [];
      for (let k = 0; k < n; k++) origLines.push({ index: orig[k], lines: await linesOf(odoc, orig[k]) });
      const grouped = await window.yeobaek.trmap.group(origLines, old.to);
      if (!grouped) return false;
      const pages = {};
      let count = 0;
      for (let k = 0; k < n; k++) {
        const blocks = grouped[k]?.blocks || [];
        if (!blocks.length) continue;
        // 번역본에 그대로 남은 원문 줄(번역하지 않은 숫자·그림 글자)은 빼고 담는다
        const keep = new Set(origLines[k].lines.map((l) => `${Math.round(l.x0)}:${Math.round(l.y0)}:${l.text}`));
        const lines = (await linesOf(this.pdf, k)).filter((l) => !keep.has(`${Math.round(l.x0)}:${Math.round(l.y0)}:${l.text}`));
        const texts = assignLines(blocks, lines);
        const list = blocks.map((b, j) => [...b.rect.map((v) => Math.round(v * 10) / 10), b.text, texts[j]]).filter((b) => b[5]);
        if (list.length) { pages[k] = list; count += list.length; }
      }
      if (!count) { this.toast("원서와 번역본에서 짝지을 문단을 찾지 못했습니다"); return false; }
      const json = JSON.stringify({ v: 1, from: null, to: old.to, source: old.name, rebuilt: true, pages });
      this.trMap = parseTrMap(json);
      this.trOld = null;
      const stored = await window.yeobaek.trmap.store(json);
      if (stored?.ok) { this.status = "편집됨"; this.updateTitle(); this.save(); }
      this.toast(`원서 ‘${got.name}’로 원문 짝 ${count}개를 만들어 이 번역본에 저장했습니다`, 4000);
      return !!this.trMap;
    } catch (err) {
      this.toast(`원서를 읽지 못했습니다: ${err.message || err}`, 5000);
      return false;
    } finally {
      task?.destroy?.()?.catch?.(() => {});
    }
  }

  showSourceCard(found, anchor, sel) {
    this.closeSourceCard();
    const body = el("div.src-body");
    const sub = el("span.src-sub");
    const note = (r) => r.aiNone ? "고른 번역 구절은 원문에 바로 맞는 곳이 없습니다. 번역할 때 덧붙인 말일 수 있습니다." : null;
    const render = () => {
      body.replaceChildren();
      for (const r of found) {
        const p = el("p.src-para", { lang: this.trMap?.from || "" });
        const guess = r.missing?.length || r.aiNone;
        for (const run of markedRuns(r.source, r.whole ? [] : r.marks, r.focus || [])) {
          p.append(run.hi === 2 ? el(guess ? "mark.src-guess" : "mark.src-focus", { text: run.t }) : run.hi === 1 ? el("mark.src-sent", { text: run.t }) : document.createTextNode(run.t));
        }
        body.append(p);
      }
      // 고른 번역 글에 원문에 없는 낱말이 있으면 알린다. 짚은 자리는 맞는 짝이 아니라 같은 자리 짐작이라 점선으로
      const missing = [...new Set(found.flatMap((r) => r.missing || []))];
      const warns = [missing.length ? `${missing.map((w) => `‘${w}’`).join(", ")}라는 말이 원문에 없습니다. 번역이 원문과 다르게 옮긴 곳일 수 있습니다.` : null, ...found.map(note)].filter(Boolean);
      if (warns.length) body.prepend(el("p.src-warn", { role: "note", text: `${[...new Set(warns)].join(" ")}${found.some((r) => r.focus?.length) ? " 점선은 원문에서 같은 자리입니다." : ""}` }));
      const focused = found.some((r) => r.focus?.length);
      const ai = found.some((r) => r.aiChecked);
      sub.textContent = (found.length > 1 ? `문단 ${found.length}개 · ` : "") + (this.aligning ? "AI가 원문 구절을 확인하는 중…" : missing.length ? "원문에 없는 말이 있습니다" : ai ? "AI가 짚은 원문 구절입니다" : focused ? "고른 부분은 진하게, 그 문장은 옅게" : "짚은 문장은 노랗게");
    };
    render();
    const close = () => this.closeSourceCard();
    const copyBtn = el("button.btn", { type: "button", onclick: () => { navigator.clipboard.writeText(sourceQuote(found)); copyBtn.textContent = "복사했습니다"; } }, iconEl("copy"), "원문 복사");
    const memoBtn = el("button.btn", { type: "button", onclick: () => { close(); this.sourceToMemo(sel, sourceQuote(found)); } }, iconEl("memo"), "메모에 남기기");
    // AI로 다시 짚기(1.24): 앱이 덜 믿을 만하면 저절로, 아니면 이 단추로
    const aiBtn = el("button.btn", { type: "button", hidden: true, title: "연결한 AI에게 고른 번역에 맞는 원문 구절만 물어봅니다. 원문에 실제로 있는 글만 표시합니다", onclick: () => this.alignWithAI(found, render, aiBtn, true) }, "AI로 다시 짚기");
    const card = el("div.src-card.flyout", { role: "dialog", "aria-label": "원문", tabindex: "-1" },
      el("div.src-head", {}, el("strong", { text: "원문" }), sub, iconButton("close", "닫기 (Esc)", close)),
      body,
      el("div.src-actions", {}, copyBtn, memoBtn, aiBtn));
    const { moved: wasMoved } = this.placeSourceCard(card, anchor);
    let moved = wasMoved;
    this.wireSourceCard(card, () => moved, (v) => { moved = v; });
    this.alignWithAI(found, render, aiBtn, false);
  }

  /**
   * AI로 원문 구절 짚기(1.24, 사용자 “원문 대조가 아직 그 원문만 찾아주지 않는다. AI로 검증하든지”).
   * force가 아니면 앱이 덜 믿을 만한 결과(confident=false)만 묻는다. AI 답은 원문에 실제로 있는 글일 때만 쓰고(verifySubstring), 같은 구절은 다시 묻지 않는다
   */
  async alignWithAI(found, render, button, force) {
    if (this.docMismatch) { this.toast("문서를 닫았다가 다시 여십시오"); return; }
    const status = await window.yeobaek.ai.status().catch(() => null);
    if (!status?.ready) return;
    const card = this.sourceCard?.card;
    button.hidden = false;
    const todo = found.filter((r) => r.trRange && (force || !r.confident) && !r.aiChecked);
    if (!todo.length) return;
    this.alignCache ??= new Map();
    this.aligning = true;
    button.disabled = true;
    render();
    const my = (this.alignSeq = (this.alignSeq ?? 0) + 1);
    for (const r of todo) {
      const key = `${r.source.length}:${r.source.slice(0, 40)}:${r.trRange.join("-")}`;
      let got = this.alignCache.get(key);
      if (this.docMismatch) { this.aligning = false; button.disabled = false; if (this.sourceCard?.card === card) render(); return; }
      if (got === undefined) {
        const res = await Promise.race([
          window.yeobaek.ai.ask(`align-${Date.now()}-${my}`, { kind: "align", prompt: alignPrompt(r), messages: [] }),
          new Promise((ok) => setTimeout(() => ok(null), 45000)),
        ]).catch(() => null);
        got = res?.ok ? verifySubstring(r.source, res.value?.text) : null;
        if (got) this.alignCache.set(key, got);
      }
      if (my !== this.alignSeq) return;
      if (this.sourceCard?.card !== card) { this.aligning = false; return; }
      if (got === "none") { r.aiNone = true; r.aiChecked = true; }
      else if (got) { r.focus = got; r.marks = r.marks.length ? r.marks : got; r.aiChecked = true; }
    }
    this.aligning = false;
    button.disabled = false;
    if (this.sourceCard?.card === card) render();
  }

  /** 카드를 고른 글 아래(자리가 없으면 위)에, 옮겨 둔 적이 있으면 그 자리·크기로 놓는다 */
  placeSourceCard(card, anchor) {
    if (!card.isConnected) document.body.append(card);
    if (!this.sourceCard || this.sourceCard.card !== card) {
      if (this.sourceCard) this.closeSourceCard();
      this.sourceCard = { card, off: () => {} };
    }
    const w = Math.min(440, window.innerWidth - 24);
    card.style.width = `${w}px`;
    const a = anchor ?? { left: window.innerWidth / 2 - w / 2, top: 80, bottom: 80 };
    const left = Math.min(Math.max(12, a.left), window.innerWidth - w - 12);
    const cap = Math.min(window.innerHeight * 0.6, 520);
    if (card.offsetHeight > cap) card.style.height = `${cap}px`;
    const h = card.offsetHeight;
    const top = a.bottom + 8 + h < window.innerHeight - 12 ? a.bottom + 8 : Math.max(12, a.top - 8 - h);
    // 한 번 옮겨 둔 카드는 다음 원문도 그 자리·크기로 연다(번역문과 나란히 두고 이어 보기)
    const keep = this.sourceCardPlace;
    card.style.left = `${keep ? keep.left : left}px`;
    card.style.top = `${keep ? keep.top : top}px`;
    if (keep?.width) { card.style.width = `${keep.width}px`; card.style.height = `${keep.height}px`; }
    if (keep) card.classList.add("pinned");
    return { moved: !!keep };
  }

  /** 머리 끌기·Esc·밖 누르기·문서 넘기기 */
  wireSourceCard(card, isMoved, setMoved) {
    const close = () => this.closeSourceCard();
    // 머리를 끌어 옮긴다(2026-11-11 사용자 “원문이랑 번역문 비교해서 보고 싶을 수 있잖아”). 옮긴 뒤에는 문서를 넘기거나 밖을 눌러도 떠 있다
    const head = card.querySelector(".src-head");
    head.title = "끌어서 옮기기";
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      const sx = e.clientX - card.offsetLeft, sy = e.clientY - card.offsetTop;
      head.setPointerCapture(e.pointerId);
      const move = (ev) => {
        setMoved(true);
        card.classList.add("pinned");
        card.style.left = `${Math.min(Math.max(4 - card.offsetWidth + 80, ev.clientX - sx), window.innerWidth - 80)}px`;
        card.style.top = `${Math.min(Math.max(4, ev.clientY - sy), window.innerHeight - 40)}px`;
      };
      const up = () => { if (isMoved()) this.sourceCardPlace = { left: card.offsetLeft, top: card.offsetTop, width: card.offsetWidth, height: card.offsetHeight }; head.removeEventListener("pointermove", move); head.removeEventListener("pointerup", up); head.removeEventListener("pointercancel", up); };
      head.addEventListener("pointermove", move);
      head.addEventListener("pointerup", up);
      head.addEventListener("pointercancel", up);
    });
    const onKey = (e) => { if (e.key === "Escape" && (!isMoved() || card.contains(document.activeElement))) { e.preventDefault(); close(); } };
    const onDown = (e) => { if (!isMoved() && !card.contains(e.target) && !e.target.closest?.(".selbar")) close(); };
    const onScroll = () => { if (!isMoved()) close(); };
    document.addEventListener("keydown", onKey, true);
    setTimeout(() => document.addEventListener("pointerdown", onDown, true), 0);
    this.container.addEventListener("scroll", onScroll, { passive: true });
    this.sourceCard = { card, off: () => { document.removeEventListener("keydown", onKey, true); document.removeEventListener("pointerdown", onDown, true); this.container.removeEventListener("scroll", onScroll); } };
    card.focus({ preventScroll: true });
    this.emitGuide("source:shown");
  }

  closeSourceCard() {
    if (!this.sourceCard) return;
    // 옮겨 둔 카드의 크기도 기억한다(가장자리를 끌어 늘린 것)
    const c = this.sourceCard.card;
    if (this.sourceCardPlace) this.sourceCardPlace = { left: c.offsetLeft, top: c.offsetTop, width: c.offsetWidth, height: c.offsetHeight };
    this.sourceCard.off();
    this.sourceCard.card.remove();
    this.sourceCard = null;
  }

  /** 원문을 밑줄 메모로 남긴다. 고른 글이면 밑줄을 긋고, 이미 있는 표시면 그 메모 끝에 붙인다 */
  sourceToMemo(sel, quote) {
    const line = `원문: ${quote}`;
    let id;
    if (sel.type === "text") {
      const m = this.applyMarkup("underline", sel);
      this.clearSelection();
      this.fixMarkText(m.id, sel);
      id = m.id;
      this.memoChanged(id, line);
    } else {
      const m = this.mark(sel.id);
      if (!m) return;
      id = m.id;
      if (!(m.memo || "").includes(line)) this.memoChanged(id, m.memo ? `${m.memo}\n${line}` : line);
    }
    this.rail.render();
    this.toast("원문을 메모에 남겼습니다");
  }

  /** 고른 글(또는 표시의 글)로 복습 카드 만들기(1.39) */
  async barCard() {
    const bar = this.bar;
    if (!bar) return;
    const m = bar.type === "mark" ? this.mark(bar.id) : null;
    const page = m ? (PAGED.has(m.kind) ? m.page : m.parts?.[0]?.page) ?? 0 : bar.parts?.[0]?.page ?? 0;
    this.hideBar();
    this.clearSelection();
    const known = m ? m.text ?? "" : bar.text, parts = m ? m.parts : bar.parts;
    const dlg = openCardEditor({ ...(await this.cardText(known, parts, page)), doc: this.doc.name, page, toast: (...a) => this.toast(...a) });
    // 글자 층이 깨진 PDF면 화면에 보이는 글로 바꾼다(1.19.2와 같다). 쪽 글자 인식이 화면을 붙잡으므로 창을 먼저 띄운다
    if (!m && this.brokenLayer !== false) setTimeout(() => this.screenText(bar).then(async (t) => { if (t && t !== known) dlg.refill(await this.cardText(t, parts, page)); }).catch(() => {}), 400);
  }
  /** 카드에 담을 글: 고른 말, 그 말이 든 문장, 문장 안의 자리. 같은 말이 여러 번 나오는 쪽에서는 고른 바로 그 자리의 문장 */
  async cardText(text, parts, page) {
    const part = parts?.[0], CN = globalThis.FolaneCiteNote, S = globalThis.FolaneStudy;
    await this.pageText(page).catch(() => "");
    const raw = this.pageTextNow(page) ?? "", flat = cleanText(CN?.joinLines ? CN.joinLines(raw, raw) : raw);
    const hit = S.locate(flat, text, await this.lettersBefore(part));
    if (!hit) return { text, quote: "" };
    const [a, b] = S.sentenceAt(flat, hit.at, hit.length);
    return { text: flat.slice(hit.at, hit.at + hit.length), quote: flat.slice(a, b), at: hit.at - a };
  }
  /** 고른 자리 앞에 놓인 글자 수(빈칸은 세지 않음). 모르면 -1 */
  async lettersBefore(part) {
    const r = part?.rects?.[0], geo = r ? await this.loadTextGeo(part.page)?.catch?.(() => null) : null;
    if (!geo) return -1;
    const x = r[0] + 0.5, y = (r[1] + r[3]) / 2;
    let n = 0;
    for (const g of geo) {
      if (!g) continue;
      const len = g.str.replace(/\s+/g, "").length, [x0, y0, x1, y1] = g.box;
      if (y > y0 && y < y1 && x >= x0 - 1 && x <= x1 + 1) return n + Math.round((len * (x - x0)) / (x1 - x0 || 1));
      n += len;
    }
    return -1;
  }

  barMemo() {
    if (!this.bar) return;
    if (this.bar.type === "text") {
      const sel = this.bar;
      const m = this.applyMarkup("highlight", sel);
      this.hideBar();
      this.clearSelection();
      this.beginMemo(m.id);
      this.fixMarkText(m.id, sel);
    } else {
      const id = this.bar.id;
      this.hideBar();
      this.beginMemo(id);
    }
  }

  /** 고른 글(또는 고른 표시)에 메모를 달고 바로 녹음한다(1.14.3, 휴대폰에서 녹음을 찾기 어렵다는 말에) */
  barVoice() {
    if (!this.bar) return;
    let id = this.bar.id;
    if (this.bar.type === "text") { const sel = this.bar; id = this.applyMarkup("highlight", sel).id; this.clearSelection(); this.fixMarkText(id, sel); }
    this.hideBar();
    this.startRecording(id, false);
  }

  /** 지금 보는 쪽에 메모 쪽지를 붙이고 바로 녹음(dictate면 받아쓰기까지) — ⋯ 메뉴·도구 메뉴에서 부른다 */
  voiceNoteHere(dictate) {
    const s = this.stage.getBoundingClientRect();
    const x = s.left + s.width / 2, y = s.top + Math.min(s.height / 3, 180);
    let page = this.pageAt(x, y, true);
    if (page < 0) page = Math.max(0, (this.viewer.currentPageNumber || 1) - 1);
    const r = this.viewer.getPageView(page)?.div?.getBoundingClientRect();
    const px = r ? Math.min(Math.max(x, r.left + 24), r.right - 24) : x;
    const py = r ? Math.min(Math.max(y, r.top + 24), r.bottom - 24) : y;
    const m = this.addMark({
      id: uuid(), kind: "note", color: colorByKey(this.colorKey).base, text: null, memo: "", lookup: null,
      parts: [], paths: [], width: 2, page, point: this.clientToPdf(page, px, py),
    });
    this.startRecording(m.id, !!dictate);
  }

  /** 두 손가락을 대면 하던 긋기·지우기를 버린다(쪽 옮기기·확대로 넘어간다, 안드로이드 touch.js) */
  cancelGesture() {
    if (!this.stroke && !this.erasing) return;
    this.stroke = null;
    this.preview = null;
    this.erasing = null;
    this.drawAll();
  }

  barLookup() {
    if (!this.bar) return;
    if (this.bar.type === "text") {
      const sel = this.bar;
      const m = this.applyMarkup("underline", sel);
      this.hideBar();
      this.clearSelection();
      this.fixMarkText(m.id, sel).then(() => this.lookup(m.id));
    } else {
      const id = this.bar.id;
      this.hideBar();
      this.lookup(id);
    }
  }

  onContextMenu(event) {
    const info = this.selectionInfo();
    if (info) { event.preventDefault(); this.showBar({ type: "text", ...info }); return; }
    const hit = this.hitTest(event.clientX, event.clientY);
    if (hit) { event.preventDefault(); this.selectMark(hit.id); }
  }

  // ---------- 펜·메모 쪽지 ----------

  penColor() {
    const c = colorByKey(this.colorKey);
    return c.ink ?? c.base;
  }

  bindCapture() {
    this.bindWheelZoom();
    const cap = this.capture;
    cap.addEventListener("wheel", (e) => { this.container.scrollBy(e.deltaX, e.deltaY); e.preventDefault(); }, { passive: false });
    cap.addEventListener("pointerdown", (e) => {
      // 펜(스타일러스, 1.14): 펜을 한 번 쓰면 그 뒤로 손가락·손바닥 닿음은 그리지 않고 쪽을 넘기는 데만 쓴다(손바닥 무시).
      // 펜 끝의 지우개(Surface 펜 등, button 5)는 그 자리에서 지우개로 쓴다
      // (손가락 쪽 넘기기를 touch-action으로 켜면 크롬 계열은 펜도 쪽 넘기기로 가져가 두 번째 선부터 안 그려졌다. 1.14.2)
      if (e.pointerType === "pen") this.penSeen = true;
      // 손바닥 넓이 기준: iOS(WebKit)는 손가락 끝도 63쯤으로 알려 와서 40으로는 손가락 그리기가 막혔다(2026-11-03 기기 기록)
      const palm = isIOSTouch() ? 110 : 40;
      if (e.pointerType === "touch" && (this.penSeen || this.stroke || e.width > palm || e.height > palm)) return;
      // 펜 지우개: 펜 끝 지우개(button 5), 휴대폰·태블릿에서는 펜 옆 단추를 누른 채 긋기(S펜, button 2)도(2026-11-03 사용자 신고)
      if (penEraserButton(e, this.touchMode, this)) {
        try { cap.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
        this.penEraser = true;
        this.startErasing(e.clientX, e.clientY);
        return;
      }
      if (e.button !== 0) return;
      if (this.tool === "eraser") {
        try { cap.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
        this.startErasing(e.clientX, e.clientY);
        return;
      }
      if (this.tool === "text") {
        // 글자 도구: 글상자면 고치기, 본문 글자 위면 그 줄 고치기, 빈 곳이면 새 글상자
        textToolClick(this, e.clientX, e.clientY);
        return;
      }
      if (this.tool === "note") {
        if (this.beginMarkDrag(e)) return;
        const page = this.pageAt(e.clientX, e.clientY, true);
        if (page >= 0) this.addNote(page, this.clientToPdf(page, e.clientX, e.clientY));
        return;
      }
      if (this.tool !== "pen") return;
      try { cap.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트(자동 점검)는 붙잡을 포인터가 없다 */ }
      this.strokePointer = e.pointerId;
      this.beginStroke(e.clientX, e.clientY, penPressure(e));
    });
    cap.addEventListener("pointermove", (e) => {
      // S펜 옆 단추를 긋는 도중에 눌러도 바로 지우개로(전에는 닿는 순간에 눌려 있어야만 됐다)
      if (!this.erasing && penEraserButton(e, this.touchMode, this) && (this.stroke || e.pressure > 0)) {
        if (this.stroke) { this.stroke = null; this.preview = null; this.clearAllLive(); this.drawAll(); }
        try { cap.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
        this.penEraser = true;
        this.startErasing(e.clientX, e.clientY);
        return;
      }
      if (this.stroke) {
        if (e.pointerId !== this.strokePointer) return; // 그리는 동안 다른 손가락·손바닥은 무시
        // 펜은 화면 갱신 사이의 점까지 모두 받아 매끄럽게 긋는다
        const events = e.pointerType === "pen" && e.getCoalescedEvents ? e.getCoalescedEvents() : [];
        for (const c of events.length ? events : [e]) this.continueStroke(c.clientX, c.clientY, penPressure(c));
      } else if (this.erasing && this.penEraser) this.moveEraser(e.clientX, e.clientY);
      else if (this.tool === "eraser") this.moveEraser(e.clientX, e.clientY);
    });
    cap.addEventListener("pointerup", (e) => {
      if (this.stroke) { if (e.pointerId === this.strokePointer) this.endStroke(e.clientX, e.clientY); }
      else if (this.erasing) { this.penEraser = false; this.commitEraser(); }
    });
    cap.addEventListener("pointercancel", () => { this.stroke = null; this.preview = null; this.clearAllLive(); if (this.erasing) { this.penEraser = false; this.commitEraser(); } this.drawAll(); });
    cap.addEventListener("pointerleave", () => this.hideEraserCursor());
    // S펜 단추를 누른 채 닿으면 안드로이드가 오른쪽 누름(메뉴)도 보낸다: 펜을 쓰는 중에는 메뉴를 띄우지 않는다
    cap.addEventListener("contextmenu", (e) => { if (this.penEraser || performance.now() - (this.lastPenAt || 0) < 1500) e.preventDefault(); });
  }

  // ---------- 지우개 ----------
  // Folane 표시는 표시 목록에서, 쪽에 그려 넣은 표시·다른 앱 주석은 원본에서(메인 프로세스) 지운다. 실행 취소 한 번이면 돌아온다.

  /** 쪽의 지울 수 있는 것(그려 넣은 표시·다른 앱 주석)을 한 번 읽어 둔다 */
  loadErasables(page) {
    this.erasableCache = this.erasableCache ?? new Map();
    if (this.erasableCache.has(page)) return this.erasableCache.get(page);
    this.erasableCache.set(page, null);
    window.yeobaek.erasables(page).then((items) => {
      this.erasableCache.set(page, items || []);
      if (this.tool === "eraser") this.drawPage(page);
    });
    return null;
  }

  /** 이 자리의 지울 것: Folane 표시가 먼저, 없으면 그려 넣은 표시·다른 앱 주석(선·하이라이트를 그림보다, 작은 것을 먼저) */
  eraserTarget(x, y) {
    const m = this.hitTest(x, y);
    if (m) return { type: "mark", id: m.id };
    // 노트의 줄·모눈·점은 종이다: 지우개가 지우지 않는다(2026-11-03 사용자 신고 “지우개로 노트 줄이 지워짐”)
    if (this.isNote) return null;
    const page = this.pageAt(x, y);
    if (page < 0) return null;
    const items = this.loadErasables(page);
    if (!items?.length) return null;
    const [px, py] = this.clientToPdf(page, x, y);
    const pad = 3 / (this.viewer.currentScale || 1) + 1;
    const hits = items.filter((it) => px >= it.rect[0] - pad && px <= it.rect[2] + pad && py >= it.rect[1] - pad && py <= it.rect[3] + pad);
    hits.sort((a, b) => (a.kind === "image") - (b.kind === "image") || (a.rect[2] - a.rect[0]) * (a.rect[3] - a.rect[1]) - (b.rect[2] - b.rect[0]) * (b.rect[3] - b.rect[1]));
    return hits[0] ? { type: "drawn", page, id: hits[0].id, rect: hits[0].rect } : null;
  }

  sameTarget(a, b) {
    return !!a && !!b && a.type === b.type && a.id === b.id && a.page === b.page;
  }

  // 지우개(2026-11-03 다시 짬, 사용자 신고 “지우개가 애매하고 버벅인다, 필기가 자연스럽게 지워져야”):
  // 지나가는 자리를 바로 지운다. 펜 필기는 지우개가 지나간 부분만 잘라 내고(굿노트의 부분 지우개처럼), 하이라이트·밑줄·쪽지·그림은 닿으면 통째로.
  // 끄는 동안은 그 쪽만 화면 갱신마다 한 번 다시 그리고, 놓으면 되돌리기 한 번으로 묶는다.
  // 문서에 그려 넣어진 표시·다른 앱 주석은 원본을 고쳐야 해서 전처럼 모았다가 놓을 때 지운다.

  /** 지우개 크기(화면 px, 반지름) */
  eraserRadius() { return (this.touchMode ? 14 : 9) * (this.eraserScale ?? 1); }

  startErasing(x, y) {
    this.erasing = { targets: [], last: [x, y], before: this.holdSnapshot(), live: false };
    this.showEraserCursor(x, y);
    this.eraseAt(x, y);
  }

  /**
   * 선 하나(점 [x, y, 압력…])에서 (cx, cy) 둘레 r 안을 잘라 낸 조각들. 닿지 않으면 null.
   * 마디(두 점 사이)가 동그라미와 만나는 구간을 직선 방정식으로 구해, 그 바깥만 남긴다(곧고 긴 선의 가운데도 지운다)
   */
  static cutPath(pts, cx, cy, r) {
    const inside = (p) => (p[0] - cx) ** 2 + (p[1] - cy) ** 2 < r * r;
    if (pts.length === 1) return inside(pts[0]) ? [] : null;
    const lerp = (a, b, t) => a.map((v, j) => (typeof v === "number" && typeof b[j] === "number" ? v + (b[j] - v) * t : v));
    const out = [];
    let cur = inside(pts[0]) ? [] : [pts[0]];
    let hit = !cur.length;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const fx = a[0] - cx, fy = a[1] - cy;
      const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - r * r;
      const D = B * B - 4 * A * C;
      let t0 = 1, t1 = 0;
      if (A > 1e-9 && D > 0) {
        const q = Math.sqrt(D);
        t0 = Math.max(0, (-B - q) / (2 * A));
        t1 = Math.min(1, (-B + q) / (2 * A));
      } else if (A <= 1e-9 && inside(b)) { t0 = 0; t1 = 1; }
      if (t0 >= t1) { cur.push(b); continue; } // 이 마디는 동그라미를 지나지 않는다
      hit = true;
      if (t0 > 0) cur.push(lerp(a, b, t0));
      if (cur.length > 1) out.push(cur);
      cur = t1 < 1 ? [lerp(a, b, t1), b] : [];
    }
    if (cur.length > 1) out.push(cur);
    return hit ? out : null;
  }

  /** 점들 사이가 지우개보다 길면 사이에 점을 넣는다(곧은 선도 가운데를 지울 수 있게) */
  static densify(pts, step) {
    if (pts.length < 2) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const n = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
      for (let k = 1; k <= n; k++) {
        const t = k / (n + 1);
        out.push(a.map((v, j) => (typeof v === "number" && typeof b[j] === "number" ? v + (b[j] - v) * t : v)));
      }
      out.push(b);
    }
    return out;
  }

  /** 지우개가 볼 쪽: 짚은 쪽과 그 앞뒤 쪽(전에 쪽 밖으로 넘쳐 그려진 선은 시작한 쪽에 들어 있다, 2026-12-06) */
  // 두 쪽 보기면 위아래 줄이 두 쪽씩 떨어져 있어 앞뒤 두 쪽까지 본다. 아직 그리는 중인 쪽(pdfPage 없음)·필기 없는 쪽은 건너뜀(코덱스 검토)
  inkPagesNear(page) {
    const n = this.pdf?.numPages ?? 0;
    return [page, page - 1, page + 1, page - 2, page + 2].filter((p) => {
      if (p < 0 || p >= n) return false;
      const v = this.pageView(p);
      if (!v?.div || !v.pdfPage || !v.div.getBoundingClientRect().width) return false;
      return p === page || this.marksOnPage(p).some((m) => m.kind === "ink");
    });
  }

  eraseAt(x, y) {
    const page = this.pageAt(x, y);
    if (page < 0) return;
    let changed = false;
    const gone = new Set();
    const touched = new Set();
    for (const pg of this.inkPagesNear(page)) {
    const [px, py] = this.clientToPdf(pg, x, y);
    const [qx, qy] = this.clientToPdf(pg, x + this.eraserRadius(), y);
    const r = Math.hypot(qx - px, qy - py);
    for (const m of this.marksOnPage(pg).filter((mm) => this.isShown(mm))) {
      if (m.kind !== "ink") continue;
      const tol = r + (m.width || 2) / 2;
      // 지우개에 가까운 선만 자세히 본다
      const near = (pts) => {
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const p of pts) { if (p[0] < x1) x1 = p[0]; if (p[0] > x2) x2 = p[0]; if (p[1] < y1) y1 = p[1]; if (p[1] > y2) y2 = p[1]; }
        return px >= x1 - tol && px <= x2 + tol && py >= y1 - tol && py <= y2 + tol;
      };
      if (!m.paths.some(near)) continue;
      let hit = false;
      const out = [];
      // 획 지우기: 지우개가 닿은 획(선 하나)을 통째로 뺀다
      if (this.eraserMode === "stroke") {
        for (const raw of m.paths) {
          if (near(raw) && Reader.cutPath(raw, px, py, tol) !== null) hit = true; else out.push(raw);
        }
        if (!hit) continue;
        changed = true; touched.add(pg);
        if (out.length) m.paths = out; else gone.add(m.id);
        continue;
      }
      for (const raw of m.paths) {
        // 2026-11-03 사용자 신고 “S펜 지우개가 버벅이고 잘 안 지워진다”: 전에는 선을 잘게 쪼갠 점들로 견주고 그 점들을 그대로 남겨,
        // 지울수록 선이 무거워졌다. 이제 마디마다 지우개 동그라미와 만나는 자리만 셈해 그 자리에서 자른다(점은 끊긴 끝 둘만 더해진다)
        const cut = Reader.cutPath(raw, px, py, tol);
        if (cut === null) { out.push(raw); continue; }
        hit = true;
        out.push(...cut);
      }
      if (!hit) continue;
      changed = true; touched.add(pg);
      if (out.length) m.paths = out; else gone.add(m.id);
    }
    }
    // 펜 필기가 아닌 Folane 표시(하이라이트·밑줄·쪽지·그림·글상자)는 닿으면 통째로
    const hit = this.hitTest(x, y);
    if (hit && hit.kind !== "ink") { gone.add(hit.id); changed = true; }
    if (gone.size) {
      this.marks = this.marks.filter((m) => !gone.has(m.id));
      for (const id of gone) { this.lookups.delete(id); if (this.selectedId === id) this.selectedId = null; if (this.activeId === id) this.activeId = null; }
    }
    if (changed) { this.erasing.live = true; this.drawPageSoon(page); for (const pg of touched) this.drawPageSoon(pg); return; }
    // 문서에 그려 넣어진 표시는 모았다가 놓을 때(원본을 고친다)
    const t = this.eraserTarget(x, y);
    if (t?.type === "drawn" && !this.erasing.targets.some((o) => this.sameTarget(o, t))) {
      this.erasing.targets.push(t);
      this.drawPageSoon(t.page);
    }
  }

  moveEraser(x, y) {
    this.showEraserCursor(x, y);
    if (this.erasing) {
      // 빨리 끌어도 사이를 빠뜨리지 않게 지우개 반지름의 절반마다 짚는다
      const [lx, ly] = this.erasing.last;
      const step = Math.max(2, this.eraserRadius() / 2);
      const steps = Math.max(1, Math.round(Math.hypot(x - lx, y - ly) / step));
      for (let k = 1; k <= steps; k++) this.eraseAt(lx + (x - lx) * k / steps, ly + (y - ly) * k / steps);
      this.erasing.last = [x, y];
      return;
    }
    const t = this.eraserTarget(x, y);
    if (this.sameTarget(t, this.eraserHover) || (!t && !this.eraserHover)) return;
    this.eraserHover = t;
    this.drawAll();
  }

  /** 지우개 자리를 보여 주는 동그라미 */
  showEraserCursor(x, y) {
    if (this.tool !== "eraser" && !this.penEraser) return this.hideEraserCursor();
    const d = this.eraserRadius() * 2;
    if (!this.eraserCursor) { this.eraserCursor = el("div.eraser-cursor"); this.stage.append(this.eraserCursor); }
    const [sx, sy] = this.stagePoint(x, y);
    Object.assign(this.eraserCursor.style, { width: `${d}px`, height: `${d}px`, transform: `translate(${sx - d / 2}px, ${sy - d / 2}px)`, display: "block" });
  }

  hideEraserCursor() { if (this.eraserCursor) this.eraserCursor.style.display = "none"; }

  async commitEraser() {
    const targets = this.erasing?.targets ?? [];
    const live = this.erasing?.live, before = this.erasing?.before;
    this.erasing = null;
    this.eraserHover = null;
    if (!this.touchMode || this.tool !== "eraser") this.hideEraserCursor();
    if (live) {
      // 끄는 동안 지운 것을 되돌리기 한 번으로
      if (this.pushHeld(before)) this.redoStack = [];
      this.hideBar();
      this.changed();
    }
    if (this.touchMode) this.hideEraserCursor();
    const byPage = {};
    for (const t of targets.filter((t) => t.type === "drawn")) (byPage[t.page] = byPage[t.page] ?? []).push(t.id);
    if (Object.keys(byPage).length) {
      // 지울 자리는 쪽 번호로 원본에 보낸다: 쪽 편집이 끝나기를 기다리고, 그사이 쪽 차례가 바뀌었으면 지우지 않는다(아스트라 20차)
      if (!(await this.settled()) || (before && (this.orderGen ?? 0) !== before.gen)) { this.toast("페이지가 바뀌어 지우지 않았습니다. 다시 지우십시오"); this.drawAll(); return; }
      this.hostEditing = (this.hostEditing ?? 0) + 1;
      try {
        const r = await window.yeobaek.erase(byPage);
        if (!r.ok) { this.toast(`지우지 못했습니다: ${r.error}`); this.drawAll(); return; }
        try { await this.installHostEdit(r); } catch (err) { this.toast(`지우지 못했습니다: ${err?.message ?? err}`); }
      } finally {
        this.hostEditing--;
      }
    }
    this.drawAll();
  }

  stagePoint(x, y) {
    const r = this.stage.getBoundingClientRect();
    return [x - r.left, y - r.top];
  }

  clientFromStage(sx, sy) {
    const r = this.stage.getBoundingClientRect();
    return [sx + r.left, sy + r.top];
  }

  /**
   * 펜 점을 그 쪽 안으로 붙든다(2026-12-06 사용자 신고 “선을 그리다 보면 다음 페이지로 넘어감, 넘어간 데는 지우개로 안 지워짐”).
   * 전에는 쪽 밖으로 나간 점도 시작한 쪽의 좌표로 남겨, 선이 다음 쪽 위에 그려지고 그 쪽에서는 지우개가 찾지 못했다.
   */
  clampToPage(page, x, y) {
    const r = this.pageView(page)?.div?.getBoundingClientRect();
    if (!r) return [x, y];
    return [Math.min(Math.max(x, r.left), r.right), Math.min(Math.max(y, r.top), r.bottom)];
  }

  /**
   * 마지막 그물: PDF 좌표의 점들을 쪽 상자 안으로(코덱스 검토 — 자를 비스듬히 대거나 꾹 눌러 도형으로 바꾸면 붙든 점도 다시 밖으로 나갈 수 있음).
   * 두 점짜리 직선(자·곧은 선)은 선 위에서 자르고, 그 밖(손글씨·도형)은 점마다 붙든다.
   */
  fitInPage(page, points, line = false) {
    const vb = this.baseViewport(page)?.viewBox;
    if (!vb || !points?.length) return points;
    const x0 = Math.min(vb[0], vb[2]), x1 = Math.max(vb[0], vb[2]), y0 = Math.min(vb[1], vb[3]), y1 = Math.max(vb[1], vb[3]);
    const inside = (p) => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
    const pin = (p) => { const q = p.slice(); q[0] = Math.min(Math.max(p[0], x0), x1); q[1] = Math.min(Math.max(p[1], y0), y1); return q; };
    if (points.every(inside)) return points;
    if (line && points.length === 2) {
      // Liang–Barsky: a→b 선분을 상자로 자른다. 상자와 안 만나면 두 점을 붙든다
      const [a, b] = points, dx = b[0] - a[0], dy = b[1] - a[1];
      let t0 = 0, t1 = 1, ok = true;
      for (const [pp, qq] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
        if (pp === 0) { if (qq < 0) ok = false; continue; }
        const t = qq / pp;
        if (pp < 0) { if (t > t1) ok = false; else if (t > t0) t0 = t; } else { if (t < t0) ok = false; else if (t < t1) t1 = t; }
      }
      if (!ok) return points.map(pin);
      const at = (p, t) => { const q = p.slice(); q[0] = a[0] + dx * t; q[1] = a[1] + dy * t; return q; };
      return [at(a, t0), at(b, t1)];
    }
    return points.map(pin);
  }

  beginStroke(x, y, pressure = null) {
    const page = this.pageAt(x, y, true);
    if (page < 0) return;
    [x, y] = this.clampToPage(page, x, y);
    let start = [x, y];
    const edge = this.ruler.visible ? this.ruler.edgeNear(...this.stagePoint(x, y), 2 + this.penWidth * this.viewer.currentScale) : null;
    if (edge) start = this.clientFromStage(...projectOnto(this.stagePoint(x, y), edge));
    this.stroke = { page, edge, start, last: start, anchor: [x, y], straight: false, points: [withPressure(this.clientToPdf(page, ...start), pressure)] };
    this.preview = { page, points: this.stroke.points, glow: false, live: true };
    this.restartHold();
    this.drawLiveSoon(page);
  }

  continueStroke(x, y, pressure = null) {
    const s = this.stroke;
    [x, y] = this.clampToPage(s.page, x, y);
    if (s.edge) {
      const q = this.clientFromStage(...projectOnto(this.stagePoint(x, y), s.edge));
      s.points = this.fitInPage(s.page, [s.points[0], this.clientToPdf(s.page, ...q)], true);
      s.last = q;
    } else if (s.shape) {
      // 도형으로 바꾼 뒤에는 움직여도 그대로(손을 떼면 그 도형으로 남는다)
    } else if (s.straight) {
      const q = this.constrained(x, y);
      s.points = this.fitInPage(s.page, [s.points[0], this.clientToPdf(s.page, ...q)], true);
      s.last = q;
    } else {
      if (Math.hypot(x - s.last[0], y - s.last[1]) >= 1) {
        s.points.push(withPressure(this.clientToPdf(s.page, x, y), pressure));
        s.last = [x, y];
      }
    }
    if (Math.hypot(x - s.anchor[0], y - s.anchor[1]) > 3) {
      s.anchor = [x, y];
      this.restartHold();
    }
    this.preview = { page: s.page, points: s.points, glow: this.preview?.glow, live: !this.preview?.glow };
    // 긋는 동안에는 쪽의 다른 표시는 그대로 두고 그리는 선만 따로 얇은 층에 그린다(1.21.21, 펜 버벅임)
    if (this.preview.live) this.drawLiveSoon(s.page); else this.drawPageSoon(s.page);
  }

  /** 그리는 중인 선만 담는 층(쪽 표시 층 위) */
  drawLiveSoon(index) {
    if (this.liveFrame) return;
    this.liveFrame = requestAnimationFrame(() => {
      this.liveFrame = 0;
      const pv = this.pageView(index), vp = this.baseViewport(index);
      if (!pv?.div || !vp || !this.preview || this.preview.page !== index) return;
      let layer = pv.div.querySelector(":scope > .yb-live");
      if (!layer) { layer = el("div.yb-overlay.yb-live"); pv.div.append(layer); }
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", `0 0 ${vp.width} ${vp.height}`);
      svg.setAttribute("preserveAspectRatio", "none");
      const add = (tag, attrs) => { const node = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v); svg.append(node); return node; };
      inkPath(add, vp, this.preview.points, this.penWidth, css(this.penColor()));
      layer.replaceChildren(svg);
    });
  }

  clearAllLive() {
    if (this.liveFrame) { cancelAnimationFrame(this.liveFrame); this.liveFrame = 0; }
    for (const l of this.root?.querySelectorAll?.(".yb-live") ?? []) l.replaceChildren();
  }

  clearLive(index) {
    if (this.liveFrame) { cancelAnimationFrame(this.liveFrame); this.liveFrame = 0; }
    this.pageView(index)?.div?.querySelector(":scope > .yb-live")?.replaceChildren();
  }

  /**
   * 긋는 동안의 다시 그리기는 화면 한 번 갱신에 한 번만(2026-11-03, 사용자 신고 “너무 버벅임, 사양이 낮아도 써야”).
   * 펜은 초당 240번까지 점을 보내는데 그때마다 쪽의 모든 표시를 다시 그려 느린 기기에서 선이 밀렸다.
   */
  drawPageSoon(index) {
    this.pendingDraw = this.pendingDraw ?? new Set();
    this.pendingDraw.add(index);
    if (this.drawFrame) return;
    this.drawFrame = requestAnimationFrame(() => {
      this.drawFrame = 0;
      const pages = [...this.pendingDraw];
      this.pendingDraw.clear();
      for (const p of pages) this.drawPage(p);
    });
  }

  restartHold() {
    clearTimeout(this.holdTimer);
    if (!this.stroke || this.stroke.edge || this.stroke.straight) return;
    this.holdTimer = setTimeout(() => this.straighten(), HOLD_MS);
  }

  /**
   * 꾹 누르고 있으면 그린 모양을 반듯하게 바꾼다. 닫힌 모양은 원·타원·사각형·삼각형(1.32, 사용자 “원을 그리면 원으로 보정”),
   * 열린 선은 시작점~지금 점 직선(거의 가로·세로면 딱 맞춘다). 닫혔는데 맞는 도형이 없으면 그대로 둔다
   */
  straighten() {
    const s = this.stroke;
    if (!s || s.straight || s.edge || s.points.length < 2) return;
    const shape = recognize(s.points);
    if (shape && shape.kind !== "line") {
      s.straight = true;
      s.shape = shape.kind;
      s.points = this.fitInPage(s.page, shape.points.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]));
    } else {
      const gapPx = Math.hypot(s.last[0] - s.start[0], s.last[1] - s.start[1]);
      if (gapPx < 12) return;
      const pdfLen = s.points.reduce((n, p, i) => i ? n + Math.hypot(p[0] - s.points[i - 1][0], p[1] - s.points[i - 1][1]) : 0, 0);
      const a = s.points[0], b = s.points[s.points.length - 1];
      // 처음과 끝이 가까운데 길게 돌아온 선(닫힌 낙서)은 직선으로 바꾸지 않는다
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) * 3 < pdfLen && !shape) return;
      s.straight = true;
      const q = this.constrained(...s.last);
      s.points = this.fitInPage(s.page, [s.points[0], this.clientToPdf(s.page, ...q)], true);
      s.last = q;
    }
    this.preview = { page: s.page, points: s.points, glow: true };
    this.clearLive(s.page);
    this.drawPage(s.page);
    setTimeout(() => { if (this.preview) { this.preview.glow = false; this.drawPage(s.page); } }, 220);
  }

  constrained(x, y) {
    const [sx, sy] = this.stroke.start;
    const angle = Math.abs(Math.atan2(y - sy, x - sx) * 180 / Math.PI);
    if (angle < 7 || angle > 173) return [x, sy];
    if (Math.abs(angle - 90) < 7) return [sx, y];
    return [x, y];
  }

  endStroke(x, y) {
    clearTimeout(this.holdTimer);
    const s = this.stroke;
    this.stroke = null;
    this.preview = null;
    if (!s) return;
    [x, y] = this.clampToPage(s.page, x, y);
    const len = s.points.reduce((acc, p, i) => i ? acc + Math.hypot(p[0] - s.points[i - 1][0], p[1] - s.points[i - 1][1]) : 0, 0);
    if (len * this.viewer.currentScale < 3) {
      this.clearLive(s.page);
      this.drawPage(s.page);
      const hit = this.hitTest(x, y);
      if (hit) this.selectMark(hit.id);
      return;
    }
    const line = !s.shape && (s.straight || s.edge);
    const points = this.fitInPage(s.page, s.shape ? s.points : line ? [s.points[0], s.points[s.points.length - 1]] : smooth(s.points), line);
    const text = this.textAbove(s.page, points);
    const m = this.addMark({
      id: uuid(), kind: "ink", color: this.penColor(), text, memo: "", lookup: null,
      parts: [], paths: [points], width: this.penWidth, page: s.page, point: null,
    }, { light: true });
    this.clearLive(s.page);
  }

  /** 거의 가로로 그은 선이면, 선 바로 위 줄에서 선의 왼쪽 끝~오른쪽 끝 사이 낱말을 읽는다. */
  textAbove(page, points) {
    const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const width = maxX - minX;
    if (width < 10 || maxY - minY > Math.max(12, width * 0.2)) return null;
    const lineY = (minY + maxY) / 2;
    const layer = this.pageView(page)?.div?.querySelector(".textLayer");
    if (!layer) return null;
    const pieces = [];
    for (const span of layer.querySelectorAll("span")) {
      const str = span.textContent;
      if (!str || !str.trim() || span.children.length) continue;
      const r = span.getBoundingClientRect();
      if (r.width < 1) continue;
      const [x1, y1, x2, y2] = this.clientRectToPdf(page, r);
      if (y1 < lineY - 6 || y1 > lineY + 16) continue;
      if (x2 < minX - 2 || x1 > maxX + 2) continue;
      // 글자마다 실제 자리를 잰다(빈칸은 한글보다 좁아 글자 수로 나누면 뒤로 갈수록 어긋난다). 빈칸은 세지 않는다.
      const chars = [...str];
      const node = span.firstChild?.nodeType === Node.TEXT_NODE ? span.firstChild : null;
      const range = document.createRange();
      const step = (x2 - x1) / chars.length;
      let first = -1, last = -1, offset = 0;
      chars.forEach((ch, i) => {
        let cx = x1 + (i + 0.5) * step;
        if (node) {
          range.setStart(node, offset);
          range.setEnd(node, offset + ch.length);
          const cr = range.getBoundingClientRect();
          if (cr.width > 0) cx = this.clientToPdf(page, cr.left + cr.width / 2, cr.top + cr.height / 2)[0];
        }
        offset += ch.length;
        if (!ch.trim()) return;
        if (cx >= minX - 2 && cx <= maxX + 2) { if (first < 0) first = i; last = i; }
      });
      if (first < 0) continue;
      while (first > 0 && chars[first - 1].trim()) first--;
      while (last < chars.length - 1 && chars[last + 1].trim()) last++;
      pieces.push({ x: x1, text: chars.slice(first, last + 1).join("") });
    }
    pieces.sort((a, b) => a.x - b.x);
    const text = cleanText(pieces.map((p) => p.text).join(" "));
    return text || null;
  }

  // ---------- 찾기 ----------

  // ---------- 글자 층이 깨진 PDF(1.19.2) ----------
  // 화면에는 ‘생성형 인공지능’이 보여도 고른 글이 ‘리덴셜그 역량기반’처럼 나오는 PDF가 있다(사용자 KCI 논문).
  // 고른 글을 쓸 때 그 자리를 글자 인식과 견주고, 다르면 인식한 글을 쓴다. 한 번 멀쩡하다고 나오면 그 문서는 더 보지 않는다.

  /** 고른 자리의 화면 글자. sel = { text, parts } */
  async screenText(sel, { force = false } = {}) {
    const layer = sel?.text ?? "";
    if (force && sel?.parts?.[0] && this.pdf) {
      // 문서 판정과 상관없이 이 고른 자리만 화면 글자로 읽는다(깨진 쪽이 몇 쪽뿐인 문서). 실패하면 null
      try { const { readSelection } = await import("./ocr.js"); return await readSelection(this.pdf, sel.parts[0], layer); } catch { return null; }
    }
    if (this.brokenLayer === false || !sel?.parts?.[0] || !this.pdf) return layer;
    // 1.35.5(사용자 “모바일에서 참고문헌 찾기가 안 된다”): 휴대폰 웹뷰에서는 글자 인식이 끝나지 않거나 아주 오래 걸려
    // ‘고른 글을 확인하는 중…’에서 문헌 찾기·AI 설명이 멈췄다. 15초 안에 못 끝내거나 실패하면 글자 층을 그대로 쓴다
    let timer;
    const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), 15000); });
    try {
      const text = await Promise.race([this.screenTextNow(sel, layer), late]);
      if (text == null && this.brokenLayer === null) this.brokenLayer = false;
      return text ?? layer;
    } catch {
      if (this.brokenLayer === null) this.brokenLayer = false;
      return layer;
    } finally { clearTimeout(timer); }
  }

  /** 고른 글이 비었거나 깨져 다시 읽어야 하는지(1.38.18) */
  needsReread(sel) {
    const text = String(sel?.text ?? "");
    if (!sel?.parts?.some((p) => p?.rects?.length) || !this.pdf) return false;
    return [...text].filter((c) => /[\p{L}\p{N}]/u.test(c)).length < 2 || !!this.strongBroken?.(text);
  }

  /**
   * 글자가 안 잡히는 곳 다시 읽기(1.38.18, 사용자 “드래그한 곳이 정보가 안 잡히면 AI가 그 부분을 다시 읽어”):
   * ① 고른 칸만 글자 인식 ② 그래도 못 읽으면 그 칸의 그림을 AI에게 보내 받아 적게 한다(그림을 읽는 AI일 때).
   * 돌려주는 것: { text, how: "layer" | "ocr" | "ai" }. 끝내 못 읽으면 text는 ""
   */
  async rereadSelection(sel) {
    const parts = (sel?.parts ?? []).filter((p) => p?.rects?.length).slice(0, 3);
    const fine = (t) => !this.needsReread({ text: t, parts });
    const within = (job, ms) => Promise.race([job, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);
    const pdf = this.pdf, gen = this.docGen ?? 0;
    if (!parts.length || !pdf) return { text: String(sel?.text ?? ""), how: "layer" };
    const { readSelection, areaImage } = await import("./ocr.js");
    try {
      const seen = [];
      for (const part of parts) seen.push(await within(readSelection(pdf, part, ""), 20000));
      const text = seen.filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      if ((this.docGen ?? 0) !== gen) return { text: "", how: "layer" };
      if (text && fine(text)) return { text, how: "ocr" };
    } catch { /* 아래에서 AI로 */ }
    try {
      const st = await window.yeobaek.ai.status();
      if (st?.ready && !st.onDevice) {
        const images = [];
        for (const part of parts) images.push(await areaImage(pdf, part));
        const { startAI } = await import("./lib/ai.js");
        const call = startAI({ kind: "reread", attachedImages: images }, () => {});
        const r = await within(call.done, 40000);
        if (!r) call.cancel();
        const text = r?.ok ? String(r.value?.text ?? "").replace(/\s+/g, " ").trim() : "";
        if ((this.docGen ?? 0) !== gen) return { text: "", how: "layer" };
        if (text && text !== "없음" && fine(text)) return { text, how: "ai" };
      }
    } catch { /* 못 읽음 */ }
    return { text: "", how: "layer" };
  }

  /** 고른 칸을 화면 글자로 읽는다. 쪽을 넘겨 골랐으면 쪽마다 읽어 잇는다(1.40: 첫 쪽만 읽은 글로 전체를 바꿔 뒤쪽 글이 사라졌다) */
  async readParts(sel, layer) {
    const { readSelection } = await import("./ocr.js");
    // 읽는 사이 쪽 차례가 바뀌면 다른 쪽을 읽게 되므로, 읽던 PDF로 끝까지 읽고 바뀐 뒤의 결과는 쓰지 않는다(1.40)
    const pdf = this.pdf, gen = this.docGen ?? 0, moved = () => (this.docGen ?? 0) !== gen;
    const parts = sel.parts.filter((p) => p?.rects?.length);
    if (parts.length < 2) { const t = await readSelection(pdf, sel.parts[0], layer).catch((e) => { if (moved()) return layer; throw e; }); return moved() ? layer : t; }
    const texts = sel.partTexts?.length === sel.parts.length ? sel.parts.map((p, i) => [p, sel.partTexts[i]]).filter(([p]) => p?.rects?.length).map(([, t]) => t) : null;
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      const t = (await readSelection(pdf, parts[i], texts?.[i] ?? "").catch((e) => { if (moved()) return ""; throw e; })).trim();
      if (moved()) return layer;
      // 읽지 못한 쪽이 있는데 그 쪽의 원래 글을 모르면(칠해 둔 표시) 원래 글을 그대로 둔다
      if (!t && !texts) return layer;
      if (t) out.push(t);
    }
    return out.join(" ") || layer;
  }

  async screenTextNow(sel, layer) {
    // 1.29.1(스토어 화면 사진을 찍다 찾음: ‘필터 버블’이 ‘블이’로 바뀜): 전에는 고른 자리 하나만 글자 인식해 견주고,
    // 짧은 낱말을 잘못 읽으면 멀쩡한 문서도 깨졌다고 판정했다. 이제 그 쪽 전체를 한 번 글자 인식해 쪽 글끼리 견준다.
    // 판정이 나기 전이나 판정할 수 없는 쪽(글이 거의 없음)에서는 글자 층을 그대로 쓴다
    if (this.brokenLayer === null) {
      if (layerVerdict(await this.pageText(sel.parts[0].page).catch(() => ""), layer) === true) this.brokenLayer = true;
      // 안드로이드 웹뷰는 쪽 전체 글자 인식이 너무 느려 판정만을 위해 돌리지 않는다(1.35.5). 글자 층이 눈에 띄게 깨졌을 때만 인식한다
      else if (document.documentElement.classList.contains("platform-android") && !globalThis.__FOLANE_IOS) this.brokenLayer = false;
      else this.brokenLayer = await this.judgeLayer(sel.parts[0].page);
    }
    if (this.brokenLayer !== true) return layer;
    const gen = this.docGen ?? 0, text = await this.readParts(sel, layer);
    if ((this.docGen ?? 0) !== gen) return layer;
    this.screenCache = { layer, page: sel.parts[0].page, text };
    return text;
  }

  /** 쪽 하나를 글자 인식해 글자 층과 견준다(문서마다 한 번). true 깨짐 · false 멀쩡 · null 판정 못 함(글이 적거나 인식 실패) */
  judgeLayer(index) {
    // 쪽마다 따로 기억한다: 전에는 문서에 하나만 둬서, 표지를 골라 ‘멀쩡’이 나오면 다른 쪽을 물어도 표지 판정이 돌아왔다
    const jobs = (this.layerJudges ??= new Map());
    if (jobs.has(index)) return jobs.get(index);
    const pdf = this.pdf, gen = this.docGen ?? 0;
    const job = (async () => {
      try {
        const layerText = await this.pageText(index);
        if (layerText.replace(/\s/g, "").length < 40) return null;
        const { runOCR } = await import("./ocr.js");
        const [r] = await runOCR(pdf, [index]);
        if ((this.docGen ?? 0) !== gen) return null;
        const seen = (r?.lines ?? []).map((l) => l.map((w) => w.text).join(" ")).join("\n").normalize("NFC");
        if (seen.replace(/\s/g, "").length < 30) return null;
        this.keepOcr(gen, index, r, pdf);
        // 번역의 textOverlap과 같은 기준(짧은 쪽을 분모로 한 글자 쌍 겹침): 정상은 0.7 넘게, 깨진 층은 0.2 아래
        return overlapText(layerText, seen) < 0.35;
      } catch { return null; }
    })();
    jobs.set(index, job);
    job.then((v) => { if (v == null && jobs.get(index) === job) jobs.delete(index); });
    return job;
  }

  /**
   * AI에게 문서를 보내기 전에 글자 층이 깨졌는지 정한다(1.38.17, 사용자 캡처: 근거가 ‘표표앱리생수페화…’처럼 나옴).
   * 전에는 글을 골라야만 판정해서, 문서 전체를 AI에게 보낼 때(팟캐스트·요약·질문) 깨진 글이 그대로 갔다.
   * 글이 많은 쪽 두 개를 겉모양으로 보고, 한국어가 흔한 글자(조사·어미)를 너무 적게 쓰면 한 쪽을 글자 인식해 견준다.
   * 멀쩡해 보이면 그냥 둔다(글자 인식 없이 바로 보냄). 돌려주는 것: brokenLayer
   */
  async ensureLayerVerdict(cancel = null) {
    if (!this.pdf) return this.brokenLayer;
    if (this.brokenLayer === true) return true;
    // 아스트라 검수: 표지 문구를 먼저 골라 ‘멀쩡’(brokenLayer=false)이 되면 둘째 쪽부터 깨진 문서도 판정을 건너뛰었다.
    // 문서 전체 판정은 따로 한 번만 한다
    if (this.docLayerVerdict !== undefined) return this.docLayerVerdict;
    if (this.verdictJob) return this.verdictJob;
    if (this.verdictFailAt && Date.now() - this.verdictFailAt < 60000) return null;
    const pdf = this.pdf;
    this.verdictJob = (async () => {
      try {
        const pages = [];
        for (let i = 0; i < Math.min(pdf.numPages, 6); i++) { if (cancel?.()) return null; pages.push([i, await this.pageText(i).catch(() => "")]); }
        pages.sort((a, b) => b[1].length - a[1].length);
        const sample = pages.slice(0, 2).filter(([, t]) => t.replace(/\s/g, "").length >= 40);
        let v = null;
        if (sample.length) {
          const covs = sample.map(([, t]) => koreanCoverage(t));
          // 겉모양만 보고 정하는 것은 아주 심할 때(두 쪽 모두 흔한 글자가 8% 아래 · 깨진 글자 기호가 많음)뿐이다.
          // 시도 이름만 나열한 통계표(0.15)·영문 약어 목록처럼 멀쩡한 쪽도 낮게 나오므로, 의심스러우면 한 쪽을 글자 인식해 견준다
          if (covs.every((c) => c !== null && c < 0.08) || sample.every(([, t]) => layerVerdict(t) === true && /[\uFFFD\uE000-\uF8FF]/.test(t))) v = true;
          else {
            const k = sample.findIndex(([, t], j) => layerVerdict(t) === true || (covs[j] !== null && covs[j] < 0.3));
            const android = document.documentElement.classList.contains("platform-android") && !globalThis.__FOLANE_IOS;
            if (k >= 0 && !android) { if (cancel?.()) return null; v = (await this.judgeLayer(sample[k][0])) ?? null; }
            else v = k >= 0 ? null : false;
          }
        }
        if (this.pdf !== pdf) return null;
        // 판정 못 한 것(인식 실패·글이 적음)은 기억하지 않고 1분 뒤 다시 본다(아스트라 검수: 두 번 실패하면 영영 다시 보지 않았다)
        if (v === null) { this.verdictFailAt = Date.now(); return null; }
        this.docLayerVerdict = v;
        if (v === true) this.brokenLayer = true;
        return v;
      } catch { return null; } finally { this.verdictJob = null; }
    })();
    return this.verdictJob;
  }

  /** 방금 만든 표시의 글을 화면 글자로 고친다(글자 층이 깨진 문서에서만 바뀐다) */
  async fixMarkText(id, sel) {
    if (this.brokenLayer === false) return;
    const text = termText(await this.screenText(sel));
    const m = this.mark(id);
    if (!m || !text || text === m.text) return;
    m.text = text;
    this.changed();
    this.rail.render();
  }

  /** 쪽 본문(문맥): 글자 층이 깨진 문서면 그 쪽을 글자 인식한 글. wait가 아니면 기다리지 않고 시작만 한다. */
  async contextPage(index, wait = true, cancel = null) {
    await this.pageText(index);
    if (cancel?.()) return false;
    if (this.brokenLayer !== true) return undefined;
    if (this.ocrText.has(index)) return true;
    // 글자가 거의 없는 쪽(그림·빈 쪽)은 빈 글로 둔다(깨진 글자 층을 대신 쓰지 않게). 낱말 자리도 두어 근거 찾기가 다시 인식하지 않는다
    const job = this.ocrPageText(index).then((t) => t != null);
    return wait ? job : undefined;
  }

  /** 문서 판정과 따로, 이 쪽 글이 눈에 띄게 깨졌는지(바꿈 글자 �·사용자 영역 글자가 많음). 앞 6쪽만 보는 문서 판정이 놓친 쪽용 */
  strongBroken(text) {
    const t = String(text || "").replace(/\s/g, "");
    const bad = (t.match(/[\uFFFD\uE000-\uF8FF]/g) || []).length;
    // 짧은 글(고른 글 몇 글자)은 그런 글자가 두 개만 있어도(아스트라 검수: 여덟 글자 ‘��������’가 그대로 감)
    if (t.length < 20) return bad >= 2 && bad >= 0.2 * t.length;
    return bad >= 5 && bad >= 0.03 * t.length;
  }

  pageTextNow(index) {
    if ((this.brokenLayer === true || this.brokenPages?.has(index)) && this.ocrText.has(index)) return this.ocrText.get(index);
    return this.textCache.get(index)?.text;
  }

  async pageText(index) {
    if (index === undefined || index < 0) return "";
    if (this.textCache.has(index)) return this.textCache.get(index).text;
    const gen = this.docGen ?? 0, pdf = this.pdf;
    const page = await pdf.getPage(index + 1);
    const content = await page.getTextContent();
    const text = content.items.map((it) => (it.str ?? "") + (it.hasEOL ? "\n" : "")).join("");
    // 읽는 사이 쪽이 바뀌었으면 기억하지 않는다(아스트라 검수: 지운 쪽 글이 새 문서의 같은 번호 쪽 글로 남음)
    if ((this.docGen ?? 0) === gen && this.pdf === pdf && gen !== this.reloadGen) this.textCache.set(index, { text });
    return text;
  }

  async runSearch(query) {
    const q = query.trim();
    if (!q) { this.clearSearch(); return; }
    this.setSidebar(true);
    this.sidebar.setMode("search");
    // 띄어쓰기는 보지 않고 찾는다. 글자 인식한 쪽은 ‘20세기’가 ‘20 세기’로 갈라져 있기도 하다.
    const results = [];
    const needle = q.toLowerCase().replace(/\s+/g, "");
    for (let i = 0; i < this.pdf.numPages; i++) {
      const text = (await this.pageText(i)).replace(/\n/g, " ");
      const at = [];
      let hay = "";
      for (let k = 0; k < text.length; k++) {
        if (/\s/.test(text[k])) continue;
        hay += text[k].toLowerCase();
        while (at.length < hay.length) at.push(k);
      }
      let found = hay.indexOf(needle);
      while (found >= 0 && results.length < 500) {
        const start = at[found], end = at[found + needle.length - 1] + 1;
        results.push({ page: i, snippet: cleanText(text.slice(Math.max(0, start - 24), end + 36)) });
        found = hay.indexOf(needle, found + needle.length);
      }
    }
    this.searchResults = { query: q, results };
    this.eventBus.dispatch("find", { source: this, type: "", query: q, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: false, matchDiacritics: true });
    this.sidebar.render();
  }

  clearSearch() {
    this.searchResults = null;
    this.eventBus.dispatch("find", { source: this, type: "", query: "", caseSensitive: false, entireWord: false, highlightAll: false, findPrevious: false, matchDiacritics: true });
    if (this.sidebar.mode === "search") this.sidebar.setMode("thumbs");
  }

  goToPage(index) {
    this.rememberSpot();
    this.viewer.scrollPageIntoView({ pageNumber: index + 1 });
  }

  revealMark(id) {
    const m = this.mark(id);
    if (!m) return;
    this.rememberSpot();
    this.selectedId = id;
    const page = PAGED.has(m.kind) ? m.page : m.parts[0]?.page;
    const rect = this.markClientRect(m);
    const cr = this.container.getBoundingClientRect();
    if (!rect || rect.top < cr.top + 30 || rect.bottom > cr.bottom - 30) {
      const box = this.markBox(m, page);
      this.viewer.scrollPageIntoView({ pageNumber: page + 1, destArray: [null, { name: "XYZ" }, box ? box[0] - 40 : null, box ? box[3] + 120 : null, null] });
    }
    this.drawAll();
  }

  // ---------- 스캔 PDF 글자 인식 ----------

  /** 글자 정보가 없는 쪽. 글자 수가 아니라 ‘글자(letter)’ 수로 센다(쪽 번호 ‘- 1 -’만 글자인 PDF를 놓치지 않게).
   *  글자가 조금뿐인데 쪽에 잉크가 많으면(본문이 그림·선) 그 쪽도 인식할 쪽으로 본다. 맥판 OCR.pagesNeedingText와 같다. */
  async detectScanned() {
    const pages = [];
    for (let i = 0; i < this.pdf.numPages; i++) {
      const letters = letterCount(await this.pageText(i));
      if (letters < 5 || (letters < 200 && await this.inkRatio(i) > 0.03)) pages.push(i);
    }
    this.scanned = pages;
    this.ocrState = pages.length ? (pages.length * 2 >= this.pdf.numPages ? "needed" : "needed-quiet") : "none";
    this.renderBanner();
    if (this.sidebar.mode === "search") this.sidebar.render();
  }

  /** 작게 그려 본 쪽에서 어두운 점의 비율(본문 글이 있는 쪽은 보통 3% 넘는다) */
  async inkRatio(index) {
    const page = await this.pdf.getPage(index + 1);
    const vp = page.getViewport({ scale: 0.3 });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.ceil(vp.width));
    canvas.height = Math.max(1, Math.ceil(vp.height));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.DISABLE }).promise;
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let dark = 0;
    for (let k = 0; k < d.length; k += 4) if (0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2] < 170) dark++;
    return dark / (canvas.width * canvas.height);
  }

  renderBanner() {
    this.bannerEl?.remove();
    this.bannerEl = null;
    let content = null;
    if (this.ocrState === "needed") {
      content = [
        iconEl("scan"),
        el("div", {}, el("div.t1", { text: "글자 정보가 없는 스캔 PDF입니다" }), el("div.t2", { text: `글자를 인식하면 찾기·밑줄·위키 찾아보기를 쓸 수 있습니다 (${this.scanned.length}쪽)` })),
        el("button.btn.primary.small", { type: "button", text: "글자 인식하기", onclick: () => this.askOCR() }),
        iconButton("close", "닫기 · 찾기 칸에서 다시 인식할 수 있습니다", () => { this.ocrState = "dismissed"; this.renderBanner(); }),
      ];
    } else if (this.ocrState === "running") {
      // 진행 창(2026-11-03 사용자 요청 “기능 전체를 인터랙티브하게”): 지금 읽는 쪽 그림 위로 읽는 줄이 지나가고,
      // 막대·읽은 쪽·찾은 줄·남은 시간·멈추기를 함께 보여 준다. 숫자만 바뀔 때는 updateOCRCard로 고친다
      this.bannerEl = this.ocrCard();
      (this.floatLayer.parentNode ?? this.floatLayer).append(this.bannerEl);
      this.updateOCRCard();
      return;
    } else if (this.ocrState === "finished") {
      const r = this.ocrResult;
      content = [el("span.ocr-done-mark", {}, iconEl("check")), el("div", {},
        el("div.t1", { text: this.ocrDone ? `${this.ocrDone}쪽에서 줄 ${(r?.lines ?? 0).toLocaleString()}개를 읽었습니다${r?.stopped ? " (멈춘 곳까지)" : ""}` : r?.stopped ? "읽기 전에 멈췄습니다" : "인식할 수 있는 글자를 찾지 못했습니다" }),
        this.ocrDone ? el("div.t2", { text: `이제 찾기·밑줄·찾아보기가 됩니다${r?.secs ? ` · ${r.secs < 60 ? `${Math.round(r.secs)}초` : `${Math.floor(r.secs / 60)}분 ${Math.round(r.secs % 60)}초`} 걸렸습니다` : ""}` }) : null)];
    }
    // 일러스트·포토샵 파일을 보는 중(1.13): 글자 인식 안내보다 먼저 보여 준다
    if (this.doc.source && !this.sourceDismissed && this.ocrState !== "running") {
      content = [
        iconEl("save"),
        el("div", {}, el("div.t1", { text: `${this.doc.source} 파일을 보고 있습니다. 원본은 바꾸지 않습니다` }), el("div.t2", { text: document.documentElement.classList.contains("platform-android") ? "메모·표시를 남기려면 PDF로 저장하십시오" : "메모·표시를 남기려면 PDF로 저장하십시오 (Ctrl+S)" })),
        el("button.btn.primary.small", { type: "button", text: "PDF로 저장…", onclick: () => this.saveAsPDF() }),
        iconButton("close", "닫기", () => { this.sourceDismissed = true; this.renderBanner(); }),
      ];
    }
    if (!content) return;
    this.bannerEl = el("div.banner.flyout", {}, content);
    this.floatLayer.append(this.bannerEl);
  }

  /** 툴바 ‘글자 인식’: 글자 없는 쪽이 있으면 인식하고, 없으면 이미 글자가 있다고 알린다 */
  async ocrButtonPressed() {
    if (this.ocrState === "running") return;
    await this.detectScanned();
    if (!this.scanned.length) { this.toast("이 문서는 모든 쪽에 이미 글자 정보가 있습니다. 글자 인식은 스캔한 쪽에만 합니다."); return; }
    this.askOCR();
  }

  /**
   * 글자 인식 범위 묻기(1.21.2, 사용자 요청 “전체를 할지 선택될 페이지를 할지 물었음”).
   * 글자 없는 쪽이 한 쪽뿐이면 묻지 않고 바로 한다. 고른 범위 안의 글자 없는 쪽만 인식한다.
   */
  askOCR() {
    if (!this.pdf || this.ocrState === "running" || !this.scanned.length) return;
    if (this.scanned.length === 1) { this.startOCR(); return; }
    const total = this.pdf.numPages;
    const current = this.viewer.currentPageNumber ?? 1;
    const need = (a, b) => this.scanned.filter((i) => i + 1 >= a && i + 1 <= b); // scanned는 0부터
    const num = (value, label) => el("input.tr-num", { type: "number", min: "1", max: String(total), value: String(value), "aria-label": label });
    const from = num(current, "시작 쪽");
    const to = num(Math.min(total, current + 4), "끝 쪽");
    const scope = (value, label, checked) => el("label.tr-radio", {}, el("input", { type: "radio", name: "ocr-scope", value, checked }), label);
    const close = () => overlay.remove();
    const go = () => {
      const mode = overlay.querySelector("input[name=ocr-scope]:checked")?.value ?? "all";
      let a = 1, b = total;
      if (mode === "page") a = b = current;
      else if (mode === "range") { a = Math.max(1, Math.min(total, Number(from.value) || 1)); b = Math.max(a, Math.min(total, Number(to.value) || a)); }
      const pages = need(a, b);
      close();
      if (!pages.length) { this.toast(a === b ? `${a}쪽에는 이미 글자 정보가 있습니다` : `${a}–${b}쪽에는 이미 글자 정보가 있습니다`); return; }
      this.startOCR(pages);
    };
    const overlay = el("div.sig-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
      el("div.sig-dialog.tr-dialog.flyout", { role: "dialog", "aria-label": "글자 인식 범위" },
        el("h3", { text: "글자 인식 범위" }),
        el("p.sig-lead", { text: `글자 정보가 없는 쪽이 ${this.scanned.length}쪽입니다. 쪽이 많으면 오래 걸리니, 지금 읽을 쪽만 먼저 해도 됩니다. 이미 글자가 있는 쪽은 건너뜁니다.` }),
        el("div.tr-row.sp-scopes", {},
          scope("all", `문서 전체 (글자 없는 ${this.scanned.length}쪽)`, true),
          scope("page", `이 쪽(${current}쪽)만`, false),
          el("label.tr-radio", {}, el("input", { type: "radio", name: "ocr-scope", value: "range" }), from, "–", to, "쪽")),
        el("div.sig-row.end", {},
          el("button.btn", { type: "button", text: "취소", onclick: close }),
          el("button.btn.primary", { type: "button", text: "글자 인식하기", onclick: go }))));
    for (const input of [from, to]) input.addEventListener("focus", () => { overlay.querySelector("input[value=range]").checked = true; });
    this.root.append(overlay);
    overlay.querySelector(".btn.primary").focus();
  }

  /** 글자 인식 진행 창의 뼈대(쪽 그림·읽는 줄·글·막대·멈추기) */
  ocrCard() {
    this.ocrThumb = el("canvas.ocr-thumb", { width: "60", height: "80" });
    return el("div.banner.flyout.ocr-card", { role: "status", "aria-live": "polite" },
      el("div.ocr-sheet", {}, this.ocrThumb, el("div.ocr-scan", { "aria-hidden": "true" })),
      el("div.ocr-body", {},
        el("div.t1.ocr-title"),
        el("div.ocr-bar", {}, el("div.ocr-fill")),
        el("div.t2.ocr-sub")),
      el("button.btn.small.ocr-stop", { type: "button", text: "멈추기", title: "지금까지 읽은 쪽은 남기고 멈춥니다", onclick: (e) => {
        this.ocrStopping = true;
        e.currentTarget.disabled = true;
        e.currentTarget.textContent = "멈추는 중…";
      } }));
  }

  updateOCRCard() {
    const card = this.bannerEl;
    const p = this.ocrProgress;
    if (!card?.classList.contains("ocr-card") || !p) return;
    const secs = (Date.now() - p.startedAt) / 1000;
    const reading = p.reading ?? null;
    card.querySelector(".ocr-title").textContent = reading !== null ? `글자를 읽는 중 · ${reading + 1}쪽` : p.done >= p.total ? "글자 층을 PDF에 넣는 중…" : "글자 인식을 준비하는 중…";
    card.querySelector(".ocr-fill").style.width = `${Math.round(((p.done + (reading !== null ? 0.35 : 0)) / Math.max(1, p.total)) * 100)}%`;
    // 남은 시간은 쪽 두 개를 읽은 뒤부터 어림한다(첫 쪽은 인식기 준비 시간이 섞인다)
    const left = p.done >= 2 && p.done < p.total ? ((secs - p.firstAt) / (p.done - 1)) * (p.total - p.done) : null;
    card.querySelector(".ocr-sub").textContent = [`${p.done}/${p.total}쪽`, p.lines ? `줄 ${p.lines.toLocaleString()}개` : null,
      left !== null ? `약 ${left < 60 ? `${Math.max(1, Math.round(left))}초` : `${Math.round(left / 60)}분`} 남음` : null, p.engine || null].filter(Boolean).join(" · ");
    if (reading !== null && this.ocrThumbPage !== reading) {
      this.ocrThumbPage = reading;
      this.drawOCRThumb(reading);
    }
  }

  async drawOCRThumb(index) {
    const canvas = this.ocrThumb;
    try {
      const page = await this.pdf.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 120 / Math.max(base.width, base.height) });
      if (this.ocrThumbPage !== index || !canvas?.isConnected) return;
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.DISABLE }).promise;
    } catch { /* 그림은 꾸밈이라 못 그려도 된다 */ }
  }

  async startOCR(only = null) {
    if (!this.scanned.length || this.ocrState === "running") return;
    if (this.docMismatch || this.pageEditing) { this.toast(this.docMismatch ? "문서를 닫았다가 다시 여십시오" : "페이지 작업이 끝난 뒤 다시 하십시오"); return; }
    const targets = only ?? this.scanned;
    // 인식하는 사이 쪽 차례가 바뀌면(쪽 편집은 막지만 혹시라도) 결과를 넣지 않는다: 다른 쪽에 글이 들어간다(아스트라 18차)
    const orderKey = this.structKey;
    this.ocrState = "running";
    this.ocrStopping = false;
    this.ocrThumbPage = null;
    this.ocrProgress = { done: 0, total: targets.length, lines: 0, reading: null, engine: "", startedAt: Date.now(), firstAt: 0 };
    this.renderBanner();
    if (this.sidebar.mode === "search") this.sidebar.render();
    let stopped = false;
    try {
      let pages;
      try {
        pages = await runOCR(this.pdf, targets, (done, total, info = {}) => {
          const p = this.ocrProgress;
          if (done === 1 && !p.firstAt) p.firstAt = (Date.now() - p.startedAt) / 1000;
          Object.assign(p, { done, total, reading: info.reading ?? null, lines: info.lines ?? p.lines, engine: info.engine ?? p.engine });
          this.updateOCRCard();
        }, () => this.ocrStopping);
      } catch (err) {
        if (err.code !== "cancelled") throw err;
        // 멈추기: 그때까지 읽은 쪽은 그대로 넣는다
        pages = err.partial ?? [];
        stopped = true;
      }
      this.ocrProgress.reading = null;
      this.ocrProgress.done = this.ocrProgress.total;
      this.updateOCRCard();
      const withText = pages.filter((p) => p.lines.length);
      this.ocrResult = { lines: withText.reduce((n, p) => n + p.lines.length, 0), secs: (Date.now() - this.ocrProgress.startedAt) / 1000, stopped };
      this.ocrDone = withText.length;
      if (withText.length && (this.structKey !== orderKey || this.docMismatch)) throw new Error("인식하는 사이 페이지가 바뀌었습니다. 다시 인식하십시오");
      if (withText.length) {
        const res = await window.yeobaek.applyOCR(withText);
        if (!res.ok) throw new Error(res.error);
        await this.loadPdf(res.bytes, true);
        this.status = "편집됨";
        this.save();
        this.save.flush();
      }
      this.ocrState = "finished";
      this.renderBanner();
      if (this.searchResults?.query) this.runSearch(this.searchResults.query);
      setTimeout(() => { if (this.ocrState === "finished") { this.ocrState = "none"; this.renderBanner(); } }, 6000);
    } catch (err) {
      console.error("글자 인식 실패", err);
      this.ocrState = "needed";
      this.renderBanner();
      this.toast(`글자 인식을 하지 못했습니다: ${err.message ?? err}`);
    }
  }

  // ---------- 저장 ----------

  /**
   * 저장은 한 번에 하나씩, 부른 차례대로 한다. 겹치면 먼저 시작한 옛 저장이 늦게 끝나 새로 지운 표시를 되살린다(아스트라 24차).
   * 차례가 오면 그때의 표시를 저장하므로 마지막 저장이 늘 가장 새 상태다
   */
  saveNow(opts = {}) {
    const seq = (this.saveSeq = (this.saveSeq ?? 0) + 1);
    const run = () => this.saveOnce(seq, opts);
    const p = (this.savePromise ?? Promise.resolve()).then(run, run);
    this.savePromise = p.catch(() => {});
    return p;
  }

  async saveOnce(seq = Infinity, opts = {}) {
    if (this.doc.encrypted) return;
    if (!(await this.settled())) {
      if (this.docMismatch) this.status = "저장 안 됨 · 문서를 닫았다가 다시 여십시오";
      else {
        // 쪽 편집이 아직 끝나지 않았다: 끝나면 저장하도록 다시 걸어 둔다
        this.status = "저장 기다리는 중 · 페이지 작업이 끝나면 저장합니다";
        this.save();
      }
      this.updateTitle();
      return { ok: false };
    }
    // 일러스트·포토샵 원본에는 쓰지 않는다: 바뀐 채로 두고 위쪽 안내로 PDF 저장을 권한다(1.13)
    if (this.doc.source) {
      this.status = "편집됨 · PDF로 저장 전";
      this.updateTitle();
      this.sourceDismissed = false;
      this.renderBanner();
      return { ok: false, source: true };
    }
    // PDF로 저장이 이미 담은 상태를 그 전에 줄 선 저장이 또 쓰지 않는다(아스트라 27차)
    if ((opts.auto || seq <= (this.cleanThrough ?? 0)) && !this.dirty()) return { ok: true, clean: true };
    const rev = this.rev ?? 0;
    this.status = "저장 중…";
    this.updateTitle();
    const res = await window.yeobaek.saveMarks(this.marks.map(stripMark));
    if (res.ok) this.savedRev = Math.max(this.savedRev ?? 0, rev);
    // 저장하는 사이 또 고쳤으면 ‘저장됨’을 띄우지 않는다(그 고친 것은 곧 다시 저장한다)
    if (!res.ok) this.status = "저장 못 함";
    else if ((this.rev ?? 0) === rev) this.status = "저장됨";
    else this._status = "편집됨";
    this.updateTitle();
    if (!res.ok) this.toast(res.error);
    this.lastSave = res;
    if (res.ok) this.afterSave?.();
    return res;
  }

  /** folane:// 링크로 열었을 때(1.26): 그 표시가 있으면 표시로, 없으면 그 쪽으로 */
  jumpTo(jump) {
    if (!jump || !this.pdf) return;
    if (jump.cite) { this.goToCited(jump.cite.label, jump.cite.quote, { byIndex: Boolean(jump.cite.byIndex) }); return; }
    const m = jump.mark && this.mark(jump.mark);
    if (m) { this.revealMark(m.id); this.selectMark(m.id); return; }
    const page = Math.min(this.pdf.numPages, Math.max(1, Number(jump.page) || 1));
    this.goToPage(page - 1);
  }

  /** 일러스트·포토샵 창: 표시를 넣은 PDF를 따로 만들고, 이 창은 그 PDF로 이어서 쓴다 */
  async saveAsPDF() {
    if (!(await this.settled())) { this.toast("문서를 닫았다가 다시 여십시오"); return { ok: false }; }
    if (this.savingAs) return { ok: false };
    this.savingAs = true;
    try {
      const rev = this.rev ?? 0;
      const res = await window.yeobaek.saveAsPDF(this.marks.map(stripMark));
      if (res.canceled) return res;
      if (!res.ok) { this.toast(res.error); return res; }
      this.doc.source = null;
      this.doc.path = res.path;
      this.doc.name = res.name;
      this.titleName.textContent = res.name;
      // 새 PDF에 그때까지의 표시를 담았다. 그사이 또 고쳤으면 그것은 아직 저장할 것으로 남는다(아스트라 24차)
      this.savedRev = Math.max(this.savedRev ?? 0, rev);
      // 아무것도 바뀌지 않았으면 걸려 있던 자동 저장도 거둔다(아스트라 27·28차)
      if ((this.rev ?? 0) === rev) { this.status = "저장됨"; this.cleanThrough = this.saveSeq ?? 0; this.save.cancel?.(); } else { this._status = "편집됨"; this.save(); }
      this.updateTitle();
      this.renderBanner();
      this.toast(`${res.name}(으)로 저장했습니다. 이제 이 PDF에 바로 저장됩니다.`);
      return res;
    } finally {
      this.savingAs = false;
    }
  }

  async flush() {
    if (this.save.pending()) this.save.flush();
    if (this.savePromise) await this.savePromise;
  }

  // ---------- 키보드·메뉴 ----------

  bindKeys() {
    document.addEventListener("keydown", (e) => {
      const typing = e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? this.redo() : this.undo(); return; }
      if (mod && e.key.toLowerCase() === "y" && !typing) { e.preventDefault(); this.redo(); return; }
      if (mod && !e.altKey && (e.code === "KeyF" || e.key.toLowerCase() === "f")) { e.preventDefault(); this.searchInput.focus(); this.searchInput.select(); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); if (this.doc.source) this.saveAsPDF(); else this.save.flush(); return; }
      if (mod && e.key.toLowerCase() === "p") { e.preventDefault(); this.printDocument(); return; }
      if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); this.zoom(1.15); return; }
      if (mod && e.key === "-") { e.preventDefault(); this.zoom(1 / 1.15); return; }
      if (mod && e.key === "0") { e.preventDefault(); this.fitWidth(); return; }
      if (mod && e.shiftKey && e.code === "Digit2") { e.preventDefault(); this.setTwoPages(!this.twoPages); return; }
      if (mod && e.shiftKey && e.code === "KeyH") { e.preventDefault(); this.toggleAllHidden(); return; }
      // 뒤로·앞으로: Alt+←/→(윈도우·브라우저와 같게), 맥은 ⌘[ ⌘]
      if (!typing && e.altKey && !mod && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); e.key === "ArrowLeft" ? this.goBack() : this.goForward(); return; }
      if (!typing && mod && (e.key === "[" || e.key === "]")) { e.preventDefault(); e.key === "[" ? this.goBack() : this.goForward(); return; }
      if (typing || mod || e.altKey) return;
      // 글자 단축키는 자판 자리(e.code)로 본다: 한글 입력 중이면 E가 ‘ㄷ’로 와서 단축키가 안 먹었다.
      // HOU 펜슬 같은 블루투스 펜의 단추도 E(지우개)·P(펜)·B(붓)를 자판처럼 보낸다(2026-11-03 사용자 아이패드 기록)
      const key = /^Key[A-Z]$/.test(e.code || "") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
      const tool = TOOLS.find((t) => t.short.toLowerCase() === key) ?? (key === "b" ? TOOLS.find((t) => t.key === "pen") : null);
      if (tool) {
        // 펜 단추를 누르고 있으면 자판처럼 같은 키가 되풀이돼 지우개가 켜졌다 꺼졌다 했다(1.21.21, 사용자 “아이패드 펜슬 버튼을 바로 인식 안 함”)
        if (e.repeat) { e.preventDefault(); return; }
        // 지우개 단추를 한 번 더 누르면 앞서 쓰던 도구로 돌아간다(펜 단추를 지우개 켜고 끄기로 쓸 수 있게)
        if (tool.key === "eraser" && this.tool === "eraser") this.setTool(this.toolBeforeEraser || "pen");
        else { if (tool.key === "eraser" && this.tool !== "eraser") this.toolBeforeEraser = this.tool; this.setTool(tool.key); }
        e.preventDefault();
        return;
      }
      if (key === "r") { this.ruler.toggle(); e.preventDefault(); return; }
      if (key === "l") { this.readLine.toggle(); e.preventDefault(); return; } // 줄 따라 읽기(1.39)
      // [ ] : 고른 펜 선이 있으면 그 선의, 아니면 펜의 굵기를 한 단계씩
      if (e.key === "[" || e.key === "]") {
        const up = e.key === "]";
        const sel = this.selectedId ? this.mark(this.selectedId) : null;
        if (sel?.kind === "ink") this.setWidth(sel.id, PEN.step(sel.width || PEN.standard, up));
        else this.setPenWidth(PEN.step(this.penWidth, up));
        e.preventDefault();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && this.selectedId) { this.remove(this.selectedId); e.preventDefault(); return; }
      if (e.key === "Escape") { if (this.readLine.on) this.readLine.toggle(false); this.hideBar(); this.selectedId = null; this.clearSelection(); this.setTool("select"); this.drawAll(); }
    });
  }

  bindMenu() {
    const y = window.yeobaek;
    y.on("ui:tool", (key) => this.setTool(key));
    y.on("ui:hide-all", () => this.toggleAllHidden());
    y.on("ui:papers", () => this.findPapersForPage());
    y.on("ui:save", () => this.save.flush());
    y.on("ui:print", () => this.printDocument());
    y.on("ui:obsidian", () => openObsidianSheet(this));
    y.on("ui:citenote", () => openCiteNote(this));
    y.on("ui:jump", (j) => this.jumpTo(j));
    y.on("ui:compress", () => this.openCompress());
    y.on("ui:add-page", () => this.addNotePage());
    y.on("ui:compress-progress", (k, n) => this.compressProgress?.(k, n));
    y.on("ui:translate", () => this.translator.openDialog());
    y.on("ui:speak", (what) => {
      if (what === "page") this.speakPage();
      else if (what === "document") this.speakDocument();
      else if (what === "stop") voice.stopSpeaking();
      else if (what === "save") this.saveSpeech();
      else if (what === "range") this.openSpeakRange();
    });
    y.on("ui:voice-note", (dictate) => this.voiceNoteHere(dictate));
    y.on("ui:toolbar-customize", () => openCustomize(this));
    y.on("ui:ribbon-show", (id) => { if (String(id).startsWith("tab:")) { setTabHidden(id.slice(4), false); this.ribbon?.setTab(id.slice(4)); return; } setRibbonHidden(ribbonHidden().filter((x) => x !== id)); this.ribbon?.renderTools(); });
    y.on("ui:obsidian-settings", () => openObsidianSheet(this, { settingsOnly: true }));
    y.on("ui:guide", () => this.guide.start());
    // 예전 툴바(떠 있는 막대)에서는 ‘공부’ 탭이 없어 더 보기 메뉴로 연다(1.39)
    y.on("ui:study", (what) => {
      if (what === "timer") openTimer(this.moreButton);
      else if (what === "review") openReview({ reader: this, toast: (...a) => this.toast(...a) });
      else if (what === "figures") this.toggleSide("figures");
      else if (what === "line") this.readLine.toggle();
      else openStudyLog({ reader: this, tab: what === "cards" ? "cards" : "log" });
    });
    y.on("ui:rail-align", () => {
      this.rail.setPacked(!this.rail.packed);
      if (!this.showMargin) this.setMargin(true);
      this.toast(this.rail.packed ? "메모를 메모 칸 맨 위부터 차곡차곡 놓습니다" : "메모를 문서의 표시 옆에 맞춰 놓습니다");
    });
    y.on("ui:undo", () => this.undo());
    y.on("ui:redo", () => this.redo());
    y.on("ui:find", () => { if (this.ribbon) { this.ribbon.toggleFind(true); return; } this.searchInput.focus(); this.searchInput.select(); });
    y.on("ui:ruler", () => this.ruler.toggle());
    y.on("ui:zoom", (f) => this.zoom(f));
    y.on("ui:fit", () => this.fitWidth());
    y.on("ui:sidebar", () => this.setSidebar(!this.showSidebar));
    y.on("ui:margin", () => this.setMargin(!this.showMargin));
    y.on("ui:ai", () => this.aiPanel.toggle(true));
    y.on("ai:changed", () => { this.aiPanel.refresh(); this.refreshAIBadge(); });
    // 닫기·떠나기가 보낸 저장 부탁에는 번호가 붙어 온다. 답에 같은 번호를 붙여, 앞서 뒤에서 한 저장의 답을 닫기의 답으로 받지 않게 한다(아스트라 25차)
    y.on("doc:flush", async (requestId = null, closing = false) => {
      let ok = true, saved = false;
      if (closing) lockForClose();
      // 쪽 편집이 아직 화면에 들어오지 않았으면 끝날 때까지 기다렸다 저장하므로, 닫는 쪽에 시간을 더 달라고 알린다(아스트라 21차)
      if (this.pageEditing || this.swapping) {
        try { y.flushHold?.(); } catch {}
        // 끝나지 않았는데 바뀐 표시가 남았으면 저장했다고 답하지 않는다. 닫는 쪽이 사용자에게 묻는다(아스트라 22차)
        if (!(await this.settled()) && !this.docMismatch && this.dirty()) ok = false;
      }
      // 바뀐 것이 있을 때만 저장한다. 원본만 바뀌고 화면에 들어오지 않은 편집은 저장하지 않는다(아스트라 22차)
      if (ok && this.dirty()) {
        // 큰 PDF는 새 표시를 써 넣는 데 4초를 넘기기도 한다(안드로이드 에뮬레이터 3 MB 논문 5.1초). 저장을 시작했다고 알려
        // 닫기가 4초 만에 저장을 끊지 않게 한다. 화면이 멈춰 아무 답도 없을 때만 4초 뒤에 닫힌다(2026-12-14 최종 점검)
        try { y.flushHold?.(); } catch {}
        // 저장하는 사이 또 칠했으면 그것까지 저장한다. 세 번을 해도 남으면 저장하지 못했다고 답해 닫는 쪽이 묻게 한다(1.40)
        for (let i = 0; i < 3 && this.dirty(); i++) {
          const r = await this.saveNow();
          if (r?.ok !== false) { saved = true; continue; }
          if (!r.source && !this.docMismatch) ok = false;
          break;
        }
        if (this.dirty() && !this.doc.source && !this.docMismatch) ok = false;
      }
      y.flushed(ok, requestId, saved);
    });
  }

  // ---------- 색 고르기 ----------

  togglePalette() {
    if (this.paletteEl) { this.paletteEl.remove(); this.paletteEl = null; return; }
    const r = this.colorButton.getBoundingClientRect();
    const swatches = el("div.row", {}, COLORS.map((c) => customColorMenu(el(`button.big${c.key === this.colorKey ? ".on" : ""}`, {
      type: "button", title: c.name, "aria-label": c.name, style: { background: css(c.base) },
      onclick: () => { this.colorKey = c.key; saveSetting("color", c.key); this.refreshChrome(); this.togglePalette(); this.togglePalette(); },
    }), c.key, () => this.setColorKey(this.colorKey))), addColorButton((key) => this.setColorKey(key), { className: "big" }));
    const widths = widthControl(this);
    // 1.38.9: 좁은 화면에서 오른쪽으로 넘쳐 굵기 막대가 잘렸다 → 화면 안에 들어오게 자리를 잡고, 너비·높이를 화면에 맞춘다
    this.paletteEl = el("div.palette.flyout", { style: { left: `${Math.max(8, r.left - 110)}px`, top: `${r.bottom + 6}px`, position: "fixed", maxWidth: "calc(100vw - 16px)", maxHeight: `calc(100dvh - ${Math.round(r.bottom + 14)}px)`, overflowY: "auto", boxSizing: "border-box" } },
      el("h4", { text: "색" }), swatches, el("h4", { text: "펜 굵기" }), widths,
      el("p", { text: "펜을 고르면 문서 위에 굵기 막대가 뜹니다. [ ] 키로 한 단계씩 바꿉니다. 펜으로 긋다가 손을 떼지 않고 꾹 누르고 있으면 반듯한 직선이 됩니다." }));
    document.body.append(this.paletteEl);
    const pr = this.paletteEl.getBoundingClientRect();
    if (pr.right > innerWidth - 8) this.paletteEl.style.left = `${Math.max(8, innerWidth - 8 - pr.width)}px`;
    // 단추가 화면 아래쪽이면 아래 자리가 모자라 → 넉넉한 위쪽으로 연다(코덱스 검토)
    const vh = globalThis.visualViewport?.height ?? innerHeight;
    const below = vh - r.bottom - 14, above = r.top - 14;
    if (this.paletteEl.scrollHeight > below && above > below) {
      const h = Math.min(this.paletteEl.scrollHeight, above);
      Object.assign(this.paletteEl.style, { maxHeight: `${Math.round(above)}px`, top: `${Math.round(Math.max(8, r.top - 6 - h))}px` });
    }
    setTimeout(() => document.addEventListener("mousedown", (e) => {
      if (this.paletteEl && !this.paletteEl.contains(e.target) && !this.colorButton.contains(e.target)) { this.paletteEl.remove(); this.paletteEl = null; }
    }, { once: true }), 0);
  }

  // ---------- 메모 카드용 ----------

  railMarks() {
    const visible = new Set(this.visiblePages());
    return this.marks.filter((m) => {
      // 글상자 글은 쪽 위 글이지 메모가 아니다(맥판에서 메모 카드가 글상자 글을 덮어쓰던 문제)
      if (m.kind === "textbox") return false;
      const shown = m.kind === "note" || m.memo || m.lookup || m.ai || m.voice || this.voiceBusy?.has(m.id) || this.lookups.has(m.id) || this.aiJobs.has(m.id) || m.id === this.activeId;
      if (!shown || !this.cardShown(m)) return false;
      // 1.25(사용자 “다른 쪽으로 넘어가면 이전 메모를 볼 수 없다, 접힌 채로 두면 된다”): 모든 쪽의 메모를 메모 칸에 두고,
      // 보이는 쪽(앞뒤 한 쪽 포함)이 아닌 쪽은 메모 칸이 머리줄만 접어 보인다(rail.js isFar)
      void visible;
      return true;
    });
  }

  /** 지금 보이는 쪽과 그 앞뒤 쪽(메모 칸이 카드를 펼쳐 보이는 쪽) */
  nearPages() {
    const v = this.visiblePages();
    return new Set(v.flatMap((p) => [p - 1, p, p + 1]));
  }

  hasAnyRailItems() {
    return this.marks.some((m) => m.kind !== "textbox" && (m.kind === "note" || m.memo || m.lookup || m.ai || this.lookups.has(m.id) || this.aiJobs.has(m.id)));
  }

  kindLabel(kind) { return KIND_LABEL[kind]; }

  // ---------- 표시 숨기기 ----------

  isShown(m) { return !this.hidden.has(hideKey(m.kind)); }

  /** 메모 칸 카드: 표시를 숨겼으면 숨기고, 메모는 ‘메모’, 찾아본 내용·AI 답은 그 항목을 따른다 */
  cardShown(m) {
    if (!this.hidden.size) return true;
    if (m.kind !== "note" && !this.isShown(m)) return false;
    const hasMemo = m.kind === "note" || !!m.memo || m.id === this.activeId;
    const hasInfo = !!(m.lookup || m.ai || this.lookups.has(m.id) || this.aiJobs.has(m.id));
    return (hasMemo && !this.hidden.has("note")) || (hasInfo && !this.hidden.has("cards"));
  }

  get allHidden() { return HIDE_KINDS.every(([k]) => this.hidden.has(k)); }

  setHidden(keys) { this.hidden = new Set(keys); this.applyHidden(true); }

  toggleAllHidden() { this.setHidden(this.allHidden ? [] : HIDE_KINDS.map(([k]) => k)); }

  applyHidden(redraw) {
    if (this.selectedId && !this.isShown(this.mark(this.selectedId) ?? { kind: "" })) this.selectedId = null;
    this.hideButton.classList.toggle("on", this.hidden.size > 0);
    this.hideButton.setAttribute("aria-pressed", String(this.hidden.size > 0));
    const names = HIDE_KINDS.filter(([k]) => this.hidden.has(k)).map(([, t]) => t);
    this.hideBanner.replaceChildren(
      iconEl("eyeOff"),
      el("span", { text: this.allHidden ? "표시를 모두 숨기고 원본을 보는 중" : `숨긴 표시: ${names.join("·")}` }),
      el("button.link-btn", { type: "button", onclick: () => this.setHidden([]) }, "모두 보이기"));
    this.hideBanner.classList.toggle("hidden", this.hidden.size === 0);
    if (redraw) { this.drawAll(); this.rail.render(); }
  }

  openHideMenu(e) {
    popMenu(e, [
      { label: this.allHidden ? "표시 모두 보이기 (Ctrl+Shift+H)" : "표시 모두 숨기기 (Ctrl+Shift+H)", run: () => this.toggleAllHidden() },
      { sep: true },
      ...HIDE_KINDS.map(([k, t]) => ({ label: `${this.hidden.has(k) ? "   " : "✓ "}${t}`, run: () => {
        const next = new Set(this.hidden);
        if (next.has(k)) next.delete(k); else next.add(k);
        this.setHidden([...next]);
      } })),
    ]);
  }
  kindIcon(kind) { return KIND_ICON[kind]; }
  icon(name) { return icon(name); }
}

// ---------- 도우미 ----------

/** 찾아본 결과에서 AI에 근거로 줄 사전 자료(가까운 문서로 짐작한 것은 쓰지 않는다) */
function referenceText(found) {
  const s = found?.summary;
  if (!s || found.approximate || !s.extract) return null;
  const head = s.extract.length > 700 ? s.extract.slice(0, 700) + "…" : s.extract;
  // ‘합목적성’ → ‘목적론’처럼 다른 이름의 문서로 이어졌으면, 같은 말이 아니라 관련 문서라고 밝힌다
  const bare = (t) => String(t ?? "").replace(/\s*\(.*\)$/, "").replace(/\s+/g, "");
  const note = bare(found.term) && bare(found.term) !== bare(s.title) ? ` — ‘${found.term}’을 찾으면 이어지는 관련 문서` : "";
  return `위키백과 ‘${s.title}’${s.description ? ` (${s.description})` : ""}${note}: ${head}`;
}

/** 칸 왼쪽 가장자리에 끌개를 붙인다. 너비는 240~640px, store(key)에 기억한다. 최소보다 70px 넘게 더 밀면 onCollapse(접기). */
function attachResizer(pane, key, fallback, onResize, onCollapse = null) {
  pane.style.width = `${Math.min(640, Math.max(240, Number(store(key, fallback)) || fallback))}px`;
  const grip = el("div.pane-grip", { title: "끌어서 너비 바꾸기" });
  pane.grip = grip;
  pane.append(grip);
  // AI 칸은 그릴 때마다 내용을 통째로 바꿔서(aipanel replaceChildren) 끌개가 빠졌다(1.18.1, 사용자 “물어보기 창도 메모 창처럼 크기 조절”). 빠지면 다시 붙인다
  new MutationObserver(() => { if (grip.parentNode !== pane) pane.append(grip); }).observe(pane, { childList: true });
  grip.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    try { grip.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    grip.classList.add("dragging");
    const startX = e.clientX, startW = pane.getBoundingClientRect().width;
    let collapse = false;
    const move = (ev) => {
      const want = startW - (ev.clientX - startX);
      collapse = !!onCollapse && want < 240 - 70;
      pane.classList.toggle("folding", collapse);
      pane.style.width = `${Math.min(640, Math.max(240, want))}px`;
      onResize();
    };
    const up = () => {
      grip.classList.remove("dragging");
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      pane.classList.remove("folding");
      if (collapse) { pane.style.width = `${Math.round(startW)}px`; onCollapse(); return; }
      saveSetting(key, Math.round(pane.getBoundingClientRect().width));
      onResize();
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
  });
}

function normalizeMark(m) {
  return { parts: [], paths: [], width: 2, point: null, memo: "", lookup: null, ai: null, voice: null, text: null, ...m };
}

function stripMark(m) {
  const { id, kind, color, text, memo, lookup, ai, voice, parts, paths, width, page, point, rect, image, content, size, runs } = m;
  return { id, kind, color, text, memo, lookup, ai, voice, parts, paths, width, page, point, ...(PICTURE.has(kind) ? { rect, image } : {}), ...(kind === "textbox" ? { rect, content, size, ...(runs?.length ? { runs } : {}) } : {}) };
}

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}

/** 같은 줄 사각형끼리 합친다 (세로로 절반 넘게 겹치면 같은 줄). 위쪽 줄부터. */
function distToSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function projectOnto(p, edge) {
  const t = (p[0] - edge.origin[0]) * edge.axis[0] + (p[1] - edge.origin[1]) * edge.axis[1];
  return [edge.origin[0] + edge.axis[0] * t, edge.origin[1] + edge.axis[1] * t];
}

/** 손떨림을 줄이도록 가까운 점을 버리고 이웃 점과 평균을 낸다. */
function smooth(points) {
  const r2 = (v) => Math.round(v * 100) / 100;
  const keep = (p) => (p.length > 2 ? [r2(p[0]), r2(p[1]), r2(p[2])] : [r2(p[0]), r2(p[1])]);
  if (points.length < 3) return points.map(keep);
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    const q = [(a[0] + 2 * b[0] + c[0]) / 4, (a[1] + 2 * b[1] + c[1]) / 4];
    if (b.length > 2) q.push(b[2]);
    out.push(q);
  }
  out.push(points[points.length - 1]);
  return out.map(keep);
}

/** 펜 누르는 힘(0~1). 마우스·손가락은 null(굵기 그대로) */
function penPressure(e) {
  return e.pointerType === "pen" && e.pressure > 0 ? e.pressure : null;
}

function withPressure(p, pressure) {
  return pressure == null ? p : [p[0], p[1], pressure];
}

/** 누르는 힘에 따른 굵기 배율(맥판 InkPressure.factor와 같다): 살짝 누르면 0.35배, 세게 누르면 1.65배 */
export function pressureFactor(p) {
  return 0.35 + 1.3 * Math.max(0, Math.min(1, p));
}

/** 펜 선 그리기: 누르는 힘이 있으면 마디마다 굵기를 바꿔 그린다 */
function inkPath(add, vp, pts, width, color) {
  const xy = pts.map((p) => vp.convertToViewportPoint(p[0], p[1]));
  if (!pts.some((p) => p.length > 2)) {
    const d = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
    add("path", { d, fill: "none", stroke: color, "stroke-width": width, "stroke-linecap": "round", "stroke-linejoin": "round" });
    return;
  }
  // 1.32(사용자 “스타일러스로 쓰면 깨진다”): 마디마다 따로 그리면 둥근 끝이 겹쳐 얼룩지고 계단처럼 보였다 → 굵기가 바뀌는 윤곽 하나로 채운다
  const poly = outline(xy.map(([x, y], i) => [x, y, pts[i][2] ?? 0.5]), width);
  add("path", { d: outlinePath(poly), fill: color, stroke: "none" });
}

/** 두 글이 얼마나 같은지(0~1): 띄어쓰기·문장 부호를 빼고 두 글자씩 묶어 견준다(다이스 계수) */
/**
 * 쪽 글의 겉모양만으로 글자 층이 깨졌는지(1.29.1). true 깨짐 · null 모름(글자 인식으로 더 본다).
 * 규칙은 translate-core.js textLooksBroken과 같고, 고른 글에 제어·사설 영역·대체 문자가 섞였으면 깨짐으로 본다
 */
function layerVerdict(pageText, picked = "") {
  const odd = /[\u0000-\u0008\u000E-\u001F\uE000-\uF8FF\uFFFD]/;
  if (odd.test(picked)) return true;
  const t = String(pageText || "");
  const nonSpace = t.replace(/\s/g, "");
  if (nonSpace.length < 40) return null;
  if ((nonSpace.match(/[\u0000-\u0008\u000E-\u001F\uE000-\uF8FF\uFFFD]/g) || []).length / nonSpace.length >= 0.05) return true;
  const runs = t.match(/[\uAC00-\uD7A3]+/g) || [];
  const syllables = runs.reduce((n, r) => n + r.length, 0);
  if (syllables >= 60 && syllables / runs.length > 5.5) return true;
  if (syllables >= 60) {
    const freq = new Map();
    for (const ch of runs.join("")) freq.set(ch, (freq.get(ch) || 0) + 1);
    if (Math.max(...freq.values()) / syllables >= 0.13) return true;
  }
  const words = t.match(/[A-Za-z]{2,}/g) || [];
  if (words.length >= 20 && words.filter((w) => /[aeiouyAEIOUY]/.test(w)).length / words.length < 0.6) return true;
  // 겉으로 멀쩡해 보여도 깨진 층(‘생성형 인공지능’ → ‘리덴셜그 역량기반’)이 있어, 여기서는 ‘깨짐’만 판정한다
  return null;
}

/**
 * 한국어 글이 조사·어미처럼 흔한 글자를 쓰는 비율(0~1). 한글이 200자 안 되면 null.
 * 보통 글은 0.35 넘게(발표 장표·보고서도 0.27 넘음, 2026-12-14 한국어 PDF 71편), 글자 짝이 어긋나 깨진 층은 훨씬 낮다
 */
const COMMON_KO = new Set("이의다는에을를고하가한로서도과적와지기으있수것대들되며그사인니라어게면해");
function koreanCoverage(text) {
  const syl = String(text || "").match(/[\uAC00-\uD7A3]/g) || [];
  if (syl.length < 200) return null;
  let n = 0;
  for (const c of syl) if (COMMON_KO.has(c)) n++;
  return n / syl.length;
}

/** 글자 쌍 겹침(짧은 쪽을 분모로, translate-core textOverlap과 같은 방식) */
function overlapText(a, b) {
  const pairs = (t) => {
    const c = [...String(t).normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "")];
    const out = new Map();
    for (let i = 0; i + 1 < c.length; i++) { const k = c[i] + c[i + 1]; out.set(k, (out.get(k) || 0) + 1); }
    return { out, n: Math.max(0, c.length - 1) };
  };
  const x = pairs(a), y = pairs(b);
  if (!x.n || !y.n) return 0;
  let common = 0;
  for (const [k, v] of x.out) common += Math.min(v, y.out.get(k) || 0);
  return common / Math.min(x.n, y.n);
}

function similarText(a, b) {
  const pairs = (t) => {
    const c = [...String(t).normalize("NFC").replace(/[^\p{L}\p{N}]/gu, "")];
    const out = new Map();
    for (let i = 0; i + 1 < c.length; i++) { const k = c[i] + c[i + 1]; out.set(k, (out.get(k) || 0) + 1); }
    return { out, n: Math.max(0, c.length - 1) };
  };
  const x = pairs(a), y = pairs(b);
  if (!x.n || !y.n) return String(a).trim() === String(b).trim() ? 1 : 0;
  let common = 0;
  for (const [k, v] of x.out) common += Math.min(v, y.out.get(k) || 0);
  return (2 * common) / (x.n + y.n);
}

/**
 * 펜 지우개로 볼 누름: 펜 끝 지우개(button 5·buttons 32), 휴대폰·태블릿에서 펜 옆 단추(S펜, button 2·buttons 2).
 * 어떤 갤럭시 탭은 단추를 누른 S펜을 마우스 오른쪽 단추로 알려 와서, 태블릿에서는 그것도 지우개로 본다(2026-11-03 “버튼 인식이 잘 안 됨”)
 */
function penEraserButton(e, touchMode, reader) {
  // 안드로이드가 직접 알린 S펜 옆 단추(pen:button, 1.21.20)
  if (e.pointerType === "pen" && reader?.penButtonDown) return true;
  if (e.pointerType === "pen") return e.button === 5 || !!(e.buttons & 32) || (touchMode && (e.button === 2 || !!(e.buttons & 2)));
  return touchMode && e.pointerType === "mouse" && !!(e.buttons & 2) && !isIOSTouch();
}

/** 메모의 AI 대화를 AI 창에 보일 때 첫 질문 줄 */
function markQuestion(kind, term) {
  const t = String(term ?? "").trim();
  const short = t.length > 40 ? `${t.slice(0, 40)}…` : t;
  return kind === "translate" ? `“${short}” 번역해 줘` : kind === "voice-summary" ? "녹음을 요약해 줘"
    : kind === "passage" ? `“${short}” 대목을 풀어 줘` : `‘${short}’ 뜻을 설명해 줘`;
}

/**
 * 글자 층(.textLayer)에서 글 raw가 있는 자리를 Range로(빈칸은 무시하고 견준다). 못 찾으면 앞 40자로만 찾고, 그래도 없으면 null
 */
function findRange(layer, raw) {
  const span = findSpan(layer, raw);
  if (!span) return null;
  return spanRange(span, 0, span.len);
}

/** 글자 층에서 raw가 있는 곳: 공백을 뺀 글자들(at)과 그 안의 시작·길이 */
function spanRange({ at, start }, from, to) {
  const [a, ai] = at[start + from], [b, bi] = at[start + to - 1];
  const range = document.createRange();
  range.setStart(a, ai);
  range.setEnd(b, bi + 1);
  return range;
}

/**
 * 읽는 낱말 칠하기(1.26): 토막의 읽는 글(say)에서 비율 f 자리의 낱말을 찾아, 문서 글(raw)의 같은 낱말부터 몇 낱말을 칠할 범위.
 * say는 문헌 표시·원어를 뺀 글이라 raw와 낱말 수가 다르다. 앞 두 글자로 차례대로 맞춰 가며 짝을 찾는다
 */
function wordWindow(span, raw, say, f, size = 3) {
  const rawToks = [], sayToks = String(say).split(/\s+/).filter(Boolean);
  let off = 0;
  for (const t of String(raw).split(/\s+/).filter(Boolean)) { rawToks.push({ t, off, n: t.length }); off += t.length; }
  if (!rawToks.length || !sayToks.length) return null;
  const key = (t) => t.replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toLowerCase();
  // 읽는 글의 비율 → 낱말 번호
  let pos = f * say.length, si = 0, acc = 0;
  for (; si < sayToks.length - 1; si++) { acc += sayToks[si].length + 1; if (acc > pos) break; }
  // 읽는 글 낱말 → 문서 글 낱말(차례대로 맞추고, 못 맞추면 비율로)
  let ri = 0, mapped = 0;
  for (let j = 0; j <= si; j++) {
    const k = key(sayToks[j]);
    let hit = -1;
    for (let r = ri; r < Math.min(rawToks.length, ri + 8); r++) if (k && key(rawToks[r].t) === k) { hit = r; break; }
    if (hit >= 0) { mapped = hit; ri = hit + 1; } else { mapped = Math.min(rawToks.length - 1, ri); ri = mapped + 1; }
  }
  const a = rawToks[Math.min(mapped, rawToks.length - 1)], b = rawToks[Math.min(mapped + size - 1, rawToks.length - 1)];
  const from = Math.min(a.off, span.len - 1), to = Math.min(b.off + b.n, span.len);
  return to > from ? spanRange(span, from, to) : null;
}

/**
 * 근거 구절 찾기. AI가 가운데를 줄임표(…)로 뺀 구절은 토막마다 찾아 차례대로 가까이(400글자 안) 있을 때 처음부터 끝까지 칠한다(아스트라 5차)
 */
/** 줄임표로 뺀 자리(| = 조각 사이)에 부정어가 있는지 */
const GAP_NEG = ["not", "never", "no", "none", "neither", "nor", "without", "안"].map((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${[...w].join("\\|?")}(?=$|[^\\p{L}\\p{N}])`, "iu"));
function gapNegated(gap) {
  return GAP_NEG.some((re) => re.test(gap)) || /(않|못|없|아니)/.test(gap.replace(/\|/g, ""));
}

function findSpan(layer, raw) {
  const parts = String(raw).split(/\s*(?:\[\s*…\s*\]|\(\s*…\s*\)|…|\.{3,})\s*/).filter((t) => normText(t).length > 0);
  if (parts.length < 2) return findSpanOne(layer, raw);
  // 토막이 짧으면(6글자 아래, ‘not’·‘50점’) 찾지 않는다: 짧은 토막을 버리면 부정어·숫자가 빠진 채 칠해졌다(아스트라 6차)
  if (parts.some((t) => normText(t).length < 6)) return null;
  const hits = parts.map((t) => findSpanOne(layer, t));
  if (hits.some((h) => !h)) return null;
  for (let k = 1; k < hits.length; k++) {
    const gap = hits[k].start - (hits[k - 1].start + hits[k - 1].len);
    if (gap < 0 || gap > 400) return null;
    // 줄임표로 뺀 자리에 부정어가 있으면 원문과 다른 뜻으로 옮긴 것이다
    let said = "";
    // 띄어 읽는 자리는 근거 찾기와 같은 규칙: 한 낱말을 두 조각(‘n’ ‘ot’)으로 그린 PDF도 한 낱말로 읽는다(아스트라 7차)
    const at = hits[0].at;
    // 조각 사이는 ‘빈칸일 수도 있는 자리’(|)로 읽는다: 조각 안의 빈칸은 빈칸, 빈칸 조각을 사이에 두면 빈칸, 바로 이어진 두 조각·줄 끝은 |
    // 부정어가 | 를 건너 있거나 | 에서 시작·끝나도 찾는다(‘was’ ‘n’ ‘ot very’, ‘전혀’ ‘안 나타났다’, 아스트라 9·10차)
    for (let x = hits[k - 1].start + hits[k - 1].len; x < hits[k].start; x++) {
      const [n, i] = at[x], nx = at[x + 1];
      said += n.data[i];
      if (!nx) continue;
      if (nx[0] === n) said += /\s/.test(n.data.slice(i + 1, nx[1])) ? " " : "";
      else said += i < n.data.length - 1 || nx[1] > 0 || !(nx[2] === at[x][2] + 1 || (nx[3] && nx[2] === at[x][2] + 2)) ? " " : "|";
    }
    if (gapNegated(said)) return null;
  }
  return { at: hits[0].at, start: hits[0].start, len: hits.at(-1).start + hits.at(-1).len - hits[0].start };
}

/** 이번 실행만의 표시(쪽 차례 열쇠가 다른 실행에서 만든 대화와 겹치지 않게) */
const READER_SESSION = Math.random().toString(36).slice(2, 10);

/**
 * 글자 인식 글의 수 읽기: 글자 인식은 빼기(−)를 붙임표로, 붙은 붙임표를 떨어진 낱말로 읽곤 한다.
 * 따로 선 붙임표는 앞 낱말이 수로 끝나지 않으면 빼기로, 글자에 붙은 붙임표(COVID-19)는 떼어 빼기로 읽는다. 구절과 인식 글 양쪽에 똑같이 쓴다
 */
function ocrNumbers(str) {
  const t = String(str).normalize("NFC").replace(/(\p{L})[-\u2013\u2014](?=\.?\d)/gu, "$1 \u2212").split(/\s+/);
  return t.map((w, k) => (/^[-\u2013\u2014]$/.test(w) && /^\.?\d/.test(t[k + 1] ?? "") && !(k && /\p{N}$/u.test(t[k - 1])) ? "\u2212" : w)).join(" ");
}

/** 근거 찾기의 글자 자리 둘(at 항목)이 붙어 있는지: 같은 조각 안에서 이웃하거나, 바로 이어진 두 조각의 끝 글자와 첫 글자(한 낱말을 두 조각으로 나눠 그린 PDF) */
const gluedAt = (a, b) => !!a && !!b && (a[0] === b[0] ? a[1] + 1 === b[1] : a[2] + 1 === b[2] && a[1] === a[0].data.length - 1 && b[1] === 0);

function findSpanOne(layer, raw) {
  const nodes = [];
  // 줄 끝(pdf.js가 넣는 BR)은 낱말 사이로 본다: 조각 차례를 하나 건너뛰어 앞뒤 조각이 붙지 않게(아스트라 8차: 두 줄 ‘was’ / ‘not’이 ‘wasnot’으로 읽혀 줄임표 틈의 not을 놓침)
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT | (NodeFilter.SHOW_ELEMENT ?? 0));
  let ord = 0, br = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 1) { if (n.tagName === "BR") { ord++; br = true; } continue; }
    nodes.push([n, ord++, br]);
    br = false;
  }
  let flat = "";
  const at = [];
  // at: [조각, 조각 안 자리, 조각 차례, 바로 앞이 줄 끝인지]. 빈칸만 있는 조각을 사이에 둔 두 조각은 붙은 것이 아니다(아스트라 6차)
  nodes.forEach(([n, ni, nb]) => { for (let i = 0; i < n.data.length; i++) if (!/\s/.test(n.data[i])) { flat += n.data[i]; at.push([n, i, ni, nb]); } });
  const want = String(raw).replace(/\s+/g, "");
  if (!want) return null;
  let start = flat.indexOf(want), len = want.length;
  if (start < 0) {
    // 앞 40글자와 뒤 30글자가 모두 맞는 자리(가운데만 조금 다름). 끝을 못 찾으면 아래 글자 맞추기로 넘긴다
    // (아스트라 4차: 마침표 하나 더 붙은 구절을 앞 40글자만 칠함)
    const head = want.slice(0, 40), tail = want.slice(-30);
    start = flat.indexOf(head);
    const end = start >= 0 ? flat.indexOf(tail, start + head.length - 1) : -1;
    if (start >= 0 && end > start && end - start < want.length * 1.6) {
      len = end + tail.length - start;
      if (!alignedEnough(normText(want), normText(flat.slice(start, start + len)))) start = -1;
    } else start = -1;
  }
  if (start < 0) {
    // 1.38.17: AI가 따옴표·문장 부호·줄 끝 붙임표를 조금 다르게 옮기거나 조사를 바꿔 적어도 찾는다(글자·숫자만 견주고 조각 맞추기)
    const keep = [];
    let norm = "";
    for (let k = 0; k < flat.length; k++) { const c = normChar(flat[k]); norm += c; for (let j = 0; j < c.length; j++) keep.push(k); }
    const hit = fuzzyFind(norm, normText(raw));
    if (!hit) return null;
    start = keep[hit.start];
    len = keep[Math.min(keep.length - 1, hit.start + hit.len - 1)] - start + 1;
  }
  // 구절이 ‘−5%’·‘.52’처럼 부호·소수점으로 시작하는데 비슷하게 찾느라 숫자부터 잡혔으면, 원문의 그 소수점·부호까지 앞으로 넓힌다
  // (아스트라 9차: 마침표 하나 다른 ‘-5% …’·‘.52 …’ 구절을 못 찾음)
  {
    const rl = (String(raw).trim().match(/^[\u2212\-+\u2013\u2014]?\.?(?=\d)/u) || [""])[0];
    const c = (x) => (x ? x[0].data[x[1]] : "");
    if (rl && /\d/.test(c(at[start]))) {
      if (rl.endsWith(".") && c(at[start - 1]) === "." && gluedAt(at[start - 1], at[start])) { start--; len++; }
      // 넓히는 것은 원문에서도 부호일 때만: 앞이 수면 범위·빼기(‘3 - 5’, ‘3 − 5’), 붙임표는 앞 글자·숫자에 붙었거나 수와 떨어졌으면 아니다(아스트라 10차)
      const s0 = at[start - 1], s1 = at[start - 2], cs = c(s0);
      const isSign = cs === "\u2212" ? !(s1 && /\p{N}/u.test(c(s1)))
        : /[-+\u2013\u2014]/.test(cs) && !(s1 && /[\p{L}\p{N}]/u.test(c(s1)) && (gluedAt(s1, s0) || !gluedAt(s0, at[start])));
      if (/^[\u2212\-+\u2013\u2014]/.test(rl) && isSign) { start--; len++; }
    }
  }
  // 낱말 가운데서 시작하고 그 앞이 부정 접두어면 다른 문장이다(아스트라 4차: ‘safe for all’이 ‘unsafe for all’ 안에서 찾아짐)
  // 앞에 붙은 글자들이 부정 접두어면 다른 문장이다. 줄 처음에서 시작하면 앞 줄 끝에 홀로 남은 한글 접두어도 본다(‘미’ / ‘승인’, 아스트라 9·11차)
  if (/^[\p{L}]/u.test(normText(raw))) {
    // 붙은 글자들의 끝 부분 어디든 부정 접두어면 거부(붙어 그린 두 조각 ‘was’+‘unsafe’의 ‘asun’, 한 낱말 ‘영구비공개’의 ‘비’, 아스트라 12차)
    // 붙은 글자들의 끝 부분 어디든 부정 접두어면 거부(‘was’+‘unsafe’의 un, ‘영구비’+‘공개’의 비, 아스트라 12·14차).
    // 빈칸 없이 붙여 그린 굵은 ‘The main’+‘effect’도 ‘in’으로 끝나 빠진다(쪽은 열림). 소문자로 바꾸면 길이가 달라지는 글자(İ)가 있어 끝 부분마다 바꾼다
    const run = prefixRun(at, start);
    for (let k = 0; k < run.length; k++) if (NEG_PREFIX.test(run.slice(k).toLowerCase())) return null;
    // 줄 처음에서 시작하고 앞 줄이 부정 접두어 글자로 끝나면(‘영구비’ / ‘공개’, ‘안건을미’ / ‘승인’) 한 낱말인지 알 수 없어 칠하지 않는다.
    // ‘이미’ / ‘공개된’도 같은 꼴이라 함께 빠진다(쪽은 열림, 아스트라 13차)
    if (!run && /[불비무미반몰]$/.test(wrappedWord(at, start))) return null;
  }
  // 숫자는 띄어쓰기와 바로 앞 부호를 살린 원래 글로 견준다(아스트라 4차: 띄어쓰기를 빼고 견주면 ‘was −5%’의 부호를 놓침)
  // 붙어 있는지: 같은 조각 안에서 이웃하거나, 앞 조각 끝 글자와 뒤 조각 첫 글자(한 낱말·한 수를 두 조각으로 나눠 그린 PDF)
  const glued = gluedAt;
  const real = [];
  for (let k = start; k < start + len; k++) { const [n, i] = at[k]; if (k > start && !glued(at[k - 1], at[k])) real.push(" "); real.push(n.data[i]); }
  const pk = at[start - 1], nk = at[start + len];
  const ch = (x) => x ? x[0].data[x[1]] : "";
  const sep = (a, b) => (glued(a, b) ? "" : " ");
  // 찾은 글이 수로 시작하면 바로 앞 부호만 그 수에 붙인다. PDF가 부호와 수를 떼어 그려도(‘−’ 조각, 빈칸 조각, ‘5%’ 조각) 놓치지 않게(아스트라 7차).
  // 앞의 다른 수(‘Group 5 −5’의 5)는 넣지 않는다(아스트라 8차: 앞 수가 구절의 수로 잘못 맞음). 붙임표·대시는 앞이 글자·숫자가 아닐 때만 부호
  const ppk = at[start - 2];
  // 두 수 사이의 부호(‘3−5’, ‘Group 5 −5’)는 범위·빼기인지 음수인지 정할 수 없다: 뒤 수에서 시작하는 구절은 칠하지 않는다(아스트라 11차)
  // 줄이 바뀌어도 같다: ‘lasted 3’ / ‘–5 days’는 범위다. ‘Figure 1’ / ‘−0.05’처럼 음수인 경우도 함께 빠진다(쪽은 열림, 아스트라 14차)
  if (/^\.?\d/.test(ch(at[start]) + ch(at[start + 1])) && pk && /[\u2212\-+\u2013\u2014]/.test(ch(pk)) && ppk && /\p{N}/u.test(ch(ppk))) return null;
  // 붙임표가 수에 붙어 있으면 부호다(‘was -5%’, 아스트라 9차). 앞 글자·숫자에 붙은 것(COVID-19)이나 수와 떨어지고 앞에 글자·숫자가 있는 것(‘3 - 5’)은 아니다
  const lead = /^\.?\d/.test(ch(at[start]) + ch(at[start + 1])) && pk
    ? ch(pk) === "\u2212" ? "\u2212"
    : /[-+\u2013\u2014]/.test(ch(pk)) && !(ppk && /[\p{L}\p{N}]/u.test(ch(ppk)) && (glued(ppk, pk) || !glued(pk, at[start]))) ? ch(pk) : ""
    : "";
  // 끝 숫자 뒤의 % 같은 기호도 함께 본다(아스트라 5차: ‘5%.’ 구절에서 %가 빠짐). 빈칸을 사이에 둔 ‘5’ ‘%’도 같은 수다(아스트라 7차)
  let after = "";
  for (let k = start + len, prev = at[start + len - 1], n = 0; k < at.length && n < 2 && !/[\p{L}\p{N}]/u.test(at[k][0].data[at[k][1]]); prev = at[k], k++, n++) after += sep(prev, at[k]) + at[k][0].data[at[k][1]];
  // 찾은 자리 바로 뒤·앞에 숫자가 이어지면 다른 수다(아스트라 5차: ‘50’이 ‘500’ 안에서 찾아짐)
  const rawN = normText(raw);
  if (/\p{N}$/u.test(rawN) && glued(at[start + len - 1], nk) && /\p{N}/u.test(ch(nk))) return null;
  if (/\p{N}$/u.test(rawN) && glued(at[start + len - 1], nk) && /[.,]/.test(ch(nk)) && glued(nk, at[start + len + 1]) && /\p{N}/u.test(ch(at[start + len + 1]))) return null;
  if (/^\p{N}/u.test(rawN) && glued(pk, at[start]) && /\p{N}/u.test(ch(pk))) return null;
  // 붙은 소수점·쉼표 바로 뒤에서 시작한 수는 다른 수의 일부다(‘1,500’의 500, 아스트라 6차 · ‘.52’의 52, 아스트라 9차)
  if (/^\p{N}/u.test(rawN) && /^\d/.test(ch(at[start])) && glued(pk, at[start]) && /[.,]/.test(ch(pk))) return null;
  // 찾은 자리가 부호로 시작하고 구절이 그 수를 음수로 읽는데, 원문에서는 범위·빼기의 기호면(‘3 − 5’, ‘3 - 5’) 다른 뜻이다(아스트라 10차)
  if (/^[\u2212\-+\u2013\u2014]$/.test(ch(at[start])) && /^[-+]/.test(numberTokens(raw)[0] ?? "") && pk) {
    const cs = ch(at[start]);
    // 앞이 수면(붙었든 떨어졌든, ‘3 –5’) 범위인지 음수인지 몰라 거부. 붙임표가 앞 글자에 붙었거나(COVID-19) 수와 떨어졌으면(‘was - 5’) 부호 아님(아스트라 12차)
    const range = /\p{N}/u.test(ch(pk)) || (cs !== "\u2212" && /\p{L}/u.test(ch(pk)) && (glued(pk, at[start]) || !glued(at[start], at[start + 1])));
    if (range) return null;
  }
  if (!numbersAgree(raw, lead + real.join("") + after)) return null;
  // 구절이 부호째 적었고 원문의 부호가 찾은 자리 바로 앞에 있으면(조각이 나뉘거나 문장 부호가 달라 비슷하게 찾음) 부호까지 칠한다(아스트라 8차)
  if (lead && /^[-+]/.test(numberTokens(raw)[0] ?? "")) { start--; len++; }
  // 끝 숫자에 붙은 %는 칠할 자리에도 넣는다(아스트라 6차: ‘5%’ 구절이 5까지만 칠해짐)
  if (/\p{N}$/u.test(rawN) && /[%‰]/.test(String(raw).replace(/\s/g, "")) && /[%‰]/.test(ch(nk))) len++;
  return { at, start, len };
}

/** 찾은 자리 바로 앞에 붙은 글자들(빈칸·문장 부호에서 멈춤, 네 글자까지) */
const NEG_PREFIX = /^(un|non|in|im|il|ir|dis|불|비|무|미|반|몰)$/;
/**
 * 줄 끝에서 나뉜 한글 낱말: 찾은 자리가 줄 처음이고 앞 줄 끝에 한글 낱말이 홀로 있으면 그 낱말(‘이 안건을 미’ / ‘승인’ → ‘미’).
 * 앞 줄 끝 낱말 전체가 부정 접두어일 때만 본다: ‘이미’ / ‘공개된’의 ‘이미’는 접두어가 아니다(아스트라 9·11차)
 */
function wrappedWord(at, start) {
  const a = at[start - 1], b = at[start];
  if (!a || !b || !b[3] || b[1] !== 0 || a[1] !== a[0].data.length - 1 || a[2] + 2 !== b[2]) return "";
  if (!/\p{Script=Hangul}/u.test(a[0].data[a[1]]) || !/\p{Script=Hangul}/u.test(b[0].data[b[1]])) return "";
  // 앞 줄 끝 낱말 전체를 모은다: 붙어 있는 글자만 거슬러 간다(빈칸 조각을 사이에 두고 따로 그린 ‘미’도 한 낱말, 아스트라 12차)
  let w = "";
  for (let k = start - 1; k >= 0 && /\p{L}/u.test(at[k][0].data[at[k][1]]); k--) {
    w = at[k][0].data[at[k][1]] + w;
    if (!(k > 0 && gluedAt(at[k - 1], at[k]))) break;
  }
  return w;
}

function prefixRun(at, start) {
  let run = "";
  for (let k = start - 1; k >= 0 && run.length < 4; k--) {
    const [n, i] = at[k], [n2, i2] = at[k + 1];
    // 같은 조각 안에서 붙어 있거나, 앞 조각의 끝 글자와 뒤 조각의 첫 글자로 붙은 것(한 낱말을 두 조각으로 나눠 그린 PDF, 아스트라 5차)
    const glued = n === n2 ? i + 1 === i2 : at[k][2] + 1 === at[k + 1][2] && i === n.data.length - 1 && i2 === 0;
    if (!glued || !/\p{L}/u.test(n.data[i])) break;
    run = n.data[i] + run;
  }
  return run;
}

/** 견주기용 글자: 글자·숫자만 남기고 소문자로(문장 부호·따옴표·붙임표는 빈 문자열) */
function normChar(ch) {
  const c = ch.normalize("NFKC").toLowerCase();
  return /[\p{L}\p{N}]/u.test(c) ? c : "";
}
function normText(s) { let o = ""; for (const ch of String(s).normalize("NFC")) o += normChar(ch); return o; }

/**
 * 비슷한 자리 찾기: 찾을 글을 6글자 조각으로 나눠 본문에서 같은 조각이 나오는 자리마다 ‘찾을 글이 시작할 자리’에 표를 던지고,
 * 표가 가장 많은 자리를 고른다. 조각의 40% 넘게 맞아야 찾은 것으로 본다. 돌려주는 것: { start, len } 또는 null
 */
/** 글자 층에서 pdf.js 글 조각 하나하나의 span. 찾기 강조처럼 그 안에 끼운 span은 뺀다(세면 글 조각 수가 PDF와 어긋났다, 아스트라 검수) */
function itemSpans(layer) {
  return [...layer.querySelectorAll("span")].filter((s) => {
    if (s.classList.contains("markedContent")) return false;
    const up = s.parentElement?.closest("span:not(.markedContent), .textLayer");
    return !up || up.classList.contains("textLayer");
  });
}

/**
 * 찾은 자리가 근거 구절과 거의 같은지(아스트라 검수: 조각 맞추기만으로는 ‘승인했다’를 ‘거부했다’ 자리에서, ‘하지 않았다’를 ‘했다’로 옮긴 구절도 찾았다).
 * 근거 구절 전체를 찾은 자리 안 어디에 맞춰도 되게(앞뒤는 공짜) 고친 글자 수를 센다. 원문에만 있는 글자(빠뜨린 ‘않’)도 센다.
 * 짧은 구절은 한 글자, 긴 구절은 4%(최대 4글자)까지. 그 안에서도 뜻이 바뀔 수 있는 고침은 받지 않는다(아스트라 4차: increase↔decrease는 두 글자):
 *  - 바꾼 글자는 한글 조사·어미(는↔가, 다↔요)나 받침만 다른 글자(한↔함)일 때만. 영문·숫자 글자를 바꾼 것은 다른 문장이다
 *  - 빠지거나 더해진 글자는 한 군데 4글자까지, 부정어(not·un·안·못·않·없·불·비·무…)가 들면 다른 문장이다
 * eq: 같은 글자로 볼지(글자 인식한 글은 1·l, 0·o처럼 헷갈리는 글자를 같게 본다)
 * 돌려주는 것: 맞춘 자리 { start, end }(got 안 글자 차례) 또는 null
 */
const NEGATION = /(not|never|non|un|안|못|않|없|아니|불|비|무|非|不|無|未)/;
const PARTICLE = new Set([..."은는이가을를에의와과도로만께서며고다요음함임됨"]);
const hangulParts = (c) => { const k = c.charCodeAt(0) - 0xAC00; return k >= 0 && k < 11172 ? [Math.floor(k / 588), Math.floor((k % 588) / 28), k % 28] : null; };
function softSwap(a, b) {
  if (PARTICLE.has(a) && PARTICLE.has(b)) return true;
  const x = hangulParts(a), y = hangulParts(b);
  return !!x && !!y && x[0] === y[0] && x[1] === y[1];
}
function alignedEnough(want, got, eq = (a, b) => a === b) {
  if (want.length > 800) want = want.slice(0, 800);
  const n = want.length, m = got.length;
  if (!n || !m) return null;
  const w = m + 1, D = new Uint16Array((n + 1) * w);
  for (let i = 1; i <= n; i++) {
    D[i * w] = i;
    for (let j = 1; j <= m; j++) {
      const sub = D[(i - 1) * w + j - 1] + (eq(want[i - 1], got[j - 1]) ? 0 : 1);
      D[i * w + j] = Math.min(sub, D[(i - 1) * w + j] + 1, D[i * w + j - 1] + 1);
    }
  }
  let jb = 0;
  for (let j = 1; j <= m; j++) if (D[n * w + j] < D[n * w + jb]) jb = j;
  const cost = D[n * w + jb];
  if (cost > (n < 40 ? 1 : Math.min(4, Math.floor(0.04 * n)))) return null;
  // 고친 자리를 모아 본다: subs = 바꾼 글자, q = 구절에만 있는 글자 자리(want), g = 원문에만 있는 글자 자리(got)
  const runs = [];
  let cur = null, i = n, j = jb;
  const open = () => (cur ??= { subs: [], q: [], g: [] });
  const close = () => { if (cur) runs.push(cur); cur = null; };
  while (i > 0) {
    const here = D[i * w + j];
    if (j > 0 && here === D[(i - 1) * w + j - 1] + (eq(want[i - 1], got[j - 1]) ? 0 : 1)) {
      if (eq(want[i - 1], got[j - 1])) close();
      else open().subs.push([want[i - 1], got[j - 1]]);
      i--; j--;
    } else if (here === D[(i - 1) * w + j] + 1) { open().q.push(i - 1); i--; }
    else { open().g.push(j - 1); j--; }
  }
  close();
  // 빠지거나 더해진 글자는 같은 글자 사이에서 자리를 옮겨도 같은 고침이다(‘on|in|effective’의 in은 ‘ni’로도 잡힌다, 아스트라 6차).
  // 옮길 수 있는 모든 자리의 글을 본다
  const placements = (str, idx) => {
    if (!idx.length) return [];
    const k = idx.length, out = [];
    let a = Math.min(...idx);
    while (a > 0 && str[a - 1] === str[a + k - 1]) a--;
    for (let b = a; b + k <= str.length; b++) { out.push(str.slice(b, b + k)); if (str[b] !== str[b + k]) break; }
    return out;
  };
  const negative = (t) => NEGATION.test(t) || NEG_PREFIX.test(t) || /^(no|미|반|몰)$/.test(t);
  for (const r of runs) {
    if (r.subs.length > 1 || r.subs.some(([a, b]) => !softSwap(a, b))) return null;
    if (r.q.length + r.g.length > 4) return null;
    if (NEGATION.test(r.subs.flat().join(""))) return null;
    // 빠지거나 더해진 글자가 부정 접두어 그 자체여도 다른 문장이다(아스트라 5차: ineligible↔eligible, insignificant↔significant)
    if ([...placements(want, r.q), ...placements(got, r.g)].some(negative)) return null;
  }
  return { start: j, end: jb };
}

/** 글자 인식이 자주 헷갈리는 글자(1·l·i, 0·o, 5·s, 8·b)는 같은 글자로 본다 */
const OCR_LOOKALIKE = { "1": "l", l: "l", i: "l", "|": "l", "0": "o", o: "o", "5": "s", s: "s", "8": "b", b: "b" };
const ocrEq = (a, b) => a === b || (OCR_LOOKALIKE[a] !== undefined && OCR_LOOKALIKE[a] === OCR_LOOKALIKE[b]);

function fuzzyFind(hay, want, eq = undefined) {
  if (!hay || !want) return null;
  const exact = hay.indexOf(want);
  if (exact >= 0) return { start: exact, len: want.length };
  const K = want.length < 12 ? 3 : 6;
  if (want.length < K) return null;
  const votes = new Map();
  let pieces = 0;
  for (let o = 0; o + K <= want.length; o += Math.max(1, Math.floor(K / 2))) {
    const piece = pieces++;
    const g = want.slice(o, o + K);
    let from = 0, at;
    let seen = 0;
    while ((at = hay.indexOf(g, from)) >= 0 && seen < 50) {
      const s0 = at - o;
      // 같은 시작 자리 둘레(±3글자)는 한 표로 친다(조금 빠지거나 더해진 글자)
      const key = Math.round(s0 / 4);
      const v = votes.get(key) ?? { pieces: new Set(), first: Infinity, last: -Infinity };
      v.pieces.add(piece); v.first = Math.min(v.first, at); v.last = Math.max(v.last, at + K);
      votes.set(key, v);
      from = at + 1; seen++;
    }
  }
  // 이웃한 칸(시작 자리가 4글자 안쪽)끼리 합쳐 센다. 같은 조각은 한 번만(아스트라 검수: ‘연구 결과 연구 결과’에서 없는 인용 ‘연구 결과 무관’을 찾음)
  let best = null;
  for (const [key, v] of votes) {
    const group = [votes.get(key - 1), v, votes.get(key + 1)].filter(Boolean);
    const n = new Set(group.flatMap((g) => [...g.pieces])).size;
    if (!best || n > best.n) best = { n, first: Math.min(...group.map((g) => g.first)), last: Math.max(...group.map((g) => g.last)) };
  }
  const need = want.length < 20 ? 0.7 : 0.4;
  if (!best || best.n < Math.max(2, Math.ceil(pieces * need))) return null;
  const found = { start: best.first, len: Math.max(K, best.last - best.first) };
  // 짧은 글은 찾은 자리 글과 글자 쌍이 충분히 겹쳐야 한다
  if (want.length < 20 && bigramDice(want, hay.slice(found.start, found.start + found.len)) < 0.7) return null;
  // 앞뒤를 넉넉히 두고 맞추고, 칠할 자리도 맞춘 자리로 한다(아스트라 4차: 첫 조사가 달라 ‘회의에서’부터 칠함)
  const pad = Math.max(12, Math.ceil(want.length / 4));
  const w0 = Math.max(0, found.start - pad);
  const fit = alignedEnough(want, hay.slice(w0, found.start + found.len + pad), eq);
  if (!fit || fit.end <= fit.start) return null;
  return { start: w0 + fit.start, len: fit.end - fit.start };
}

function bigramDice(a, b) {
  const pairs = (t) => { const m = new Map(); for (let i = 0; i + 1 < t.length; i++) { const k = t.slice(i, i + 2); m.set(k, (m.get(k) || 0) + 1); } return m; };
  const pa = pairs(a), pb = pairs(b);
  let both = 0, na = 0, nb = 0;
  for (const v of pa.values()) na += v;
  for (const v of pb.values()) nb += v;
  for (const [k, v] of pa) both += Math.min(v, pb.get(k) || 0);
  return na + nb ? (2 * both) / (na + nb) : 0;
}

/**
 * 숫자 토막(앞의 부호·소수점·퍼센트 포함). 근거를 비슷하게 찾을 때 숫자가 하나라도 다르면 다른 문장으로 본다
 * (아스트라 검수: 원문 ‘10억원’에 AI가 ‘1.0억원’, ‘−5%’에 ‘+5%’로 적어도 근거로 칠함). 부호는 앞이 글자·숫자가 아닐 때만(COVID-19의 붙임표는 부호 아님)
 */
function numberTokens(s) {
  // 빼기 기호(−, U+2212)는 앞에 글자가 붙어 있어도 부호다(조각이 나뉘어 ‘was’와 ‘−5%’가 붙어 읽힘, 아스트라 6차). 붙임표·대시는 앞이 글자·숫자면 부호가 아니다(COVID-19)
  // 부호와 수 사이 빈칸은 붙여 읽는다(아스트라 7차: ‘−’ ‘5%’를 떼어 그린 PDF). 붙임표·더하기는 앞이 글자·숫자가 아닐 때만(‘3 - 5’ 범위는 부호 아님)
  const t = String(s).normalize("NFKC").replace(/\u2212/g, "\u0001").replace(/[\u2013\u2014]/g, "-").replace(/(\d),(?=\d{3}(?!\d))/g, "$1")
    .replace(/\u0001\s+(?=\.?\d)/g, "\u0001").replace(/(^|[^\p{L}\p{N}\s])(\s*)([-+])\s+(?=\.?\d)/gu, "$1$2$3");
  const out = [];
  // 0 없이 쓴 소수(‘−.52’, ‘p < .05’)도 수로 본다(아스트라 7차: 통계 값이 빠짐). 앞이 글자면 소수가 아니다(Fig.3)
  for (const m of t.matchAll(/(?<![\p{N}.])\d+(?:\.\d+)*|(?<![\p{L}\p{N}.])\.\d+/gu)) {
    const c = t[m.index - 1], d = t[m.index - 2];
    const sign = c === "\u0001" ? "-" : (c === "-" || c === "+") && !(d && /[\p{L}\p{N}]/u.test(d)) ? c : "";
    const v = m[0].startsWith(".") ? "0" + m[0] : m[0];
    out.push(sign + v + (/^\s*%/.test(t.slice(m.index + m[0].length)) ? "%" : ""));
  }
  return out;
}
function numbersAgree(quote, found) {
  const q = numberTokens(quote);
  if (!q.length) return true;
  // 차례도 같아야 한다(아스트라 검수: 매출 12%·비용 34%를 매출 34%·비용 12%로 바꿔 적어도 근거로 칠함)
  // 찾은 자리의 수도 구절의 수와 하나하나 같아야 한다: 구절에 없는 수가 끼어 있으면 다른 문장이다(아스트라 8차: ‘Group 5: 5%’가 ‘5 in both groups’로 맞음)
  const f = numberTokens(found);
  return f.length === q.length && f.every((x, k) => x === q[k]);
}

/** 막대 단추의 짧은 이름(1.34). 단추 설명(title)의 앞말로 고른다. 맥판 SelectionBar의 이름과 같다 */
const BAR_LABELS = [
  [/^하이라이트/, "하이라이트"], [/^밑줄/, "밑줄"], [/^취소선/, "취소선"], [/^메모/, "메모"], [/^각주로/, "각주로"], [/^참고문헌 항목/, "참고문헌"],
  [/^위키백과/, "찾아보기"], [/^관련 논문/, "문헌 찾기"], [/^인공지능/, "AI 설명"], [/^복습 카드/, "복습 카드"], [/^AI로 번역/, "번역"], [/^원문 보기/, "원문"], [/^소리로/, "읽기"],
  [/^음성 메모/, "녹음"], [/^본문 글자/, "고치기"], [/^글상자 고치기/, "고치기"], [/^복사/, "복사"], [/^옵시디언/, "옵시디언"], [/^지우기/, "지우기"], [/^막대 꾸미기/, "설정"],
];
function barLabel(title) { for (const [re, name] of BAR_LABELS) if (re.test(title)) return name; return ""; }
