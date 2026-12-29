// 탭 줄: 누르면 고르고, 옆으로 끌면 순서를 바꾸고, 위아래로 끌어 내면 새 창으로 떼어 낸다. 가운데 단추로 닫는다.
const strip = document.getElementById("strip");
let state = { tabs: [], active: null, library: false };
let drag = null;
// 끄는 동안 온 탭 상태는 놓은 뒤에 그린다. 누르면 탭을 고르고(select) 그 답으로 탭 줄을 다시 그리는데, 그때 끌던 탭이 새것으로 바뀌어
// 끌기가 끊겼다 — 그래서 순서 바꾸기가 되지 않았다(2026-12-13 “탭에서 파일 연 거 순서 변경 되도록”)
let pending = null;

// 맨 왼쪽에 고정된 라이브러리 탭(1.38.5에는 따로 뜨는 라이브러리 창을 여는 단추였고, 1.40부터 이 창 안의 진짜 탭이다). 닫거나 끌 수 없다
const LIB_ICON = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="currentColor" aria-hidden="true" viewBox="0 0 20 20"><path d="M2 3.5C2 2.67 2.67 2 3.5 2h1C5.33 2 6 2.67 6 3.5v12.98c0 .83-.67 1.5-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5zM3.5 3a.5.5 0 0 0-.5.5v12.98c0 .28.22.5.5.5h1a.5.5 0 0 0 .5-.5V3.5a.5.5 0 0 0-.5-.5zm3.5.5C7 2.67 7.67 2 8.5 2h1c.83 0 1.5.67 1.5 1.5v12.98c0 .83-.67 1.5-1.5 1.5h-1a1.5 1.5 0 0 1-1.5-1.5zM8.5 3a.5.5 0 0 0-.5.5v12.98c0 .28.22.5.5.5h1a.5.5 0 0 0 .5-.5V3.5a.5.5 0 0 0-.5-.5zm7.22 3.16a1.5 1.5 0 0 0-1.87-1.1l-.75.2A1.5 1.5 0 0 0 12.04 7l2 9.8c.18.84 1.02 1.36 1.84 1.15l.99-.25c.79-.2 1.27-1 1.1-1.78zM14.12 6a.5.5 0 0 1 .62.37L17 16.14a.5.5 0 0 1-.37.6l-.98.25a.5.5 0 0 1-.61-.39l-2-9.8a.5.5 0 0 1 .35-.58z"/></svg>';

function libraryTab() {
  const b = document.createElement("div");
  b.className = "tab lib" + (state.library ? " on" : "");
  b.title = "라이브러리 (Ctrl+Shift+L)";
  b.setAttribute("role", "tab");
  b.setAttribute("aria-selected", String(!!state.library));
  b.setAttribute("aria-label", "라이브러리");
  b.tabIndex = 0;
  b.innerHTML = LIB_ICON;
  const t = document.createElement("span");
  t.className = "name";
  t.textContent = "라이브러리";
  b.append(t);
  // 문서 탭처럼 누르는 순간 바뀐다
  b.addEventListener("pointerdown", (e) => { if (e.button === 0) window.tabs.library(); });
  b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); window.tabs.library(); } });
  return b;
}

function render() {
  const sep = document.createElement("span");
  sep.className = "sep";
  strip.replaceChildren(libraryTab(), sep);
  for (const t of state.tabs) {
    const el = document.createElement("div");
    el.className = "tab" + (t.id === state.active ? " on" : "");
    el.setAttribute("role", "tab");
    el.setAttribute("aria-selected", String(t.id === state.active));
    el.tabIndex = 0;
    el.title = t.title;
    el.dataset.id = t.id;
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = t.title;
    const x = document.createElement("button");
    x.className = "x";
    x.textContent = "×";
    x.title = "탭 닫기 (Ctrl+W)";
    x.setAttribute("aria-label", `${t.title} 탭 닫기`);
    x.addEventListener("click", (e) => { e.stopPropagation(); window.tabs.close(t.id); });
    x.addEventListener("pointerdown", (e) => e.stopPropagation());
    el.append(name, x);
    el.addEventListener("pointerdown", (e) => onDown(e, t.id, el));
    el.addEventListener("auxclick", (e) => { if (e.button === 1) window.tabs.close(t.id); });
    el.addEventListener("contextmenu", (e) => { e.preventDefault(); window.tabs.menu(t.id); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") window.tabs.select(t.id); });
    strip.append(el);
  }
  const add = document.createElement("button");
  add.className = "add";
  add.textContent = "+";
  add.title = "PDF 열기 (Ctrl+O)";
  add.setAttribute("aria-label", "PDF 열기");
  add.addEventListener("click", () => window.tabs.newTab());
  strip.append(add);
}

function onDown(e, id, el) {
  if (e.button !== 0) return;
  drag = { id, el, x: e.clientX, y: e.clientY, moved: false };
  for (const t of strip.querySelectorAll(".tab")) { t.classList.toggle("on", t === el); t.setAttribute("aria-selected", String(t === el)); }
  window.tabs.select(id);
  el.setPointerCapture(e.pointerId);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp, { once: true });
  el.addEventListener("pointercancel", onUp, { once: true });
}

function onMove(e) {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  // 탭 줄 위아래로 크게 벗어나면 새 창으로
  if (e.clientY > 40 + 36 || e.clientY < -24) {
    const { id, el } = drag;
    drag = null;
    el.removeEventListener("pointermove", onMove);
    window.tabs.detach(id, { x: e.screenX, y: e.screenY });
    flush();
    return;
  }
  if (Math.abs(dx) > 6) { drag.moved = true; drag.el.classList.add("dragging"); drag.el.style.transform = `translateX(${dx}px)`; }
  void dy;
}

function onUp(e) {
  if (!drag) return;
  const { id, el, moved } = drag;
  drag = null;
  el.removeEventListener("pointermove", onMove);
  el.classList.remove("dragging");
  el.style.transform = "";
  if (!moved) { flush(); return; }
  const others = [...strip.querySelectorAll(".tab[data-id]")].filter((t) => t !== el);
  let index = others.findIndex((t) => { const r = t.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
  if (index < 0) index = others.length;
  window.tabs.move(id, index);
  flush();
}

function apply(s) {
  state = s;
  document.documentElement.classList.toggle("mac", s.platform === "darwin");
  render();
}
function flush() {
  if (pending) { const s = pending; pending = null; apply(s); }
}

window.tabs.onState((s) => {
  if (drag) { pending = s; return; }
  apply(s);
});
