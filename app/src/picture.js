// 그림·서명 넣기: 그림 다듬기(크기·형식), 툴바 ‘넣기’ 메뉴, 서명 그리기 판.
// PDF에는 도장(Stamp) 주석 + /YBImage(data URL)로 저장한다(맥판 ImageStamp.swift와 같은 형식).
import { el, iconEl, PICTURE } from "./lib/util.js";

const MAX_SIDE = 2000;

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("그림을 읽지 못했습니다"));
    img.src = src;
  });
}

/** 큰 사진은 긴 변 2000px로 줄이고, 비치는 부분이 있거나 서명이면 PNG, 아니면 JPEG로 담는다 */
export async function preparePicture(src, { forcePNG = false } = {}) {
  const img = await loadImage(src);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  let alpha = forcePNG;
  if (!alpha) {
    const data = ctx.getImageData(0, 0, w, h).data;
    const step = Math.max(1, Math.floor((w * h) / 200000));
    for (let i = 0; i < w * h; i += step) if (data[i * 4 + 3] < 250) { alpha = true; break; }
  }
  return { dataURL: alpha ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", 0.85), w, h };
}

/** 처음 놓을 크기(pt): 사진은 쪽 너비의 절반까지, 서명은 150pt 너비 */
export function initialSize(pic, signature, pageW, pageH) {
  const aspect = pic.h / Math.max(pic.w, 1);
  let w = signature ? 150 : Math.min(Math.max(pic.w / 2, 60), pageW * 0.5);
  let h = w * aspect;
  const maxH = pageH * (signature ? 0.25 : 0.6);
  if (h > maxH) { h = maxH; w = h / Math.max(aspect, 0.01); }
  return { w, h };
}

/** 툴바 ‘넣기’ 메뉴: 이미지·저장한 서명·새 서명 만들기·문서의 서명 지우기·저장한 서명 빼기 */
export async function openInsertMenu(reader, anchor) {
  reader.insertMenuEl?.remove();
  const signatures = await window.yeobaek.signatures.list();
  const r = anchor.getBoundingClientRect();
  const close = () => { menu.remove(); reader.insertMenuEl = null; };
  const item = (icon, label, action) => el("button.menu-item", { type: "button", onclick: () => { close(); action(); } }, icon, el("span", { text: label }));
  // ‘서명 지우기’는 문서에 넣은 서명을 지운다. 예전에는 같은 이름이 저장해 둔 서명만 지워서
  // 문서의 서명은 그대로 남아 ‘서명이 안 지워진다’로 보였다(2026-10-27 신고).
  const placed = reader.marks.filter((m) => PICTURE.has(m.kind));
  const removeItems = (kind, noun) => {
    const list = placed.filter((m) => m.kind === kind);
    if (list.length === 1) return [item(iconEl("trash"), `${noun} 지우기 (${list[0].page + 1}쪽)`, () => reader.removeMarks([list[0].id]))];
    if (list.length < 2) return [];
    const seen = new Map();
    return [
      ...list.map((m) => {
        const n = (seen.get(m.page) ?? 0) + 1;
        seen.set(m.page, n);
        return item(iconEl("trash"), `${m.page + 1}쪽 ${noun}${n > 1 ? ` ${n}` : ""} 지우기`, () => reader.removeMarks([m.id]));
      }),
      item(iconEl("trash"), `${noun} 모두 지우기 (${list.length}개)`, () => reader.removeMarks(list.map((m) => m.id))),
    ];
  };
  const removals = [...removeItems("signature", "서명"), ...removeItems("image", "이미지")];
  const menu = el("div.insert-menu.flyout", { style: { position: "fixed", left: `${Math.max(8, r.right - 240)}px`, top: `${r.bottom + 6}px` } },
    item(iconEl("image"), "이미지 넣기…", () => reader.chooseImage()),
    el("div.menu-sep"),
    ...signatures.map((s, i) => item(el("img.sig-thumb", { src: s.dataURL, alt: "" }), `서명 ${i + 1} 넣기`, () => reader.insertSignature(s.dataURL))),
    item(iconEl("signature"), "새 서명 만들기…", () => openSignaturePad(reader)),
    removals.length ? el("div.menu-sep") : null,
    ...removals,
    signatures.length ? el("div.menu-sep") : null,
    signatures.length ? el("p.menu-note", { text: "저장한 서명 빼기 — 넣기 목록에서만 빠지고, 문서에 넣은 서명은 그대로입니다." }) : null,
    ...signatures.map((s, i) => item(el("img.sig-thumb", { src: s.dataURL, alt: "" }), `저장한 서명 ${i + 1} 빼기`, async () => { await window.yeobaek.signatures.remove(s.id); reader.toast("저장한 서명을 목록에서 뺐습니다"); })),
    el("p.menu-note", { text: "그림 파일을 문서 위로 끌어 놓거나 Ctrl+V로 붙여 넣어도 됩니다." }));
  document.body.append(menu);
  reader.insertMenuEl = menu;
  setTimeout(() => document.addEventListener("mousedown", (e) => { if (!menu.contains(e.target)) close(); }, { once: true }), 0);
}

const INKS = [["검정", "#141419"], ["남색", "#1a2b73"], ["파랑", "#005cd9"]];

/** 서명 그리기 판(이 기기에만 저장). 저장하면 서명 목록에 넣고 지금 문서에 바로 넣는다. */
export function openSignaturePad(reader) {
  const W = 520, H = 200, SCALE = 3;
  const canvas = el("canvas.sig-canvas", { width: String(W), height: String(H) });
  const ctx = canvas.getContext("2d");
  const strokes = [];
  let ink = INKS[0][1];
  const draw = () => {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = "#d0d0d4";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(28, H - 44); ctx.lineTo(W - 28, H - 44); ctx.stroke();
    if (!strokes.length) { ctx.fillStyle = "#a0a0a8"; ctx.font = "12px 'Segoe UI', sans-serif"; ctx.fillText("여기에 서명하십시오", 30, H - 26); }
    paint(ctx, strokes, ink, 1);
    save.disabled = !strokes.length;
    redo.disabled = !strokes.length;
  };
  let drawing = false;
  canvas.addEventListener("pointerdown", (e) => {
    drawing = true;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 합성 이벤트 */ }
    strokes.push([[e.offsetX, e.offsetY]]);
    draw();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const s = strokes.at(-1), last = s.at(-1);
    if (Math.hypot(e.offsetX - last[0], e.offsetY - last[1]) < 1) return;
    s.push([e.offsetX, e.offsetY]);
    draw();
  });
  canvas.addEventListener("pointerup", () => { drawing = false; });
  const close = () => overlay.remove();
  const finish = async (dataURL) => {
    if (!dataURL) return;
    close();
    await window.yeobaek.signatures.save(dataURL);
    reader.insertSignature(dataURL);
  };
  const inks = el("div.sig-inks", {}, INKS.map(([name, color], i) => el(`button.swatch-btn${i === 0 ? ".on" : ""}`, {
    type: "button", title: name, "aria-label": name,
    onclick: (e) => { ink = color; inks.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.currentTarget)); draw(); },
  }, el("span.swatch", { style: { background: color } }))));
  const redo = el("button.btn", { type: "button", text: "다시 그리기", onclick: () => { strokes.length = 0; draw(); } });
  const photo = el("input", { type: "file", accept: "image/*", style: { display: "none" } });
  photo.addEventListener("change", async () => {
    const file = photo.files?.[0];
    if (!file) return;
    const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
    const sig = await signatureFromPhoto(url, ink);
    if (sig) finish(sig); else msg.textContent = "사진에서 서명을 찾지 못했습니다. 흰 종이에 진하게 쓴 서명 사진을 고르십시오.";
  });
  const save = el("button.btn.primary", { type: "button", text: "저장하고 넣기", onclick: () => finish(renderSignature(strokes, ink, SCALE)) });
  const msg = el("p.sig-msg");
  const overlay = el("div.sig-overlay", {},
    el("div.sig-dialog.flyout", { role: "dialog", "aria-label": "서명 만들기" },
      el("h3", { text: "서명 만들기" }),
      el("p.sig-lead", { text: "마우스나 펜으로 서명을 그리십시오. 서명은 이 기기에만 저장되고, 앱을 다른 사람에게 줘도 함께 가지 않습니다." }),
      canvas,
      el("div.sig-row", {}, inks, redo, el("button.btn", { type: "button", text: "서명 사진에서 가져오기…", onclick: () => photo.click() }), photo),
      msg,
      el("div.sig-row.end", {}, el("button.btn", { type: "button", text: "취소", onclick: close }), save)));
  overlay.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  document.body.append(overlay);
  draw();
  reader.signaturePad = { strokes, finish: () => finish(renderSignature(strokes, ink, SCALE)), close };
  return reader.signaturePad;
}

/** 점들을 부드러운 곡선으로(펜과 같은 방식) */
function paint(ctx, strokes, color, scale) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.6 * scale;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const s of strokes) {
    ctx.beginPath();
    ctx.moveTo(s[0][0] * scale, s[0][1] * scale);
    for (let i = 1; i < s.length - 1; i++) {
      const mx = (s[i][0] + s[i + 1][0]) / 2, my = (s[i][1] + s[i + 1][1]) / 2;
      ctx.quadraticCurveTo(s[i][0] * scale, s[i][1] * scale, mx * scale, my * scale);
    }
    const last = s.at(-1);
    ctx.lineTo(last[0] * scale, last[1] * scale);
    ctx.stroke();
  }
}

/** 그린 선만 잘라 투명 바탕 PNG(3배 해상도)로 */
export function renderSignature(strokes, color, scale = 3) {
  const pts = strokes.flat();
  if (!pts.length) return null;
  const pad = 6;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x0 + pad, h = Math.max(...ys) - y0 + pad;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const ctx = canvas.getContext("2d");
  paint(ctx, strokes.map((s) => s.map(([x, y]) => [x - x0, y - y0])), color, scale);
  return canvas.toDataURL("image/png");
}

/** 서명 사진(흰 종이)을 투명 바탕 서명으로: 밝은 곳은 지우고 글씨는 고른 색으로 */
export async function signatureFromPhoto(src, color) {
  const img = await loadImage(src);
  const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const lum = 0.299 * data.data[i] + 0.587 * data.data[i + 1] + 0.114 * data.data[i + 2];
      const a = Math.max(0, Math.min(1, (200 - lum) / 110));
      data.data[i] = r; data.data[i + 1] = g; data.data[i + 2] = b; data.data[i + 3] = Math.round(a * 255);
      if (a > 0.16) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
  }
  if (maxX < minX) return null;
  ctx.putImageData(data, 0, 0);
  const pad = 6;
  const cx = Math.max(0, minX - pad), cy = Math.max(0, minY - pad);
  const cw = Math.min(w, maxX + pad) - cx, ch = Math.min(h, maxY + pad) - cy;
  const out = document.createElement("canvas");
  out.width = cw;
  out.height = ch;
  out.getContext("2d").drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
  return out.toDataURL("image/png");
}
