// The trays of `page.Browser.store` in IndexedDB: a record to each line, under its tray, canvas and name.
// A line with the name of a picture has its bytes, if they are at hand.
// What waits for the server goes from the page to its tray, and leaves both only when the server has it.
import { tell } from './wasm.js'

const LINES = 'lines'
let db

const done = asked => new Promise((yes, no) => {
  asked.onsuccess = () => yes(asked.result)
  asked.onerror = () => no(asked.error)
})

/** Answers whether this browser keeps anything, which it may be set not to, and what pages left that are gone. */
export async function open() {
  try {
    const asked = indexedDB.open('vampire', 1)
    asked.onupgradeneeded = () => asked.result.createObjectStore(LINES)
    db = await done(asked)
    const left = []
    await Promise.all((await pages()).map(async page => {
      const all = await take(page)
      if (!all) return
      known.add(page)
      left.push(...all)
    }))
    return { keeps: true, left }
  } catch {
    db = undefined
    return { keeps: false, left: [] }
  }
}

// What is asked for in one go is kept in one go.
let changes = [], last
export function change(c) {
  if (!db) return
  if (!changes.length) last = Promise.resolve().then(keep)
  changes.push(c)
}

/** When all that was given to `change` is kept, or can't be. */
export const kept = () => last

export const pictures = new Map()
const PICTURE = 'picture/'
const src_of = name => name.startsWith(PICTURE) && name.slice(PICTURE.length)

const failed = new Set()
const name_of = c => `${c.tray} ${c.canvas}`

const keep = () => new Promise(yes => {
  for (const c of changes) if (c.whole) failed.delete(name_of(c))
  const now = changes.filter(c => !failed.has(name_of(c)))
  changes = []
  const fail = () => {
    for (const { canvas, tray } of now) {
      failed.add(name_of({ canvas, tray }))
      tell({ Unkept: { canvas, tray } })
    }
    yes()
  }
  try {
    const t = db.transaction(LINES, 'readwrite'), lines = t.objectStore(LINES)
    t.oncomplete = yes
    t.onabort = fail
    for (const { canvas, tray, whole, add, drop } of now) {
      if (whole) lines.delete(IDBKeyRange.bound([tray, canvas], [tray, canvas, []]))
      for (const name of drop) lines.delete([tray, canvas, name])
      for (const { name, text } of add) lines.put(pictures.get(src_of(name)) ?? text, [tray, canvas, name])
    }
    t.commit()
    for (const { drop } of now) for (const name of drop) pictures.delete(src_of(name))
  } catch { fail() }
})

// A page holds a lock with its name, which is let go when the page is gone, however that came about.
// Then one of the others takes the lock, and the page's trays with it.
const { locks } = navigator
const for_life = () => new Promise(() => {})
const known = new Set()
let me

export async function hold(page) {
  me = page
  if (!db) return
  known.add(page)
  const others = new BroadcastChannel('pages')
  others.onmessage = e => inherit(e.data)
  locks.request(page, () => {
    others.postMessage(page)
    return for_life()
  })
  for (const { name } of (await locks.query()).held) inherit(name)
  for (const name of await pages()) inherit(name)
}

// The same page loaded again asks at once, so the others leave it a while.
const AGAIN = 2000

async function inherit(page) {
  if (known.has(page)) return
  known.add(page)
  let all
  while (!(all = await take(page))) {
    await locks.request(page, () => {})
    await new Promise(r => setTimeout(r, AGAIN))
  }
  if (all.length) tell({ Left: { all } })
}

// The trays of a page, or nothing while it isn't gone.
const take = page => new Promise((yes, no) => locks.request(page, { ifAvailable: true }, async lock => {
  const all = lock && await trays(page)
  yes(all)
  return all?.length && for_life()
}).catch(no))

const pages = async () => [...new Set((await done(db.transaction(LINES).objectStore(LINES).getAllKeys())).map(([tray]) => tray.split('.')[0]))]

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

// A picture that couldn't be kept is only in the page it was put on, so each that is open is asked.
const line = new BroadcastChannel('pictures'), waits = new Map()
line.onmessage = ({ data: { id, src, ...said } }) => src ? line.postMessage({ id, page: me, file: pictures.get(src) }) : waits.get(id)?.(said)

const ANSWER = 2000

// An error when a page doesn't answer. Without locks nobody knows which there are, so then it is none.
async function from_pages(src) {
  const { held } = db ? await locks.query() : { held: [{}] }
  const client = page => held.find(l => l.name === page)?.clientId
  const left = new Set(held.map(l => l.clientId ?? 'any'))
  left.delete(client(me))
  if (!left.size) return
  const id = crypto.randomUUID()
  return new Promise((yes, no) => {
    waits.set(id, ({ page, file }) => {
      left.delete(client(page))
      if (file || !left.size) yes(file)
    })
    line.postMessage({ id, src })
    setTimeout(db ? no : yes, ANSWER)
  }).finally(() => waits.delete(id))
}

async function from_trays(src) {
  if (!db) return
  const lines = db.transaction(LINES).objectStore(LINES)
  for (const key of await done(lines.getAllKeys())) {
    const file = src_of(key[2]) === src && await done(lines.get(key))
    if (file instanceof Blob) return file
  }
}

/** Have a picture at hand that waits for the server in some page or tray. Answers whether every page said
 * what it has: if so, and it isn't at hand now, only the server can have it. */
export async function seek(src) {
  let sure = true
  const file = await from_pages(src).catch(() => { sure = false }) ?? await from_trays(src)
  if (file) pictures.set(src, file)
  return sure
}
