// 외래어 한글 표기와 영어 철자가 같은 말인지 어림한다 (맥판 Phonetic.swift와 같은 규칙).
// 한글을 로마자로 옮긴 뒤 두 쪽 모두 자음 뼈대만 남겨(ㄱ·k·c → K, ㅂ·p·b·f → P …) 편집 거리로 비교한다.
const INITIALS = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const MEDIALS = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
const FINALS = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];

export function romanize(text) {
  let out = "";
  for (const ch of text) {
    const v = ch.codePointAt(0);
    if (v >= 0xac00 && v <= 0xd7a3) {
      const i = v - 0xac00;
      out += INITIALS[Math.floor(i / 588)] + MEDIALS[Math.floor((i % 588) / 28)] + FINALS[i % 28];
    } else if (/\p{L}/u.test(ch)) {
      out += ch.toLowerCase();
    }
  }
  return out;
}

export function englishSounds(text) {
  let s = text.toLowerCase().replace(/[^a-z]/g, "")
    .replaceAll("ph", "p").replaceAll("ck", "k").replaceAll("sh", "s").replaceAll("th", "t").replaceAll("qu", "k");
  const vowels = new Set("aeiouy");
  let result = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "r" && i > 0 && vowels.has(s[i - 1]) && (i + 1 >= s.length || !vowels.has(s[i + 1]))) continue;
    result += c;
  }
  return result;
}

export function skeleton(s) {
  const out = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const next = s[i + 1];
    let symbol = null;
    if (c === "c") {
      if (next === "h") { symbol = "C"; i++; } else if (next && "eiy".includes(next)) symbol = "S"; else symbol = "K";
    } else if ("gkqx".includes(c)) symbol = "K";
    else if ("dt".includes(c)) symbol = "T";
    else if ("bpfv".includes(c)) symbol = "P";
    else if ("rl".includes(c)) symbol = "L";
    else if (c === "m") symbol = "M";
    else if (c === "n") symbol = "N";
    else if (c === "j") symbol = "C";
    else if ("sz".includes(c)) symbol = "S";
    if (symbol && out[out.length - 1] !== symbol) out.push(symbol);
  }
  return out;
}

function levenshtein(a, b) {
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const cur = [i + 1];
    for (let j = 0; j < b.length; j++) {
      cur.push(Math.min(prev[j + 1] + 1, cur[j] + 1, prev[j] + (a[i] === b[j] ? 0 : 1)));
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(korean, english) {
  const a = skeleton(romanize(korean));
  const b = skeleton(englishSounds(english));
  if (a.length < 3 || b.length < 2) return 0;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

/** 짧은 말은 자음 뼈대가 완전히 같아야(아비투스 PTS ≠ Abbot PT), 긴 말은 60% 이상 비슷해야 같은 말로 본다. */
export function phoneticMatches(korean, english) {
  const size = skeleton(romanize(korean)).length;
  const score = similarity(korean, english);
  return size <= 3 ? score >= 0.999 : score >= 0.6;
}
