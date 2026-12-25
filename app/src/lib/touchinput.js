// 손가락·펜 입력(1.14.2, 사용자 요청 “모든 기능이 스타일러스로 되어야 한다”).
// 크롬 계열 화면(안드로이드 WebView·윈도우 터치)은 펜으로 끄는 것을 손가락처럼 화면 넘기기로 가져가서
// 펜으로 글을 고르거나 하이라이트할 수 없었다. 그래서 터치 기기에서는 문서 위 입력 층(.capture)을 늘 켜 두고 직접 나눈다.
// - 펜: 고르기 도구는 끄는 대로 글 고르기(글 앞 여백에서 시작해도 글자에 닿는 곳부터), 하이라이트·밑줄·취소선은 끄면 바로 칠하기, 짧게 누르면 그 자리를 누른 것과 같다.
// - 손가락: 끌면 쪽 넘기기(놓으면 미끄러짐), 길게 누르면 글 고르기 시작, 짧게 누르면 그 자리를 누른 것과 같다.
// - 손바닥(넓게 닿음)과 펜을 쓰는 동안의 다른 손가락은 무시한다. 두 손가락 확대는 안드로이드 touch.js가 맡는다.
// 펜·메모·지우개·글자 도구는 reader.js의 원래 처리를 그대로 쓴다.

import { caretNear } from "./caret.js";

const TEXT_TOOLS = new Set(["select", "highlight", "underline", "strike"]);
// 손바닥으로 볼 닿은 넓이(px). 아이폰·아이패드(WebKit)는 손가락 끝도 40을 넘게 알려 와서 모든 손가락을 손바닥으로 보고
// 쪽이 안 넘어갔다(2026-11-03 사용자 신고 “아이폰 아이패드 본문 터치로 상하 안 움직임”). 그래서 iOS는 더 넓게 잡는다
// 웹판을 아이폰·아이패드 Safari로 열면 __FOLANE_IOS가 없어(앱만 켠다) 손가락 끝을 손바닥으로 보고 끌기를 버렸다(2026-12-06 사용자 신고
// “iOS 웹에서 손으로 드래그가 잘 안 됨”). 그래서 브라우저가 iOS WebKit인지도 본다(아이패드 Safari는 MacIntel+터치로 온다)
export function isIOSTouch() {
  if (globalThis.__FOLANE_IOS) return true;
  const n = globalThis.navigator;
  return !!n && (/iP(hone|ad|od)/.test(n.userAgent || "") || (n.platform === "MacIntel" && n.maxTouchPoints > 1));
}
const PALM = isIOSTouch() ? 110 : 40;
let touchLogs = 0;
const LONG_PRESS_MS = 450;
const MOVE_SLOP = 8;

export function installTouchInput(reader) {
  const cap = reader.capture;
  const container = reader.container;
  let g = null; // 지금 다루는 손가락·펜 하나
  let glide = 0;

  /** 입력 층 아래의 글자 자리(1.26.12: 줄 사이·줄 끝 빈 곳도 짚은 높이의 줄로, lib/caret.js) */
  function caretAt(x, y, strict = false) {
    return caretNear(x, y, container, cap, strict);
  }

  function elementAt(x, y) {
    const prev = cap.style.pointerEvents;
    cap.style.pointerEvents = "none";
    try { return document.elementFromPoint(x, y); } finally { cap.style.pointerEvents = prev; }
  }

  function startSelect(x, y) {
    const r = caretAt(x, y, true);
    if (!r) return false;
    g.anchor = r;
    g.selecting = true;
    window.getSelection()?.setBaseAndExtent(r.startContainer, r.startOffset, r.startContainer, r.startOffset);
    return true;
  }

  function extendSelect(x, y) {
    const r = caretAt(x, y);
    if (!r || !g.anchor) return;
    window.getSelection()?.setBaseAndExtent(g.anchor.startContainer, g.anchor.startOffset, r.startContainer, r.startOffset);
  }

  /** 고르기를 마치면 마우스를 놓은 것처럼 알린다(칠하기·막대 띄우기는 reader.onMouseUp이 한다) */
  function finishSelect(x, y, cur) {
    reader.downPoint = [cur.x0, cur.y0];
    container.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: x, clientY: y, button: 0 }));
  }

  /** 짧게 누름: 그 자리의 요소(링크·쪽)를 마우스로 누른 것처럼 */
  function tap(x, y) {
    const el = elementAt(x, y) ?? container;
    const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    window.getSelection()?.removeAllRanges();
    el.dispatchEvent(new MouseEvent("mouseup", opts));
    el.dispatchEvent(new MouseEvent("click", opts));
  }

  function stopGlide() { cancelAnimationFrame(glide); glide = 0; }

  // 손가락 넘기기는 화면 한 번 갱신에 한 번만 민다(움직임마다 밀면 넘길 때마다 화면 정리가 따라와 버벅였다)
  let pendX = 0, pendY = 0, scrollFrame = 0;
  function scrollSoon(dx, dy) {
    pendX += dx; pendY += dy;
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      container.scrollBy(pendX, pendY);
      pendX = 0; pendY = 0;
    });
  }

  function startGlide(vx, vy) {
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(48, now - last);
      last = now;
      container.scrollBy(-vx * dt, -vy * dt);
      const k = Math.pow(0.995, dt);
      vx *= k; vy *= k;
      if (Math.hypot(vx, vy) > 0.02) glide = requestAnimationFrame(step); else glide = 0;
    };
    glide = requestAnimationFrame(step);
  }

  // 펜을 마지막으로 쓴 때(손바닥 무시: 펜을 쓰는 중이거나 막 뗀 1.5초 안의 손가락·손바닥은 쪽도 넘기지 않는다, 2026-11-03 사용자 신고)
  const markPen = (e) => { if (e.pointerType === "pen") reader.lastPenAt = performance.now(); };
  document.addEventListener("pointerdown", markPen, true);
  document.addEventListener("pointermove", markPen, true);
  document.addEventListener("pointerup", markPen, true);

  // 마우스(1.39): 웹판을 컴퓨터에서 쓰거나 태블릿에 마우스를 꽂으면, 이 층이 마우스 끌기를 가로막아 글이 골라지지 않았다.
  // 글을 고르고 칠하는 도구를 든 동안 마우스가 움직이면 층을 비켜 윈도우판과 같은 길로 가고, 손가락·펜이 닿으면 되돌린다
  const yieldToMouse = (e) => cap.classList.toggle("mouse", e.pointerType === "mouse" && reader.touchMode && TEXT_TOOLS.has(reader.tool));
  for (const t of ["pointerover", "pointermove", "pointerdown"]) document.addEventListener(t, yieldToMouse, true);

  cap.addEventListener("pointerdown", (e) => {
    const pen = e.pointerType === "pen";
    const finger = e.pointerType === "touch";
    if (!pen && !finger) return;
    // 펜 옆 단추(S펜)·펜 끝 지우개를 누른 채 닿으면 지우개다: reader.js가 맡는다
    if (pen && (reader.penButtonDown || e.button === 2 || e.button === 5 || (e.buttons & 2) || (e.buttons & 32))) { reader.lastPenAt = performance.now(); return; }
    if (finger && reader.penSeen && performance.now() - (reader.lastPenAt || 0) < 1500) { e.stopImmediatePropagation(); e.preventDefault(); return; }
    // 그림·글상자·메모 쪽지는 누르자마자 끌기를 맡긴다(reader.beginMarkDrag는 마우스 누름에서 시작한다).
    // 전에는 이 층이 손가락을 쪽 넘기기로 가져가고 놓을 때만 누름을 보내서, 넣은 그림을 옮기거나 크기를 바꿀 수 없었다(2026-11-03 사용자 신고)
    if (!["pen", "eraser", "note"].includes(reader.tool)) {
      const hit = reader.hitTest?.(e.clientX, e.clientY);
      if (hit && (hit.image || hit.kind === "textbox" || hit.kind === "note")) {
        e.stopImmediatePropagation();
        e.preventDefault();
        stopGlide();
        g = null;
        container.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, button: 0 }));
        return;
      }
    }
    // 그리기·메모·지우개·글자 도구(와 윈도우의 모든 도구)는 reader.js가 맡는다. 다만 펜을 한 번 쓴 뒤의 손가락은
    // 그리지 않고 쪽을 넘긴다(스타일러스 없는 휴대폰은 손가락으로 그린다)
    if (!reader.touchMode || !TEXT_TOOLS.has(reader.tool)) { if (pen || !reader.penSeen) return; }
    e.stopImmediatePropagation();
    e.preventDefault();
    stopGlide();
    if (finger && (reader.stroke || (g && g.pen) || e.width > PALM || e.height > PALM)) return; // 손바닥·펜 쓰는 중
    if (g && finger) { g = null; return; } // 두 번째 손가락 → 확대(touch.js)
    try { cap.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    g = { id: e.pointerId, pen, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, t: performance.now(), t0: performance.now(), vx: 0, vy: 0, moved: false, selecting: false };
    reader.hideBar();
    // 펜을 새로 대면 전에 고른 글은 푼다(1.26.11, 사용자 “드래그한 뒤 다른 여백을 누르면 풀려야 하는데 안 됨”)
    if (pen) { window.getSelection()?.removeAllRanges(); startSelect(e.clientX, e.clientY); return; }
    g.timer = setTimeout(() => { if (g && !g.moved && startSelect(g.x, g.y)) navigator.vibrate?.(12); }, LONG_PRESS_MS);
  }, true);

  cap.addEventListener("pointermove", (e) => {
    // 고르는 도중에 S펜 옆 단추(지우개)를 누르면 고르기를 그만두고 reader.js의 펜 지우개에 넘긴다(2026-11-03)
    if (g && g.pen && e.pointerType === "pen" && (reader.penButtonDown || e.buttons & 2 || e.buttons & 32)) {
      clearTimeout(g.timer);
      g = null;
      window.getSelection()?.removeAllRanges();
      return;
    }
    if (!g || e.pointerId !== g.id) return;
    e.stopImmediatePropagation();
    const now = performance.now();
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (Math.hypot(e.clientX - g.x0, e.clientY - g.y0) > MOVE_SLOP) g.moved = true;
    if (g.selecting) {
      extendSelect(e.clientX, e.clientY);
    } else if (!g.pen && g.moved) {
      clearTimeout(g.timer);
      scrollSoon(-dx, -dy);
      const dt = Math.max(1, now - g.t);
      g.vx = 0.7 * g.vx + 0.3 * (dx / dt);
      g.vy = 0.7 * g.vy + 0.3 * (dy / dt);
    } else if (g.pen) {
      // 글 앞 여백에서 펜을 대고 끌어도 글자에 닿는 곳부터 고른다(펜은 쪽을 넘기지 않는다. 넘기기는 손가락으로)
      startSelect(e.clientX, e.clientY);
    }
    g.x = e.clientX; g.y = e.clientY; g.t = now;
  }, true);

  const end = (e, cancelled) => {
    if (!g || e.pointerId !== g.id) return;
    e.stopImmediatePropagation();
    clearTimeout(g.timer);
    const cur = g;
    g = null;
    if (cancelled) return;
    if (cur.selecting && (cur.moved || !cur.pen)) finishSelect(e.clientX, e.clientY, cur);
    // 펜·손가락이 살짝 흔들려도(짧고 조금 움직임) 누른 것으로 본다: 전에는 넘기기로 보고 고른 글이 그대로 남았다(1.26.11)
    else if (!cur.moved || (performance.now() - cur.t0 < 300 && Math.hypot(e.clientX - cur.x0, e.clientY - cur.y0) < 24)) tap(e.clientX, e.clientY);
    else if (!cur.pen && performance.now() - cur.t < 80) startGlide(cur.vx, cur.vy);
  };
  // iOS(WebKit)는 touch-action만으로는 손가락 끌기를 제 것(글 고르기·확대)으로 가져갈 때가 있어, 다루는 중인 손가락은 여기서도 막는다
  cap.addEventListener("touchmove", (e) => { if (g && e.touches.length === 1) e.preventDefault(); }, { passive: false });
  // iOS: 한 손가락 누름에서 WebKit의 길게 누르기 글 고르기가 같이 돌아 쪽 전체가 골라졌다(2026-11-03 사용자 신고).
  // 글 고르기는 이 층(길게 누르기 → startSelect)이 하므로 WebKit의 기본 동작은 막는다(포인터 이벤트는 그대로 온다)
  if (isIOSTouch()) cap.addEventListener("touchstart", (e) => { if (e.touches.length === 1) e.preventDefault(); }, { passive: false });
  cap.addEventListener("pointerup", (e) => end(e, false), true);
  cap.addEventListener("pointercancel", (e) => end(e, true), true);
}

/** 터치 기기 쪽 입력 층을 늘 켤지: 안드로이드만. 윈도우는 펜 도구를 쓸 때만 입력 층이 켜지고, 여기서는 그때의 손가락 쪽 넘기기만 맡는다 */
export function wantsTouchMode() {
  return document.documentElement.classList.contains("platform-android");
}
