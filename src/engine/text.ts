import type { BoxShape, TextStyle } from "./types";
import { arrayCells } from "./array";

export const INK = "#2f3338";
export const PAPER = "#ffffff";
export const HAND_FONT = "Excalifont, 'Segoe Print', 'Comic Sans MS', cursive";
export const LINE_HEIGHT = 1.25;

/** Sketches made before the handwriting style never stored a size; they used 14. */
export const fontSizeOf = (style?: TextStyle) => style?.fontSize ?? 14;

let ctx: CanvasRenderingContext2D | null = null;

export function measureText(text: string, style?: TextStyle): { w: number; h: number } {
  ctx ??= document.createElement("canvas").getContext("2d")!;
  const size = fontSizeOf(style);
  ctx.font = `${style?.italic ? "italic " : ""}${style?.bold ? "700 " : ""}${size}px ${style?.fontFamily ?? HAND_FONT}`;
  const lines = text.split("\n");
  return {
    w: Math.ceil(Math.max(...lines.map((line) => ctx!.measureText(line).width))),
    h: Math.ceil(lines.length * size * LINE_HEIGHT),
  };
}

export const cylinderLid = (h: number) => Math.min(h * 0.18, 20);

/** Vertical middle of a label; a cylinder's sits in the body, below the lid. */
export const labelY = (s: BoxShape) => s.y + s.h / 2 + (s.kind === "cylinder" ? cylinderLid(s.h) : 0);

/** Text hugs its content; shapes only ever grow, from the middle, to hold their label. */
export function fitToText(shape: BoxShape): BoxShape {
  if (shape.kind === "array") {
    // equal cells, growing rightward and down from where the array starts
    const cells = arrayCells(shape.text);
    const size = fontSizeOf(shape.textStyle);
    const widest = Math.max(...cells.flat().map((cell) => measureText(cell, shape.textStyle).w));
    return { ...shape, w: cells[0].length * Math.max(widest + size, size * 2.2), h: cells.length * size * 2.2 };
  }
  const { w, h } = measureText(shape.text || " ", shape.textStyle);
  if (shape.kind === "text") return { ...shape, w: Math.max(w, 8), h };
  const slack = shape.kind === "diamond" ? 1.9 : shape.kind === "ellipse" ? 1.35 : 1;
  const nw = Math.max(shape.w, w * slack + 36);
  const nh = Math.max(shape.h, h * slack + 28);
  return { ...shape, x: shape.x - (nw - shape.w) / 2, y: shape.y - (nh - shape.h) / 2, w: nw, h: nh };
}
