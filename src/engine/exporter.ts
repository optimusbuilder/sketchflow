import { renderScene } from "./renderer";
import type { Element } from "./types";
import { isArrow, isBox } from "./types";
import { arrowRoute, bounds } from "./geometry";
import { PAPER, measureText } from "./text";
import fontUrl from "../assets/Excalifont.woff2?url";

const NS = "http://www.w3.org/2000/svg";
let fontCss: Promise<string> | null = null;

/** An exported image can't reach the page's fonts, so it has to carry its own copy. */
function embeddedFont(): Promise<string> {
  fontCss ??= fetch(fontUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`font request failed (${r.status})`);
      return r.blob();
    })
    .then(
      (blob) =>
        new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const data = String(reader.result).split(",")[1];
            resolve(`@font-face{font-family:Excalifont;src:url(data:font/woff2;base64,${data}) format("woff2")}`);
          };
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        })
    )
    .catch((error) => {
      fontCss = null;
      throw error;
    });
  return fontCss;
}

async function buildSVG(elements: Element[], all: Element[]) {
  const shapes = all.filter(isBox);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const include = (x: number, y: number) => {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  };
  for (const el of elements) {
    if (isArrow(el)) {
      for (const p of arrowRoute(el, shapes).points) include(p.x, p.y);
      continue;
    }
    const b = bounds(el);
    include(b.x, b.y);
    include(b.x + b.w, b.y + b.h);
    if (isBox(el) && el.text) {
      // a label can be wider than the shape it sits in
      const half = measureText(el.text, el.textStyle).w / 2;
      if (el.kind !== "text") { include(b.x + b.w / 2 - half, b.y); include(b.x + b.w / 2 + half, b.y); }
    }
  }
  if (!isFinite(minX)) { minX = minY = 0; maxX = maxY = 100; }
  const pad = 24;
  const w = Math.ceil(maxX - minX + pad * 2);
  const h = Math.ceil(maxY - minY + pad * 2);

  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("xmlns", NS);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("viewBox", `${minX - pad} ${minY - pad} ${w} ${h}`);
  const style = document.createElementNS(NS, "style");
  style.textContent = await embeddedFont();
  const bg = document.createElementNS(NS, "rect");
  for (const [k, v] of Object.entries({ x: minX - pad, y: minY - pad, width: w, height: h, fill: PAPER })) bg.setAttribute(k, String(v));
  const scene = document.createElementNS(NS, "g");
  renderScene(scene, elements, null, shapes);
  svg.append(style, bg, scene);
  return { text: new XMLSerializer().serializeToString(svg), w, h };
}

async function buildPNG(elements: Element[], all: Element[], scale = 2): Promise<Blob> {
  const { text, w, h } = await buildSVG(elements, all);
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w * scale;
  canvas.height = h * scale;
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("the image is too large"))), "image/png")
  );
}

export async function exportSVG(elements: Element[], name: string) {
  const { text } = await buildSVG(elements, elements);
  download(new Blob([text], { type: "image/svg+xml" }), `${name}.svg`);
}

export async function exportPNG(elements: Element[], name: string) {
  download(await buildPNG(elements, elements), `${name}.png`);
}

export async function copyPNG(elements: Element[], all: Element[]) {
  // Safari only allows this when the clipboard is handed the pending image
  await navigator.clipboard.write([new ClipboardItem({ "image/png": buildPNG(elements, all) })]);
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
