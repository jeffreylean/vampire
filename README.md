# Vampire

A blood-themed infinite canvas with live diagrams and real-time 3D, written in
[Blood](https://github.com/anomalyco/blood), renderer included. An experiment.

![Vampire: cards wired together, driving 3D objects, under dripping blood](screenshot.png)

`web/canvas.wasm` imports nothing from the browser. It rasterizes every
frame itself, and `web/host.js` forwards events and shows the picture.

## Run

Open `vampire.html`, or serve `web/` with any file server.

- Drag from a card's right port to another card to wire them. Wires carry the
  signal, so scopes and 3D objects react to whatever reaches them.
- Drag inside a 3D card to turn it; drag its header to move it.
- Scroll to pan, Ctrl or Cmd and scroll (or pinch) to zoom, Space to drag the canvas.
- V select, H pan, A wire, P draw, E erase, F show everything, Delete, Ctrl or Cmd
  Z, D and A. Double-click a card to type in it.

## Build

Needs Blood 0.0.19, LLVM 19 or newer (`LLVM_VERSION` picks one, 20 by default) and Node.
`web/canvas.wasm` and `vampire.html` are built files, committed so the canvas opens without a build.

```sh
./build.sh --release --opt 3 && node tools/bundle.mjs
blood test
```

## Files

| File | What it does |
|---|---|
| `src/raster.blood` | Anti-aliased shapes, strokes and polygons, on SIMD |
| `src/font.blood` | Reads TrueType fonts, caches glyphs, measures text for `ui` |
| `src/space.blood` | 3D: meshes, lighting, depth-buffered triangles |
| `src/model.blood` | Cards, wires and the signals running through them |
| `src/app.blood`, `src/draw.blood` | Tools, camera, undo; what a frame looks like |
| `src/chrome.blood` | Toolbar and inspector, with Blood's `ui` and `ui.kit` packages |
| `src/paint.blood` | Draws what `ui` lays out |
| `src/ink.blood` | The blood theme, by night and by day |
| `src/store.blood`, `src/web.blood` | Saving; what the page calls |

The fonts are [Inter](https://rsms.me/inter/), under the SIL Open Font License 1.1.
