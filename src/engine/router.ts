// Obstacle-aware orthogonal routing via sparse-grid A*.
// Given a start/end point and the shapes to avoid, returns a list of elbow
// points. Only used when the direct route would cut through something.

import type { BoxShape } from "./types";

const GAP = 24; // clearance between wires and shape edges
const MAX_EXPANSIONS = 4000;

interface Node {
  x: number;
  y: number;
  g: number;
  f: number;
  parent: Node | null;
}

/** Candidate bend coordinates: shape borders ± gap, plus start/end rows/cols. */
function candidateLines(shapes: BoxShape[], skipA?: string, skipB?: string): { xs: number[]; ys: number[] } {
  const xs = new Set<number>();
  const ys = new Set<number>();
  for (const s of shapes) {
    if (s.id === skipA || s.id === skipB) continue;
    xs.add(s.x - GAP);
    xs.add(s.x + s.w + GAP);
    ys.add(s.y - GAP);
    ys.add(s.y + s.h + GAP);
  }
  return { xs: [...xs].sort((a, b) => a - b), ys: [...ys].sort((a, b) => a - b) };
}

/**
 * Orthogonal A* on the implicit grid formed by candidate lines.
 * Returns intermediate points (excluding start/end), or null when no route
 * exists within the expansion budget.
 */
export function findRoute(
  start: { x: number; y: number },
  end: { x: number; y: number },
  shapes: BoxShape[],
  opts: { skipFromId?: string; skipToId?: string; preferBendY?: number }
): { x: number; y: number }[] | null {
  const { xs, ys } = candidateLines(shapes, opts.skipFromId, opts.skipToId);
  // The endpoints themselves must be reachable grid points
  const gridXs = [...new Set([start.x, end.x, ...xs])].sort((a, b) => a - b);
  const gridYs = [...new Set([start.y, end.y, ...ys])].sort((a, b) => a - b);

  const key = (xi: number, yi: number) => yi * gridXs.length + xi;
  const open: Node[] = [];
  const best = new Map<number, number>();

  const h = (x: number, y: number) => Math.abs(x - end.x) + Math.abs(y - end.y);

  const startNode: Node = { x: start.x, y: start.y, g: 0, f: h(start.x, start.y), parent: null };
  open.push(startNode);
  best.set(key(gridXs.indexOf(start.x), gridYs.indexOf(start.y)), 0);

  let expansions = 0;
  while (open.length) {
    if (++expansions > MAX_EXPANSIONS) return null;
    // pop lowest f
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const current = open.splice(bi, 1)[0];

    if (Math.abs(current.x - end.x) < 0.5 && Math.abs(current.y - end.y) < 0.5) {
      // reconstruct
      const points: { x: number; y: number }[] = [];
      let node: Node | null = current;
      while (node) {
        points.unshift({ x: node.x, y: node.y });
        node = node.parent;
      }
      return simplify(points.slice(1, -1));
    }

    const neighbors: Node[] = [];
    // move along the same row to every other grid column, and along the same column
    const xi = nearestIndex(gridXs, current.x);
    const yi = nearestIndex(gridYs, current.y);

    for (let nx = 0; nx < gridXs.length; nx++) {
      if (nx === xi) continue;
      neighbors.push(makeNeighbor(current, gridXs[nx], current.y));
    }
    for (let ny = 0; ny < gridYs.length; ny++) {
      if (ny === yi) continue;
      neighbors.push(makeNeighbor(current, current.x, gridYs[ny]));
    }

    for (const next of neighbors) {
      // segment must not pass through any obstacle (check midpoints densely)
      if (!segmentClear(current.x, current.y, next.x, next.y, shapes, opts)) continue;

      const nxi = nearestIndex(gridXs, next.x);
      const nyi = nearestIndex(gridYs, next.y);
      const k = key(nxi, nyi);
      const g = current.g + Math.abs(next.x - current.x) + Math.abs(next.y - current.y);
      // slight preference for staying near the user's manual bend height
      let tie = 0;
      if (opts.preferBendY !== undefined && Math.abs(next.y - opts.preferBendY) < 1e6) {
        tie = Math.abs(next.y - opts.preferBendY) * 0.01;
      }
      const f = g + h(next.x, next.y) + tie;
      if (best.has(k) && (best.get(k) as number) <= g) continue;
      best.set(k, g);
      open.push({ ...next, g, f, parent: current });
    }
  }
  return null;
}

function makeNeighbor(from: Node, x: number, y: number): Node {
  return { x, y, g: 0, f: 0, parent: from };
}

function nearestIndex(arr: number[], value: number): number {
  let bestI = 0;
  let bestD = Infinity;
  for (let i = 0; i < arr.length; i++) {
    const d = Math.abs(arr[i] - value);
    if (d < bestD) {
      bestD = d;
      bestI = i;
    }
  }
  return bestI;
}

function segmentClear(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  shapes: BoxShape[],
  opts: { skipFromId?: string; skipToId?: string }
): boolean {
  const steps = Math.max(2, Math.floor(Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)) / (GAP / 2)));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    for (const s of shapes) {
      if (s.id === opts.skipFromId || s.id === opts.skipToId) continue;
      if (
        x > s.x - GAP && x < s.x + s.w + GAP &&
        y > s.y - GAP && y < s.y + s.h + GAP
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Merge collinear segments so we only keep real elbows. */
function simplify(points: { x: number; y: number }[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    const prev = out[out.length - 2];
    if (last && prev && ((last.x === p.x && prev.x === last.x) || (last.y === p.y && prev.y === last.y))) {
      out.pop();
    }
    out.push(p);
  }
  return out;
}
