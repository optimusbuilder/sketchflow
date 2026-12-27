import { create } from "zustand";
import type { Arrow, BoxShape, Element, ShapeKind } from "./engine/types";
import { isArrow, isBox } from "./engine/types";
import { bounds, translate } from "./engine/geometry";
import { followCell } from "./engine/array";
import { fitToText } from "./engine/text";
import { download } from "./engine/exporter";

export interface SketchFile {
  app: "sketchflow";
  version: 1;
  name: string;
  elements: Element[];
}

export type Tool = "pen" | "text" | "box" | "array" | "arrow" | "eraser" | "select";

export interface DocMeta {
  id: string;
  name: string;
  createdAt: number;
}

export type Direction = "up" | "down" | "left" | "right";
type Point = { x: number; y: number };

interface Store {
  docs: DocMeta[];
  activeDocId: string;
  elements: Element[];
  selectedIds: string[];
  tool: Tool;
  /** ink color for new elements; undefined is the default pencil */
  ink: string | undefined;
  history: Element[][];
  /** undone states, valid only while `elements` is still `redoBase` */
  redoStack: Element[][];
  redoBase: Element[] | null;
  pan: Point;
  zoom: number;
  /** consecutive pastes cascade so they don't stack invisibly */
  pasteCount: number;
  editingId: string | null;
  /** element just created and still waiting for its first label */
  freshId: string | null;
  saveFailed: boolean;
  setPan: (pan: Point) => void;
  setView: (pan: Point, zoom: number) => void;
  fitView: () => void;
  setTool: (t: Tool) => void;
  setInk: (color: string | undefined) => void;
  restyleSelected: (change: { kind?: ShapeKind; fontSize?: number }) => void;
  updateArrows: (change: (arrow: Arrow) => Arrow) => void;
  updateArrays: (change: (array: BoxShape) => BoxShape) => void;
  add: (e: Element, select?: boolean) => void;
  addAndEdit: (e: BoxShape) => void;
  addConnected: (fromId: string, dir: Direction, reverse: boolean) => void;
  addSibling: (id: string) => void;
  select: (ids: string[]) => void;
  toggleSelect: (id: string) => void;
  updateElement: (el: Element) => void;
  moveSelected: (dx: number, dy: number) => void;
  beginEdit: (id: string) => void;
  commitText: (id: string, text: string) => void;
  remove: (ids: string[], recordHistory?: boolean) => void;
  beginHistory: () => void;
  undo: () => void;
  redo: () => void;
  copySelected: () => void;
  pasteClipboard: () => void;
  duplicateSelected: () => void;
  saveToFile: () => void;
  loadFromFile: (file: File) => void;
  arrangeSelected: (mode: "center" | "middle" | "distribute-x" | "distribute-y") => void;
  switchDoc: (id: string) => void;
  createDoc: (templateElements?: Element[]) => void;
  renameDoc: (id: string, name: string) => void;
  deleteDoc: (id: string) => void;
}

/** Last cursor position on screen, or null when it's off the canvas. */
export const cursor: { at: Point | null } = { at: null };

/** Where new things go: under the cursor, or mid-window when it's elsewhere. */
export function dropPoint(): Point {
  const { pan, zoom } = useStore.getState();
  const at = cursor.at ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  return { x: (at.x - pan.x) / zoom, y: (at.y - pan.y) / zoom };
}

let nextId = 1;
export const genId = () => `el-${nextId++}`;
export const genSeed = () => Math.floor(Math.random() * 2 ** 31);
/** Keep the id counter ahead of ids that already exist. */
function claimIds(elements: Element[]) {
  for (const el of elements) {
    const m = /^el-(\d+)$/.exec(el.id);
    if (m) nextId = Math.max(nextId, parseInt(m[1]) + 1);
  }
}
const genDocId = () => `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

let clipboard: Element[] = [];

export const TEXT_SIZE = 24;
const BOX_W = 150;
const BOX_H = 76;

/** How each auto-connected box was made, so Tab can add another one like it. */
const branches = new Map<string, { fromId: string; dir: Direction; reverse: boolean }>();

/** A shape's label box at the default size, centered on a point. */
export function newBox(center: Point, ink: string | undefined): BoxShape {
  return {
    id: genId(), kind: "rounded-rect", x: center.x - BOX_W / 2, y: center.y - BOX_H / 2, w: BOX_W, h: BOX_H,
    seed: genSeed(), stroke: ink, textStyle: { fontSize: TEXT_SIZE },
  };
}

/** A database cylinder: a box tall enough for its label to clear the lid. */
export function newCylinder(center: Point, ink: string | undefined): BoxShape {
  const h = 110;
  return { ...newBox(center, ink), kind: "cylinder", y: center.y - h / 2, h };
}

/** A blank array, starting so that its first cells are centered on a point. */
export function newArray(center: Point, ink: string | undefined): BoxShape {
  const a = fitToText({ ...newBox(center, ink), kind: "array" });
  return { ...a, x: center.x - a.w / 2, y: center.y - a.h / 2 };
}

/** Empty text whose first line starts at a point. */
export function newText(at: Point, ink: string | undefined): BoxShape {
  return fitToText({ id: genId(), kind: "text", x: at.x, y: at.y - TEXT_SIZE * 0.6, w: 0, h: 0, seed: genSeed(), stroke: ink, textStyle: { fontSize: TEXT_SIZE } });
}

const overlaps = (a: BoxShape, b: BoxShape, gap: number) =>
  a.x < b.x + b.w + gap && a.x + a.w + gap > b.x && a.y < b.y + b.h + gap && a.y + a.h + gap > b.y;

/** Slide a new box right, past anything it would land on. */
export function clearOf(box: BoxShape, elements: Element[]): BoxShape {
  const others = elements.filter(isBox);
  const next = { ...box };
  for (let i = 0; i <= others.length; i++) {
    const hit = others.find((o) => overlaps(next, o, 20));
    if (!hit) break;
    next.x = hit.x + hit.w + 50;
  }
  return next;
}

const INDEX_KEY = "sketchflow-index";
const LEGACY_KEY = "sketchflow-doc";
const docKey = (id: string) => `sketchflow-doc-${id}`;

interface DocData {
  elements: Element[];
  pan?: { x: number; y: number };
  zoom?: number;
}

function loadJSON<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

// --- boot: load index + all docs, migrate legacy single-doc ---
let docs: DocMeta[] = [];
const docData = new Map<string, DocData>();
const unsaved = new Set<string>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let activeDocId = "";

{
  const idx = loadJSON<{ activeId: string; docs: DocMeta[] }>(INDEX_KEY);
  if (idx?.docs?.length) {
    docs = idx.docs;
    activeDocId = idx.docs.some((d) => d.id === idx.activeId) ? idx.activeId : idx.docs[0].id;
    for (const d of docs) {
      const data = loadJSON<DocData>(docKey(d.id));
      if (data) docData.set(d.id, data);
      // keep id counter ahead of every doc's element ids
      claimIds(data?.elements ?? []);
    }
  } else {
    // migration / fresh start
    const legacy = loadJSON<{ elements: Element[] }>(LEGACY_KEY);
    const first: DocMeta = {
      id: genDocId(),
      name: "My sketch",
      createdAt: Date.now(),
    };
    docs = [first];
    activeDocId = first.id;
    if (legacy?.elements?.length) {
      docData.set(first.id, { elements: legacy.elements });
      claimIds(legacy.elements);
    }
    saveIndexNow(docs, activeDocId);
    persistDoc(first.id, { elements: docData.get(first.id)?.elements ?? [] });
  }
}

function saveIndexNow(d: DocMeta[], active: string) {
  try {
    localStorage.setItem(INDEX_KEY, JSON.stringify({ activeId: active, docs: d }));
  } catch {
    /* storage full */
  }
}

function persistDoc(id: string, data: DocData) {
  // Tab switching reads this cache. Keep it in sync with localStorage so a
  // just-saved sketch never gets replaced with its boot-time version.
  docData.set(id, {
    elements: [...data.elements],
    pan: data.pan ? { ...data.pan } : undefined,
    zoom: data.zoom,
  });
  // Serializing a page of ink on every pointer move makes drawing stutter.
  unsaved.add(id);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSaves, 300);
}

function flushSaves() {
  clearTimeout(saveTimer);
  let failed = false;
  for (const id of unsaved) {
    try {
      localStorage.setItem(docKey(id), JSON.stringify(docData.get(id)));
      unsaved.delete(id);
    } catch {
      failed = true; // storage full; keep it queued and tell the user
    }
  }
  if (useStore.getState().saveFailed !== failed) useStore.setState({ saveFailed: failed });
}
window.addEventListener("pagehide", flushSaves);
document.addEventListener("visibilitychange", () => document.hidden && flushSaves());

const initialElements = docData.get(activeDocId)?.elements ?? [];

const middleOfWindow = (): Point => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 });

export const useStore = create<Store>((set, get) => {
  /** Replace the elements, remembering the old ones for undo. */
  function commit(elements: Element[], extra: Partial<Store> = {}) {
    const s = get();
    set({ elements, history: [...s.history.slice(-100), s.elements], ...extra });
    save();
  }
  function save() {
    const s = get();
    persistDoc(s.activeDocId, { elements: s.elements, pan: s.pan, zoom: s.zoom });
  }
  /** Scroll just enough to bring a box on screen. */
  function reveal(b: BoxShape) {
    const { pan, zoom } = get();
    const nudge = (lo: number, hi: number, min: number, max: number) => (lo < min ? min - lo : hi > max ? max - hi : 0);
    const dx = nudge(pan.x + b.x * zoom, pan.x + (b.x + b.w) * zoom, 30, window.innerWidth - 30);
    const dy = nudge(pan.y + b.y * zoom, pan.y + (b.y + b.h) * zoom, 80, window.innerHeight - 50);
    if (dx || dy) get().setPan({ x: pan.x + dx, y: pan.y + dy });
  }
  const selection = () => new Set(get().selectedIds);
  const blankSession = { selectedIds: [], editingId: null, freshId: null, history: [], redoStack: [], redoBase: null, tool: "pen" as Tool };

  return {
    docs,
    activeDocId,
    elements: initialElements,
    ...blankSession,
    ink: undefined,
    pan: docData.get(activeDocId)?.pan ?? { x: 0, y: 0 },
    zoom: docData.get(activeDocId)?.zoom ?? 1,
    pasteCount: 0,
    saveFailed: false,

    setPan: (pan) => {
      set({ pan });
      save();
    },

    setView: (pan, zoom) => {
      set({ pan, zoom });
      save();
    },

    fitView: () => {
      const { elements } = get();
      if (!elements.length) return get().setView({ x: 0, y: 0 }, 1);
      const all = elements.map(bounds);
      const x1 = Math.min(...all.map((b) => b.x)), x2 = Math.max(...all.map((b) => b.x + b.w));
      const y1 = Math.min(...all.map((b) => b.y)), y2 = Math.max(...all.map((b) => b.y + b.h));
      const zoom = Math.min(1, Math.max(0.1, Math.min((window.innerWidth - 100) / Math.max(x2 - x1, 1), (window.innerHeight - 180) / Math.max(y2 - y1, 1))));
      const mid = middleOfWindow();
      get().setView({ x: mid.x - ((x1 + x2) / 2) * zoom, y: mid.y - ((y1 + y2) / 2) * zoom }, zoom);
    },

    setTool: (tool) => set({ tool, selectedIds: [], editingId: null }),

    setInk: (ink) => {
      const ids = selection();
      set({ ink });
      if (ids.size) commit(get().elements.map((e) => (ids.has(e.id) ? { ...e, stroke: ink } : e)));
    },

    restyleSelected: ({ kind, fontSize }) => {
      const ids = selection();
      commit(
        get().elements.map((e) => {
          if (!ids.has(e.id) || !isBox(e)) return e;
          const next = { ...e };
          if (kind && e.kind !== "text" && e.kind !== "array") next.kind = kind;
          if (fontSize) next.textStyle = { ...e.textStyle, fontSize };
          return next.text || next.kind === "array" ? fitToText(next) : next;
        })
      );
    },

    updateArrows: (change) => {
      const ids = selection();
      commit(get().elements.map((e) => (ids.has(e.id) && isArrow(e) ? change(e) : e)));
    },

    updateArrays: (change) => {
      const ids = selection();
      commit(get().elements.map((e) => (ids.has(e.id) && isBox(e) && e.kind === "array" ? change(e) : e)));
    },

    add: (e, select = true) => commit([...get().elements, e], { selectedIds: select ? [e.id] : [] }),

    addAndEdit: (e) => {
      commit([...get().elements, e], { selectedIds: [e.id], editingId: e.id, freshId: e.id, tool: "select" });
      reveal(e);
    },

    addConnected: (fromId, dir, reverse) => {
      const s = get();
      const from = s.elements.find((e) => e.id === fromId);
      if (!from || !isBox(from)) return;
      const vertical = dir === "up" || dir === "down";
      const sign = dir === "down" || dir === "right" ? 1 : -1;
      const others = s.elements.filter(isBox);
      const box = newBox({ x: 0, y: 0 }, s.ink);
      // Fan out from the middle: center, then one each side, then further out.
      for (let i = 0; i < 60; i++) {
        const slot = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
        const cx = from.x + from.w / 2 + (vertical ? slot * (BOX_W + 50) : sign * (from.w / 2 + 110 + BOX_W / 2));
        const cy = from.y + from.h / 2 + (vertical ? sign * (from.h / 2 + 100 + BOX_H / 2) : slot * (BOX_H + 36));
        box.x = cx - BOX_W / 2;
        box.y = cy - BOX_H / 2;
        if (!others.some((o) => overlaps(box, o, 20))) break;
      }
      const middle = (b: BoxShape) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
      const [tail, head] = reverse ? [box, from] : [from, box];
      const arrow: Arrow = {
        id: genId(), start: middle(tail), end: middle(head), startShapeId: tail.id, endShapeId: head.id,
        style: "straight", stroke: s.ink, seed: genSeed(),
      };
      branches.set(box.id, { fromId, dir, reverse });
      commit([...s.elements, arrow, box], { selectedIds: [box.id], editingId: box.id, freshId: box.id, tool: "select" });
      reveal(box);
    },

    addSibling: (id) => {
      const branch = branches.get(id);
      if (branch && get().elements.some((e) => e.id === branch.fromId)) get().addConnected(branch.fromId, branch.dir, branch.reverse);
      else get().addConnected(id, "down", false);
    },

    select: (selectedIds) => set({ selectedIds, editingId: null }),

    toggleSelect: (id) =>
      set((s) => ({
        selectedIds: s.selectedIds.includes(id) ? s.selectedIds.filter((other) => other !== id) : [...s.selectedIds, id],
        editingId: null,
      })),

    updateElement: (el) => {
      set((s) => ({ elements: s.elements.map((other) => (other.id === el.id ? el : other)) }));
      save();
    },

    moveSelected: (dx, dy) => {
      const ids = selection();
      if (!ids.size) return;
      const by = (p: Point) => ({ x: p.x + dx, y: p.y + dy });
      set((s) => ({
        elements: s.elements.map((e) => {
          if (ids.has(e.id)) return translate(e, dx, dy);
          if (!isArrow(e)) return e;
          // only the end that's attached to something moving follows it
          const start = ids.has(e.startShapeId ?? "");
          const end = ids.has(e.endShapeId ?? "");
          return start || end ? { ...e, start: start ? by(e.start) : e.start, end: end ? by(e.end) : e.end } : e;
        }),
      }));
      save();
    },

    beginEdit: (id) => set({ selectedIds: [id], editingId: id, tool: "select" }),

    commitText: (id, raw) => {
      const s = get();
      const el = s.elements.find((e) => e.id === id);
      const text = raw.trimEnd();
      const fresh = s.freshId === id;
      if (s.editingId === id) set({ editingId: null });
      set({ freshId: null });
      if (!el) return;
      if (isArrow(el)) {
        if (text !== (el.label ?? "")) commit(s.elements.map((e) => (e.id === id ? { ...el, label: text || undefined } : e)));
        return;
      }
      if (!isBox(el)) return;
      if (el.kind === "text" && !text) {
        // nothing was written, so leave no trace of it
        if (fresh) set({ elements: s.elements.filter((e) => e.id !== id), history: s.history.slice(0, -1), selectedIds: [] });
        else get().remove([id]);
        save();
        return;
      }
      if (text === (el.text ?? "")) return;
      const next = fitToText({ ...el, text });
      const branch = fresh ? branches.get(id) : undefined;
      const from = branch && s.elements.find((e) => e.id === branch.fromId);
      if (branch && from && isBox(from)) {
        // a long label may have grown into its neighbour: slide outward until it's clear
        const axis = branch.dir === "up" || branch.dir === "down" ? "x" : "y";
        const size = axis === "x" ? "w" : "h";
        const out = next[axis] + next[size] / 2 >= from[axis] + from[size] / 2 ? 1 : -1;
        const others = s.elements.filter((e): e is BoxShape => isBox(e) && e.id !== id);
        for (let i = 0; i < 100 && others.some((o) => overlaps(next, o, 30)); i++) next[axis] += out * 10;
      }
      const elements = s.elements.map((e) => {
        if (e.id === id) return next;
        if (next.kind !== "array" || !isArrow(e)) return e;
        const pinned = { ...e };
        if (e.startShapeId === id && e.startAnchor) pinned.startAnchor = followCell(e.startAnchor, el, next);
        if (e.endShapeId === id && e.endAnchor) pinned.endAnchor = followCell(e.endAnchor, el, next);
        return pinned;
      });
      // creating and labelling a box is one step to undo, not two
      if (fresh) {
        set({ elements });
        save();
      } else commit(elements);
    },

    remove: (list, recordHistory = true) => {
      const s = get();
      const ids = new Set(list);
      if (!ids.size) return;
      const elements = s.elements.filter(
        (e) => !ids.has(e.id) && !(isArrow(e) && (ids.has(e.startShapeId ?? "") || ids.has(e.endShapeId ?? "")))
      );
      const cleared = { selectedIds: s.selectedIds.filter((id) => !ids.has(id)), editingId: null };
      if (recordHistory) commit(elements, cleared);
      else {
        set({ elements, ...cleared });
        save();
      }
    },

    beginHistory: () => set((s) => ({ history: [...s.history.slice(-100), s.elements] })),

    copySelected: () => {
      const s = get();
      const ids = selection();
      clipboard = s.elements.filter(
        (e) => ids.has(e.id) || (isArrow(e) && ids.has(e.startShapeId ?? "") && ids.has(e.endShapeId ?? ""))
      );
      set({ pasteCount: 0 });
    },

    duplicateSelected: () => {
      const kept = clipboard;
      get().copySelected();
      const originals = clipboard;
      placeCopies(originals, { x: 24, y: 24 });
      clipboard = kept;
    },

    pasteClipboard: () => {
      if (!clipboard.length) return;
      const s = get();
      const target = dropPoint();
      const all = clipboard.map(bounds);
      const cx = (Math.min(...all.map((b) => b.x)) + Math.max(...all.map((b) => b.x + b.w))) / 2;
      const cy = (Math.min(...all.map((b) => b.y)) + Math.max(...all.map((b) => b.y + b.h))) / 2;
      const cascade = (s.pasteCount % 5) * 24;
      placeCopies(clipboard, { x: target.x - cx + cascade, y: target.y - cy + cascade });
      set({ pasteCount: s.pasteCount + 1 });
    },

    saveToFile: () => {
      const s = get();
      const name = s.docs.find((d) => d.id === s.activeDocId)?.name ?? "sketch";
      const file: SketchFile = { app: "sketchflow", version: 1, name, elements: s.elements };
      download(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }), `${name}.sketchflow.json`);
    },

    loadFromFile: (file) => {
      file
        .text()
        .then((text) => {
          const parsed = JSON.parse(text) as SketchFile;
          if (parsed.app !== "sketchflow" || !Array.isArray(parsed.elements)) throw new Error("not a sketchflow file");
          claimIds(parsed.elements);
          // open it as its own sketch rather than over whatever is on screen
          get().createDoc(parsed.elements);
          if (parsed.name) get().renameDoc(get().activeDocId, parsed.name);
        })
        .catch((error) => window.alert(`Could not load file: ${error.message}`));
    },

    undo: () => {
      const s = get();
      if (!s.history.length) return;
      const elements = s.history[s.history.length - 1];
      const earlier = s.redoBase === s.elements ? s.redoStack : [];
      set({
        elements, history: s.history.slice(0, -1), redoStack: [...earlier, s.elements], redoBase: elements,
        selectedIds: [], editingId: null, freshId: null,
      });
      save();
    },

    redo: () => {
      const s = get();
      if (s.redoBase !== s.elements || !s.redoStack.length) return;
      const elements = s.redoStack[s.redoStack.length - 1];
      commit(elements, { redoStack: s.redoStack.slice(0, -1), redoBase: elements, selectedIds: [], editingId: null });
    },

    arrangeSelected: (mode) => {
      const s = get();
      const ids = selection();
      // connected arrows follow their boxes, so only the boxes and ink get lined up
      const rects = s.elements.filter((e) => ids.has(e.id) && !isArrow(e)).map((e) => ({ id: e.id, ...bounds(e) }));
      if (rects.length < 2) return;
      const shift = new Map<string, Point>();
      if (mode === "center" || mode === "middle") {
        const x = (Math.min(...rects.map((r) => r.x)) + Math.max(...rects.map((r) => r.x + r.w))) / 2;
        const y = (Math.min(...rects.map((r) => r.y)) + Math.max(...rects.map((r) => r.y + r.h))) / 2;
        for (const r of rects) shift.set(r.id, mode === "center" ? { x: x - r.x - r.w / 2, y: 0 } : { x: 0, y: y - r.y - r.h / 2 });
      } else {
        // even gaps between neighbours, whatever their sizes
        const [pos, size] = mode === "distribute-x" ? (["x", "w"] as const) : (["y", "h"] as const);
        const sorted = [...rects].sort((a, b) => a[pos] - b[pos]);
        const last = sorted[sorted.length - 1];
        const gap = (last[pos] + last[size] - sorted[0][pos] - sorted.reduce((sum, r) => sum + r[size], 0)) / (sorted.length - 1);
        let at = sorted[0][pos];
        for (const r of sorted) {
          shift.set(r.id, pos === "x" ? { x: at - r.x, y: 0 } : { x: 0, y: at - r.y });
          at += r[size] + gap;
        }
      }
      commit(s.elements.map((e) => { const d = shift.get(e.id); return d ? translate(e, d.x, d.y) : e; }));
    },

    switchDoc: (id) => {
      const s = get();
      if (id === s.activeDocId) return;
      save();
      const next = docData.get(id) ?? { elements: [] };
      saveIndexNow(s.docs, id);
      set({ ...blankSession, activeDocId: id, elements: next.elements, pan: next.pan ?? { x: 0, y: 0 }, zoom: next.zoom ?? 1 });
    },

    createDoc: (elements = []) => {
      save();
      const s = get();
      const meta: DocMeta = { id: genDocId(), name: `Sketch ${s.docs.length + 1}`, createdAt: Date.now() };
      const docsNew = [...s.docs, meta];
      saveIndexNow(docsNew, meta.id);
      set({ ...blankSession, docs: docsNew, activeDocId: meta.id, elements, pan: { x: 0, y: 0 }, zoom: 1 });
      get().fitView();
    },

    renameDoc: (id, name) =>
      set((s) => {
        const docsNew = s.docs.map((d) => (d.id === id ? { ...d, name } : d));
        saveIndexNow(docsNew, s.activeDocId);
        return { docs: docsNew };
      }),

    deleteDoc: (id) =>
      set((s) => {
        let docsNew = s.docs.filter((d) => d.id !== id);
        unsaved.delete(id);
        docData.delete(id);
        localStorage.removeItem(docKey(id));
        if (!docsNew.length) {
          const meta: DocMeta = { id: genDocId(), name: "My sketch", createdAt: Date.now() };
          docsNew = [meta];
          docData.set(meta.id, { elements: [] });
          persistDoc(meta.id, { elements: [] });
        }
        const active = id === s.activeDocId ? docsNew[0].id : s.activeDocId;
        saveIndexNow(docsNew, active);
        if (id === s.activeDocId) {
          const next = docData.get(active) ?? { elements: [] };
          docData.set(active, next);
          return {
            docs: docsNew,
            activeDocId: active,
            elements: next.elements ?? [],
            pan: next.pan ?? { x: 0, y: 0 },
            zoom: next.zoom ?? 1,
            ...blankSession,
          };
        }
        return { docs: docsNew };
      }),
  };

  /** Add offset copies of elements, keeping arrows attached to their copied boxes. */
  function placeCopies(originals: Element[], by: Point) {
    const idMap = new Map(originals.map((e) => [e.id, genId()]));
    const copies = originals.map((e) => {
      const copy = { ...translate(e, by.x, by.y), id: idMap.get(e.id)!, seed: genSeed() };
      if (!isArrow(copy)) return copy;
      const startShapeId = idMap.get(copy.startShapeId ?? "");
      const endShapeId = idMap.get(copy.endShapeId ?? "");
      return {
        ...copy, startShapeId, endShapeId,
        startAnchor: startShapeId ? copy.startAnchor : undefined,
        endAnchor: endShapeId ? copy.endAnchor : undefined,
      };
    });
    commit([...get().elements, ...copies], { selectedIds: copies.map((c) => c.id), editingId: null, tool: "select" });
  }
});
