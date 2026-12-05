// 내 색 고르기(1.38.5, 사용자 “색깔 사용자가 선택해서 저장할 수 있게도 해라”).
// 색 줄 끝의 ＋를 누르면 운영체제 색 고르기 창이 열리고, 고른 색은 색 줄에 저장돼 다음에도 남는다.
// 내 색은 오른쪽 클릭(휴대폰은 길게 누르기)으로 뺀다.
import { el } from "./lib/util.js";
import { addCustomColor, removeCustomColor, isCustom, colorByKey } from "./lib/colors.js";
import { popMenu } from "./rail.js";

/** 색 고르기 창을 열고, 고르면 저장한 뒤 그 색 열쇠로 onPicked를 부른다. 누른 그 자리에서 불러야 창이 열린다. */
export function pickCustomColor(onPicked, start = "#ff8a00") {
  const input = el("input", { type: "color", value: start, "aria-hidden": "true", tabindex: "-1",
    style: { position: "fixed", left: "0", top: "0", width: "1px", height: "1px", opacity: "0", pointerEvents: "none" } });
  document.body.append(input);
  const done = () => setTimeout(() => input.remove(), 0);
  input.addEventListener("change", () => { const key = addCustomColor(input.value); done(); if (key) onPicked(key); }, { once: true });
  input.addEventListener("cancel", done, { once: true });
  input.click();
}

/** 색 줄 끝의 ＋ 단추. dot이면 단추 자체가 동그라미(분류 탭 툴바), 아니면 동그라미를 품은 단추(막대) */
export function addColorButton(onPicked, { dot = false, className = "swatch-btn" } = {}) {
  const title = "내 색 더하기 (색을 골라 색 줄에 저장)";
  const ring = el("span.swatch.swatch-add", { "aria-hidden": "true" });
  return el(`button.${dot ? "rb-swatch" : className}.add-color`, {
    type: "button", title, "aria-label": title,
    onmousedown: (e) => e.preventDefault(),
    onclick: (e) => { e.stopPropagation(); pickCustomColor(onPicked); },
  }, dot ? null : ring);
}

/** 내 색 단추에 ‘빼기’ 메뉴를 단다(오른쪽 클릭·길게 누르기) */
export function customColorMenu(btn, key, after) {
  if (!isCustom(key)) return btn;
  btn.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    popMenu(e, [{ label: `${colorByKey(key).name} 빼기`, run: () => { removeCustomColor(key); after?.(); } }]);
  });
  return btn;
}
