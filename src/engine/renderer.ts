import rough from "roughjs/bin/rough";
import type { RoughSVG } from "roughjs/bin/svg";
import { getStroke } from "perfect-freehand";
import type { Arrow, BoxShape, Element, Freehand } from "./types";
import { isArrow, isBox } from "./types";
import { arrayCells } from "./array";
import { arrowRoute, bounds } from "./geometry";
import { HAND_FONT, INK, LINE_HEIGHT, PAPER, cylinderLid, fontSizeOf, labelY } from "./text";

const NS = "http://www.w3.org/2000/svg";
const ACCENT = "#5e81ac";
const MUTED = "#747a82";
const LINE = { roughness: 1, bowing: 1, strokeWidth: 1.9 };

type Attrs = Record<string, string | number>;

function make(tag: string, attrs: Attrs): SVGElement {
  const el = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  return el;
}

/** Elements are immutable, so a drawn node stays valid for as long as its element does. */
const drawn = new WeakMap<SVGElement, WeakMap<Element, SVGElement>>();

/**
 * Draw elements into a group, reusing the nodes of anything unchanged. Pages of
 * handwriting are thousands of strokes; redrawing them all per frame is too slow.
 */
export function renderScene(group: SVGElement, elements: Element[], editingId: string | null = null, shapes = elements.filter(isBox)) {
  let cache = drawn.get(group);
  if (!cache) drawn.set(group, (cache = new WeakMap()));
  const rc = rough.svg(group as unknown as SVGSVGElement);

  const nodes = elements.map((el) => {
    // arrows depend on the shapes they touch, so they are always redrawn
    if (isArrow(el)) return renderArrow(rc, el, shapes, el.id !== editingId);
    // an array fills in live while its values are typed alongside it
    if (el.id === editingId && (el as BoxShape).kind !== "array") return renderBox(rc, el as BoxShape, false);
    let node = cache.get(el);
    if (!node) cache.set(el, (node = isBox(el) ? renderBox(rc, el, true) : renderInk(el as Freehand)));
    return node;
  });

  const keep = new Set<Node>(nodes);
  for (const child of [...group.childNodes]) if (!keep.has(child)) child.remove();
  nodes.forEach((node, i) => {
    if (group.childNodes[i] !== node) group.insertBefore(node, group.childNodes[i] ?? null);
  });
}

/** Selection outlines and handles, kept a constant size on screen. */
export function renderSelection(
  group: SVGElement,
  selected: Element[],
  shapes: BoxShape[],
  zoom: number,
  marquee: { x: number; y: number; w: number; h: number } | null
) {
  const px = 1 / zoom;
  const nodes: SVGElement[] = [];
  const outline = (b: { x: number; y: number; w: number; h: number }, pad: number, dash?: string) =>
    make("rect", {
      x: b.x - pad, y: b.y - pad, width: b.w + pad * 2, height: b.h + pad * 2, rx: 3 * px,
      fill: "none", stroke: ACCENT, "stroke-width": px, ...(dash ? { "stroke-dasharray": dash } : {}),
    });

  for (const el of selected) {
    if (isArrow(el)) {
      const route = arrowRoute(el, shapes);
      const points = [route.points[0], route.points.at(-1)!];
      if (el.style !== "straight") {
        const a = route.points[route.dragSegment];
        const b = route.points[route.dragSegment + 1];
        points.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
      for (const p of points)
        nodes.push(make("circle", { cx: p.x, cy: p.y, r: 5 * px, fill: PAPER, stroke: ACCENT, "stroke-width": 1.5 * px }));
      continue;
    }
    nodes.push(outline(bounds(el), isBox(el) && el.kind !== "text" ? 0 : 5 * px));
    if (isBox(el) && selected.length === 1)
      for (const hx of [el.x, el.x + el.w])
        for (const hy of [el.y, el.y + el.h])
          nodes.push(make("rect", { x: hx - 4 * px, y: hy - 4 * px, width: 8 * px, height: 8 * px, rx: 2 * px, fill: PAPER, stroke: ACCENT, "stroke-width": 1.5 * px }));
  }
  if (marquee) {
    const box = outline(marquee, 0, `${4 * px} ${3 * px}`);
    box.setAttribute("fill", "rgba(94,129,172,0.07)");
    nodes.push(box);
  }
  group.replaceChildren(...nodes);
}

function shapeGeometry(s: BoxShape): { tag: "ellipse"; cx: number; cy: number; rx: number; ry: number } | { tag: "polygon" | "path"; d?: string; points?: [number, number][] } {
  const { x, y, w, h } = s;
  const regular = (n: number, rot = -Math.PI / 2): [number, number][] => {
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = ((Math.PI * 2) / n) * i + rot;
      pts.push([x + w / 2 + (w / 2) * Math.cos(a), y + h / 2 + (h / 2) * Math.sin(a)]);
    }
    return pts;
  };
  switch (s.kind) {
    case "ellipse":
      return { tag: "ellipse", cx: x + w / 2, cy: y + h / 2, rx: w / 2, ry: h / 2 };
    case "diamond":
      return { tag: "polygon", points: [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]] };
    case "triangle":
      return { tag: "polygon", points: [[x + w / 2, y], [x + w, y + h], [x, y + h]] };
    case "triangle-down":
      return { tag: "polygon", points: [[x, y], [x + w, y], [x + w / 2, y + h]] };
    case "parallelogram": {
      const sk = Math.min(w * 0.25, 40);
      return { tag: "polygon", points: [[x + sk, y], [x + w, y], [x + w - sk, y + h], [x, y + h]] };
    }
    case "trapezoid": {
      const sk = w * 0.15;
      return { tag: "polygon", points: [[x + sk, y], [x + w - sk, y], [x + w, y + h], [x, y + h]] };
    }
    case "pentagon":
      return { tag: "polygon", points: regular(5) };
    case "hexagon":
      return { tag: "polygon", points: regular(6) };
    case "octagon":
      return { tag: "polygon", points: regular(8, -Math.PI / 8) };
    case "star": {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 1 : 0.45;
        const a = (Math.PI / 5) * i - Math.PI / 2;
        pts.push([x + w / 2 + (w / 2) * r * Math.cos(a), y + h / 2 + (h / 2) * r * Math.sin(a)]);
      }
      return { tag: "polygon", points: pts };
    }
    case "rounded-rect": {
      const r = Math.min(28, w / 4, h / 4);
      return {
        tag: "path",
        d: `M${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} L${x + r},${y + h} Q${x},${y + h} ${x},${y + h - r} L${x},${y + r} Q${x},${y} ${x + r},${y} Z`,
      };
    }
    case "cylinder": {
      const ry = cylinderLid(h);
      return {
        tag: "path",
        d: `M${x},${y + ry} A${w / 2},${ry} 0 0 1 ${x + w},${y + ry} L${x + w},${y + h - ry} A${w / 2},${ry} 0 0 1 ${x},${y + h - ry} Z M${x + w},${y + ry} A${w / 2},${ry} 0 0 1 ${x},${y + ry}`,
      };
    }
    case "cloud": {
      // bumps along the top and bottom of the box
      const bumps = 5;
      let d = `M${x},${y + h * 0.7}`;
      for (let i = 0; i < bumps; i++) {
        const bx = x + (w / bumps) * (i + 0.5);
        const up = i % 2 === 0 ? y : y + h * 0.35;
        d += ` Q${bx},${up} ${x + (w / bumps) * (i + 1)},${y + h * 0.55}`;
      }
      d += ` Q${x + w * 0.9},${y + h} ${x + w * 0.5},${y + h} Q${x + w * 0.1},${y + h} ${x},${y + h * 0.7} Z`;
      return { tag: "path", d };
    }
    case "cross": {
      const a = Math.min(w, h) * 0.3; // arm thickness
      const cx = x + w / 2;
      const cy = y + h / 2;
      return {
        tag: "polygon",
        points: [
          [cx - a / 2, y], [cx + a / 2, y],
          [cx + a / 2, cy - a / 2], [x + w, cy - a / 2], [x + w, cy + a / 2],
          [cx + a / 2, cy + a / 2], [cx + a / 2, y + h], [cx - a / 2, y + h],
          [cx - a / 2, cy + a / 2], [x, cy + a / 2], [x, cy - a / 2], [cx - a / 2, cy - a / 2],
        ],
      };
    }
    case "bolt":
      return {
        tag: "polygon",
        points: [
          [x + w * 0.55, y], [x, y + h * 0.55], [x + w * 0.38, y + h * 0.55],
          [x + w * 0.3, y + h], [x + w, y + h * 0.38], [x + w * 0.52, y + h * 0.38],
        ],
      };
    case "note": {
      const f = Math.min(w, h) * 0.22;
      return {
        tag: "path",
        d: `M${x},${y} L${x + w - f},${y} L${x + w},${y + f} L${x + w},${y + h} L${x},${y + h} Z M${x + w - f},${y} L${x + w - f},${y + f} L${x + w},${y + f}`,
      };
    }
    case "heart": {
      const bw = w * 0.5;
      return {
        tag: "path",
        d: `M${x + w / 2},${y + h} C${x},${y + h * 0.6} ${x},${y + h * 0.15} ${x + bw * 0.75},${y + h * 0.15} C${x + bw},${y + h * 0.15} ${x + w / 2},${y + h * 0.32} ${x + w / 2},${y + h * 0.32} C${x + w / 2},${y + h * 0.32} ${x + w - bw},${y + h * 0.15} ${x + w - bw * 0.75},${y + h * 0.15} C${x + w},${y + h * 0.15} ${x + w},${y + h * 0.6} ${x + w / 2},${y + h}`,
      };
    }
    case "bubble": {
      const r = Math.min(14, w / 6);
      const tail = Math.min(h * 0.25, 24);
      return {
        tag: "path",
        d: `M${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h - tail - r} Q${x + w},${y + h - tail} ${x + w - r},${y + h - tail} L${x + w * 0.35},${y + h - tail} L${x + w * 0.25},${y + h} L${x + w * 0.3},${y + h - tail} L${x + r},${y + h - tail} Q${x},${y + h - tail} ${x},${y + h - tail - r} L${x},${y + r} Q${x},${y} ${x + r},${y} Z`,
      };
    }
    case "block-arrow": {
      const head = Math.min(w * 0.35, h * 0.9);
      const shaft = h * 0.45;
      const my = y + h / 2;
      return {
        tag: "polygon",
        points: [
          [x, my - shaft / 2], [x + w - head, my - shaft / 2], [x + w - head, y],
          [x + w, my], [x + w - head, y + h], [x + w - head, my + shaft / 2], [x, my + shaft / 2],
        ],
      };
    }
    default:
      return { tag: "polygon", points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] };
  }
}

function textNode(content: string, x: number, cy: number, size: number, anchor: "start" | "middle", color: string): SVGElement {
  const lines = content.split("\n");
  const lineHeight = size * LINE_HEIGHT;
  const text = make("text", { "text-anchor": anchor, "font-size": size, "font-family": HAND_FONT, fill: color });
  text.style.whiteSpace = "pre";
  lines.forEach((line, i) => {
    // an explicit baseline renders the same everywhere, exported files included
    const y = cy + (i - (lines.length - 1) / 2) * lineHeight + size * 0.33;
    const span = make("tspan", { x, y });
    span.textContent = line;
    text.appendChild(span);
  });
  return text;
}

function renderArray(rc: RoughSVG, s: BoxShape): SVGElement {
  const g = make("g", {});
  const color = s.stroke ?? INK;
  const options = { ...LINE, seed: s.seed, stroke: color };
  const cells = arrayCells(s.text);
  const [rows, columns] = [cells.length, cells[0].length];
  const w = s.w / columns;
  const h = s.h / rows;
  const size = fontSizeOf(s.textStyle);
  g.appendChild(rc.rectangle(s.x, s.y, s.w, s.h, { ...options, preserveVertices: true }));
  for (let c = 1; c < columns; c++) g.appendChild(rc.line(s.x + c * w, s.y, s.x + c * w, s.y + s.h, { ...options, seed: s.seed + c }));
  for (let r = 1; r < rows; r++) g.appendChild(rc.line(s.x, s.y + r * h, s.x + s.w, s.y + r * h, { ...options, seed: s.seed + columns + r }));
  cells.forEach((row, r) =>
    row.forEach((cell, c) => {
      if (cell) g.appendChild(textNode(cell, s.x + (c + 0.5) * w, s.y + (r + 0.5) * h, size, "middle", color));
    })
  );
  if (!s.hideIndex) {
    const small = size * 0.6;
    const index = (n: number, x: number, y: number) => g.appendChild(textNode(String(n), x, y, small, "middle", MUTED));
    if (columns > 1 || rows === 1) for (let c = 0; c < columns; c++) index(c, s.x + (c + 0.5) * w, s.y - small);
    if (rows > 1) for (let r = 0; r < rows; r++) index(r, s.x - small, s.y + (r + 0.5) * h);
  }
  return g;
}

function renderBox(rc: RoughSVG, s: BoxShape, withText: boolean): SVGElement {
  if (s.kind === "array") return renderArray(rc, s);
  const g = make("g", {});
  const stroke = s.stroke ?? INK;
  if (s.kind !== "text") {
    const options = { ...LINE, seed: s.seed, stroke, fill: s.fill, fillStyle: "solid", preserveVertices: true };
    const shape = shapeGeometry(s);
    if (shape.tag === "ellipse") g.appendChild(rc.ellipse(shape.cx, shape.cy, shape.rx * 2, shape.ry * 2, { ...options, curveFitting: 1 }));
    else if (shape.tag === "path") g.appendChild(rc.path(shape.d!, options));
    else g.appendChild(rc.polygon(shape.points!, options));
  }
  if (withText && s.text) {
    const left = s.kind === "text";
    const text = textNode(s.text, left ? s.x : s.x + s.w / 2, labelY(s), fontSizeOf(s.textStyle), left ? "start" : "middle", stroke);
    if (s.textStyle?.fontFamily) text.setAttribute("font-family", s.textStyle.fontFamily);
    if (s.textStyle?.bold) text.setAttribute("font-weight", "700");
    if (s.textStyle?.italic) text.setAttribute("font-style", "italic");
    if (s.textStyle?.underline) text.setAttribute("text-decoration", "underline");
    g.appendChild(text);
  }
  return g;
}

export const ARROW_LABEL_SIZE = 18;

/** Where an arrow's label sits: the middle of its line. */
export function arrowLabelPoint(arrow: Arrow, shapes: BoxShape[]) {
  const route = arrowRoute(arrow, shapes);
  const a = route.points[route.dragSegment];
  const b = route.points[route.dragSegment + 1];
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function renderArrow(rc: RoughSVG, a: Arrow, shapes: BoxShape[], withLabel: boolean): SVGElement {
  const g = make("g", {});
  const options = { ...LINE, seed: a.seed, stroke: a.stroke ?? INK };
  const pts = arrowRoute(a, shapes).points;
  const line = (x1: number, y1: number, x2: number, y2: number) => g.appendChild(rc.line(x1, y1, x2, y2, options));
  for (let i = 0; i < pts.length - 1; i++) line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);

  const prev = pts[pts.length - 2];
  const end = pts[pts.length - 1];
  const angle = Math.atan2(end.y - prev.y, end.x - prev.x);
  const head = Math.min(22, Math.hypot(end.x - prev.x, end.y - prev.y) * 0.45);
  for (const spread of [Math.PI - 0.42, Math.PI + 0.42])
    line(end.x + head * Math.cos(angle + spread), end.y + head * Math.sin(angle + spread), end.x, end.y);

  if (withLabel && a.label) {
    const p = arrowLabelPoint(a, shapes);
    const label = textNode(a.label, p.x, p.y, ARROW_LABEL_SIZE, "middle", a.stroke ?? INK);
    label.setAttribute("stroke", PAPER);
    label.setAttribute("stroke-width", "8");
    label.setAttribute("stroke-linejoin", "round");
    label.setAttribute("paint-order", "stroke");
    g.appendChild(label);
  }
  return g;
}

/** A pencil line: thinner when quick, heavier when slow or pressed. */
function renderInk(f: Freehand): SVGElement {
  const outline = getStroke(f.points as number[][], {
    size: 3.8,
    thinning: 0.55,
    smoothing: 0.5,
    streamline: 0.35,
    simulatePressure: f.points[0]?.[2] === undefined,
    last: true,
  });
  let d = "";
  outline.forEach(([x, y], i) => {
    const [nx, ny] = outline[(i + 1) % outline.length];
    const mid = `${((x + nx) / 2).toFixed(2)},${((y + ny) / 2).toFixed(2)}`;
    d += i === 0 ? `M${mid}` : ` Q${x.toFixed(2)},${y.toFixed(2)} ${mid}`;
  });
  return make("path", { d: d && `${d} Z`, fill: f.stroke ?? INK });
}
