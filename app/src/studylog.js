// 공부 기록(1.39): 오늘 읽은 시간과 목표, 최근 7일, 많이 읽은 문서, 복습할 카드. 라이브러리의 한 칸과 문서 화면의 창이 같이 쓴다.
import { el, iconEl, iconButton } from "./lib/util.js";
import { S, data, update, subscribe, sync, today, spanText, progressText, daysText, shortName } from "./lib/studystore.js";
import { openTimer, popover, ring, timer } from "./studytimer.js";
import { cardList, openReview, over, pathOf, studyDialog } from "./cards.js";

const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const dateOf = (day) => { const [y, m, d] = day.split("-").map(Number); return new Date(y, m - 1, d); };
const longDay = (day) => { const d = dateOf(day); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`; };

/** 목표 정하기 */
function openGoal(anchor) {
  let v = data().goal.minutes;
  const show = el("b"), chips = el("div.sy-seg", {}, [30, 60, 90, 120].map((m) => el("button", { type: "button", dataset: { m: String(m) }, text: m < 60 ? `${m}분` : m % 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m / 60}시간`, onclick: () => set(m) })));
  const set = (m) => {
    v = Math.min(600, Math.max(10, m));
    show.textContent = spanText(v * 60);
    for (const b of chips.children) b.classList.toggle("on", Number(b.dataset.m) === v);
    if (v !== data().goal.minutes) update((d) => S.setGoal(d, v));
  };
  const node = el("div.sy-goal", {}, el("h3", { text: "하루 목표" }),
    el("div.sy-stepper", {}, el("button.pg-step", { type: "button", "aria-label": "10분 줄이기", text: "−", onclick: () => set(v - 10) }), show, el("button.pg-step", { type: "button", "aria-label": "10분 늘리기", text: "+", onclick: () => set(v + 10) })), chips);
  set(v);
  popover(anchor, node)?.setAttribute("aria-label", "하루 목표");
}

/** 최근 7일 막대. 막대에 올리거나 누르면 그날 내용이 뜬다 */
function weekChart(days, goal) {
  const max = Math.max(goal * 60 * (days.some((d) => d.readSec > goal * 30) ? 1.1 : 0), ...days.map((d) => d.readSec), 600);
  const tip = el("div.sy-tip", { role: "status" });
  const plot = el("div.sy-plot", {}, tip);
  plot.classList.toggle("goal", goal * 60 <= max);
  if (goal * 60 <= max) plot.append(el("div.sy-goal-line", { style: { bottom: `calc(var(--base) + (100% - var(--base)) * ${(goal * 60 / max).toFixed(4)})` } }, el("span", { text: "목표" })));
  const show = (b, d) => {
    tip.replaceChildren(el("b", { text: spanText(d.readSec) }), el("span", { text: longDay(d.day) }), ...(d.focus || d.reviews ? [el("span", { text: [d.focus ? `집중 ${d.focus}번` : "", d.reviews ? `복습 ${d.reviews}장` : ""].filter(Boolean).join(" · ") })] : []));
    tip.classList.add("on");
    const p = plot.getBoundingClientRect(), r = b.getBoundingClientRect(), w = tip.offsetWidth;
    tip.style.left = `${Math.max(0, Math.min(p.width - w, r.left - p.left + r.width / 2 - w / 2))}px`;
    tip.style.bottom = `${Math.min(p.height - 8, p.bottom - b.querySelector("i").getBoundingClientRect().top + 8)}px`;
  };
  const hide = () => tip.classList.remove("on");
  const cols = days.map((d, i) => {
    const last = i === days.length - 1, h = d.readSec ? Math.max(3, (d.readSec / max) * 100) : 0;
    const b = el(`button.sy-col${last ? ".today" : ""}`, { type: "button", "aria-label": `${longDay(d.day)} ${spanText(d.readSec)}` },
      el("span.track", {}, el(`i${h ? "" : ".zero"}`, { style: { height: h ? `${h}%` : "2px", animationDelay: `${i * 35}ms` } })), el("span.d", { text: last ? "오늘" : WEEK[dateOf(d.day).getDay()] }));
    for (const t of ["pointerenter", "focus"]) b.addEventListener(t, () => show(b, d));
    for (const t of ["pointerleave", "blur"]) b.addEventListener(t, hide);
    b.addEventListener("click", () => show(b, d));
    return b;
  });
  plot.append(el("div.sy-cols", {}, cols));
  return plot;
}

/** 기록 화면. ctx: { reader, toast, openPath(path), close, cards() } */
export function studyLog(ctx = {}) {
  const box = el("div.sy-body.sy-log");
  const toast = over(ctx.toast ?? (() => {}));
  let first = true;
  const draw = () => {
    if (!first && !box.isConnected) { off(); return; }
    const d = data(), t = today(), now = S.dayStats(d, t), days = S.recentDays(d, t, 7), goal = d.goal.minutes;
    const week = days.reduce((n, x) => n + x.readSec, 0), active = days.filter((x) => x.readSec >= 60).length;
    const due = S.dueCards(d, t).length, live = S.liveCards(d), run = S.streak(d, t), top = S.topDocs(d, t, 7, 6);
    if (!week && !now.focusSec && !live.length && !Object.keys(d.days).length) {
      box.replaceChildren(el("div.lib-empty.sy-none", {}, iconEl("stats", "big"), el("h3", { text: "아직 기록이 없습니다" }), el("p", { text: "문서를 읽으면 읽은 시간과 쪽이 여기에 쌓입니다. 이 기록은 이 기기와 라이브러리 폴더에만 남습니다." }),
        el("button.btn.primary", { type: "button", text: "집중 시작", onclick: (e) => openTimer(e.currentTarget) })));
      return;
    }
    const r = ring(136, 11);
    const stat = (label, value) => el("div.sy-stat", {}, el("span", { text: label }), el("b", { text: value }));
    const card = (cls, title, ...kids) => el(`section.sy-panel.${cls}`, { "aria-label": title }, el("h3", { text: title }), ...kids);
    const goalText = goal % 60 ? spanText(goal * 60) : `${goal / 60}시간`;
    const todayCard = card("today", "오늘",
      el("div.sy-today", {}, el("div.sy-dial", {}, r, el("div.sy-dial-in", {}, el(`div.sy-read${now.readSec >= 3600 ? ".long" : ""}`, { text: now.readSec >= 3600 ? `${Math.floor(now.readSec / 3600)}시간 ${Math.floor(now.readSec / 60) % 60}분` : `${Math.floor(now.readSec / 60)}분` }), el("div.sy-time-sub", { text: `목표 ${goalText}` }))),
        el("div.sy-stats", {}, stat("집중", now.focus || now.focusSec >= 60 ? `${now.focus}번 · ${spanText(now.focusSec)}` : "없음"), stat("복습", now.reviews ? `${now.reviews}장` : "없음"), stat("이어 온 날", `${run}일`))),
      el("div.sy-panel-foot", {}, el("button.btn.primary", { type: "button", text: timer() && timer().state !== "over" ? "타이머 보기" : "집중 시작", onclick: (e) => openTimer(e.currentTarget) }), el("button.btn", { type: "button", text: "목표", onclick: (e) => openGoal(e.currentTarget) })));
    const weekCard = card("week", "최근 7일", el("p.sy-sum", {}, el("b", { text: spanText(week) }), active ? el("span", { text: `읽은 날 하루 평균 ${spanText(week / active)}` }) : null), weekChart(days, goal));
    const nextDay = live.map((c) => c.due).filter((x) => x > t).sort()[0];
    const review = el("section.sy-panel.review", { "aria-label": "복습 카드" }, iconEl("cards"), el("div.t", {}, el("b", { text: due ? `오늘 복습할 카드 ${due}장` : live.length ? "오늘 복습할 카드가 없습니다" : "복습 카드가 없습니다" }),
      el("span", { text: due ? `모두 ${live.length}장` : nextDay ? `다음 복습은 ${daysText(S.daysBetween(t, nextDay))}입니다` : "글을 끌어 고른 뒤 ‘복습 카드’를 누르십시오" })),
      live.length ? el("button.btn", { type: "button", text: "카드 보기", onclick: () => ctx.cards?.() }) : null, due ? el("button.btn.primary", { type: "button", text: "복습 시작", onclick: () => openReview({ reader: ctx.reader, toast }) }) : null);
    const docs = top.length ? card("docs", "많이 읽은 문서", el("div.sy-docs", {}, top.map((x) => el("button.sy-doc", { type: "button", title: x.name, onclick: async () => {
      const path = await pathOf(x.name);
      if (path) { ctx.close?.(); (ctx.openPath ?? window.yeobaek.openPath)(path); } else toast(`‘${shortName(x.name)}’을(를) 이 기기에서 찾지 못했습니다.`);
    } }, iconEl("pdf"), el("span.t", {}, el("b", { text: shortName(x.name) }), el("span", { text: [spanText(x.sec), progressText(x.progress)].filter(Boolean).join(" · ") })),
      x.progress ? el("span.sy-meter", { "aria-hidden": "true" }, el("i", { style: { width: `${Math.round((x.progress.read / x.progress.pages) * 100)}%` } })) : null)))) : null;
    box.replaceChildren(...[el("div.sy-grid", {}, todayCard, weekCard), review, docs].filter(Boolean));
    box.classList.toggle("still", !first);
    const p = now.readSec / (goal * 60);
    if (first) requestAnimationFrame(() => requestAnimationFrame(() => r.set(p))); else r.set(p);
    r.classList.toggle("full", p >= 1);
    first = false;
  };
  const off = subscribe(() => draw());
  draw();
  first = true; draw();
  sync();
  return box;
}

/** 문서 화면에서 여는 창 */
export const openStudyLog = ({ reader, tab = "log" }) => { reader.studyFlush?.(); return openStudyWindow({ reader, tab, toast: (...a) => reader.toast(...a) }); };

/** 기록·복습 카드 두 칸이 든 창(문서 화면·시작 화면) */
export function openStudyWindow({ reader = null, tab = "log", toast = () => {} } = {}) {
  const dlg = studyDialog("sy-window", "공부 기록");
  const seg = el("div.sy-seg", { role: "tablist" }, [["log", "공부 기록"], ["cards", "복습 카드"]].map(([k, label]) => el("button", { type: "button", role: "tab", dataset: { k }, text: label, onclick: () => show(k) })));
  const body = el("div.sy-window-body");
  const ctx = { reader, toast, close: () => dlg.finish(), cards: () => show("cards"), openPath: (p) => window.yeobaek.openPath(p) };
  const show = (k) => {
    for (const b of seg.children) { const on = b.dataset.k === k; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); }
    body.replaceChildren(k === "cards" ? cardList(ctx) : studyLog(ctx));
  };
  dlg.append(el("header", {}, seg, iconButton("close", "닫기", dlg.finish)), body);
  dlg.show();
  show(tab);
  return dlg;
}
