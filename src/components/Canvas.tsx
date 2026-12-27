import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { clearOf, cursor, dropPoint, genId, genSeed, newArray, newBox, newCylinder, newText, useStore, type Direction, type Tool } from "../store";
import { anchorForPoint, arrowRoute, boundaryBetween, bounds, elementAt, hitTest, nearArrowMiddle, shapeAt } from "../engine/geometry";
import { renderScene, renderSelection } from "../engine/renderer";
import { snapStroke } from "../engine/snap";
import { fitToText, fontSizeOf } from "../engine/text";
import { copyPNG } from "../engine/exporter";
import type { Arrow, BoxShape, Element, InkPoint } from "../engine/types";
import { isArrow, isBox } from "../engine/types";

interface Pt {
  x: number;
  y: number;
}

type Corner = "nw" | "ne" | "sw" | "se";

/** What the pointer is doing between press and release. */
type Gesture =
  | { type: "ink"; points: InkPoint[]; snapped: Element | null }
  | { type: "arrow"; arrow: Arrow; startRaw: Pt; lastFree: Pt }
  | { type: "box"; from: Pt; box: BoxShape | null; make: typeof newBox }
  | { type: "text"; at: Pt }
  | { type: "erase"; last: Pt; recorded: boolean }
  | { type: "pan"; last: Pt }
  | { type: "move"; last: Pt; from: Pt; moved: boolean; clicked: string | null }
  | { type: "resize"; corner: Corner; orig: BoxShape; recorded: boolean }
  | { type: "bend"; arrow: Arrow; grab: Pt; recorded: boolean }
  | { type: "endpoint"; arrow: Arrow; end: "start" | "end"; lastFree: Pt; leftOriginal: boolean; recorded: boolean }
  | { type: "marquee"; from: Pt };

const HOLD_MS = 500;
/** A tap this soon after a stroke is still writing: the dot on an i, a full stop. */
const WRITING_MS = 1200;
const TOOL_KEYS: Record<string, Tool> = { p: "pen", d: "pen", a: "arrow", e: "eraser", v: "select" };
const ARROW_KEYS: Record<string, Direction> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const PASTE_TYPE = "application/x-sketchflow";

const distance = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const clampZoom = (z: number) => Math.min(4, Math.max(0.1, z));
const spanning = (a: Pt, b: Pt) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });

function cornerAt(el: Element | undefined, p: Pt, tol: number): Corner | null {
  if (!el || !isBox(el)) return null;
  for (const v of ["n", "s"] as const)
    for (const h of ["w", "e"] as const)
      if (Math.abs(p.x - (h === "w" ? el.x : el.x + el.w)) <= tol && Math.abs(p.y - (v === "n" ? el.y : el.y + el.h)) <= tol) return `${v}${h}`;
  return null;
}

export default function Canvas() {
  const svgRef = useRef<SVGSVGElement>(null);
  const sceneRef = useRef<SVGGElement>(null);
  const draftRef = useRef<SVGGElement>(null);
  const overlayRef = useRef<SVGGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const hold = useRef<{ at: Pt; timer: ReturnType<typeof setTimeout> | undefined }>({ at: { x: 0, y: 0 }, timer: undefined });
  const space = useRef(false);
  const lastInk = useRef(-Infinity);
  /** box or text started from the keyboard; a click while it's still blank places it there instead */
  const dropped = useRef<string | null>(null);
  const touches = useRef(new Map<number, Pt>());
  const pinch = useRef<{ distance: number; center: Pt; pan: Pt; zoom: number } | null>(null);
  const [draft, setDraft] = useState<Element | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const elements = useStore((s) => s.elements);
  const selectedIds = useStore((s) => s.selectedIds);
  const editingId = useStore((s) => s.editingId);
  const tool = useStore((s) => s.tool);
  const pan = useStore((s) => s.pan);
  const zoom = useStore((s) => s.zoom);

  useLayoutEffect(() => {
    renderScene(sceneRef.current!, elements, editingId);
  }, [elements, editingId]);

  useLayoutEffect(() => {
    renderScene(draftRef.current!, draft ? [draft] : [], null, elements.filter(isBox));
  }, [draft, elements]);

  useLayoutEffect(() => {
    const ids = new Set(selectedIds);
    const selected = elements.filter((e) => ids.has(e.id) && e.id !== editingId);
    renderSelection(overlayRef.current!, selected, elements.filter(isBox), zoom, marquee);
  }, [elements, selectedIds, editingId, zoom, marquee]);

  const toWorld = useCallback((e: { clientX: number; clientY: number }): Pt => {
    const rect = svgRef.current!.getBoundingClientRect();
    const { pan, zoom } = useStore.getState();
    return { x: (e.clientX - rect.left - pan.x) / zoom, y: (e.clientY - rect.top - pan.y) / zoom };
  }, []);

  // React's wheel listener can't stop the browser zooming the page or swiping back.
  useEffect(() => {
    const svg = svgRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { pan, zoom, setPan, setView } = useStore.getState();
      if (!e.ctrlKey && !e.metaKey) return setPan({ x: pan.x - e.deltaX, y: pan.y - e.deltaY });
      const next = clampZoom(zoom * Math.exp(-e.deltaY * 0.006));
      const p = toWorld(e);
      setView({ x: pan.x + p.x * (zoom - next), y: pan.y + p.y * (zoom - next) }, next);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [toWorld]);

  const stopHold = () => clearTimeout(hold.current.timer);

  /** Holding still at the end of a stroke turns it into a clean shape or arrow. */
  const watchHold = (p: Pt) => {
    if (hold.current.timer && distance(p, hold.current.at) < 4 / useStore.getState().zoom) return;
    stopHold();
    hold.current.at = p;
    hold.current.timer = setTimeout(() => {
      const g = gesture.current;
      const { elements, zoom, ink } = useStore.getState();
      if (g?.type !== "ink" || g.points.length < 3) return;
      const b = bounds({ id: "", points: g.points, seed: 1 });
      if (Math.hypot(b.w, b.h) * zoom < 50) return; // that's a letter, not a shape
      const snapped = snapStroke(g.points, elements.filter(isBox));
      if (!snapped) return;
      g.snapped = { ...snapped, stroke: ink };
      setDraft(g.snapped);
    }, HOLD_MS);
  };

  const inkPoint = (e: PointerEvent | React.PointerEvent): InkPoint => {
    const p = toWorld(e);
    const x = Math.round(p.x * 10) / 10;
    const y = Math.round(p.y * 10) / 10;
    return e.pointerType === "pen" ? [x, y, Math.round(e.pressure * 100) / 100] : [x, y];
  };

  const eraseAt = (g: Extract<Gesture, { type: "erase" }>, p: Pt) => {
    const steps = Math.max(1, Math.ceil(distance(g.last, p) / 4));
    for (let i = 1; i <= steps; i++) {
      const q = { x: g.last.x + ((p.x - g.last.x) * i) / steps, y: g.last.y + ((p.y - g.last.y) * i) / steps };
      const { elements, zoom, remove, beginHistory } = useStore.getState();
      const tol = 7 / zoom;
      const hit = elementAt(elements, q, tol);
      if (!hit) continue;
      // rubbing something out inside a box shouldn't take the box with it
      if (isBox(hit) && hit.kind !== "text" && hitTest({ ...hit, x: hit.x + tol, y: hit.y + tol, w: Math.max(1, hit.w - tol * 2), h: Math.max(1, hit.h - tol * 2) }, q.x, q.y, 0)) continue;
      if (!g.recorded) beginHistory();
      g.recorded = true;
      remove([hit.id], false);
    }
    g.last = p;
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const { editingId, elements: before } = useStore.getState();
    const wasEditing = editingId !== null;
    const blank =
      editingId !== null && editingId === dropped.current &&
      document.activeElement instanceof HTMLTextAreaElement && !document.activeElement.value.trim()
        ? before.find((el) => el.id === editingId)
        : undefined;
    dropped.current = null;
    // finish any text being typed before acting on the click
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    e.currentTarget.setPointerCapture(e.pointerId);

    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size === 2) {
        // a second finger means navigating, not drawing
        const [a, b] = [...touches.current.values()];
        const { pan, zoom } = useStore.getState();
        pinch.current = { distance: Math.max(1, distance(a, b)), center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, pan, zoom };
        gesture.current = null;
        stopHold();
        setDraft(null);
        setMarquee(null);
        return;
      }
      if (touches.current.size > 2) return;
    }

    if (e.button === 1 || space.current) {
      gesture.current = { type: "pan", last: { x: e.clientX, y: e.clientY } };
      return;
    }
    if (e.button !== 0) return;
    if (blank && isBox(blank)) {
      const s = useStore.getState();
      if (blank.kind !== "text") s.undo(); // blank text already removed itself
      s.setTool(blank.kind === "text" || blank.kind === "array" ? blank.kind : "box");
    }
    const make = blank && isBox(blank) && blank.kind === "cylinder" ? newCylinder : useStore.getState().tool === "array" ? newArray : newBox;

    const p = toWorld(e);
    const { tool, elements, zoom, ink, selectedIds, select, toggleSelect } = useStore.getState();
    const shapes = elements.filter(isBox);

    // handles work whenever they're showing, in the pencil too
    const only = selectedIds.length === 1 ? elements.find((el) => el.id === selectedIds[0]) : undefined;
    const corner = wasEditing || (tool !== "select" && tool !== "pen") ? null : cornerAt(only, p, 8 / zoom);
    if (corner) {
      gesture.current = { type: "resize", corner, orig: only as BoxShape, recorded: false };
      return;
    }

    if (tool === "pen") {
      if (selectedIds.length) select([]);
      gesture.current = { type: "ink", points: [inkPoint(e)], snapped: null };
      stopHold();
      hold.current = { at: p, timer: undefined };
    } else if (tool === "eraser") {
      gesture.current = { type: "erase", last: p, recorded: false };
      eraseAt(gesture.current, p);
    } else if (tool === "text") {
      gesture.current = { type: "text", at: p };
    } else if (tool === "box" || tool === "array") {
      gesture.current = { type: "box", from: p, box: null, make };
    } else if (tool === "arrow") {
      gesture.current = {
        type: "arrow", startRaw: p, lastFree: p,
        arrow: { id: genId(), start: p, end: p, startShapeId: shapeAt(shapes, p.x, p.y)?.id, style: "straight", stroke: ink, seed: genSeed() },
      };
    } else {
      const tol = 8 / zoom;
      const hit = elementAt(elements, p, tol);
      if (e.shiftKey && hit) return toggleSelect(hit.id);

      // grabbing anywhere within a multi-selection moves all of it
      const group = selectedIds.length > 1 ? elements.filter((el) => selectedIds.includes(el.id)).map(bounds) : [];
      const inGroup =
        group.length > 0 && !e.shiftKey &&
        p.x >= Math.min(...group.map((b) => b.x)) && p.x <= Math.max(...group.map((b) => b.x + b.w)) &&
        p.y >= Math.min(...group.map((b) => b.y)) && p.y <= Math.max(...group.map((b) => b.y + b.h));
      if (inGroup) {
        gesture.current = { type: "move", last: p, from: p, moved: false, clicked: hit?.id ?? null };
        return;
      }

      if (!hit) {
        if (!e.shiftKey) select([]);
        gesture.current = { type: "marquee", from: p };
        return;
      }
      select([hit.id]);
      if (isArrow(hit)) {
        const { points } = arrowRoute(hit, shapes);
        const toStart = distance(p, points[0]);
        const toEnd = distance(p, points.at(-1)!);
        if (Math.min(toStart, toEnd) <= 14 / zoom) {
          gesture.current = { type: "endpoint", arrow: hit, end: toStart <= toEnd ? "start" : "end", lastFree: p, leftOriginal: false, recorded: false };
          return;
        }
        if (hit.style !== "straight" && nearArrowMiddle(hit, shapes, p, 14 / zoom)) {
          gesture.current = { type: "bend", arrow: hit, grab: p, recorded: false };
          return;
        }
      }
      gesture.current = { type: "move", last: p, from: p, moved: false, clicked: null };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = toWorld(e);
    cursor.at = { x: e.clientX, y: e.clientY };

    if (e.pointerType === "touch" && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const from = pinch.current;
      if (from && touches.current.size === 2) {
        const [a, b] = [...touches.current.values()];
        const next = clampZoom((from.zoom * distance(a, b)) / from.distance);
        useStore.getState().setView(
          {
            x: (a.x + b.x) / 2 - ((from.center.x - from.pan.x) * next) / from.zoom,
            y: (a.y + b.y) / 2 - ((from.center.y - from.pan.y) * next) / from.zoom,
          },
          next
        );
        return;
      }
    }

    const g = gesture.current;
    if (!g) return;
    const { elements, zoom, ink, pan, setPan, updateElement, moveSelected, beginHistory } = useStore.getState();
    const shapes = elements.filter(isBox);
    // one undo step per drag, and none for a click that never moved
    const record = (drag: { recorded: boolean }) => {
      if (!drag.recorded) beginHistory();
      drag.recorded = true;
    };

    switch (g.type) {
      case "ink": {
        if (g.snapped) return;
        const samples = e.nativeEvent.getCoalescedEvents?.() ?? [];
        for (const sample of samples.length ? samples : [e.nativeEvent]) {
          const next = inkPoint(sample);
          const [lx, ly] = g.points[g.points.length - 1];
          if (Math.hypot(next[0] - lx, next[1] - ly) >= 0.8 / zoom) g.points.push(next);
        }
        watchHold(p);
        setDraft({ id: "draft", points: [...g.points], stroke: ink, seed: 1 });
        return;
      }
      case "erase":
        return eraseAt(g, p);
      case "pan":
        setPan({ x: pan.x + e.clientX - g.last.x, y: pan.y + e.clientY - g.last.y });
        g.last = { x: e.clientX, y: e.clientY };
        return;
      case "box": {
        const area = spanning(g.from, p);
        g.box = Math.max(area.w, area.h) * zoom > 10 ? { ...(g.box ?? g.make(p, ink)), ...area } : null;
        setDraft(g.box);
        return;
      }
      case "arrow": {
        const a = g.arrow;
        const source = shapes.find((s) => s.id === a.startShapeId);
        // pin the tail where the pointer actually leaves the box
        if (source && !a.startAnchor && !hitTest(source, p.x, p.y, 0)) {
          const contact = hitTest(source, g.startRaw.x, g.startRaw.y, 0) ? boundaryBetween(source, g.startRaw, p) : g.startRaw;
          a.start = contact;
          a.startAnchor = anchorForPoint(source, contact);
        }
        const target = shapeAt(shapes, p.x, p.y, 10);
        if (target && target.id !== a.startShapeId) {
          // land on the edge first crossed, not wherever inside the pointer ends up
          if (a.endShapeId !== target.id) {
            a.end = hitTest(target, p.x, p.y, 0) ? boundaryBetween(target, g.lastFree, p) : p;
            a.endShapeId = target.id;
          }
          if (!hitTest(target, p.x, p.y, 0)) a.end = p;
          a.endAnchor = anchorForPoint(target, a.end);
        } else {
          Object.assign(a, { end: p, endShapeId: undefined, endAnchor: undefined });
          g.lastFree = p;
        }
        setDraft({ ...a });
        return;
      }
      case "move":
        if (!g.moved && distance(p, g.from) * zoom < 3) return;
        if (!g.moved) beginHistory();
        g.moved = true;
        moveSelected(p.x - g.last.x, p.y - g.last.y);
        g.last = p;
        return;
      case "marquee":
        setMarquee(spanning(g.from, p));
        return;
      case "resize": {
        record(g);
        const { corner, orig } = g;
        const west = corner.includes("w");
        const north = corner.includes("n");
        const w = Math.max(20, west ? orig.x + orig.w - p.x : p.x - orig.x);
        const h = Math.max(20, north ? orig.y + orig.h - p.y : p.y - orig.y);
        let next: BoxShape = { ...orig, w, h };
        if (orig.kind === "text") {
          // dragging bare text scales the writing itself
          const fontSize = Math.max(8, Math.round((fontSizeOf(orig.textStyle) * w) / orig.w));
          next = fitToText({ ...orig, textStyle: { ...orig.textStyle, fontSize } });
        }
        if (west) next.x = orig.x + orig.w - next.w;
        if (north) next.y = orig.y + orig.h - next.h;
        updateElement(next);
        return;
      }
      case "bend": {
        record(g);
        const route = arrowRoute(g.arrow, shapes);
        updateElement({ ...g.arrow, bend: route.bend + (route.bendAxis === "x" ? p.x - g.grab.x : p.y - g.grab.y) });
        return;
      }
      case "endpoint": {
        const target = shapeAt(shapes, p.x, p.y, 10);
        const [mine, other] = g.end === "start" ? [g.arrow.startShapeId, g.arrow.endShapeId] : [g.arrow.endShapeId, g.arrow.startShapeId];
        const place = (at: Pt, shape?: BoxShape) => {
          record(g);
          const anchor = shape && anchorForPoint(shape, at);
          updateElement(
            g.end === "start"
              ? { ...g.arrow, start: at, startShapeId: shape?.id, startAnchor: anchor }
              : { ...g.arrow, end: at, endShapeId: shape?.id, endAnchor: anchor }
          );
        };
        if (!target) {
          g.leftOriginal = true;
          g.lastFree = p;
          place(p);
        } else if (target.id !== other && (g.leftOriginal || target.id !== mine)) {
          place(hitTest(target, p.x, p.y, 0) ? boundaryBetween(target, g.lastFree, p) : p, target);
        }
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (pinch.current) {
      if (touches.current.size === 0) pinch.current = null;
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    stopHold();
    setDraft(null);
    setMarquee(null);
    if (!g || e.type === "pointercancel") return;
    const { add, addAndEdit, beginEdit, elements, ink, select, selectedIds } = useStore.getState();

    if (g.type === "ink") {
      const { zoom } = useStore.getState();
      const size = bounds({ id: "", points: g.points, seed: 1 });
      const [x, y] = g.points[0];
      const tapped =
        Math.hypot(size.w, size.h) * zoom < 4 && performance.now() - lastInk.current > WRITING_MS
          ? shapeAt(elements.filter(isBox), x, y, 4 / zoom)
          : undefined;
      if (g.snapped) add(g.snapped);
      else if (tapped) select([tapped.id]);
      else {
        add({ id: genId(), points: g.points, stroke: ink, seed: genSeed() }, false);
        lastInk.current = performance.now();
      }
    } else if (g.type === "arrow") {
      if (distance(g.arrow.start, g.arrow.end) > 10) add(g.arrow, false);
    } else if (g.type === "box") {
      addAndEdit(g.box ?? g.make(g.from, ink));
    } else if (g.type === "text") {
      const hit = elementAt(elements, g.at);
      if (hit && (isBox(hit) || isArrow(hit))) beginEdit(hit.id);
      else addAndEdit(newText(g.at, ink));
    } else if (g.type === "move" && !g.moved && g.clicked) {
      select([g.clicked]);
    } else if (g.type === "marquee") {
      const area = spanning(g.from, toWorld(e));
      const inside = elements
        .filter((el) => {
          const b = bounds(el);
          return b.x >= area.x && b.y >= area.y && b.x + b.w <= area.x + area.w && b.y + b.h <= area.y + area.h;
        })
        .map((el) => el.id);
      select(e.shiftKey ? [...new Set([...selectedIds, ...inside])] : inside);
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const { tool, elements, ink, zoom, beginEdit, addAndEdit } = useStore.getState();
    const p = toWorld(e);
    if (tool === "pen") {
      // both taps selected the box, so this is a request to edit it; otherwise they were ink
      const box = shapeAt(elements.filter(isBox), p.x, p.y, 4 / zoom);
      if (box && useStore.getState().selectedIds.includes(box.id)) beginEdit(box.id);
      return;
    }
    if (tool !== "select") return;
    const hit = elementAt(elements, p, 8 / zoom);
    if (hit && (isBox(hit) || isArrow(hit))) beginEdit(hit.id);
    else if (!hit) addAndEdit(newText(p, ink));
  };

  useEffect(() => {
    const typing = () => document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;

    const onKey = (e: KeyboardEvent) => {
      if (typing()) return;
      if (e.key === " ") {
        e.preventDefault();
        space.current = true;
        return;
      }
      const s = useStore.getState();
      const key = e.key.toLowerCase();
      const selected = s.elements.filter((el) => s.selectedIds.includes(el.id));
      const only = selected.length === 1 ? selected[0] : undefined;
      const direction = ARROW_KEYS[e.key];

      if (e.shiftKey && e.altKey && e.code === "KeyC") {
        e.preventDefault();
        if (s.elements.length) copyPNG(selected.length ? selected : s.elements, s.elements).catch((error) => window.alert(`Could not copy the image: ${error.message}`));
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        // copy, cut and paste arrive as clipboard events below
        if (direction && only && isBox(only)) s.addConnected(only.id, direction, e.shiftKey);
        else if (key === "z") (e.shiftKey ? s.redo : s.undo)();
        else if (key === "d") s.duplicateSelected();
        else if (key === "a") { s.setTool("select"); s.select(s.elements.map((el) => el.id)); }
        else return;
        e.preventDefault();
        return;
      }
      if (e.altKey) return;
      if (direction && selected.length) {
        const step = e.shiftKey ? 10 : 2;
        if (!e.repeat) s.beginHistory();
        s.moveSelected(direction === "left" ? -step : direction === "right" ? step : 0, direction === "up" ? -step : direction === "down" ? step : 0);
      } else if (e.key === "Tab" && only && isBox(only)) s.addSibling(only.id);
      else if (e.key === "Enter" && only && (isBox(only) || isArrow(only))) s.beginEdit(only.id);
      else if (e.key === "Escape") s.select([]);
      else if ((e.key === "Backspace" || e.key === "Delete") && selected.length) s.remove(s.selectedIds);
      else if (e.key === "!") s.fitView(); // shift+1
      else if (key === "b" || key === "c" || key === "r" || key === "t") {
        // start one right under the cursor, ready to type
        const at = dropPoint();
        const made = key === "t" ? newText(at, s.ink) : clearOf((key === "c" ? newCylinder : key === "r" ? newArray : newBox)(at, s.ink), s.elements);
        s.addAndEdit(made);
        dropped.current = made.id;
      } else if (TOOL_KEYS[key]) s.setTool(TOOL_KEYS[key]);
      else return;
      e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") space.current = false;
    };
    const releaseSpace = () => { space.current = false; };

    const onCopy = (e: ClipboardEvent) => {
      const s = useStore.getState();
      if (typing() || !s.selectedIds.length || !e.clipboardData) return;
      e.preventDefault();
      s.copySelected();
      const words = s.elements.filter((el) => s.selectedIds.includes(el.id) && isBox(el) && el.text).map((el) => (el as BoxShape).text);
      e.clipboardData.setData(PASTE_TYPE, "1");
      e.clipboardData.setData("text/plain", words.join("\n"));
      if (e.type === "cut") s.remove(s.selectedIds);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (typing() || !e.clipboardData) return;
      e.preventDefault();
      if (e.clipboardData.types.includes(PASTE_TYPE)) return useStore.getState().pasteClipboard();
      const text = e.clipboardData.getData("text/plain").trim();
      if (!text) return;
      const { ink, add, setTool } = useStore.getState();
      const at = dropPoint();
      setTool("select");
      add(fitToText({ ...newText(at, ink), text: wrap(text, 48) }));
    };

    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", releaseSpace);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", releaseSpace);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, []);

  return (
    <svg
      ref={svgRef}
      className={`canvas tool-${tool}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => { cursor.at = null; }}
      onMouseDown={(e) => e.preventDefault()} // keep focus in a text box that just opened
      onDoubleClick={onDoubleClick}
    >
      <g transform={`translate(${pan.x},${pan.y}) scale(${zoom})`}>
        <g ref={sceneRef} />
        <g ref={draftRef} />
        <g ref={overlayRef} />
      </g>
    </svg>
  );
}

/** Break pasted paragraphs into lines short enough to read as a note. */
function wrap(text: string, width: number): string {
  return text
    .split(/\r?\n/)
    .map((paragraph) => {
      const lines = [""];
      for (const word of paragraph.split(/\s+/)) {
        const line = lines[lines.length - 1];
        if (line && line.length + word.length + 1 > width) lines.push(word);
        else lines[lines.length - 1] = line ? `${line} ${word}` : word;
      }
      return lines.join("\n");
    })
    .join("\n");
}
