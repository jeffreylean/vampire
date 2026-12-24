// Pointers, wheels, keys and the page's own comings and goings, told as they happen.
import { call, tell } from './wasm.js'
import { typing } from './field.js'
import { can_leave, leave } from './store.js'

const mac = /Mac|iPhone|iPad/.test(navigator.platform)
const mods = e => (e.shiftKey ? 1 : 0) | (e.altKey ? 2 : 0) | ((mac ? e.metaKey : e.ctrlKey) ? 4 : 0)
const by = { mouse: 'Mouse', touch: 'Touch', pen: 'Pen' }

export function listen(canvas) {
  const point = (what, e, trail = []) => {
    // Control and a click is the right button on a Mac.
    const button = mac && e.ctrlKey && e.button === 0 ? 2 : Math.max(e.button, 0)
    return tell({ Point: { what, id: e.pointerId, by: by[e.pointerType] ?? 'Mouse', button, x: e.clientX, y: e.clientY, press: e.pressure || 0.5, mods: mods(e), trail } })
  }
  const touches = new Set()

  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') touches.add(e.pointerId)
    canvas.setPointerCapture(e.pointerId)
    if (!typing()) canvas.focus({ preventScroll: true })
    point('Down', e)
  })
  canvas.addEventListener('pointermove', e => {
    const all = e.getCoalescedEvents?.() ?? []
    point('Move', e, all.slice(0, -1).flatMap(p => [p.clientX, p.clientY, p.pressure || 0.5]))
  })
  for (const [name, what] of [['pointerup', 'Up'], ['pointercancel', 'Cancel']]) {
    canvas.addEventListener(name, e => {
      touches.delete(e.pointerId)
      point(what, e)
    })
  }
  // The text field may appear under a mouse at rest, which is still on the page then, and go away again.
  document.documentElement.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') point('Leave', e) })
  canvas.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') point('Move', e) })
  // The keyboard stays where the page puts it, and nothing is selected or dragged by the browser.
  canvas.addEventListener('mousedown', e => e.preventDefault())
  addEventListener('contextmenu', e => { if (!typing(e.target)) e.preventDefault() })

  const wheel = (e, dx, dy, held) => tell({ Wheel: { x: e.clientX, y: e.clientY, dx, dy, mods: held } })
  addEventListener('wheel', e => {
    // A message that is higher than its place scrolls.
    if (!e.ctrlKey && e.target.matches?.('#say p') && e.target.scrollHeight > e.target.clientHeight) return
    e.preventDefault()
    const unit = [1, 16, innerHeight][e.deltaMode]
    // A pinch on a trackpad comes with Control held.
    wheel(e, e.deltaX * unit, e.deltaY * unit, mods(e) | (e.ctrlKey ? 4 : 0))
  }, { passive: false })

  // Safari has events of its own for a pinch on a trackpad.
  let scale = 1
  addEventListener('gesturestart', e => {
    e.preventDefault()
    scale = 1
  })
  addEventListener('gesturechange', e => {
    e.preventDefault()
    if (!touches.size) wheel(e, 0, -100 * Math.log(e.scale / scale), 4)
    scale = e.scale
  })
  addEventListener('gestureend', e => e.preventDefault())

  const key = (down, e) => {
    if (e.isComposing || e.keyCode === 229) return
    if (mac && e.ctrlKey) return
    if (e.target.closest?.('dialog')) return
    const held = e.getModifierState('AltGraph') ? e.shiftKey ? 1 : 0 : mods(e)
    if (tell({ Key: { down, key: e.key, code: e.code, mods: held } })) e.preventDefault()
  }
  addEventListener('keydown', e => key(true, e))
  addEventListener('keyup', e => key(false, e))
  addEventListener('blur', () => tell('Blur'))

  document.addEventListener('visibilitychange', () => tell({ Seen: { on: !document.hidden } }))
  // The browser asks the person whether to go when something would be lost. What the page hands over only as it goes may be
  // that too. But who stays is to go on where they were, so the page is told only when nothing else is a reason to ask.
  addEventListener('beforeunload', e => {
    const asks = () => call('holds') || !can_leave()
    if (!asks()) tell('Leave')
    if (asks()) e.preventDefault()
  })
  addEventListener('pagehide', () => {
    tell('Leave')
    leave()
  })
  addEventListener('pageshow', e => { if (e.persisted) tell({ Seen: { on: true } }) })

  // The browser's own count of its pixels is the exact one, but while it plays another screen it
  // leaves the ratio out.
  const size = exact => {
    const { width: w, height: h } = canvas.getBoundingClientRect(), dpr = devicePixelRatio
    if (!w || !h) return
    const [wide, high] = exact && Math.abs(exact.inlineSize - w * dpr) < 2 ? [exact.inlineSize, exact.blockSize] : [Math.round(w * dpr), Math.round(h * dpr)]
    tell({ Size: { w, h, wide, high, dpr } })
  }
  const seen = new ResizeObserver(([e]) => size(e.devicePixelContentBoxSize?.[0]))
  try { seen.observe(canvas, { box: 'device-pixel-content-box' }) } catch {
    seen.observe(canvas)
    addEventListener('resize', () => size())
  }
  size()
}
