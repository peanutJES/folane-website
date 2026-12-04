// 녹음 중 실시간 자막(1.18). 녹음하는 마이크 소리를 함께 들으며, 말이 끊기는 곳마다 토막(16kHz WAV)을 잘라 넘긴다.
// 토막을 받아 적고 옮기는 일은 ai.captionSegment가 한다. 말소리인지는 소리 크기로만 가린다(조용한 방의 잡음보다 세 배 넘게 크면 말).
import { wav } from "./voice.js";

const RATE = 16000;
const MIN_SEGMENT = 1.5;   // 이보다 짧으면 끊지 않고 더 모은다
const MAX_SEGMENT = 12;    // 말이 안 끊겨도 이만큼 모이면 보낸다(자막이 너무 늦지 않게)
const PAUSE = 0.7;         // 이만큼 조용하면 한 마디가 끝난 것으로 본다
const PRE_ROLL = 0.3;      // 말이 시작되기 조금 앞부터 넣는다(첫 글자가 잘리지 않게)

export class LiveCaption {
  /** onSegment({ data: WAV base64, start: 녹음 시작부터 초, seconds }) */
  constructor(stream, { onSegment, onLevel = null }) {
    this.onSegment = onSegment;
    this.onLevel = onLevel;
    this.ctx = new AudioContext();
    this.source = this.ctx.createMediaStreamSource(stream);
    this.node = this.ctx.createScriptProcessor(4096, 1, 1);
    this.mute = this.ctx.createGain();
    this.mute.gain.value = 0;
    this.source.connect(this.node);
    this.node.connect(this.mute);
    this.mute.connect(this.ctx.destination);
    this.ratio = this.ctx.sampleRate / RATE;
    this.carry = 0;
    this.time = 0;            // 지금까지 들은 길이(초)
    this.floor = 0.004;       // 잡음 크기 어림값
    this.ring = [];           // 말 시작 전 소리(PRE_ROLL)
    this.seg = null;          // { chunks, start, length, voiced, silent }
    this.node.onaudioprocess = (e) => this.take(e.inputBuffer.getChannelData(0));
  }

  /** 들어온 소리를 16kHz로 줄이고, 말이면 토막에 모은다 */
  take(input) {
    const out = new Float32Array(Math.floor((input.length + this.carry) / this.ratio));
    let pos = -this.carry;
    for (let k = 0; k < out.length; k++) {
      const a = Math.max(0, Math.floor(pos)), b = Math.min(input.length, Math.floor(pos + this.ratio));
      let sum = 0;
      for (let j = a; j < b; j++) sum += input[j];
      out[k] = b > a ? sum / (b - a) : 0;
      pos += this.ratio;
    }
    this.carry = pos - input.length;
    this.feed(out);
  }

  feed(samples) {
    const sec = samples.length / RATE;
    let energy = 0;
    for (const v of samples) energy += v * v;
    const rms = Math.sqrt(energy / Math.max(1, samples.length));
    // 잡음 크기는 천천히 따라간다(조용할 때는 내려가고, 말할 때는 거의 안 올라간다)
    this.floor = rms < this.floor ? this.floor * 0.9 + rms * 0.1 : this.floor * 0.999 + rms * 0.001;
    const voiced = rms > Math.max(0.008, this.floor * 3);
    this.onLevel?.(rms, voiced);
    const start = this.time;
    this.time += sec;
    if (!this.seg) {
      this.ring.push(samples);
      while (this.ring.reduce((n, c) => n + c.length, 0) > PRE_ROLL * RATE) this.ring.shift();
      if (!voiced) return;
      const pre = this.ring.reduce((n, c) => n + c.length, 0) / RATE;
      this.seg = { chunks: [...this.ring], start: Math.max(0, start - pre + sec), length: pre, voiced: 0, silent: 0 };
      this.ring = [];
      return;
    }
    this.seg.chunks.push(samples);
    this.seg.length += sec;
    if (voiced) { this.seg.voiced += sec; this.seg.silent = 0; } else this.seg.silent += sec;
    if ((this.seg.silent >= PAUSE && this.seg.length >= MIN_SEGMENT) || this.seg.length >= MAX_SEGMENT) this.cut();
    else if (this.seg.silent >= PAUSE * 2) this.seg = null; // 짧은 소리(기침·딸깍)는 버린다
  }

  cut() {
    const seg = this.seg;
    this.seg = null;
    if (!seg || seg.voiced < 0.4) return;
    const total = seg.chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total);
    let at = 0;
    for (const c of seg.chunks) { all.set(c, at); at += c.length; }
    const bytes = wav(all, RATE);
    let bin = "";
    for (let k = 0; k < bytes.length; k += 0x8000) bin += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    this.onSegment({ data: btoa(bin), start: seg.start, seconds: total / RATE });
  }

  /** 남은 토막까지 보내고 멈춘다 */
  stop() {
    if (this.seg) this.cut();
    this.node.onaudioprocess = null;
    try { this.source.disconnect(); this.node.disconnect(); this.mute.disconnect(); } catch { /* 이미 끊김 */ }
    this.ctx.close().catch(() => {});
  }
}
