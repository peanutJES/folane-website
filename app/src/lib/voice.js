// 음성(1.14): 소리로 읽기(윈도우 목소리), 녹음(마이크 → AAC m4a, 안 되면 16kHz 한 채널 WAV). 맥판 Voice.swift와 같은 일.
// 1.14.2: WAV는 1분에 2MB 가까이라 PDF가 금방 커져서, 맥처럼 AAC로 압축해 녹음하고 한도를 60분으로 늘렸다(사용자 요청).
// 2026-12-13: 무료 AI 목소리(Supertonic, freevoice.js)를 고르면 글을 토막 내어 이 기기 안에서 소리를 만들고 차례로 튼다.
//  (예전 Gemini·ChatGPT 유료 목소리는 뺐다. 그 설정은 받아 둔 파일이 있으면 무료 AI 목소리로, 없으면 기기 목소리로 바뀐다.)
// 1.24(2026-11-14 사용자 신고 “어느 순간부터 기기 TTS로 읽고, 폰을 잠그면 안 읽는다. 걸으며 들으려고 넣은 기능”):
//  - 한 토막을 만들지 못해도 남은 글 전부를 기기 목소리로 넘기지 않는다. 같은 토막을 한 번 더 만들어 보고,
//    그래도 안 되면 그 토막만 기기 목소리로 읽고 다음 토막은 다시 무료 AI 목소리로 만든다(연달아 세 토막이 실패할 때만 끝까지 기기 목소리).
//  - 휴대폰(안드로이드·아이폰)은 소리를 웹 화면이 아니라 앱의 재생 대기열(__folaneNativeAudio)에 넣는다.
//    화면이 꺼지거나 다른 앱을 써도 앱 쪽 재생기가 이어 읽고, 잠금 화면·알림에서 멈추고 이어 읽을 수 있다.
//    무료 AI 목소리는 재생을 기다리지 않고 앞질러 만들어 대기열에 쌓아 둔다(화면이 꺼져 웹이 느려져도 끊기지 않게).
//  - 문헌 표시 ‘(Gielm, 2009, 67-54)’와 겹쳐 적은 원어 ‘창의력(creativity)’은 읽지 않는다(cleanForSpeech).
//  - ‘읽는 곳 따라가기’를 켜면 지금 읽는 토막을 알린다(state.piece: { page, raw }) — 화면이 문서에 칠한다.
import { freeVoice, speechChoice } from "./freevoice.js";

// 녹음은 표시의 /YBVoice에 { mime, data(base64), seconds, at }으로 들어간다. 맥판은 m4a로 녹음하고 둘 다 서로의 녹음을 재생한다.

// ---------- 소리로 읽기 ----------

const listeners = new Set();
let state = { label: null, paused: false, text: "" };
let queue = [];
let token = 0;
let audio = null; // 무료 AI 목소리를 트는 중인 소리(데스크톱)
let making = null; // 무료 AI 목소리를 만드는 중이면 멈출 AbortController
let notice = () => {};
let current = null;
let nativeSession = null; // 앱 재생 대기열로 읽는 중이면 { id, pieces }

// 읽기 속도(2026-11-04 사용자 요청 “1배부터 2배까지, 1·1.2·1.4·1.6·1.8·2.0”). 이 기기에 저장한다
export const RATES = [1, 1.2, 1.4, 1.6, 1.8, 2];
const stored = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const store = (k, v) => { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 이번엔 쓴다 */ } };
let rate = (() => { const v = Number(stored("folane.speakRate")); return RATES.includes(v) ? v : 1; })();
export const speakRate = () => rate;
/** 읽는 중에 바꿔도 곧바로: 무료 AI 목소리는 지금 소리의 빠르기를, 기기 목소리는 다음 토막부터(지금 토막은 다시 읽는다) */
export function setSpeakRate(v) {
  if (!RATES.includes(v)) return;
  rate = v;
  store("folane.speakRate", String(v));
  if (nativeSession) nativeAudio()?.rate(String(v));
  else if (audio) audio.playbackRate = v;
  else if (state.label && state.engine === "device" && !state.paused && current) {
    // 기기 목소리는 말하는 도중 빠르기를 바꿀 수 없어, 지금 토막을 처음부터 새 빠르기로 다시 읽는다
    queue.unshift(current);
    speechSynthesis.cancel();
  }
  emit();
}

// 읽는 곳 따라가기(1.24, 사용자 요청 “읽는 부분이 표시되게, 선택해서”). 기본은 꺼 둠(지금처럼 소리만)
let follow = stored("folane.speakFollow") === "1";
export const speakFollow = () => follow;
export function setSpeakFollow(v) { follow = !!v; store("folane.speakFollow", follow ? "1" : "0"); emit(); }

/** 읽다가 알릴 말(무료 AI 목소리 실패 등)을 화면에 띄울 곳 */
export function onSpeechNotice(f) { notice = f; }
/**
 * AI 설정의 ‘소리로 읽기 목소리’ → { engine: "device" | "free", voice }. 설정 창이 따로 떠 있어도 맞게 읽을 때마다 묻는다.
 * 예전 유료 목소리 설정은 여기서 바꿔 저장한다(받아 둔 파일이 있으면 무료 AI 목소리, 없으면 기기 목소리)
 */
export async function currentEngine() {
  const r = await window.yeobaek.ai?.speechSettings?.().catch(() => null);
  const choice = await speechChoice(r?.ok ? r.value : null).catch(() => ({ engine: "device", voice: "F1", legacy: false }));
  if (choice.legacy) window.yeobaek.ai?.saveSpeech?.({ engine: choice.engine, voice: choice.voice })?.catch?.(() => {});
  return choice;
}

function emit() { for (const f of listeners) f(state); }

// ---------- 읽는 낱말 위치(1.26, 사용자 신고 “따라가기를 켜면 읽고 있는 부분의 단어들을 표시해야 하는데 전체가 표시된다”) ----------
// 토막(최대 600자) 안에서 지금 읽는 곳을 0~1 비율로 알린다. 기기 목소리는 낱말 경계(boundary)의 글자 위치,
// 무료 AI 목소리는 소리의 재생 시간 비율, 휴대폰 앱 대기열은 글 길이로 어림한 시간. 화면은 이 비율로 낱말 몇 개만 칠한다.
const progressListeners = new Set();
let estClock = null; // { start, spent, total, paused } — 어림 시계
let ticker = 0;
export function onSpeechProgress(f) { progressListeners.add(f); return () => progressListeners.delete(f); }
function progress(f) { const v = Math.max(0, Math.min(1, f)); for (const g of progressListeners) g(v, state.piece); }
/** 말하는 빠르기 어림(초당 글자): 한국어 6자, 영어 14자 안팎 × 읽기 속도 */
const estSeconds = (text) => String(text).length / ((langOf(text) === "ko" ? 6 : 14) * rate);
function startClock(text) {
  stopClock();
  estClock = { start: performance.now(), spent: 0, total: estSeconds(text) * 1000, paused: false };
  ticker = setInterval(() => { if (estClock && !estClock.paused) progress((estClock.spent + performance.now() - estClock.start) / estClock.total); }, 120);
}
function pauseClock(on) {
  if (!estClock) return;
  if (on && !estClock.paused) { estClock.spent += performance.now() - estClock.start; estClock.paused = true; }
  else if (!on && estClock.paused) { estClock.start = performance.now(); estClock.paused = false; }
}
function stopClock() { clearInterval(ticker); ticker = 0; estClock = null; }

export function onSpeech(f) { listeners.add(f); f(state); return () => listeners.delete(f); }
export const speechState = () => state;

/** 휴대폰 앱의 재생 대기열(안드로이드 host.js·아이폰이 넣어 준다). 데스크톱에는 없다 */
const nativeAudio = () => globalThis.__folaneNativeAudio ?? null;

function langOf(text) {
  const letters = (String(text).match(/\p{L}/gu) || []).length;
  const hangul = (String(text).match(/[가-힣]/g) || []).length;
  return !letters || hangul / letters > 0.2 ? "ko" : "en";
}
function voiceFor(text) {
  const lang = langOf(text);
  const voices = speechSynthesis.getVoices();
  return { lang: lang === "ko" ? "ko-KR" : "en-US", voice: voices.find((v) => v.lang?.toLowerCase().startsWith(lang)) ?? null };
}

/**
 * 소리로 읽지 않을 것을 뺀다(2026-11-14 사용자 요청).
 * - 문헌 표시: 괄호 안에 연도가 있는 짧은 글 ‘(Gielm, 2009, 67-54)’·‘(김철수, 2020: 15)’·‘(Kim et al., 2019a; Lee 2020)’, 번호 인용 ‘[12]’·‘[3, 4–6]’
 * - 겹쳐 적은 원어: ‘창의력(creativity)’ → ‘창의력’, ‘creativity(창의력)’ → ‘creativity’, ‘자기(自己)’ → ‘자기’
 */
export function cleanForSpeech(text) {
  let t = String(text ?? "");
  t = t.replace(/\s*[(（][^()（）]{0,160}?\b(?:1[5-9]|20)\d{2}[a-z]?\b[^()（）]{0,160}?[)）]/g, (m) => (/[가-힣]{6,}/.test(m.replace(/[가-힣]{1,5}(?=[,，\s]|$)/g, "")) ? m : ""));
  t = t.replace(/\s*\[\s*\d{1,4}(?:\s*[-–,]\s*\d{1,4})*\s*\]/g, "");
  // 한글 말 바로 뒤 괄호 속 로마자·한자(원어 병기)
  t = t.replace(/([가-힣])\s?[(（]\s*[A-Za-zÀ-ÿ一-鿿][A-Za-zÀ-ÿ一-鿿\s.,'’&/-]{0,80}[)）]/g, "$1");
  // 로마자 말 바로 뒤 괄호 속 한글(번역어 병기)
  t = t.replace(/([A-Za-zÀ-ÿ'’])\s?[(（]\s*[가-힣][가-힣\s·,]{0,40}[)）]/g, "$1");
  // 괄호 없이 한글 낱말 바로 뒤에 적은 원어(2026-11-14 사용자 “‘창의성 creativity’처럼 괄호가 없어도 안 읽게”):
  // 소문자로 시작하는 1~4낱말, 또는 대문자로 시작하는 1~3낱말(이름). 앞 낱말이 조사로 끝나면 문장 속 영어로 보고 둔다(‘우리는 AI 시대’). 대문자 약어(AI·PDF)는 둔다
  t = t.replace(/([가-힣]+)\s+((?:[a-zà-ÿ][a-zà-ÿ'’-]{1,}(?:\s+[a-zà-ÿ][a-zà-ÿ'’-]*){0,3})|(?:[A-Z][a-zà-ÿ'’-]+(?:\s+[A-Z][a-zà-ÿ'’-]+){0,2}))(으로|은|는|이|가|을|를|과|와|로|의|에|도|만)?(?=$|[\s,.;:!?·)\]”’])/g,
    (m, ko, en, josa) => (/(?:은|는|이|가|을|를|의|에|로|과|와|도|만|서|고|면|며|다|요)$/.test(ko) ? m : ko + fitJosa(ko, josa ?? "")));
  return t.replace(/\s+([,.;:!?。])/g, "$1").replace(/[ \t]{2,}/g, " ").trim();
}

/** 원어를 빼고 남은 조사를 앞 한글 낱말 받침에 맞춘다(‘창의성 creativity는’ → ‘창의성은’) */
function fitJosa(word, josa) {
  if (!josa) return "";
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  const jong = c >= 0 && c < 11172 ? c % 28 : 0;
  const pairs = { 은: ["은", "는"], 는: ["은", "는"], 이: ["이", "가"], 가: ["이", "가"], 을: ["을", "를"], 를: ["을", "를"], 과: ["과", "와"], 와: ["과", "와"], 으로: ["으로", "로"], 로: ["으로", "로"] };
  const pair = pairs[josa];
  if (!pair) return josa;
  if (josa === "로" || josa === "으로") return jong && jong !== 8 ? "으로" : "로"; // ㄹ 받침은 ‘로’
  return jong ? pair[0] : pair[1];
}

/** 문장 끝에서 나눈다. 괄호 안(문헌 표시의 ‘et al. 2009’)에서는 나누지 않는다 */
function sentences(text) {
  const s = String(text).replace(/\s+/g, " ").trim();
  const out = [];
  let depth = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "(" || c === "（" || c === "[") depth++;
    else if ((c === ")" || c === "）" || c === "]") && depth > 0) depth--;
    else if (depth === 0 && /[.!?。…다요죠]/.test(c) && s[i + 1] === " ") { out.push(s.slice(start, i + 1)); start = i + 2; }
  }
  if (start < s.length) out.push(s.slice(start));
  return out.filter((x) => x.trim());
}

/** 긴 글은 문장 단위로 size자 안팎씩 묶는다. 쪽(page)을 넘지 않는다. raw는 문서에 있는 그대로, say는 실제로 읽을 글 */
function piecesOf(segments, size = 220) {
  const out = [];
  for (const seg of segments) {
    let cur = "";
    const flush = () => { const say = cleanForSpeech(cur); if (say) out.push({ page: seg.page, raw: cur, say }); cur = ""; };
    for (const s of sentences(seg.text)) {
      if (cur && (cur + " " + s).length > size) flush();
      cur = cur ? `${cur} ${s}` : s;
    }
    if (cur.trim()) flush();
  }
  return out;
}

/**
 * 읽기 시작. what: 글 하나, 또는 쪽마다 [{ page(0부터), text }] — 쪽을 알면 ‘읽는 곳 따라가기’가 그 쪽에 칠한다
 */
export function speak(what, label) {
  const segments = Array.isArray(what) ? what.filter((s) => String(s.text || "").trim()) : [{ page: null, text: String(what || "") }];
  const parts = piecesOf(segments);
  if (!parts.length) return false;
  stopSpeaking();
  const my = ++token;
  state = { label, paused: false, text: parts.map((p) => p.say).join(" "), engine: "device", piece: null };
  emit();
  currentEngine().then((e) => {
    if (my !== token) return;
    const free = e.engine === "free";
    if (free) { state = { ...state, engine: "free" }; emit(); making = new AbortController(); }
    const list = free ? freePieces(segments) : parts;
    if (nativeAudio()) speakNative(my, list, free ? e : null);
    else if (free) speakFree(my, list, e);
    else speakDevice(my, list);
  });
  return true;
}

/** 무료 AI 목소리 토막: 120자 안팎(모델이 한 번에 읽기 좋은 길이). 첫 토막은 60자 안팎으로 짧게 해 빨리 시작한다 */
export function freePieces(segments) {
  const all = piecesOf(segments, 120);
  if (!all.length || all[0].say.length <= 70) return all;
  return [...piecesOf([{ page: all[0].page, text: all[0].raw }], 60), ...all.slice(1)];
}

const setPiece = (p) => { state = { ...state, piece: p ? { page: p.page, raw: p.raw, say: p.say } : null }; emit(); };

function speakDevice(my, parts) {
  queue = parts.slice();
  const next = () => {
    if (my !== token) return;
    const p = queue.shift();
    if (!p) { finish(); return; }
    setPiece(p);
    const u = new SpeechSynthesisUtterance(p.say);
    current = p;
    u.rate = rate;
    const v = voiceFor(p.say);
    u.lang = v.lang;
    if (v.voice) u.voice = v.voice;
    // 낱말 경계 알림이 오면 그 글자 위치로, 1초 안에 안 오는 목소리는 어림 시계로
    let heard = false;
    startClock(p.say);
    const fallback = setTimeout(() => { if (heard) stopClock(); }, 1000);
    u.onboundary = (ev) => { if (!heard) { heard = true; stopClock(); } progress(ev.charIndex / Math.max(1, p.say.length)); };
    u.onend = () => { clearTimeout(fallback); stopClock(); next(); };
    u.onerror = u.onend;
    speechSynthesis.speak(u);
  };
  next();
}

function finish() { stopClock(); audio = null; nativeSession = null; current = null; state = { label: null, paused: false, text: "", piece: null }; emit(); }

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 무료 AI 목소리 한 토막: 두 번까지 만들어 본다. 성공하면 { ok, value: { mime, data(base64), wav } }
 */
async function freeRetry(my, text, e) {
  let last = null;
  for (let k = 0; k < 2; k++) {
    if (my !== token) return { ok: false, error: "cancelled" };
    try {
      const r = await freeVoice.synthesize(text, { voice: e.voice, speed: 1.05, signal: making?.signal });
      return { ok: true, value: { mime: "audio/wav", wav: r.wav, data: base64(new Uint8Array(r.wav)) } };
    } catch (err) {
      if (my !== token || err?.code === "cancelled") return { ok: false, error: "cancelled" };
      last = { ok: false, error: String(err?.message ?? err), code: err?.code };
      if (err?.code === "setup" || err?.code === "empty") break;
      await wait(500);
    }
  }
  return last ?? { ok: false, error: "알 수 없는 오류" };
}

/**
 * 무료 AI 목소리 토막들을 차례로 만들어 넘긴다(만드는 순서 = 읽는 순서). onClip(k, clip | null) — null이면 그 토막은 기기 목소리로.
 * 연달아 세 토막이 실패하면(또는 목소리 파일이 없어졌으면) 나머지는 만들지 않고 모두 null로 넘긴다
 */
async function fetchClips(my, parts, e, onClip, ahead = () => true) {
  let fails = 0;
  for (let k = 0; k < parts.length; k++) {
    while (my === token && !ahead(k)) await wait(200);
    if (my !== token) return;
    if (fails >= 3) { onClip(k, null); continue; }
    const r = await freeRetry(my, parts[k].say, e);
    if (my !== token) return;
    if (r.ok) { fails = 0; onClip(k, r.value); continue; }
    fails = r.code === "setup" ? 3 : fails + 1;
    notice(fails >= 3
      ? `무료 AI 목소리로 계속 만들지 못해 남은 글은 기기 목소리로 읽습니다 · ${r.error}`
      : `무료 AI 목소리로 만들지 못한 한 토막만 기기 목소리로 읽습니다 · ${r.error}`);
    onClip(k, null);
  }
}

/** 데스크톱: 만든 소리를 웹에서 튼다. 두 토막 앞까지 미리 만든다 */
async function speakFree(my, parts, e) {
  const clips = new Map();
  let played = 0;
  fetchClips(my, parts, e, (k, clip) => clips.set(k, clip), (k) => k <= played + 2);
  for (let k = 0; k < parts.length; k++) {
    while (my === token && !clips.has(k)) await wait(80);
    if (my !== token) return;
    const clip = clips.get(k);
    clips.delete(k);
    setPiece(parts[k]);
    if (clip) {
      const url = URL.createObjectURL(new Blob([clip.wav], { type: "audio/wav" }));
      audio = new Audio(url);
      audio.playbackRate = rate;
      audio.preservesPitch = true;
      const a = audio;
      const tick = setInterval(() => { if (a.duration > 0 && !a.paused) progress(a.currentTime / a.duration); }, 100);
      await new Promise((resolve) => { audio.onended = resolve; audio.onerror = resolve; audio.play().catch(resolve); });
      clearInterval(tick);
      URL.revokeObjectURL(url);
    } else {
      await new Promise((resolve) => {
        const u = new SpeechSynthesisUtterance(parts[k].say);
        const v = voiceFor(parts[k].say);
        u.lang = v.lang; if (v.voice) u.voice = v.voice; u.rate = rate;
        startClock(parts[k].say);
        u.onboundary = (ev) => { stopClock(); progress(ev.charIndex / Math.max(1, parts[k].say.length)); };
        u.onend = () => { stopClock(); resolve(); }; u.onerror = u.onend;
        speechSynthesis.speak(u);
      });
    }
    played = k + 1;
    if (my !== token) return;
  }
  finish();
}

/**
 * 휴대폰: 앱 재생 대기열에 넣는다. 기기 목소리 토막은 한꺼번에, 무료 AI 목소리는 만드는 대로(재생을 기다리지 않고) 넣는다.
 * 앱이 __folane.audio(session, type, index)로 알려 주면 지금 읽는 토막을 표시하고, 다 읽으면 끝낸다
 */
function speakNative(my, parts, e) {
  const n = nativeAudio();
  const id = `s${Date.now().toString(36)}${my}`;
  nativeSession = { id, parts };
  const hub = (globalThis.__folane = globalThis.__folane || {});
  hub.audio = (session, type, index) => {
    if (!nativeSession || session !== nativeSession.id) return;
    const k = Number(index);
    if (type === "playing") { setPiece(nativeSession.parts[k]); startClock(nativeSession.parts[k].say); }
    else if (type === "paused") { pauseClock(true); state = { ...state, paused: true }; emit(); }
    else if (type === "resumed") { pauseClock(false); state = { ...state, paused: false }; emit(); }
    else if (type === "done" || type === "stopped") { token++; finish(); }
    // error:… 은 앱이 읽기를 끝낸 것(안드로이드), warn:… 은 그 토막만 건너뛴 것(아이폰)
    else if (String(type).startsWith("error:")) { notice(`읽기를 멈췄습니다 · ${String(type).slice(6)}`); token++; finish(); }
    else if (String(type).startsWith("warn:")) notice(String(type).slice(5));
  };
  n.start(id, state.label || "Folane");
  n.rate(String(rate));
  const addSpeech = (k) => n.addSpeech(id, String(k), parts[k].say, langOf(parts[k].say) === "ko" ? "ko-KR" : "en-US", String(rate));
  if (!e) {
    parts.forEach((_, k) => addSpeech(k));
    n.end(id);
    return;
  }
  fetchClips(my, parts, e, (k, clip) => {
    if (my !== token) return;
    if (clip) n.addClip(id, String(k), clip.mime, clip.data); else addSpeech(k);
    if (k === parts.length - 1) n.end(id);
  });
}

export function pauseOrResume() {
  if (!state.label) return;
  if (nativeSession) { if (state.paused) nativeAudio()?.resume(); else nativeAudio()?.pause(); }
  else if (audio) { if (state.paused) audio.play(); else audio.pause(); } else if (state.paused) speechSynthesis.resume(); else speechSynthesis.pause();
  pauseClock(!state.paused);
  state = { ...state, paused: !state.paused };
  emit();
}

export function stopSpeaking() {
  token++;
  making?.abort();
  making = null;
  stopClock();
  queue = [];
  if (nativeSession) { nativeAudio()?.stop(); nativeSession = null; }
  speechSynthesis.cancel();
  if (audio) { audio.pause(); audio.onended?.(); audio = null; }
  if (state.label) { state = { label: null, paused: false, text: "", piece: null }; emit(); }
}

// ---------- 녹음 ----------

// 1.17: 강의 한 편(3시간)을 통째로 녹음하게 AAC는 3시간까지(약 33MB). WAV로만 녹음되는 기기는 60분 그대로
const LIMIT_SECONDS = 3 * 3600;
const WAV_LIMIT_SECONDS = 3600;
/** AAC로 녹음할 수 있으면 그 형식(맥·윈도우·안드로이드 모두 재생된다). 없으면 null → WAV로 바꿔 넣는다 */
export function aacType() {
  if (typeof MediaRecorder === "undefined") return null;
  return ["audio/mp4;codecs=mp4a.40.2", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}
let rec = null;

export const recording = () => rec;

/** 녹음을 시작한다. 실패하면 까닭을 돌려준다 */
export async function startRecording(id, dictate, onLimit = null) {
  if (rec) return "이미 녹음 중입니다";
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  } catch (err) {
    return /NotAllowed|Permission/i.test(String(err?.name ?? err))
      ? "마이크를 쓸 수 없습니다. 윈도우 설정 › 개인 정보 › 마이크에서 데스크톱 앱의 마이크 사용을 켜십시오."
      : `마이크를 찾지 못했습니다(${err?.message ?? err})`;
  }
  const chunks = [];
  const aac = aacType();
  const recorder = aac ? new MediaRecorder(stream, { mimeType: aac, audioBitsPerSecond: 24000 }) : new MediaRecorder(stream);
  recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  recorder.start(1000);
  // 10분이 되면 화면 쪽(onLimit)이 멈춰 저장까지 하게 한다. 여기서 바로 멈추면 녹음이 버려졌다(코덱스 검수)
  rec = { id, dictate, aac, started: Date.now(), recorder, stream, chunks, timer: setTimeout(() => (onLimit ? onLimit() : stopRecording()), (aac ? LIMIT_SECONDS : WAV_LIMIT_SECONDS) * 1000) };
  return null;
}

/** 녹음을 끝내고 WAV(16kHz 한 채널)로 바꿔 돌려준다: { id, dictate, clip } */
export async function stopRecording() {
  const r = rec;
  if (!r) return null;
  rec = null;
  clearTimeout(r.timer);
  const done = new Promise((resolve) => { r.recorder.onstop = resolve; });
  r.recorder.stop();
  await done;
  r.stream.getTracks().forEach((t) => t.stop());
  const blob = new Blob(r.chunks, { type: r.recorder.mimeType });
  const buf = await blob.arrayBuffer();
  if (!buf.byteLength) return null;
  const seconds = Math.round(((Date.now() - r.started) / 1000) * 10) / 10;
  // AAC는 받은 그대로 넣는다(60분이 10MB 남짓). 0.3초도 안 되면 버린다
  if (r.aac) return seconds < 0.3 ? null : { id: r.id, dictate: r.dictate, clip: { mime: "audio/mp4", data: base64(new Uint8Array(buf)), seconds, at: new Date().toISOString() } };
  const ctx = new AudioContext();
  let decoded;
  try { decoded = await ctx.decodeAudioData(buf); } finally { ctx.close(); }
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = decoded;
  src.connect(off.destination);
  src.start();
  const mono = (await off.startRendering()).getChannelData(0);
  if (mono.length < rate * 0.3) return null;
  return { id: r.id, dictate: r.dictate, clip: { mime: "audio/wav", data: base64(wav(mono, rate)), seconds: Math.round(decoded.duration * 10) / 10, at: new Date().toISOString() } };
}

export function cancelRecording() {
  if (!rec) return;
  clearTimeout(rec.timer);
  rec.recorder.onstop = null;
  try { rec.recorder.stop(); } catch { /* 이미 멈춤 */ }
  rec.stream.getTracks().forEach((t) => t.stop());
  rec = null;
}

export function wav(samples, rate) {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const str = (o, s) => { for (let k = 0; k < s.length; k++) out.setUint8(o + k, s.charCodeAt(k)); };
  str(0, "RIFF"); out.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, "data"); out.setUint32(40, samples.length * 2, true);
  for (let k = 0; k < samples.length; k++) out.setInt16(44 + k * 2, Math.max(-1, Math.min(1, samples[k])) * 0x7fff, true);
  return new Uint8Array(out.buffer);
}

function base64(bytes) {
  let s = "";
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(s);
}

export function clock(seconds) {
  const s = Math.round(seconds || 0);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** 녹음 재생용 주소 */
export const clipURL = (clip) => `data:${clip.mime};base64,${clip.data}`;
