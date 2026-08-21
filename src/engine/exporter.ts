import rough from "roughjs/bin/rough";
import { renderScene } from "./renderer";
import type { Element } from "./types";
import { bounds } from "./geometry";

function buildCleanSVG(elements: Element[]): { svg: SVGSVGElement; w: number; h: number } {
  // content bbox with margin
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const el of elements) {
    const b = bounds(el);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  if (!isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 100;
    maxY = 100;
  }
  const pad = 20;
  const w = maxX - minX + pad * 2;
  const h = maxY - minY + pad * 2;

  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("xmlns", NS);
  svg.setAttribute("width", String(w));
  svg.setAttribute("height", String(h));
  svg.setAttribute("viewBox", `${minX - pad} ${minY - pad} ${w} ${h}`);

  renderScene(svg, elements, null, { x: 0, y: 0 }, 1);

  // insert background AFTER renderScene (it clears the svg), as the bottom layer
  const bg = document.createElementNS(NS, "rect");
  bg.setAttribute("x", String(minX - pad));
  bg.setAttribute("y", String(minY - pad));
  bg.setAttribute("width", String(w));
  bg.setAttribute("height", String(h));
  bg.setAttribute("fill", "#f4f1ea");
  svg.insertBefore(bg, svg.firstChild);

  return { svg, w, h };
}

export function exportSVG(elements: Element[]) {
  const { svg } = buildCleanSVG(elements);
  download(new XMLSerializer().serializeToString(svg), "sketchflow.svg", "image/svg+xml");
}

export function exportPNG(elements: Element[], scale = 2) {
  const { svg, w, h } = buildCleanSVG(elements);
  const data = new XMLSerializer().serializeToString(svg);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = w * scale;
    canvas.height = h * scale;
    const ctx = canvas.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) {
        const url = URL.createObjectURL(blob);
        download(url, "sketchflow.png");
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    });
  };
  img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(data)));
}

function download(data: string | string[], filename: string, mime?: string) {
  if (typeof data === "string" && data.startsWith("blob:")) {
    const a = document.createElement("a");
    a.href = data;
    a.download = filename;
    a.click();
    return;
  }
  const blob = new Blob([data as string], { type: mime ?? "text/plain" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// keep rough import used for tree-shaking clarity in this module
void rough;
