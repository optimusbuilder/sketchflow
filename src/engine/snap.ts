import type { Arrow, BoxShape, Element, InkPoint } from "./types";
import { anchorForPoint, shapeAt } from "./geometry";
import { recognize } from "./recognize";
import { genId, genSeed } from "../store";

/**
 * Turn a held pencil stroke into the shape it resembles: a straight line becomes
 * an arrow (attached to whatever it touches), a closed loop becomes a shape.
 */
export function snapStroke(points: InkPoint[], shapes: BoxShape[]): Element | null {
  const pts = points.map(([x, y]) => ({ x, y }));
  const start = pts[0];
  const end = pts[pts.length - 1];
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  const chord = Math.hypot(end.x - start.x, end.y - start.y);

  if (chord > 40 && chord / length > 0.93) {
    const from = shapeAt(shapes, start.x, start.y, 16);
    const to = shapeAt(shapes, end.x, end.y, 16);
    const joined = from?.id === to?.id ? undefined : to;
    return {
      id: genId(), start, end, style: "straight", seed: genSeed(),
      startShapeId: from?.id,
      // a line starting deep inside a box should leave from its edge, so only edge touches are pinned
      startAnchor: from && nearEdge(from, start) ? anchorForPoint(from, start) : undefined,
      endShapeId: joined?.id,
      endAnchor: joined && nearEdge(joined, end) ? anchorForPoint(joined, end) : undefined,
    } satisfies Arrow;
  }

  const found = recognize(pts);
  if (found.kind === "freehand") return null;
  return { id: genId(), kind: found.kind === "rect" ? "rounded-rect" : found.kind, ...found.box, seed: genSeed(), textStyle: { fontSize: 24 } };
}

function nearEdge(s: BoxShape, p: { x: number; y: number }) {
  return Math.min(Math.abs(p.x - s.x), Math.abs(p.x - s.x - s.w), Math.abs(p.y - s.y), Math.abs(p.y - s.y - s.h)) <= 16;
}
