import { readFileSync } from 'node:fs'
const [wasm, web] = process.argv.slice(2)
const { instance } = await WebAssembly.instantiate(readFileSync(wasm))
const e = instance.exports
e.__wasm_call_ctors?.()
const b = e.bench_open()
for (const name of ['Inter-400.ttf', 'Inter-600.ttf']) {
  const bytes = readFileSync(`${web}/${name}`)
  const p = e.blood_alloc(bytes.length, 16) >>> 0
  new Uint8Array(e.memory.buffer, p, bytes.length).set(bytes)
  if (!e.bench_font(b, p, bytes.length)) throw Error(name)
  e.blood_free(p, bytes.length)
}
const time = (label, k, kind) => {
  const t = []
  for (let i = 0; i < 80; i++) {
    const from = performance.now()
    e.bench_frame(b, k, (i % 16) / 8, kind)
    if (i >= 20) t.push(performance.now() - from)
  }
  t.sort((x, y) => x - y)
  console.log(label.padEnd(30), t[30].toFixed(2), 'ms', t[57].toFixed(2), 'ms')
}
console.log(' '.repeat(30), 'median  95 %')
time('all 300, whole board', 1, 3)
time('  the ground alone', 1, 4)
time('  ground and 100 cards', 1, 0)
time('  ground and 100 arrows', 1, 1)
time('  ground and 100 ink strokes', 1, 2)
time('twice the size, 75 in sight', 2, 3)
time('one picture over it all', 1, 5)
