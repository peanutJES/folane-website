// 왼쪽 사이드바: 쪽 썸네일 · 목차 · 표시 목록 · 찾기 결과
import { el, iconEl, viewportRect } from "./lib/util.js";
import { css, strongColor } from "./lib/colors.js";
import { PAGED } from "./lib/util.js";
import { attachThumb } from "./pageops.js";
import { markHeading, renderFigures, renderMadeOutline } from "./figures.js";

const MODES = [
  { key: "thumbs", title: "쪽", icon: "grid" },
  { key: "outline", title: "목차", icon: "outline" },
  { key: "figures", title: "그림·표", icon: "figures" },
  { key: "marks", title: "표시", icon: "marks" },
  { key: "search", title: "찾기", icon: "search" },
];

export class Sidebar {
  constructor(reader, root) {
    this.reader = reader;
    this.root = root;
    this.mode = "thumbs";
    this.tabs = el("div.segmented", {}, MODES.map((m) => {
      const b = el("button", { type: "button", title: m.title, "aria-label": m.title, onclick: () => this.setMode(m.key) }, iconEl(m.icon));
      b.dataset.mode = m.key;
      return b;
    }));
    this.content = el("div.side-content");
    // 맨 아래 ‘내 라이브러리’ 단추: 누르면 라이브러리 창, 아래 줄에 연결한 폴더(예: 구글 드라이브 · 수업 자료)
    this.libCaption = el("div.t2", { text: "" });
    this.libButton = el("button.side-library", { type: "button", title: "내 라이브러리 열기 (Ctrl+Shift+L)", onclick: () => window.yeobaek.openLibrary() },
      iconEl("library"), el("div.t", {}, el("div.t1", { text: "내 라이브러리" }), this.libCaption));
    this.root.append(this.tabs, this.content, this.libButton);
    this.refreshLibrary();
    window.yeobaek.on("library:changed", () => this.refreshLibrary());
    this.thumbCells = [];
    this.outline = null;
    // 만든 목차에서 지금 읽는 절을 따라간다(1.39)
    let soon = 0;
    reader.container.addEventListener("scroll", () => { if (this.mode === "outline" && this.madeOutline && !soon) soon = setTimeout(() => { soon = 0; markHeading(this); }, 180); }, { passive: true });
  }

  /** 사이드바를 펴고 그 칸을 보인다 */
  open(mode) {
    this.reader.setSidebar(true);
    this.setMode(mode);
  }

  async refreshLibrary() {
    const p = await window.yeobaek.library.docPlace();
    this.libCaption.textContent = p.root ? `${p.syncLabel ?? "이 컴퓨터"} · ${p.root.split(/[\\/]/).pop()}` : "폴더를 연결하십시오";
  }

  setMode(mode) {
    this.mode = mode;
    this.render();
  }

  async documentChanged() {
    this.outline = await this.reader.pdf.getOutline().catch(() => null);
    this.thumbCells = [];
    this.render();
  }

  marksChanged() {
    if (this.mode === "marks") this.render();
    this.thumbCells.forEach((cell) => { cell.stale = true; });
    this.refreshVisibleThumbs();
  }

  currentChanged() {
    if (this.mode !== "thumbs") return;
    const current = this.reader.viewer.currentPageNumber - 1;
    this.thumbCells.forEach((cell, i) => cell.node.classList.toggle("on", i === current));
    this.thumbCells[current]?.node.scrollIntoView({ block: "nearest" });
  }

  render() {
    for (const b of this.tabs.children) b.classList.toggle("on", b.dataset.mode === this.mode);
    this.content.replaceChildren();
    this.madeOutline = null;
    this.observer?.disconnect();
    if (!this.reader.pdf) return;
    if (this.mode === "thumbs") this.renderThumbs();
    else if (this.mode === "outline") this.renderOutline();
    else if (this.mode === "figures") renderFigures(this);
    else if (this.mode === "marks") this.renderMarks();
    else this.renderSearch();
  }

  renderThumbs() {
    const reader = this.reader;
    const wrap = el("div.thumbs");
    const current = reader.viewer.currentPageNumber - 1;
    this.thumbCells = [];
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) this.drawThumb(Number(entry.target.dataset.index));
    }, { root: this.content, rootMargin: "300px" });
    for (let i = 0; i < reader.pdf.numPages; i++) {
      const canvas = el("canvas", { width: "130", height: "180" });
      const count = reader.marksOnPage(i).length;
      const node = el(`div.thumb${i === current ? ".on" : ""}`, { onclick: () => { if (!this.justDragged) reader.goToPage(i); } },
        el("div.frame", {}, canvas),
        el("div.label", { text: count ? `${i + 1} · 표시 ${count}` : `${i + 1}` }));
      node.dataset.index = String(i);
      // 1.38.8: 오른쪽 클릭·길게 누르기 메뉴(삭제·이동), 끌어 놓아 순서 바꾸기
      attachThumb(this, node, i);
      this.thumbCells.push({ node, canvas, drawn: false, stale: false });
      wrap.append(node);
      this.observer.observe(node);
    }
    this.content.append(wrap);
  }

  /** 옮기거나 더한 페이지를 잠깐 빛내 어디로 갔는지 보이게 한다(1.38.8) */
  flash(index) {
    if (this.mode !== "thumbs") return;
    const node = this.thumbCells[index]?.node;
    if (!node) return;
    node.scrollIntoView({ block: "nearest", behavior: "smooth" });
    node.classList.remove("flash");
    void node.offsetWidth;
    node.classList.add("flash");
    setTimeout(() => node.classList.remove("flash"), 900);
  }

  refreshVisibleThumbs() {
    if (this.mode !== "thumbs") return;
    const box = this.content.getBoundingClientRect();
    this.thumbCells.forEach((cell, i) => {
      const r = cell.node.getBoundingClientRect();
      if (r.bottom > box.top - 100 && r.top < box.bottom + 100) this.drawThumb(i);
      const count = this.reader.marksOnPage(i).length;
      cell.node.querySelector(".label").textContent = count ? `${i + 1} · 표시 ${count}` : `${i + 1}`;
    });
  }

  async drawThumb(index) {
    const cell = this.thumbCells[index];
    if (!cell || (cell.drawn && !cell.stale) || cell.busy) return;
    cell.busy = true;
    try {
      const page = await this.reader.pdf.getPage(index + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = 260 / base.width;
      const vp = page.getViewport({ scale });
      const canvas = cell.canvas;
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      await page.render({ canvas, viewport: vp }).promise;
      // 표시도 작게 겹쳐 그린다
      const ctx = canvas.getContext("2d");
      for (const m of this.reader.marksOnPage(index)) {
        ctx.fillStyle = css(m.color, m.kind === "highlight" ? 0.55 : 1);
        ctx.strokeStyle = css(m.color);
        for (const part of (m.parts || []).filter((p) => p.page === index)) {
          for (const r of part.rects) {
            const [x1, y1, x2, y2] = viewportRect(vp, r);
            const x = Math.min(x1, x2), y = Math.min(y1, y2), w = Math.abs(x2 - x1), h = Math.abs(y2 - y1);
            if (m.kind === "highlight") ctx.fillRect(x, y, w, h); else ctx.fillRect(x, m.kind === "underline" ? y + h - 1 : y + h / 2, w, 1);
          }
        }
        for (const pts of m.paths || []) {
          ctx.beginPath();
          pts.forEach((p, i) => { const [x, y] = vp.convertToViewportPoint(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
          ctx.lineWidth = Math.max(1, (m.width || 2) * scale);
          ctx.stroke();
        }
        if (m.kind === "note" && m.point) {
          const [x, y] = vp.convertToViewportPoint(m.point[0], m.point[1]);
          ctx.fillRect(x - 3, y - 3, 6, 6);
        }
      }
      cell.drawn = true;
      cell.stale = false;
    } catch { /* 문서가 바뀌는 중 */ }
    cell.busy = false;
  }

  renderOutline() {
    const items = this.outline || [];
    // PDF에 목차가 없으면 본문에서 제목을 찾아 만든다(1.39)
    if (!items.length) { renderMadeOutline(this); return; }
    const build = (nodes) => el("div", {}, nodes.map((n) => el("div", {},
      el("div.row", { onclick: () => { if (n.dest) { this.reader.linkService.goToDestination(n.dest); this.reader.foldDrawer(); } } }, el("div.clip", { text: n.title })),
      n.items?.length ? el("div.outline-children", {}, build(n.items)) : null)));
    this.content.append(el("div.list", {}, build(items)));
  }

  renderMarks() {
    const reader = this.reader;
    if (!reader.marks.length) {
      this.content.append(empty("highlight", "아직 표시가 없습니다", "글을 드래그해 하이라이트하거나 밑줄을 그어 보십시오."));
      return;
    }
    const pageOf = (m) => (PAGED.has(m.kind) ? m.page : m.parts[0]?.page) ?? 0;
    const sorted = [...reader.marks].sort((a, b) => pageOf(a) - pageOf(b));
    const list = el("div.list");
    let lastPage = -1;
    for (const m of sorted) {
      const page = pageOf(m);
      if (page !== lastPage) { list.append(el("div.section", { text: `${page + 1}쪽` })); lastPage = page; }
      const ic = el("span.icon", { html: reader.icon(reader.kindIcon(m.kind)) });
      ic.style.color = css(strongColor(m));
      list.append(el("div.row", { onclick: () => reader.revealMark(m.id), oncontextmenu: (e) => { e.preventDefault(); reader.selectMark(m.id); } },
        ic,
        el("div", { style: { minWidth: "0" } },
          el("div.clip", { text: m.text || (m.kind === "textbox" ? m.content : "") || reader.kindLabel(m.kind) }),
          m.memo ? el("div.sub.clip", { text: m.memo }) : null,
          m.lookup?.summary?.title ? el("div.sub", { text: `📖 ${m.lookup.summary.title}` }) : null)));
    }
    this.content.append(list);
  }

  renderSearch() {
    const reader = this.reader;
    const res = reader.searchResults;
    if (!res || !res.results.length) {
      if (reader.ocrState === "needed" || reader.ocrState === "needed-quiet" || reader.ocrState === "dismissed") {
        const box = empty("scan", "스캔 PDF라 찾을 수 없습니다", "이 PDF에는 글자 정보가 없습니다. 글자를 인식하면 찾기·밑줄·위키 찾아보기를 쓸 수 있습니다.");
        box.append(el("button.btn.primary", { type: "button", text: "글자 인식하기", onclick: () => reader.askOCR() }));
        this.content.append(box);
      } else if (reader.ocrState === "running") {
        const p = reader.ocrProgress ?? { done: 0, total: 0 };
        this.content.append(empty("scan", `글자 인식 중 ${p.done}/${p.total}쪽`, "인식이 끝나면 다시 찾습니다."));
      } else if (res) {
        this.content.append(empty("search", "찾은 곳이 없습니다", `‘${res.query}’이(가) 이 문서에 없습니다.`));
      } else {
        this.content.append(empty("search", "문서에서 찾기", "오른쪽 위 찾기 칸에 낱말을 넣고 Enter를 누르십시오."));
      }
      return;
    }
    const list = el("div.list", {}, el("div.section", { text: `${res.results.length}곳` }));
    for (const hit of res.results) {
      list.append(el("div.row", { onclick: () => reader.goToPage(hit.page) },
        el("div", {}, el("div.sub", { text: `${hit.page + 1}쪽`, style: { fontWeight: "600" } }), el("div.clip", { text: hit.snippet }))));
    }
    this.content.append(list);
  }
}

function empty(iconName, title, text) {
  return el("div.empty", {}, iconEl(iconName), el("h3", { text: title }), el("p", { text }));
}
