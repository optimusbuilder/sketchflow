import { useStore } from "../store";
import type { ShapeKind } from "../engine/types";

const TOOLS = [
  { id: "select", label: "Select", key: "V" },
  { id: "draw", label: "Sketch", key: "D" },
  { id: "arrow", label: "Arrow", key: "A" },
] as const;

const SHAPES: { kind: ShapeKind; label: string }[] = [
  { kind: "rect", label: "▭" },
  { kind: "rounded-rect", label: "▢" },
  { kind: "ellipse", label: "◯" },
  { kind: "diamond", label: "◇" },
  { kind: "triangle", label: "△" },
  { kind: "triangle-down", label: "▽" },
  { kind: "parallelogram", label: "▱" },
  { kind: "trapezoid", label: "⏢" },
  { kind: "pentagon", label: "⬠" },
  { kind: "hexagon", label: "⬡" },
  { kind: "octagon", label: "⯃" },
  { kind: "star", label: "☆" },
  { kind: "cylinder", label: "🛢" },
  { kind: "cloud", label: "☁" },
  { kind: "cross", label: "✚" },
  { kind: "bolt", label: "⚡" },
  { kind: "heart", label: "♥" },
  { kind: "note", label: "📄" },
  { kind: "bubble", label: "💬" },
  { kind: "block-arrow", label: "➡" },
];

const COLORS: (string | undefined)[] = [
  undefined,
  "#bf616a",
  "#d08770",
  "#ebcb8b",
  "#a3be8c",
  "#88c0d0",
  "#b48ead",
];

const FONTS = [
  { label: "Sans", value: "'Helvetica Neue', Arial, sans-serif" },
  { label: "Serif", value: "Georgia, 'Times New Roman', serif" },
  { label: "Mono", value: "'SF Mono', Menlo, monospace" },
  { label: "Comic", value: "'Comic Sans MS', 'Segoe Print', cursive" },
];

const SIZES = [12, 14, 18, 24, 32];

export default function Toolbar({
  onExportPNG,
  onExportSVG,
}: {
  onExportPNG: () => void;
  onExportSVG: () => void;
}) {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const undo = useStore((s) => s.undo);
  const stamp = useStore((s) => s.stamp);
  const setFill = useStore((s) => s.setFill);
  const setTextStyle = useStore((s) => s.setTextStyle);
  const beginEdit = useStore((s) => s.beginEdit);
  const deleteSelected = useStore((s) => s.deleteSelected);
  const selectedId = useStore((s) => s.selectedId);
  const selectedIds = useStore((s) => s.selectedIds);
  const arrangeSelected = useStore((s) => s.arrangeSelected);
  const elements = useStore((s) => s.elements);
  const saveToFile = useStore((s) => s.saveToFile);
  const loadFromFile = useStore((s) => s.loadFromFile);

  const selected = elements.find((e) => e.id === selectedId);
  const selShape = selected && "kind" in selected ? selected : undefined;
  const hasShape = !!selShape;
  const ts = hasShape ? (selShape!.textStyle ?? {}) : {};

  return (
    <div className="toolbar">
      <span className="logo">sketchflow</span>

      <section>
        <div className="section-title">Tools</div>
        <div className="tools">
          {TOOLS.map((t) => (
            <button
              key={t.id}
              className={tool === t.id ? "active" : ""}
              onClick={() => setTool(t.id)}
              title={`${t.label} (${t.key})`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </section>

      <section>
        <div className="section-title">Shapes</div>
        <div className="shapes">
          {SHAPES.map((s) => (
            <button
              key={s.kind}
              onClick={() => {
                setTool("select");
                stamp(s.kind, window.innerWidth / 2 - 100, window.innerHeight / 2);
              }}
              title={`Add ${s.kind}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </section>

      <section className={hasShape ? "" : "disabled"}>
        <div className="section-title">Fill</div>
        <div className="colors">
          {COLORS.map((c, i) => (
            <button
              key={i}
              className={c === undefined && !selShape?.fill ? "swatch active-swatch" : "swatch"}
              style={{ background: c ?? "repeating-linear-gradient(45deg,#ccc 0 3px,#fff 3px 6px)" }}
              onClick={() => setFill(c)}
              title={c ? "Fill" : "No fill"}
            />
          ))}
        </div>
      </section>

      {selectedIds.length >= 2 && (
        <section>
          <div className="section-title">Arrange ({selectedIds.length})</div>
          <div className="arrange">
            <button onClick={() => arrangeSelected("left")} title="Align left">⇤</button>
            <button onClick={() => arrangeSelected("center")} title="Align center">↔</button>
            <button onClick={() => arrangeSelected("right")} title="Align right">⇥</button>
            <button onClick={() => arrangeSelected("top")} title="Align top">⇡</button>
            <button onClick={() => arrangeSelected("middle")} title="Align middle">↕</button>
            <button onClick={() => arrangeSelected("bottom")} title="Align bottom">⇣</button>
            <button onClick={() => arrangeSelected("distribute-x")} title="Distribute horizontally">⇄</button>
            <button onClick={() => arrangeSelected("distribute-y")} title="Distribute vertically">⇅</button>
          </div>
        </section>
      )}

      {selectedId && (
        <section className="mobile-selection-actions">
          <div className="section-title">Selection</div>
          {hasShape && <button onClick={() => beginEdit(selectedId)}>Label</button>}
          <button onClick={deleteSelected}>Delete</button>
        </section>
      )}

      <section className={hasShape ? "" : "disabled"}>
        <div className="section-title">Text</div>
        <select
          value={ts.fontFamily ?? FONTS[0].value}
          onChange={(e) => setTextStyle({ fontFamily: e.target.value })}
        >
          {FONTS.map((f) => (
            <option key={f.label} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        <div className="sizes">
          {SIZES.map((size) => (
            <button
              key={size}
              className={(ts.fontSize ?? 14) === size ? "active" : ""}
              onClick={() => setTextStyle({ fontSize: size })}
            >
              {size}
            </button>
          ))}
        </div>
        <div className="styles">
          <button
            className={ts.bold ? "active" : ""}
            onClick={() => setTextStyle({ bold: !ts.bold })}
            title="Bold"
          >
            <b>B</b>
          </button>
          <button
            className={ts.italic ? "active" : ""}
            onClick={() => setTextStyle({ italic: !ts.italic })}
            title="Italic"
          >
            <i>I</i>
          </button>
          <button
            className={ts.underline ? "active" : ""}
            onClick={() => setTextStyle({ underline: !ts.underline })}
            title="Underline"
          >
            <u>U</u>
          </button>
        </div>
      </section>

      <section>
        <div className="section-title">Document</div>
        <button onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
        <div className="exports">
          <button onClick={onExportPNG}>Export PNG</button>
          <button onClick={onExportSVG}>Export SVG</button>
          <button onClick={saveToFile}>Save file</button>
          <label className="file-open">
            Open file
            <input
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) loadFromFile(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </section>

      <span className="hint">draw a rough shape — it snaps · V select · D draw · A arrow · double-click to label</span>
    </div>
  );
}
