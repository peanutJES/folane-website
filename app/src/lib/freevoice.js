// 무료 AI 목소리(Supertone Supertonic 3, 코드 MIT·모델 OpenRAIL-M). 윈도우·안드로이드·웹이 같이 쓴다(맥은 FreeVoice.swift).
// 처음 한 번 목소리 파일(약 410MB)을 받아 두면, 그 뒤로는 인터넷 없이 이 기기 안에서 소리를 만든다. 읽는 글은 밖으로 나가지 않는다.
// 계산은 일꾼(freevoice-worker.js)이 onnxruntime-web(MIT, WASM)으로 한다. 화면은 멈추지 않는다.
// 파일 보관: window.yeobaek.freeVoiceStore가 있으면 그것(윈도우=앱 데이터 폴더, 안드로이드=앱 저장소),
//            없으면 이 브라우저의 Cache Storage(웹판).
// 보관함 꼴: { kind, base?, has(name)→크기, space()→{enough}, download(name, url, onBytes)→{ok, error, cancelled}, cancel(), clear(), ready()→버전, setReady(버전) }

const HF = "https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/";
const ORT_WASM = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm";
const VERSION = "supertonic-3/ort-1.22.0";
const CACHE = "folane-free-voice-v1";
const READY_KEY = "folane.freeVoice.ready";
/** 걷어 내기 단계: 8단계보다 조금 거칠지만 한 줄로 돌려도 실시간보다 빠르다(M4에서 8단계 0.72배·6단계 0.57배, 2026-12-13) */
const STEPS = 6;
const IDLE_MS = 3 * 60 * 1000;

export const FREE_VOICES = [
  { id: "F1", label: "여성 1" }, { id: "F2", label: "여성 2" }, { id: "F3", label: "여성 3" }, { id: "F4", label: "여성 4" }, { id: "F5", label: "여성 5" },
  { id: "M1", label: "남성 1" }, { id: "M2", label: "남성 2" }, { id: "M3", label: "남성 3" }, { id: "M4", label: "남성 4" }, { id: "M5", label: "남성 5" },
];
export const FREE_VOICE_SIZE_MB = 410;
export const FREE_VOICE_LICENSE = "https://huggingface.co/supertone-oss-archive/supertonic-3/blob/main/LICENSE";
export const FILES = [
  { name: "ort-wasm-simd-threaded.wasm", url: ORT_WASM },
  ...["duration_predictor", "text_encoder", "vector_estimator", "vocoder"].map((n) => ({ name: `onnx/${n}.onnx`, url: `${HF}onnx/${n}.onnx` })),
  { name: "onnx/tts.json", url: `${HF}onnx/tts.json` },
  { name: "onnx/unicode_indexer.json", url: `${HF}onnx/unicode_indexer.json` },
  { name: "LICENSE", url: `${HF}LICENSE` },
  ...FREE_VOICES.map((v) => ({ name: `voice_styles/${v.id}.json`, url: `${HF}voice_styles/${v.id}.json` })),
];

const fail = (message, code = "free_voice") => Object.assign(new Error(message), { code });
export const voiceLabel = (id) => (FREE_VOICES.find((v) => v.id === id) ?? FREE_VOICES[0]).label;

/** 받기를 Hugging Face와 jsDelivr로만 */
export function allowedURL(raw) {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return false;
    const h = u.hostname.toLowerCase();
    return h === "huggingface.co" || h.endsWith(".huggingface.co") || h === "hf.co" || h.endsWith(".hf.co") || h === "cdn.jsdelivr.net";
  } catch { return false; }
}

// ---------- 웹판 보관함(Cache Storage) ----------

function cacheStore() {
  const keyBase = new URL("/__folane-free-voice/", location.href).href;
  let abort = null;
  const box = () => {
    if (!globalThis.caches) throw fail("이 브라우저는 목소리 파일을 보관할 수 없습니다.", "storage");
    return caches.open(CACHE);
  };
  return {
    kind: "web",
    cache: { cache: CACHE, keyBase },
    async has(name) {
      const r = await (await box()).match(new URL(name, keyBase).href);
      return r ? Number(r.headers.get("x-size")) || 1 : 0;
    },
    async space() {
      try {
        const e = await navigator.storage?.estimate?.();
        if (e?.quota) return { enough: e.quota - (e.usage || 0) > (FREE_VOICE_SIZE_MB + 50) * 1048576 };
      } catch { /* 모르면 받아 본다 */ }
      return { enough: true };
    },
    async download(name, url, onBytes) {
      if (!allowedURL(url)) return { ok: false, error: "받을 수 없는 주소입니다." };
      try { await navigator.storage?.persist?.(); } catch { /* 거절해도 계속 */ }
      abort = typeof AbortController === "function" ? new AbortController() : null;
      try {
        const res = await fetch(url, { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", signal: abort?.signal });
        if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
        if (res.url && !allowedURL(res.url)) return { ok: false, error: "받을 수 없는 주소입니다." };
        const parts = [];
        let size = 0;
        if (res.body?.getReader) {
          const reader = res.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            parts.push(value);
            size += value.length;
            onBytes(value.length);
          }
        } else { const b = new Uint8Array(await res.arrayBuffer()); parts.push(b); size = b.length; onBytes(size); }
        const blob = new Blob(parts);
        await (await box()).put(new URL(name, keyBase).href, new Response(blob, { headers: { "content-type": "application/octet-stream", "x-size": String(size) } }));
        return { ok: true, size };
      } catch (err) {
        if (err?.name === "AbortError") return { ok: false, cancelled: true };
        if (err?.name === "QuotaExceededError") return { ok: false, error: "저장 공간이 모자랍니다." };
        return { ok: false, error: String(err?.message || err) };
      } finally { abort = null; }
    },
    cancel() { abort?.abort(); },
    async clear() { try { localStorage.removeItem(READY_KEY); } catch { /* 없음 */ } if (globalThis.caches) await caches.delete(CACHE); return { ok: true }; },
    async ready() { try { return localStorage.getItem(READY_KEY) || ""; } catch { return ""; } },
    async setReady(v) { try { if (v) localStorage.setItem(READY_KEY, v); else localStorage.removeItem(READY_KEY); } catch { /* 없음 */ } },
  };
}

let storeCache = null;
function store() {
  if (!storeCache) storeCache = globalThis.window?.yeobaek?.freeVoiceStore ?? cacheStore();
  return storeCache;
}

// ---------- 이 기기에서 되는지 ----------

/** WASM SIMD·일꾼·보관함이 있어야 한다(오래된 브라우저·웹뷰는 안 된다) */
function supported() {
  try {
    if (typeof Worker !== "function" || typeof WebAssembly !== "object") return false;
    const simd = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
    if (!WebAssembly.validate(simd)) return false;
    return !!(globalThis.window?.yeobaek?.freeVoiceStore || globalThis.caches);
  } catch { return false; }
}

// ---------- 받기 ----------

let installing = null;
let stopInstall = null;
let progressMB = 0;

async function isInstalled() {
  try { return (await store().ready()) === VERSION; } catch { return false; }
}

function install(onProgress = () => {}) {
  if (installing) return installing;
  let stopped = false;
  const st = store();
  stopInstall = () => { stopped = true; try { st.cancel(); } catch { /* 이미 끝남 */ } };
  const check = () => { if (stopped) throw fail("받기를 멈췄습니다. 다시 받으면 받은 데부터 이어서 받습니다.", "cancelled"); };
  installing = (async () => {
    if (await isInstalled()) return { ok: true };
    const space = await Promise.resolve(st.space?.()).catch(() => null);
    if (space && space.enough === false) throw fail(`저장 공간이 모자랍니다. 약 ${FREE_VOICE_SIZE_MB}MB를 비운 뒤 다시 받으십시오.`, "storage");
    let bytes = 0;
    progressMB = 0;
    const report = () => { const mb = Math.floor(bytes / 1048576); if (mb !== progressMB) { progressMB = mb; onProgress({ mb, totalMB: FREE_VOICE_SIZE_MB }); } };
    onProgress({ mb: 0, totalMB: FREE_VOICE_SIZE_MB });
    for (const f of FILES) {
      check();
      const have = await st.has(f.name);
      if (have) { bytes += have; report(); continue; }
      let last = 0;
      for (let attempt = 0; ; attempt++) {
        const before = bytes;
        const r = await st.download(f.name, f.url, (n) => { bytes += n; if (bytes - last > 1048576) { last = bytes; report(); } });
        check();
        if (r?.ok) break;
        if (r?.cancelled) { stopped = true; check(); }
        bytes = before;
        if (attempt >= 3) throw fail(/공간/.test(r?.error || "") ? `저장 공간이 모자랍니다. 약 ${FREE_VOICE_SIZE_MB}MB를 비운 뒤 다시 받으십시오.` : "목소리 파일을 받지 못했습니다. 인터넷 연결을 확인하십시오.", "http");
        await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
        check();
      }
      report();
    }
    await st.setReady(VERSION);
    onProgress({ mb: FREE_VOICE_SIZE_MB, totalMB: FREE_VOICE_SIZE_MB, done: true });
    return { ok: true };
  })().catch((e) => ({ ok: false, cancelled: e?.code === "cancelled", error: e?.message || "목소리 파일을 받지 못했습니다. 인터넷 연결을 확인하십시오." }))
    .finally(() => { installing = null; stopInstall = null; });
  return installing;
}

// ---------- 소리 만들기(일꾼) ----------

let worker = null;
let seq = 0;
const waiting = new Map();
let idle = 0;
let queue = Promise.resolve();
let generation = 0;

function startWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./freevoice-worker.js", import.meta.url));
  worker.onmessage = (ev) => {
    const m = ev.data || {};
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    if (m.ok) w.resolve(m); else w.reject(fail(m.error || "무료 AI 목소리로 만들지 못했습니다.", m.code || "free_voice"));
  };
  worker.onerror = (ev) => {
    ev.preventDefault?.();
    const err = fail(ev.message || "무료 AI 목소리 계산이 멈췄습니다.");
    for (const w of waiting.values()) w.reject(err);
    waiting.clear();
    releaseWorker();
  };
  const st = store();
  const threads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
  const source = st.base ? { kind: "url", base: st.base } : { kind: "cache", cache: st.cache.cache, keyBase: st.cache.keyBase };
  worker.postMessage({ type: "init", source, ortModule: new URL("../vendor/ort/ort-wasm-simd-threaded.mjs", import.meta.url).href, threads });
  return worker;
}

function ask(msg) {
  const w = startWorker();
  const id = ++seq;
  return new Promise((resolve, reject) => { waiting.set(id, { resolve, reject }); w.postMessage({ ...msg, id }); });
}

function releaseWorker() {
  clearTimeout(idle);
  const w = worker;
  worker = null;
  if (!w) return;
  const err = fail("무료 AI 목소리 계산을 멈췄습니다.", "cancelled");
  for (const x of waiting.values()) x.reject(err);
  waiting.clear();
  try { w.postMessage({ type: "release" }); } catch { /* 이미 멈춤 */ }
  setTimeout(() => w.terminate(), 500);
}

/** 44바이트 머리를 뗀 16비트 PCM */
const pcmOf = (buf) => new Uint8Array(buf, 44);
const rateOf = (buf) => new DataView(buf).getUint32(24, true);
function wavFrom(pcmParts, rate) {
  const n = pcmParts.reduce((s, p) => s + p.length, 0);
  const out = new ArrayBuffer(44 + n);
  const v = new DataView(out);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVE"); str(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n, true);
  const bytes = new Uint8Array(out);
  let at = 44;
  for (const p of pcmParts) { bytes.set(p, at); at += p.length; }
  return out;
}

/**
 * 글 → { wav: ArrayBuffer(44.1kHz 한 채널 16비트 WAV), seconds }. 긴 글은 120자 안팎 토막으로 나눠 차례로 만들고 0.3초씩 쉬어 잇는다.
 * 한 번에 하나씩 만든다. signal(AbortSignal)이 멈추거나 freeVoice.stop()을 부르면 다음 토막 전에 멈춘다(code "cancelled").
 * onPiece(k, n): 토막 하나를 만들 때마다(파일로 저장할 때 진행을 알리려고)
 */
function synthesize(text, { voice = "F1", speed = 1.05, steps = STEPS, signal = null, onPiece = null } = {}) {
  const turn = generation;
  const stopped = () => turn !== generation || !!signal?.aborted;
  const job = queue.then(async () => {
    if (stopped()) throw fail("읽기를 멈췄습니다.", "cancelled");
    if (!(await isInstalled())) throw fail("무료 AI 목소리 파일을 먼저 받으십시오.", "setup");
    clearTimeout(idle);
    const v = FREE_VOICES.some((x) => x.id === voice) ? voice : "F1";
    const { chunks } = await ask({ type: "chunks", text: String(text || "") });
    if (!chunks?.length) throw fail("읽을 글이 없습니다.", "empty");
    const parts = [];
    let rate = 44100;
    for (const [k, piece] of chunks.entries()) {
      // 계산 중에는 일꾼이 멈추기 알림을 못 받는다. 토막 사이에서 여기서 멈춘다
      if (stopped()) throw fail("읽기를 멈췄습니다.", "cancelled");
      try { onPiece?.(k, chunks.length); } catch { /* 알림 실패는 넘어감 */ }
      const r = await ask({ type: "synth", text: piece, voice: v, speed, steps });
      rate = rateOf(r.wav);
      if (parts.length) parts.push(new Uint8Array(Math.floor(rate * 0.3) * 2));
      parts.push(pcmOf(r.wav));
    }
    const wav = wavFrom(parts, rate);
    return { wav, seconds: (wav.byteLength - 44) / 2 / rate };
  });
  queue = job.catch(() => {}).then(() => { clearTimeout(idle); idle = setTimeout(releaseWorker, IDLE_MS); });
  return job;
}

export const freeVoice = {
  /** { installed, installing, sizeMB, progressMB, supported } */
  async state() {
    return { installed: await isInstalled(), installing: !!installing, sizeMB: FREE_VOICE_SIZE_MB, progressMB: installing ? progressMB : 0, supported: supported() };
  },
  /** 처음 한 번 받기. onProgress({ mb, totalMB }) → { ok } | { ok:false, cancelled?, error } */
  install,
  /** 받기를 멈춘다(받은 파일은 남겨 다음에 이어 받는다) */
  cancel() { stopInstall?.(); },
  /** 받은 목소리 파일을 지운다 */
  async remove() {
    stopInstall?.();
    generation++;
    releaseWorker();
    try {
      const r = await store().clear();
      if (r && r.ok === false) throw new Error(r.error);
      await store().setReady("");
    } catch (err) { return { ok: false, error: `목소리 파일을 지우지 못했습니다. ${err?.message || ""}`.trim() }; }
    return { ok: true };
  },
  synthesize,
  /** 만들고 있던 소리를 멈춘다(다음 토막 전에) */
  stop() { generation++; },
  /** 일꾼을 놓는다(메모리 약 1GB) */
  release: releaseWorker,
};

/** 소리로 읽기 설정 { engine, voice }를 지금 쓸 목소리로: 예전 유료 목소리(gemini·openai·anthropic)는 받았으면 무료 AI 목소리, 아니면 기기 목소리 */
export async function speechChoice(settings) {
  const s = settings || {};
  const installed = await isInstalled();
  const voice = FREE_VOICES.some((v) => v.id === s.voice) ? s.voice : "F1";
  const legacy = s.engine && !["device", "free"].includes(s.engine);
  const engine = (s.engine === "free" || legacy) && installed ? "free" : "device";
  return { engine, voice, installed, legacy };
}
