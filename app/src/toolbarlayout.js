// 툴바 꾸미기(1.15, 사용자 요청 “안 쓰는 도구는 숨기고 위치도 바꾸게”).
// 툴바 단추와 그리기 도구 묶음 안의 도구를 따로 줄 세운다. 숨긴 것은 툴바에서만 빠지고 단축키·메뉴로는 그대로 쓴다.
// 배치는 이 기기에 저장한다(store "toolbarLayout"). 맥판은 ToolbarLayout.swift가 같은 이름·같은 규칙을 쓴다.
import { el, iconEl, store, save } from "./lib/util.js";
import { ribbonCatalog, ribbonHidden, setRibbonHidden } from "./ribbon.js";
import { TAB_IDS, hiddenTabs, setTabHidden, showAllTabs } from "./lib/ribbontabs.js";

const KEY = "toolbarLayout";

/** 휴대폰처럼 좁은 안드로이드 화면에서 처음부터 숨겨 두는 단추(두 손가락 확대·사이드바 찾기로 대신한다) */
const PHONE_HIDDEN = ["zoomOut", "zoomIn", "spread", "ruler", "ocr", "search", "folder", "sep-a", "sep-b"];

/**
 * 글을 고르거나 표시를 누르면 뜨는 막대(고른 글 막대)의 도구(1.21, 사용자 요청 “밑줄 긋거나 하면 나오는 팝업 창도 도구 위치를 수정할 수 있게”).
 * 지우기(표시)는 늘 맨 끝에 둔다. 표시를 눌렀을 때는 밑줄·취소선·고치기·복사처럼 그 표시에 안 맞는 도구는 원래대로 빠진다.
 */
export const SELBAR_ITEMS = [
  { id: "colors", label: "하이라이트 색", icon: "highlight" },
  { id: "underline", label: "밑줄", icon: "underline" },
  { id: "strike", label: "취소선", icon: "strike" },
  { id: "memo", label: "메모 남기기", icon: "memo" },
  { id: "card", label: "복습 카드", icon: "cards" },
  { id: "refjump", label: "참고문헌 항목으로 가기(본문 인용)", icon: "moveTo" },
  { id: "lookup", label: "위키백과에서 찾아보기", icon: "lookup" },
  { id: "papers", label: "관련 논문 찾기", icon: "docSearch" },
  { id: "ai", label: "인공지능에 물어보기", icon: "sparkle" },
  { id: "translate", label: "AI로 번역", icon: "translate" },
  { id: "source", label: "원문 보기(번역본)", icon: "book" },
  { id: "speak", label: "소리로 읽기", icon: "speaker" },
  { id: "voice", label: "음성 메모 녹음", icon: "mic" },
  { id: "edit", label: "본문 글자 고치기", icon: "textEdit" },
  { id: "copy", label: "복사", icon: "copy" },
  { id: "obsidian", label: "옵시디언 인용 복사", img: "assets/obsidian.svg" },
];

const android = () => document.documentElement.classList.contains("platform-android");
const isPhone = () => android() && Math.min(window.innerWidth, window.innerHeight) <= 600;

function defaults(reader) {
  const phone = isPhone();
  return {
    buttons: { order: reader.toolbarItems.map((i) => i.id), hidden: phone ? PHONE_HIDDEN.slice() : android() ? [] : ["open", "print"] },
    tools: { order: reader.toolItems.map((i) => i.id), hidden: [] },
    selbar: { order: SELBAR_ITEMS.map((i) => i.id), hidden: [] },
    // 1.16(사용자 요청 “모바일은 도구 위치를 자유자재로”): 그리기 도구를 떠 있는 막대로 꺼내 손가락으로 끌어 옮긴다.
    // 휴대폰은 처음부터 떠 있는 막대(화면 아래쪽), 툴바는 위·아래를 고른다(윈도우는 창 제목줄이라 위만)
    // 1.36.2: 휴대폰도 처음엔 분류 탭 툴바(떠 있는 막대는 툴바 꾸미기에서 고른다)
    place: { tools: "bar", bar: "top", float: { x: 0.5, y: 0.9, vertical: false, collapsed: false } },
  };
}

function normalizePlace(p, d) {
  const f = { ...d.float, ...(p?.float ?? {}) };
  return {
    tools: ["bar", "float"].includes(p?.tools) ? p.tools : d.tools,
    bar: android() && p?.bar === "bottom" ? "bottom" : "top",
    float: { x: Math.min(1, Math.max(0, Number(f.x) || 0)), y: Math.min(1, Math.max(0, Number(f.y) || 0)), vertical: !!f.vertical, collapsed: !!f.collapsed },
  };
}

/** 저장된 배치를 지금 판의 단추 목록에 맞춘다(새로 생긴 단추는 기본 자리에, 없어진 것은 뺀다) */
function normalize(part, items, fallback) {
  const ids = items.map((i) => i.id);
  const order = (Array.isArray(part?.order) ? part.order : []).filter((id) => ids.includes(id));
  const added = [];
  ids.forEach((id, k) => {
    if (order.includes(id)) return;
    added.push(id);
    const before = ids.slice(0, k).reverse().find((p) => order.includes(p));
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id);
  });
  const hidden = (Array.isArray(part?.hidden) ? part.hidden : fallback.hidden).filter((id) => ids.includes(id));
  // 새 판에서 생긴 단추는 저장된 배치가 있어도 기본으로 숨기는 것이면 숨긴 채로 들어온다(윈도우의 ‘다른 PDF 열기’)
  if (Array.isArray(part?.hidden)) for (const id of added) if (fallback.hidden.includes(id) && !hidden.includes(id)) hidden.push(id);
  return { order, hidden };
}

export function loadLayout(reader) {
  const d = defaults(reader);
  const s = store(KEY, null);
  return {
    buttons: normalize(s?.buttons, reader.toolbarItems, d.buttons),
    tools: normalize(s?.tools, reader.toolItems, d.tools),
    selbar: normalize(s?.selbar, SELBAR_ITEMS, d.selbar),
    place: normalizePlace(s?.place, d.place),
  };
}

/** 툴바를 배치대로 다시 놓는다. 사이드바 단추·문서 이름·⋯ 단추는 늘 같은 자리다 */
export function applyLayout(reader, layout = loadLayout(reader)) {
  reader.layout = layout;
  // 1.36: 분류 탭 툴바는 자기 배치로 놓는다(숨긴 단추는 그대로 따른다)
  // 툴바 꾸미기에서 ‘분류 탭 툴바 ↔ 떠 있는 막대’를 바꾸면 문서를 다시 열 때 바뀐다(툴바를 통째로 다시 짓는다)
  if (reader.uiBuilt && (layout.place.tools !== "float") !== !!reader.ribbon) {
    reader.toast?.("툴바 모양은 문서를 다시 열면 바뀝니다");
    return;
  }
  if (reader.ribbon) {
    reader.ribbon.apply(layout);
    if (reader.railEl) reader.refreshChrome();
    return;
  }
  const byId = (items) => new Map(items.map((i) => [i.id, i]));
  const tools = byId(reader.toolItems);
  reader.toolGroup.replaceChildren(...layout.tools.order.filter((id) => !layout.tools.hidden.includes(id)).map((id) => tools.get(id).node));
  const buttons = byId(reader.toolbarItems);
  let visible = layout.buttons.order.filter((id) => !layout.buttons.hidden.includes(id)).map((id) => buttons.get(id));
  // 구분선이 맨 앞·맨 뒤에 오거나 둘이 붙으면 빼서 빈 틈이 생기지 않게 한다
  visible = visible.filter((item, k) => !item.sep || (k > 0 && k < visible.length - 1 && !visible[k - 1].sep));
  if (!reader.toolGroup.children.length) visible = visible.filter((i) => i.id !== "tools");
  const floating = layout.place.tools === "float";
  if (floating) visible = visible.filter((i) => i.id !== "tools" && i.id !== "color");
  // 왼쪽 묶음(도구·보기)과 오른쪽 묶음(읽기·녹음·AI) 사이에 빈 칸을 둔다: 찾기 칸 뒤, 없으면 오른쪽 묶음 앞(1.21.2)
  let gap = visible.findIndex((i) => i.id === "search") + 1;
  if (!gap) gap = visible.findIndex((i) => RIGHT_GROUP.includes(i.id));
  if (gap < 0) gap = visible.length;
  const nodes = visible.map((i) => i.node);
  if (reader.toolbarSpacer) nodes.splice(gap, 0, reader.toolbarSpacer);
  reader.toolbarShown = visible;
  reader.toolbarEl.replaceChildren(...reader.toolbarLead, ...nodes, reader.moreButton);
  fitToolbar(reader);
  reader.root.classList.toggle("toolbar-bottom", layout.place.bar === "bottom");
  placeFloat(reader, floating);
  if (reader.railEl) reader.refreshChrome();
}

// ---------- 창이 좁을 때 넘치는 단추 »(1.21.2) ----------
// 사용자 신고: 창이 좁으면 툴바 단추가 문서 이름을 덮고, 오른쪽 단추(AI 등)는 창 밖으로 잘렸다.
// 넘치면 덜 쓰는 단추부터 » 단추 뒤 작은 창으로 옮긴다. 그리기 도구·색·찾기·AI·⋯는 늘 툴바에 남긴다.

const RIGHT_GROUP = ["speak", "record", "dictate", "ai", "folder"];
/** 넘칠 때 먼저 빼는 순서 */
const OVERFLOW_ORDER = ["spread", "fit", "hide", "zoomOut", "zoomIn", "ruler", "folder", "dictate", "translate", "lookup", "ocr", "insert", "open", "record", "speak", "margin"];

export function fitToolbar(reader) {
  const bar = reader.toolbarEl;
  if (!bar || !reader.toolbarShown || android() || reader.ribbon) return;
  const btn = reader.overflowButton ?? (reader.overflowButton = el("button.icon-btn.tb-overflow-btn", {
    type: "button", title: "툴바에 다 못 놓은 단추", "aria-label": "툴바에 다 못 놓은 단추",
    onclick: (e) => openOverflow(reader, e.currentTarget),
  }, el("span.tb-overflow-mark", { text: "»", "aria-hidden": "true" })));
  reader.overflowPanel?.remove();
  // 모두 제자리로 돌려놓고 다시 잰다
  const shown = reader.toolbarShown;
  for (const item of shown) bar.insertBefore(item.node, reader.moreButton);
  if (reader.toolbarSpacer && shown.length) {
    const after = shown.findIndex((i) => i.id === "search") + 1 || shown.findIndex((i) => RIGHT_GROUP.includes(i.id));
    const ref = after >= 0 && after < shown.length ? shown[after].node : reader.moreButton;
    bar.insertBefore(reader.toolbarSpacer, ref);
  }
  btn.remove();
  reader.overflowed = [];
  const over = () => bar.scrollWidth > bar.clientWidth + 1;
  if (!over()) return;
  bar.insertBefore(btn, reader.moreButton);
  for (const id of OVERFLOW_ORDER) {
    if (!over()) break;
    const item = shown.find((i) => i.id === id);
    if (!item || item.node.parentElement !== bar) continue;
    item.node.remove();
    reader.overflowed.push(item);
  }
  // 앞뒤가 빠져 외톨이가 된 구분선도 뺀다
  for (const item of shown) {
    if (!item.sep || item.node.parentElement !== bar) continue;
    const prev = item.node.previousElementSibling, next = item.node.nextElementSibling;
    const lonely = !prev || !next || prev.classList.contains("sep") || prev.classList.contains("title") || next.classList.contains("spacer") || next === btn;
    if (lonely) item.node.remove();
  }
  reader.overflowed.sort((a, b) => shown.indexOf(a) - shown.indexOf(b));
}

function openOverflow(reader, anchor) {
  if (reader.overflowPanel?.isConnected) { reader.overflowPanel.remove(); return; }
  const items = reader.overflowed.filter((i) => !i.sep);
  if (!items.length) return;
  const panel = el("div.tb-overflow.flyout", { role: "toolbar", "aria-label": "툴바에 다 못 놓은 단추" },
    ...items.map((i) => i.node));
  reader.overflowPanel = panel;
  document.body.append(panel);
  const r = anchor.getBoundingClientRect();
  panel.style.top = `${r.bottom + 4}px`;
  panel.style.left = `${Math.max(8, Math.min(r.right - panel.offsetWidth, window.innerWidth - panel.offsetWidth - 8))}px`;
  // 단추를 누른 뒤에도 창은 닫는다(단추가 연 메뉴·창은 그대로)
  panel.addEventListener("click", (e) => { if (e.target.closest("button") && !e.target.closest(".search-box")) setTimeout(() => panel.remove(), 0); });
  setTimeout(() => document.addEventListener("mousedown", function away(e) {
    if (panel.contains(e.target) || anchor.contains(e.target)) return;
    panel.remove(); document.removeEventListener("mousedown", away);
  }), 0);
}

// ---------- 떠 있는 도구 막대(1.16) ----------

function placeFloat(reader, on) {
  if (!on) { reader.floatTools?.remove(); return; }
  if (!reader.stage) { requestAnimationFrame(() => placeFloat(reader, reader.layout?.place.tools === "float")); return; }
  const f = reader.layout.place.float;
  const box = reader.floatTools ?? (reader.floatTools = buildFloat(reader));
  box.classList.toggle("vertical", f.vertical);
  box.classList.toggle("collapsed", f.collapsed);
  const tools = box.querySelector(".tf-tools");
  if (f.collapsed) {
    const cur = reader.toolItems.find((t) => t.id === reader.tool) ?? reader.toolItems[0];
    tools.replaceChildren(el("button.icon-btn.on.tf-current", { type: "button", title: `${cur.label} · 눌러서 도구 막대 펼치기`, "aria-label": "도구 막대 펼치기",
      onclick: () => setFloat(reader, { collapsed: false }) }, iconEl(cur.icon)));
  } else {
    tools.replaceChildren(reader.toolGroup, reader.colorButton);
  }
  if (!box.isConnected) reader.stage.append(box);
  positionFloat(reader);
  requestAnimationFrame(() => positionFloat(reader)); // 처음 붙일 때는 크기가 잡힌 뒤 한 번 더
}

function setFloat(reader, change) {
  Object.assign(reader.layout.place.float, change);
  save(KEY, reader.layout);
  placeFloat(reader, true);
}

/** 저장한 비율 자리에 놓되 화면 밖으로 나가지 않게 한다 */
export function positionFloat(reader) {
  const box = reader.floatTools;
  if (!box?.isConnected) return;
  const f = reader.layout.place.float;
  const w = reader.stage.clientWidth, h = reader.stage.clientHeight;
  const bw = box.offsetWidth, bh = box.offsetHeight;
  box.style.left = `${Math.round(Math.min(Math.max(4, f.x * w - bw / 2), Math.max(4, w - bw - 4)))}px`;
  box.style.top = `${Math.round(Math.min(Math.max(4, f.y * h - bh / 2), Math.max(4, h - bh - 4)))}px`;
}

function buildFloat(reader) {
  const grip = el("button.tf-grip", { type: "button", title: "끌어서 옮기기", "aria-label": "도구 막대 옮기기", text: "⠿" });
  const box = el("div.tool-float.flyout", { role: "toolbar", "aria-label": "그리기 도구" },
    grip,
    el("div.tf-tools"),
    el("button.tf-btn", { type: "button", title: "가로·세로 바꾸기", "aria-label": "도구 막대 가로·세로 바꾸기", text: "⇄", onclick: () => setFloat(reader, { vertical: !reader.layout.place.float.vertical }) }),
    el("button.tf-btn", { type: "button", title: "작게 접기", "aria-label": "도구 막대 접기", text: "–", onclick: () => setFloat(reader, { collapsed: true }) }));
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    try { grip.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    const stage = reader.stage.getBoundingClientRect();
    const start = box.getBoundingClientRect();
    const dx = e.clientX - start.left, dy = e.clientY - start.top;
    box.classList.add("dragging");
    const move = (ev) => {
      const x = Math.min(Math.max(4, ev.clientX - stage.left - dx), stage.width - box.offsetWidth - 4);
      const y = Math.min(Math.max(4, ev.clientY - stage.top - dy), stage.height - box.offsetHeight - 4);
      box.style.left = `${x}px`; box.style.top = `${y}px`;
    };
    const up = () => {
      grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); grip.removeEventListener("pointercancel", up);
      box.classList.remove("dragging");
      const b = box.getBoundingClientRect();
      setFloat(reader, { x: (b.left + b.width / 2 - stage.left) / stage.width, y: (b.top + b.height / 2 - stage.top) / stage.height });
      reader.emitGuide?.("toolbar:changed");
    };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up); grip.addEventListener("pointercancel", up);
  });
  window.addEventListener("resize", () => positionFloat(reader));
  return box;
}

function persist(reader) {
  save(KEY, reader.layout);
  applyLayout(reader, reader.layout);
  reader.emitGuide?.("toolbar:changed");
}

export function resetLayout(reader) {
  reader.floatTools?.remove();
  try { localStorage.removeItem(`yeobaek.${KEY}`); } catch { /* 무시 */ }
  applyLayout(reader, loadLayout(reader));
}

/** 줄 하나: 끌개·아이콘·이름·보이기 스위치·위아래 단추. 마우스·손가락·펜 모두 끌개로 옮긴다 */
function row(reader, part, item, rerender) {
  const shown = () => !reader.layout[part].hidden.includes(item.id);
  const toggle = el("input.tb-switch", { type: "checkbox", checked: shown(), "aria-label": `${item.label} ${part === "selbar" ? "막대" : "툴바"}에 보이기`,
    onchange: () => {
      const h = reader.layout[part].hidden;
      if (toggle.checked) h.splice(h.indexOf(item.id), 1); else h.push(item.id);
      persist(reader); rerender();
    } });
  const move = (delta) => {
    const o = reader.layout[part].order;
    const k = o.indexOf(item.id);
    const to = Math.max(0, Math.min(o.length - 1, k + delta));
    if (to === k) return;
    o.splice(k, 1); o.splice(to, 0, item.id);
    persist(reader); rerender(item.id);
  };
  const grip = el("span.tb-grip", { title: "끌어서 자리 옮기기", "aria-hidden": "true", text: "⠿" });
  const node = el("li.tb-row", { "data-id": item.id },
    grip,
    item.img ? el("img.ob-gem", { src: item.img, alt: "", width: 18, height: 18, draggable: "false" }) : item.icon ? iconEl(item.icon) : el("span.tb-sep-mark"),
    el("span.tb-label", { text: item.label }),
    el("button.tb-move", { type: "button", title: "위로", "aria-label": `${item.label} 위로`, text: "↑", onclick: () => move(-1) }),
    el("button.tb-move", { type: "button", title: "아래로", "aria-label": `${item.label} 아래로`, text: "↓", onclick: () => move(1) }),
    toggle);
  if (!shown()) node.classList.add("off");
  grip.addEventListener("pointerdown", (e) => startDrag(e, reader, part, node, rerender));
  return node;
}

function startDrag(e, reader, part, node, rerender) {
  e.preventDefault();
  const list = node.parentElement;
  const id = node.dataset.id;
  const pid = e.pointerId;
  node.classList.add("dragging");
  // 줄을 목록 안에서 옮기면(insertBefore) 브라우저가 포인터 붙잡기를 풀어서, 손가락 끌기는 첫 칸만 움직이고 멈췄다
  // (2026-11-02 사용자 신고 “안드로이드에서 끌어서 도구 조정 안 됨”). 그래서 창 전체에서 받는다.
  const onMove = (ev) => {
    if (ev.pointerId !== pid) return;
    ev.preventDefault();
    const rows = [...list.children].filter((r) => r !== node);
    const after = rows.find((r) => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; });
    if (after) { if (node.nextElementSibling !== after) list.insertBefore(node, after); } else if (list.lastElementChild !== node) list.append(node);
  };
  const onUp = (ev) => {
    if (ev.pointerId !== pid) return;
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onUp, true);
    node.classList.remove("dragging");
    reader.layout[part].order = [...list.children].map((r) => r.dataset.id);
    persist(reader); rerender(id);
  };
  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onUp, true);
}

/** 놓는 곳: 그리기 도구(툴바 안 / 떠 있는 막대), 툴바(위 / 아래, 안드로이드만) */
function placeRow(reader, rerender) {
  const seg = (label, value, current, change) => el(`button.tb-seg${value === current ? ".on" : ""}`, { type: "button", "aria-pressed": String(value === current),
    onclick: () => { change(value); persist(reader); rerender(); box.replaceWith(placeRow(reader, rerender)); } }, label);
  const p = reader.layout.place;
  const box = el("div.tb-place", {},
    el("div.tb-place-row", {}, el("span", { text: "그리기 도구" }),
      el("div.tb-segs", {}, seg("분류 탭 툴바", "bar", p.tools, (v) => { p.tools = v; }), seg("떠 있는 막대 (예전 툴바)", "float", p.tools, (v) => { p.tools = v; p.float.collapsed = false; }))),
    android() ? el("div.tb-place-row", {}, el("span", { text: "툴바" }),
      el("div.tb-segs", {}, seg("화면 위", "top", p.bar, (v) => { p.bar = v; }), seg("화면 아래 (엄지로 닿기 쉽습니다)", "bottom", p.bar, (v) => { p.bar = v; }))) : null);
  return box;
}

/** 분류 탭 툴바의 단추 한 줄: 아이콘·이름·보이기 스위치(자리는 분류마다 정해져 있어 옮기지 않는다, 1.38.3) */
function ribbonRow(reader, item) {
  const shown = () => !ribbonHidden().includes(item.id);
  const node = el("li.tb-row", { "data-id": item.id });
  const toggle = el("input.tb-switch", { type: "checkbox", checked: shown(), "aria-label": `${item.label} 툴바에 보이기`,
    onchange: () => {
      const h = ribbonHidden().filter((id) => id !== item.id);
      if (!toggle.checked) h.push(item.id);
      setRibbonHidden(h);
      node.classList.toggle("off", !toggle.checked);
      reader.ribbon?.renderTools();
      reader.emitGuide?.("toolbar:changed");
    } });
  node.append(item.icon ?? el("span.tb-sep-mark"), el("span.tb-label", { text: item.label }), toggle);
  if (!shown()) node.classList.add("off");
  return node;
}

/** 분류 하나: 이름 옆 스위치로 통째로 감춘다(1.40, 사용자 “버튼이 너무 많다”). 안의 단추를 켜고 끈 것은 그대로 기억한다 */
function ribbonSection(reader, t) {
  const toggle = el("input.tb-switch", { type: "checkbox", "aria-label": `${t.label} 분류 보이기`, onchange: () => {
    setTabHidden(t.id, !toggle.checked);
    reader.emitGuide?.("toolbar:changed");
    for (const s of node.closest(".tb-ribbon")?.querySelectorAll(".tb-cat") ?? []) s.sync();
  } });
  const node = el("section.tb-cat", {},
    el("div.tb-cat-h", {}, el("h4", { text: t.label }), toggle),
    t.id === "study" ? el("p.tb-note", { text: "끄면 고른 글 막대의 ‘복습 카드’와 라이브러리의 ‘공부’도 감춥니다. 카드와 기록은 지우지 않습니다." }) : null,
    el("ul.tb-list", { "aria-label": `${t.label} 분류 단추` }, ...t.items.map((it) => ribbonRow(reader, it))));
  // 마지막 하나 남은 분류는 끄지 못한다
  node.sync = () => {
    const hidden = hiddenTabs(), on = !hidden.includes(t.id);
    toggle.checked = on;
    toggle.disabled = on && hidden.length === TAB_IDS.length - 1;
    toggle.title = toggle.disabled ? "분류는 하나 이상 있어야 합니다" : "";
    node.classList.toggle("off", !on);
    for (const s of node.querySelectorAll(".tb-list .tb-switch")) s.disabled = !on;
  };
  node.sync();
  return node;
}

/** ‘툴바 꾸미기’ 창. 바꾸는 즉시 툴바에 반영된다 */
export function openCustomize(reader) {
  document.querySelector(".tb-overlay")?.remove();
  const toolsList = el("ul.tb-list", { "aria-label": "그리기 도구" });
  const buttonsList = el("ul.tb-list", { "aria-label": "툴바 단추" });
  const selbarList = el("ul.tb-list", { "aria-label": "고른 글 막대" });
  const ribbonLists = el("div.tb-ribbon");
  const render = (focusId) => {
    // 분류 탭 툴바: 분류마다 단추를 켜고 끈다(1.38.3, “안 쓰는 도구는 숨기게”)
    // 분류 여섯 개를 툴바와 같은 차례로 두 개씩 세 칸에 놓는다(1.39에서 ‘공부’가 생긴 뒤 ‘도구’가 이 창에서 빠져 있었다)
    if (reader.ribbon) {
      const secs = ribbonCatalog(reader).map((t) => ribbonSection(reader, t));
      const cols = [];
      for (let k = 0; k < secs.length; k += 2) cols.push(el("div.tb-ribbon-col", {}, ...secs.slice(k, k + 2)));
      ribbonLists.replaceChildren(...cols);
    }
    const byId = (items) => new Map(items.map((i) => [i.id, i]));
    const t = byId(reader.toolItems), b = byId(reader.toolbarItems);
    toolsList.replaceChildren(...reader.layout.tools.order.map((id) => row(reader, "tools", t.get(id), render)));
    buttonsList.replaceChildren(...reader.layout.buttons.order.map((id) => row(reader, "buttons", b.get(id), render)));
    const sb = byId(SELBAR_ITEMS);
    // 옵시디언 인용 복사는 옵시디언을 쓰는 판(윈도우·맥)에서만 막대에 나오므로 그때만 보인다
    selbarList.replaceChildren(...reader.layout.selbar.order.filter((id) => id !== "obsidian" || window.yeobaek?.obsidian).map((id) => row(reader, "selbar", sb.get(id), render)));
    if (focusId) overlay.querySelector(`.tb-row[data-id="${focusId}"]`)?.classList.add("just-moved");
  };
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); reader.emitGuide?.("toolbar:closed"); };
  const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  const overlay = el("div.sig-overlay.tb-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
    el("div.sig-dialog.tb-dialog.flyout", { role: "dialog", "aria-label": "툴바 꾸미기" },
      el("h3", { text: "툴바 꾸미기" }),
      el("p.sig-lead", { text: reader.ribbon
        ? `안 쓰는 단추는 스위치를 꺼서 툴바에서 뺍니다. 분류 이름 옆의 스위치를 끄면 그 분류가 통째로 빠집니다. 툴바에서 단추나 분류 이름을 ${android() ? "길게 눌러도" : "오른쪽 클릭해도"} 뺄 수 있고, ⋯ 메뉴의 ‘툴바에 다시 넣기’로 되돌립니다. 단축키는 그대로 쓸 수 있습니다.`
        : "안 쓰는 단추는 스위치를 꺼서 툴바에서 빼고, ⠿를 끌거나 ↑↓를 눌러 자리를 옮깁니다. 바꾸면 바로 툴바에 보입니다. 뺀 도구도 단축키와 ⋯ 메뉴의 ‘도구’로 쓸 수 있습니다." }),
      placeRow(reader, () => render()),
      el("div.tb-cols", {},
        ...(reader.ribbon ? [ribbonLists] : [
          el("section", {}, el("h4", { text: "그리기 도구" }), toolsList),
          el("section", {}, el("h4", { text: "툴바 단추" }), buttonsList)]),
        el("section", {}, el("h4", { text: "고른 글 막대" }), el("p.tb-note", { text: "글을 고르거나 표시를 누르면 뜨는 막대입니다." }),
          // 1.34: 단추 밑 도구 이름(기본 켬)
          el("label.tb-row.tb-labels", {},
            el("span.tb-name", { text: "도구 이름 보이기" }),
            el("input.tb-switch", { type: "checkbox", checked: store("selbarLabels", true), "aria-label": "막대 단추 밑에 도구 이름 보이기",
              onchange: (e) => { save("selbarLabels", e.target.checked); if (reader.bar) reader.positionBar(true); } })),
          selbarList)),
      el("div.sig-actions", {},
        el("button.btn", { type: "button", text: "처음 배치로 되돌리기", onclick: () => { resetLayout(reader); if (reader.ribbon) { setRibbonHidden([]); showAllTabs(); reader.ribbon.render(); } render(); } }),
        el("span.spacer"),
        el("button.btn.primary", { type: "button", text: "완료", onclick: close }))));
  document.body.append(overlay);
  document.addEventListener("keydown", onKey, true);
  render();
  reader.emitGuide?.("toolbar:opened");
  return overlay;
}
