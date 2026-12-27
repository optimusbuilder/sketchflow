import type { BoxShape } from "./types";

/** An array nobody has typed into yet still looks like one. */
const BLANK = [["", "", "", ""]];

/**
 * The cells an array's text describes: a line per row, split on commas, or on
 * spaces when there are no commas. "1,,3" leaves the middle cell empty.
 */
export function arrayCells(text = ""): string[][] {
  if (!text.trim()) return BLANK;
  const split = text.includes(",") ? /,/ : /[ \t]+/;
  const rows = text.trimEnd().split("\n").map((row) => row.trim().split(split).map((cell) => cell.trim()));
  const columns = Math.max(...rows.map((row) => row.length));
  return rows.map((row) => [...row, ...Array<string>(columns - row.length).fill("")]);
}

/** Swap rows and columns, so a row becomes a column. */
export function turnArray(s: BoxShape): BoxShape {
  const cells = arrayCells(s.text);
  // a lone column has no commas, so keep spaces inside a value from splitting it
  const turned = cells[0].map((_, column) => cells.map((row) => row[column].replace(/ /g, "\u00a0")).join(", "));
  return { ...s, text: turned.join("\n") };
}

/** Where a point on an array's edge belongs after its cells change, so an arrow keeps pointing at the same cell. */
export function followCell(anchor: { x: number; y: number }, before: BoxShape, after: BoxShape) {
  const [a, b] = [arrayCells(before.text), arrayCells(after.text)];
  // 0 and 1 are the outer edges, which stay put
  const move = (at: number, from: number, to: number) => (at <= 0.001 || at >= 0.999 ? at : Math.min(1 - 0.5 / to, (at * from) / to));
  return { x: move(anchor.x, a[0].length, b[0].length), y: move(anchor.y, a.length, b.length) };
}
