import type { ReactNode } from "react";
import { useStore, type Tool } from "../store";
import { turnArray } from "../engine/array";
import { INK, fitToText, fontSizeOf } from "../engine/text";
import { keepFocusOnCanvas } from "./focus";
import type { ShapeKind } from "../engine/types";
import { isArrow, isBox } from "../engine/types";

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths}
  </svg>
);

const TOOLS: { id: Tool; label: string; key: string; icon: ReactNode }[] = [
  { id: "pen", label: "Pencil", key: "P", icon: icon(<path d="M4 20l1-5L16 4l4 4L9 19z M13.5 6.5l4 4" />) },
  { id: "text", label: "Text", key: "T", icon: icon(<path d="M5 7V5h14v2 M12 5v14 M9 19h6" />) },
  { id: "box", label: "Box", key: "B", icon: icon(<rect x="3.5" y="6" width="17" height="12" rx="3" />) },
  { id: "array", label: "Array", key: "R", icon: icon(<path d="M2.5 8h19v8h-19z M8.8 8v8 M15.2 8v8" />) },
  { id: "arrow", label: "Arrow", key: "A", icon: icon(<path d="M5 19L19 5 M10 5h9v9" />) },
  { id: "eraser", label: "Eraser", key: "E", icon: icon(<path d="M8 19l-4-4a1.5 1.5 0 010-2L13 4a1.5 1.5 0 012 0l5 5a1.5 1.5 0 010 2l-8 8z M9 8.5l7 7 M8 19h12" />) },
  { id: "select", label: "Select", key: "V", icon: icon(<path d="M5 4l14 7-6 2-2 6z" />) },
];

const INKS: { label: string; value: string | undefined }[] = [
  { label: "Pencil", value: undefined },
  { label: "Red", value: "#c9433f" },
  { label: "Blue", value: "#2f6fc1" },
  { label: "Green", value: "#2f8a55" },
];

const KINDS: { kind: ShapeKind; label: string; icon: ReactNode }[] = [
  { kind: "rounded-rect", label: "Box", icon: icon(<rect x="4" y="6" width="16" height="12" rx="3" />) },
  { kind: "ellipse", label: "Oval", icon: icon(<ellipse cx="12" cy="12" rx="8.5" ry="6" />) },
  { kind: "diamond", label: "Diamond", icon: icon(<path d="M12 4l8 8-8 8-8-8z" />) },
  { kind: "cylinder", label: "Database", icon: icon(<path d="M5 7c0-4 14-4 14 0v10c0 4-14 4-14 0z M5 7c0 4 14 4 14 0" />) },
];

const SIZES = [
  { label: "S", value: 18 },
  { label: "M", value: 24 },
  { label: "L", value: 36 },
];

export default function Toolbar() {
  const tool = useStore((s) => s.tool);
  const ink = useStore((s) => s.ink);
  const setTool = useStore((s) => s.setTool);
  const setInk = useStore((s) => s.setInk);
  const undo = useStore((s) => s.undo);
  const canUndo = useStore((s) => s.history.length > 0);

  return (
    <div className="toolbar" role="toolbar" aria-label="Drawing tools" onMouseDown={keepFocusOnCanvas}>
      {TOOLS.map((t) => (
        <button key={t.id} className={tool === t.id ? "active" : ""} aria-pressed={tool === t.id} aria-label={t.label} title={`${t.label} — ${t.key}`} onClick={() => setTool(t.id)}>
          {t.icon}
        </button>
      ))}
      <i />
      {INKS.map((c) => (
        <button key={c.label} className={`ink${ink === c.value ? " active" : ""}`} aria-pressed={ink === c.value} aria-label={`${c.label} ink`} title={c.label} onClick={() => setInk(c.value)}>
          <span style={{ background: c.value ?? INK }} />
        </button>
      ))}
      <i />
      <button aria-label="Undo" title="Undo — ⌘Z" disabled={!canUndo} onClick={undo}>
        {icon(<path d="M9 7L4 12l5 5 M4 12h10a5 5 0 010 10h-2" transform="translate(0 -3)" />)}
      </button>
    </div>
  );
}

/** Only what applies to the current selection, only while there is one. */
export function SelectionBar() {
  const elements = useStore((s) => s.elements);
  const selectedIds = useStore((s) => s.selectedIds);
  const editingId = useStore((s) => s.editingId);
  const { restyleSelected, updateArrows, updateArrays, arrangeSelected, beginEdit, remove } = useStore.getState();
  const selected = elements.filter((e) => selectedIds.includes(e.id));
  if (!selected.length || editingId) return null;

  const boxes = selected.filter(isBox);
  const arrows = selected.filter(isArrow);
  const outlined = boxes.filter((b) => b.kind !== "text" && b.kind !== "array");
  const arrays = boxes.filter((b) => b.kind === "array");
  const lined = selected.length - arrows.length;

  return (
    <div className="toolbar selection-bar" role="toolbar" aria-label="Selection" onMouseDown={keepFocusOnCanvas}>
      {outlined.length > 0 && KINDS.map((k) => (
        <button key={k.kind} className={outlined.every((b) => b.kind === k.kind) ? "active" : ""} aria-label={k.label} title={k.label} onClick={() => restyleSelected({ kind: k.kind })}>
          {k.icon}
        </button>
      ))}
      {boxes.length > 0 && SIZES.map((s) => (
        <button key={s.value} className={boxes.every((b) => fontSizeOf(b.textStyle) === s.value) ? "active" : ""} aria-label={`Text size ${s.label}`} title={`Text size ${s.label}`} onClick={() => restyleSelected({ fontSize: s.value })}>
          {s.label}
        </button>
      ))}
      {arrays.length > 0 && (
        <>
          <button className={arrays.every((a) => !a.hideIndex) ? "active" : ""} title="Show index numbers" onClick={() => { const shown = arrays.every((a) => !a.hideIndex); updateArrays((a) => ({ ...a, hideIndex: shown })); }}>Index</button>
          <button title="Swap rows and columns" onClick={() => updateArrays((a) => fitToText(turnArray(a)))}>Turn</button>
        </>
      )}
      {arrows.length > 0 && (
        <>
          <button
            onClick={() => updateArrows((a) => ({ ...a, bend: undefined, start: a.end, end: a.start, startShapeId: a.endShapeId, endShapeId: a.startShapeId, startAnchor: a.endAnchor, endAnchor: a.startAnchor }))}
          >
            Flip
          </button>
          <button onClick={() => { const straight = arrows.every((a) => a.style === "straight"); updateArrows((a) => ({ ...a, bend: undefined, style: straight ? undefined : "straight" })); }}>
            {arrows.every((a) => a.style === "straight") ? "Elbow" : "Straight"}
          </button>
        </>
      )}
      {lined > 1 && (
        <>
          <button title="Line up in a row" onClick={() => arrangeSelected("middle")}>Row</button>
          <button title="Line up in a column" onClick={() => arrangeSelected("center")}>Column</button>
        </>
      )}
      {lined > 2 && (
        <>
          <button title="Even gaps, left to right" onClick={() => arrangeSelected("distribute-x")}>Space ↔</button>
          <button title="Even gaps, top to bottom" onClick={() => arrangeSelected("distribute-y")}>Space ↕</button>
        </>
      )}
      {selected.length === 1 && (boxes.length === 1 || arrows.length === 1) && <button onClick={() => beginEdit(selected[0].id)}>{arrays.length ? "Values" : "Label"}</button>}
      <button onClick={() => remove(selectedIds)}>Delete</button>
    </div>
  );
}
