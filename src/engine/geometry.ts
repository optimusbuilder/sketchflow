import type { Arrow, BoxShape, Element, Freehand } from "./types";
import { isArrow, isBox } from "./types";

export function bounds(e: Element): { x: number; y: number; w: number; h: number } {
  if (isBox(e)) return { x: e.x, y: e.y, w: e.w, h: e.h };
  if (isArrow(e)) {
    return {
      x: Math.min(e.start.x, e.end.x),
      y: Math.min(e.start.y, e.end.y),
      w: Math.abs(e.end.x - e.start.x),
      h: Math.abs(e.end.y - e.start.y),
    };
  }
  const xs = (e as Freehand).points.map((p) => p[0]);
  const ys = (e as Freehand).points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function hitTest(e: Element, px: number, py: number, pad = 6): boolean {
  if (isBox(e)) {
    const inOuter =
      px >= e.x - pad && px <= e.x + e.w + pad && py >= e.y - pad && py <= e.y + e.h + pad;
    if (!inOuter) return false;
    if (e.kind === "rect") return true;
    const nx = (px - (e.x + e.w / 2)) / (e.w / 2);
    const ny = (py - (e.y + e.h / 2)) / (e.h / 2);
    if (e.kind === "ellipse") return nx * nx + ny * ny <= 1.1;
    return Math.abs(nx) + Math.abs(ny) <= 1.15;
  }
  const b = bounds(e);
  return px >= b.x - pad && px <= b.x + b.w + pad && py >= b.y - pad && py <= b.y + b.h + pad;
}

export function translate(e: Element, dx: number, dy: number): Element {
  if (isBox(e)) return { ...e, x: e.x + dx, y: e.y + dy };
  if (isArrow(e))
    return {
      ...e,
      start: { x: e.start.x + dx, y: e.start.y + dy },
      end: { x: e.end.x + dx, y: e.end.y + dy },
    };
  return { ...(e as Freehand), points: (e as Freehand).points.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
}

// resolve an arrow endpoint that is attached to a shape:
// project from shape center toward the other endpoint, land on the border
export function arrowEndpoint(arrow: Arrow, end: "start" | "end", shapes: BoxShape[]): { x: number; y: number } {
  const raw = arrow[end];
  const shapeId = end === "start" ? arrow.startShapeId : arrow.endShapeId;
  if (!shapeId) return raw;
  const shape = shapes.find((s) => s.id === shapeId);
  if (!shape) return raw;
  const other = end === "start" ? arrow.end : arrow.start;
  const cx = shape.x + shape.w / 2;
  const cy = shape.y + shape.h / 2;
  let dx = other.x - cx;
  let dy = other.y - cy;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  // scale to box border
  const sx = dx !== 0 ? shape.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? shape.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

export function shapeAt(shapes: BoxShape[], x: number, y: number): BoxShape | undefined {
  for (let i = shapes.length - 1; i >= 0; i--) {
    if (hitTest(shapes[i], x, y)) return shapes[i];
  }
  return undefined;
}

export interface ArrowRoute {
  points: { x: number; y: number }[];
  /** true if the draggable middle segment is vertical (arrow runs mostly horizontally) */
  middleIsVertical: boolean;
}

/** Orthogonal (elbow) route for an arrow with an adjustable middle segment. */
export function arrowRoute(arrow: Arrow, shapes: BoxShape[]): ArrowRoute {
  const start = arrowEndpoint(arrow, "start", shapes);
  const end = arrowEndpoint(arrow, "end", shapes);
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    // horizontal run: out of the side, vertical jog, into the other side
    const mx = (start.x + end.x) / 2 + (arrow.bend ?? 0);
    return {
      points: [start, { x: mx, y: start.y }, { x: mx, y: end.y }, end],
      middleIsVertical: true,
    };
  }
  // vertical run
  const my = (start.y + end.y) / 2 + (arrow.bend ?? 0);
  return {
    points: [start, { x: start.x, y: my }, { x: end.x, y: my }, end],
    middleIsVertical: false,
  };
}

function distToSeg(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

/** Is the pointer near the arrow's draggable middle segment? */
export function nearArrowMiddle(arrow: Arrow, shapes: BoxShape[], p: { x: number; y: number }, tol = 8): boolean {
  const route = arrowRoute(arrow, shapes);
  return distToSeg(p, route.points[1], route.points[2]) <= tol;
}
