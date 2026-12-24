// The canvases, kept in IndexedDB. The log is one list for all of them, which the browser itself puts in
// order, however many tabs write to it. What is kept is told to every tab.
import { call, tell } from './wasm.js'

let db
export const tabs = new BroadcastChannel('vampire')

const done = asked => new Promise((yes, no) => {
  asked.onsuccess = () => yes(asked.result)
  asked.onerror = () => no(asked.error)
})
const lost = () => window.fail('Vampire can’t get at your canvases any more. Load the page again to go on.')

/** Answers whether this browser keeps anything, which it may be set not to. */
export async function open() {
  try {
    const asked = indexedDB.open('vampire', 2)
    asked.onupgradeneeded = e => {
      const made = asked.result
      if (e.oldVersion) {
        made.deleteObjectStore('lines')
        for (const name of Object.keys(localStorage)) if (/^(light|last|view\/.*)$/.test(name)) localStorage.removeItem(name)
      }
      for (const name of ['canvases', 'trash', 'boards', 'pictures']) made.createObjectStore(name)
      const log = made.createObjectStore('log', { keyPath: 'n', autoIncrement: true })
      log.createIndex('of', ['canvas', 'n'])
      log.createIndex('key', 'key', { unique: true })
    }
    asked.onblocked = () => window.fail('An older Vampire is open in another tab. Close that tab, then load this page again.')
    db = await done(asked)
  } catch (e) {
    // A newer Vampire has been here, and this page is an old one.
    if (e.name === 'VersionError') throw e
    return false
  }
  db.onclose = db.onversionchange = () => {
    db.close()
    lost()
  }
  await take_up()
  return true
}

// Of pictures, those that aren't in the database yet.
const pictures = new Map()
export const own = (src, bytes) => pictures.set(src, new Blob([bytes]))
export const find = async src => pictures.get(src) ?? (db && done(db.transaction('pictures').objectStore('pictures').get(src)))

// All of it is kept, or nothing. No `commit` here: after that, a key that is there already ends it all.
const write = all => new Promise((yes, no) => {
  const t = db.transaction(db.objectStoreNames, 'readwrite'), into = name => t.objectStore(name)
  t.oncomplete = yes
  t.onabort = () => no(t.error)
  for (const [src, file] of pictures) into('pictures').put(file, src)
  for (const { canvas, row, heard, entries, board, trash } of all) {
    // A page that hasn't heard all there is can't be sure of the row.
    if (row) into('log').index('of').getKey(IDBKeyRange.bound([canvas, heard], [canvas, Infinity], true)).onsuccess = e => {
      into('canvases').put({ ...row, sure: e.target.result === undefined }, canvas)
    }
    for (const { key, text } of entries ?? []) {
      into('log').add({ canvas, key, text }).onerror = e => {
        if (e.target.error.name !== 'ConstraintError') return
        // It is there already.
        e.preventDefault()
        e.stopPropagation()
      }
    }
    if (board) into('boards').put(board, canvas)
    if (trash) into('trash').put(Date.now(), canvas)
    if (trash === false) into('trash').delete(canvas)
  }
})

// What is asked for in one go is kept in one go, and one after the other: what comes after an append that
// fails must not get ahead of it.
let asked = [], now = [], through
function ask(change) {
  asked.push(change)
  through ??= keep_all()
}
async function keep_all() {
  await null
  while (asked.length) {
    now = asked.filter(goes)
    asked = []
    if (now.length) await keep()
    now = []
  }
  through = undefined
}

// After entries that couldn't be kept, the appends for their canvas wait for one that has all of them `again`.
const failed = new Set()
function goes({ canvas, row, again }) {
  if (again) failed.delete(canvas)
  return !row || !failed.has(canvas)
}

// What pages that went have left goes in first, so nothing newer gets ahead of it. Answers what is new.
async function put(all) {
  const names = left(), whole = [...names.flatMap(left_in), ...all], pictured = pictures.size > 0
  try { if (whole.length) await write(whole) } catch (e) {
    if (names.length) wait_for_room(true)
    throw e
  }
  wait_for_room(false)
  names.forEach(name => localStorage.removeItem(name))
  const news = [...new Set(whole.filter(c => !c.board).map(c => c.canvas))].map(canvas => ({ canvas, pictured }))
  news.forEach(n => tabs.postMessage(n))
  return news
}
const nth = name => parseInt(name.slice(LEFT.length)) || 0
const left = () => Object.keys(localStorage).filter(name => name.startsWith(LEFT)).sort((a, b) => nth(a) - nth(b))
// What can't be kept as it is would be in the way of all that follows.
const is_text = x => typeof x === 'string'
const fits = c => is_text(c.canvas) && (!c.row || typeof c.heard === 'number') && (c.entries ?? []).every(e => is_text(e.key) && is_text(e.text))
function left_in(name) {
  try { return JSON.parse(localStorage.getItem(name)).filter(fits) } catch { return [] }
}
const tell_all = news => news.forEach(n => tell({ Stirred: n }))
const take_up = () => put([]).then(tell_all, () => {})

// What is left and finds no room is tried again until it does, and the page is told meanwhile.
let waits = false, again
function wait_for_room(on) {
  clearTimeout(again)
  if (on) again = setTimeout(take_up, 5000)
  if (on !== waits) tell({ Waits: { on } })
  waits = on
}

let lasts = false
async function keep() {
  const with_it = [...pictures.keys()]
  let news
  try { news = await put(now) } catch {
    const lost = now.filter(c => c.row)
    for (const c of lost) if (c.entries.length) failed.add(c.canvas)
    for (const canvas of new Set(lost.map(c => c.canvas))) tell({ Unkept: { canvas } })
    if (now.some(c => 'trash' in c)) tell({ Trouble: { why: 'This browser didn’t let the page change what is in the trash.' } })
    return
  }
  for (const src of with_it) pictures.delete(src)
  tell_all(news)
  if (lasts || !now.some(c => c.entries?.length)) return
  lasts = true
  navigator.storage?.persist?.()
}

export const append = ({ canvas, title, changed, items, ...rest }) => ask({ canvas, row: { title, changed, items }, ...rest })
export const board = (canvas, n, text) => ask({ canvas, board: { n, text } })
export const trash = (canvas, on) => ask({ canvas, trash: on })

// A page that goes can't wait for what isn't through yet, and the browser may drop it. So the others that
// are open keep it, or the next one that opens. What did get there is passed over by its key.
// `localStorage` takes about 5 million characters from all pages together, so five that go at once have room.
const LEFT = 'left/', ROOM = 1e6
const waiting = () => JSON.stringify([...now, ...asked].filter(c => !c.board))
export function leave() {
  const all = waiting()
  // Counted, for a clock can be put back.
  try { if (all !== '[]') localStorage.setItem(`${LEFT}${nth(left().at(-1) ?? LEFT) + 1}-${crypto.randomUUID()}`, all) } catch {}
}
addEventListener('storage', e => { if (e.newValue && e.key.startsWith(LEFT)) take_up() })

/** Whether the page can go without losing anything. */
export const can_leave = () => !failed.size && waiting().length < ROOM

/** Tell the page of all canvases, once what was asked for before is through. */
export async function list() {
  await through
  const all = [], trashed = []
  if (db) try {
    const t = db.transaction(['canvases', 'trash']), [rows, trash] = [t.objectStore('canvases'), t.objectStore('trash')]
    const [names, kept, gone, when] = await Promise.all([rows.getAllKeys(), rows.getAll(), trash.getAllKeys(), trash.getAll()].map(done))
    const thrown = new Map(gone.map((name, i) => [name, when[i]]))
    names.forEach((name, i) => { if (name !== 'shelf') (thrown.has(name) ? trashed : all).push({ name, ...kept[i] }) })
    all.sort((a, b) => b.changed - a.changed)
    trashed.sort((a, b) => thrown.get(b.name) - thrown.get(a.name))
  } catch { return lost() }
  tell({ Canvases: { all, trashed } })
}

/** Give the page a canvas, whole or what came after entry `after`, once what was asked for before is through. */
export async function read(canvas, after) {
  await through
  // Without a database every canvas is there and empty.
  let row = { sure: true }, gone, kept, log = []
  if (db) try {
    const t = db.transaction(['canvases', 'trash', 'boards', 'log']), get = name => done(t.objectStore(name).get(canvas))
    ;[row, gone, kept] = await Promise.all([get('canvases'), get('trash'), after < 0 ? get('boards') : undefined])
    log = await done(t.objectStore('log').index('of').getAll(IDBKeyRange.bound([canvas, kept?.n ?? Math.max(after, 0)], [canvas, Infinity], true)))
  } catch { return lost() }
  call('read', canvas, gone ? 2 : row ? 1 : 0, +!!row?.sure, kept?.n ?? 0, kept?.text ?? '', log.map(e => `${e.n} ${e.text}`).join('\n'))
}
