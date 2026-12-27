import type { Arrow, BoxShape, Element, Freehand, InkPoint, ShapeKind } from "./types";
import { isArrow, isBox } from "./types";
import { findRoute } from "./router";

/** Does the straight segment between two points pass through an obstacle shape? */
function crossesShape(x1: number, y1: number, x2: number, y2: number, shapes: BoxShape[], skipA?: string, skipB?: string): boolean {
  for (const s of shapes) {
    if (s.id === skipA || s.id === skipB) continue;
    const steps = Math.max(4, Math.floor(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / 8));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      if (hitTest(s, x, y, 12)) return true;
    }
  }
  return false;
}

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

/** Kinds whose bounding-box corners are empty; the rest are hit as plain boxes. */
const SLANTED = new Set<ShapeKind>(["ellipse", "diamond", "triangle", "triangle-down", "star", "cross", "bolt", "heart"]);

export function hitTest(e: Element, px: number, py: number, pad = 6): boolean {
  if (isBox(e)) {
    const inOuter =
      px >= e.x - pad && px <= e.x + e.w + pad && py >= e.y - pad && py <= e.y + e.h + pad;
    if (!inOuter) return false;
    if (!SLANTED.has(e.kind)) return true;
    const nx = (px - (e.x + e.w / 2)) / (e.w / 2);
    const ny = (py - (e.y + e.h / 2)) / (e.h / 2);
    if (e.kind === "ellipse") return nx * nx + ny * ny <= 1.1;
    return Math.abs(nx) + Math.abs(ny) <= 1.15;
  }
  if (isArrow(e)) return distToSeg({ x: px, y: py }, e.start, e.end) <= pad;
  // Ink is hit on the line itself, so a big loop doesn't swallow what's inside.
  const b = bounds(e);
  if (px < b.x - pad || px > b.x + b.w + pad || py < b.y - pad || py > b.y + b.h + pad) return false;
  const pts = (e as Freehand).points.map(([x, y]) => ({ x, y }));
  return pts.some((a, i) => distToSeg({ x: px, y: py }, a, pts[i + 1] ?? a) <= pad);
}

export function translate(e: Element, dx: number, dy: number): Element {
  if (isBox(e)) return { ...e, x: e.x + dx, y: e.y + dy };
  if (isArrow(e))
    return {
      ...e,
      start: { x: e.start.x + dx, y: e.start.y + dy },
      end: { x: e.end.x + dx, y: e.end.y + dy },
    };
  return { ...(e as Freehand), points: (e as Freehand).points.map(([x, y, pressure]): InkPoint => pressure === undefined ? [x + dx, y + dy] : [x + dx, y + dy, pressure]) };
}

// resolve an arrow endpoint that is attached to a shape:
// project from shape center toward the other endpoint, land on the border
export function arrowEndpoint(arrow: Arrow, end: "start" | "end", shapes: BoxShape[]): { x: number; y: number } {
  const raw = arrow[end];
  const shapeId = end === "start" ? arrow.startShapeId : arrow.endShapeId;
  const anchor = end === "start" ? arrow.startAnchor : arrow.endAnchor;
  if (!shapeId) return raw;
  const shape = shapes.find((s) => s.id === shapeId);
  if (!shape) return raw;
  if (anchor) return { x: shape.x + shape.w * anchor.x, y: shape.y + shape.h * anchor.y };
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

export function anchorForPoint(shape: BoxShape, point: { x: number; y: number }) {
  return {
    x: Math.max(0, Math.min(1, (point.x - shape.x) / Math.max(shape.w, 1))),
    y: Math.max(0, Math.min(1, (point.y - shape.y) / Math.max(shape.h, 1))),
  };
}

/**
 * Find the exact place a pointer path enters or leaves a shape. Bisection over
 * hitTest works for rectangles, ellipses and diamonds without shape-specific
 * line intersection code.
 */
export function boundaryBetween(shape: BoxShape, a: { x: number; y: number }, b: { x: number; y: number }) {
  const aInside = hitTest(shape, a.x, a.y, 0);
  const bInside = hitTest(shape, b.x, b.y, 0);
  if (aInside === bInside) return aInside ? a : b;

  let inside = aInside ? a : b;
  let outside = aInside ? b : a;
  for (let i = 0; i < 18; i++) {
    const mid = { x: (inside.x + outside.x) / 2, y: (inside.y + outside.y) / 2 };
    if (hitTest(shape, mid.x, mid.y, 0)) inside = mid;
    else outside = mid;
  }
  return { x: (inside.x + outside.x) / 2, y: (inside.y + outside.y) / 2 };
}

export function shapeAt(shapes: BoxShape[], x: number, y: number, pad = 6): BoxShape | undefined {
  for (let i = shapes.length - 1; i >= 0; i--) {
    if (hitTest(shapes[i], x, y, pad)) return shapes[i];
  }
  return undefined;
}

export interface ArrowRoute {
  points: { x: number; y: number }[];
  /** index of the points array where the draggable segment starts */
  dragSegment: number;
  /** coordinate axis that moves the draggable segment */
  bendAxis: "x" | "y";
  /** effective offset used for the bend, including the default dogleg */
  bend: number;
  /** present when the path came from obstacle-avoiding A* */
  smartRoute?: { x: number; y: number }[];
}

const ARROW_GAP = 7; // breathing room between an arrow and the box it touches

/** A plain line that aims at the middle of unanchored shapes and stops just short of them. */
function straightRoute(arrow: Arrow, shapes: BoxShape[]): ArrowRoute {
  const from = shapes.find((s) => s.id === arrow.startShapeId);
  const to = shapes.find((s) => s.id === arrow.endShapeId);
  const aim = (shape: BoxShape | undefined, anchor: { x: number; y: number } | undefined, raw: { x: number; y: number }) =>
    shape ? { x: shape.x + shape.w * (anchor?.x ?? 0.5), y: shape.y + shape.h * (anchor?.y ?? 0.5) } : raw;
  const a = aim(from, arrow.startAnchor, arrow.start);
  const b = aim(to, arrow.endAnchor, arrow.end);
  let start = from && hitTest(from, a.x, a.y, 0) ? boundaryBetween(from, a, b) : a;
  let end = to && hitTest(to, b.x, b.y, 0) ? boundaryBetween(to, b, a) : b;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length > ARROW_GAP * 4) {
    const gx = ((end.x - start.x) / length) * ARROW_GAP;
    const gy = ((end.y - start.y) / length) * ARROW_GAP;
    if (from) start = { x: start.x + gx, y: start.y + gy };
    if (to) end = { x: end.x - gx, y: end.y - gy };
  }
  return { points: [start, end], dragSegment: 0, bendAxis: "y", bend: 0 };
}

/** The path an arrow follows: a straight line, or an elbow with an adjustable middle segment. */
export function arrowRoute(arrow: Arrow, shapes: BoxShape[]): ArrowRoute {
  if (arrow.style === "straight") return straightRoute(arrow, shapes);
  const start = arrowEndpoint(arrow, "start", shapes);
  const end = arrowEndpoint(arrow, "end", shapes);
  const directRoute = defaultArrowRoute(start, end, arrow.bend);

  // Smart routing only applies when the elbow we would otherwise draw crosses
  // an obstacle. Checking the unused alternate elbow caused clear arrows to
  // take an unnecessary detour, or fall back through the obstacle.
  if (arrow.bend === undefined && shapes.length > (arrow.startShapeId ? 2 : 0)) {
    const blocked = directRoute.points.slice(0, -1).some((point, index) =>
      crossesShape(point.x, point.y, directRoute.points[index + 1].x, directRoute.points[index + 1].y, shapes, arrow.startShapeId, arrow.endShapeId)
    );
    if (blocked) {
      const routed = findRoute(start, end, shapes, { skipFromId: arrow.startShapeId, skipToId: arrow.endShapeId });
      if (routed) {
        const points = [start, ...routed, end];
        return {
          points,
          dragSegment: Math.min(Math.max(0, Math.floor(routed.length / 2)), points.length - 2),
          bendAxis: "y",
          bend: 0,
          smartRoute: routed,
        };
      }
    }
  }

  return directRoute;
}

function defaultArrowRoute(start: { x: number; y: number }, end: { x: number; y: number }, bend?: number): ArrowRoute {
  const dx = end.x - start.x;
  const dy = end.y - start.y;

  if (Math.abs(dx) >= Math.abs(dy)) {
    if (Math.abs(dy) < 24) {
      // Aligned shapes need a real dogleg: the old 4-point route collapsed to
      // a straight line. Drag the long horizontal segment up/down to reroute.
      const effectiveBend = bend ?? 80;
      const mx = (start.x + end.x) / 2;
      const y = start.y + effectiveBend;
      return {
        points: [start, { x: mx, y: start.y }, { x: mx, y }, { x: end.x, y }, end],
        dragSegment: 2,
        bendAxis: "y",
        bend: effectiveBend,
      };
    }
    // Horizontal run: the vertical jog moves left/right.
    const effectiveBend = bend ?? 0;
    const mx = (start.x + end.x) / 2 + effectiveBend;
    return {
      points: [start, { x: mx, y: start.y }, { x: mx, y: end.y }, end],
      dragSegment: 1,
      bendAxis: "x",
      bend: effectiveBend,
    };
  }
  if (Math.abs(dx) < 24) {
    // Vertical equivalent: drag the long vertical segment left/right.
    const effectiveBend = bend ?? 80;
    const my = (start.y + end.y) / 2;
    const x = start.x + effectiveBend;
    return {
      points: [start, { x: start.x, y: my }, { x, y: my }, { x, y: end.y }, end],
      dragSegment: 2,
      bendAxis: "x",
      bend: effectiveBend,
    };
  }
  // Vertical run: the horizontal jog moves up/down.
  const effectiveBend = bend ?? 0;
  const my = (start.y + end.y) / 2 + effectiveBend;
  return {
    points: [start, { x: start.x, y: my }, { x: end.x, y: my }, end],
    dragSegment: 1,
    bendAxis: "y",
    bend: effectiveBend,
  };
}

function distToSeg(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2));
  return Math.hypot(p.x - (a.x + t * abx), p.y - (a.y + t * aby));
}

/** What the pointer is on. Lines and ink win over the shapes they sit inside. */
export function elementAt(elements: Element[], p: { x: number; y: number }, tol = 6): Element | undefined {
  const shapes = elements.filter(isBox);
  const top = [...elements].reverse();
  return (
    top.find((el) => (isArrow(el) ? nearArrow(el, shapes, p, tol) : !isBox(el) && hitTest(el, p.x, p.y, tol))) ??
    top.find((el) => isBox(el) && hitTest(el, p.x, p.y, tol))
  );
}

/** Is the pointer near the arrow's draggable middle segment? */
export function nearArrowMiddle(arrow: Arrow, shapes: BoxShape[], p: { x: number; y: number }, tol = 8): boolean {
  const route = arrowRoute(arrow, shapes);
  return distToSeg(p, route.points[route.dragSegment], route.points[route.dragSegment + 1]) <= tol;
}

/** Hit-test the visible elbow path rather than its whole bounding box. */
export function nearArrow(arrow: Arrow, shapes: BoxShape[], p: { x: number; y: number }, tol = 10): boolean {
  const { points } = arrowRoute(arrow, shapes);
  return points.slice(0, -1).some((start, index) => distToSeg(p, start, points[index + 1]) <= tol);
}
