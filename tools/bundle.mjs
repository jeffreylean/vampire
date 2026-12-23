// Put the page, the script, the fonts and canvas.wasm in one file that opens with a double click.
import { readFileSync, writeFileSync } from 'node:fs'
const web = new URL('../web/', import.meta.url)
const text = name => readFileSync(new URL(name, web), 'utf8')
const files = Object.fromEntries(['canvas.wasm', 'Inter-400.ttf', 'Inter-600.ttf'].map(n => [n, readFileSync(new URL(n, web)).toString('base64')]))
const page = text('index.html').replace('<script type="module" src="host.js"></script>',
  () => `<script>globalThis.BLOOD_CANVAS = ${JSON.stringify(files)}</script>\n<script type="module">\n${text('host.js')}</script>`)
writeFileSync(new URL('../vampire.html', import.meta.url), page)
