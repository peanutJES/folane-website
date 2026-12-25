// 스캔 PDF 글자 인식: 쪽을 그림으로 그려 읽고, 낱말 위치를 PDF 좌표로 돌려준다.
// 윈도우 내장 인식기(한국어 언어 팩, 메인 winocr.js)를 먼저 쓰고, 없거나 실패한 쪽은 Tesseract(한국어·영어)로 한다.
// 내장 인식기는 한 줄을 통째로·고른 높이로 읽어, 한글 줄을 조각내는 Tesseract보다 찾기·고르기·번역이 깔끔하다.
// 보이지 않는 글자 층을 PDF에 까는 일은 메인 프로세스(pdf-lib)가 한다.
const TESS = {
  workerPath: new URL("../node_modules/tesseract.js/dist/worker.min.js", import.meta.url).href,
  corePath: new URL("../node_modules/tesseract.js-core/", import.meta.url).href,
  langPath: new URL("./tessdata/", import.meta.url).href,
};

/** 마지막 인식에 쓴 엔진(점검용): "windows" | "tesseract" | "windows+tesseract" */
export let lastEngine = null;
/** 윈도우 내장 인식기가 실제로 쓴 언어(ko·en-US …). 영어 문서인데 한국어 인식기뿐이면 안내한다 */
export let lastEngineLang = null;

/**
 * onProgress(done, total, info): 쪽을 읽기 전({ reading: 쪽 번호(0부터) })과 읽은 뒤({ reading: null }) 부른다.
 * info.lines는 지금까지 찾은 줄 수, info.engine은 쓰는 인식기 이름(2026-11-03 진행 창).
 * shouldStop(): true면 쪽 사이에서 멈춘다(code "cancelled"). 그때까지 읽은 쪽은 err.partial에 담는다.
 */
export async function runOCR(pdf, pages, onProgress, shouldStop = null, lang = "ko") {
  const out = [];
  let done = 0, lines = 0, engineName = "";
  const tell = (reading) => onProgress?.(done, pages.length, { reading, lines, engine: engineName });
  const check = () => {
    if (shouldStop?.()) throw Object.assign(new Error("멈췄습니다"), { code: "cancelled", partial: [...out].sort((a, b) => a.page - b.page) });
  };
  const step = (page) => {
    out.push(page);
    lines += page.lines.length;
    done++;
    tell(null);
    if (done < pages.length) check();
  };
  let rest = pages;
  let engine = await window.yeobaek.ocrEngine?.start(lang).catch(() => null);
  lastEngineLang = engine?.ok ? engine.lang ?? null : null;
  // 영어 쪽인데 이 PC에 영어 인식기가 없으면(한국어 인식기만) 윈도우 내장 대신 Tesseract 영어로 읽는다.
  // 한국어 인식기는 영어 이름을 통째로 놓치고 ‘Scannxng’처럼 읽었다(2026-11-04 스캔 논문, Tesseract 영어는 ‘Seizo Morita’까지 바로 읽음)
  if (engine?.ok && lang === "en" && /^ko/i.test(engine.lang || "")) {
    window.yeobaek.ocrEngine.end(engine.id);
    engine = null;
    lastEngineLang = "tesseract-eng";
  }
  if (engine?.ok) {
    engineName = engine.lang === "vision" ? "Apple 글자 인식" : "윈도우 내장 글자 인식";
    const failed = [];
    try {
      for (const index of pages) {
        check();
        tell(index);
        let page = null;
        try { page = await windowsPage(pdf, index, engine); } catch { failed.push(index); }
        if (page) step(page);
      }
    } finally {
      window.yeobaek.ocrEngine.end(engine.id);
    }
    rest = failed;
    lastEngine = failed.length ? "windows+tesseract" : "windows";
  } else {
    lastEngine = "tesseract";
  }
  if (rest.length) {
    engineName = "Tesseract(기기 안에서)";
    await tesseractPages(pdf, rest, step, (index) => { check(); tell(index); }, lang === "en" ? ["eng"] : ["kor", "eng"]);
  }
  return out.sort((a, b) => a.page - b.page);
}

async function renderPage(pdf, index, scale, maxSide = Infinity) {
  const page = await pdf.getPage(index + 1);
  let vp = page.getViewport({ scale });
  const side = Math.max(vp.width, vp.height);
  if (side > maxSide) vp = page.getViewport({ scale: (scale * maxSide) / side });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, viewport: vp }).promise;
  return { canvas, vp };
}

const toPdfBox = (vp, x0, y0, x1, y1) => {
  const [ax, ay] = vp.convertToPdfPoint(x0, y1);
  const [bx, by] = vp.convertToPdfPoint(x1, y0);
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)];
};

/** 윈도우 내장 인식기: 쪽 그림을 PNG로 넘기고 줄·낱말 상자(픽셀)를 PDF 좌표로 바꾼다 */
async function windowsPage(pdf, index, engine) {
  const { canvas, vp } = await renderPage(pdf, index, 2.5, (engine.max || 10000) - 16);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  const png = new Uint8Array(await blob.arrayBuffer());
  const r = await window.yeobaek.ocrEngine.page(engine.id, png);
  if (!r?.ok) throw new Error(r?.error || "인식 실패");
  const lines = [];
  for (const line of r.value?.lines ?? []) {
    const words = [];
    for (const w of line.words ?? []) {
      const text = String(w.t ?? "").trim();
      if (!text) continue;
      words.push({ text, box: toPdfBox(vp, w.x, w.y, w.x + w.w, w.y + w.h) });
    }
    if (words.length) lines.push(joinSyllables(words));
  }
  return { page: index, lines };
}

/**
 * 글자 인식기(Tesseract)를 준비한다. 언어 자료를 읽지 못하면 createWorker는 실패도 성공도 알리지 않고 끝없이 기다린다(tesseract.js 7).
 * 안드로이드에서 자료 이름이 달라 읽지 못했을 때 글자 인식과 문서 번역이 그 자리에 멈춰 있었다(1.35~1.39.0) → 오류를 받으면 바로 실패로 알린다
 */
async function tesseractWorker(langs) {
  // ESM 판은 기본 내보내기 하나에 모든 함수가 들어 있다
  const { createWorker } = (await import("../node_modules/tesseract.js/dist/tesseract.esm.min.js")).default;
  return new Promise((resolve, reject) => {
    const errorHandler = (e) => reject(new Error(`글자 인식 자료를 읽지 못했습니다(${String(e?.message ?? e).slice(0, 120)})`));
    createWorker(langs, 1, { ...TESS, gzip: true, cacheMethod: "none", errorHandler }).then(resolve, errorHandler);
  });
}

async function tesseractPages(pdf, pages, step, before = () => {}, langs = ["kor", "eng"]) {
  const worker = await tesseractWorker(langs);
  // tesseract.js는 쪽을 글 한 덩어리로 보고 읽어(6) 두 단 논문의 왼쪽·오른쪽 줄을 한 줄로 잇는다. 영어만 읽을 때는 단을 스스로 나누게 한다(3, 1.39.2).
  // 논문 9편 27쪽에서 읽는 차례가 78 → 94로 나아졌다. 한국어 자료를 함께 쓰면 거꾸로 글을 놓쳐(93% → 78%) 그대로 둔다
  const auto = langs.length === 1 && langs[0] === "eng";
  const letters = (d) => (String(d?.text ?? "").match(/\p{L}/gu) || []).length;
  try {
    for (const index of pages) {
      before(index);
      const { canvas, vp } = await renderPage(pdf, index, 2.5);
      if (auto) await worker.setParameters({ tessedit_pageseg_mode: "3" });
      let { data } = await worker.recognize(canvas, {}, { blocks: true });
      // 글이 거의 없다고 나온 쪽(그림이 많은 쪽·표지)은 한 덩어리로 다시 읽어 더 많이 읽은 쪽을 쓴다
      if (auto && letters(data) < 200) {
        await worker.setParameters({ tessedit_pageseg_mode: "6" });
        const again = (await worker.recognize(canvas, {}, { blocks: true })).data;
        if (letters(again) > 1.3 * letters(data)) data = again;
      }
      const lines = [];
      for (const block of data.blocks ?? []) {
        for (const para of block.paragraphs ?? []) {
          for (const line of para.lines ?? []) {
            const words = [];
            for (const w of line.words ?? []) {
              const text = (w.text ?? "").trim();
              if (!text) continue;
              // conf: 인식기가 매긴 확신(0~100). 그림·로고를 글자로 잘못 읽은 줄을 번역에서 빼는 데 쓴다(1.39.2)
              words.push({ text, box: toPdfBox(vp, w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1), conf: Math.round(w.confidence ?? 100) });
            }
            if (words.length) lines.push(joinSyllables(words));
          }
        }
      }
      step({ page: index, lines });
    }
  } finally {
    await worker.terminate();
  }
}

const isHangul = (ch) => !!ch && /[\uac00-\ud7a3]/.test(ch);

/**
 * 한국어 인식은 한 낱말을 글자마다 떼어 읽곤 한다(‘피 로 사 회’). 실제 띄어쓰기는 줄 높이의 0.6~0.9배,
 * 잘못 뗀 자리는 0.5배 아래였다(스캔 책 9쪽 실측). 한글(또는 숫자) 뒤에 한글이 그보다 좁게 붙어 있으면 한 낱말로 합친다.
 */
function joinSyllables(words) {
  const heights = words.map((w) => w.box[3] - w.box[1]).sort((a, b) => a - b);
  const h = heights[Math.floor(heights.length / 2)] || 1;
  const out = [];
  for (const w of words) {
    const prev = out[out.length - 1];
    // ‘20 세기’처럼 숫자 뒤에 붙은 한글도 합친다(맥판 찾기는 띄어쓰기까지 같아야 찾는다)
    const joinable = prev && (isHangul(prev.text.at(-1)) || /\d/.test(prev.text.at(-1))) && isHangul(w.text[0]);
    if (joinable && w.box[0] - prev.box[2] < h * 0.5) {
      if (prev.conf != null && w.conf != null) prev.conf = Math.round((prev.conf * prev.text.length + w.conf * w.text.length) / (prev.text.length + w.text.length));
      prev.text += w.text;
      prev.box = [Math.min(prev.box[0], w.box[0]), Math.min(prev.box[1], w.box[1]), Math.max(prev.box[2], w.box[2]), Math.max(prev.box[3], w.box[3])];
    } else {
      out.push({ text: w.text, box: [...w.box], ...(w.conf == null ? {} : { conf: w.conf }) });
    }
  }
  return out;
}

/**
 * 고른 자리의 글자를 화면 그대로 읽는다(1.19.1, 맥판 OCR.readable과 같다). 글자 정보가 깨진 PDF는 화면에 ‘생성형 인공지능’이 보여도
 * 고른 글이 ‘리덴셜그 역량기반’처럼 엉뚱하게 나온다(사용자 KCI 논문 PDF). 그 쪽을 글자 인식해 고른 칸 안의 낱말을 모으고,
 * 글자 층과 많이 다르면 인식한 글을 쓴다. part = { page, rects: [[x0, y0, x1, y1], …] }(PDF 좌표)
 */
export async function readSelection(pdf, part, layer) {
  try {
    const seen = (await readArea(pdf, part)).normalize("NFC");
    if ([...seen].filter((c) => /[\p{L}\p{N}]/u.test(c)).length < 2) return layer;
    return agrees(layer, seen) ? layer : seen;
  } catch {
    return layer;
  }
}

/** 고른 칸만 크게(글자 높이 약 60픽셀) 그려 읽는다. 쪽 전체를 읽으면 작은 글씨(주제어 줄)를 Tesseract가 엉뚱하게 읽었다(‘생성형’→‘MEY’). */
async function drawArea(pdf, part, glyph = 60, maxPixels = 16e6) {
  const page = await pdf.getPage(part.page + 1);
  const xs = part.rects.flatMap((r) => [r[0], r[2]]), ys = part.rects.flatMap((r) => [r[1], r[3]]);
  const lineHeight = Math.max(4, Math.min(...part.rects.map((r) => r[3] - r[1])));
  // 깨진 글자 층은 글자 자리도 조금 어긋나 있어 첫 글자가 잘리곤 했다(‘생성형’→‘앵성형’): 좌우로 글자 반쯤 넓혀 그린다
  const pad = lineHeight * 0.5;
  const box = [Math.min(...xs) - pad, Math.min(...ys) - 3, Math.max(...xs) + pad, Math.max(...ys) + 3];
  const scale = Math.min(12, Math.max(2.5, glyph / lineHeight));
  const vp = page.getViewport({ scale });
  // 칸의 PDF 좌표 → 그림 좌표(위아래가 뒤집힌다)
  const [ax, ay] = vp.convertToViewportPoint(box[0], box[3]);
  const [bx, by] = vp.convertToViewportPoint(box[2], box[1]);
  const x = Math.min(ax, bx), y = Math.min(ay, by);
  const w = Math.ceil(Math.abs(bx - ax)) + 24, h = Math.ceil(Math.abs(by - ay)) + 24;
  if (w * h > maxPixels) throw new Error("too big");
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  await page.render({ canvas, canvasContext: ctx, viewport: vp, transform: [1, 0, 0, 1, 12 - x, 12 - y] }).promise;
  return canvas;
}

/** 고른 칸의 그림(AI에게 보내 받아 적게 할 때, 1.38.18). { mime, data(base64) } */
export async function areaImage(pdf, part) {
  const canvas = await drawArea(pdf, part, 34, 4e6);
  return { mime: "image/jpeg", data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1] };
}

async function readArea(pdf, part) {
  const canvas = await drawArea(pdf, part);
  const engine = await window.yeobaek.ocrEngine?.start().catch(() => null);
  if (engine?.ok) {
    try {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
      const r = await window.yeobaek.ocrEngine.page(engine.id, new Uint8Array(await blob.arrayBuffer()));
      if (r?.ok) return (r.value?.lines ?? []).map((l) => (l.words ?? []).map((x) => String(x.t ?? "").trim()).filter(Boolean).join(" ")).join(" ");
    } finally {
      window.yeobaek.ocrEngine.end(engine.id);
    }
  }
  const worker = await tesseractWorker(["kor", "eng"]);
  try {
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    const words = (data.blocks ?? []).flatMap((b) => b.paragraphs ?? []).flatMap((p) => p.lines ?? []).flatMap((l) => l.words ?? [])
      .filter((x) => x.text?.trim()).map((x) => ({ text: x.text.trim(), box: [x.bbox.x0, x.bbox.y0, x.bbox.x1, x.bbox.y1] }));
    return joinSyllables(words).map((x) => x.text).filter((t) => /[\p{L}\p{N}]/u.test(t)).join(" ");
  } finally {
    await worker.terminate();
  }
}

/** 두 글이 같은 글인지: 인식한 글의 두 글자 묶음이 글자 층에 절반 넘게 있으면 같다고 본다 */
export function agrees(layer, seen) {
  const pairs = (s) => {
    const c = [...String(s).normalize("NFC").toLowerCase()].filter((ch) => /[\p{L}\p{N}]/u.test(ch));
    return c.length < 2 ? c : c.slice(0, -1).map((ch, i) => ch + c[i + 1]);
  };
  const want = pairs(seen);
  if (!want.length) return true;
  const have = new Set(pairs(layer));
  return want.filter((p) => have.has(p)).length / want.length >= 0.5;
}
