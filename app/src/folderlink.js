// 문서 창 툴바의 구름 단추: 라이브러리 폴더 연결(맥판 FolderLinkViews와 같은 동작).
// 1.7부터 Folane은 구글·마이크로소프트 계정에 직접 연결하지 않는다. 구글 드라이브·OneDrive 앱의 폴더를 라이브러리로
// 연결하면 그 앱이 다른 기기와 맞춰 준다. 이 단추로 폴더를 연결하고, 지금 문서를 분류에 넣는다.
import { el, iconEl } from "./lib/util.js";

/** 경로의 마지막 폴더 이름(‘Folane 라이브러리’, 1.8에서 쓰던 사람은 ‘여백 라이브러리’) */
const baseName = (p) => (p ? String(p).split(/[\\/]/).pop() : "Folane 라이브러리");

export class FolderLinkButton {
  constructor(reader) {
    this.reader = reader;
    this.place = null;
    this.panel = null;
    this.chosen = null;
    this.button = el("button.icon-btn.cloud-btn", { type: "button", onclick: () => (this.panel ? this.close() : this.open()) });
    this.render();
    this.refresh();
    window.yeobaek.on("ui:folderlink", () => this.open());
    window.yeobaek.on("library:changed", () => this.refresh());
    if (reader.doc.notice) setTimeout(() => reader.toast(reader.doc.notice, 6000), 800);
  }

  async refresh() {
    this.place = await window.yeobaek.library.docPlace();
    this.render();
    if (this.panel) this.fill();
  }

  render() {
    const p = this.place;
    const inside = p?.category != null;
    this.button.replaceChildren(iconEl(inside ? "cloudCheck" : "cloud"));
    this.button.classList.toggle("on", inside);
    const where = p?.syncLabel ?? "이 컴퓨터";
    const title = !p?.root ? "라이브러리 폴더 연결 (구글 드라이브·OneDrive 앱 폴더도 됩니다)"
      : inside ? `${where} · ${p.root.split(/[\\/]/).pop()} › ${p.category || "맨 위"}${p.syncLabel ? ` · ${where} 앱이 동기화합니다` : ""}`
        : `이 문서를 라이브러리(${where} · ${p.root.split(/[\\/]/).pop()})에 넣기`;
    this.button.title = title;
    this.button.setAttribute("aria-label", title);
  }

  close() {
    this.panel?.remove();
    this.panel = null;
    document.removeEventListener("mousedown", this.outside, true);
  }

  async open() {
    this.close();
    this.panel = el("div.cloud-pop.flyout", { role: "dialog", "aria-label": "라이브러리 폴더" });
    document.body.append(this.panel);
    // 1.38.3: 분류 탭 툴바에는 이 단추가 없다(더 보기 메뉴로 연다) → 더 보기 단추 밑에 띄운다
    const anchor = this.button.isConnected ? this.button : this.reader.moreButton?.isConnected ? this.reader.moreButton : null;
    const r = anchor ? anchor.getBoundingClientRect() : { bottom: 64, right: window.innerWidth - 16 };
    this.panel.style.top = `${r.bottom + 6}px`;
    this.panel.style.right = `${Math.max(8, window.innerWidth - r.right - 4)}px`;
    this.outside = (ev) => { if (this.panel && !this.panel.contains(ev.target) && !this.button.contains(ev.target)) this.close(); };
    document.addEventListener("mousedown", this.outside, true);
    this.place = await window.yeobaek.library.docPlace();
    this.render();
    this.fill();
  }

  head() {
    const p = this.place;
    const sub = p?.root ? `${p.syncLabel ?? "이 컴퓨터"} · ${p.root.split(/[\\/]/).pop()}` : "아직 연결한 폴더가 없습니다";
    return el("div.cp-head", {}, iconEl(p?.category != null ? "cloudCheck" : "cloud"),
      el("div", {}, el("div.t1", { text: "라이브러리 폴더" }), el("div.t2", { text: sub })));
  }

  async connect(dir, useDefault = false) {
    const r = dir ? await window.yeobaek.library.connect(dir) : await window.yeobaek.library.setRoot(useDefault);
    if (!r.ok) { this.reader.toast(r.error); return; }
    await this.refresh();
  }

  fill() {
    const pn = this.panel;
    if (!pn) return;
    const p = this.place;
    if (!p?.root) {
      pn.replaceChildren(this.head(),
        el("p.cp-state", { text: "폴더를 연결하면 문서를 분류별로 모아 둘 수 있습니다. 구글 드라이브·OneDrive 앱의 폴더를 연결하면 그 앱이 다른 기기와 맞춰 줍니다." }),
        el("div.cp-cats", {},
          ...p.syncFolders.map((f) => el("button.cp-cat", { type: "button", onclick: () => this.connect(f.library) }, iconEl("cloud"), el("span.nm", { text: `${f.name}에 연결 (‘${baseName(f.library)}’ 폴더)` }))),
          el("button.cp-cat", { type: "button", onclick: () => this.connect(null, true) }, iconEl("folder"), el("span.nm", { text: `문서 › ${baseName(p.defaultRoot)}` })),
          el("button.cp-cat", { type: "button", onclick: () => this.connect(null, false) }, iconEl("folderAdd"), el("span.nm", { text: "다른 폴더 고르기…" }))));
      return;
    }
    const foot = el("div.cp-actions", {},
      el("button.btn.small", { type: "button", onclick: (e) => this.folderMenu(e) }, "폴더 바꾸기"),
      el("button.btn.small", { type: "button", onclick: () => { this.close(); window.yeobaek.openLibrary(); } }, "라이브러리 열기"));
    if (p.category != null) {
      pn.replaceChildren(this.head(),
        el("p.cp-state", { text: `이 문서는 ‘${p.category || "맨 위"}’ 분류에 있습니다.` + (p.syncLabel ? ` 저장할 때마다 ${p.syncLabel} 앱이 다른 기기와 맞춰 줍니다.` : " 이 컴퓨터에만 있습니다.") }),
        foot);
      return;
    }
    // 지금 문서를 분류에 넣기
    const flat = [];
    const walk = (n, d) => { flat.push({ path: n.path, name: d ? n.name : "맨 위", depth: d }); n.children.forEach((c) => walk(c, d + 1)); };
    if (p.tree) walk(p.tree, 0);
    if (!flat.some((c) => c.path === this.chosen)) this.chosen = flat[0]?.path ?? null;
    const list = el("div.cp-cats");
    const draw = () => list.replaceChildren(...flat.map((c) => el(`button.cp-cat${c.path === this.chosen ? ".on" : ""}`, {
      type: "button", style: { paddingLeft: `${8 + Math.max(0, c.depth - 1) * 14}px` }, onclick: () => { this.chosen = c.path; draw(); },
    }, iconEl(c.depth ? "folder" : (p.syncLabel ? "cloud" : "desktop")), el("span.nm", { text: c.name }))));
    draw();
    const input = el("input.cp-new", { type: "text", placeholder: "새 분류 이름 (예: 수업 자료)", maxlength: "80", "aria-label": "새 분류 이름" });
    const add = el("button.btn.small", {
      type: "button",
      onclick: async () => {
        const name = input.value.trim();
        if (!name) { input.focus(); return; }
        const r = await window.yeobaek.library.mkdir(this.chosen ?? p.root, name);
        if (!r.ok) { this.reader.toast(r.error); return; }
        this.chosen = r.value;
        await this.refresh();
      },
    }, iconEl("folderAdd"), "추가");
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") add.click(); });
    const go = el("button.btn.small.primary", {
      type: "button",
      disabled: !p.file,
      onclick: async () => {
        go.disabled = true;
        go.textContent = "넣는 중…";
        // 고친 것을 먼저 저장해야 사본에 들어간다
        await this.reader.saveNow();
        const r = await window.yeobaek.library.putDoc(this.chosen);
        if (!r.ok) {
          go.disabled = false;
          go.textContent = "이 분류에 넣기";
          this.reader.toast(r.error, 5200);
          return;
        }
        this.close();
        this.reader.toast("사본을 라이브러리에 넣고 열었습니다");
      },
    }, "이 분류에 넣기");
    pn.replaceChildren(this.head(),
      el("p.cp-state", { text: "이 문서를 라이브러리 분류에 넣겠습니까? 사본을 넣고 그 사본을 엽니다(원본은 그대로)." }),
      list, el("div.cp-add", {}, input, add), el("div.cp-actions", {}, go), foot);
  }

  folderMenu(e) {
    const p = this.place;
    const items = [
      ...p.syncFolders.map((f) => ({ label: `${f.name} › ${baseName(f.library)}`, run: () => this.connect(f.library) })),
      { label: `문서 › ${baseName(p.defaultRoot)}`, run: () => this.connect(null, true) },
      { label: "다른 폴더 고르기…", run: () => this.connect(null, false) },
      ...(p.root ? [{ label: "탐색기에서 보기", run: () => window.yeobaek.library.reveal(p.root) }] : []),
    ];
    import("./rail.js").then(({ popMenu }) => popMenu(e, items));
  }
}
