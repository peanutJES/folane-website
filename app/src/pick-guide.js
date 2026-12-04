// pick-guide.html?gif=<이름>&title=<창 제목>. 그림 이름은 정해 둔 것만 받는다
const q = new URLSearchParams(location.search);
const GIFS = { "drive-pdf-pick": "Google 창에서 ‘계속’을 누르고, Ctrl을 누른 채 PDF를 여러 개 고른 뒤 ‘삽입’을 누르면 Folane이 받는다는 안내 그림" };
const name = Object.hasOwn(GIFS, q.get("gif")) ? q.get("gif") : "drive-pdf-pick";
const img = document.getElementById("g");
img.src = `assets/${name}.gif`;
img.alt = GIFS[name];
if (q.get("title")) document.title = q.get("title");
