import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { Row } from './tell'
import { picture, type Person } from './types'

const curve = [.2, .75, .2, 1] as const

/** The name, one letter at a time. Old letters leave upward as new ones rise. */
export function Name({ name, id }: { name: string; id: string }) {
  const words = name.split(' ')
  let n = 0
  return <h1 aria-label={name}>
    <AnimatePresence initial={false}>
      <motion.span key={id} className="name" aria-hidden="true" style={{ '--len': Math.max(5, ...words.map(w => w.length)) } as object} initial="below" animate="in" exit="above">
        {words.map((w, i) => <span className="word" key={i}>{[...w].map((c, j) => {
          const delay = n++ * .022
          return <span className="slot" key={j}><motion.span className="letter" variants={{
            below: { y: '115%' }, in: { y: 0, transition: { duration: .6, delay: .1 + delay, ease: curve } },
            above: { y: '-115%', transition: { duration: .24, delay: delay * .4, ease: 'easeIn' } },
          }}>{c}</motion.span></span>
        })}</span>)}
      </motion.span>
    </AnimatePresence>
  </h1>
}

/** Who the pictures belong to, and the rules for using them. */
export const Rights = ({ name }: { name: string }) => <p className="rights">© {new Date().getFullYear()} {name}. No copying, commercial use or AI training without our permission. <a href="/terms">Terms of use</a></p>

/** Follows a value, but lets each change finish before the next, so quick moves never pile up. */
export function useSettled<T>(value: T, gap = 300) {
  const [shown, setShown] = useState(value)
  const last = useRef(0)
  useEffect(() => {
    if (value === shown) return
    const t = setTimeout(() => { last.current = performance.now(); setShown(value) }, Math.max(40, last.current + gap - performance.now()))
    return () => clearTimeout(t)
  }, [value, shown, gap])
  return shown
}

const height = (p: Person) => p.height ? `${p.height} cm` : ''

/** Two quiet lines that go with the big name. */
export function Brief({ p }: { p: Person }) {
  return <div className="brief"><AnimatePresence initial={false}>
    <motion.div key={p.slug} initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: .35, delay: .2 } }} exit={{ opacity: 0, transition: { duration: .15 } }}>
      {[[height(p), p.size && `Size ${p.size}`].filter(Boolean).join(', '), p.hair].filter(Boolean).map(t => <p key={t}>{t}</p>)}
    </motion.div>
  </AnimatePresence></div>
}

export function Facts({ p }: { p: Person }) {
  const rows = [['Height', height(p)], ['Size', p.size], ['Age look', p.age], ['Hair', p.hair], ['Best for', p.suits]].filter(r => r[1])
  return rows.length ? <dl>{rows.map(([k, v]) => <div key={k} className={['Hair', 'Best for'].includes(k!) ? 'wide' : ''}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null
}

/** Poses first, then the same person in different clothes. A group with nothing in it isn't shown. */
export function Looks({ p, at, onPick }: { p: Person; at: number; onPick: (i: number) => void }) {
  if (p.images.length < 2) return null
  const all = p.images.map((shot, i) => ({ shot, i }))
  return <>{([['Poses', 'pose'], ['Outfits', 'outfit']] as const).map(([title, kind]) => {
    const group = all.filter(x => x.shot.kind === kind), chosen = group.find(x => x.i === at)
    return group.length > 0 && <section key={kind} className="looks" aria-label={title}>
      <h2>{title}{chosen?.shot.label && <span>{chosen.shot.label}</span>}</h2>
      <Row>{group.map(({ shot, i }, n) => <li key={shot.key}><button aria-pressed={i === at} title={shot.label} aria-label={shot.label || `${kind === 'pose' ? 'Pose' : 'Outfit'} ${n + 1}`} onClick={() => onPick(i)}>
        <img src={picture(shot, 700)} alt="" loading="lazy" className={shot.cutout ? '' : 'photo'} /></button></li>)}</Row>
    </section>
  })}</>
}

export const rise = {
  initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0, transition: { duration: .55, delay: .22, ease: curve } },
  exit: { opacity: 0, y: 10, transition: { duration: .18 } },
}
export const Arrow = ({ back }: { back?: boolean }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={back ? 'M20 12H5m6-7-7 7 7 7' : 'M4 12h15m-6-7 7 7-7 7'} /></svg>
