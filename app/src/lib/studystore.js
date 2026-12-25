// 공부 기록 저장소(1.39, 명세 scripts/specs/1.39-winter-study.md 2.1).
// 이 기기의 저장소(localStorage)에 늘 적고, 라이브러리 폴더가 있으면 .folane/study.json과 가끔 합친다.
// 창이 여럿이면(윈도우 탭, 라이브러리 창) storage 이벤트로 서로 따라간다.
import "./study.js";
import { store, save } from "./util.js";

export const S = globalThis.FolaneStudy;
const KEY = "yeobaek.study";
const listeners = new Set();
let cache = null, cacheText;

export const today = () => S.dayKey(new Date());

/** 이 기기 이름표(기기마다 따로 적어 두고 더한다) */
export const deviceId = (() => {
  let id = store("studyDevice", null);
  if (typeof id !== "string" || !id) { id = `d${Math.random().toString(36).slice(2, 9)}`; save("studyDevice", id); }
  return id;
})();

/** 지금 기록(고치지 말 것. 고칠 때는 update) */
export function data() {
  let t = null;
  try { t = localStorage.getItem(KEY); } catch { /* 저장소를 못 쓰는 창 */ }
  if (cache && t === cacheText) return cache;
  cacheText = t;
  cache = S.parse(t);
  return cache;
}
function put(next) {
  const t = S.serialize(next);
  if (t === cacheText) return false;
  try { localStorage.setItem(KEY, t); } catch { /* 자리가 없으면 켜 둔 동안만 남는다 */ }
  cacheText = t;
  cache = S.parse(t);
  tell();
  return true;
}
function tell() { for (const fn of [...listeners]) { try { fn(cache); } catch (err) { console.error(err); } } }

/** 기록을 고친다: fn(data)가 받은 것을 바로 고치면 된다. later=true면 라이브러리 폴더에는 천천히(읽은 시간) */
export function update(fn, { later = false } = {}) {
  const d = S.parse(S.serialize(data()));
  fn(d);
  if (put(d)) schedule(later ? 300000 : 2500);
  return data();
}
/** 바뀔 때마다 부른다. 돌려준 함수를 부르면 그만 듣는다 */
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
window.addEventListener("storage", (e) => { if (e.key === KEY) { data(); tell(); } });

// ---------- 라이브러리 폴더와 합치기 ----------

const remote = () => window.yeobaek?.library?.study;
let timer = null, due = 0, running = null;
function schedule(ms) {
  const at = Date.now() + ms;
  if (timer && due <= at) return;
  clearTimeout(timer);
  due = at;
  timer = setTimeout(() => { timer = null; sync(); }, ms);
}
/** 폴더의 기록과 합친다(다른 기기에서 한 것이 들어온다). 폴더가 없거나 못 읽으면 조용히 다음에 */
export function sync() {
  if (!remote()?.sync) return Promise.resolve(false);
  running ??= remote().sync(data()).then((r) => {
    if (r?.ok && r.value) put(S.merge(data(), r.value));
    return !!(r?.ok && r.value);
  }).catch(() => false).finally(() => { running = null; });
  return running;
}
setTimeout(() => sync(), 1800);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && timer) { clearTimeout(timer); timer = null; sync(); } });

// ---------- 글 ----------

/** 초 → ‘38분’, ‘1시간 5분’(1분이 안 되면 ‘1분 미만’, 0이면 ‘0분’) */
export function spanText(sec) {
  const m = Math.floor(sec / 60);
  if (m < 1) return sec > 0 ? "1분 미만" : "0분";
  return m < 60 ? `${m}분` : m % 60 ? `${Math.floor(m / 60)}시간 ${m % 60}분` : `${m / 60}시간`;
}
/** 진도 → ‘12/28쪽’ 또는 ‘다 읽음’ */
export const progressText = (p) => (!p ? "" : p.done ? "다 읽음" : `${p.read}/${p.pages}쪽`);
/** 며칠 뒤 → ‘내일’, ‘3일 뒤’ */
export const daysText = (n) => (n <= 0 ? "오늘" : n === 1 ? "내일" : `${n}일 뒤`);
export const shortName = (name) => String(name || "").replace(/\.(pdf|ai|psd)$/i, "");
