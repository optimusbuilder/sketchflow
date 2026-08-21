import type { ShapeKind } from "./types";

interface Pt {
  x: number;
  y: number;
}

function dist(a: Pt, b: Pt) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Resample stroke to evenly-spaced points so fast/slow drawing doesn't skew analysis. */
export function resample(pts: Pt[], n = 64): Pt[] {
  if (pts.length < 2) return pts;
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += dist(pts[i - 1], pts[i]);
  if (total === 0) return [pts[0]];
  const step = total / (n - 1);
  const out: Pt[] = [pts[0]];
  let acc = 0;
  let prev = pts[0];
  for (let i = 1; i < pts.length; ) {
    const d = dist(prev, pts[i]);
    if (acc + d >= step) {
      const t = (step - acc) / d;
      const np = { x: prev.x + t * (pts[i].x - prev.x), y: prev.y + t * (pts[i].y - prev.y) };
      out.push(np);
      prev = np;
      acc = 0;
    } else {
      acc += d;
      prev = pts[i];
      i++;
    }
  }
  while (out.length < n) out.push(pts[pts.length - 1]);
  return out.slice(0, n);
}

function bboxOf(pts: Pt[]) {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

function polygonArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}

/** Count sharp direction changes using a windowed heading, robust to jitter. */
function countCorners(pts: Pt[], angleThreshold = 0.7): number {
  const W = 4; // look this many resampled points ahead/behind
  const headings: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[(i - W + pts.length) % pts.length];
    const b = pts[(i + W) % pts.length];
    headings.push(Math.atan2(b.y - a.y, b.x - a.x));
  }
  const turns: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    let t = Math.abs(headings[(i + 1) % pts.length] - headings[i]);
    if (t > Math.PI) t = 2 * Math.PI - t;
    turns.push(t);
  }
  // peak-pick: local maxima above threshold, separated by at least 5 samples
  let corners = 0;
  let lastCorner = -10;
  for (let i = 0; i < pts.length; i++) {
    if (
      turns[i] > angleThreshold &&
      turns[i] >= turns[(i - 1 + pts.length) % pts.length] &&
      turns[i] >= turns[(i + 1) % pts.length] &&
      i - lastCorner >= 5
    ) {
      corners++;
      lastCorner = i;
    }
  }
  return corners;
}

export interface Recognition {
  kind: ShapeKind | "freehand";
  box: { x: number; y: number; w: number; h: number };
  confidence: number;
}

export function recognize(rawPts: Pt[]): Recognition {
  const box = bboxOf(rawPts);
  const diag = Math.hypot(box.w, box.h);

  if (diag < 30 || rawPts.length < 8) {
    return { kind: "freehand", box, confidence: 0 };
  }

  // People rarely land exactly on their starting point. Accept a visibly
  // near-closed loop, then close it for analysis so the final tiny gap does
  // not ruin the boundary comparison.
  const closed = dist(rawPts[0], rawPts[rawPts.length - 1]) < Math.max(30, diag * 0.65);
  if (!closed) return { kind: "freehand", box, confidence: 0 };

  const pts = resample([...rawPts, rawPts[0]], 64);
  const corners = countCorners(pts);

  // Compare the whole stroke to each primitive's ideal boundary. The old
  // area-only heuristic happily called arbitrary closed doodles an ellipse.
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const nx = (p: Pt) => (p.x - cx) / Math.max(box.w / 2, 1);
  const ny = (p: Pt) => (p.y - cy) / Math.max(box.h / 2, 1);
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const closeness = (error: number, tolerance: number) => Math.max(0, 1 - error / tolerance);

  const rectError = mean(
    pts.map((p) => Math.min(Math.abs(Math.abs(nx(p)) - 1), Math.abs(Math.abs(ny(p)) - 1)))
  );
  const ellipseError = mean(pts.map((p) => Math.abs(Math.hypot(nx(p), ny(p)) - 1)));
  const diamondError = mean(pts.map((p) => Math.abs(Math.abs(nx(p)) + Math.abs(ny(p)) - 1)));
  const ratio = polygonArea(pts) / Math.max(box.w * box.h, 1);

  const candidates: Array<{ kind: ShapeKind; confidence: number }> = [
    { kind: "rect", confidence: closeness(rectError, 0.18) * (corners >= 3 ? 1 : 0.72) },
    { kind: "ellipse", confidence: closeness(ellipseError, 0.22) * closeness(Math.abs(ratio - Math.PI / 4), 0.2) },
    { kind: "diamond", confidence: closeness(diamondError, 0.2) * (corners >= 3 ? 1 : 0.72) },
  ];

  // Triangles do not have a convenient radial boundary test, so use area plus
  // the robust corner count and demand a higher score before suggesting one.
  if (corners >= 2 && corners <= 4) {
    candidates.push({ kind: "triangle", confidence: closeness(Math.abs(ratio - 0.5), 0.16) * 0.86 });
  }

  if (corners >= 7 && ratio < 0.45) {
    candidates.push({ kind: "star", confidence: Math.min(0.9, 0.55 + corners * 0.04) });
  }

  const best = candidates.sort((a, b) => b.confidence - a.confidence)[0];
  // A suggestion is deliberately conservative. Anything uncertain remains ink.
  // The confirmation prompt protects against an imperfect guess, so favor a
  // helpful proposal over rejecting a recognizably rough primitive.
  if (!best || best.confidence < 0.5) return { kind: "freehand", box, confidence: best?.confidence ?? 0 };
  return { kind: best.kind, box, confidence: best.confidence };
}
