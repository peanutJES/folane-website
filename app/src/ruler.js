// 끌어서 옮기고 양 끝 손잡이로 돌리는 자. 가장자리 바로 바깥에서 펜을 대면 자를 따라 곧게 그어진다.
// 좌표는 PDF 영역(stage) 왼쪽 위가 원점인 화면 좌표다. 맥판 RulerState와 같은 계산.
import { el, iconEl } from "./lib/util.js";

export class Ruler {
  constructor(reader, layer) {
    this.reader = reader;
    this.layer = layer;
    this.visible = false;
    this.state = { cx: 0, cy: 0, angle: 0, length: 700, thickness: 64, placed: false };
    this.node = null;
  }

  toggle(force) {
    this.visible = force ?? !this.visible;
    if (this.visible && !this.state.placed) {
      const r = this.reader.stage.getBoundingClientRect();
      this.state.length = Math.min(720, Math.max(320, r.width - 80));
      this.state.cx = r.width / 2;
      this.state.cy = r.height * 0.62;
      this.state.placed = true;
    }
    this.render();
    this.reader.refreshChrome();
  }

  get axis() {
    const a = this.state.angle * Math.PI / 180;
    return [Math.cos(a), Math.sin(a)];
  }

  get normal() {
    const a = this.state.angle * Math.PI / 180;
    return [-Math.sin(a), Math.cos(a)];
  }

  /** 점이 긴 가장자리 바로 바깥(가까이)에 있으면 그 가장자리를 따라가는 선 */
  edgeNear(x, y, inset = 2, tolerance = 26) {
    if (!this.visible) return null;
    const { cx, cy, length, thickness } = this.state;
    const [ax, ay] = this.axis, [nx, ny] = this.normal;
    const dx = x - cx, dy = y - cy;
    const along = dx * ax + dy * ay;
    const across = dx * nx + dy * ny;
    const half = thickness / 2;
    if (Math.abs(along) > length / 2 + 10) return null;
    if (Math.abs(across) < half - 8 || Math.abs(across) > half + tolerance) return null;
    const side = across > 0 ? 1 : -1;
    const offset = side * (half + inset);
    return { origin: [cx + nx * offset, cy + ny * offset], axis: [ax, ay] };
  }

  static snapAngle(deg) {
    let a = deg % 360;
    if (a > 180) a -= 360;
    if (a <= -180) a += 360;
    const nearest = Math.round(a / 45) * 45;
    return Math.abs(a - nearest) < 2.5 ? nearest : a;
  }

  render() {
    if (!this.visible) { this.node?.remove(); this.node = null; return; }
    const { cx, cy, angle, length, thickness } = this.state;
    if (!this.node) this.build();
    Object.assign(this.node.style, {
      width: `${length}px`, height: `${thickness}px`,
      left: `${cx - length / 2}px`, top: `${cy - thickness / 2}px`,
      transform: `rotate(${angle}deg)`,
    });
    this.angleLabel.textContent = `${Math.round(angle)}°`;
    this.drawTicks();
  }

  build() {
    this.body = el("div.body", { title: "끌어서 옮기기 · 양 끝 동그라미로 돌리기 · 두 번 누르면 0°" });
    this.ticks = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.angleLabel = el("div.angle");
    const knobs = [-1, 1].map((side) => {
      const k = el("div.knob", { title: "끌어서 자 돌리기" }, iconEl("rotate"));
      k.style[side < 0 ? "left" : "right"] = "8px";
      k.addEventListener("pointerdown", (e) => this.rotateDrag(e, side));
      return k;
    });
    this.node = el("div.ruler", {}, this.body, ...knobs, this.angleLabel);
    this.node.prepend(this.ticks);
    this.body.after(this.ticks);
    this.body.addEventListener("pointerdown", (e) => this.moveDrag(e));
    this.body.addEventListener("dblclick", () => { this.state.angle = 0; this.render(); });
    this.layer.append(this.node);
  }

  drawTicks() {
    const { length, thickness } = this.state;
    const mm = this.reader.viewer.currentScale * 96 / 25.4;
    let every = 1;
    while (mm * every < 4) every *= 2;
    const inset = 10;
    const count = Math.floor((length - inset * 2) / mm);
    let d = "";
    let labels = "";
    for (let i = 0; i <= count; i += every) {
      const x = inset + i * mm;
      const len = i % 10 === 0 ? 14 : i % 5 === 0 ? 9 : 5;
      d += `M${x.toFixed(1)} 0V${len}M${x.toFixed(1)} ${thickness}V${thickness - len}`;
      if (i % 10 === 0 && i > 0) labels += `<text x="${x.toFixed(1)}" y="26" font-size="9" text-anchor="middle" fill="currentColor" opacity="0.65">${i / 10}</text>`;
    }
    this.ticks.setAttribute("viewBox", `0 0 ${length} ${thickness}`);
    this.ticks.innerHTML = `<path d="${d}" stroke="currentColor" stroke-opacity="0.5" stroke-width="1" fill="none"/>${labels}`;
  }

  moveDrag(e) {
    e.preventDefault();
    const start = [e.clientX, e.clientY];
    const origin = [this.state.cx, this.state.cy];
    const move = (ev) => {
      this.state.cx = origin[0] + ev.clientX - start[0];
      this.state.cy = origin[1] + ev.clientY - start[1];
      this.render();
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  rotateDrag(e, side) {
    e.preventDefault();
    e.stopPropagation();
    const stage = this.reader.stage.getBoundingClientRect();
    const move = (ev) => {
      let deg = Math.atan2(ev.clientY - stage.top - this.state.cy, ev.clientX - stage.left - this.state.cx) * 180 / Math.PI;
      if (side < 0) deg += 180;
      this.state.angle = Ruler.snapAngle(deg);
      this.render();
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }
}
