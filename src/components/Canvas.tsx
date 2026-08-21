import { useCallback, useEffect, useRef } from "react";
import { useStore, genId, genSeed } from "../store";
import { recognize } from "../engine/recognize";
import { hitTest, shapeAt, nearArrowMiddle, arrowRoute } from "../engine/geometry";
import type { Arrow, BoxShape, Element } from "../engine/types";
import { isArrow, isBox } from "../engine/types";

interface Pt {
  x: number;
  y: number;
}

type Corner = "nw" | "ne" | "sw" | "se";

function cornerAt(el: Element, p: Pt): Corner | null {
  if (!isBox(el)) return null;
  const tol = 10;
  const corners: [Corner, number, number][] = [
    ["nw", el.x, el.y],
    ["ne", el.x + el.w, el.y],
    ["sw", el.x, el.y + el.h],
    ["se", el.x + el.w, el.y + el.h],
  ];
  for (const [c, cx, cy] of corners) {
    if (Math.abs(p.x - cx) <= tol && Math.abs(p.y - cy) <= tol) return c;
  }
  return null;
}

export default function Canvas({ svgRef }: { svgRef: React.RefObject<SVGSVGElement | null> }) {
  const drawing = useRef<Pt[] | null>(null);
  const dragStart = useRef<Pt | null>(null);
  const arrowDraft = useRef<Arrow | null>(null);
  const resize = useRef<{ corner: Corner; orig: BoxShape } | null>(null);
  const bendDrag = useRef<{ arrow: Arrow; grab: { x: number; y: number } } | null>(null);
  const panDrag = useRef<{ space: boolean; active: boolean; last: { x: number; y: number } }>({
    space: false,
    active: false,
    last: { x: 0, y: 0 },
  });

  const getPt = useCallback((e: React.PointerEvent): Pt => {
    const rect = svgRef.current!.getBoundingClientRect();
    const { pan, zoom } = useStore.getState();
    return { x: (e.clientX - rect.left - pan.x) / zoom, y: (e.clientY - rect.top - pan.y) / zoom };
  }, [svgRef]);

  const onWheel = (e: React.WheelEvent) => {
    const { pan, zoom, setPan, setZoom } = useStore.getState();
    if (e.ctrlKey || e.metaKey) {
      const rect = svgRef.current!.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const factor = Math.exp(-e.deltaY * 0.002);
      const nz = Math.min(4, Math.max(0.25, zoom * factor));
      setPan({ x: cx - ((cx - pan.x) * nz) / zoom, y: cy - ((cy - pan.y) * nz) / zoom });
      setZoom(nz);
    } else {
      setPan({ x: pan.x - e.deltaX, y: pan.y - e.deltaY });
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    const { pan, zoom, elements, beginEdit } = useStore.getState();
    const p = {
      x: (e.clientX - rect.left - pan.x) / zoom,
      y: (e.clientY - rect.top - pan.y) / zoom,
    };
    const hit = [...elements].reverse().find((el) => hitTest(el, p.x, p.y));
    if (hit && isBox(hit)) beginEdit(hit.id);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = getPt(e);
    const { tool, elements, select, beginHistory } = useStore.getState();

    // middle-mouse or space+drag pans
    if (e.button === 1 || panDrag.current.space) {
      panDrag.current.active = true;
      panDrag.current.last = { x: e.clientX, y: e.clientY };
      return;
    }

    if (tool === "select") {
      const hit = [...elements].reverse().find((el) => hitTest(el, p.x, p.y));
      select(hit?.id ?? null);
      if (hit) {
        beginHistory();
        const corner = cornerAt(hit, p);
        if (corner && isBox(hit)) {
          resize.current = { corner, orig: { ...hit } };
        } else if (isArrow(hit) && nearArrowMiddle(hit, elements.filter(isBox), p)) {
          bendDrag.current = { arrow: { ...hit }, grab: p };
        } else {
          dragStart.current = p;
        }
      }
      return;
    }

    (e.target as unknown as { setPointerCapture: (id: number) => void }).setPointerCapture(e.pointerId);
    if (tool === "arrow") {
      arrowDraft.current = {
        id: genId(),
        start: p,
        end: p,
        startShapeId: shapeAt(elements.filter((el) => "kind" in el), p.x, p.y)?.id,
        seed: genSeed(),
      };
    } else {
      drawing.current = [p];
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = getPt(e);
    const { updateElement, moveSelected } = useStore.getState();

    if (panDrag.current.active) {
      const { pan, setPan } = useStore.getState();
      setPan({
        x: pan.x + (e.clientX - panDrag.current.last.x),
        y: pan.y + (e.clientY - panDrag.current.last.y),
      });
      panDrag.current.last = { x: e.clientX, y: e.clientY };
      return;
    }
    if (bendDrag.current) {
      const { arrow, grab } = bendDrag.current;
      const shapes = useStore.getState().elements.filter(isBox);
      const route = arrowRoute(arrow, shapes);
      const delta = route.middleIsVertical ? p.x - grab.x : p.y - grab.y;
      updateElement({ ...arrow, bend: (arrow.bend ?? 0) + delta });
      return;
    }
    if (resize.current) {
      const { corner, orig } = resize.current;
      const MIN = 20;
      let { x, y, w, h } = orig;
      if (corner.includes("e")) w = Math.max(MIN, p.x - orig.x);
      if (corner.includes("s")) h = Math.max(MIN, p.y - orig.y);
      if (corner.includes("w")) {
        const right = orig.x + orig.w;
        x = Math.min(p.x, right - MIN);
        w = right - x;
      }
      if (corner.includes("n")) {
        const bottom = orig.y + orig.h;
        y = Math.min(p.y, bottom - MIN);
        h = bottom - y;
      }
      updateElement({ ...orig, x, y, w, h });
      return;
    }
    if (dragStart.current) {
      moveSelected(p.x - dragStart.current.x, p.y - dragStart.current.y);
      dragStart.current = p;
      return;
    }
    if (drawing.current) drawing.current.push(p);
    if (arrowDraft.current) {
      arrowDraft.current.end = p;
      arrowDraft.current.endShapeId = shapeAt(
        useStore.getState().elements.filter((el) => "kind" in el),
        p.x,
        p.y
      )?.id;
    }
    if (drawing.current || arrowDraft.current) {
      // live preview handled by parent re-render via store tick
      useStore.setState({ preview: drawing.current ? drawing.current.map((p) => [p.x, p.y] as [number, number]) : null, arrowPreview: arrowDraft.current ? { ...arrowDraft.current } : null });
    }
  };

  const onPointerUp = () => {
    panDrag.current.active = false;
    const { add, tool } = useStore.getState();
    if (bendDrag.current) {
      bendDrag.current = null;
      return;
    }
    if (resize.current) {
      resize.current = null;
      return;
    }
    if (dragStart.current) {
      dragStart.current = null;
      return;
    }
    if (drawing.current && drawing.current.length > 2) {
      const pts = drawing.current;
      if (tool === "draw") {
        add({
          id: genId(),
          points: pts.map((p) => [p.x, p.y] as [number, number]),
          seed: genSeed(),
        });
      } else {
        const r = recognize(pts);
        if (r.kind === "freehand") {
          add({ id: genId(), points: pts.map((p) => [p.x, p.y] as [number, number]), seed: genSeed() });
        } else {
          add({ id: genId(), kind: r.kind, ...r.box, seed: genSeed() });
        }
      }
    }
    if (arrowDraft.current) {
      const a = arrowDraft.current;
      if (Math.hypot(a.end.x - a.start.x, a.end.y - a.start.y) > 10) add(a);
    }
    drawing.current = null;
    arrowDraft.current = null;
    useStore.setState({ preview: null, arrowPreview: null });
  };

  useEffect(() => {
    const typing = () => {
      const el = document.activeElement;
      return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
    };
    const onKey = (e: KeyboardEvent) => {
      if (typing()) return; // don't hijack keys while editing text
      const s = useStore.getState();
      if ((e.metaKey || e.ctrlKey) && e.key === "z") {
        e.preventDefault();
        s.undo();
      }
      if ((e.key === "Backspace" || e.key === "Delete") && s.selectedId) s.deleteSelected();
      if ((e.key === "v") && !panDrag.current.space) s.setTool("select");
      if (e.key === "d") s.setTool("draw");
      if (e.key === "a") s.setTool("arrow");
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") panDrag.current.space = false;
    };
    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key === " " && !typing()) {
        e.preventDefault();
        panDrag.current.space = true;
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keydown", onKeyDownCapture);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keydown", onKeyDownCapture);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  return (
    <svg
      ref={svgRef}
      className="canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onWheel={onWheel}
      onDoubleClick={onDoubleClick}
    />
  );
}
