export function dismissSplash() {
  const el = document.getElementById('splash')
  if (!el) return
  el.classList.add('out')
  setTimeout(() => el.remove(), 300)
}
