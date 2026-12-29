// 파일 없이 연 창: 열기 버튼, 최근 PDF, 끌어다 놓기, 사용 방법
import { season, winterOn, setWinter } from "./winter.js";
import { S, data, spanText, today } from "./lib/studystore.js";
import { studyHidden, onTabsChange } from "./lib/ribbontabs.js";
import { openReview } from "./cards.js";
import { openStudyWindow } from "./studylog.js";
import { el, iconEl } from "./lib/util.js";
import { brandIcon, brandIcons } from "./lib/ai.js";
import { speechChoice, voiceLabel } from "./lib/freevoice.js";

/** 시작 화면에 보일 읽기 목소리 { engine: "device" | "free", voice } */
async function voiceChoice() {
  const r = await window.yeobaek.ai?.speechSettings?.().catch(() => null);
  if (!r?.ok) return null;
  return speechChoice(r.value).catch(() => null);
}

export class Welcome {
  constructor(root, info = null) {
    this.root = root;
    this.info = info;
  }

  /**
   * 새 노트(2026-11-03, 사용자 요청 “굿노트처럼 새 노트를 만들어 필기”): 종이·방향·쪽 수를 골라 빈 노트 PDF를 만들고 연다.
   * 노트는 내 라이브러리의 ‘노트’ 분류에 저장되고, 필기·표시·메모·AI는 PDF와 똑같이 쓴다. 쪽은 노트 끝의 ‘쪽 더하기’로 늘린다.
   */
  /**
   * 라이브러리부터(2026-11-03 사용자 요청 “라이브러리 지정부터 하게, 새 노트를 폴더별로 굿노트처럼 관리”).
   * 라이브러리 폴더가 없으면 먼저 고르게 하고, 고르면 true
   */
  async ensureLibrary() {
    if (this.lib?.root || !window.yeobaek.library?.setRoot) return true;
    const r = await window.yeobaek.library.setRoot(false).catch(() => null);
    if (r?.ok && r.value?.root) { this.lib = r.value; return true; }
    return false;
  }

  /** 라이브러리 분류(폴더)를 “수업 / 경영학원론”처럼 펼친 목록 */
  folderList() {
    const out = [];
    const walk = (node, trail) => {
      for (const c of node.children ?? []) {
        const label = [...trail, c.name];
        out.push({ path: c.path, label: label.join(" / ") });
        walk(c, label);
      }
    };
    if (this.lib?.tree) walk(this.lib.tree, []);
    return out;
  }

  async newNote() {
    if (!(await this.ensureLibrary())) return;
    // 노트 스타일은 종이 그림으로 고른다(2026-11-03 사용자 요청 “노트 스타일을 고를 수 있게”). windows/notepaper.js PAPERS와 같은 이름
    const papers = [["lined", "줄 노트"], ["lined-narrow", "좁은 줄"], ["lined-wide", "넓은 줄"], ["cornell", "코넬 노트"], ["grid", "모눈"], ["dots", "점 종이"], ["blank", "빈 종이"]];
    let paper = "lined", color = "white";
    const swatches = el("div.np-papers", { role: "radiogroup", "aria-label": "노트 스타일" }, papers.map(([v, l]) =>
      el(`button.np-paper${v === paper ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(v === paper), "data-v": v, onclick: (e) => {
        paper = v;
        for (const b of swatches.children) { const on = b.dataset.v === v; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); }
      } }, el(`span.np-sheet.np-${v}`), el("span.np-name", { text: l }))));
    const colorRow = el("div.tr-row.sp-scopes", {}, [["white", "흰 종이"], ["cream", "미색 종이"]].map(([v, l], i) =>
      el("label.tr-radio", {}, el("input", { type: "radio", name: "np-color", value: v, checked: i === 0, onchange: () => { color = v; swatches.classList.toggle("cream", v === "cream"); } }), l)));
    const radio = (name, value, label, checked) => el("label.tr-radio", {}, el("input", { type: "radio", name, value, checked }), label);
    const title = el("input.note-title", { type: "text", placeholder: "노트 이름(비워 두면 오늘 날짜)", maxlength: "80" });
    const pages = el("input.tr-num", { type: "number", min: "1", max: "200", value: "5", "aria-label": "처음 쪽 수" });
    // 저장할 폴더: 라이브러리 분류 가운데 고르거나 새로 만든다. 처음엔 ‘노트’
    const folders = this.folderList();
    const NEW = "\u0000new";
    const folderSel = el("select.np-folder", { "aria-label": "저장할 폴더" },
      folders.some((f) => f.label === "노트") ? null : el("option", { value: "", text: "노트" }),
      folders.map((f) => el("option", { value: f.path, text: f.label, selected: f.label === "노트" })),
      this.lib?.root && window.yeobaek.library?.mkdir ? el("option", { value: NEW, text: "새 폴더 만들기…" }) : null);
    const newFolder = el("input.note-title", { type: "text", placeholder: "새 폴더 이름", maxlength: "60", hidden: true });
    folderSel.addEventListener("change", () => { newFolder.hidden = folderSel.value !== NEW; if (!newFolder.hidden) newFolder.focus(); });
    const folderRow = this.lib?.root ? el("label.tr-radio.np-folder-row", {}, "저장할 폴더 ", folderSel) : null;
    const note = el("p.sig-lead", { text: "고른 폴더에 저장됩니다. 펜·하이라이트·메모·지우개를 PDF처럼 쓰고, 쪽은 노트 끝에서 더합니다. 지우개는 종이의 줄을 지우지 않습니다." });
    const close = () => overlay.remove();
    const go = async () => {
      btn.disabled = true;
      note.textContent = "노트를 만드는 중…";
      let folder = folderSel.value;
      if (folder === NEW) {
        const name = newFolder.value.trim();
        if (!name) { note.textContent = "새 폴더 이름을 적으십시오"; btn.disabled = false; newFolder.focus(); return; }
        const m = await window.yeobaek.library.mkdir(this.lib.root, name).catch((e) => ({ ok: false, error: String(e.message || e) }));
        if (!m?.ok) { note.textContent = m?.error || "폴더를 만들지 못했습니다"; btn.disabled = false; return; }
        folder = m.value;
      }
      const r = await window.yeobaek.createNote({
        folder,
        title: title.value.trim(),
        paper,
        color,
        orient: overlay.querySelector("input[name=np-orient]:checked")?.value ?? "portrait",
        pages: Math.max(1, Math.min(200, Number(pages.value) || 5)),
      }).catch((e) => ({ ok: false, error: String(e.message || e) }));
      if (r?.ok) close();
      else { note.textContent = r?.error || "노트를 만들지 못했습니다"; btn.disabled = false; }
    };
    const btn = el("button.btn.primary", { type: "button", text: "만들기", onclick: go });
    const overlay = el("div.sig-overlay", { onclick: (e) => { if (e.target === overlay && !btn.disabled) close(); } },
      el("div.sig-dialog.tr-dialog.flyout", { role: "dialog", "aria-label": "새 노트" },
        el("h3", { text: "새 노트" }),
        note,
        title,
        folderRow,
        newFolder,
        swatches,
        colorRow,
        el("div.tr-row.sp-scopes", {}, radio("np-orient", "portrait", "세로", true), radio("np-orient", "landscape", "가로", false),
          el("label.tr-radio", {}, "처음 ", pages, " 쪽")),
        el("div.sig-row.end", {}, el("button.btn", { type: "button", text: "취소", onclick: close }), btn)));
    (document.getElementById("app") ?? document.body).append(overlay);
    // 휴대폰·태블릿은 이름 칸에 바로 들어가면 자판이 올라와 창 아래가 가려졌다(2026-11-03 사용자 신고 “모바일에서 겹쳐 보임”)
    if (!matchMedia("(pointer: coarse)").matches) title.focus();
  }

  async render() {
    const drive = window.yeobaek.library?.drive;
    const [recents, lib, recentOn, driveState, start] = await Promise.all([
      window.yeobaek.recent(), window.yeobaek.library?.state?.().catch(() => null),
      window.yeobaek.recentEnabled?.().catch(() => true) ?? true, drive?.state?.().catch(() => null),
      window.yeobaek.start?.get?.().catch(() => null) ?? null,
    ]);
    this.start = start;
    this.lib = lib?.ok ? lib.value : null;
    document.body.classList.add("welcome-on");
    // 라이브러리가 아직 없으면 먼저 고르게 한다(2026-11-03 사용자 요청 “라이브러리 지정부터”)
    const libCard = lib?.ok && !this.lib.root ? el("section.welcome-lib", { "aria-label": "내 기기의 라이브러리 정하기" },
      el("h2", { text: "내 기기의 라이브러리 폴더를 정하십시오" }),
      el("p", { text: "이 기기에서 새 노트와 PDF를 폴더별로 모아 두는 곳입니다." }),
      el("div.wl-row", {},
        el("button.btn.primary", { type: "button", text: "폴더 고르기", onclick: async () => { if (await this.ensureLibrary()) this.render(); } }),
        this.info?.platform && this.info.platform !== "android" && this.info.platform !== "ios" ? el("button.btn", { type: "button", text: "문서 폴더에 만들기", onclick: async () => {
          const r = await window.yeobaek.library.setRoot(true).catch(() => null);
          if (r?.ok && r.value?.root) this.render();
        } }) : null)) : null;
    // 켤 때 보는 화면 고르기(1.36.5, 사용자 “라이브러리가 먼저 열리든 지금처럼 열리든 처음에 고르게”): 한 번만 묻는다
    const pick = async (mode) => {
      this.start = await window.yeobaek.start.set({ mode, open: mode === "library" });
      this.render();
    };
    const startCard = start && !start.asked ? el("section.welcome-start", { "aria-label": "켤 때 보는 화면 고르기" },
      el("h2", { text: "Folane을 켜면 무엇부터 보시겠습니까?" }),
      el("div.ws-choices", {},
        el("button.ws-choice", { type: "button", onclick: () => pick("library") }, iconEl("library"),
          el("b", { text: "내 라이브러리" }), el("span", { text: "분류와 문서가 바로 보입니다" })),
        el("button.ws-choice", { type: "button", onclick: () => pick("welcome") }, iconEl("open"),
          el("b", { text: "시작 화면" }), el("span", { text: "지금처럼 열기 단추가 보입니다" }))),
      el("p", { text: "고른 뒤에도 이 화면 아래 ‘첫 화면’에서 바꿀 수 있습니다." })) : null;
    const toolbar = el("header.toolbar", {}, el("div.spacer"));
    const page = el("div.welcome", {},
      el("span.appicon-wrap", {}, el("img.appicon", { src: "assets/icon.png", alt: "" })),
      el("h1", { text: "Folane" }),
      el("p.lead", { html: "밑줄을 긋고, 모르는 말은 바로 찾아보고,<br>생각은 옆 메모 칸에 펼쳐 두십시오." }),
      el("button.btn.primary", { type: "button", style: { height: "38px", fontSize: "14px", padding: "0 18px" }, onclick: () => window.yeobaek.openDialog() },
        iconEl("open"), "PDF·한글 열기"),
      // 휴대폰(1.26.10, 사용자 “모바일도 구글 드라이브·원드라이브”): 파일 창에서 드라이브 앱의 PDF를 고르면 그 자리에 바로 저장된다
      document.documentElement.classList.contains("platform-android")
        ? el("p.open-cloud-hint", { text: "구글 드라이브·OneDrive 앱의 PDF·한글 문서도 고를 수 있습니다. PDF는 표시하면 그 파일에 바로 저장됩니다." }) : null,
      el("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", justifyContent: "center" } },
        window.yeobaek.createNote ? el("button.btn", { type: "button", style: { height: "34px" }, onclick: () => this.newNote() }, iconEl("pen"), "새 노트") : null,
        el("button.btn", { type: "button", style: { height: "34px" }, onclick: () => window.yeobaek.openLibrary() }, iconEl("library"), "내 기기의 라이브러리"),
        driveState?.available && drive?.open ? el("button.btn", { type: "button", style: { height: "34px" }, onclick: () => drive.open() },
          el("img.drive-brand", { src: "assets/google-drive.png", alt: "" }), "Google Drive 연결") : null),
      el("div", { style: { display: "flex", gap: "16px" } },
        el("button.link-btn", { type: "button", style: { fontSize: "13px" }, onclick: () => window.yeobaek.openTour() }, "Folane 둘러보기"),
        el("button.link-btn", { type: "button", style: { fontSize: "13px" }, onclick: () => window.yeobaek.openHelp() }, "사용 방법 보기")),
      startCard,
      libCard,
      recents.length ? el("div.recents", {},
        el("div.recents-head", {},
          el("h2", { text: "최근에 연 PDF·노트" }),
          // 기록 지우기(2026-11-03, 사용자 요청 “최근에 연 PDF 기록 지우기도 가능하게”). 파일은 그대로 두고 목록에서만 뺀다
          window.yeobaek.clearRecent ? el("button.link-btn.recents-clear", { type: "button", onclick: async () => {
            if (!window.confirm("최근에 연 PDF 목록을 모두 지우겠습니까? 파일은 지우지 않습니다.")) return;
            await window.yeobaek.clearRecent();
            this.render();
          } }, "모두 지우기") : null),
        el("div.recent-list", {}, recents.slice(0, 3).map((r) => el("div.recent-wrap", {},
          el("button.recent", { type: "button", title: r.path, onclick: () => window.yeobaek.openPath(r.path) },
            iconEl("pdf"), el("div.n", { text: r.name }), el("div.d", { text: r.dir })),
          window.yeobaek.forgetRecent ? el("button.recent-x", { type: "button", title: "목록에서 지우기(파일은 그대로)", "aria-label": `${r.name} 목록에서 지우기`,
            onclick: async () => { await window.yeobaek.forgetRecent(r.path); this.render(); } }, iconEl("close")) : null)))) : null,
      // 최근 문서 기록 켜고 끄기(1.26.7, 사용자 “기록 안 남기고 싶은 사람도 있을 거”): 끄면 목록을 비우고 더 남기지 않는다
      window.yeobaek.recentEnabled ? el("div.recent-toggle", {},
        el("label.switch-row", {},
          el("span", { text: "최근에 연 문서 보이기" }),
          el("input", { type: "checkbox", role: "switch", checked: recentOn !== false, onchange: async (e) => { await window.yeobaek.recentEnabled(e.target.checked); this.render(); } })),
        recentOn === false ? el("p", { text: "꺼 두면 연 문서를 기록하지 않습니다" }) : null) : null);
    page.addEventListener("dragover", (e) => { e.preventDefault(); page.classList.add("drop"); });
    page.addEventListener("dragleave", () => page.classList.remove("drop"));
    page.addEventListener("drop", (e) => {
      e.preventDefault();
      page.classList.remove("drop");
      for (const file of e.dataTransfer.files) {
        const path = window.yeobaek.pathForFile(file);
        if (path && /\.(pdf|ai|psd|psb|hwpx?)$/i.test(path)) window.yeobaek.openPath(path);
      }
    });
    this.status = el("section.welcome-status", { "aria-label": "Folane 상태" });
    page.append(this.status);
    this.root.replaceChildren(toolbar, page);
    this.renderStatus({ status: "checking" });
    // 판·AI 상태(1.16, 사용자 요청 “시작 화면에서 업데이트 확인·지금 판·AI 연결이 보여야”)
    const [up, ai, sp] = await Promise.all([
      window.yeobaek.update?.check?.().catch((e) => ({ status: "error", error: String(e) })) ?? null,
      window.yeobaek.ai?.status?.().catch(() => null),
      voiceChoice(),
    ]);
    this.renderStatus(up ?? { status: "idle" }, ai, sp);
    // AI 설정 창에서 바꾸거나, 다른 문서에서 ‘공부’ 분류를 감추거나 보이면 다시 그린다
    const again = async () => {
      const [a, v] = await Promise.all([window.yeobaek.ai?.status?.().catch(() => null) ?? null, voiceChoice()]);
      this.renderStatus(up ?? { status: "idle" }, a, v);
    };
    window.yeobaek.on?.("ai:changed", again);
    onTabsChange(again);
  }

  /** 오늘 공부(1.39): 기록이나 카드가 있을 때만 */
  studyRow(row) {
    const d = data(), now = S.dayStats(d, today()), due = S.dueCards(d, today()).length;
    if (studyHidden()) return []; // 툴바에서 ‘공부’를 감췄으면 여기서도 감춘다(1.40)
    if (!Object.keys(d.days).length && !S.liveCards(d).length) return [];
    return [row("오늘 공부", el("span", { text: `읽은 시간 ${spanText(now.readSec)}${due ? ` · 복습할 카드 ${due}장` : ""}` }),
      el("button.btn.small", { type: "button", text: due ? "복습 시작" : "공부 기록", onclick: () => {
        const toast = () => {};
        if (due) openReview({ toast }); else openStudyWindow({ toast });
      } }))];
  }

  renderStatus(up, ai = null, sp = null) {
    const info = this.info;
    const current = up.current ?? info?.version ?? "";
    const upText = {
      checking: "새 버전이 있는지 보는 중…",
      latest: "최신 버전입니다",
      available: `새 버전 ${up.version}이 있습니다`,
      downloading: `새 버전 ${up.version}을 받는 중입니다`,
      ready: `새 버전 ${up.version}을 받았습니다 · 앱을 다시 켜면 바뀝니다`,
      error: "업데이트를 확인하지 못했습니다 · 인터넷 연결을 확인하십시오",
      idle: "업데이트는 앱이 켜진 뒤 저절로 확인합니다",
    }[up.status] ?? "";
    const row = (label, ...value) => el("div.ws-row", {}, el("span.ws-label", { text: label }), el("div.ws-value", {}, ...value));
    const merged = ai?.team?.merge && ai.team.members.length > 1;
    const aiValue = ai?.ready
      ? [merged ? brandIcons(ai.team.members) : brandIcon(ai.provider), el("span", { text: merged ? `${ai.team.members.map((id) => ai.providers[id].short).join("·")} 함께` : ai.label })]
      : [el("span.ws-warn", { text: "AI가 아직 연결되지 않았습니다" })];
    const voice = sp ? (sp.engine === "free" ? `무료 AI 목소리 · ${voiceLabel(sp.voice)}` : "기기 목소리(무료)") : null;
    this.status.replaceChildren(
      row("지금 버전", el("span", { text: `Folane ${current}` })),
      row("업데이트", el(`span.ws-up.${up.status}`, { text: upText }),
        el("button.btn.small", { type: "button", text: "업데이트 확인", onclick: () => window.yeobaek.update?.checkNow?.() })),
      row("지금 쓰는 AI", ...aiValue, el("button.btn.small", { type: "button", text: "AI 설정 열기", onclick: () => window.yeobaek.ai.openSettings() })),
      voice ? row("읽기 목소리", el("span", { text: voice })) : null,
      ...this.studyRow(row),
      season() ? row("겨울 테마", el("div.seg.ws-seg", { role: "group", "aria-label": "겨울 테마" },
        ...[[true, "눈 내리기"], [false, "이번 겨울은 끄기"]].map(([on, label]) => el(`button.seg-btn${winterOn("library") === on ? ".on" : ""}`, {
          type: "button", "aria-pressed": String(winterOn("library") === on), text: label,
          onclick: () => { setWinter("library", on); setWinter("reader", on); this.renderStatus(up, ai, sp); },
        })))) : null,
      this.start ? row("첫 화면", el("div.seg.ws-seg", { role: "group", "aria-label": "켤 때 처음 보는 화면" },
        ...[["welcome", "시작 화면"], ["library", "내 라이브러리"]].map(([mode, label]) => el(`button.seg-btn${this.start.mode === mode ? ".on" : ""}`, {
          type: "button", "aria-pressed": String(this.start.mode === mode), text: label,
          // 위의 고르기 카드도 함께 사라지게 화면 전체를 다시 그린다(Codex 검토)
          onclick: async () => { this.start = await window.yeobaek.start.set({ mode }); this.render(); },
        })))) : null);
  }
}
