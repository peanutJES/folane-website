// 창 진입점: 열 파일이 있으면 문서 화면, 없으면 시작 화면
import "./glass.js";
import { Reader } from "./reader.js";
import { Welcome } from "./welcome.js";
import { startWinter } from "./winter.js";
import { watchTimer } from "./studytimer.js";

const info = await window.yeobaek.info();
document.documentElement.classList.add(`platform-${info.platform}`);
const root = document.getElementById("app");
const doc = await window.yeobaek.loadDocument();

// 처음 실행했을 때는 메인 프로세스가 ‘Folane 둘러보기’를 한 번 띄운다(1.8, 예전의 사용 방법 창 대신)

if (!doc.path) {
  await new Welcome(root, info).render();
  startWinter("library");
  watchTimer();
} else if (doc.error) {
  // 열 수 없는 일러스트·포토샵 파일(1.13): 까닭과 고치는 법을 보여 준다
  const box = document.createElement("div");
  box.className = "open-error";
  const h = document.createElement("h2"); h.textContent = `${doc.name}을(를) 열지 못했습니다`;
  const p = document.createElement("p"); p.textContent = doc.error;
  box.append(h, p);
  root.append(box);
  window.yeobaek.setTitle(`${doc.name} — Folane`);
  if (info.selftest) await window.yeobaek.finishSelftest({ openError: doc.error });
} else {
  const reader = new Reader(root, doc, info);
  window.reader = reader;
  await reader.init();
  startWinter("reader", { hosts: () => [[reader.stage, { density: 1 / 15000, max: 60 }], [reader.railEl, { density: 1 / 12000, max: 40, drift: 20 }]] });
  // 옵시디언 노트의 ‘Folane에서 보기’로 열었으면 그 쪽·그 표시로(1.26)
  if (doc.jump) setTimeout(() => reader.jumpTo(doc.jump), 400);
  if (info.selftest) (await import("./selftest.js")).run(reader);
}
