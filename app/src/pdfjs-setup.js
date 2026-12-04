// pdf_viewer.mjs는 전역 pdfjsLib를 찾으므로, 뷰어보다 먼저 이 파일을 불러 전역에 둔다.
import * as pdfjsLib from "../node_modules/pdfjs-dist/build/pdf.mjs";

globalThis.pdfjsLib = pdfjsLib;
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("../node_modules/pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;

export const PDF_RESOURCES = {
  cMapUrl: new URL("../node_modules/pdfjs-dist/cmaps/", import.meta.url).href,
  cMapPacked: true,
  standardFontDataUrl: new URL("../node_modules/pdfjs-dist/standard_fonts/", import.meta.url).href,
  wasmUrl: new URL("../node_modules/pdfjs-dist/wasm/", import.meta.url).href,
  iccUrl: new URL("../node_modules/pdfjs-dist/iccs/", import.meta.url).href,
  isEvalSupported: false,
};

export { pdfjsLib };
