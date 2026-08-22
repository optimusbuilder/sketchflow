import { create } from "zustand";
import type { BoxShape, Element, ShapeKind, TextStyle } from "./engine/types";
import { isArrow, isBox } from "./engine/types";
import { bounds } from "./engine/geometry";

export interface SketchFile {
  app: "sketchflow";
  version: 1;
  name: string;
  elements: Element[];
}

export type Tool = "select" | "draw" | "arrow";

export interface DocMeta {
  id: string;
  name: string;
  createdAt: number;
}

interface Store {
  docs: DocMeta[];
  activeDocId: string;
  elements: Element[];
  selectedId: string | null;
  selectedIds: string[];
  tool: Tool;
  history: Element[][];
  preview: [number, number][] | null;
  arrowPreview: Element | null;
  recognition: { kind: ShapeKind; box: { x: number; y: number; w: number; h: number }; points: [number, number][] } | null;
  pan: { x: number; y: number };
  zoom: number;
  /** last cursor position in world coords, for paste placement */
  cursorWorld: { x: number; y: number; onCanvas: boolean };
  /** consecutive pastes cascade so they don't stack invisibly */
  pasteCount: number;
  editingId: string | null;
  setPan: (pan: { x: number; y: number }) => void;
  setZoom: (zoom: number) => void;
  setFill: (color: string | undefined) => void;
  setTextStyle: (style: Partial<TextStyle>) => void;
  setTool: (t: Tool) => void;
  add: (e: Element) => void;
  suggestRecognition: (candidate: { kind: ShapeKind; box: { x: number; y: number; w: number; h: number }; points: [number, number][] }) => void;
  acceptRecognition: () => void;
  rejectRecognition: () => void;
  stamp: (kind: ShapeKind, x: number, y: number) => void;
  select: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  selectMany: (ids: string[]) => void;
  updateElement: (el: Element) => void;
  moveSelected: (dx: number, dy: number) => void;
  beginEdit: (id: string) => void;
  endEdit: () => void;
  deleteSelected: () => void;
  beginHistory: () => void;
  undo: () => void;
  copySelected: (cut: boolean) => void;
  pasteClipboard: () => void;
  saveToFile: () => void;
  loadFromFile: (file: File) => void;
  arrangeSelected: (mode: "left" | "center" | "right" | "top" | "middle" | "bottom" | "distribute-x" | "distribute-y") => void;
  switchDoc: (id: string) => void;
  createDoc: (templateElements?: Element[]) => void;
  renameDoc: (id: string, name: string) => void;
  deleteDoc: (id: string) => void;
}

let nextId = 1;
export const genId = () => `el-${nextId++}`;
export const genSeed = () => Math.floor(Math.random() * 2 ** 31);
const genDocId = () => `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

let clipboard: Element[] = [];

function translateClone(e: Element, dx: number, dy: number): Element {
  if (isBox(e)) return { ...e, x: e.x + dx, y: e.y + dy };
  if (isArrow(e)) return { ...e, start: { x: e.start.x + dx, y: e.start.y + dy }, end: { x: e.end.x + dx, y: e.end.y + dy } };
  return { ...e, points: e.points.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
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
      for (const el of data?.elements ?? []) {
        const m = /^el-(\d+)$/.exec(el.id);
        if (m) nextId = Math.max(nextId, parseInt(m[1]) + 1);
      }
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
      for (const el of legacy.elements) {
        const m = /^el-(\d+)$/.exec(el.id);
        if (m) nextId = Math.max(nextId, parseInt(m[1]) + 1);
      }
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
  try {
    localStorage.setItem(docKey(id), JSON.stringify(data));
  } catch {
    /* storage full */
  }
}

const initialElements = docData.get(activeDocId)?.elements ?? [];
if (!initialElements.length && !docData.has(activeDocId)) {
  // brand-new install: seed the first sketch with a small starter diagram
  const r = genId();
  const d = genId();
  const e = genId();
  initialElements.push(
    { id: r, kind: "rounded-rect", x: 90, y: 150, w: 170, h: 80, seed: genSeed(), fill: "#a3be8c", text: "start", textStyle: { fontSize: 18 } } as BoxShape,
    { id: d, kind: "diamond", x: 340, y: 120, w: 160, h: 140, seed: genSeed(), fill: "#ebcb8b", text: "ok?" } as BoxShape,
    { id: e, kind: "ellipse", x: 590, y: 140, w: 190, h: 110, seed: genSeed(), fill: "#88c0d0", text: "ship it", textStyle: { fontSize: 20, bold: true } } as BoxShape,
    { id: genId(), start: { x: 260, y: 190 }, end: { x: 338, y: 190 }, startShapeId: r, endShapeId: d, seed: genSeed() },
    { id: genId(), start: { x: 500, y: 190 }, end: { x: 588, y: 195 }, startShapeId: d, endShapeId: e, seed: genSeed() }
  );
  docData.set(activeDocId, { elements: initialElements });
  persistDoc(activeDocId, { elements: initialElements });
}

export const useStore = create<Store>((set, get) => {
  function saveActive(extra?: Partial<DocData>) {
    const s = get();
    persistDoc(s.activeDocId, {
      elements: s.elements,
      pan: s.pan,
      zoom: s.zoom,
      ...extra,
    });
  }

  return {
    docs,
    activeDocId,
    elements: initialElements,
    selectedId: null,
    selectedIds: [],
    tool: "select",
    history: [],
    preview: null,
    arrowPreview: null,
    recognition: null,
  pan: docData.get(activeDocId)?.pan ?? { x: 0, y: 0 },
  zoom: docData.get(activeDocId)?.zoom ?? 1,
  cursorWorld: { x: 0, y: 0, onCanvas: false },
  pasteCount: 0,
    editingId: null,

    setPan: (pan) => {
      set({ pan });
      saveActive();
    },

    setZoom: (zoom) => {
      set({ zoom: Math.min(4, Math.max(0.25, zoom)) });
      saveActive();
    },

    setFill: (color) =>
      set((s) => {
        if (!s.selectedId) return {};
        const elements = s.elements.map((e) =>
          e.id === s.selectedId && isBox(e)
            ? { ...e, fill: color === undefined ? undefined : color }
            : e
        );
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return { history: [...s.history.slice(-50), s.elements], elements };
      }),

    setTextStyle: (style) =>
      set((s) => {
        if (!s.selectedId) return {};
        const elements = s.elements.map((e) =>
          e.id === s.selectedId && isBox(e)
            ? { ...e, textStyle: { ...e.textStyle, ...style } }
            : e
        );
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return { history: [...s.history.slice(-50), s.elements], elements };
      }),

    setTool: (tool) => set({ tool, selectedId: null, selectedIds: [], editingId: null }),

    add: (e) =>
      set((s) => {
        persistDoc(s.activeDocId, { elements: [...s.elements, e], pan: s.pan, zoom: s.zoom });
        return {
          elements: [...s.elements, e],
          history: [...s.history.slice(-50), s.elements],
          selectedId: e.id,
          selectedIds: [e.id],
        };
      }),

    suggestRecognition: (recognition) => set({ recognition }),

    acceptRecognition: () =>
      set((s) => {
        if (!s.recognition) return {};
        const shape: BoxShape = {
          id: genId(),
          kind: s.recognition.kind,
          ...s.recognition.box,
          seed: genSeed(),
        };
        const elements = [...s.elements, shape];
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return {
          elements,
          history: [...s.history.slice(-50), s.elements],
          selectedId: shape.id,
          selectedIds: [shape.id],
          recognition: null,
        };
      }),

    rejectRecognition: () =>
      set((s) => {
        if (!s.recognition) return {};
        const stroke = { id: genId(), points: s.recognition.points, seed: genSeed() };
        const elements = [...s.elements, stroke];
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return {
          elements,
          history: [...s.history.slice(-50), s.elements],
          selectedId: stroke.id,
          selectedIds: [stroke.id],
          recognition: null,
        };
      }),

    stamp: (kind, x, y) => {
      const w = 180;
      const h = kind === "ellipse" ? 120 : 100;
      get().add({ id: genId(), kind, x: x - w / 2, y: y - h / 2, w, h, seed: genSeed() } as BoxShape);
    },

    select: (selectedId) => set({ selectedId, selectedIds: selectedId ? [selectedId] : [], editingId: null }),

    toggleSelect: (id) =>
      set((s) => {
        const selectedIds = s.selectedIds.includes(id)
          ? s.selectedIds.filter((selected) => selected !== id)
          : [...s.selectedIds, id];
        return { selectedIds, selectedId: selectedIds.at(-1) ?? null, editingId: null };
      }),

    selectMany: (selectedIds) => set({ selectedIds, selectedId: selectedIds.at(-1) ?? null, editingId: null }),

    updateElement: (el) =>
      set((s) => {
        const elements = s.elements.map((e2) => (e2.id === el.id ? el : e2));
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return { elements };
      }),

    moveSelected: (dx, dy) =>
      set((s) => {
        if (!s.selectedIds.length) return {};
        const ids = new Set(s.selectedIds);
        const translate = (e: Element): Element => {
          if (isBox(e)) return { ...e, x: e.x + dx, y: e.y + dy };
          if (isArrow(e))
            return {
              ...e,
              start: { x: e.start.x + dx, y: e.start.y + dy },
              end: { x: e.end.x + dx, y: e.end.y + dy },
            };
          return { ...e, points: e.points.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
        };
        const attached = (e: Element): boolean =>
          isArrow(e) && (ids.has(e.startShapeId ?? "") || ids.has(e.endShapeId ?? ""));
        const elements = s.elements.map((e) =>
          ids.has(e.id) || (attached(e) && !ids.has(e.id)) ? translate(e) : e
        );
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return { elements };
      }),

    beginEdit: (id) => set({ selectedId: id, editingId: id }),
    endEdit: () => set({ editingId: null }),

    deleteSelected: () =>
      set((s) => {
        if (!s.selectedIds.length) return {};
        const ids = new Set(s.selectedIds);
        const elements = s.elements.filter(
          (e) =>
            !ids.has(e.id) &&
            !(isArrow(e) && (ids.has(e.startShapeId ?? "") || ids.has(e.endShapeId ?? "")))
        );
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return {
          elements,
          history: [...s.history.slice(-50), s.elements],
          selectedId: null,
          selectedIds: [],
          editingId: null,
        };
      }),

    beginHistory: () => set((s) => ({ history: [...s.history.slice(-50), s.elements] })),

    copySelected: (cut) =>
      set((s): Partial<Store> => {
        if (!s.selectedIds.length) return {};
        const ids = new Set(s.selectedIds);
        clipboard = s.elements.filter(
          (e) => ids.has(e.id) || (isArrow(e) && (ids.has(e.startShapeId ?? "") || ids.has(e.endShapeId ?? "")))
        );
        if (cut) get().deleteSelected();
        return { pasteCount: 0 };
      }),

    pasteClipboard: () =>
      set((s) => {
        if (!clipboard.length) return {};
        const idMap = new Map<string, string>();
        const clones = clipboard.map((e) => {
          const id = genId();
          idMap.set(e.id, id);
          const clone = structuredClone(e);
          clone.id = id;
          clone.seed = genSeed();
          if ("startShapeId" in clone) clone.startShapeId = undefined;
          if ("endShapeId" in clone) clone.endShapeId = undefined;
          if ("startAnchor" in clone) delete clone.startAnchor;
          if ("endAnchor" in clone) delete clone.endAnchor;
          return clone as Element;
        });
        for (let i = 0; i < clones.length; i++) {
          const original = clipboard[i];
          if (!isArrow(original)) continue;
          const clone = clones[i];
          if (original.startShapeId && idMap.has(original.startShapeId)) {
            (clone as Element & { startShapeId?: string }).startShapeId = idMap.get(original.startShapeId);
            (clone as Element & { startAnchor?: { x: number; y: number } }).startAnchor = original.startAnchor;
          }
          if (original.endShapeId && idMap.has(original.endShapeId)) {
            (clone as Element & { endShapeId?: string }).endShapeId = idMap.get(original.endShapeId);
            (clone as Element & { endAnchor?: { x: number; y: number } }).endAnchor = original.endAnchor;
          }
        }
        // Paste placement: under the cursor when it's over the canvas,
        // otherwise at the viewport center. Consecutive pastes cascade so
        // they don't stack invisibly on top of each other.
        const cascade = (s.pasteCount % 5) * 24;
        let dx: number;
        let dy: number;
        if (s.cursorWorld.onCanvas) {
          dx = s.cursorWorld.x + cascade;
          dy = s.cursorWorld.y + cascade;
        } else {
          dx = -s.pan.x / s.zoom + cascade;
          dy = -s.pan.y / s.zoom + cascade;
        }
        // center the pasted group on the target point
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const c of clones) {
          const r = bounds(c);
          minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
          maxX = Math.max(maxX, r.x + r.w); maxY = Math.max(maxY, r.y + r.h);
        }
        const anchorX = dx - (minX + maxX) / 2;
        const anchorY = dy - (minY + maxY) / 2;
        const elements = [...s.elements, ...clones.map((c) => translateClone(c, anchorX, anchorY))];
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return {
          elements,
          history: [...s.history.slice(-50), s.elements],
          selectedIds: clones.map((c) => c.id),
          selectedId: clones.at(-1)?.id ?? null,
          pasteCount: s.pasteCount + 1,
        };
      }),

    saveToFile: () => {
      const s = get();
      const active = s.docs.find((d) => d.id === s.activeDocId);
      const file: SketchFile = { app: "sketchflow", version: 1, name: active?.name ?? "sketch", elements: s.elements };
      const blob = new Blob([JSON.stringify(file, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(active?.name ?? "sketch").replace(/\s+/g, "-").toLowerCase()}.sketchflow.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    loadFromFile: (file) => {
      file
        .text()
        .then((text) => {
          const parsed = JSON.parse(text) as SketchFile;
          if (parsed.app !== "sketchflow" || !Array.isArray(parsed.elements)) throw new Error("not a sketchflow file");
          for (const el of parsed.elements) {
            const m = /^el-(\d+)$/.exec(el.id);
            if (m) nextId = Math.max(nextId, parseInt(m[1]) + 1);
          }
          set((s) => ({
            elements: parsed.elements,
            history: [...s.history.slice(-50), s.elements],
            selectedIds: [],
            selectedId: null,
            tool: "select",
          }));
          persistDoc(get().activeDocId, { elements: parsed.elements, pan: get().pan, zoom: get().zoom });
        })
        .catch((error) => window.alert(`Could not load file: ${error.message}`));
    },

    undo: () =>
      set((s) => {
        if (!s.history.length) return {};
        const elements = s.history[s.history.length - 1];
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return {
          elements,
          history: s.history.slice(0, -1),
          selectedId: null,
          selectedIds: [],
          editingId: null,
        };
      }),

    arrangeSelected: (mode) =>
      set((s) => {
        const selected = s.elements.filter((e) => s.selectedIds.includes(e.id));
        if (selected.length < 2) return {};
        const translate = (element: Element, dx: number, dy: number): Element => {
          if (isBox(element)) return { ...element, x: element.x + dx, y: element.y + dy };
          if (isArrow(element)) return { ...element, start: { x: element.start.x + dx, y: element.start.y + dy }, end: { x: element.end.x + dx, y: element.end.y + dy } };
          return { ...element, points: element.points.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
        };
        const changes = new Map<string, { dx: number; dy: number }>();
        const rects = selected.map((element) => ({ element, rect: bounds(element) }));
        if (mode === "distribute-x" || mode === "distribute-y") {
          if (rects.length < 3) return {};
          const horizontal = mode === "distribute-x";
          const sorted = [...rects].sort((a, b) => (horizontal ? a.rect.x - b.rect.x : a.rect.y - b.rect.y));
          const first = horizontal ? sorted[0].rect.x : sorted[0].rect.y;
          const lastRect = sorted[sorted.length - 1].rect;
          const last = horizontal ? lastRect.x : lastRect.y;
          const step = (last - first) / (sorted.length - 1);
          sorted.forEach(({ element, rect }, index) => changes.set(element.id, horizontal ? { dx: first + step * index - rect.x, dy: 0 } : { dx: 0, dy: first + step * index - rect.y }));
        } else {
          const all = rects.map(({ rect }) => rect);
          const minX = Math.min(...all.map((r) => r.x));
          const maxX = Math.max(...all.map((r) => r.x + r.w));
          const minY = Math.min(...all.map((r) => r.y));
          const maxY = Math.max(...all.map((r) => r.y + r.h));
          rects.forEach(({ element, rect }) => {
            const dx = mode === "left" ? minX - rect.x : mode === "right" ? maxX - (rect.x + rect.w) : mode === "center" ? (minX + maxX - rect.w) / 2 - rect.x : 0;
            const dy = mode === "top" ? minY - rect.y : mode === "bottom" ? maxY - (rect.y + rect.h) : mode === "middle" ? (minY + maxY - rect.h) / 2 - rect.y : 0;
            changes.set(element.id, { dx, dy });
          });
        }
        const elements = s.elements.map((element) => {
          const change = changes.get(element.id);
          return change ? translate(element, change.dx, change.dy) : element;
        });
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return { elements, history: [...s.history.slice(-50), s.elements] };
      }),

    switchDoc: (id) => {
      const s = get();
      if (id === s.activeDocId) return;
      // save current view into the outgoing doc
      persistDoc(s.activeDocId, { elements: s.elements, pan: s.pan, zoom: s.zoom });
      // Read storage again rather than trusting only the boot-time cache.
      // This also makes a reload/switch cycle deterministic.
      const next = loadJSON<DocData>(docKey(id)) ?? docData.get(id) ?? { elements: [] };
      docData.set(id, next);
      saveIndexNow(s.docs, id);
      set({
        activeDocId: id,
        elements: next.elements ?? [],
        pan: next.pan ?? { x: 0, y: 0 },
        zoom: next.zoom ?? 1,
        selectedId: null,
        editingId: null,
        history: [],
        tool: "select",
      });
    },

    createDoc: (templateElements) => {
      const s = get();
      persistDoc(s.activeDocId, { elements: s.elements, pan: s.pan, zoom: s.zoom });
      const meta: DocMeta = { id: genDocId(), name: `Sketch ${s.docs.length + 1}`, createdAt: Date.now() };
      const docsNew = [...s.docs, meta];
      const seeded = templateElements ?? [];
      docData.set(meta.id, { elements: seeded });
      persistDoc(meta.id, { elements: seeded });
      saveIndexNow(docsNew, meta.id);
      set({
        docs: docsNew,
        activeDocId: meta.id,
        elements: seeded,
        pan: { x: 0, y: 0 },
        zoom: 1,
        selectedId: null,
        editingId: null,
        history: [],
        tool: "select",
      });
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
            selectedId: null,
            editingId: null,
            history: [],
            tool: "select",
          };
        }
        return { docs: docsNew };
      }),
  };
});

function get_state() {
  return useStore.getState();
}
void get_state;
