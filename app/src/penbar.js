// 펜 굵기 고르기: 단계 단추(짧은 선이 실제 굵기) + 세밀하게 고르는 막대 + 지금 굵기.
// 펜을 고르면 문서 위쪽에 펜 막대(색 + 굵기)가 뜬다. 맥판 PenBar.swift와 같은 구성.
import { el, iconEl, store, save } from "./lib/util.js";
import { COLORS, PEN, colorByKey, inkColor, css } from "./lib/colors.js";
import { addColorButton, customColorMenu } from "./colorpick.js";

/** 단계 단추 줄. onPick(굵기) */
export function widthButtons(current, rgb, onPick) {
  return el("div.width-btns", {}, PEN.presets.map((w) => {
    const on = current != null && Math.abs(current - w) < 0.05;
    const h = PEN.sample(w);
    return el(`button.width-btn${on ? ".on" : ""}`, { type: "button", title: `굵기 ${PEN.label(w)}`, "aria-label": `굵기 ${PEN.label(w)}`, onclick: () => onPick(w) },
      el("span.line", { style: { height: `${h}px`, borderRadius: `${h / 2}px`, background: css(rgb) } }));
  }));
}

/** 단계 단추 + 막대 + 숫자 */
export function widthControl(reader) {
  const rgb = inkColor(colorByKey(reader.colorKey));
  const label = el("span.width-label", { text: PEN.label(reader.penWidth) });
  const slider = el("input.width-slider", { type: "range", min: "0", max: "1000", step: "1", value: String(Math.round(PEN.positionOf(reader.penWidth) * 1000)),
    title: "굵기를 세밀하게 (0.3~20pt) · [ ] 키로 한 단계씩", "aria-label": "펜 굵기" });
  slider.addEventListener("input", () => {
    const w = PEN.widthAt(Number(slider.value) / 1000);
    label.textContent = PEN.label(w);
    reader.setPenWidth(w, { quiet: true });
  });
  slider.addEventListener("change", () => reader.setPenWidth(PEN.widthAt(Number(slider.value) / 1000)));
  return el("div.width-control", {}, widthButtons(reader.penWidth, rgb, (w) => reader.setPenWidth(w)), slider, label);
}

/**
 * 색 줄(1.38.9, 사용자 “나만의 색을 더하면 붓 크기가 옆으로 밀려 가려짐, 어떤 기기에서든 붓 크기는 보여야”).
 * 색이 많아지면 색 줄만 옆으로 밀리고(양 끝이 흐려져 더 있음을 알린다) 굵기 조절은 늘 제자리에 남는다.
 * 지금 색은 줄 안에서 보이는 자리로 굴려 둔다.
 */
export function colorStrip(children, cls = "") {
  const strip = el(`div.swatch-strip${cls}`, { role: "group", "aria-label": "색" }, ...children);
  const edges = () => {
    const max = strip.scrollWidth - strip.clientWidth;
    strip.classList.toggle("more-left", strip.scrollLeft > 2);
    strip.classList.toggle("more-right", max - strip.scrollLeft > 2);
  };
  strip.addEventListener("scroll", edges, { passive: true });
  // 마우스 휠(세로)로도 옆으로 넘긴다
  strip.addEventListener("wheel", (e) => {
    if (strip.scrollWidth <= strip.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    strip.scrollLeft += e.deltaY; e.preventDefault();
  }, { passive: false });
  new ResizeObserver(edges).observe(strip);
  requestAnimationFrame(() => {
    const on = strip.querySelector(".on, [aria-pressed='true']")?.closest("button") ?? strip.querySelector(".on");
    if (on && strip.scrollWidth > strip.clientWidth) {
      const a = on.offsetLeft - strip.offsetLeft, b = a + on.offsetWidth;
      if (a < strip.scrollLeft || b > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = a - (strip.clientWidth - on.offsetWidth) / 2;
    }
    edges();
  });
  return strip;
}

/**
 * 펜·지우개 막대 접기(1.26.8, 사용자 요청 “펜 버튼 누르면 색·굵기 창이 안 뜨게, 최소화 단추로”).
 * 접으면 지금 색 점(지우개는 아이콘)과 펼치기 단추만 남는다. 접은 상태는 기억한다.
 */
function minimized() { return store("toolBarMin", false) === true; }
function setMinimized(on, bar) { save("toolBarMin", !!on); bar.reader.penBar?.render(); bar.reader.eraserBar?.render(); }
function collapseBtn(bar) {
  return el("button.bar-fold", { type: "button", title: "막대 접기", "aria-label": "막대 접기", onclick: () => setMinimized(true, bar) }, iconEl("chevronDown", "up"));
}
function foldedBar(bar, lead, label) {
  bar.node.classList.add("folded");
  bar.node.replaceChildren(el("button.bar-unfold", { type: "button", title: `${label} 펼치기`, "aria-label": `${label} 펼치기`, onclick: () => setMinimized(false, bar) }, lead, iconEl("chevronDown")));
}

export class PenBar {
  constructor(reader, parent) {
    this.reader = reader;
    this.node = el("div.penbar.flyout.hidden", { onmousedown: (e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); } });
    parent.append(this.node);
  }

  render() {
    const r = this.reader;
    const show = r.tool === "pen";
    this.node.classList.toggle("hidden", !show);
    if (!show) return;
    if (minimized() && !this.node.classList.contains("in-ribbon")) return foldedBar(this, el("span.swatch.on", { style: { background: css(inkColor(colorByKey(r.colorKey))) } }), "색·굵기 막대");
    this.node.classList.remove("folded");
    const colors = COLORS.map((c) => customColorMenu(el(`button.swatch-btn`, { type: "button", title: `${c.name} 펜`, "aria-label": `${c.name} 펜`, onclick: () => r.setColorKey(c.key) },
      el(`span.swatch${c.key === r.colorKey ? ".on" : ""}`, { style: { background: css(inkColor(c)) } })), c.key, () => r.setColorKey(r.colorKey)));
    colors.push(addColorButton((key) => r.setColorKey(key)));
    this.node.replaceChildren(iconEl("pen"), colorStrip(colors), el("span.sep"), widthControl(r), collapseBtn(this));
  }
}

/**
 * 지우개 막대(1.21.20, 사용자 요청 “지우개 안에 한 획을 한 번에 지우는 것도 고르게”, “S펜은 삼성 노트와 같게”).
 * 삼성 노트 지우개처럼: 영역 지우기(지나간 자리만) ↔ 획 지우기(닿은 획 하나를 통째로), 크기, 이 쪽 필기 모두 지우기.
 * S펜 옆 단추를 누른 채 쓰는 지우개도 여기서 고른 방식·크기를 따른다.
 */
export class EraserBar {
  constructor(reader, parent) {
    this.reader = reader;
    this.node = el("div.penbar.eraserbar.flyout.hidden", { onmousedown: (e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); } });
    parent.append(this.node);
  }

  render() {
    const r = this.reader;
    const show = r.tool === "eraser";
    this.node.classList.toggle("hidden", !show);
    if (!show) return;
    if (minimized() && !this.node.classList.contains("in-ribbon")) return foldedBar(this, iconEl("eraser"), "지우개 막대");
    this.node.classList.remove("folded");
    // 영역·획(1.38.9 다시 그림, 사용자 “영역과 획 버튼 디자인도 다시”): 회색 바탕 위 흰 손잡이가 고른 쪽으로 미끄러진다
    const seg = el("div.seg.erase-seg", { role: "radiogroup", "aria-label": "지우는 방식", "data-on": r.eraserMode === "stroke" ? "stroke" : "area" });
    const mode = (key, text, title) => el(`button.seg-btn${r.eraserMode === key ? ".on" : ""}`, { type: "button", role: "radio", title, "aria-checked": String(r.eraserMode === key),
      onclick: () => { if (r.eraserMode === key) return; seg.dataset.on = key; for (const b of seg.querySelectorAll(".seg-btn")) { const on = b === btns[key]; b.classList.toggle("on", on); b.setAttribute("aria-checked", String(on)); } r.setEraserMode(key, { keepBar: true }); } },
      el("span", { text }));
    const btns = { area: mode("area", "영역", "영역 지우기 · 지우개가 지나간 자리만 지웁니다"), stroke: mode("stroke", "획", "획 지우기 · 닿은 획 하나를 통째로 지웁니다") };
    seg.append(el("span.seg-thumb", { "aria-hidden": "true" }), btns.area, btns.stroke);
    const size = el("input.width-slider", { type: "range", min: "0.5", max: "3", step: "0.1", value: String(r.eraserScale), title: "지우개 크기", "aria-label": "지우개 크기" });
    size.addEventListener("input", () => r.setEraserScale(Number(size.value), { quiet: true }));
    size.addEventListener("change", () => r.setEraserScale(Number(size.value)));
    this.node.replaceChildren(iconEl("eraser"),
      seg,
      el("span.sep"), size,
      el("span.sep"), el("button.btn.small.erase-all", { type: "button", title: "지금 보는 쪽의 펜 필기를 모두 지웁니다(되돌리기로 살립니다)", "aria-label": "이 쪽 필기 모두 지우기", onclick: () => r.clearPageInk() },
        el("span.long", { text: "이 쪽 필기 모두 지우기" }), el("span.short", { text: "모두 지우기" })),
      collapseBtn(this));
  }
}
