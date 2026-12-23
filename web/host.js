// The browser's side: events in, a finished picture out. Everything on screen is drawn by
// canvas.wasm, which is written in Blood.
const el = document.getElementById('canvas')
const ctx = el.getContext('2d', { alpha: false, desynchronized: true })
const CURSORS = ['default', 'grab', 'grabbing', 'crosshair', 'pointer', 'nwse-resize']
const STORE = 'blood-canvas'
const utf8 = new TextEncoder()
const inlined = globalThis.BLOOD_CANVAS ?? {}

const load = async name => inlined[name]
  ? Uint8Array.from(atob(inlined[name]), c => c.charCodeAt(0))
  : new Uint8Array(await (await fetch(name)).arrayBuffer())

const start = async () => {
  const [code, plain, bold] = await Promise.all(['canvas.wasm', 'Inter-400.ttf', 'Inter-600.ttf'].map(load))
  const { instance } = await WebAssembly.instantiate(code)
  const e = instance.exports
  e.__wasm_call_ctors?.()
  const app = e.canvas_open()

  // Hand bytes to a call that takes a slice.
  const lend = (bytes, call) => {
    const p = e.blood_alloc(bytes.length || 1, 16) >>> 0
    if (!p) throw Error('out of memory')
    new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes)
    try { return call(p, bytes.length) } finally { e.blood_free(p, bytes.length || 1) }
  }
  lend(plain, (p, n) => e.canvas_font(app, p, n))
  lend(bold, (p, n) => e.canvas_font(app, p, n))

  try {
    const kept = localStorage.getItem(STORE)
    if (kept) lend(Uint8Array.from(atob(kept), c => c.charCodeAt(0)), (p, n) => e.canvas_load(app, p, n))
  } catch {} // Storage can be off or full; the canvas still works, it just isn't kept.
  const save = () => {
    const n = e.canvas_save(app, 0, 0)
    const p = e.blood_alloc(n, 16) >>> 0
    if (!p) return
    e.canvas_save(app, p, n)
    let text = ''
    for (const b of new Uint8Array(e.memory.buffer, p, n)) text += String.fromCharCode(b)
    e.blood_free(p, n)
    try { localStorage.setItem(STORE, btoa(text)) } catch {}
  }

  let pixels = 0, room = 0, last = 0, w = 0, h = 0
  // Every pixel is drawn on the processor, so a slow one gets fewer: the scale steps down when
  // frames keep missing 60 a second.
  let limit = 2, slow = 0
  const resize = () => {
    const box = el.getBoundingClientRect()
    const scale = Math.min(devicePixelRatio || 1, limit)
    e.canvas_resize(app, box.width, box.height, scale)
    w = Math.max(1, Math.round(box.width * scale))
    h = Math.max(1, Math.round(box.height * scale))
    el.width = w
    el.height = h
    if (w * h > room) {
      if (pixels) e.blood_free(pixels, room * 4)
      room = w * h
      pixels = e.blood_alloc(room * 4, 16) >>> 0
    }
  }
  new ResizeObserver(resize).observe(el)
  resize()

  const mods = ev => (ev.metaKey || ev.ctrlKey ? 1 : 0) | (ev.shiftKey ? 2 : 0)
  const send = (kind, ev) => {
    const box = el.getBoundingClientRect()
    const c = e.canvas_pointer(app, performance.now(), kind, ev.pointerId, ev.clientX - box.x, ev.clientY - box.y, Math.max(ev.button, 0), mods(ev))
    el.style.cursor = CURSORS[c] ?? 'default'
  }
  el.addEventListener('pointerdown', ev => {
    el.focus()
    el.setPointerCapture(ev.pointerId)
    send(1, ev)
  })
  el.addEventListener('pointermove', ev => { for (const p of ev.getCoalescedEvents?.() ?? [ev]) send(0, p) })
  el.addEventListener('pointerup', ev => send(2, ev))
  el.addEventListener('pointercancel', ev => send(2, ev))
  el.addEventListener('contextmenu', ev => ev.preventDefault())
  el.addEventListener('wheel', ev => {
    ev.preventDefault()
    const line = ev.deltaMode === 1 ? 16 : 1
    const box = el.getBoundingClientRect()
    e.canvas_wheel(app, ev.clientX - box.x, ev.clientY - box.y, ev.deltaX * line, ev.deltaY * line, ev.ctrlKey || ev.metaKey)
  }, { passive: false })
  const key = (ev, down) => {
    if (ev.isComposing || ev.altKey && ev.key.length > 1) return
    if (lend(utf8.encode(ev.key), (p, n) => e.canvas_key(app, p, n, mods(ev), down))) ev.preventDefault()
  }
  addEventListener('keydown', ev => key(ev, true))
  addEventListener('keyup', ev => key(ev, false))

  const frame = now => {
    const from = performance.now()
    let news = 0
    try { news = e.canvas_frame(app, now, last) } catch (err) { return fail(err) }
    if (news & 2) save()
    if (news & 1) {
      e.canvas_pixels(app, pixels, w * h)
      ctx.putImageData(new ImageData(new Uint8ClampedArray(e.memory.buffer, pixels, w * h * 4), w, h), 0, 0)
      const took = performance.now() - from
      last = last ? last * 0.9 + took * 0.1 : took
      slow = last > 15 ? slow + 1 : 0
      const scale = Math.min(devicePixelRatio || 1, limit)
      if (slow > 45 && scale > 1) {
        limit = Math.max(1, scale - 0.5)
        slow = last = 0
        resize()
      }
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  globalThis.canvasTest = { e, app, cost: () => last, scale: () => w / el.getBoundingClientRect().width }
}

const fail = err => {
  const p = document.createElement('p')
  p.id = 'fail'
  p.textContent = `The canvas stopped: ${err.message}`
  el.replaceWith(p)
}
start().catch(fail)
