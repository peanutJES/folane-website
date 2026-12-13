// 무료 AI 목소리 일꾼: 소리 계산이 화면을 멈추지 않게 따로 돈다(freevoice.js가 띄운다).
// 받는 말: { type: "init", source, ortModule, threads } · { type: "chunks", id, text } · { type: "synth", id, text, voice, speed, steps } · { type: "release" }
// synth는 토막 하나만 만든다. 계산하는 동안에는 다른 말을 받지 못하므로, 긴 글은 freevoice.js가 토막마다 따로 보내고 그 사이에서 멈춘다.
// source: { kind: "url", base } → base + 이름을 fetch(데스크톱·안드로이드 앱이 내준다)
//         { kind: "cache", cache, keyBase } → 이 브라우저의 Cache Storage에서 꺼낸다(웹판)
/* global importScripts, FolaneVoiceEngine, ort */
"use strict";
importScripts("../vendor/ort/ort.wasm.min.js", "freevoice-engine.js");

let config = null;
let engine = null;
let loading = null;

async function read(name) {
  const src = config.source;
  let res = null;
  if (src.kind === "cache") {
    const box = await caches.open(src.cache);
    res = await box.match(new URL(name, src.keyBase).href);
  } else {
    res = await fetch(src.base + name, { cache: "no-store" }).catch(() => null);
  }
  if (!res || !res.ok) throw Object.assign(new Error("받아 둔 목소리 파일이 지워졌습니다. 다시 받으십시오."), { code: "setup" });
  return res.arrayBuffer();
}

function load() {
  if (engine) return Promise.resolve(engine);
  if (!loading) {
    loading = FolaneVoiceEngine.createEngine({ ort, read, ortModule: config.ortModule, threads: config.threads })
      .then((e) => { engine = e; return e; })
      .catch((err) => { loading = null; throw err; });
  }
  return loading;
}

self.onmessage = async (ev) => {
  const m = ev.data || {};
  if (m.type === "init") { config = m; return; }
  if (m.type === "release") { const e = engine; engine = null; loading = null; if (e) await e.release(); return; }
  const id = m.id;
  if (m.type === "chunks") { self.postMessage({ id, ok: true, chunks: FolaneVoiceEngine.chunks(String(m.text || "")) }); return; }
  if (m.type !== "synth") return;
  try {
    if (!config) throw Object.assign(new Error("목소리를 준비하지 못했습니다."), { code: "setup" });
    const t0 = Date.now();
    const e = await load();
    const r = await e.synthesize(m.text, m, () => false);
    const wav = FolaneVoiceEngine.wav(r.samples, r.rate);
    self.postMessage({ id, ok: true, wav, seconds: r.samples.length / r.rate, ms: Date.now() - t0 }, [wav]);
  } catch (err) {
    self.postMessage({ id, ok: false, code: err && err.code, error: (err && err.message) || String(err) });
  }
};
