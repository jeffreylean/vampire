# How Vampire is built

Vampire is an infinite canvas in the browser, written in Blood. It is a page of static files, and everybody's
canvases stay in their own browser. This page is the contract between its packages. Change it in the same commit
as the code that departs from it.

## Packages

| Package | What it is | Uses |
|---|---|---|
| `pkg/pixel` | Marks, fonts, text measuring, and the ways out: pixels, SVG, PDF | |
| `pkg/board` | What is on a canvas, the ops that change it, the timed log, geometry | `pixel` |
| `pkg/look` | How each item looks: an item in, a `pixel.Plate` out; the colours | `pixel`, `board` |
| `pkg/scene` | 3D | `pixel`, `math` |
| `pkg/desk` | Editing without a page: tools, selection, handles, snapping, undo, keeping step with the log | `pixel`, `board` |
| `pkg/bars` | Everything around the canvas: bars, panels, menus, sheets | `desk`, `look` |
| `pkg/page` | The browser build: puts it all together, and the `canvas_*` exports | `desk`, `look`, `bars` |
| `web/` | The page's HTML, fonts and the JavaScript that forwards events and keeps what it is given | |

## Effects

Anything outside the program is a service named in `needs`. Nothing passes a time, a seed or a
callback along by hand.

| Outside | Service | In the browser | In tests |
|---|---|---|---|
| time | `std.sys.Clock` | a layer in `pkg/page` over `performance.now` and `Date.now` | `Clock.Test`, moved by hand |
| chance | `std.sys.Random` | a layer in `pkg/page` over `crypto.getRandomValues` | `Random.Fixed`, or a layer of its own for each desk where there are two, since their ids must differ |
| the browser: what it keeps, clipboard, links, files | `page.Browser` | `Browser.Live`, over an `extern service` | `Browser.Memory`, which keeps what it was asked |

- `pixel`, `board`, `look` and `scene` need nothing: values in, values out. `desk` and `bars` need
  time, and `desk` needs chance for its ids.
- Name the narrowest service a function uses, not `Host`. Only an entry (`main`, an export, a test)
  has a `provide`.
- What can go wrong is in `fails`, as a type that says what happened. What a caller must make sure of
  is a `requires`, checked when the function is entered.

## Proof

Say what must hold in the strongest way that fits, in this order.

1. **In a type, proved by the compiler.** A state that must not exist can't be written down. `board.Checked` is an
   entry that the reader takes. Its field is `priv` and only `Entry.check` makes one, so a page can't give out an
   entry that can't be read back. A number with a limit is a type with a rule, such as
   `type Layer = u32 where self <= 1000000`. The compiler proves the rule wherever a value is made, or refuses. A
   value that must be dealt with exactly once is a `linear struct`.
2. **In a contract, checked when it runs.** `requires` says what the caller must make sure of, and `ensures` what
   comes back. A broken one stops the program and names the caller.
3. **In a model check, proved for a small world.** `pkg/verify` visits every order of events: late news, two
   pages at once, a page that goes halfway, a browser without room. It runs the real code, not a copy, and `Proved`
   is the only answer that counts. Give it at least one fault to catch, so that it is known to be able to fail.
4. **In a test**, for what a person would see.

Blood 0.0.19 can't put a rule on a list, and a text with a rule has no methods and no `check`. Use a sealed type
like `board.Checked` there.

## The plane

x grows right, y grows down, one unit is one CSS pixel at 100 %. Angles are radians, clockwise on
screen. An item's box is where it sits before it is turned about its middle.

## Items

One flat record per thing. This JSON is what the browser keeps:

```json
{"id": "auth", "kind": "card", "x": 80, "y": 120, "w": 220, "text": "Auth\nChecks the token", "hue": "blue"}
{"id": "a1", "kind": "arrow", "from": "auth", "to": "db", "text": "reads"}
```

A field at its default is left out when written. Unknown fields are refused with an error that names them, so a
typo never passes silently.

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
| `src` | image | the name of a picture, see "Pictures" |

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

A canvas is a log of entries, one JSON object each, in the order the browser took them:

```json
{"n": 41, "t": 1766500000123, "by": "me", "turn": "k3-19", "key": "k3-19-1", "ops": [...]}
```

`n` is the entry's place among those of all canvases, so within one canvas it grows but skips numbers. `t` is
Unix milliseconds. The clocks of two pages may be read in another order than their entries land, so the time of
an entry is the latest there has been up to it. `turn` groups entries that undo together. `key` is the entry's
own, so one that is given twice is there once. What a canvas showed at a time is its log replayed up to that
time: replay, lectures and drawing timed to speech all stand on this, so nothing that shows may change without
an entry.

An entry that can't be read, or that isn't allowed on the board it lands on, by `Entry.check`, is passed over.
Everybody who reads the log passes over the same ones, so all have the same board. Whoever did it is told. For a
page to keep what an older one can't read, the version of the database has to go up: that shuts out older pages.

One gesture is one entry. A drag gives its result when it ends, not every step. Only words are kept while they
are being typed, in several entries of one `turn`. An entry has only the fields that a gesture changed, so two
pages can change different things about one item at once. A text that is centred or lined up on the right, and
as wide as its words, moves its `x` as it is typed, so there typing and a move on another page at the same
moment still meet: the later one wins.

**Undo** is an entry too: the inverse of the ops being undone, worked out from the board they were
applied to. An inverse `set` gives a field back only if it still holds the value being undone, so
undoing never takes back what someone else did since. To undo a turn, take its entries latest first,
and apply each inverse before working out the next.

**Known gap.** An undo is worked out on the page that does it. If another page changes the same field and this
one hasn't heard of it yet, the undo wins and that change is lost. A page hears of another's changes within
milliseconds, so it takes an undo in the same moment. Someone else's undo isn't spared either where it put your
own change back: undoing that change takes it away again. `Moment.spares_others` in
`pkg/desk/src/proof_tests.blood` leaves out what the page hadn't heard of, and undos of others.

Numbers are kept to as many decimals as the log has (`FIELDS` in `board` says how many), in memory too, so two
pages never differ by a rounding.

`drop`, `arrange` and `inverse` answer as many ops as it takes. That can be more than the 5,000, or the 8 MB,
that an entry may have. The desk splits them into several entries of one `turn`.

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

## What the browser keeps

The database `vampire` in IndexedDB, version 3:

| Store | Key | Value |
|---|---|---|
| `canvases` | name | `{title, changed, items, sure}`, the canvas's row in the list |
| `trash` | name | `{at, id}`: when it was thrown away, in milliseconds, and a UUID for that one time |
| `log` | `n`, which the browser counts up | `{n, canvas, key, text}`, `text` as `Entry.write` writes it with an `n` of 0; no two have one `key` |
| `boards` | name | `{n, text}`, the board after entry `n` as `Board.write` writes it |
| `pictures` | `src` | the file, for all canvases |

Version 2 had the same stores, and they stay as they are, so the step needs no room. In `trash` it had only the time.
Its pages didn't know that a canvas can be deleted for good, so the new number has them close the database and ask to be
loaded again. What they had under way is taken in as what any page left, see "A page that goes".

The browser puts the log in order. A page adds to its end at once, without reading it first or asking anybody,
and every page reads what comes after the last entry it has. Transactions that write run one after the other
across pages, so whoever reads on from there misses nothing.

A canvas has a name of 8 letters and digits by chance, which never changes; the title does, by a `title` op. One
that is thrown away stays whole, in the trash, until a person brings it back or empties the trash, and what a page
did on it but couldn't keep before still goes there. The canvas called `shelf` is the page's shelf. It is there to
read and fill like any other, and empty until something is put on it. It isn't in the list and can't be thrown away.

`localStorage` has what is small and read before anything else: the camera of each canvas (`view/<name>`), the
canvas used last (`last`), the light once it is chosen (`light`), what a page that went had under way
(`left/<nth>-<uuid>`), which canvases were deleted for good (`gone/<name>`), and whether there may be pictures that nothing
names any more (`litter`).

### Between the page and `web/store.js`

Blood asks through the service `page.Browser`, and JavaScript answers with `page.News` or an export. Nothing
waits.

| Blood asks | What it does | What comes of it |
|---|---|---|
| `list()` | | `News.Canvases { all, trashed }`, rows with their name and `{ row, at, id }`, the one changed or thrown away last first |
| `read(canvas, after)` | reads the kept board and what follows it, or only what comes after an entry | `canvas_read` |
| `append(Append)` | adds entries to the log and puts the row in place of the one before, all of it or nothing | `News.Stirred { canvas, pictured }` on every page, or `News.Unkept { canvas }` |
| `board(canvas, n, text)` | keeps the board after entry `n` in place of the one before | |
| `trash(canvas, on)` | puts a canvas in the trash, or takes it out | `News.Stirred` on every page |
| `empty_trash(known)` | deletes the canvases in the trash for good whose `id` is one of `known` | `News.Stirred` on every page, for each |
| `own(src, bytes)` | keeps a picture, together with the next append that names it | |
| `save(name, head, pictures, lost)` | saves a canvas as a file, with the bytes of its pictures | `News.Trouble`, when some are missing |
| `picture(src, side)` | loads a picture, at most `side` pixels long | `canvas_picture`, or `News.Lost { src, none }` |

What is asked for in one go is one transaction, and one runs after the other. After entries that couldn't be
kept, JavaScript drops all that come for that canvas until an append has `again`: that one has everything the page
hasn't seen in the log. So an entry never gets there ahead of an earlier one.

Emptying the trash is a transaction of its own that only deletes: the rows, logs and boards of the canvases in it. So
it works when there is no room. The page says in `known` what was in the trash when the person was asked. So a canvas
that another page has thrown away since stays, and so does one that was brought back, also when it is in the trash
again: each time has an `id` of its own, since a clock can say the same twice.

A picture goes in with the entries that name it, all of it or nothing, unless it is there. Until then only its page has it,
and it goes in with the next append that names it if that one couldn't be kept.

A page can need a picture that nothing in the database names: its entry waits for room, or it was copied and will be
pasted. Other pages can't see that. So a picture that nothing names is taken out only while no other page is open, and
the page that does it has it in its memory from then on. Whatever it ever showed is still there for it, and is kept again
as soon as something names it. Every page holds a Web Lock of its own, `vampire page <uuid>`, for as long as it is open, and
takes `vampire door` before that, shared. A page that finds `litter` takes `vampire door` for itself, so none comes in, and
looks whether it is alone. It does so as it opens and after everything that is kept. `litter` is another text each
time the trash is emptied, so it isn't removed for a time that came meanwhile. A browser gives a page Web Locks only at
`https` or on the person's own computer, so Vampire runs nowhere else and says so.

So when a page is to keep an entry that names a picture which neither it nor the database has, another page may have
it. Before anything is kept, the page asks all others for it over the `BroadcastChannel`, until one has handed it over
or each has said that it hasn't got it or is gone, which its lock tells. Until then what was asked for waits, and the
browser asks the person before the page goes. There is no time in which an entry is kept and its picture isn't yet, so
nobody has to look after that. A page that says nothing for 10 seconds counts as one without it, since a browser may
put a page to sleep. When no page has it, the entry is kept without. The picture's place then says that it can't be
shown, on every page, until its file is put down, on any canvas. No message tells of it: one would be there only once,
on one page, and the page can go before it is read. Nor does any message say that all is kept or that nothing is
missing, since a page can't know what another has kept without its picture. It only says when there is room again.

Another page may still work on a canvas that is deleted, or have left something for it. A log without its beginning is
worse than none, so whatever comes for a canvas in `gone/` is dropped. Its name is never given to another. What was left
in `localStorage` for it goes with it. When `localStorage` has no room for the name, the canvas stays in the trash and the
person is told.

An append says which entry was the last its page had `heard`. When the log has more of that canvas by then, the
page couldn't know what they make together, so the row isn't `sure`.

`canvas_read(page, canvas, there, sure, n, board, log)` gives a canvas. `there` is 0 when there is none, 2 when it is in
the trash, and 3 when it was deleted for good. `sure` is its row's. `board` is the kept one, with its `n`, when the
whole canvas was asked for. `log` has the entries that follow, one a line, each with its number before it:
`<n> <text>`.

When the browser keeps nothing at all, `News.Open` says so (`keeps`). Every canvas is then there and empty, and
every append comes back as `Unkept`. The page works as always, and tells the person.

### A page that goes

A browser may drop what a page asks for in the moment it goes. So when `pagehide` comes, the page is told
`Leave` and hands over all it has in that call: words that are being typed, what couldn't be kept before, and
what waits for the shelf. JavaScript then writes every append that isn't through yet into `localStorage`, which
is done at once, under `left/<nth>-<uuid>`. They are counted and go in by that count, since a clock can be put
back. Other pages that are open hear of that and put it in the database, and so does each page that opens, before
it reads anything. When there is no room for it then, the page tries again every 5 seconds, and `News.Waits` has it
say so until it is in. Until then it also goes in with the next append that any page makes, and before it: so older
work never comes after newer. What got there after all is passed over by its key.

`localStorage` takes about 5 million characters from all pages together, and no pictures. When more than a million are
under way in one, or a picture is, or something couldn't be kept, or what another page left names a picture that this
one has and the database hasn't, `beforeunload` has the browser ask the person whether to go. So up to five pages that
go at once have room for what they leave. The same goes for what waits for its canvas to be read, which is told by
`canvas_holds(page)`. Who stays goes on typing or dragging. When there is no such reason the page is told `Leave`
before that already, since what is only then handed over may be one.

### A canvas as a file

`<title>.vampire` has a canvas to keep outside the browser. It is JSON:

```json
{"vampire":1,"canvas":…,"pictures":{"<src>":"<base64>"},"sum":"<SHA-256>"}
```

`vampire` is the version of the file, and `canvas` what `Board.write` writes: the canvas as it looks, without its
log and without the name it has in this browser. `pictures` has every picture it shows, once. `sum` is a hash, in 64
hexadecimal digits, of all bytes before `,"sum"`, and nothing comes after it.

Blood writes the canvas (`page.head_of`), and `file.js` puts in the pictures as they are kept, and the sum. A picture
that can't be found is left out, and the person is told. So they are of one that was missing before, when the canvas
came from a file without it.

A file is opened by choosing it in the sheet of canvases or by dropping it on the page, and becomes a new canvas.
`file.js` takes the JSON apart and reads each picture like one that is put down, so what isn't a picture is left out.
`canvas_unpack` gets the version, the canvas as JSON and the bytes of the pictures. `Page.unpack` decides about all of
it in that one call. `Canvas.read` checks the canvas as it checks a kept one. Each picture that the canvas shows is
named by a hash of its bytes, and the items follow: what a file calls a picture counts only in the file. So a file
can't put other bytes in place of a picture that is here, nor show one that is here without having it. When pictures
are missing or damaged, the canvas opens without them, and the person is told. When the sum isn't right, something in
the file has changed since it was saved. It opens as far as it can be read, and the person is told to look it over. A
file that has no canvas, one with two items of one id, or a newer version opens nothing and leaves nothing behind.

## The page's copy

A desk keeps `truth`, which is the log replayed up to its last entry, and `pending`, what was done here and
isn't in `truth` yet. It shows `truth` with `pending` on top, plus the gesture under way, so nothing the person
does ever waits. What is done before a canvas has been read is put on top of what is there as soon as it is.

`Desk.next` answers what hasn't been given out yet, and the page appends it in the same step. When `Stirred`
comes, the page reads on, and `Desk.heard` takes the entries in their order. A desk knows its own by their key,
takes them out of `pending`, and works out what is left on top of the new `truth`. A page seen again reads all
its canvases again. `Desk.unkept` makes all that isn't in `truth` come out of `next` once more. The page does
that 5 seconds after an append came back, or with the next change, and until all of it is in `truth` the bars
say "Not saved". A canvas that is thrown away meanwhile is closed, but stays at hand until then.

Words are kept while they are typed, by `Desk.keep_words`: once nothing was typed for a second, at least every
five, and at once when the page is hidden. All entries of one typing are one turn. A new text that ends empty is
as if it had never been.

Opening a canvas doesn't replay all of its log. Once a page has heard 200 entries since the board that is kept,
it keeps a new one, from `truth` and never from what is only on its way. A kept board that can't be read costs
nothing: the page then reads the whole log. Beside the items a board has the
highest layer there ever was (`top`), if that is above the limit, since later entries may ask for a layer as
high.

Two pages that append at once each work out the row from what they know, and the one that knew less may come
last. The same goes for what a page left when it went. Such a row isn't `sure`, and a page that reads the canvas
and has nothing on its way for it puts the row right. A page that shows the list reads every canvas whose row
isn't sure, since nobody else may have it open, and lists again whenever something is kept.

`pkg/desk/src/proof_tests.blood` proves for two desks on one log, whatever the order in which they do things,
hear and open again, and whatever couldn't be kept, that both show the same, and the same as the log replayed;
that each entry is there once and in the order it was done; that one which isn't allowed is passed over by both;
and that an undo takes back its turn and nothing of the other's but for the known gap.

`pkg/page/src/proof_tests.blood` proves the rest with the real pages and a model of `web/store.js`, up to two at
once and three after one another. A page may go at any time, and what it had under way may be kept before the
next page puts in what was left, after it, or not at all. The browser may be without room at any time. What is
done is in the log once and in its order, or on its way there, or the person has been told that it isn't kept.
That holds for a canvas in the trash too. What a page left is in the log as well, once a page is open and there is
room. A page has what the log makes up to where it has read, and so do every board that is kept and every row that
is sure. Once nothing more is to come, every page has all there is, the list it shows says the same, and none
warns any more. And that always comes, unless the browser never has room again.

When a page empties the trash with a canvas in it that another works on, nothing of that canvas comes back, and both
leave it. One that another page has brought back since the person saw it in the trash isn't deleted. Every picture that
a log names is kept, also when it was put on a second canvas while the first was deleted, pasted on the page that took
it out, or pasted where it is nowhere and its file is put down later. Two ways to a picture that is lost remain: it was
nowhere and the page that named it never had it, or that page went before it was kept, which the browser asks about.
Once a page is alone and nothing more is to come, no other pictures are kept.

## The page

`page.Page` holds the bars and the canvases at hand, each in a `Seat`, the open one first. The browser tells it
things as `page.News`, through the `canvas_*` exports, and it asks for things of `page.Browser`.

The JavaScript in `web/` is the other side of the service, and decides nothing that Blood could: `hand.js` has
pointers, wheels and keys, `field.js` the text field, `clip.js` the clipboard, the camera and letters,
`pictures.js` pictures, `file.js` files that are saved and canvases in files, `store.js` what is kept, `host.js`
the rest, and `wasm.js` the calls into WebAssembly.
`vampire.do("…")` in the console, or in a script, asks for what `Page.order` lists. `vampire.do("read")` answers
the open canvas as it is kept, as JSON.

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

**Letters.** The bars use a third face for titles. Both measurement and drawing fall back to bold Inter for
letters it lacks. The browser draws letters Inter lacks when `Type.lacking` asks.

**Files and pictures** are made of the board as it was when they were asked for, once its pictures and
letters are in. A picture has two pixels to a unit, or fewer if a side would be over 32,767 or the whole over
64 million, and then the person is told; under a quarter of a pixel nobody could read it, so none is made.
Copied items go on the clipboard at once. A picture of them follows if four million pixels are enough for it. For the
clipboard nothing waits for a picture that another page may still hand over, nor longer than the page is seen, since
something newer may be there by then. Each tab tells the others when something is copied, and a picture for the
clipboard that is still being made is called off then. Once the browser itself writes it, nothing can. A file waits
for it, but for all it lacks no longer than five seconds. A `.vampire` file is always of the whole canvas, and needs
neither letters nor a light.

**The address** is `/#<name>`, so a canvas can be bookmarked and Back works. Without a name the page opens the
canvas used last, or the newest, or makes one. What an address or a link says is made a `page.Name` first: a
text that can't be one is never asked for and isn't kept.

**Making a canvas** is `Page.open_new`, from a title and a list of items. It has its name at once and is open before
anything of it is kept. A copy is made that way from what the other one shows, and a canvas from a file from what
the file has.

**Pictures** are PNG, JPEG or WebP. The page names one by a hash of its bytes, so its item is put down at once and
every canvas that shows it shares the file: copying an item or a canvas copies no picture. The bytes are kept in the
same transaction as the item, or neither is. `pictures.js` draws other kinds anew as one of the three, and smaller what
is over 30 MB, 32,768 pixels a side or 67,108,864 in all. One that isn't there is asked for again when anything is
kept: its bytes may have waited for room in another tab. As long as what names it waits to be kept, other pages are
asked for it, and its place is empty (`Page.awaited`). After that its place says that it can't be shown, until it comes
(`Pictures.lose`), and tells the person to put its file down again. An item from a file that was without its picture has
no `src`, for nothing tells which picture belongs there. So its place tells the person to put the picture down again and
to delete that item. On the shelf, and in a canvas that is saved as PNG, SVG or PDF, there is a plain grey box.

**The shelf** is a canvas like any other: each of its outermost groups, frames and loose items is one thing to
put on a canvas. What is taken off it can be put back from the same place, as it was, for as long as the shelf
is open; `Wish.Shelve` has the ops for either. The page reads it when it is first wanted, and puts each thing
kept there to the right of the others. What is kept there before it is read waits at its seat (`stows`) until it
is, or until the page goes.

**What the page tells a person** (`Browser.say`) is above the arc of tools for as long as it takes to read, at least six
seconds in which the page is seen. Up to three messages are up at once, each below those before it, or fewer where they
would reach the bars at the top. The others wait for a place. One that is too long for the page by itself scrolls. A press
on one takes it away. What is said again while it is up is said once, and a name of more than 30 characters lacks its
middle.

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
