# Vampire

An infinite canvas for you and your AI agents, on your own Mac. Draw boxes, cards, notes and arrows,
write by hand, drop in pictures. An agent works on the same canvas through a small HTTP API, and you see
what it does as it does it.

Vampire is written in [Blood](https://github.com/anomalyco/blood), the renderer included. The page draws
every pixel itself in WebAssembly.

![Vampire](screenshot.png)

## Build and start

You need Blood 0.0.19 and LLVM 19 or newer (`brew install llvm@20 lld@20`; `LLVM_VERSION` picks another).

```sh
./build.sh --release --opt 3
blood build vampire.main -o vampire
./vampire
```

Then open <http://localhost:1897>. Only programs on your own computer can reach it. `--port` takes
another port, and `--web` says where the `web` folder is when you start Vampire from somewhere else.

You need a recent browser, for WebAssembly SIMD among other things. Vampire is tested in Chrome.

## Your canvases

They are in `~/Library/Application Support/Vampire/canvases`, a folder for each, with every change in
`log.jsonl` and the pictures in `assets`. `--data` or `$VAMPIRE_DATA` keeps them elsewhere. A canvas you
throw away goes to the `trash` folder beside them.

Nothing waits for the server. If it stops, go on drawing: the page keeps what you did, also when you
close it, and sends it when the server is back.

## Keys

| | |
|---|---|
| Tools | V select, H hand, R rectangle, O ellipse, D diamond, C card, A arrow, P pen, T text, N note, E eraser, M highlighter, L lasso, K laser, F frame; Q keeps the tool in hand |
| Move about | scroll, or Space and drag; ⌘ and scroll, or pinch, to zoom; ⇧1 everything, ⇧2 the selection, ⇧0 100 % |
| Edit | Enter or a double click to type, ⌘Z, ⇧⌘Z, ⌘D, ⌘G, ⌘K link, ⌘F find |
| Arrange | arrow keys, ⌘] and ⌘[ forward and back, ⇧H and ⇧V flip |
| All of them | ? |

The crescent marks the tool in hand. Click the moon to change the light. To pick a tool from the
wheel, click the star or press the backtick key. You can also hold either one, move towards the tool
and release. On a phone, open **More tools** at the end of the arc.

Right-click, press and hold on a touch screen, or use the Menu key or Shift+F10 for commands.
Press the centre to close the menu.

Drag from a ring beside an item to draw an arrow from it. Hold ⌘ while you drag to stop things falling
into line.

## For agents

```sh
curl localhost:1897/api/canvases
curl localhost:1897/api/canvases/plan
curl localhost:1897/api/canvases/plan/ops -d '{"by": "ai", "turn": "1", "key": "1",
  "ops": [{"op": "put", "item": {"id": "a", "kind": "card", "x": 0, "y": 0, "w": 200, "text": "Hello"}}]}'
curl "localhost:1897/api/canvases/plan/export?as=png" -o plan.png
```

[docs/DESIGN.md](docs/DESIGN.md) has every request, kind of item and field.

## How it is laid out

| | |
|---|---|
| `pkg/pixel` | shapes, letters and pictures, as pixels, SVG and PDF |
| `pkg/board` | items, and the changes to them |
| `pkg/look` | what each item looks like |
| `pkg/desk` | tools, selection, undo, and keeping in step with the server |
| `pkg/bars` | the bars, panels, menus and sheets |
| `pkg/page`, `web` | the page, and the JavaScript around it |
| `pkg/server` | the program `vampire`: the API, the files, and pictures without a browser |
| `pkg/scene` | meshes in 3D; not used yet |

```sh
blood check
blood test
node pkg/server/check/drive.mjs ./vampire
node pkg/page/check/drive.mjs ./vampire
```

The last one drives the page in a Chrome of its own, without a window, and needs Node 22 or newer.

The canvas uses [Inter](https://rsms.me/inter/). The titles use Eclipse Book, a subset of Linux Libertine
G Bold, with Inter for missing letters. Both fonts use the SIL Open Font License 1.1
([Inter](web/Inter-LICENSE.txt), [Eclipse Book](web/EclipseBook-LICENSE.txt)).
