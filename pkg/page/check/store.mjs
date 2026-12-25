// What web/store.js keeps, and what it tells the page, in a real browser. In place of the page there is one
// that only notes what it is told, so this needs no more of the build than that there is one.
//   node store.mjs
import assert from "node:assert/strict"
import { browse, serve, tab, tidy, until, wait } from "./chrome.mjs"

const b = await browse()

/** A tab with the store in it. `heard` has what the page was told, by name. */
async function open(url) {
  const t = await tab(b)
  const go = async to => {
    await t.send("Page.navigate", { url: to })
    await until("the tab", () => t.eval(to => location.href === to && document.readyState === "complete", to).catch(() => false))
  }
  await go(`${url}/icon.svg`)
  t.keeps = await t.eval(async () => {
    window.heard = []
    window.fail = why => heard.push({ Fail: { why } })
    const memory = new WebAssembly.Memory({ initial: 1000 }), { open, words } = await import("/wasm.js")
    let end = 16
    open({
      exports: {
        memory, __wasm_call_ctors() {}, canvas_open: () => 1,
        blood_alloc: n => (end += Math.ceil(n / 16) * 16) - Math.ceil(n / 16) * 16,
        blood_free: () => { end = 16 },
        canvas_tell: (_, at, n) => {
          const said = JSON.parse(words(at, n))
          heard.push(said.at ? { [said]: true } : said)
        },
        canvas_read: (_, c, cn, there, sure, n, b, bn, l, ln) => { heard.push({ Read: { canvas: words(c, cn), there, sure, n, board: words(b, bn), log: words(l, ln) } }) }
      }
    })
    window.store = await import("/store.js")
    store.tabs.onmessage = e => { if (e.data.canvas) heard.push({ Others: e.data }); else store.hear(e.data) }
    const keeps = await store.open()
    window.entry = (canvas, ...keys) => ({ canvas, title: canvas.toUpperCase(), changed: 1, items: 1, heard: 0, again: false, entries: keys.map(key => ({ key, text: `{"key":"${key}"}` })) })
    /** One entry that names pictures. */
    window.names = (canvas, key, ...srcs) => ({ ...entry(canvas), entries: [{ key, text: JSON.stringify({ key, ops: srcs.map(src => ({ src })) }) }] })
    /** What the page sees in the trash: which time it was thrown away, by name. */
    window.trashed = async () => {
      await store.list()
      return Object.fromEntries(heard.findLast(h => h.Canvases).Canvases.trashed.map(c => [c.row.name, c.id]))
    }
    /** Throw a canvas away and delete it for good. */
    window.empty = async canvas => {
      store.trash(canvas, true)
      store.empty_trash([(await trashed())[canvas]])
      await store.list()
    }
    /** All that is in a part of the database. */
    window.look = name => new Promise(yes => {
      indexedDB.open("vampire").onsuccess = ({ target: { result: db } }) => {
        db.transaction(name).objectStore(name).getAllKeys().onsuccess = e => {
          db.close()
          yes(e.target.result)
        }
      }
    })
    window.chance = n => {
      const out = new Uint8Array(n)
      for (let i = 0; i < n; i += 65536) crypto.getRandomValues(out.subarray(i, i + 65536))
      return out
    }
    return keeps
  })
  /** Do something, and wait for the first thing of this name the page is told then. */
  t.get = async (name, does, ...args) => {
    await t.eval(() => { heard.length = 0 })
    await t.eval(does, ...args)
    return until(name, () => t.eval(name => heard.find(h => name in h)?.[name], name))
  }
  t.read = (canvas, after = -1) => t.get("Read", (canvas, after) => { store.read(canvas, after) }, canvas, after)
  t.keys = async canvas => [...(await t.read(canvas)).log.matchAll(/^\d+ {"key":"(.*?)"/gm)].map(m => m[1])
  t.list = async () => { const { all, trashed } = await t.get("Canvases", () => { store.list() }); return [all, trashed.map(c => c.row)].map(l => l.map(c => c.name)) }
  return t
}

const parts = {
  async list(url) {
    const t = await open(url)
    assert.equal(t.keeps, true)
    assert.deepEqual(await t.list(), [[], []])
    const make = (name, changed) => t.get("Stirred", (name, changed) => store.append({ canvas: name, title: `The ${name}`, changed, items: 2, heard: 0, again: false, entries: [] }), name, changed)
    for (const [i, name] of ["one", "three", "shelf", "two"].entries()) await make(name, [10, 30, 40, 20][i])
    assert.deepEqual((await t.get("Canvases", () => { store.list() })).all, [["three", 30], ["two", 20], ["one", 10]].map(([name, changed]) => ({ name, title: `The ${name}`, changed, items: 2, sure: true })))
    const trash = (name, on) => t.get("Stirred", (name, on) => store.trash(name, on), name, on)
    assert.deepEqual(await trash("two", true), { canvas: "two", pictured: false })
    await wait(5)
    await trash("one", true)
    assert.deepEqual(await t.list(), [["three"], ["one", "two"]])
    // One in the trash can be read, for what was done on it goes there with it.
    await t.get("Stirred", () => store.append(entry("two", "k")))
    assert.deepEqual(await t.read("two"), { canvas: "two", there: 2, sure: 1, n: 0, board: "", log: `1 {"key":"k"}` })
    assert.equal((await t.read("nowhere")).there, 0)
    await trash("two", false)
    assert.deepEqual(await t.list(), [["three", "two"], ["one"]])
    // What is asked for in the same go, before it is through, counts.
    assert.equal((await t.get("Read", () => { store.append(entry("new", "new k")); store.read("new", -1) })).log, `2 {"key":"new k"}`)
  },

  // The row is of whoever wrote last. It is sure only if that page had heard all there was.
  async rows(url) {
    const [t, u] = [await open(url), await open(url)]
    const row = async (t, does, ...args) => {
      await t.get("Stirred", does, ...args)
      const [a] = (await u.get("Canvases", () => { store.list() })).all
      return [a.title, a.sure, (await u.read("a")).sure]
    }
    const append = (t, title, heard, ...keys) => row(t, (title, heard, ...keys) => store.append({ ...entry("a", ...keys), title, heard }), title, heard, ...keys)
    assert.deepEqual(await append(t, "one", 0, "k1", "k2"), ["one", true, 1])
    assert.deepEqual(await append(u, "none", 0, "k3"), ["none", false, 0])
    assert.deepEqual(await append(t, "two", 2), ["two", false, 0])
    assert.deepEqual(await append(t, "three", 3), ["three", true, 1])
    // What a page left is of what it knew then.
    assert.deepEqual(await row(t, () => {
      localStorage.setItem("left/1-a", JSON.stringify([{ ...entry("a", "k4"), row: { title: "left", changed: 1, items: 1 }, heard: 2 }]))
      store.append(entry("b", "k5"))
    }), ["left", false, 0])
  },

  // Two tabs write as fast as they can. Both read the same, and reading on from the last entry misses none.
  async order(url) {
    const [t, u] = [await open(url), await open(url)], went = []
    const write = (t, who) => t.eval(async who => { for (let i = 0; i < 150; i++) { store.append(entry(i % 5 ? "a" : "b", `${who}${i}`)); if (i % 3) await new Promise(r => setTimeout(r)) } }, who)
    let writing = true
    const all = Promise.all([write(t, "t"), write(u, "u")]).then(() => { writing = false })
    for (let after = 0, last = false; !last;) {
      last = !writing
      const { log } = await u.read("a", after)
      if (log) went.push(...log.split("\n"))
      after = parseInt(went.at(-1) ?? 0)
    }
    await all
    const whole = (await t.read("a")).log.split("\n")
    assert.deepEqual(went, whole)
    assert.deepEqual((await u.read("a")).log.split("\n"), whole)
    const keys = await t.keys("a"), of = who => Array.from({ length: 150 }, (_, i) => i).filter(i => i % 5).map(i => `${who}${i}`)
    for (const who of ["t", "u"]) assert.deepEqual(keys.filter(k => k[0] === who), of(who))
    assert(keys.findIndex(k => k[0] === "u") < keys.findLastIndex(k => k[0] === "t") && keys.findIndex(k => k[0] === "t") < keys.findLastIndex(k => k[0] === "u"), "they wrote at the same time")
  },

  async board(url) {
    const t = await open(url)
    await t.get("Stirred", () => store.append(entry("a", "k1", "k2", "k3")))
    await t.eval(() => { store.board("a", 1, "older"); store.board("a", 2, "the board\nafter two") })
    assert.deepEqual(await t.read("a"), { canvas: "a", there: 1, sure: 1, n: 2, board: "the board\nafter two", log: `3 {"key":"k3"}` })
    assert.deepEqual(await t.read("a", 1), { canvas: "a", there: 1, sure: 1, n: 0, board: "", log: `2 {"key":"k2"}\n3 {"key":"k3"}` })
    assert.equal((await t.read("a", 3)).log, "")
  },

  // All of one go or nothing, and what comes after an append that fails doesn't get ahead of it.
  async room(url) {
    const [t, u] = [await open(url), await open(url)], room = quotaSize => t.send("Storage.overrideQuotaForOrigin", { origin: url, quotaSize })
    // Once Chrome has found that there is much room, it doesn't look again for a while.
    await room(5e6)
    await t.get("Stirred", () => store.append(entry("a", "k0")))
    const told = await t.eval(async () => {
      heard.length = 0
      let much = ""
      while (much.length < 1e7) much += crypto.getRandomValues(new Uint32Array(16384)).join("")
      store.append({ ...entry("a"), entries: [{ key: "k1", text: much }] })
      store.append(entry("b", "k2"))
      await new Promise(r => setTimeout(r))
      store.append(entry("a", "k3"))
      store.append(entry("c", "k4"))
      while (heard.length < 3) await new Promise(r => setTimeout(r, 10))
      return heard
    })
    assert.deepEqual(told, [{ Unkept: { canvas: "a" } }, { Unkept: { canvas: "b" } }, { Stirred: { canvas: "c", pictured: false } }])
    assert.equal(await t.eval(() => store.can_leave()), false)
    await t.get("Stirred", () => { store.append(entry("a", "k5")); store.append(entry("c", "k6")) })
    assert.deepEqual([await u.keys("a"), await u.keys("b"), await u.keys("c")], [["k0"], [], ["k4", "k6"]])
    // Throwing a canvas away and emptying the trash need none, whatever waits for room.
    assert.deepEqual(await t.get("Unkept", () => {
      store.own("much.png", chance(1e7))
      store.append(names("c", "k9", "much.png"))
    }), { canvas: "c" })
    await t.eval(() => empty("c"))
    assert.deepEqual(await t.list(), [["a"], []])
    // A row alone that couldn't be kept is no loss, and nothing waits for it.
    assert.deepEqual(await u.get("Unkept", () => store.append({ ...entry("d"), title: Array.from(chance(5e6)).join("") })), { canvas: "d" })
    assert.equal(await u.eval(() => store.can_leave()), true)

    await room()
    await u.get("Stirred", () => store.append(entry("d", "k8")))
    assert.deepEqual(await t.keys("d"), ["k8"])
    assert.deepEqual(await t.get("Stirred", () => store.append({ ...entry("a", "k0", "k1", "k3", "k5"), again: true })), { canvas: "a", pictured: false })
    await t.get("Stirred", () => store.append(entry("a", "k7")))
    assert.deepEqual(await u.keys("a"), ["k0", "k1", "k3", "k5", "k7"])
    await t.get("Stirred", () => store.append({ ...entry("b", "k2"), again: true }))
    // What waited for a canvas waits no more once it is found to be deleted for good.
    assert.equal(await t.eval(() => store.can_leave()), false)
    await t.read("c", 1)
    assert.equal(await t.eval(() => store.can_leave()), true)
  },

  // A picture is there for every tab once an entry is that names it, or another tab asks for it, and for its own at once.
  async pictures(url) {
    const [t, u] = [await open(url), await open(url)]
    const bytes = t => t.eval(async () => { const f = await store.find("p.png"); return f ? [...new Uint8Array(await f.arrayBuffer())] : null })
    await t.eval(() => { store.own("p.png", Uint8Array.of(1, 2, 3)) })
    assert.deepEqual(await bytes(t), [1, 2, 3])
    // A page that goes can't leave a picture to the others.
    assert.deepEqual(await t.get("Stirred", () => store.append(entry("a", "k0"))), { canvas: "a", pictured: false })
    const can = await t.eval(() => [store.can_leave(), store.append(names("a", "k", "p.png")), store.can_leave()])
    assert.deepEqual([can[0], can[2]], [true, false])
    await until("the picture to be through", () => t.eval(() => store.can_leave()))
    assert.deepEqual([await bytes(t), await bytes(u)], [[1, 2, 3], [1, 2, 3]])
  },

  // Pictures that no canvas names any more are there as long as another page is, which may still have something to
  // keep with them. The last page takes them out, and has them from then on.
  async waiting(url) {
    const [t, u] = [await open(url), await open(url)], room = (t, quotaSize) => t.send("Storage.overrideQuotaForOrigin", { origin: url, quotaSize })
    const kept = async t => (await t.eval(() => look("pictures"))).map(src => src[0]).join("")
    const has = (t, src) => t.eval(async src => !!await store.find(src), src)
    const own = (t, ...all) => t.eval(all => { for (const src of all) store.own(src, Uint8Array.of(1, 2, 3)) }, all)
    const add = (t, canvas, key, ...srcs) => t.get("Stirred", (...all) => store.append(names(...all)), canvas, key, ...srcs)
    const again = (t, canvas, key, ...srcs) => t.get("Stirred", (...all) => store.append({ ...names(...all), again: true }), canvas, key, ...srcs)
    const empty = (t, canvas) => t.eval(canvas => window.empty(canvas), canvas)
    const fails = (t, canvas, key, ...srcs) => t.get("Unkept", (canvas, key, srcs) => {
      const all = names(canvas, key, ...srcs)
      store.append({ ...all, entries: [...all.entries, { key: "much", text: Array.from(chance(8e6)).join("") }] })
    }, canvas, key, srcs)
    for (const x of [t, u]) await room(x, 1e7)

    // A new one that finds no room with what names it is pasted on another page, which gets it from the first. Its
    // canvas is deleted before the other page can keep what was pasted.
    await add(u, "b", "k0")
    await own(t, "p.png")
    assert.deepEqual([await fails(t, "a", "k1", "p.png"), await fails(u, "b", "k2", "p.png")], [{ canvas: "a" }, { canvas: "b" }])
    assert.deepEqual([await kept(t), await again(t, "a", "k1", "p.png"), await kept(t)], ["", { canvas: "a", pictured: true }, "p"])
    const w = await open(url)
    await empty(w, "a")
    assert.deepEqual([await again(u, "b", "k2", "p.png"), await kept(u)], [{ canvas: "b", pictured: false }, "p"])

    // Its own file comes after something that named it in vain, with room and without.
    await add(u, "b", "k3", "late.png")
    await own(u, "late.png")
    assert.deepEqual([await fails(u, "b", "k4", "late.png"), await kept(t)], [{ canvas: "b" }, "p"])
    assert.deepEqual([await again(u, "b", "k4", "late.png"), await kept(t)], [{ canvas: "b", pictured: true }, "lp"])

    // The last page takes out what nothing names, and what it does with that afterwards is kept as ever.
    await own(t, "q.png", "r.png")
    await add(t, "c", "k5", "q.png", "r.png")
    await empty(w, "c")
    let nth = 0
    const goes = (what, t, all) => until(what, async () => { await add(t, "z", `z${nth++}`); return await kept(t) === all })
    await add(u, "z", "z")
    assert.equal(await kept(u), "lpqr")
    for (const x of [t, w]) await x.close()
    await goes("those that nothing names to go", u, "lp")
    assert.deepEqual([await has(u, "q.png"), await add(u, "b", "k7", "q.png"), await kept(u)], [true, { canvas: "b", pictured: true }, "lpq"])
    // Another page empties the trash and is gone, and this one has done it before.
    const x = await open(url)
    await empty(x, "b")
    assert.equal(await kept(x), "lpq")
    await x.close()
    await goes("the others to go as well", u, "")
    assert.deepEqual(await u.eval(() => Object.keys(localStorage).sort()), ["gone/a", "gone/b", "gone/c"])

    // One that was only for a canvas that is gone doesn't come back, and nobody is asked because of it.
    const y = await open(url)
    await add(u, "e", "k8")
    await own(u, "gone.png")
    assert.deepEqual(await fails(u, "e", "k9", "gone.png"), { canvas: "e" })
    await empty(y, "e")
    assert.deepEqual([await add(u, "d", "k10"), await kept(y), await u.eval(() => store.can_leave())], [{ canvas: "d", pictured: false }, "", false])
    await u.read("e", 1)
    assert.equal(await u.eval(() => store.can_leave()), true)

    // One that only another page has goes in together with what names it. One that nobody has is waited for by nobody, and
    // every page is told, but not of one that has no name since it was missing in a file.
    const log = () => u.eval(async () => (await look("log")).length), done = () => u.eval(() => store.can_leave()), before = await log()
    const blank = (t = u) => t.eval(() => heard.some(h => h.Blank))
    await own(y, "far.png")
    await add(u, "d", "k11", "far.png", "")
    assert.deepEqual([await kept(y), await blank(), await blank(y)], ["f", false, false])
    await add(u, "d", "k12", "nowhere.png")
    assert.deepEqual([await log(), await has(u, "nowhere.png"), await blank(), await done()], [before + 2, false, true, true])
    await until("the other page to be told", () => blank(y))

    // Nothing is kept without it while that page is busy, but all else can be read. Another that hasn't got it isn't asked
    // without a pause.
    await own(y, "busy.png")
    const idle = await open(url)
    await idle.eval(() => {
      window.asked = 0
      store.tabs.addEventListener("message", e => { if (e.data.wants) asked++ })
    })
    const busy = y.eval(() => { for (const end = Date.now() + 1500; Date.now() < end;); })
    assert.equal(await u.eval(() => { store.append(names("d", "k13", "busy.png")); return store.can_leave() }), false)
    assert.equal((await u.read("z")).there, 1)
    assert.deepEqual([await log(), await done()], [before + 2, false])
    await busy
    await until("the picture", async () => await kept(u) === "bf")
    assert.deepEqual([await log(), await done()], [before + 3, true])
    const often = await idle.eval(() => asked)
    assert(often > 0 && often < 6, `it was asked ${often} times`)
    await idle.close()

    // That page can go once this one has it. It is kept as soon as there is room, with what names it.
    await y.eval(() => { store.own("only.png", chance(12e6)) })
    assert.deepEqual(await u.get("Unkept", () => { store.append(names("d", "k14", "only.png")) }), { canvas: "d" })
    await y.close()
    assert.deepEqual([await has(u, "only.png"), await kept(u), await log(), await done()], [true, "bf", before + 3, false])
    await room(u, 1e8)
    assert.deepEqual([await again(u, "d", "k14", "only.png"), await kept(u), await done()], [{ canvas: "d", pictured: true }, "bfo", true])

    // What a page left waits for room, with a picture that only another has. Neither goes without a question until it is in.
    const x2 = await open(url)
    await own(x2, "two.png")
    for (const x of [u, x2]) await x.eval(() => {
      const { put } = IDBObjectStore.prototype
      IDBObjectStore.prototype.put = function (x, ...at) { return x instanceof Blob && !window.roomy ? this.transaction.abort() : put.call(this, x, ...at) }
      heard.length = 0
    })
    await x2.eval(() => { localStorage.setItem("left/1-x", JSON.stringify([{ ...names("d", "k16", "two.png"), row: { title: "D", changed: 1, items: 1 } }])) })
    assert.deepEqual(await until("no room for it", () => u.eval(() => heard.find(h => h.Waits)?.Waits)), { on: true })
    assert.deepEqual([await done(), await x2.eval(() => store.can_leave())], [false, false])
    await x2.close()
    await u.eval(() => { window.roomy = true })
    await add(u, "d", "k17")
    assert.deepEqual([await kept(u), (await u.keys("d")).slice(-2), await done(), await blank()], ["bfot", ["k16", "k17"], true, false])

    // A page that is there and says nothing isn't waited for without end.
    const v = await open(url)
    await v.eval(() => { store.tabs.onmessage = undefined })
    await u.eval(() => { store.append(names("d", "k15", "asleep.png")) })
    await wait(700)
    assert.deepEqual([await log(), await done()], [before + 6, false])
    await u.eval(() => { const { now } = performance; performance.now = () => now.call(performance) + 1e4 })
    await until("the end of that", done)
    assert.deepEqual([await log(), await blank()], [before + 7, true])
  },

  // What is in the trash is deleted whole, with the pictures that nothing else names, and nothing brings back
  // a part of it.
  async empty(url) {
    const t = await open(url), all = ["a.png", "both.png", "left.png"]
    const stay = await t.eval(async all => {
      const leave = (nth, ...all) => localStorage.setItem(`left/${nth}`, JSON.stringify(all.map(c => ({ ...c, row: { title: "", changed: 1, items: 1 } }))))
      Date.now = () => 1e12
      for (const src of all) store.own(src, Uint8Array.of(1))
      store.append(names("a", "k1", ...all))
      store.append(names("b", "k2", "both.png"))
      store.board("a", 1, "a board")
      store.append(entry("c", "k3"))
      store.append(entry("d", "k7"))
      for (const canvas of ["a", "b", "d"]) {
        store.trash(canvas, true)
        localStorage.setItem(`view/${canvas}`, "a view")
      }
      const seen = Object.values(await trashed())
      // Another page brings these back meanwhile, and throws one away once more. The clock says the same again.
      for (const canvas of ["b", "d"]) store.trash(canvas, false)
      store.trash("d", true)
      await store.list()
      leave(1, names("a", "k0"), names("c", "k4", "left.png"))
      leave(2, names("a", "k8"))
      // Without room to remember what was deleted, nothing is.
      const much = ["x".repeat(1e6), "x".repeat(1e3), "x"]
      for (const [i, some] of much.entries()) try { for (let k = 0; ; k++) localStorage.setItem(`much ${i} ${k}`, some) } catch {}
      heard.length = 0
      store.empty_trash(seen)
      await store.list()
      window.refused = [heard.some(h => h.Trouble), heard.findLast(h => h.Canvases).Canvases.trashed.length, (await look("log")).length]
      for (const name of Object.keys(localStorage)) if (name.startsWith("much ")) localStorage.removeItem(name)
      store.empty_trash(seen)
      await store.list()
      const stay = Object.keys(localStorage)
      store.append(entry("a", "k5"))
      store.board("a", 1, "a board")
      store.trash("a", true)
      return stay
    }, all)
    assert.deepEqual(await t.eval(() => refused), [true, 2, 4], "nothing is deleted when that can't be remembered")
    assert.deepEqual(stay.filter(name => name !== "litter").sort(), ["gone/a", "left/1", "view/b", "view/d"], "nothing waits for a canvas that is gone, and nobody was on it")
    assert.deepEqual((await t.list()).map(l => l.sort()), [["b", "c"], ["d"]])
    await until("nothing to be left to do", () => t.eval(() => !localStorage.getItem("litter")))
    const u = await open(url)
    await u.get("Stirred", () => store.append(entry("a", "k6")))
    assert.deepEqual(await u.eval(() => Promise.all(["canvases", "trash", "boards", "pictures"].map(look))), [["b", "c", "d"], ["d"], [], all.slice(1)])
    assert.deepEqual([await u.read("a"), (await u.read("c")).log.split("\n").length], [{ canvas: "a", there: 3, sure: 0, n: 0, board: "", log: "" }, 2])
  },

  // A page writes until the moment it goes, and never more than it may leave without a question. All it wrote is
  // there once and in order for the next.
  async leaves(url) {
    const ways = { reload: t => t.send("Page.reload"), close: t => t.close(), away: t => t.send("Page.navigate", { url: "about:blank" }) }
    const one = async (way, k, open_too) => {
      const t = await open(url), name = `${way}${k}${open_too ? "open" : ""}`, all = Array.from({ length: 6 }, (_, i) => `${name}-${i}`)
      await t.eval((name, all, size) => {
        const put = (...keys) => store.append({ ...entry(name), entries: keys.map(key => ({ key, text: `{"key":"${key}"}`.padEnd(size) })) })
        // These are under way when the last ones are asked for.
        addEventListener("pagehide", () => put(all[2], all[3]))
        addEventListener("pagehide", () => {
          put(all[4])
          put(all[5])
          store.leave()
        })
        put(all[0], all[1])
      }, name, all, [0, 2000, 150000][k % 3])
      await ways[way](t)
      const there = async u => (await u.read(name)).log.split("\n").map(l => l.trim().replace(/^\d+ {"key":"(.*)"}$/, "$1"))
      if (open_too) await until(`${name} in the tab that stayed`, async () => (await there(open_too)).length === all.length)
      else await wait(300)
      const u = open_too ?? await open(url)
      assert.deepEqual(await there(u), all, name)
      for (const x of [t, u]) if (x !== open_too) await x.close().catch(() => {})
    }
    for (let k = 0; k < 9; k++) await Promise.all(Object.keys(ways).map(way => one(way, k)))
    // A tab that is open meanwhile has it all without a new one.
    await Promise.all(Object.keys(ways).map(async way => { const stays = await open(url); for (let k = 0; k < 6; k++) await one(way, k, stays) }))
    const t = await open(url)
    assert.deepEqual(await t.eval(() => Object.keys(localStorage)), [])
  },

  // What was left while there was no room goes in before what comes later, in the order it was left, and what
  // can't be read among it does no harm.
  async left(url) {
    const t = await open(url)
    await t.eval(() => {
      localStorage.setItem("left/2-b", JSON.stringify([entry("a", "k2")]))
      localStorage.setItem("left/1-c", JSON.stringify([entry("a", "k1")]))
      for (const [i, text] of ["{rubbish", "[null]", `[{"canvas":"a","entries":123}]`, `[{"canvas":"a","row":{},"entries":[{}]}]`, `[{"canvas":true,"row":{},"heard":0}]`, `[{"canvas":"a","row":{},"heard":"0"}]`].entries()) localStorage.setItem(`left/0-${i}`, text)
    })
    await t.get("Stirred", () => store.append(entry("a", "k3")))
    assert.deepEqual(await t.keys("a"), ["k1", "k2", "k3"])
    assert.equal(await t.eval(() => localStorage.length), 0)
    // A page can go when what is under way can be left, and there is nothing it couldn't keep.
    const can = await t.eval(() => {
      const can = [store.can_leave()]
      store.append(entry("a", "k4"))
      can.push(store.can_leave())
      store.append({ ...entry("a"), entries: [{ key: "k5", text: "x".repeat(1e6) }] })
      return [...can, store.can_leave()]
    })
    assert.deepEqual(can, [true, true, false])
    await until("all to be through", () => t.eval(() => store.can_leave()))
    // Counted, not by the clock: it can be put back.
    await t.eval(() => {
      const leave = (n, key) => localStorage.setItem(`left/${n}`, JSON.stringify([{ ...entry("b", key), row: { title: "B", changed: 1, items: 1 } }]))
      leave(10, "k7")
      leave(9, "k6")
      store.append(entry("b", "k8"))
      store.leave()
      window.names = Object.keys(localStorage).map(name => parseInt(name.slice(5))).sort((a, b) => a - b)
    })
    assert.deepEqual(await t.eval(() => names), [9, 10, 11])
    await until("all to be through", () => t.eval(() => heard.some(h => h.Stirred?.canvas === "b")))
    assert.deepEqual(await t.keys("b"), ["k6", "k7", "k8"])
    // Five pages that go at once have room for all that they may leave without a question.
    await t.eval(() => {
      for (let i = 0; i < 5; i++) localStorage.setItem(`page ${i}`, "x".repeat(1e6))
      localStorage.clear()
    })
  },

  // The first version's database is made anew. The second's stays as it is, also without room, but its pages have to go:
  // they would bring back what is deleted for good. A newer Vampire can do the same with the pages of this one.
  async versions(url) {
    const second = await serve(), two = await tab(b)
    await two.send("Page.navigate", { url: `${second}/icon.svg` })
    await until("the second version", () => two.eval(() => new Promise((yes, no) => {
      const asked = indexedDB.open("vampire", 2)
      asked.onupgradeneeded = () => {
        const made = asked.result
        for (const name of ["canvases", "trash", "boards", "pictures"]) made.createObjectStore(name)
        const log = made.createObjectStore("log", { keyPath: "n", autoIncrement: true })
        log.createIndex("of", ["canvas", "n"])
        log.createIndex("key", "key", { unique: true })
        asked.transaction.objectStore("canvases").put({ title: "Old", changed: 1, items: 1, sure: true }, "old")
        for (const canvas of ["old", "thrown"]) log.put({ canvas, key: `k ${canvas}`, text: `{"key":"k ${canvas}"}` })
        const old = name => asked.transaction.objectStore(name)
        old("canvases").put({ title: "Thrown", changed: 1, items: 1, sure: true }, "thrown")
        old("canvases").put({ title: "", changed: 1, items: 0, sure: true }, "blank")
        old("trash").put(5, "thrown")
        localStorage.setItem("last", "old")
      }
      asked.onsuccess = () => {
        window.db = asked.result
        db.onversionchange = () => { db.close(); window.went = true }
        yes(true)
      }
      asked.onerror = no
    })).catch(() => false))
    const room = quotaSize => two.send("Storage.overrideQuotaForOrigin", { origin: second, quotaSize })
    await room(1)
    const now = await open(second)
    await room(1e8)
    assert.deepEqual([now.keeps, (await now.list()).map(l => l.sort()), await now.keys("old"), await now.eval(() => localStorage.getItem("last"))], [true, [["blank", "old"], ["thrown"]], ["k old"], "old"])
    assert.equal((await now.get("Canvases", () => { store.list() })).trashed[0].at, 5)
    assert.equal(await two.eval(() => window.went), true)
    // It had them all open, and leaves something for each as it goes. Two are deleted for good by then, one of which was
    // still empty.
    await now.eval(async () => { for (const canvas of ["thrown", "blank"]) await empty(canvas) })
    await two.eval(() => {
      const left = (canvas, heard) => ({ canvas, row: { title: "", changed: 2, items: 2 }, heard, again: true, entries: [{ key: `late ${canvas}`, text: `{"key":"late ${canvas}"}` }] })
      localStorage.setItem("left/1-old", JSON.stringify([left("old", 1), left("thrown", 2), left("blank", 0), left("new", 0)]))
    })
    await until("what it left", async () => (await now.keys("old")).length === 2)
    assert.deepEqual([(await now.list())[0].sort(), await now.keys("new"), await now.read("thrown").then(c => [c.there, c.log]), await now.read("blank").then(c => [c.there, c.log])], [["new", "old"], ["late new"], [3, ""], [3, ""]])

    const old = await tab(b)
    await old.send("Page.navigate", { url: `${url}/icon.svg` })
    const upgrade = version => old.eval(version => new Promise((yes, no) => {
      const asked = indexedDB.open("vampire", version)
      asked.onupgradeneeded = () => { if (version === 1) asked.result.createObjectStore("lines") }
      asked.onsuccess = () => { yes([...asked.result.objectStoreNames]); asked.result.close() }
      asked.onblocked = no
    }), version)
    assert.deepEqual(await until("the first version", () => upgrade(1).catch(() => false)), ["lines"])
    await old.eval(() => { for (const name of ["light", "last", "view/canvas", "other"]) localStorage.setItem(name, "dark") })
    const t = await open(url)
    assert.equal(t.keeps, true)
    assert.deepEqual(await t.eval(() => Object.keys(localStorage)), ["other"], "nothing of the first version is used")
    await t.eval(() => { localStorage.setItem("light", "day") })
    assert.equal((await open(url)).keeps, true)
    assert.equal(await t.eval(() => localStorage.getItem("light")), "day")
    await t.get("Stirred", () => store.append(entry("a", "k")))
    assert.deepEqual(await upgrade(4), ["boards", "canvases", "log", "pictures", "trash"])
    assert.match(await t.eval(() => heard.at(-1).Fail.why), /Load the page again/)
    assert.deepEqual(await t.get("Unkept", () => store.append(entry("a", "k2"))), { canvas: "a" })
    await assert.rejects(open(url), /VersionError/, "a page of an older Vampire doesn't start")
  },
}

let failed = 0
try {
  await Promise.all(Object.entries(parts).map(async ([name, part]) => {
    try {
      await part(await serve())
      console.log(`ok   ${name}`)
    } catch (e) {
      failed++
      console.log(`FAIL ${name}: ${e.stack}`)
    }
  }))
} finally { await tidy() }
process.exit(failed ? 1 : 0)
