# How Vampire is built

Vampire is a canvas for a person and their agents, in the browser, written in Blood. This page is
the contract between its packages. Change it in the same commit as the code that departs from it.

## Packages

| Package | What it is | Uses |
|---|---|---|
| `pkg/pixel` | Marks, fonts, text measuring, and the ways out: pixels, SVG, PDF | |
| `pkg/board` | What is on a canvas, the ops that change it, the timed log, geometry | `pixel` |
| `pkg/look` | How each item looks: an item in, a `pixel.Plate` out; the colours | `pixel`, `board` |
| `pkg/scene` | 3D | `pixel`, `math` |
| `pkg/desk` | Editing without a page: tools, selection, handles, snapping, undo, sync | `pixel`, `board` |
| `pkg/bars` | Everything around the canvas: bars, panels, menus, sheets | `desk`, `look` |
| `pkg/page` | The browser build: puts it all together, and the `canvas_*` exports | `desk`, `look`, `bars` |
| `pkg/server` | The `vampire` program: keeps canvases on disk, serves the page and its API | `look`, `http` |
| `web/` | The page's HTML, fonts and the little JavaScript that forwards events | |

The page and the server run the same `board` and `look`, so an agent that asks for a picture sees
what the person sees.

## Effects

Anything outside the program is a service named in `needs`. Nothing passes a time, a seed or a
callback along by hand.

| Outside | Service | In the browser | In `vampire` | In tests |
|---|---|---|---|---|
| time | `std.sys.Clock` | a layer in `pkg/page` over `performance.now` and `Date.now` | `Clock.Live` | `Clock.Test`, moved by hand |
| chance | `std.sys.Random` | a layer in `pkg/page` over `crypto.getRandomValues` | `Random.Live` | `Random.Fixed`, or a layer of its own for each desk where there are two, since their ids must differ |
| disk | `std.sys.Fs` | none | `Fs.Live` | a temporary folder, or `MemFs` |
| the browser: requests, clipboard, links, storage | `page.Browser` | `Browser.Live`, over an `extern service` | none | `Browser.Memory`, which keeps what it was asked |

- `pixel`, `board`, `look` and `scene` need nothing: values in, values out. `desk` and `bars` need
  time, and `desk` needs chance for its ids.
- Name the narrowest service a function uses, not `Host`. Only an entry (`main`, an export, a test)
  has a `provide`.
- What can go wrong is in `fails`, as a type that says what happened. What a caller must make sure of
  is a `requires`, checked when the function is entered.

## Proof

Say what must hold in the strongest way that fits, in this order.

1. **In a type, proved by the compiler.** A state that must not exist can't be written down. `board.Checked` is an
   entry that the reader takes. Its field is `priv` and only `Entry.check` makes one, so an entry that can't be read
   back can't be queued by a page or kept by the server. A number with a limit is a type with a rule, such as
   `type Layer = u32 where self <= 1000000`. The compiler proves the rule wherever a value is made, or refuses. A
   value that must be dealt with exactly once is a `linear struct`.
2. **In a contract, checked when it runs.** `requires` says what the caller must make sure of, and `ensures` what
   comes back. A broken one stops the program and names the caller.
3. **In a model check, proved for a small world.** `pkg/verify` visits every order of events: late news, lost
   answers, a page reloaded, a crash in the middle of a write. It runs the real code, not a copy, and `Proved` is the only answer that
   counts. Give it at least one fault to catch, so that it is known to be able to fail.
4. **In a test**, for what a person would see.

Blood 0.0.19 can't put a rule on a list, and a text with a rule has no methods and no `check`. Use a sealed type
like `board.Checked` there.

## The plane

x grows right, y grows down, one unit is one CSS pixel at 100 %. Angles are radians, clockwise on
screen. An item's box is where it sits before it is turned about its middle.

## Items

One flat record per thing. This JSON is what is on disk, on the wire and what agents write:

```json
{"id": "auth", "kind": "card", "x": 80, "y": 120, "w": 220, "text": "Auth\nChecks the token", "hue": "blue"}
{"id": "a1", "kind": "arrow", "from": "auth", "to": "db", "text": "reads"}
```

A field at its default is left out when written. Unknown fields are refused with an error that names
them, so an agent's typo never passes silently.

| Field | Kinds | Values, default first |
|---|---|---|
| `id` | all | 1 to 64 of `a-z A-Z 0-9 _ - .` |
| `kind` | all | `rect` `ellipse` `diamond` `card` `note` `text` `frame` `arrow` `ink` `image` |
| `x` `y` | all but `arrow` | top left |
| `w` `h` | all but `arrow` `ink` | 0 means fitted to its text; a box is never smaller than its text needs |
| `turn` | all but `arrow` | 0 |
| `z` | all | layer, from -1000000 to 8000000, higher on top, ties by id. A `put` without it goes on top if new, higher than that if need be, and keeps its layer if not. A layer above the limit can be asked for once there has been one as high. Nothing gets another layer unless an op gives it one |
| `text` | all but `ink` `image` | `""`. A card's first line is its title. On an arrow it is the label |
| `hue` | all | `ink` `grey` `red` `orange` `yellow` `green` `blue` `violet` |
| `fill` | shapes, note | `none` `soft` `solid` `hatch`; a note's default is `soft` |
| `dash` | shapes, frame, arrow | `solid` `dashed` `dotted` |
| `width` | shapes, arrow, ink | 2 |
| `rough` | shapes, arrow | 0 clean, 1 by hand, 2 wild |
| `alpha` | all | 1 |
| `size` | with text | 16 |
| `bold` | with text | false |
| `align` | with text | `left` `center` `right`; `center` in shapes |
| `group` | all | `""`. Nested groups are a path, outermost first: `"g1/g2"` |
| `link` | all | `""`, a web address, a mail address after `mailto:`, or `canvas:<name>` |
| `lock` | all | false |
| `by` | all | who made it; `board.stamp` fills in the entry's `by` when it is left out |
| `from` `to` | arrow | an end, below |
| `route` | arrow | `curve` `straight` `elbow` |
| `bend` | arrow | 0; how far the middle is pushed aside |
| `tail` `head` | arrow | `none` `fang` `open` `dot` `ring` `bar`; `head` defaults to `fang` |
| `pts` | ink | `[x, y, pressure, ...]`, from the item's own `x`, `y` |
| `nib` | ink | `pen` `marker` |
| `src` | image | a file in the canvas's `assets` |

**Ends.** `"db"` holds on to an item and picks the best side itself. `{"id": "db", "u": 0, "v": 0.5}`
holds a spot on its box, as a share of its width and height. `{"x": 10, "y": 20}` is loose. An end
also remembers the point it was last at (`"x"`, `"y"` beside `"id"`), and falls back to it if its item
is gone, so an arrow with a missing end still draws. Nothing breaks when items and arrows arrive in
any order. An arrow can't hold on to an arrow. Take items away with `Board.drop`, which leaves the
arrows that held them where they were.

**Frames** hold what lies wholly inside them. That is worked out from geometry when it is needed, never
stored.

## Ops

```json
{"op": "put", "item": {...}}
{"op": "set", "id": "auth", "to": {"x": 100, "fill": null}}
{"op": "del", "id": "auth"}
{"op": "title", "to": "Sign-in flow"}
```

`put` makes or wholly replaces. `set` changes only the fields it names; `null` puts one back to its
default. `set` and `del` of an item that isn't there do nothing. Every op can be applied twice with
the same result. A `put` with a field its kind doesn't have is refused; a `set` ignores one. An `ink`
always has a point, so a `set` that would leave it none is refused too. `Entry.check` has all such rules,
for an entry read from JSON and for one made in memory.

A `Patch` in `board` is an `Item` and a set of fields. One codec and one table of fields serve reading,
writing, `set`, defaults and undo; there is no second list of fields anywhere.

## The log

A canvas is a log of entries, one JSON object a line, in the order the server took them:

```json
{"n": 41, "t": 1766500000123, "by": "me", "turn": "k3-19", "key": "k3-19-0", "ops": [...]}
```

`n` counts up by one. `t` is Unix milliseconds and never goes back. `turn` groups entries that undo
together. `key` is unique to the request, so one sent twice is taken once. What a canvas showed at a
time is its log replayed up to that time: replay, lectures and drawing timed to speech all stand on
this, so nothing that shows may change without an entry.

One gesture is one entry. A drag sends its result when it ends, not every step. A page sends only the
fields that a gesture changed, so two people can change different things about one item at once. A text
that is centred or lined up on the right, and as wide as its words, moves its `x` as it is typed, so there
typing and someone else's move at the same moment still meet: the later one wins.

**Undo** is an entry too: the inverse of the ops being undone, worked out from the board they were
applied to. An inverse `set` gives a field back only if it still holds the value being undone, so
undoing never takes back what someone else did since. To undo a turn, take its entries latest first,
and apply each inverse before working out the next.

**Known gap.** An undo is worked out on the page. If someone else changes the same field while that
undo is on its way to the server, the undo wins and their change is lost. One that got no answer counts as on
its way, since the server may have it. `World.undos_on_their_way` in
`pkg/desk/src/play_tests.blood` and `is_known_gap` in `pkg/desk/src/proof_tests.blood` leave these cases
out, and the one world of the proof where requests are lost doesn't ask what an undo spares. Stage 2 moves
the check to the server.

Someone else's undo isn't spared where it put your own change back: undoing that change takes it away again.
`Moment.spares_others` leaves that out too.

Numbers are kept to as many decimals as the file has (`FIELDS` in `board` says how many), in memory
too, so a page and the server never differ by a rounding.

`drop`, `arrange` and `inverse` answer as many ops as it takes. That can be more than the 5,000 an
entry may have. Whoever sends them splits them into several entries of one `turn`.

**What an undo gives back.** For any board, any entry of yours and any entries of others after it, your
undo changes nothing they wrote and puts back only what you changed. With nobody in between it brings the
board back exactly, layers and all. A redo is the undo of an undo, and all of this holds for it too.

A kind goes back only if nobody has since written a field that the old kind doesn't have. Say you turn a
text into a box and someone fills the box. Undo that, and the person sees the box stay, with its fill and with
the dashes you gave it. What text and box both have, such as the place and the words, goes back.

An item you made goes if nobody wrote anything to it but its layer. A layer isn't content: it changes when
somebody makes room next to it.

**Where a layer goes back to.** What counts is which items lie over and under which. A number is only how a
place is written down. So of all items that nobody else has moved, made or taken away since, an undo puts
those you moved or took away over and under the same ones as before. The order of all items that you didn't
move stays as others left it. An item that your deed knows and that somebody else moved stays on the side of
yours that it was on all along, unless something comes between them that nobody else moved, that is newer
than your step or that your deed doesn't know.

A `Deed` has the items its ops named, as they were before and after. If they moved or took away an item, it
also has the 8 nearest others on each side of the places the item lay at before and after, by id with their
layer (`beside`). For one item that is 32 others at most, less than 3 kB of JSON, however big the canvas.
When all items of a canvas are on one layer, though, one step forward gives another layer to all that lie
above, and then the deed has all of those.

From these the undo works out who was moved, first by you and then since. An item with the layer it had
wasn't moved. Of the others, as few were moved as explain the order now. An item that goes back goes over all
that lay under it and under all that lay over it, of those that nobody moved, and between them where its old
layer says. From there it passes the items next to it that others moved, as far as it lies on another side of
them than before. An item that others have since taken from one side of it to the other stays there. The old
layers come back if they give that order. Otherwise only the items that go back get other ones, and where
there is no room for them their neighbours do.

This works because an item that is passed keeps its layer. `arrange` and `inverse` give other layers only to
what they move and, if there is no room, to what lies next to that on the far side. Keep to this in anything
else that writes layers.

**Where an undo can't tell.** It sees the board, not who did what. In the first two cases one board has two
histories, and they ask for different things:

- `a`, `b`, `c` lie in that order and you bring `a` to the front: `b c a`. Then others set another layer on
  all three, and they lie `b a c`. Either somebody moved `a` down, and it should stay, or somebody moved `c`
  up, and `a` should go back under `b`. It goes back: an undo that does nothing, without a word, is worse than
  one that moves your own item once more. Between two items of others, either may be taken for the moved one.
  `arrange` alone never leads here in one step, since it leaves a layer to all but those it moves and pushes.
- You bring `a` over `b`, and somebody moves `a` too, but among the others it lies as you left it. Say they put
  a new `n` on top and lift `a` over that, or lift `a` over `c` and then take `c` away. To all that your deed
  knows, nobody moved `a`, so it goes back under `b`.
- You take away the item on top and somebody makes another, which gets the same layer. Or your item leaves its
  layer, and somebody moves one there from further away than the 8 noted. Your deed doesn't know that other one,
  so after an undo the id decides which of the two is on top.
- One entry of yours makes `n` and moves `a`, and somebody moves `n`. The two never lay together before that
  entry, so `a` goes by its old layer.
- All 8 noted on one side have been taken away or moved, and those beyond have other layers by now. Then the
  item may go back to the wrong side of those beyond.

## The API

The server listens on loopback only, port 1897. It refuses a request whose `Host` isn't
`localhost`, `127.0.0.1` or `[::1]` with its port, or whose `Origin`, when there is one, isn't its own.
What a browser marks as asked by another site (`Sec-Fetch-Site`) is refused too, but for a link to `/`.

| Request | Answer |
|---|---|
| `GET /` and page files | the page |
| `GET /api/canvases` | `[{"name", "title", "changed", "items"}]`, newest first, without `shelf` |
| `POST /api/canvases` `{"title"?}` | makes one: `{"name", "title"}` |
| `POST /api/canvases/:name/trash` | moves its folder to `trash/`: `{}` |
| `POST /api/canvases/:name/copy` | makes a copy: `{"name", "title"}` |
| `GET /api/canvases/:name` | `{"name", "title", "n", "t", "items": [...]}`, with the `n` and `t` of the last entry |
| `GET /api/canvases/:name?at=n` | the same as it was after entry `n`, with the `n` and `t` of that entry; 400 `{"error"}` if there has been no such entry |
| `GET /api/canvases/:name/log?after=n` | the entries after `n`, a JSON array |
| `POST /api/canvases/:name/ops` `{"by", "turn", "key", "ops"}` | `{"n", "t"}`, or 400 `{"error"}` naming the op and field |
| `GET /api/canvases/:name/live` | server-sent events: `at` first, `{"n", "t"}`, the last entry the canvas has; then an `entry` event for each entry; `gone` when it goes to the trash |
| `POST /api/canvases/:name/assets` (bytes) | `{"src", "w", "h"}`; PNG, JPEG or WebP. A JPEG that a camera held on its side is measured and drawn upright |
| `GET /api/canvases/:name/assets/:src` | the file |
| `GET /api/canvases/:name/export?as=png\|svg\|pdf&ids=a,b&scale=2&dark=0` | the picture; `ids` bring their groups and what lies in their frames |
| `POST /api/glyphs?c=&face=&size=&w=&h=&dx=&dy=` (RGBA bytes) | `{}`; keeps a glyph Inter lacks, drawn by a page's browser, for the server's own pictures. `c` is a code point, or what `pixel.letter` makes of an emoji of several. The first for each `c` and `face` stays |

A page opens `live` first, then reads the canvas, then applies events with a higher `n`. When an event's
`n` isn't the next one, or `at` is ahead of the page, it asks for `log?after=`.

A browser holds at most six connections to one server over all its tabs, so it gets four live streams
and a 503 for the next. A page closes its stream while its tab is hidden, and one that is refused asks
for `log?after=` every couple of seconds instead.

An error is `{"error"}` with the status to match. Ops have at most 8 MB, pictures 30 MB. A picture that is
too large to draw, over 32768 pixels wide or high or 67108864 in all, is refused. A canvas's name
comes from its title when it is made and never changes; the title does, by a `title` op.

The canvas called `shelf` is the page's shelf. The server makes it when someone asks for it and it isn't there,
as at first or once it was trashed, so it is always there to read and fill like any other. No other canvas gets
its name.

**On disk:** `~/Library/Application Support/Vampire/canvases/<name>/` holds `log.jsonl` and `assets/`.
Glyphs from pages are in `glyphs/` beside `canvases/`.
`$VAMPIRE_DATA` or `--data` puts it elsewhere. An entry is on disk before it is answered or sent on, and
so is all that is in a log when the server opens it, whoever wrote it. A last line that a crash cut
short, or that has zeros where its bytes never came, is dropped on opening. From a line that is wrong in
any other way on, the log is cut, and the whole of it is kept beside as `log.bad.jsonl`.

## The page's copy

The page keeps `truth`, the board as the server has it, and `pending`, its own entries not yet
answered. What it shows is `truth` with `pending` applied, plus the gesture under way. Remote entries
go into `truth` and `pending` is applied again on top. The page never waits for the server to show
a change, and every page ends up the same as the log.

A page that closes before it has every answer leaves its queue as text (`Desk.unsent`), and the next one
goes on with it as if the page had never closed: what is shown, what is sent, and what undo and redo do, back
to the first change that waited. For that it starts from the same board as the old one. `left_off_at` says
from the text which entry the old page had heard last. The new page asks for the canvas `?at=` that entry,
makes its `Desk`, gives it the text (`Desk.resume`), and then what the log has after that entry
(`Desk.wants`, `Desk.caught_up`). The desk sends nothing before it has had the log, so that an undo that
waited leaves what others did while the page was closed.

So the text has more than the entries: the last entry heard, the turns to undo and redo that the waiting ones
are part of, which entry each waiting undo undoes, which one the server was last asked for and may have, and
what an entry did that can be undone but waits no more. An entry that can't be done any more is told to the
person and costs none of the others. Words that are being typed are in it as if typing had ended, so they can
be kept before they are done. Each line has a name (`Desk.unsent_lines`), so that whoever keeps the text
writes only the lines that are new, however many wait.

If the log doesn't go as far as that entry, `?at=` is refused: the canvas was thrown away and another made
under its name, or its log was cut. The page then asks for the canvas as it is, and gives its desk the text all
the same. What was made goes on this canvas, and so does what was done to things that it has. If something was
done to things that it doesn't have, the person is told, also when another canvas under that name goes further
than that entry. While there is no canvas under that name, the page keeps the text.

## The page

`page.Page` holds the bars and the canvases at hand, the open one first. The browser tells it things as
`page.News`, through the `canvas_*` exports, and it asks for things of `page.Browser`. That service never
waits: what comes of a thing asked is told later.

The JavaScript in `web/` is the other side of the service, and decides nothing that Blood could:
`hand.js` has pointers, wheels and keys, `field.js` the text field, `clip.js` the clipboard, files,
the camera and letters, `pictures.js` pictures, `store.js` what is kept for the server, `host.js` the rest, and `wasm.js` the calls into WebAssembly.
`vampire.do("…")` in the console, or in a script, asks for what `Page.order` lists.

**Events** go to `Bars.feed` first, then to `Desk.feed` if the bars leave them. What the desk asks
(`take_asks`) goes to `Bars.ask`, and what only a browser can do comes out of `Bars.take_wishes`. While
`Bars.field` answers one, the keys the bars leave are the browser's to type with, and the desk isn't to
have them.

**The bars** are panes, each a few plates and the places to press on them. `Bars.tick` lays them out only
when something they show has changed, compares the marks with those of the last time, and answers the box
around what is different. An item being dragged isn't such a change until it is let go: `Desk.edits` counts
the changes to a board, so nothing has to be compared to know. A page under 640 wide has the style as a
low sheet, and the tools that don't fit in a menu. The arc and the two wheels use the same boxes for
drawing, pointing and the buttons the browser exposes. The command wheel keeps unavailable commands
in place. When the light changes, only the shadow on the moon keeps moving. With reduced motion it
goes straight to its new position.

**What is found, put down, pasted or zoomed to** goes to the middle of what the bars leave clear, also those
that are open just now: `Bars.tick` tells the desk how much they cover. A view that is on its way there
follows when a bar opens or grows meanwhile. What is pasted goes where the pointer is, from a menu where that was
opened, and what is dropped stays where it is dropped. `Bars.landing` says where: the bars hear every move of the
pointer. If one of them lies there, or the pointer has left the page, that is the middle.

**Who has the keys** is one value in the bars. While a sheet or a menu is in front, it has them all; then
one button of a bar, the search, or the canvas. What closes gives them back to the button that opened it,
and what is remembered of a canvas goes when another is opened. What is typed in a field is kept however
the field is left, except with Escape: the page calls `Bars.shut` before it leaves a canvas.

**The first tap** uses the same targets as the mouse. The arc and wheels leave at least 44 pixels each
way for a finger. The bars wait until the last pointer is up before changing how they show fields and hints.

**A frame** has two surfaces. `ground` has the items, kept between frames and drawn only where they
changed. `screen` is what is shown: for each part of it that changed, the ground is laid down, then what
the desk puts on top (selection, handles, guides), then the bars. Only those parts are handed to the
browser. The camera is moved by whole pixels of the screen, so a pan can slide the ground. Nothing is
drawn while nothing changes. When whole frames keep taking over 20 ms they get three quarters of the
pixels each way, then half, until there is a pause.

**Typing.** One real text field lies over the words being typed, on the canvas or in a bar, so every
language, the clipboard and spelling work as in any page. It has the page's fonts and turns with its item.
The words under it are left out of the drawing, and it stands so that no letter moves when typing begins
or ends. It is a `textarea`, but for a card, whose title and body have different sizes: there it is an
editable element with a line in each `div`.

**Letters.** The bars use a third face for titles. Both measurement and drawing fall back to bold Inter
for letters it lacks. The browser draws letters Inter lacks when `Type.lacking` asks, and one large one
of each goes to the server for its own pictures.

**Files and pictures** are made of the board as it was when they were asked for, once its pictures and
letters are in. A picture has two pixels to a unit, or fewer if a side would be over 32,767 or the whole over
64 million, and then the person is told; under a quarter of a pixel nobody could read it, so none is made.
Copied items go on the clipboard at once. A picture of them follows if four million pixels are enough for it.

**The address** is `/#<name>`, so a canvas can be bookmarked and Back works. Without a name the page opens
the canvas used last, or the newest, or makes one. What an address or a link says is made a `page.Name` first,
as the server's names are: a text that can't be one goes into no request and isn't kept.
A canvas that can't be read because the server is away is covered with words that say so, and takes nothing
until it is here.

**What the browser keeps.** The camera of each canvas (`view/<name>`), the canvas used last (`last`) and the
light once it is chosen (`light`) are in `localStorage`. What waits for the server is in IndexedDB, which
has room for days of it. There each page has a *tray* for each canvas it writes to, with a record to each line
of `Desk.unsent_lines`, so a change writes only what is new. A change to a tray is made whole or not at all.
When there is no room for one the tray stays as it was, the person is told, and all of it is written again
at the next change or after a while.
Words that are being typed go in once a second, and at once when the page is hidden.

A page holds a Web Lock with its name for as long as it lives. When a page is gone one of the others gets the
lock, whether it was open or is opened later, and goes on with the trays where they are. Nothing is moved, so
there is no moment when the only copy is in a page. The first tray for a canvas that isn't here yet is what
the canvas is opened with. Any other tray gets a desk of its own beside the one that is shown, opened in the
same way, until the server has what it brought. So a page that is in use never jumps back to where another
left off, and its own undo, tool and selection stay; what another page had done can't be undone there.
A tray whose canvas isn't there stays, for when it is there again.
What waits for a canvas that is copied goes into a tray of the copy too.
What a request changes is kept before the request leaves, so that whoever goes on with a tray knows what the
server may have. Without room it leaves all the same. If that was an undo, the page closes, and the request
gets there only after another page has gone on with the tray, that page may show something else than the server
has until it reads the canvas again.
`pkg/page/src/proof_tests.blood` proves this for up to two pages at once and three after one another, and one or
two things done. The browser may be full at any write, requests and answers may be lost or late, and pages may
close at any time, also between two things that one step asks for. Meanwhile someone else may write, and another
canvas may come in place of the one there was. A picture may be copied to a canvas on another page, and the
canvas it came from may be thrown away. What is done is on the server or kept, or the person is told that
it isn't; what was kept stays kept; nothing is there twice; and all of it gets there once some answers come
through. An undo takes back what it is for and nothing that someone else wrote, but for the known gap. A page
that has heard all there is shows what the server has, and one in sight hears it.
The proof takes a change to a tray as made at once, and so a look into all pages and trays.

**Pictures** are put down at once, with the server there or not. The page names a picture as the server
does, by a hash of its bytes, so its item needs no answer. Whatever puts a picture on a canvas (a file, a
paste, the shelf, an undo) also owes it to that canvas. The debt is a line `picture/<src>` in the tray,
with the bytes if they are at hand, written together with the entry and gone when the server has answered.
An entry follows its pictures, but waits for no more than one try. A file the server wouldn't take is drawn
anew first.
The bytes go from the page to its tray and from there to the server, and leave each only when the server has
them. So a picture whose bytes aren't at hand is looked for in that order, and can't slip past: in the other
open pages, in the trays of all pages, and then in the canvases on the server, to be copied from there. A page
that doesn't answer may have it, so it is asked for again. One that is nowhere can't come any more: the debt
is dropped, and the person is told.

**The shelf** is a canvas like any other, called `shelf`: each of its outermost groups, frames and loose
items is one thing to put on a canvas. What is taken off it can be put back from the same place, as it was,
for as long as the shelf is open; `Wish.Shelve` has the ops for either. Agents can fill it as they fill any
canvas. It isn't in the list. The page reads it when it is first wanted, asks for what is new while it is
open on the page, and puts each thing kept there to the right of the others. What is kept there before it
is read waits in its tray as the line `stow/<name>`. Its ids and keys come from that name, so that it is
there once, also when a page closes halfway and another goes on.

**Who can't see it**, who has no pointer, and scripts, get the canvas's buttons from `Bars.buttons` as hidden
ones of the page's own, with real sliders among them. The browser's focus is on the one that is `lit`. The
page tells the bars when one is pressed (`Bars.push`), when the browser moves the focus (`Bars.reach`), and
when a slider is moved (`Bars.slide_to`). Keys go to the bars as always.

## Look

What makes it Vampire's: cards with a coloured dot and a soft shadow; arrows that leave and enter
sideways in a long S, from ring ports; fang-shaped heads; the winged V. No blood, no drips, and red is
one ink among eight.

| | Day | Night |
|---|---|---|
| ground | `f6f5f2` | `1c1b20` |
| dot grid | `d9d7d1` | `37353d` |
| card | `ffffff` | `27262c` |
| edge | `d8d6d0` | `3f3d47` |
| text | `1f1e24` | `eceaf1` |
| muted | `6d6a76` | `9b98a6` |
| accent | `6b57c8` | `9d8cf0` |
| ink | `2b2a31` | `e4e2ea` |
| grey | `7d7a85` | `9a97a5` |
| red | `c8443f` | `f0807a` |
| orange | `c8691c` | `f0a060` |
| yellow | `a98408` | `e6c65a` |
| green | `3b8a55` | `7cc795` |
| blue | `2f72c4` | `7db2f2` |
| violet | `7554c9` | `b39cf5` |

The accent is for selection and the tool in hand only. Text on a filled shape keeps a contrast of at
least 4.5 to 1.

## Speed

At 2720×1640 on one core, a frame that shows 300 mixed items has 12 ms. Plates are kept per item and
made again only when the item or the light changes.

Most frames draw far less than everything. After `Plates.update`, `Plates.changed` answers the parts of
the plane that look different: narrow the surface to each with `Surface.clip_to` and draw the frame
again there. The clip includes one extra pixel on each side for smooth edges and strokes drawn at a
minimum width of one pixel. Use `Surface.sees` to test the same reach against a clip.
To pan, move the camera by whole pixels, `Surface.scroll` the last frame by as many, and
draw the two bands that came into sight. Either takes about 1 ms where the whole frame takes 13. A new
zoom, size or light needs the whole frame.

## House rules

- Comments are for what a name can't say: what other packages must know to call something, and limits
  set from outside. Anything else gets a better name.
- Names are plain words, as in the code already here.
- Tests go in `*_tests.blood` and check what a caller can see.
- `blood check` and `blood test` pass before every commit.
