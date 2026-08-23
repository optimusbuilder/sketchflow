import { useCallback, useEffect, useRef } from "react";
import { useStore, genId, genSeed } from "../store";
import { recognize } from "../engine/recognize";
import { recognizeWithModel } from "../engine/modelRecognizer";
import { anchorForPoint, arrowRoute, boundaryBetween, bounds, hitTest, nearArrow, nearArrowMiddle, shapeAt } from "../engine/geometry";
import type { Arrow, BoxShape, Element } from "../engine/types";
import { isArrow, isBox } from "../engine/types";

interface Pt {
  x: number;
  y: number;
}

type Corner = "nw" | "ne" | "sw" | "se";
type ArrowDraft = Arrow & { startRaw: Pt; lastFreePoint: Pt };

function distance(a: Pt, b: Pt) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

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
  const arrowDraft = useRef<ArrowDraft | null>(null);
  const resize = useRef<{ corner: Corner; orig: BoxShape } | null>(null);
  const bendDrag = useRef<{ arrow: Arrow; grab: { x: number; y: number } } | null>(null);
  const endpointDrag = useRef<{ arrow: Arrow; end: "start" | "end"; lastFreePoint: Pt; leftOriginal: boolean } | null>(null);
  const marquee = useRef<Pt | null>(null);
  const panDrag = useRef<{ space: boolean; active: boolean; last: { x: number; y: number } }>({
    space: false,
    active: false,
    last: { x: 0, y: 0 },
  });
  const touchPoints = useRef(new Map<number, Pt>());
  const pinch = useRef<{ distance: number; center: Pt; pan: Pt; zoom: number } | null>(null);

  const getPt = useCallback((e: React.PointerEvent): Pt => {
    const rect = svgRef.current!.getBoundingClientRect();
    const { pan, zoom } = useStore.getState();
    return { x: (e.clientX - rect.left - pan.x) / zoom, y: (e.clientY - rect.top - pan.y) / zoom };
  }, [svgRef]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    // Track cursor even when idle so paste can land where the user is looking.
    if (!svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const { pan, zoom } = useStore.getState();
    useStore.setState({
      cursorWorld: {
        x: (e.clientX - rect.left - pan.x) / zoom,
        y: (e.clientY - rect.top - pan.y) / zoom,
        onCanvas:
          e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom,
      },
    });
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
    const hit = [...elements].reverse().find((el) => isArrow(el) ? nearArrow(el, elements.filter(isBox), p) : hitTest(el, p.x, p.y));
    if (hit && isBox(hit)) beginEdit(hit.id);
    if (hit && isArrow(hit)) {
      const label = window.prompt("Arrow label", hit.label ?? "");
      if (label !== null) useStore.getState().updateElement({ ...hit, label });
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const p = getPt(e);
    const { tool, elements, select, beginHistory } = useStore.getState();

    if (e.pointerType === "touch") {
      touchPoints.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touchPoints.current.size === 2) {
        const [a, b] = [...touchPoints.current.values()];
        const { pan, zoom } = useStore.getState();
        const rect = svgRef.current!.getBoundingClientRect();
        pinch.current = {
          distance: Math.max(1, distance(a, b)),
          center: { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top },
          pan: { ...pan },
          zoom,
        };
        // A second finger changes the gesture from editing to navigation.
        drawing.current = null;
        arrowDraft.current = null;
        dragStart.current = null;
        marquee.current = null;
        useStore.setState({ preview: null, arrowPreview: null });
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    // middle-mouse or space+drag pans
    if (e.button === 1 || panDrag.current.space) {
      panDrag.current.active = true;
      panDrag.current.last = { x: e.clientX, y: e.clientY };
      return;
    }

    if (tool === "select") {
      const shapes = elements.filter(isBox);
      const hit = [...elements].reverse().find((el) =>
        isArrow(el) ? nearArrow(el, shapes, p) : hitTest(el, p.x, p.y)
      );
      if (e.shiftKey && hit) {
        useStore.getState().toggleSelect(hit.id);
        return;
      }
      select(hit?.id ?? null);
      if (!hit) {
        marquee.current = p;
        return;
      }
      if (hit) {
        beginHistory();
        const corner = cornerAt(hit, p);
        if (corner && isBox(hit)) {
          resize.current = { corner, orig: { ...hit } };
        } else if (isArrow(hit)) {
          const route = arrowRoute(hit, shapes);
          const start = route.points[0];
          const end = route.points.at(-1)!;
          if (distance(p, start) <= 16 || distance(p, end) <= 16) {
            endpointDrag.current = {
              arrow: { ...hit },
              end: distance(p, start) <= distance(p, end) ? "start" : "end",
              lastFreePoint: p,
              leftOriginal: false,
            };
          } else if (nearArrowMiddle(hit, shapes, p, 16)) {
            bendDrag.current = { arrow: { ...hit }, grab: p };
          } else {
            dragStart.current = p;
          }
        } else {
          dragStart.current = p;
        }
      }
      return;
    }

    if (tool === "arrow") {
      const startShape = shapeAt(elements.filter(isBox), p.x, p.y);
      arrowDraft.current = {
        id: genId(),
        start: p,
        end: p,
        startShapeId: startShape?.id,
        seed: genSeed(),
        startRaw: p,
        lastFreePoint: p,
      };
    } else {
      drawing.current = [p];
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") {
      touchPoints.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const gesture = pinch.current;
      if (gesture && touchPoints.current.size === 2) {
        const [a, b] = [...touchPoints.current.values()];
        const rect = svgRef.current!.getBoundingClientRect();
        const center = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
        const nextZoom = Math.min(4, Math.max(0.25, gesture.zoom * distance(a, b) / gesture.distance));
        const worldAtCenter = {
          x: (gesture.center.x - gesture.pan.x) / gesture.zoom,
          y: (gesture.center.y - gesture.pan.y) / gesture.zoom,
        };
        useStore.getState().setZoom(nextZoom);
        useStore.getState().setPan({
          x: center.x - worldAtCenter.x * nextZoom,
          y: center.y - worldAtCenter.y * nextZoom,
        });
        return;
      }
    }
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
    if (endpointDrag.current) {
      const drag = endpointDrag.current;
      const shapes = useStore.getState().elements.filter(isBox);
      const target = shapeAt(shapes, p.x, p.y);
      const originalId = drag.end === "start" ? drag.arrow.startShapeId : drag.arrow.endShapeId;
      const oppositeId = drag.end === "start" ? drag.arrow.endShapeId : drag.arrow.startShapeId;
      if (target && target.id !== oppositeId && (drag.leftOriginal || target.id !== originalId)) {
        const contact = boundaryBetween(target, drag.lastFreePoint, p);
        updateElement(drag.end === "start"
          ? { ...drag.arrow, start: contact, startShapeId: target.id, startAnchor: anchorForPoint(target, contact) }
          : { ...drag.arrow, end: contact, endShapeId: target.id, endAnchor: anchorForPoint(target, contact) });
      } else if (!target) {
        drag.leftOriginal = true;
        drag.lastFreePoint = p;
        updateElement(drag.end === "start"
          ? { ...drag.arrow, start: p, startShapeId: undefined, startAnchor: undefined }
          : { ...drag.arrow, end: p, endShapeId: undefined, endAnchor: undefined });
      }
      return;
    }
    if (bendDrag.current) {
      const { arrow, grab } = bendDrag.current;
      const shapes = useStore.getState().elements.filter(isBox);
      const route = arrowRoute(arrow, shapes);
      const delta = route.bendAxis === "x" ? p.x - grab.x : p.y - grab.y;
      updateElement({ ...arrow, bend: route.bend + delta });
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
    if (marquee.current) return;
    if (drawing.current) drawing.current.push(p);
    if (arrowDraft.current) {
      const draft = arrowDraft.current;
      const shapes = useStore.getState().elements.filter(isBox);
      const source = shapes.find((shape) => shape.id === draft.startShapeId);

      // Freeze the source anchor at the exact point the pointer leaves it.
      if (source && !draft.startAnchor && !hitTest(source, p.x, p.y, 0)) {
        const contact = boundaryBetween(source, draft.startRaw, p);
        draft.start = contact;
        draft.startAnchor = anchorForPoint(source, contact);
      }

      const target = shapeAt(shapes, p.x, p.y);
      if (target && target.id !== draft.startShapeId) {
        // Stop at the first edge crossing, rather than projecting to a shape's
        // centre or following the cursor through the target shape.
        if (draft.endShapeId !== target.id) {
          const contact = boundaryBetween(target, draft.lastFreePoint, p);
          draft.end = contact;
          draft.endShapeId = target.id;
          draft.endAnchor = anchorForPoint(target, contact);
        }
      } else {
        draft.end = p;
        draft.endShapeId = undefined;
        draft.endAnchor = undefined;
        draft.lastFreePoint = p;
      }
    }
    if (drawing.current || arrowDraft.current) {
      // live preview handled by parent re-render via store tick
      useStore.setState({ preview: drawing.current ? drawing.current.map((p) => [p.x, p.y] as [number, number]) : null, arrowPreview: arrowDraft.current ? { ...arrowDraft.current } : null });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === "touch") {
      touchPoints.current.delete(e.pointerId);
      if (pinch.current) {
        if (touchPoints.current.size < 2) pinch.current = null;
        return;
      }
    }
    panDrag.current.active = false;
    const { add, tool, suggestRecognition } = useStore.getState();
    if (endpointDrag.current) {
      endpointDrag.current = null;
      return;
    }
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
    if (marquee.current) {
      const start = marquee.current;
      const end = getPt(e);
      const x1 = Math.min(start.x, end.x);
      const y1 = Math.min(start.y, end.y);
      const x2 = Math.max(start.x, end.x);
      const y2 = Math.max(start.y, end.y);
      const ids = useStore.getState().elements
        .filter((el) => {
          const b = bounds(el);
          return b.x >= x1 && b.y >= y1 && b.x + b.w <= x2 && b.y + b.h <= y2;
        })
        .map((el) => el.id);
      useStore.getState().selectMany(ids);
      marquee.current = null;
      return;
    }
    if (drawing.current && drawing.current.length > 2) {
      const pts = drawing.current;
      if (tool === "draw") {
        const r = recognize(pts);
        const points = pts.map((p) => [p.x, p.y] as [number, number]);
        if (r.kind === "freehand" && r.confidence < 0.5) {
          // Heuristics are unsure — give the Quick, Draw! model a chance.
          recognizeWithModel(points).then((prediction) => {
            if (!prediction) return;
            // recompute bbox from points for the suggestion preview
            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const [x, y] of points) {
              minX = Math.min(minX, x); minY = Math.min(minY, y);
              maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
            }
            suggestRecognition({ kind: prediction.kind, box: { x: minX, y: minY, w: maxX - minX, h: maxY - minY }, points });
          });
        }
        if (r.kind === "freehand") {
          add({ id: genId(), points, seed: genSeed() });
        } else {
          suggestRecognition({ kind: r.kind, box: r.box, points });
        }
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
      if (s.recognition) {
        if (e.key === "Enter") s.acceptRecognition();
        if (e.key === "Escape") s.rejectRecognition();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "z") {
        e.preventDefault();
        s.undo();
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === "c" || e.key === "x")) {
        s.copySelected(e.key === "x");
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "v") {
        s.pasteClipboard();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "d") {
        e.preventDefault();
        s.copySelected(false);
        s.pasteClipboard();
        return;
      }
      if (e.key.startsWith("Arrow") && s.selectedIds.length) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 2;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        s.moveSelected(dx, dy);
        return;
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
      onPointerCancel={onPointerUp}
      onWheel={onWheel}
      onDoubleClick={onDoubleClick}
      onMouseMove={onMouseMove}
    />
  );
}
