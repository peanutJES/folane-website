// 읽은 시간과 진도(1.39). 문서 창이 앞에 있고 2분 안에 움직임(스크롤·마우스·자판·손가락)이 있을 때만 센다.
// 쪽은 화면에 10초 넘게 머물렀을 때 읽은 것으로 본다. 30초마다 이 기기 저장소에 적는다.
import { S, update, deviceId } from "./lib/studystore.js";

const TICK = 2000, IDLE = 120000, DWELL = 10, FLUSH = 30;

export function trackReading(reader) {
  let last = performance.now(), active = performance.now(), sec = 0, since = 0;
  let dwell = new Map(), seen = new Set(), doc = null;
  const poke = () => { active = performance.now(); };
  for (const t of ["pointermove", "pointerdown", "wheel", "keydown", "touchmove"]) document.addEventListener(t, poke, { passive: true, capture: true });
  reader.container.addEventListener("scroll", poke, { passive: true });
  const touch = document.documentElement.classList.contains("platform-android");
  // 읽고 있는 화면인지: 보이는 창이고, 앞에 있는 창이다(안드로이드 웹뷰는 앞 화면이면 늘 보임)
  const here = () => document.visibilityState === "visible" && (touch || document.hasFocus());
  const nameNow = () => reader.doc?.name || null;

  function flush() {
    if (doc && (sec >= 1 || seen.size)) {
      const add = { name: doc.name, pages: doc.pages, page: doc.page, seen: [...seen], sec, device: deviceId };
      update((d) => S.addReading(d, add), { later: true });
    }
    sec = 0; since = 0; seen = new Set();
  }
  function tick() {
    const now = performance.now(), dt = Math.min(5, (now - last) / 1000);
    last = now;
    const name = nameNow(), pages = reader.pdf?.numPages ?? 0;
    if (!name || !pages) return;
    if (doc && (doc.name !== name || doc.pages !== pages)) { flush(); dwell = new Map(); doc = null; }
    doc ??= { name, pages, page: 0 };
    doc.page = (reader.viewer?.currentPageNumber ?? 1) - 1;
    if (!here() || now - active > IDLE) { if (sec) flush(); return; }
    sec += dt; since += dt;
    for (const p of visiblePages(reader)) {
      const t = (dwell.get(p) ?? 0) + dt;
      dwell.set(p, t);
      if (t >= DWELL && t - dt < DWELL) seen.add(p);
    }
    if (since >= FLUSH) flush();
  }
  setInterval(tick, TICK);
  window.addEventListener("blur", flush);
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  reader.studyFlush = flush;
  reader.studyTick = tick; // 점검용
}

/** 화면의 4할을 차지하거나 쪽의 절반이 보이는 쪽 */
function visiblePages(reader) {
  const box = reader.container.getBoundingClientRect();
  if (!box.height) return [];
  const out = [];
  for (const i of reader.visiblePages?.() ?? []) {
    const r = reader.viewer.getPageView(i)?.div?.getBoundingClientRect();
    if (!r?.height) continue;
    const h = Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top);
    if (h >= box.height * 0.4 || h >= r.height * 0.5) out.push(i);
  }
  return out;
}
