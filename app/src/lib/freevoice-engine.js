// 무료 AI 목소리 계산(Supertone Supertonic 3, 코드 MIT·모델 OpenRAIL-M). 실행기는 onnxruntime-web(MIT, WASM).
// 보통 스크립트(모듈 아님)라 일꾼(freevoice-worker.js)의 importScripts와 맥 화면(<script>)에서 같은 파일을 쓴다.
// 공개 예제(github.com/supertone-inc/supertonic, MIT)의 계산 순서를 옮겼다: 길이 예측 → 글 부호화 → 잡음에서 8단계로 걷어 내기 → 소리 만들기.
/* global self */
(function (root) {
  "use strict";
  const ONNX = ["duration_predictor", "text_encoder", "vector_estimator", "vocoder"];
  const VOICE_IDS = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"];
  const fail = (message, code) => Object.assign(new Error(message), { code: code || "free_voice" });

  /** 모델이 읽을 글로 다듬는다(한국어 표시 <ko>…</ko>) */
  function prep(text) {
    let t = String(text).normalize("NFKD")
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, "")
      .replace(/[–‑—]/g, "-").replace(/[“”]/g, '"').replace(/[‘’´`]/g, "'")
      .replace(/[_[\]|/#→←]/g, " ").replace(/[♥☆♡©\\]/g, "").replace(/@/g, " at ")
      .replace(/ ([,.!?;:'])/g, "$1").replace(/\s+/g, " ").trim();
    if (!/[.!?;:,'")\]}…。」』】〉》›»]$/.test(t)) t += ".";
    return `<ko>${t}</ko>`;
  }

  /** 긴 글을 문장 끝에서 max자 안팎으로 나눈다(한 번에 너무 길면 모델이 뭉개 읽는다) */
  function chunks(text, max) {
    max = max || 120;
    const out = [];
    let cur = "";
    for (const sentence of String(text).replace(/\s+/g, " ").trim().split(/(?<=[.!?。…])\s+/)) {
      if (!sentence) continue;
      if (cur && cur.length + sentence.length + 1 > max) { out.push(cur); cur = sentence; } else cur = cur ? `${cur} ${sentence}` : sentence;
      while (cur.length > max * 1.6) {
        const space = cur.lastIndexOf(" ", max);
        const cut = space > 20 ? space : max;
        out.push(cur.slice(0, cut));
        cur = cur.slice(cut).trim();
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  /** 한 채널 16비트 WAV(ArrayBuffer) */
  function wav(samples, rate) {
    const buf = new ArrayBuffer(44 + samples.length * 2);
    const v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, samples.length * 2, true);
    for (let i = 0; i < samples.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), true);
    return buf;
  }

  /**
   * 실행기를 띄운다. read(name) → Promise<ArrayBuffer>: 받아 둔 파일(ort-wasm-simd-threaded.wasm, onnx/…, voice_styles/…)을 읽는다.
   * ortModule: ort-wasm-simd-threaded.mjs의 절대 주소(앱에 든 파일)
   */
  async function createEngine({ ort, read, ortModule, threads }) {
    if (!ort || !ort.InferenceSession) throw fail("음성 실행기를 불러오지 못했습니다.", "runtime");
    ort.env.wasm.numThreads = threads || 1;
    ort.env.wasm.proxy = false;
    ort.env.wasm.wasmPaths = { mjs: ortModule };
    ort.env.wasm.wasmBinary = await read("ort-wasm-simd-threaded.wasm");
    const sessions = [];
    try {
      for (const n of ONNX) sessions.push(await ort.InferenceSession.create(await read(`onnx/${n}.onnx`), { executionProviders: ["wasm"], graphOptimizationLevel: "all" }));
    } catch (err) {
      for (const s of sessions) { try { await s.release(); } catch { /* 이미 놓음 */ } }
      throw err;
    }
    const [dp, te, ve, voc] = sessions;
    const json = async (name) => JSON.parse(new TextDecoder().decode(await read(name)));
    const cfg = await json("onnx/tts.json");
    const indexer = await json("onnx/unicode_indexer.json");
    const styles = new Map();

    async function style(id) {
      const voice = VOICE_IDS.includes(id) ? id : "F1";
      if (!styles.has(voice)) {
        const j = await json(`voice_styles/${voice}.json`);
        const t = (o) => new ort.Tensor("float32", Float32Array.from(o.data.flat(Infinity)), o.dims);
        styles.set(voice, { ttl: t(j.style_ttl), dp: t(j.style_dp) });
      }
      return styles.get(voice);
    }

    async function inferChunk(text, st, steps, speed) {
      const s = prep(text);
      const ids = new BigInt64Array(s.length);
      for (let i = 0; i < s.length; i++) { const v = indexer[s.charCodeAt(i)]; ids[i] = BigInt(Number.isInteger(v) && v >= 0 ? v : 0); }
      const textIds = new ort.Tensor("int64", ids, [1, s.length]);
      const textMask = new ort.Tensor("float32", new Float32Array(s.length).fill(1), [1, 1, s.length]);
      const dur = (await dp.run({ text_ids: textIds, style_dp: st.dp, text_mask: textMask })).duration.data[0] / speed;
      const textEmb = (await te.run({ text_ids: textIds, style_ttl: st.ttl, text_mask: textMask })).text_emb;
      const rate = cfg.ae.sample_rate, chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor;
      const wavLen = Math.floor(dur * rate);
      const L = Math.max(1, Math.ceil(wavLen / chunk));
      const D = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
      let x = new Float32Array(D * L);
      for (let i = 0; i < x.length; i++) { const u1 = Math.max(1e-10, Math.random()), u2 = Math.random(); x[i] = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2); }
      const latentMask = new ort.Tensor("float32", new Float32Array(L).fill(1), [1, 1, L]);
      const total = new ort.Tensor("float32", new Float32Array([steps]), [1]);
      for (let k = 0; k < steps; k++) {
        const out = await ve.run({ noisy_latent: new ort.Tensor("float32", x, [1, D, L]), text_emb: textEmb, style_ttl: st.ttl, latent_mask: latentMask, text_mask: textMask,
          current_step: new ort.Tensor("float32", new Float32Array([k]), [1]), total_step: total });
        x = out.denoised_latent.data;
      }
      const out = (await voc.run({ latent: new ort.Tensor("float32", x, [1, D, L]) })).wav_tts.data;
      return { wav: out.subarray(0, Math.min(out.length, wavLen)), rate };
    }

    /** 글 → { samples(Float32Array), rate }. stopped()가 참이면 다음 토막 전에 멈춘다 */
    async function synthesize(text, opts, stopped) {
      const o = opts || {};
      const st = await style(o.voice);
      const speed = Math.max(0.5, Math.min(2, Number(o.speed) || 1.05));
      const steps = Math.max(2, Math.min(16, Math.round(Number(o.steps) || 8)));
      const parts = [];
      let rate = cfg.ae.sample_rate || 44100;
      const list = chunks(text);
      if (!list.length) throw fail("읽을 글이 없습니다.", "empty");
      for (const c of list) {
        if (stopped && stopped()) throw fail("읽기를 멈췄습니다.", "cancelled");
        const r = await inferChunk(c, st, steps, speed);
        rate = r.rate;
        if (parts.length) parts.push(new Float32Array(Math.floor(rate * 0.3)));
        parts.push(r.wav);
      }
      const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) { all.set(p, at); at += p.length; }
      return { samples: all, rate };
    }

    async function release() {
      for (const s of sessions) { try { await s.release(); } catch { /* 이미 놓음 */ } }
      styles.clear();
    }
    return { synthesize, release };
  }

  root.FolaneVoiceEngine = { createEngine, wav, chunks, prep, VOICE_IDS };
})(typeof self !== "undefined" ? self : globalThis);
