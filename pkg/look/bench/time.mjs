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
const time = (label, run) => {
  const t = []
  for (let i = 0; i < 80; i++) {
    const from = performance.now()
    run(i)
    if (i >= 20) t.push(performance.now() - from)
  }
  t.sort((x, y) => x - y)
  console.log(label.padEnd(36), t[30].toFixed(2), 'ms', t[57].toFixed(2), 'ms')
}
console.log(' '.repeat(36), 'median  95 %')
const by = i => (i % 16) / 8
time('all plates made anew', () => e.bench_fill(b, 7))
time('300 items, kept', i => e.bench_frame(b, 1, by(i), 0))
time('300 items, a card and arrows moving', i => e.bench_frame(b, 1, by(i), 1))
time('  drawing only what that changed', i => e.bench_frame(b, 1, by(i), 3))
time('300 items, sliding by 8 pixels', i => e.bench_frame(b, 1, by(i), 4))
time('300 items, one being edited', i => e.bench_frame(b, 1, by(i), 2))
time('twice the size, 75 in sight', i => e.bench_frame(b, 2, by(i), 0))
for (const [kind, name] of ['cards', 'shapes and notes', 'cards and arrows', 'ink'].entries()) {
  e.bench_fill(b, kind)
  time(`  only the ${name}`, i => e.bench_frame(b, 1, by(i), 0))
}
e.bench_fill(b, 6)
time('  the ground alone', i => e.bench_frame(b, 1, by(i), 0))
