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

// Every page that is open holds a lock of its own, so that each can tell which others there are. None comes in while
// another sweeps.
const HERE = 'vampire page ', DOOR = 'vampire door'
let me
const enter = () => navigator.locks.request(DOOR, { mode: 'shared' }, () => new Promise(is_in => {
  me = HERE + crypto.randomUUID()
  navigator.locks.request(me, () => { is_in(); return new Promise(() => {}) })
}))
const others = async () => (await navigator.locks.query()).held.map(l => l.name).filter(name => name.startsWith(HERE) && name !== me)

// Delete the pictures that nothing names any more, once this is the only page: another may still need one for something
// it couldn't keep, or has copied it. This one has them from then on, so nothing that it ever showed is missing here.
// `LITTER` is there as long as there may be such.
const LITTER = 'litter'
const litters = () => localStorage.setItem(LITTER, crypto.randomUUID())
async function sweep() {
  try {
    const which = localStorage.getItem(LITTER)
    if (which) await navigator.locks.request(DOOR, { ifAvailable: true }, async door => {
      if (!door || (await others()).length) return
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
const get = src => done(db.transaction('pictures').objectStore('pictures').get(src))
/** Look for a picture. It may come from another page meanwhile. */
export const find = async src => given.get(src) ?? (db && await get(src)) ?? given.get(src)

// Entries go in together with the pictures they name. One that is nowhere here may be in the memory of another page, for
// it was copied there. So each page is asked until it has answered or is gone. One that says nothing for this long counts
// as one without it: a browser may put a page to sleep.
const PATIENCE = 10000, AGAIN = 500, BLANK = 'Blank'
const sought = new Map()
function seek(src) {
  const how = sought.get(src) ?? { none: new Set() }
  how.over ??= ask_all(src, how)
  sought.set(src, how)
  return how.over
}
async function ask_all(src, how) {
  // What is asked of the database meanwhile needn't wait for that.
  pass()
  const from = performance.now()
  for (let asked = -AGAIN; (await others()).some(page => !how.none.has(page)) && !given.has(src);) {
    const now = performance.now() - from
    if (now >= PATIENCE) break
    // More than once, since a page that is only being opened doesn't hear it.
    if (now - asked >= AGAIN) {
      tabs.postMessage({ wants: src })
      asked = now
    }
    await new Promise(yes => { how.heard = yes; setTimeout(yes, AGAIN) })
  }
  sought.delete(src)
}
/** What another page says: that something was kept, that it is so without its picture, that it looks for a picture, or
 *  here it is, or that it has none. */
export function hear(said) {
  if (said === BLANK) return tell(BLANK)
  if (said.wants) return tabs.postMessage({ shares: said.wants, file: given.get(said.wants), page: me })
  if (!said.shares) return tell({ Stirred: said })
  const how = sought.get(said.shares)
  if (!how) return
  if (said.file) {
    given.set(said.shares, said.file)
    tell({ Stirred: { canvas: '', pictured: true } })
  } else how.none.add(said.page)
  how.heard?.()
}

const srcs = text => Array.from(text.matchAll(/"src":"([^"]+)"/g), m => m[1])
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

// Answers whether there are pictures that are new with it, and whether some that it names are nowhere.
async function write(all) {
  const kept = new Set()
  let pictured = false, blank = false
  await at_once(async into => {
    const there = new Set(await done(into('canvases').getAllKeys()))
    for (const { canvas, row, heard, entries = [], board, trash } of all) {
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
      for (const src of srcs_of({ entries })) into('pictures').getKey(src).onsuccess = e => {
        const file = given.get(src)
        if (file) kept.add(src)
        if (e.target.result !== undefined) return
        if (!file) return void (blank = true)
        into('pictures').put(file, src)
        pictured = true
      }
      if (board) into('boards').put(board, canvas)
      if (trash) into('trash').put({ at: Date.now(), id: crypto.randomUUID() }, canvas)
      if (trash === false) into('trash').delete(canvas)
    }
  })
  for (const src of kept) given.delete(src)
  return { pictured, blank }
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
let asked = [], now = [], through, pass = () => {}
function ask(change) {
  asked.push(change)
  if (!through) keep_all()
}
async function keep_all() {
  through = new Promise(yes => { pass = yes })
  await null
  while (asked.length) {
    // The trash is emptied by itself, for that makes room.
    const at = asked.findIndex(c => c.known)
    now = asked.splice(0, at < 0 ? asked.length : at || 1).filter(goes)
    if (now.length) await keep()
    now = []
  }
  pass()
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
  const takes = !all.length || all.some(c => c.row), looked = new Set()
  let names, whole
  for (;;) {
    names = takes ? left() : []
    whole = [...names.flatMap(left_in), ...all]
    const away = new Set(whole.flatMap(srcs_of).filter(src => !given.has(src) && !looked.has(src)))
    if (!away.size) break
    await Promise.all(Array.from(away, async src => {
      looked.add(src)
      if (!await get(src)) await seek(src)
    }))
    // By now more may be left.
  }
  let pictured = false, blank = false
  try { if (whole.length) ({ pictured, blank } = await write(whole)) } catch (e) {
    if (names.length) wait_for_room(true)
    throw e
  }
  if (blank) {
    tabs.postMessage(BLANK)
    tell(BLANK)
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

/** Whether the page can go without losing anything. Pictures can't be left, neither those of what is under way nor those
 *  that this page got for what another left. */
export const can_leave = () => !failed.size && !under_way().flatMap(srcs_of).length && !left().flatMap(left_in).flatMap(srcs_of).some(src => given.has(src)) && waiting().length < ROOM

/** Tell the page of all canvases, once what was asked for before is through or waits for another page. */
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

/** Give the page a canvas, whole or what came after entry `after`, once what was asked for before is through or
 *  waits for another page. */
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
