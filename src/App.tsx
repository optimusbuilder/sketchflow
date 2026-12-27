import Canvas from "./components/Canvas";
import Help from "./components/Help";
import SketchMenu from "./components/SketchMenu";
import TextEditor from "./components/TextEditor";
import Toolbar, { SelectionBar } from "./components/Toolbar";
import { useStore } from "./store";
import { isArrow, isBox } from "./engine/types";
import "./App.css";

export default function App() {
  const editing = useStore((s) => s.elements.find((e) => e.id === s.editingId));
  return (
    <div className="app">
      <Canvas />
      {editing && (isBox(editing) || isArrow(editing)) && <TextEditor key={editing.id} element={editing} />}
      <SketchMenu />
      <div className="bars">
        <Toolbar />
        <SelectionBar />
      </div>
      <Help />
    </div>
  );
}
