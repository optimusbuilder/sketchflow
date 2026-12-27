import { useStore } from "../store";

const ROWS: [string, string][] = [
  ["P T B A E V", "pencil, text, box, arrow, eraser, select"],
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
