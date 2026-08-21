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
}

export function recognize(rawPts: Pt[]): Recognition {
  const box = bboxOf(rawPts);
  const diag = Math.hypot(box.w, box.h);

  if (diag < 30 || rawPts.length < 8) {
    return { kind: "freehand", box };
  }

  // closure: endpoints near each other relative to size
  const closed = dist(rawPts[0], rawPts[rawPts.length - 1]) < Math.max(24, diag * 0.3);
  if (!closed) return { kind: "freehand", box };

  const pts = resample(rawPts, 64);

  // rectangularity: how much of the bounding box does the shape fill?
  // rect ≈ 1.0, ellipse ≈ π/4 ≈ 0.79, diamond/triangle ≈ 0.5
  const ratio = polygonArea(pts) / Math.max(box.w * box.h, 1);

  if (ratio > 0.82) return { kind: "rect", box };
  if (ratio > 0.62) return { kind: "ellipse", box };

  // low fill ratio: triangle (3 corners) vs diamond (4)
  const corners = countCorners(pts);
  if (ratio > 0.38) {
    if (corners <= 3) return { kind: "triangle", box };
    return { kind: "diamond", box };
  }

  // very low ratio: star or scribble
  if (corners >= 7) return { kind: "star", box };
  return { kind: "ellipse", box };
}
