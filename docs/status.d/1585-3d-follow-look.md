---
section: session-log
---
- **2026-12-28 · artifact session, builder 3** – **3D views follow the look (#1585).** `ui/pagecolour.ts` is now the one place that turns page tokens into colours for maps, 3D scenes and canvases: `cssColour`, `tokenColor`, `usePageLook()` (changes when the look, or light and dark, does) and `useTokenColors(read)` for a scene's colours. `usePageColour` in `mapkit.ts` is gone; import from `pagecolour.ts`. A scene that builds coloured parts must rebuild or repaint when `data.colors` is a new object. Not done here: `ProcessFlow.tsx` keeps its old colours until its counts or size change; it is being rebuilt under #1415.
