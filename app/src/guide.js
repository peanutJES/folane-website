// 새 기능 따라 하기(1.15, 사용자 요청 “새로 생긴 건 인터랙티브하게 하나씩 움직여서 하게”).
// 실제 화면 위에서 빛나는 테두리가 단추에서 단추로 옮겨 가고, 사용자가 그 단추를 직접 눌러야 다음으로 넘어간다.
// 직접 하기 어려운 단계는 ‘대신 해 주기’로 한 번에 해 보인다. 그만두면 언제든 ⋯ 메뉴의 ‘새 기능 따라 하기’로 다시 연다.
import { el, store, save } from "./lib/util.js";
import { season } from "./winter.js";

/** 판마다 따라 할 단계. wait: 다음으로 넘어갈 신호(reader.emitGuide), click: 대상 단추를 누르면 넘어간다 */
const GUIDES = [
  {
    version: "1.15.0",
    title: "1.15에서 새로 생긴 것",
    steps: [
      { target: (r) => r.moreButton, title: "도구는 ⋯ 메뉴에 있습니다", text: "툴바 오른쪽 끝 ⋯ 단추를 눌러 보십시오. 맨 위에 녹음, 그 아래 ‘도구’·‘보기’·‘툴바 꾸미기’가 있습니다. 메뉴는 바깥을 누르면 닫힙니다.", click: true },
      { target: (r) => r.toolbarEl, title: "툴바를 내 손에 맞게", text: "툴바의 빈 곳을 마우스 오른쪽 단추로 누르거나(휴대폰은 ⋯ › 툴바 꾸미기) 아래 단추를 눌러 ‘툴바 꾸미기’를 열어 보십시오.", wait: "toolbar:opened", act: { label: "툴바 꾸미기 열기", run: (r) => r.openToolbarCustomize() } },
      { target: () => document.querySelector(".tb-row .tb-switch"), title: "안 쓰는 단추 빼기", text: "안 쓰는 단추의 스위치를 꺼 보십시오. 바로 툴바에서 빠집니다. 뺀 도구도 단축키와 ⋯ › 도구로 쓸 수 있습니다.", wait: "toolbar:changed" },
      { target: () => document.querySelector(".tb-row .tb-grip"), title: "자리 옮기기", text: "⠿를 잡고 위아래로 끌어 보십시오. ↑↓ 단추를 눌러도 한 칸씩 옮겨집니다.", wait: "toolbar:changed" },
      { target: () => document.querySelector(".tb-dialog .btn.primary"), title: "다 고쳤으면 닫기", text: "‘완료’를 눌러 닫으십시오. 처음 배치로 돌아가고 싶으면 ‘처음 배치로 되돌리기’를 누르면 됩니다.", wait: "toolbar:closed" },
      // 휴대폰은 메모 칸·AI 칸이 문서를 덮어서 막대가 가려지므로 먼저 접는다
      { enter: (r) => { if (window.innerWidth <= 700) { r.setMargin(false); r.aiPanel.toggle(false); } }, target: (r) => r.stage, title: "글을 골라 보십시오", text: "문서에서 글을 끌어 골라 보십시오. 고른 글 위에 막대가 뜹니다.", wait: "bar:shown", act: { label: "첫 줄을 대신 고르기", run: (r) => r.selectFirstLine() } },
      { target: (r) => r.barEl?.querySelector('[aria-label^="소리로 읽기"]'), title: "자연스러운 목소리로 듣기", text: "스피커를 누르면 고른 글을 읽습니다. AI 설정의 ‘소리로 읽기 목소리’에서 Gemini나 ChatGPT 목소리를 고르면 사람이 읽듯 들립니다. 요금도 거기 나옵니다.", click: true, act: { label: "AI 설정 열기", run: () => window.yeobaek.ai.openSettings() } },
      { target: (r) => r.barEl?.querySelector('[aria-label^="음성 메모 녹음"]'), title: "말로 메모 남기기", text: "마이크를 누르면 그 글에 메모를 달고 바로 녹음합니다. 메모 칸 카드의 ‘멈추기’로 끝내고, ‘글로 받아쓰기’로 글로 바꿉니다.", next: "완료" },
    ],
  },
  {
    version: "1.16.0",
    title: "1.16에서 새로 생긴 것",
    steps: [
      { target: (r) => r.speakButton?.isConnected ? r.speakButton : r.moreButton, title: "툴바에서 바로 듣기", text: "스피커 단추를 누르면 이 쪽·여기부터 끝까지·쪽 범위 가운데 골라 읽습니다. 쪽수·각주·ISSN 같은 줄은 건너뛰고 본문만 읽고, 한 번 더 누르면 멈춥니다. 목소리와 모델은 AI 설정에서 고릅니다.", click: true, act: { label: "AI 설정 열기", run: () => window.yeobaek.ai.openSettings() } },
      { target: (r) => r.recordButton?.isConnected ? r.recordButton : r.moreButton, title: "툴바에서 바로 녹음", text: "마이크는 지금 보는 쪽에 메모를 붙이고 바로 녹음하고, 옆 단추는 녹음을 멈추면 글로 받아 씁니다. 녹음 중에 다시 누르면 멈춥니다.", next: "다음" },
      { target: (r) => r.aiButton, title: "지금 쓰는 AI", text: "AI 단추의 아이콘이 지금 쓰는 회사입니다(Gemini·ChatGPT·Claude, 내 컴퓨터 AI는 모니터 그림). 마우스를 올리면 모델 이름도 나옵니다.", next: "다음" },
      { target: (r) => r.floatTools?.isConnected ? r.floatTools.querySelector(".tf-grip") : r.toolbarEl, title: "도구 막대를 원하는 곳에", text: "툴바 꾸미기에서 그리기 도구를 ‘떠 있는 막대’로 꺼내면 ⠿를 끌어 화면 어디에나 둘 수 있습니다. ⇄로 가로·세로를 바꾸고 –로 작게 접습니다. 휴대폰은 툴바를 화면 아래로도 옮깁니다.", wait: "toolbar:changed", act: { label: "툴바 꾸미기 열기", run: (r) => r.openToolbarCustomize() } },
      { enter: (r) => { document.querySelector(".tb-overlay")?.remove(); if (window.innerWidth <= 700) { r.setMargin(false); r.aiPanel.toggle(false); } }, target: (r) => r.stage, title: "글을 골라 보십시오", text: "문서에서 글을 끌어 골라 보십시오.", wait: "bar:shown", act: { label: "첫 줄을 대신 고르기", run: (r) => r.selectFirstLine() } },
      { target: (r) => r.barEl?.querySelector('[aria-label^="AI로 번역"]'), title: "번역할 말 고르기", text: "번역 단추를 누르면 메모 카드에 번역이 나오고, 카드의 ‘→ 한국어’ 칸에서 다른 말로 바꾸면 다시 번역합니다. 고른 말은 다음 번역에도 씁니다(AI 설정 › 고른 글 번역).", click: true },
      { target: (r) => r.railEl, title: "도식은 달라고 할 때만", text: "AI 답 아래 ‘도식으로 보기’·‘예시 보기’·‘쉽게 풀기’·‘한 줄 요약’을 누르면 그렇게 다시 풀어 줍니다. 메모는 이제 메모 칸 맨 위부터 차곡차곡 쌓입니다(보기 메뉴에서 바꿉니다).", next: "완료" },
    ],
  },
  // 1.21.18(사용자 지적 “새 기능 따라 하기가 왜 1.16에서 멈춤?”): 1.17~1.21에서 손에 닿는 것을 모아 한 번에. 앞으로 판이 올라가면 여기에 한 묶음씩 더한다
  {
    version: "1.21.18",
    title: "1.17~1.21에서 새로 생긴 것",
    summary: "논문 찾기, 빠르게 듣기, 용량 줄이기, 문서 번역, 라이브러리와 새 노트를 화면에서 하나씩 짚어 봅니다. 1분쯤 걸립니다.",
    steps: [
      { enter: (r) => { if (window.innerWidth <= 700) { r.setMargin(false); r.aiPanel.toggle(false); } }, target: (r) => r.stage, title: "글을 골라 보십시오", text: "문서에서 글을 끌어 골라 보십시오. 첫 글자부터 정확히 잡힙니다.", wait: "bar:shown", act: { label: "첫 줄을 대신 고르기", run: (r) => r.selectFirstLine() } },
      { target: (r) => r.barEl?.querySelector('[aria-label^="관련 논문"]') || r.barEl, title: "고른 말로 논문 찾기", text: "돋보기 문서 단추를 누르면 고른 말로 논문을 찾습니다. 찾는 대로 하나씩 나오고, AI가 참고문헌도 추천합니다. 추천은 실제로 있는 문헌인지 확인한 것만 보여 줍니다.", next: "다음" },
      { target: (r) => r.speakButton?.isConnected ? r.speakButton : r.moreButton, title: "빠르게 듣기", text: "스피커로 읽기 시작하면 위에 뜨는 막대의 ‘1.0×’를 눌러 1배부터 2배까지 0.2배씩 빠르게 듣습니다. 고른 속도는 다음에도 그대로입니다.", next: "다음" },
      { target: (r) => r.moreButton, title: "용량 줄이기·글자 인식", text: "⋯ › 도구에 ‘PDF 용량 줄이기’가 있습니다. 열면 바로 줄여 보고 얼마나 줄었는지 보여 줍니다. 스캔 PDF는 ‘글자 인식’으로 쪽 범위를 골라 글자를 읽히고, 도중에 멈출 수도 있습니다.", next: "다음", act: { label: "용량 줄이기 열기", run: (r) => r.openCompress() } },
      { target: (r) => r.moreButton, title: "문서 번역은 원래 폴더에", text: "⋯ › 도구 › 문서 번역은 어느 단계인지와 방금 옮긴 문단을 보여 주고, 다 되면 원래 PDF가 있던 폴더에 새 PDF로 저장합니다. 학술 용어는 국내에서 쓰는 번역어로 옮깁니다(예: governmentality → 통치성).", next: "다음" },
      { target: (r) => r.sidebarButton, title: "라이브러리와 새 노트", text: "시작 화면은 라이브러리부터 보여 줍니다. 왼쪽 아래 폴더 단추로 새 분류를 만들고, ‘새 노트’에서 줄·모눈·점 같은 종이를 골라 빈 노트를 엽니다.", next: "완료" },
    ],
  },
  // 1.25(사용자 요청 “새 기능은 눈으로 볼 수 있게, 테두리를 그리는 식으로 인터랙티브하게”): 1.22~1.25에서 화면에 닿는 것
  {
    version: "1.25.0",
    title: "1.22~1.25에서 새로 생긴 것",
    summary: "읽는 곳 따라가기, 다른 쪽 메모, 고른 부분 묻기 창, 쪽수 근거, ChatGPT 구독 로그인을 화면에서 하나씩 짚어 봅니다. 1분쯤 걸립니다.",
    steps: [
      { target: (r) => r.speakButton?.isConnected ? r.speakButton : r.moreButton, title: "읽는 곳 따라가기", text: "스피커 단추를 눌러 메뉴를 열어 보십시오. 맨 아래 ‘읽는 곳 따라가기’를 켜면 지금 읽는 문장을 문서에 칠하며 따라갑니다. 문헌 표시 ‘(Kim, 2020)’와 겹쳐 적은 원어는 건너뜁니다.", click: true },
      { enter: () => document.querySelectorAll(".menu-pop").forEach((n) => n.remove()), target: (r) => r.railEl, title: "다른 쪽 메모도 남습니다", text: "다른 쪽으로 넘어가도 그 쪽 메모가 ‘12쪽 메모 3개 · 다른 쪽’ 머리줄로 접혀 남습니다. 머리줄을 누르면 펼쳐집니다.", next: "다음" },
      { target: (r) => r.aiButton, title: "고른 부분은 따로 창에서", text: "AI 답에서 글을 골라 ‘이 부분 묻기’를 누르면 따로 창이 뜹니다. 끌어 옮기고 크기를 바꾸고, 그 안에서 더 묻고 메모로 남깁니다. 답의 ‘222쪽’ 같은 쪽수를 누르면 그 쪽으로 가서 근거 구절을 칠합니다.", next: "다음" },
      { target: (r) => r.aiButton, title: "ChatGPT 구독으로 로그인", text: "AI 설정의 ‘ChatGPT 구독 (로그인)’에서 API 키 없이 내 ChatGPT 플랜으로 답을 받습니다(맥·윈도우). 아래 단추로 그 자리를 열어 보겠습니다.", act: { label: "AI 설정에서 보기", run: () => window.yeobaek.ai.openSettings("chatgpt", "chatgpt") }, next: "완료" },
    ],
  },
  {
    version: "1.26.0",
    title: "1.26에서 새로 생긴 것",
    summary: "옵시디언으로 보내기, 표시 인용 복사, 낱말만 칠하는 따라가기를 짚어 봅니다. 30초쯤 걸립니다.",
    steps: [
      { target: (r) => r.moreButton, title: "옵시디언으로 보내기", text: "더 보기 메뉴의 ‘옵시디언으로 보내기’를 누르면 이 PDF의 표시·메모·AI 설명이 볼트에 문헌 노트로 모입니다. 노트의 링크를 누르면 Folane의 그 쪽으로 돌아옵니다. 아래 단추로 창을 열어 보겠습니다.", act: window.yeobaek?.obsidian ? { label: "보내기 창 열기", run: (r) => import("./obsidian-ui.js").then((m) => m.openObsidianSheet(r)) } : undefined, next: "다음" },
      { target: (r) => r.railEl, title: "표시를 옵시디언 인용으로", text: "형광펜이나 밑줄을 누르면 막대 끝 휴지통 옆에 보석 모양 단추가 생깁니다. 누르면 그 구절을 Folane으로 돌아오는 링크와 함께 복사합니다.", next: "다음" },
      { target: (r) => r.speakButton?.isConnected ? r.speakButton : r.moreButton, title: "따라가기가 낱말만 칠합니다", text: "소리로 읽기에서 ‘따라가기’를 켜면 이제 읽는 낱말 몇 개만 칠하고 읽는 대로 옮겨 갑니다.", next: "완료" },
    ],
  },
  // 1.38.3(사용자 “새로 생긴 것 따라 해 보기는 최신 버전으로 유지하는 거 맞지?”): 1.26에서 멈춰 있던 것을 이어 붙인다.
  // 배포 스크립트가 이 목록의 마지막 판이 배포하는 판(가운데 자리까지)과 같은지 본다
  {
    version: "1.38.3",
    title: "1.38에서 새로 생긴 것",
    summary: "분류 탭 툴바에서 단추 빼기, 메모 칸 ▾, 인용 노트·문헌 노트, 라이브러리의 Google Drive 칸을 짚어 봅니다. 30초쯤 걸립니다.",
    steps: [
      { target: (r) => r.ribbon?.tabsEl ?? r.toolbarEl, title: "분류 탭 툴바", text: "단추가 표시·삽입·AI·번역·보기·도구 다섯 분류로 나뉘어 있습니다. 분류를 누르면 아랫줄 단추가 바뀌고, 펜이나 형광펜을 고르면 아래에 색과 굵기 줄이 붙습니다.", next: "다음" },
      { target: (r) => r.ribbon?.toolsEl ?? r.toolbarEl, title: "안 쓰는 단추는 빼 두기", text: "단추를 오른쪽 클릭해 ‘툴바에서 빼기’를 누르면 그 단추가 빠집니다. 툴바 꾸미기 창에서는 분류마다 스위치로 켜고 끄고, 뺀 단추를 다시 넣습니다.", act: { label: "툴바 꾸미기 열기", run: (r) => r.openToolbarCustomize() }, next: "다음" },
      { enter: (r) => { document.querySelector(".tb-overlay")?.remove(); r.ribbon?.setTab("view"); }, target: (r) => document.querySelector(".rb-split-more") ?? r.moreButton, title: "메모 놓는 방식은 메모 칸 ▾에서", text: "따로 있던 ‘메모 놓는 곳’ 단추가 메모 칸 옆 ▾로 들어왔습니다. 메모를 메모 칸 위에서부터 차곡차곡 놓을지, 문서의 표시 옆에 맞춰 놓을지 여기서 고릅니다.", next: "다음" },
      { enter: (r) => r.ribbon?.setTab("tools"), target: (r) => r.ribbon?.node("citenote") ?? r.moreButton, title: "인용 노트와 문헌 노트", text: "인용 노트는 칠한 문장을 ‘(쪽) 인용문’으로 모으고, 맨 위 서지 줄은 DOI·파일 이름·KCI에서 찾아 채웁니다. 창 아래 ‘내보내기’로 파일이나 노션에 보냅니다. 옵시디언 문헌 노트는 옆의 ‘문헌 노트’ 단추로 만듭니다.", next: "다음" },
      { target: (r) => r.ribbon?.node("library") ?? r.sidebar?.libButton ?? r.moreButton, title: "라이브러리 안의 Google Drive", text: "라이브러리 왼쪽에 이 컴퓨터의 분류와 Google Drive 폴더가 함께 있습니다. Drive 연결과 동기화도 그 칸의 ‘연결·동기화 설정’에서 합니다. 지금 문서를 라이브러리 폴더에 넣을 때는 더 보기 메뉴를 씁니다.", next: "완료" },
    ],
  },
  // 1.38.8(사용자 “gif 잘 넣어서 설명이 빠르게 납득시켜주셈”): 단계마다 움직이는 그림을 말풍선에 넣는다
  {
    version: "1.38.8",
    title: "1.38.8에서 새로 생긴 것",
    summary: "페이지 삭제·이동, 책·사내 문서까지 정리하는 인용 노트와 인용 스타일 고르기, 내 색, 노션 설정 단추를 움직이는 그림과 함께 짚어 봅니다. 1분쯤 걸립니다.",
    steps: [
      { enter: (r) => { if (!r.showSidebar) r.setSidebar(true); if (r.sidebar?.mode !== "thumbs") r.sidebar?.setMode("thumbs"); },
        target: (r) => (r.showSidebar && r.sidebarEl) || r.sidebarButton, gif: "assets/page-ops.gif", gifAlt: "쪽 그림을 오른쪽 클릭해 페이지를 삭제하고, 끌어서 순서를 바꾸는 모습",
        title: "페이지 삭제·이동", text: "쪽 그림을 오른쪽 클릭하면(휴대폰은 길게 누르기) ‘페이지 추가·페이지 삭제·페이지 이동’이 나옵니다. 쪽 그림을 끌어 놓으면 순서가 바뀝니다. 잘못했으면 알림의 ‘되돌리기’를 누르십시오.", next: "다음" },
      { enter: (r) => r.ribbon?.setTab("tools"), target: (r) => r.ribbon?.node("citenote") ?? r.moreButton, gif: "assets/citenote-types.gif", gifAlt: "인용 노트에서 종류를 책으로, 스타일을 국내 인문·사회로 바꾸는 모습",
        title: "책·사내 문서도 인용 노트로", text: "인용 노트 위 ‘종류’에서 학술지 논문·책·책의 한 장·학위논문·보고서·웹 문서·기타 문서를 고릅니다. ‘스타일’에서는 APA·MLA·시카고·하버드·IEEE·밴쿠버·국내 인문·사회 가운데 고릅니다. 빈 칸은 ‘칸별로 고치기’에서 채웁니다.",
        act: { label: "인용 노트 열기", run: (r) => import("./citenote-ui.js").then((m) => m.openCiteNote(r)) }, next: "다음" },
      { enter: (r) => { [...document.querySelectorAll(".cn-overlay button")].find((b) => b.textContent.trim() === "닫기")?.click(); r.ribbon?.setTab("mark"); if (!["highlight", "underline", "strike", "pen"].includes(r.tool)) r.setTool("highlight"); },
        target: (r) => document.querySelector(".add-color") ?? r.ribbon?.tabsEl, title: "내 색 더하기", text: "색 줄 끝 ＋를 누르면 색 바퀴가 열립니다. 바퀴와 밝기 막대로 색을 고르고 ‘이 색 더하기’를 누르면 색 줄에 남습니다. 내 색은 길게 누르거나 오른쪽 클릭하면 뺍니다.", next: "다음" },
      { enter: (r) => r.ribbon?.setTab("tools"), target: (r) => r.ribbon?.node("notionSettings") ?? r.ribbon?.node("citenote") ?? r.moreButton, gif: "assets/notion-library.gif", gifAlt: "인용 노트의 내보내기에서 노션 Folane 문헌 표로 보내는 모습",
        title: "노션 설정은 따로 한 단추", text: "‘노션 설정’ 단추에서 노션 연결과 보낼 페이지를 정합니다. 연결한 뒤에는 인용 노트 › 내보내기 › ‘노션 Folane 문헌에 보내기’로 자료마다 한 줄씩 쌓입니다. 다시 보내면 새로 칠한 문장만 더합니다.", next: "완료" },
    ],
  },
  // 1.38.15(사용자 “새로운 기능들은 앞으로 gif를 만들어서… 다시 보기를 지원해야”): 단계마다 움직이는 그림, 그림 아래 ‘다시 보기’
  {
    version: "1.38.15",
    title: "1.38.15에서 새로 생긴 것",
    summary: "AI가 근거를 따져 답하는 방식, 문서로 만들기(마인드맵·퀴즈·팟캐스트), 함께 보낸 문서 옆 창, 탭 순서 바꾸기, AI별로 되는 것을 움직이는 그림과 함께 짚어 봅니다. 1분 30초쯤 걸립니다.",
    steps: [
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".ai-skills") ?? r.aiButton, gif: "assets/ai-skills.gif", gifAlt: "답하게 하기 단추를 누르자 AI가 결론, 쪽 근거, 다른 해석 순서로 답하는 모습",
        title: "AI가 더 정확하게 답합니다", text: "AI는 답하기 전에 질문이 묻는 범위를 정하고, 본문에서 근거 문장을 찾고, 그 문장이 정말 결론까지 말하는지 따집니다. 그래서 결론을 먼저 말하고 근거를 쪽과 구절로 대며, 해석이 갈리는 곳은 밝힙니다. 질문에 맞춰 요약, 비유, 단계별 설명, 반론 따지기, 글 다듬기, 30초 소개를 스스로 고르고, ‘이렇게 답하게 하기’ 단추로 바로 시킬 수도 있습니다.", next: "다음" },
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".st-box") ?? r.aiButton, gif: "assets/ai-studio.gif", gifAlt: "문서로 만들기에서 마인드맵을 만들고 가지를 펴고, 퀴즈 보기를 눌러 정답을 보는 모습",
        title: "문서로 만들기", text: "AI 칸의 ‘문서로 만들기’에서 마인드맵·학습 가이드·브리핑·자주 묻는 질문·연표·퀴즈·외우기 카드를 만듭니다. 만드는 동안 무엇을 몇 개 만들었는지 보이고, 다 만들면 마인드맵은 펴고 접고, 퀴즈는 풀고, 카드는 뒤집을 수 있습니다. 마인드맵 항목을 누르면 그 내용을 이어 묻습니다.", next: "다음" },
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".st-tile") ?? r.aiButton, gif: "assets/ai-podcast.gif", gifAlt: "팟캐스트 대본을 만들고 무료 AI 목소리를 받은 뒤 음성을 만들어 저장하는 모습",
        title: "팟캐스트", text: "‘팟캐스트’는 두 사람이 이 문서를 이야기하는 대본을 씁니다. 대본은 어느 AI든 쓰고, 음성은 ‘소리로 읽기’에서 무료 AI 목소리를 한 번 받으면 이 기기에서 만듭니다. 만든 음성은 바로 듣거나 파일로 저장합니다.",
        act: { label: "소리로 읽기 열기", run: () => window.yeobaek.ai.openSettings?.(null, "speech") }, next: "다음" },
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".ai-attach, .ai-plus") ?? r.aiButton, gif: "assets/ai-attach-beside.gif", gifAlt: "AI에게 문서를 함께 보내자 옆 창에 열리고, 답의 근거를 누르자 그 문서의 구절이 칠해지는 모습",
        title: "함께 보낸 문서는 옆 창에", text: "AI에게 PDF를 함께 보내면 그 문서가 옆 창에 열려 나란히 견줘 볼 수 있습니다. 답의 근거 ‘《파일 이름》 N쪽’을 누르면 그 문서의 그 자리로 가서 구절을 칠해 보이고, 칠한 표시는 10초 뒤 저절로 사라집니다. 메모로 남긴 답에서 눌러도 같습니다.", next: "다음" },
      { target: (r) => document.querySelector(".tabs-strip, .tab-strip") ?? r.stage, gif: "assets/tab-reorder.gif", gifAlt: "탭을 끌어 맨 앞으로 옮기는 모습",
        title: "탭 순서 바꾸기", text: "열린 문서 탭을 끌어 놓으면 순서가 바뀝니다.", next: "다음" },
      { target: (r) => r.aiButton, gif: "assets/ai-abilities.gif", gifAlt: "AI 설정의 AI별로 되는 것 표와, 종료된 모델을 알리는 안내",
        title: "AI별로 되는 것", text: "AI 설정 › ‘AI별로 되는 것’에서 AI마다 긴 문서·그림 읽기·문서로 만들기가 어디까지 되는지와 비용을 봅니다. 회사가 종료를 알린 모델은 종료일부터 목록에서 빠지고, 쓰던 모델이 종료되면 같은 회사의 최신 모델로 바꾼 뒤 언제부터 종료됐는지 알려 드립니다.",
        act: { label: "AI별로 되는 것 보기", run: () => window.yeobaek.ai.openSettings?.(null, "abilities") }, next: "마치기" },
    ],
  },
  // 1.38.16(사용자 “마인드맵이나 그런 기능들 글로만 나오고 실제로 음성 파일이라든가 이미지라든가 제공 안하던데”): 그림·소리 파일
  {
    version: "1.38.16",
    title: "1.38.16에서 새로 생긴 것",
    summary: "문서로 만들기의 마인드맵·연표·인포그래픽이 그림 파일로, 팟캐스트가 소리 파일로 나오는 것을 움직이는 그림으로 짚어 봅니다. 30초쯤 걸립니다.",
    steps: [
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".st-box") ?? r.aiButton, gif: "assets/studio-pictures.gif", gifAlt: "마인드맵 가지를 펴고 크게 본 뒤 그림으로 저장하고, 인포그래픽도 그림으로 저장하는 모습",
        title: "마인드맵·연표·인포그래픽은 그림으로", text: "문서로 만들기의 마인드맵·연표·인포그래픽이 그림으로 나옵니다. 마인드맵은 가지 끝 동그라미로 펴고 접고, ‘크게 보기’에서 전체를 끌어 옮기며 봅니다. ‘그림으로 저장’을 누르면 PNG 파일이 됩니다.", next: "다음" },
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".st-tile") ?? r.aiButton, gif: "assets/studio-podcast-audio.gif", gifAlt: "팟캐스트 대본이 오자 음성이 만들어지고, 줄을 눌러 그 대목부터 들은 뒤 소리 파일로 저장하는 모습",
        title: "팟캐스트는 소리 파일로", text: "무료 AI 목소리를 받아 두었으면 대본이 오자마자 음성을 만들고, 다 되면 바로 듣습니다. 줄을 누르면 그 대목부터 듣고, ‘소리 파일로 저장’은 WAV 파일을 만듭니다. 외우기 카드는 ‘카드 파일로 저장’으로 CSV 파일을 만들어 암기 앱에서 씁니다.",
        act: { label: "소리로 읽기 열기", run: () => window.yeobaek.ai.openSettings?.(null, "speech") }, next: "마치기" },
    ],
  },
  // 1.38.17(사용자 “페이지 넘어가는 쪽을 드래그했는데 한 문단을 띄고 표까지 드래그됨”, “AI가 이상하게 출처 잡는 거 같다”,
  // “AI로 뭔가 만들 때 애플 시리 쓰는 것처럼 효과”): 쪽 넘겨 칠하기·근거 자리 칠하기·AI 빛 테두리
  {
    version: "1.38.17",
    title: "1.38.17에서 달라진 것",
    summary: "쪽을 넘겨 칠할 때 본문만 칠하는 것, AI 근거 문장 자리 칠하기, AI가 일하는 동안의 빛 테두리를 움직이는 그림으로 짚어 봅니다. 30초쯤 걸립니다.",
    steps: [
      { target: (r) => r.stage, gif: "assets/highlight-crosspage.gif", gifAlt: "하이라이트로 1쪽 끝에서 2쪽 첫 줄까지 끌자 쪽 번호와 2쪽 머리말은 칠하지 않고 본문만 칠하는 모습",
        title: "쪽을 넘겨 칠해도 본문만", text: "하이라이트·밑줄·취소선을 다음 쪽까지 끌어도 쪽 번호·머리말과 표 칸은 칠하지 않습니다. 끈 자리부터 문단 차례대로 칠하고, 두 단 논문에서 단을 넘겨 끌 때 빠지던 줄도 칠합니다.", next: "다음" },
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".page-ref") ?? r.aiButton, gif: "assets/ai-cite-flash.gif", gifAlt: "AI 답의 근거 ‘2쪽’을 누르자 2쪽으로 가서 근거 문장 자리를 파랗게 칠하는 모습",
        title: "AI 근거는 문장 자리까지", text: "AI 답의 근거를 누르면 그 쪽으로 가서 근거 문장 자리를 10초 동안 칠합니다. AI가 따옴표나 문장 부호를 조금 다르게 옮겨 적어도 찾습니다. 글자를 복사하면 엉뚱한 글자가 나오는 PDF는 화면의 글자를 인식해 AI에게 보내고, 근거 자리도 그 글자에서 찾습니다.", next: "다음" },
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node, gif: "assets/ai-glow.gif", gifAlt: "AI가 답을 쓰는 동안 AI 칸 둘레가, 마인드맵을 만드는 동안 창 가장자리가 무지개빛으로 도는 모습",
        title: "AI가 일하는 동안 빛 테두리", text: "AI가 답을 쓰는 동안 AI 칸 둘레가 빛납니다. 마인드맵·인포그래픽·팟캐스트처럼 결과물을 만드는 동안은 창 가장자리 전체가 빛나고, 다 만들면 사라집니다. 시스템 설정에서 동작 줄이기를 켜 두면 돌지 않고 멈춰 있습니다.", next: "마치기" },
    ],
  },
  // 1.38.18(사용자 “전체 페이지 중에 내가 보고 있는 페이지만 보는 경우가 있고… 사용자가 커스텀 해서 볼 수 있게”,
  // “AI 모델들 중에서도 영향력 선택할 수 있게”, “드래그한 곳이 정보가 안 잡히면 그 부분을 다시 읽어”): 읽을 범위·생각 깊이·스캔 쪽 끌기
  {
    version: "1.38.18",
    title: "1.38.18에서 새로 생긴 것",
    summary: "AI가 읽을 범위 고르기, 생각 깊이 고르기, 스캔한 쪽을 끌면 바로 글자를 인식하는 것을 움직이는 그림으로 짚어 봅니다. 30초쯤 걸립니다.",
    steps: [
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".ai-scope-note") ?? r.aiButton, gif: "assets/ai-read-scope.gif", gifAlt: "AI 칸의 ‘읽을 범위’를 눌러 ‘질문과 맞는 쪽’을 고르자 답 위에 AI가 읽은 쪽이 적히는 모습",
        title: "AI가 읽을 범위", text: "‘읽을 범위’에서 문서 전체, 질문과 맞는 쪽, 지금 보는 쪽, 쪽 범위 가운데 고릅니다. ‘질문과 맞는 쪽’은 문서 전체에서 질문과 낱말이 맞는 쪽을 찾아 그 쪽만 보냅니다. 문서가 모델이 한 번에 읽는 양을 넘으면 어느 범위를 읽을지 묻습니다.", next: "다음" },
      { enter: (r) => r.aiPanel.toggle(true), target: (r) => r.aiPanel.node.querySelector(".ai-effort") ?? r.aiPanel.node, gif: "assets/ai-effort.gif", gifAlt: "AI 칸 아래 ‘생각 깊이’를 눌러 막대를 오른쪽으로 옮기자 ‘보통’, ‘높음’으로 바뀌는 모습",
        title: "생각 깊이", text: "AI 칸 아래 ‘생각 깊이’를 눌러 막대를 옮기면 AI가 얼마나 따져 보고 답할지 정합니다. 깊을수록 답이 늦고 사용량이 늘어납니다. 생각 깊이를 고를 수 없는 모델에서는 이 단추가 보이지 않습니다.", next: "다음" },
      { target: (r) => r.stage, gif: "assets/scan-drag-ocr.gif", gifAlt: "글자 정보가 없는 스캔 쪽을 끌자 그 쪽의 글자를 인식하고, 다시 끌자 글이 골라지는 모습",
        title: "스캔한 쪽은 끌면 바로 인식", text: "글자 정보가 없는 쪽에서 글을 끌어 고르려 하면 그 쪽의 글자를 바로 인식합니다. 끝나면 다시 끌어 고릅니다. 밑줄·하이라이트에 글이 잡히지 않았을 때도 ‘문헌 찾기’를 누르면 그 자리를 다시 읽습니다.", next: "마치기" },
    ],
  },
  // 1.39(사용자 “folane도 겨울 테마 업데이트가 있으면… 공부할 때 도움되는 기능들도”): 겨울 화면, 공부 탭
  {
    version: "1.39.0",
    title: "1.39에서 새로 생긴 것",
    summary: `${season() ? "눈 내리는 겨울 화면과 " : ""}집중 타이머, 그림·표 모아 보기, 복습 카드, 줄 따라 읽기를 움직이는 그림으로 짚어 봅니다. 1분쯤 걸립니다.`,
    steps: [
      ...(season() ? [{ enter: (r) => r.ribbon?.setTab("view"), target: (r) => r.ribbon?.node("snow") ?? r.moreButton, gif: "assets/winter-theme.gif", gifAlt: "라이브러리에 눈이 내리고 아이콘과 단추에 눈이 쌓인 모습. 마우스를 올리자 아이콘의 눈이 떨어진다",
        title: "겨울에는 눈이 내립니다", text: "12월과 1월에는 라이브러리와 시작 화면, 문서 쪽 바깥에 눈이 내리고 아이콘과 단추에 눈이 쌓입니다. 문서의 글과 그림 위에는 내리지 않습니다. 문서 화면의 눈은 ‘눈 내리기’로, 라이브러리의 눈은 눈송이 단추로 이번 겨울 동안 끕니다.", next: "다음" }] : []),
      { enter: (r) => r.ribbon?.setTab("study"), target: (r) => r.ribbon?.node("timer") ?? r.moreButton, gif: "assets/study-timer.gif", gifAlt: "‘집중 타이머’에서 25분을 골라 시작하자 툴바에 남은 시간이 나타나는 모습",
        title: "집중 타이머", text: "25분·50분·90분 가운데 고르거나 시간을 직접 정해 시작합니다. 남은 시간은 툴바에 보이고, 다른 문서로 옮겨도 이어집니다. 끝나면 소리 없이 알립니다. 문서를 읽은 시간은 옆의 ‘공부 기록’에 쌓입니다.", next: "다음" },
      { enter: (r) => r.ribbon?.setTab("study"), target: (r) => r.ribbon?.node("figures") ?? r.moreButton, gif: "assets/study-figures.gif", gifAlt: "‘그림·표’를 누르자 문서의 그림과 표가 옆에 모이고, 본문의 ‘그림 1’을 누르자 그 자리에서 그림이 뜨는 모습",
        title: "그림·표 모아 보기", text: "‘그림·표’를 누르면 문서의 그림과 표가 제목과 함께 옆에 모입니다. 본문의 ‘그림 1’이나 ‘Table 2’를 누르면 쪽을 옮기지 않고 그림을 봅니다. 목차가 없는 PDF는 옆의 ‘목차’가 본문에서 제목을 찾아 만듭니다.", next: "다음" },
      { enter: (r) => r.ribbon?.setTab("study"), target: (r) => r.ribbon?.node("cards") ?? r.moreButton, gif: "assets/study-cards.gif", gifAlt: "본문의 말을 끌어 고르고 ‘복습 카드’를 눌러 빈칸 카드를 만든 뒤, ‘복습하기’에서 답을 확인하는 모습",
        title: "복습 카드", text: "외울 말을 끌어 고르고 ‘복습 카드’를 누르면 그 말을 빈칸으로 둔 카드가 생깁니다. 다음 날부터 묻고, 맞힐수록 다시 묻는 간격이 길어집니다. 카드 아래 문서 이름을 누르면 그 문장으로 갑니다.", next: "다음" },
      { enter: (r) => r.ribbon?.setTab("study"), target: (r) => r.ribbon?.node("readLine") ?? r.moreButton, gif: "assets/study-readline.gif", gifAlt: "‘줄 따라 읽기’를 켜자 마우스가 있는 줄만 밝고 위아래가 옅어지는 모습",
        title: "줄 따라 읽기", text: "마우스가 있는 줄만 밝게 두고 위아래를 가립니다. L 키로 켜고 끄며, 휴대폰과 태블릿에서는 오른쪽 손잡이를 끌어 옮깁니다.", next: "마치기" },
    ],
  },
  // 1.40(사용자 “라이브러리 탭을 같이 고정해 두는 게 낫지 않나”, “버튼이 너무 많다”): 라이브러리 탭, 분류 감추기
  {
    version: "1.40.0",
    title: "1.40에서 새로 생긴 것",
    get summary() { return `${desktop() ? "창 맨 앞에 고정된 라이브러리 탭과 " : ""}안 쓰는 툴바 분류를 감추는 방법을 움직이는 그림으로 짚어 봅니다. 30초쯤 걸립니다.`; },
    steps: [
      { when: () => desktop(), target: () => null, gif: "assets/library-tab.gif", gifAlt: "문서를 읽다가 창 맨 앞의 ‘라이브러리’ 탭을 눌러 다른 문서를 열고, 읽던 문서 탭으로 돌아오는 모습",
        title: "라이브러리 탭", text: "창 맨 앞의 ‘라이브러리’ 탭을 누르면 같은 창에서 라이브러리로 갑니다. 고른 문서는 옆 탭에 열리고, 다시 눌러도 보던 분류와 찾던 말이 그대로 있습니다. Ctrl+Tab으로도 문서와 라이브러리를 오갑니다.", next: "다음" },
      { target: (r) => document.querySelector(".rb-tab[data-tab='study']") ?? r.toolbarEl, gif: "assets/ribbon-hide.gif", gifAlt: "툴바의 ‘공부’를 오른쪽 클릭해 감추고, ‘툴바 꾸미기’의 스위치로 다시 켜는 모습",
        title: "안 쓰는 분류 감추기", text: "‘툴바 꾸미기’에서 분류 이름 옆의 스위치를 끄면 그 분류가 통째로 빠집니다. 마우스로는 분류 이름을 오른쪽 클릭해서도 감춥니다. ‘공부’를 감춰도 만들어 둔 복습 카드와 공부 기록은 지워지지 않습니다.", next: "마치기" },
    ],
  },
];
// 탭이 있는 컴퓨터 화면인가(안드로이드·웹·아이폰은 platform-android를 단다)
function desktop() { return !document.documentElement.classList.contains("platform-android"); }
/** 이 기기에 해당하는 단계만 */
const stepsOf = (g) => g.steps.filter((s) => !s.when || s.when());

export const latestGuide = () => GUIDES[GUIDES.length - 1];

export class Guide {
  constructor(reader) {
    this.reader = reader;
    this.run = null;
  }

  /** 새 판을 처음 열었을 때 한 번 묻는다 */
  offer() {
    const g = latestGuide();
    const done = store("guidesDone", []);
    if (done.includes(g.version)) return;
    save("guidesDone", [...done, g.version]);
    const box = el("div.guide-offer.flyout", { role: "dialog", "aria-label": "새 기능 따라 하기" },
      el("strong", { text: g.title }),
      el("p", { text: g.summary ?? "툴바 꾸미기, AI 목소리로 읽기, 녹음을 화면에서 하나씩 직접 해 보며 익힙니다. 1분쯤 걸립니다." }),
      el("div.guide-actions", {},
        el("button.btn", { type: "button", text: "나중에", onclick: () => box.remove() }),
        el("button.btn.primary", { type: "button", text: "따라 해 보기", onclick: () => { box.remove(); this.start(); } })));
    document.body.append(box);
  }

  /** 움직이는 그림과 ‘다시 보기’(1.38.15, 사용자 “다시 보기를 지원해야”): 누르면 그림을 처음부터 다시 튼다 */
  gifBox(step) {
    const img = el("img.guide-gif", { src: step.gif, alt: step.gifAlt ?? "", width: 840, height: 520, decoding: "async", onload: () => this.place() });
    const again = el("button.link-btn.guide-replay", { type: "button", text: "다시 보기", onclick: () => { img.src = `${step.gif}?r=${Date.now()}`; } });
    return el("div.guide-gif-box", {}, img, again);
  }

  start(guide = latestGuide()) {
    this.stop();
    const ring = el("div.guide-ring", { "aria-hidden": "true" });
    const bubble = el("div.guide-bubble.flyout", { role: "dialog", "aria-live": "polite" });
    document.body.append(ring, bubble);
    this.run = { guide: { ...guide, steps: stepsOf(guide) }, k: 0, ring, bubble, cleanup: null };
    this.onResize = () => this.place();
    window.addEventListener("resize", this.onResize);
    this.show();
  }

  stop() {
    if (!this.run) return;
    this.run.cleanup?.();
    clearInterval(this.run.timer);
    this.run.ring.remove();
    this.run.bubble.remove();
    window.removeEventListener("resize", this.onResize);
    this.run = null;
    this.reader.ribbon?.endPeek?.();
  }

  /** reader.emitGuide가 부른다(툴바 꾸미기 열림·바뀜·닫힘, 막대 뜸) */
  emit(name) {
    const step = this.run && this.run.guide.steps[this.run.k];
    if (step?.wait === name) this.next();
  }

  next() {
    if (!this.run) return;
    this.run.cleanup?.();
    this.run.cleanup = null;
    this.run.k += 1;
    if (this.run.k >= this.run.guide.steps.length) { this.finish(); return; }
    this.show();
  }

  finish() {
    const r = this.reader;
    this.stop();
    r.toast("다 해 봤습니다. 다시 보려면 ⋯ › 도움말 › ‘새 기능 따라 하기’를 누릅니다.", 4200);
  }

  show() {
    const { guide, k, bubble } = this.run;
    const step = guide.steps[k];
    step.enter?.(this.reader);
    // 단추가 툴바에서 빠져 있거나 아직 안 떴으면 화면 가운데에 말풍선만 띄운다
    const t = step.target(this.reader);
    // 휴대폰은 도구 줄을 옆으로 민다: 짚을 단추가 화면 밖에 있으면 보이는 데로 옮긴다(1.39)
    if (t?.closest?.(".rb-tools")) t.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
    if (step.click && t) {
      const onClick = () => setTimeout(() => this.next(), 120);
      t.addEventListener("click", onClick, { once: true, capture: true });
      this.run.cleanup = () => t.removeEventListener("click", onClick, { capture: true });
    }
    const actions = el("div.guide-actions", {},
      el("button.link-btn", { type: "button", text: "그만 보기", onclick: () => this.stop() }),
      el("span.spacer"),
      step.act ? el("button.btn", { type: "button", text: step.act.label, onclick: () => step.act.run(this.reader) }) : null,
      el("button.btn.primary", { type: "button", text: step.next ?? (step.wait || step.click ? "건너뛰기" : "다음"), onclick: () => this.next() }));
    bubble.replaceChildren(
      el("div.guide-step", { text: `${k + 1} / ${guide.steps.length}` }),
      el("strong", { text: step.title }),
      el("p", { text: step.text }),
      step.gif ? this.gifBox(step) : null,
      actions);
    this.place();
    // 대상이 움직이거나(막대·창) 나중에 뜨면 따라간다
    clearInterval(this.run.timer);
    this.run.timer = setInterval(() => this.place(), 400);
  }

  place() {
    if (!this.run) return;
    const { ring, bubble, guide, k } = this.run;
    const t = guide.steps[k].target(this.reader);
    const r = t?.isConnected ? t.getBoundingClientRect() : null;
    const vw = window.innerWidth, vh = window.innerHeight;
    const bw = Math.min(guide.steps[k].gif ? 400 : 340, vw - 24);
    bubble.style.width = `${bw}px`;
    if (!r || !r.width) {
      ring.classList.add("gone");
      bubble.style.left = `${(vw - bw) / 2}px`;
      bubble.style.top = `${Math.max(12, vh / 2 - bubble.offsetHeight / 2)}px`;
      return;
    }
    ring.classList.remove("gone");
    const pad = 6;
    // 화면 전체를 덮는 큰 대상(문서 칸)은 테두리를 안쪽으로 둔다
    // 세로로 긴 좁은 대상(쪽 목록)은 위아래가 아니라 옆에, 자리가 없으면 화면 아래에 둔다(가리지 않게)
    const tall = r.height > vh * 0.4 && r.width < Math.min(vw * 0.9, Math.max(vw * 0.45, 320));
    const big = !tall && r.width > vw * 0.6 && r.height > vh * 0.4;
    const inset = big ? 10 : -pad;
    Object.assign(ring.style, { left: `${r.left + inset}px`, top: `${r.top + inset}px`, width: `${r.width - inset * 2}px`, height: `${r.height - inset * 2}px` });
    const bh = bubble.offsetHeight;
    if (tall && (vw - r.right - 14 >= bw + 12 || r.left - 14 >= bw + 12)) {
      const right = vw - r.right - 14 >= bw + 12;
      const left = right ? r.right + 14 : r.left - 14 - bw;
      const top = Math.min(Math.max(12, r.top + 24), Math.max(12, vh - bh - 12));
      Object.assign(bubble.style, { left: `${left}px`, top: `${top}px` });
      return;
    }
    // 옆에 자리가 없으면(휴대폰) 화면 아래에 붙여 대상의 윗부분이 보이게
    if (tall) { Object.assign(bubble.style, { left: `${(vw - bw) / 2}px`, top: `${Math.max(12, vh - bh - 12)}px` }); return; }
    const below = r.bottom + 14 + bh < vh || big;
    const top = big ? Math.min(vh - bh - 16, r.top + 24) : below ? r.bottom + 14 : Math.max(12, r.top - bh - 14);
    const left = Math.min(Math.max(12, r.left + r.width / 2 - bw / 2), vw - bw - 12);
    Object.assign(bubble.style, { left: `${left}px`, top: `${top}px` });
  }
}
