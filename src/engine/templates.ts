import type { BoxShape, Element } from "./types";
import { genId, genSeed } from "../store";

export interface Template {
  id: string;
  name: string;
  description: string;
  build: () => Element[];
}

interface BoxSpec {
  kind: BoxShape["kind"];
  x: number;
  y: number;
  w?: number;
  h?: number;
  fill?: string;
  text?: string;
}

function box(spec: BoxSpec): BoxShape {
  return {
    id: genId(),
    kind: spec.kind,
    x: spec.x,
    y: spec.y,
    w: spec.w ?? 180,
    h: spec.h ?? (spec.kind === "ellipse" ? 110 : 90),
    seed: genSeed(),
    fill: spec.fill,
    text: spec.text,
    textStyle: { fontSize: 16 },
  };
}

function arrow(from: BoxShape, to: BoxShape, label?: string) {
  return {
    id: genId(),
    start: { x: from.x + from.w / 2, y: from.y + from.h / 2 },
    end: { x: to.x + to.w / 2, y: to.y + to.h / 2 },
    startShapeId: from.id,
    endShapeId: to.id,
    label,
    seed: genSeed(),
  };
}

const GREEN = "#a3be8c";
const YELLOW = "#ebcb8b";
const BLUE = "#88c0d0";
const RED = "#bf616a";
const PURPLE = "#b48ead";

export const TEMPLATES: Template[] = [
  {
    id: "flowchart",
    name: "Flowchart",
    description: "Start → decision → two outcomes",
    build: () => {
      const start = box({ kind: "rounded-rect", x: 80, y: 200, fill: GREEN, text: "start", h: 80 });
      const decide = box({ kind: "diamond", x: 360, y: 170, w: 170, h: 140, fill: YELLOW, text: "ok?" });
      const yes = box({ kind: "ellipse", x: 660, y: 90, fill: BLUE, text: "yes path" });
      const no = box({ kind: "ellipse", x: 660, y: 260, fill: RED, text: "no path" });
      const end = box({ kind: "rounded-rect", x: 950, y: 175, fill: GREEN, text: "done", h: 80 });
      return [start, decide, yes, no, end, arrow(start, decide), arrow(decide, yes, "yes"), arrow(decide, no, "no"), arrow(yes, end)];
    },
  },
  {
    id: "architecture",
    name: "Architecture",
    description: "Client → API → database & cache",
    build: () => {
      const client = box({ kind: "rect", x: 70, y: 210, text: "client", fill: PURPLE });
      const api = box({ kind: "rect", x: 400, y: 210, text: "API server", fill: BLUE });
      const db = box({ kind: "cylinder", x: 740, y: 100, w: 190, h: 150, text: "database", fill: YELLOW });
      const cache = box({ kind: "cylinder", x: 740, y: 330, w: 190, h: 150, text: "cache", fill: RED });
      const lb = box({ kind: "hexagon", x: -40, y: 225, w: 130, h: 70, text: "lb" });
      return [client, api, db, cache, lb, arrow(lb, client), arrow(client, api), arrow(api, db), arrow(api, cache)];
    },
  },
  {
    id: "journey",
    name: "User journey",
    description: "Five-step horizontal timeline",
    build: () => {
      const steps: Array<[string, string]> = [
        ["discover", GREEN],
        ["signup", YELLOW],
        ["first use", BLUE],
        ["aha moment", PURPLE],
        ["advocate", "#d08770"],
      ];
      const shapes = steps.map(([text, fill], index) =>
        box({ kind: "rounded-rect", x: 70 + index * 240, y: 220, w: 170, h: 90, fill, text })
      );
      const arrows = shapes.slice(0, -1).map((shape, index) => arrow(shape, shapes[index + 1]));
      return [...shapes, ...arrows];
    },
  },
  {
    id: "blank",
    name: "Blank",
    description: "Empty canvas",
    build: () => [],
  },
];
