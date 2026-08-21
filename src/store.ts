import { create } from "zustand";
import type { BoxShape, Element, TextStyle } from "./engine/types";
import { isArrow, isBox } from "./engine/types";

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
  tool: Tool;
  history: Element[][];
  preview: [number, number][] | null;
  arrowPreview: Element | null;
  pan: { x: number; y: number };
  zoom: number;
  editingId: string | null;
  setPan: (pan: { x: number; y: number }) => void;
  setZoom: (zoom: number) => void;
  setFill: (color: string | undefined) => void;
  setTextStyle: (style: Partial<TextStyle>) => void;
  setTool: (t: Tool) => void;
  add: (e: Element) => void;
  stamp: (kind: ShapeKind, x: number, y: number) => void;
  select: (id: string | null) => void;
  updateElement: (el: Element) => void;
  moveSelected: (dx: number, dy: number) => void;
  beginEdit: (id: string) => void;
  endEdit: () => void;
  deleteSelected: () => void;
  beginHistory: () => void;
  undo: () => void;
  switchDoc: (id: string) => void;
  createDoc: () => void;
  renameDoc: (id: string, name: string) => void;
  deleteDoc: (id: string) => void;
}

import type { ShapeKind } from "./engine/types";

let nextId = 1;
export const genId = () => `el-${nextId++}`;
export const genSeed = () => Math.floor(Math.random() * 2 ** 31);
const genDocId = () => `doc-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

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
  try {
    localStorage.setItem(docKey(id), JSON.stringify(data));
  } catch {
    /* storage full */
  }
}

const initialElements = docData.get(activeDocId)?.elements ?? [];
if (!initialElements.length && !docData.has(activeDocId)) {
  // brand-new install: seed the first sketch with a small starter diagram
  initialElements.push(
    { id: genId(), kind: "rect", x: 120, y: 140, w: 180, h: 90, seed: genSeed() } as BoxShape,
    { id: genId(), kind: "ellipse", x: 460, y: 320, w: 200, h: 120, seed: genSeed() } as BoxShape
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
    tool: "select",
    history: [],
    preview: null,
    arrowPreview: null,
    pan: docData.get(activeDocId)?.pan ?? { x: 0, y: 0 },
    zoom: docData.get(activeDocId)?.zoom ?? 1,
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

    setTool: (tool) => set({ tool, selectedId: null, editingId: null }),

    add: (e) =>
      set((s) => {
        persistDoc(s.activeDocId, { elements: [...s.elements, e], pan: s.pan, zoom: s.zoom });
        return {
          elements: [...s.elements, e],
          history: [...s.history.slice(-50), s.elements],
          selectedId: e.id,
        };
      }),

    stamp: (kind, x, y) => {
      const w = 180;
      const h = kind === "ellipse" ? 120 : 100;
      get().add({ id: genId(), kind, x: x - w / 2, y: y - h / 2, w, h, seed: genSeed() } as BoxShape);
    },

    select: (selectedId) => set({ selectedId, editingId: null }),

    updateElement: (el) =>
      set((s) => {
        const elements = s.elements.map((e2) => (e2.id === el.id ? el : e2));
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return { elements };
      }),

    moveSelected: (dx, dy) =>
      set((s) => {
        if (!s.selectedId) return {};
        const id = s.selectedId;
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
          isArrow(e) && (e.startShapeId === id || e.endShapeId === id);
        const elements = s.elements.map((e) =>
          e.id === id || attached(e) ? translate(e) : e
        );
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return { elements };
      }),

    beginEdit: (id) => set({ selectedId: id, editingId: id }),
    endEdit: () => set({ editingId: null }),

    deleteSelected: () =>
      set((s) => {
        if (!s.selectedId) return {};
        const id = s.selectedId;
        const elements = s.elements.filter(
          (e) =>
            e.id !== id &&
            !(isArrow(e) && (e.startShapeId === id || e.endShapeId === id))
        );
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return {
          elements,
          history: [...s.history.slice(-50), s.elements],
          selectedId: null,
          editingId: null,
        };
      }),

    beginHistory: () => set((s) => ({ history: [...s.history.slice(-50), s.elements] })),

    undo: () =>
      set((s) => {
        if (!s.history.length) return {};
        const elements = s.history[s.history.length - 1];
        persistDoc(s.activeDocId, { elements, pan: s.pan, zoom: s.zoom });
        return {
          elements,
          history: s.history.slice(0, -1),
          selectedId: null,
          editingId: null,
        };
      }),

    switchDoc: (id) => {
      const s = get();
      if (id === s.activeDocId) return;
      // save current view into the outgoing doc
      persistDoc(s.activeDocId, { elements: s.elements, pan: s.pan, zoom: s.zoom });
      const next = docData.get(id) ?? { elements: [] };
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

    createDoc: () => {
      const s = get();
      persistDoc(s.activeDocId, { elements: s.elements, pan: s.pan, zoom: s.zoom });
      const meta: DocMeta = { id: genDocId(), name: `Sketch ${s.docs.length + 1}`, createdAt: Date.now() };
      const docsNew = [...s.docs, meta];
      docData.set(meta.id, { elements: [] });
      persistDoc(meta.id, { elements: [] });
      saveIndexNow(docsNew, meta.id);
      set({
        docs: docsNew,
        activeDocId: meta.id,
        elements: [],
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
