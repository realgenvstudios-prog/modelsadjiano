import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { recall, remember } from './Enquiry'
import { Arrow } from './parts'

const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
const touch = matchMedia('(pointer:coarse)').matches
const known = new Set<string>()
const knows = (key: string) => known.has(key) || !!recall(`tell-${key}`)

/**
 * Shows, on touch screens, which way something moves: once after a moment, and once more if nothing happens.
 * It stops for the whole visit as soon as the visitor has made the move themselves.
 */
export function useTell(key: string, on: boolean, lean: () => void) {
  const [shown, setShown] = useState(false), [learned, setLearned] = useState(() => knows(key))
  const move = useRef(lean)
  move.current = lean
  const done = useCallback(() => { known.add(key); remember(`tell-${key}`, '1'); setLearned(true); setShown(false) }, [key])
  useEffect(() => {
    if (!on || !touch || learned || knows(key)) return
    const show = () => { setShown(true); if (!calm) move.current() }
    const timers = [setTimeout(show, 1500), setTimeout(show, 6000), setTimeout(() => setShown(false), 10_000)]
    return () => { timers.forEach(clearTimeout); setShown(false) }
  }, [on, key, learned])
  return { shown, done, learned }
}

/** Leans a row or column of pages a little way toward the next one, and lets it settle back. */
export function lean(pages: Iterable<Element> | undefined, axis: 'X' | 'Y', by: number) {
  for (const p of pages ?? []) p.animate([
    { transform: 'none', easing: 'cubic-bezier(.3,0,.2,1)' },
    { transform: `translate${axis}(${-by}px)`, offset: .42, easing: 'cubic-bezier(.4,0,.2,1)' },
    { transform: 'none' },
  ], 1300)
}

export const Tell = ({ shown, up, children }: { shown: boolean; up?: boolean; children: ReactNode }) => <AnimatePresence>
  {shown && <motion.p className={`tells ${up ? 'up' : ''}`} aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: .5 } }} exit={{ opacity: 0, transition: { duration: .25 } }}>{children}<Arrow /></motion.p>}
</AnimatePresence>

/** A row that scrolls sideways. It fades out on the side where there is more. */
export function Row({ children }: { children: ReactNode }) {
  const row = useRef<HTMLUListElement>(null)
  const check = () => { const r = row.current; if (r) { r.classList.toggle('more-left', r.scrollLeft > 4); r.classList.toggle('more-right', r.scrollLeft < r.scrollWidth - r.clientWidth - 4) } }
  useEffect(() => {
    // The pictures widen the row as they load.
    const watch = new ResizeObserver(check)
    watch.observe(row.current!)
    for (const c of row.current!.children) watch.observe(c)
    return () => watch.disconnect()
  }, [children])
  return <ul ref={row} onScroll={check}>{children}</ul>
}
