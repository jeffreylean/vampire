// A browser and a server of its own for each check, and a person's hands on them.
import { spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

export const wait = ms => new Promise(done => setTimeout(done, ms))
export async function until(what, test, ms = 20000) {
  for (const end = Date.now() + ms; ; await wait(15)) {
    const got = await test()
    if (got) return got
    if (Date.now() > end) throw new Error(`waited too long for ${what}`)
  }
}

const started = new Set(), folders = []
process.on("exit", () => { for (const c of started) c.kill("SIGKILL") })
export const folder = () => (folders.push(mkdtempSync(join(tmpdir(), "vampire-page-"))), folders.at(-1))
export async function tidy() {
  await Promise.all([...started].map(c => new Promise(done => { c.on("exit", done); c.kill("SIGKILL") })))
  for (const f of folders) rmSync(f, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
function start(program, args, on, find) {
  const child = spawn(program, args, { stdio: ["ignore", "pipe", "pipe"] })
  started.add(child)
  child.on("exit", () => started.delete(child))
  let said = ""
  const found = new Promise((yes, no) => {
    child[on].on("data", d => { said += d; const m = said.match(find); if (m) yes(m[1]) })
    child.on("exit", () => no(new Error(`${program} ended: ${said}`)))
  })
  return { child, found }
}

/** The built program on a folder. */
export async function serve(program, web, { data = folder(), port = 0 } = {}) {
  const { child, found } = start(program, ["--port", port, "--data", data, "--web", web], "stdout", /localhost:(\d+)/)
  const s = { data, port: Number(await found) }
  s.url = `http://localhost:${s.port}`
  s.get = async path => (await fetch(s.url + path)).json()
  s.post = async (path, body = {}) => {
    const got = await fetch(s.url + path, { method: "POST", body: JSON.stringify(body) }), said = await got.json()
    if (!got.ok) throw new Error(`${path}: ${said.error}`)
    return said
  }
  s.items = async name => (await s.get(`/api/canvases/${name}`)).items
  s.log = name => s.get(`/api/canvases/${name}/log`)
  s.kill = () => new Promise(done => { child.on("exit", done); child.kill("SIGKILL") })
  return s
}

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

/** A browser with a profile of its own. */
export async function browse(...more) {
  const { found } = start(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${folder()}`, "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", "--force-color-profile=srgb", "--hide-scrollbars", "--force-device-scale-factor=2", ...more, "about:blank"], "stderr", /(ws:\/\/\S+)/)
  const ws = new WebSocket(await found)
  await new Promise((yes, no) => { ws.onopen = yes; ws.onerror = no })
  const asked = new Map(), heard = new Set()
  let id = 0
  ws.onmessage = m => {
    const d = JSON.parse(m.data)
    if (d.id) {
      const [yes, no, what] = asked.get(d.id)
      asked.delete(d.id)
      if (d.error) no(new Error(`${what}: ${d.error.message}`)); else yes(d.result)
    } else for (const h of heard) h(d)
  }
  const send = (method, params = {}, sessionId) => new Promise((yes, no) => { asked.set(++id, [yes, no, method]); ws.send(JSON.stringify({ id, method, params, sessionId })) })
  return { send, heard }
}

const KEYS = { Enter: ["Enter", 13, "\r"], Escape: ["Escape", 27], Backspace: ["Backspace", 8], Delete: ["Delete", 46], Tab: ["Tab", 9], " ": ["Space", 32, " "], ArrowLeft: ["ArrowLeft", 37], ArrowUp: ["ArrowUp", 38], ArrowRight: ["ArrowRight", 39], ArrowDown: ["ArrowDown", 40], F10: ["F10", 121] }
export const SHIFT = 8, META = 4, CTRL = 2, ALT = 1

/** A tab, and what a person can do in it. Places are counted from `at`, which is clear of the bars. */
export async function tab(browser, url, { w = 1600, h = 900, dpr = 0, at: [left, top] = [250, 70], context, dark = false, touch = false } = {}) {
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId: context })
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true })
  const send = (m, p) => browser.send(m, p, sessionId)
  const t = { errors: [], targetId, send }
  browser.heard.add(d => {
    if (d.sessionId !== sessionId) return
    if (d.method === "Runtime.exceptionThrown") t.errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text)
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error") t.errors.push(d.params.args.map(a => a.value ?? a.description).join(" "))
    if (d.method === "Log.entryAdded" && d.params.entry.level === "error") t.errors.push(`${d.params.entry.text} ${d.params.entry.url ?? ""}`)
    t.on?.(d)
  })
  for (const domain of ["Page", "Runtime", "Log", "Network"]) await send(`${domain}.enable`)
  // With 0 the ratio is the browser's own, 2: one that is played halves the way a wheel goes.
  t.resize = (w, h, dpr = 0) => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: dpr, mobile: touch })
  t.light = dark => send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] })
  await t.resize(w, h, dpr)
  await t.light(dark)
  if (touch) await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 })
  await send("Emulation.setFocusEmulationEnabled", { enabled: true })

  t.eval = async (f, ...args) => {
    const r = await send("Runtime.evaluate", { expression: typeof f === "string" ? f : `(${f})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  t.do = what => t.eval(w => vampire.do(w), what)
  t.go = async to => {
    await send("Page.navigate", { url: to })
    await t.ready()
  }
  t.ready = async () => {
    await until("the page to have asked for its canvas", () => t.eval(() => !!window.vampire && location.hash.length > 1 && performance.getEntriesByType("resource").some(r => r.name.split("?")[0].endsWith(`/api/canvases/${location.hash.slice(1)}`))).catch(() => false))
    await t.still()
  }
  /** What the browser keeps for the server: the lines of each tray, by name. */
  t.kept = () => t.eval(async () => {
    const done = asked => new Promise((yes, no) => { asked.onsuccess = () => yes(asked.result); asked.onerror = no })
    const lines = (await done(indexedDB.open("vampire"))).transaction("lines").objectStore("lines"), out = {}
    const [keys, texts] = await Promise.all([done(lines.getAllKeys()), done(lines.getAll())])
    keys.forEach(([tray, canvas, name], i) => { (out[`${canvas} ${tray}`] ??= {})[name] = texts[i] })
    return Object.entries(out).map(([tray, lines]) => ({ tray, lines }))
  })
  t.name = () => t.eval(() => decodeURIComponent(location.hash.slice(1)))
  // Two frames, so that what was asked for is on the screen.
  t.still = () => t.eval(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))))

  let at = [0, 0], held = 0
  const mouse = (type, x, y, more = {}) => send("Input.dispatchMouseEvent", { type, x: x + left, y: y + top, button: ["none", "left", "right"][held], buttons: held, pointerType: "mouse", ...more })
  t.move = async (x, y, mods = 0, steps = 6) => {
    const from = at
    for (let i = 1; i <= steps; i++) await mouse("mouseMoved", from[0] + (x - from[0]) * i / steps, from[1] + (y - from[1]) * i / steps, { modifiers: mods })
    at = [x, y]
  }
  t.down = async (mods = 0, button = "left", clickCount = 1) => { held = button === "right" ? 2 : 1; await mouse("mousePressed", ...at, { button, clickCount, modifiers: mods }) }
  t.up = async (mods = 0, button = "left", clickCount = 1) => { held = 0; await mouse("mouseReleased", ...at, { button, clickCount, modifiers: mods, buttons: 0 }) }
  t.drag = async (x, y, x2, y2, mods = 0) => { await t.move(x, y, 0, 2); await t.down(mods); await t.move(x2, y2, mods, 8); await t.up(mods) }
  t.click = async (x, y, mods = 0, button) => { await t.move(x, y, mods, 2); await t.down(mods, button); await t.up(mods, button) }
  // All at once: a double click is quick, however busy the browser is.
  t.double = async (x, y) => {
    await t.move(x, y, 0, 2)
    await Promise.all([t.down(), t.up(), t.down(0, "left", 2), t.up(0, "left", 2)])
  }
  /** The middle of a button of the bars, where the page keeps a hidden one with its name. */
  t.button = label => until(`a button "${label}"`, () => t.eval((label, left, top) => {
    const b = [...document.querySelectorAll("#buttons > *")].find(b => b.ariaLabel === label)?.getBoundingClientRect()
    return b && [b.x + b.width / 2 - left, b.y + b.height / 2 - top]
  }, label, left, top))
  t.press = async label => {
    await t.click(...await t.button(label))
    await t.still()
  }
  t.wheel = (x, y, dx, dy, mods = 0) => send("Input.dispatchMouseEvent", { type: "mouseWheel", x: x + left, y: y + top, deltaX: dx, deltaY: dy, modifiers: mods })
  t.touch = (type, points) => send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x: x + left, y: y + top, id })) })

  t.drop = async (x, y, ...files) => {
    for (const type of ["dragEnter", "dragOver", "drop"]) await send("Input.dispatchDragEvent", { type, x: x + left, y: y + top, data: { items: [], files, dragOperationsMask: 1 } })
  }
  t.key = async (key, mods = 0, commands) => {
    const [code, number, text] = KEYS[key] ?? [/[a-z]/i.test(key) ? `Key${key.toUpperCase()}` : /\d/.test(key) ? `Digit${key}` : "", /[a-z\d]/i.test(key) ? key.toUpperCase().charCodeAt(0) : 0, key]
    const types = text && !(mods & (META | CTRL)) ? { text } : {}
    const all = { key, code, windowsVirtualKeyCode: number, modifiers: mods }
    await send("Input.dispatchKeyEvent", { type: types.text ? "keyDown" : "rawKeyDown", ...all, ...types, commands })
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...all })
  }
  t.type = async text => { for (const c of text) await t.key(c === "\n" ? "Enter" : c) }
  t.insert = text => send("Input.insertText", { text })
  t.compose = text => send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length })

  t.shot = async clip => Buffer.from((await send("Page.captureScreenshot", { format: "png", clip: clip && { x: clip[0] + left, y: clip[1] + top, width: clip[2], height: clip[3], scale: 1 } })).data, "base64")
  // The canvas's own pixel there, as rrggbb.
  t.pixel = (x, y) => t.eval((x, y) => {
    const c = document.getElementById("canvas"), k = c.width / innerWidth
    const copy = new OffscreenCanvas(1, 1).getContext("2d")
    copy.drawImage(c, -Math.round(x * k), -Math.round(y * k))
    return [...copy.getImageData(0, 0, 1, 1).data.slice(0, 3)].map(v => v.toString(16).padStart(2, "0")).join("")
  }, x + left, y + top)
  t.close = () => browser.send("Target.closeTarget", { targetId })
  if (url) await t.go(url)
  return t
}
