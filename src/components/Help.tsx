import { useStore } from "../store";

const ROWS: [string, string][] = [
  ["B", "new box at the cursor; just start typing (or click to place it elsewhere)"],
  ["C", "new database cylinder, the same way"],
  ["R", "new array: type 3, 7, 1, 9 (Tab for the next cell, ⇧Enter for another row)"],
  ["T", "new text at the cursor"],
  ["P A E V", "pencil, arrow, eraser, select"],
  ["click a box", "selects it, even with the pencil; double-click edits its label"],
  ["hold still", "at the end of a pencil line: loop → shape, line → arrow"],
  ["⌘ + ←↑↓→", "new box joined to the selected one (add ⇧ to point the arrow back)"],
  ["Tab", "another box like the last one"],
  ["Enter", "edit the label; Enter again when done"],
  ["double-click", "write anywhere (in select)"],
  ["⌘V", "drop copied text on the page as a note"],
  ["space + drag", "move around; pinch or ⌘ + scroll to zoom, ⇧1 to fit"],
  ["⇧⌥C", "copy the drawing (or selection) as an image"],
  ["⌘Z  ⇧⌘Z", "undo, redo"],
];

export default function Help() {
  const saveFailed = useStore((s) => s.saveFailed);
  return (
    <>
      {saveFailed && <div className="save-failed" role="alert">Browser storage is full, so recent changes aren't saved. Use Save to file, then delete old sketches.</div>}
      <details className="help">
        <summary aria-label="Shortcuts" title="Shortcuts">?</summary>
        <dl>{ROWS.map(([key, what]) => <div key={key}><dt>{key}</dt><dd>{what}</dd></div>)}</dl>
      </details>
    </>
  );
}
