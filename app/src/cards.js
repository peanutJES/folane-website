// 복습 카드(1.39): 고른 글로 빈칸 카드·묻고 답하기 카드를 만들고, 날이 된 카드를 다시 묻는다.
// 간격 규칙은 lib/study.js(맥과 같음). 소리는 내지 않는다.
import { el, iconEl, iconButton, cleanText } from "./lib/util.js";
import { popMenu } from "./rail.js";
import { S, data, update, subscribe, deviceId, today, daysText, shortName } from "./lib/studystore.js";
import { ring } from "./studytimer.js";

const TOP = ".sy-pop:not(.leaving), .menu-pop";
/**
 * 가운데 뜨는 창 하나. 바깥·Esc·안드로이드 뒤로 단추로 닫힌다. show()로 띄운다.
 * <dialog>를 쓰지 않는 까닭: 창 안에서 여는 타이머·목표·메뉴·알림이 모두 body에 붙어서, showModal이면 그 뒤에 깔린다
 */
export function studyDialog(cls, label, { onclose } = {}) {
  const dlg = el(`div.sy-dialog.${cls}`, { role: "dialog", "aria-modal": "true", "aria-label": label, tabindex: "-1" });
  const layer = el("div.sy-layer", {}, dlg), app = document.getElementById("app");
  let back = null;
  const top = () => [...document.querySelectorAll(".sy-layer:not(.leaving)")].pop() === layer;
  const key = (e) => {
    if (!top()) return;
    const menu = document.querySelector(".menu-pop");
    if (menu) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); menu.remove(); } return; }
    if (document.querySelector(TOP)) return; // 위에 뜬 작은 창이 먼저 받는다
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); dlg.finish(); return; }
    if (!layer.contains(e.target)) { e.stopPropagation(); dlg.focus({ preventScroll: true }); }
  };
  dlg.show = () => {
    back = document.activeElement;
    document.body.append(layer);
    if (app) app.inert = true;
    document.addEventListener("keydown", key, true);
    dlg.focus({ preventScroll: true });
  };
  dlg.finish = () => {
    if (dlg.done) return;
    dlg.done = true;
    document.removeEventListener("keydown", key, true);
    layer.classList.add("leaving");
    if (app && !document.querySelector(".sy-layer:not(.leaving)")) app.inert = false;
    setTimeout(() => layer.remove(), 160);
    // 부른 단추로 초점을 돌린다. 메뉴처럼 이미 없어진 것이면 아래 창이 받는다(글쇠로 계속 풀 수 있게)
    const under = [...document.querySelectorAll(".sy-layer:not(.leaving) .sy-dialog")].pop();
    (back?.isConnected && back !== document.body ? back : under)?.focus?.({ preventScroll: true });
    onclose?.();
  };
  layer.finish = dlg.finish;
  layer.addEventListener("pointerdown", (e) => { layer.pressed = e.target === layer && !document.querySelector(".sy-pop, .menu-pop"); });
  layer.addEventListener("click", (e) => { if (e.target === layer && layer.pressed) dlg.finish(); });
  // 창 안에서 누른 글쇠가 문서 단축키(펜·지우개)로 새지 않게
  layer.addEventListener("keydown", (e) => e.stopPropagation());
  return dlg;
}
/** 안드로이드 뒤로 단추: 작은 창 → 큰 창 차례로 닫는다(host.js는 이 둘이 떠 있으면 손대지 않는다) */
window.addEventListener("folane:back", (e) => {
  const menu = document.querySelector(".menu-pop"), pop = document.querySelector(".sy-pop:not(.leaving)"), layer = [...document.querySelectorAll(".sy-layer:not(.leaving)")].pop();
  if (e.defaultPrevented || !(pop || layer)) return;
  e.preventDefault();
  if (menu) menu.remove(); else if (pop) pop.close(); else layer.finish();
});
/** 창이 떠 있으면 창 위에, 아니면 화면이 쓰던 자리에 알린다 */
export const over = (toast) => (text, ms = 3600, action = null) => {
  if (!document.querySelector(".sy-layer:not(.leaving)")) { toast(text, ms, action); return; }
  document.querySelectorAll(".sy-toast").forEach((n) => n.remove());
  const t = el(`div.toast.sy-toast.flyout${action ? ".has-action" : ""}`, { role: "status" }, el("span", { text }));
  if (action) t.append(el("button.toast-act", { type: "button", text: action.label, onclick: () => { t.remove(); action.run(); } }));
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
};

const where = (card) => [card.doc ? shortName(card.doc) : "", card.page != null ? `${card.page + 1}쪽` : ""].filter(Boolean).join(" · ");
const EDGE = /^[\s“”"'‘’«»「」『』<>〈〉《》([{,.;:!?·…-]+|[\s“”"'‘’«»「」『』<>〈〉《》)\]},.;:!?·…-]+$/g;

// ---------- 카드 만들기·고치기 ----------

/** { text: 고른 말, quote: 그 문장, at: 문장에서 고른 말의 자리, doc, page } 또는 { card: 고칠 카드 }. done(카드)은 저장했을 때만 부른다 */
export function openCardEditor({ text = "", quote = "", at = -1, doc = "", page = null, card = null, toast: show = () => {}, done = null }) {
  const toast = over(show);
  let picked = "", front = "", kind = "blank", sel = null, touched = false;
  // 가릴 자리(글자 번호). 문장을 통째로 골랐으면 비워 두고 고르게 한다
  const spot = (t) => { const i = t ? front.indexOf(t) : -1; return i < 0 ? null : [i, i + t.length]; };
  const load = (one, around, from = -1) => {
    text = one; quote = around;
    picked = cleanText(one);
    const whole = picked.length > 42 || /[.다요]\s+\S/.test(picked);
    front = card?.front ?? (whole || !around ? picked : cleanText(around));
    if (!card && !front.includes(picked)) front = picked;
    kind = card?.kind ?? (front.length > picked.length || whole ? "blank" : "qa");
    const own = card ? S.blankAt(card) : -1;
    sel = card ? (own < 0 ? null : [own, own + card.back.length]) : front.length <= picked.length ? null : from >= 0 && front.startsWith(picked, from) ? [from, from + picked.length] : spot(picked);
    if (sel && !card) { sel = S.wholeWords(front, ...sel); picked = front.slice(...sel); }
  };
  load(text, quote, at);

  const dlg = studyDialog("sy-edit", card ? "복습 카드 고치기" : "복습 카드 만들기");
  const seg = el("div.sy-seg", { role: "tablist" }, [["blank", "빈칸"], ["qa", "묻고 답하기"]].map(([k, label]) =>
    el("button", { type: "button", role: "tab", dataset: { k }, text: label, onclick: () => { kind = k; touched = true; draw(); } })));
  const words = el("div.sy-words", { role: "group", "aria-label": "가릴 말 고르기" }), hint = el("p.sy-hint");
  const sentence = el("textarea.sy-area", { rows: "4", "aria-label": "문장" });
  const fix = el("button.link-btn", { type: "button", text: "문장 고치기", onclick: () => { sentence.hidden = !sentence.hidden; if (!sentence.hidden) { sentence.value = front; sentence.focus(); } drawWords(); } });
  sentence.hidden = true;
  sentence.addEventListener("input", () => { touched = true; const had = sel ? front.slice(...sel) : ""; front = sentence.value.replace(/\s+/g, " "); sel = spot(had); drawWords(); });
  const blankPane = el("div.sy-pane", {}, words, sentence, el("div.sy-row", {}, hint, fix));
  const q = el("textarea.sy-area", { rows: "2", placeholder: "예: 이 글이 말하는 파르마콘은 무엇입니까?", "aria-label": "질문" }), a = el("textarea.sy-area", { rows: "4", "aria-label": "답" });
  q.value = card?.kind === "qa" ? card.front : ""; a.value = card?.kind === "qa" ? card.back : picked;
  const qaPane = el("div.sy-pane", {}, el("label.sy-label", {}, "질문", q), el("label.sy-label", {}, "답", a));
  const ok = el("button.btn.primary", { type: "button", text: card ? "저장" : "만들기", onclick: () => finish() });
  for (const t of [q, a]) t.addEventListener("input", () => { touched = true; check(); });

  function drawWords() {
    words.replaceChildren();
    for (const m of front.matchAll(/\S+/g)) {
      const from = m.index, to = from + m[0].length;
      const lo = sel ? Math.max(from, sel[0]) : 0, hi = sel ? Math.min(to, sel[1]) : 0, on = sel && hi > lo;
      const b = el(`button.sy-word${on ? ".on" : ""}`, { type: "button", "aria-pressed": String(!!on), onclick: () => toggle(from, to) });
      if (on) b.append(front.slice(from, lo), el("mark", { text: front.slice(lo, hi) }), front.slice(hi, to)); else b.textContent = m[0];
      words.append(b, " ");
    }
    hint.textContent = sel ? `답: ${front.slice(...sel)}` : "가릴 말을 누르십시오. 이어진 말은 차례로 누르면 함께 가립니다.";
    check();
  }
  /** 낱말 누르기: 고른 자리와 맞닿으면 잇고, 끝의 것을 다시 누르면 줄인다 */
  function toggle(from, to) {
    touched = true;
    const core = front.slice(from, to), lead = core.length - core.replace(/^[“”"'‘’«»「」『』<>〈〉《》([{]+/, "").length, tail = core.replace(EDGE, "").length;
    const a0 = from + lead, b0 = tail ? a0 + tail : to;
    if (!sel) sel = [a0, b0];
    else if (from < sel[1] && to > sel[0]) {
      const inside = front.slice(...sel).trim().split(/\s+/).length;
      if (inside <= 1) sel = sel[0] === a0 && sel[1] === b0 ? null : [a0, b0];
      else if (from <= sel[0]) { const rest = front.slice(to, sel[1]); sel = [to + rest.length - rest.trimStart().length, sel[1]]; } else if (to >= sel[1]) sel = [sel[0], sel[0] + front.slice(sel[0], from).trimEnd().length]; else sel = [a0, b0];
    } else if (!front.slice(sel[1], from).trim().replace(EDGE, "") && from >= sel[1]) sel = [sel[0], b0];
    else if (!front.slice(to, sel[0]).trim().replace(EDGE, "") && to <= sel[0]) sel = [a0, sel[1]];
    else sel = [a0, b0];
    drawWords();
  }
  const check = () => { ok.disabled = kind === "blank" ? !sel : !(q.value.trim() && a.value.trim()); };
  function draw() {
    for (const b of seg.children) { const on = b.dataset.k === kind; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); }
    blankPane.hidden = kind !== "blank"; qaPane.hidden = kind !== "qa";
    if (kind === "blank") drawWords(); else { check(); if (!q.value) q.focus(); }
  }
  function finish() {
    const lead = front.length - front.trimStart().length;
    const body = kind === "blank" ? { kind, front: front.trim(), back: front.slice(...sel), nth: S.nthOf(front.trim(), front.slice(...sel), sel[0] - lead) } : { kind, front: q.value.trim(), back: a.value.trim() };
    if (card) { update((d) => { const c = d.cards.find((x) => x.id === card.id); if (c) Object.assign(c, body, { updated: new Date().toISOString() }); }); dlg.finish(); done?.(data().cards.find((x) => x.id === card.id)); toast("카드를 고쳤습니다."); return; }
    const made = S.newCard({ ...body, doc, page, quote: cleanText(quote || text).slice(0, 400) });
    if (S.findSame(data(), made)) { dlg.finish(); toast("같은 카드가 이미 있습니다."); return; }
    update((d) => S.putCard(d, made));
    dlg.finish();
    toast("복습 카드를 만들었습니다. 내일 다시 묻습니다.", 4200, { label: "지우기", run: () => update((d) => S.removeCard(d, made.id)) });
  }
  dlg.append(el("header", {}, el("h2", { text: card ? "복습 카드 고치기" : "복습 카드 만들기" }), iconButton("close", "닫기", dlg.finish)), seg, blankPane, qaPane,
    el("footer", {}, el("span.sy-where", { text: where(card ?? { doc, page }) }), el("button.btn", { type: "button", text: "취소", onclick: dlg.finish }), ok));
  dlg.addEventListener("keydown", (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !ok.disabled) finish(); });
  dlg.show();
  draw();
  if (kind === "blank") (ok.disabled ? words.querySelector("button") : ok)?.focus({ preventScroll: true });
  /** 글자 층이 깨진 문서: 화면에서 다시 읽은 글로 바꾼다. 이미 손댔으면 그대로 둔다 */
  dlg.refill = ({ text: one, quote: around = "", at: from = -1 }) => { if (card || touched || dlg.done || !cleanText(one) || cleanText(one) === picked) return; load(one, around, from); a.value = picked; draw(); };
  return dlg;
}

/** AI가 만든 외우기 카드를 복습에 넣는다 → 새로 넣은 수 */
export function addStudioCards(list, doc) {
  let n = 0;
  update((d) => {
    for (const c of list) {
      const ref = /\[?\s*(\d{1,4})\s*쪽/.exec(c.back);
      const made = S.newCard({ kind: "qa", front: c.front, back: cleanText(c.back.replace(/\[[^\]]*쪽[^\]]*\]/g, "")), doc, page: ref ? Number(ref[1]) - 1 : null });
      if (made.front && made.back && !S.findSame(d, made)) { S.putCard(d, made); n++; }
    }
  });
  return n;
}

// ---------- 원문 보기 ----------

/** 카드가 나온 문서의 그 쪽으로. reader가 그 문서면 바로, 아니면 라이브러리·최근 문서에서 찾아 연다 */
export async function openSource(card, { reader = null, toast = () => {} } = {}) {
  const page = card.page ?? 0, quote = card.quote || (card.kind === "blank" ? card.front : "");
  if (reader?.doc && S.docKey(reader.doc.name) === S.docKey(card.doc)) { reader.rememberSpot?.(); reader.goToCited(String(page + 1), quote || null, { byIndex: true }); return true; }
  const path = await pathOf(card.doc);
  if (!path) { toast(`‘${shortName(card.doc)}’을(를) 라이브러리에서 찾지 못했습니다.`); return false; }
  await window.yeobaek.library.openAt(path, page, null, quote);
  return true;
}
/** 문서 이름 → 이 기기의 파일 */
export async function pathOf(name) {
  const key = S.docKey(name), lib = window.yeobaek.library;
  const all = await lib?.allFiles?.().catch(() => null);
  const own = (all?.value ?? []).find((f) => S.docKey(f.name) === key);
  if (own) return own.path; // 라이브러리 것부터: 안드로이드의 최근 문서는 앱을 다시 켜면 읽을 권한이 끊긴 것이 섞여 있다
  const recent = (await window.yeobaek.recent?.().catch(() => [])) ?? [];
  const base = (p) => S.docKey(String(p || "").split(/[\\/]/).pop());
  return recent.find((r) => base(r.path) === key || S.docKey(r.name) === key)?.path ?? null;
}

// ---------- 복습하기 ----------

/** 빈칸이 든 문장. shown이면 답을 보인다 */
function blankText(card, shown) {
  const p = S.blankParts(card);
  if (!p) return el("p.sy-q", { text: card.front });
  return el("p.sy-q", {}, p[0], el(`span.sy-blank${shown ? ".shown" : ""}`, { style: shown ? null : { width: `${Math.min(14, Math.max(3, p[1].length * 0.95))}em` } }, shown ? p[1] : el("span.sy-sr", { text: "빈칸" })), p[2]);
}

/** doc을 주면 그 문서의 카드만 */
export function openReview({ reader = null, doc = null, toast: say = () => {} } = {}) {
  const toast = over(say);
  let queue = S.dueCards(data(), today(), doc), early = false, done = 0, total = queue.length;
  const count = { good: 0, hard: 0, again: 0 }, missed = new Set();
  const dlg = studyDialog("sy-review", "복습 카드");
  const bar = el("div.sy-bar", {}, el("i")), step = el("span.sy-step"), stage = el("div.sy-stage"), foot = el("div.sy-answers");
  const more = iconButton("more", "이 카드 고치기·지우기", (e) => popMenu(e, [
    { label: "고치기…", run: () => openCardEditor({ card: queue[0], toast, done: (c) => { if (c && queue[0]?.id === c.id) { queue[0] = c; show(false); } } }) },
    { label: "지우기", run: () => { const c = queue.shift(); update((d) => S.removeCard(d, c.id)); total = Math.max(0, total - 1); queue = queue.filter((x) => x.id !== c.id); show(false); } },
  ]));
  dlg.append(el("header", {}, step, bar, more, iconButton("close", "닫기", dlg.finish)), stage, foot);
  let shown = false;

  function show(open) {
    shown = open;
    const c = queue[0];
    bar.firstChild.style.width = `${total ? Math.round((done / total) * 100) : 100}%`;
    step.textContent = total && c ? `${Math.min(done + 1, total)} / ${total}` : "";
    more.hidden = !c;
    if (!c) { finish(); return; }
    const q = c.kind === "blank" && S.blankParts(c) ? blankText(c, open) : el("p.sy-q", { text: c.front });
    const a = open && !(c.kind === "blank" && S.blankParts(c)) ? el(`p.sy-a${c.back.length > 60 ? ".long" : ""}`, { text: c.back }) : null;
    const src = c.doc ? el("button.sy-src", { type: "button", title: "원문 보기", onclick: async () => { if (await openSource(c, { reader, toast })) dlg.finish(); } }, iconEl("pdf"), el("span", { text: where(c) })) : null;
    stage.replaceChildren(el(`div.sy-card${open ? ".open" : ""}`, { onclick: () => { if (!shown) show(true); } }, q, a), src ?? "");
    if (!open) foot.replaceChildren(el("button.btn.primary.wide", { type: "button", text: "답 보기", onclick: () => show(true) }));
    else foot.replaceChildren(...[["again", "몰랐음"], ["hard", "애매함"], ["good", "알았음"]].map(([k, label], i) =>
      el(`button.sy-grade.${k}`, { type: "button", title: `${label} (${i + 1})`, onclick: () => answer(k) }, el("b", { text: label }), el("span", { text: missed.has(c.id) && k !== "again" ? "내일" : daysText(S.nextDays(c, k)) }))));
    foot.querySelector(open ? ".good" : "button")?.focus({ preventScroll: true });
  }
  function answer(k) {
    const c = queue.shift(), next = S.grade(c, k);
    update((d) => { S.putCard(d, next); S.addReview(d, { device: deviceId }); });
    if (k === "again") { if (!missed.has(c.id)) count.again++; missed.add(c.id); queue.splice(Math.min(3, queue.length), 0, next); } else { done++; if (!missed.has(c.id)) count[k]++; }
    show(false);
  }
  function finish() {
    const live = S.liveCards(data()).filter((c) => doc == null || S.docKey(c.doc) === S.docKey(doc));
    const nextDay = live.map((c) => c.due).filter((d) => d > today()).sort()[0];
    const r = ring(92, 7, "rest"), any = done > 0;
    const lines = any ? [["알았음", count.good], ["애매함", count.hard], ["몰랐음", count.again]].filter(([, n]) => n).map(([l, n]) => `${l} ${n}장`).join(" · ") : "";
    const next = nextDay ? `다음 복습은 ${daysText(S.daysBetween(today(), nextDay))} ${live.filter((c) => c.due === nextDay).length}장입니다.` : live.length ? "" : "문서에서 글을 끌어 고른 뒤 ‘복습 카드’를 누르면 카드를 만듭니다.";
    stage.replaceChildren(el("div.sy-done", {}, el("span.sy-done-ring", {}, r, iconEl(any || live.length ? "check" : "cards")),
      el("h3", { text: any ? (early ? "미리 풀기를 마쳤습니다" : "오늘 복습을 마쳤습니다") : live.length ? (S.dayStats(data(), today()).reviews ? "오늘 복습을 마쳤습니다" : "오늘 복습할 카드가 없습니다") : "아직 복습 카드가 없습니다" }), lines ? el("p", { text: lines }) : null, next ? el("p", { text: next }) : null));
    requestAnimationFrame(() => requestAnimationFrame(() => r.set(live.length ? 1 : 0)));
    const ahead = live.filter((c) => c.due > today()).sort((x, y) => (x.due < y.due ? -1 : 1)).slice(0, 20);
    foot.replaceChildren(...[!any && ahead.length ? el("button.btn", { type: "button", text: "미리 풀기", title: "날이 되기 전에 풀어도 간격은 그대로입니다", onclick: () => { early = true; queue = ahead; total = ahead.length; done = 0; show(false); } }) : null,
      el("button.btn.primary", { type: "button", text: "닫기", onclick: dlg.finish })].filter(Boolean));
    foot.querySelector(".primary")?.focus({ preventScroll: true });
  }
  dlg.addEventListener("keydown", (e) => {
    if (!queue[0] || e.target.closest?.("textarea, input")) return;
    if (!shown && (e.key === " " || e.key === "Enter") && !e.target.closest?.("header, .sy-src")) { e.preventDefault(); show(true); } else if (shown && ["1", "2", "3"].includes(e.key)) { e.preventDefault(); answer(["again", "hard", "good"][Number(e.key) - 1]); }
  });
  dlg.show();
  show(false);
  return dlg;
}

// ---------- 카드 모아 보기 ----------

/** 카드 목록 화면을 만든다. ctx: { reader, toast } */
export function cardList(ctx = {}) {
  const toast = over(ctx.toast ?? (() => {}));
  const list = el("div.sy-list"), head = el("div.sy-list-head"), find = el("input.lib-search", { type: "search", placeholder: "카드 찾기", "aria-label": "카드 찾기" });
  const box = el("div.sy-body.sy-cards", {}, head, list);
  const draw = () => {
    if (!box.isConnected && box.dataset.on) { off(); return; }
    const all = S.liveCards(data()), t = today(), due = S.dueCards(data(), t), q = cleanText(find.value).toLowerCase();
    if (!all.length) {
      head.replaceChildren(); head.hidden = true;
      list.className = "sy-list bare";
      list.replaceChildren(el("div.lib-empty.sy-none", {}, iconEl("cards", "big"), el("h3", { text: "아직 복습 카드가 없습니다" }), el("p", { text: "문서에서 글을 끌어 고르고 ‘복습 카드’를 누르십시오. 다음 날부터 잊을 만할 때 다시 묻습니다." })));
      return;
    }
    head.hidden = false; list.className = "sy-list";
    if (!head.contains(find)) head.replaceChildren(el("div.t", {}, el("b"), el("span")), find, el("button.btn.primary", { type: "button", onclick: () => openReview({ reader: ctx.reader, toast }) }, "복습 시작"));
    head.querySelector("b").textContent = due.length ? `오늘 복습할 카드 ${due.length}장` : S.dayStats(data(), t).reviews ? "오늘 복습을 마쳤습니다" : "오늘 복습할 카드가 없습니다";
    head.querySelector(".t span").textContent = `모두 ${all.length}장`;
    head.querySelector(".btn").classList.toggle("primary", !!due.length);
    const shown = [...all].sort((a, b) => (a.due ?? "").localeCompare(b.due ?? "")).filter((c) => !q || `${c.front} ${c.back} ${c.doc}`.toLowerCase().includes(q));
    list.replaceChildren(...shown.slice(0, 400).map((c) => {
      const n = S.daysBetween(t, c.due ?? t), p = c.kind === "blank" ? S.blankParts(c) : null;
      return el("div.sy-item", {},
        el("div.m", {}, el("div.f", {}, ...(p ? [p[0], el("mark", { text: p[1] }), p[2]] : [c.front])), p ? null : el("div.b", { text: c.back }), el("div.w", { text: [where(c), daysText(n)].filter(Boolean).join(" · ") })),
        c.doc ? iconButton("book", "원문 보기", () => openSource(c, { reader: ctx.reader, toast }).then((ok) => ok && ctx.close?.())) : null,
        iconButton("edit", "카드 고치기", () => openCardEditor({ card: c, toast })),
        iconButton("trash", "카드 지우기", () => { update((d) => S.removeCard(d, c.id)); toast("카드를 지웠습니다.", 4200, { label: "되돌리기", run: () => update((d) => { const x = d.cards.find((y) => y.id === c.id); if (x) { x.deleted = false; x.updated = new Date().toISOString(); } }) }); }));
    }), shown.length ? "" : el("p.sy-hint.pad", { text: `‘${find.value}’이(가) 든 카드가 없습니다.` }));
  };
  find.addEventListener("input", draw);
  const off = subscribe(draw);
  draw();
  requestAnimationFrame(() => { box.dataset.on = "1"; });
  return box;
}
