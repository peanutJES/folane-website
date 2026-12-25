// 집중 타이머(1.39). 켠 시각을 이 기기 저장소에 적어 두고 창마다 스스로 센다 → 다른 문서로 옮겨도, 창을 새로 열어도 이어진다.
// 끝나면 화면 위쪽에 알림 하나(소리 없음). 다른 앱을 보고 있으면 윈도우 알림도 소리 없이 띄운다.
import { el, iconEl, iconButton, store, save } from "./lib/util.js";
import { S, data, update, subscribe, deviceId, today, spanText } from "./lib/studystore.js";

const KEY = "studyTimer";
export const PRESETS = [25, 50, 90];
const LATE = 15 * 60000; // 꺼 둔 사이 끝난 지 15분이 넘었으면 세지 않는다
const listeners = new Set();
let beat = null;

// ---------- 상태 ----------

/** { id, phase: focus|rest, state: run|pause|over, minutes, endsAt, left } 또는 null */
export function timer() {
  const t = store(KEY, null);
  return t && typeof t === "object" && ["run", "pause", "over"].includes(t.state) && t.minutes > 0 ? t : null;
}
export const leftMs = (t = timer()) => (!t ? 0 : t.state === "run" ? Math.max(0, t.endsAt - Date.now()) : t.state === "pause" ? t.left : 0);
export const restFor = (minutes) => (minutes >= 80 ? 15 : minutes >= 45 ? 10 : 5);
export const lastMinutes = () => { const m = Number(store("studyTimerMinutes", 25)); return m >= 5 && m <= 180 ? m : 25; };
const clock = (ms) => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`; };

function put(t) { save(KEY, t); tell(); }
function tell() { pulse(); for (const fn of [...listeners]) fn(timer()); }
/** 상태가 바뀌거나 1초가 지날 때마다 */
export function onTimer(fn) { listeners.add(fn); pulse(); fn(timer()); return () => listeners.delete(fn); } // pulse: 도는 중에 새로 연 화면도 바로 센다
window.addEventListener("storage", (e) => { if (e.key === `yeobaek.${KEY}`) tell(); });

export function startTimer(minutes, phase = "focus") {
  const m = Math.max(1, Math.min(180, Math.round(minutes)));
  if (phase === "focus") save("studyTimerMinutes", Math.max(5, m));
  put({ id: Math.random().toString(36).slice(2), phase, state: "run", minutes: m, endsAt: Date.now() + m * 60000 });
}
export function pauseTimer() { const t = timer(); if (t?.state === "run") put({ ...t, state: "pause", left: leftMs(t) }); }
export function resumeTimer() { const t = timer(); if (t?.state === "pause") put({ ...t, state: "run", endsAt: Date.now() + t.left }); }
/** 끝내기: 1분 넘게 집중했으면 그만큼 기록에 남긴다 */
export function stopTimer() {
  const t = timer();
  if (t?.phase === "focus" && t.state !== "over") { const sec = Math.round((t.minutes * 60000 - leftMs(t)) / 1000); if (sec >= 60) update((d) => S.addFocus(d, { sec, done: false, device: deviceId })); }
  put(null);
}
export const clearTimer = () => put(null);

/** 시간이 다 됐다: 창이 여럿이어도 기록은 한 번만 */
async function finish(id) {
  const run = () => {
    const t = timer();
    if (t?.id !== id || t.state !== "run" || Date.now() < t.endsAt) return;
    if (Date.now() - t.endsAt > LATE) { put(null); return; }
    put({ ...t, state: "over" });
    if (t.phase === "focus") update((d) => S.addFocus(d, { sec: t.minutes * 60, done: true, device: deviceId, now: new Date(t.endsAt) }));
  };
  if (navigator.locks?.request) await navigator.locks.request("folane-study-timer", run).catch(run); else run();
}
function pulse() {
  const t = timer();
  if (t?.state === "run" && !beat) beat = setInterval(() => { const n = timer(); if (n?.state !== "run") { pulse(); return; } if (leftMs(n) <= 0) finish(n.id); for (const fn of [...listeners]) fn(n); }, 500);
  else if (t?.state !== "run" && beat) { clearInterval(beat); beat = null; }
}

// ---------- 고리 ----------

const NS = "http://www.w3.org/2000/svg";
/** 둥근 진행 고리. set(0~1) */
export function ring(size, width, cls = "") {
  const r = (size - width) / 2, c = 2 * Math.PI * r;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${size} ${size}`);
  svg.setAttribute("class", `sy-ring ${cls}`);
  svg.setAttribute("aria-hidden", "true");
  const circle = (name) => { const n = document.createElementNS(NS, "circle"); for (const [k, v] of Object.entries({ cx: size / 2, cy: size / 2, r, fill: "none", "stroke-width": width, class: name })) n.setAttribute(k, v); return n; };
  const track = circle("track"), bar = circle("bar");
  bar.setAttribute("stroke-linecap", "round");
  bar.setAttribute("stroke-dasharray", String(c));
  bar.setAttribute("transform", `rotate(-90 ${size / 2} ${size / 2})`);
  svg.append(track, bar);
  svg.set = (v) => { const p = Math.max(0, Math.min(1, v)); bar.setAttribute("stroke-dashoffset", String(c * (1 - p))); bar.style.opacity = p > 0.002 ? 1 : 0; };
  svg.set(0);
  return svg;
}

// ---------- 윗줄의 알약 ----------

/** 도는 동안만 보이는 작은 단추(남은 시간). 누르면 타이머 창 */
export function timerPill() {
  const r = ring(18, 2.6), time = el("span.t");
  const b = el("button.sy-pill.hidden", { type: "button", onclick: () => openTimer(b) }, r, time);
  onTimer((t) => {
    const on = t && t.state !== "over";
    b.classList.toggle("hidden", !on);
    if (!on) return;
    b.classList.toggle("rest", t.phase === "rest");
    b.classList.toggle("paused", t.state === "pause");
    r.set(leftMs(t) / (t.minutes * 60000));
    time.textContent = clock(leftMs(t));
    b.title = `${t.phase === "rest" ? "쉬는 시간" : "집중"} ${clock(leftMs(t))} 남음${t.state === "pause" ? " · 잠시 멈춤" : ""}`;
    b.setAttribute("aria-label", b.title);
  });
  return b;
}

// ---------- 떠 있는 작은 창 ----------

/** 단추 아래에 뜨는 창. Esc·바깥 누르기로 닫힌다. 같은 것을 다시 누르면 닫힌다 */
export function popover(anchor, node, { cls = "", onclose } = {}) {
  const old = document.querySelector(".sy-pop");
  if (old) { const same = old.anchor === anchor; old.close(); if (same) return null; }
  const pop = el(`div.sy-pop.flyout${cls ? "." + cls : ""}`, { role: "dialog" }, node);
  pop.anchor = anchor;
  const place = () => {
    const a = anchor?.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, bottom: 60, top: 60, width: 0 };
    const w = pop.offsetWidth, h = pop.offsetHeight;
    const x = Math.max(12, Math.min(innerWidth - w - 12, (a.left + a.right) / 2 - w / 2));
    const y = a.bottom + 8 + h <= innerHeight - 8 ? a.bottom + 8 : Math.max(8, Math.min(a.top - h - 8, innerHeight - h - 8));
    Object.assign(pop.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
  };
  const outside = (e) => { if (!pop.contains(e.target) && !anchor?.contains?.(e.target) && !e.target.closest?.(".menu-pop")) pop.close(); };
  const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); pop.close(); anchor?.focus?.(); } };
  pop.close = () => {
    if (pop.closed) return;
    pop.closed = true;
    document.removeEventListener("pointerdown", outside, true); document.removeEventListener("keydown", key, true); window.removeEventListener("resize", place);
    pop.classList.add("leaving");
    setTimeout(() => pop.remove(), 140);
    onclose?.();
  };
  pop.place = place;
  document.body.append(pop);
  place();
  setTimeout(() => { document.addEventListener("pointerdown", outside, true); document.addEventListener("keydown", key, true); window.addEventListener("resize", place); }, 0);
  return pop;
}

/** 분 고르기: 25·50·90 + 직접 */
function minutePicker(value, onchange) {
  const box = el("div.sy-seg", { role: "radiogroup", "aria-label": "집중할 시간" });
  const input = el("input.sy-min", { type: "number", min: "5", max: "180", step: "5", inputmode: "numeric", "aria-label": "직접 정하기(분)" });
  const draw = (v, typing = false) => {
    for (const b of box.querySelectorAll("button")) { const on = Number(b.dataset.m) === v; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); }
    if (!typing) input.value = PRESETS.includes(v) ? "" : String(v);
    input.parentElement?.classList.toggle("on", !PRESETS.includes(v));
  };
  for (const m of PRESETS) box.append(el("button", { type: "button", role: "radio", dataset: { m: String(m) }, text: `${m}분`, onclick: () => { onchange(m); draw(m); } }));
  input.placeholder = "직접";
  input.addEventListener("input", () => { const v = Number.parseInt(input.value, 10); if (v >= 5 && v <= 180) { onchange(v); draw(v, true); } });
  input.addEventListener("blur", () => { const v = Number.parseInt(input.value, 10); if (input.value && !(v >= 5 && v <= 180)) { const c = Math.max(5, Math.min(180, v || 25)); onchange(c); draw(c); } });
  box.append(el("label.sy-min-wrap", {}, input, el("span", { text: "분" })));
  draw(value);
  return box;
}

/** 타이머 창 */
export function openTimer(anchor) {
  const r = ring(172, 9), time = el("div.sy-time"), label = el("div.sy-time-sub");
  const acts = el("div.sy-acts"), foot = el("p.sy-foot");
  let minutes = lastMinutes(), shape = "";
  const pick = minutePicker(minutes, (m) => { minutes = m; draw(timer(), true); });
  const box = el("div.sy-timer", {}, el("h3", { text: "집중 타이머" }), el("div.sy-dial", {}, r, el("div.sy-dial-in", {}, time, label)), pick, acts, foot);
  const button = (text, run, primary = false) => el(`button.btn${primary ? ".primary" : ""}`, { type: "button", text, onclick: run });
  const draw = (t, force = false) => {
    const live = t && t.state !== "over";
    r.classList.toggle("rest", t?.phase === "rest");
    r.set(live ? leftMs(t) / (t.minutes * 60000) : 1);
    r.classList.toggle("idle", !live);
    time.textContent = live ? clock(leftMs(t)) : clock(minutes * 60000);
    label.textContent = !live ? "" : t.state === "pause" ? "잠시 멈춤" : t.phase === "rest" ? "쉬는 시간" : "집중하는 중";
    label.hidden = !live;
    pick.hidden = !!live;
    const next = `${t?.id ?? ""}|${live ? t.state : "idle"}`;
    if (next === shape && !force) return;
    shape = next;
    if (!live) acts.replaceChildren(button("시작", () => { startTimer(minutes); pop?.close(); }, true));
    else acts.replaceChildren(t.state === "run" ? button("잠시 멈춤", pauseTimer) : button("계속", resumeTimer, true), button("끝내기", stopTimer));
    const s = S.dayStats(data(), today());
    foot.textContent = s.focus || s.focusSec >= 60 ? `오늘 집중 ${s.focus}번 · ${spanText(s.focusSec)}` : "시간이 끝나면 소리 없이 화면에 알립니다.";
    pop?.place();
  };
  let pop = null;
  const off = onTimer(draw);
  pop = popover(anchor, box, { cls: "sy-timer-pop", onclose: off });
  if (!pop) { off(); return; }
  pop.setAttribute("aria-label", "집중 타이머");
  draw(timer(), true);
  acts.querySelector("button")?.focus({ preventScroll: true });
}

// ---------- 끝났을 때 알림 ----------

let notice = null, noticeFor = "";
/** 모든 창에서 한 번 부른다: 시간이 다 되면 화면 위에 알림을 띄운다 */
export function watchTimer({ onStudyLog } = {}) {
  onTimer((t) => {
    if (t?.state === "over" && Date.now() - t.endsAt > LATE) { put(null); return; }
    if (t?.state !== "over") { if (notice) { closeNotice(); } return; }
    if (noticeFor === t.id) return;
    noticeFor = t.id;
    const focus = t.phase === "focus", rest = restFor(t.minutes);
    const title = focus ? `${t.minutes}분 집중했습니다` : "쉬는 시간이 끝났습니다";
    const s = S.dayStats(data(), today());
    const sub = focus ? `오늘 집중 ${Math.max(1, s.focus)}번 · ${spanText(Math.max(s.focusSec, t.minutes * 60))}` : `${lastMinutes()}분을 다시 시작하겠습니까?`;
    const r = ring(40, 4, focus ? "" : "rest");
    notice = el("div.sy-notice.flyout", { role: "status" },
      el("span.sy-notice-ring", {}, r, iconEl("check")),
      el("div.sy-notice-t", {}, el("b", { text: title }), el("span", { text: sub })),
      el("div.sy-notice-a", {},
        focus ? el("button.btn", { type: "button", text: `${rest}분 쉬기`, onclick: () => startTimer(rest, "rest") }) : null,
        el("button.btn.primary", { type: "button", text: focus ? "이어서 하기" : "시작", onclick: () => startTimer(lastMinutes()) }),
        iconButton("close", "닫기", clearTimer)));
    // 도구 줄을 가리지 않게 문서·목록이 시작하는 자리에 띄운다
    const at = document.querySelector(".stage") ?? document.querySelector(".lib-content") ?? document.querySelector(".lib-shell");
    const top = Math.max(12, Math.min(innerHeight * 0.4, (at?.getBoundingClientRect().top ?? 56) + 12));
    notice.style.top = `${Math.round(top)}px`;
    document.body.append(notice);
    requestAnimationFrame(() => requestAnimationFrame(() => r.set(1)));
    // 다른 앱을 보고 있으면 시스템 알림(소리 없음). 웹은 권한을 새로 묻지 않는다
    if (!document.hasFocus() && document.visibilityState === "visible" && window.Notification?.permission === "granted") {
      try { new Notification(title, { body: sub, silent: true, tag: "folane-study" }); } catch { /* 알림을 못 쓰는 화면 */ }
    }
  });
  void onStudyLog;
}
function closeNotice() { const n = notice; notice = null; n.classList.add("leaving"); setTimeout(() => n.remove(), 220); }
subscribe(() => {});
