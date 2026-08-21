export type ShapeKind =
  | "rect"
  | "rounded-rect"
  | "ellipse"
  | "diamond"
  | "triangle"
  | "triangle-down"
  | "star"
  | "parallelogram"
  | "trapezoid"
  | "pentagon"
  | "hexagon"
  | "octagon"
  | "cylinder"
  | "cloud"
  | "cross"
  | "bolt"
  | "heart"
  | "note"
  | "bubble"
  | "block-arrow";

export interface TextStyle {
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

export interface BoxShape {
  id: string;
  kind: ShapeKind;
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
  /** css color, or undefined for the default tint */
  fill?: string;
  /** label text */
  text?: string;
  /** text styling */
  textStyle?: TextStyle;
}

export interface Freehand {
  id: string;
  points: [number, number][];
  seed: number;
}

export interface Arrow {
  id: string;
  start: { x: number; y: number };
  end: { x: number; y: number };
  startShapeId?: string;
  endShapeId?: string;
  /** normalized attachment point within the source/target shape */
  startAnchor?: { x: number; y: number };
  endAnchor?: { x: number; y: number };
  label?: string;
  /** perpendicular offset of the elbow's middle segment */
  bend?: number;
  seed: number;
}

export type Element = BoxShape | Freehand | Arrow;

export function isBox(e: Element): e is BoxShape {
  return (e as BoxShape).kind !== undefined;
}
export function isFreehand(e: Element): e is Freehand {
  return (e as Freehand).points !== undefined;
}
export function isArrow(e: Element): e is Arrow {
  return (e as Arrow).start !== undefined && !isFreehand(e);
}
