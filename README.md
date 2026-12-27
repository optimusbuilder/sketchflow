# sketchflow

A plain page for jotting and quick diagrams while reading. Pencil strokes stay pencil
strokes; boxes, arrows and text look hand-drawn.

- **Pencil** (`P`): draw or write. Hold still at the end of a stroke to snap it: a loop
  becomes a shape, a line becomes an arrow attached to whatever it touches
- **Box** (`B`): appears at the cursor, ready to type. `⌘`+arrow key adds a joined box in that direction
  (`⇧` reverses the arrow), `Tab` adds another like the last one
- **Cylinder** (`C`): the same, for databases
- **Array** (`R`): type `3, 7, 1, 9` and the cells draw themselves; `⇧Enter` adds a row
- **Text** (`T`) also starts at the cursor; **arrow** (`A`), **eraser** (`E`), **select** (`V`)
- `⌘V` drops copied text on the page; `⇧⌥C` copies the drawing as an image
- Everything is saved in this browser's storage. "Save to file" makes a backup

The `?` button lists every shortcut.

## Dev

    npm install
    npm run dev      # http://localhost:5173
    npm run build    # typecheck + production build to dist/

Vite, React, TypeScript, Zustand, Rough.js, perfect-freehand. The handwriting font is
[Excalifont](https://plus.excalidraw.com/excalifont) by Excalidraw (SIL OFL 1.1).
It's a static site with no backend, so it deploys anywhere.
