// AI 첨부용 문서 글 뽑기(1.21.26): 한글(hwp·hwpx)·워드(docx)·엑셀(xlsx)·파워포인트(pptx).
// 압축 풀기(raw deflate)는 바깥에서 받는다. 화면(윈도우·안드로이드·아이폰)은 DecompressionStream, 맥은 JavaScriptCore에서 Swift가 풀어 준다.
// 이 파일은 맥판 Resources/attach/docread.js로도 복사해 쓴다(같은 규칙).

/** 지원하는 확장자 → 보여 줄 이름 */
export const OFFICE_KINDS = { hwp: "한글", hwpx: "한글", docx: "워드", xlsx: "엑셀", pptx: "파워포인트" };

async function webInflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 문서 바이트에서 글을 뽑는다. 못 읽으면 사람이 읽을 이유를 담은 Error를 던진다 */
export async function extractOffice(bytes, ext, inflate = webInflate) {
  ext = String(ext || "").toLowerCase().replace(/^\./, "");
  if (ext === "doc" || ext === "xls" || ext === "ppt") throw new Error("옛 형식(.doc·.xls·.ppt)은 읽지 못합니다. 새 형식(.docx·.xlsx·.pptx)으로 저장해 다시 첨부하십시오.");
  if (ext === "hwp") return hwpText(bytes, inflate);
  const zip = readZip(bytes);
  const file = async (name) => {
    const e = zip.get(name);
    if (!e) return null;
    const raw = bytes.subarray(e.start, e.start + e.csize);
    const data = e.method === 8 ? await inflate(raw) : e.method === 0 ? raw : null;
    if (!data) throw new Error("이 문서의 압축 방식은 읽지 못합니다");
    return utf8(data);
  };
  const numbered = (re) => [...zip.keys()].filter((n) => re.test(n)).sort((a, b) => num(a) - num(b));
  if (ext === "docx") {
    const xml = await file("word/document.xml");
    if (!xml) throw new Error("워드 문서 본문을 찾지 못했습니다");
    return paragraphs(xml, "w:p", "w:t", { tab: /<w:tab\/>/g, br: /<w:br[^>]*\/>/g });
  }
  if (ext === "pptx") {
    const out = [];
    for (const n of numbered(/^ppt\/slides\/slide\d+\.xml$/)) {
      const t = paragraphs(await file(n), "a:p", "a:t");
      if (t) out.push(`[슬라이드 ${num(n)}]\n${t}`);
    }
    return out.join("\n\n");
  }
  if (ext === "hwpx") {
    const out = [];
    for (const n of numbered(/^Contents\/section\d+\.xml$/i)) out.push(paragraphs(await file(n), "hp:p", "hp:t", { tab: /<hp:tab[^>]*\/>/g, br: /<hp:lineBreak[^>]*\/>/g }));
    if (!out.length) throw new Error("한글 문서 본문을 찾지 못했습니다");
    return out.filter(Boolean).join("\n\n");
  }
  if (ext === "xlsx") return xlsxText(file, zip);
  throw new Error("첨부할 수 없는 파일입니다");
}

function num(name) { return Number((/(\d+)\.xml$/i.exec(name) ?? [])[1] ?? 0); }

function utf8(b) {
  if (typeof TextDecoder !== "undefined") return new TextDecoder("utf-8").decode(b);
  // 맥 JavaScriptCore에는 TextDecoder가 없다
  const parts = [];
  let codes = [];
  for (let i = 0; i < b.length;) {
    const c = b[i++];
    let cp = c;
    if (c >= 0xf0) cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else if (c >= 0xe0) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else if (c >= 0xc0) cp = ((c & 31) << 6) | (b[i++] & 63);
    if (cp > 0xffff) { cp -= 0x10000; codes.push(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)); } else codes.push(cp);
    if (codes.length > 8000) { parts.push(String.fromCharCode.apply(null, codes)); codes = []; }
  }
  parts.push(String.fromCharCode.apply(null, codes));
  return parts.join("");
}

function unxml(s) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&amp;/g, "&");
}

/** <p> 단위로 나눠 <t> 글을 잇는다 */
function paragraphs(xml, p, t, marks = {}) {
  if (!xml) return "";
  const tRe = new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>|<${t}\\s*/>`, "g");
  return xml.split(new RegExp(`</${p}>`)).map((chunk) => {
    let s = chunk;
    if (marks.tab) s = s.replace(marks.tab, `<${t}>\t</${t}>`);
    if (marks.br) s = s.replace(marks.br, `<${t}>\n</${t}>`);
    let line = "";
    for (const m of s.matchAll(tRe)) line += m[1] ? unxml(m[1].replace(/<[^>]+>/g, "")) : "";
    return line.replace(/[  ]+$/g, "");
  }).filter((l) => l.trim()).join("\n");
}

async function xlsxText(file) {
  const shared = [];
  const ss = await file("xl/sharedStrings.xml");
  if (ss) for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(unxml([...m[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join("")));
  const book = await file("xl/workbook.xml") ?? "";
  const rels = await file("xl/_rels/workbook.xml.rels") ?? "";
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
  const sheets = [...book.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({
    name: unxml(/name="([^"]*)"/.exec(m[0])?.[1] ?? ""),
    path: (target.get(/r:id="([^"]+)"/.exec(m[0])?.[1]) ?? "").replace(/^\/?(xl\/)?/, "xl/"),
  }));
  const out = [];
  for (const sh of sheets) {
    const xml = await file(sh.path);
    if (!xml) continue;
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1], body = c[2] ?? "";
        const col = colIndex(/r="([A-Z]+)\d+"/.exec(attrs)?.[1]);
        const type = /t="([^"]+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let text = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? unxml((/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(body) ?? [])[1] ?? "") : unxml(v ?? "");
        if (col >= 0) cells[col] = text; else cells.push(text);
      }
      const line = Array.from(cells, (x) => (x ?? "").replace(/\s+/g, " ").trim()).join("\t").replace(/\t+$/, "");
      if (line.trim()) rows.push(line);
    }
    if (rows.length) out.push(`[시트: ${sh.name}]\n${rows.join("\n")}`);
  }
  if (!out.length) throw new Error("엑셀 문서에서 값을 찾지 못했습니다");
  return out.join("\n\n");
}

function colIndex(letters) {
  if (!letters) return -1;
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** zip 중앙 목록: 이름 → { start, csize, method } */
function readZip(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("문서 파일이 망가졌거나 이 형식이 아닙니다");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map();
  for (let k = 0; k < count && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = utf8(b.subarray(p + 46, p + 46 + nlen));
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    out.set(name, { start, csize, method });
    p += 46 + nlen + elen + clen;
  }
  return out;
}

// ---------- 한글 5.0(.hwp): OLE 복합 문서 → BodyText/SectionN → 문단 글 ----------

async function hwpText(b, inflate) {
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  if (!sig.every((x, i) => b[i] === x)) {
    if (utf8(b.subarray(0, 20)).startsWith("HWP Document File")) throw new Error("한글 97 이전 형식은 읽지 못합니다. 한글에서 .hwp(5.0)나 .hwpx로 다시 저장하십시오.");
    throw new Error("한글 문서 파일이 아니거나 망가졌습니다");
  }
  const cfb = readCfb(b);
  const header = cfb.stream(cfb.find(["FileHeader"]));
  const flags = header ? new DataView(header.buffer, header.byteOffset).getUint32(36, true) : 0;
  if (flags & 2) throw new Error("암호가 걸린 한글 문서는 읽지 못합니다");
  if (flags & 4) throw new Error("배포용(보기 전용) 한글 문서는 읽지 못합니다");
  const compressed = !!(flags & 1);
  const sections = cfb.children(cfb.find(["BodyText"])).filter((e) => /^Section\d+$/.test(e.name)).sort((x, y) => Number(x.name.slice(7)) - Number(y.name.slice(7)));
  if (!sections.length) throw new Error("한글 문서 본문을 찾지 못했습니다");
  const out = [];
  for (const s of sections) {
    let data = cfb.stream(s);
    if (compressed) data = await inflate(data);
    out.push(hwpParagraphs(data));
  }
  return out.filter(Boolean).join("\n\n");
}

function hwpParagraphs(d) {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const lines = [];
  let p = 0;
  while (p + 4 <= d.length) {
    const h = dv.getUint32(p, true);
    const tag = h & 0x3ff;
    let size = h >>> 20;
    p += 4;
    if (size === 0xfff) { size = dv.getUint32(p, true); p += 4; }
    if (tag === 67) { // HWPTAG_PARA_TEXT
      let s = "";
      for (let i = p; i + 1 < p + size;) {
        const c = dv.getUint16(i, true);
        if (c >= 32) { s += String.fromCharCode(c); i += 2; continue; }
        // 글자 하나짜리 제어 문자: 0·10(줄 바꿈)·13(문단 끝)·24~31. 나머지는 16바이트짜리 개체·제어
        if (c === 0 || c === 10 || c === 13 || (c >= 24 && c <= 31)) { if (c === 10) s += "\n"; i += 2; continue; }
        if (c === 9) s += "\t";
        i += 16;
      }
      if (s.trim()) lines.push(s.replace(/\s+$/, ""));
    }
    p += size;
  }
  return lines.join("\n");
}

function readCfb(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const ssz = 1 << dv.getUint16(0x1e, true);
  const msz = 1 << dv.getUint16(0x20, true);
  const nFat = dv.getUint32(0x2c, true);
  const dirStart = dv.getUint32(0x30, true);
  const cutoff = dv.getUint32(0x38, true);
  const miniFatStart = dv.getUint32(0x3c, true);
  let difat = dv.getUint32(0x44, true);
  const off = (s) => (s + 1) * ssz;
  const fatSectors = [];
  for (let i = 0; i < 109 && fatSectors.length < nFat; i++) fatSectors.push(dv.getUint32(0x4c + i * 4, true));
  for (let guard = 0; fatSectors.length < nFat && difat < 0xfffffffa && guard < 10000; guard++) {
    for (let i = 0; i < ssz / 4 - 1 && fatSectors.length < nFat; i++) fatSectors.push(dv.getUint32(off(difat) + i * 4, true));
    difat = dv.getUint32(off(difat) + ssz - 4, true);
  }
  const fat = [];
  for (const s of fatSectors) for (let i = 0; i < ssz / 4; i++) fat.push(dv.getUint32(off(s) + i * 4, true));
  const chain = (start, table) => {
    const out = [];
    for (let s = start, guard = 0; s < 0xfffffffa && guard < table.length + 1; guard++) { out.push(s); s = table[s]; }
    return out;
  };
  const readChain = (start) => {
    const secs = chain(start, fat);
    const buf = new Uint8Array(secs.length * ssz);
    secs.forEach((s, k) => buf.set(b.subarray(off(s), off(s) + ssz), k * ssz));
    return buf;
  };
  const dir = readChain(dirStart);
  const ddv = new DataView(dir.buffer);
  const entries = [];
  for (let i = 0; i + 128 <= dir.length; i += 128) {
    const nlen = ddv.getUint16(i + 64, true);
    let name = "";
    for (let k = 0; k + 2 < nlen; k += 2) name += String.fromCharCode(ddv.getUint16(i + k, true));
    entries.push({ name, type: dir[i + 66], left: ddv.getUint32(i + 68, true), right: ddv.getUint32(i + 72, true), child: ddv.getUint32(i + 76, true), start: ddv.getUint32(i + 116, true), size: ddv.getUint32(i + 120, true) });
  }
  const root = entries[0];
  const miniFat = miniFatStart < 0xfffffffa ? (() => { const m = readChain(miniFatStart); const v = new DataView(m.buffer); return Array.from({ length: m.length / 4 }, (_, i) => v.getUint32(i * 4, true)); })() : [];
  const ministream = root && root.start < 0xfffffffa ? readChain(root.start) : new Uint8Array(0);
  const children = (e) => {
    const out = [];
    const walk = (i, guard = 0) => {
      if (i >= entries.length || i === 0xffffffff || guard > entries.length) return;
      const x = entries[i];
      walk(x.left, guard + 1); out.push(x); walk(x.right, guard + 1);
    };
    if (e) walk(e.child);
    return out;
  };
  return {
    children,
    find(path) {
      let cur = root;
      for (const part of path) { cur = children(cur).find((x) => x.name === part); if (!cur) return null; }
      return cur;
    },
    stream(e) {
      if (!e) return null;
      if (e.size < cutoff) {
        const secs = chain(e.start, miniFat);
        const buf = new Uint8Array(secs.length * msz);
        secs.forEach((s, k) => buf.set(ministream.subarray(s * msz, s * msz + msz), k * msz));
        return buf.subarray(0, e.size);
      }
      return readChain(e.start).subarray(0, e.size);
    },
  };
}
