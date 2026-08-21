import { useState, useRef, useEffect } from "react";
import { useStore } from "../store";

export default function DocBar() {
  const docs = useStore((s) => s.docs);
  const activeDocId = useStore((s) => s.activeDocId);
  const switchDoc = useStore((s) => s.switchDoc);
  const createDoc = useStore((s) => s.createDoc);
  const renameDoc = useStore((s) => s.renameDoc);
  const deleteDoc = useStore((s) => s.deleteDoc);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renamingId) inputRef.current?.select();
  }, [renamingId]);

  const commitRename = (id: string) => {
    const name = inputRef.current?.value.trim();
    if (name) renameDoc(id, name);
    setRenamingId(null);
  };

  return (
    <div className="docbar">
      {docs.map((d) => (
        <div key={d.id} className={`doc-tab${d.id === activeDocId ? " active" : ""}`}>
          {renamingId === d.id ? (
            <input
              ref={inputRef}
              defaultValue={d.name}
              onBlur={() => commitRename(d.id)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") commitRename(d.id);
                if (e.key === "Escape") setRenamingId(null);
              }}
            />
          ) : (
            <button
              className="doc-name"
              onClick={() => switchDoc(d.id)}
              onDoubleClick={() => setRenamingId(d.id)}
              title={`${d.name} — double-click to rename`}
            >
              {d.name}
            </button>
          )}
          <button
            className="doc-close"
            title="Delete sketch"
            onClick={() => {
              if (window.confirm(`Delete "${d.name}"? This cannot be undone.`)) deleteDoc(d.id);
            }}
          >
            ×
          </button>
        </div>
      ))}
      <button className="doc-add" onClick={createDoc} title="New sketch">
        +
      </button>
    </div>
  );
}
