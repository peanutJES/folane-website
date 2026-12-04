// 고른 부분 묻기 창(1.24, 2026-11-14 사용자 요청 “AI 답에서 ‘이 부분 묻기’는 채팅 창으로 넘어가지 말고 새 팝업으로.
// 옮기고 크기를 바꿀 수 있게, 메모로 남기기도, 그 안에서 더 묻기도”).
// AI 창·메모 카드의 대화(thread)를 바탕으로 새 대화를 열어, 고른 글과 질문을 보내고 답을 이 창에 그린다. 원래 대화는 건드리지 않는다.
import { el, iconEl, iconButton, uuid } from "./lib/util.js";
import { colorByKey } from "./lib/colors.js";
import { startAI, providerLabel, renderAnswer, styleShortcut } from "./lib/ai.js";

let opened = 0;

export class AskPopup {
  /**
   * reader: 문서 화면, base: 바탕 대화(문서·고른 글 문맥이 든 thread), quote: 고른 글, question: 정한 질문(없으면 직접 묻기)
   */
  constructor(reader, base, quote, question) {
    this.reader = reader;
    this.quote = quote;
    this.thread = { ...base, markId: undefined, messages: [...(base.messages || [])] };
    this.from = this.thread.messages.length;
    this.job = null;
    this.list = el("div.ap-list");
    this.input = el("textarea.ap-input", { rows: "2", placeholder: "더 묻고 싶은 것을 적습니다 (Enter로 보내기, Shift+Enter 줄바꿈)", "aria-label": "이어 묻기" });
    this.input.addEventListener("keydown", (e) => {
      if (styleShortcut(e, this.input)) return;
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); this.send(this.input.value); }
    });
    this.sendBtn = el("button.btn.primary.small", { type: "button", text: "묻기", onclick: () => this.send(this.input.value) });
    this.memoBtn = el("button.btn.small", { type: "button", disabled: true, onclick: () => this.toMemo() }, iconEl("memo"), "메모로 남기기");
    this.head = el("div.ap-head", { title: "끌어서 옮기기" },
      iconEl("chatSparkle"), el("strong", { text: "고른 부분 묻기" }), el("span.ap-who"),
      iconButton("close", "닫기 (Esc)", () => this.close()));
    this.node = el("div.ask-pop.flyout", { role: "dialog", "aria-label": "고른 부분 묻기", tabindex: "-1" },
      this.head,
      el("blockquote.ap-quote", { text: quote }),
      this.list,
      el("div.ap-foot", {}, this.input, el("div.ap-row", {}, this.memoBtn, el("span.grow"), this.sendBtn)));
    document.body.append(this.node);
    this.place();
    this.drag();
    this.node.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); this.close(); } });
    if (question) this.send(`“${quote}”\n${question}`, question);
    else { this.input.value = ""; this.input.placeholder = "고른 부분에 대해 무엇이 궁금한지 적습니다"; this.input.focus(); }
  }

  place() {
    const w = Math.min(420, window.innerWidth - 24), h = Math.min(480, window.innerHeight - 40);
    const n = opened++ % 5;
    this.node.style.width = `${w}px`;
    this.node.style.height = `${h}px`;
    this.node.style.left = `${Math.max(12, window.innerWidth - w - 380 - n * 24)}px`;
    this.node.style.top = `${Math.max(12, 90 + n * 24)}px`;
  }

  /** 머리를 끌어 옮긴다(크기는 오른쪽 아래 모서리로) */
  drag() {
    this.head.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      e.preventDefault();
      const sx = e.clientX - this.node.offsetLeft, sy = e.clientY - this.node.offsetTop;
      this.head.setPointerCapture(e.pointerId);
      const move = (ev) => {
        this.node.style.left = `${Math.min(Math.max(4 - this.node.offsetWidth + 80, ev.clientX - sx), window.innerWidth - 80)}px`;
        this.node.style.top = `${Math.min(Math.max(4, ev.clientY - sy), window.innerHeight - 40)}px`;
      };
      const up = () => { this.head.removeEventListener("pointermove", move); this.head.removeEventListener("pointerup", up); this.head.removeEventListener("pointercancel", up); };
      this.head.addEventListener("pointermove", move);
      this.head.addEventListener("pointerup", up);
      this.head.addEventListener("pointercancel", up);
    });
    this.node.addEventListener("pointerdown", () => { this.node.style.zIndex = String(90 + (opened++ % 50)); });
  }

  /** shown: 화면에 보일 질문(정한 질문이면 그 말만, 고른 글은 위 인용에 이미 있다) */
  async send(raw, shown = null) {
    const text = String(raw || "").trim();
    if (!text || this.job) return;
    const first = this.thread.messages.length === this.from;
    // 직접 물을 때 첫 질문에는 고른 글을 붙여 보낸다
    const q = first && !text.includes(this.quote) ? `“${this.quote}”\n${text}` : text;
    const thread = { ...this.thread, messages: [...this.thread.messages, { role: "user", text: q, shown: shown ?? text }] };
    this.input.value = "";
    const job = { text: "", startedAt: Date.now() };
    this.job = job;
    this.render(thread);
    job.handle = startAI(thread, (piece) => { job.text += piece; this.paint(job); });
    const r = await job.handle.done;
    this.job = null;
    if (!this.node.isConnected) return;
    if (!r.ok) {
      this.thread = thread;
      this.thread.messages.push({ role: "assistant", text: r.code === "cancelled" ? `${job.text}\n\n(멈춤)` : `답을 받지 못했습니다 · ${r.error}`, failed: true });
    } else {
      this.thread = { ...thread, messages: [...thread.messages, { role: "assistant", text: r.value.text }], provider: r.value.provider, model: r.value.model };
    }
    this.render(this.thread);
  }

  render(thread) {
    this.list.replaceChildren();
    for (const m of thread.messages.slice(this.from)) {
      if (m.role === "user") this.list.append(el("div.ap-q", { text: m.shown ?? m.text }));
      else this.list.append(el("div.ap-a", {}, renderAnswer(m.text, { width: this.node.offsetWidth - 40 })));
    }
    if (this.job) { this.live = el("div.ap-a.live", {}, el("span.ap-wait", { text: "답을 쓰는 중…" })); this.list.append(this.live); }
    this.node.querySelector(".ap-who").textContent = providerLabel(this.thread);
    this.memoBtn.disabled = !thread.messages.slice(this.from).some((m) => m.role === "assistant" && !m.failed);
    this.sendBtn.disabled = !!this.job;
    this.list.scrollTop = this.list.scrollHeight;
  }

  paint(job) {
    if (!this.live) return;
    this.live.replaceChildren(renderAnswer(job.text, { width: this.node.offsetWidth - 40 }));
    this.list.scrollTop = this.list.scrollHeight;
  }

  /** 이 창의 대화를 지금 쪽 메모로 남긴다(고른 글, 질문과 답) */
  toMemo() {
    const reader = this.reader;
    const index = (reader.viewer.currentPageNumber ?? 1) - 1;
    const vp = reader.baseViewport(index);
    if (!vp) return;
    const [x, y] = vp.convertToPdfPoint(vp.width - 28, 36);
    const talk = this.thread.messages.slice(this.from).filter((m) => !m.failed)
      .map((m) => (m.role === "user" ? `질문: ${m.shown ?? m.text}` : `${providerLabel(this.thread)}: ${m.text}`)).join("\n\n");
    reader.addMark({
      id: uuid(), kind: "note", color: colorByKey(reader.colorKey).base, text: null, memo: `“${this.quote}”\n\n${talk}`, lookup: null, ai: null,
      parts: [], paths: [], width: 2, page: index, point: [x, y],
    });
    reader.rail.render();
    reader.toast("묻고 답한 것을 이 쪽 메모로 남겼습니다");
  }

  close() {
    this.job?.handle?.cancel();
    this.node.remove();
  }
}
