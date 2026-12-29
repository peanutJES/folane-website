// 문서 오른쪽 메모 칸. 메모와 찾아본 내용이 표시한 줄 높이에 맞춰 늘 펼쳐져 있다. 겹치면 아래로 밀어낸다.
import { el, iconEl, iconButton, store, save as saveSetting } from "./lib/util.js";
import { COLORS, css, strongColor } from "./lib/colors.js";
import { pickCustomColor } from "./colorpick.js";
import { PAGED } from "./lib/util.js";
import { links } from "./lib/lookup.js";
import { providerLabel, renderAnswer, brandIcon, richText, styleShortcut, sideAsk, reportAI } from "./lib/ai.js";
import { AskPopup } from "./askpop.js";
import { splitDiagrams, renderDiagram } from "./lib/diagram.js";
import { recording, clock, clipURL } from "./lib/voice.js";

/** 굵게·기울임 조각(translate-core.richRuns와 같은 규칙) */
function richRuns(text) {
  const s = String(text ?? ""), out = [];
  const re = /\*\*\*(\S(?:[^*]*?\S)?)\*\*\*|\*\*(\S(?:[^*]*?\S)?)\*\*|\*(\S(?:[^*]*?\S)?)\*/g;
  let at = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > 0 && /[A-Za-z0-9*]/.test(s[m.index - 1])) { re.lastIndex = m.index + 1; continue; }
    if (m.index > at) out.push({ t: s.slice(at, m.index), b: false, i: false });
    if (m[1] != null) out.push({ t: m[1], b: true, i: true });
    else if (m[2] != null) out.push({ t: m[2], b: true, i: false });
    else out.push({ t: m[3], b: false, i: true });
    at = re.lastIndex;
  }
  if (at < s.length) out.push({ t: s.slice(at), b: false, i: false });
  return out.filter((r) => r.t);
}

export class Rail {
  constructor(reader, root) {
    this.reader = reader;
    this.root = root;
    this.cards = new Map();
    // 쪽마다 머리줄(접기·펴기). 접은 쪽은 문서마다 기억한다.
    this.heads = new Map();
    this.collapseKey = `collapsed:${reader.doc.path}`;
    this.collapsed = new Set(store(this.collapseKey, []));
    // 다른 쪽(멀리 있는 쪽) 메모 가운데 이번에 펼쳐 본 쪽(저장하지 않는다)
    this.opened = new Set();
    // 메모 하나씩도 접는다(1.21.26, 사용자 요청 “AI에게 물으면 메모가 길어져”). 접은 메모도 문서마다 기억한다
    this.cardFoldKey = `cardFolded:${reader.doc.path}`;
    this.foldedCards = new Set(store(this.cardFoldKey, []));
    // 휠로 메모만 따로 내려 볼 수 있게 한다(offset만큼 위로 민다). ‘글 위치로’를 누르면 0으로.
    this.offset = 0;
    this.extent = { min: 0, max: 0 };
    // 1.16(사용자 요청 “메모는 맨 위 여백 없이 위에서부터 채워야”): 기본은 위에서부터 차곡차곡. 보기 메뉴에서 ‘표시 옆에 맞추기’로 예전처럼
    this.packed = store("railPacked", true);
    this.resetButton = el("button.rail-reset.flyout", { type: "button", onclick: () => this.setOffset(0) }, iconEl("arrowUp"), "글 위치로");
    root.addEventListener("wheel", (e) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      this.setOffset(this.offset + e.deltaY);
    }, { passive: false });
    this.touchScroll(root);
    // 브라우저가 커서를 보이려고 메모 칸 자체를 스크롤하면(칸은 transform으로 움직인다) 카드가 통째로 밀린다.
    // 그만큼을 메모 칸 위치(offset)로 옮겨 담고 칸 스크롤은 0으로 되돌린다(2026-11-11)
    root.addEventListener("scroll", () => {
      const d = root.scrollTop;
      if (!d) return;
      root.scrollTop = 0;
      this.setOffset(this.offset + d);
    });
    // 메모 카드의 AI 답에서 글을 고르면 그 카드에 이어 묻는다(정한 질문은 바로, 아니면 그 카드 입력 칸에 인용)
    sideAsk(root, (quote, q, host) => {
      const id = host.closest(".card") && [...this.cards].find(([, c]) => c.node.contains(host))?.[0];
      if (!id) return;
      // 1.24(사용자 요청): 메모 카드에 잇지 않고 따로 창에서 묻는다(메모의 대화는 그대로 두고, 그 창에서 더 묻기·메모로 남기기)
      const m = reader.mark(id);
      if (m?.ai) { new AskPopup(reader, m.ai, quote, q); return; }
      if (q) { reader.aiFollowUp(id, `“${quote}”\n${q}`); return; }
      const input = this.cards.get(id)?.node.querySelector("input.ask");
      if (!input) return;
      input.value = `“${quote}” `;
      input.dispatchEvent(new Event("input"));
      input.focus();
    });
    this.empty = el("div.rail-empty", {},
      iconEl("memo"),
      el("h3", { text: "여기에 메모가 펼쳐집니다" }),
      el("p", { html: "글을 드래그해 메모를 남기거나<br>밑줄을 그어 모르는 말을 찾아보십시오." }));
  }

  /** 넘기기만 했을 때: 보이는 카드 묶음이 그대로면 자리만 옮긴다 */
  scrolled() {
    if (this.root.classList.contains("hidden")) return;
    const marks = this.reader.railMarks();
    const key = marks.map((m) => m.id).join(",");
    if (key !== this.lastKey) return this.render();
    this.layout(marks);
  }

  render() {
    if (this.root.classList.contains("hidden")) return;
    const reader = this.reader;
    this.empty.style.display = reader.hasAnyRailItems() ? "none" : "";
    if (!this.empty.isConnected) this.root.append(this.empty);
    const marks = reader.railMarks();
    this.lastKey = marks.map((m) => m.id).join(",");
    const keep = new Set(marks.map((m) => m.id));
    for (const [id, card] of this.cards) {
      // 먼저 목록에서 빼고 지운다: 고치던 메모면 지울 때 blur → memoEnded → render가 다시 불려 같은 칸을 또 지우려 했다(2026-11-11)
      if (!keep.has(id)) { this.cards.delete(id); if (card.node.isConnected) card.node.remove(); }
    }
    for (const m of marks) {
      let card = this.cards.get(m.id);
      if (!card) {
        card = new Card(reader, m.id);
        this.cards.set(m.id, card);
        this.root.append(card.node);
      }
      card.update(m);
    }
    const pages = new Map();
    for (const m of marks) pages.set(pageOf(m), (pages.get(pageOf(m)) ?? 0) + 1);
    for (const [page, head] of this.heads) {
      if (!pages.has(page)) { head.remove(); this.heads.delete(page); }
    }
    this.counts = pages;
    for (const [page] of pages) {
      let head = this.heads.get(page);
      if (!head) {
        head = el("button.page-head", { type: "button", onclick: () => this.toggle(page) });
        this.heads.set(page, head);
        this.root.append(head);
      }
    }
    this.labelHeads();
    if (!this.resetButton.isConnected) this.root.append(this.resetButton);
    this.layout(marks);
  }

  /** 메모 하나 접기·펴기(on을 주면 그대로 맞춘다) */
  toggleCard(id, on) {
    const fold = on ?? !this.foldedCards.has(id);
    if (fold === this.foldedCards.has(id)) return;
    if (fold) this.foldedCards.add(id); else this.foldedCards.delete(id);
    saveSetting(this.cardFoldKey, [...this.foldedCards]);
    const card = this.cards.get(id);
    const m = this.reader.mark(id);
    if (card && m) card.setFolded(fold, m);
    this.layout(this.reader.railMarks());
  }

  /** 보이는 쪽(앞뒤 한 쪽 포함)이 아닌 쪽: 메모 칸이 머리줄만 접어 보인다 */
  isFar(page) { return !(this.near ?? this.reader.nearPages()).has(page); }
  isFolded(page) { return this.collapsed.has(page) || (this.isFar(page) && !this.opened.has(page)); }

  /** 쪽 머리줄 글(접힘·다른 쪽 여부가 바뀔 때만 다시 만든다) */
  labelHeads() {
    for (const [page, head] of this.heads) {
      const count = this.counts?.get(page) ?? 0;
      const folded = this.isFolded(page);
      const far = this.isFar(page);
      head.classList.toggle("folded", folded);
      head.classList.toggle("far", far);
      const label = `${page}:${count}:${folded}:${far}`;
      if (head.dataset.label === label) continue;
      head.dataset.label = label;
      head.replaceChildren(...[iconEl(folded ? "chevronRight" : "chevronDown"),
        el("span", { text: `${page + 1}쪽 메모 ${count}개` }), folded ? el("span.hint", { text: far ? "다른 쪽" : "접힘" }) : null].filter(Boolean));
      head.title = folded ? `${page + 1}쪽 메모 펴기` : `${page + 1}쪽 메모 접기`;
    }
  }

  toggle(page) {
    if (this.isFar(page) && !this.collapsed.has(page)) {
      // 다른 쪽: 이번에만 펴고 접는다
      if (this.opened.has(page)) this.opened.delete(page); else this.opened.add(page);
    } else {
      if (this.collapsed.has(page)) this.collapsed.delete(page); else this.collapsed.add(page);
      saveSetting(this.collapseKey, [...this.collapsed]);
    }
    this.render();
  }

  /**
   * 손가락으로 끌어 메모 칸을 내린다(1.20.4). 칸은 휠로만 움직여서 휴대폰·터치 화면에서는 아래쪽 메모를 볼 수 없었다
   * (사용자 “안드로이드에서 메모를 끝까지 볼 수가 없어, 스크롤이 안 돼”). 손을 떼면 빠르기만큼 조금 더 미끄러진다.
   * 내용이 넘치는 입력 칸 안에서 끌 때는 그 칸이 먼저 움직이게 둔다.
   */
  touchScroll(root) {
    let last = null, moved = false, speed = 0, stamp = 0, glide = 0;
    const editable = (t) => {
      const box = t.closest?.("textarea, [contenteditable='true']");
      return box && box.scrollHeight > box.clientHeight + 2 ? box : null;
    };
    root.addEventListener("touchstart", (e) => {
      cancelAnimationFrame(glide);
      if (e.touches.length !== 1 || editable(e.target)) { last = null; return; }
      last = e.touches[0].clientY;
      moved = false;
      speed = 0;
      stamp = performance.now();
    }, { passive: true });
    root.addEventListener("touchmove", (e) => {
      if (last === null || e.touches.length !== 1) return;
      const y = e.touches[0].clientY, dy = last - y;
      if (!moved && Math.abs(dy) < 6) return;
      moved = true;
      e.preventDefault();
      const now = performance.now();
      speed = dy / Math.max(1, now - stamp);
      stamp = now;
      last = y;
      this.setOffset(this.offset + dy);
    }, { passive: false });
    root.addEventListener("touchend", () => {
      if (last === null || !moved) { last = null; return; }
      last = null;
      let v = speed * 16;
      const step = () => {
        if (Math.abs(v) < 0.5) return;
        const before = this.offset;
        this.setOffset(this.offset + v);
        if (this.offset === before) return;
        v *= 0.94;
        glide = requestAnimationFrame(step);
      };
      glide = requestAnimationFrame(step);
    });
  }

  setOffset(value) {
    const next = Math.min(Math.max(value, this.extent.min), this.extent.max);
    if (Math.abs(next - this.offset) < 0.5) return;
    this.offset = next;
    this.layout(this.reader.railMarks());
  }

  setPacked(on) {
    this.packed = on;
    saveSetting("railPacked", on);
    this.offset = 0;
    this.layout(this.reader.railMarks());
  }

  /** 카드를 각자 표시한 줄 높이에 두되 겹치면 아래로 민다(packed면 맨 위부터 차곡차곡). 쪽마다 머리줄을 먼저 놓고, 접은 쪽은 카드를 감춘다. */
  layout(marks) {
    const top = this.root.getBoundingClientRect().top;
    this.near = this.reader.nearPages();
    this.labelHeads();
    // 1.25: 다른 쪽 메모(글자 자리를 모르는 것)도 넣는다. 그 쪽은 머리줄만(펴면 카드를 차례로)
    const entries = marks
      .map((m) => ({ m, page: pageOf(m), rect: this.isFar(pageOf(m)) ? null : this.reader.markClientRect(m) }))
      .filter((e) => e.rect || this.isFar(e.page))
      .map((e) => ({ id: e.m.id, page: e.page, y: e.rect ? e.rect.top - top - 6 : -Infinity }))
      .sort((a, b) => a.page - b.page || a.y - b.y);
    if (this.packed) for (const e of entries) e.y = -Infinity;
    const groups = [];
    for (const e of entries) {
      if (groups.at(-1)?.page !== e.page) groups.push({ page: e.page, items: [] });
      groups.at(-1).items.push(e);
    }
    let cursor = -Infinity;
    let first = Infinity;
    let last = 0;
    const place = (node, y) => { node.style.transform = `translateY(${Math.round(y - this.offset)}px)`; };
    // 표시 옆에 맞출 때: 지금 쪽보다 앞쪽(다른 쪽) 묶음은 지금 쪽 첫 머리줄 위로 쌓아 올린다(위로 굴려서 본다)
    const firstNear = groups.findIndex((g) => !this.isFar(g.page));
    const before = !this.packed && firstNear > 0 ? groups.slice(0, firstNear) : [];
    const rest = before.length ? groups.slice(firstNear) : groups;
    if (before.length) {
      const g0 = rest[0];
      const y0 = g0.items[0].y;
      let up = Math.max(y0 > -10 ? Math.max(y0 - 28, 4) : y0 - 28, 4);
      for (const g of [...before].reverse()) {
        const head = this.heads.get(g.page);
        const folded = this.isFolded(g.page);
        const cards = folded ? [] : g.items.map((e) => this.cards.get(e.id)).filter(Boolean);
        const h = (head?.offsetHeight ?? 26) + 4 + cards.reduce((n, c) => n + c.node.offsetHeight + 10, 0) + 6;
        up -= h;
        let y = up;
        if (head) { head.style.display = ""; place(head, y); y += head.offsetHeight + 4; }
        for (const e of g.items) {
          const card = this.cards.get(e.id);
          if (!card) continue;
          card.node.style.display = folded ? "none" : "";
          if (folded) continue;
          place(card.node, y);
          y += card.node.offsetHeight + 10;
        }
        first = Math.min(first, up);
      }
    }
    let nearTop = null;
    for (const g of rest) {
      const head = this.heads.get(g.page);
      const folded = this.isFolded(g.page);
      const markNear = nearTop === null && !this.isFar(g.page);
      // 그 쪽 첫 카드가 보이면 머리줄도 보이게(맨 위에 붙은 카드 위로 밀려 잘리지 않게)
      const firstY = g.items[0].y;
      let y = this.packed || !Number.isFinite(firstY) ? (Number.isFinite(cursor) ? cursor : 4) : Math.max(firstY > -10 ? Math.max(firstY - 28, 4) : firstY - 28, cursor);
      if (markNear) nearTop = y;
      if (head) {
        head.style.display = "";
        place(head, y);
        first = Math.min(first, y);
        y += head.offsetHeight + 4;
        cursor = y;
        last = Math.max(last, y);
      }
      for (const e of g.items) {
        const card = this.cards.get(e.id);
        if (!card) continue;
        card.node.style.display = folded ? "none" : "";
        if (folded) continue;
        const cy = Math.max(Number.isFinite(e.y) ? e.y : cursor, cursor);
        place(card.node, cy);
        cursor = cy + card.node.offsetHeight + 10;
        last = Math.max(last, cursor);
      }
      cursor += 6;
    }
    for (const [page, head] of this.heads) if (!groups.some((g) => g.page === page)) head.style.display = "none";
    const height = this.root.clientHeight;
    this.extent = { min: Math.min(0, Number.isFinite(first) ? first - 8 : 0), max: Math.max(0, last - height + 24) };
    // 차곡차곡 쌓을 때: 쪽을 넘기면 지금 쪽 머리줄이 칸 맨 위에 오게(앞쪽 메모 머리줄은 위로 굴려 본다)
    const nearKey = [...this.near].sort((a, b) => a - b).join(",");
    if (this.packed && nearKey !== this.nearKey && nearTop !== null) this.offset = Math.min(this.extent.max, Math.max(this.extent.min, nearTop - 4));
    this.nearKey = nearKey;
    if (this.offset < this.extent.min || this.offset > this.extent.max) {
      this.offset = Math.min(Math.max(this.offset, this.extent.min), this.extent.max);
    }
    // 위에서부터 채우면 고른 표시의 카드가 칸 밖에 있을 수 있어 그 카드로 한 번 옮긴다
    const sel = this.reader.selectedId ?? this.reader.activeId;
    if (this.packed && sel && sel !== this.lastShown) {
      this.lastShown = sel;
      const node = this.cards.get(sel)?.node;
      const y = node && node.style.display !== "none" ? Number(/translateY\((-?\d+)/.exec(node.style.transform)?.[1] ?? 0) + this.offset : null;
      if (y !== null && (y < this.offset || y + node.offsetHeight > this.offset + height)) { this.setOffset(y - 12); return; }
    }
    this.resetButton.classList.toggle("shown", !this.packed && Math.abs(this.offset) > 2);
  }

  focus(id) {
    const card = this.cards.get(id);
    if (card) setTimeout(() => card.textarea.focus(), 30);
  }

  /** AI 답이 흘러 들어올 때: 그 카드의 AI 부분만 다시 그린다 */
  /** 녹음 중 실시간 자막만 새로 그린다(1.18). rebuild면 켜고 끄는 단추까지 */
  refreshCaptions(id, rebuild = false) {
    const card = this.cards.get(id);
    if (!card) return;
    if (rebuild) { card.voiceKey = null; card.drawVoice(this.reader.mark(id)); } else card.drawCaptions?.();
    if (!this.pendingLayout) this.pendingLayout = requestAnimationFrame(() => { this.pendingLayout = 0; this.layout(this.reader.railMarks()); });
  }

  /** 받아쓰기 진행만 새로 그린다(1.17) */
  refreshVoice(id) {
    const card = this.cards.get(id);
    const m = this.reader.mark(id);
    if (card && m) card.drawVoice(m, true); else this.render();
  }

  refreshAI(id) {
    const card = this.cards.get(id);
    const m = this.reader.mark(id);
    if (!card || !m) { this.render(); return; }
    card.drawAI(m, true);
    if (!this.pendingLayout) {
      this.pendingLayout = requestAnimationFrame(() => { this.pendingLayout = 0; this.layout(this.reader.railMarks()); });
    }
  }
}

class Card {
  constructor(reader, id) {
    this.reader = reader;
    this.id = id;
    this.strip = el("div.strip");
    this.headIcon = el("span.icon");
    this.quote = el("span.quote");
    this.page = el("span.page");
    this.menuButton = iconButton("more", "더 보기", (e) => this.openMenu(e));
    this.menuButton.classList.add("menu");
    this.foldButton = el("button.card-fold", { type: "button", onclick: (e) => { e.stopPropagation(); reader.rail.toggleCard(id); } });
    // 접었을 때 보이는 한 줄: 메모 첫 줄과 무엇이 들어 있는지
    this.summary = el("div.fold-sum");
    this.textarea = el("textarea", { rows: "1", spellcheck: "false" });
    // 굵게(**…**)·기울임(*…*)을 쓰지 않을 때는 글꼴로 보여 준다(1.21.20, 사용자 지적 “AI 답을 메모로 넣으면 ** 기호가 보인다”). 누르면 그대로 고친다
    this.rich = el("div.memo-rich", { tabindex: "0", role: "textbox", "aria-label": "메모(누르면 고칩니다)" });
    this.lookupBox = el("div.card-lookup");
    this.aiBox = el("div.card-ai");
    // 메모에 ```도식 블록이 있으면 메모 칸 아래에 그림으로도 보여 준다(1.12)
    this.diagramBox = el("div.memo-dg");
    // 녹음(1.14): 녹음 중이면 시간·멈추기, 녹음이 있으면 재생·받아쓰기
    this.voiceBox = el("div.voice-box");
    this.node = el("div.card", {}, this.strip, el("div.head", {}, this.headIcon, this.quote, this.page, this.foldButton, this.menuButton), this.summary, this.textarea, this.rich, this.diagramBox, this.voiceBox, this.lookupBox, this.aiBox);
    this.textarea.addEventListener("focus", () => { reader.memoStarted(id); this.node.classList.add("active"); this.refreshRich(); });
    this.textarea.addEventListener("blur", () => { this.node.classList.remove("active"); reader.memoEnded(id); this.refreshRich(); });
    this.rich.addEventListener("focus", () => { this.editing = true; this.refreshRich(); this.textarea.focus(); this.editing = false; });
    // 굵게·기울임 단축키(1.21.22, 사용자 요청 “메모에서도 Ctrl+B·⌘B로 볼드”): 고른 글을 **…**·*…*로 싸고, 이미 싸여 있으면 푼다
    this.textarea.addEventListener("keydown", (e) => {
      const mod = e.ctrlKey || e.metaKey;
      // 엔터 = 메모 끝내기(1.38.2, 사용자 “메모 쓰고 엔터 치면 메모에서 나오게”). 줄바꿈은 Shift+엔터.
      // 한글 조합 중 엔터는 글자를 끝내는 키라 건드리지 않는다. ``` 도식 블록 안에서는 엔터가 줄바꿈이다
      if ((e.key === "Enter" || e.key === "Escape") && !e.isComposing && e.keyCode !== 229 && !mod && !e.altKey && !e.shiftKey) {
        const before = this.textarea.value.slice(0, this.textarea.selectionStart);
        if (e.key === "Enter" && (before.match(/```/g) || []).length % 2 === 1) return;
        e.preventDefault();
        e.stopPropagation();
        this.textarea.blur();
        return;
      }
      const key = /^Key[BI]$/.test(e.code || "") ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
      if (!mod || e.altKey || e.shiftKey || (key !== "b" && key !== "i")) return;
      e.preventDefault();
      e.stopPropagation();
      const mark = key === "b" ? "**" : "*";
      const ta = this.textarea, v = ta.value, a = ta.selectionStart, b = ta.selectionEnd;
      const around = v.slice(a - mark.length, a) === mark && v.slice(b, b + mark.length) === mark &&
        (mark === "**" || (v[a - 2] !== "*" && v[b + 1] !== "*"));
      if (around) {
        ta.value = v.slice(0, a - mark.length) + v.slice(a, b) + v.slice(b + mark.length);
        ta.setSelectionRange(a - mark.length, b - mark.length);
      } else if (a === b) {
        ta.value = v.slice(0, a) + mark + mark + v.slice(b);
        ta.setSelectionRange(a + mark.length, a + mark.length);
      } else {
        ta.value = v.slice(0, a) + mark + v.slice(a, b) + mark + v.slice(b);
        ta.setSelectionRange(a + mark.length, b + mark.length);
      }
      ta.dispatchEvent(new Event("input"));
    });
    this.textarea.addEventListener("input", () => {
      this.autosize();
      this.refreshDiagram();
      reader.memoChanged(id, this.textarea.value);
      reader.rail.layout(reader.railMarks());
    });
    this.node.addEventListener("click", (e) => {
      // 메모 칸 안 단추(‘AI 창에서 이어 하기’ 등)를 누른 것은 카드 누르기로 치지 않는다(접자마자 다시 펴지지 않게)
      if (this.aiBox.contains(e.target) || this.lookupBox.contains(e.target) || this.voiceBox.contains(e.target)) return;
      // 접힌 메모는 누르면 편다
      if (this.folded) {
        if (this.menuButton.contains(e.target)) return;
        reader.revealMark(id);
        reader.rail.toggleCard(id, false);
        return;
      }
      if (e.target === this.textarea || this.voiceBox.contains(e.target) || this.lookupBox.contains(e.target) || this.aiBox.contains(e.target) || this.menuButton.contains(e.target)) return;
      reader.revealMark(id);
      this.editing = true; this.refreshRich(); this.textarea.focus(); this.editing = false;
    });
  }

  /** 녹음 중 자막 칸: 켜기·끄기, 옮길 말, 받은 줄(1.18) */
  drawCaptionControls(rec) {
    const reader = this.reader;
    const cap = reader.captions?.id === rec.id ? reader.captions : null;
    if (!cap) return;
    this.voiceBox.classList.add("shown");
    this.captionList = el("div.cap-lines", { "aria-live": "polite" });
    if (!cap.ready) {
      this.voiceBox.append(el("div.cap-row", {}, el("span.t2", { text: "실시간 자막은 Gemini(무료 키)나 ChatGPT를 연결하면 켜집니다." }),
        el("button.link-btn", { type: "button", text: "AI 설정", onclick: () => window.yeobaek.ai.openSettings() })));
      return;
    }
    const pick = el("select.tr-to", { "aria-label": "자막 번역 언어", title: "자막을 옮길 말" },
      el("option", { value: "", text: "번역 안 함", selected: !cap.target }),
      ...(reader.langs ?? []).map((l) => el("option", { value: l.code, text: `→ ${l.name}`, selected: l.code === cap.target })));
    pick.addEventListener("change", () => reader.setCaptionTarget(pick.value));
    this.voiceBox.append(el("div.cap-row", {},
      el("button.btn.small", { type: "button", text: cap.on ? "자막 끄기" : "실시간 자막 켜기", onclick: () => reader.toggleCaptions(!cap.on) }),
      cap.on ? pick : null), this.captionList);
    this.drawCaptions();
  }

  drawCaptions() {
    const cap = this.reader.captions;
    if (!this.captionList?.isConnected || !cap) return;
    const lines = cap.lines.slice(-8);
    const nodes = lines.map((l) => el("div.cap-line", {},
      el("span.cap-at", { text: clock(l.at) }),
      el("div.cap-body", {},
        l.pending ? el("span.cap-wait", { text: "받아 적는 중…" }) : l.error ? el("span.cap-err", { text: l.error }) : el("div.cap-text", { text: l.text || "(말소리 없음)" }),
        l.tr ? el("div.cap-tr", { text: l.tr }) : null)));
    if (cap.on && !lines.length) nodes.push(el("div.cap-wait", { text: "듣는 중… 말이 끊기면 몇 초 뒤 글자가 나옵니다." }));
    if (cap.error) nodes.push(el("div.cap-err", { text: cap.error }));
    this.captionList.replaceChildren(...nodes);
    this.captionList.scrollTop = this.captionList.scrollHeight;
  }

  drawVoice(m, progress = false) {
    const reader = this.reader;
    const rec = recording();
    const busy = reader.voiceBusy?.get(m.id);
    const key = rec?.id === m.id ? `rec:${rec.started}` : busy?.job ? `job:${busy.requestId}` : busy ? `busy:${busy}` : m.voice ? `clip:${m.voice.data.length}:${m.voice.seconds}:${m.memo ? 1 : 0}` : "";
    if (progress && busy?.job && key === this.voiceKey) { this.tickTranscribe?.(); return; }
    if (key === this.voiceKey) return;
    this.voiceKey = key;
    clearInterval(this.voiceTimer);
    if (rec?.id === m.id) {
      const time = el("span.t", { text: `${rec.dictate ? "말로 메모 쓰는 중" : "녹음 중"} 0:00` });
      this.voiceTimer = setInterval(() => { time.textContent = `${rec.dictate ? "말로 메모 쓰는 중" : "녹음 중"} ${clock((Date.now() - rec.started) / 1000)}`; }, 500);
      this.voiceBox.replaceChildren(el("span.rec-dot"), time, el("button.btn.small", { type: "button", text: "멈추기", onclick: () => reader.stopRecording() }));
      this.drawCaptionControls(rec);
    } else if (busy?.job) {
      // 받아쓰는 중: 어디까지 받았는지(녹음 시각)·지난 시간·남은 시간(1.17)
      const bar = el("progress.voice-progress", { max: "1" });
      const line = el("span.t");
      const sub = el("span.t2");
      this.tickTranscribe = () => {
        const j = reader.voiceBusy?.get(m.id);
        if (!j?.job) return;
        const spent = (Date.now() - j.started) / 1000;
        const total = j.seconds || 0;
        let left = null;
        if (j.writing && j.done > j.writing.from + 5) {
          const rate = (j.done - j.writing.from) / Math.max(1, (Date.now() - j.writing.at) / 1000);
          left = (total - j.done) / Math.max(0.1, rate) + 3;
        } else {
          // 아직 진행을 모르면 경험으로 어림한다: 녹음 1분에 4초 남짓 + 보내고 기다리는 10초
          left = Math.max(5, 10 + total / 15 - spent);
        }
        if (total && j.done) bar.value = Math.min(1, j.done / total); else bar.removeAttribute("value");
        line.textContent = `${j.step ?? "받아 적는 중"}${total && j.done ? ` · 녹음 ${clock(j.done)} / ${clock(total)}` : total ? ` · 녹음 ${clock(total)}` : ""}`;
        sub.textContent = `${clock(spent)} 지남 · ${j.writing && j.done ? "" : "예상 "}약 ${left >= 90 ? `${Math.round(left / 60)}분` : `${Math.max(5, Math.round(left / 5) * 5)}초`} 남음`;
      };
      this.tickTranscribe();
      this.voiceTimer = setInterval(() => this.tickTranscribe(), 1000);
      this.voiceBox.replaceChildren(iconEl("mic"), el("div.voice-job", {}, line, bar, sub),
        el("button.btn.small", { type: "button", text: "멈추기", onclick: () => reader.stopTranscribe(m.id) }));
    } else if (busy && busy !== "녹음 중") {
      const working = busy.endsWith("…");
      this.voiceBox.replaceChildren(...[iconEl(working ? "mic" : "warning"), el("span.t", { text: busy }),
        working ? null : el("button.btn.small", { type: "button", text: "닫기", onclick: () => { reader.voiceBusy.delete(m.id); this.voiceKey = null; this.drawVoice(m); reader.rail.layout(reader.railMarks()); } })].filter(Boolean));
    } else if (m.voice) {
      const audio = el("audio", { preload: "none", src: clipURL(m.voice) });
      const play = el("button.icon-btn.voice-play", { type: "button", title: "녹음 듣기", "aria-label": "녹음 듣기" }, iconEl("play"));
      play.addEventListener("click", () => { if (audio.paused) { audio.currentTime = 0; audio.play(); } else audio.pause(); });
      audio.addEventListener("play", () => { play.innerHTML = reader.icon("stop"); play.title = "멈추기"; });
      const reset = () => { play.innerHTML = reader.icon("play"); play.title = "녹음 듣기"; };
      audio.addEventListener("pause", reset);
      audio.addEventListener("ended", reset);
      // 받아 적은 글이 메모에 있으면 요약 단추를 함께 둔다(1.17, 사용자 요청 “3시간 강의면 요약을 해야 하니까”)
      this.voiceBox.replaceChildren(...[play, audio, el("span.t", { text: `녹음 ${clock(m.voice.seconds)}` }),
        el("button.btn.small", { type: "button", text: "글로 받아쓰기", onclick: () => reader.transcribe(m.id) }),
        m.memo ? el("button.btn.small", { type: "button", text: "요약하기", title: "받아 적은 글을 AI가 요약합니다. 요약은 ‘메모에 넣기’로 메모 맨 위에 넣을 수 있습니다", onclick: () => reader.summarizeVoice(m.id) }) : null].filter(Boolean));
    } else {
      this.voiceBox.replaceChildren();
    }
    this.voiceBox.classList.toggle("shown", !!key);
  }

  /** 메모에 ```도식 블록이 있으면 메모 칸 아래에 그림으로 그린다(적는 동안에도) */
  refreshDiagram() {
    const memo = this.textarea.value;
    if (memo === this.diagramKey) return;
    this.diagramKey = memo;
    const diagrams = /```\s*(?:도식|diagram)/.test(memo) ? splitDiagrams(memo).filter((p) => p.diagram) : [];
    this.diagramBox.replaceChildren(...diagrams.map((p) => el("figure.dg", {}, renderDiagram(p.diagram, 270))));
  }

  /** 굵게·기울임 표시가 있으면 고치지 않는 동안 글꼴로 보여 준다 */
  refreshRich() {
    const text = this.textarea.value || "";
    const show = !this.editing && document.activeElement !== this.textarea && /\*\*\S|(^|\s)\*[^\s*][^*\n]*\*(?=\s|[.,!?)]|$)|^#{1,4}\s/m.test(text);
    this.rich.hidden = !show;
    this.textarea.style.display = show ? "none" : "";
    if (!show) { this.autosize(); return; }
    const lines = text.replace(/```[\s\S]*?```/g, "").replace(/\n{3,}/g, "\n\n").trim().split("\n");
    this.rich.replaceChildren(...lines.map((line) => {
      const head = line.match(/^#{1,4}\s+(.*)$/);
      const row = el(head ? "div.mr-line.mr-head" : "div.mr-line");
      for (const r of richRuns(head ? head[1] : line)) {
        let node = document.createTextNode(r.t);
        if (r.i) { const i = document.createElement("i"); i.append(node); node = i; }
        if (r.b) { const b = document.createElement("b"); b.append(node); node = b; }
        row.append(node);
      }
      if (!line.trim()) row.append(document.createElement("br"));
      return row;
    }));
  }

  setFolded(fold, m) {
    this.folded = fold;
    this.node.classList.toggle("folded", fold);
    this.foldButton.replaceChildren(iconEl(fold ? "chevronRight" : "chevronDown"));
    this.foldButton.title = fold ? "이 메모 펴기" : "이 메모 접기";
    this.foldButton.setAttribute("aria-label", this.foldButton.title);
    this.foldButton.setAttribute("aria-expanded", String(!fold));
    if (!fold) { this.summary.replaceChildren(); return; }
    const first = (m.memo || "").replace(/```[\s\S]*?```/g, "").replace(/[*#]/g, "").split("\n").map((l) => l.trim()).find(Boolean);
    const asked = (m.ai?.messages ?? []).filter((x) => x.role === "assistant").length;
    const tags = [
      asked ? `AI 답 ${asked}개` : null,
      m.lookup?.summary ? "위키백과" : null,
      m.voice ? "녹음" : null,
    ].filter(Boolean);
    this.summary.replaceChildren(...[first ? el("span.fs-text", { text: first }) : null,
      ...tags.map((t) => el("span.fs-tag", { text: t }))].filter(Boolean));
  }

  /**
   * 메모 칸 높이를 글에 맞춘다. 칸을 잠깐 "auto"로 줄였다 늘리면 아이패드·아이폰(WebKit)이 커서를 보이려고 칸을 스크롤해
   * 고치는 동안 글이 밀리고 아래로 내려갔다(2026-11-11 사용자 신고). 보이지 않는 복사본에 같은 글을 넣어 높이를 잰다
   */
  autosize() {
    const ta = this.textarea;
    const w = ta.clientWidth;
    if (!w) { ta.style.height = "auto"; ta.style.height = `${ta.scrollHeight}px`; return; }
    const m = Card.mirror ??= (() => {
      const d = document.createElement("div");
      d.setAttribute("aria-hidden", "true");
      d.style.cssText = "position:absolute;visibility:hidden;pointer-events:none;left:-9999px;top:0;white-space:pre-wrap;box-sizing:content-box;";
      document.body.append(d);
      return d;
    })();
    const cs = getComputedStyle(ta);
    Object.assign(m.style, { width: `${w}px`, font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, wordBreak: cs.wordBreak, overflowWrap: cs.overflowWrap || "break-word", padding: "0" });
    // 끝 줄 바꿈도 한 줄로 세게 보이지 않는 글자를 붙인다
    m.textContent = `${ta.value}\u200b`;
    const h = `${Math.max(20, Math.ceil(m.getBoundingClientRect().height))}px`;
    if (ta.style.height !== h) ta.style.height = h;
    if (ta.scrollTop) ta.scrollTop = 0;
  }

  update(m) {
    const reader = this.reader;
    const color = css(strongColor(m));
    this.strip.style.background = color;
    this.headIcon.innerHTML = reader.icon(reader.kindIcon(m.kind));
    this.headIcon.style.color = color;
    this.quote.textContent = m.text ? `“${m.text}”` : reader.kindLabel(m.kind);
    const page = PAGED.has(m.kind) ? m.page : m.parts[0]?.page;
    this.page.textContent = `${(page ?? 0) + 1}쪽`;
    this.textarea.placeholder = m.kind === "note" ? "메모를 적어 보십시오" : "메모 남기기…";
    if (document.activeElement !== this.textarea && this.textarea.value !== m.memo) {
      this.textarea.value = m.memo;
    }
    this.autosize();
    this.refreshRich();
    this.refreshDiagram();
    this.drawVoice(m);
    this.node.classList.toggle("active", reader.activeId === m.id || reader.selectedId === m.id || document.activeElement === this.textarea);
    const state = reader.lookups.get(m.id);
    const key = state ? `loading:${state.term}` : JSON.stringify(m.lookup);
    if (key !== this.lookupKey) {
      this.lookupKey = key;
      this.lookupBox.replaceChildren(...(state ? [loading(state.term)] : m.lookup ? [this.lookupView(m.lookup)] : []));
    }
    this.drawAI(m);
    this.setFolded(reader.rail.foldedCards.has(m.id), m);
  }

  /** AI 대화: 저장된 대화 + 지금 오는 답 + 이어 묻기 칸 */
  drawAI(m, streaming = false) {
    const reader = this.reader;
    const job = reader.aiJobs.get(m.id);
    const key = JSON.stringify([m.ai?.messages?.length ?? 0, m.ai?.at, job?.text?.length ?? -1, job?.error ?? null, !!job]);
    if (key === this.aiKey) return;
    this.aiKey = key;
    if (!m.ai && !job) { this.aiBox.replaceChildren(); return; }
    // 답이 오는 중에는 마지막 답 칸만 바꿔 입력 중인 글이 사라지지 않게 한다
    if (streaming && this.streamNode && job && !job.error) {
      this.streamNode.replaceChildren(...streamParts(job));
      return;
    }
    const box = el("div.ai-box");
    const label = providerLabel(m.ai ?? null) === "AI" ? "AI" : providerLabel(m.ai);
    const answeredBy = m.ai?.provider ?? job?.provider ?? null;
    const srcRow = el("div.src", {}, answeredBy ? brandIcon(answeredBy) : iconEl("sparkle"), el("span", { text: (m.ai?.kind === "translate" ? "번역 · " : m.ai?.kind === "voice-summary" ? "녹음 요약 · " : "") + label }));
    // 고른 글 번역(1.16): 어느 말로 옮길지 카드에서 바로 바꾸고, 바꾼 말은 다음 번역에도 쓴다
    if ((m.ai?.kind ?? job?.kind) === "translate" && reader.langs) {
      const pick = el("select.tr-to", { "aria-label": "번역할 말", title: "번역할 말 · 바꾸면 다시 번역하고 다음 번역에도 씁니다" },
        reader.langs.map((l) => el("option", { value: l.code, text: `→ ${l.name}`, selected: l.code === reader.selTarget })));
      pick.addEventListener("change", () => reader.setSelTarget(pick.value, m.id));
      srcRow.append(pick);
    }
    box.append(srcRow);
    if (m.ai?.reference) box.append(el("div.ref", { text: "뜻은 위키백과를 근거로 했습니다" }));
    for (const msg of m.ai?.messages ?? []) {
      box.append(msg.role === "user" ? richText("div.q", msg.text) : el("div.a", {}, renderAnswer(msg.text)));
    }
    // AI 답 신고(1.29, 스토어 정책 11.16)
    if (m.ai?.messages?.some((x) => x.role === "assistant")) box.append(el("button.link-btn.a-report", { type: "button", text: "AI 답 신고", title: "부적절하거나 틀린 AI 답을 알리십시오", onclick: (e) => { e.stopPropagation(); reportAI({ provider: m.ai.provider, model: m.ai.model, version: reader.info?.version }); } }));
    this.streamNode = null;
    if (job) {
      if (job.question) box.append(richText("div.q", job.question));
      if (job.error) {
        box.append(el("div.err", { text: job.error }),
          el("div.ai-actions", {},
            el("button.btn.small", { type: "button", text: "다시 해 보기", onclick: () => reader.aiRetry(m.id) }),
            ["setup", "key", "model"].includes(job.code) ? el("button.btn.small", { type: "button", text: "AI 설정 열기", onclick: () => window.yeobaek.ai.openSettings() }) : null,
            el("button.link-btn", { type: "button", text: "닫기", onclick: () => reader.aiStop(m.id) })));
      } else {
        this.streamNode = el("div.a.streaming", {}, ...streamParts(job));
        box.append(this.streamNode);
      }
    }
    // AI에게 보내는 물음이라 해요체 그대로 둔다(1.36.5, AI 답 말투는 해요체 유지). 1.16: 도식은 달라고 할 때만 그리므로, 한 번 눌러 바로 청하는 단추를 둔다. 비유·예·한 줄 요약도 같은 자리에서
    if (m.ai && !job && m.ai.kind !== "translate") {
      const ASKS = [
        ["도식으로 보기", "방금 설명을 도식으로 그려 주세요. 상자는 7개 이하로, 관계 말은 짧게요."],
        ["예시 보기", "일상에서 볼 수 있는 구체적인 예 하나로 다시 설명해 주세요."],
        ["쉽게 풀기", "중학생도 알아듣게 더 쉬운 말로, 비유를 써서 다시 설명해 주세요."],
        ["한 줄 요약", "핵심만 한 문장으로 말해 주세요."],
      ];
      box.append(el("div.ai-chips", {}, ASKS.map(([label, q]) => el("button.ai-chip", { type: "button", text: label, onclick: () => reader.aiFollowUp(m.id, q) }))));
    }
    // 답을 메모로 옮긴다(1.17). 녹음 요약은 메모 맨 위에 들어간다
    if (m.ai && !job) {
      box.append(el("div.ai-actions.ai-to-memo", {},
        el("button.btn.small", { type: "button", text: m.ai.kind === "voice-summary" ? "요약을 메모에 넣기" : "메모에 넣기", onclick: () => reader.answerToMemo(m.id) }),
        // AI 창에서 이어 하기(1.21.26): 대화를 넓은 AI 창으로 옮기고 이 메모는 접는다. 이어 물은 답은 이 메모에도 남는다
        el("button.btn.small", { type: "button", text: "AI 창에서 이어 하기", title: "넓은 AI 창에서 이어 묻고, 이 메모는 접어 둡니다", onclick: () => reader.aiToPanel(m.id) })));
    }
    if (m.ai || (job && !job.error)) {
      // ‘인공지능에 물어보기’ 칸과 같은 입력 칸: 둥근 칸 · 보내기(↑) · 답하는 중에는 멈추기(■).
      // 비어 있으면 AI가 권한 다음 질문을 회색으로 보여 주고, Tab으로 받는다. 보내면 칸을 비운다.
      const busy = !!job && !job.error;
      const hint = busy ? null : m.ai?.suggestion;
      const input = el("input.ask", { type: "text", placeholder: busy ? "답하는 중… (Esc로 멈추기)" : hint ? `${hint}   ⇥ Tab` : "이어서 묻기… (Enter)", "aria-label": "인공지능에 이어서 묻기" });
      const send = () => { const q = input.value.trim(); if (q && !busy) { input.value = ""; reader.aiFollowUp(m.id, q); } };
      const sendBtn = el("button.ai-send", { type: "button", title: "보내기 (Enter)", "aria-label": "보내기", disabled: true, onclick: send }, iconEl("arrowUpBold"));
      const stopBtn = el("button.ai-stop", { type: "button", title: "멈추기 (Esc)", "aria-label": "멈추기", onclick: () => reader.aiStop(m.id) }, iconEl("stop"));
      input.addEventListener("input", () => { sendBtn.disabled = !input.value.trim(); });
      input.addEventListener("keydown", (e) => {
        if (styleShortcut(e, input)) return;
        if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); send(); }
        if (e.key === "Escape" && busy) { e.preventDefault(); reader.aiStop(m.id); }
        if (e.key === "Tab" && !e.shiftKey && !input.value && hint) { e.preventDefault(); input.value = hint; sendBtn.disabled = false; }
      });
      box.append(el("div.ai-compose.card-compose", {}, input, busy ? stopBtn : sendBtn));
    }
    this.aiBox.replaceChildren(box);
  }

  lookupView(r) {
    const reader = this.reader;
    const box = el("div.lookup");
    box.append(el("div.src", {}, iconEl("book"), el("span", { text: r.summary?.lang === "en" ? "영어 위키백과" : "위키백과" }),
      r.approximate ? el("span.approx", { text: "· 가장 가까운 문서" }) : null));
    if (r.summary) {
      const s = r.summary;
      box.append(el("div.top", {},
        el("div.text", {}, el("div.title", { text: s.title }), s.description ? el("div.desc", { text: s.description }) : null),
        s.thumbnail ? el("img", { src: s.thumbnail, alt: "" }) : null));
      const extract = el("div.extract", { text: s.extract, title: "누르면 끝까지 보입니다" });
      extract.addEventListener("click", () => { extract.classList.toggle("open"); reader.rail.layout(reader.railMarks()); });
      box.append(extract);
      // 출처·라이선스(1.29): 위키백과 글은 CC BY-SA 4.0. 문서 이름과 라이선스를 밝히고 원문으로 잇는다
      box.append(el("div.attr", {}, "출처: ",
        el("a", { href: "#", text: `${r.summary?.lang === "en" ? "영어 " : ""}위키백과 ‘${s.title}’`, onclick: (e) => { e.preventDefault(); e.stopPropagation(); reader.openLink(s.url ?? links(r).wikipedia); } }),
        " · ",
        el("a", { href: "#", text: "CC BY-SA 4.0", onclick: (e) => { e.preventDefault(); e.stopPropagation(); reader.openLink("https://creativecommons.org/licenses/by-sa/4.0/deed.ko"); } })));
      if (r.via) box.append(el("div.via", { text: `‘${r.via}’ 영어 문서를 거쳐 찾았습니다` }));
    } else {
      box.append(el("div.desc", { style: { marginTop: "6px" }, text: r.failed ? `위키백과에 연결하지 못했거나 ‘${r.term}’ 문서가 없습니다.` : `‘${r.term}’ 문서를 찾지 못했습니다.` }));
    }
    if (r.candidates?.length) {
      const more = el("button.link-btn", { type: "button", text: `다른 문서 ${r.candidates.length}개`, style: { marginTop: "6px" } });
      more.addEventListener("click", (e) => popMenu(e, r.candidates.map((title) => ({ label: title, run: () => reader.chooseCandidate(this.id, title, r.term) }))));
      box.append(el("div", {}, more));
    }
    const l = links(r);
    box.append(el("div.chips", {},
      chip("book", "위키백과", () => reader.openLink(l.wikipedia)),
      chip("leaf", "나무위키", () => reader.openLink(l.namu)),
      chip("search", "구글", () => reader.openLink(l.google))));
    return box;
  }

  openMenu(event) {
    const reader = this.reader;
    const m = reader.mark(this.id);
    if (!m) return;
    const items = [
      ...COLORS.map((c) => ({ label: `${c.name}`, swatch: css(c.base), run: () => reader.setColor(this.id, c.key) })),
      { label: "내 색 고르기…", run: () => pickCustomColor((key) => reader.setColor(this.id, key)) },
      { sep: true },
      m.text ? { label: "위키백과에서 다시 찾기", run: () => reader.lookup(this.id) } : null,
      m.lookup ? { label: "찾아본 내용 접기", run: () => reader.removeLookup(this.id) } : null,
      m.text ? { label: m.ai ? "인공지능에 처음부터 다시 물어보기" : "인공지능에 물어보기", run: () => reader.aiExplain(this.id) } : null,
      m.ai ? { label: "AI 창에서 이어 하기", run: () => reader.aiToPanel(this.id) } : null,
      m.ai ? { label: "AI 대화 지우기", run: () => reader.aiRemove(this.id) } : null,
      { label: this.folded ? "이 메모 펴기" : "이 메모 접기", run: () => reader.rail.toggleCard(this.id) },
      { sep: true },
      // 음성(1.14)
      { label: m.voice ? "다시 녹음" : "음성 녹음", run: () => reader.startRecording(this.id, false) },
      { label: "말로 메모 쓰기 (녹음해서 받아쓰기)", run: () => reader.startRecording(this.id, true) },
      m.voice ? { label: "녹음을 글로 받아쓰기", run: () => reader.transcribe(this.id) } : null,
      m.voice ? { label: "녹음 지우기", run: () => reader.removeVoice(this.id) } : null,
      { label: "소리로 읽기", run: () => reader.speakMark(this.id) },
      { label: "읽은 소리를 파일로 저장…", run: () => reader.saveSpeech(reader.speakableText(this.id), `${reader.doc.name.replace(/\.pdf$/i, "")} 메모`) },
      { sep: true },
      { label: "지우기", run: () => reader.remove(this.id) },
    ].filter(Boolean);
    popMenu(event, items);
  }
}

function pageOf(m) {
  return PAGED.has(m.kind) ? m.page : m.parts[0]?.page ?? m.page ?? 0;
}

function loading(term) {
  return el("div.lookup", {}, el("div.loading", {}, el("span.spinner"), el("span", { text: `‘${term}’ 찾는 중…` })));
}

function chip(name, label, run) {
  return el("button.chip", { type: "button", title: `${label}에서 열기`, onclick: run }, iconEl(name), label);
}

/** 작은 떠 있는 메뉴 */
/** at: 메뉴를 붙일 단추(없으면 이벤트를 받은 요소). 줄 전체가 오른쪽 클릭을 받을 때 누른 단추 밑에 뜨게 한다 */
export function popMenu(event, items, at = null) {
  event.stopPropagation();
  document.querySelectorAll(".menu-pop").forEach((n) => n.remove());
  const menu = el("div.menu-pop.flyout");
  for (const item of items) {
    if (item.sep) { menu.append(el("hr")); continue; }
    // 누를 수 없는 머리말·안내 줄
    if (item.disabled) { menu.append(el("div.menu-head", { text: item.label })); continue; }
    menu.append(el("button", { type: "button", ...("checked" in item ? { role: "menuitemradio", "aria-checked": String(!!item.checked) } : {}), onclick: () => { menu.remove(); item.run(); } },
      // 고른 것 표시(있는 메뉴만, 1.38.3)
      "checked" in item ? el("span.menu-check", { text: item.checked ? "✓" : "", "aria-hidden": "true" }) : null,
      item.swatch ? el("span.swatch", { style: { background: item.swatch, width: "12px", height: "12px" } }) : null,
      // 짧은 설명 한 줄(1.38.8 인용 스타일·자료 종류)
      item.hint ? el("span.menu-lab", {}, el("span", { text: item.label }), el("small.menu-hint", { text: item.hint })) : item.label));
  }
  document.body.append(menu);
  const r = (at ?? event.currentTarget)?.getBoundingClientRect?.() ?? { left: event.clientX, bottom: event.clientY };
  const left = Math.min(r.left, window.innerWidth - menu.offsetWidth - 8);
  const top = Math.min(r.bottom + 4, window.innerHeight - menu.offsetHeight - 8);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  setTimeout(() => document.addEventListener("mousedown", (e) => { if (!menu.contains(e.target)) menu.remove(); }, { once: true }), 0);
}

/** 카드의 답 칸(2026-11-03 “AI 대화도 인터랙티브하게”): 기다리는 동안 움직이는 점, 쓰는 동안 끝에 깜빡이는 글자 자리 */
function streamParts(job) {
  if (!job.text) return [el("span.ai-wait", {}, el("span.ai-dots", { "aria-hidden": "true" }, el("i"), el("i"), el("i")), el("span", { text: job.status ?? "생각하는 중…" }))];
  const md = renderAnswer(job.text);
  const last = md.lastElementChild ?? md;
  (last.matches("ul, ol") ? last.lastElementChild ?? last : last).append(el("span.ai-caret", { "aria-hidden": "true" }));
  return [md];
}
