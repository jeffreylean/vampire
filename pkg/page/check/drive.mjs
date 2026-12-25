// Drives the page in a real browser as a person does, and looks at what the browser then keeps and what
// the pixels say.
//   node drive.mjs [a folder for pictures] [names of parts]
// The parts run side by side, each with an address and so a storage of its own; the timed one runs after
// them, alone. Only what is started here is stopped.
import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { browse, folder, META, serve, SHIFT, tab, tidy, until, wait } from "./chrome.mjs"

const [out = mkdtempSync(join(tmpdir(), "vampire-pictures-")), ...only] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const shots = async (t, name, clip) => { const png = await t.shot(clip); writeFileSync(join(out, `${name}.png`), png); return png }
const sample = fileURLToPath(new URL("../../../screenshot.png", import.meta.url))

/** The page at an address of its own, and what its browser keeps, read and written from a tab that isn't the page. */
async function site(b) {
  const url = await serve(), raw = await tab(b), tabs = []
  // All that is taken from the page is that it makes the database, in a tab that is gone by then.
  for (const name of ["icon.svg", "page.css"]) {
    await raw.send("Page.navigate", { url: `${url}/${name}` })
    await until("the other tab", () => raw.eval(name => location.pathname === `/${name}` && document.readyState === "complete", name).catch(() => false))
    if (name === "icon.svg") await raw.eval(async () => { await (await import("/store.js")).open() })
  }
  await raw.eval(async () => {
    window.done = asked => new Promise((yes, no) => { asked.onsuccess = () => yes(asked.result); asked.onerror = () => no(asked.error) })
    const db = await done(indexedDB.open("vampire")), others = new BroadcastChannel("vampire")
    window.look = name => db.transaction(name).objectStore(name)
    window.write = (canvas, puts, quiet) => new Promise((yes, no) => {
      const t = db.transaction(db.objectStoreNames, "readwrite"), rows = t.objectStore("canvases")
      for (const [store, ...given] of puts) t.objectStore(store).put(...given)
      // This tab doesn't know what a canvas makes of its log.
      if (puts.some(([store]) => store !== "trash")) rows.get(canvas).onsuccess = e => { if (e.target.result) rows.put({ ...e.target.result, sure: false }, canvas) }
      t.oncomplete = () => { if (!quiet) others.postMessage({ canvas, pictured: puts.some(([store]) => store === "pictures") }); yes() }
      t.onabort = () => no(t.error)
    })
  })
  let nth = 0
  const write = (name, puts, quiet) => raw.eval((...given) => write(...given), name, puts, quiet)
  const entry = (canvas, ops) => { const key = `ai-${++nth}`; return ["log", { canvas, key, text: JSON.stringify({ n: 0, t: Date.now(), by: "ai", turn: key, key, ops }) }] }
  const s = {
    url, raw, tabs,
    /** A tab with the page in it, at a canvas or where the page itself goes. */
    tab: async (name, how) => {
      const t = await tab(b, undefined, how)
      tabs.push(t)
      await t.go(name === undefined ? url : `${url}/#${name}`)
      return t
    },
    make: async (title, name = `c${Date.now().toString(36)}${++nth}`) => {
      await write(name, [["canvases", { title, changed: Date.now(), items: 0 }, name], entry(name, [{ op: "title", to: title }])])
      return name
    },
    post: (name, ...ops) => write(name, [entry(name, ops)]),
    /** The same without a word to the page. */
    slip: (name, ...ops) => write(name, [entry(name, ops)], true),
    trash: (name, quiet, at = Date.now()) => write(name, [["trash", { at, id: randomUUID() }, name]], quiet),
    list: () => raw.eval(async () => {
      const [names, rows, gone] = await Promise.all([look("canvases").getAllKeys(), look("canvases").getAll(), look("trash").getAllKeys()].map(done))
      return names.map((name, i) => ({ name, ...rows[i] })).filter(c => !gone.includes(c.name))
    }),
    log: name => raw.eval(async name => (await done(look("log").index("of").getAll(IDBKeyRange.bound([name, 0], [name, Infinity])))).map(e => ({ ...JSON.parse(e.text), key: e.key, n: e.n })), name),
    board: name => raw.eval(name => done(look("boards").get(name)), name),
    pictures: () => raw.eval(() => done(look("pictures").getAllKeys())),
    /** What is on a canvas, as a tab says that has it open. */
    items: async name => {
      for (const t of tabs) {
        const c = await t.read().catch(() => {})
        if (c?.name === name) return c.items
      }
      if (!(await s.list()).some(c => c.name === name)) return []
      return (await (await s.tab(name)).read()).items
    },
  }
  return s
}

const put = item => ({ op: "put", item: { x: 200, y: 200, w: 200, h: 120, ...item } })
const near = (a, b, by = 1) => assert(Math.abs(a - b) <= by, `${a} is not ${b}`)

/** Wait until a canvas passes. */
async function has(s, name, test, what = test.toString()) {
  let items
  try { return await until(what, async () => { items = await s.items(name); return test(items) && items }) } catch (e) { throw new Error(`${e.message}; there is ${JSON.stringify(items)}`) }
}
const one = (s, name, test, what) => has(s, name, all => all.length === 1 && test(all[0]), what ?? test.toString()).then(all => all[0])

/** A canvas with these items on it, looked at so that places on the plane are the tab's. */
async function canvas(s, items = [], how = {}) {
  const [left, top] = how.at ??= [250, 70]
  const name = await s.make(how.title ?? "Check")
  if (items.length) await s.post(name, ...items.map(put))
  await s.raw.eval((...given) => localStorage.setItem(...given), `view/${name}`, `${-left} ${-top} 1`)
  return { t: await s.tab(name, how), name }
}

/** A file with a picture of one colour. */
async function red(t, w, h) {
  const file = join(folder(), "red.png")
  writeFileSync(file, await t.eval(async (w, h) => {
    const g = new OffscreenCanvas(w, h).getContext("2d")
    g.fillStyle = "#e03050"
    g.fillRect(0, 0, w, h)
    return btoa(new Uint8Array(await (await g.canvas.convertToBlob()).arrayBuffer()).reduce((all, b) => all + String.fromCharCode(b), ""))
  }, w, h), "base64")
  return file
}

/** Wait until the red picture is where it was put. */
const shows = t => until("the picture", async () => await t.pixel(300, 500) === "e03050")

const SIGN = "6d6a76"
/** The same place says that the picture can’t be shown. In another place, a line of the sign is at `x`, `y`. */
const misses = (t, x = 281, y = 481) => until("the sign", async () => await t.pixel(x, y) === SIGN)

/** The red picture comes there, and nothing says before that it can’t be shown. */
const comes = (t, x = 281, y = 481) => until("the picture", async () => {
  const seen = await t.pixel(x, y)
  assert.notEqual(seen, SIGN, "it may still come")
  return seen === "e03050"
})

/** There is room for no picture in this tab, nor on what it loads later, until it is `roomy`. */
async function tight(t) {
  const hold = () => {
    const { put } = IDBObjectStore.prototype
    IDBObjectStore.prototype.put = function (x, ...at) {
      if (x instanceof Blob && !window.roomy) return this.transaction.abort()
      return put.call(this, x, ...at)
    }
  }
  await t.eval(hold)
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${hold})()` })
}

/** Copy all there is, and answer what the clipboard then has. */
async function copy_all(t) {
  await t.key("a", META)
  return t.eval(() => {
    // The real clipboard is for the part `clipboard`, which runs meanwhile.
    navigator.clipboard.write = async () => {}
    const clipboardData = new DataTransfer()
    document.dispatchEvent(new ClipboardEvent("copy", { clipboardData }))
    return clipboardData.getData("text/html")
  })
}

async function paste(t, html) {
  await t.move(300, 500)
  await t.eval(html => {
    const clipboardData = new DataTransfer()
    clipboardData.setData("text/html", html)
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }))
  }, html)
}

/** Delete all `n` canvases in the trash for good. */
async function empty(t, n = 1) {
  const there = async () => (await says(t)).split("\n").includes(`Trash, ${n}`)
  if (!await there()) await t.press("Canvases")
  await until("something in the trash", there)
  if (!/^Empty the trash$/m.test(await says(t))) await t.press(`Trash, ${n}`)
  await t.press("Empty the trash")
  await t.press("Delete")
  await until("the trash to be gone", async () => !/^Trash/m.test(await says(t)))
  await t.key("Escape")
}

const json = file => { try { return JSON.parse(readFileSync(file)) } catch {} }

/** The text of a canvas file as the page saves it: with a sum over all that is before that. */
const sealed = made => {
  const text = JSON.stringify(made).slice(0, -1)
  return `${text},"sum":"${createHash("sha256").update(text).digest("hex")}"}`
}

/** A canvas file, one that has changed since it was saved, and one that can't be read. */
function saved(title, more) {
  const file = join(folder(), `${title}.vampire`)
  writeFileSync(file, sealed({ vampire: 1, canvas: { title, items: [{ id: "i", text: title }] }, pictures: {}, ...more }))
  return file
}
function changed(...given) {
  const file = saved(...given)
  writeFileSync(file, readFileSync(file, "utf8").replace(`"text":"`, `"text":"Not `))
  return file
}
function broken() {
  const file = saved("Broken")
  writeFileSync(file, readFileSync(file).subarray(0, 60))
  return file
}

/** Take away all that the page says. */
const hush = t => t.eval(() => { for (let p; p = document.querySelector("#say p");) p.click() })

/** How much room the browser has for a site, and that there is none. */
function quota(s) {
  const room = quotaSize => s.raw.send("Storage.overrideQuotaForOrigin", { origin: s.url, quotaSize })
  return {
    room,
    // Chrome looks for room anew only when more is asked for than it found the last time. So `room` comes first,
    // before anything is written.
    none: async () => {
      await room(1)
      await assert.rejects(s.raw.eval(() => write("", [["boards", crypto.getRandomValues(new Uint32Array(16384)).join("").repeat(20), ""]])))
    }
  }
}
const warns = async t => /no room left/.test(await says(t))
const box = async (t, x) => { await t.key("r"); await t.drag(x, 60, x + 60, 110) }

/** Load the page again, and when the browser asks whether to, stay or go. */
async function asked(t, accept) {
  let asks = false
  t.on = d => {
    if (d.method !== "Page.javascriptDialogOpening") return
    asks = true
    t.send("Page.handleJavaScriptDialog", { accept })
  }
  await (accept ? t.reload() : t.send("Page.reload").catch(() => {}))
  await until("the browser to ask", () => asks)
  t.on = undefined
}
const stays = t => asked(t, false), goes = t => asked(t, true)

/** What the page tells the person, on the screen or for those who have it read to them. */
const says = t => t.eval(() => [document.getElementById("say").textContent, ...[...document.querySelectorAll("#buttons > *")].map(b => b.ariaLabel)].join("\n"))

const parts = {
  async tools(s) {
    const { t, name } = await canvas(s)
    const draws = async (key, kind, x, y, w = 120, h = 90) => {
      await t.key(key)
      await t.drag(x, y, x + w, y + h)
      return (await has(s, name, all => all.some(i => i.kind === kind && Math.abs(i.x - x) < 60 && Math.abs(i.y - y) < 60), `a ${kind}`)).find(i => i.kind === kind)
    }
    near((await draws("r", "rect", 60, 60)).w, 120)
    await draws("o", "ellipse", 240, 60)
    await draws("d", "diamond", 420, 60)
    await draws("f", "frame", 60, 220, 300, 200)
    await draws("n", "note", 600, 60)
    await t.key("Escape")
    await t.key("Escape")
    const ink = await draws("p", "ink", 420, 240, 120, 40)
    assert(ink.pts.length >= 6 && !ink.nib)
    assert.equal((await draws("m", "ink", 420, 330, 160, 10)).kind, "ink")
    await has(s, name, all => all.some(i => i.nib === "marker"))
    await t.key("a")
    await t.drag(180, 105, 238, 105)
    const arrow = (await has(s, name, all => all.some(i => i.kind === "arrow"))).find(i => i.kind === "arrow")
    assert(arrow.from.id && arrow.to.id, "the arrow holds what it was drawn between")
    await t.key("t")
    await t.click(700, 260)
    await t.type("Plain words")
    await t.key("Escape")
    await has(s, name, all => all.some(i => i.kind === "text" && i.text === "Plain words"))
    await t.key("c")
    await t.click(820, 380)
    await t.type("Card")
    await t.key("Escape")
    await has(s, name, all => all.some(i => i.kind === "card" && i.text === "Card"))
    await t.key("Escape")
    await t.move(1100, 700)
    await t.still()
    await shots(t, "tools")

    const before = (await s.items(name)).length
    await t.key("k")
    await t.drag(900, 500, 1100, 650)
    await t.key("l")
    await t.move(400, 40)
    await t.down()
    for (const [x, y] of [[560, 40], [560, 170], [400, 170], [402, 60]]) await t.move(x, y)
    await t.still()
    await shots(t, "lasso")
    await t.up()
    assert.equal((await s.items(name)).length, before, "the laser and the lasso leave nothing")
    await t.key("Backspace")
    await has(s, name, all => !all.some(i => i.kind === "diamond"))
    await t.key("e")
    await t.drag(400, 300, 600, 380)
    await has(s, name, all => !all.some(i => i.nib === "marker"))
    assert((await s.log(name)).slice(1).every(e => e.by === "me"))
    assert.equal(await t.eval(() => getComputedStyle(document.getElementById("canvas")).cursor.startsWith("url(")), true, "the eraser has a cursor of its own")
  },

  async hands(s) {
    const { t, name } = await canvas(s, [{ id: "a", x: 200, y: 200, fill: "solid" }, { id: "b", x: 600, y: 200, fill: "solid", hue: "blue" }])
    const item = async (id, test) => (await has(s, name, all => all.some(i => i.id === id && test(i)), `${id}: ${test}`)).find(i => i.id === id)
    await t.drag(300, 260, 340, 330)
    await item("a", i => i.x === 240 && i.y === 270)
    await t.key("z", META)
    await item("a", i => i.x === 200 && i.y === 200)
    await t.key("z", META | SHIFT)
    await item("a", i => i.x === 240)
    await t.key("z", META)
    await item("a", i => i.x === 200)

    await t.click(300, 260)
    await t.move(400, 320)
    await t.still()
    assert.match(await t.eval(() => document.getElementById("canvas").style.cursor), /nwse|se-resize|url/)
    await t.drag(400, 320, 440, 350)
    await item("a", i => i.w === 240 && i.h === 150)
    await t.key("z", META)
    await item("a", i => i.w === 200)

    // The turning handle stands above the middle.
    await t.click(300, 260)
    await t.move(300, 160)
    await t.down()
    await t.move(400, 260, SHIFT)
    await t.still()
    await shots(t, "turning")
    await t.up(SHIFT)
    near((await item("a", i => i.turn)).turn, Math.PI / 2, 0.01)
    await t.key("z", META)
    await item("a", i => !i.turn)

    // Nearly level with the other, it falls into line, and a guide says so.
    await t.move(300, 260)
    await t.down()
    await t.move(300, 330)
    await t.move(300, 263)
    await t.still()
    const guide = await shots(t, "guides")
    assert(guide.length)
    await t.move(340, 263)
    await t.up()
    await item("a", i => i.x === 240 && i.y === 200)

    // A letter with something selected picks a tool and leaves the words alone.
    await t.click(340, 260)
    await t.key("r")
    await t.drag(200, 500, 300, 560)
    const all = await has(s, name, all => all.length === 3)
    assert(!all.find(i => i.id === "a").text)
    await t.key("Escape")
    await t.drag(150, 150, 850, 380)
    await t.still()
    await shots(t, "two")
    await t.key("ArrowRight")
    await item("b", i => i.x === 601)
    await t.key("g", META)
    await item("b", i => i.group)
    await t.key("d", META)
    await has(s, name, all => all.length === 5)
    await t.key("a", META)
    await t.key("Delete")
    await has(s, name, all => all.length === 0)
    await t.key("z", META)
    await has(s, name, all => all.length === 5)
  },

  async words(s) {
    const { t, name } = await canvas(s, [{ id: "a", x: 100, y: 100 }, { id: "c", kind: "card", x: 420, y: 100, w: 240, h: undefined, text: "Title here\nA body that is long enough to go on to a second line" }, { id: "n", kind: "note", x: 760, y: 100, w: 180, h: 160, text: "A note, turned a little", turn: 0.3 }, { id: "p", kind: "text", x: 100, y: 360, w: undefined, h: undefined, text: "Plain words, 漢字 and 🙂 too" }, { id: "w", kind: "text", x: 760, y: 360, w: 186, h: undefined, text: "All  gaps  here  are  two  spaces  wide,  also  where  a  line  folds" }])
    const text = (id, want) => has(s, name, all => all.find(i => i.id === id).text === want, `${id} to say ${want}`)
    // How far a picture has to be moved to be most like another, in the pixels of the screen.
    const shift = (...two) => t.eval(async two => {
      const [a, b] = await Promise.all(two.map(async png => {
        const art = await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt())]))
        const g = new OffscreenCanvas(art.width, art.height).getContext("2d")
        g.drawImage(art, 0, 0)
        return g.getImageData(0, 0, art.width, art.height)
      }))
      let best = [Infinity]
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        let sum = 0
        for (let y = 3; y < a.height - 3; y++) for (let x = 3; x < a.width - 3; x++) sum += Math.abs(a.data[(y * a.width + x) * 4] - b.data[((y + dy) * a.width + x + dx) * 4])
        if (sum < best[0]) best = [sum, dx, dy]
      }
      return best.slice(1)
    }, two.map(png => png.toString("base64")))
    // The caret is no letter.
    const stay = async (id, x, y, clip) => {
      await t.key("Escape")
      await t.key("Escape")
      await t.move(1200, 700)
      await t.still()
      const was = await t.shot(clip)
      await t.double(x, y)
      await t.eval(() => { for (const id of ["area", "card"]) document.getElementById(id).style.caretColor = "transparent" })
      await t.move(1200, 700)
      await t.still()
      const is = await t.shot(clip)
      await shots(t, `editing-${id}`)
      await t.key("Escape")
      await t.key("Escape")
      await t.still()
      await shots(t, `edited-${id}`)
      assert.deepEqual(await shift(was, is), [0, 0], `the letters of ${id} move`)
    }
    await stay("c", 520, 150, [430, 108, 220, 70])
    await stay("p", 150, 370, [90, 350, 240, 40])
    await stay("n", 850, 180, [780, 120, 140, 120])
    await stay("w", 800, 375, [750, 350, 200, 140])

    await t.double(200, 160)
    await t.type("One")
    await t.key("Enter")
    await t.type("two")
    await t.key("Escape")
    await text("a", "One\ntwo")
    await t.key("Enter")
    await t.type("!")
    await t.key("Escape")
    await text("a", "One\ntwo!")

    await t.key("Enter")
    await t.key("a", META, ["selectAll"])
    await t.compose("ni")
    await t.compose("ni hao")
    await t.still()
    await shots(t, "composing")
    await t.insert("你好")
    await t.key("Escape")
    await text("a", "你好")
    // An accent typed with a key that waits for the letter.
    await t.key("Enter")
    await t.compose("´")
    await t.insert("é")
    await t.insert(" 👩‍👩‍👧 🇫🇷")
    await t.key("Escape")
    await text("a", "你好é 👩‍👩‍👧 🇫🇷")

    await t.double(520, 150)
    await t.key("a", META, ["selectAll"])
    await t.type("New")
    await t.key("Enter")
    await t.compose("ko")
    await t.insert("こ")
    await t.type(" x")
    await t.key("Backspace")
    await t.key("Escape")
    await text("c", "New\nこ ")
    await t.key("z", META)
    await text("c", "Title here\nA body that is long enough to go on to a second line")
    await t.key("Escape")
    await until("the letters of the system", async () => (await t.still(), true))
    await wait(300)
    await shots(t, "letters")
  },

  // After a paste of many lines, what is typed next comes right after them.
  async pastes(s) {
    const was = "Title here\nA body\nand more", { t, name } = await canvas(s, [{ id: "c", kind: "card", x: 420, y: 100, w: 240, h: undefined, text: was }])
    const many = Array.from({ length: 150 }, (_, i) => `line ${i}`).join("\n")
    // From and to are a line of the card and a place in it.
    const paste = async (from, to, text, want) => {
      await until("the card to be open", async () => { await t.double(520, 125); return t.eval(() => document.activeElement.id === "card") })
      await t.eval((from, to, text) => {
        const card = document.activeElement, clipboardData = new DataTransfer(), at = ([line, i]) => [card.children[line].firstChild, i]
        clipboardData.setData("text/plain", text)
        getSelection().setBaseAndExtent(...at(from), ...at(to))
        card.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
      }, from, to, text)
      await t.insert("!")
      await t.key("Escape")
      await has(s, name, all => all[0].text === want, `the card to say ${want.slice(0, 20)} … ${want.slice(-20)}`)
      await t.key("z", META)
      await has(s, name, all => all[0].text === was)
      await t.key("Escape")
    }
    await paste([0, 5], [1, 2], many, `Title${many}!body\nand more`)
    await paste([1, 2], [1, 2], many, `Title here\nA ${many}!body\nand more`)
    await paste([0, 0], [2, 8], many, `${many}!`)
    await paste([0, 0], [2, 8], `\n${many}`, `\n${many}!`)
    await paste([0, 0], [2, 8], `${many}\n`, `${many}\n!`)
    // Where the title and the body meet, the browser would style the words itself, which the page forbids.
    t.errors = t.errors.filter(e => !/Applying inline style violates/.test(e))
  },

  async clipboard(s, b) {
    const { t, name } = await canvas(s, [{ id: "a", text: "Copy me" }])
    await b.send("Browser.grantPermissions", { origin: s.url, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] })
    const kinds = () => t.eval(async () => (await navigator.clipboard.read()).flatMap(i => i.types))
    await t.key("a", META)
    await t.key("c", META, ["copy"])
    await until("the picture on the clipboard", async () => (await kinds()).includes("image/png"))
    assert.equal(await t.eval(() => navigator.clipboard.readText()), "Copy me")
    await t.move(700, 400)
    await t.key("v", META, ["paste"])
    let all = await has(s, name, all => all.length === 2)
    assert.equal(all[1].text, "Copy me")
    assert.equal(all[1].kind ?? "rect", "rect")
    await t.key("x", META, ["cut"])
    await has(s, name, all => all.length === 1)
    // The picture of what was cut may get on the clipboard while it is being read, and so may another thing.
    await t.eval(() => {
      const c = navigator.clipboard, read = c.read.bind(c)
      let times = 0
      c.read = async () => {
        if (++times === 2) c.read = read
        const [old] = await read(), [now] = await read()
        await c.write([new ClipboardItem(Object.fromEntries(await Promise.all(now.types.map(async k => [k, await now.getType(k)]))))])
        return [old]
      }
    })
    await t.do("paste")
    await has(s, name, all => all.length === 2)
    await t.key("z", META)
    await has(s, name, all => all.length === 1)

    // What is copied is there by itself, now and later, also when the picture of what was copied before takes longer.
    const u = await s.tab(name)
    const copies = async x => {
      await x.key("a", META, ["selectAll"])
      await x.key("c", META, ["copy"])
    }
    const pictures = async x => {
      await x.key("a", META)
      await x.press("Export")
      await x.press("Copy as a picture")
    }
    const slowly = async (x, copy) => {
      await x.eval(() => {
        const { convertToBlob } = OffscreenCanvas.prototype
        window.go_on = undefined
        OffscreenCanvas.prototype.convertToBlob = async function (...how) {
          OffscreenCanvas.prototype.convertToBlob = convertToBlob
          await new Promise(yes => { window.go_on = yes })
          return convertToBlob.apply(this, how)
        }
      })
      await copy(x)
      await until("the slow one", () => x.eval(() => !!window.go_on))
    }
    const there = async () => [...await kinds(), await t.eval(() => navigator.clipboard.readText())].join()
    const picture = "image/png,", items = "text/plain,text/html,image/png,Copy me"
    for (const [x, first, then, are] of [[t, copies, pictures, picture], [t, pictures, pictures, picture], [u, copies, pictures, picture], [u, pictures, copies, items]]) {
      await t.eval(() => navigator.clipboard.writeText("Before"))
      await slowly(x, first)
      await then(t)
      await until("what was copied last by itself", async () => await there() === are)
      await x.eval(() => window.go_on())
      await wait(300)
      assert.equal(await there(), are)
      assert.doesNotMatch(await says(x), /clipboard/)
    }
    // In a field, only words that are picked are copied. Without any the picture still comes.
    const { t: v } = await canvas(s, [{ id: "a", text: "Words" }, { id: "c", kind: "card", x: 500, h: undefined, text: "Title\nbody" }])
    for (const [field, at, all] of [["area", [300, 260], "Words"], ["card", [560, 220], "Title\nbody"]]) for (const picked of [true, false]) {
      await slowly(u, pictures)
      await v.double(...at)
      await until("the words", () => v.eval(field => document.activeElement.id === field, field))
      await v.key("a", META, ["selectAll"])
      if (!picked) await v.key("ArrowRight")
      await v.key("c", META, ["copy"])
      if (picked) await until("the words to be copied", async () => await t.eval(() => navigator.clipboard.readText()) === all)
      await wait(100)
      await u.eval(() => window.go_on())
      if (picked) await wait(300); else await until("the picture after all", async () => await there() === picture)
      assert.equal((await kinds()).includes("image/png"), !picked)
      await v.key("Escape")
      await v.key("Escape")
    }
    await v.close()
    await u.close()

    // To a canvas of its own, and words from elsewhere.
    await t.key("a", META)
    await t.do("copy")
    await until("the copy from a menu", async () => (await kinds()).includes("image/png"))
    await t.do("make Other")
    await until("the other canvas", async () => await t.name() !== name && await t.eval(() => document.title) === "Other")
    const other = await t.name()
    await t.do("paste")
    assert.equal((await one(s, other, i => i.text === "Copy me")).w, 200)
    await t.eval(() => navigator.clipboard.writeText("From elsewhere"))
    await t.move(900, 600)
    await t.key("v", META, ["paste"])
    await has(s, other, all => all.some(i => i.kind === "text" && i.text === "From elsewhere"))

    // A picture, pasted and dropped.
    const png = await t.eval(async () => {
      const g = new OffscreenCanvas(300, 200).getContext("2d")
      g.fillStyle = "#e03050"
      g.fillRect(0, 0, 300, 200)
      const b = await g.canvas.convertToBlob()
      await navigator.clipboard.write([new ClipboardItem({ "image/png": b })])
      return b.size
    })
    assert(png)
    await t.move(700, 300)
    await t.key("v", META, ["paste"])
    await has(s, other, all => all.some(i => i.kind === "image" && i.w === 300))
    await until("the picture to show", async () => (await t.pixel(700, 300)) === "e03050")
    await t.drop(300, 600, sample)
    const big = (await has(s, other, all => all.filter(i => i.kind === "image").length === 2)).findLast(i => i.kind === "image")
    near(big.x + big.w / 2, 550)
    near(big.y + big.h / 2, 670)
    // Until it is loaded there is one colour in its place.
    await until("the dropped picture to show", async () => new Set(await Promise.all([[300, 600], [200, 500], [400, 550], [150, 450], [450, 650]].map(at => t.pixel(...at)))).size > 1)
    await t.still()
    await shots(t, "pictures")
    // One that is larger than a canvas takes is made smaller.
    await t.drop(300, 100, await red(t, 33000, 400))
    await has(s, other, all => all.filter(i => i.kind === "image").length === 3)
  },

  async camera(s) {
    const { t, name } = await canvas(s, [{ id: "a", fill: "solid" }])
    const paint = await t.pixel(300, 220), ground = await t.pixel(1000, 600)
    assert.notEqual(paint, ground)
    const at = async (x, y, want, what) => until(what, async () => (await t.still(), await t.pixel(x, y)) === want)
    await t.wheel(700, 400, 0, 300)
    await at(300, 210, ground, "a pan by wheel")
    await t.wheel(700, 400, -400, -300)
    await at(700, 220, paint, "a pan back and aside")
    await t.wheel(700, 220, 0, -240, META)
    await until("a zoom", async () => (await t.still(), await t.pixel(560, 230)) === paint)
    await t.key("0", META)
    await wait(400)
    await t.key("1", SHIFT)
    await wait(400)
    assert.equal(await t.pixel(550, 380), paint, "all of it is in the middle")
    await t.key("2", SHIFT)
    // Space and a drag.
    const from = await t.eval(k => localStorage.getItem(k), `view/${name}`)
    await t.send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", text: " ", windowsVirtualKeyCode: 32 })
    await t.drag(550, 380, 550, 650)
    await t.send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 })
    await at(550, 650, paint, "a pan by hand")
    assert.equal((await s.items(name)).length, 1)
    await t.send("Page.navigate", { url: "about:blank" })
    await t.go(`${s.url}/#${name}`)
    assert.notEqual(await t.eval(k => localStorage.getItem(k), `view/${name}`), from)
    await at(550, 650, paint, "the same place after opening again")
    assert.equal(await t.eval(() => visualViewport.scale), 1)
  },

  async fingers(s) {
    const { t, name } = await canvas(s, [{ id: "a", x: 100, y: 200, w: 180, h: 100, fill: "solid" }], { w: 390, h: 780, dpr: 3, touch: true, at: [0, 0] })
    const paint = await t.pixel(190, 220)
    const swipe = async (...lines) => {
      const at = k => lines.map(([x, y, x2, y2]) => [x + (x2 - x) * k, y + (y2 - y) * k])
      await Promise.all([t.touch("touchStart", at(0)), ...Array.from({ length: 8 }, (_, i) => t.touch("touchMove", at((i + 1) / 8))), t.touch("touchEnd", [])])
      await t.still()
    }
    await swipe([170, 250, 120, 250], [210, 250, 260, 250])
    assert.equal(await t.pixel(20, 250), paint, "two fingers apart come nearer")
    assert.equal(await t.pixel(190, 180), paint)
    await swipe([120, 250, 170, 250], [260, 250, 210, 250])
    assert.notEqual(await t.pixel(20, 250), paint)
    await swipe([150, 500, 150, 600], [250, 500, 250, 600])
    assert.equal(await t.pixel(190, 390), paint, "two fingers move the plane")
    await swipe([190, 350, 190, 450])
    near((await one(s, name, i => i.y !== 200)).y, 300, 2)
    await shots(t, "phone")
    assert.equal(await t.eval(() => visualViewport.scale), 1)
  },

  async sheets(s) {
    const { t, name } = await canvas(s, [{ id: "a", x: 90, y: 200, text: "Bat" }, { id: "b", x: 2000, y: 900, w: 120, h: 80, fill: "solid", hue: "green", text: "Ball" }], { w: 390, h: 844, dpr: 2, touch: true, at: [0, 0] })
    await s.make("Shelf", "shelf")
    await s.post("shelf", ...Array.from({ length: 12 }, (_, i) => put({ id: `t${i}`, x: i * 200, y: 0, w: 120, h: 80, fill: "solid", hue: "violet" })))
    const tap = async (x, y) => { await t.touch("touchStart", [[x, y]]); await t.touch("touchEnd", []); await t.still() }
    const press = async label => tap(...await t.button(label))
    // How wide and high what is seen of a colour is, above a sheet.
    const above = async (label, paint) => {
      const [, foot] = await t.button(label)
      return t.eval((foot, paint) => {
        const c = document.getElementById("canvas"), k = c.width / innerWidth, h = Math.floor((foot - 30) * k), copy = new OffscreenCanvas(c.width, h).getContext("2d")
        copy.drawImage(c, 0, 0)
        const { data } = copy.getImageData(0, 0, c.width, h), [xs, ys] = [new Set(), new Set()]
        for (let i = 0; i < data.length; i += 4) if ((data[i] << 16 | data[i + 1] << 8 | data[i + 2]) === parseInt(paint, 16)) { xs.add(i / 4 % c.width); ys.add(Math.floor(i / 4 / c.width)) }
        return [xs.size / k, ys.size / k]
      }, foot, paint)
    }
    await press("Shelf")
    // The sheet grows once the shelf is there.
    const violet = await until("a tile on the shelf", async () => {
      const [x, y] = await t.button("Close the shelf")
      const paint = await t.pixel(x - 240, y + 70), [r, g, b] = paint.match(/../g).map(c => parseInt(c, 16))
      return b > g + 40 && r > g && paint
    })
    await press((await t.eval(() => [...document.querySelectorAll("#buttons > *")].map(b => b.ariaLabel).find(l => /on the canvas$/.test(l)))))
    await shots(t, "taken")
    const all = async (label, paint) => { const [w, h] = await above(label, paint); near(w, 120, 2); near(h, 80, 2) }
    await all("Close the shelf", violet)
    await press("Close the shelf")
    // What is found comes above the style, and typing goes into it.
    await press("Style")
    await press("Find")
    await t.insert("ball")
    await wait(600)
    await shots(t, "found")
    await press("Close the style")
    await press("Selection")
    await press("Edit text")
    await t.insert("Moth")
    await press("Select")
    await has(s, name, all => all.some(i => i.id === "b" && i.text === "BallMoth"))
  },

  async drops(s) {
    const { t, name } = await canvas(s, [], { w: 1280, h: 800, at: [0, 0] })
    const file = await red(t, 160, 120)
    // The style of the last one is open on the left. What is dropped on it can still be seen, and below it is free canvas.
    for (const [x, y, covered] of [[900, 300], [150, 250, true], [150, 640]]) {
      const was = (await s.items(name)).map(i => i.id)
      await t.drop(x, y, file)
      const i = (await has(s, name, all => all.length === was.length + 1, "one more picture")).find(i => !was.includes(i.id))
      if (covered) assert(i.x > 300, `it is under the style, at ${i.x}`)
      else { near(i.x + i.w / 2, x, 2); near(i.y + i.h / 2, y, 2) }
      await t.button("Close the style")
      await t.still()
    }
    await shots(t, "dropped")
  },

  // The first click opens the style over the item, and the second still is for the item.
  async covered(s) {
    const { t, name } = await canvas(s, [{ id: "a", x: 127, y: 173, w: 120, h: 60, text: "Bat" }], { w: 1280, h: 800, at: [0, 0] })
    await t.eval(() => { window.downs = []; addEventListener("pointerdown", () => downs.push(performance.now()), true) })
    const opens = () => until("the item to be open", () => t.eval(() => document.activeElement.id === "area"), 1000).catch(() => false)
    for (const [i, gap] of [60, 200].entries()) {
      await until("a double click", async () => {
        await t.click(187, 203)
        await wait(gap)
        await t.down(0, "left", 2)
        await t.up(0, "left", 2)
        if (await opens()) return true
        const took = await t.eval(() => downs.at(-1) - downs.at(-2))
        assert(took > 380, `a double click of ${took} ms doesn't open the item`)
        // This computer was too busy, so they were two clicks. The second was for the style.
        await t.key("z", META)
        await t.key("Escape")
        await t.key("Escape")
        await t.still()
      })
      await t.type(`${i}`)
      await t.still()
      await shots(t, `covered-${i}`)
      const style = () => t.eval(() => [...document.querySelectorAll("#buttons > *")].some(b => b.ariaLabel === "Red"))
      assert.equal(await style(), false, "the style makes way for the words")
      await t.key("Escape")
      await t.still()
      assert.equal(await style(), true, "the style is back")
      await t.key("Escape")
      await t.move(700, 600)
    }
    const [a] = await has(s, name, all => all[0].text === "Bat01")
    assert.deepEqual([a.hue, a.fill], [undefined, undefined], "a double click changes no style")
  },

  // What is pasted goes where the pointer is, and what "Paste" in a menu puts down where that was opened.
  async pasted(s) {
    const { t, name } = await canvas(s, [], { w: 500, h: 800, at: [0, 0] })
    // The real clipboard is for the part `clipboard`, which runs meanwhile. This one is slow.
    await t.eval(() => { navigator.clipboard.read = () => new Promise(yes => setTimeout(yes, 200, [new ClipboardItem({ "text/plain": new Blob(["Word"], { type: "text/plain" }) })])) })
    const lands = async (put, x, y) => {
      const was = (await s.items(name)).map(i => i.id)
      await put()
      const i = (await has(s, name, all => all.length === was.length + 1, "one more text")).find(i => !was.includes(i.id))
      near(i.x + (i.w || 40) / 2, x, 24)
      near(i.y + (i.h || 24) / 2, y, 24)
      await t.key("Escape")
      await t.still()
    }
    const keys = () => t.eval(() => {
      const clipboardData = new DataTransfer()
      clipboardData.setData("text/plain", "Word")
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }))
    })
    const menu = async (x, y) => {
      await t.click(x, y, 0, "right")
      await t.click(...await t.button("Paste"))
      await t.move(x + 90, y + 60)
    }
    const middle = [250, 371]
    await t.move(120, 500)
    await lands(keys, 120, 500)
    // The bar at the top is painted over the whole page here.
    await t.move(230, 27)
    await lands(keys, ...middle)
    await t.resize(1280, 800)
    await lands(() => menu(500, 300), 500, 300)
    await lands(keys, 590, 360)
    // The menu that was open is closed, and the pointer hasn't moved since.
    await t.click(700, 200, 0, "right")
    await t.move(960, 560)
    await t.key("Escape")
    await lands(keys, 960, 560)
    // The text field was under the mouse, and is gone.
    await t.key("t")
    await t.click(620, 660)
    await t.type("Typed")
    await t.key("Escape")
    await has(s, name, all => all.some(i => i.text === "Typed"))
    await lands(keys, 620, 660)
    await lands(async () => {
      for (const type of ["dragEnter", "dragOver", "drop"]) await t.send("Input.dispatchDragEvent", { type, x: 800, y: 640, data: { items: [{ mimeType: "text/plain", data: "Word" }], dragOperationsMask: 1 } })
    }, 800, 640)
    await shots(t, "pasted")
  },

  async pages(s) {
    const { t, name } = await canvas(s)
    const u = await s.tab(name)
    await t.key("r")
    await t.drag(200, 200, 400, 320)
    await one(s, name, i => i.w === 200)
    await until("the other page to have it", async () => (await u.read()).items.length === 1)
    await u.key("a", META)
    await u.key("ArrowDown")
    await one(s, name, i => i.y > 200)
    await s.post(name, put({ id: "z", x: 700, y: 300, fill: "solid" }), { op: "title", to: "Named by an agent" })
    for (const p of [t, u]) {
      await until("the agent's words", async () => await p.eval(() => document.title) === "Named by an agent")
      const ground = await p.pixel(1200, 700)
      await until("the agent's item", async () => await p.pixel(800, 320) !== ground)
    }
    // Someone types while another changes the same item elsewhere.
    await t.key("Escape")
    await t.double(800, 360)
    await t.type("ab")
    await s.post(name, { op: "set", id: "z", to: { x: 720 } })
    await wait(100)
    await t.type("cd")
    await t.key("Escape")
    await has(s, name, all => all.some(i => i.id === "z" && i.text === "abcd" && i.x === 720))
    await s.trash(name)
    for (const p of [t, u]) await until("another canvas", async () => await p.name() !== name && /trash/.test(await p.eval(() => document.getElementById("say").textContent)))
  },

  // Others write to a canvas that is open, also when the page isn't told or writes at the same time.
  async meanwhile(s) {
    const { t, name } = await canvas(s, [{ id: "a", fill: "solid" }]), u = await s.tab(name)
    const now = async id => { const { x, y, text } = (await s.items(name)).find(i => i.id === id); return [x, y, text] }
    await t.drag(300, 260, 400, 320)
    await until("the drag to be kept", async () => (await now("a"))[1] === 260)
    await s.post(name, { op: "set", id: "a", to: { x: 500, text: "theirs" } })
    await until("what they wrote", async () => (await now("a"))[2] === "theirs")
    await t.key("z", META)
    await until("what was undone", async () => (await now("a"))[1] === 200)
    assert.deepEqual(await now("a"), [500, 200, "theirs"], "an undo leaves what others wrote")

    // An entry that isn't allowed is passed over, and one the page wasn't told of comes with the next.
    await s.slip(name, { op: "set", id: "a", to: { wings: 2 } })
    await s.slip(name, put({ id: "b", x: 200, y: 500 }))
    await s.post(name, put({ id: "c", x: 500, y: 500 }))
    for (const x of [t, u]) await until("both", async () => (await x.read()).items.map(i => i.id).join() === "a,b,c")

    const rows = async (t, x) => { for (let i = 0; i < 4; i++) { await t.key("r"); await t.drag(x + i * 70, 20, x + 50 + i * 70, 70) } }
    await Promise.all([rows(t, 60), rows(u, 380), ...Array.from({ length: 8 }, (_, i) => s.post(name, put({ id: `z${i}`, x: i * 70, y: 400, w: 50, h: 50 })))])
    await has(s, name, all => all.length === 19)
    const same = async () => { const [a, b] = await Promise.all([t, u].map(t => t.read())); return JSON.stringify(a) === JSON.stringify(b) && a }
    await until("both to show the same", same)
    const log = await s.log(name)
    assert.equal(new Set(log.map(e => e.key)).size, log.length)

    // A long log needn't be read anew each time, and what the list says of a canvas is put right.
    for (let i = 0; i < 220; i++) await s.slip(name, { op: "set", id: "c", to: { x: 500 + i } })
    await s.post(name, { op: "title", to: "Named by an agent" })
    const { n } = await until("the board to be kept", () => s.board(name))
    assert(n >= 220, `it is kept as it was after ${n}`)
    await until("the list to be put right", async () => (await s.list()).some(c => c.title === "Named by an agent" && c.items === 19))
    const { items } = await until("both to show the same", same), v = await s.tab(name)
    assert.deepEqual((await v.read()).items, items)
  },

  // The page writes until the moment it goes. The next one has all of it once and in order, words that were
  // being typed too.
  async leaves(s) {
    const ways = { reload: t => t.send("Page.reload"), close: t => t.close(), away: t => t.send("Page.navigate", { url: "about:blank" }), at_once: () => {} }
    const one = async (way, k) => {
      const { t, name } = await canvas(s), texts = Array.from({ length: 1 + k }, (_, i) => `${way} ${i}`)
      // All of it in one step, so that nothing is through when the page goes.
      const write = (texts, more, goes) => t.eval((texts, more, goes) => {
        for (const text of texts) {
          const clipboardData = new DataTransfer()
          clipboardData.setData("text/plain", text)
          document.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }))
        }
        if (more) {
          document.activeElement.value += more
          document.activeElement.dispatchEvent(new Event("input", { bubbles: true }))
        }
        if (goes) location.reload()
      }, texts, more, goes)
      const words = k % 2 > 0
      if (words) {
        await write(texts)
        await t.key("Escape")
        await t.key("t")
        await t.click(300, 500)
        await t.type("half")
        await write([], " a wor", way === "at_once")
      } else await write(texts, "", way === "at_once")
      await ways[way](t)
      await wait(300)
      const u = await s.tab(name), want = words ? [...texts, "half a wor"] : texts
      let there
      // On a busy computer the page may still be going when this one has read all there is. Then it hears of the rest.
      await until("all of it", async () => { there = (await u.read()).items.map(i => i.text); return there.length === want.length }).catch(() => {})
      assert.deepEqual(there, want, `${way} ${k}`)
      const keys = (await s.log(name)).map(e => e.key)
      assert.equal(new Set(keys).size, keys.length)
      for (const x of [t, u]) await x.close().catch(() => {})
    }
    for (let k = 0; k < 6; k++) await Promise.all(Object.keys(ways).map(way => one(way, k)))
  },

  // A picture is put down on a canvas that isn't read yet, and another one is worked on when the browser asks whether
  // to go. Who stays goes on typing, and the picture gets there.
  async unread(s) {
    const { t, name } = await canvas(s), slow = await s.make("Slow"), file = await red(t, 200, 100)
    // Nobody can read while somebody writes.
    await s.raw.eval(() => {
      indexedDB.open("vampire").onsuccess = e => {
        const all = e.target.result.transaction("canvases", "readwrite").objectStore("canvases"), hold = () => { if (!window.free) all.get("").onsuccess = hold }
        hold()
        window.held = true
      }
    })
    await until("nobody to read", () => s.raw.eval(() => window.held))
    await t.do(`open ${slow}`)
    await t.drop(300, 300, file)
    await until("the picture to wait", () => t.eval(async () => (await import("/wasm.js")).call("holds")))
    await t.do(`open ${name}`)
    await t.key("t")
    await t.click(300, 600)
    await t.type("go")
    await stays(t)
    await t.type("ne")
    await until("the words", () => t.eval(() => document.activeElement.value === "gone"))
    await s.raw.eval(() => { window.free = true })
    await has(s, slow, all => all.length === 1 && all[0].kind === "image")
    await t.key("Escape")
    await has(s, name, all => all.length === 1 && all[0].text === "gone")
  },

  // The browser has no room for a while, and then again.
  async full(s) {
    const { room, none } = quota(s)
    await room(2e6)
    const { t, name } = await canvas(s), file = await red(t, 200, 100), u = await s.tab(name)
    const strokes = async (x, n) => { for (let i = 0; i < n; i++) await box(t, x + i * 90) }
    await strokes(60, 2)
    await has(s, name, all => all.length === 2)
    await none()
    await strokes(200, 3)
    await t.drop(300, 300, file)
    await until("the picture", async () => await t.pixel(300, 300) === "e03050")
    await until("the page to say so", () => warns(t))
    await shots(t, "full")
    await strokes(500, 1)
    assert.equal((await s.items(name)).length, 2)
    // The browser asks before the page goes, and who stays goes on typing.
    await t.key("t")
    await t.click(300, 600)
    await t.type("go")
    await stays(t)
    await t.type("ne")
    await until("the words", () => t.eval(() => document.activeElement.value === "gone"))
    await t.key("a", META, ["selectAll"])
    await t.key("Backspace")
    await t.key("Escape")
    await room(2e6)
    await has(s, name, all => all.length === 7)
    await until("the page to be at ease", async () => !await warns(t))
    await until("the picture in the other tab", async () => await u.pixel(300, 300) === "e03050")
    const log = await s.log(name), at = log.flatMap(e => e.ops).map(o => o.item?.x)
    assert.equal(new Set(log.map(e => e.key)).size, log.length)
    assert.deepEqual(at.slice(1).map(x => Math.round(x)), [60, 150, 200, 290, 380, 200, 500], "in the order it was done")

    // What couldn't be kept before the page was closed is there once there is room, and before what is done on a
    // page that was opened meanwhile. Until then every page with that canvas says so.
    await none()
    await strokes(600, 2)
    await t.close()
    const v = await s.tab(name)
    assert.equal((await v.read()).items.length, 7)
    for (const x of [u, v]) await until("the page to say so", () => warns(x))
    await room(2e6)
    for (const x of [u, v]) {
      await until("what was left", async () => (await x.read()).items.length === 9)
      await until("the page to be at ease", async () => !await warns(x))
    }
    await box(v, 800)
    await until("all of it", async () => (await v.read()).items.length === 10)
    assert.deepEqual((await s.log(name)).slice(-3).flatMap(e => e.ops).map(o => Math.round(o.item.x)), [600, 690, 800])
  },

  // What was done without room on a canvas that somebody then throws away goes to the trash with it.
  async thrown(s) {
    const { room, none } = quota(s)
    await room(2e6)
    const after = await s.make("After"), one = async elsewhere => {
      const { t, name } = await canvas(s)
      await t.read()
      await none()
      await box(t, 200)
      await until("the page to say so", () => warns(t))
      if (elsewhere) {
        await t.do(`open ${after}`)
        await until("the other canvas", async () => (await t.read())?.title === "After")
      }
      await room(2e6)
      await s.trash(name)
      await until("another canvas", async () => ![name, ""].includes(await t.name()))
      await until("the box to be in the trash", async () => (await s.log(name)).some(e => Math.round(e.ops[0].item?.x) === 200))
      await until("the page to be at ease", async () => !await warns(t))
      assert(!(await s.list()).some(c => c.name === name))
      await t.close()
    }
    await one(false)
    await one(true)
  },

  // The canvas that a picture comes from is deleted for good on another page, while there is no room to keep what was
  // copied from it, or pasted before the picture itself was kept. It is there all the same.
  async copied(s) {
    const { room, none } = quota(s)
    await room(2e6)
    const second = await s.make("Second"), { t, name } = await canvas(s, [], { title: "First" }), u = await s.tab(second)
    const picture = await red(t, 200, 100)
    await t.drop(300, 500, picture)
    const [{ src }] = await has(s, name, all => all.length === 1)
    await shows(t)
    // Even this takes some room, so it comes first, and the page isn't told.
    await s.trash(name, true)
    await none()
    await t.do("double")
    await until("the copy", async () => await t.name() !== name)
    await until("the page to say so", () => warns(t))
    await empty(u)
    await room(2e6)
    await until("the page to be at ease", async () => !await warns(t))
    assert.deepEqual([(await s.list()).map(c => c.title).sort(), await s.pictures()], [["First copy", "Second"], [src]])
    await s.trash(await t.name())
    await until("another canvas", async () => (await t.read())?.title === "Second")
    await empty(u)
    await t.close()
    await u.reload()
    await until("nothing to be left of it", async () => (await s.pictures()).length === 0)

    // It is put down where there is no room, and pasted on a second page before it is kept.
    const third = await s.make("Third"), v = await s.tab(third)
    await v.read()
    await none()
    await v.drop(300, 500, picture)
    await shows(v)
    await until("the page to say so", () => warns(v))
    const html = await copy_all(v)
    assert(html.includes(src))
    await paste(u, html)
    await until("the page to say so", () => warns(u))
    await room(2e6)
    await box(v, 200)
    await until("the picture to be kept", async () => (await s.pictures()).length === 1)
    await s.trash(third)
    const w = await s.tab(second)
    await empty(w)
    await until("the page to be at ease", async () => !await warns(u))
    for (const t of [v, w]) await t.close()
    await u.reload()
    await shows(u)
    assert.deepEqual([(await u.read()).items.map(i => i.src), await s.pictures()], [[src], [src]])

    // It is nowhere any more when it is pasted, and there is no room for that either. Its file is all it takes then.
    await s.trash(second)
    await until("another canvas", async () => (await u.read())?.title !== "Second")
    await empty(u)
    await until("nothing to be left of it", async () => (await s.pictures()).length === 0)
    const last = await u.name()
    await none()
    await paste(u, html)
    await until("the page to say so", () => warns(u))
    await u.drop(300, 500, picture)
    await shows(u)
    await room(2e6)
    await until("the page to be at ease", async () => !await warns(u))
    await has(s, last, all => all.length === 2 && all.every(i => i.src === src))
    assert.deepEqual(await s.pictures(), [src])
  },

  // The page in which a picture was copied is closed, and the canvas it comes from deleted for good. It is there all the
  // same where it is pasted, on the page that deleted it and on one that is opened after that.
  async closed(s) {
    const [second, third] = [await s.make("Second"), await s.make("Third")], { t, name } = await canvas(s, [], { title: "First" })
    await t.drop(300, 500, await red(t, 200, 100))
    const [{ src }] = await has(s, name, all => all.length === 1), u = await s.tab(name)
    await shows(u)
    const html = await copy_all(u)
    await u.close()
    await s.trash(name)
    await until("another canvas", async () => ["Second", "Third"].includes((await t.read())?.title))
    await empty(t)
    await until("nothing to be left of it", async () => (await s.pictures()).length === 0)
    const v = await s.tab(await t.name() === second ? third : second)
    for (const x of [v, t]) {
      await paste(x, html)
      await shows(x)
    }
    for (const x of [v, t]) {
      await has(s, await x.name(), all => all.length === 1 && all[0].src === src)
      await x.reload()
      await shows(x)
    }
    assert.deepEqual(await s.pictures(), [src])

    // The same while the page that has it is busy, and there is no room for a picture. Nothing is said to be kept, and the
    // browser asks before the page goes, until all is there.
    const w = await s.tab(await s.make("Fourth"))
    for (const x of [t, v]) await s.trash(await x.name())
    await until("another canvas", async () => (await t.read())?.title === "Fourth")
    for (const x of [v, w]) await x.close()
    await empty(t, 2)
    await until("nothing to be left of it", async () => (await s.pictures()).length === 0)
    const fifth = await s.make("Fifth"), y = await s.tab(fifth), all = async () => (await s.log(fifth)).length
    for (const x of [t, y]) await tight(x)
    const busy = t.eval(() => { for (const end = Date.now() + 1500; Date.now() < end;); })
    await paste(y, html)
    await box(y, 700)
    await stays(y)
    assert.deepEqual([await all(), /room again/.test(await says(y))], [1, false])
    await comes(y)
    await busy
    // Who goes all the same is asked again by the next page, which got it from the other.
    await goes(y)
    await until("the page to say so", () => warns(y))
    await stays(y)
    await t.close()
    await until("the page to say so", () => warns(y))
    await box(y, 800)
    await stays(y)
    assert.deepEqual([await all(), await s.pictures(), /room again/.test(await says(y))], [1, [], false])
    await y.eval(() => { window.roomy = true })
    await until("the page to say so", async () => /room again/.test(await says(y)))
    assert.deepEqual([(await s.items(fifth)).length, await s.pictures()], [3, [src]])
    await until("the page to be at ease", async () => !await warns(y))
    await y.reload()
    await shows(y)

    // One that waits for room is given up with the canvas it is on: nothing warns or asks because of it any more.
    await y.do("make Sixth")
    await y.drop(300, 500, await red(y, 210, 100))
    await until("the page to say so", () => warns(y))
    await y.do("trash")
    await until("another canvas", async () => (await y.read())?.title === "Fifth")
    await empty(y)
    await hush(y)
    await until("the page to be at ease", async () => !await warns(y))
    await y.reload()
    assert.deepEqual(await s.pictures(), [src])
  },

  // A picture that found no room is gone with its only page, when the person has that go all the same. Its place says so
  // on every page from then on, also after one that couldn't start, until the file is put down again.
  async gone(s) {
    const { t, name } = await canvas(s), file = await red(t, 200, 100)
    await tight(t)
    await t.drop(300, 500, file)
    await until("the page to say so", () => warns(t))
    await t.send("Network.setBlockedURLs", { urls: ["*canvas.wasm"] })
    t.on = d => { if (d.method === "Page.javascriptDialogOpening") t.send("Page.handleJavaScriptDialog", { accept: true }) }
    await t.send("Page.reload")
    await until("a plain message", () => t.eval(() => document.getElementById("fail")?.textContent.includes("couldn’t start")).catch(() => false))
    t.on = undefined
    t.errors.length = 0
    await t.send("Network.setBlockedURLs", { urls: [] })
    await t.reload()
    const u = await s.tab(name)
    for (const x of [t, u]) await misses(x)
    await shots(t, "missing")
    await t.eval(() => { window.roomy = true })
    await t.drop(300, 200, file)
    for (const x of [t, u]) await shows(x)

    // It says nothing while another page may still hand such a picture over: this one was lost here, and is pasted again
    // from a page that is busy.
    const other = await red(t, 210, 100)
    await t.eval(() => { window.roomy = false })
    await t.drop(700, 500, other)
    await until("the page to say so", () => warns(t))
    await goes(t)
    await misses(t, 680, 480)
    const v = await s.tab(await s.make("Other"))
    await tight(v)
    await v.drop(300, 500, other)
    await shows(v)
    const html = await copy_all(v), busy = v.eval(() => { for (const end = Date.now() + 1500; Date.now() < end;); })
    await paste(t, html)
    await until("the sign to go", async () => await t.pixel(680, 480) !== SIGN)
    await comes(t, 680, 480)
    await busy
  },

  // Two pages that knew nothing of each other's last change leave it, and none that is open then has that canvas:
  // the list is right all the same. A row that can't be put right is no reason to warn.
  async listed(s) {
    const { room, none } = quota(s)
    await room(2e6)
    const other = await s.make("Other"), { t, name } = await canvas(s, [], { title: "Old" }), u = await s.tab(name), row = async () => (await s.list()).find(c => c.name === name)
    for (const x of [t, u]) await until("the canvas", async () => (await x.read())?.title === "Old")
    await none()
    await box(t, 200)
    await t.do("title New")
    await box(u, 400)
    for (const x of [t, u]) await until("the page to say so", () => warns(x))
    for (const [k, x] of [t, u].entries()) {
      await x.close()
      await until("what it left", () => s.raw.eval(k => Object.keys(localStorage).filter(name => name.startsWith("left/")).length === k + 1, k))
    }
    await room(2e6)
    const v = await s.tab(other)
    await until("what was left", async () => (await s.log(name)).length === 4)
    await v.press("Canvases")
    await v.button("New")
    await until("the row", async () => (await row()).sure)
    assert.deepEqual([(await row()).title, (await row()).items], ["New", 2])
    await shots(v, "listed")
    await v.close()

    await s.raw.eval((name, row) => write(name, [["canvases", row, name]], true), name, { title: "Wrong", changed: 1, items: 9 })
    await none()
    const w = await s.tab(name)
    await until("the canvas", async () => (await w.read())?.items.length === 2)
    await wait(1000)
    assert.equal((await row()).title, "Wrong")
    assert(!await warns(w))
    await room(2e6)
    await until("the row to be put right", async () => (await row()).sure)
    assert.deepEqual([(await row()).title, (await row()).items], ["New", 2])
  },

  // More than a page can leave behind when it goes: the browser asks first, and has it kept by then.
  async much(s) {
    const { t, name } = await canvas(s), pts = Array.from({ length: 400 }, (_, k) => [k * 1.37, 90 + 80 * Math.sin(k / 9), 0.5].map(v => Math.round(v * 100) / 100)).flat()
    for (let k = 0; k < 6; k++) await s.post(name, ...Array.from({ length: 200 }, (_, i) => put({ id: `s${k}-${i}`, kind: "ink", w: undefined, h: undefined, x: i * 3, y: k * 60, pts })))
    const there = async n => { await until(`${n} strokes`, async () => (await t.read())?.items.length === n) }
    await there(1200)
    await t.key("a", META)
    await t.key("Delete")
    await there(0)
    const asks = []
    t.on = d => {
      if (d.method !== "Page.javascriptDialogOpening") return
      asks.push(d.params.type)
      t.send("Page.handleJavaScriptDialog", { accept: false })
    }
    // The page is busy with the undo when it is to be loaded again.
    const undone = t.key("z", META)
    await wait(20)
    await t.send("Page.reload").catch(() => {})
    await undone
    await until("the browser to ask", () => asks.length)
    assert.deepEqual(asks, ["beforeunload"])
    await there(1200)
    await t.reload()
    await there(1200)
    assert.equal(asks.length, 1, "it asks only when something would be lost")
  },

  // A browser that is set to keep nothing for any site.
  async blocked(s) {
    const profile = folder()
    mkdirSync(join(profile, "Default"))
    writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({ profile: { default_content_setting_values: { cookies: 2 } } }))
    const t = await tab(await browse(`--user-data-dir=${profile}`))
    await t.go(s.url)
    assert(await t.eval(() => { try { return !localStorage } catch { return true } }))
    await until("the page to say so", async () => /keep nothing/.test(await says(t)))
    const ground = await t.pixel(300, 200)
    await t.key("n")
    await t.drag(200, 100, 400, 300)
    await until("a note", async () => await t.pixel(300, 200) !== ground)
    assert.deepEqual(t.errors, [])
  },

  // A tab with the first version holds up this one, which goes on by itself once that is closed.
  async held(_, b) {
    const url = await serve(), old = await tab(b), t = await tab(b), fail = () => t.eval(() => { const p = document.getElementById("fail"); return p.hidden ? "" : p.textContent })
    await old.send("Page.navigate", { url: `${url}/icon.svg` })
    await until("the first version", () => old.eval(() => new Promise((yes, no) => {
      const asked = indexedDB.open("vampire", 1)
      asked.onupgradeneeded = () => asked.result.createObjectStore("lines")
      asked.onsuccess = () => { window.db = asked.result; yes(true) }
      asked.onerror = no
    })).catch(() => false))
    await t.send("Page.navigate", { url })
    await until("the page to say so", () => fail().then(x => /Close that tab/.test(x), () => false))
    await old.close()
    await t.ready()
    assert.equal(await fail(), "")
  },

  // A picture that isn't there yet shows once another page has kept it, whatever that did.
  async late(s) {
    const { t } = await canvas(s, [{ id: "p", kind: "image", src: "late.png", w: 200, h: 100 }]), other = await s.make("Other")
    await t.still()
    assert.notEqual(await t.pixel(300, 250), "e03050")
    const bytes = readFileSync(await red(t, 200, 100)).toString("base64")
    await s.raw.eval(async (canvas, bytes) => write(canvas, [["pictures", await (await fetch(`data:image/png;base64,${bytes}`)).blob(), "late.png"]]), other, bytes)
    await until("the picture", async () => await t.pixel(300, 250) === "e03050")
  },

  // A picture is there after a reload, and on another canvas in another tab, also once the first is gone.
  async pictures(s) {
    const { t, name } = await canvas(s), { t: u, name: other } = await canvas(s)
    const shows = t => until("the picture", async () => await t.pixel(300, 200) === "e03050")
    await t.drop(300, 200, await red(t, 200, 100))
    await shows(t)
    const { src, w, h } = await one(s, name, i => i.kind === "image")
    assert.deepEqual([w, h], [200, 100])
    await t.reload()
    await shows(t)
    await t.key("a", META)
    const html = await t.eval(() => {
      // The real clipboard is for the part `clipboard`, which runs meanwhile.
      navigator.clipboard.write = async () => {}
      const clipboardData = new DataTransfer()
      document.dispatchEvent(new ClipboardEvent("copy", { clipboardData }))
      return clipboardData.getData("text/html")
    })
    await u.move(300, 200)
    await u.eval(html => {
      const clipboardData = new DataTransfer()
      clipboardData.setData("text/html", html)
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }))
    }, html)
    await shows(u)
    await one(s, other, i => i.src === src)
    assert.deepEqual(await s.pictures(), [src], "it is kept once")
    await s.trash(name)
    await u.reload()
    await shows(u)
  },

  async canvases(s) {
    const t = await s.tab()
    const first = await t.name()
    await t.key("r")
    await t.drag(200, 200, 400, 320)
    const { id } = await one(s, first, i => i.w === 200)
    const second = await s.make("Second")
    await s.post(second, put({ id: "z" }))
    await s.post(first, { op: "set", id, to: { link: `canvas:${second}` } })
    await until("the link", async () => { await t.click(300, 202); await t.do("act Open the link"); await wait(50); return await t.name() === second })
    await until("the title", async () => await t.eval(() => document.title) === "Second")
    await t.eval(() => history.back())
    await until("Back", async () => await t.name() === first)
    await t.eval(() => history.forward())
    await until("Forward", async () => await t.name() === second)
    await t.eval(() => { location.hash = "../../x" })
    await until("the address of the open canvas", async () => await t.name() === second)
    assert.match(await t.eval(() => document.getElementById("say").textContent), /There is no canvas called/)
    await t.do("title Renamed")
    await until("the name", async () => (await s.list()).some(c => c.title === "Renamed"))
    await t.do("double")
    await until("the copy", async () => ![first, second].includes(await t.name()))
    const copy = await t.name()
    await has(s, copy, all => all.length === 1)
    await t.do("trash")
    await until("another one", async () => await t.name() !== copy)
    assert(!(await s.list()).some(c => c.name === copy))

    // With no name the page opens the one used last.
    const now = await t.name()
    const u = await s.tab()
    assert.equal(await u.name(), now)

    // The shelf holds copies.
    await t.go(`${s.url}/#${second}`)
    await t.key("a", META)
    await t.do("stow")
    await until("the shelf", async () => (await s.items("shelf")).length === 1)
  },

  // What the browser itself does with its focus, which the bars are only told of.
  async focus(s) {
    const { t, name } = await canvas(s, [{ id: "a", text: "One", fill: "solid", link: "mailto:me@example.com" }], { title: "Plan" })
    const on = () => t.eval(() => { const e = document.activeElement; return e.ariaLabel ?? e.id })
    const key = async (...k) => { await t.key(...k); await t.still(); return on() }
    const to = async (label, ...k) => { for (let i = 0; i < 60; i++) if (await key(...k) === label) return; throw new Error(`no key ${k} leads to ${label}, only to ${await on()}`) }
    const is_open = label => t.eval(label => [...document.querySelectorAll("#buttons > *")].some(b => b.ariaLabel === label), label)

    await to("Export", "Tab")
    assert.equal(await key("Enter"), "Save PNG")
    await to("SVG", "Tab")
    assert.equal(await key(" "), "SVG")
    assert(await is_open("Save SVG"), "Space chooses what is lit and leaves the sheet open")
    assert.equal(await key("Escape"), "Export")
    assert(!await is_open("Save SVG"))
    assert.equal(await key("Enter"), "Save SVG")
    await key("Escape")
    await key("Tab", SHIFT)
    assert.notEqual(await on(), "Export")

    // A field keeps the focus while the arrows go down its list, and says where they are.
    await t.press("Canvases")
    assert.equal(await on(), "Find a canvas")
    await key("ArrowDown")
    const told = await t.eval(() => document.getElementById(document.activeElement.getAttribute("aria-activedescendant"))?.ariaLabel)
    assert(told, "the field says what is lit")
    await key("Escape")

    await t.click(300, 260)
    await t.still()
    await to("Opacity", "Tab")
    const slider = () => t.eval(() => { const e = document.activeElement; return [e.type, e.ariaValueText, e.value, e.max].join() })
    assert.equal(await slider(), "range,100 %,19,19")
    const before = (await s.log(name)).length
    const left = { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 }
    for (let i = 0; i < 4; i++) await t.send("Input.dispatchKeyEvent", { type: "rawKeyDown", autoRepeat: i > 0, ...left })
    await t.send("Input.dispatchKeyEvent", { type: "keyUp", ...left })
    await one(s, name, i => Math.abs(i.alpha - 0.8) < 0.01)
    assert.equal((await s.log(name)).length, before + 1, "a key that is held is one change")
    await t.still()
    assert.equal(await slider(), "range,80 %,15,19")
    // As a screen reader moves it.
    await t.eval(() => { const e = document.activeElement; e.value = 9; e.dispatchEvent(new Event("input", { bubbles: true })) })
    await one(s, name, i => Math.abs(i.alpha - 0.5) < 0.01)
    await t.still()
    await shots(t, "focus")
    assert(await t.eval(() => document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineStyle === "solid"))
    for (const type of ["rawKeyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key: "ContextMenu", code: "ContextMenu", windowsVirtualKeyCode: 93 })
    await t.still()
    await to("Flip", "Tab")
    assert.equal(await key(" "), "Flip across")
    assert.equal(await key("Escape"), "Flip")
    assert.equal(await key("Escape"), "Opacity")
    await key("`")
    const petals = await t.eval(() => [...document.querySelectorAll("#buttons > :enabled")].filter(e => e.tabIndex === 0).map(e => e.ariaLabel))
    assert.equal(petals.length, 17)
    const { nodes } = await t.send("Accessibility.getFullAXTree")
    const exposed = nodes.filter(n => !n.ignored && n.role.value === "button")
    assert.deepEqual(exposed.map(n => n.name.value), petals, "only the wheel is read, each tool once")
    const seen = new Set()
    const first = await on()
    assert.deepEqual(exposed.filter(n => n.properties.some(p => p.name === "focused" && p.value.value)).map(n => n.name.value), [first])
    for (const label of petals) {
      assert(label)
      seen.add(await key("Tab"))
    }
    assert.deepEqual(seen, new Set(petals))
    assert.equal(await on(), first)
    assert.equal(await key("Tab", SHIFT), "Close")
    assert.equal(await key("Escape"), "Opacity")

    await t.eval(() => { window.opened = []; window.open = (...a) => { window.opened.push(a.slice(0, 2)); return null } })
    await key("F10", SHIFT)
    if (await on() !== "Link") await to("Link", "ArrowDown")
    assert.equal(await key("Enter"), "Open the link")
    assert.equal(await key("Enter"), "Opacity")
    assert.deepEqual(await t.eval(() => window.opened), [["mailto:me@example.com", "_self"]])

    // A button that goes away with what it did leaves the focus to the canvas.
    await to("Delete", "Tab")
    await key("Enter")
    assert.equal(await t.eval(() => document.activeElement.id), "canvas")
    await has(s, name, all => all.length === 0)
    await t.key("z", META)
    await has(s, name, all => all.length === 1)

    // What is in front has the keys, also those that would change the canvas.
    await t.press("Keys")
    await t.key("x", META)
    await t.key("Tab")
    await t.key("Backspace")
    await key("Escape")
    assert.equal((await s.items(name)).length, 1)

    await t.press("Canvases")
    await t.press("What to do with Plan")
    await t.press("Rename")
    await t.type("Owls")
    await t.click(900, 600)
    await until("the new name", async () => (await s.list()).some(c => c.title === "Owls"))
  },

  // The first tap of a finger after a mouse, and the other way round, each on a button that another size of the bars puts elsewhere.
  async taps(s) {
    const { t } = await canvas(s, [], { w: 1024, h: 768, dpr: 2, touch: true, at: [0, 0] })
    const taps = [["finger", "Pen"], ["mouse", "Arrow"], ["finger", "Note"], ["mouse", "Card"], ["finger", "Ellipse"]], tools = taps.map(([, label]) => label)
    const held = () => t.eval(tools => [...document.querySelectorAll("#buttons > *")].filter(b => b.ariaPressed && tools.includes(b.ariaLabel)).map(b => b.ariaLabel).join(), tools)
    for (const [how, label] of taps) {
      const [x, y] = await t.button(label)
      if (how === "mouse") await t.click(x, y); else {
        await t.touch("touchStart", [[x, y]])
        await t.still()
        assert.deepEqual(await t.button(label), [x, y], "nothing moves under a finger")
        await t.touch("touchEnd", [])
      }
      await t.still()
      assert.equal(await held(), label, `a ${how} on ${label}`)
    }
    await t.press("Tool wheel")
    const petal = async label => t.eval(label => {
      const e = [...document.querySelectorAll("#buttons > *")].find(b => b.tabIndex === 0 && b.ariaLabel === label)
      const r = e.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }, label)
    const pen = await petal("Pen")
    await t.touch("touchStart", [pen])
    await t.still()
    assert.deepEqual(await petal("Pen"), pen)
    await t.touch("touchEnd", [])
    await t.still()
    assert.equal(await held(), "Pen")
    await t.key("`")
    await t.still()
    await t.eval(() => [...document.querySelectorAll("#buttons > *")].find(b => b.tabIndex === 0 && b.ariaLabel === "Card").click())
    await t.still()
    assert.equal(await held(), "Card")
    await t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }, { name: "prefers-reduced-motion", value: "reduce" }] })
    await t.still()
    assert.equal(await t.eval(() => {
      const p = document.createElement("p")
      document.getElementById("say").append(p)
      const { transitionDuration } = getComputedStyle(p)
      p.remove()
      return transitionDuration
    }), "0s")
    await t.press("Switch to night colours")
    assert.equal(await t.eval(() => document.documentElement.dataset.light), "dark")
  },

  async bars(s) {
    const { t, name } = await canvas(s, [{ id: "a", text: "Find this", fill: "soft" }, { id: "f", kind: "frame", x: 500, w: 260, h: 220, text: "Corner" }, { id: "c", kind: "card", x: 540, y: 260, w: 160, h: undefined, text: "Inside" }], { title: "Plan" })
    const second = await s.make("Second")
    const focus = () => t.eval(() => document.activeElement.id)

    await t.press("Rectangle")
    await t.drag(60, 450, 160, 520)
    await has(s, name, all => all.length === 4)
    // The same by keys alone, through the hidden button.
    await t.eval(() => [...document.querySelectorAll("#buttons > *")].find(b => b.ariaLabel === "Ellipse").focus())
    await t.key("Enter")
    await t.drag(220, 450, 320, 520)
    await has(s, name, all => all.some(i => i.kind === "ellipse"))

    await t.click(300, 260, 0, "right")
    await t.still()
    await shots(t, "menu")
    await t.press("Edit text")
    assert.equal(await focus(), "area")
    await t.type("!")
    await t.key("Escape")
    await has(s, name, all => all.some(i => i.id === "a" && i.text === "Find this!"))
    await t.press("Red")
    await has(s, name, all => all.some(i => i.id === "a" && i.hue === "red"))
    await t.key("Escape")

    // An arrow that ends on nothing is offered something to point at.
    await t.press("Arrow")
    await t.drag(320, 485, 420, 560)
    await t.still()
    await shots(t, "offer")
    await t.press("Put a card")
    await t.type("Pointed at")
    await t.key("Escape")
    const made = (await has(s, name, all => all.some(i => i.text === "Pointed at"))).find(i => i.text === "Pointed at")
    await has(s, name, all => all.some(i => i.kind === "arrow" && i.to.id === made.id))
    await t.key("Escape")

    // A frame with what is in it and a picture go on the shelf, and from there to another canvas.
    const png = await red(t, 160, 120)
    await t.drop(950, 250, png)
    await until("the picture to show", async () => await t.pixel(950, 250) === "e03050")
    await t.click(950, 250)
    await t.press("Shelf")
    await t.press("Keep the selection here")
    await has(s, "shelf", all => all.length === 1)
    await t.click(510, 190)
    await t.press("Keep the selection here")
    await has(s, "shelf", all => all.length === 3)
    const tile = await t.button("Put a drawing on the canvas")
    await until("the picture on the shelf", async () => await t.pixel(...tile) === "e03050")
    await shots(t, "shelf")
    await t.press("Canvases")
    await t.press("Second")
    await until("the other canvas", async () => await t.name() === second)
    await t.press("Put “Corner” on the canvas")
    await has(s, second, all => all.length === 2 && all.some(i => i.text === "Inside"))
    await t.press("Put a drawing on the canvas")
    await has(s, second, all => all.length === 3 && all.some(i => i.kind === "image"))
    await t.move(...await t.button("Put “Corner” on the canvas"))
    const kept = await s.items("shelf")
    await t.press("Take “Corner” off the shelf")
    await one(s, "shelf", i => i.kind === "image", "only the picture to be left on the shelf")
    await t.still()
    await shots(t, "taken-off")
    await t.press("Put “Corner” back on the shelf")
    assert.deepEqual(await has(s, "shelf", all => all.length === 3), kept)
    await t.press("Close the shelf")

    await t.press("Canvases")
    await t.press("What to do with Second")
    await t.press("Rename")
    await t.key("a", META, ["selectAll"])
    await t.type("Bats & owls")
    await t.still()
    await shots(t, "canvases")
    await t.key("Enter")
    await until("the name", async () => (await s.list()).some(c => c.title === "Bats & owls"))
    await until("the name on the tab", async () => await t.eval(() => document.title) === "Bats & owls")
    await t.key("Escape")
    await t.eval(() => history.back())
    await until("Back", async () => await t.name() === name)

    // Finding: Escape goes back to how it was, and stopping stays with what was found.
    await t.key("Escape")
    await t.key("Escape")
    const looked = async words => {
      await t.key("f", META)
      await until("the field", async () => await focus() === "area")
      await t.type(words)
      await t.still()
    }
    await looked("this")
    await shots(t, "find")
    await t.key("Escape")
    assert.equal(await focus(), "canvas")
    await looked("this")
    await t.press("Stop looking")
    await t.key("Delete")
    await has(s, name, all => !all.some(i => i.id === "a") && all.some(i => i.id === "f"))
  },

  async files(s, b) {
    const { t } = await canvas(s, [{ id: "a", fill: "solid", text: "Export 漢 🙂" }, { id: "b", kind: "card", x: 500, h: undefined, text: "Card\nbody" }, { id: "w", kind: "arrow", x: undefined, y: undefined, w: undefined, h: undefined, from: "a", to: "b" }].map(i => ({ ...i, by: "ai" })), { title: "Three kinds" })
    const to = folder()
    await b.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: to })
    for (const [kind, head] of [["png", "\x89PNG"], ["svg", "<svg"], ["pdf", "%PDF"]]) {
      await t.do(`save ${kind}`)
      const file = `Three kinds.${kind}`
      await until(file, () => readdirSync(to).includes(file))
      const bytes = await until("the bytes", () => { const d = readFileSync(join(to, file)); return d.length && d })
      assert.equal(bytes.subarray(0, 4).toString("latin1"), head)
      writeFileSync(join(out, `export.${kind}`), bytes)
    }

    // A canvas outside the browser outlives all that the browser had.
    const picture = await red(t, 200, 100)
    await t.drop(300, 500, picture)
    await until("the picture", async () => await t.pixel(300, 500) === "e03050")
    await t.press("Export")
    await t.press("Vampire")
    await shots(t, "save-canvas")
    await t.press("Save Vampire")
    const file = join(to, "Three kinds.vampire")
    const whole = await until("the canvas", () => json(file))
    const was = await t.read()
    assert.deepEqual(whole.pictures, { [was.items.at(-1).src]: readFileSync(picture).toString("base64") })
    assert(!JSON.stringify(whole).includes(was.name), "nothing says which canvas it was here")
    const { sum, ...rest } = whole
    assert.equal(sealed(rest), readFileSync(file, "utf8"))
    await t.send("Storage.clearDataForOrigin", { origin: s.url, storageTypes: "all" })
    await t.reload()
    assert.deepEqual((await t.read()).items, [], "nothing is left")
    await t.send("Page.setInterceptFileChooserDialog", { enabled: true })
    t.on = d => { if (d.method === "Page.fileChooserOpened") t.send("DOM.setFileInputFiles", { files: [file], backendNodeId: d.params.backendNodeId }) }
    await t.press("Canvases")
    await t.press("Open a file")
    const got = await until("the canvas from the file", async () => { const c = await t.read(); return c?.title === was.title && c })
    const flat = c => c.items.map(({ z, ...i }) => i)
    assert.deepEqual(flat(got), flat(was))
    await t.do("act ZoomFit")
    await until("its picture", () => t.eval(() => {
      const c = document.getElementById("canvas"), g = new OffscreenCanvas(c.width, c.height).getContext("2d")
      g.drawImage(c, 0, 0)
      const d = new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer)
      return d.reduce((n, p) => n + (p === 0xff5030e0), 0) > 5000
    }))
    await t.still()
    await shots(t, "opened-canvas")
    assert.doesNotMatch(await says(t), /vampire” is/)

    // A picture that isn't in a file isn't in the next one either, and the person is told each time.
    const without = join(to, "Without.vampire")
    writeFileSync(without, sealed({ ...rest, canvas: { ...rest.canvas, title: "Without" }, pictures: {} }))
    const opens = async file => {
      const from = await t.name()
      await t.drop(300, 300, file)
      await until("the new canvas", async () => { const c = await t.read(); return c?.title === "Without" && c.name !== from })
      await until("the page to say so", async () => (await says(t)).includes("vampire” was opened, but a picture in it is missing or damaged."))
    }
    await opens(without)
    rmSync(without)
    await t.do("save vampire")
    await until("the page to say so", async () => (await says(t)).includes("A picture on this canvas can’t be found. The file is without it."))
    await until("the next file", () => json(without))
    await opens(without)

    // The place of such a picture says to put it down again and to delete that place. Who does has a whole canvas again.
    await t.drop(300, 300, saved("Again", { canvas: { title: "Again", items: [{ id: "i", kind: "image", src: "gone.png", w: 300, h: 200 }] } }))
    await misses(t, 521, 330)
    await t.drop(200, 330, picture)
    await until("the picture", async () => await t.pixel(200, 330) === "e03050")
    await misses(t, 521, 330)
    await t.click(550, 420)
    await t.key("Delete")
    await hush(t)
    await t.do("save vampire")
    const again = await until("the whole canvas", () => json(join(to, "Again.vampire")))
    assert.deepEqual([again.pictures, again.canvas.items.map(i => i.src)], [whole.pictures, Object.keys(whole.pictures)])
    assert.doesNotMatch(await says(t), /can’t be found/)
  },

  async opening(s) {
    const { t, name } = await canvas(s, [{ id: "a", text: "Here before" }], { title: "Here before" })
    const picture = await red(t, 200, 100)
    const titles = async () => (await s.list()).map(c => c.title).sort()
    await t.drop(300, 500, picture)
    const { src } = (await has(s, name, all => all.length === 2))[1]

    const swapped = saved("Swapped", { canvas: { title: "Swapped", items: [{ id: "i", kind: "image", src, w: 300, h: 200 }] }, pictures: { [src]: readFileSync(sample).toString("base64") } })
    await t.drop(300, 300, swapped)
    await until("the new canvas", async () => (await t.read())?.title === "Swapped")
    assert.notEqual((await t.read()).items[0].src, src, "a picture has the name of what is in it")
    await until("both pictures", async () => (await s.pictures()).length === 2)
    await t.go(`${s.url}/#${name}`)
    await until("the picture that was there before", async () => await t.pixel(300, 500) === "e03050")

    // A picture that isn't in the file, or isn't one, isn't taken from what this browser has.
    const shows = { items: [{ id: "i", kind: "image", src, w: 300, h: 200 }] }
    for (const [title, pictures] of [["Missing", {}], ["Rubbish", { [src]: "???" }], ["Not a picture", { [src]: btoa("R-invalid-image") }], ["Half", { [src]: readFileSync(picture).subarray(0, 60).toString("base64") }]]) {
      await t.drop(300, 300, saved(title, { canvas: { title, ...shows }, pictures }))
      await until("the new canvas", async () => (await t.read())?.title === title)
      await until("the page to say so", async () => (await says(t)).includes(`“${title}.vampire” was opened, but a picture in it is missing or damaged.`))
      assert.equal((await t.read()).items[0].src, undefined)
      if (title === "Missing") await shots(t, "without-picture")
      await until("it to be kept", async () => (await s.list()).some(c => c.title === title))
      await s.trash(await t.name())
      await until("another canvas", async () => (await t.read())?.title !== title)
      await hush(t)
    }
    assert.equal((await s.pictures()).length, 2)

    // Something in the file has changed since it was saved, and it can be read all the same: a number, a letter that
    // is none any more, or something that is there twice.
    for (const [title, from, to] of [["Far", `"x":123`, `"x":1e999`], ["Letter", "Letter!", Buffer.from([0x4c, 0xff])], ["Doubled", `"text"`, `"text":"Other","text"`]]) {
      const file = saved(title, { canvas: { title, items: [{ id: "i", x: 123, text: `${title}!` }] } }), was = readFileSync(file), at = was.indexOf(from)
      assert(at > 0)
      writeFileSync(file, Buffer.concat([was.subarray(0, at), Buffer.from(to), was.subarray(at + from.length)]))
      await t.drop(300, 300, file)
      await until("the new canvas", async () => (await t.read())?.title === title)
      await until("the page to say so", async () => (await says(t)).includes(`“${title}.vampire” isn’t as Vampire saved it. Look over the canvas it opened.`))
      if (title === "Far") await shots(t, "changed-file")
      await until("it to be kept", async () => (await s.list()).some(c => c.title === title))
      await s.trash(await t.name())
      await until("another canvas", async () => (await t.read())?.title !== title)
      await hush(t)
    }
    await t.go(`${s.url}/#${name}`)
    await until("the canvas that was open before", async () => await t.name() === name)

    // What says other than the canvas would show opens nothing.
    for (const [title, more] of [["Twice", { canvas: { items: [{ id: "i", text: "One" }, { id: "i", text: "Two" }] } }], ["Versionless", { vampire: true }]]) {
      await t.drop(300, 300, saved(title, more))
      await until("the page to say so", async () => (await says(t)).includes(`“${title}.vampire” can’t be opened`))
      assert.equal(await t.name(), name)
    }
    await t.drop(300, 300, broken())
    await until("the page to say so", async () => /“Broken.vampire” can’t be opened/.test(await says(t)))
    await t.drop(300, 300, saved("Newer", { vampire: 2 }))
    await until("the page to say so", async () => /“Newer.vampire” was made by a newer Vampire/.test(await says(t)))
    assert.equal(await t.name(), name)
    assert.deepEqual(await titles(), ["Here before", "Swapped"])

    // Several at once, also over a sheet: each canvas is one more, and a picture goes on the one that is open.
    await t.press("Canvases")
    await t.drop(20, 100, saved("One"), picture, saved("Two"))
    await until("two more", async () => (await titles()).join() === "Here before,One,Swapped,Two")
    await has(s, name, all => all.filter(i => i.src === src).length === 2, "the picture beside them")

    // The page is loaded again the moment a canvas with a large picture is there: the browser asks, or has it all.
    await t.key("Escape")
    t.on = d => { if (d.method === "Page.javascriptDialogOpening") t.send("Page.handleJavaScriptDialog", { accept: false }) }
    const large = saved("Large", { canvas: { title: "Large", items: [{ id: "i", kind: "image", src, w: 300, h: 200 }] }, pictures: { [src]: Buffer.concat([readFileSync(picture), Buffer.alloc(3e7)]).toString("base64") } })
    const reloaded = t.eval(() => new Promise(() => { const look = () => { if (document.title === "Large") location.reload(); else requestAnimationFrame(look) }; look() })).catch(() => {})
    await t.drop(300, 300, large)
    await until("the large canvas with its picture", async () => { const c = await t.read().catch(() => {}); return c?.title === "Large" && (await s.pictures()).includes(c.items[0].src) })
    await Promise.race([reloaded, wait(500)])
    assert.equal((await t.read()).title, "Large")
  },

  // What the page says covers none of the bars, and each message is up long enough, however many there are.
  async said(s) {
    const { t } = await canvas(s)
    const seen = () => t.eval(() => [...document.querySelectorAll("#say p")].map(p => p.textContent))
    const clear = () => t.eval(() => {
      const all = [...document.querySelectorAll("#say p")].map(p => p.getBoundingClientRect())
      const covered = [...document.querySelectorAll("#buttons > *")].filter(b => { const r = b.getBoundingClientRect(); return all.some(p => r.left < p.right && p.left < r.right && r.top < p.bottom && p.top < r.bottom) }).map(b => b.ariaLabel)
      return [covered, all.filter(r => r.top < 0 || r.left < 0 || r.right > innerWidth).length]
    })
    const size = async (w, h) => {
      await t.resize(w, h)
      await until("the page of that size", () => t.eval(w => document.getElementById("canvas").clientWidth === w, w))
      await t.still()
    }
    await t.drop(300, 300, broken())
    await until("the page to say so", async () => (await seen()).length === 1)
    assert.deepEqual(await clear(), [[], 0])
    await shots(t, "said")
    await size(390, 844)
    assert.deepEqual(await clear(), [[], 0], "on a narrow page")
    await shots(t, "said-narrow")
    await size(1600, 900)
    await hush(t)

    // Each file that has something to say about it says it, beside the others or after them.
    const all = ["1st", "2nd", "3rd", "4th", "5th"], about = title => `“${title}.vampire” isn’t as Vampire saved it. Look over the canvas it opened.`
    const next = () => t.eval(() => document.querySelector("#say p").click())
    await t.drop(300, 300, ...all.map(title => changed(title)))
    await until("three at once", async () => (await seen()).join() === all.slice(0, 3).map(about).join())
    await until("them to be there", () => t.eval(() => [...document.querySelectorAll("#say p")].every(p => getComputedStyle(p).opacity === "1")))
    await shots(t, "said-three")
    await next()
    await until("the next in its place", async () => (await seen()).join() === all.slice(1, 4).map(about).join())
    await size(568, 320)
    for (const title of all.slice(1)) {
      await until(title, async () => (await seen())[0] === about(title))
      assert.deepEqual(await clear(), [[], 0], `${title} on a low page`)
      await next()
    }
    const lacks = title => changed(title, { canvas: { title, items: [{ id: "i", text: title }, { id: "p", kind: "image", src: "gone.png", w: 50, h: 50 }] } })
    const long = [`hi”${"W".repeat(200)}1`, `${"W".repeat(210)}2`].map(title => changed(title, { canvas: { items: [{ id: "i", text: "Long" }, { id: "p", kind: "image", src: "gone.png", w: 50, h: 50 }] } }))
    for (const [w, h] of [[568, 320], [480, 270], [320, 350]]) {
      await size(w, h)
      await t.drop(50, 100, ...long, lacks("Low"))
      for (const title of [`hi"W{13}…W+1.vampire`, "W{16}…W+2.vampire", "Low.vampire"]) {
        await until(title, async () => new RegExp(`^“${title}” isn’t as.*missing or damaged`).test((await seen())[0]))
        assert.deepEqual(await clear(), [[], 0], `${title} at ${w} × ${h}`)
        if (title[0] === "h") await shots(t, `said-${w}`)
        await next()
      }
    }
    // One that is higher than its place can be read to its end.
    await size(320, 270)
    await t.drop(50, 100, long[0])
    const at = await t.middle("#say p"), lower = await t.eval(() => { const p = document.querySelector("#say p"); return p.scrollHeight - p.clientHeight })
    assert.ok(lower > 10, `${lower} more pixels`)
    await t.wheel(...at, 0, 300)
    await until("its end", () => t.eval(lower => document.querySelector("#say p").scrollTop >= lower - 1, lower), 3000)
    await next()
    // One that is as long as it can be covers nothing either.
    await t.do(`title ${"W".repeat(98)}”${"W".repeat(99)}`)
    await t.do("trash")
    await until("the page to say so", async () => /was moved to the trash/.test((await seen())[0]))
    assert.deepEqual(await clear(), [[], 0], "one that is too long")
    await hush(t)

    // What is said while nobody sees the page is there for as long once somebody does.
    const hidden = on => t.eval(on => { Object.defineProperty(document, "hidden", { value: on, configurable: true }) }, on)
    await hidden(true)
    await t.drop(50, 100, broken())
    await until("the page to say so", async () => (await seen()).length === 1)
    await wait(4000)
    await hidden(false)
    await wait(4000)
    assert.equal((await seen()).length, 1)
    await until("it to be gone", async () => (await seen()).length === 0)
  },

  async trash(s) {
    const { t, name: kept } = await canvas(s, [], { title: "Kept" })
    const picture = await red(t, 200, 100)
    await t.drop(300, 500, picture)
    const [{ src }] = await has(s, kept, all => all.length === 1)
    const [old, worn] = [await s.make("Old"), await s.make("Worn")]
    for (const name of [old, worn]) await s.post(name, put({ id: "p", kind: "image", src }), put({ id: "t", text: "Words" }))
    const u = await s.tab(old)
    await u.drop(300, 500, sample)
    await has(s, old, all => all.length === 3)
    assert.equal((await s.pictures()).length, 2)

    await t.press("Canvases")
    await t.press("What to do with Old")
    await t.press("Trash")
    await t.press("Move")
    await until("the other page to leave it", async () => await u.name() !== old && /“Old” was moved to the trash/.test(await says(u)))
    await t.press("Trash, 1")
    await t.press("Bring back Old")
    await until("the canvas to be back", async () => await t.name() === old && (await t.read())?.items.length === 3)
    assert.deepEqual((await s.list()).map(c => c.title).sort(), ["Kept", "Old", "Worn"])

    // A page that wasn't told has it open until it is gone for good.
    await u.go(`${s.url}/#${old}`)
    await t.go(`${s.url}/#${kept}`)
    await s.trash(old, true, Date.now() - 9e6)
    await s.trash(worn, true)
    await t.press("Canvases")
    await t.press("Trash, 2")
    await shots(t, "trash")
    await t.press("Empty the trash")
    await shots(t, "trash-question")
    assert.equal((await s.log(old)).length > 0 && await u.name(), old)
    // Another page throws one away after the person was asked, and has another one out of the trash for a while. That
    // is no reason for anything to move under what the person is about to press.
    const late = await s.make("Late"), v = await s.tab(kept), at = await t.button("Delete")
    await until("the list to have it", async () => (await s.list()).length === 2)
    await s.trash(late)
    await v.press("Canvases")
    await v.press("Trash, 3")
    await v.press("Bring back Worn")
    await until("the canvas to be back", async () => await v.name() === worn && (await v.read())?.items.length === 2)
    await box(v, 200)
    await v.do("trash")
    await until("the page to leave it", async () => await v.name() !== worn)
    await v.close()
    await wait(300)
    assert.deepEqual(await t.button("Delete"), at)
    await t.click(...at)
    await until("the other page to leave it", async () => await u.name() !== old)
    assert.deepEqual([(await s.list()).map(c => c.title), await s.log(old), (await s.log(worn)).length, (await s.log(late)).length], [["Kept"], [], 3, 1])
    await until("only those in the trash", async () => /^Trash, 2$/m.test(await says(t)))
    await t.press("Empty the trash")
    await t.press("Delete")
    await until("the trash to be gone", async () => !/^Trash/m.test(await says(t)))
    await u.go(`${s.url}/#${old}`)
    await until("the page to say so", async () => /There is no canvas called/.test(await says(u)))
    // The picture that nothing shows any more is there until this is the only page.
    assert.equal((await s.pictures()).length, 2)
    await u.close()
    await t.key("Escape")
    await box(t, 200)
    await until("only the other picture", async () => (await s.pictures()).join() === src)
  },

  async lights(s) {
    const items = [{ id: "a", fill: "soft", hue: "blue", text: "Rectangle" }, { id: "b", kind: "card", x: 500, h: undefined, text: "Card\nbody" }, { id: "n", kind: "note", x: 800, w: 160, h: 140, text: "Note" }, { id: "w", kind: "arrow", x: undefined, y: undefined, w: undefined, h: undefined, from: "a", to: "b" }]
    const { t, name } = await canvas(s, items, { dark: true })
    const dark = await t.pixel(100, 600)
    assert(parseInt(dark, 16) < 0x404040)
    await t.click(300, 260)
    await t.still()
    await shots(t, "night")
    await t.light(false)
    await until("the system's light", async () => await t.pixel(100, 600) !== dark)
    await t.still()
    await shots(t, "day")
    await t.do("dark")
    await until("the dark that was chosen", async () => await t.pixel(100, 600) === dark)
    await t.send("Page.navigate", { url: "about:blank" })
    await t.go(`${s.url}/#${name}`)
    assert.equal(await t.pixel(100, 600), dark, "it stays chosen")
    await t.resize(480, 700, 1)
    await until("the new size", () => t.eval(() => document.getElementById("canvas").width === 480))
    await t.still()
    await shots(t, "narrow")
    await t.resize(1920, 1080, 2)
    await until("the new size", () => t.eval(() => document.getElementById("canvas").width === 3840))
    await t.still()
    await shots(t, "wide")
  },

  async trouble(s, b) {
    const t = await tab(b)
    await t.send("Network.setBlockedURLs", { urls: ["*canvas.wasm"] })
    await t.send("Page.navigate", { url: s.url })
    await until("a plain message", () => t.eval(() => document.getElementById("fail")?.textContent.includes("couldn’t start")))
    const corner = await t.shot([-240, -60, 1, 1])
    assert.equal(await t.eval(async png => {
      const g = new OffscreenCanvas(1, 1).getContext("2d")
      g.drawImage(await createImageBitmap(new Blob([Uint8Array.from(atob(png), c => c.charCodeAt())])), 0, 0)
      return [...g.getImageData(0, 0, 1, 1).data].join()
    }, corner.toString("base64")), "246,245,242,255", "the ground is there before anything is drawn")
    await shots(t, "failed")
    // Where the address is neither `https` nor the person's own computer, a browser doesn't give the page all it needs.
    const far = await tab(await browse("--host-resolver-rules=MAP vampire.test 127.0.0.1"))
    await far.send("Page.navigate", { url: s.url.replace(/\/\/[^:/]+/, "//vampire.test") })
    await until("a plain message", () => far.eval(() => /begins with https/.test(document.getElementById("fail")?.textContent)))
    assert.deepEqual(far.errors, [])
  },
}

/** Items of every kind in sight, 300 of them. */
const crowd = () => Array.from({ length: 300 }, (_, i) => {
  const at = { id: `i${i}`, x: 10 + i % 20 * 67, y: 10 + Math.floor(i / 20) * 53 }
  if (i % 5 === 1) return { ...at, w: 60, h: 44, fill: "soft", hue: "blue", text: "Box", size: 12 }
  if (i % 5 === 2) return { ...at, kind: "note", w: 58, h: 44, text: "Note", size: 12 }
  if (i % 5 === 3 && i > 3) return { id: at.id, kind: "arrow", x: undefined, y: undefined, w: undefined, h: undefined, from: `i${i - 1}`, to: `i${i - 3}` }
  if (i % 5 === 4) return { ...at, kind: "ink", w: undefined, h: undefined, pts: Array.from({ length: 24 }, (_, k) => [k * 2.5, Math.round(20 + 14 * Math.sin(k)), 0.5]).flat() }
  return { ...at, kind: "card", w: 62, h: undefined, text: "Card\nsays", size: 9 }
})

/** Times what the page does in Blood, and in the browser for it, from the outside. */
const clock = `{
  const make = WebAssembly.instantiate
  window.spent = []
  WebAssembly.instantiate = async (...given) => {
    const { instance } = await make(...given), exports = { ...instance.exports }
    let told = 0
    for (const name of ["canvas_tell", "canvas_frame"]) exports[name] = (...a) => {
      const from = performance.now()
      try { return instance.exports[name](...a) } finally {
        const ms = performance.now() - from
        if (name === "canvas_tell") told += ms
        else { window.spent.push([told, ms, from]); told = 0 }
      }
    }
    return { instance: { exports } }
  }
}`

async function speed(s, b) {
  const t = await tab(b, undefined, { w: 1360, h: 820, at: [0, 0] })
  s.tabs.push(t)
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: clock })
  const name = await s.make("Many")
  await s.post(name, ...crowd().map(put))
  await s.raw.eval(name => localStorage.setItem(`view/${name}`, "0 0 1"), name)
  const from = Date.now()
  await t.go(`${s.url}/#${name}`)
  console.log(`  open, with 300 items: ${Date.now() - from} ms`)
  await wait(500)
  await shots(t, "crowd")
  assert.equal((await s.items(name)).length, 300)
  const rows = {}
  const time = async (what, run) => {
    await t.eval(() => { window.spent.length = 0 })
    await run()
    const all = (await t.eval(() => window.spent)).slice(3)
    const sorted = all.map(([a, b]) => a + b).sort((x, y) => x - y)
    const pick = p => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]
    const gaps = all.slice(1).map((x, i) => x[2] - all[i][2]).sort((x, y) => x - y)
    rows[what] = pick(0.5)
    console.log(`  ${what.padEnd(28)} median ${pick(0.5).toFixed(2)} ms, 95 % ${pick(0.95).toFixed(2)} ms, ${all.length} frames, ${gaps[gaps.length >> 1]?.toFixed(1)} ms apart`)
  }
  const wave = async (x, y, w, h, n = 90) => { for (let i = 1; i <= n; i++) await t.move(x + w * i / n, y + h * Math.sin(i / 9), 0, 1) }
  console.log("  one step, from the event to the pixels in the browser's hands, 300 items, 2720 x 1640:")
  await t.move(507, 350)
  await t.down()
  await time("dragging an item", () => wave(507, 350, 500, 60))
  await t.up()
  await t.key("z", META)
  await t.key("Escape")
  await t.key("p")
  await t.move(300, 400)
  await t.down()
  await time("drawing a stroke", () => wave(300, 400, 1000, 60))
  await t.up()
  await t.key("v")
  await s.post(name, put({ id: "log", kind: "card", x: 500, y: 300, h: undefined, text: "Log" }))
  await until("the card to be open", async () => { await t.double(600, 324); return t.eval(() => document.activeElement.id === "card") })
  const log = Array.from({ length: 6000 }, (_, i) => i % 7 ? `line ${i} of a log` : "").join("\n")
  const [held, back] = await t.eval(log => {
    const card = document.activeElement, clipboardData = new DataTransfer()
    clipboardData.setData("text/plain", log)
    const paste = () => {
      const from = performance.now()
      getSelection().collapse(card.firstChild.firstChild, 2)
      card.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }))
      return performance.now() - from
    }
    paste()
    for (let i = 0; i < 2; i++) document.execCommand("undo")
    const back = card.textContent
    return [paste(), back]
  }, log)
  assert.equal(back, "Log", "a paste can be undone while typing")
  await t.key("Escape")
  await until("all that was pasted", async () => (await s.items(name)).find(i => i.id === "log").text === `Lo${log}g`)
  console.log(`  6,000 lines pasted in a card: ${held.toFixed(0)} ms`)
  await s.post(name, { op: "del", id: "log" })
  await time("panning", async () => { for (let i = 0; i < 60; i++) await t.wheel(680, 400, i % 20 < 10 ? 9 : -9, 7) })
  await time("zooming, a whole new frame", async () => { for (let i = 0; i < 60; i++) await t.wheel(680, 400, 0, i % 20 < 10 ? 12 : -12, META) })
  await wait(600)
  await t.eval(() => { window.spent.length = 0 })
  await wait(700)
  assert.equal(await t.eval(() => window.spent.length), 0, "nothing runs while nothing happens")
  for (const what of ["dragging an item", "drawing a stroke", "panning"]) assert(rows[what] < 6, `${what} takes ${rows[what]} ms`)
  assert(rows["zooming, a whole new frame"] < 20)
  assert(held < 1000, `pasting takes ${held} ms`)
}

const began = Date.now()
let failed = 0
const run = async (name, part, b) => {
  const from = Date.now()
  try {
    const s = await site(b)
    await part(s, b)
    assert.deepEqual(s.tabs.flatMap(t => t.errors), [], "errors in the console")
    console.log(`ok   ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
  } catch (e) {
    failed++
    console.log(`FAIL ${name}: ${e.stack}`)
  }
}
try {
  const b = await browse()
  const wanted = name => !only.length || only.includes(name)
  await Promise.all(Object.entries(parts).filter(([name]) => wanted(name)).map(([name, part]) => run(name, part, b)))
  if (wanted("speed")) await run("speed", speed, await browse())
} finally { await tidy() }
console.log(`${failed ? `${failed} failed` : "all well"} in ${((Date.now() - began) / 1000).toFixed(1)} s; pictures in ${out}`)
process.exit(failed ? 1 : 0)
