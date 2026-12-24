// Drives the built program over HTTP, as pages and agents do, on free ports and temporary folders.
//   node drive.mjs <the built vampire>
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import http from "node:http"
import net from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { crc32, deflateSync } from "node:zlib"

const program = resolve(process.argv[2])
const root = mkdtempSync(join(tmpdir(), "vampire-check-"))
const started = new Set()
const web = join(root, "web")
mkdirSync(join(web, "sub"), { recursive: true })
writeFileSync(join(web, "index.html"), "<title>page</title>")
writeFileSync(join(web, "sub", "a.wasm"), "\0asm")
writeFileSync(join(web, ".secret"), "secret")
writeFileSync(join(root, "outside.txt"), "outside")
const fonts = fileURLToPath(new URL("../../../web", import.meta.url))

const wait = ms => new Promise(done => setTimeout(done, ms))
const until = async (what, test, ms = 20_000) => {
  for (const end = Date.now() + ms; !test(); await wait(5)) if (Date.now() > end) throw new Error(`waited too long for ${what}`)
}
const middle = times => times.sort((a, b) => a - b)[times.length >> 1].toFixed(1)
const id = () => Math.random().toString(36).slice(2, 10)

async function start(data, port = 0, page = web) {
  const child = spawn(program, ["--port", port, "--data", data, "--web", page], { stdio: ["ignore", "pipe", "pipe"] })
  started.add(child)
  const s = { child, data, out: "", err: "", agent: new http.Agent({ keepAlive: true, maxSockets: 64 }) }
  child.stdout.on("data", d => (s.out += d))
  child.stderr.on("data", d => (s.err += d))
  s.ended = new Promise(done => child.on("exit", (code, signal) => { started.delete(child); s.agent.destroy(); done(code ?? signal) }))
  await Promise.race([until("the address", () => s.out.includes("\n")), s.ended])
  s.port = Number(s.out.match(/localhost:(\d+)/)?.[1])
  return s
}
const stop = s => (s.child.kill("SIGKILL"), s.ended)

const ask = (s, method, path, body, headers = {}) =>
  new Promise((done, failed) => {
    const bytes = body === undefined ? undefined : Buffer.isBuffer(body) || typeof body === "string" ? body : JSON.stringify(body)
    const r = http.request({ port: s.port, host: "127.0.0.1", method, path, agent: s.agent, headers: { ...(bytes === undefined ? {} : { "Content-Length": Buffer.byteLength(bytes) }), ...headers } }, a => {
      const parts = []
      a.on("data", d => parts.push(d))
      a.on("error", failed)
      a.on("end", () => {
        const raw = Buffer.concat(parts)
        done({ status: a.statusCode, headers: a.headers, raw, json: a.headers["content-type"] === "application/json" ? JSON.parse(raw) : undefined })
      })
    })
    r.on("error", failed)
    r.end(bytes)
  })
const ok = async (...given) => {
  const a = await ask(...given)
  assert.equal(a.status, 200, `${given[1]} ${given[2]}: ${a.raw}`)
  return a.json
}
const make = async (s, title) => (await ok(s, "POST", "/api/canvases", { title })).name
const post = (s, name, ops, key = id(), by = "check") => ok(s, "POST", `/api/canvases/${name}/ops`, { by, turn: key, key, ops })
const put = (id, more = {}) => ({ op: "put", item: { id, kind: "card", ...more } })

function blackPng(w, h) {
  const number = n => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n])
  const chunk = (kind, bytes) => {
    const named = Buffer.concat([Buffer.from(kind), bytes])
    return Buffer.concat([number(bytes.length), named, number(crc32(named))])
  }
  const bitDepth = 1
  return Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), chunk("IHDR", Buffer.concat([number(w), number(h), Buffer.from([bitDepth, 0, 0, 0, 0])])), chunk("IDAT", deflateSync(Buffer.alloc((1 + Math.ceil(w / 8)) * h))), chunk("IEND", Buffer.alloc(0))])
}

function follow(s, name, headers = {}) {
  const l = { entries: [], at: undefined, gone: false, beats: 0, status: undefined, over: false }
  l.request = http.get({ port: s.port, host: "127.0.0.1", path: `/api/canvases/${name}/live`, headers, agent: false }, a => {
    l.status = a.statusCode
    let text = ""
    a.setEncoding("utf8")
    a.on("data", d => {
      const events = (text + d).split("\n\n")
      text = events.pop()
      for (const e of events) {
        if (e.startsWith(":")) l.beats++
        const kind = e.match(/^event: (.*)$/m)?.[1]
        const data = e.match(/^data: (.*)$/m)?.[1]
        if (kind === "at") Object.assign(l, { at: JSON.parse(data).n, t: JSON.parse(data).t })
        if (kind === "entry") l.entries.push(JSON.parse(data))
        if (kind === "gone") l.gone = true
      }
    })
    a.on("close", () => (l.over = true))
    a.on("error", () => {})
  })
  l.request.on("error", () => {})
  return l
}

function replay(log) {
  const items = new Map()
  for (const { ops } of log)
    for (const o of ops) {
      if (o.op === "put") items.set(o.item.id, { ...o.item })
      if (o.op === "set" && items.has(o.id)) Object.assign(items.get(o.id), o.to)
      if (o.op === "del") items.delete(o.id)
    }
  return items
}

const parts = {
  async "writers and listeners"() {
    const s = await start(join(root, "live"))
    assert.deepEqual(await ok(s, "GET", "/api/canvases"), [])
    assert.deepEqual((await ok(s, "GET", "/api/canvases/shelf")).items, [])
    const name = await make(s, "Live")
    const ears = [follow(s, name), follow(s, name)]
    await until("the listeners", () => ears.every(l => l.at === 1))
    const begun = await ok(s, "GET", `/api/canvases/${name}`)
    assert(begun.t > 0 && ears.every(l => l.t === begun.t))
    await Promise.all(
      Array.from({ length: 6 }, async (_, w) => {
        for (let k = 0; k < 40; k++) {
          const target = `card-${(w * 7 + k) % 25}`
          await post(s, name, k % 9 === 8 ? [{ op: "del", id: target }] : k % 3 === 2 ? [{ op: "set", id: target, to: { x: w * 100 + k } }] : [put(target, { x: k, text: `by ${w}` })], undefined, `writer-${w}`)
        }
      }),
    )
    await until("every entry", () => ears.every(l => l.entries.length === 240))
    const log = await ok(s, "GET", `/api/canvases/${name}/log?after=0`)
    assert.deepEqual(log.map(e => e.n), Array.from({ length: 241 }, (_, i) => i + 1))
    assert(log.every((e, i) => i === 0 || e.t >= log[i - 1].t))
    for (const l of ears) assert.deepEqual(l.entries, log.slice(1))
    assert.deepEqual(await ok(s, "GET", `/api/canvases/${name}/log?after=200`), log.slice(200))

    const now = await ok(s, "GET", `/api/canvases/${name}`)
    assert.deepEqual([now.n, now.t], [241, log[240].t])
    const here = replay(log)
    assert.equal(here.size, now.items.length)
    for (const { z, x = 0, ...i } of now.items) assert.deepEqual({ x, ...i }, { x: 0, ...here.get(i.id) })
    assert.deepEqual(await ok(s, "GET", `/api/canvases/${name}?at=241`), now)
    for (const at of [1, 2, 60, 159, 240]) {
      const then = await ok(s, "GET", `/api/canvases/${name}?at=${at}`)
      assert.deepEqual([then.n, then.t, then.title], [at, log[at - 1].t, "Live"])
      const there = replay(log.slice(0, at))
      assert.equal(there.size, then.items.length)
      for (const { z, x = 0, ...i } of then.items) assert.deepEqual({ x, ...i }, { x: 0, ...there.get(i.id) })
    }
    assert.deepEqual(await ok(s, "GET", `/api/canvases/${name}?at=0`), { name, title: "", n: 0, t: 0, items: [] })
    assert.match((await ask(s, "GET", `/api/canvases/${name}?at=242`)).json.error, /"at" is 242.* 241/)
    cpSync(s.data, join(root, "live-2"), { recursive: true })
    const twin = await start(join(root, "live-2"))
    assert.deepEqual(await ok(twin, "GET", `/api/canvases/${name}`), now)
    await stop(twin)

    await ok(s, "POST", `/api/canvases/${name}/trash`)
    await until("the word that it is gone", () => ears.every(l => l.gone))
    assert.equal((await ask(s, "POST", `/api/canvases/${name}/ops`, { ops: [] })).status, 404)
    await stop(s)
  },

  async "kill -9 while writing"() {
    let s = await start(join(root, "kill"))
    const name = await make(s, "Kill")
    const ear = follow(s, name)
    await until("the listener", () => ear.at === 1)
    const sent = new Map()
    const answered = new Map()
    for (let round = 0; round < 4; round++) {
      const writers = Array.from({ length: 8 }, async (_, w) => {
        for (let k = 0; ; k++) {
          const key = `r${round}-w${w}-${k}`
          sent.set(key, [put(key, { text: "x".repeat((k * 997) % 9000) })])
          try { answered.set(key, await post(s, name, sent.get(key), key)) } catch { return }
        }
      })
      await wait(300 + round * 70)
      await stop(s)
      await Promise.all(writers)
      s = await start(s.data)
      const log = new Map((await ok(s, "GET", `/api/canvases/${name}/log`)).map(e => [e.key, e]))
      for (const [key, said] of answered) assert.deepEqual({ n: log.get(key)?.n, t: log.get(key)?.t }, said, `${key} was answered and is not there`)
    }
    assert(answered.size > 40, `only ${answered.size} were answered`)
    for (const [key, ops] of sent) {
      const said = await post(s, name, ops, key)
      if (answered.has(key)) assert.deepEqual(said, answered.get(key))
    }
    const log = await ok(s, "GET", `/api/canvases/${name}/log`)
    assert.deepEqual(log.slice(1).map(e => e.key).sort(), [...sent.keys()].sort())
    for (const e of ear.entries) assert.deepEqual(log[e.n - 1], e)
    assert.equal((await ok(s, "GET", `/api/canvases/${name}`)).items.length, sent.size)
    await stop(s)
    return `${answered.size} answered, ${sent.size - answered.size} cut off`
  },

  async "kill -9 while canvases are made"() {
    const data = join(root, "made")
    const png = blackPng(8, 8)
    const told = []
    const holds = async (s, { name, key, said, src }) => {
      if (key) {
        assert.deepEqual(await post(s, name, [put(key)], key), said, `${key} was answered and is not in ${name}`)
      } else if (src) {
        assert((await ask(s, "GET", `/api/canvases/${name}/assets/${src}`)).raw.equals(png), `${src} was kept and is not in ${name}`)
      } else {
        assert.equal((await ask(s, "GET", `/api/canvases/${name}`)).status, 200, `${name} was made and is not there`)
      }
    }
    const work = async (s, round) => {
      const fill = async name => {
        for (let k = 0; k < 2; k++) {
          const key = `r${round}-${k}`
          told.push({ name, key, said: await post(s, name, [put(key)], key) })
        }
      }
      await fill("shelf")
      const name = await make(s, "Made")
      told.push({ name })
      await fill(name)
      told.push({ name, src: (await ok(s, "POST", `/api/canvases/${name}/assets`, png)).src })
      const copy = (await ok(s, "POST", `/api/canvases/${name}/copy`)).name
      told.push(...told.filter(t => t.name === name).map(t => ({ ...t, name: copy })))
    }
    for (let round = 0; round < 16; round++) {
      const s = await start(data)
      const working = work(s, round).catch(() => {})
      await Promise.race([working, wait(round * 30)])
      await stop(s)
      await working
    }
    const s = await start(data)
    for (const t of told) await holds(s, t)
    for (const { name } of await ok(s, "GET", "/api/canvases")) assert.equal((await ask(s, "GET", `/api/canvases/${name}`)).status, 200, name)
    await stop(s)
    return `${told.length} answers held`
  },

  async "who may ask, and for what"() {
    const s = await start(join(root, "safe"))
    const name = await make(s, "Safe")
    const at = `/api/canvases/${name}`
    const own = `localhost:${s.port}`
    for (const path of ["/", "/api/canvases", at, `${at}/log`, `${at}/live`, `${at}/assets/x`, "/nothing"])
      for (const headers of [{ Host: "evil.com" }, { Host: `evil.com:${s.port}` }, { Host: "localhost" }, { Host: `localhost:${s.port ^ 1}` }, { Origin: "http://evil.com" }, { Origin: "null" }, { Host: own, Origin: `https://${own}` }, { Host: own, Origin: `http://${own}.evil.com` }, { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Dest": "image" }, { "Sec-Fetch-Site": "same-site" }]) {
        const a = await ask(s, "GET", path, undefined, headers)
        assert.equal(a.status, 403, `${path} ${JSON.stringify(headers)}`)
        assert(a.json.error)
      }
    for (const path of ["/api/canvases", `${at}/ops`, `${at}/trash`, `${at}/copy`, `${at}/assets`]) for (const headers of [{ Origin: "http://evil.com" }, { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Dest": "document" }]) assert.equal((await ask(s, "POST", path, { ops: [] }, headers)).status, 403)
    for (const headers of [{ "Sec-Fetch-Site": "same-origin" }, { "Sec-Fetch-Site": "none" }, { "Sec-Fetch-Site": "cross-site", "Sec-Fetch-Dest": "document" }]) assert.equal((await ask(s, "GET", "/", undefined, headers)).status, 200)
    for (const host of [own, `127.0.0.1:${s.port}`, `[::1]:${s.port}`]) assert.equal((await ask(s, "GET", "/", undefined, { Host: host, Origin: `http://${host}` })).status, 200)

    for (const path of ["/../outside.txt", "/sub/../../outside.txt", "/%2e%2e/outside.txt", "/..%2foutside.txt", "/..\\outside.txt", "//outside.txt", "/.secret", "/sub/", "/sub", "/sub//a.wasm", `/${join(root, "outside.txt")}`, `${at}/assets/../log.jsonl`, `${at}/assets/..%2flog.jsonl`, `${at}/assets/log.jsonl`, "/api/canvases/..", "/api/canvases/%2e%2e/log", `/api/canvases/..%2fcanvases%2f${name}`, `/api/canvases/${name.toUpperCase()}`, "/index.html\0.png"]) {
      const a = await ask(s, "GET", path).catch(e => ({ status: 400, raw: String(e) }))
      assert([400, 404].includes(a.status), `${path}: ${a.status} ${a.raw}`)
    }
    const wasm = await ask(s, "GET", "/sub/a.wasm")
    assert.deepEqual([wasm.status, wasm.headers["content-type"], wasm.headers["x-content-type-options"]], [200, "application/wasm", "nosniff"])

    const bad = [
      ["POST", `${at}/ops`, "", 400], ["POST", `${at}/ops`, "{", 400], ["POST", `${at}/ops`, "[]", 400], ["POST", `${at}/ops`, Buffer.from([0xff, 0xfe, 0]), 400],
      ["POST", `${at}/ops`, "[".repeat(200_000), 400], ["POST", `${at}/ops`, { ops: "x" }, 400], ["POST", `${at}/ops`, { ops: Array(5001).fill({ op: "del", id: "a" }) }, 400],
      ["POST", `${at}/ops`, { ops: [put("a"), { op: "put", item: { id: "b", kind: "card", w: "wide" } }] }, 400], ["POST", `${at}/ops`, `{"ops":[{"op":"put","item":{"id":"a","x":1e999}}]}`, 400],
      ["POST", `${at}/ops`, " ".repeat(8 * 1024 * 1024 + 1), 413], ["POST", "/api/canvases", { title: 5 }, 400], ["POST", "/api/canvases", { titel: "x" }, 400], ["POST", "/api/canvases", { title: "x".repeat(201) }, 400],
      ["GET", `${at}/log?after=-1`, undefined, 400], ["GET", `${at}/log?after=99999999999999999999999`, undefined, 400], ["GET", `${at}/log?before=1`, undefined, 400],
      ["GET", `${at}?at=2`, undefined, 400], ["GET", `${at}?at=-1`, undefined, 400], ["GET", `${at}?at=0.5`, undefined, 400], ["GET", `${at}?at=`, undefined, 400], ["GET", `${at}?at=99999999999999999999999`, undefined, 400], ["GET", `${at}?after=1`, undefined, 400],
      ["POST", `${at}/assets`, "<svg/>", 415], ["POST", `${at}/assets`, Buffer.alloc(30 * 1024 * 1024 + 1), 413], ["DELETE", at, undefined, 405], ["POST", "/api/nothing", "", 404], ["GET", "/api/canvases/none/live", undefined, 404],
    ]
    for (const [method, path, body, status] of bad) {
      const a = await ask(s, method, path, body)
      assert.equal(a.status, status, `${method} ${path} ${String(body).slice(0, 60)}: ${a.raw}`)
      assert(a.json.error.length > 5)
    }
    assert.match((await ask(...[s, ...bad[7]])).json.error, /^op 2: item "b": "w" is "wide"/)
    assert.equal((await ok(s, "GET", at)).n, 1)

    const png = readFileSync(new URL("../../../screenshot.png", import.meta.url))
    const kept = await ok(s, "POST", `${at}/assets`, png)
    assert.deepEqual([kept.w, kept.h], [png.readUInt32BE(16), png.readUInt32BE(20)])
    assert.deepEqual(await ok(s, "POST", `${at}/assets`, png), kept)
    assert.deepEqual([(await ok(s, "POST", `${at}/assets`, blackPng(8, 32768))).h, (await ok(s, "POST", `${at}/assets`, blackPng(8192, 8192))).w], [32768, 8192])
    for (const [w, h, most] of [[8, 32769, "32768"], [32769, 8, "32768"], [8193, 8192, "67108864"]]) {
      const a = await ask(s, "POST", `${at}/assets`, blackPng(w, h))
      assert.equal(a.status, 413, `${w} by ${h}: ${a.raw}`)
      assert(a.json.error.includes(`${w} by ${h}`) && a.json.error.includes(most), a.json.error)
    }
    const back = await ask(s, "GET", `${at}/assets/${kept.src}`)
    assert(back.raw.equals(png))
    assert.deepEqual([back.headers["content-type"], back.headers["x-content-type-options"], /immutable/.test(back.headers["cache-control"])], ["image/png", "nosniff", true])

    const tab = { "Sec-Fetch-Site": "same-origin", "User-Agent": "a browser" }
    const tabs = Array.from({ length: 4 }, () => follow(s, name, tab))
    await until("four tabs", () => tabs.every(l => l.at === 1))
    assert.equal((await ask(s, "GET", `${at}/live`, undefined, tab)).status, 503)
    const others = [follow(s, name, { ...tab, "User-Agent": "another" }), follow(s, name)]
    await until("the others", () => others.every(l => l.at === 1))
    tabs[0].request.destroy()
    await wait(100)
    const next = follow(s, name, tab)
    await until("a tab in its place", () => next.at === 1)

    const second = await start(s.data)
    assert.equal(await second.ended, 1)
    assert.match(second.err, /already/)
    const third = await start(join(root, "third"), s.port)
    assert.equal(await third.ended, 1)
    assert.match(third.err, /taken/)
    await ok(s, "GET", at)
    await stop(s)
  },

  async "pictures of a canvas"() {
    let s = await start(join(root, "print"), 0, fonts)
    const name = await make(s, "Print")
    const at = `/api/canvases/${name}`
    const png = readFileSync(new URL("../../../screenshot.png", import.meta.url))
    const { src } = await ok(s, "POST", `${at}/assets`, png)
    await post(s, name, [
      { op: "put", item: { id: "words", kind: "card", x: 0, y: 0, text: "Plain words" } }, { op: "put", item: { id: "far", kind: "rect", x: 900, y: 0, w: 100, h: 60 } },
      { op: "put", item: { id: "pic", kind: "image", x: 0, y: 200, w: 200, h: 120, src } }, { op: "put", item: { id: "lost", kind: "image", x: 300, y: 200, w: 200, h: 120, src: `${"0".repeat(32)}.png` } },
      { op: "put", item: { id: "face", kind: "text", x: 0, y: 400, size: 40, text: "\u{1F9DB}" } },
    ])
    const picture = async query => {
      const a = await ask(s, "GET", `${at}/export${query}`)
      assert.equal(a.status, 200, `${query}: ${a.raw.slice(0, 200)}`)
      return a
    }
    const size = a => [a.raw.readUInt32BE(16), a.raw.readUInt32BE(20)]
    const all = await picture("")
    assert.equal(all.headers["content-type"], "image/png")
    await until("word of the lost picture", () => s.err.includes(`${"0".repeat(32)}.png is left out of an export of ${name}`))
    assert(!s.err.includes(src))
    assert(all.raw.equals((await picture("?as=png&scale=2&dark=0")).raw))
    assert(!all.raw.equals((await picture("?dark=1")).raw))
    const [one, both] = [size(await picture("?ids=words&scale=1")), size(await picture("?ids=words%2Cfar&scale=1"))]
    assert(one[0] < 400 && both[0] > 900 && both[0] < 1100 && size(all)[0] > both[0] * 1.9)
    const svg = await picture("?as=svg")
    assert.equal(svg.headers["content-type"], "image/svg+xml")
    assert(svg.raw.toString().startsWith("<svg") && svg.raw.toString().split("data:image/png;base64").length === 2)
    assert((await picture("?as=pdf")).raw.toString("latin1").startsWith("%PDF-"))
    for (const [query, status] of [["?as=gif", 400], ["?ids=words,none", 404], ["?scale=0", 400], ["?scale=x", 400], ["?scale=1e9", 400], ["?dark", 400], ["?size=2", 400]]) {
      const a = await ask(s, "GET", `${at}/export${query}`)
      assert.equal(a.status, status, query)
      assert(a.json.error.length > 5)
    }

    const without = await picture("?ids=face")
    const glyph = Buffer.alloc(20 * 24 * 4)
    for (let k = 0; k < glyph.length; k += 4) glyph.set([250, 10, 10, 255], k)
    const to = more => `/api/glyphs?${new URLSearchParams({ c: 0x1f9db, face: 0, size: 24, w: 20, h: 24, dx: 1, dy: -20, ...more })}`
    for (const [path, body] of [[to({ w: 21 }), glyph], [to({ w: 0 }), ""], [to({ size: 0 }), glyph], [to({ c: -1 }), glyph], [to({ c: "../x" }), glyph], [to({ w: 9999, h: 9999 }), glyph], [to({ dx: "NaN" }), glyph], ["/api/glyphs", glyph]]) assert.equal((await ask(s, "POST", path, body)).status, 400, path)
    writeFileSync(join(s.data, "glyphs", "0-129499"), "cut sho")
    await ok(s, "POST", to({}), glyph)
    const having = await picture("?ids=face")
    assert(!having.raw.equals(without.raw))
    await ok(s, "POST", to({}), Buffer.alloc(glyph.length))
    await ok(s, "POST", to({ c: 65 }), glyph)
    assert.deepEqual(readdirSync(join(s.data, "glyphs")), ["0-129499"])
    await stop(s)
    s = await start(s.data, 0, fonts)
    assert((await picture("?ids=face")).raw.equals(having.raw))
    assert(!(await picture("?ids=face&as=svg")).raw.equals(svg.raw))
    await stop(s)
  },

  async "one page that stops reading"() {
    const s = await start(join(root, "slow"))
    const name = await make(s, "Slow")
    const ears = [follow(s, name), follow(s, name)]
    const slow = net.connect(s.port, "127.0.0.1")
    slow.on("error", () => {})
    slow.write(`GET /api/canvases/${name}/live HTTP/1.1\r\nHost: localhost:${s.port}\r\n\r\n`)
    slow.pause()
    await until("the listeners", () => ears.every(l => l.at === 1))
    await wait(100)
    const big = Array.from({ length: 45 }, (_, k) => put(`big-${k}`, { text: "word ".repeat(19_000) }))
    const times = []
    for (let k = 0; k < 12; k++) {
      await post(s, name, big)
      const from = performance.now()
      await post(s, name, [put("small", { x: k })])
      times.push(performance.now() - from)
    }
    await until("every entry", () => ears.every(l => l.entries.length === 24))
    let got = 0
    let over = false
    slow.on("data", d => (got += d.length)).on("close", () => (over = true)).resume()
    await until("the slow page to be let go", () => over)
    assert(got < 12 * 4_000_000)
    const again = follow(s, name)
    await until("it to come back", () => again.at === 25)
    await until("a beat on a quiet line", () => again.beats > 0, 17_000)
    await stop(s)
    return `a small op beside it takes ${middle(times)} ms`
  },

}

const alone = {
  async "how long things take"() {
    const s = await start(join(root, "time"))
    const name = await make(s, "Time")
    const timed = async (n, run) => {
      const times = []
      for (let k = 0; k < n; k++) {
        const from = performance.now()
        await run(k)
        times.push(performance.now() - from)
      }
      return middle(times)
    }
    const one = await timed(100, k => post(s, name, [put("a", { x: k })]))

    const dir = join(s.data, "canvases", name)
    await stop(s)
    let n = 101
    let lines = ""
    for (let k = 0; k < 10_000; k++) lines += `${JSON.stringify({ n: ++n, t: Date.now(), by: "me", turn: "t", key: `k${k}`, ops: [{ op: "put", item: { id: `item-${k}`, kind: k % 2 ? "card" : "rect", x: (k % 100) * 260, y: Math.floor(k / 100) * 160, text: `Item number ${k}\nwith a line or two of words under it`, by: "me" } }] })}\n`
    appendFileSync(join(dir, "log.jsonl"), lines)
    const again = await start(s.data)
    const cold = await timed(1, () => ok(again, "GET", `/api/canvases/${name}`))
    const warm = await timed(10, () => ok(again, "GET", `/api/canvases/${name}`))
    const onBig = await timed(50, k => post(again, name, [{ op: "set", id: "item-7", to: { x: k } }]))
    const picture = await timed(1, () => ask(again, "GET", `/api/canvases/${name}/export`))
    const list = await timed(1, () => ok(again, "GET", "/api/canvases"))
    const listAgain = await timed(10, () => ok(again, "GET", "/api/canvases"))
    assert(existsSync(join(dir, "about.json")) && !readdirSync(dir).some(f => f.startsWith("log.bad")))
    await stop(again)
    return `an op ${one} ms; with 10,000 items: an op ${onBig} ms, opening ${cold} ms the first time and ${warm} ms after, a picture of it all ${picture} ms, the list ${list} ms after a change and ${listAgain} ms after`
  },
}

process.on("exit", () => {
  for (const c of started) c.kill("SIGKILL")
  rmSync(root, { recursive: true, force: true })
})
const from = performance.now()
const runAll = parts => Promise.all(Object.entries(parts).map(async ([name, run]) => {
  try {
    const said = await run()
    console.log(`ok: ${name}${said ? `: ${said}` : ""}`)
  } catch (e) {
    console.log(`FAILED: ${name}: ${e.stack}`)
    return true
  }
}))
const failed = [...(await runAll(parts)), ...(await runAll(alone))].some(Boolean)
console.log(`${((performance.now() - from) / 1000).toFixed(1)} s`)
process.exit(failed ? 1 : 0)
