// 소리로 읽을 본문만 고르기(1.16, 사용자 요청 “과제 고유번호·논문 번호·쪽수·ISSN·각주는 읽지 않아도 된다”).
// pdf.js 글자 조각의 자리와 크기로 머리말·꼬리말·각주를 가려내고, 서지 정보 줄은 글꼴과 상관없이 뺀다.
// 맥판 Voice/Readable.swift와 같은 규칙.

/** 서지·관리 정보 줄(짧은 줄만 본다. 본문 문장에 우연히 섞인 낱말 때문에 문장을 버리지 않게) */
const META_LINE = new RegExp([
  "\\bE?-?ISSN\\b", "\\bISBN\\b", "\\bDOI\\b", "doi\\.org", "https?://", "www\\.", "[\\w.+-]+@[\\w-]+\\.",
  "과제\\s*(고유)?\\s*번호", "고유\\s*번호", "연구\\s*과제", "NRF-?\\d", "\\bGrant\\b", "\\bfunded by\\b",
  "\\bVol\\.?\\s*\\d", "\\bNo\\.\\s*\\d", "\\bpp?\\.\\s*\\d", "제\\s*\\d+\\s*권", "제\\s*\\d+\\s*호",
  "접수\\s*일", "심사\\s*일", "게재\\s*(확정)?\\s*일", "\\bReceived\\b", "\\bAccepted\\b", "\\bRevised\\b", "\\bPublished\\b",
  "Copyright", "©", "저작권", "\\bKCI\\b", "등재\\s*(후보)?\\s*지", "교신\\s*저자", "Corresponding author", "\\bORCID\\b",
].join("|"), "i");
/** 쪽수만 있는 줄: ‘12’, ‘- 12 -’, ‘12 / 30’, ‘p. 12’ */
const PAGE_NUMBER = /^\s*(?:[-–—]\s*)?(?:p\.?\s*)?\d{1,4}(?:\s*[/|]\s*\d{1,4})?(?:\s*[-–—])?\s*$/i;

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/**
 * items: pdf.js getTextContent().items, pageHeight: page.view[3](PDF 단위)
 * → 소리로 읽을 글. 문단 사이는 빈 줄
 */
export function readableText(items, pageHeight) {
  // 1) 같은 줄(밑선 높이가 비슷한 조각)끼리 묶는다
  const pieces = items.filter((it) => it.str !== undefined).map((it) => ({
    str: it.str, x: it.transform?.[4] ?? 0, y: it.transform?.[5] ?? 0,
    size: Math.abs(it.transform?.[3] || it.height || 0) || Math.abs(it.height || 0),
  }));
  const lines = [];
  for (const p of pieces) {
    if (!p.str) continue;
    const line = lines.find((l) => Math.abs(l.y - p.y) < Math.max(2, l.size * 0.45));
    if (line) { line.parts.push(p); line.size = Math.max(line.size, p.size); } else lines.push({ y: p.y, size: p.size, parts: [p] });
  }
  if (!lines.length) return "";
  // 2) 본문 글자 크기: 글자 수로 무게를 단 크기의 가운데 값
  const H = pageHeight || Math.max(...lines.map((l) => l.y)) * 1.08;
  // 각주·머리말이 많은 쪽에서도 흔들리지 않게 쪽 가운데 띠(위 10%~아래 30% 사이)의 줄로 잰다
  const middle = lines.filter((l) => l.y < H * 0.9 && l.y > H * 0.3);
  const weighted = (middle.length ? middle : lines).flatMap((l) => l.parts.flatMap((p) => Array(Math.min(40, p.str.length)).fill(p.size)));
  const body = median(weighted) || 10;
  // 3) 위아래 순서로(PDF는 아래가 0)
  lines.sort((a, b) => b.y - a.y || a.parts[0].x - b.parts[0].x);
  // 4) 각주: 쪽 아래쪽 절반에서, 본문보다 확실히 작은 글자 줄이 이어지는 덩어리
  const small = (l) => l.size < body * 0.88;
  let footStart = lines.length;
  const lineText = (l) => l.parts.map((p) => p.str).join("").trim();
  for (let k = lines.length - 1; k >= 0; k--) {
    const l = lines[k];
    if (l.y < H * 0.07 || PAGE_NUMBER.test(lineText(l))) continue; // 꼬리말·쪽수는 건너뛰고 본다
    if (l.y > H * 0.5 || !small(l)) break;
    footStart = k;
  }
  const out = [];
  let prev = null;
  lines.forEach((l, k) => {
    if (k >= footStart) return;
    // 위첨자 각주 번호(본문보다 작은 숫자·기호 조각)는 뺀다
    const parts = l.parts.sort((a, b) => a.x - b.x).filter((p) => !(p.size < l.size * 0.8 && /^[\s\d,)*†‡§\-–]+$/.test(p.str)));
    const text = parts.map((p) => p.str).join("").replace(/\s+/g, " ").trim();
    if (!text) return;
    const short = text.length < 120;
    // 머리말·꼬리말: 위 6%·아래 7% 안의 짧은 줄
    if (short && (l.y > H * 0.94 || l.y < H * 0.07)) return;
    if (PAGE_NUMBER.test(text)) return;
    if (short && META_LINE.test(text)) return;
    // 본문 안 참고 번호 [3], [12-14]
    const clean = text.replace(/\s?\[\d+(?:[,–-]\s?\d+)*\]/g, "");
    // 줄 사이가 넓으면 문단이 바뀐 것으로 본다
    const gap = prev ? prev.y - l.y : 0;
    out.push(prev && gap > l.size * 1.9 ? `\n\n${clean}` : clean);
    prev = l;
  });
  return out.reduce((s, t) => (!s ? t.trim() : t.startsWith("\n") ? s + t : `${s} ${t}`), "").trim();
}
