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
    asked.onblocked = () => {
      window.fail('An older Vampire is open in another tab. Close that tab to go on here.')
      asked.addEventListener('success', () => window.fail(''))
    }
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

// All that `work` does is kept, or nothing. No `commit` here: after that, a key that is there already ends it all.
const at_once = work => new Promise((yes, no) => {
  const t = db.transaction(db.objectStoreNames, 'readwrite'), got = work(name => t.objectStore(name))
  t.oncomplete = () => yes(got)
  t.onabort = () => no(t.error)
  got.catch(() => { try { t.abort() } catch {} })
})

// Answers the pictures that are kept with it.
const appends = all => all.some(c => c.row)
const write = all => at_once(async into => {
  // Only with an append: what needs no room isn't to fail for want of it.
  const files = appends(all) ? [...pictures] : []
  const there = new Set(await done(into('canvases').getAllKeys()))
  for (const [src, file] of files) into('pictures').put(file, src)
  for (const { canvas, row, heard, follows, entries, board, trash } of all) {
    if (row && !follows) there.add(canvas)
    // It was deleted for good, and this would bring back a part of it.
    if (!there.has(canvas) && (row || board)) continue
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
  return files
})

const srcs = entries => entries.flatMap(e => Array.from(e.text.matchAll(/"src":"(.*?)"/g), m => m[1]))

// Delete those of the canvases `known` for good that are still in the trash, and the pictures they name, but for
// those in `shown` and those that another canvas names, also in what a page left. Answers what is new.
async function clear({ known, shown }) {
  const aside = left().flatMap(left_in)
  const gone = await at_once(async into => {
    const log = canvas => done(into('log').index('of').getAll(IDBKeyRange.bound([canvas, 0], [canvas, Infinity])))
    const [thrown, all] = await Promise.all([into('trash').getAllKeys(), into('canvases').getAllKeys()].map(done))
    const gone = thrown.filter(canvas => known.includes(canvas)), named = new Set()
    for (const canvas of gone) {
      const entries = await log(canvas)
      for (const src of srcs(entries)) named.add(src)
      for (const { n } of entries) into('log').delete(n)
      for (const name of ['canvases', 'boards', 'trash']) into(name).delete(canvas)
    }
    const stay = canvas => !gone.includes(canvas)
    for (const src of [...shown, ...srcs(aside.filter(c => stay(c.canvas)).flatMap(c => c.entries ?? []))]) named.delete(src)
    for (const canvas of all.filter(stay)) {
      if (!named.size) break
      for (const src of srcs(await log(canvas))) named.delete(src)
    }
    for (const src of named) into('pictures').delete(src)
    return gone
  })
  for (const name of left()) localStorage.setItem(name, JSON.stringify(left_in(name).filter(c => !gone.includes(c.canvas))))
  return tell_tabs(gone, false)
}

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
    // The trash is emptied by itself, for that makes room.
    const at = asked.findIndex(c => c.known)
    now = asked.splice(0, at < 0 ? asked.length : at || 1).filter(goes)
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

// What pages that went have left goes in before an append, so nothing newer gets ahead of it. Answers what is new.
async function put(all) {
  // What needs no room isn't to wait for what does.
  const takes = !all.length || appends(all), names = takes ? left() : []
  const whole = [...names.flatMap(left_in), ...all]
  let files = []
  try { if (whole.length) files = await write(whole) } catch (e) {
    if (names.length) wait_for_room(true)
    throw e
  }
  files.forEach(([src]) => pictures.delete(src))
  if (takes) wait_for_room(false)
  names.forEach(name => localStorage.removeItem(name))
  return tell_tabs(whole.filter(c => !c.board).map(c => c.canvas), files.length > 0)
}
function tell_tabs(canvases, pictured) {
  const news = [...new Set(canvases)].map(canvas => ({ canvas, pictured }))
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
  let news
  try { news = await (now[0].known ? clear(now[0]) : put(now)) } catch {
    const lost = now.filter(c => c.row)
    for (const c of lost) if (c.entries.length) failed.add(c.canvas)
    for (const canvas of new Set(lost.map(c => c.canvas))) tell({ Unkept: { canvas } })
    if (now.some(c => 'trash' in c || c.known)) tell({ Trouble: { why: 'This browser didn’t let the page change what is in the trash.' } })
    return
  }
  tell_all(news)
  if (lasts || !now.some(c => c.entries?.length)) return
  lasts = true
  navigator.storage?.persist?.()
}

export const append = ({ canvas, title, changed, items, ...rest }) => ask({ canvas, row: { title, changed, items }, ...rest })
export const board = (canvas, n, text) => ask({ canvas, board: { n, text } })
export const trash = (canvas, on) => ask({ canvas, trash: on })
export const empty_trash = (known, shown) => ask({ known, shown })

// A page that goes can't wait for what isn't through yet, and the browser may drop it. So the others that
// are open keep it, or the next one that opens. What did get there is passed over by its key.
// `localStorage` takes about 5 million characters from all pages together, so five that go at once have room.
const LEFT = 'left/', ROOM = 1e6
const waiting = () => JSON.stringify([...now, ...asked].filter(c => c.canvas && !c.board))
export function leave() {
  const all = waiting()
  // Counted, for a clock can be put back.
  try { if (all !== '[]') localStorage.setItem(`${LEFT}${nth(left().at(-1) ?? LEFT) + 1}-${crypto.randomUUID()}`, all) } catch {}
}
addEventListener('storage', e => { if (e.newValue && e.key.startsWith(LEFT)) take_up() })

/** Whether the page can go without losing anything: pictures can't be left. */
export const can_leave = () => !failed.size && !(through && pictures.size) && waiting().length < ROOM

/** Tell the page of all canvases, once what was asked for before is through. */
export async function list() {
  await through
  const all = [], trashed = []
  if (db) try {
    const t = db.transaction(['canvases', 'trash']), [rows, trash] = [t.objectStore('canvases'), t.objectStore('trash')]
    const [names, kept, gone, when] = await Promise.all([rows.getAllKeys(), rows.getAll(), trash.getAllKeys(), trash.getAll()].map(done))
    const thrown = new Map(gone.map((name, i) => [name, when[i]]))
    names.forEach((name, i) => {
      const row = { name, ...kept[i] }
      if (thrown.has(name)) trashed.push({ row, at: thrown.get(name) }); else if (name !== 'shelf') all.push(row)
    })
    all.sort((a, b) => b.changed - a.changed)
    trashed.sort((a, b) => b.at - a.at)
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
  // What was read before and isn't there was deleted for good, and nothing waits for it any more.
  if (!row && after > 0) failed.delete(canvas)
  call('read', canvas, gone ? 2 : row ? 1 : 0, +!!row?.sure, kept?.n ?? 0, kept?.text ?? '', log.map(e => `${e.n} ${e.text}`).join('\n'))
}
