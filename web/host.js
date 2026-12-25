// The browser's side of `page.Browser`: what the page asks for, done. What the person does goes in
// through hand.js.
import { bytes, call, memory, open, tell, words } from './wasm.js'
import { listen } from './hand.js'
import { field, typing } from './field.js'
import * as store from './store.js'
import { art, choose, choose_canvas, copy, glyph, paste, snap } from './clip.js'
import { file, save } from './file.js'
import { picture, watch } from './pictures.js'

const canvas = document.getElementById('canvas')
const root = document.documentElement
let paper, image, timer, due = 0, read, told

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

// Each message is there for as long as it takes to read, below those before it, or until a press takes it away. Those that
// find no place between the bars wait.
const said = document.getElementById('say'), PLACES = 3, BARS = 64
let to_say = []
function say(text, quiet) {
  const p = document.createElement('p')
  // A name can be longer than the page is wide. Its end may be all that tells it from another.
  p.textContent = text.replace(/“([^”]{16})[^”]+([^”]{14})”/gu, '“$1…$2”')
  p.className = quiet ? 'quiet' : ''
  p.onclick = () => over(p)
  // The same once more is no other message.
  p.whole = text
  const others = x => x.whole !== text
  for (const x of [...said.children]) if (!others(x)) x.remove()
  to_say = [...to_say.filter(others), p]
  say_next()
}
const seen = () => said.querySelectorAll(':not(.quiet)')
const is_full = () => seen().length > PLACES || seen().length > 1 && said.getBoundingClientRect().top < BARS
function say_next() {
  while (to_say.length) {
    const p = to_say[0]
    said.append(p)
    if (!p.className && is_full()) return p.remove()
    to_say.shift()
    hold(p)
  }
}
// Only the time counts in which the page is seen.
const STEP = 200
function hold(p) {
  let left = Math.max(6000, p.textContent.length * 50) + STEP
  clearInterval(p.turn)
  p.turn = setInterval(() => {
    if (!p.isConnected) clearInterval(p.turn)
    else if (!document.hidden && (left -= STEP) <= 0) over(p)
  }, STEP)
}
function over(p) {
  p.remove()
  say_next()
}
addEventListener('resize', () => {
  while (is_full()) {
    const p = [...seen()].at(-1)
    p.remove()
    to_say.unshift(p)
  }
  say_next()
})

const hidden = document.getElementById('buttons')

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
  host_keep: (k, kn, v, vn) => keep(words(k, kn), words(v, vn)),
  host_kept: (k, kn) => (read = new TextEncoder().encode(kept?.getItem(words(k, kn)) ?? '')).length,
  host_read: (at, n) => bytes(at, n).set(read),
  host_list: () => void store.list(),
  host_read_canvas: (c, cn, after) => void store.read(words(c, cn), after),
  host_append: (a, n) => store.append(JSON.parse(words(a, n))),
  host_board: (c, cn, n, t, tn) => store.board(words(c, cn), n, words(t, tn)),
  host_trash: (c, cn, on) => store.trash(words(c, cn), !!on),
  host_empty_trash: (k, kn) => store.empty_trash(JSON.parse(words(k, kn))),
  host_told: (a, n) => { told = words(a, n) },
  host_address: (a, n, push) => address(words(a, n), push),
  host_title: (a, n) => { document.title = words(a, n) || 'Vampire' },
  host_say: (a, n, quiet) => say(words(a, n), quiet),
  host_cursor: (a, n) => { canvas.style.cursor = words(a, n) },
  host_light: dark => { root.dataset.light = dark ? 'dark' : 'day' },
  host_field: (a, n) => field(JSON.parse(words(a, n))),
  host_buttons: (a, n) => buttons(JSON.parse(words(a, n))),
  host_copy: (w, wn, p, pn, pictured) => copy(words(w, wn), words(p, pn), pictured),
  host_paste: paste,
  host_visit: (a, n) => { const to = words(a, n); if (/^(https?|mailto):/.test(to)) window.open(to, to.startsWith('mailto:') ? '_self' : '_blank', 'noopener') },
  host_choose: choose,
  host_snap: snap,
  host_choose_canvas: choose_canvas,
  host_own: (s, sn, b, bn) => store.own(words(s, sn), bytes(b, bn)),
  host_picture: (s, sn, side) => picture(words(s, sn), side >>> 0),
  host_glyph: (c, face, size, t, tn, wide) => glyph(c >>> 0, face, size, words(t, tn), wide),
  host_file: (n, nn, k, kn, b, bn) => file(words(n, nn), words(k, kn), bytes(b, bn).slice()),
  host_save: (n, nn, h, hn, p, pn, lost) => void save(words(n, nn), words(h, hn), JSON.parse(words(p, pn)), lost),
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
  // Only a page at `https`, or on the person's own computer, is given these.
  if (!navigator.locks) return window.fail('Vampire can’t run here. Open it at an address that begins with https, or in a newer browser.')
  // From the moment others can see that this page is there, it answers them.
  store.tabs.onmessage = e => store.hear(e.data)
  const [made, plain, bold, book, keeps] = await Promise.all([load('canvas.wasm').then(b => WebAssembly.instantiate(b, { env: host })), load('Inter-400.ttf'), load('Inter-600.ttf'), load('EclipseBook.ttf'), store.open()])
  open(made.instance)
  for (const f of [plain, bold, book]) call('font', new Uint8Array(f))
  // What it is asked to read it says during the call.
  window.vampire = {
    do: what => {
      told = undefined
      const did = tell({ Do: { what } })
      return told ?? did
    }
  }
  listen(canvas)
  const motion = matchMedia('(prefers-reduced-motion: reduce)')
  const preference = () => tell({ Motion: { reduced: motion.matches } })
  preference()
  motion.addEventListener('change', preference)
  tell({ Open: { name: named(), dark: night.matches, keeps } })
  night.addEventListener('change', () => tell({ Light: { dark: night.matches } }))
}

begin().catch(e => {
  console.error(e)
  window.fail('Vampire couldn’t start. Load the page again. What you did before is kept.')
})
