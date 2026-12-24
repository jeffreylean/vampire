// Talking to the WebAssembly: texts and bytes in and out of its memory, one call at a time.

const from = new TextDecoder(), to = new TextEncoder()
let wasm, page, inside = false
const later = []

export const memory = () => wasm.memory.buffer
export const bytes = (at, n) => new Uint8Array(wasm.memory.buffer, at >>> 0, n >>> 0)
export const words = (at, n) => from.decode(bytes(at, n))

export function open(instance) {
  wasm = instance.exports
  wasm.__wasm_call_ctors()
  page = wasm.canvas_open()
}

// What a call asks of the browser can set off events at once. Those wait until it is done, and what comes before
// there is a page waits for that.
export function call(name, ...args) {
  if (inside || !wasm) return void later.push([name, ...args])
  const held = []
  const flat = args.flatMap(a => {
    if (typeof a === 'string') a = to.encode(a)
    if (typeof a !== 'object') return [a]
    const at = wasm.blood_alloc(a.byteLength || 1, 16) >>> 0
    if (!at) throw new Error('out of memory')
    held.push([at, a.byteLength || 1])
    bytes(at, a.byteLength).set(a)
    return [at, a.byteLength]
  })
  let out
  inside = true
  try {
    out = wasm['canvas_' + name](page, ...flat)
    for (const [at, n] of held) wasm.blood_free(at, n)
  } catch (e) {
    window.fail('Something went wrong in Vampire. Load the page again to go on: what you did is kept.')
    throw e
  }
  inside = false
  while (later.length) call(...later.shift())
  return out
}

export const tell = news => !!call('tell', JSON.stringify(news))
