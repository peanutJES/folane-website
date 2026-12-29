// 프로젝트 화면(1.38, 명세 scripts/specs/1.38-projects.md 3장). 지인 요청 “폴더 말고 클로드 프로젝트처럼, 프로젝트 문서의 메모를 한 번에”,
// “라이브러리 안에서 키워드 검색·메모 보기”. 라이브러리 창(library.js)이 왼쪽 ‘프로젝트’ 묶음과 오른쪽 프로젝트 칸을 이 파일에서 받아 그린다.
import { el, iconEl, iconButton } from "./lib/util.js";
import { popMenu } from "./rail.js";
import { renderAnswer, startAI, providerLabel } from "./lib/ai.js";
import "./lib/projects.js";
import "./lib/citenote.js";
import { resolveBib } from "./citenote-ui.js";
import { indexDocs, allFiles, forgetFiles } from "./lib/projectindex.js";

const P = () => globalThis.FolaneProjects;
const CN = () => globalThis.FolaneCiteNote;
const y = window.yeobaek;
const lib = y.library;
export const projectsAvailable = !!lib?.projects?.load;

let ctx = null; // { select(place), render(), toast(text), place(), shelf() }
export function initProjects(c) { ctx = c; }

// ---------- 프로젝트 파일 ----------
let data = { version: 1, projects: [] };
/** 디스크의 목록을 읽는다. 읽지 못하면 false(들고 있던 목록은 그대로 둔다) */
async function readProjects() {
  const r = await lib.projects.load().catch(() => null);
  if (r?.ok) data = r.value;
  return !!r?.ok;
}
export async function loadProjects() {
  if (projectsAvailable) await readProjects();
  return data;
}
export const projectList = () => P().visible(data);
export const projectById = (id) => projectList().find((p) => p.id === id) ?? null;
/**
 * 저장할 때마다 디스크에서 최신을 다시 읽고, 그 위에 이번 변경만 얹는다(agy 검수: 화면이 들고 있던 옛 사본으로
 * 방금 저장한 설명·문서 목록을 덮지 않게). fn(최신 프로젝트) → 바뀐 프로젝트(그대로면 저장 안 함)
 */
async function patch(id, fn) {
  await loadProjects();
  const cur = projectById(id);
  if (!cur) { ctx?.toast("이 프로젝트를 찾을 수 없습니다. 다른 기기에서 지웠을 수 있습니다."); return false; }
  const next = fn(cur);
  if (!next || next === cur) return true;
  return commit(next);
}
async function commit(p) {
  const r = await lib.projects.save([...data.projects.filter((x) => x.id !== p.id), p], data.root).catch((err) => ({ ok: false, error: String(err?.message || err) }));
  if (r?.ok) data = r.value;
  else ctx?.toast(r?.error || "프로젝트를 저장하지 못했습니다.");
  return !!r?.ok;
}

// ---------- 작은 창 ----------
function dialogShell(heading, body, buttons) {
  const dlg = el("dialog.drive-picker.drive-guide-dialog.pj-dialog", { "aria-label": heading }, el("h2", { text: heading }), ...body, el("footer.drive-actions.end", {}, ...buttons));
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}
function askText(heading, { value = "", placeholder = "", ok = "만들기", note = null } = {}) {
  return new Promise((resolve) => {
    const input = el("input.pj-input", { type: "text", maxlength: "80", value, placeholder, "aria-label": heading });
    const finish = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    const go = el("button.btn.primary", { type: "button", text: ok, onclick: () => finish(input.value.trim() || placeholder || null) });
    const dlg = dialogShell(heading, [...(note ? [el("p.drive-note", { text: note })] : []), input], [el("button.btn", { type: "button", text: "취소", onclick: () => finish(null) }), go]);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(null); });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) go.click(); });
    input.focus(); input.select();
  });
}
function confirmBox(heading, lines, okLabel, danger = false) {
  return new Promise((resolve) => {
    const finish = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    const cancel = el("button.btn", { type: "button", text: "취소", onclick: () => finish(false) });
    const dlg = dialogShell(heading, lines.map((t) => el("p.drive-note", { text: t })), [cancel, el(`button.btn.primary${danger ? ".danger" : ""}`, { type: "button", text: okLabel, onclick: () => finish(true) })]);
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
    cancel.focus();
  });
}
/** 비동기 일 뒤에도 차림표가 단추 옆에 뜨게, 누른 자리를 먼저 잡아 둔다 */
function anchorOf(e) {
  e.stopPropagation();
  const r = e.currentTarget?.getBoundingClientRect?.() ?? { left: e.clientX, bottom: e.clientY };
  return { stopPropagation() {}, currentTarget: { getBoundingClientRect: () => r } };
}

// ---------- 만들기·넣기 ----------
export async function newProject(files = []) {
  const name = await askText("새 프로젝트", { placeholder: "새 프로젝트", ok: "만들기", note: "폴더와 상관없이 문서를 묶습니다. 문서는 옮기지 않고, 한 문서를 여러 프로젝트에 넣을 수 있습니다." });
  if (name == null) return null;
  let p = P().newProject(name);
  if (files.length) p = P().addDocs(p, files);
  if (!(await commit(p))) return null;
  ctx.select({ kind: "project", id: p.id });
  return p;
}
async function fileOf(path) {
  const all = await allFiles(true);
  return all.find((f) => f.path === path) ?? null;
}
/** 문서 줄의 ‘프로젝트에 넣기’ */
export async function addMenu(e, path) {
  const at = anchorOf(e);
  const f = await fileOf(path);
  if (!f) { ctx.toast("라이브러리나 Google Drive 폴더 안의 문서만 프로젝트에 넣을 수 있습니다."); return; }
  const k = P().relKey(f.place, f.rel);
  const items = projectList().map((p) => {
    const inside = p.docs.some((d) => P().relKey(d.place, d.rel) === k);
    return { label: `${inside ? "✓ " : "　 "}${p.name}`, run: async () => {
      if (await patch(p.id, (cur) => (inside ? P().removeDoc(cur, f.place, f.rel) : P().addDocs(cur, [f])))) { ctx.toast(inside ? `‘${p.name}’에서 뺐습니다.` : `‘${p.name}’에 넣었습니다.`); ctx.render(); }
    } };
  });
  popMenu(at, [...(items.length ? [{ label: "프로젝트에 넣기", disabled: true }, ...items, { sep: true }] : []), { label: "새 프로젝트 만들어 넣기…", run: () => newProject([f]) }]);
}
async function addPaths(p, paths) {
  const all = await allFiles(true);
  const files = paths.map((x) => all.find((f) => f.path === x)).filter(Boolean);
  if (!files.length) { ctx.toast("라이브러리나 Google Drive 폴더 안의 문서만 프로젝트에 넣을 수 있습니다."); return; }
  if (await patch(p.id, (cur) => P().addDocs(cur, files))) { ctx.toast(`‘${p.name}’에 문서 ${files.length}개를 넣었습니다.`); ctx.render(); }
}

// ---------- 왼쪽 칸 ----------
export const projectExists = (id) => !!projectById(id);

export function sidebarSection(place) {
  if (!projectsAvailable) return [];
  const rows = projectList().map((p) => {
    const on = place.kind === "project" && place.id === p.id;
    const go = () => ctx.select({ kind: "project", id: p.id });
    const row = el(`div.lib-place.pj-place${on ? ".on" : ""}`, { tabindex: "0", role: "button", style: { paddingLeft: "6px" }, onclick: go, onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } } },
      el("span.lib-twist"), el(`span.pj-dot.c-${p.color}`, { "aria-hidden": "true" }), el("span.nm", { text: p.name }), p.docs.length ? el("span.n", { text: String(p.docs.length) }) : null);
    // 문서 줄을 끌어다 놓으면 넣는다
    row.addEventListener("dragover", (e) => { if (e.dataTransfer?.types?.includes("text/plain")) { e.preventDefault(); row.classList.add("drop"); } });
    row.addEventListener("dragleave", () => row.classList.remove("drop"));
    row.addEventListener("drop", (e) => {
      e.preventDefault(); row.classList.remove("drop");
      const id = e.dataTransfer?.getData("text/plain") ?? "";
      if (id.startsWith("yeobaek-lib:")) addPaths(p, [id.slice("yeobaek-lib:".length)]);
    });
    return row;
  });
  return [
    el("div.section", { text: "프로젝트" }), ...rows,
    el("button.link-btn.lib-make", { type: "button", onclick: () => newProject() }, iconEl("add"), "새 프로젝트"),
    ...(rows.length ? [] : [el("p.pj-hint", { text: "폴더와 상관없이 문서를 묶고, 칠한 문장·메모를 한 번에 봅니다." })]),
  ];
}

// ---------- 프로젝트 칸 ----------
// 설명은 쓰다 멈춘 지 0.7초 뒤에 저장한다. 아직 저장하지 못한 글은 프로젝트마다 v.note에 남겨, 다른 프로젝트로 옮겨 가도
// 창을 닫거나 합치기 전에 모두 저장한다(1.40)
let noteQueue = Promise.resolve();
const sameText = (a, b) => String(a ?? "").normalize("NFC") === String(b ?? "").normalize("NFC"); // 파일에는 NFC로 적힌다
/** 이 칸을 연 라이브러리 폴더가 지금 폴더인가. 통째로 복제한 폴더에는 id가 같은 다른 프로젝트가 있다 */
const sameShelf = (v) => (data.root ?? ctx.shelf()) === v.shelf;
/** 프로젝트 하나의 쓰던 설명을 저장한다. 저장하지 못하면 false */
function saveNote(id, v = viewOf(id)) {
  const job = noteQueue.then(async () => {
    const value = v.note, known = projectById(id) ?? v.noteOf;
    if (value == null) return true;
    if (!await readProjects()) return false;
    if (!sameShelf(v)) return false; // 그사이 라이브러리 폴더를 바꿨다. 다른 폴더의 프로젝트에 적지 않는다
    const found = data.projects.find((p) => p.id === id), cur = found ?? known; // 목록이 비어 있으면 알고 있던 프로젝트로 되살려 적는다
    if (!cur) return false;
    if (cur.deleted) { v.note = v.noteOf = null; return true; } // 다른 기기에서 지운 프로젝트
    v.noteOf = cur; // 저장하지 못했을 때 다시 저장할 수 있게, 다 저장할 때까지 알고 있던 프로젝트를 둔다
    if (!(found && sameText(found.note, value)) && !(await commit(P().touch({ ...cur, note: value })) && sameText(projectById(id)?.note, value))) return false;
    if (v.note === value) v.note = v.noteOf = null;
    return true;
  }).catch(() => false);
  noteQueue = job;
  return job;
}
/** ok: 쓰던 설명이 모두 저장됐나, saved: 이번에 새로 저장한 것이 있나 */
export async function flushProjects() {
  const waiting = () => [...views.values()].filter((v) => v.note != null);
  let ok = true, saved = false;
  // 저장하는 사이 더 친 글이 있으면 그것까지 저장한다. 그래도 남으면 저장하지 못한 것으로 알린다
  for (let n = 0; ok && n < 5 && waiting().length; n++) {
    for (const v of waiting()) { clearTimeout(v.noteTimer); if (!await saveNote(v.id, v)) ok = false; }
    await noteQueue;
    saved = true;
  }
  ok = ok && !waiting().length;
  return { ok, saved: ok && saved };
}
const TABS = [["docs", "문서"], ["memos", "메모 모아 보기"], ["search", "찾기"], ["ai", "AI에게 묻기"]];
// 프로젝트마다 고른 칸·찾기 말·대화. 라이브러리 폴더를 통째로 복제하면 프로젝트 id도 같으므로 폴더마다 따로 둔다
const views = new Map();
const viewKey = (id) => `${ctx.shelf()}\n${id}`;
function viewOf(id) {
  const key = viewKey(id);
  if (!views.has(key)) views.set(key, { id, shelf: ctx.shelf(), tab: "docs", q: "", body: false, colors: new Set(), memoOnly: false, thread: null, sources: [] });
  return views.get(key);
}
/** AI에게 묻는 칸을 보고 있나(쓰던 질문과 답이 있어 함부로 다시 그리지 않는다) */
export const projectAsking = (id) => views.get(viewKey(id))?.tab === "ai";
const SAMPLE_TABS = new Set(TABS.map(([id]) => id));
export function setProjectTab(id, tab) { if (SAMPLE_TABS.has(tab)) viewOf(id).tab = tab; }

/** 프로젝트 문서를 지금 파일에서 찾는다. 옮겨진 문서는 자리를 고쳐 저장한다 */
async function resolveProject(p) {
  const files = await allFiles(true);
  const cache = P().indexFiles(files);
  const found = [], missing = [];
  const moves = [];
  for (const d of p.docs) {
    const r = P().resolveDoc(d, files, cache);
    if (!r) { missing.push(d); continue; }
    found.push(r.file);
    if (r.moved) moves.push([d, r.file]);
  }
  // 밖에서 옮겨진 문서는 새 자리로 고쳐 둔다. 찾는 사이 다른 창에서 뺀 문서는 되살리지 않는다(1.40)
  const has = (x, d) => x.docs.some((y) => y.place === d.place && y.rel === d.rel);
  if (moves.length) await patch(p.id, (cur) => moves.reduce((acc, [d, f]) => (has(acc, d) ? P().addDocs(P().removeDoc(acc, d.place, d.rel), [f]) : acc), cur));
  return { found, missing };
}

export function projectDetail(id) {
  const p = projectById(id);
  if (!p) return el("section.lib-detail", {}, el("div.lib-empty", {}, el("p", { text: "이 프로젝트를 찾을 수 없습니다. 다른 기기에서 지웠을 수 있습니다." })));
  const v = viewOf(p.id);
  const rename = async () => {
    const name = await askText("프로젝트 이름 바꾸기", { value: p.name, ok: "바꾸기" });
    if (name && name !== p.name && await patch(p.id, (cur) => P().touch({ ...cur, name }))) ctx.render();
  };
  const colorItems = P().COLORS.map((c) => ({ label: `${p.color === c ? "✓ " : "　 "}${P().COLOR_LABEL[c]}`, run: async () => { if (await patch(p.id, (cur) => P().touch({ ...cur, color: c }))) ctx.render(); } }));
  const remove = async () => {
    if (!(await confirmBox(`‘${p.name}’ 프로젝트를 지우겠습니까?`, ["프로젝트 묶음만 지웁니다. 안에 있던 PDF와 칠한 문장은 라이브러리에 그대로 남습니다."], "프로젝트 지우기", true))) return;
    if (await patch(p.id, (cur) => P().touch({ ...cur, deleted: true }))) { views.delete(viewKey(p.id)); ctx.select({ kind: "local", path: null }); }
  };
  const head = el("div.lib-head", {},
    el("div.t", {}, el("h2.pj-title", {}, el(`span.pj-dot.c-${p.color}`, { "aria-hidden": "true" }), el("button.pj-name", { type: "button", title: "이름 바꾸기", onclick: rename, text: p.name })),
      el("div.sub", { text: `프로젝트 · 문서 ${p.docs.length}개 · 폴더와 상관없는 묶음` })),
    el("div.spacer"),
    el("button.btn", { type: "button", onclick: () => pickDocs(p) }, iconEl("add"), "문서 더하기…"),
    iconButton("more", "프로젝트 설정", (e) => popMenu(e, [{ label: "이름 바꾸기…", run: rename }, { sep: true }, { label: "색", disabled: true }, ...colorItems, { sep: true }, { label: "프로젝트 지우기…", run: remove }])));
  // 설명·연구 질문: 쓰다 멈추면 저장한다(AI에게 물을 때 함께 보낸다)
  const note = el("textarea.pj-note", { rows: 2, placeholder: "이 프로젝트에서 알고 싶은 것을 적어 두면 AI에게 물을 때 함께 보냅니다.", "aria-label": "설명·연구 질문" });
  // 아직 저장하지 못한 글(쓰는 중이거나 저장이 실패한 것)은 화면을 다시 그려도 남긴다(1.40)
  note.value = v.note ?? p.note;
  note.addEventListener("input", () => { v.note = note.value; v.noteOf ??= projectById(p.id) ?? p; clearTimeout(v.noteTimer); v.noteTimer = setTimeout(() => saveNote(p.id, v), 700); });
  // 칸을 떠나면(다른 칸·창 닫기) 기다리지 않고 바로 저장한다
  note.addEventListener("blur", () => { if (v.note != null) { clearTimeout(v.noteTimer); saveNote(p.id, v); } });
  const body = el("div.pj-body");
  const seg = el("div.pj-seg", { role: "tablist", "aria-label": "프로젝트 칸" }, TABS.map(([tid, label]) => el(`button${v.tab === tid ? ".on" : ""}`, { type: "button", role: "tab", "aria-selected": String(v.tab === tid), onclick: () => { v.tab = tid; ctx.render(); } }, label)));
  const box = el("section.lib-detail.pj-detail", {}, head, el("div.lib-content.pj-content", {}, note, seg, body));
  const run = { docs: () => docsTab(p, body), memos: () => memoPanel(body, async () => (await resolveProject(p)).found, v, { title: p.name }), search: () => searchPanel(body, async () => (await resolveProject(p)).found, v), ai: () => aiTab(p, body, v) }[v.tab];
  run?.();
  return box;
}

// ---------- 문서 칸 ----------
async function docsTab(p, body) {
  body.replaceChildren(el("p.pj-wait", { text: "문서를 찾는 중…" }));
  const { found, missing } = await resolveProject(p);
  if (!found.length && !missing.length) {
    body.replaceChildren(el("div.lib-empty.pj-empty", {}, el("img.pj-guide", { src: "assets/projects.gif", alt: "문서 줄의 ‘프로젝트에 넣기’로 프로젝트를 만들고, 메모 모아 보기·찾기·AI에게 묻기를 쓰는 안내 그림" }),
      el("p", { text: "아직 문서가 없습니다. ‘문서 더하기’로 라이브러리의 PDF를 고르거나, 문서 줄의 ‘프로젝트에 넣기’를 누르십시오. 왼쪽 프로젝트 위로 문서를 끌어다 놓아도 됩니다." }),
      el("button.btn.primary", { type: "button", onclick: () => pickDocs(p) }, iconEl("add"), "문서 더하기…")));
    return;
  }
  const counts = new Map();
  const list = el("div.lib-list2.pj-docs");
  const draw = () => list.replaceChildren(
    ...found.map((f) => {
      const c = counts.get(f.path);
      const where = f.rel.includes("/") ? f.rel.split("/").slice(0, -1).join(" › ") : "맨 위";
      return el("div.lib-file", { tabindex: "0", role: "button", ondblclick: () => lib.open(f.path), onkeydown: (e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); lib.open(f.path); } } },
        iconEl("pdf"),
        el("div.meta", {}, el("div.n", { text: f.name }), el("div.d", { text: `${f.place === "drive" ? "Google Drive › " : "라이브러리 › "}${where}${c ? ` · 칠한 곳 ${c.marks} · 메모 ${c.memos}` : ""}` })),
        el("button.btn.small", { type: "button", onclick: () => lib.open(f.path) }, "열기"),
        iconButton("close", "프로젝트에서 빼기(파일은 그대로)", async () => { if (await patch(p.id, (cur) => P().removeDoc(cur, f.place, f.rel))) ctx.render(); }));
    }),
    ...missing.map((d) => el("div.lib-file.pj-missing", {}, iconEl("pdf"),
      el("div.meta", {}, el("div.n", { text: d.name }), el("div.d", { text: "찾을 수 없음 · 옮겼거나 지운 문서입니다" })),
      iconButton("close", "프로젝트에서 빼기", async () => { if (await patch(p.id, (cur) => P().removeDoc(cur, d.place, d.rel))) ctx.render(); }))));
  draw();
  body.replaceChildren(list);
  const docs = await indexDocs(found);
  for (const d of docs) counts.set(d.path, { marks: d.marks.filter((m) => m.text).length, memos: d.marks.filter((m) => m.memo).length });
  if (list.isConnected) draw();
}

/** 문서 더하기: 라이브러리 전체 PDF를 체크해 고른다 */
async function pickDocs(p) {
  const all = await allFiles(true);
  const have = new Set(p.docs.map((d) => P().relKey(d.place, d.rel)));
  const chosen = new Set();
  const search = el("input.pj-input", { type: "search", placeholder: "이름으로 찾기", "aria-label": "이름으로 찾기" });
  const list = el("div.pj-pick", { role: "group", "aria-label": "라이브러리의 PDF" });
  const add = el("button.btn.primary", { type: "button", text: "넣기", disabled: true });
  const drawList = () => {
    const q = P().norm(search.value);
    const rows = all.filter((f) => !q || P().norm(f.rel).includes(q));
    list.replaceChildren(...(rows.length ? rows.map((f) => {
      const k = P().relKey(f.place, f.rel), already = have.has(k);
      const box = el("input", { type: "checkbox", checked: already || chosen.has(k), disabled: already });
      box.addEventListener("change", () => { if (box.checked) chosen.add(k); else chosen.delete(k); add.disabled = !chosen.size; add.textContent = chosen.size ? `${chosen.size}개 넣기` : "넣기"; });
      return el(`label.pj-pick-row${already ? ".done" : ""}`, {}, box, iconEl("pdf"), el("span.nm", { text: f.name }), el("small", { text: already ? "이미 들어 있음" : `${f.place === "drive" ? "Google Drive › " : ""}${f.rel.split("/").slice(0, -1).join(" › ") || "맨 위"}` }));
    }) : [el("p.drive-note", { text: all.length ? "찾는 이름의 PDF가 없습니다." : "라이브러리에 PDF가 없습니다. 먼저 ‘PDF 불러오기’로 라이브러리에 넣으십시오." })]));
  };
  search.addEventListener("input", drawList);
  drawList();
  const finish = async (yes) => {
    dlg.close(); dlg.remove();
    if (!yes) return;
    const files = all.filter((f) => chosen.has(P().relKey(f.place, f.rel)));
    if (files.length && await patch(p.id, (cur) => P().addDocs(cur, files))) { ctx.toast(`문서 ${files.length}개를 넣었습니다.`); ctx.render(); }
  };
  add.addEventListener("click", () => finish(true));
  const dlg = dialogShell(`‘${p.name}’에 문서 더하기`, [search, list], [el("button.btn", { type: "button", text: "취소", onclick: () => finish(false) }), add]);
  dlg.classList.add("pj-pick-dialog");
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(false); });
  search.focus();
}

// ---------- 진행 표시 ----------
function progressLine(label) {
  const bar = el("div.pj-progress", { role: "progressbar", "aria-valuemin": "0", "aria-valuemax": "100" }, el("i"));
  const text = el("span", { text: label });
  const stop = new AbortController();
  const node = el("div.pj-wait", {}, text, bar);
  return { node, stop, update: (done, total, name) => {
    const pct = total ? Math.round((done / total) * 100) : 0;
    bar.firstChild.style.width = `${pct}%`; bar.setAttribute("aria-valuenow", String(pct));
    text.textContent = name ? `${label} ${done + 1}/${total} · ${name}` : label;
  } };
}

// ---------- 메모 모아 보기 (프로젝트·분류 같이 쓴다) ----------
export async function memoPanel(body, getFiles, v, { title }) {
  const pr = progressLine("칠한 문장을 모으는 중");
  body.replaceChildren(pr.node);
  const files = await getFiles();
  const docs = await indexDocs(files, { onProgress: pr.update });
  if (!body.isConnected) return;
  const draw = () => {
    const g = P().memoGroups(docs, { colors: v.colors, memoOnly: v.memoOnly });
    const all = P().memoGroups(docs);
    const chips = el("div.pj-chips", { role: "group", "aria-label": "색으로 걸러 보기" },
      ...all.colors.map((c) => el(`button.pj-chip${v.colors.has(c) ? ".on" : ""}`, { type: "button", "aria-pressed": String(v.colors.has(c)), onclick: () => { if (v.colors.has(c)) v.colors.delete(c); else v.colors.add(c); draw(); } },
        el(`span.pj-dot.c-${c}`, { "aria-hidden": "true" }), P().COLOR_LABEL[c])),
      el("label.cn-check", {}, el("input", { type: "checkbox", checked: v.memoOnly, onchange: (e) => { v.memoOnly = e.target.checked; draw(); } }), el("span", { text: "메모 있는 것만" })));
    const copy = el("button.btn", { type: "button", disabled: !g.total, onclick: () => copyMemos(g, docs, title) }, iconEl("copy"), "복사");
    const notionBtn = y.notion ? el("button.btn", { type: "button", disabled: !g.total, onclick: (e) => sendNotion(e.currentTarget, g, docs) }, el("img.cn-notion-mark", { src: "assets/notion-mark.svg", alt: "" }), "노션으로 보내기") : null;
    const top = el("div.pj-tools", {}, chips, el("div.spacer"), el("span.pj-count", { text: `문서 ${g.groups.length}개 · ${g.total}곳` }), copy, notionBtn);
    const groups = g.groups.map((grp) => {
      const d = docs.find((x) => x.key === grp.key);
      return el("section.pj-group", {},
        el("div.pj-doc-h", {}, iconEl("pdf"), el("strong", { text: grp.title }), el("small", { text: `${grp.items.length}곳` }), el("div.spacer"), el("button.btn.small", { type: "button", onclick: () => lib.open(d.path) }, "열기")),
        ...grp.items.map((m) => el("button.pj-item", { type: "button", title: `${m.label}쪽 열기`, onclick: () => lib.openAt(d.path, m.page, m.id) },
          el(`span.pj-bar.c-${m.colorKey}`, { "aria-hidden": "true" }),
          el("span.pj-item-t", {}, el("span.pj-page", { text: `(${m.label}) ` }), m.text || `메모: ${m.memo}`, ...(m.text && m.memo ? [el("span.pj-memo", { text: `메모: ${m.memo}` })] : [])))));
    });
    const errs = docs.filter((d) => d.error).length;
    body.replaceChildren(top, ...(groups.length ? groups : [el("div.lib-empty", {}, el("p", { text: all.total ? "고른 색·조건에 맞는 곳이 없습니다." : files.length ? "이 문서들에 칠한 문장이나 메모가 아직 없습니다. 문서를 열어 형광펜·밑줄을 칠하면 여기에 모입니다." : "문서가 없습니다." }))]),
      ...(errs ? [el("p.cn-note", { text: `읽지 못한 문서 ${errs}개는 빠졌습니다(암호가 걸렸거나 손상된 PDF).` })] : []));
  };
  draw();
}

// 서지(1.38.2): 파일 이름에서 읽은 저자·연도에, 인용 노트에서 찾아 둔 서지가 있으면 그것을 쓴다. 보낼 때는 없으면 찾는다
function metaOfDoc(grp, d) {
  const fm = CN().fileNameMeta?.(d?.name) || null;
  const own = d?.title && d.title !== String(d.name || "").replace(/\.pdf$/i, "") ? d.title : "";
  return { title: CN().pickTitle?.(own, fm) || grp.title, authors: fm?.authors || [], year: fm?.year || null, journal: fm?.journal || null, volume: fm?.volume || null, issue: fm?.issue || null, pages: fm?.pages || null, name: d?.name, path: d?.path, docId: d?.path };
}
function citeOf(groups, docs, metas = null) {
  return groups.groups.map((grp, i) => {
    const d = docs.find((x) => x.key === grp.key);
    return CN().build(metas?.[i] || metaOfDoc(grp, d), grp.items, { labels: d?.labels || [], memos: true });
  });
}
async function citeOfResolved(groups, docs) {
  const metas = await Promise.all(groups.groups.map((grp) => { const d = docs.find((x) => x.key === grp.key); return resolveBib(metaOfDoc(grp, d)).catch(() => metaOfDoc(grp, d)); }));
  return citeOf(groups, docs, metas);
}
async function copyMemos(groups, docs, title) {
  const parts = await citeOfResolved(groups, docs);
  const md = [`# ${title}`, "", ...parts.map((b) => b.markdown)].join("\n");
  const html = `<meta charset="utf-8"><h1>${title.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])}</h1>${parts.map((b) => b.html.replace(/^<meta charset="utf-8">/, "")).join("")}`;
  try {
    if (y.cite?.copy) await y.cite.copy({ text: md, html });
    else await navigator.clipboard.writeText(md);
    ctx.toast("복사했습니다. 노션·워드·한글에 붙여 넣으면 문서마다 제목과 (쪽) 인용문이 들어갑니다.");
  } catch { ctx.toast("복사하지 못했습니다."); }
}
async function sendNotion(btn, groups, docs) {
  const st = await y.notion.state().catch(() => null);
  if (!st?.connected || !st.parent) { y.notion.openSettings?.(st?.connected ? "dest" : "connect"); ctx.toast("노션 설정에서 API 토큰과 보낼 곳을 먼저 정하십시오."); return; }
  btn.disabled = true;
  try {
    const parts = await citeOfResolved(groups, docs);
    const today = new Date().toISOString().slice(0, 10);
    let sent = 0, added = 0;
    for (let i = 0; i < parts.length; i++) {
      const b = parts[i];
      const r = await y.notion.send({ docKey: groups.groups[i].key, citation: b.citation, paper: b.paper, items: b.items, today });
      if (!r?.ok) { ctx.toast(`${sent ? `문서 ${sent}개까지 보냈습니다. ` : ""}${r?.error || "노션에 보내지 못했습니다."}`); return; }
      sent++; added += r.value.count;
    }
    ctx.toast(`노션 ‘${st.parent.title}’에 문서 ${sent}개(새 인용 ${added}개)를 보냈습니다. 다시 보내면 새로 칠한 문장만 덧붙습니다.`);
  } catch (err) { ctx.toast(String(err?.message || err)); } finally { btn.disabled = false; }
}

// ---------- 찾기 (프로젝트·분류·라이브러리 같이 쓴다) ----------
function hitLine(d, h) {
  const label = h.kind === "name" ? "문서 이름" : `${h.label}쪽${h.kind === "body" ? " · 본문" : h.memo ? " · 메모" : ""}`;
  return el("button.pj-item", { type: "button", onclick: () => (h.kind === "name" ? lib.open(d.path) : lib.openAt(d.path, h.page, h.markId)) },
    el(`span.pj-bar.c-${h.kind === "mark" ? P().colorKey(h.color) : "none"}`, { "aria-hidden": "true" }),
    el("span.pj-item-t", {}, el("span.pj-page", { text: `${label}  ` }), h.snippet.before, el("mark", { text: h.snippet.match }), h.snippet.after));
}
export async function searchPanel(body, getFiles, v, { compact = false } = {}) {
  const input = el("input.pj-input.pj-q", { type: "search", placeholder: "찾을 말(여러 낱말은 모두 들어 있는 곳)", value: v.q, "aria-label": "찾을 말" });
  const names = el("input", { type: "checkbox", checked: v.names !== false });
  const marks = el("input", { type: "checkbox", checked: v.marksOn !== false });
  const bodyBox = el("input", { type: "checkbox", checked: !!v.body });
  const out = el("div.pj-results", { role: "region", "aria-live": "polite" });
  let docs = null, bodyDocs = null, timer = null, job = null;
  const files = await getFiles();
  const show = () => {
    const q = input.value; v.q = q;
    if (!P().terms(q).length) { out.replaceChildren(el("p.cn-note", { text: files.length ? `문서 ${files.length}개에서 찾습니다. 대소문자와 여러 칸 띄어쓰기는 가리지 않습니다.` : "찾을 문서가 없습니다." })); return; }
    const src = v.body && bodyDocs ? bodyDocs : docs;
    if (!src) return;
    const r = P().search(src, q, { names: names.checked, marks: marks.checked, body: !!(v.body && bodyDocs) });
    out.replaceChildren(el("p.pj-count", { text: r.hits ? `문서 ${r.docs}개 · ${r.hits}곳` : "찾은 곳이 없습니다." }),
      ...r.groups.map((g) => { const d = src.find((x) => x.key === g.key); return el("section.pj-group", {}, el("div.pj-doc-h", {}, iconEl("pdf"), el("strong", { text: g.title }), el("small", { text: `${g.hits.length}곳` })), ...g.hits.map((h) => hitLine(d, h))); }),
      ...(v.body && bodyDocs && r.noText ? [el("p.cn-note", { text: `글자 층이 없는 문서 ${r.noText}개는 본문 찾기에서 빠졌습니다(문서를 열어 글자 인식을 하면 들어갑니다).` })] : []),
      ...(v.body && bodyDocs?.some((d) => d.cut) ? [el("p.cn-note", { text: "아주 긴 문서는 앞 400쪽까지만 찾았습니다." })] : []));
  };
  const loadBody = async () => {
    if (bodyDocs || job) return;
    const pr = progressLine("본문을 읽는 중");
    bodyStop = pr.stop;
    const stop = el("button.btn.small", { type: "button", text: "멈추기", onclick: () => pr.stop.abort() });
    out.replaceChildren(el("div.pj-row", {}, pr.node, stop));
    job = indexDocs(files, { body: true, onProgress: pr.update, signal: pr.stop.signal });
    const r = await job; job = null; bodyStop = null;
    if (!out.isConnected) return;
    if (pr.stop.signal.aborted) { v.body = false; bodyBox.checked = false; out.replaceChildren(el("p.cn-note", { text: "본문 읽기를 멈췄습니다. 이미 읽은 문서는 다음에 다시 읽지 않습니다." })); return; }
    bodyDocs = r; show();
  };
  input.addEventListener("input", () => { v.q = input.value; clearTimeout(timer); timer = setTimeout(show, 160); });
  for (const b of [names, marks]) b.addEventListener("change", () => { v.names = names.checked; v.marksOn = marks.checked; show(); });
  let bodyStop = null;
  bodyBox.addEventListener("change", () => { v.body = bodyBox.checked; if (v.body) loadBody(); else { bodyStop?.abort(); show(); } });
  body.replaceChildren(
    el("div.pj-searchbar", {}, input),
    el("div.pj-chips", {}, el("label.cn-check", {}, names, el("span", { text: "문서 이름" })), el("label.cn-check", {}, marks, el("span", { text: "칠한 문장·메모" })), el("label.cn-check", {}, bodyBox, el("span", { text: "본문까지(처음에는 읽는 데 시간이 걸립니다)" }))),
    out);
  if (!compact && (!document.activeElement || document.activeElement === document.body)) input.focus(); // 설명을 쓰는 중이면 커서를 가져오지 않는다
  const pr = progressLine("칠한 문장을 모으는 중");
  out.replaceChildren(pr.node);
  bodyBox.disabled = true; // 처음 모으는 동안 본문 읽기를 겹쳐 시작하지 않게
  docs = await indexDocs(files, { onProgress: pr.update });
  bodyBox.disabled = false;
  if (!out.isConnected) return;
  if (v.body) await loadBody(); else show();
}

// ---------- AI에게 묻기 ----------
// 한 대화 안에서는 처음 고른 자료와 번호([S1]…)를 그대로 쓴다(agy 검수: 이어 물을 때 번호표가 바뀌어 앞 답의 근거가 엉뚱한 쪽을 가리키던 것).
// 새 자료로 묻고 싶으면 ‘새 대화’
async function aiTab(p, body, v) {
  let status = await y.ai?.status?.().catch(() => null);
  if (!status?.ready) {
    body.replaceChildren(el("div.lib-empty", {}, iconEl("sparkle", "big"), el("p", { text: "AI에게 물으려면 먼저 답할 AI를 연결하십시오. 자기 API 키나 ChatGPT 구독, 내 컴퓨터 AI를 쓸 수 있습니다." }),
      el("button.btn.primary", { type: "button", onclick: () => y.ai.openSettings() }, iconEl("settings"), "AI 설정 열기")));
    return;
  }
  const thread = el("div.pj-thread");
  const input = el("textarea.pj-ask", { rows: 2, placeholder: "이 프로젝트 문서들에 대해 물어보십시오. 예: 세 논문은 알고리즘의 영향을 어떻게 다르게 봅니까?", "aria-label": "AI에게 물을 말" });
  // 보내지 않은 질문은 프로젝트마다 남겨 둔다(다른 칸에 다녀오거나 화면을 다시 그려도 지워지지 않게, 1.40)
  input.value = v.draft ?? "";
  input.addEventListener("input", () => { v.draft = input.value; });
  const ask = el("button.btn.primary", { type: "button" }, iconEl("send"), "묻기");
  const meta = el("p.cn-note"), about = el("p.cn-note");
  // 이 칸을 열어 둔 채 AI 설정에서 답할 AI를 바꿀 수 있다. 돌아올 때와 보내기 직전에 이름을 다시 맞춘다
  const who = () => status.team?.merge ? status.team.members.map((id) => status.providers[id].short).join("·") : status.label;
  /** 지금 답할 AI를 다시 읽어 적는다. 읽지 못하면 false */
  const sayWho = async () => {
    const now = await y.ai.status().catch(() => null);
    if (now) status = now;
    about.textContent = `칠한 문장·메모(그리고 켜면 질문과 관련된 본문 쪽)에 근거 번호를 붙여 ${who()}에 보냅니다. 답의 [S3] 같은 번호를 누르면 그 문서 그 쪽이 열립니다.`;
    return !!now;
  };
  const back = () => { if (!about.isConnected) { window.removeEventListener("focus", back); document.removeEventListener("visibilitychange", back); return; } if (!v.busy) sayWho(); };
  // 본문 읽기는 처음에 시간이 걸려 기본으로 끈다(명세 3.3-4: 본문 색인이 있을 때 보탠다)
  const useBody = el("input", { type: "checkbox", checked: !!v.aiBody });
  useBody.addEventListener("change", () => { v.aiBody = useBody.checked; });
  const fresh = el("button.btn.small", { type: "button", text: "새 대화", onclick: () => { v.thread = null; v.sources = []; ctx.render(); } });
  const drawThread = () => {
    thread.replaceChildren(...(v.thread?.shown ?? []).map((m) => m.role === "user"
      ? el("div.pj-user", { text: m.text })
      : el("div.pj-a", {}, answerWithCites(m.text, v.sources), m.who ? el("small.pj-who", { text: m.who }) : null)));
    fresh.hidden = !v.thread;
    useBody.disabled = !!v.thread; // 대화 중에는 자료가 고정된다
  };
  const here = () => ctx.place()?.kind === "project" && ctx.place().id === p.id && v.tab === "ai";
  /** 답을 받지 못한 질문은 대화에서 빼고 칸에 되돌려 놓는다. 그사이 화면을 다시 그렸으면 새 화면에 */
  const unanswered = (q, before, why) => {
    const t = v.thread;
    if (t?.shown.at(-1)?.role === "user") t.shown = t.shown.slice(0, -1);
    if (t && !t.shown.length) { v.thread = before; if (!before) v.sources = []; }
    v.draft = v.draft && v.draft !== q ? `${q}\n${v.draft}` : q; // 기다리며 쓰던 다음 질문이 있으면 그 앞에 둔다
    if (thread.isConnected) { drawThread(); input.value = v.draft; meta.textContent = why; return; }
    if (here()) { v.busy = false; ctx.render(); }
    ctx.toast(why);
  };
  /** 지금 프로젝트. 라이브러리 폴더가 바뀌었거나 지운 프로젝트면 보내지 않게 멈춘다 */
  const latest = async () => {
    if (!await readProjects()) throw new Error("프로젝트의 문서 목록을 다시 읽지 못해 보내지 않았습니다. 잠시 뒤 다시 물으십시오.");
    if (!sameShelf(v)) throw new Error("라이브러리 폴더가 바뀌어 보내지 않았습니다. 지금 라이브러리의 프로젝트에서 다시 물으십시오.");
    const now = projectById(p.id);
    if (!now) throw new Error("지운 프로젝트라 보내지 않았습니다.");
    return now;
  };
  const BUSY = "프로젝트의 문서가 계속 바뀌어 보내지 않았습니다. 잠시 뒤 다시 물으십시오.";
  /** 보낼 문서와 그 표시(목록, 파일 자리·크기·고친 때). 파일을 찾는 사이 목록이 바뀌었으면 바뀐 목록으로 다시 찾는다 */
  const look = async () => {
    let now = await latest();
    for (let n = 0; n < 4; n++) {
      const { found } = await resolveProject(now), was = JSON.stringify(now.docs);
      now = await latest();
      if (JSON.stringify(now.docs) === was) return { now, found, mark: JSON.stringify([now.docs, found.map((f) => [f.path, f.size, f.modified])]) };
    }
    throw new Error(BUSY);
  };
  const send = async () => {
    const q = input.value.trim();
    if (!q || ask.disabled || v.busy) return;
    ask.disabled = true; v.busy = true;
    input.value = ""; v.draft = ""; // 기다리는 동안 쓰는 글은 다음 질문이다. 보내지 못하면 unanswered()가 되돌려 놓는다
    const before = v.thread, told = status.to; // told: 화면에 적어 둔 AI. 이 AI에게만 보낸다
    try {
      if (!await sayWho()) throw new Error("답할 AI를 확인하지 못해 보내지 않았습니다. 잠시 뒤 다시 물으십시오.");
      if (!status.ready) throw new Error("답할 AI가 연결돼 있지 않습니다. AI 설정에서 연결한 뒤 다시 물으십시오.");
      if (status.to !== told) {
        // 골뱅이 뒤는 ChatGPT 계정 표식이다(ai.js answering)
        const same = String(status.to).split("@")[0] === String(told).split("@")[0];
        throw new Error(same ? "ChatGPT 계정이 바뀌어 보내지 않았습니다. 다시 물으면 지금 계정으로 보냅니다." : `답할 AI가 바뀌어 보내지 않았습니다. 다시 물으면 ${who()}에 보냅니다.`);
      }
      // 이 칸을 열어 둔 사이 다른 창이나 기기에서 프로젝트를 지우거나 문서를 뺐을 수 있다. 보내기 직전에 지금 목록으로 다시 고르고(뺀 문서의
      // 메모를 보내지 않게, 아스트라 1.40 3차), 자료를 모으는 동안 달라졌으면 다시 모은다(10·11차)
      let seen = await look();
      if (v.thread) {
        // 대화 중에는 처음 모은 자료를 다시 보낸다. 그 문서를 뺐거나 옮겼으면 새로 모으게 한다
        const paths = new Set(seen.found.map((f) => f.path));
        if ((v.thread.files ?? []).some((x) => !paths.has(x))) throw new Error("프로젝트의 문서가 바뀌어 보내지 않았습니다. ‘새 대화’를 누르면 지금 문서로 묻습니다.");
      } else {
        const pr = progressLine("자료를 모으는 중");
        let docs = null;
        for (let n = 0; ; n++) {
          if (!seen.found.length) throw new Error("프로젝트에 문서가 없습니다. ‘문서’ 칸에서 먼저 더하십시오.");
          if (n > 3) throw new Error(BUSY);
          meta.replaceChildren(pr.node);
          docs = await indexDocs(seen.found, { body: useBody.checked, onProgress: pr.update });
          const next = await look(), same = next.mark === seen.mark;
          seen = next;
          if (same) break;
        }
        const { now, found } = seen;
        const cx = P().aiContext(now, docs, q);
        v.sources = cx.sources;
        v.thread = { kind: "project", id: `pj-${Date.now()}`, title: p.name, context: cx.text, question: q, messages: [], shown: [], chars: cx.chars, cut: cx.cut, files: found.map((f) => f.path) };
      }
      const t = v.thread;
      const first = !t.shown.length;
      // 보내는 대화: 첫 질문은 자료와 함께 첫 메시지가 되고(ai.js projectPrompt), 그 뒤는 주고받은 말
      const th = { kind: "project", to: told, id: t.id, title: t.title, context: t.context, question: t.question, messages: first ? [] : [...t.messages, { role: "user", text: q }] };
      t.shown = [...t.shown, { role: "user", text: q }];
      drawThread();
      const live = el("div.pj-a", {}, el("span.ai-wait", {}, el("span.ai-dots", { "aria-hidden": "true" }, el("i"), el("i"), el("i")), el("span", { text: "생각하는 중…" })));
      thread.append(live);
      meta.textContent = `자료 ${v.sources.length}곳(약 ${t.chars.toLocaleString("ko-KR")}자)을 ${who()}에 보냈습니다.${t.cut ? ` 너무 많아 ${t.cut}곳은 뺐습니다.` : ""}`;
      let text = "";
      const job = startAI(th, (piece) => { text += piece; live.replaceChildren(renderAnswer(text)); });
      const r = await job.done;
      if (!r.ok) { unanswered(q, before, r.code === "cancelled" ? "보내지 않았습니다." : r.error || "답을 받지 못했습니다."); if (r.code === "ai_changed") sayWho(); return; }
      const answer = typeof r.value === "string" ? r.value : r.value?.text ?? text;
      t.messages = first ? [{ role: "assistant", text: answer }] : [...th.messages, { role: "assistant", text: answer }];
      t.shown = [...t.shown, { role: "assistant", text: answer, who: providerLabel(r.value) }];
      if (thread.isConnected) drawThread();
      // 답을 받는 사이 화면을 다시 그렸으면, 아직 이 칸을 보고 있을 때 새 화면에 답을 넣는다
      else if (here()) { v.busy = false; ctx.render(); }
    } catch (err) {
      unanswered(q, before, String(err?.message || err));
    } finally { ask.disabled = false; v.busy = false; }
  };
  ask.addEventListener("click", send);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
  drawThread(); await sayWho();
  body.replaceChildren(
    about,
    thread,
    el("div.pj-askbar", {}, input, ask),
    el("div.pj-chips", {}, el("label.cn-check", {}, useBody, el("span", { text: "본문에서 관련된 쪽도 함께 보내기(처음에는 읽는 데 시간이 걸립니다)" })), fresh),
    meta);
  if (!v.thread && (!document.activeElement || document.activeElement === document.body)) input.focus();
  window.addEventListener("focus", back); document.addEventListener("visibilitychange", back);
}
/** 답을 그린 뒤 [S3] 자리를 그 쪽 열기 단추로 바꾼다 */
function answerWithCites(text, sources) {
  const box = renderAnswer(text);
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (/\[S\d/.test(walker.currentNode.nodeValue)) nodes.push(walker.currentNode);
  for (const n of nodes) {
    const parts = P().splitCites(n.nodeValue, sources.length);
    n.replaceWith(...parts.map((part) => {
      if (part.text != null) return document.createTextNode(part.text);
      const s = sources[part.cite - 1];
      return el("button.pj-cite", { type: "button", title: `${s.title}, ${s.label}쪽 열기`, onclick: async () => {
        const all = await allFiles();
        const f = all.find((x) => x.path === s.key);
        if (f) lib.openAt(f.path, s.page, s.markId); else ctx.toast("그 문서를 찾지 못했습니다.");
      } }, `S${part.cite}`);
    }));
  }
  return box;
}

// ---------- 라이브러리 찾기 칸에서 칠한 문장·메모도 ----------
let markSearchSeq = 0;
/** 지금 분류(하위 포함) 문서의 칠한 문장·메모에서 찾아 list 아래에 붙인다 */
export async function markSearchInto(container, scopePath, q, openSearch) {
  const seq = ++markSearchSeq;
  if (!projectsAvailable || !P().terms(q).length) { container.replaceChildren(); return; }
  const files = (await allFiles()).filter((f) => !scopePath || f.path === scopePath || f.path.startsWith(scopePath.replace(/[\\/]$/, "") + (scopePath.includes("\\") ? "\\" : "/")));
  container.replaceChildren(el("p.cn-note", { text: "칠한 문장·메모에서 찾는 중…" }));
  const docs = await indexDocs(files);
  if (seq !== markSearchSeq || !container.isConnected) return;
  const r = P().search(docs, q, { names: false, marks: true, body: false });
  container.replaceChildren(el("div.pj-doc-h.pj-found-h", {}, el("strong", { text: r.hits ? `칠한 문장·메모에서 찾은 곳 ${r.hits}` : "칠한 문장·메모에는 없습니다" }), el("div.spacer"),
    el("button.btn.small", { type: "button", onclick: openSearch }, "본문까지 찾기…")),
    ...r.groups.map((g) => { const d = docs.find((x) => x.key === g.key); return el("section.pj-group", {}, el("div.pj-doc-h", {}, iconEl("pdf"), el("strong", { text: g.title })), ...g.hits.map((h) => hitLine(d, h))); }));
}

/** 분류의 ‘메모 모아 보기’·‘본문까지 찾기’ 칸 */
const scopeViews = new Map();
export function scopeDetail(place, label) {
  const key = `${place.kind}:${place.path}:${place.mode}`;
  if (!scopeViews.has(key)) scopeViews.set(key, { q: place.q || "", body: place.mode === "search" && !!place.body, colors: new Set(), memoOnly: false });
  const v = scopeViews.get(key);
  if (place.q != null) { v.q = place.q; place.q = null; } // 처음 열 때만. 그 뒤로는 칸에 적은 말을 따른다
  const files = async () => (await allFiles(true)).filter((f) => f.path === place.path || f.path.startsWith(place.path.replace(/[\\/]$/, "") + (place.path.includes("\\") ? "\\" : "/")));
  const body = el("div.pj-body");
  const head = el("div.lib-head", {},
    el("div.t", {}, el("h2", { text: place.mode === "search" ? `‘${label}’에서 찾기` : `‘${label}’ 메모 모아 보기` }), el("div.sub", { text: "하위 분류의 문서까지 함께 봅니다" })),
    el("div.spacer"),
    el("button.btn", { type: "button", onclick: () => ctx.select({ kind: "local", path: place.path }) }, iconEl("back"), "문서 목록으로"));
  if (place.mode === "search") searchPanel(body, files, v); else memoPanel(body, files, v, { title: label });
  return el("section.lib-detail.pj-detail", {}, head, el("div.lib-content.pj-content", {}, body));
}

export { forgetFiles };
