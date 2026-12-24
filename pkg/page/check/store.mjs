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
        canvas_tell: (_, at, n) => { heard.push(JSON.parse(words(at, n))) },
        canvas_read: (_, c, cn, there, t, tn, changed, items, n, b, bn, l, ln) => { heard.push({ Read: { canvas: words(c, cn), there, title: words(t, tn), changed, items, n, board: words(b, bn), log: words(l, ln) } }) }
      }
    })
    window.store = await import("/store.js")
    const keeps = await store.open()
    store.tabs.onmessage = e => heard.push({ Others: { canvas: e.data } })
    window.entry = (canvas, ...keys) => ({ canvas, title: canvas.toUpperCase(), changed: 1, items: 1, again: false, entries: keys.map(key => ({ key, text: `{"key":"${key}"}` })) })
    return keeps
  })
  /** Do something, and wait for the first thing of this name the page is told then. */
  t.get = async (name, does, ...args) => {
    await t.eval(() => { heard.length = 0 })
    await t.eval(does, ...args)
    return until(name, () => t.eval(name => heard.find(h => name in h)?.[name], name))
  }
  t.read = (canvas, after = -1) => t.get("Read", (canvas, after) => { store.read(canvas, after) }, canvas, after)
  t.keys = async canvas => [...(await t.read(canvas)).log.matchAll(/^\d+ {"key":"(.*)"}$/gm)].map(m => m[1])
  t.list = async () => { const { all, trashed } = await t.get("Canvases", () => { store.list() }); return [all, trashed].map(l => l.map(c => c.name)) }
  return t
}

const parts = {
  async list(url) {
    const t = await open(url)
    assert.equal(t.keeps, true)
    assert.deepEqual(await t.list(), [[], []])
    const make = (name, changed) => t.get("Stirred", (name, changed) => store.append({ canvas: name, title: `The ${name}`, changed, items: 2, again: false, entries: [] }), name, changed)
    for (const [i, name] of ["one", "three", "shelf", "two"].entries()) await make(name, [10, 30, 40, 20][i])
    assert.deepEqual((await t.get("Canvases", () => { store.list() })).all, [{ name: "three", title: "The three", changed: 30, items: 2 }, { name: "two", title: "The two", changed: 20, items: 2 }, { name: "one", title: "The one", changed: 10, items: 2 }])
    const trash = (name, on) => t.get("Stirred", (name, on) => store.trash(name, on), name, on)
    assert.deepEqual(await trash("two", true), { canvas: "two" })
    await wait(5)
    await trash("one", true)
    assert.deepEqual(await t.list(), [["three"], ["one", "two"]])
    assert.deepEqual(await t.read("two"), { canvas: "two", there: 0, title: "", changed: 0, items: 0, n: 0, board: "", log: "" })
    assert.equal((await t.read("nowhere")).there, 0)
    await trash("two", false)
    assert.deepEqual(await t.list(), [["three", "two"], ["one"]])
    // What is asked for in the same go, before it is through, counts.
    assert.equal((await t.get("Read", () => { store.append(entry("new", "k")); store.read("new", -1) })).log, `1 {"key":"k"}`)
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
    assert.deepEqual(await t.read("a"), { canvas: "a", there: 1, title: "A", changed: 1, items: 1, n: 2, board: "the board\nafter two", log: `3 {"key":"k3"}` })
    assert.deepEqual(await t.read("a", 1), { canvas: "a", there: 1, title: "A", changed: 1, items: 1, n: 0, board: "", log: `2 {"key":"k2"}\n3 {"key":"k3"}` })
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
      store.own("p.png", new Uint8Array(3))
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
    assert.deepEqual(told, [{ Unkept: { canvas: "a" } }, { Unkept: { canvas: "b" } }, { Stirred: { canvas: "c" } }])
    assert.equal(await t.eval(() => store.can_leave()), false)
    await t.get("Stirred", () => { store.append(entry("a", "k5")); store.append(entry("c", "k6")) })
    assert.deepEqual([await u.keys("a"), await u.keys("b"), await u.keys("c")], [["k0"], [], ["k4", "k6"]])
    await room()
    assert.deepEqual(await t.get("Stirred", () => store.append({ ...entry("a", "k0", "k1", "k3", "k5"), again: true })), { canvas: "a" })
    await t.get("Stirred", () => store.append(entry("a", "k7")))
    assert.deepEqual(await u.keys("a"), ["k0", "k1", "k3", "k5", "k7"])
  },

  // A picture is there for every tab once an entry is that was given after it, and for its own at once.
  async pictures(url) {
    const [t, u] = [await open(url), await open(url)]
    const bytes = t => t.eval(async () => { const f = await store.find("p.png"); return f ? [...new Uint8Array(await f.arrayBuffer())] : null })
    await t.eval(() => { store.own("p.png", Uint8Array.of(1, 2, 3)) })
    assert.deepEqual([await bytes(t), await bytes(u)], [[1, 2, 3], null])
    await t.get("Stirred", () => store.append(entry("a", "k")))
    assert.deepEqual([await bytes(t), await bytes(u)], [[1, 2, 3], [1, 2, 3]])
  },

  // A page writes until the moment it goes. All it wrote is there once and in order for the next.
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
      }, name, all, [0, 2000, 400000][k % 3])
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
      localStorage.setItem("left/0-a", "{rubbish")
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

  // The database of an older Vampire is made anew, and a newer Vampire can do the same.
  async versions(url) {
    const old = await tab(b)
    await old.send("Page.navigate", { url: `${url}/icon.svg` })
    const upgrade = version => old.eval(version => new Promise((yes, no) => {
      const asked = indexedDB.open("vampire", version)
      asked.onupgradeneeded = () => { if (version === 1) asked.result.createObjectStore("lines") }
      asked.onsuccess = () => { yes([...asked.result.objectStoreNames]); asked.result.close() }
      asked.onblocked = no
    }), version)
    assert.deepEqual(await until("the first version", () => upgrade(1).catch(() => false)), ["lines"])
    const t = await open(url)
    assert.equal(t.keeps, true)
    await t.get("Stirred", () => store.append(entry("a", "k")))
    assert.deepEqual(await upgrade(3), ["boards", "canvases", "log", "pictures", "trash"])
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
