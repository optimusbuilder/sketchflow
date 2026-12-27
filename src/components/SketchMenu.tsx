import { useEffect, useRef, useState } from "react";
import { useStore } from "../store";
import { keepFocusOnCanvas } from "./focus";
import { TEMPLATES } from "../engine/templates";
import { copyPNG, exportPNG, exportSVG } from "../engine/exporter";

export default function SketchMenu() {
  const docs = useStore((s) => s.docs);
  const activeDocId = useStore((s) => s.activeDocId);
  const empty = useStore((s) => s.elements.length === 0);
  const { switchDoc, createDoc, renameDoc, deleteDoc, saveToFile, loadFromFile } = useStore.getState();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = docs.find((d) => d.id === activeDocId)!;

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape);
    };
  }, [open]);

  const run = (action: () => unknown) => async () => {
    setOpen(false);
    try {
      await action();
    } catch (error) {
      window.alert(`That didn't work: ${(error as Error).message}`);
    }
  };
  const all = () => useStore.getState().elements;

  return (
    <div className="menu" ref={ref}>
      <div className="menu-bar">
        <button aria-label="All sketches" aria-expanded={open} title="All sketches" onMouseDown={keepFocusOnCanvas} onClick={() => setOpen(!open)}>☰</button>
        <input
          key={`${active.id}:${active.name}`}
          className="sketch-name"
          aria-label="Sketch name"
          defaultValue={active.name}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== active.name) renameDoc(active.id, name); else e.target.value = active.name; }}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur(); }}
        />
        <button aria-label="New sketch" title="New sketch" onMouseDown={keepFocusOnCanvas} onClick={() => { setOpen(false); createDoc(); }}>+</button>
      </div>
      {open && (
        <div className="menu-panel">
          <div className="sketches">
            {[...docs].reverse().map((d) => (
              <div key={d.id} className={d.id === activeDocId ? "current" : ""}>
                <button onClick={run(() => switchDoc(d.id))}>{d.name}</button>
                <button aria-label={`Delete ${d.name}`} title="Delete" onClick={() => { if (window.confirm(`Delete "${d.name}"? This cannot be undone.`)) deleteDoc(d.id); }}>×</button>
              </div>
            ))}
          </div>
          <hr />
          <button disabled={empty} onClick={run(() => copyPNG(all(), all()))}>Copy as image <kbd>⇧⌥C</kbd></button>
          <button disabled={empty} onClick={run(() => exportPNG(all(), active.name))}>Export PNG</button>
          <button disabled={empty} onClick={run(() => exportSVG(all(), active.name))}>Export SVG</button>
          <hr />
          <button onClick={run(saveToFile)}>Save to file</button>
          <label>
            Open file
            <input type="file" accept=".json,application/json" onChange={(e) => { const file = e.target.files?.[0]; if (file) loadFromFile(file); setOpen(false); }} />
          </label>
          <details>
            <summary>New from template</summary>
            {TEMPLATES.map((t) => <button key={t.id} title={t.description} onClick={run(() => createDoc(t.build()))}>{t.name}</button>)}
          </details>
        </div>
      )}
    </div>
  );
}
