// The browser's side of `page.Browser`: what the page asks for, done. What the person does goes in
// through hand.js.
import { bytes, call, memory, open, tell, words } from './wasm.js'
import { listen } from './hand.js'
import { field, typing } from './field.js'
import * as store from './store.js'
import { art, choose, copy, file, glyph, paste, snap } from './clip.js'
import { picture, send, watch } from './pictures.js'

const canvas = document.getElementById('canvas')
const root = document.documentElement
let paper, image, timer, due = 0, read

function show(at, n, w, h, x, y, wide, high) {
  // It is black from now on until something is drawn.
  paper ??= canvas.getContext('2d', { alpha: false })
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h]
  at >>>= 0
  if (!image || image.data.buffer !== memory() || image.data.byteOffset !== at || image.width !== w || image.height !== h) {
    image = new ImageData(new Uint8ClampedArray(memory(), at, n * 4), w, h)
  }
  paper.putImageData(image, 0, 0, x, y, wide, high)
}

function frame() {
  due = 0
  call('frame')
}

function wake(ms) {
  clearTimeout(timer)
  if (ms <= 0) due ||= requestAnimationFrame(frame)
  else if (ms < 1e9) timer = setTimeout(frame, ms)
}

let closing = false
addEventListener('pagehide', () => { closing = true })
addEventListener('pageshow', () => { closing = false })

// What a request changes is kept first, but a page that is closing can't wait for that. A request with
// `keepalive` outlives the page, but the browser takes only small ones.
async function ask(id, url, body) {
  if (body !== undefined && !closing) await store.kept()
  let status = 0, text = new Uint8Array()
  try {
    const got = await fetch(url, body === undefined ? { signal: AbortSignal.timeout(20000) } : { method: 'POST', body, headers: { 'Content-Type': 'application/json' }, keepalive: body.length < 20000, signal: AbortSignal.timeout(20000) })
    text = new Uint8Array(await got.arrayBuffer())
    status = got.status
  } catch {}
  call('answer', id, status, text)
}

let stream
function follow(url) {
  stream?.close()
  stream = url ? new EventSource(url) : null
  if (!stream) return
  for (const event of ['at', 'entry', 'gone']) stream.addEventListener(event, e => tell({ Stream: { event, text: e.data } }))
  stream.onerror = e => {
    e.target.close()
    if (e.target === stream) tell({ Stream: { event: 'shut', text: '' } })
  }
}

// A browser may be set to keep nothing, and then even asking for this fails.
let kept
try { kept = localStorage } catch {}
function keep(key, value) {
  try { if (value) kept.setItem(key, value); else kept.removeItem(key) } catch {}
}

function address(name, push) {
  const to = '#' + encodeURIComponent(name)
  if (location.hash !== to) history[push ? 'pushState' : 'replaceState'](null, '', to)
  watch(name)
}
const named = () => { const text = location.hash.slice(1); try { return decodeURIComponent(text) } catch { return text } }
addEventListener('popstate', () => tell({ Went: { name: named() } }))

const line = document.getElementById('say')
let hush
function say(text, quiet) {
  line.textContent = ''
  line.textContent = text
  line.classList.toggle('up', !quiet)
  clearTimeout(hush)
  hush = setTimeout(() => line.classList.remove('up'), 6000)
}

const hidden = document.getElementById('buttons')
const away = document.getElementById('away')
function cover(why) {
  away.textContent = why
  away.hidden = !why
  canvas.inert = hidden.inert = !!why
}

// Buttons and sliders of the browser's own over the drawn ones, for the keyboard and for those who
// can't see. The page says which has the keys; what moves the focus here is only told to it.
let ours = false
function buttons(all) {
  ours = true
  const now = document.activeElement, held = hidden.contains(now)
  while (hidden.children.length > all.length) hidden.lastChild.remove()
  all.forEach((b, i) => {
    const tag = b.most ? 'INPUT' : 'BUTTON'
    let to = hidden.children[i]
    if (to?.tagName !== tag) {
      const made = document.createElement(tag)
      made.id = 'button-' + i
      if (b.most) made.type = 'range'
      if (to) to.replaceWith(made); else hidden.append(made)
      to = made
    }
    to.ariaLabel = b.label
    // One that is off can't have the focus, so while it has it, it is only said to be off.
    to.disabled = b.off && !b.lit
    to.ariaDisabled = b.off ? 'true' : null
    to.inert = b.behind
    to.tabIndex = b.behind ? -1 : 0
    if (b.most) {
      to.max = b.most
      to.value = b.at
      to.ariaValueText = b.says
    } else to.ariaPressed = b.on ? 'true' : null
    Object.assign(to.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px', outline: b.front ? 'none' : '' })
  })
  const lit = hidden.children[all.findIndex(b => b.lit)]
  if (typing()) {
    if (lit) now.setAttribute('aria-activedescendant', lit.id); else now.removeAttribute('aria-activedescendant')
  } else if (lit) lit.focus({ preventScroll: true }); else if (held) canvas.focus({ preventScroll: true })
  ours = false
}
const place = e => [...hidden.children].indexOf(e.target)
hidden.addEventListener('click', e => tell({ Press: { nth: place(e) } }))
hidden.addEventListener('input', e => tell({ Slide: { nth: place(e), to: +e.target.value } }))
hidden.addEventListener('focusin', e => { if (!ours) tell({ Reach: { nth: place(e) } }) })
hidden.addEventListener('focusout', e => { if (!ours && e.relatedTarget === canvas) tell({ Reach: { nth: null } }) })

const host = {
  host_now: () => performance.now(),
  host_wall: () => Date.now(),
  host_chance: (at, n) => crypto.getRandomValues(bytes(at, n)),
  host_show: show,
  host_wake: wake,
  host_ask: (id, u, un, b, bn, post) => void ask(id, words(u, un), post ? words(b, bn) : undefined),
  host_follow: (u, un) => follow(words(u, un)),
  host_keep: (k, kn, v, vn) => keep(words(k, kn), words(v, vn)),
  host_kept: (k, kn) => (read = new TextEncoder().encode(kept?.getItem(words(k, kn)) ?? '')).length,
  host_read: (at, n) => bytes(at, n).set(read),
  host_hold: (a, n) => void store.hold(words(a, n)),
  host_store: (a, n) => store.change(JSON.parse(words(a, n))),
  host_address: (a, n, push) => address(words(a, n), push),
  host_title: (a, n) => { document.title = words(a, n) || 'Vampire' },
  host_say: (a, n, quiet) => say(words(a, n), quiet),
  host_cover: (a, n) => cover(words(a, n)),
  host_cursor: (a, n) => { canvas.style.cursor = words(a, n) },
  host_light: dark => { root.dataset.light = dark ? 'dark' : 'day' },
  host_field: (a, n) => field(JSON.parse(words(a, n))),
  host_buttons: (a, n) => buttons(JSON.parse(words(a, n))),
  host_copy: (w, wn, p, pn, pictured) => copy(words(w, wn), words(p, pn), pictured),
  host_paste: paste,
  host_visit: (a, n) => { const to = words(a, n); if (/^(https?|mailto):/.test(to)) window.open(to, to.startsWith('mailto:') ? '_self' : '_blank', 'noopener') },
  host_choose: choose,
  host_snap: snap,
  host_own: (s, sn, b, bn) => store.pictures.set(words(s, sn), new Blob([bytes(b, bn).slice()])),
  host_send: (id, c, cn, s, sn) => void send(id, words(c, cn), words(s, sn)),
  host_picture: (c, cn, s, sn, side) => picture(words(c, cn), words(s, sn), side >>> 0),
  host_glyph: (c, face, size, t, tn, wide, share) => glyph(c >>> 0, face, size, words(t, tn), wide, share),
  host_file: (n, nn, k, kn, b, bn) => file(words(n, nn), words(k, kn), bytes(b, bn).slice()),
  host_art: (n, nn, px, pn, w) => art(words(n, nn), new Uint8ClampedArray(memory(), px >>> 0, (pn >>> 0) * 4).slice(), w),
}

const night = matchMedia('(prefers-color-scheme: dark)')

async function load(name) {
  const got = await fetch(name)
  if (!got.ok) throw new Error(`${name}: ${got.status}`)
  return got.arrayBuffer()
}

async function begin() {
  // A function that adds four numbers at once: without such, nothing here runs.
  const four = Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11)
  if (!globalThis.WebAssembly || !WebAssembly.validate(four)) return window.fail('This browser can’t run Vampire: it has no WebAssembly with SIMD. A newer one has.')
  const [made, plain, bold, book, { keeps, left }] = await Promise.all([load('canvas.wasm').then(b => WebAssembly.instantiate(b, { env: host })), load('Inter-400.ttf'), load('Inter-600.ttf'), load('EclipseBook.ttf'), store.open()])
  open(made.instance)
  for (const f of [plain, bold, book]) call('font', new Uint8Array(f))
  window.vampire = { do: what => tell({ Do: { what } }) }
  listen(canvas)
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const preference = () => tell({ Motion: { reduced: motion.matches } })
  preference()
  motion.addEventListener('change', preference)
  tell({ Open: { name: named(), dark: night.matches, keeps, left } })
  night.addEventListener('change', () => tell({ Light: { dark: night.matches } }))
}

begin().catch(e => {
  console.error(e)
  window.fail('Vampire couldn’t start. Check that it is running, then load the page again. What you did before is kept.')
})
