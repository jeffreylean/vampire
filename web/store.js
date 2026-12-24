// The canvases, kept in IndexedDB. The log is one list for all of them, which the browser itself puts in
// order, however many tabs write to it. What is kept is told to every tab.
import { call, tell } from './wasm.js'

let db
// When a canvas was thrown away, and which time that was: a clock can say the same twice. The second version had only
// the first.
const thrown = kept => typeof kept === 'number' ? { at: kept, id: `${kept}` } : kept
export const tabs = new BroadcastChannel('vampire')

const done = asked => new Promise((yes, no) => {
  asked.onsuccess = () => yes(asked.result)
  asked.onerror = () => no(asked.error)
})
const lost = () => window.fail('Vampire can’t get at your canvases any more. Load the page again to go on.')

/** Answers whether this browser keeps anything, which it may be set not to. */
export async function open() {
  try {
    await enter()
    const asked = indexedDB.open('vampire', 3)
    asked.onupgradeneeded = e => {
      const made = asked.result
      // The second has all this. But its pages know of no canvas that is deleted for good, so they have to go.
      if (e.oldVersion === 2) return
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
  sweep()
  return true
}

// Every page that is open holds the lock `HERE`, so that one can tell whether it is alone. None comes in while
// another sweeps.
const HERE = 'vampire page', DOOR = 'vampire door'
const enter = () => navigator.locks?.request(DOOR, { mode: 'shared' }, () => new Promise(is_in => {
  navigator.locks.request(HERE, { mode: 'shared' }, () => { is_in(); return new Promise(() => {}) })
}))

// Delete the pictures that nothing names any more, once this is the only page: another may still need one for something
// it couldn't keep, or has copied it. This one has them from then on, so nothing that it ever showed is missing here.
// `LITTER` is there as long as there may be such.
const LITTER = 'litter'
const litters = () => localStorage.setItem(LITTER, crypto.randomUUID())
async function sweep() {
  try {
    const which = localStorage.getItem(LITTER)
    if (which) await navigator.locks?.request(DOOR, { ifAvailable: true }, async door => {
      if (!door || (await navigator.locks.query()).held.filter(l => l.name === HERE).length > 1) return
      const files = new Map()
      await at_once(into => each_loose(into, src => { into('pictures').get(src).onsuccess = e => files.set(src, e.target.result) }))
      for (const [src, file] of files) own(src, await file.arrayBuffer())
      // Something may name one again by now.
      await at_once(into => each_loose(into, src => { if (files.has(src)) into('pictures').delete(src) }))
      if (localStorage.getItem(LITTER) === which) localStorage.removeItem(LITTER)
    })
  } catch {}
}
async function each_loose(into, does) {
  const loose = new Set(await done(into('pictures').getAllKeys())), spare = src => loose.delete(src)
  left().flatMap(left_in).flatMap(srcs_of).forEach(spare)
  for (const canvas of await done(into('canvases').getAllKeys())) {
    if (!loose.size) break
    for (const { text } of await log_of(into, canvas)) srcs(text).forEach(spare)
  }
  loose.forEach(does)
}

// The pictures that the database hasn't got from this page yet, or hasn't any more.
const given = new Map()
export const own = (src, bytes) => given.set(src, new Blob([bytes]))
// Those that were nowhere when they were looked for, and those that came for them and aren't kept yet.
const missed = new Set(), owed = new Set()
// How it stands with the latter, as the page was told.
let saving = 'Done'
function owe(how) {
  if (how === saving) return
  saving = how
  tell({ Owed: { saving } })
}
/** Look for a picture. When it is nowhere, another page may still have it, and is asked for it. */
export async function find(src) {
  const file = given.get(src) ?? (db && await done(db.transaction('pictures').objectStore('pictures').get(src)))
  if (!file) {
    missed.add(src)
    tabs.postMessage({ wants: src })
  }
  return file
}
/** What another page says: that something was kept, that it wants a picture, or here it is. */
export function hear(said) {
  if (said.wants) {
    if (given.has(said.wants)) tabs.postMessage({ shares: said.wants, file: given.get(said.wants) })
  } else if (!said.shares) tell({ Stirred: said })
  else if (missed.delete(said.shares)) {
    given.set(said.shares, said.file)
    tell({ Stirred: { canvas: '', pictured: true } })
    // What names it may be kept already.
    if (!db) return
    owed.add(said.shares)
    if (saving === 'Done') owe('Going')
    ask({ canvas: '', picture: said.shares })
  }
}

const srcs = text => Array.from(text.matchAll(/"src":"(.*?)"/g), m => m[1])
const srcs_of = c => (c.entries ?? []).flatMap(e => srcs(e.text))

// Which canvases were deleted for good. A page that worked on one may still have something for it, now or as it goes,
// and that would bring back a part of it.
const GONE = 'gone/'
const is_gone = canvas => localStorage.getItem(GONE + canvas) !== null

// All that `work` does is kept, or nothing. No `commit` here: after that, a key that is there already ends it all.
const at_once = work => new Promise((yes, no) => {
  const t = db.transaction(db.objectStoreNames, 'readwrite'), got = work(name => t.objectStore(name))
  t.oncomplete = () => yes(got)
  t.onabort = () => no(t.error)
  got.catch(() => { try { t.abort() } catch {} })
})

const log_of = (into, canvas) => done(into('log').index('of').getAll(IDBKeyRange.bound([canvas, 0], [canvas, Infinity])))

// Answers whether there are pictures that are new with it.
async function write(all) {
  const kept = new Set()
  let pictured = false
  await at_once(async into => {
    const there = new Set(await done(into('canvases').getAllKeys()))
    for (const { canvas, row, heard, entries = [], board, trash, picture } of all) {
      if (is_gone(canvas) && !there.has(canvas)) continue
      // A page that hasn't heard all there is can't be sure of the row.
      if (row) into('log').index('of').getKey(IDBKeyRange.bound([canvas, heard], [canvas, Infinity], true)).onsuccess = e => {
        into('canvases').put({ ...row, sure: e.target.result === undefined }, canvas)
      }
      for (const { key, text } of entries) {
        into('log').add({ canvas, key, text }).onerror = e => {
          if (e.target.error.name !== 'ConstraintError') return
          // It is there already.
          e.preventDefault()
          e.stopPropagation()
        }
      }
      // Nothing may name it any more, once there is room. But that is no reason to keep nothing.
      if (picture && given.has(picture)) try { litters() } catch {}
      for (const src of picture ? [picture] : srcs_of({ entries })) if (given.has(src)) into('pictures').getKey(src).onsuccess = e => {
        kept.add(src)
        if (e.target.result !== undefined) return
        into('pictures').put(given.get(src), src)
        pictured = true
      }
      if (board) into('boards').put(board, canvas)
      if (trash) into('trash').put({ at: Date.now(), id: crypto.randomUUID() }, canvas)
      if (trash === false) into('trash').delete(canvas)
    }
  })
  for (const src of kept) { given.delete(src); owed.delete(src) }
  return pictured
}

// Delete canvases for good, each `known` by which time it was thrown away. What pages left for them goes as well.
// Answers what is new. When there is no room to remember that they are gone, they stay.
async function clear({ known }) {
  const gone = await at_once(async into => {
    const [names, all] = await Promise.all([into('trash').getAllKeys(), into('trash').getAll()].map(done))
    const gone = names.filter((_, i) => known.includes(thrown(all[i]).id))
    litters()
    for (const canvas of gone) {
      localStorage.removeItem(`view/${canvas}`)
      localStorage.setItem(GONE + canvas, '')
      for (const { n } of await log_of(into, canvas)) into('log').delete(n)
      for (const name of ['canvases', 'boards', 'trash']) into(name).delete(canvas)
    }
    return gone
  })
  for (const name of left()) {
    const all = left_in(name), stay = all.filter(c => !gone.includes(c.canvas))
    if (!stay.length) localStorage.removeItem(name); else if (stay.length < all.length) localStorage.setItem(name, JSON.stringify(stay))
  }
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
  sweep()
}

// After entries that couldn't be kept, the appends for their canvas wait for one that has all of them `again`.
const failed = new Set()
function goes(c) {
  if (c.again) failed.delete(c.canvas)
  return !c.row || !failed.has(c.canvas)
}

// What pages that went have left goes in before an append, so nothing newer gets ahead of it. Answers what is new.
async function put(all) {
  // What needs no room isn't to wait for what does.
  const takes = !all.length || all.some(c => c.row), names = takes ? left() : []
  const whole = [...names.flatMap(left_in), ...all]
  let pictured = false
  try { if (whole.length) pictured = await write(whole) } catch (e) {
    if (names.length) wait_for_room(true)
    throw e
  }
  if (takes) wait_for_room(false)
  names.forEach(name => localStorage.removeItem(name))
  return tell_tabs(whole.filter(c => !c.board).map(c => c.canvas), pictured)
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
    const late = now.filter(c => owed.has(c.picture))
    if (late.length) owe('Failed')
    for (const c of late) setTimeout(ask, 5000, c)
    return
  }
  if (!owed.size) owe('Done')
  tell_all(news)
  if (lasts || !now.some(c => c.entries?.length)) return
  lasts = true
  navigator.storage?.persist?.()
}

export function append({ canvas, title, changed, items, ...rest }) {
  ask({ canvas, row: { title, changed, items }, ...rest })
  // One that is nowhere is to come from another page now, while that is there, and not only once somebody looks at it.
  for (const src of srcs_of(rest)) find(src).catch(() => {})
}
export const board = (canvas, n, text) => ask({ canvas, board: { n, text } })
export const trash = (canvas, on) => ask({ canvas, trash: on })
export const empty_trash = known => ask({ known })

// A page that goes can't wait for what isn't through yet, and the browser may drop it. So the others that
// are open keep it, or the next one that opens. What did get there is passed over by its key.
// `localStorage` takes about 5 million characters from all pages together, so five that go at once have room.
const LEFT = 'left/', ROOM = 1e6
const under_way = () => [...now, ...asked].filter(c => c.canvas && !c.board)
const waiting = () => JSON.stringify(under_way())
export function leave() {
  const all = waiting()
  // Counted, for a clock can be put back.
  try { if (all !== '[]') localStorage.setItem(`${LEFT}${nth(left().at(-1) ?? LEFT) + 1}-${crypto.randomUUID()}`, all) } catch {}
}
addEventListener('storage', e => { if (e.newValue && e.key.startsWith(LEFT)) take_up() })

/** Whether the page can go without losing anything: pictures can't be left. */
export const can_leave = () => !failed.size && !owed.size && !under_way().flatMap(srcs_of).some(src => given.has(src)) && waiting().length < ROOM

/** Tell the page of all canvases, once what was asked for before is through. */
export async function list() {
  await through
  const all = [], trashed = []
  if (db) try {
    const t = db.transaction(['canvases', 'trash']), [rows, trash] = [t.objectStore('canvases'), t.objectStore('trash')]
    const [names, kept, gone, times] = await Promise.all([rows.getAllKeys(), rows.getAll(), trash.getAllKeys(), trash.getAll()].map(done))
    const when = new Map(gone.map((name, i) => [name, times[i]]))
    names.forEach((name, i) => {
      const row = { name, ...kept[i] }
      if (when.has(name)) trashed.push({ row, ...thrown(when.get(name)) }); else if (name !== 'shelf') all.push(row)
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
  const there = gone ? 2 : row ? 1 : is_gone(canvas) ? 3 : 0
  if (there === 3) failed.delete(canvas)
  call('read', canvas, there, +!!row?.sure, kept?.n ?? 0, kept?.text ?? '', log.map(e => `${e.n} ${e.text}`).join('\n'))
}
