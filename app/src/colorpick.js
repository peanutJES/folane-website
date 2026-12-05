// 내 색 고르기(1.38.5, 사용자 “색깔 사용자가 선택해서 저장할 수 있게도 해라”).
// 색 줄 끝의 ＋를 누르면 색 고르기 창이 열리고, 고른 색은 색 줄에 저장돼 다음에도 남는다.
// 내 색은 오른쪽 클릭(휴대폰은 길게 누르기)으로 뺀다.
// 1.38.8(사용자 “안드로이드, 웹에서는 색 저장 안 됨”): 숨긴 <input type=color>는 안드로이드 웹뷰·휴대폰 브라우저에서
// 창이 뜨지 않았다 → 맥 색 고르기 창처럼 앱 안에 색 바퀴·밝기 막대·추천 색·‘이 색 더하기’를 직접 그린다(윈도우·안드로이드·웹 공통).
import { el } from "./lib/util.js";
import { addCustomColor, removeCustomColor, isCustom, colorByKey, customColors, CUSTOM_MAX, rgbToHex, hexToRgb } from "./lib/colors.js";
import { popMenu } from "./rail.js";

const PRESETS = ["#ff3b30", "#ff9500", "#ffcc00", "#34c759", "#00c7be", "#30b0c7", "#007aff", "#5856d6", "#af52de", "#ff2d55", "#a2845e", "#8e8e93"];

function hsvToRgb(h, s, v) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return [f(5), f(3), f(1)];
}
function rgbToHsv([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, max ? d / max : 0, max];
}

/** 색 고르기 창을 열고, ‘이 색 더하기’를 누르면 저장한 뒤 그 색 열쇠로 onPicked를 부른다 */
export function pickCustomColor(onPicked, start = "#ff8a00") {
  document.querySelector(".cp-overlay")?.remove();
  let [h, s, v] = rgbToHsv(hexToRgb(start) ?? [1, 0.54, 0]);
  const SIZE = 216;
  const wheel = el("canvas.cp-wheel", { width: SIZE * 2, height: SIZE * 2, "aria-hidden": "true" });
  const knob = el("span.cp-knob", { "aria-hidden": "true" });
  const wheelBox = el("div.cp-wheelbox", { role: "slider", tabindex: "0", "aria-label": "색 바퀴 (화살표로 색과 진하기를 바꿉니다)" }, wheel, knob);
  const bright = el("input.cp-bright", { type: "range", min: "0", max: "100", step: "1", "aria-label": "밝기" });
  const sample = el("span.cp-sample", { "aria-hidden": "true" });
  const hex = el("input.cp-hex", { type: "text", maxlength: "7", spellcheck: "false", autocomplete: "off", "aria-label": "색 값(#RRGGBB)" });
  const mine = el("div.cp-mine");
  const count = el("small.cp-count");
  const presets = el("div.cp-presets", { role: "group", "aria-label": "추천 색" });
  const add = el("button.btn.primary.cp-add", { type: "button", text: "이 색 더하기" });
  const cancel = el("button.btn.cp-cancel", { type: "button", text: "취소" });
  const note = el("p.cp-note");
  const dialog = el("div.cp-dialog", { role: "dialog", "aria-modal": "true", "aria-label": "내 색 고르기" },
    el("h2.cp-title", { text: "내 색 고르기" }),
    wheelBox,
    el("div.cp-brightrow", {}, bright),
    el("div.cp-valrow", {}, sample, hex),
    presets,
    el("div.cp-minehead", {}, el("span", { text: "내 색" }), count),
    mine, note,
    el("div.cp-actions", {}, cancel, add));
  const overlay = el("div.cp-overlay", {}, dialog);
  // 뒤쪽 문서가 누르기·끌기를 받지 않게(고른 글 막대가 닫히지 않게)
  for (const t of ["mousedown", "pointerdown", "touchstart"]) overlay.addEventListener(t, (e) => e.stopPropagation());
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) e.preventDefault(); });

  const draw = () => {
    const ctx = wheel.getContext("2d"), n = SIZE * 2, r = n / 2;
    const img = ctx.createImageData(n, n), d = img.data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const dx = x - r + 0.5, dy = y - r + 0.5, dist = Math.hypot(dx, dy);
      const i = (y * n + x) * 4;
      if (dist > r) { d[i + 3] = 0; continue; }
      const [cr, cg, cb] = hsvToRgb((Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, dist / r, v);
      d[i] = cr * 255; d[i + 1] = cg * 255; d[i + 2] = cb * 255; d[i + 3] = dist > r - 1.5 ? 255 * (r - dist) / 1.5 : 255;
    }
    ctx.putImageData(img, 0, 0);
  };
  const current = () => rgbToHex(hsvToRgb(h, s, v));
  const sync = ({ wheelToo = false, fromHex = false } = {}) => {
    const c = current();
    const a = h * Math.PI / 180;
    knob.style.left = `${50 + Math.cos(a) * s * 50}%`;
    knob.style.top = `${50 + Math.sin(a) * s * 50}%`;
    knob.style.background = c;
    bright.value = String(Math.round(v * 100));
    bright.style.setProperty("--full", rgbToHex(hsvToRgb(h, s, 1)));
    sample.style.background = c;
    if (!fromHex) { hex.value = c.toUpperCase(); hex.classList.remove("bad"); }
    wheelBox.setAttribute("aria-valuetext", c.toUpperCase());
    for (const b of presets.children) b.setAttribute("aria-pressed", String(b.dataset.hex === c));
    if (wheelToo) draw();
  };
  const fromPoint = (e) => {
    const b = wheel.getBoundingClientRect();
    const dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
    h = (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360;
    s = Math.min(1, Math.hypot(dx, dy) / (b.width / 2));
    // 아주 어두운 데서 바퀴를 누르면 색이 안 보이니 밝기를 되돌린다
    if (v < 0.15) { v = 1; sync({ wheelToo: true }); } else sync();
  };
  wheelBox.addEventListener("pointerdown", (e) => {
    e.preventDefault(); wheelBox.setPointerCapture?.(e.pointerId); fromPoint(e);
    const move = (ev) => fromPoint(ev);
    const up = () => { wheelBox.removeEventListener("pointermove", move); wheelBox.removeEventListener("pointerup", up); wheelBox.removeEventListener("pointercancel", up); };
    wheelBox.addEventListener("pointermove", move); wheelBox.addEventListener("pointerup", up); wheelBox.addEventListener("pointercancel", up);
  });
  wheelBox.addEventListener("keydown", (e) => {
    const step = e.shiftKey ? 10 : 3;
    if (e.key === "ArrowLeft") h = (h - step + 360) % 360;
    else if (e.key === "ArrowRight") h = (h + step) % 360;
    else if (e.key === "ArrowUp") s = Math.min(1, s + step / 100);
    else if (e.key === "ArrowDown") s = Math.max(0, s - step / 100);
    else return;
    e.preventDefault(); sync();
  });
  bright.addEventListener("input", () => { v = Number(bright.value) / 100; sync({ wheelToo: true }); });
  hex.addEventListener("input", () => {
    let t = hex.value.trim(); if (t && !t.startsWith("#")) t = "#" + t;
    const rgb = /^#[0-9a-f]{6}$/i.test(t) ? hexToRgb(t) : null;
    hex.classList.toggle("bad", !rgb && t.length >= 7);
    if (!rgb) return;
    [h, s, v] = rgbToHsv(rgb); sync({ wheelToo: true, fromHex: true });
  });
  for (const c of PRESETS) presets.append(el("button.cp-preset", { type: "button", title: c.toUpperCase(), "aria-label": `추천 색 ${c.toUpperCase()}`, "data-hex": c, style: { background: c },
    onclick: () => { [h, s, v] = rgbToHsv(hexToRgb(c)); sync({ wheelToo: true }); } }));
  const drawMine = () => {
    const list = customColors();
    mine.replaceChildren(...Array.from({ length: CUSTOM_MAX }, (_, k) => {
      const c = list[k];
      return c ? el("button.cp-slot.on", { type: "button", title: `${c.name} (누르면 이 색을 엽니다)`, "aria-label": c.name, style: { background: rgbToHex(c.base) },
        onclick: () => { [h, s, v] = rgbToHsv(c.base); sync({ wheelToo: true }); } }) : el("span.cp-slot", { "aria-hidden": "true" });
    }));
    count.textContent = `${list.length} / ${CUSTOM_MAX}`;
    note.textContent = list.length >= CUSTOM_MAX ? `내 색은 ${CUSTOM_MAX}개까지 저장합니다. 더하면 가장 먼저 넣은 색이 빠집니다.` : "더한 색은 색 줄 끝에 남습니다. 길게 누르거나 오른쪽 클릭하면 뺍니다.";
  };
  const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); };
  const onKey = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Enter" && !e.isComposing && document.activeElement !== cancel) { e.preventDefault(); e.stopPropagation(); add.click(); }
  };
  cancel.addEventListener("click", close);
  overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
  add.addEventListener("click", () => { const key = addCustomColor(current()); close(); if (key) onPicked(key); });
  document.addEventListener("keydown", onKey, true);
  document.body.append(overlay);
  drawMine();
  sync({ wheelToo: true });
  // 휴대폰은 글자 칸에 바로 들어가면 자판이 창을 가리므로 색 바퀴에 둔다
  wheelBox.focus({ preventScroll: true });
}

/** 색 줄 끝의 ＋ 단추. dot이면 단추 자체가 동그라미(분류 탭 툴바), 아니면 동그라미를 품은 단추(막대) */
export function addColorButton(onPicked, { dot = false, className = "swatch-btn" } = {}) {
  const title = "내 색 더하기 (색을 골라 색 줄에 저장)";
  const ring = el("span.swatch.swatch-add", { "aria-hidden": "true" });
  return el(`button.${dot ? "rb-swatch" : className}.add-color`, {
    type: "button", title, "aria-label": title,
    onmousedown: (e) => e.preventDefault(),
    onclick: (e) => { e.stopPropagation(); pickCustomColor(onPicked); },
  }, dot ? null : ring);
}

/** 내 색 단추에 ‘빼기’ 메뉴를 단다(오른쪽 클릭·길게 누르기) */
export function customColorMenu(btn, key, after) {
  if (!isCustom(key)) return btn;
  btn.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    popMenu(e, [{ label: `${colorByKey(key).name} 빼기`, run: () => { removeCustomColor(key); after?.(); } }]);
  });
  return btn;
}
