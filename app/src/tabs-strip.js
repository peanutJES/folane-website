// 탭 줄: 누르면 고르고, 옆으로 끌면 순서를 바꾸고, 위아래로 끌어 내면 새 창으로 떼어 낸다. 가운데 단추로 닫는다.
const strip = document.getElementById("strip");
let state = { tabs: [], active: null };
let drag = null;

function render() {
  strip.replaceChildren();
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
  window.tabs.select(id);
  drag = { id, el, x: e.clientX, y: e.clientY, moved: false };
  el.setPointerCapture(e.pointerId);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onUp, { once: true });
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
  if (!moved) return;
  const others = [...strip.querySelectorAll(".tab")].filter((t) => t !== el);
  let index = others.findIndex((t) => { const r = t.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
  if (index < 0) index = others.length;
  window.tabs.move(id, index);
}

window.tabs.onState((s) => {
  state = s;
  document.documentElement.classList.toggle("mac", s.platform === "darwin");
  render();
});
