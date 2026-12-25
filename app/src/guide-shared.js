// Shared by the tour and usage guide on Mac, Windows, and Android.
(() => {
  const params = new URLSearchParams(location.search);
  const platform = params.get("platform") || (/Android/i.test(navigator.userAgent) ? "android" : "win");
  // 1.35.13: 윈도우는 오른쪽 위 창 단추 자리를 비우려고 html에 표시를 단다(guide-shell.css)
  document.documentElement.classList.add(`platform-${platform}`);
  if (platform === "win") document.documentElement.classList.add("platform-win32");
  // androidOnly(1.38.11): 안드로이드 앱에만 있는 기능(기기 안 AI)은 아이폰·아이패드·웹판에서 빼고 보여 준다
  const hasNano = typeof window.FolaneNative?.nanoState === "function";
  // noWeb(1.39.1): 웹판에 없는 기능(문서 번역)의 고침은 웹판에서 뺀다
  const onWeb = document.documentElement.classList.contains("platform-web");
  const forMe = (item) => (!item.androidOnly || hasNano) && !(item.noWeb && onWeb) && (!item.platform || [].concat(item.platform).includes(platform));
  const latest = () => (window.FOLANE_CHANGES || []).find((release) => release.items?.some(forMe));
  const pasteLabel = platform === "mac" ? "폴더 링크 붙여넣기…" : "폴더 링크로 추가";
  const remoteSteps = [
    "시작 화면의 ‘Google Drive 연결’을 열고 이 기기에서 사용할 Google 계정을 연결합니다.",
    `‘Drive 폴더 고르기’에서 이름을 검색하거나 목록을 스크롤해 폴더를 고릅니다. 목록에 없는 내 드라이브 폴더는 ‘Drive에서 동기화할 폴더 고르기’를 눌러 Google 창에서 고르거나, 폴더 링크를 복사해 ‘${pasteLabel}’로 붙여 넣습니다.`,
    "‘이 폴더 사용’을 누르고 기기에서 사용할 동기화 폴더를 지정한 뒤 ‘동기화 시작’을 누릅니다.",
    "이제 Google Drive 화면에서 ‘PDF 불러오기’를 누릅니다. 다른 기기에서도 같은 Google 계정과 같은 Drive 폴더를 고르면 그곳에 넣은 PDF와 PDF에 저장된 주석을 이어 볼 수 있습니다.",
  ];
  const remoteNote = "폴더 목록에는 Folane이 만든 폴더와 Google 창에서 고른 폴더만 나옵니다(Google 정책). 기기의 라이브러리는 시작 화면에서 따로 열어 관리합니다.";
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function releasePanel() {
    const entry = latest();
    if (!entry) return null;
    const panel = element("section", "release-card");
    panel.setAttribute("aria-label", "최근에 바뀐 점");
    const label = element("h2", "release-title", "최근에 바뀐 점");
    const version = element("span", "release-version", entry.version);
    panel.append(label, version);
    const list = element("ul", "release-items");
    for (const item of entry.items.filter(forMe)) {
      list.append(element("li", "", item.title));
    }
    panel.append(list);
    return panel;
  }
  async function close() {
    const nativeBridge = window.webkit?.messageHandlers?.folaneAI;
    if (nativeBridge) await nativeBridge.postMessage({ name: "finish", args: {} });
    else if (platform === "android" && window.folaneAI?.call) await window.folaneAI.call("finish");
    else window.close();
  }
  window.FolaneGuide = { platform, remoteSteps, remoteNote, element, releasePanel, close };
})();
