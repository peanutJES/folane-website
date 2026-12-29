// 내 라이브러리(조테로식): 왼쪽은 최근에 읽은 문서와 라이브러리 폴더의 분류 나무, 오른쪽은 고른 분류의 PDF.
// 분류는 실제 폴더다. Google Drive로 맞추는 폴더는 별도의 전용 화면에서 관리한다.
import { el, iconEl, iconButton, lockForClose } from "./lib/util.js";
import { popMenu } from "./rail.js";
import { projectsAvailable, initProjects, loadProjects, sidebarSection, projectDetail, projectExists, projectList, projectAsking, flushProjects, addMenu, markSearchInto, scopeDetail, forgetFiles } from "./projects-ui.js";
import { allFiles } from "./lib/projectindex.js";
import { startWinter, season, winterOn, setWinter } from "./winter.js";
import { S, data, progressText, subscribe, today } from "./lib/studystore.js";
import { timerPill, watchTimer } from "./studytimer.js";
import { studyLog } from "./studylog.js";
import { cardList } from "./cards.js";
import { studyHidden, onTabsChange } from "./lib/ribbontabs.js";

/** 경로의 마지막 폴더 이름(‘Folane 라이브러리’, 1.8에서 쓰던 사람은 ‘여백 라이브러리’) */
const baseName = (p) => (p ? String(p).split(/[\\/]/).pop() : "Folane 라이브러리");

const root = document.getElementById("app");
const lib = window.yeobaek.library;
const driveView = new URLSearchParams(location.search).get("view") === "drive";

/** place: { kind: "recent" } | { kind: "local", path } | { kind: "drive" }(1.36.3: Google Drive와 맞추는 기기 폴더) */
const state = {
  place: { kind: "recent" },
  local: null, // { root, defaultRoot, tree, recent, syncLabel, syncFolders }
  files: [],
  collapsed: new Set(),
  filter: "",
};

const info = await window.yeobaek.info();
document.documentElement.classList.add(`platform-${info.platform}`);
// 문서 화면의 ‘라이브러리 폴더에 넣기’에서 폴더를 바꾸거나 문서를 넣으면 다시 읽는다
if (!driveView) window.yeobaek.on("library:changed", () => (loadLocal.started ? refreshShown() : loadLocal()));

// 구글 드라이브 연결(1.35): 라이브러리 폴더 ↔ 드라이브 ‘Folane’ 폴더. 이 빌드에 연결 정보가 없으면 숨긴다
const drive = driveView ? lib.drive : null;
let driveState = drive ? await drive.state().catch(() => null) : null;
let displayedFiles = "";
drive?.onChange?.(() => updateDrive());

// 1.36.3(지인 “라이브러리 구드 연동이 안 되는 것 같음”): Drive와 맞추는 기기 폴더는 라이브러리와 겹치지 않게 따로 두므로
// 예전에는 Drive 창에서만 PDF가 보였다. 이제 라이브러리 왼쪽에 ‘Google Drive’ 칸을 두고 거기서 바로 연다.
// 안드로이드는 Drive 목록·상태를 Drive 화면에서만 읽으므로(Native.drivePage) 라이브러리에는 Drive 화면으로 가는 단추만 둔다(Codex 검토)
const onAndroid = document.documentElement.classList.contains("platform-android");
const libDrive = !driveView && lib.drive?.state ? lib.drive : null;
let libDriveState = libDrive && !onAndroid ? await libDrive.state().catch(() => null) : null;
const driveKey = (d) => `${d?.available}|${d?.connected}|${d?.root}|${d?.remote?.name}|${d?.email}`;
libDrive?.onChange?.(async () => {
  if (onAndroid) return;
  libDriveState = await libDrive.state().catch(() => libDriveState);
  if (!loadLocal.started) return;
  // 파일마다 오는 진행 알림에는 다시 그리지 않고(입력·AI 답이 지워지지 않게), 동기화가 끝나면 다시 읽어 달라진 곳만 그린다
  if (!libDriveState?.busy) refreshShown(); else if (noDialog()) drawChanges();
});
const driveReady = () => !!(libDriveState?.available && libDriveState.connected && libDriveState.root);
// 1.38(사용자 “구글 드라이브가 연결되면 라이브러리에도 구글드라이브 안 폴더가 보이는 것도 맞지요?”): Drive 맞추는 폴더의 하위 폴더를
// 라이브러리 분류처럼 왼쪽 나무로 보인다. 폴더 목록은 맞춘 PDF의 자리("폴더/문서.pdf")에서 만든다
let driveFiles = [];
async function loadDriveFiles() {
  const r = driveReady() ? await libDrive.files(libDriveState.root).catch(() => null) : null;
  driveFiles = r?.ok ? r.value : [];
  return r;
}
function driveTree() {
  const rootNode = { id: "drive", name: libDriveState?.remote?.name || "Google Drive", count: 0, children: [] };
  const byPath = new Map([["", rootNode]]);
  for (const f of driveFiles) {
    const parts = String(f.name).split("/");
    parts.pop();
    let cur = rootNode, acc = "";
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      if (!byPath.has(acc)) { const n = { id: `drive:${acc}`, name: part, count: 0, children: [] }; byPath.set(acc, n); cur.children.push(n); }
      cur = byPath.get(acc);
    }
    cur.count++;
  }
  const sort = (n) => { n.children.sort((a, b) => a.name.localeCompare(b.name, "ko")); n.children.forEach(sort); };
  sort(rootNode);
  return rootNode;
}

async function updateDrive() {
  driveState = await drive.state().catch(() => driveState);
  renderDrive();
}
function driveText(d) {
  if (d.busy) return d.total ? `동기화 중 ${d.done}/${d.total}` : "동기화 중…";
  if (d.error) return d.error;
  if (!d.lastSync) return d.manual ? "‘동기화’를 누르십시오." : "곧 동기화합니다.";
  const mins = Math.round((Date.now() - d.lastSync) / 60000);
  return mins < 1 ? "동기화가 완료되었습니다." : mins < 60 ? `${mins}분 전에 동기화했습니다.` : `${fmtDate(new Date(d.lastSync).toISOString())}에 동기화했습니다.`;
}
async function driveConnect(btn) {
  btn.disabled = true;
  btn.textContent = driveState?.manual ? "Google 계정을 선택하십시오…" : "브라우저에서 로그인하십시오…";
  const r = await drive.connect();
  if (!r.ok) toast(r.error);
  else toast("연결했습니다. 동기화할 폴더를 확인하십시오.");
  await updateDrive();
}
function driveBox() {
  const d = driveState;
  if (!d?.available) return el("section.drive-box", {}, el("p.drive-note", { text: "이 버전에서는 Google Drive를 연결할 수 없습니다." }));
  if (!d.connected) {
    const btn = el("button.btn.drive-connect", { type: "button", disabled: d.busy, onclick: () => driveConnect(btn) }, iconEl("cloud"), "Google Drive 연결");
    return el("section.drive-box", {}, el("h2", { text: "Google 계정" }), btn);
  }
  const active = d.enabled;
  return el(`div.drive-box.on${d.error ? ".err" : ""}`, {},
    el("div.drive-row", {}, el("span.drive-dot", { "aria-hidden": "true" }),
      el("div.drive-t", {}, el("b", { text: "Google 계정" }), el("span", { text: d.email || "" })),
      iconButton("more", "드라이브 연결 메뉴", (e) => popMenu(e, [
        { label: "연결 끊기", run: disconnectDrive },
      ]))),
    active ? el("p.drive-status", { role: "status" }, d.busy ? el("span.spinner.small") : null, el("span", { text: driveText(d) })) : null);
}

/**
 * 웹판: Drive에 있던 PDF를 먼저 가져오게 한다(2026-12-05 사용자 “왜 바로 해야 하는지 설명하는 창과 함께 강제해, Drive에 PDF 없을 사람도 있으니 잘 해봐”).
 * Google 정책(drive.file)상 Drive 웹·다른 앱으로 올린 PDF는 Google 창에서 골라 줘야 Folane이 볼 수 있고, 고르지 않으면 동기화해도 안 보여 오류로 오해한다.
 * 동기화 폴더를 정할 때와 그 폴더로 처음 동기화할 때 띄우고, 닫기 대신 ‘가져오기’와 ‘Drive에 PDF가 없습니다’ 둘 중 하나를 고르게 한다. 폴더마다 한 번.
 * 돌려줌: true면 이어서 진행
 */
const importKey = () => `folane.pdfImportDone.${driveState?.sub || driveState?.email || "?"}.${driveState?.remote?.id || "default"}`;
function requirePdfImport() {
  if (!document.documentElement.classList.contains("platform-web") || !drive?.pickFiles) return Promise.resolve(true);
  try { if (localStorage.getItem(importKey()) === "1") return Promise.resolve(true); } catch { return Promise.resolve(true); }
  const done = () => { try { localStorage.setItem(importKey(), "1"); } catch { /* 무시 */ } };
  return new Promise((resolve) => {
    const show = (message = "") => {
      const note = el("p.drive-gate-status", { role: "status", text: message });
      const close = () => { dlg.close(); dlg.remove(); };
      const none = el("button.btn", { type: "button", text: "Drive에 PDF가 없습니다", onclick: () => { done(); close(); resolve(true); } });
      const pick = el("button.btn.primary", { type: "button", text: "Drive에서 불러오기", onclick: async () => {
        close();
        const r = await drive.pickFiles(driveState?.sub || driveState?.email);
        if (r?.ok) { done(); toast(`PDF ${r.value.count}개를 가져왔습니다. 동기화하면 이 브라우저로 받습니다.`); displayedFiles = ""; resolve(true); return; }
        show(r?.error ? `${r.error} 다시 고르거나, Drive에 PDF가 없으면 ‘Drive에 PDF가 없습니다’를 누르십시오.` : "PDF를 고르지 않았습니다.");
      } });
      const dlg = el("dialog.drive-picker.drive-guide-dialog.drive-import-gate", { "aria-label": "Drive에 있던 PDF 불러오기" },
        el("h2", { text: "Drive에 있던 PDF를 먼저 불러오십시오" }),
        el("p.drive-note", { text: "Google 정책상 Folane은 Drive 웹이나 다른 앱으로 올린 PDF를 바로 볼 수 없습니다. Google 창에서 한 번 골라 주어야 그 PDF가 이 브라우저와 동기화됩니다. 고르지 않은 PDF는 동기화해도 보이지 않습니다." }),
        el("figure.drive-pick-guide", {}, el("img", { src: "assets/drive-web-pdf.gif", alt: "Google 창에서 PDF를 차례로 눌러 고르고 ‘선택’을 누르면 Folane이 받는다는 안내 그림" })),
        el("p.drive-note", { text: "한 번 불러온 PDF는 다시 고르지 않아도 되고, Folane에서 ‘PDF 불러오기’로 넣은 PDF는 고를 필요가 없습니다. Drive에 아직 PDF가 없으면 ‘Drive에 PDF가 없습니다’를 누르십시오." }),
        note,
        el("footer.drive-actions.end", {}, none, pick));
      dlg.addEventListener("cancel", (event) => event.preventDefault());
      document.body.append(dlg);
      dlg.showModal();
      pick.focus();
    };
    show();
  });
}

async function driveSync() {
  if (!(await requirePdfImport())) return;
  const result = await drive.sync();
  if (!result.ok) toast(result.error);
  await updateDrive();
}

async function disconnectDrive() {
  if (!confirm("이 기기에서 구글 드라이브 연결을 끊겠습니까? 드라이브와 이 기기의 파일은 그대로 남습니다.")) return;
  const result = await drive.disconnect();
  if (!result.ok) toast(result.error);
  else toast("이 기기에서 Google Drive 연결을 끊었습니다.");
  await updateDrive();
}

async function chooseDriveRoot() {
  const result = await drive.setRoot();
  if (!result?.ok && result?.error) toast(result.error);
  await updateDrive();
}

/** Drive에서 PDF 고르기(1.35.3): 구글 정책상 Folane은 직접 골라 준 PDF만 열 수 있다. 구글 선택 창에서 여러 개를 한 번에 고른다 */
/**
 * Google 고르기 창을 열기 전에 무엇을 누르는지 그림으로 먼저 보여 준다(2026-12-05 사용자 요청). 열면 true.
 * 안드로이드는 Chrome이 화면을 다 덮고, 웹판은 Google 창이 이 화면 위에 바로 떠서 그 사이에 띄울 자리가 없기 때문이다.
 * 맥·윈도우는 Google 창 위에 따로 뜨는 안내 창(main.js·PickGuidePanel)을 쓴다. ‘다음부터 바로 열기’를 고르면 묻지 않는다.
 */
const PICK_GUIDES = {
  "android-pdf": { gif: "drive-pdf-pick-touch", title: "Google 창에서 PDF 고르기", text: "Google 창에서 ‘계속’을 누르고, PDF를 길게 눌러 여러 개 고른 뒤 ‘삽입’을 누르십시오. Folane으로 돌아오면 저절로 받습니다.", alt: "Google 창에서 ‘계속’을 누르고, PDF를 길게 눌러 여러 개 고른 뒤 ‘삽입’을 누르면 Folane이 받는다는 안내 그림" },
  "web-pdf": { gif: "drive-web-pdf", title: "Google 창에서 PDF 고르기", text: "곧 뜨는 Google 창에서 가져올 PDF를 누르고 오른쪽 아래의 ‘선택’을 누르십시오. 여러 개는 차례로 누르면 함께 골라지고(컴퓨터에서는 Ctrl이나 ⌘을 누른 채), 고른 PDF는 Folane이 저절로 받습니다.", alt: "Google 창에서 PDF를 차례로 눌러 고르고 ‘선택’을 누르면 Folane이 받는다는 안내 그림" },
  "web-folder": { gif: "drive-web-folder", title: "Google 창에서 폴더 고르기", text: "곧 뜨는 Google 창에서 동기화할 폴더를 한 번 누르고 오른쪽 아래의 ‘선택’을 누르십시오. 그다음 이 창의 ‘이 폴더 사용’을 누르면 됩니다.", alt: "Google 창에서 폴더를 누르고 ‘선택’을 누른 뒤 Folane에서 ‘이 폴더 사용’을 누르는 안내 그림" },
};
function pickGuide(kind) {
  const web = document.documentElement.classList.contains("platform-web");
  const key = web ? `web-${kind}` : onAndroid && kind === "pdf" ? "android-pdf" : null;
  const guide = key && PICK_GUIDES[key];
  if (!guide) return Promise.resolve(true);
  const skipKey = `folane.pickGuide.skip.${key}`;
  try { if (localStorage.getItem(skipKey) === "1") return Promise.resolve(true); } catch { /* 저장소를 못 쓰면 늘 보여 준다 */ }
  return new Promise((resolve) => {
    let settled = false;
    const skip = el("input", { type: "checkbox" });
    const done = (go) => {
      if (settled) return; settled = true;
      if (go && skip.checked) { try { localStorage.setItem(skipKey, "1"); } catch { /* 무시 */ } }
      dlg.close(); dlg.remove(); resolve(go);
    };
    const dlg = el("dialog.drive-picker.drive-guide-dialog", { "aria-label": guide.title },
      el("h2", { text: guide.title }),
      el("figure.drive-pick-guide", {}, el("img", { src: `assets/${guide.gif}.gif`, alt: guide.alt })),
      el("p.drive-note", { text: guide.text }),
      el("label.drive-guide-skip", {}, skip, el("span", { text: "다음부터는 이 안내 없이 바로 엽니다" })),
      el("footer.drive-actions.end", {},
        el("button.btn", { type: "button", text: "취소", onclick: () => done(false) }),
        el("button.btn.primary", { type: "button", text: "Google 창 열기", onclick: () => done(true) })));
    dlg.addEventListener("cancel", (event) => { event.preventDefault(); done(false); });
    document.body.append(dlg);
    dlg.showModal();
  });
}

async function pickDrivePdfs(btn) {
  if (!(await pickGuide("pdf"))) return;
  if (btn) { btn.disabled = true; btn.textContent = "브라우저의 Google 창에서 PDF를 고르십시오…"; }
  const result = await drive.pickFiles(driveState?.sub || driveState?.email);
  if (!result?.ok) toast(result?.error || "PDF를 고르지 않았습니다.");
  else toast(`PDF ${result.value.count}개를 가져왔습니다. 이 기기 폴더로 받는 중입니다.`);
  displayedFiles = "";
  await updateDrive();
}

async function importDriveFiles() {
  const result = await drive.importFiles();
  if (!result?.ok) toast(result?.error || "PDF를 넣지 못했습니다.");
  displayedFiles = "";
  await updateDrive();
}

function driveFolderId(value) {
  const link = new URL(value.trim());
  if (link.origin !== "https://drive.google.com" || link.username || link.password) return null;
  return link.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{1,200})\/?$/)?.[1] ?? null;
}

function chooseRemoteFolder() {
  if (document.querySelector(".drive-picker[open]")) return;
  const current = driveState.remote;
  const account = driveState.sub || driveState.email;
  const entries = new Map();
  if (current) entries.set(current.id, current);
  let place = current?.id ?? null;
  let loading = true;
  let busy = false;
  let picking = false;
  const path = el("p.drive-picker-path", { "aria-live": "polite" });
  const back = el("button.btn", { type: "button", text: "상위 폴더", onclick: () => openFolder(parentOf(place)) });
  const search = el("input.drive-select", { type: "search", placeholder: "폴더 이름 검색", "aria-label": "폴더 이름 검색", oninput: render });
  const list = el("div.drive-folder-list", { tabindex: "0", role: "region", "aria-label": "Google Drive 폴더 목록" });
  const status = el("p.drive-note.drive-picker-status", { role: "status" });
  const link = el("input.drive-select", { type: "url", inputmode: "url", placeholder: "Google Drive 폴더 링크", "aria-label": "Google Drive 폴더 링크" });
  const folderName = el("input.drive-select", { maxlength: "128", placeholder: "새 폴더 이름", "aria-label": "새 폴더 이름" });
  const controls = [back, search, link, folderName];
  const folderButton = (label, apply) => {
    const btn = el("button.btn", { type: "button", text: label, onclick: () => run(apply) });
    controls.push(btn);
    return btn;
  };
  const parentOf = (id) => entries.get(id)?.parents?.find((parent) => parent !== id && entries.has(parent)) ?? null;
  const connectedAccount = () => driveState?.sub || driveState?.email;
  const checkAccount = () => {
    if (connectedAccount() !== account) throw new Error("연결한 Google 계정이 바뀌었습니다. 폴더 창을 다시 여십시오.");
  };

  function openFolder(id) {
    place = id;
    search.value = "";
    render();
    list.scrollTop = 0;
    list.focus();
  }
  function render() {
    const query = search.value.trim().normalize("NFC").toLocaleLowerCase("ko");
    const next = [...entries.values()].filter((item) => query ? item.name.normalize("NFC").toLocaleLowerCase("ko").includes(query) : parentOf(item.id) === place);
    next.sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true }));
    const names = [];
    const seen = new Set();
    for (let id = place; id && !seen.has(id); id = parentOf(id)) {
      seen.add(id);
      names.unshift(entries.get(id)?.name || "Google Drive 폴더");
    }
    path.textContent = ["사용할 수 있는 폴더", ...names].join(" / ");
    path.title = path.textContent;
    controls.forEach((control) => { control.disabled = busy; });
    back.disabled = busy || !place;
    use.disabled = busy || !place || !entries.has(place);
    list.replaceChildren(...next.map((item) => el("button.btn.drive-folder-entry", {
      type: "button", disabled: busy, onclick: () => openFolder(item.id), title: item.name,
    }, iconEl("folder"), el("span", { text: item.name }),
    query && parentOf(item.id) ? el("small", { text: entries.get(parentOf(item.id)).name }) : null)));
    if (!next.length) list.append(el("p.drive-note.drive-picker-empty", {
      text: loading ? "폴더를 불러오는 중입니다…" : query ? "이 이름에 맞는 폴더가 없습니다." :
        place ? "Folane에서 열 수 있는 하위 폴더가 없습니다." : "연결된 폴더가 없습니다. 사용할 Drive 폴더의 링크를 붙여넣으십시오.",
    }));
  }

  async function run(operation) {
    if (busy) return;
    busy = true;
    status.textContent = "";
    render();
    try { checkAccount(); await operation(); }
    catch (error) { if (dialog.open) status.textContent = error.message; }
    finally {
      busy = false;
      if (dialog.open) render();
    }
  }

  async function useFolder(id) {
    if (id !== (current?.id ?? null) && !confirm("동기화 폴더를 바꾸겠습니까? 설정한 뒤 ‘동기화 시작’을 다시 누르십시오.")) return;
    const result = await drive.setRemoteRoot(id, account);
    if (!result?.ok) throw new Error(result?.error || "Drive 폴더를 설정하지 못했습니다.");
    dialog.close();
    await updateDrive();
    // 폴더를 정하면 그 안 PDF를 바로 고르게 한다(1.35.3). 웹판은 설명 창과 함께 꼭 고르게 한다(requirePdfImport)
    if (document.documentElement.classList.contains("platform-web")) { await requirePdfImport(); await updateDrive(); return; }
    if (drive.pickFiles && confirm("이 폴더의 PDF를 Folane에서 열려면 Google 선택 창에서 PDF를 한 번 골라 줘야 합니다(Google 정책). 지금 고르겠습니까?")) await pickDrivePdfs(null);
  }

  async function addFolder(id) {
    if (!id && !(await pickGuide("folder"))) return;
    status.textContent = id ? "Drive 폴더를 확인하는 중입니다. 권한이 필요하면 Google 화면이 열립니다." : "Google 화면에서 폴더에 대한 접근을 허용하십시오.";
    picking = true;
    // 브라우저의 Google 창에서 무엇을 누르는지 움직이는 그림으로 보여 준다(2026-12-05 사용자 요청, 가상으로 그린 안내 scripts/guide-gif).
    // 웹판은 Google 창이 이 화면 위에 바로 떠서 넣지 않는다
    guide.hidden = !!id || document.documentElement.classList.contains("platform-web");
    dialog.classList.toggle("drive-picking", !guide.hidden);
    try {
      const result = await drive.pickRemoteFolder(id, account);
      if (!result?.ok) throw new Error(result?.error || "폴더를 고르지 않았습니다.");
      if (!result.value || !dialog.open) return;
      checkAccount();
      entries.set(result.value.id, result.value);
      link.value = "";
      linkMethods.open = false;
      status.textContent = "폴더를 확인했습니다. 아래의 ‘이 폴더 사용’을 누르십시오.";
      openFolder(result.value.id);
    } finally { picking = false; guide.hidden = true; dialog.classList.remove("drive-picking"); }
  }

  const use = folderButton("이 폴더 사용", () => useFolder(place));
  use.classList.add("primary");
  const defaultFolder = folderButton("기본 Folane 폴더 사용", () => useFolder(null));
  const addLink = folderButton("폴더 추가", async () => {
    let id;
    try { id = driveFolderId(link.value); } catch { /* 잘못된 링크는 아래에서 안내한다. */ }
    if (!id || id === "root") throw new Error("Google Drive에서 폴더를 열고 주소창의 링크를 복사하십시오.");
    await addFolder(id);
  });
  // 목록에는 Folane이 만든 폴더와 Google 창에서 고른 폴더만 나온다(drive.file). 내 드라이브의 다른 폴더를 고르는 단추를 늘 보이게 둔다(2026-12-05 사용자 “구글 드라이브 목록이 안 나온다”)
  const browse = folderButton("Drive에서 동기화할 폴더 고르기…", () => addFolder(null));
  // 2026-12-05 사용자 “그 버튼이 잘 안 보인다”: 목록 위에 Drive 로고와 함께 창 너비로 둔다
  browse.classList.add("drive-browse");
  browse.prepend(el("img", { src: "assets/google-drive.png", alt: "" }));
  const create = folderButton("폴더 만들기", async () => {
    if (!folderName.value.trim()) throw new Error("새 폴더 이름을 적으십시오.");
    const result = await drive.createRemoteFolder(folderName.value, place, account);
    if (!result?.ok) throw new Error(result?.error || "폴더를 만들지 못했습니다.");
    if (!dialog.open) return;
    checkAccount();
    entries.set(result.value.id, result.value);
    folderName.value = "";
    createMethods.open = false;
    status.textContent = "폴더를 만들었습니다. 아래의 ‘이 폴더 사용’을 누르십시오.";
    openFolder(result.value.id);
  });
  const guide = el("figure.drive-pick-guide", { hidden: true },
    el("img", { src: "assets/drive-folder-pick.gif", alt: "Google 창에서 폴더를 한 번 누르고 ‘삽입’을 누른 뒤, Folane으로 돌아와 ‘이 폴더 사용’을 누르는 안내 그림" }));
  const linkRow = el("form.drive-actions", { onsubmit: (event) => { event.preventDefault(); addLink.click(); } }, link, addLink);
  const linkMethods = el("details.drive-picker-more", {},
    el("summary", { text: "폴더 링크로 추가" }), linkRow);
  const createMethods = el("details.drive-picker-more", {},
    el("summary", { text: "새 폴더 만들기" }),
    el("form.drive-actions", { onsubmit: (event) => { event.preventDefault(); create.click(); } }, folderName, create));
  const dialog = el("dialog.drive-picker", { "aria-label": "동기화할 Google Drive 폴더 고르기" },
    el("header.drive-picker-head", {},
      el("h2", { text: "동기화할 Google Drive 폴더" }),
      drive.pickRemoteFolder ? el("div.drive-picker-browse", {}, browse,
        el("p.drive-note", { text: "목록에는 Folane이 만든 폴더와 Google 창에서 고른 폴더만 나옵니다(Google 정책). 내 드라이브의 다른 폴더는 위의 ‘Drive에서 동기화할 폴더 고르기’를 눌러 Google 창에서 고르십시오." })) : null,
      el("div.drive-picker-location", {}, back, path), search),
    list,
    el("section.drive-picker-options", {},
      guide, drive.pickRemoteFolder ? linkMethods : null, createMethods, status),
    el("footer.drive-actions.end", {}, defaultFolder,
      el("button.btn", { type: "button", text: "취소", onclick: () => dialog.close() }), use));
  dialog.addEventListener("close", () => {
    if (picking) drive.cancelRemotePicker?.().catch(() => {});
    dialog.remove();
  });
  document.body.append(dialog);
  render();
  dialog.showModal();
  list.focus();
  drive.folders(account).then((result) => {
    if (!dialog.open) return;
    checkAccount();
    if (!result?.ok) throw new Error(result?.error || "Drive 폴더 목록을 불러오지 못했습니다.");
    for (const item of result.value) entries.set(item.id, item);
  }).catch((error) => { if (dialog.open) status.textContent = error.message; }).finally(() => {
    loading = false;
    if (dialog.open) render();
  });
}

async function refreshDriveFiles(d, list) {
  if (d.busy) return;
  const marker = `${String(d.root)}|${d.lastSync ?? ""}|${d.done ?? 0}`;
  if (marker === displayedFiles) return;
  displayedFiles = marker;
  const result = d.root && drive.files ? await drive.files(d.root).catch(() => null) : null;
  if (marker !== displayedFiles) return;
  const files = result?.ok ? result.value : [];
  // 1.37.2: 줄마다 지우기(이 기기 사본은 지우고, Drive 사본은 다음 동기화 때 Drive 휴지통으로)
  // 1.38(사용자 “라이브러리에도 구글드라이브 안 폴더가 보이는 것”): Drive 안 폴더마다 머리줄을 두고 그 아래에 PDF를 묶어 보인다
  const dirOf = (f) => { const i = String(f.name).lastIndexOf("/"); return i < 0 ? "" : f.name.slice(0, i); };
  const sorted = [...files].sort((a, b) => dirOf(a).localeCompare(dirOf(b), "ko") || a.name.localeCompare(b.name, "ko"));
  const rows = [];
  let cur = null;
  for (const file of sorted) {
    const dir = dirOf(file);
    if (dir !== cur) {
      cur = dir;
      if (dir || sorted.some((f) => dirOf(f))) rows.push(el("div.drive-folder-h", {}, iconEl(dir ? "folder" : "cloud"), el("span", { text: dir ? dir.split("/").join(" › ") : "맨 위" }), el("small", { text: `${sorted.filter((f) => dirOf(f) === dir).length}` })));
    }
    rows.push(el("div.drive-file-row", {},
      el("button.btn.drive-file", { type: "button", onclick: () => drive.openFile(file.path) }, iconEl("pdf"), String(file.name).split("/").pop()),
      drive.trashFile ? iconButton("trash", "지우기", () => deleteDriveFile(file)) : null));
  }
  if (files.length) list.replaceChildren(...rows);
  else if (d.root && d.connected && drive.pickFiles) {
    const pick = el("button.btn.primary", { type: "button", onclick: () => pickDrivePdfs(pick) }, iconEl("pdf"), "Drive에서 불러오기");
    list.replaceChildren(el("div.drive-empty", {}, el("p.drive-note", { text: "Drive 웹이나 다른 앱으로 올린 PDF는 여기 바로 보이지 않습니다. ‘Drive에서 불러오기’로 한 번만 불러오면 됩니다." }), pick));
  } else list.replaceChildren(el("p.drive-note", { text: d.root ? "이 폴더에 PDF가 없습니다." : "기기 폴더를 고르면 여기에 PDF가 보입니다." }));
}

async function deleteDriveFile(file) {
  const name = String(file.name).split("/").pop();
  if (!(await confirmDelete(`‘${name}’ 문서를 지우겠습니까?`, [whereNote(drive), driveTrashNote]))) return;
  const r = await drive.trashFile(file.path);
  if (!r?.ok) { toast(r?.error || "지우지 못했습니다.", 5200); return; }
  toast(deletesPermanently(drive) ? `‘${name}’ 문서를 지웠습니다` : `‘${name}’ 문서를 휴지통으로 옮겼습니다`);
  displayedFiles = "";
  const list = document.querySelector(".drive-files");
  if (list && driveState) refreshDriveFiles(driveState, list);
}

function renderDrive() {
  const slot = document.querySelector(".drive-slot");
  if (!slot) return;
  const d = driveState;
  const items = [driveBox()];
  if (d?.available) items.push(el("section.drive-box", {},
    el("h2", { text: "동기화할 폴더" }),
    // 1.40(사용자 “동기화를 하면 어느 쪽이 어느 쪽으로 가는지 모르겠다”): 방향과 범위를 늘 보인다
    el("p.drive-note", { text: "기기 폴더의 PDF를 Google Drive 폴더에 올리고, Google Drive 폴더의 PDF를 기기 폴더로 내려받습니다. PDF에 남긴 하이라이트와 메모도 함께 옮겨집니다." }),
    el("p.drive-note", { text: "이 두 폴더에 있는 PDF만 동기화합니다. 내 기기의 라이브러리는 따로 있는 폴더라서 들어가지 않습니다." }),
    el("div.drive-folder-row", {}, el("div.drive-t", {}, el("b", { text: "기기 폴더" }), el("span", { text: d.folderName || d.root || "선택한 폴더가 없습니다." })),
      el("button.btn", { type: "button", text: "폴더 고르기", disabled: d.busy, onclick: chooseDriveRoot })),
    el("div.drive-folder-row", {}, el("div.drive-t", {}, el("b", { text: "Google Drive 폴더" }), el("span", { text: d.remote?.name || "Folane (기본 폴더)" })),
      // 웹판(2026-12-05 사용자 “드라이브 폴더 고르기도 버튼 잘 보이게”): 창 안 단추와 같은 이름, Drive 로고·파란 테두리로
      document.documentElement.classList.contains("platform-web")
        ? el("button.btn.drive-folder-pick", { type: "button", disabled: !d.connected || !drive.folders || d.busy, onclick: chooseRemoteFolder },
          el("img", { src: "assets/google-drive.png", alt: "" }), "Drive에서 동기화할 폴더 고르기")
        : el("button.btn", { type: "button", text: "Drive 폴더 고르기", disabled: !d.connected || !drive.folders || d.busy, onclick: chooseRemoteFolder })),
    el("button.btn.primary.drive-connect", { type: "button", text: d.enabled ? "동기화" : "동기화 시작", disabled: !d.connected || !d.root || d.busy, onclick: driveSync }),
    // 1.36.3(사용자 지인 “매번 액세스 허용을 눌러야 하나?”·“설명이 어렵다”): 동기화하는 중에도 가져오기·넣기를 누를 수 있고,
    // 무엇을 왜 한 번만 하는지 세 단계로 풀어 쓴다. Google은 고를 때마다 ‘허용’ 창을 띄우므로(drive.file 고르기 창은 prompt=consent 필수) 그 창은 없앨 수 없다
    drive.pickFiles && d.connected ? (() => {
      const pick = el("button.btn.drive-connect", { type: "button", onclick: () => pickDrivePdfs(pick) }, iconEl("pdf"), "Drive에서 불러오기");
      return el("div.drive-pick", {}, pick,
        el("ol.drive-steps", {},
          el("li", { text: "단추를 누르면 브라우저에 Google 창이 열립니다." }),
          el("li", { text: "가져올 논문 PDF를 모두 고릅니다. 여러 개를 한꺼번에 고를 수 있습니다." }),
          el("li", { text: "‘허용’을 누르면 끝입니다. 고른 PDF가 이 기기 폴더로 받아집니다." })),
        el("p.drive-note", { text: `한 번 불러온 PDF는 다시 고르지 않아도 됩니다. 새로 올린 논문만 불러오면 됩니다.${d.picked ? ` 지금까지 ${d.picked}개를 가져왔습니다.` : ""}` }),
        el("p.drive-note", { text: "Folane에서 ‘PDF 불러오기’로 넣은 PDF는 이렇게 불러오지 않아도 다른 기기에 바로 보입니다. Google이 Folane에 Drive 전체가 아니라 내가 고른 파일만 열어 주기 때문에, Drive 웹이나 다른 앱으로 직접 올린 PDF만 이렇게 불러옵니다." }));
    })() : null,
    d.root && drive.importFiles ? el("button.btn.drive-connect", { type: "button", text: "PDF 불러오기…", onclick: importDriveFiles }) : null));
  slot.replaceChildren(...items);
  const list = document.querySelector(".drive-files");
  if (list && d?.available) refreshDriveFiles(d, list);
}

function showDrive() {
  document.title = "Google Drive";
  root.replaceChildren(
    el("header.toolbar", {}, el("div.title", {}, el("div.name", { text: "Google Drive" }))),
    el("main.drive-screen", {}, el("div.drive-content", {},
      // 1.35.3(사용자 “모바일 비율 개선: 구글드라이브”): 설정 앱처럼 큰 제목과 한 줄 설명
      el("div.drive-hero", {}, el("img.drive-hero-logo", { src: "assets/google-drive.png", alt: "" }),
        el("div", {}, el("h1", { text: "Google Drive" }), el("p", { text: "같은 Google 계정을 연결한 기기끼리 PDF와 표시를 동기화합니다." }))),
      el("div.drive-slot"),
      drive?.files && drive?.openFile ? el("section.drive-box", {},
        el("div.drive-folder-row", {}, el("h2", { text: "동기화 폴더의 PDF" }),
          drive.revealRoot ? el("button.btn", { type: "button", text: "기기 폴더 열기", onclick: async () => {
            const result = await drive.revealRoot();
            if (!result?.ok && result?.error) toast(result.error);
          } }) : null), el("div.drive-files")) : null)));
  renderDrive();
}

function toast(text, ms = 3600, action = null) {
  document.querySelectorAll(".toast").forEach((t) => t.remove());
  const t = el(`div.toast.flyout${action ? ".has-action" : ""}`, { role: "status" }, el("span", { text }));
  if (action) t.append(el("button.toast-act", { type: "button", text: action.label, onclick: () => { t.remove(); action.run(); } }));
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

const fmtDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
const fmtSize = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`);
const samePlace = (a, b) => a.kind === b.kind && a.path === b.path && a.provider === b.provider && a.id === b.id && a.mode === b.mode;

function flatten(node, depth = 0, key = "id") {
  return node ? [{ depth, node }, ...node.children.flatMap((c) => flatten(c, depth + 1, key))] : [];
}

// ---------- 불러오기 ----------

async function loadLocal({ draw = true } = {}) {
  forgetFiles();
  if (projectsAvailable) await loadProjects();
  const r = await lib.state();
  if (r.ok) state.local = r.value;
  if (state.place.kind === "local" && state.local?.root && !insideRoot(state.place.path)) state.place = { kind: "local", path: state.local.root };
  // 기억해 둔 분류가 그사이 지워졌으면(다른 기기·탐색기에서) 맨 위로(코덱스 검토)
  if (state.place.kind === "local" && state.local?.tree && state.place.path !== state.local.root && !flatten(state.local.tree, 0, "path").some((x) => x.node?.path === state.place.path)) { state.place = { kind: "local", path: state.local.root }; rememberPlace(); }
  // 기억해 둔 프로젝트가 그사이 지워졌으면(다른 기기에서) 맨 위로
  if (state.place.kind === "project" && !loadLocal.started && !projectExists(state.place.id)) { state.place = state.local?.root ? { kind: "local", path: state.local.root } : { kind: "recent" }; rememberPlace(); }
  if (state.place.kind === "recent" && state.local?.root && !loadLocal.started && !loadLocal.restored) state.place = { kind: "local", path: state.local.root };
  loadLocal.started = true;
  if (state.place.kind !== "drive" && driveReady()) await loadDriveFiles();
  await loadFiles({ draw });
}

async function loadFiles({ draw = true } = {}) {
  if (state.place.kind === "project" || state.place.kind === "scope") { if (draw) render(); return; }
  if (state.place.kind === "local") {
    const r = await lib.files(state.place.path);
    state.files = r.ok ? r.value : [];
  } else if (state.place.kind === "drive") {
    const r = await loadDriveFiles();
    // 고른 Drive 폴더의 PDF만(하위 폴더는 왼쪽 나무에서 고른다)
    const dir = state.place.path || "";
    state.files = driveFiles.filter((f) => { const i = f.name.lastIndexOf("/"); return (i < 0 ? "" : f.name.slice(0, i)) === dir; });
    if (r && !r.ok) toast(r.error || "Google Drive 폴더의 파일 목록을 읽지 못했습니다.");
  }
  if (draw) render();
}

/**
 * 라이브러리 탭은 창을 닫을 때까지 살아 있다. 앞으로 올 때마다 그사이 바뀐 것(최근 문서·분류·프로젝트·칠한 문장)을 다시 읽고,
 * 달라진 것이 있을 때만 다시 그린다. 보던 자리와 쓰던 글은 그대로 둔다(1.40)
 */
const shape = {
  main: () => JSON.stringify([state.place, state.local, state.files, projectsAvailable ? projectList() : null, state.place.kind === "drive" ? driveKey(libDriveState) : null]),
  side: () => JSON.stringify([state.place, state.local, projectsAvailable ? projectList() : null, driveKey(libDriveState), driveFiles.map((f) => f.name)]),
};
/** 물음 창이 떠 있으면 그리지 않고, 닫힌 뒤에 다시 본다 */
function noDialog() {
  clearTimeout(noDialog.timer);
  if (!document.querySelector("dialog[open]")) return true;
  noDialog.timer = setTimeout(refreshShown, 400);
  return false;
}
/** 지금 화면에 그려진 것과 달라진 곳만 다시 그린다 */
function drawChanges(content = false) {
  if (content || shape.main() !== shape.drawnMain) redraw();
  else if (shape.side() !== shape.drawnSide) renderSide();
}
async function refreshShown() {
  if (!loadLocal.started) return;
  if (refreshShown.busy) { refreshShown.again = true; return; } // 읽는 중이면 끝난 뒤에 한 번 더
  if (!noDialog()) return;
  refreshShown.busy = true; refreshShown.again = false;
  try {
    const moved = select.count;
    await loadLocal({ draw: false });
    // 메모 모아 보기·찾기는 문서의 크기와 고친 시각으로 새로 칠한 문장이 있는지 안다
    const many = state.place.kind === "project" || state.place.kind === "scope";
    const files = many ? JSON.stringify((await allFiles(true)).map((f) => [f.path, f.size, f.modified])) : null;
    if (select.count !== moved) { refreshShown.again = true; return; } // 그사이 다른 칸을 골랐으면 그 칸으로 다시
    if (!noDialog()) return;
    const content = many && files !== refreshShown.files;
    refreshShown.files = files;
    drawChanges(content);
  } finally {
    refreshShown.busy = false;
    if (refreshShown.again) refreshShown();
  }
}
/** 보던 자리와 쓰던 글, 커서를 둔 채 다시 그린다 */
const TYPING = [".lib-search", ".lib-add input", ".pj-note", ".pj-q", ".pj-ask"];
function redraw() {
  // AI에게 묻는 칸은 쓰던 질문과 답이 있어 왼쪽 칸만
  const at = document.activeElement, field = TYPING.find((sel) => at?.matches?.(sel)), range = field ? [at.selectionStart, at.selectionEnd] : null;
  if (state.place.kind === "project" && projectAsking(state.place.id)) { renderSide(); shape.drawnMain = shape.main(); }
  else {
    const y = root.querySelector(".lib-content")?.scrollTop ?? 0;
    renderSide.keep(render);
    keepScroll(root.querySelector(".lib-content"), y);
  }
  if (!field || at.isConnected) return;
  // 찾기·AI 칸은 문서를 읽은 뒤에 그려지므로 나올 때까지 잠깐 기다린다. 그사이 다른 칸을 고르면 그만둔다
  let left = 40;
  const back = () => {
    const now = root.querySelector(field), on = document.activeElement;
    if (on && on !== document.body && on !== now) return;
    if (!now) { if (left--) setTimeout(back, 50); return; }
    now.focus({ preventScroll: true });
    try { now.setSelectionRange(...range); } catch { /* 이 칸은 자리를 정할 수 없다 */ }
  };
  back();
}
/** 목록이 조금 늦게 채워져도 보던 자리로 돌아간다. 그사이 사용자가 움직이면 그만둔다 */
function keepScroll(box, y) {
  if (!box || !y) return;
  let left = 30;
  const stop = () => { left = 0; };
  for (const ev of ["wheel", "pointerdown", "keydown"]) box.addEventListener(ev, stop, { once: true, passive: true });
  const go = () => { if (!left-- || !box.isConnected) return; box.scrollTop = y; if (Math.abs(box.scrollTop - y) > 1 && left > 0) setTimeout(go, 60); };
  go();
}

const insideRoot = (p) => {
  const r = state.local?.root?.toLowerCase();
  const q = p.toLowerCase();
  return !!r && (q === r || q.startsWith(r + "\\") || q.startsWith(r + "/"));
};
const rootLabel = () => "이 기기";

function select(place) {
  select.count = (select.count ?? 0) + 1;
  clearTimeout(renderList.timer);
  if (place.kind === "local" && !place.path) place = state.local?.root ? { kind: "local", path: state.local.root } : { kind: "recent" };
  state.place = place;
  state.filter = "";
  // 1.38.9(사용자 “라이브러리가 내가 최근에 연 곳으로 열리게”): 문서를 열 때만이 아니라 칸을 옮길 때도 기억한다
  rememberPlace();
  loadFiles();
}

// ---------- 지금 고른 곳의 문서 ----------

function rows() {
  let all = [];
  const p = state.place;
  if (p.kind === "recent") {
    all = (state.local?.recent ?? []).map((f) => ({ id: f.path, name: f.name, detail: placeLabel(f.dir), local: f.path }));
  } else if (p.kind === "local") {
    all = state.files.map((f) => ({ id: f.path, name: f.name, detail: `${fmtDate(f.modified)} · ${fmtSize(f.size)}`, local: f.path }));
  } else if (p.kind === "drive") {
    all = state.files.map((f) => ({ id: f.path, name: f.name.split(/[\\/]/).pop(), detail: `${fmtDate(f.modified)} · ${fmtSize(f.size)}`, local: f.path, drive: true }));
  }
  const q = state.filter.trim().toLowerCase();
  return q ? all.filter((r) => r.name.toLowerCase().includes(q)) : all;
}

function placeLabel(dir) {
  const r = state.local?.root;
  if (r && dir.toLowerCase().startsWith(r.toLowerCase())) {
    const rel = dir.slice(r.length).replace(/^[\\/]+/, "");
    return rel ? `${rootLabel()} › ${rel.split(/[\\/]/).join(" › ")}` : rootLabel();
  }
  return dir;
}

function title() {
  const p = state.place;
  if (p.kind === "recent") return "최근에 읽은 문서";
  if (p.kind === "drive" && p.path) return p.path.split("/").pop();
  if (p.kind === "drive") return libDriveState?.remote?.name ? `Google Drive · ${libDriveState.remote.name}` : "Google Drive";
  return p.path === state.local?.root ? rootLabel() : p.path.split(/[\\/]/).pop();
}

function moveTargets() {
  const out = [];
  if (state.local?.tree) {
    for (const { depth, node } of flatten({ ...state.local.tree, id: state.local.tree.path, children: mapLocal(state.local.tree.children) })) {
      out.push({ place: { kind: "local", path: node.id }, label: `${" ".repeat(depth)}${depth ? node.name : rootLabel()}` });
    }
  }
  return out.filter((t) => !samePlace(t.place, state.place));
}
const mapLocal = (children) => children.map((c) => ({ ...c, id: c.path, children: mapLocal(c.children) }));

// ---------- 하기 ----------

async function chooseRoot(useDefault) {
  const r = await lib.setRoot(useDefault);
  if (!r.ok) { toast(r.error); return; }
  applyRoot(r);
}

/** 구글 드라이브·OneDrive 폴더 바로 연결(그 안에 ‘Folane 라이브러리’) */
async function connectFolder(dir) {
  const r = await lib.connect(dir);
  if (!r.ok) { toast(r.error); return; }
  applyRoot(r);
}

function applyRoot(r) {
  state.local = r.value;
  if (r.value.root) { state.place = { kind: "local", path: r.value.root }; toast(`라이브러리 폴더: ${r.value.root}`); }
  loadFiles();
}

async function newCollection(name) {
  const typed = name.trim();
  const p = state.place;
  if (p.kind === "local" || (p.kind === "recent" && state.local?.root)) {
    const parent = p.kind === "local" ? p.path : state.local.root;
    // 이름 없이 단추만 눌러도 만든다(2026-11-03 사용자 신고 “새 폴더 단추가 안 먹음”): ‘새 분류’, 있으면 ‘새 분류 2’…
    let clean = typed;
    if (!clean) {
      const find = (n) => (n.path === parent ? n : (n.children ?? []).map(find).find(Boolean));
      const names = new Set((find(state.local?.tree ?? {})?.children ?? []).map((c) => c.name));
      clean = "새 분류";
      for (let k = 2; names.has(clean); k++) clean = `새 분류 ${k}`;
    }
    const r = await lib.mkdir(parent, clean);
    if (!r.ok) { toast(r.error); return; }
    state.collapsed.delete(parent);
    const s = await lib.state();
    if (s.ok) state.local = s.value;
    select({ kind: "local", path: r.value });
    toast(`‘${clean}’ 분류를 만들었습니다`);
  } else {
    toast("먼저 라이브러리 폴더를 정하십시오");
  }
}

/** PDF를 분류에 복사해 넣는다(원본은 그대로) */
async function addFiles(files, target = state.place) {
  const pdfs = files.filter((f) => /\.pdf$/i.test(f));
  if (!pdfs.length) { toast("PDF 파일만 넣을 수 있습니다"); return; }
  let dest = target;
  if (dest.kind === "recent" && state.local?.root) dest = { kind: "local", path: state.local.root };
  if (dest.kind === "local") {
    const r = await lib.add(pdfs, dest.path);
    if (!r.ok) { toast(r.error); return; }
    const s = await lib.state();
    if (s.ok) state.local = s.value;
    toast(`${r.value.length}개를 넣었습니다`);
    loadFiles();
  } else {
    toast("먼저 라이브러리 폴더를 정하십시오");
  }
}

async function chooseFiles() {
  const files = await lib.chooseFiles();
  if (files.length) addFiles(files);
}

// 1.38.5(사용자 지인 “라이브러리를 열면 늘 텅 빈 ‘이 기기’, 마지막에 문서를 연 곳에서 시작하게”): 문서를 연 곳을 기억했다가 다음에 그곳부터 보여 준다
const LAST_PLACE = "yeobaek.library.lastPlace";
const PLACES = ["local", "drive", "recent", "project", "study", "cards"]; // 프로젝트·공부 칸도 기억한다(1.40)
function rememberPlace() {
  const p = state.place;
  if (!PLACES.includes(p.kind)) return;
  try { localStorage.setItem(LAST_PLACE, JSON.stringify({ kind: p.kind, ...(p.path ? { path: p.path } : {}), ...(p.kind === "project" ? { id: p.id } : {}) })); } catch { /* 못 써도 된다 */ }
}
function restorePlace() {
  try {
    const p = JSON.parse(localStorage.getItem(LAST_PLACE) || "null");
    if (!p || !PLACES.includes(p.kind)) return false;
    if (p.kind === "drive" && !driveReady()) return false;
    if (p.kind === "project" && (!projectsAvailable || !p.id)) return false;
    if ((p.kind === "study" || p.kind === "cards") && studyHidden()) return false;
    state.place = p;
    return true;
  } catch { return false; }
}

function open(row) {
  rememberPlace();
  if (row.drive) libDrive.openFile(row.local).then((r) => { if (r && !r.ok) toast(r.error); });
  else if (row.local) lib.open(row.local);
}

/** 다른 분류로: 라이브러리 안의 문서는 옮기고, 최근 문서 중 라이브러리 밖의 것은 복사해 넣는다 */
async function move(row, target) {
  if (target.kind !== "local" || !row.local) return;
  if (state.place.kind === "recent" && !insideRoot(row.local)) { addFiles([row.local], target); return; }
  const r = await lib.move(row.local, target.path);
  if (!r.ok) { toast(r.error, 5200); return; }
  const s = await lib.state();
  if (s.ok) state.local = s.value;
  toast(`‘${target.path.split(/[\\/]/).pop()}’ 분류로 옮겼습니다`);
  loadFiles();
}

// ---------- 지우기(1.37.2, 사용자 “라이브러리에서 폴더 삭제…문서 삭제 기능도 있어야함”) ----------
// 맥·윈도우는 휴지통으로 옮기고(되살릴 수 있다), 휴지통이 없는 안드로이드·웹은 확인 창에 되돌릴 수 없다고 적는다.
// Google Drive 칸의 문서는 다음 동기화 때 Drive 사본을 Drive 휴지통으로 보낸다(그사이 다른 기기에서 고쳤으면 지우지 않고 다시 받는다).

function confirmDelete(heading, lines) {
  return new Promise((resolve) => {
    const finish = (yes) => { dlg.close(); dlg.remove(); resolve(yes); };
    const cancel = el("button.btn", { type: "button", text: "취소", onclick: () => finish(false) });
    const go = el("button.btn.primary.danger", { type: "button", text: "지우기", onclick: () => finish(true) });
    const dlg = el("dialog.drive-picker.drive-guide-dialog.lib-delete-dialog", { "aria-label": heading },
      el("h2", { text: heading }),
      ...lines.map((line) => el("p.drive-note", { text: line })),
      el("footer.drive-actions.end", {}, cancel, go));
    dlg.addEventListener("cancel", (event) => { event.preventDefault(); finish(false); });
    document.body.append(dlg);
    dlg.showModal();
    cancel.focus();
  });
}

const deletesPermanently = (api) => !!api?.deletesPermanently;
const whereNote = (api) => deletesPermanently(api) ? "이 기기에서 바로 지웁니다. 되돌릴 수 없습니다." : "휴지통으로 옮깁니다. 휴지통에서 다시 꺼낼 수 있습니다.";
const syncedNote = () => state.local?.syncLabel ? `이 라이브러리는 ${state.local.syncLabel} 폴더 안에 있어 같은 계정의 다른 기기에서도 함께 지워집니다.` : null;
const driveTrashNote = "Google Drive에 있는 사본은 다음 동기화 때 Drive 휴지통으로 옮깁니다. Drive 휴지통에서 30일 동안 되살릴 수 있고, 그사이 다른 기기에서 고친 문서는 지우지 않고 다시 받습니다.";

async function deleteRow(row) {
  if (!row.local) return;
  const api = row.drive ? libDrive : lib;
  const lines = [whereNote(api), row.drive ? driveTrashNote : syncedNote()].filter(Boolean);
  if (!(await confirmDelete(`‘${row.name}’ 문서를 지우겠습니까?`, lines))) return;
  const r = row.drive ? await libDrive.trashFile(row.local) : await lib.trash(row.local);
  if (!r?.ok) { toast(r?.error || "지우지 못했습니다.", 5200); return; }
  toast(deletesPermanently(api) ? `‘${row.name}’ 문서를 지웠습니다` : `‘${row.name}’ 문서를 휴지통으로 옮겼습니다`);
  if (!row.drive) { const st = await lib.state(); if (st.ok) state.local = st.value; }
  await loadFiles();
}

/** 고른 분류(라이브러리 맨 위 폴더는 빼고) */
function categoryNode(p) {
  const all = state.local?.tree ? flatten(state.local.tree, 0, "path") : [];
  return all.find(({ node }) => node.path === p)?.node ?? null;
}
/** 그 안의 PDF·다른 파일·하위 분류 수. 폴더를 끝까지 센다(lib.inside). 다 세지 못했으면 null이고, 그때는 지우지 않는다 */
const sumOf = (node, key) => (node?.[key] ?? 0) + (node?.children ?? []).reduce((n, c) => n + sumOf(c, key), 0);
const foldersIn = (node) => (node?.children ?? []).reduce((n, c) => n + 1 + foldersIn(c), 0);
async function insideOf(node) {
  if (!lib.inside) return { pdfs: sumOf(node, "count"), others: sumOf(node, "others"), folders: foldersIn(node) };
  const r = await lib.inside(node.path).catch(() => null);
  return r?.ok ? r.value : null;
}

async function deleteCategory(p) {
  const node = categoryNode(p);
  if (!node || p === state.local?.root) return;
  // 1.40: PDF만 세어, 한글·워드 파일만 든 분류를 ‘빈 분류’라고 알리고 통째로 지웠다. 다른 파일도 세어 알린다
  const n = await insideOf(node);
  if (!n) { toast("분류 안에 무엇이 있는지 다 읽지 못해 지우지 않았습니다. 잠시 뒤 다시 하십시오.", 5200); return; }
  const parts = [n.pdfs ? `PDF ${n.pdfs}개` : null, n.others ? `다른 파일 ${n.others}개` : null, n.folders ? `하위 분류 ${n.folders}개` : null].filter(Boolean);
  const inside = parts.length === 2 ? parts.join("와 ") : parts.join(", ");
  const lines = [inside ? `이 분류 안의 ${inside}도 함께 지웁니다.` : "빈 분류입니다.", whereNote(lib), syncedNote()].filter(Boolean);
  if (!(await confirmDelete(`‘${node.name}’ 분류를 지우겠습니까?`, lines))) return;
  const r = await lib.trash(p);
  if (!r?.ok) { toast(r?.error || "지우지 못했습니다.", 5200); return; }
  toast(deletesPermanently(lib) ? `‘${node.name}’ 분류를 지웠습니다` : `‘${node.name}’ 분류를 휴지통으로 옮겼습니다`);
  const up = p.replace(/[\\/][^\\/]+$/, "");
  const st = await lib.state();
  if (st.ok) state.local = st.value;
  // 세는 사이 다른 분류나 프로젝트로 갔으면 보던 화면을 그대로 둔다
  const at = state.place?.path;
  if (at === p || at?.startsWith(`${p}/`) || at?.startsWith(`${p}\\`)) {
    state.place = { kind: "local", path: insideRoot(up) ? up : state.local?.root };
    rememberPlace();
    await loadFiles();
  } else await refreshShown(); // 쓰던 글과 보던 자리를 둔 채 달라진 곳만
}

// ---------- 그리기 ----------

/** 공부(1.39): 읽은 시간과 목표, 복습 카드. 라이브러리의 한 칸으로 */
function studySection() {
  const row = (kind, name, icon, n) => { const r = placeRow({ kind }, name, icon, 0, n, false, kind); r.dataset.study = kind; return r; };
  return el("div.lib-study", {}, el("div.section", { text: "공부" }), row("study", "공부 기록", "stats", 0), row("cards", "복습 카드", "cards", S.dueCards(data(), today()).length));
}
subscribe(() => {
  const r = root.querySelector(".lib-place[data-study=cards]");
  if (!r) return;
  const n = S.dueCards(data(), today()).length;
  r.querySelector(".n")?.remove();
  if (n) r.append(el("span.n", { text: String(n) }));
});
function studyDetail(kind) {
  const ctx = { toast, cards: () => select({ kind: "cards" }), openPath: (p) => { rememberPlace(); lib.open(p); } };
  const head = el("div.lib-head", {}, el("div.t", {}, el("h2", { text: kind === "cards" ? "복습 카드" : "공부 기록" }), el("div.sub", { text: kind === "cards" ? "잊을 만할 때 다시 묻는 카드" : "Folane에서 문서를 읽은 시간" })), el("div.spacer"));
  return el("section.lib-detail", {}, head, el("div.lib-content.sy-content", {}, kind === "cards" ? cardList(ctx) : studyLog(ctx)));
}

function placeRow(place, name, icon, depth, count, kids, key) {
  const on = samePlace(place, state.place);
  const row = el(`div.lib-place${on ? ".on" : ""}`, { style: { paddingLeft: `${6 + depth * 14}px` }, tabindex: "0", role: "button", onclick: () => select(place), onkeydown: (e) => { if (e.key === "Enter") select(place); } },
    kids ? el("button.lib-twist", { type: "button", "aria-label": state.collapsed.has(key) ? "펴기" : "접기", onclick: (e) => { e.stopPropagation(); if (state.collapsed.has(key)) state.collapsed.delete(key); else state.collapsed.add(key); render(); } },
      iconEl(state.collapsed.has(key) ? "chevronRight" : "chevronDown")) : el("span.lib-twist"),
    iconEl(icon), el("span.nm", { text: name }), count ? el("span.n", { text: String(count) }) : null);
  if (place.kind === "local") {
    row.addEventListener("dragover", (e) => { e.preventDefault(); row.classList.add("drop"); });
    row.addEventListener("dragleave", () => row.classList.remove("drop"));
    row.addEventListener("drop", (e) => { e.preventDefault(); row.classList.remove("drop"); dropOn(e, place); });
  }
  return row;
}

/** 목록의 문서나 탐색기의 PDF를 분류 위에 놓으면 옮기거나 넣는다 */
function dropOn(e, place) {
  const files = [...(e.dataTransfer?.files ?? [])].map((f) => window.yeobaek.pathForFile(f)).filter(Boolean);
  if (files.length) { addFiles(files, place); return; }
  const id = e.dataTransfer?.getData("text/plain") ?? "";
  if (!id.startsWith("yeobaek-lib:")) return;
  const row = rows().find((r) => r.id === id.slice("yeobaek-lib:".length));
  if (row) move(row, place);
}

function visible(items) {
  const out = [];
  let hideBelow = null;
  for (const it of items) {
    if (hideBelow !== null && it.depth > hideBelow) continue;
    hideBelow = null;
    out.push(it);
    if (state.collapsed.has(it.node.id ?? it.node.path)) hideBelow = it.depth;
  }
  return out;
}

function sidebar() {
  const nav = el("nav.lib-side");
  nav.append(el("div.section", { text: "라이브러리" }), placeRow({ kind: "recent" }, "최근에 읽은 문서", "history", 0, 0, false, "recent"));
  const tree = state.local?.tree;
  if (tree) {
    const items = visible(flatten({ ...tree, id: tree.path, children: mapLocal(tree.children) }));
    for (const { depth, node } of items) nav.append(placeRow({ kind: "local", path: node.id }, depth ? node.name : rootLabel(), depth ? "folder" : "desktop", depth, node.count, node.children.length > 0, node.id));
  } else {
    nav.append(el("button.link-btn.lib-make", { type: "button", onclick: () => chooseRoot(true) }, iconEl("folderAdd"), "이 컴퓨터에 라이브러리 만들기"));
  }
  if (!studyHidden()) nav.append(studySection());
  if (libDrive && onAndroid) {
    nav.append(el("div.section", { text: "Google Drive" }));
    nav.append(el("button.link-btn.lib-make", { type: "button", onclick: () => libDrive.open() }, iconEl("cloud"), "Google Drive 열기"));
  } else if (libDrive && libDriveState?.available) {
    nav.append(el("div.section", { text: "Google Drive" }));
    if (driveReady()) {
      const t = driveTree();
      for (const { depth, node } of visible(flatten(t))) {
        const sub = node.id === "drive" ? undefined : node.id.slice(6);
        nav.append(placeRow(sub ? { kind: "drive", path: sub } : { kind: "drive" }, depth ? node.name : (libDriveState.remote?.name || "Google Drive"), depth ? "folder" : "cloud", depth, node.count, node.children.length > 0, node.id));
      }
      // 1.38.3: 툴바의 Google Drive 단추를 빼고 연결·동기화는 여기서 연다
      nav.append(el("button.link-btn.lib-make", { type: "button", onclick: () => libDrive.open() }, iconEl("settings"), "연결·동기화 설정"));
    }
    else nav.append(el("button.link-btn.lib-make", { type: "button", onclick: () => libDrive.open() }, iconEl("cloud"), libDriveState.connected ? "동기화할 폴더 고르기" : "Google Drive 연결하기"));
  }
  // 프로젝트(1.38): 폴더와 상관없는 문서 묶음
  nav.append(...sidebarSection(state.place));
  const input = el("input", { type: "text", maxlength: "80", placeholder: newPlaceholder(), "aria-label": "새 분류 이름" });
  const add = () => { const v = input.value; input.value = ""; newCollection(v); };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
  const foot = el("div.lib-side-foot", {},
    el("div.lib-add", {}, input, iconButton("folderAdd", "고른 분류 안에 새 분류 만들기(이름을 비워 두면 ‘새 분류’)", add)),
    el("button.link-btn.lib-root", { type: "button", title: state.local?.root ?? "라이브러리 폴더를 정하십시오", onclick: (e) => popMenu(e, [
      { label: `문서 › ${baseName(state.local?.defaultRoot)}`, run: () => chooseRoot(true) },
      { label: "다른 폴더 고르기…", run: () => chooseRoot(false) },
      ...(state.local?.root ? [{ label: "탐색기에서 보기", run: () => lib.reveal(state.local.root) }] : []),
    ]) }, iconEl("folder"), state.local?.root ? `폴더: ${rootLabel()} · ${state.local.root.split(/[\\/]/).pop()}` : "폴더 연결하기"));
  // 라이브러리를 첫 화면으로 쓸 때(1.36.5): 문서 열기와 시작 화면(새 노트·둘러보기·AI 상태)으로 가는 길을 맨 위에 둔다
  const home = window.yeobaek.start && window.yeobaek.openDialog ? el("div.lib-home", {},
    el("button.btn.primary", { type: "button", onclick: () => window.yeobaek.openDialog() }, iconEl("open"), "PDF·한글 열기"),
    el("button.btn", { type: "button", title: "새 노트·둘러보기·AI 설정이 있는 시작 화면", onclick: () => window.yeobaek.start.welcome() }, "시작 화면")) : null;
  return el("aside.lib-sidebar", {}, home, nav, foot);
}

function newPlaceholder() {
  const p = state.place;
  if (p.kind === "local" && p.path !== state.local?.root) return `‘${p.path.split(/[\\/]/).pop()}’ 안에 새 분류`;
  return "새 분류";
}

function firstRun() {
  return el("div.lib-first", {},
    el("h3", { text: "라이브러리를 어디에 두겠습니까?" }),
    el("p", { text: "이 기기에서 저장할 PDF와 분류를 담을 폴더를 고르십시오." }),
    el("div.row", {},
      el("button.btn.primary", { type: "button", onclick: () => chooseRoot(true) }, `문서 › ${baseName(state.local?.defaultRoot)} 쓰기`),
      el("button.btn", { type: "button", onclick: () => chooseRoot(false) }, "다른 폴더 고르기…")));
}

/** Google Drive 칸(1.36.3): 맞추는 폴더의 PDF 목록과 가져오기·넣기·Drive 창 */
function driveDetail(search, sub) {
  const pick = el("button.btn", { type: "button", onclick: async () => {
    if (!(await pickGuide("pdf"))) return;
    pick.disabled = true;
    const r = await libDrive.pickFiles(libDriveState?.sub || libDriveState?.email);
    pick.disabled = false;
    toast(r?.ok ? `PDF ${r.value.count}개를 가져왔습니다. 이 기기 폴더로 받는 중입니다.` : r?.error || "PDF를 고르지 않았습니다.");
  } }, iconEl("cloud"), "Drive에서 불러오기…");
  const head = el("div.lib-head", {},
    el("div.t", {}, el("h2", { text: title() }), el("div.sub", { text: sub })),
    el("div.spacer"), search,
    libDrive.importFiles ? el("button.btn", { type: "button", title: "이 컴퓨터의 PDF를 Google Drive에 넣습니다(복사)", onclick: async () => { const r = await libDrive.importFiles(); if (r && !r.ok) toast(r.error); await loadFiles(); } }, iconEl("open"), "PDF 불러오기…") : null,
    libDrive.pickFiles ? pick : null,
    iconButton("settings", "Google Drive 설정·동기화", () => libDrive.open()));
  const body = el("div.lib-content");
  const list = el("div.lib-list2");
  body.append(list);
  renderList.found = null;
  renderList.target = list;
  renderList();
  return el("section.lib-detail", {}, head, body);
}

function detail() {
  const p = state.place;
  if (p.kind === "project") return projectDetail(p.id);
  if (p.kind === "study" || p.kind === "cards") return studyDetail(p.kind);
  if (p.kind === "scope") return scopeDetail(p, p.path === state.local?.root ? rootLabel() : p.path.split(/[\\/]/).pop());
  // 1.38: 지금 분류(하위 포함)의 칠한 문장·메모에서도 찾는다(지인 “라이브러리 안에서 키워드 검색·메모 보기”)
  const wide = projectsAvailable && p.kind === "local";
  const label = wide ? "이름·칠한 문장·메모로 찾기" : "이름으로 찾기";
  const search = el("input.lib-search", { type: "search", placeholder: label, value: state.filter, "aria-label": label });
  search.addEventListener("input", () => { state.filter = search.value; renderList(); });
  const canAdd = p.kind === "local" || (p.kind === "recent" && state.local?.root);
  const sub = p.kind === "recent" ? "Folane에서 최근에 연 PDF" : p.kind === "drive" ? `${libDriveState?.email || ""} · 다른 기기와 PDF·표시를 동기화합니다` : p.path;
  if (p.kind === "drive") return driveDetail(search, sub);
  const head = el("div.lib-head", {},
    el("div.t", {}, el("h2", { text: title() }), el("div.sub", { text: sub })),
    el("div.spacer"), search,
    el("button.btn", { type: "button", disabled: !canAdd, title: "고른 분류에 PDF를 복사해 넣습니다(원본은 그대로). 탐색기에서 끌어 놓아도 됩니다.", onclick: chooseFiles }, iconEl("open"), "PDF 불러오기…"),
    wide ? iconButton("quote", "메모 모아 보기 · 이 분류(하위 포함) 문서에 칠한 문장·메모를 한 화면에", () => select({ kind: "scope", mode: "memos", path: p.path })) : null,
    p.kind === "local" && lib.trash && p.path !== state.local?.root ? iconButton("trash", "이 분류 지우기", () => deleteCategory(p.path)) : null);
  const body = el("div.lib-content");
  if (!state.local?.root && p.kind === "recent") body.append(firstRun());
  const list = el("div.lib-list2");
  list.addEventListener("dragover", (e) => { if (e.dataTransfer?.types?.includes("Files")) e.preventDefault(); });
  list.addEventListener("drop", (e) => { e.preventDefault(); dropOn(e, state.place); });
  body.append(list);
  renderList.found = wide ? el("div.pj-found") : null;
  if (renderList.found) body.append(renderList.found);
  renderList.target = list;
  renderList();
  return el("section.lib-detail", {}, head, body);
}

/** 문서 줄의 진도(1.39): 읽은 쪽이 있으면 ‘12/28쪽’, 끝까지 읽었으면 ‘다 읽음’ */
function readMark(name) {
  const p = S.progressOf(data(), name);
  return p ? el(`span.sy-prog${p.done ? ".done" : ""}`, { title: p.done ? "모든 쪽을 읽었습니다" : `${p.pages}쪽 가운데 ${p.read}쪽을 읽었습니다` }, ` · ${progressText(p)}`) : null;
}

function renderList() {
  const list = renderList.target;
  if (!list) return;
  // 찾기 칸에 말을 넣으면 이름 목록 아래에 칠한 문장·메모에서 찾은 곳을 붙인다(1.38)
  const found = renderList.found;
  if (found) {
    clearTimeout(renderList.timer);
    const q = state.filter;
    if (!q.trim()) found.replaceChildren();
    else renderList.timer = setTimeout(() => markSearchInto(found, state.place.path, q, () => select({ kind: "scope", mode: "search", path: state.place.path, q })), 220);
  }
  const items = rows();
  if (!items.length) {
    const p = state.place;
    list.replaceChildren(el("div.lib-empty", {}, iconEl("pdf", "big"), el("p", {
      text: p.kind === "drive" ? "아직 받은 PDF가 없습니다. Drive 웹이나 다른 앱으로 올린 PDF는 위의 ‘Drive에서 불러오기’로 한 번만 골라 주면 여기에 보입니다. 다른 기기의 Folane에서 넣은 PDF는 동기화가 끝나면 저절로 보입니다." : p.kind === "recent" ? "아직 연 문서가 없습니다." : "이 분류에는 아직 PDF가 없습니다. ‘PDF 불러오기’를 누르거나 탐색기에서 PDF를 끌어 놓으십시오. 지금 읽는 문서는 문서 화면의 ⋯ 메뉴에 있는 ‘라이브러리 폴더에 넣기’로 넣습니다.",
    })));
    return;
  }
  const targets = state.place.kind === "drive" ? [] : moveTargets();
  list.replaceChildren(...items.map((row) => {
    // Drive 칸의 문서는 끌어 옮기지 않는다: 동기화 폴더 밖으로 옮겨지면 표시가 Drive에 남지 않는다(Codex 검토)
    const node = el("div.lib-file", { tabindex: "0", role: "button", draggable: row.drive ? "false" : "true", ondblclick: () => open(row), onkeydown: (e) => { if (e.key === "Enter") open(row); else if (e.key === "Delete" && ((state.place.kind === "local" && lib.trash) || (row.drive && libDrive?.trashFile))) deleteRow(row); } },
      iconEl("pdf"),
      el("div.meta", {}, el("div.n", { text: row.name }), el("div.d", {}, row.detail, readMark(row.name))),
      el("button.btn.small", { type: "button", onclick: () => open(row) }, "열기"),
      projectsAvailable && row.local && state.place.kind !== "recent" ? iconButton("library", "프로젝트에 넣기 · 폴더와 상관없이 문서를 묶습니다", (e) => addMenu(e, row.local)) : null,
      targets.length ? iconButton("moveTo", "다른 분류로 옮기기 · 왼쪽 분류로 끌어 놓아도 됩니다", (e) => popMenu(e, targets.map((t) => ({ label: t.label, run: () => move(row, t.place) })))) : null,
      row.local ? iconButton("folder", "탐색기에서 보기", () => lib.reveal(row.local)) : null,
      (state.place.kind === "local" && lib.trash) || (row.drive && libDrive?.trashFile) ? iconButton("trash", "지우기", () => deleteRow(row)) : null);
    if (!row.drive) node.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", `yeobaek-lib:${row.id}`); e.dataTransfer.effectAllowed = "move"; });
    return node;
  }));
}

/**
 * 처음 여는 동안(2026-11-03 사용자 신고 “라이브러리가 인터랙티브하게 열리지 않음”): 빈 상태(‘폴더를 연결해 주세요’)를 잠깐 보였다가
 * 확 바뀌던 것을, 자리만 잡은 뼈대와 움직이는 막대로 보여 주고 다 읽으면 부드럽게 나타나게 한다
 */
function skeleton() {
  const bars = (n, cls) => Array.from({ length: n }, (_, i) => el(`div.sk ${cls}`.replace(" ", "."), { style: { animationDelay: `${i * 80}ms` } }));
  root.replaceChildren(
    el("header.toolbar", {}, el("div.title", {}, el("div.name", { text: "내 기기의 라이브러리" }), el("div.sub", { text: "여는 중…" }))),
    el("div.lib-shell.loading", { role: "status", "aria-label": "라이브러리를 여는 중" },
      el("aside.lib-sidebar", {}, el("nav.lib-side", {}, ...bars(5, "sk-row"))),
      el("section.lib-detail", {}, el("div.lib-head", {}, el("div.sk.sk-title")), el("div.lib-content", {}, el("div.lib-list2", {}, ...bars(6, "sk-file"))))));
}

/**
 * 툴바의 동기화 단추(1.35.13, 사용자 “동기화 버튼은 왜 아무 반응이 없지?”). 예전에는 폴더만 다시 읽고 아무 말이 없었다.
 * Google Drive 동기화가 켜져 있으면 바로 맞추고, 아니면 폴더를 다시 읽은 뒤 무엇을 했는지 알린다.
 */
async function syncNow(btn) {
  if (btn?.classList.contains("busy")) return;
  btn?.classList.add("busy");
  try {
    const d = lib.drive ? await lib.drive.state().catch(() => null) : null;
    if (d?.connected && d.enabled) {
      toast("Google Drive와 동기화하는 중입니다…");
      const r = await lib.drive.sync().catch((err) => ({ ok: false, error: err.message }));
      await loadLocal();
      // 인터넷이 끊기거나 로그인이 풀리면 sync()는 끝났다고 답하고 까닭은 상태에만 남긴다. 상태까지 보고 말한다(1.40)
      const after = await lib.drive.state().catch(() => null);
      const why = r?.ok === false ? r.error || "까닭을 알 수 없습니다." : after?.error || (after && !after.connected ? "Google 계정 연결이 풀렸습니다. ‘Google Drive 연결하기’에서 다시 연결하십시오." : null);
      if (why) toast(`Google Drive와 동기화하지 못했습니다. ${why}`, 6500);
      else toast(after?.busy ? "Google Drive와 동기화하는 중입니다…" : "Google Drive 동기화가 완료되었습니다");
    } else {
      await loadLocal();
      toast(d?.connected
        ? "폴더를 다시 읽었습니다. Google Drive와 동기화하려면 왼쪽의 ‘연결·동기화 설정’에서 ‘동기화 시작’을 누르십시오."
        : d?.available ? "폴더를 다시 읽었습니다. 다른 기기와 동기화하려면 왼쪽의 ‘Google Drive 연결하기’에서 계정을 연결하십시오." : "폴더를 다시 읽었습니다.", 6000);
    }
  } finally { btn?.classList.remove("busy"); }
}

/** 겨울(12월~1월)에만 보이는 눈송이 단추: 이 화면의 눈을 켜고 끈다 */
function winterButton() {
  const on = winterOn("library");
  const b = iconButton("snow", on ? "눈 그치기 · 이번 겨울 동안 라이브러리에 눈이 내리지 않습니다" : "눈 내리기", () => {
    setWinter("library", !on);
    toast(on ? "이번 겨울 동안 라이브러리에 눈이 내리지 않습니다." : "라이브러리에 눈이 내립니다.");
    render();
  });
  b.classList.toggle("on", on);
  b.setAttribute("aria-pressed", String(on));
  return b;
}

function render() {
  const first = !render.done;
  render.done = true;
  const toolbar = el("header.toolbar", {},
    el("div.title", {}, el("div.name", { text: "내 기기의 라이브러리" }), el("div.sub", { text: state.local?.root ? `${rootLabel()} · ${state.local.root.split(/[\\/]/).pop()}` : "폴더를 연결하십시오" })),
    el("div.spacer"),
    timerPill(),
    season() ? winterButton() : null,
    iconButton("sync", "동기화 · Google Drive 동기화가 켜져 있으면 바로 동기화하고, 아니면 폴더를 다시 읽습니다", (e) => syncNow(e.currentTarget)),
    iconButton("open", "이 기기의 PDF 열기", () => window.yeobaek.openDialog()));
  root.replaceChildren(toolbar, el(`div.lib-shell${first ? ".appear" : ""}`, {}, sidebar(), detail()));
  shape.drawnMain = shape.main(); shape.drawnSide = shape.side();
}

/** 왼쪽 칸만 다시 그린다. 쓰던 새 분류 이름과 보던 자리는 그대로 둔다 */
function renderSide() {
  const old = root.querySelector(".lib-sidebar");
  if (!old) return;
  renderSide.keep(() => old.replaceWith(sidebar()));
  shape.drawnSide = shape.side();
}
renderSide.keep = (draw) => {
  const old = root.querySelector(".lib-sidebar"), typed = old?.querySelector(".lib-add input")?.value ?? "", at = old?.querySelector(".lib-side")?.scrollTop ?? 0;
  draw();
  const now = root.querySelector(".lib-sidebar"), input = now?.querySelector(".lib-add input");
  if (input && typed) input.value = typed;
  if (now?.querySelector(".lib-side")) now.querySelector(".lib-side").scrollTop = at;
};

initProjects({ select, render, toast, place: () => state.place, shelf: () => state.local?.root ?? "" });
// 문서 화면의 ‘툴바 꾸미기’에서 ‘공부’를 감추거나 다시 보이면 여기도 맞춘다(1.40). 오른쪽에서 쓰던 글이 지워지지 않게 왼쪽 칸만 다시 그린다
if (!driveView) {
  onTabsChange(() => {
    if (studyHidden() && (state.place.kind === "study" || state.place.kind === "cards")) select({ kind: "local", path: null });
    else renderSide();
  });
  window.yeobaek.on("library:shown", () => refreshShown());
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshShown(); });
  // 창을 닫거나 합치기 전에 쓰던 프로젝트 설명을 저장하고 답한다
  window.yeobaek.on("doc:flush", async (id = null, closing = false) => { if (closing) lockForClose(); const r = await flushProjects().catch(() => ({ ok: false })); window.yeobaek.flushed?.(r.ok, id, r.saved); });
}

// 자동 점검이 부를 수 있게(맥판 LibraryModel과 같은 동작)
window.yeobaekLibrary = { state, select, newCollection, addFiles, move, rows, loadLocal, chooseRoot, connectFolder, deleteRow, deleteCategory };

if (driveView) showDrive();
else { loadLocal.restored = restorePlace(); skeleton(); await loadLocal(); }
startWinter("library");
if (!driveView) watchTimer();
