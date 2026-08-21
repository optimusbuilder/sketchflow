import { useEffect, useRef, useState } from "react";
import Canvas from "./components/Canvas";
import Toolbar from "./components/Toolbar";
import DocBar from "./components/DocBar";
import Landing from "./components/Landing";
import { renderScene } from "./engine/renderer";
import { exportPNG, exportSVG } from "./engine/exporter";
import { useStore } from "./store";
import type { BoxShape, Freehand } from "./engine/types";
import { isBox } from "./engine/types";
import "./App.css";

export default function App() {
  const [entered, setEntered] = useState(false);
  if (!entered) return <Landing onStart={() => setEntered(true)} />;
  return <Studio />;
}
function Studio() {
  const svgRef = useRef<SVGSVGElement>(null);
  const elements = useStore((s) => s.elements);
  const selectedId = useStore((s) => s.selectedId);
  const preview = useStore((s) => s.preview);
  const arrowPreview = useStore((s) => s.arrowPreview);
  const pan = useStore((s) => s.pan);
  const zoom = useStore((s) => s.zoom);
  const editingId = useStore((s) => s.editingId);

  useEffect(() => {
    if (!svgRef.current) return;
    const all = [...elements];
    if (preview && preview.length > 1)
      all.push({ id: "preview", points: preview, seed: 1 } as Freehand);
    if (arrowPreview) all.push(arrowPreview);
    renderScene(svgRef.current, all, selectedId, pan, zoom);
  }, [elements, selectedId, preview, arrowPreview, pan, zoom]);

  const editing = editingId
    ? (elements.find((e) => e.id === editingId && isBox(e)) as BoxShape | undefined)
    : undefined;

  return (
    <div className="app">
      <Toolbar
        onExportPNG={() => exportPNG(elements)}
        onExportSVG={() => exportSVG(elements)}
      />
      <div className="studio-main">
        <DocBar />
        <div className="canvas-wrap">
          <Canvas svgRef={svgRef} />
          {editing && <TextEditor shape={editing} />}
        </div>
      </div>
    </div>
  );
}

function TextEditor({ shape }: { shape: BoxShape }) {
  const pan = useStore((s) => s.pan);
  const zoom = useStore((s) => s.zoom);
  const endEdit = useStore((s) => s.endEdit);
  const updateElement = useStore((s) => s.updateElement);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const commit = () => {
    updateElement({ ...shape, text: ref.current?.value });
    endEdit();
  };

  const ts = shape.textStyle ?? {};

  return (
    <textarea
      ref={ref}
      className="text-editor"
      style={{
        left: pan.x + shape.x * zoom,
        top: pan.y + shape.y * zoom,
        width: shape.w * zoom,
        height: shape.h * zoom,
        fontSize: (ts.fontSize ?? 14) * zoom,
        fontFamily: ts.fontFamily ?? "inherit",
        fontWeight: ts.bold ? 700 : 400,
        fontStyle: ts.italic ? "italic" : "normal",
        textDecoration: ts.underline ? "underline" : "none",
      }}
      defaultValue={shape.text ?? ""}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          commit();
        }
        if (e.key === "Escape") endEdit();
      }}
    />
  );
}
