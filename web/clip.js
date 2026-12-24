// What goes in and out of the page besides the server's texts: the clipboard, files, the camera, and
// letters drawn with the system's fonts.
import { call, tell } from './wasm.js'
import { typing } from './field.js'
import { draw, place, trouble } from './pictures.js'

// The clipboard. An event's own holds for as long as the event does; the other is asked for.
let now = null, picture_due = null, writing = null
for (const name of ['copy', 'cut']) {
  document.addEventListener(name, e => {
    if (typing(e.target)) return
    e.preventDefault()
    now = e.clipboardData
    tell({ Clip: { cut: name === 'cut' } })
    now = null
  })
}

const safe = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`)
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
  picture_due?.()
  if (!pictured) return
  const png = new Promise((yes, no) => {
    picture_due = yes
    setTimeout(no, 8000)
  })
  png.catch(() => {})
  put({ ...all, 'image/png': png }).catch(() => { if (!page) trouble('This browser didn’t let the page put a picture on the clipboard.') })
}

const page_in = html => html.includes('data-vampire') ? new DOMParser().parseFromString(html, 'text/html').querySelector('[data-vampire]')?.dataset.vampire ?? '' : ''

function take(files, html, text, at) {
  const items = page_in(html)
  if (!items && files.length) return place(files, at)
  tell({ Paste: { words: text.normalize('NFC'), items } })
}

document.addEventListener('paste', e => {
  const c = e.clipboardData
  if (typing(e.target) && (c.getData('text/plain') || !c.files.length)) return
  e.preventDefault()
  take([...c.files], c.getData('text/html'), c.getData('text/plain'))
})

async function read() {
  const got = { files: [], 'text/html': '', 'text/plain': '' }
  for (const item of await navigator.clipboard.read()) {
    for (const t of item.types) {
      const b = await item.getType(t)
      if (t.startsWith('image/')) got.files.push(b); else if (t in got) got[t] += await b.text()
    }
  }
  return got
}

export async function paste() {
  try {
    if (writing) await writing
    // The picture of what was copied may come in the middle, and what was read of the rest is void then.
    const got = await read().catch(e => { if (e.name === 'NotAllowedError') throw e; return read() })
    take(got.files, got['text/html'], got['text/plain'])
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
  tell({ Point: { what: 'Move', id: 1, by: 'Mouse', button: 0, x: e.clientX, y: e.clientY, press: 0, mods: 0, trail: [] } })
  take([...d.files], d.getData('text/html'), d.getData('text/uri-list').split('\n').find(l => l && l[0] !== '#')?.trim() || d.getData('text/plain'), [e.clientX, e.clientY])
})

export function choose() {
  const i = document.createElement('input')
  Object.assign(i, { type: 'file', accept: 'image/*', multiple: true })
  i.onchange = () => place([...i.files])
  i.click()
}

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
export function glyph(c, face, size, text, wide, share) {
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
  if (!share) setTimeout(() => call('glyph', c | 0, face, size, w, h, dx, dy, data))
  else fetch(`/api/glyphs?${new URLSearchParams({ c, face, size, w, h, dx, dy })}`, { method: 'POST', body: data }).catch(() => {})
}

export function file(name, kind, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: kind }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

export async function art(name, data, w) {
  const g = draw(w, data.length / 4 / w)
  g.putImageData(new ImageData(data, w), 0, 0)
  const png = g.canvas.convertToBlob()
  if (!name) return picture_due?.(png)
  try { file(name, 'image/png', await png) } catch { trouble('This browser couldn’t make a picture that large. Save it as SVG or PDF instead.') }
}
