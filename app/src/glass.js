// 유리 테마의 움직임(1.34, 사용자 “리퀴드 글래스나 인터렉티브한 것들”): 맥판처럼
// ① 떠 있는 막대·메뉴 위에서 마우스·손가락을 따라 반사광이 움직이고, ② 고른 글 막대에서는 유리 방울이 단추 사이를 미끄러진다.
// 움직임 줄이기를 켠 사람에게는 방울을 띄우지 않는다.
const GLOW = ".selbar, .menu-pop, .tb-overflow";
const reduce = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

document.addEventListener("pointermove", (e) => {
  const box = e.target.closest?.(GLOW);
  if (!box) return;
  const r = box.getBoundingClientRect();
  box.style.setProperty("--gx", `${Math.round(e.clientX - r.left)}px`);
  box.style.setProperty("--gy", `${Math.round(e.clientY - r.top)}px`);
  if (box.classList.contains("selbar") && !reduce()) slide(box, e.target.closest("button"));
}, { passive: true });

document.addEventListener("pointerout", (e) => {
  const box = e.target.closest?.(".selbar");
  if (box && !box.contains(e.relatedTarget)) box.querySelector(":scope > .glass-hover")?.classList.remove("on");
}, { passive: true });

function slide(bar, btn) {
  let blob = bar.querySelector(":scope > .glass-hover");
  if (!btn || !bar.contains(btn)) { blob?.classList.remove("on"); return; }
  const first = !blob;
  if (!blob) { blob = document.createElement("span"); blob.className = "glass-hover"; blob.setAttribute("aria-hidden", "true"); bar.prepend(blob); }
  const b = bar.getBoundingClientRect(), r = btn.getBoundingClientRect();
  // 막대 테두리(0.5px)만큼 안쪽 기준
  const x = r.left - b.left - bar.clientLeft, y = r.top - b.top - bar.clientTop;
  if (first || !blob.classList.contains("on")) {
    // 처음 뜰 때는 그 자리에서 바로(미끄러지지 않게)
    blob.style.transition = "none";
    blob.style.transform = `translate(${x}px, ${y}px)`;
    blob.style.width = `${r.width}px`;
    blob.style.height = `${r.height}px`;
    void blob.offsetWidth;
    blob.style.transition = "";
  }
  blob.style.transform = `translate(${x}px, ${y}px)`;
  blob.style.width = `${r.width}px`;
  blob.style.height = `${r.height}px`;
  blob.classList.add("on");
}

// ---------- 툴바를 맥판처럼 캡슐로(1.34, 사용자 “맥의 이런 디자인을 다른 기기에서도”) ----------
// 툴바 단추는 넘침 처리 때문에 한 줄에 하나씩 놓여 있다. 구분선·빈 칸·문서 이름 사이의 단추 묶음마다
// 그 뒤에 흰 유리 판(.cap-plate)을 하나씩 깔아 캡슐처럼 보이게 한다. 단추는 그 위에서 둥글게 눌린다.
const BREAK = (n) => n.matches(".sep, .spacer, .title, .tb-overflow-btn, .cap-layer");
const HIDDEN = (n) => getComputedStyle(n).display === "none";
const SOLO = (n) => n.matches(".search-box, .ai-btn") || !n.previousElementSibling || n.previousElementSibling.classList.contains("cap-layer");
function capsulize(bar) {
  let layer = bar.querySelector(":scope > .cap-layer");
  if (!layer) { layer = document.createElement("div"); layer.className = "cap-layer"; layer.setAttribute("aria-hidden", "true"); bar.prepend(layer); }
  const runs = [];
  let run = [];
  const flush = () => { if (run.length) runs.push(run); run = []; };
  let lineTop = null;
  for (const n of bar.children) {
    if (n === layer || HIDDEN(n)) continue;
    // 툴바가 두 줄로 접히면(태블릿 세로) 줄마다 캡슐을 따로(1.34.3, 사용자 “모바일에서 겹치고”)
    const top = n.getBoundingClientRect().top;
    if (lineTop !== null && Math.abs(top - lineTop) > 12) flush();
    lineTop = top;
    if (BREAK(n)) { flush(); continue; }
    if (SOLO(n)) { flush(); runs.push([n]); continue; }
    run.push(n);
  }
  flush();
  // 묶음 사이를 띄운다(1.34.1, 사용자 “안드로이드에서 도구창이 겹친 것 같다”): 묶음 첫 단추에 cap-gap
  for (const n of bar.children) n.classList.remove("cap-gap");
  runs.forEach((r, i) => { if (i > 0) r[0].classList.add("cap-gap"); });
  const b = bar.getBoundingClientRect();
  layer.replaceChildren(...runs.filter((r) => !r.every((n) => n.matches(".search-box"))).map((r) => {
    const a = r[0].getBoundingClientRect(), z = r[r.length - 1].getBoundingClientRect();
    const plate = document.createElement("span");
    plate.className = "cap-plate";
    // 판은 그 묶음에서 가장 큰 단추보다 조금 크게(파란 동그라미가 판 밖으로 나오지 않게, 1.34.1)
    const rects = r.map((n) => n.getBoundingClientRect());
    const top = Math.min(...rects.map((x) => x.top)), bottom = Math.max(...rects.map((x) => x.bottom));
    const pad = 4;
    plate.style.left = `${a.left - b.left + bar.scrollLeft - pad}px`;
    plate.style.width = `${z.right - a.left + pad * 2}px`;
    plate.style.top = `${top - b.top - pad}px`;
    plate.style.height = `${bottom - top + pad * 2}px`;
    return plate;
  }));
}
export function watchToolbar(bar) {
  let queued = false;
  const again = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; capsulize(bar); }); };
  new MutationObserver((list) => {
    // 판을 깐 것만 바뀌었으면 다시 그리지 않는다
    if (list.every((m) => [...m.addedNodes, ...m.removedNodes].every((n) => n.classList?.contains("cap-layer")))) return;
    again();
  }).observe(bar, { childList: true });
  new ResizeObserver(again).observe(bar);
  again();
}
