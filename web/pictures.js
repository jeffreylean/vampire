// Pictures on their way to the canvases, and from them to the screen.
import { call, tell } from './wasm.js'
import { find } from './store.js'

export const trouble = why => tell({ Trouble: { why } })
/** What a file is called where something is said of it: between “ and ”, so it has none of its own. */
export const name_of = file => file.name.replace(/[“”]/g, '"')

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

// What a canvas takes; anything else is drawn anew.
const BYTES = 30 * 1024 * 1024, SIDE = 32768, PIXELS = 2 ** 26
const taken = async file => /^(\x89PNG|\xff\xd8\xff|RIFF....WEBP)/s.test(String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer())))

/** A picture as a canvas takes it. What isn't one throws. */
export async function fit(file) {
  const art = await decoded(file)
  const got = async (file, w, h) => ({ bytes: new Uint8Array(await file.arrayBuffer()), w, h })
  try {
    const [w, h] = [art.width || 512, art.height || 512]
    if (file.size <= BYTES && Math.max(w, h) <= SIDE && w * h <= PIXELS && await taken(file)) return await got(file, w, h)
    const k = Math.min(1, 4096 / Math.max(w, h))
    const g = draw(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)))
    g.drawImage(art, 0, 0, g.canvas.width, g.canvas.height)
    const as_photo = () => g.canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
    let out = await (file.size > BYTES ? as_photo() : g.canvas.convertToBlob())
    if (out.size > BYTES) out = await as_photo()
    return await got(out, g.canvas.width, g.canvas.height)
  } finally { art.close?.() }
}

let canvas = ''
export const watch = name => { canvas = name }

/** Put files down on the open canvas, at a point of the page if there is one. */
export async function place(files, at) {
  const to = canvas
  let nth = 0
  for (const f of files) {
    if (f.type && !f.type.startsWith('image/')) {
      trouble(`“${name_of(f)}” isn’t a picture. Only pictures can be put on a canvas.`)
      continue
    }
    let got
    try { got = await fit(f) } catch {
      trouble(`${f.name ? `“${name_of(f)}”` : 'That picture'} can’t be read.`)
      continue
    }
    call('place', to, got.w, got.h, at ? 1 : 0, at?.[0] ?? 0, at?.[1] ?? 0, nth++, got.bytes)
  }
}

// One after the other, so that many don't hold the page up.
let turn = Promise.resolve()
export const picture = (src, side) => { turn = turn.then(() => load(src, side)) }

async function load(src, side) {
  const lost = none => tell({ Lost: { src, none } })
  let file
  try { file = await find(src) } catch { return lost(false) }
  if (!file) return lost(true)
  try {
    const art = await decoded(file)
    const k = Math.min(1, side / Math.max(art.width, art.height))
    const [w, h] = [Math.max(1, Math.round(art.width * k)), Math.max(1, Math.round(art.height * k))]
    const g = draw(w, h, { willReadFrequently: true })
    g.drawImage(art, 0, 0, w, h)
    art.close?.()
    call('picture', src, w, h, g.getImageData(0, 0, w, h).data)
  } catch { lost(true) }
}
