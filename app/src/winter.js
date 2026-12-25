// 겨울 테마(1.39, 사용자 “매년 12월~1월에는 눈 내리는 겨울 테마가 자동으로, 잔잔하게, 아이콘에 눈이 쌓이고 라이브러리에 눈이 온다”)
// ① 눈은 글 뒤(라이브러리·시작 화면)나 쪽 바깥(문서 화면)에만 내린다. 글과 단추 위에는 그리지 않는다.
// ② 아이콘의 눈은 그 아이콘 그림의 윗선 모양을 읽어 그 위에 얹는다. 마우스를 올리면 떨어지고 다시 쌓인다.
// ③ 끄기는 화면마다 따로이고 이번 겨울 동안만 간다. 다음 12월이면 다시 켜진다.
// 명세: scripts/specs/1.39-winter-study.md
import { store, save } from "./lib/util.js";

const DAY_CHECK = 30 * 60 * 1000;
const media = (q) => window.matchMedia?.(q);
const reduced = () => !!media("(prefers-reduced-motion: reduce)")?.matches;
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : !!media("(prefers-color-scheme: dark)")?.matches; };

/** 이 날짜가 든 겨울 철: 12월이면 그해, 1월이면 앞 해("2026"), 아니면 null */
export function seasonOf(now = new Date()) {
  const m = now.getMonth();
  return m === 11 ? String(now.getFullYear()) : m === 0 ? String(now.getFullYear() - 1) : null;
}
/** 지금 겨울 테마 철인지(점검용 덮어쓰기 yeobaek.winterTest) */
export function season() {
  const t = store("winterTest", null);
  if (t === "off") return null;
  return seasonOf() ?? (t === "on" ? "test" : null);
}
/** place: "library"(라이브러리·시작 화면) | "reader"(문서 화면) */
export function winterOn(place) {
  const s = season();
  return !!s && store("winterOff", {})?.[place] !== s;
}
export function setWinter(place, on) {
  const s = season();
  if (!s) return;
  const off = { ...(store("winterOff", {}) ?? {}) };
  if (on) delete off[place]; else off[place] = s;
  save("winterOff", off);
  scenes.forEach((x) => x.refresh());
  window.dispatchEvent(new CustomEvent("folane:winter", { detail: { place, on } }));
}

const scenes = new Set();

// ---------- 내리는 눈 ----------

/** 눈송이 그림(밝은 화면·어두운 화면 하나씩). 밝은 바탕에서는 둘레에 옅은 푸른 그늘을 둘러야 하얀 눈이 보인다 */
const sprites = {};
function sprite(dark) {
  const k = dark ? "dark" : "light";
  if (sprites[k]) return sprites[k];
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const g = c.getContext("2d");
  const ball = (r0, stops) => { const r = g.createRadialGradient(24, 24, 0, 24, 24, r0); for (const [p, color] of stops) r.addColorStop(p, color); g.fillStyle = r; g.fillRect(0, 0, 48, 48); };
  if (!dark) ball(24, [[0, "rgba(112,146,190,.5)"], [0.55, "rgba(112,146,190,.3)"], [0.8, "rgba(112,146,190,.09)"], [1, "rgba(112,146,190,0)"]]);
  ball(dark ? 22 : 18, [[0, "rgba(255,255,255,1)"], [0.6, "rgba(255,255,255,.96)"], [1, "rgba(255,255,255,0)"]]);
  return (sprites[k] = c);
}

class Snowfall {
  /** host: 눈을 깔 자리(position이 있는 요소). drift: 아래쪽에 쌓이는 둔덕 높이(px, 0이면 없음) */
  constructor(host, { density = 1 / 13000, max = 110, drift = 0 } = {}) {
    this.host = host;
    this.density = density;
    this.max = max;
    this.driftMax = drift;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "winter-sky";
    this.canvas.setAttribute("aria-hidden", "true");
    host.prepend(this.canvas);
    this.g = this.canvas.getContext("2d");
    this.flakes = [];
    this.born = performance.now();
    this.alpha = 0;
    this.goal = 1;
    this.last = 0;
    this.frame = 0;
    this.seed = Math.random() * 1000;
    this.sizer = new ResizeObserver(() => this.resize());
    this.sizer.observe(host);
    this.resize();
  }

  resize() {
    const w = Math.round(this.host.clientWidth), h = Math.round(this.host.clientHeight);
    if (!w || !h) { this.w = 0; return; } // 접혀 숨은 칸
    // 눈송이는 부드러워서 화면 배율을 1.5까지만 써도 충분하다(전기 아끼기)
    const k = Math.min(1.5, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(w * k);
    this.canvas.height = Math.round(h * k);
    this.g.setTransform(k, 0, 0, k, 0, 0);
    this.w = w; this.h = h;
    const want = reduced() ? 0 : Math.min(this.max, Math.round(w * h * this.density));
    while (this.flakes.length > want) this.flakes.pop();
    while (this.flakes.length < want) this.flakes.push(this.flake(true));
    this.draw();
    this.start();
  }

  flake(anywhere) {
    const z = Math.random() ** 1.6; // 0 = 멀리(작고 느림), 1 = 가까이
    return {
      x: Math.random() * this.w, y: anywhere ? Math.random() * this.h : -8 - Math.random() * 40,
      r: 0.9 + z * 1.9, v: 13 + z * 20, a: 0.55 + z * 0.4,
      sway: 5 + Math.random() * 9, f: 0.5 + Math.random() * 0.6, p: Math.random() * 6.28,
    };
  }

  /** 둔덕 높이(0~1): 두 물결을 섞어 자연스럽게 */
  bank(x) {
    const s = this.seed;
    return 0.56 + 0.26 * Math.sin(x / 168 + s) + 0.18 * Math.sin(x / 61 + s * 2.3);
  }

  draw() {
    const { g, w, h } = this;
    if (!w) return;
    g.clearRect(0, 0, w, h);
    const dark = isDark(), s = sprite(dark), dim = dark ? 0.62 : 1; // 어두운 화면에서는 흰 글 뒤로 지나가므로 옅게
    for (const f of this.flakes) {
      const d = f.r * 4.4;
      g.globalAlpha = f.a * this.alpha * dim;
      g.drawImage(s, f.x - d / 2 + Math.sin(f.p) * f.sway, f.y - d / 2, d, d);
    }
    g.globalAlpha = 1;
    if (this.driftMax) this.drawDrift();
  }

  /** 둔덕은 따로 그려 두고 그대로 얹는다. 그늘(shadowBlur)을 매번 그리면 눈송이 전부보다 비싸다. 자란 만큼 달라질 때만 다시 그린다 */
  drawDrift() {
    const age = (performance.now() - this.born) / 1000, grow = Math.round((reduced() ? 0.8 : 0.3 + 0.7 * (1 - Math.exp(-age / 80))) * 200) / 200;
    const { w, h } = this, tall = this.driftMax + 14, k = this.canvas.width / w, key = `${w}|${k}|${grow}|${isDark()}`;
    if (this.bankKey !== key) {
      this.bankKey = key;
      const c = (this.bankPic ??= document.createElement("canvas"));
      c.width = Math.round(w * k); c.height = Math.round(tall * k);
      const g = c.getContext("2d");
      g.setTransform(k, 0, 0, k, 0, 0);
      this.paintDrift(g, w, tall, grow);
    }
    this.g.drawImage(this.bankPic, 0, h - tall, w, tall);
  }
  paintDrift(g, w, h, grow) {
    const top = (x) => h - this.driftMax * grow * this.bank(x);
    g.beginPath();
    g.moveTo(0, h);
    g.lineTo(0, top(0));
    for (let x = 24; x <= w + 24; x += 24) { const a = x - 12; g.quadraticCurveTo(a, top(a), x, top(x)); }
    g.lineTo(w, h);
    g.closePath();
    const dark = isDark();
    const fill = g.createLinearGradient(0, h - this.driftMax, 0, h);
    fill.addColorStop(0, dark ? "rgba(214,228,246,.30)" : "rgba(255,255,255,.98)");
    fill.addColorStop(1, dark ? "rgba(170,192,222,.16)" : "rgba(247,250,254,.94)");
    g.shadowColor = dark ? "rgba(0,0,0,.25)" : "rgba(108,142,184,.22)";
    g.shadowBlur = 10;
    g.shadowOffsetY = -1;
    g.fillStyle = fill;
    g.fill();
  }

  tick(now) {
    this.frame = 0;
    if (!this.w) return;
    const dt = Math.min(0.1, (now - this.last) / 1000);
    if (dt < 0.03) { this.frame = requestAnimationFrame((t) => this.tick(t)); return; } // 1초에 30번이면 넉넉하다
    this.last = now;
    this.alpha += Math.sign(this.goal - this.alpha) * Math.min(Math.abs(this.goal - this.alpha), dt * 0.9);
    for (const f of this.flakes) {
      f.y += f.v * dt;
      f.p += f.f * dt;
      if (f.y > this.h + 6) Object.assign(f, this.flake(false));
    }
    this.draw();
    if (this.goal === 0 && this.alpha <= 0) return; // 다 사그라들면 멈춘다
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  start() {
    this.goal = 1;
    if (!this.w) return;
    if (this.frame || reduced()) { if (reduced()) { this.alpha = 1; this.draw(); } return; }
    this.last = performance.now();
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }
  /** 눈이 천천히 그친다(창을 안 보거나 오래 가만히 있을 때) */
  rest() { this.goal = 0; }

  remove() { cancelAnimationFrame(this.frame); this.sizer.disconnect(); this.canvas.remove(); }
}

// ---------- 아이콘에 쌓이는 눈 ----------

/** 그림의 윗선: 0.5px 칸마다 처음 칠해진 높이(px). 비어 있으면 Infinity */
const outlines = new Map();
function outlineOf(node, w, h) {
  const img = node.tagName === "IMG" ? node : node.querySelector("img");
  const svg = img ? null : node.querySelector("svg");
  if (!img && !svg) return Promise.resolve(null);
  const key = `${img ? img.getAttribute("src") : svg.innerHTML}|${w}x${h}`;
  if (!outlines.has(key)) {
    outlines.set(key, (async () => {
      const pic = new Image();
      if (img) pic.src = img.src;
      else {
        const copy = svg.cloneNode(true);
        copy.setAttribute("width", w * 2); copy.setAttribute("height", h * 2);
        copy.setAttribute("color", "#000");
        if (!copy.getAttribute("xmlns")) copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        pic.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
      }
      await pic.decode();
      const c = document.createElement("canvas");
      c.width = w * 2; c.height = h * 2;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(pic, 0, 0, w * 2, h * 2);
      const data = g.getImageData(0, 0, w * 2, h * 2).data;
      const top = new Float32Array(w * 2).fill(Infinity);
      for (let x = 0; x < w * 2; x++) for (let y = 0; y < h * 2; y++) if (data[(y * w * 2 + x) * 4 + 3] > 90) { top[x] = y / 2; break; }
      return top;
    })().catch(() => null));
  }
  return outlines.get(key);
}
/** 둥근 네모(단추)의 윗선 */
function pillOutline(w, r) {
  const n = Math.round(w * 2), top = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / 2, d = Math.min(x, w - x);
    top[i] = d >= r ? 0 : r - Math.sqrt(Math.max(0, r * r - (r - d) ** 2));
  }
  return top;
}

/** 윗선에서 눈이 앉을 수 있는 자리와 두께 비율(0~1): 너무 낮은 데·가파른 데·끝에는 얇게 */
function seat(top, h, seed) {
  const n = top.length;
  const min = Math.min(...top);
  const w = new Float32Array(n);
  if (!Number.isFinite(min)) return w;
  for (let i = 0; i < n; i++) if (top[i] <= min + h * 0.44) w[i] = 1;
  // 가파른 곳에는 덜 앉는다
  for (let i = 0; i < n; i++) {
    if (!w[i]) continue;
    const a = top[Math.max(0, i - 2)], b = top[Math.min(n - 1, i + 2)];
    const slope = Number.isFinite(a) && Number.isFinite(b) ? Math.abs(b - a) / 2 : 1.4;
    w[i] *= Math.max(0, 1 - slope / 2.4);
  }
  // 이어진 자리마다 양 끝을 둥글게, 너무 좁은 자리는 비운다
  for (let i = 0; i < n;) {
    if (!w[i]) { i++; continue; }
    let j = i;
    while (j < n && w[j]) j++;
    const len = j - i;
    for (let k = i; k < j; k++) {
      const edge = Math.min(k - i + 0.5, j - k - 0.5) / Math.min(9, Math.max(3, len / 2.4));
      // k는 반 px 칸: 물결은 20~70px에 한 번쯤이라야 눈처럼 보인다(촘촘하면 레이스가 된다)
      w[k] = len < 5 ? 0 : w[k] * Math.sqrt(Math.min(1, edge)) * (0.8 + 0.13 * Math.sin(k / 21 + seed) + 0.07 * Math.sin(k / 8.3 + seed * 2.1));
    }
    i = j;
  }
  return w;
}

const GROW_TICK = 1100;
class SnowCaps {
  /** rules: [{ sel, max, pill?, hover? }] — sel에 맞는 요소마다 눈을 얹는다. pill이면 단추 모양 윗선, 아니면 안의 그림 윗선 */
  constructor(root, rules) {
    this.root = root;
    this.rules = rules;
    this.caps = new Map();
    this.watch = new MutationObserver((list) => { if (list.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && !n.classList?.contains("snowcap")))) this.scanSoon(); });
    this.watch.observe(root, { childList: true, subtree: true });
    this.timer = setInterval(() => this.grow(), GROW_TICK);
    this.over = (e) => this.brush(e.target);
    root.addEventListener("pointerover", this.over, { passive: true });
    this.scan();
  }

  scanSoon() { clearTimeout(this.soon); this.soon = setTimeout(() => this.scan(), 90); }

  scan() {
    for (const [node, cap] of this.caps) if (!node.isConnected) { cap.canvas.remove(); this.caps.delete(node); }
    for (const rule of this.rules) {
      for (const node of this.root.querySelectorAll(rule.sel)) {
        if (this.caps.has(node) || this.caps.size > 90) continue;
        this.attach(node, rule);
      }
    }
  }

  async attach(node, rule) {
    const box = node.getBoundingClientRect();
    const w = Math.round(node.offsetWidth || box.width), h = Math.round(node.offsetHeight || box.height);
    if (w < 10 || h < 10) return;
    const cap = { node, rule, w, h, g: 0.42 + Math.random() * 0.14, drawn: -1, wait: 0, seed: Math.random() * 6, canvas: document.createElement("canvas") };
    this.caps.set(node, cap);
    const r = rule.pill ? Math.min(h / 2, parseFloat(getComputedStyle(node).borderTopLeftRadius) || 0) : 0;
    const top = rule.pill ? pillOutline(w, r) : await outlineOf(node, w, h);
    if (!top || !node.isConnected || !this.caps.has(node)) { this.caps.delete(node); return; }
    cap.top = top;
    cap.seat = seat(top, rule.pill ? Math.max(8, r * 0.9) : h, cap.seed);
    cap.pad = Math.ceil(rule.max) + 2;
    const c = cap.canvas, k = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
    const deep = Math.min(h, rule.pill ? Math.max(8, r) : h * 0.6);
    c.className = "snowcap";
    c.setAttribute("aria-hidden", "true");
    c.width = (w + 4) * k; c.height = Math.round((cap.pad + deep) * k);
    c.style.width = `${w + 4}px`; c.style.height = `${c.height / k}px`;
    // 테두리(border) 안쪽을 기준으로 놓이므로 테두리만큼 바깥으로
    c.style.left = `${-2 - node.clientLeft}px`; c.style.top = `${-cap.pad - node.clientTop}px`;
    cap.k = k;
    if (getComputedStyle(node).position === "static") node.classList.add("snow-host");
    node.append(c);
    this.paint(cap);
  }

  paint(cap) {
    const { canvas: c, k, top, seat: s, pad, rule } = cap;
    const g = c.getContext("2d");
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, c.width, c.height);
    cap.drawn = cap.g;
    const n = top.length, dark = isDark();
    for (let i = 0; i < n;) {
      if (s[i] < 0.02) { i++; continue; }
      let j = i;
      while (j < n && s[j] >= 0.02) j++;
      if (j - i >= 4) {
        const X = (q) => 2 + (q + 0.5) / 2, B = (q) => pad + top[q];
        const H = (q) => rule.max * cap.g * s[q];
        g.beginPath();
        g.moveTo(X(i) - 0.6, B(i) + 0.9);
        // 윗면(두 칸씩 건너 부드럽게)
        for (let q = i; q < j; q += 2) { const m = Math.min(j - 1, q + 1); g.quadraticCurveTo(X(q), B(q) - H(q), (X(q) + X(m)) / 2, (B(q) - H(q) + B(m) - H(m)) / 2); }
        g.lineTo(X(j - 1) + 0.6, B(j - 1) + 0.9);
        // 아랫면: 아이콘 윗선을 살짝 덮는다
        for (let q = j - 1; q >= i; q -= 2) g.lineTo(X(q), B(q) + 0.8 + rule.max * 0.07 * (1 + Math.sin(q / 13 + cap.seed)) * s[q]);
        g.closePath();
        const mid = pad + Math.min(...top.slice(i, j));
        const f = g.createLinearGradient(0, mid - rule.max, 0, mid + 1.4);
        f.addColorStop(0, "#ffffff");
        f.addColorStop(0.55, dark ? "#f1f6fd" : "#fbfdff");
        f.addColorStop(1, dark ? "#c3d3e8" : "#d5e3f3");
        g.save();
        g.shadowColor = dark ? "rgba(0,0,0,.45)" : "rgba(78,112,154,.5)";
        g.shadowBlur = 1.6 * k;
        g.shadowOffsetY = 0.35 * k;
        g.fillStyle = f;
        g.fill();
        g.restore();
      }
      i = j;
    }
  }

  /** 조금씩 더 쌓인다(다 쌓이는 데 약 2분) */
  grow() {
    if (document.hidden) return;
    for (const cap of this.caps.values()) {
      if (!cap.seat || cap.falling) continue;
      if (cap.wait > 0) { cap.wait -= GROW_TICK; continue; }
      cap.g += (1 - cap.g) * (reduced() ? 1 : GROW_TICK / 42000);
      if ((cap.g - cap.drawn) * cap.rule.max >= 0.1 || (cap.g > 0.99 && cap.drawn < 0.985)) this.paint(cap);
    }
  }

  /** 마우스를 올리거나 누르면 그 단추·줄의 눈이 스르르 떨어진다 */
  brush(target) {
    if (reduced() || !target?.closest) return;
    const host = target.closest("button, .lib-file, .lib-place, .recent, .ws-choice, .appicon-wrap, [role=button]");
    if (!host) return;
    for (const cap of this.caps.values()) {
      if (cap.falling || !cap.seat || cap.g < 0.12 || !(host === cap.node || host.contains(cap.node))) continue;
      cap.falling = true;
      cap.canvas.classList.add("fall");
      setTimeout(() => {
        cap.g = 0; cap.wait = 5000 + Math.random() * 5000; cap.falling = false;
        cap.canvas.getContext("2d").clearRect(0, 0, 9999, 9999);
        cap.drawn = 0;
        cap.canvas.classList.remove("fall");
      }, 620);
    }
  }

  remove() {
    this.watch.disconnect();
    clearInterval(this.timer); clearTimeout(this.soon);
    this.root.removeEventListener("pointerover", this.over);
    for (const [node, cap] of this.caps) { cap.canvas.remove(); node.classList.remove("snow-host"); }
    this.caps.clear();
  }
}

// ---------- 화면마다 ----------

const LIBRARY_CAPS = [
  { sel: ".appicon-wrap", max: 11 },
  { sel: ".lib-file > .icon", max: 5 },
  { sel: ".lib-place > .icon", max: 2.7 },
  { sel: ".lib-empty > .icon", max: 5 },
  { sel: ".welcome .btn, .lib-home .btn, .lib-head > .btn", max: 4.6, pill: true },
  { sel: ".welcome .recent > .icon", max: 4.4 },
  { sel: ".toolbar:not(.ribbon) .icon-btn > .icon", max: 3 },
];
const READER_CAPS = [
  { sel: ".rb-tools .rb-btn > .icon, .rb-quick .rb-btn > .icon", max: 3.2 },
  { sel: ".rb-top > .icon-btn > .icon", max: 3 },
  { sel: ".ai-pill", max: 4, pill: true },
  { sel: ".side-library > .icon", max: 3 },
];

/**
 * 화면에 겨울을 입힌다. place: "library" | "reader"
 * hosts: 눈을 깔 자리와 설정 [[요소, { density, max, drift }]] — 문서 화면은 쪽 둘레(.stage)와 메모 칸(.rail) 두 곳
 */
export function startWinter(place, { hosts = () => [[document.body, { drift: 30 }]], root = () => document.getElementById("app") } = {}) {
  const de = document.documentElement;
  const scene = {
    place, sky: null, caps: null,
    each(fn) { for (const s of scene.sky ?? []) fn(s); },
    refresh() {
      const on = winterOn(place);
      de.classList.toggle("winter", on);
      de.classList.toggle(`winter-${place}`, on);
      if (on && !scene.sky) {
        scene.sky = hosts().filter(([n]) => n).map(([n, o]) => new Snowfall(n, o));
        const r = root();
        if (r) scene.caps = new SnowCaps(r, place === "reader" ? READER_CAPS : LIBRARY_CAPS);
      } else if (!on && scene.sky) {
        scene.each((x) => x.remove()); scene.caps?.remove();
        scene.sky = scene.caps = null;
      }
      favicon(on);
    },
  };
  scenes.add(scene);
  window.folaneWinter = scene; // 점검용
  scene.refresh();
  setInterval(() => scene.refresh(), DAY_CHECK); // 켜 둔 채 12월 1일·2월 1일이 되면 저절로 바뀐다
  // 창을 안 볼 때는 그치고, 돌아오면 다시 내린다. 문서 화면은 3분 동안 가만히 있어도 그친다
  let away = 0, idle = 0;
  const wake = () => { clearTimeout(away); if (!document.hidden) scene.each((x) => x.start()); };
  window.addEventListener("focus", wake);
  window.addEventListener("blur", () => { clearTimeout(away); away = setTimeout(() => scene.each((x) => x.rest()), 20000); });
  document.addEventListener("visibilitychange", () => (document.hidden ? scene.each((x) => x.rest()) : wake()));
  if (place === "reader") {
    const moved = () => { clearTimeout(idle); if (document.hasFocus()) scene.each((x) => { if (x.goal === 0) x.start(); }); idle = setTimeout(() => scene.each((x) => x.rest()), 180000); };
    for (const ev of ["pointermove", "keydown", "wheel", "touchstart"]) window.addEventListener(ev, moved, { passive: true });
    moved();
  }
  media("(prefers-color-scheme: dark)")?.addEventListener?.("change", () => { for (const c of scene.caps?.caps.values() ?? []) if (c.seat) scene.caps.paint(c); });
  return scene;
}

/** 웹판: 브라우저 탭 그림도 눈 쌓인 아이콘으로(앱 창 아이콘은 main.js가 바꾼다) */
function favicon(on) {
  const link = document.querySelector('link[rel="icon"]');
  if (!link) return;
  link.dataset.plain ??= link.getAttribute("href");
  link.setAttribute("href", on ? "assets/icon-winter.png" : link.dataset.plain);
}
