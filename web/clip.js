// What goes in and out of the page besides the server's texts: the clipboard, files, pictures, the
// camera, and letters drawn with the system's fonts.
import { call, tell } from './wasm.js'
import { typing } from './field.js'

let canvas = ''
export const watch = name => { canvas = name }
const trouble = why => tell({ Trouble: { why } })
const assets = name => `/api/canvases/${encodeURIComponent(name)}/assets`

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

function take(files, html, text, at = []) {
  const items = page_in(html)
  if (!items && files.length) return upload(files, at)
  tell({ Paste: { words: text.normalize('NFC'), items } })
}

document.addEventListener('paste', e => {
  if (typing(e.target)) return
  e.preventDefault()
  const c = e.clipboardData
  take([...c.files], c.getData('text/html'), c.getData('text/plain'))
})

export async function paste() {
  try {
    if (writing) await writing
    const got = { files: [], 'text/html': '', 'text/plain': '' }
    for (const item of await navigator.clipboard.read()) {
      for (const t of item.types) {
        const b = await item.getType(t)
        if (t.startsWith('image/')) got.files.push(b); else if (t in got) got[t] += await b.text()
      }
    }
    take(got.files, got['text/html'], got['text/plain'])
  } catch { trouble('This browser didn’t let the page read the clipboard. Press ⌘V instead.') }
}

addEventListener('dragover', e => {
  if (typing(e.target)) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
})
addEventListener('drop', e => {
  if (typing(e.target)) return
  e.preventDefault()
  const d = e.dataTransfer
  tell({ Point: { what: 'Move', id: 1, by: 'Mouse', button: 0, x: e.clientX, y: e.clientY, press: 0, mods: 0, trail: [] } })
  take([...d.files], d.getData('text/html'), d.getData('text/uri-list').split('\n').find(l => l && l[0] !== '#')?.trim() || d.getData('text/plain'), [e.clientX, e.clientY])
})

// Pictures on their way to the server: as they are if it takes them, and drawn anew if not.
const MOST = 30 * 1024 * 1024
const draw = (w, h, how) => {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', how)
  g.imageSmoothingQuality = 'high'
  return g
}

async function decoded(file) {
  if (file.type !== 'image/svg+xml') return createImageBitmap(file, { imageOrientation: 'from-image' })
  const img = new Image()
  img.src = URL.createObjectURL(file)
  await img.decode()
  URL.revokeObjectURL(img.src)
  return img
}

async function fit(file, small) {
  if (!small && /^image\/(png|jpeg|webp)$/.test(file.type) && file.size <= MOST) return file
  const art = await decoded(file)
  const k = Math.min(1, 4096 / Math.max(art.width, art.height)) || 1
  const g = draw(Math.max(1, Math.round((art.width || 512) * k)), Math.max(1, Math.round((art.height || 512) * k)))
  g.drawImage(art, 0, 0, g.canvas.width, g.canvas.height)
  return g.canvas.convertToBlob(small || file.size > MOST ? { type: 'image/jpeg', quality: 0.92 } : {})
}

async function reach(url, body) {
  for (let tries = 0; ; tries++) {
    try { return await fetch(url, body && { method: 'POST', body }) } catch (e) {
      if (tries === 40) throw e
      if (body && !tries) trouble('The server isn’t answering. The picture is sent when it is back.')
      await new Promise(r => setTimeout(r, 1500))
    }
  }
}

export async function upload(files, at = []) {
  const to = canvas
  let nth = 0
  for (const f of files) {
    if (f.type && !f.type.startsWith('image/')) {
      trouble(`“${f.name}” isn’t a picture. Only pictures can be put on a canvas.`)
      continue
    }
    try {
      let got = await reach(assets(to), await fit(f))
      if (got.status === 413) got = await reach(assets(to), await fit(f, true))
      const said = await got.json()
      if (got.ok) tell({ Image: { canvas: to, src: said.src, w: said.w, h: said.h, at, nth: nth++ } }); else trouble(`That picture couldn’t be kept: ${said.error}`)
    } catch { trouble(`${f.name ? `“${f.name}”` : 'That picture'} can’t be read.`) }
  }
}

export function choose() {
  const i = document.createElement('input')
  Object.assign(i, { type: 'file', accept: 'image/*', multiple: true })
  i.onchange = () => upload([...i.files])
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
    if (shot) upload([await shot.convertToBlob({ type: 'image/jpeg', quality: 0.9 })])
  }
  box.returnValue = ''
  box.showModal()
  video.play().catch(() => {})
}

// Pictures on their way in, one after the other, so that many don't hold the page up.
let turn = Promise.resolve()
export const picture = (of, src, side) => { turn = turn.then(() => load(of, src, side)) }

// Every canvas but the one a picture is missing from, the shelf first.
const others = async of => ['shelf', ...(await (await reach('/api/canvases')).json()).map(c => c.name)].filter(name => name !== of)

async function load(of, src, side) {
  try {
    let got = await reach(`${assets(of)}/${src}`)
    for (const other of got.ok ? [] : await others(of)) {
      got = await reach(`${assets(other)}/${src}`)
      if (!got.ok) continue
      await reach(assets(of), await got.clone().blob())
      break
    }
    if (!got.ok) throw new Error(got.status)
    const art = await decoded(await got.blob())
    const k = Math.min(1, side / Math.max(art.width, art.height))
    const [w, h] = [Math.max(1, Math.round(art.width * k)), Math.max(1, Math.round(art.height * k))]
    const g = draw(w, h, { willReadFrequently: true })
    g.drawImage(art, 0, 0, w, h)
    art.close?.()
    call('picture', of, src, w, h, g.getImageData(0, 0, w, h).data)
  } catch { tell({ Lost: { canvas: of, src } }) }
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
