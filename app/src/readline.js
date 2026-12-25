// 줄 따라 읽기(1.39): 마우스가 있는 줄과 그 위아래 한 줄씩만 밝게 두고 나머지를 옅게 가린다.
// 띠의 가장자리는 늘 줄 사이에 놓는다(글자를 반으로 자르지 않게). 손가락으로 쓰는 기기는 오른쪽 손잡이를 끌어 옮긴다.
// 글을 고르고 누르는 데는 끼어들지 않는다.
import { el } from "./lib/util.js";

export class ReadLine {
  constructor(reader) {
    this.reader = reader;
    this.on = false;
    this.top = el("i.rl-top"); this.bottom = el("i.rl-bottom");
    this.grip = el("button.rl-grip", { type: "button", title: "띠를 끌어 옮깁니다", "aria-label": "줄 따라 읽기 띠 옮기기" });
    this.node = el("div.readline.hidden", {}, this.top, this.bottom, this.grip);
    this.rows = new Map(); // 쪽 → { key, list: [[top, bottom, left, right]] } 쪽 위 왼쪽에서 잰 화면 px
    reader.stage.append(this.node);
    const coarse = matchMedia("(pointer: coarse)");
    const touch = () => this.node.classList.toggle("touch", coarse.matches);
    touch(); coarse.addEventListener?.("change", touch);
    reader.stage.addEventListener("pointermove", (e) => { if (this.on && e.pointerType === "mouse") this.aim(e.clientX, e.clientY); }, { passive: true });
    let drag = null;
    this.grip.addEventListener("pointerdown", (e) => { drag = { id: e.pointerId, dy: (this.edge ? (this.edge[0] + this.edge[1]) / 2 : 0) - (e.clientY - this.stageTop()) }; this.grip.setPointerCapture(e.pointerId); e.preventDefault(); });
    this.grip.addEventListener("pointermove", (e) => { if (e.pointerId === drag?.id) this.aim(null, e.clientY + drag.dy); });
    for (const t of ["pointerup", "pointercancel"]) this.grip.addEventListener(t, () => { drag = null; });
    reader.container.addEventListener("scroll", () => { if (this.on && !this.later) this.later = setTimeout(() => { this.later = 0; this.aim(this.x, this.y); }, 60); }, { passive: true });
    new ResizeObserver(() => { if (this.on) this.aim(this.x, this.y); }).observe(reader.stage);
  }
  stageTop() { return this.reader.stage.getBoundingClientRect().top; }

  toggle(on = !this.on) {
    this.on = on;
    this.node.classList.toggle("hidden", !on);
    if (on) { const r = this.reader.stage.getBoundingClientRect(); this.edge = null; this.aim(this.x ?? null, this.y ?? r.top + r.height * 0.4); } else { cancelAnimationFrame(this.frame); this.frame = 0; }
    window.dispatchEvent(new CustomEvent("folane:readline", { detail: on }));
    return on;
  }

  /** 쪽의 글줄(같은 단의 조각을 이어 한 줄로). 배율이나 글자 층이 바뀌면 다시 잰다 */
  rowsOf(i, div) {
    const layer = div.querySelector(".textLayer");
    const key = `${div.clientWidth}|${layer?.childElementCount ?? 0}`;
    const had = this.rows.get(i);
    if (had?.key === key) return had.list;
    const p = div.getBoundingClientRect(), list = [];
    for (const s of layer?.children ?? []) {
      if (s.tagName !== "SPAN" || !s.textContent.trim()) continue;
      const r = s.getBoundingClientRect();
      if (r.height < 5 || r.height > 120 || !r.width) continue;
      const t = r.top - p.top, b = r.bottom - p.top, l = r.left - p.left, e = r.right - p.left;
      const row = list.find((o) => Math.min(o[1], b) - Math.max(o[0], t) > 0.55 * Math.min(o[1] - o[0], b - t) && l - o[3] < r.height * 1.8 && o[2] - e < r.height * 1.8);
      if (row) { row[0] = Math.min(row[0], t); row[1] = Math.max(row[1], b); row[2] = Math.min(row[2], l); row[3] = Math.max(row[3], e); } else list.push([t, b, l, e]);
    }
    list.sort((a, b) => a[0] - b[0]);
    this.rows.set(i, { key, list });
    return list;
  }

  /** 그 자리의 줄과 위아래 한 줄 → 띠의 위·아래(무대 기준). 글이 없는 곳은 높이를 어림한다 */
  band(x, y) {
    const box = this.reader.stage.getBoundingClientRect(), scale = this.reader.viewer?.currentScale || 1;
    for (const i of this.reader.visiblePages?.() ?? []) {
      const div = this.reader.viewer.getPageView(i)?.div, p = div?.getBoundingClientRect();
      if (!p || y < p.top || y > p.bottom) continue;
      const all = this.rowsOf(i, div).filter((r) => r[3] - r[2] > 24), at = y - p.top, px = x == null ? null : x - p.left;
      // 마우스가 있는 단의 줄만(다른 단은 줄 높이가 어긋난다). 손잡이로 옮길 때는 왼쪽 단
      const near = (r) => (px == null ? 0 : px < r[2] ? r[2] - px : px > r[3] ? px - r[3] : 0);
      const close = all.filter((r) => Math.abs((r[0] + r[1]) / 2 - at) < 90 * scale);
      const min = Math.min(...close.map(near));
      const lines = close.filter((r) => near(r) <= min + 12 * scale);
      if (!lines.length) break;
      let k = 0;
      lines.forEach((r, j) => { if (Math.abs((r[0] + r[1]) / 2 - at) < Math.abs((lines[k][0] + lines[k][1]) / 2 - at)) k = j; });
      const h = lines[k][1] - lines[k][0], a = lines[k - 1], b = lines[k + 1];
      const up = a && lines[k][0] - a[1] < h * 1.6 ? a : lines[k], down = b && b[0] - lines[k][1] < h * 1.6 ? b : lines[k];
      // 줄 사이 빈 곳의 가운데까지
      const gap = (one, two) => (one && two ? Math.max(1, Math.min(h * 0.5, (two[0] - one[1]) / 2)) : h * 0.3);
      const before = lines[lines.indexOf(up) - 1], after = lines[lines.indexOf(down) + 1];
      return [p.top - box.top + up[0] - gap(before, up), p.top - box.top + down[1] + gap(down, after)];
    }
    const half = 30 * scale;
    return [y - box.top - half, y - box.top + half];
  }

  aim(x, y) {
    const box = this.reader.stage.getBoundingClientRect();
    this.x = x ?? null;
    this.y = Math.max(box.top, Math.min(box.bottom, y ?? box.top + box.height * 0.4));
    this.want = this.band(this.x, this.y);
    if (this.frame) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = () => {
      this.frame = 0;
      if (!this.on) return;
      const w = this.want, e = this.edge;
      this.edge = !e || calm ? [...w] : [e[0] + (w[0] - e[0]) * 0.28, e[1] + (w[1] - e[1]) * 0.28];
      const done = Math.abs(w[0] - this.edge[0]) < 0.4 && Math.abs(w[1] - this.edge[1]) < 0.4;
      if (done) this.edge = [...w];
      this.top.style.height = `${Math.max(0, this.edge[0])}px`;
      this.bottom.style.top = `${this.edge[1]}px`;
      this.grip.style.top = `${(this.edge[0] + this.edge[1]) / 2}px`;
      if (!done) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }
}
