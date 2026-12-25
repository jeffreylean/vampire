# Vampire

An infinite canvas in your browser. Draw boxes, cards, notes and arrows, write by hand, drop in pictures.
There is no account and nothing to log in to: your canvases stay in your own browser.

Vampire is written in [Blood](https://github.com/anomalyco/blood), the renderer included. The page draws
every pixel itself in WebAssembly.

![Vampire](screenshot.png)

## Build and start

You need Blood 0.0.19, Node 22 or newer, and LLVM 19 or newer (`brew install llvm@20 lld@20`;
`LLVM_VERSION` picks another).

```sh
npm run build
npm start
```

Then open <http://localhost:1897>. Only browsers on your own computer can reach it. `PORT=1898 npm start`
takes another port.

You need a recent browser, for WebAssembly SIMD among other things. Vampire is tested in Chrome.

## Your canvases

Your browser keeps them, in its own storage for the address you opened. So they are only in that browser,
on that computer, and at that address: another browser, or another port, starts with none.

- When you clear the browser's data for the page, your canvases are deleted.
- Safari may clear a site's data when you haven't visited it for a week. The page asks the browser to keep
  it, but a browser needn't agree.
- In a private window they are gone when you close it.

Every change is kept as you make it, and tabs with the same canvas stay the same. When the browser has no room
left, the page says "Not saved" and tries again until there is.

To have a canvas outside the browser, save it as a Vampire file (`.vampire`), from the same place as PNG, SVG
and PDF. It has the whole canvas and its pictures. To get it back, in any browser, drop the file on the page or
press "Open a file" in the list of canvases. It becomes a new canvas.

A canvas you throw away goes to the trash, at the end of the list of canvases. You can bring it back from there.
Nothing leaves the trash by itself: "Empty the trash" deletes all that is in it for good, which can't be undone.

## Put it online

Build it, then upload the folder `web` as it is to any host for static files. The address has to begin with
`https`: at any other, browsers keep from a page what Vampire needs, and it says that it can't run there. Everybody
who opens it has canvases of their own, in their own browser.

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

An agent that can run JavaScript in the page has `vampire.do`:

```js
vampire.do("read")               // what is kept of the open canvas, as JSON
vampire.do("make Sign-in flow")  // a new canvas with this title
vampire.do("act Undo")
```

It also takes `open <name>`, `title <text>`, `double`, `trash`, `shelf`, `stow`, `save png|svg|pdf|vampire`,
`picture`, `upload`, `snapshot`, `copy`, `cut`, `paste`, `link <address>`, `dark` and `day`. After `act` comes
the name of a command, as in [act.blood](pkg/desk/src/act.blood). [docs/DESIGN.md](docs/DESIGN.md) has
every kind of item and its fields.

## How it is laid out

| | |
|---|---|
| `pkg/pixel` | shapes, letters and pictures, as pixels, SVG and PDF |
| `pkg/board` | items, and the changes to them |
| `pkg/look` | what each item looks like |
| `pkg/desk` | tools, selection, undo, and keeping tabs in step |
| `pkg/bars` | the bars, panels, menus and sheets |
| `pkg/page`, `web` | the page, and the JavaScript around it |
| `serve.mjs` | serves the folder `web` to your own computer |
| `pkg/scene` | meshes in 3D; not used yet |

```sh
blood check
blood test
npm run check
```

The last one drives the built page in a Chrome of its own, without a window.

The canvas uses [Inter](https://rsms.me/inter/). The titles use Eclipse Book, a subset of Linux Libertine
G Bold, with Inter for missing letters. Both fonts use the SIL Open Font License 1.1
([Inter](web/Inter-LICENSE.txt), [Eclipse Book](web/EclipseBook-LICENSE.txt)).
