# sketchflow

Hand-drawn diagramming in your browser. Draw rough shapes — they snap into clean,
print-style geometry. Wire them with elbow arrows, label them, fill them, and export.

- Local-first: everything lives in your browser's storage, no account, no server
- Shape recognition: scribble a box/circle/diamond/triangle/star and it snaps clean
- 20 shape stamps, elbow arrows that follow shapes, text with font/style controls
- Multiple sketches, per-sketch pan/zoom memory, undo, autosave
- Export to PNG / SVG
- Animated landing page showing the drawing process

## Stack

Vite + React + TypeScript + Zustand + Rough.js. Pure CSS animations on the landing page.

## Dev

    npm install
    npm run dev      # http://localhost:5174
    npm run build    # typecheck + production build to dist/

## Deploy

Static site (no backend) — deploys anywhere. On Vercel: import the repo, framework
preset "Vite", done.
