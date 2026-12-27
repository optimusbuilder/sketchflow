export type ShapeKind =
  /** bare text, no outline */
  | "text"
  /** a row, column or grid of cells, read from the text */
  | "array"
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
  /** css color, or undefined for no fill */
  fill?: string;
  /** outline and text color, or undefined for the default ink */
  stroke?: string;
  /** arrays only: leave out the index numbers */
  hideIndex?: boolean;
  /** label text */
  text?: string;
  /** text styling */
  textStyle?: TextStyle;
}

/** x, y, and pen pressure when the device reports it */
export type InkPoint = [number, number, number?];

export interface Freehand {
  id: string;
  points: InkPoint[];
  stroke?: string;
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
  stroke?: string;
  /** "straight" for a plain line; undefined for the older elbow routing */
  style?: "straight";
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
