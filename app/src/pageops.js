// 페이지 추가·삭제·이동(1.38.8, 사용자 “쪽 삭제도 안 되네 그리고 쪽 이동도 안 되고 … 우클릭이나 손으로 꾹 터치한 경우 삭제,
// 드래그 드랍으로 페이지 순서 변경”). 왼쪽 쪽 그림에서 오른쪽 클릭·길게 누르기 → 메뉴, 끌어 놓기 → 순서 바꾸기.
// 윈도우·안드로이드·웹 공통. 실제 PDF 바꾸기는 reader.reorderPages(→ notepaper.reorderPages)
import { el } from "./lib/util.js";
import { PAGED } from "./lib/util.js";
import { popMenu } from "./rail.js";

/** 표시의 페이지 번호를 새 차례로 옮긴다. map: 옛 번호 → 새 번호. 지운 페이지에만 있던 표시는 빠진다 */
export function remapMarks(marks, map) {
  const out = [];
  for (const m of marks) {
    if (PAGED.has(m.kind) || !m.parts?.length) {
      const p = m.page ?? 0;
      if (map.has(p)) out.push({ ...m, page: map.get(p) });
      continue;
    }
    const parts = m.parts.filter((x) => map.has(x.page)).map((x) => ({ ...x, page: map.get(x.page) }));
    if (!parts.length) continue;
    out.push({ ...m, parts, ...(m.page != null ? { page: parts[0].page } : {}) });
  }
  return out;
}

/** 작은 확인 창. 고르면 true */
export function confirmPage(heading, text, okLabel, danger = false) {
  return new Promise((resolve) => {
    const cancel = el("button.btn", { type: "button", text: "취소" });
    const ok = el(`button.btn.primary${danger ? ".danger" : ""}`, { type: "button", text: okLabel });
    const dlg = el("dialog.pg-dialog", { "aria-label": heading },
      el("h2", { text: heading }), el("p", { text }), el("footer", {}, cancel, ok));
    const finish = (v) => { dlg.classList.add("leaving"); setTimeout(() => { dlg.close(); dlg.remove(); }, 140); resolve(v); };
    cancel.onclick = () => finish(false);
    ok.onclick = () => finish(true);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
    document.body.append(dlg);
    dlg.showModal();
    (danger ? cancel : ok).focus();
  });
}

/** ‘페이지 이동’ 창: 지금 페이지를 몇 페이지 자리로 옮길지. 고른 자리(0부터) 또는 null */
export function askMoveTarget(from, total) {
  return new Promise((resolve) => {
    let to = from;
    const input = el("input.pg-num", { type: "number", min: "1", max: String(total), step: "1", value: String(from + 1), inputmode: "numeric", "aria-label": "옮길 자리(페이지 번호)" });
    const minus = el("button.pg-step", { type: "button", "aria-label": "한 자리 앞으로", text: "−" });
    const plus = el("button.pg-step", { type: "button", "aria-label": "한 자리 뒤로", text: "+" });
    const hint = el("p.pg-hint");
    const cancel = el("button.btn", { type: "button", text: "취소" });
    const ok = el("button.btn.primary", { type: "button", text: "이동" });
    const quick = el("div.pg-quick", {},
      el("button.btn.pg-chip", { type: "button", text: "맨 앞", onclick: () => set(0) }),
      el("button.btn.pg-chip", { type: "button", text: "맨 뒤", onclick: () => set(total - 1) }));
    const set = (v) => {
      to = Math.max(0, Math.min(total - 1, v));
      input.value = String(to + 1);
      minus.disabled = to <= 0; plus.disabled = to >= total - 1;
      ok.disabled = to === from;
      hint.textContent = to === from ? "지금 자리입니다. 옮길 페이지 번호를 고르십시오." : `${from + 1}페이지가 ${to + 1}번째 자리로 갑니다.`;
    };
    minus.onclick = () => set(to - 1);
    plus.onclick = () => set(to + 1);
    input.addEventListener("input", () => { const v = Number.parseInt(input.value, 10); if (Number.isFinite(v)) set(v - 1); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing && !ok.disabled) ok.click(); });
    const dlg = el("dialog.pg-dialog", { "aria-label": "페이지 이동" },
      el("h2", { text: "페이지 이동" }),
      el("p", { text: `${from + 1}페이지를 옮길 자리를 고르십시오. 왼쪽 쪽 그림을 끌어 놓아도 됩니다.` }),
      el("div.pg-stepper", {}, minus, input, el("span.pg-total", { text: `/ ${total}` }), plus),
      quick, hint,
      el("footer", {}, cancel, ok));
    const finish = (v) => { dlg.classList.add("leaving"); setTimeout(() => { dlg.close(); dlg.remove(); }, 140); resolve(v); };
    cancel.onclick = () => finish(null);
    ok.onclick = () => finish(to);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(null); });
    document.body.append(dlg);
    dlg.showModal();
    set(from);
    input.focus({ preventScroll: true });
    input.select();
  });
}

/** 쪽 그림의 메뉴(오른쪽 클릭·길게 누르기·⋯ 단추) */
export function pageMenu(reader, index, event) {
  const n = reader.pdf?.numPages ?? 0;
  popMenu(event, [
    { label: `${index + 1}페이지`, disabled: true },
    { label: "앞으로 이동", run: () => index > 0 && reader.movePage(index, index - 1) },
    { label: "뒤로 이동", run: () => index < n - 1 && reader.movePage(index, index + 1) },
    { label: "다른 자리로 이동…", run: () => reader.askMovePage(index) },
    { sep: true },
    { label: "이 뒤에 페이지 추가", run: () => reader.addNotePage({ after: index }) },
    { sep: true },
    ...(n > 1 ? [{ label: "페이지 삭제…", run: () => reader.deletePage(index) }] : [{ label: "한 페이지뿐이라 삭제할 수 없습니다", disabled: true }]),
  ]);
  // 맨 앞·맨 뒤 페이지에서 할 수 없는 일은 흐리게
  const menu = [...document.querySelectorAll(".menu-pop")].pop();
  if (menu) {
    const btns = [...menu.querySelectorAll("button")];
    if (index === 0) btns[0]?.setAttribute("disabled", "");
    if (index === n - 1) btns[1]?.setAttribute("disabled", "");
    if (n < 2) btns[2]?.setAttribute("disabled", "");
  }
}

const LONG_PRESS = 420;

/**
 * 쪽 그림 하나에 누르기·끌기를 단다.
 * 마우스: 5px 넘게 끌면 끌기 시작. 손가락·펜: 길게(0.42초) 눌러 들어 올린 뒤 움직이면 끌기, 그대로 떼면 메뉴.
 */
export function attachThumb(sidebar, node, index) {
  const reader = sidebar.reader;
  node.tabIndex = 0;
  node.setAttribute("role", "button");
  node.setAttribute("aria-label", `${index + 1}페이지 · 끌어서 순서 바꾸기, 메뉴는 오른쪽 클릭 또는 길게 누르기`);
  const more = el("button.thumb-more", { type: "button", title: "페이지 메뉴", "aria-label": `${index + 1}페이지 메뉴`, text: "⋯",
    onclick: (e) => { e.stopPropagation(); pageMenu(reader, index, e); } });
  more.addEventListener("pointerdown", (e) => e.stopPropagation());
  node.querySelector(".frame")?.append(more);

  node.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    // 손가락 길게 누르기는 아래 pointer 처리가 메뉴를 연다(안드로이드 웹뷰의 contextmenu와 겹치지 않게)
    if (sidebar.touchPress) return;
    pageMenu(reader, index, { stopPropagation() {}, clientX: e.clientX, clientY: e.clientY });
  });
  node.addEventListener("keydown", (e) => {
    const n = reader.pdf?.numPages ?? 0;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); reader.goToPage(index); }
    else if (e.altKey && e.key === "ArrowUp" && index > 0) { e.preventDefault(); reader.movePage(index, index - 1); }
    else if (e.altKey && e.key === "ArrowDown" && index < n - 1) { e.preventDefault(); reader.movePage(index, index + 1); }
    else if ((e.key === "Delete" || e.key === "Backspace") && n > 1) { e.preventDefault(); reader.deletePage(index); }
    else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); pageMenu(reader, index, { stopPropagation() {}, currentTarget: node }); }
  });
  // 들어 올린 뒤에는 목록이 스크롤되지 않게(손가락)
  node.addEventListener("touchmove", (e) => { if (sidebar.drag?.lifted) e.preventDefault(); }, { passive: false });

  node.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || sidebar.drag || reader.pageBusy) return;
    const touch = e.pointerType !== "mouse";
    const d = { index, node, x: e.clientX, y: e.clientY, id: e.pointerId, touch, lifted: !touch, dragging: false, timer: 0 };
    sidebar.drag = d;
    sidebar.touchPress = touch;
    if (touch) {
      d.timer = setTimeout(() => {
        d.lifted = true;
        node.classList.add("lifted");
        navigator.vibrate?.(10);
        try { node.setPointerCapture(e.pointerId); } catch { /* 이미 놓음 */ }
      }, LONG_PRESS);
    }
    const move = (ev) => {
      if (ev.pointerId !== d.id) return;
      const dist = Math.hypot(ev.clientX - d.x, ev.clientY - d.y);
      if (!d.lifted) { if (dist > 10) end(true); return; } // 들기 전에 움직이면 스크롤
      if (!d.dragging && dist > (touch ? 6 : 5)) beginDrag(sidebar, d, ev);
      if (d.dragging) { ev.preventDefault(); dragMove(sidebar, d, ev); }
    };
    const up = (ev) => {
      if (ev.pointerId !== d.id) return;
      if (d.dragging) { finishDrag(sidebar, d, true); end(false); return; }
      const wasLifted = d.lifted && touch;
      end(false);
      if (wasLifted) pageMenu(reader, index, { stopPropagation() {}, currentTarget: node });
    };
    const cancel = (ev) => { if (ev.pointerId !== d.id) return; if (d.dragging) finishDrag(sidebar, d, false); end(false); };
    const key = (ev) => { if (ev.key === "Escape" && d.dragging) { finishDrag(sidebar, d, false); end(false); } };
    const end = () => {
      clearTimeout(d.timer);
      node.classList.remove("lifted");
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      if (sidebar.drag === d) sidebar.drag = null;
      setTimeout(() => { if (!sidebar.drag) sidebar.touchPress = false; }, 50);
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  });
}

function beginDrag(sidebar, d, ev) {
  d.dragging = true;
  sidebar.justDragged = true;
  const wrap = d.node.parentElement;
  wrap.classList.add("reordering");
  d.node.classList.add("dragging");
  const src = d.node.querySelector("canvas");
  const r = src.getBoundingClientRect();
  const copy = el("canvas", { width: String(src.width), height: String(src.height) });
  copy.getContext("2d").drawImage(src, 0, 0);
  d.ghost = el("div.thumb-ghost", {}, copy, el("span", { text: `${d.index + 1}` }));
  d.ghost.style.width = `${r.width}px`;
  d.dx = ev.clientX - r.left; d.dy = ev.clientY - r.top;
  document.body.append(d.ghost);
  d.line = el("div.thumb-drop", { "aria-hidden": "true" });
  wrap.append(d.line);
  dragMove(sidebar, d, ev);
}

function dragMove(sidebar, d, ev) {
  d.ghost.style.transform = `translate(${ev.clientX - d.dx}px, ${ev.clientY - d.dy}px) rotate(-2deg) scale(1.04)`;
  d.lastY = ev.clientY;
  placeLine(sidebar, d);
  // 위·아래 가장자리 가까이 끌면 목록을 굴린다
  const box = sidebar.content.getBoundingClientRect();
  const edge = 48;
  d.scroll = ev.clientY < box.top + edge ? -Math.ceil((box.top + edge - ev.clientY) / 4) : ev.clientY > box.bottom - edge ? Math.ceil((ev.clientY - box.bottom + edge) / 4) : 0;
  if (d.scroll && !d.raf) {
    const tick = () => {
      if (!d.dragging || !d.scroll) { d.raf = 0; return; }
      sidebar.content.scrollTop += d.scroll;
      placeLine(sidebar, d);
      d.raf = requestAnimationFrame(tick);
    };
    d.raf = requestAnimationFrame(tick);
  }
}

/** 끌고 있는 자리에 맞는 틈(0~n)을 찾아 파란 줄을 놓는다 */
function placeLine(sidebar, d) {
  const cells = sidebar.thumbCells.map((c) => c.node);
  const wrap = d.node.parentElement;
  const wr = wrap.getBoundingClientRect();
  let slot = cells.length;
  for (let i = 0; i < cells.length; i++) {
    const r = cells[i].getBoundingClientRect();
    if (d.lastY < r.top + r.height / 2) { slot = i; break; }
  }
  d.slot = slot;
  const before = cells[slot - 1]?.getBoundingClientRect(), after = cells[slot]?.getBoundingClientRect();
  const y = before && after ? (before.bottom + after.top) / 2 : after ? after.top - 7 : before.bottom + 7;
  d.line.style.top = `${y - wr.top + wrap.scrollTop - 1.5}px`;
  const noop = slot === d.index || slot === d.index + 1;
  d.line.classList.toggle("noop", noop);
  for (const [i, c] of cells.entries()) c.classList.toggle("drop-near", !noop && (i === slot - 1 || i === slot));
}

function finishDrag(sidebar, d, commit) {
  d.dragging = false;
  cancelAnimationFrame(d.raf);
  const wrap = d.node.parentElement;
  wrap?.classList.remove("reordering");
  d.line?.remove();
  sidebar.thumbCells.forEach((c) => c.node.classList.remove("drop-near"));
  const to = d.slot > d.index ? d.slot - 1 : d.slot;
  const ghost = d.ghost;
  const node = d.node;
  if (commit && to !== d.index && Number.isInteger(to)) {
    ghost.classList.add("dropping");
    setTimeout(() => ghost.remove(), 180);
    sidebar.reader.movePage(d.index, to).finally(() => node.classList.remove("dragging"));
  } else {
    // 제자리로 돌아가는 움직임
    const r = node.getBoundingClientRect();
    ghost.classList.add("returning");
    ghost.style.transform = `translate(${r.left}px, ${r.top}px)`;
    setTimeout(() => { ghost.remove(); node.classList.remove("dragging"); }, 200);
  }
  setTimeout(() => { sidebar.justDragged = false; }, 60);
}
