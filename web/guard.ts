/** Customers may save the pictures on their own pages. Everywhere else, saving is for people who ask us. */
const THEIRS = '.client, .viewer'

/** The picture under the pointer, or inside the link or button that was pressed. */
function pictureAt(e: Event) {
  const t = e.target instanceof Element ? e.target : null
  if (!t || t.closest(THEIRS)) return null
  return t.closest('img') ?? t.closest('a, button, li')?.querySelector('img') ?? null
}
/** Takes away the menus and drags that save a picture. Nothing can stop a screenshot. */
export function guard() {
  for (const kind of ['contextmenu', 'dragstart']) document.addEventListener(kind, e => { if (pictureAt(e)) e.preventDefault() })
}
