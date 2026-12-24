// The trays of `page.Browser.store` in IndexedDB: a record to each line, under its tray, canvas and name.
// A line with the name of a picture has its bytes, if they are at hand.
import { tell } from './wasm.js'

const LINES = 'lines'
let db

const done = asked => new Promise((yes, no) => {
  asked.onsuccess = () => yes(asked.result)
  asked.onerror = () => no(asked.error)
})

/** Answers whether this browser keeps anything: it may be set not to. */
export async function open() {
  try {
    const asked = indexedDB.open('vampire', 1)
    asked.onupgradeneeded = () => asked.result.createObjectStore(LINES)
    db = await done(asked)
  } catch {}
  return !!db
}

// What is asked for in one go is kept in one go.
let changes = []
export function change(c) {
  if (!db) return
  if (!changes.length) queueMicrotask(keep)
  changes.push(c)
}

export const pictures = new Map()
const PICTURE = 'picture/'
const src_of = name => name.startsWith(PICTURE) && name.slice(PICTURE.length)

const failed = new Set()
const name_of = c => `${c.tray} ${c.canvas}`

function keep() {
  for (const c of changes) if (c.whole) failed.delete(name_of(c))
  const now = changes.filter(c => !failed.has(name_of(c)))
  changes = []
  const fail = () => {
    for (const { canvas, tray } of now) {
      failed.add(name_of({ canvas, tray }))
      tell({ Unkept: { canvas, tray } })
    }
  }
  try {
    const t = db.transaction(LINES, 'readwrite'), lines = t.objectStore(LINES)
    t.onabort = fail
    for (const { canvas, tray, whole, add, drop } of now) {
      if (whole) lines.delete(IDBKeyRange.bound([tray, canvas], [tray, canvas, []]))
      for (const name of drop) lines.delete([tray, canvas, name])
      for (const { name, text } of add) lines.put(pictures.get(src_of(name)) ?? text, [tray, canvas, name])
    }
    t.commit()
    for (const { drop } of now) for (const name of drop) pictures.delete(src_of(name))
  } catch { fail() }
}

// A page holds a lock with its name, which is let go when the page is gone, however that came about.
// Then one of the others takes the lock, and the page's trays with it.
const { locks } = navigator
const for_life = () => new Promise(() => {})
const known = new Set()

export async function hold(page) {
  if (!db) return
  known.add(page)
  const pages = new BroadcastChannel('pages')
  pages.onmessage = e => inherit(e.data)
  locks.request(page, () => {
    pages.postMessage(page)
    return for_life()
  })
  for (const { name } of (await locks.query()).held) inherit(name)
  for (const [tray] of await done(db.transaction(LINES).objectStore(LINES).getAllKeys())) inherit(tray.split('.')[0])
}

// The same page loaded again asks at once, so the others leave it a while.
const AGAIN = 2000

async function inherit(page) {
  if (known.has(page)) return
  known.add(page)
  let left
  while (!left) {
    left = await new Promise(yes => locks.request(page, { ifAvailable: true }, async lock => {
      const all = lock && await trays(page)
      yes(all)
      return all?.length && for_life()
    }))
    if (!left) {
      await locks.request(page, () => {})
      await new Promise(r => setTimeout(r, AGAIN))
    }
  }
  for (const tray of left) tell({ Left: tray })
}

async function trays(page) {
  const lines = db.transaction(LINES).objectStore(LINES), of = IDBKeyRange.bound([`${page}.`], [`${page}/`])
  const [keys, texts] = await Promise.all([done(lines.getAllKeys(of)), done(lines.getAll(of))])
  const out = []
  keys.forEach(([tray, canvas, name], i) => {
    if (out.at(-1)?.tray !== tray) out.push({ canvas, tray, lines: [] })
    const text = typeof texts[i] === 'string' ? texts[i] : ''
    if (texts[i] !== text) pictures.set(src_of(name), texts[i])
    out.at(-1).lines.push({ name, text })
  })
  return out
}
