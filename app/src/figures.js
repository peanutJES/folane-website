// 그림·표 모아 보기, 본문의 ‘그림 3’ 미리 보기, 목차 없는 PDF의 목차(1.39).
// 찾는 규칙은 lib/study.js(맥과 같음). 문서의 글 조각을 한 번 훑어 두고 사이드바·미리 보기가 같이 쓴다.
import { el, iconEl, sleep } from "./lib/util.js";
import { S } from "./lib/studystore.js";
import { popover } from "./studytimer.js";

const MAX_PAGES = 1500;
const jobs = new WeakMap(); // pdf → { promise, done, total, value, listeners }

async function readPage(pdf, i) {
  const page = await pdf.getPage(i + 1);
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  return { page: i, width: vp.width, height: vp.height, lines: S.linesOf(S.itemsOf(tc.items, vp.transform)) };
}

/** 문서의 그림·표와 제목 { figures, headings }. 한 번만 훑고, 쪽을 고치면(새 PDF) 다시 훑는다 */
export function studyIndex(reader, onProgress) {
  const pdf = reader.pdf;
  if (!pdf) return Promise.resolve({ figures: [], headings: [] });
  let job = jobs.get(pdf);
  if (!job) {
    job = { done: 0, total: Math.min(MAX_PAGES, pdf.numPages), listeners: new Set(), value: null };
    jobs.set(pdf, job);
    job.promise = (async () => {
      const pages = [];
      for (let i = 0; i < job.total; i++) {
        if (reader.pdf !== pdf) throw new Error("문서가 바뀌었습니다");
        pages.push(await readPage(pdf, i));
        job.done = i + 1;
        if (i % 4 === 3) { for (const fn of job.listeners) fn(job.done, job.total); await sleep(0); }
      }
      const figures = S.findFigures(pages);
      job.value = { figures, headings: S.findHeadings(pages, figures) };
      return job.value;
    })();
    job.promise.catch(() => jobs.delete(pdf));
  }
  if (onProgress && !job.value) { job.listeners.add(onProgress); onProgress(job.done, job.total); job.promise.finally(() => job.listeners.delete(onProgress)).catch(() => {}); }
  return job.promise;
}
export const studyIndexNow = (reader) => jobs.get(reader.pdf)?.value ?? null;

/** 쪽의 한 자리만 그린다. css 너비 기준 */
export async function drawRegion(reader, fig, canvas, width) {
  const page = await reader.pdf.getPage(fig.page + 1);
  const [x0, y0, x1, y1] = fig.box;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  let scale = (width / (x1 - x0)) * ratio;
  const max = 8e6 / ((x1 - x0) * (y1 - y0));
  scale = Math.min(scale, Math.sqrt(max));
  canvas.width = Math.max(1, Math.round((x1 - x0) * scale));
  canvas.height = Math.max(1, Math.round((y1 - y0) * scale));
  await page.render({ canvas, viewport: page.getViewport({ scale, offsetX: -x0 * scale, offsetY: -y0 * scale }) }).promise;
}

/** 쪽 위에서 잰 자리로 간다(그 자리가 화면 위쪽에 오게) */
export async function goToSpot(reader, page, y, { flash = null } = {}) {
  const p = await reader.pdf.getPage(page + 1);
  const vp = p.getViewport({ scale: 1 });
  reader.rememberSpot();
  const [, top] = vp.convertToPdfPoint(0, Math.max(0, y - 24));
  reader.viewer.scrollPageIntoView({ pageNumber: page + 1, destArray: [null, { name: "XYZ" }, null, top, null] });
  if (!flash) return;
  const [ax, ay] = vp.convertToPdfPoint(flash[0], flash[1]), [bx, by] = vp.convertToPdfPoint(flash[2], flash[3]);
  spotlight(reader, page, [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]);
}

/** 찾아간 그림·표를 잠깐 테두리로 짚는다 */
function spotlight(reader, page, rect, tries = 0) {
  const div = reader.viewer.getPageView(page)?.div;
  const a = div && reader.pdfToClient(page, rect[0], rect[3]), b = div && reader.pdfToClient(page, rect[2], rect[1]);
  if (!a || !b || !div.clientWidth) { if (tries < 12) setTimeout(() => spotlight(reader, page, rect, tries + 1), 120); return; }
  const box = div.getBoundingClientRect();
  const s = el("div.sy-spot", { style: { left: `${a[0] - box.left}px`, top: `${a[1] - box.top}px`, width: `${b[0] - a[0]}px`, height: `${b[1] - a[1]}px` } });
  div.append(s);
  setTimeout(() => s.remove(), 1700);
}

// ---------- 사이드바: 그림·표 ----------

export function renderFigures(sidebar) {
  const reader = sidebar.reader, box = sidebar.content;
  const wait = el("div.sy-side-wait", {}, el("span", { text: "그림·표를 찾는 중입니다" }), el("div.sy-bar", {}, el("i")));
  box.append(wait);
  const pdf = reader.pdf;
  studyIndex(reader, (n, total) => { wait.querySelector("i").style.width = `${Math.round((n / total) * 100)}%`; }).then(({ figures }) => {
    if (sidebar.mode !== "figures" || reader.pdf !== pdf || !wait.isConnected) return;
    wait.remove();
    if (!figures.length) { box.append(blank(reader, "figures", "그림·표가 없습니다", "‘그림 1’, ‘Table 2’처럼 번호가 붙은 제목을 찾아 모읍니다.")); return; }
    const kinds = { all: figures.length, figure: figures.filter((f) => f.kind === "figure").length, table: figures.filter((f) => f.kind === "table").length };
    let show = "all";
    const list = el("div.sy-figs");
    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { watch.unobserve(e.target); const f = figures[Number(e.target.dataset.i)]; drawRegion(reader, f, e.target.querySelector("canvas"), 250).then(() => e.target.classList.add("ready")).catch(() => {}); }
    }, { root: box, rootMargin: "300px" });
    sidebar.observer = watch;
    const fill = () => {
      list.replaceChildren(...figures.map((f, i) => (show !== "all" && f.kind !== show ? null : figureCell(reader, f, i))).filter(Boolean));
      list.querySelectorAll(".sy-fig").forEach((n) => watch.observe(n));
    };
    if (kinds.figure && kinds.table) {
      const seg = el("div.sy-seg.small", { role: "tablist" }, [["all", "모두"], ["figure", "그림"], ["table", "표"]].map(([k, label]) =>
        el(`button${k === show ? ".on" : ""}`, { type: "button", role: "tab", "aria-selected": String(k === show), onclick: (e) => {
          show = k;
          for (const b of seg.children) { const on = b === e.currentTarget; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); }
          fill();
        } }, label, el("span.n", { text: String(kinds[k]) }))));
      box.append(el("div.sy-side-head", {}, seg));
    }
    fill();
    box.append(list);
  }).catch(() => { if (wait.isConnected) wait.replaceChildren(el("span", { text: "그림·표를 찾지 못했습니다" })); });
}

function figureCell(reader, f, i) {
  const [x0, y0, x1, y1] = f.box;
  return el("button.sy-fig", { type: "button", dataset: { i: String(i) }, title: `${f.label} ${f.title}`.trim(), onclick: () => { goToSpot(reader, f.page, y0, { flash: f.box }); reader.foldDrawer(); } },
    el("span.pic", { style: { aspectRatio: `${Math.round(x1 - x0)} / ${Math.round(Math.min(y1 - y0, (x1 - x0) * 1.1))}` } }, el("canvas")),
    el("span.cap", {}, el("b", { text: f.label }), f.title ? el("span", { text: f.title }) : null),
    el("span.sy-pg", { text: `${f.page + 1}쪽` }));
}

// ---------- 사이드바: 만든 목차 ----------

/** PDF에 목차가 없을 때: 본문에서 찾은 제목으로 */
export function renderMadeOutline(sidebar) {
  const reader = sidebar.reader, box = sidebar.content;
  const wait = el("div.sy-side-wait", {}, el("span", { text: "본문에서 제목을 찾는 중입니다" }), el("div.sy-bar", {}, el("i")));
  box.append(wait);
  const pdf = reader.pdf;
  studyIndex(reader, (n, total) => { wait.querySelector("i").style.width = `${Math.round((n / total) * 100)}%`; }).then(({ headings }) => {
    if (sidebar.mode !== "outline" || reader.pdf !== pdf || !wait.isConnected) return;
    wait.remove();
    if (!headings.length) { box.append(blank(reader, "outline", "목차가 없습니다", "이 PDF에는 목차 정보가 없고, 본문에서도 제목을 찾지 못했습니다.")); return; }
    const rows = headings.map((h) => el(`button.sy-head.l${Math.min(4, h.level)}`, { type: "button", title: h.title, onclick: () => { goToSpot(reader, h.page, h.y); reader.foldDrawer(); } },
      el("span.t", { text: h.title }), el("span.p", { text: String(h.page + 1) })));
    box.append(el("p.sy-side-note", { text: "본문에서 찾은 제목으로 만든 목차입니다." }), el("div.sy-heads", {}, rows));
    sidebar.madeOutline = { headings, rows, at: -2 };
    markHeading(sidebar);
  }).catch(() => { if (wait.isConnected) wait.replaceChildren(el("span", { text: "제목을 찾지 못했습니다" })); });
}

/** 지금 읽는 절을 짚는다(넘길 때마다 부른다) */
export function markHeading(sidebar) {
  const m = sidebar.madeOutline;
  if (!m || sidebar.mode !== "outline" || !m.rows[0]?.isConnected) return;
  const at = hereIn(sidebar.reader);
  const i = at ? S.headingAt(m.headings, at.page, at.y, at.height) : -1;
  if (i === m.at) return;
  m.rows[m.at]?.classList.remove("on");
  m.rows[m.at]?.removeAttribute("aria-current");
  m.at = i;
  m.rows[i]?.classList.add("on");
  m.rows[i]?.setAttribute("aria-current", "location");
  m.rows[i]?.scrollIntoView({ block: "nearest" });
}

/** 화면 위에서 조금 내려온 자리가 어느 쪽 어디인지 */
function hereIn(reader) {
  const box = reader.container.getBoundingClientRect(), y = box.top + Math.min(90, box.height * 0.2);
  for (const i of [...(reader.visiblePages?.() ?? [])].sort((a, b) => a - b)) {
    const pv = reader.viewer.getPageView(i), r = pv?.div?.getBoundingClientRect();
    if (r && r.bottom > y) return { page: i, y: Math.max(0, (y - r.top) / (pv.viewport.scale || 1)), height: r.height / (pv.viewport.scale || 1) };
  }
  return null;
}

/** 빈 화면. 스캔 문서면 글자 인식을 권한다 */
function blank(reader, iconName, title, text) {
  const scan = ["needed", "needed-quiet", "dismissed"].includes(reader.ocrState);
  return el("div.empty", {}, iconEl(iconName), el("h3", { text: title }), el("p", { text: scan ? "이 PDF에는 글자 정보가 없습니다. 글자를 인식하면 찾아 보입니다." : text }),
    scan ? el("button.btn.primary", { type: "button", text: "글자 인식하기", onclick: () => reader.askOCR() }) : null);
}

// ---------- 본문의 ‘그림 3’ 누르기 ----------

/** 누른 자리에 ‘그림 3’·‘Table 2’가 있으면 그 언급과 화면 자리 */
export function figureMentionAt(x, y, hide = null) {
  // 터치 기기의 입력 층(hide)이 위를 덮고 있으면 잠깐 비킨다
  const kept = hide?.style.pointerEvents;
  if (hide) hide.style.pointerEvents = "none";
  const r = document.caretRangeFromPoint?.(x, y), node = r?.startContainer;
  if (hide) hide.style.pointerEvents = kept;
  const layer = node?.nodeType === 3 ? node.parentElement?.closest(".textLayer") : null;
  if (!layer) return null;
  const own = node.parentElement.getBoundingClientRect(), mid = (own.top + own.bottom) / 2;
  if (x < own.left - 2 || x > own.right + 2 || y < own.top - 3 || y > own.bottom + 3) return null;
  // 같은 줄의 조각을 이어 붙인다(‘그림’과 ‘3’이 나뉜 PDF)
  const parts = [];
  let text = "", at = -1, right = null;
  const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const b = n.parentElement.getBoundingClientRect();
    if (!b.height || Math.abs((b.top + b.bottom) / 2 - mid) > own.height * 0.45) continue;
    if (right !== null && b.left - right > own.height * 1.6) text += "  \u0001 ";
    else if (text && right !== null && b.left - right > 1 && !/\s$/.test(text)) text += " ";
    if (n === node) at = text.length + r.startOffset;
    parts.push({ n, start: text.length });
    text += n.data;
    right = b.right;
  }
  const ref = at < 0 ? null : S.figureRefAt(text, at);
  if (!ref) return null;
  const range = document.createRange();
  const spot = (k, end) => { const p = [...parts].reverse().find((q) => (end ? q.start < k : q.start <= k)); return p && [p.n, Math.max(0, Math.min(p.n.length, k - p.start))]; };
  const a = spot(ref.start, false), b = spot(ref.start + ref.text.length, true);
  if (!a || !b) return null;
  range.setStart(...a); range.setEnd(...b);
  return { ref, range, page: Number(layer.closest(".page")?.dataset.pageNumber ?? 1) - 1 };
}

/** 그 자리에서 그림·표를 보여 준다. 제목 줄 자체를 누른 것이면 아무 일도 하지 않는다 */
export async function previewFigure(reader, hit) {
  const rect = hit.range.getBoundingClientRect();
  const anchor = { isConnected: true, getBoundingClientRect: () => rect, contains: () => false, focus() {} };
  const canvas = el("canvas"), title = el("div.sy-fp-t"), body = el("div.sy-fp-body", {}, canvas);
  const go = el("button.btn", { type: "button", text: "그 자리로 가기" });
  const node = el("div.sy-fp", {}, title, body, el("div.sy-fp-foot", {}, go));
  let pop = null;
  const known = studyIndexNow(reader);
  const show = async (figures) => {
    const f = S.findFigure(figures, hit.ref);
    if (!f) { if (!known) { pop?.close(); reader.toast(`‘${hit.ref.text}’을(를) 이 문서에서 찾지 못했습니다`); } return false; }
    if (f.page === hit.page && onCaption(reader, f, rect)) { pop?.close(); return false; }
    title.replaceChildren(el("b", { text: f.label }), el("span", { text: f.title }), el("span.sy-pg", { text: `${f.page + 1}쪽` }));
    const ratio = (f.box[3] - f.box[1]) / (f.box[2] - f.box[0]);
    // 한눈에 들어오면 통째로, 긴 표처럼 줄이면 글을 못 읽을 때는 읽을 만한 너비로 두고 안에서 넘겨 본다
    const room = Math.min(640, innerWidth - 24), tall = innerHeight * 0.56, natural = (f.box[2] - f.box[0]) * 1.1;
    const whole = Math.min(room, tall / ratio, natural * 1.25), width = Math.max(260, whole >= natural * 0.8 ? whole : Math.min(room, natural));
    body.style.width = `${Math.round(width)}px`;
    body.style.height = `${Math.round(Math.min(width * ratio, tall))}px`;
    go.onclick = () => { pop?.close(); goToSpot(reader, f.page, f.box[1], { flash: f.box }); };
    pop ??= popover(anchor, node, { cls: "sy-fig-pop" });
    pop?.setAttribute("aria-label", `${f.label} ${f.title}`.trim());
    pop?.place();
    await drawRegion(reader, f, canvas, width).catch(() => {});
    pop?.classList.add("ready");
    return true;
  };
  if (known) return show(known.figures);
  title.textContent = `‘${hit.ref.text}’을(를) 찾는 중입니다`;
  body.style.width = "280px"; body.style.height = "8px";
  go.hidden = true;
  pop = popover(anchor, node, { cls: "sy-fig-pop" });
  try { const v = await studyIndex(reader); if (!pop || pop.closed) return false; go.hidden = false; return await show(v.figures); } catch { pop?.close(); return false; }
}

/** 누른 언급이 그 그림의 제목 줄인지 */
function onCaption(reader, f, rect) {
  const pv = reader.viewer.getPageView(f.page), r = pv?.div?.getBoundingClientRect();
  if (!r) return false;
  const k = pv.viewport.scale, y = (rect.top + rect.bottom) / 2 - r.top, x = rect.left - r.left;
  return y > f.box[1] * k - 2 && y < f.box[3] * k + 2 && x > f.box[0] * k - 4 && x < f.box[2] * k + 4;
}
