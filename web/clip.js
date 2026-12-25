// What goes in and out of the page: the clipboard, pictures, the camera, and letters drawn with the
// system's fonts.
import { call, tell } from './wasm.js'
import { has_picked, safe, typing } from './field.js'
import { file, is_canvas, unpack } from './file.js'
import { draw, place, trouble } from './pictures.js'

// The clipboard. An event's own holds for as long as the event does; the other is asked for.
const NO_PICTURE = { yes() {}, no() {} }
let now = null, picture_due = NO_PICTURE, writing = null
for (const name of ['copy', 'cut']) {
  document.addEventListener(name, e => {
    if (typing(e.target)) return has_picked() && newer()
    e.preventDefault()
    now = e.clipboardData
    tell({ Clip: { cut: name === 'cut' } })
    now = null
  })
}

// A picture that is still to come would take the place of what is copied after it, in whatever tab.
const copies = new BroadcastChannel('vampire copies')
copies.onmessage = call_off
function call_off() {
  // It fails. If it came as nothing, Chrome would put its words there with what is next.
  picture_due.no()
  picture_due = NO_PICTURE
}
function newer() {
  call_off()
  copies.postMessage(null)
}

const html_of = (text, page) => `<div data-vampire="${safe(page)}">${safe(text).replaceAll('\n', '<br>')}</div>`

const put = async kinds => navigator.clipboard.write([new ClipboardItem(kinds)])

export function copy(text, page, pictured) {
  const kinds = page ? { 'text/plain': text, 'text/html': html_of(text, page) } : {}
  for (const k in kinds) if (!kinds[k]) delete kinds[k]
  const event = !!now
  if (event) for (const k in kinds) now.setData(k, kinds[k])
  const all = Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, new Blob([v], { type: k })]))
  // The words and items go first by themselves, so that they don't wait for the picture.
  if (page && !event) {
    const done = writing = put(all)
      .catch(() => navigator.clipboard.writeText(text))
      .catch(() => trouble('This browser didn’t let the page use the clipboard. Press ⌘C instead.'))
      .finally(() => { if (writing === done) writing = null })
  }
  newer()
  if (!pictured) return
  let due
  const png = new Promise((yes, no) => {
    picture_due = due = { yes, no }
    setTimeout(no, 8000)
  })
  png.catch(() => {})
  put({ ...all, 'image/png': png }).catch(() => { if (!page && picture_due === due) trouble('The picture couldn’t be put on the clipboard.') })
}

const page_in = html => html.includes('data-vampire') ? new DOMParser().parseFromString(html, 'text/html').querySelector('[data-vampire]')?.dataset.vampire ?? '' : ''

function take(files, html, text, at = null) {
  const items = page_in(html)
  if (!items && files.length) {
    unpack(files.filter(is_canvas))
    return place(files.filter(f => !is_canvas(f)), at)
  }
  tell({ Paste: { words: text.normalize('NFC'), items, at: at && { x: at[0], y: at[1] } } })
}

document.addEventListener('paste', e => {
  const c = e.clipboardData
  if (typing(e.target) && (c.getData('text/plain') || !c.files.length)) return
  e.preventDefault()
  take([...c.files], c.getData('text/html'), c.getData('text/plain'))
})

async function read_once() {
  const got = { files: [], 'text/html': '', 'text/plain': '' }
  for (const item of await navigator.clipboard.read()) {
    for (const t of item.types) {
      const b = await item.getType(t)
      if (t.startsWith('image/')) got.files.push(b); else if (t in got) got[t] += await b.text()
    }
  }
  return got
}

// What was read of the clipboard is void when something new comes on it meanwhile, such as the picture of what was copied.
const read = (more = 4) => read_once().catch(e => { if (!more || e.name === 'NotAllowedError') throw e; return read(more - 1) })

export async function paste(...at) {
  try {
    if (writing) await writing
    const got = await read()
    take(got.files, got['text/html'], got['text/plain'], at)
  } catch { trouble('This browser didn’t let the page read the clipboard. Press ⌘V instead.') }
}

// Text that is dropped on words is the browser's to put in.
const for_words = e => typing(e.target) && !e.dataTransfer.types.includes('Files')
addEventListener('dragover', e => {
  if (for_words(e)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
})
addEventListener('drop', e => {
  if (for_words(e)) return
  e.preventDefault()
  const d = e.dataTransfer
  take([...d.files], d.getData('text/html'), d.getData('text/uri-list').split('\n').find(l => l && l[0] !== '#')?.trim() || d.getData('text/plain'), [e.clientX, e.clientY])
})

function pick(accept, to) {
  const i = document.createElement('input')
  Object.assign(i, { type: 'file', accept, multiple: true })
  i.onchange = () => to([...i.files])
  i.click()
}
export const choose = () => pick('image/*', place)
// Some systems let nobody choose a file whose ending they don't know, if that is asked for.
export const choose_canvas = () => pick('', unpack)

export async function snap() {
  const box = document.getElementById('camera'), video = box.querySelector('video')
  let live
  try { live = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } } }) } catch {
    return trouble('There is no camera the page can use, or it wasn’t allowed to.')
  }
  video.srcObject = live
  box.onclose = async () => {
    const [w, h] = [video.videoWidth, video.videoHeight]
    let shot
    if (box.returnValue === 'take' && w) {
      const g = draw(w, h)
      g.drawImage(video, 0, 0)
      shot = g.canvas
    }
    for (const t of live.getTracks()) t.stop()
    video.srcObject = null
    if (shot) place([await shot.convertToBlob({ type: 'image/jpeg', quality: 0.9 })])
  }
  box.returnValue = ''
  box.showModal()
  video.play().catch(() => {})
}

const pad = 2
const pen = draw(8, 8, { willReadFrequently: true })
export function glyph(c, face, size, text, wide) {
  const font = px => `${face ? 600 : 400} ${px}px Inter, system-ui, sans-serif`
  pen.font = font(size)
  const k = Math.min(1, wide / pen.measureText(text).width) || 1
  pen.font = font(size * k)
  const m = pen.measureText(text)
  const left = Math.ceil(m.actualBoundingBoxLeft) + pad, up = Math.ceil(m.actualBoundingBoxAscent) + pad
  const w = Math.max(1, left + Math.ceil(m.actualBoundingBoxRight) + pad), h = Math.max(1, up + Math.ceil(m.actualBoundingBoxDescent) + pad)
  Object.assign(pen.canvas, { width: w, height: h })
  pen.font = font(size * k)
  pen.fillText(text, left, up)
  const { data } = pen.getImageData(0, 0, w, h)
  const [dx, dy] = [Math.round((wide - m.width) / 2) - left, -up]
  setTimeout(() => call('glyph', c | 0, face, size, w, h, dx, dy, data))
}

export async function art(name, data, w) {
  const g = draw(w, data.length / 4 / w)
  g.putImageData(new ImageData(data, w), 0, 0)
  const png = g.canvas.convertToBlob()
  if (!name) return png.then(picture_due.yes, picture_due.no)
  try { file(name, 'image/png', await png) } catch { trouble('This browser couldn’t make a picture that large. Save it as SVG or PDF instead.') }
}
