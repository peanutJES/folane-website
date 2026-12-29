// 옵시디언으로 보내기 창(1.26). 노트 글은 lib/obsidian.js가 만들고, 볼트 읽기·쓰기는 main(obsidian.js)이 한다.
import "./lib/citenote.js";
// 열면 바로 미리 보기를 만들어 보여 주고(어떤 노트가 어디에 생기는지), 고른 설정은 이 기기에 남는다.
import { el } from "./lib/util.js";
import { COLORS } from "./lib/colors.js";
import { buildNote, mergeNote, upsertDailyLine, pagesText, safeName, citekey, quoteForClipboard, baseFile, aiThreadBlock, upsertAIThread } from "./lib/obsidian.js";

const api = () => window.yeobaek.obsidian;

/**
 * 이 문서가 지금 옵시디언에 자동으로 남는지(1.28): AI 창 머리의 ‘옵시디언’ 표시와 자동 남기기가 같은 판단을 쓴다.
 * 돌려주는 값: null(볼트 없음) | { vault, auto, memos, ai }
 */
export async function obsidianMode(reader) {
  if (!api()) return null;
  const s = await api().state().catch(() => null);
  const st = s?.settings;
  if (!st?.vault) return null;
  const what = st.memos !== false || st.ai !== false;
  let auto = false;
  if (what && st.autoAll) auto = true;
  else if (what && st.auto) {
    try { auto = !!(await api().linked(reader.obsidianNote?.docId ?? (await docIdOf(reader)))); } catch { auto = false; }
  }
  return { vault: st.vault.split(/[\\/]/).filter(Boolean).pop(), auto, memos: st.memos !== false, ai: st.ai !== false, autoAll: !!st.autoAll };
}

/** 옵시디언 공식 앱 아이콘(obsidian.md/brand의 obsidian-logo-gradient.svg, 고치지 않고 그대로). 상표는 Obsidian의 것 */
export const OBSIDIAN_ICON = "assets/obsidian.svg";
const gem = () => el("img.ob-gem", { src: OBSIDIAN_ICON, alt: "", width: 20, height: 20, draggable: "false" });

/** 문서 지문: 쪽 수 + 앞 두 쪽 글. 표시를 더해 저장해도, 파일을 옮겨도 같다(FNV 두 갈래, 16자리) */
export async function docIdOf(reader) {
  let text = "";
  for (let i = 0; i < Math.min(2, reader.pdf.numPages); i++) { try { text += await reader.readablePageText(i); } catch { /* 건너뜀 */ } }
  const src = `${reader.pdf.numPages}|${text.replace(/\s+/g, "").slice(0, 3000) || reader.doc.name}`;
  let h1 = 0x811c9dc5, h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < src.length; i++) { const c = src.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0; }
  return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
}

/** PDF 정보·앞쪽 글에서 서지 정보를 모은다(못 찾으면 비워 둔다. 지어내지 않는다) */
export async function metaOf(reader) {
  const md = await reader.pdf.getMetadata().catch(() => null);
  const info = md?.info || {};
  const title = String(info.Title || "").trim();
  const authorsRaw = String(info.Author || "").trim();
  const authors = authorsRaw ? authorsRaw.split(/\s*(?:;|&|\band\b|·|,(?=\s*[A-Z가-힣][^,]*\s))\s*/).map((s) => s.trim()).filter(Boolean).slice(0, 12) : [];
  let first = "";
  try { first = (await reader.readablePageText(0)) + "\n" + (reader.pdf.numPages > 1 ? await reader.readablePageText(1) : ""); } catch { /* 없음 */ }
  const doi = (/\b(10\.\d{4,9}\/[^\s"<>,;)]+)/.exec(first)?.[1] || "").replace(/[.]+$/, "") || null;
  const usefulTitle = title && !/^(untitled|microsoft word|제목 없음)/i.test(title) && !/\.(docx?|pdf|hwpx?)$/i.test(title) ? title : "";
  // 파일 이름을 APA 꼴로 저장해 둔 경우(1.38.2): 저자·연도·제목·학술지를 거기서 읽는다
  const fm = globalThis.FolaneCiteNote?.fileNameMeta?.(reader.doc.name) || null;
  // 문서 정보·파일 이름에 제목이 없으면 첫 쪽 맨 위 제목·저자 줄(1.38.7, 사용자 “서지를 못 찾으면 파일 이름이 밑줄째 들어감”)
  let fp = null;
  if (!usefulTitle && !fm?.title) { try { fp = globalThis.FolaneCiteNote?.firstPageMeta?.(await reader.readablePageText(0)) || null; } catch { /* 없음 */ } }
  const tidy = globalThis.FolaneCiteNote?.tidyName?.(reader.doc.name) || reader.doc.name.replace(/\.pdf$/i, "");
  const named = globalThis.FolaneCiteNote?.pickTitle?.(usefulTitle, fm) ?? (usefulTitle || fm?.title);
  return {
    title: named || fp?.title || tidy, titleFrom: named && named === usefulTitle ? "pdf" : fm?.title ? "fileName" : fp?.title ? "firstPage" : "fileName", authors: fm?.authors?.length ? fm.authors : authors.length ? authors : (fp?.authors || []), year: fm?.year || null, doi,
    journal: fm?.journal || null, volume: fm?.volume || null, issue: fm?.issue || null, pages: fm?.pages || null,
    path: reader.doc.path, name: reader.doc.name, pageCount: reader.pdf.numPages, docId: await docIdOf(reader),
  };
}

const noteNameOf = (meta, style) => (style === "citekey" && citekey(meta) ? `@${citekey(meta)}` : safeName(meta.title));

/** 보낸 결과로 하루 일지 줄을 고친다(파일로 못 풀면 옵시디언 URI) */
async function writeDaily(prep, meta, built, reader, noteName, labels) {
  const memos = reader.marks.filter((m) => m.memo && String(m.memo).trim()).length;
  const ai = reader.marks.filter((m) => m.ai?.messages?.length).length;
  const now = new Date();
  const line = { noteName, pages: pagesText([...(reader.visitedPages ?? [])], labels), count: built.count, memos, ai, time: `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` };
  if (prep.daily?.mode === "file") return { rel: prep.daily.rel, text: upsertDailyLine(prep.daily.text, line) };
  if (prep.daily?.mode === "uri") return { uri: upsertDailyLine("", line).trim().split("\n").pop() };
  return null;
}

/** 실제로 보낸다. quiet면 창 없이(저장할 때 자동으로 고치기) */
export async function exportToObsidian(reader, { quiet = false, open = false, settings = null } = {}) {
  const meta = await metaOf(reader);
  const st = settings ?? (await api().state()).settings;
  const noteName = noteNameOf(meta, st.nameStyle);
  const prep = await api().prepare({ docId: meta.docId, name: noteName });
  if (!prep.ok) return { ok: false, needVault: true };
  const labels = await reader.pageLabels().catch(() => []);
  const built = buildNote(meta, reader.marks, { group: st.group, ai: st.ai, memos: st.memos, palette: COLORS, labels, noteName: prep.noteName });
  const text = prep.exists && prep.text != null ? mergeNote(prep.text, built) : built.full;
  const daily = st.daily ? await writeDaily(prep, meta, built, reader, prep.noteName, labels) : null;
  const r = await api().write({ docId: meta.docId, pdfPath: meta.path, rel: prep.rel, text, daily: daily?.rel ? daily : null, dailyLine: daily?.uri ?? null, base: baseFile(), open });
  if (!r.ok) { if (!quiet) reader.toast(r.error || "옵시디언에 쓰지 못했습니다", 6000); return r; }
  reader.obsidianNote = { name: prep.noteName, rel: prep.rel, vault: prep.vaultName, docId: meta.docId };
  reader.aiPanel?.refreshObsidian?.();
  if (!quiet) reader.toast(`${prep.vaultName} 볼트의 ‘${prep.noteName}’에 표시 ${built.count}개를 ${prep.exists ? "고쳐" : "새로"} 넣었습니다${r.value.daily ? " · 오늘 연구 일지에도 남겼습니다" : ""}`, 6000);
  return { ok: true, ...r.value, count: built.count };
}

/** 표시 하나를 옵시디언 인용으로 복사(노트가 있으면 그 블록 링크까지) */
export async function copyMarkForObsidian(reader, id) {
  const m = reader.mark(id);
  if (!m) return;
  const meta = { path: reader.doc.path, docId: reader.obsidianNote?.docId ?? (await docIdOf(reader)) };
  const labels = await reader.pageLabels().catch(() => []);
  const page = m.parts?.[0]?.page ?? m.page ?? 0;
  await navigator.clipboard.writeText(quoteForClipboard(meta, m, { noteName: reader.obsidianNote?.name, label: labels[page] }));
  reader.toast(reader.obsidianNote ? "옵시디언 인용을 복사했습니다 · 노트의 그 표시로 가는 링크도 들어 있습니다" : "옵시디언 인용을 복사했습니다 · 노트에 붙여 넣으면 Folane으로 돌아오는 링크가 살아 있습니다", 4200);
}

/** 저장할 때마다 노트 고치기(한 번 보낸 문서만, 설정에서 끌 수 있다) */
export function watchSaves(reader) {
  let timer = 0;
  reader.afterSave = () => {
    if (!api()) return;
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        // 자동으로 남기기(1.28): ‘모든 문서’를 켰으면 보낸 적 없는 문서도, 아니면 한 번 보낸 문서만
        const mode = await obsidianMode(reader);
        if (!mode?.auto) return;
        await exportToObsidian(reader, { quiet: true });
      } catch { /* 다음 저장에 다시 */ }
    }, 2500);
  };
}

/**
 * 물어보기 칸 대화를 노트의 ‘AI 대화’ 칸에 남긴다(1.28, 사용자 요청 “AI 대화나 메모가 자동으로 옵시디언에”).
 * 이 대화는 PDF에 저장되지 않으므로 답이 올 때마다 바로 쓴다. 노트가 아직 없으면 먼저 만든다
 */
const threadTimers = new Map();
export function logAIThread(reader, thread) {
  if (!api() || !thread?.id) return;
  clearTimeout(threadTimers.get(thread.id));
  threadTimers.set(thread.id, setTimeout(async () => {
    threadTimers.delete(thread.id);
    try {
      const mode = await obsidianMode(reader);
      if (!mode?.auto || !mode.ai) return;
      const st = (await api().state()).settings;
      const meta = await metaOf(reader);
      const name = noteNameOf(meta, st.nameStyle);
      let prep = await api().prepare({ docId: meta.docId, name });
      if (!prep.ok) return;
      if (!prep.exists) {
        const r = await exportToObsidian(reader, { quiet: true, settings: st });
        if (!r.ok) return;
        prep = await api().prepare({ docId: meta.docId, name });
        if (!prep.ok || !prep.exists || prep.text == null) return;
      }
      const labels = await reader.pageLabels().catch(() => []);
      const label = Number.isInteger(thread.page) ? labels[thread.page] ?? String(thread.page + 1) : null;
      const text = upsertAIThread(prep.text, aiThreadBlock(meta, thread, { label }), thread.id);
      await api().write({ docId: meta.docId, pdfPath: meta.path, rel: prep.rel, text });
    } catch { /* 다음 답에 다시 */ }
  }, 1200));
}

/**
 * 미리 보기를 옵시디언에서 보이는 모양으로(1.26.1, 사용자 “처음 쓰는 사람은 이게 뭔지 모를 것”).
 * 속성은 작은 표, # 제목, > [!…] 콜아웃은 색 칸, [글](주소)는 링크 글자만. 원문 보기로 바꿀 수 있다
 */
function renderNote(text) {
  const out = el("div.ob-rendered");
  let body = text;
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (fm) {
    body = text.slice(fm[0].length);
    const rows = [];
    let cur = null;
    for (const line of fm[1].split("\n")) {
      const km = /^([^\s:][^:]*):\s*(.*)$/.exec(line);
      if (km) { cur = { k: km[1], v: km[2] }; rows.push(cur); }
      else if (cur && /^\s+-\s/.test(line)) cur.v = (cur.v ? cur.v + ", " : "") + line.replace(/^\s+-\s*/, "");
    }
    const show = { title: "제목", authors: "저자", year: "연도", doi: "DOI", citekey: "인용키", status: "상태", annotations: "표시 수", tags: "태그", exported: "보낸 때" };
    const clean = (v) => String(v).replace(/"/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):\d{2}$/, "$1 $2");
    out.append(el("div.ob-props", {}, el("div.ob-props-h", { text: "속성" }),
      ...rows.filter((r) => show[r.k] && r.v).map((r) => el("div.ob-prop", {}, el("span", { text: show[r.k] }), el("b", { text: clean(r.v) })))));
  }
  const inline = (t) => {
    const frag = el("span");
    const parts = String(t).replace(/\*\*/g, "").split(/(\[[^\]]+\]\([^)]*\))/);
    for (const p of parts) {
      const m = /^\[([^\]]+)\]\(([^)]*)\)$/.exec(p);
      frag.append(m ? el("a.ob-link", { text: m[1], title: m[2].startsWith("folane:") ? "누르면 Folane의 그 자리로 돌아옵니다" : m[2] }) : document.createTextNode(p));
    }
    return frag;
  };
  let top = null, inner = null;
  for (const raw of body.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (/^%%/.test(line) || /^\^fl-/.test(line) || /^<small>/.test(line)) { top = inner = null; continue; }
    const nested = /^>\s*>/.test(line);
    const call = /^>\s*(?:>\s*)?\[!([\w-]+)(?:\|([\w-]+))?\][-+]?\s*(.*)$/.exec(line);
    if (call) {
      const color = (call[2] || "").replace("folane-", "");
      const card = el(`div.ob-call.t-${call[1]}${color ? `.c-${color}` : ""}${nested ? ".nested" : ""}`, {}, el("div.ob-call-h", {}, inline(call[3])));
      if (nested && top) { top.append(card); inner = card; } else { out.append(card); top = card; inner = null; }
      continue;
    }
    if (/^>/.test(line)) {
      const t = line.replace(/^>\s?(?:>\s?)?/, "");
      const target = nested && inner ? inner : top;
      if (target && t.trim()) target.append(el("p", {}, inline(t)));
      continue;
    }
    top = inner = null;
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    if (h) { out.append(el(`div.ob-h${h[1].length}`, { text: h[2] })); continue; }
    if (line.trim()) out.append(el("p.ob-p", {}, inline(line.replace(/^- /, "• "))));
  }
  return out;
}

/** 처음 쓰는 사람을 위한 안내: 옵시디언이 무엇이고 이 기능이 왜 있는지(1.26.1) */
function introBox(installed, openFirst) {
  const step = (n, title, text) => el("div.ob-step", {}, el("span.ob-step-n", { text: n }), el("b", { text: title }), el("small", { text }));
  const arrow = () => el("span.ob-arrow", { "aria-hidden": "true", text: "→" });
  const box = el("details.ob-intro", { open: openFirst },
    el("summary", {}, el("span", { text: "옵시디언은 처음입니다 · 이 기능은 이렇게 씁니다" })),
    el("div.ob-intro-body", {},
      el("p", { text: "옵시디언(Obsidian)은 내 컴퓨터 폴더에 마크다운 노트를 쌓아 두는 무료 노트 앱입니다. 노트끼리 [[노트 이름]]으로 이어 쓰면 생각이 그물처럼 연결돼서, 논문을 많이 읽는 사람들이 연구 노트장으로 씁니다. 조테로(Zotero) 사용자들은 플러그인으로 ‘논문 하이라이트 → 옵시디언 노트’를 만들어 쓰는데, Folane은 그 일을 단추 하나로 합니다. 옵시디언 유료 동기화(Sync)는 필요 없습니다. 다른 기기에서도 보려면 볼트를 구글 드라이브 같은 동기화 폴더에 두면 됩니다." }),
      // 2026-12-05 사용자 “옵시디언처럼 어려운 것도 GIF로”(scripts/guide-gif/obsidian-send.html)
      el("figure.ob-guide", {}, el("img", { src: "assets/obsidian-send.gif", alt: "PDF를 칠한 뒤 도구의 문헌 노트를 눌러 볼트를 고르고 보내면 옵시디언에 문헌 노트가 생기는 안내 그림" })),
      el("div.ob-steps", {},
        step("1", "Folane에서 읽기", "PDF에 형광펜·밑줄·메모를 남기고 모르는 말은 AI에 묻습니다"),
        arrow(),
        step("2", "옵시디언으로 보내기", "논문 한 편의 표시·메모가 문헌 노트 한 장으로 모입니다. 표시마다 PDF로 돌아오는 링크가 붙습니다"),
        arrow(),
        step("3", "옵시디언에서 생각 잇기", "노트의 ‘내 생각’에 정리하고, 연구 일지·다른 논문 노트와 [[링크]]로 잇습니다")),
      el("p.ob-why", {}, el("b", { text: "왜 필요합니까? " }), "논문을 여러 편 읽으면 표시가 PDF마다 흩어져서, 나중에 ‘그 말 어디서 봤지?’를 찾기 어렵습니다. 노트로 모아 두면 옵시디언에서 한꺼번에 찾고, 글을 쓸 때 인용한 구절을 누르면 원문 PDF의 그 쪽이 바로 열립니다."),
      installed ? null : el("div.ob-get", {},
        el("b", { text: "이 컴퓨터에서 옵시디언을 못 찾았습니다" }),
        el("ol", {}, el("li", { text: "obsidian.md에서 옵시디언을 받아 설치합니다(무료)." }), el("li", { text: "처음 켜면 ‘새 볼트 만들기’로 노트를 쌓을 폴더를 하나 만듭니다(볼트 = 노트 폴더)." }), el("li", { text: "이 창을 다시 열면 그 볼트가 목록에 나옵니다." })),
        el("button.btn", { type: "button", text: "옵시디언 받으러 가기", onclick: () => window.yeobaek.openExternal("https://obsidian.md/download") }))));
  box.addEventListener("toggle", () => { try { localStorage.setItem("folane.obIntroSeen", "1"); } catch { /* 이번만 */ } });
  return box;
}

/** 보내기 창. settingsOnly면 보내기·미리 보기 없이 설정만(1.38.7, 사용자 “설정 열기가 단독으로 있었어야”) */
export async function openObsidianSheet(reader, { settingsOnly = false } = {}) {
  if (!reader.pdf || !api()) return;
  let s = await api().state();
  let busy = false;
  const close = () => { overlay.classList.add("leaving"); setTimeout(() => overlay.remove(), 160); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  const vaultSel = el("select.ob-select", { "aria-label": "볼트" });
  const fillVaults = () => {
    vaultSel.replaceChildren(...s.vaults.map((v) => el("option", { value: v.path, text: `${v.name}${v.open ? " · 지금 열려 있음" : ""}`, selected: v.path === s.settings.vault })),
      el("option", { value: "__choose", text: "다른 폴더 고르기…" }));
    if (!s.settings.vault) vaultSel.value = s.vaults[0]?.path ?? "__choose";
  };
  fillVaults();
  const folder = el("input.ob-input", { type: "text", value: s.settings.folder, spellcheck: false, "aria-label": "문헌 노트 폴더" });
  const seg = (name, value, options) => el("div.ob-seg", { role: "radiogroup", "aria-label": name }, options.map(([v, label]) =>
    el(`button${v === value ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(v === value), "data-v": v, onclick: (e) => {
      for (const b of e.currentTarget.parentNode.children) { const on = b === e.currentTarget; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); }
      save({ [name]: v });
    } }, label)));
  const nameSeg = seg("nameStyle", s.settings.nameStyle, [["title", "문서 제목"], ["citekey", "@인용키"]]);
  const groupSeg = seg("group", s.settings.group, [["page", "쪽별"], ["color", "색별"]]);
  const check = (key, label, sub) => {
    const input = el("input", { type: "checkbox", checked: !!s.settings[key] });
    input.addEventListener("change", () => save({ [key]: input.checked }));
    return el("label.ob-check", {}, input, el("span", {}, el("b", { text: label }), el("small", { text: sub })));
  };
  const preview = el("div.ob-preview", { "aria-label": "노트 미리 보기" });
  let rawMode = false, lastText = "";
  const drawPreview = () => { preview.replaceChildren(rawMode ? el("pre.ob-raw", { text: lastText }) : renderNote(lastText)); };
  const modeSeg = el("div.ob-seg.ob-mode", { role: "radiogroup", "aria-label": "미리 보기" }, [["note", "노트 모양"], ["raw", "마크다운 원문"]].map(([v, label]) =>
    el(`button${v === "note" ? ".on" : ""}`, { type: "button", role: "radio", "aria-checked": String(v === "note"), onclick: (e) => {
      for (const b of e.currentTarget.parentNode.children) { const on = b === e.currentTarget; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); }
      rawMode = v === "raw"; drawPreview();
    } }, label)));
  const where = el("div.ob-where");
  const status = el("p.ob-status", { role: "status" });
  const send = el("button.btn.primary", { type: "button" }, gem(), "옵시디언으로 보내기");
  const sendOpen = el("button.btn", { type: "button", text: "보내고 옵시디언에서 열기" });

  const save = async (values) => {
    s = { ...s, settings: await api().saveSettings(values) };
    refresh();
    reader.aiPanel?.refreshObsidian?.();
  };
  folder.addEventListener("change", () => save({ folder: folder.value.trim().replace(/^\/+|\/+$/g, "") || "Folane/문헌" }));
  vaultSel.addEventListener("change", async () => {
    if (vaultSel.value === "__choose") {
      const r = await api().chooseVault();
      if (r) { s = await api().state(); fillVaults(); refresh(); } else fillVaults();
      return;
    }
    save({ vault: vaultSel.value });
  });

  let seq = 0;
  async function refresh() {
    const my = ++seq;
    const ok = !!s.settings.vault;
    if (settingsOnly) { status.textContent = ok ? "" : (s.installed ? "보낼 볼트를 고르십시오." : "이 컴퓨터에서 옵시디언 볼트를 찾지 못했습니다. ‘다른 폴더 고르기…’로 볼트 폴더를 고르십시오."); return; }
    send.disabled = sendOpen.disabled = !ok || busy;
    overlay.classList.toggle("novault", !ok);
    if (!ok) {
      where.replaceChildren(el("span", { text: s.installed ? "보낼 볼트를 고르십시오." : "이 컴퓨터에서 옵시디언 볼트를 찾지 못했습니다. ‘다른 폴더 고르기…’로 볼트 폴더를 고르십시오." }));
      lastText = ""; preview.replaceChildren();
      return;
    }
    const meta = await metaOf(reader);
    const prep = await api().prepare({ docId: meta.docId, name: noteNameOf(meta, s.settings.nameStyle) });
    if (my !== seq) return;
    if (!prep.ok) { where.textContent = "볼트를 읽지 못했습니다. 다시 고르십시오."; return; }
    const labels = await reader.pageLabels().catch(() => []);
    const built = buildNote(meta, reader.marks, { group: s.settings.group, ai: s.settings.ai, memos: s.settings.memos, palette: COLORS, labels, noteName: prep.noteName });
    where.replaceChildren(
      el("span.ob-path", {}, el("b", { text: prep.vaultName }), ` / ${prep.rel}`),
      el(`span.ob-badge${prep.exists ? ".upd" : ".new"}`, { text: prep.exists ? "이미 있는 노트 · 내가 쓴 글은 그대로 두고 Folane 칸만 고칩니다" : "새 노트" }),
      ...(s.settings.daily ? [el("span.ob-badge", { text: prep.daily?.mode === "file" ? `연구 일지: ${prep.daily.rel}` : "연구 일지: 옵시디언 일간 노트에 붙입니다" })] : []));
    const text = prep.exists && prep.text != null ? mergeNote(prep.text, built) : built.full;
    lastText = text.length > 8000 ? `${text.slice(0, 8000)}\n…` : text;
    drawPreview();
    status.textContent = built.count ? `표시 ${built.count}개 · 메모 ${reader.marks.filter((m) => m.memo?.trim()).length}개를 보냅니다` : "아직 표시가 없어도 문헌 노트를 먼저 만들어 둘 수 있습니다";
  }

  const go = async (open) => {
    busy = true; send.disabled = sendOpen.disabled = true;
    overlay.classList.add("busy");
    status.textContent = "보내는 중…";
    const r = await exportToObsidian(reader, { open, settings: s.settings }).catch((e) => ({ ok: false, error: String(e.message || e) }));
    busy = false;
    overlay.classList.remove("busy");
    if (r.ok) { overlay.classList.add("done"); status.textContent = "보냈습니다"; setTimeout(close, 650); }
    else { status.textContent = r.error || "보내지 못했습니다"; send.disabled = sendOpen.disabled = false; }
  };
  send.addEventListener("click", () => go(false));
  sendOpen.addEventListener("click", () => go(true));

  const overlay = el("div.sig-overlay.ob-overlay", { onclick: (e) => { if (e.target === overlay) close(); } },
    el(`div.sig-dialog.tr-dialog.flyout.ob-dialog${settingsOnly ? ".ob-settings" : ""}`, { role: "dialog", "aria-label": settingsOnly ? "옵시디언 설정" : "옵시디언 문헌 노트" },
      el("div.ob-head", {}, gem(), el("div", {}, el("h3", { text: settingsOnly ? "옵시디언 설정" : "옵시디언 문헌 노트" }),
        el("p.sig-lead", { text: settingsOnly ? "문헌 노트를 남길 볼트·폴더와 남길 것을 정합니다. 모든 문서에 같이 적용됩니다."
          : "이 PDF의 형광펜·메모·AI 설명을 문헌 노트 하나로 모읍니다. 표시마다 Folane의 그 쪽으로 돌아오는 링크가 붙고, 다시 보내도 노트에 직접 쓴 글은 그대로입니다." }))),
      introBox(s.installed && s.vaults.length > 0, !settingsOnly && ((() => { try { return localStorage.getItem("folane.obIntroSeen") !== "1"; } catch { return true; } })() || !s.vaults.length)),
      el("div.ob-body", {},
        el("div.ob-form", {},
          el("label.ob-field", {}, el("span", { text: "볼트" }), vaultSel),
          el("label.ob-field", {}, el("span", { text: "문헌 노트 폴더" }), folder),
          el("div.ob-field", {}, el("span", { text: "노트 이름" }), nameSeg),
          el("div.ob-field", {}, el("span", { text: "표시 묶기" }), groupSeg),
          el("div.ob-sub", { text: "남길 것" }),
          check("memos", "메모·표시 남기기", "형광펜·밑줄·메모를 쪽별(또는 색별)로 모읍니다"),
          check("ai", "AI 대화 남기기", "✦ 설명과 물어보기 칸에서 나눈 대화를 접힌 칸으로 넣습니다"),
          el("div.ob-sub", { text: "자동으로 남기기" }),
          check("autoAll", "모든 문서를 자동으로 남기기", "보낸 적 없는 문서도 Folane에서 저장하거나 AI가 답하면 노트가 생기고 따라 바뀝니다"),
          check("auto", "보낸 문서는 저장할 때마다 고치기", "한 번 보낸 문서는 Folane에서 저장하면 노트도 따라 바뀝니다"),
          check("daily", "오늘 연구 일지에 남기기", "일간 노트의 ‘읽은 문헌’ 아래에 한 줄(같은 날은 한 줄로 고칩니다)"),
          check("base", "서재 표 만들기", "‘Folane 서재.base’에 읽은 문헌을 표로 모읍니다(옵시디언 Bases)")),
        settingsOnly ? null : el("div.ob-side", {}, el("div.ob-side-top", {}, where, modeSeg), preview)),
      status,
      settingsOnly ? el("div.sig-row.end", {}, el("button.btn.primary", { type: "button", text: "완료", onclick: close }))
        : el("div.sig-row.end", {}, el("button.btn", { type: "button", text: "닫기", onclick: close }), sendOpen, send)));
  reader.root.append(overlay);
  refresh();
  (settingsOnly ? vaultSel : send).focus();
}

