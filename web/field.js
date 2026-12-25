// The real text field over the words that are drawn. A card has a title and a body in different
// sizes, which a textarea can't show, so it has an editable element of its own, a line to a div.
import { tell } from './wasm.js'

const area = document.getElementById('area'), card = document.getElementById('card')
let on = null, key = ''

export const typing = (e = document.activeElement) => !!on && (e === area || card.contains(e))
/** Whether some of the words are picked, so that there is something to copy. */
export const has_picked = () => on === area ? area.selectionStart < area.selectionEnd : !getSelection().isCollapsed

// How far below the top of a line this browser stands its letters.
const bases = new Map()
function base(size, bold) {
  const name = size + (bold ? 'b' : '')
  if (!bases.has(name)) {
    const line = document.createElement('div'), foot = document.createElement('span')
    line.className = 'words'
    Object.assign(line.style, { fontSize: size + 'px', fontWeight: bold ? 600 : 400, visibility: 'hidden' })
    foot.style.display = 'inline-block'
    line.append('x', foot)
    document.body.append(line)
    const at = foot.getBoundingClientRect().bottom - line.getBoundingClientRect().top
    line.remove()
    // Before the font is in, it would be another's.
    if (!document.fonts.check(`${bold ? 600 : 400} 16px Inter`)) return at
    bases.set(name, at)
  }
  return bases.get(name)
}
document.fonts.load('400 16px Inter')
document.fonts.load('600 16px Inter')

export const safe = s => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt()};`)
const lines = () => [...card.children].map(l => l.textContent)

function fill(text) {
  card.replaceChildren(...text.split('\n').map(t => {
    const line = document.createElement('div')
    line.append(t || document.createElement('br'))
    return line
  }))
}

// A line can hold more than one text, and a browser puts some in a span: the caret's place counts over all.
function put_caret(line, at) {
  const to = card.children[line], texts = document.createTreeWalker(to, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const t = texts.currentNode
    if (at <= t.length) return getSelection().collapse(t, at)
    at -= t.length
  }
  getSelection().collapse(to, 0)
}
function caret_at() {
  const { focusNode, focusOffset } = getSelection(), line = [...card.children].findIndex(l => l.contains(focusNode)), before = document.createRange()
  before.setStart(card.children[line], 0)
  before.setEnd(focusNode, focusOffset)
  return [line, before.toString().length]
}

// Browsers now and then leave spans, or text outside a line: then make the lines again.
function tidy() {
  const plain = [...card.childNodes].every(l => l.tagName === 'DIV' && [...l.childNodes].every(n => n.nodeType === 3 || n.tagName === 'BR' && l.childNodes.length === 1))
  if (plain && card.childNodes.length) return
  const all = [], caret = getSelection()
  let at = [0, 0]
  const walk = (node, fresh) => {
    if (fresh || !all.length) all.push('')
    if (node === caret.focusNode) at = [all.length - 1, all.at(-1).length + (node.nodeType === 3 ? caret.focusOffset : 0)]
    if (node.nodeType === 3) all[all.length - 1] += node.data
    else [...node.childNodes].forEach((n, i) => walk(n, n.tagName === 'DIV' && i > 0 || n.tagName === 'BR' && !!n.nextSibling))
  }
  ;[...card.childNodes].forEach((n, i) => walk(n, i > 0 && n.tagName === 'DIV'))
  fill(all.join('\n'))
  put_caret(...at)
}

function lay(f) {
  const [first, second] = f.parts
  const top = first.base - base(first.size, first.bold)
  Object.assign(on.style, { transform: `matrix(${f.at.join()}) translateY(${top}px)`, width: f.w + 0.04 + 'px', textAlign: f.align })
  if (on === area) {
    Object.assign(area.style, { height: first.h + 1 + 'px', fontSize: first.size + 'px', fontWeight: first.bold ? 600 : 400, color: first.color })
    area.style.setProperty('--quiet', f.quiet)
    area.placeholder = f.hint
    area.classList.toggle('one', !f.many)
    return
  }
  f.parts.forEach((p, i) => {
    const set = { size: p.size + 'px', weight: p.bold ? 600 : 400, color: p.color, inset: p.inset + 'px' }
    for (const k in set) card.style.setProperty(`--${k}-${i}`, set[k])
  })
  card.style.setProperty('--gap', second.y + second.base - base(second.size, second.bold) - top - first.h + 'px')
}

export function field(f) {
  if (!f) {
    const had = typing()
    if (on) on.hidden = true
    on = null
    key = ''
    if (had) document.getElementById('canvas').focus({ preventScroll: true })
    return
  }
  const next = f.parts.length > 1 ? card : area
  if (key !== f.key) {
    if (on && on !== next) on.hidden = true
    on = next
    on.hidden = false
    on.ariaLabel = f.label
    on.spellcheck = f.many
    if (on === area) area.value = f.text; else fill(f.text)
    lay(f)
    on.focus({ preventScroll: true })
    if (on === card) {
      const all = lines()
      put_caret(all.length - 1, all.at(-1).length)
    } else if (f.many) area.setSelectionRange(f.text.length, f.text.length)
    else area.select()
    key = f.key
  } else lay(f)
}

for (const e of [area, card]) e.addEventListener('scroll', () => { if (e !== area || !area.classList.contains('one')) e.scrollTop = e.scrollLeft = 0 })
area.addEventListener('input', () => tell({ Words: { text: area.value } }))
function settle() {
  tidy()
  tell({ Words: { text: lines().join('\n') } })
}
// A browser may tell of a paste line by line, and what we tell is all of the text.
let pasting = false
card.addEventListener('input', e => {
  if (pasting) return
  if (!e.isComposing) return settle()
  tell({ Words: { text: lines().join('\n') } })
})
card.addEventListener('compositionend', settle)

document.execCommand('defaultParagraphSeparator', false, 'div')
card.addEventListener('beforeinput', e => {
  if (e.inputType.startsWith('format')) e.preventDefault()
  if (e.inputType === 'insertLineBreak') {
    e.preventDefault()
    document.execCommand('insertParagraph')
  }
})
card.addEventListener('paste', e => {
  e.preventDefault()
  pasting = true
  put_in(e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'))
  pasting = false
  settle()
})

const FEW = 100, BREAK = '<br class="Apple-interchange-newline">'
// The browser's time for a text grows with the square of its lines, but for elements it doesn't. So of many
// lines it gets only the ends as text, up to a line with words on either side, and then the rest as elements
// after the first of these. BREAK has it begin a new line for them. Both can be undone.
function put_in(text) {
  const all = text.split('\n'), from = all.findIndex((l, i) => i && l) + 1, to = all.findLastIndex((l, i) => i < all.length - 1 && l)
  if (!from || to - from < FEW) return document.execCommand('insertText', false, text)
  document.execCommand('insertText', false, [...all.slice(0, from), ...all.slice(to)].join('\n'))
  const caret = getSelection(), [last, along] = caret_at(), rest = all.slice(from, to), had = lines(), at = last - all.length + to
  const want = [...had.slice(0, at + 1), ...rest, ...had.slice(at + 1)].join('\n')
  caret.selectAllChildren(card.children[at])
  caret.collapseToEnd()
  document.execCommand('insertHTML', false, BREAK + rest.map(l => `<div>${safe(l) || '<br>'}</div>`).join(''))
  if (lines().join('\n') !== want) fill(want)
  put_caret(last + rest.length, along)
}
