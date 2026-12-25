// 칠하기 범위 검사(시험 전용, 1.38.17). 웹판 검사(Playwright)와 같은 코드를 앱 안에서 돌려 윈도우 PC·안드로이드에서도 같은 수치를 얻는다.
// 쪽마다 같은 쪽 드래그·두 단 드래그·쪽 넘김 드래그를 코드로 만들고, selectionInfo()의 칠할 사각형이
// 드래그 범위 밖(다른 단·표·머리말)으로 나간 것(spill)·머리말·꼬리말에 걸린 것(margin)·사이에 있는데 빠진 줄(miss)을 센다.
export function checkReadOrder({ maxPages, mark = false }) {
  return (async () => {
    const R = window.reader;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const n = Math.min(R.pdf.numPages, maxPages);
    // 쪽마다 줄(같은 높이 조각 묶음, 큰 틈에서 나눔)
    const pageLines = async (p) => {
      const pv = R.pageView(p);
      pv.div.scrollIntoView({ block: "center" });
      for (let t = 0; t < 60; t++) { if (pv.canvas?.width && pv.div.querySelector(".textLayer span")) break; await sleep(120); }
      await sleep(400);
      const spans = [...pv.div.querySelectorAll(".textLayer span")].filter((s) => s.textContent.trim() && !s.querySelector("span") && s.firstChild?.nodeType === 3);
      // 글자 층 span은 섞인 글(한글·영문)에서 실제 글자보다 넓게 잡혀 다음 단까지 뻗는다. 검사도 PDF에 적힌 글자 너비로 줄을 만든다
      // (그러지 않으면 두 단을 한 줄로 보고, 바르게 읽는 순서로 칠한 것을 넘침으로 셌다)
      const geo = R.loadTextGeo ? await R.loadTextGeo(p) : null;
      const leafAll = [...pv.div.querySelectorAll(".textLayer span")].filter((s) => !s.classList.contains("markedContent"));
      const gOf = new Map();
      if (geo && geo.length === leafAll.length) leafAll.forEach((s, k) => { if (geo[k] && geo[k].str === s.textContent) gOf.set(s, geo[k].box); });
      const measure = (s) => {
        const b = s.getBoundingClientRect(), g = gOf.get(s);
        if (!g || !(b.width > 0)) return b;
        const dom = R.clientRectToPdf(p, b), c = R.pdfRectToClient(p, [g[0], dom[1], g[2], dom[3]]);
        if (!c) return b;
        return { left: c.left, right: c.right, top: b.top, bottom: b.bottom, width: c.right - c.left, height: b.height };
      };
      const items = spans.map((s, i) => ({ s, i, b: measure(s) })).filter((o) => o.b.width > 1 && o.b.height > 3);
      const rows = [];
      for (const o of [...items].sort((a, b) => (a.b.top + a.b.bottom) / 2 - (b.b.top + b.b.bottom) / 2)) {
        const mid = (o.b.top + o.b.bottom) / 2;
        const L = rows.find((l) => Math.abs(l.mid - mid) < 0.35 * Math.min(l.h, o.b.height));
        if (L) L.items.push(o); else rows.push({ mid, h: o.b.height, items: [o] });
      }
      const lines = [];
      for (const r of rows) {
        r.items.sort((a, b) => a.b.left - b.b.left);
        let cur = null;
        for (const o of r.items) {
          if (cur && o.b.left - cur.right > 1.0 * r.h) { lines.push(cur); cur = null; }
          if (!cur) cur = { items: [], left: o.b.left, right: o.b.right, top: o.b.top, bottom: o.b.bottom };
          cur.items.push(o); cur.right = Math.max(cur.right, o.b.right); cur.top = Math.min(cur.top, o.b.top); cur.bottom = Math.max(cur.bottom, o.b.bottom);
        }
        if (cur) lines.push(cur);
      }
      const pb0 = pv.div.getBoundingClientRect();
      for (const l of lines) { l.left -= pb0.left; l.right -= pb0.left; l.top -= pb0.top; l.bottom -= pb0.top; l.h = l.bottom - l.top; l.text = l.items.map((o) => o.s.textContent).join(""); l.page = p; }
      lines.sort((a, b) => a.top - b.top || a.left - b.left);
      // DOM 순서 뒤집힘 점수: 같은 단(가로로 겹침)인데 다음 조각이 세 줄 넘게 위로 돌아가는 횟수
      let inv = 0;
      for (let i = 1; i < items.length; i++) {
        const a = items[i - 1].b, b = items[i].b;
        const ov = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        if (ov > 0 && a.top - b.bottom > 3 * a.height) inv++;
      }
      return { lines, inv, pageBox: { left: 0, top: 0, width: pb0.width, height: pb0.height } };
    };
    const body = (L, pb) => L.filter((l) => l.text.replace(/\s/g, "").length >= 12 && l.h < 40 && (l.right - l.left) > 0.25 * pb.width);
    const charPos = (line, last) => {
      const o = last ? line.items[line.items.length - 1] : line.items[0];
      const t = o.s.firstChild; const d = t.data;
      let k = last ? d.length - 1 : 0;
      while (k >= 0 && k < d.length && /\s/.test(d[k])) k += last ? -1 : 1;
      return [t, last ? k + 1 : k];
    };
    const sel = (a, b) => { const s = getSelection(); s.removeAllRanges(); s.setBaseAndExtent(a[0], a[1], b[0], b[1]); };
    const toClient = (page, q) => { const r = R.pdfRectToClient(page, q); if (!r) return null; const d = R.pageView(page).div.getBoundingClientRect(); return { left: r.left - d.left, right: r.right - d.left, top: r.top - d.top, bottom: r.bottom - d.top }; };
    const out = [];
    const cache = new Map();
    const get = async (p) => { if (!cache.has(p)) cache.set(p, await pageLines(p)); return cache.get(p); };
    const judge = (kind, page0, A, page1, B, info, between, margins = null) => {
      // A, B: 줄(화면 좌표). 허용 구역 밖 사각형 = 넘침. between: 사이에 있어 칠해져야 할 줄들
      const tol = 0.6 * Math.min(A.h, B.h);
      let spill = 0, spillText = [], margin = 0, marginText = [], marginContent = 0, contentText = [];
      const rects = [];
      for (const part of info?.parts || []) for (const q of part.rects) { const r = toClient(part.page, q); if (r) rects.push({ page: part.page, r }); }
      for (const { page, r } of rects) {
        const cy = (r.top + r.bottom) / 2;
        let ok = true;
        if (page < page0 || page > page1) ok = false;
        if (kind === "col") {
          // 두 단: 왼쪽 단의 A 아래 또는 오른쪽 단의 B 위
          const inA = r.left > (A.colLeftA ?? A.left) - tol && r.right < A.colRight + tol && cy > A.top - tol;
          const inB = r.left > B.colLeft - tol && r.right < B.right + 3 * tol + (B.colRight - B.right) && cy < B.bottom + tol;
          ok = inA || inB;
        } else {
          if (page === page0 && cy < A.top - tol) ok = false;
          if (page === page1 && cy > B.bottom + tol) ok = false;
          if (A.colLeft != null) { if (r.left < A.colLeft - 2 * tol || r.right > A.colRight + 2 * tol) ok = false; }
        }
        if (ok && margins) {
          const lineAt = (L) => (L || []).find((x) => cy > x.top - 1 && cy < x.bottom + 1 && r.right > x.left && r.left < x.right); // 가로로도 겹쳐야(옆 여백 세로 글을 집지 않게)
          const near = (l) => (l ? `${l.text.slice(0, 40)}|w${Math.round(l.right - l.left)}` : "?");
          // 그 자리 줄이 이웃 쪽에 되풀이되거나 쪽 번호뿐이면 진짜 머리말·꼬리말(margin), 아니면 그 자리에 있는 본문(제목·표·그림 설명)
          const isFurniture = (l, peers, L) => !!l && ((/^[\s\d\-–—.·|]*$/.test(l.text) && !(L || []).some((o) => o !== l && Math.abs((o.top + o.bottom) / 2 - (l.top + l.bottom) / 2) < 0.5 * (l.bottom - l.top))) || (margins.repeated ? margins.repeated(l, peers || []) : true)); // 숫자만 있는 줄은 그 높이에 다른 글이 없을 때만 쪽 번호(표 칸 숫자 제외)
          const hit = (pg, L, peers) => { const l = lineAt(L); if (isFurniture(l, peers, L)) { margin++; if (marginText.length < 3) marginText.push(`${pg}:${Math.round(r.top)}:${near(l)}`); } else { marginContent++; if (contentText.length < 3) contentText.push(`${pg}:${Math.round(r.top)}:${near(l)}`); } };
          if (page === page0 && r.top > margins.bottom0 + 1.2 * A.h) hit(page, margins.lines0, margins.peer0);
          if (page === page1 && r.bottom < margins.top1 - 1.2 * B.h) hit(page, margins.lines1, margins.peer1);
        }
        if (!ok) { spill++; if (spillText.length < 3) spillText.push(`${page}:${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`); }
      }
      let miss = 0, outFlow = 0, outLeft = 0; // outLeft: 적힌 차례 범위 밖이라 안 칠한 줄(단이 거꾸로 적힌 쪽이면 0이어야 한다)
      const missText = [];
      // PDF에 적힌 순서상 고른 범위 밖에 있는 줄(끝 글자보다 뒤에 적힌 표·그림 설명)은 일부러 넣지 않는다 → 빠진 줄로 세지 않고 따로 센다
      const rg = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
      for (const l of between) {
        const away = rg && l.items && !l.items.some((o) => rg.intersectsNode(o.s));
        const cov = rects.some(({ page, r }) => page === l.page && Math.min(r.bottom, l.bottom) - Math.max(r.top, l.top) > 0.5 * l.h && Math.min(r.right, l.right) - Math.max(r.left, l.left) > 0.5 * (l.right - l.left));
        if (away) { outFlow++; if (!cov) outLeft++; continue; }
        if (!cov) { miss++; if (missText.length < 3) missText.push(`${l.page}:${Math.round(l.left)},${Math.round(l.top)}-${Math.round(l.right)}:${(l.text || "").slice(0, 30)}`); }
      }
      return { kind, page0, page1, spill, margin, marginText, marginContent, contentText, miss, missText, outFlow, outLeft, flow: !!R.flowNow, between: between.length, rects: rects.length, spillText, text: (info?.text || "").slice(0, 60), dbg: (spill || miss) ? JSON.stringify(R.readOrderLast ?? null).slice(0, 300) : undefined };
    };
    for (let p = 0; p < n; p++) {
      const P = await get(p);
      const pb = P.pageBox;
      const B0 = body(P.lines, pb);
      // 1) 같은 쪽 한 단: 위쪽 1/3 줄에서 아래로 다섯 줄
      const single = B0.filter((l) => l.right - l.left > 0.55 * pb.width);
      const twoL = B0.filter((l) => l.right < pb.left + 0.55 * pb.width && l.right - l.left < 0.5 * pb.width && l.right - l.left > 0.3 * pb.width);
      const twoR = B0.filter((l) => l.left > pb.left + 0.45 * pb.width && l.right - l.left < 0.5 * pb.width && l.right - l.left > 0.3 * pb.width);
      const isTwo = twoL.length >= 8 && twoR.length >= 8 && single.length < Math.min(twoL.length, twoR.length);
      const col = isTwo ? twoL : single;
      if (col.length >= 8) {
        for (const start of [Math.floor(col.length * 0.2), Math.floor(col.length * 0.55)]) {
          const A = col[start], B = col[Math.min(col.length - 1, start + 4)];
          const colLeft = Math.min(...col.map((l) => l.left)), colRight = Math.max(...col.map((l) => l.right));
          sel(charPos(A, false), charPos(B, true));
          await sleep(30);
          const info = R.selectionInfo();
          const between = col.filter((l) => l.top > A.bottom && l.bottom < B.top);
          out.push({ ...judge("same", p, { ...A, colLeft, colRight }, p, B, info, between), inv: P.inv });
        }
      }
      // 2) 두 단: 왼쪽 단 아래쪽에서 오른쪽 단 위쪽으로
      if (isTwo) {
        const A = twoL[Math.floor(twoL.length * 0.7)], B = twoR[Math.floor(twoR.length * 0.3)];
        const colRight = Math.max(...twoL.map((l) => l.right)), colLeft = Math.min(...twoR.map((l) => l.left));
        sel(charPos(A, false), charPos(B, true));
        await sleep(30);
        const info = R.selectionInfo();
        // 쪽마다 같은 자리에 되풀이되는 머리말·꼬리말은 칠하지 않는 것이 맞으므로 ‘빠진 줄’로 세지 않는다
        const norm = (t) => t.replace(/[\s\d]/g, "");
        const peers = [];
        for (const q of [p - 2, p + 2, p - 1, p + 1]) if (q >= 0 && q < n) peers.push(await get(q));
        R.pageView(p).div.scrollIntoView({ block: "center" }); await sleep(200);
        const furniture = (l) => peers.some((P2) => P2.lines.some((x) => Math.abs(x.top - l.top) < l.h && norm(x.text) === norm(l.text)));
        const between = [...twoL.filter((l) => l.top > A.bottom), ...twoR.filter((l) => l.bottom < B.top)].filter((l) => !furniture(l));
        out.push({ ...judge("col", p, { ...A, colRight, colLeftA: Math.min(...twoL.map((l) => l.left)) }, p, { ...B, colLeft, colRight: Math.max(...twoR.map((l) => l.right)) }, info, between), inv: P.inv });
      }
      // 3) 쪽 넘김: 이 쪽 마지막 본문 둘째 줄 위 → 다음 쪽 첫 본문 둘째 줄
      if (p + 1 < n) {
        const Q = await get(p + 1);
        const colP = isTwo ? twoR : single;
        const qb = Q.pageBox; const QB = body(Q.lines, qb);
        const qTwoL = QB.filter((l) => l.right < qb.left + 0.55 * qb.width && l.right - l.left < 0.5 * qb.width && l.right - l.left > 0.3 * qb.width);
        const qSingle = QB.filter((l) => l.right - l.left > 0.55 * qb.width);
        const colQ = isTwo ? qTwoL : qSingle;
        if (colP.length >= 4 && colQ.length >= 4) {
          const A = colP[colP.length - 3], B = colQ[1];
          sel(charPos(A, false), charPos(B, true));
          await sleep(30);
          const info = R.selectionInfo();
          if (mark && info && !R.__readOrderMarked) { R.applyMarkup("highlight", info); R.__readOrderMarked = { page: p }; }
          // 머리말·꼬리말(이웃 쪽에 같은 자리·같은 글)과 앞 쪽 아래 각주(본문보다 작은 글씨)는 칠하지 않는 것이 맞다
          const norm = (t) => t.replace(/[\s\d\u0000]/g, "");
          const peersOf = async (q0) => { const o = []; for (const q of [q0 - 2, q0 + 2, q0 - 1, q0 + 1]) if (q >= 0 && q < n) o.push(await get(q)); return o; };
          const peerP = await peersOf(p), peerQ = await peersOf(p + 1);
          const repeated = (l, peers) => peers.some((P2) => P2.lines.some((x) => Math.abs(x.top - l.top) < l.h && norm(x.text) && norm(x.text) === norm(l.text)));
          const hs = colP.map((l) => l.h).sort((a, b) => a - b), medH = hs[Math.floor(hs.length / 2)] || 0;
          const footnote = (l) => l.h < 0.9 * medH;
          const between = [...colP.filter((l) => l.top > A.bottom && !footnote(l) && !repeated(l, peerP)), ...colQ.filter((l) => l.bottom < B.top && !repeated(l, peerQ))];
          const furniture = { lines0: P.lines, lines1: Q.lines, peer0: peerP, peer1: peerQ, repeated, norm };
          const cl = isTwo ? { colLeft: Math.min(...colP.map((l) => l.left)), colRight: Math.max(...colP.map((l) => l.right)) } : {};
          const r = judge("page", p, A, p + 1, B, info, between, { bottom0: Math.max(...colP.map((l) => l.bottom)), top1: Math.min(...colQ.map((l) => l.top)), ...furniture });
          // 쪽 넘김은 단 검사를 쪽마다 따로: 넘침 판정을 위에서 한 단 조건 없이 했으니 그대로
          out.push({ ...r, inv: P.inv + Q.inv, two: isTwo, ...cl && {} });
        }
      }
      getSelection().removeAllRanges();
    }
    return out;
  })();
}
