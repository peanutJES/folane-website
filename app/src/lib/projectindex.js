// 프로젝트 색인(1.38, 명세 2.2): 라이브러리 PDF마다 칠한 문장·메모·쪽 번호·(원하면) 본문 글자를 이 기기에 모아 둔다.
// 크기나 고친 시각이 바뀐 파일만 다시 읽는다. 저장은 화면의 IndexedDB(동기화하지 않는다).
import { pdfjsLib, PDF_RESOURCES } from "../pdfjs-setup.js";
import { readableText } from "./readable.js";
import "./projects.js";

const P = () => globalThis.FolaneProjects;
const lib = () => window.yeobaek.library;
const DB = "folane-index", STORE = "docs", VERSION = 1;
const MAX_PAGES = 400, MAX_CHARS = 2000000;

let dbp = null;
function db() {
  if (!globalThis.indexedDB) return Promise.resolve(null);
  dbp ??= new Promise((resolve) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => { dbp = null; resolve(null); }; // 다음에 다시 열어 본다(agy 검수)
    req.onblocked = () => { dbp = null; resolve(null); };
  });
  return dbp;
}
async function get(key) {
  const d = await db();
  if (!d) return mem.get(key) ?? null;
  return new Promise((resolve) => {
    try { const r = d.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = () => resolve(r.result ?? null); r.onerror = () => resolve(null); }
    catch { resolve(mem.get(key) ?? null); }
  });
}
/** IndexedDB를 쓸 수 있으면 메모리에는 두지 않는다(본문이 커서 쌓이면 휴대폰에서 메모리가 모자란다, agy 검수) */
async function put(key, value) {
  const d = await db();
  if (!d) { mem.set(key, value); return; }
  await new Promise((resolve) => {
    try { const t = d.transaction(STORE, "readwrite"); t.objectStore(STORE).put(value, key); t.oncomplete = resolve; t.onerror = resolve; t.onabort = resolve; }
    catch { mem.set(key, value); resolve(); }
  });
}
const mem = new Map(); // IndexedDB를 못 쓰는 곳(시험 창 등)에서 이번만

/** 쪽 번호·제목(+원하면 본문). bytes가 없으면 null */
async function readPdf(path, body, signal, given = null) {
  let data = given;
  if (!data) { const r = await lib().readFile(path); if (!r?.ok) return null; data = r.value; }
  if (signal?.aborted) throw new DOMException("멈춤", "AbortError");
  const task = pdfjsLib.getDocument({ data, ...PDF_RESOURCES });
  try {
    const pdf = await task.promise;
    const labels = (await pdf.getPageLabels().catch(() => null)) || null;
    const md = await pdf.getMetadata().catch(() => null);
    const title = String(md?.info?.Title || "").trim();
    let text = null, cut = false;
    if (body) {
      text = [];
      let total = 0;
      const n = Math.min(pdf.numPages, MAX_PAGES);
      cut = pdf.numPages > MAX_PAGES;
      for (let i = 0; i < n; i++) {
        if (signal?.aborted) throw new DOMException("멈춤", "AbortError");
        const page = await pdf.getPage(i + 1);
        const content = await page.getTextContent();
        let t = readableText(content.items, page.view[3] - page.view[1]);
        if (t.length < content.items.map((x) => x.str || "").join("").replace(/\s+/g, "").length * 0.3) t = content.items.map((x) => x.str || "").join(" ");
        page.cleanup();
        if (total + t.length > MAX_CHARS) { text.push(t.slice(0, Math.max(0, MAX_CHARS - total))); cut = true; break; }
        total += t.length;
        text.push(t);
      }
    }
    return { pages: pdf.numPages, labels, title, text, cut };
  } finally { task.destroy(); }
}

/**
 * files: [{ place, path, rel, name, size, modified }]
 * opts: { body: 본문까지, onProgress(done, total, name), signal }
 * 돌려줌: [{ key, path, place, rel, name, title, size, modified, pages, labels, marks, text, cut, error }]
 */
export async function indexDocs(files, opts = {}) {
  const out = [];
  let done = 0;
  for (const f of files) {
    if (opts.signal?.aborted) break;
    opts.onProgress?.(done, files.length, f.name);
    let e = await get(f.path);
    const fresh = !!e && !e.error && e.size === f.size && e.modified === f.modified;
    if (!fresh || (opts.body && !Array.isArray(e.text))) {
      try {
        // 1.38.1(agy 검수 “PDF를 두 번 읽는다”): 표시와 파일 바이트를 한 번에 받아 쪽 번호·본문도 그 바이트로 읽는다.
        // 안드로이드는 파일을 base64로 넘기므로 두 번 읽으면 큰 PDF에서 느렸다
        let m, bytes = null;
        if (fresh) m = { ok: true, value: { marks: e.rawMarks } };
        else if (lib().indexFile) {
          const r = await lib().indexFile(f.path);
          m = r?.ok ? { ok: true, value: { marks: r.value.marks } } : r;
          bytes = r?.ok ? r.value.bytes : null;
        } else m = await lib().marksOf(f.path);
        // 쪽 번호·본문을 못 읽어도(글자 층 없음·손상) 칠한 문장은 남긴다
        let info = null;
        try { info = await readPdf(f.path, !!opts.body, opts.signal, bytes); } catch (err) { if (err?.name === "AbortError") throw err; console.warn("projectindex", f.name, err); globalThis.__projectIndexError = String(err?.message || err); }
        const raw = m?.ok ? m.value.marks : [];
        const prev = fresh ? e : null;
        e = {
          path: f.path, size: f.size, modified: f.modified, pages: info?.pages ?? prev?.pages ?? 0, labels: info?.labels ?? prev?.labels ?? null, title: info?.title || prev?.title || "",
          rawMarks: raw, text: info?.text ?? prev?.text ?? null, cut: !!(info?.cut ?? prev?.cut), error: m?.ok ? null : m?.error || "표시를 읽지 못했습니다.", at: Date.now(),
        };
        // 읽다 실패한 것은 저장하지 않는다 — 다음에 다시 읽는다(agy 검수: 파일이 바뀔 때까지 빈 채로 굳지 않게)
        if (m?.ok && (info || !opts.body)) await put(f.path, e);
      } catch (err) {
        if (err?.name === "AbortError") break;
        e = { path: f.path, size: f.size, modified: f.modified, pages: 0, labels: null, title: "", rawMarks: [], text: null, error: String(err?.message || err), at: Date.now() };
      }
    }
    done++;
    out.push({
      key: f.path, path: f.path, place: f.place, rel: f.rel, name: f.name, title: e.title || f.name.replace(/\.pdf$/i, ""), size: f.size, modified: f.modified,
      pages: e.pages, labels: e.labels, marks: P().withLabels(e.rawMarks, e.labels), text: Array.isArray(e.text) ? e.text : null, cut: e.cut, error: e.error,
    });
  }
  opts.onProgress?.(done, files.length, null);
  return out;
}

/** 라이브러리 전체 파일 목록(한 번 읽어 두고 짧게 다시 쓴다) */
let filesCache = null;
export async function allFiles(force = false) {
  if (!force && filesCache && Date.now() - filesCache.at < 4000) return filesCache.value;
  const r = await lib().allFiles();
  filesCache = { at: Date.now(), value: r?.ok ? r.value : [] };
  return filesCache.value;
}
export function forgetFiles() { filesCache = null; }
