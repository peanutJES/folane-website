// 옵시디언 문헌 노트(1.26, 2026-11-14 사용자 요청 “옵시디언과 조테로 연결 기능… 연구 일지·논문 연결”).
// 조테로 연동 플러그인(Zotero Integration·ZotLit)이 하는 일을 Folane 표시에 맞췄다:
//  · PDF 하나 = 문헌 노트 하나. 속성(frontmatter)은 평평하게(옵시디언 속성 창은 중첩을 못 보여 준다)
//  · 표시는 쪽별(또는 색별) 콜아웃, 끝에 블록 ID(^fl-…)를 달아 다른 노트에서 [[노트#^fl-…]]로 인용
//  · 표시마다 folane://open 링크로 그 쪽·그 표시로 돌아온다(마크다운 링크 [..](..) 꼴이어야 편집 화면에서도 눌린다)
//  · 다시 보내도 Folane이 쓰는 칸은 %% folane:begin %% … %% folane:end %% 사이뿐, 나머지와 사용자가 더한 속성은 그대로
// 순수 함수만 둔다(파일 쓰기는 main 쪽 obsidian.js). node 시험(test/obsidian-cases.mjs)에서도 그대로 불러 쓴다.

export const BEGIN = "%% folane:begin %%";
export const END = "%% folane:end %%";
/** Folane이 다시 보낼 때마다 새로 쓰는 속성. 나머지(제목·저자·상태·태그…)는 처음 한 번만 넣고 사용자가 고친 값을 지킨다 */
/** 물어보기 칸 AI 대화 칸(1.28): 문헌 노트 끝에 대화마다 하나씩 덧붙이고, 같은 대화는 그 자리를 고친다 */
export const AI_BEGIN = "%% folane:ai:begin %%";
export const AI_END = "%% folane:ai:end %%";
export const MANAGED_KEYS = ["folane-id", "pdf", "pdf-path", "pages", "annotations", "exported"];

const COLOR = {
  yellow: { name: "노랑", callout: "warning" },
  green: { name: "초록", callout: "success" },
  blue: { name: "파랑", callout: "info" },
  pink: { name: "분홍", callout: "danger" },
  purple: { name: "보라", callout: "example" },
  graphite: { name: "흑연", callout: "quote" },
};
const KIND = { highlight: "형광펜", underline: "밑줄", strikeout: "취소선", squiggly: "물결 밑줄", note: "메모", ink: "펜 글씨", textbox: "글상자", passage: "구절" };
const SKIP = new Set(["image", "signature"]);

/** [r,g,b](0~1) → 가장 가까운 Folane 색 이름 */
export function colorKeyOf(rgb, palette) {
  if (!Array.isArray(rgb)) return "yellow";
  let best = "yellow", d = Infinity;
  for (const c of palette) {
    for (const v of [c.base, c.ink, highlightOf(c)].filter(Boolean)) {
      const e = (v[0] - rgb[0]) ** 2 + (v[1] - rgb[1]) ** 2 + (v[2] - rgb[2]) ** 2;
      if (e < d) { d = e; best = c.key; }
    }
  }
  return best;
}
function highlightOf(c) { const s = c.strength ?? 0.42; return c.base.map((v) => 1 - s * (1 - v)); }

/** 파일 이름에 못 쓰는 글자와 옵시디언 링크를 깨는 글자(# ^ [ ] |)를 뺀다 */
export function safeName(s) {
  return String(s || "").replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|#^[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "제목 없는 문서";
}

/** 인용키: 첫 저자 성 + 연도 + 제목 첫 낱말(Better BibTeX 기본 꼴과 비슷하게). 한글은 그대로 둔다 */
export function citekey({ authors = [], year = "", title = "" } = {}) {
  const first = String(authors[0] || "").trim();
  let family = first.includes(",") ? first.split(",")[0] : first.split(/\s+/).at(-1) || "";
  if (/[가-힣]/.test(first)) family = first.replace(/\s+/g, "").slice(0, first.replace(/\s+/g, "").length > 3 ? 2 : 1); // 한국 이름은 성(앞 1~2자)
  const stop = new Set(["a", "an", "the", "on", "of", "in", "for", "and", "to", "with"]);
  const word = String(title).split(/[^\p{L}\p{N}]+/u).find((w) => w && !stop.has(w.toLowerCase())) || "";
  if (!family) return null; // 저자를 모르면 인용키를 지어내지 않는다
  const key = `${family}${year ?? ""}${word}`.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return key || null;
}

/** folane://open 링크(쪽은 0부터, 표시 id는 있으면) */
export function backLink({ path, docId }, page, markId) {
  const q = new URLSearchParams();
  if (path) q.set("path", path);
  if (docId) q.set("doc", docId);
  if (page != null) q.set("page", String(page + 1));
  if (markId) q.set("mark", markId);
  return `folane://open?${q.toString().replace(/\+/g, "%20")}`;
}

export function blockId(markId) {
  return `fl-${String(markId).replace(/[^A-Za-z0-9]/g, "").slice(0, 12).toLowerCase()}`;
}

const yamlStr = (s) => JSON.stringify(String(s ?? ""));
const quote = (text) => String(text ?? "").replace(/\r/g, "").split("\n").map((l) => (l ? `> ${l}` : ">")).join("\n");
const pageOf = (m) => (m.kind === "note" || m.kind === "ink" || m.kind === "textbox" || m.parts?.length === 0 ? m.page : m.parts?.[0]?.page ?? m.page) ?? 0;
const topOf = (m) => {
  const r = m.parts?.[0]?.rects?.[0] ?? m.rect ?? (m.point ? [m.point[0], m.point[1], m.point[0], m.point[1]] : null);
  return r ? -Math.max(r[1], r[3]) : 0;
};

/** 노트에 담을 표시만 고른다(그림·서명은 빼고, 글도 메모도 AI도 없는 펜 낙서는 뺀다) */
export function exportable(marks) {
  return (marks || []).filter((m) => {
    if (SKIP.has(m.kind)) return false;
    const has = (m.text && String(m.text).trim()) || (m.memo && String(m.memo).trim()) || m.ai?.messages?.length;
    return !!has;
  });
}

/**
 * 문헌 노트 전체(새로 만들 때)와 Folane 칸만(다시 보낼 때)을 만든다.
 * meta: { title, authors[], year, doi, journal, path, docId, name, pageCount }
 * opts: { group: "page"|"color", ai: true, palette, labels[], now: Date, noteName }
 */
export function buildNote(meta, marks, opts = {}) {
  const palette = opts.palette || [];
  const labels = opts.labels || [];
  const label = (i) => labels[i] ?? String(i + 1);
  // 남길 것 고르기(1.28): memos가 꺼지면 AI 설명이 붙은 표시만, ai까지 꺼지면 아무것도
  const memosOn = opts.memos !== false, aiOn = opts.ai !== false;
  const list = exportable(marks).filter((m) => memosOn || (aiOn && m.ai?.messages?.length))
    .map((m) => ({ m, page: pageOf(m), color: colorKeyOf(m.color, palette) }))
    .sort((a, b) => a.page - b.page || topOf(a.m) - topOf(b.m));
  const now = opts.now || new Date();
  const lines = [];
  const pageWord = (i) => (label(i) === String(i + 1) ? `${label(i)}쪽` : `${label(i)}쪽 (PDF ${i + 1}쪽)`);
  const block = ({ m, page, color }) => {
    const c = COLOR[color] || COLOR.yellow;
    const kind = KIND[m.kind] || "표시";
    const head = m.kind === "note" ? `${pageWord(page)} · 메모` : `${pageWord(page)} · ${c.name} ${kind}`;
    const out = [`> [!${m.kind === "note" ? "note" : c.callout}|folane-${color}] ${head}`];
    if (m.text && String(m.text).trim()) out.push(quote(String(m.text).trim()));
    if (memosOn && m.memo && String(m.memo).trim()) {
      if (out.length > 1) out.push(">");
      out.push(quote(`**메모** ${String(m.memo).trim()}`));
    }
    if (aiOn && m.ai?.messages?.length) {
      const when = m.ai.at ? String(m.ai.at).slice(0, 10) : "";
      const who = [m.ai.model || m.ai.provider, when].filter(Boolean).join(" · ");
      out.push(">", `> > [!abstract]- AI 설명${who ? ` · ${who}` : ""}`);
      for (const x of m.ai.messages) {
        const t = String(x.text || "").trim();
        if (!t) continue;
        out.push(quote(quote(`${x.role === "user" ? "**물음**" : "**답**"} ${t}`)));
        out.push("> >");
      }
      if (out.at(-1) === "> >") out.pop();
    }
    out.push(">", `> [↗ Folane에서 보기](${backLink(meta, page, m.id)})`);
    return `${out.join("\n")}\n\n^${blockId(m.id)}`;
  };

  lines.push(BEGIN, "", memosOn ? `## 표시와 메모` : `## AI 설명`, "");
  if (!list.length) lines.push("_아직 표시가 없습니다. Folane에서 형광펜·메모를 남기고 다시 보내면 여기에 모입니다._", "");
  if (opts.group === "color") {
    for (const key of Object.keys(COLOR)) {
      const g = list.filter((x) => x.color === key);
      if (!g.length) continue;
      lines.push(`### ${COLOR[key].name}`, "");
      for (const x of g) lines.push(block(x), "");
    }
  } else {
    let last = -1;
    for (const x of list) {
      if (x.page !== last) { lines.push(`### ${pageWord(x.page)}`, ""); last = x.page; }
      lines.push(block(x), "");
    }
  }
  lines.push(`<small>Folane이 ${fmtStamp(now).replace("T", " ").slice(0, 16)}에 고친 칸입니다. 이 칸 밖에 쓴 글은 다시 보내도 그대로 남습니다.</small>`, "", END);
  const managed = lines.join("\n");

  const fm = {
    "folane-id": meta.docId || "",
    title: meta.title || meta.name || "",
    authors: meta.authors?.length ? meta.authors : null,
    year: meta.year ? Number(meta.year) || meta.year : null,
    doi: meta.doi || null,
    journal: meta.journal || null,
    citekey: citekey(meta),
    pdf: `[Folane에서 열기](${backLink(meta, null, null)})`,
    "pdf-path": meta.path || "",
    pages: meta.pageCount || null,
    annotations: list.length,
    status: "읽는 중",
    tags: ["folane", "문헌"],
    aliases: meta.title && meta.title !== opts.noteName ? [meta.title] : null,
    added: fmtDate(now),
    exported: fmtStamp(now),
  };
  const frontmatter = serializeFrontmatter(fm);
  const title = meta.title || meta.name || "";
  const byline = [meta.authors?.join(", "), meta.year, meta.journal].filter(Boolean).join(" · ");
  const head = [`# ${title}`, "", byline ? `${byline}${meta.doi ? ` · [DOI](https://doi.org/${meta.doi})` : ""}` : null,
    `[Folane에서 열기](${backLink(meta, null, null)})`, "", "## 내 생각", "", "- ", ""].filter((x) => x !== null).join("\n");
  return { full: `${frontmatter}\n${head}\n${managed}\n`, managed, frontmatter: fm, count: list.length };
}

export function fmtDate(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fmtStamp(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${fmtDate(d)}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** 평평한 YAML: 글은 큰따옴표(JSON 꼴은 YAML에서도 맞다), 숫자는 그대로, 목록은 ‘- ’ 줄 */
export function serializeFrontmatter(fm) {
  const out = ["---"];
  for (const [k, v] of Object.entries(fm)) {
    if (v == null || v === "") continue;
    out.push(...keyLines(k, v));
  }
  out.push("---");
  return out.join("\n");
}
function keyLines(k, v) {
  if (Array.isArray(v)) return [`${k}:`, ...v.map((x) => `  - ${yamlStr(x)}`)];
  if (typeof v === "number") return [`${k}: ${v}`];
  // 날짜·날짜와 시간은 따옴표 없이(옵시디언이 날짜 속성으로 알아본다)
  if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(String(v))) return [`${k}: ${v}`];
  return [`${k}: ${yamlStr(v)}`];
}

/** 속성 머리를 키 단위 덩어리로 나눈다(키 줄 + 들여쓴·‘- ’ 줄). 모르는 꼴은 그대로 들고 다닌다 */
export function splitFrontmatter(text) {
  const src = String(text).replace(/^﻿/, "");
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return { blocks: null, body: src };
  const blocks = [];
  for (const line of m[1].split(/\r?\n/)) {
    const km = /^([^\s:#][^:]*?):(?:\s|$)/.exec(line);
    if (km && !/^\s/.test(line)) blocks.push({ key: km[1].trim(), lines: [line] });
    else if (blocks.length) blocks.at(-1).lines.push(line);
    else blocks.push({ key: null, lines: [line] });
  }
  return { blocks, body: src.slice(m[0].length) };
}

/** 사용자 노트에 서명된 문자열 값 하나 읽기(folane-id 찾기 등) */
export function frontmatterValue(text, key) {
  const { blocks } = splitFrontmatter(text);
  const b = blocks?.find((x) => x.key === key);
  if (!b) return null;
  const v = b.lines[0].slice(b.lines[0].indexOf(":") + 1).trim();
  try { return v.startsWith('"') ? JSON.parse(v) : v.replace(/^'(.*)'$/, "$1"); } catch { return v; }
}

/**
 * 이미 있는 노트에 새 결과를 합친다.
 *  · 속성: Folane이 맡은 키(MANAGED_KEYS)만 새 값으로, 없던 키는 더하고, 사용자가 고치거나 더한 키는 그대로
 *  · 본문: BEGIN~END 사이만 바꾼다. 표지가 없으면(사용자가 지웠으면) 끝에 새로 붙인다
 */
/**
 * 물어보기 칸 대화 하나(1.28). thread: { id, question, messages[{role,text}], scope, provider, model, at, page }
 * 처음 물음(question) 뒤에 messages가 차례로 온다. 기본으로 접힌 콜아웃이라 노트가 길어지지 않는다
 */
export function aiThreadBlock(meta, thread, { label, now } = {}) {
  const when = fmtStamp(thread.at ? new Date(thread.at) : now || new Date()).replace("T", " ").slice(0, 16);
  const who = thread.model || thread.provider || "";
  const turns = [{ role: "user", text: thread.question }, ...(thread.messages || [])].filter((x) => x && String(x.text || "").trim());
  const first = String(turns[0]?.text || "AI 대화").replace(/\s+/g, " ").trim();
  const title = first.length > 48 ? `${first.slice(0, 48)}…` : first;
  const out = [`%% fl-ai:${thread.id} %%`, `> [!question]- ${title}`, `> <small>${[when, thread.scope, who].filter(Boolean).join(" · ")}</small>`];
  for (const x of turns) out.push(">", quote(`${x.role === "user" ? "**물음**" : "**답**"} ${String(x.text).trim()}`));
  const page = Number.isInteger(thread.page) ? thread.page : null;
  out.push(">", `> [↗ Folane에서 보기${page != null && label ? ` (${label}쪽)` : ""}](${backLink(meta, page, null)})`, `%% /fl-ai %%`);
  return out.join("\n");
}

/** 노트 글에 대화 칸을 넣거나(처음) 같은 대화 자리를 고친다. 칸 밖의 글은 건드리지 않는다 */
export function upsertAIThread(text, block, id) {
  const start = `%% fl-ai:${id} %%`, stop = "%% /fl-ai %%";
  const i = text.indexOf(AI_BEGIN), j = i >= 0 ? text.indexOf(AI_END, i + AI_BEGIN.length) : -1;
  if (i < 0 || j < 0) return `${text.replace(/\s*$/, "")}\n\n## AI 대화\n\n${AI_BEGIN}\n\n${block}\n\n${AI_END}\n`;
  let inner = text.slice(i + AI_BEGIN.length, j);
  const a = inner.indexOf(start), b = a >= 0 ? inner.indexOf(stop, a) : -1;
  if (a >= 0 && b > a) inner = inner.slice(0, a) + block + inner.slice(b + stop.length);
  else inner = `${inner.replace(/\s*$/, "")}\n\n${block}\n\n`;
  return text.slice(0, i + AI_BEGIN.length) + inner + text.slice(j);
}

export function mergeNote(existing, built) {
  const { blocks, body } = splitFrontmatter(existing);
  let fmText;
  if (!blocks) fmText = serializeFrontmatter(built.frontmatter);
  else {
    const have = new Set(blocks.map((b) => b.key));
    const next = blocks.map((b) => {
      if (!b.key || !MANAGED_KEYS.includes(b.key)) return b.lines.join("\n");
      const v = built.frontmatter[b.key];
      return v == null || v === "" ? b.lines.join("\n") : keyLines(b.key, v).join("\n");
    });
    for (const [k, v] of Object.entries(built.frontmatter)) {
      if (have.has(k) || v == null || v === "") continue;
      next.push(keyLines(k, v).join("\n"));
    }
    fmText = ["---", ...next, "---"].join("\n");
  }
  const i = body.indexOf(BEGIN), j = body.indexOf(END, i + 1);
  let nextBody;
  if (i >= 0 && j > i) nextBody = body.slice(0, i) + built.managed + body.slice(j + END.length);
  else nextBody = `${body.replace(/\s*$/, "")}\n\n${built.managed}\n`;
  return `${fmText}\n${blocks ? nextBody : `\n${nextBody}`}`;
}

/**
 * 연구 일지 한 줄. 같은 날 같은 노트의 줄은 하나로 고친다.
 * day: 일간 노트 내용(없으면 ""), heading: “## 읽은 문헌”
 */
export function upsertDailyLine(day, { noteName, pages, count, memos, ai, time }, heading = "## 읽은 문헌") {
  const link = `[[${noteName}]]`;
  const bits = [link];
  if (pages) bits.push(pages);
  if (count) bits.push(`표시 ${count}`);
  if (memos) bits.push(`메모 ${memos}`);
  if (ai) bits.push(`AI ${ai}`);
  const line = `- ${time ? `${time} ` : ""}${bits.join(" · ")}`;
  const text = String(day || "");
  const rows = text.split("\n");
  const h = rows.findIndex((r) => r.trim() === heading);
  if (h < 0) return `${text.replace(/\s*$/, "")}${text.trim() ? "\n\n" : ""}${heading}\n\n${line}\n`;
  let end = rows.length;
  for (let k = h + 1; k < rows.length; k++) if (/^#{1,6}\s/.test(rows[k])) { end = k; break; }
  for (let k = h + 1; k < end; k++) {
    if (rows[k].includes(link)) { rows[k] = line; return rows.join("\n"); }
  }
  let at = end;
  while (at > h + 1 && !rows[at - 1].trim()) at--;
  rows.splice(at, 0, ...(at === h + 1 ? ["", line] : [line]));
  return rows.join("\n");
}

/** 읽은 쪽 범위 글(“12–18쪽”, 띄엄띄엄이면 “3·7·12쪽”) */
export function pagesText(indices, labels = []) {
  const s = [...new Set(indices)].sort((a, b) => a - b);
  if (!s.length) return "";
  const L = (i) => labels[i] ?? String(i + 1);
  const contiguous = s.every((v, k) => k === 0 || v === s[k - 1] + 1);
  if (s.length === 1) return `${L(s[0])}쪽`;
  if (contiguous || s.length > 4) return `${L(s[0])}–${L(s.at(-1))}쪽`;
  return `${s.map(L).join("·")}쪽`;
}

/** 표시 하나를 옵시디언에 붙여 넣을 인용으로(노트가 있으면 그 블록을 가리키는 링크도) */
export function quoteForClipboard(meta, m, { noteName, label } = {}) {
  const page = pageOf(m);
  const lab = label ?? String(page + 1);
  const parts = [`> [!quote] ${lab}쪽`];
  if (m.text) parts.push(quote(String(m.text).trim()));
  if (m.memo) parts.push(">", quote(`**메모** ${String(m.memo).trim()}`));
  parts.push(">", `> ${noteName ? `[[${noteName}#^${blockId(m.id)}|${noteName}, ${lab}쪽]] · ` : ""}[↗ Folane](${backLink(meta, page, m.id)})`);
  return parts.join("\n");
}

/** 서재 표(Bases, 옵시디언 1.9+ 핵심 플러그인). 문헌 노트를 표로 모아 본다 */
export function baseFile() {
  return [
    "filters:",
    "  and:",
    '    - file.hasTag("folane")',
    "properties:",
    "  note.authors:", "    displayName: 저자",
    "  note.year:", "    displayName: 연도",
    "  note.status:", "    displayName: 상태",
    "  note.annotations:", "    displayName: 표시",
    "  note.exported:", "    displayName: 마지막으로 보냄",
    "views:",
    "  - type: table",
    "    name: 읽은 문헌",
    "    order:",
    "      - file.name",
    "      - note.authors",
    "      - note.year",
    "      - note.status",
    "      - note.annotations",
    "      - note.exported",
    "",
  ].join("\n");
}
