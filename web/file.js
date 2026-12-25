// Files that are saved, and canvases as files: Blood has the canvas, and its pictures are put in and taken
// out here.
import { fit, name_of, trouble } from './pictures.js'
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

// The file ends with a sum over all that is before it, so that it shows when anything in it has changed.
const end_of = async bytes => `,"sum":"${Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('')}"}`
const END = 74
const is_whole = async bytes => new TextDecoder().decode(bytes.subarray(-END)) === await end_of(bytes.subarray(0, -END))

export async function save(name, head, pictures, lost) {
  const there = []
  for (const src of pictures) {
    try { there.push(`${JSON.stringify(src)}:"${await base64(await find(src))}"`) } catch {}
  }
  let whole
  // A text that is too long to make would be too long to read as well.
  try {
    const bytes = new TextEncoder().encode(`${head},"pictures":{${there}}`)
    whole = new Blob([bytes, await end_of(bytes)])
  } catch { return trouble('The pictures on this canvas are too large to go in one file.') }
  // A browser may put an ending of its own after the name when it knows the kind.
  file(name, 'application/octet-stream', whole)
  lost += pictures.length - there.length
  if (lost) trouble(lost === 1 ? 'A picture on this canvas can’t be found. The file is without it.' : `${lost} pictures on this canvas can’t be found. The file is without them.`)
}

export const is_canvas = file => /\.vampire$/i.test(file.name)

function bytes_of(text) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text)
  const c = atob(text), out = new Uint8Array(c.length)
  for (let i = 0; i < c.length; i++) out[i] = c.charCodeAt(i)
  return out
}

/** Open each file as a new canvas. What has none is given to Blood all the same, and so is one without the pictures
 *  that can't be read: it tells the person. */
export async function unpack(files) {
  for (const f of files) {
    let made, whole = false
    try {
      const bytes = new Uint8Array(await f.arrayBuffer())
      made = JSON.parse(new TextDecoder().decode(bytes))
      whole = await is_whole(bytes)
    } catch {}
    const { vampire, canvas, pictures } = made ?? {}, there = [], packed = []
    for (const [src, text] of Object.entries(pictures ?? {})) {
      try {
        const { bytes } = await fit(new Blob([bytes_of(text)]))
        there.push(bytes)
        packed.push({ src, size: bytes.length })
      } catch {}
    }
    try {
      const all = new Uint8Array(await new Blob(there).arrayBuffer())
      call('unpack', name_of(f), typeof vampire === 'number' ? vampire : NaN, +whole, JSON.stringify(canvas) ?? '', JSON.stringify(packed), all)
    } catch { trouble(`“${name_of(f)}” is too large to open here.`) }
  }
}
