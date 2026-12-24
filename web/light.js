// Before anything is painted: the light the person chose, so that the page never flashes in the other.
{
  let kept
  try { kept = localStorage.getItem('light') } catch {}
  if (kept) document.documentElement.dataset.light = kept
}

// Says what is wrong, and with "" that it is over.
window.fail = why => {
  const p = document.getElementById('fail')
  p.textContent = why
  p.hidden = !why
}
addEventListener('load', () => setTimeout(() => {
  if (!window.vampire && document.getElementById('fail').hidden) window.fail('Vampire couldn’t start in this browser. Try a newer one, or load the page again.')
}, 10000))
