// Pictures on their way to the canvases, and from them to the screen.
import { call, tell } from './wasm.js'
import { pictures, seek } from './store.js'

export const trouble = why => tell({ Trouble: { why } })
const assets = name => `/api/canvases/${encodeURIComponent(name)}/assets`

export const draw = (w, h, how) => {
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

// What the server takes; anything else is drawn anew.
const BYTES = 30 * 1024 * 1024, SIDE = 32768, PIXELS = 2 ** 26
const taken = async file => /^(\x89PNG|\xff\xd8\xff|RIFF....WEBP)/s.test(String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer())))

async function fit(file) {
  const art = await decoded(file)
  const [w, h] = [art.width || 512, art.height || 512]
  if (file.size <= BYTES && Math.max(w, h) <= SIDE && w * h <= PIXELS && await taken(file)) return { file, w, h }
  const k = Math.min(1, 4096 / Math.max(w, h))
  const g = draw(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
  g.drawImage(art, 0, 0, g.canvas.width, g.canvas.height)
  const as_photo = () => g.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
  let out = await (file.size > BYTES ? as_photo() : g.canvas.convertToBlob())
  if (out.size > BYTES) out = await as_photo()
  return { file: out, w: g.canvas.width, h: g.canvas.height }
}

let canvas = ''
export const watch = name => { canvas = name }

/** Put files down on the open canvas, at a point of the page if there is one. */
export async function place(files, at) {
  const to = canvas
  let nth = 0
  for (const f of files) {
    if (f.type && !f.type.startsWith('image/')) {
      trouble(`“${f.name}” isn’t a picture. Only pictures can be put on a canvas.`)
      continue
    }
    let got
    try {
      got = await fit(f)
      got.bytes = new Uint8Array(await got.file.arrayBuffer())
    } catch {
      trouble(`${f.name ? `“${f.name}”` : 'That picture'} can’t be read.`)
      continue
    }
    call('place', to, got.w, got.h, at ? 1 : 0, at?.[0] ?? 0, at?.[1] ?? 0, nth++, got.bytes)
  }
}

const get = async url => {
  const got = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (got.ok || got.status === 404) return got
  throw new Error(`${url}: ${got.status}`)
}

// The bytes of a picture, and whether its canvas may lack them. Nothing when there is none, and an error
// when that can't be said now.
async function find(of, src) {
  const from = name => get(`${assets(name)}/${encodeURIComponent(src)}`)
  let sure = true
  if (!pictures.has(src)) {
    const own = await from(of).catch(() => {})
    if (own?.ok) return { file: await own.blob(), lacks: false }
    sure = await seek(src)
  }
  if (pictures.has(src)) return { file: pictures.get(src), lacks: true }
  for (const name of ['shelf', ...(await (await get('/api/canvases')).json()).map(c => c.name)]) {
    const got = await from(name)
    if (got.ok) return { file: await got.blob(), lacks: name !== of }
  }
  if (!sure) throw new Error(`${src} may be in a page that doesn't answer`)
}

export async function send(id, to, src) {
  let status = 0, said = ''
  try {
    const found = await find(to, src)
    if (found?.lacks) {
      const got = await fetch(assets(to), { method: 'POST', body: found.file, signal: AbortSignal.timeout(60000) })
      said = await got.text()
      status = got.status
    } else status = found ? 200 : 410
  } catch {}
  call('answer', id, status, said)
}

// One after the other, so that many don't hold the page up.
let turn = Promise.resolve()
export const picture = (of, src, side) => { turn = turn.then(() => load(of, src, side)) }

async function load(of, src, side) {
  const lost = none => tell({ Lost: { canvas: of, src, none } })
  let found
  try { found = await find(of, src) } catch { return lost(false) }
  if (!found) return lost(true)
  try {
    const art = await decoded(found.file)
    const k = Math.min(1, side / Math.max(art.width, art.height))
    const [w, h] = [Math.max(1, Math.round(art.width * k)), Math.max(1, Math.round(art.height * k))]
    const g = draw(w, h, { willReadFrequently: true })
    g.drawImage(art, 0, 0, w, h)
    art.close?.()
    call('picture', of, src, w, h, found.lacks ? 1 : 0, g.getImageData(0, 0, w, h).data)
  } catch { lost(true) }
}
