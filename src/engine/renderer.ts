import rough from "roughjs/bin/rough";
import type { RoughSVG } from "roughjs/bin/svg";
import type { Arrow, BoxShape, Element, Freehand } from "./types";
import { isArrow, isBox } from "./types";
import { arrowRoute } from "./geometry";

const options = {
  roughness: 0.4,
  bowing: 0,
  stroke: "#2e3440",
  strokeWidth: 1.3,
  seed: 1,
};

export function renderScene(
  svg: SVGSVGElement,
  elements: Element[],
  selectedIds: string[],
  pan: { x: number; y: number } = { x: 0, y: 0 },
  zoom = 1
) {
  while (svg.firstChild) svg.removeChild(svg.firstChild);
  const rc: RoughSVG = rough.svg(svg);
  const world = document.createElementNS("http://www.w3.org/2000/svg", "g");
  world.setAttribute("transform", `translate(${pan.x},${pan.y}) scale(${zoom})`);
  svg.appendChild(world);

  const shapes = elements.filter(isBox);
  for (const el of elements) {
    let node: SVGElement | null = null;
    if (isBox(el)) node = renderShape(rc, el);
    else if (isArrow(el)) node = renderArrow(rc, el, shapes);
    else node = renderFreehand(rc, el as Freehand);
    if (node) world.appendChild(node);

    if (isBox(el) && el.text) world.appendChild(renderText(el));
    if (isArrow(el) && el.label) world.appendChild(renderArrowLabel(el, shapes));

    if (selectedIds.includes(el.id)) {
      const b = bboxOf(el);
      const sel = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      sel.setAttribute("x", String(b.x - 8));
      sel.setAttribute("y", String(b.y - 8));
      sel.setAttribute("width", String(b.w + 16));
      sel.setAttribute("height", String(b.h + 16));
      sel.setAttribute("fill", "none");
      sel.setAttribute("stroke", "#5e81ac");
      sel.setAttribute("stroke-dasharray", "6 4");
      sel.setAttribute("stroke-width", "1.5");
      world.appendChild(sel);
      // corner resize handles for box shapes
      if (isBox(el)) {
        for (const [hx, hy] of [
          [el.x, el.y],
          [el.x + el.w, el.y],
          [el.x, el.y + el.h],
          [el.x + el.w, el.y + el.h],
        ]) {
          const h = document.createElementNS("http://www.w3.org/2000/svg", "rect");
          h.setAttribute("x", String(hx - 5));
          h.setAttribute("y", String(hy - 5));
          h.setAttribute("width", "10");
          h.setAttribute("height", "10");
          h.setAttribute("fill", "#fff");
          h.setAttribute("stroke", "#5e81ac");
          h.setAttribute("stroke-width", "1.5");
          h.setAttribute("data-handle", `${hx === el.x ? "w" : "e"}${hy === el.y ? "n" : "s"}`);
          world.appendChild(h);
        }
      }
      if (isArrow(el)) {
        const route = arrowRoute(el, shapes);
        const a = route.points[route.dragSegment];
        const b = route.points[route.dragSegment + 1];
        const handle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        handle.setAttribute("cx", String((a.x + b.x) / 2));
        handle.setAttribute("cy", String((a.y + b.y) / 2));
        handle.setAttribute("r", "8");
        handle.setAttribute("fill", "#fff");
        handle.setAttribute("stroke", "#5e81ac");
        handle.setAttribute("stroke-width", "2");
        handle.setAttribute("data-arrow-bend", "true");
        world.appendChild(handle);
        for (const point of [route.points[0], route.points.at(-1)!]) {
          const endpoint = document.createElementNS("http://www.w3.org/2000/svg", "circle");
          endpoint.setAttribute("cx", String(point.x));
          endpoint.setAttribute("cy", String(point.y));
          endpoint.setAttribute("r", "6");
          endpoint.setAttribute("fill", "#fff");
          endpoint.setAttribute("stroke", "#5e81ac");
          endpoint.setAttribute("stroke-width", "2");
          world.appendChild(endpoint);
        }
      }
    }
  }
}

function renderArrowLabel(arrow: Arrow, shapes: BoxShape[]): SVGElement {
  const route = arrowRoute(arrow, shapes);
  const a = route.points[route.dragSegment];
  const b = route.points[route.dragSegment + 1];
  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  text.setAttribute("x", String((a.x + b.x) / 2));
  text.setAttribute("y", String((a.y + b.y) / 2 - 10));
  text.setAttribute("text-anchor", "middle");
  text.setAttribute("font-size", "14");
  text.setAttribute("font-family", "inherit");
  text.setAttribute("fill", "#2e3440");
  text.setAttribute("stroke", "#f4f1ea");
  text.setAttribute("stroke-width", "5");
  text.setAttribute("paint-order", "stroke");
  text.textContent = arrow.label ?? "";
  return text;
}

function bboxOf(el: Element) {
  if (isBox(el)) return { x: el.x, y: el.y, w: el.w, h: el.h };
  if (isArrow(el))
    return {
      x: Math.min(el.start.x, el.end.x),
      y: Math.min(el.start.y, el.end.y),
      w: Math.abs(el.end.x - el.start.x),
      h: Math.abs(el.end.y - el.start.y),
    };
  const pts = (el as Freehand).points;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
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
      const r = Math.min(16, w / 4, h / 4);
      return {
        tag: "path",
        d: `M${x + r},${y} L${x + w - r},${y} Q${x + w},${y} ${x + w},${y + r} L${x + w},${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} L${x + r},${y + h} Q${x},${y + h} ${x},${y + h - r} L${x},${y + r} Q${x},${y} ${x + r},${y} Z`,
      };
    }
    case "cylinder": {
      const ry = Math.min(h * 0.18, 20);
      return {
        tag: "path",
        d: `M${x},${y + ry} A${w / 2},${ry} 0 0 1 ${x + w},${y + ry} L${x + w},${y + h - ry} A${w / 2},${ry} 0 0 1 ${x},${y + h - ry} Z`,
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

function renderText(s: BoxShape): SVGElement {
  const NS = "http://www.w3.org/2000/svg";
  const text = document.createElementNS(NS, "text");
  const lines = (s.text ?? "").split("\n");
  const ts = s.textStyle ?? {};
  const lineH = (ts.fontSize ?? 14) * 1.3;
  text.setAttribute("x", String(s.x + s.w / 2));
  text.setAttribute("y", String(s.y + s.h / 2 - ((lines.length - 1) * lineH) / 2));
  text.setAttribute("text-anchor", "middle");
  text.setAttribute("dominant-baseline", "middle");
  text.setAttribute("font-size", String(ts.fontSize ?? 14));
  text.setAttribute("font-family", ts.fontFamily ?? "inherit");
  if (ts.bold) text.setAttribute("font-weight", "700");
  if (ts.italic) text.setAttribute("font-style", "italic");
  if (ts.underline) text.setAttribute("text-decoration", "underline");
  text.setAttribute("fill", "#2e3440");
  text.style.pointerEvents = "none";
  lines.forEach((line, i) => {
    const tspan = document.createElementNS(NS, "tspan");
    tspan.setAttribute("x", String(s.x + s.w / 2));
    if (i > 0) tspan.setAttribute("dy", String(lineH));
    tspan.textContent = line;
    text.appendChild(tspan);
  });
  return text;
}

function renderShape(_rc: RoughSVG, s: BoxShape): SVGElement {
  // recognized shapes render as crisp, "printed" vector geometry
  const NS = "http://www.w3.org/2000/svg";
  const g = shapeGeometry(s);
  let el: SVGElement;
  if (g.tag === "ellipse") {
    el = document.createElementNS(NS, "ellipse");
    el.setAttribute("cx", String(g.cx));
    el.setAttribute("cy", String(g.cy));
    el.setAttribute("rx", String(g.rx));
    el.setAttribute("ry", String(g.ry));
  } else if (g.tag === "path") {
    el = document.createElementNS(NS, "path");
    el.setAttribute("d", g.d!);
  } else {
    el = document.createElementNS(NS, "polygon");
    el.setAttribute("points", g.points!.map((p) => p.join(",")).join(" "));
  }
  el.setAttribute("fill", s.fill ?? "rgba(94,129,172,0.10)");
  el.setAttribute("stroke", "#2e3440");
  el.setAttribute("stroke-width", "1.5");
  el.setAttribute("stroke-linejoin", "round");
  return el;
}

function renderArrow(rc: RoughSVG, a: Arrow, shapes: BoxShape[]): SVGElement {
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  const route = arrowRoute(a, shapes);
  const pts = route.points;
  for (let i = 0; i < pts.length - 1; i++) {
    g.appendChild(
      rc.line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, { ...options, seed: a.seed })
    );
  }
  // arrowhead aligned with the final segment
  const prev = pts[pts.length - 2];
  const end = pts[pts.length - 1];
  const ang = Math.atan2(end.y - prev.y, end.x - prev.x);
  const hl = 12;
  for (const spread of [Math.PI - 0.45, Math.PI + 0.45]) {
    g.appendChild(
      rc.line(end.x, end.y, end.x + hl * Math.cos(ang + spread), end.y + hl * Math.sin(ang + spread), {
        ...options,
        seed: a.seed,
      })
    );
  }
  return g;
}

function renderFreehand(_rc: RoughSVG, f: Freehand): SVGElement {
  // smooth the raw stroke with Chaikin's corner-cutting for a cleaner line
  let pts = f.points;
  for (let pass = 0; pass < 2; pass++) {
    const next: [number, number][] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      next.push([0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by]);
      next.push([0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by]);
    }
    pts = next;
  }
  const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  path.setAttribute("fill", "none");
  path.setAttribute("stroke", "#2e3440");
  path.setAttribute("stroke-width", "1.3");
  path.setAttribute("stroke-linecap", "round");
  return path;
}
