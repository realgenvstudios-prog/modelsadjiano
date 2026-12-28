import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Enquiry, usePicks } from './Enquiry'
import { listed, useMarks, View } from './Feed'
import { Arrow, Rights } from './parts'
import { Flat, Person, Sign, useBrand } from './Store'
import { lean, Tell, useTell } from './tell'
import { picture, type BookData, type Product, type Worn } from './types'

type Style = { n: number; p: Product; people: Worn[] }
/** Two facing pages: one style shown large, or four smaller ones. */
type Spread = { kind: 'one' | 'four'; styles: Style[]; chapter: string }

const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
const small = matchMedia('(max-width:899px), (max-height:500px)')
const slugIn = (path: string) => /^\/lookbook\/([^/]+)/.exec(path)?.[1] ?? null

/** Numbers every style and lays them out chapter by chapter, large and small spreads taking turns. */
function bind(products: Product[]) {
  const chapters = [...new Set(products.map(p => p.worn[0]!.model.category))], spreads: Spread[] = []
  let n = 0
  for (const chapter of chapters) {
    const styles = products.filter(p => p.worn[0]!.model.category === chapter).map((p, i): Style => {
      const each = p.worn.filter((w, k) => w.model.category === chapter && p.worn.findIndex(x => x.model.slug === w.model.slug) === k), turn = i % each.length
      return { n: ++n, p, people: [...each.slice(turn), ...each.slice(0, turn)] }
    })
    for (let i = 0, big = true; i < styles.length; big = !big) {
      // A size chosen in the admin wins. Small ones share a spread with those that follow, as long as both pages get something.
      const alone = styles.slice(i, i + 4).findIndex(s => s.p.size === 'one'), together = alone < 0 ? Math.min(4, styles.length - i) : alone
      const four = styles[i]!.p.size === 'four' ? together > 2 : !styles[i]!.p.size && !big && together === 4
      const take = four ? together : 1
      spreads.push({ kind: take === 1 ? 'one' : 'four', styles: styles.slice(i, i + take), chapter })
      i += take
    }
  }
  return { chapters: chapters.filter(Boolean), spreads, styles: spreads.flatMap(s => s.styles) }
}

export function Lookbook({ data }: { data: BookData }) {
  const { chapters, spreads, styles } = useMemo(() => bind(data.products), [data]), { words } = data.site
  const [brand, setBrand] = useBrand()
  const [marks, mark] = useMarks('styles')
  const [picks, setPicks] = usePicks(data.cast)
  const [asking, setAsking] = useState(false)
  const [narrow, setNarrow] = useState(small.matches)
  const book = useRef<HTMLDivElement>(null), list = useRef<HTMLDialogElement>(null), all = useRef<HTMLDialogElement>(null)
  const picked = styles.filter(s => marks.includes(s.p.slug)), name = brand || 'Your brand', last = spreads.length + 1
  // Phones show one page at a time, larger screens two. The cover and the end are one page on both.
  const spreadAt = useCallback((page: number) => small.matches ? Math.ceil(page / 2) : page, [])
  const pageOf = useCallback((spread: number, side = 0) => small.matches && spread ? spread * 2 - 1 + side : spread, [])
  const [at, setAt] = useState(() => { const i = spreads.findIndex(s => s.styles.some(x => x.p.slug === data.open)); return pageOf(i + 1) })
  const now = spreadAt(at), chapter = spreads[now - 1]?.chapter, end = pageOf(last)

  const to = useCallback((page: number, smooth = true) => { const b = book.current!; b.scrollTo({ left: page * b.clientWidth, behavior: smooth && !calm ? 'smooth' : 'instant' }) }, [])
  const step = useCallback((by: number) => { const b = book.current!; to(Math.round(b.scrollLeft / b.clientWidth) + by) }, [to])
  const find = (s: Style) => {
    const i = spreads.findIndex(x => x.styles.includes(s))
    all.current!.close(); list.current!.close()
    to(pageOf(i + 1, spreads[i]!.kind === 'four' && spreads[i]!.styles.indexOf(s) > 1 ? 1 : 0), false)
  }
  useLayoutEffect(() => { to(at, false) }, []) // eslint-disable-line
  // Turning a phone or resizing the window keeps the same spread open.
  const open = useRef(now)
  open.current = now
  useEffect(() => {
    let width = book.current!.clientWidth
    const watch = new ResizeObserver(() => {
      if (book.current!.clientWidth === width) return
      width = book.current!.clientWidth
      setNarrow(small.matches)
      to(pageOf(open.current), false)
    })
    watch.observe(book.current!)
    return () => watch.disconnect()
  }, [pageOf, to])
  useEffect(() => { const first = spreads[now - 1]?.styles[0]; history.replaceState(null, '', first ? `/lookbook/${first.p.slug}` : '/lookbook') }, [now, spreads])
  useEffect(() => { document.title = `${brand || 'Example style book'} | ${data.site.name}` }, [brand, data.site.name])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, dialog') || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); step(e.key === 'ArrowRight' ? 1 : -1) }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [step])
  // A mouse wheel moves one spread at a time.
  useEffect(() => {
    const b = book.current!
    let rest = 0
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      e.preventDefault()
      if (e.timeStamp < rest || Math.abs(e.deltaY) < 8) return
      rest = e.timeStamp + 650
      step(Math.sign(e.deltaY))
    }
    b.addEventListener('wheel', wheel, { passive: false })
    return () => b.removeEventListener('wheel', wheel)
  }, [step])

  const tell = useTell('book', narrow && at > 0 && at < end && !asking, () => lean(book.current?.children, 'X', 44)), learned = tell.done
  // Turning one page inside the book is all there is to learn. Opening it or jumping to a chapter doesn't count.
  const before = useRef(at)
  useEffect(() => { if (before.current > 0 && at > 0 && Math.abs(at - before.current) === 1) learned(); before.current = at }, [at, learned])

  const front = useMemo(() => chapters.map(c => styles.find(s => s.people[0]!.model.category === c && s.people[0]!.model.height)?.people[0]).filter(Boolean).slice(0, 3) as Worn[], [chapters, styles])
  const pick = (s: Style) => mark(s.p.slug)
  const ask = () => {
    list.current!.close()
    setPicks([...new Set([...picks, ...picked.map(s => s.people[0]!.model.slug)])])
    setAsking(true)
  }
  const marked = (s: Style) => marks.includes(s.p.slug)

  return <MotionConfig reducedMotion="user"><div className="book-page">
    <div className="strip"><a href="/"><Arrow back />{data.site.name}</a><p>{words.bookLine}</p><button onClick={() => setAsking(true)}>Send your product</button></div>
    <div className="book" ref={book} tabIndex={-1} onScroll={e => { const b = e.currentTarget; setAt(Math.round(b.scrollLeft / b.clientWidth)) }}>
      <section className="cover" inert={now !== 0} aria-label="Cover">
        <div className="title"><Sign brand={brand} onBrand={setBrand} /><p>{words.bookTitle}, {styles.length} style{styles.length === 1 ? '' : 's'}</p>{!brand && <p className="soft">{words.bookHint}</p>}
          <button className="add" onClick={() => step(1)}>Open the book</button></div>
        <div className="front">{front.length > 0 && <View s={{ kind: 'group', people: front }} big alt={`${listed(front.map(w => w.model.name))} on the cover`} />}</div>
      </section>
      {spreads.map((s, i) => <section key={i} className={`spread ${s.kind}`} inert={now !== i + 1} aria-label={s.styles.length > 1 ? `Styles ${s.styles[0]!.n} to ${s.styles.at(-1)!.n}` : `Style ${s.styles[0]!.n}`}>
        {Math.abs(now - i - 1) < 2 ? s.kind === 'one'
          ? <One s={s.styles[0]!} on={marked(s.styles[0]!)} onPick={() => pick(s.styles[0]!)} />
          : [0, 2].map(k => <div key={k} className="leaf pair">{s.styles.slice(k, k + 2).map(x => <Small key={x.n} s={x} on={marked(x)} onPick={() => pick(x)} />)}</div>)
          : <><div className="leaf" /><div className="leaf" /></>}
      </section>)}
      <section className="reel-end" inert={now !== last} aria-label="End"><h2>{words.bookEndTitle}</h2><p>{words.bookEndText}</p>
        <button className="add" onClick={ask}>Send your product</button><button className="plain" onClick={() => to(0, false)}>Back to the cover</button><Rights name={data.site.name} /></section>
    </div>
    <footer className="book-foot"><Tell shown={tell.shown}>Swipe</Tell>
      <nav aria-label="Chapters">{chapters.map(c => <button key={c} aria-current={c === chapter} onClick={() => to(pageOf(spreads.findIndex(s => s.chapter === c) + 1), false)}>{c}{c === chapter && <motion.i layoutId="mark" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}</button>)}
        <button onClick={() => all.current!.showModal()}>All styles</button></nav>
      <button className="your-picks" disabled={!picked.length} onClick={() => list.current!.showModal()}>{picked.length ? <>Your picks <motion.b key={picked.length} initial={{ scale: 1.4 }} animate={{ scale: 1 }}>{picked.length}</motion.b></> : 'No picks yet'}</button>
      <div className="turn"><button aria-label="Previous page" disabled={!at} onClick={() => step(-1)}><Arrow back /></button><button aria-label="Next page" disabled={at >= end} onClick={() => step(1)}><Arrow /></button></div>
      <span className="read" style={{ scale: `${at / (narrow ? last * 2 - 1 : last)} 1` }} />
    </footer>

    <dialog ref={list} className="drawer" aria-label="Your picks" onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
      <div className="inner"><div className="top"><h2>Your picks</h2><button onClick={() => list.current!.close()}>Close</button></div>
        <ul>{picked.map(s => <li key={s.n}><button className="frame" aria-label={`Go to style ${s.n}`} onClick={() => find(s)}><Person w={s.people[0]!} size={700} alt="" /></button><span><b>No. {s.n}</b><span>{s.p.name}</span><button onClick={() => pick(s)}>Remove</button></span></li>)}</ul>
        {picked.length > 0 ? <div className="says"><p>Your customer’s message to you would say:</p><blockquote>Hello {name}, I like {listed(picked.map(s => `No. ${s.n}`))}. How much, and when can it be ready?</blockquote></div> : <p className="soft">Press a style to circle its number.</p>}
        <p>Want a book like this with your own designs?</p>
        <button className="add" onClick={ask}>Send your product</button>
      </div>
    </dialog>
    <dialog ref={all} className="sheet" aria-label="All styles" onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
      <div className="top"><h2>All styles</h2><button onClick={() => all.current!.close()}>Close</button></div>
      {chapters.map(c => <section key={c}><h3>{c}</h3><ul>{spreads.filter(s => s.chapter === c).flatMap(s => s.styles).map(s => <li key={s.n}><button onClick={() => find(s)} aria-label={`Style ${s.n}, ${s.p.name}`}><span className="frame"><Person w={s.people[0]!} size={700} alt="" lazy /></span><Num s={s} on={marked(s)} /></button></li>)}</ul></section>)}
    </dialog>
    <Enquiry open={asking} onClose={() => setAsking(false)} cast={data.cast} picks={picks} onPicks={setPicks} contact={data.site.contact} brand={brand} onBrand={setBrand} liked={picked.map(s => s.p)} />
  </div></MotionConfig>
}

/** The style's number. Once picked, a pen circles it. */
export const Num = ({ s, on }: { s: Pick<Style, 'n'>; on: boolean }) => <span className="num">{s.n}
  <svg viewBox="0 0 100 70" preserveAspectRatio="none" aria-hidden="true"><AnimatePresence>{on && <motion.path key="ring" d="M61 6C38 1 10 11 6 33c-3 20 22 32 47 31 25-1 43-14 41-33C92 12 66 3 40 8" vectorEffect="non-scaling-stroke"
    initial={{ pathLength: 0 }} animate={{ pathLength: 1, transition: { duration: .55, ease: [.45, .1, .3, 1] } }} exit={{ opacity: 0, transition: { duration: .15 } }} />}</AnimatePresence></svg></span>

function One({ s, on, onPick }: { s: Style; on: boolean; onPick: () => void }) {
  const [w, setW] = useState(s.people[0]!)
  return <>
    <div className="leaf shot"><AnimatePresence initial={false}><motion.span key={w.key} className="fill" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .35 }}><View s={{ kind: 'close', w }} big alt={`${s.p.name} on ${w.model.name}, close up`} /></motion.span></AnimatePresence></div>
    <div className="leaf tell">
      <button className="pick" aria-pressed={on} onClick={onPick} aria-label={`Style ${s.n}, ${s.p.name}`}><Num s={s} on={on} /><span className="hint">{on ? 'Picked' : 'Pick this style'}</span></button>
      <div className="stand"><AnimatePresence initial={false}><motion.span key={w.key} className="fill" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .35 }}><Person w={w} size={1800} alt={`${s.p.name} on ${w.model.name}`} /></motion.span></AnimatePresence></div>
      <div className="note"><h2>{s.p.name}</h2><p className="soft">Worn by {w.model.name}</p>
        {s.people.length > 1 && <ul className="faces">{s.people.map(x => <li key={x.key}><button aria-pressed={x === w} aria-label={`See it on ${x.model.name}`} title={x.model.name} onClick={() => setW(x)}><span className="face"><img src={picture(x, 700)} alt="" style={{ '--cx': `${-x.cx * 100}%` } as object} /></span></button></li>)}</ul>}
      </div>
      <span className="inset"><Flat p={s.p} size={700} alt={`${s.p.name}, flat lay`} /></span>
    </div>
  </>
}
const Small = ({ s, on, onPick }: { s: Style; on: boolean; onPick: () => void }) => <button className="small-style" aria-pressed={on} aria-label={`Style ${s.n}, ${s.p.name}`} onClick={onPick}>
  <span className="stand"><Person w={s.people[0]!} size={1800} alt="" /></span><span className="under"><Num s={s} on={on} /><span>{s.p.name}</span></span></button>
