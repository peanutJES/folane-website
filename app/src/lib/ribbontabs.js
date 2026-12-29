// 툴바에서 통째로 감춘 분류(1.40, 사용자 “버튼이 너무 많다”). 툴바·툴바 꾸미기와, ‘공부’를 감췄는지 보는 라이브러리·시작 화면·고른 글 막대가 함께 쓴다.
// 맥판 ToolbarLayout.swift도 같은 이름(ribbonHiddenTabs)과 같은 규칙을 쓴다.
import { store, save } from "./util.js";

export const TAB_IDS = ["mark", "insert", "ai", "study", "view", "tools"];
const KEY = "ribbonHiddenTabs";

export function hiddenTabs() {
  const v = store(KEY, []);
  const ids = Array.isArray(v) ? TAB_IDS.filter((id) => v.includes(id)) : [];
  return ids.length >= TAB_IDS.length ? [] : ids; // 모두 감춘 값은 쓰지 않는다
}

/** 분류 하나를 감추거나 다시 보인다. 마지막 하나는 감추지 못한다(false) */
export function setTabHidden(id, hidden) {
  const next = hiddenTabs().filter((x) => x !== id);
  if (hidden) next.push(id);
  if (next.length >= TAB_IDS.length) return false;
  save(KEY, next);
  window.dispatchEvent(new CustomEvent("folane:tabs"));
  return true;
}

export function showAllTabs() { save(KEY, []); window.dispatchEvent(new CustomEvent("folane:tabs")); }

/** ‘공부’를 감추면 고른 글 막대의 ‘복습 카드’와 라이브러리·시작 화면의 공부 칸도 감춘다(카드와 기록은 그대로 둔다) */
export const studyHidden = () => hiddenTabs().includes("study");

/** 다른 화면(문서 탭·라이브러리 탭)에서 바꿔도 알린다 */
export function onTabsChange(fn) {
  window.addEventListener("folane:tabs", fn);
  window.addEventListener("storage", (e) => { if (e.key === `yeobaek.${KEY}`) fn(); });
}
