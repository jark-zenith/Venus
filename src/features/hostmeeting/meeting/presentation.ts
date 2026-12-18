import { api } from "../lib/api";

/** Loads and renders shared documents (PDF pages or images) to a canvas for the 3D screen and the 2D "fit" view. */
type PdfDoc = { numPages: number; getPage: (n: number) => Promise<any> };
const docs = new Map<string, Promise<PdfDoc>>();

async function pdfjs() {
  const lib = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  lib.GlobalWorkerOptions.workerSrc = worker;
  return lib;
}

export async function loadPdf(src: string | ArrayBuffer): Promise<PdfDoc> {
  const key = typeof src === "string" ? src : "";
  if (key && docs.has(key)) return docs.get(key)!;
  const p = pdfjs().then((lib) => lib.getDocument(typeof src === "string" ? { url: src } : { data: new Uint8Array(src) }).promise as unknown as Promise<PdfDoc>);
  // (Only URL-loaded documents are cached; one-off local documents are left to garbage collection.)
  if (key) { docs.set(key, p); p.catch(() => docs.delete(key)); }
  return p;
}

export async function countPages(file: File): Promise<number> {
  if (file.type !== "application/pdf") return 1;
  const lib = await pdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try { return (await task.promise).numPages; } finally { void task.destroy(); }
}

let active: { cancel: () => void; promise: Promise<unknown> } | null = null;

/** Renders the requested page into `canvas` (max ~1920px wide). Returns the aspect ratio.
 *  A newer request cancels an in-flight render (pdf.js can't render twice into one canvas). */
export async function renderToCanvas(canvas: HTMLCanvasElement, fileId: string, code: string, participantId: string, mime: string, page: number): Promise<number> {
  const url = await api.fileUrl(fileId, code, participantId);
  const ctx = canvas.getContext("2d")!;
  if (mime === "application/pdf") {
    const doc = await loadPdf(url);
    const pg = await doc.getPage(Math.min(Math.max(1, page), doc.numPages));
    if (active) { active.cancel(); await active.promise.catch(() => {}); }
    const base = pg.getViewport({ scale: 1 });
    const scale = Math.min(2.5, 1920 / base.width);
    const vp = pg.getViewport({ scale });
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    const task = pg.render({ canvasContext: ctx, viewport: vp, canvas });
    const mine = { cancel: () => task.cancel(), promise: task.promise };
    active = mine;
    try { await task.promise; } finally { if (active === mine) active = null; }
    return vp.width / vp.height;
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  const s = Math.min(1, 1920 / img.naturalWidth);
  canvas.width = Math.round(img.naturalWidth * s); canvas.height = Math.round(img.naturalHeight * s);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.width / canvas.height;
}
