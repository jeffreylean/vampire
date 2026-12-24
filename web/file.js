// Files that are saved, and canvases as files: Blood has the canvas, and its pictures are put in and taken
// out here.
import { trouble } from './pictures.js'
import { find } from './store.js'
import { call } from './wasm.js'

export function file(name, kind, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data], { type: kind }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

const base64 = blob => new Promise((yes, no) => {
  const r = new FileReader()
  r.onload = () => yes(r.result.slice(r.result.indexOf(',') + 1))
  r.onerror = () => no(r.error)
  r.readAsDataURL(blob)
})

export async function save(name, head, pictures) {
  const there = []
  for (const src of pictures) {
    try { there.push(`${JSON.stringify(src)}:"${await base64(await find(src))}"`) } catch {}
  }
  let text
  // A text that is too long to make would be too long to read as well.
  try { text = `${head},"pictures":{${there}}}` } catch { return trouble('The pictures on this canvas are too large to go in one file.') }
  // A browser may put an ending of its own after the name when it knows the kind.
  file(name, 'application/octet-stream', text)
  const lost = pictures.length - there.length
  if (lost) trouble(lost === 1 ? 'A picture on this canvas can’t be found. The file is without it.' : `${lost} pictures on this canvas can’t be found. The file is without them.`)
}

export const is_canvas = file => /\.vampire$/i.test(file.name)

function bytes_of(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text)
  const c = atob(text), out = new Uint8Array(c.length)
  for (let i = 0; i < c.length; i++) out[i] = c.charCodeAt(i)
  return out
}

/** Open each file as a new canvas. What has none is given to Blood all the same: it tells the person. */
export async function unpack(files) {
  for (const f of files) {
    let made
    try { made = JSON.parse(await f.text()) } catch {}
    const { vampire, canvas, pictures } = made ?? {}, there = [], packed = []
    for (const [src, text] of Object.entries(pictures ?? {})) {
      let bytes
      try { bytes = bytes_of(text) } catch { bytes = new Uint8Array() }
      there.push(bytes)
      packed.push({ src, size: bytes.length })
      // A browser that is slow at this has time for other things in between.
      await new Promise(go_on => setTimeout(go_on))
    }
    try {
      const all = new Uint8Array(await new Blob(there).arrayBuffer())
      call('unpack', f.name, Number(vampire), JSON.stringify(canvas) ?? '', JSON.stringify(packed), all)
    } catch { trouble(`“${f.name}” is too large to open here.`) }
  }
}
