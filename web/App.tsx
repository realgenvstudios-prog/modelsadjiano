import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Engine } from './engine'
import { Enquiry, useMe, usePicks } from './Enquiry'
import { drop, load, ready } from './load'
import { Arrow, Brief, Facts, Looks, Name, rise, useSettled } from './parts'
import { useTell } from './tell'
import { picture, type Data, type Person, type Shot } from './types'

/** A phone, either way up. */
const isSmall = () => innerWidth < 700 || innerHeight <= 500
const slugIn = (path: string) => /^\/m\/([^/]+)/.exec(path)?.[1] ?? null

export function App({ data }: { data: Data }) {
  const { site, models } = data
  const [engine] = useState(() => new Engine())
  const [active, setActive] = useState<Person>(() => models.find(m => m.slug === (data.open ?? location.hash.slice(1))) ?? models[Math.floor((models.length - 1) / 2)]!)
  const [open, setOpen] = useState(!!data.open)
  const [crowd, setCrowd] = useState(false)
  const [group, setGroup] = useState('')
  const [look, setLook] = useState(0)
  const [hover, setHover] = useState<string | null>(null)
  const cast = useMemo(() => models.map(m => ({ slug: m.slug, name: m.name, face: m.images[0]! })), [models])
  const [picks, setPicks] = usePicks(cast)
  const [asking, setAsking] = useState(false)
  const me = useMe()
  const stage = useRef<HTMLDivElement>(null)
  const dragged = useRef(false)
  const list = useMemo(() => models.filter(m => !group || m.category === group), [models, group])
  const groups = useMemo(() => [...new Set(models.map(m => m.category).filter(Boolean))], [models])
  // The big name follows the cursor along the line.
  const named = useSettled((!open && !crowd && models.find(m => m.slug === hover)) || active)
  const outfit = named === active ? look : 0
  const point = useCallback((slug: string | null) => {
    engine.hover = slug
    // The name stays until the cursor finds someone else, so crossing a gap never flickers.
    if (slug) setHover(slug)
  }, [engine])
  /** Once the line moves, the name belongs to whoever arrives in the middle, not to the resting cursor. */
  const travel = useCallback(() => { engine.hover = null; setHover(null) }, [engine])

  const tell = useTell('line', !crowd && !asking && list.length > 1, () => engine.peek()), learned = tell.done

  // Set up the engine once, before the first paint of the figures.
  if (!engine.n) {
    engine.setList(list, active.slug)
    engine.open = engine.openTo = open ? 1 : 0
  }
  engine.onActive = i => { const p = engine.list[i]; if (p && p !== active) { setActive(p); setLook(0) } }

  useEffect(() => {
    const measure = () => { engine.vw = stage.current!.clientWidth; engine.vh = stage.current!.clientHeight; const r = engine.room(); stage.current!.style.setProperty('--open-h', `${r.openH}px`); stage.current!.parentElement!.style.setProperty('--panel', `${r.panel}px`) }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(stage.current!)
    const stop = engine.start()
    return () => { watch.disconnect(); stop() }
  }, [engine])

  useEffect(() => { engine.openTo = open ? 1 : 0 }, [engine, open])
  useEffect(() => {
    engine.crowdTo = crowd ? 1 : 0
    if (!crowd) stage.current!.scrollTo({ top: 0, behavior: 'smooth' })
  }, [engine, crowd])

  // The address follows whoever is open, and Back closes them.
  const show = useCallback((slug: string | null, push = true) => {
    const url = slug ? `/m/${slug}` : '/'
    if (push && location.pathname !== url) history.pushState(null, '', url)
    setOpen(!!slug)
    if (!slug) return
    setCrowd(false)
    const i = engine.list.findIndex(p => p.slug === slug)
    if (i < 0) return
    engine.goTo(i, engine.crowdTo === 1)
    setActive(engine.list[i]!)
    setLook(0)
    travel()
  }, [engine, travel])
  useEffect(() => {
    const back = () => {
      const slug = slugIn(location.pathname)
      if (slug && !engine.list.some(p => p.slug === slug)) { setGroup(''); engine.setList(models, slug) }
      show(slug, false)
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [engine, models, show])
  // Fetch the other outfits of whoever is open ahead of the click. Phones wait for the click, to save data.
  useEffect(() => {
    if (!open || isSmall()) return
    const all = active.images.map(i => picture(i, 1800))
    for (const src of all) void load(src, 30)
    return () => all.forEach(src => drop(src, 30))
  }, [open, active])
  useEffect(() => {
    if (open && slugIn(location.pathname) !== active.slug) history.replaceState(null, '', `/m/${active.slug}`)
    document.title = open ? `${active.name} | ${site.name}` : site.name
  }, [open, active, site.name])

  const filter = (g: string) => {
    travel()
    setGroup(g)
    const next = models.filter(m => !g || m.category === g)
    engine.setList(next, next.includes(active) ? active.slug : next[Math.floor((next.length - 1) / 2)]?.slug)
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, dialog') || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape' && open) show(null)
      if (!crowd && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); travel(); engine.step(e.key === 'ArrowRight' ? 1 : -1) }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [engine, open, crowd, show, travel])
  useEffect(() => {
    const el = stage.current!
    const wheel = (e: WheelEvent) => {
      if (crowd || e.ctrlKey) return
      e.preventDefault()
      travel()
      const unit = e.deltaMode === 1 ? 30 : 1
      engine.wheel((Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * unit)
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [engine, crowd, travel])
  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') engine.sideTo = e.clientX / engine.vw * 2 - 1
      engine.move(e.clientX)
      if (engine.drag?.moved && engine.hover) travel()
    }
    const up = () => {
      if (!engine.drag) return
      dragged.current = engine.release()
      if (dragged.current) learned()
      stage.current?.classList.remove('held')
      // The click that follows a drag must not open anyone.
      setTimeout(() => { dragged.current = false })
    }
    const leave = () => { engine.sideTo = 0 }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up)
    document.documentElement.addEventListener('pointerleave', leave)
    return () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up)
      document.documentElement.removeEventListener('pointerleave', leave)
    }
  }, [engine, travel, learned])

  /** How far someone is from the middle of the line, or null if their picture isn't needed yet. */
  const rankOf = (p: Person) => {
    const i = list.indexOf(p), n = list.length
    if (i < 0) return null
    const d = Math.abs(i - list.indexOf(active)), far = engine.loops ? Math.min(d, n - d) : d
    return open && far > 1 ? null : far
  }
  const mode = open ? 'open' : crowd ? 'crowd' : 'line'

  return <MotionConfig reducedMotion="user">
    <div className={`site ${mode}`}>
      <div ref={stage} className="stage" onPointerDown={e => {
        if (crowd || e.button) return
        engine.press(e.clientX)
        e.currentTarget.classList.add('held')
      }}>
        <div className="floor" />
        <div className="people">
          {models.map(p => <Figure key={p.slug} p={p} engine={engine} hidden={!list.includes(p) || (open && p !== active)}
            shot={p === active ? look : 0} rank={rankOf(p)} sharp={crowd || !isSmall() || rankOf(p)! < 2}
            onHover={on => { if (on ? engine.hover !== p.slug && !engine.drag?.moved : engine.hover === p.slug) point(on ? p.slug : null) }}
            onFocus={() => { if (!open && !crowd) engine.goTo(engine.list.indexOf(p)) }}
            onClick={() => { if (!dragged.current && !open) show(p.slug) }} />)}
          {crowd && <div className="spacer" ref={el => { if (el) el.style.height = `${engine.crowdHeight}px` }} />}
        </div>
      </div>

      <header>
        <AnimatePresence mode="wait" initial={false}>
          {open
            ? <motion.div key="open" className="bar" {...rise}><button onClick={() => show(null)}><Arrow back />Everyone</button><a className="soft" href="/terms">Terms</a></motion.div>
            : <motion.div key="line" className="bar" {...rise}>
              <div className="brand"><b>{site.name}</b><p>{site.tagline}</p></div>
              <nav aria-label="Pages">
                {site.store && <a href="/store">Store</a>}
                {site.feed && <a href="/feed">Feed</a>}
                {site.book && <a href="/lookbook">Lookbook</a>}
                {site.contact && <a href={site.contact}>Contact</a>}
                <a href="/account">{me ? 'Account' : 'Sign in'}{!!me?.unread && <span className="dot"><span className="sr">{me.unread} new</span></span>}</a>
                <a href="/terms">Terms</a>
              </nav>
              <button className="send" onClick={() => setAsking(true)}>Send your product</button>
            </motion.div>}
        </AnimatePresence>
      </header>

      <AnimatePresence initial={false}>{!crowd && <motion.section key="who" className="who" aria-live="polite" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
        <Name name={named.name} id={named.slug} />
      </motion.section>}</AnimatePresence>
      <AnimatePresence initial={false}>{!crowd && !open && <motion.div key="brief" {...rise}><Brief p={named} /></motion.div>}</AnimatePresence>

      <AnimatePresence initial={false}>
        {!open && models.length > 1 && <motion.div key="choose" className="choose" {...rise}>
          {groups.length > 1 && <div className="filters" role="group" aria-label="Show">{['', ...groups].map(g =>
            <button key={g} aria-pressed={g === group} onClick={() => filter(g)}>{g || 'All'}{g === group && <motion.i layoutId="mark" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}</button>)}</div>}
          <button onClick={() => { travel(); setCrowd(!crowd) }}>{crowd ? 'Line them up' : 'See everyone'}</button>
        </motion.div>}
        {open && <motion.aside key="panel" className="panel" {...rise}>
          <AnimatePresence mode="wait" initial={false}><motion.div key={named.slug} className="about" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0, transition: { duration: .35 } }} exit={{ opacity: 0, transition: { duration: .14 } }}>
          <Facts p={named} />
          {named.note && <p className="note">{named.note}</p>}
          <Looks p={named} at={outfit} onPick={setLook} />
          <div className="actions"><button className="ask" onClick={() => { if (!picks.includes(named.slug)) setPicks([...picks, named.slug]); setAsking(true) }}>Use this model</button><Share name={named.name} /></div>
          </motion.div></AnimatePresence>
        </motion.aside>}
        {!crowd && list.length > 1 && <motion.div key="steps" className={`steps ${tell.shown ? 'telling' : ''}`} {...rise}>
          <button aria-label="Previous model" onClick={() => { travel(); learned(); engine.step(-1) }}><Arrow back /></button>
          <button aria-label="Next model" onClick={() => { travel(); learned(); engine.step(1) }}><Arrow /></button>
        </motion.div>}
      </AnimatePresence>
      <Enquiry open={asking} onClose={() => setAsking(false)} cast={cast} picks={picks} onPicks={setPicks} contact={site.contact} />
    </div>
  </MotionConfig>
}

type FigureProps = { p: Person; engine: Engine; hidden: boolean; shot: number; rank: number | null; sharp: boolean; onHover: (on: boolean) => void; onFocus: () => void; onClick: () => void }
function Figure({ p, engine, hidden, shot, rank, sharp, onHover, onFocus, onClick }: FigureProps) {
  const root = useRef<HTMLAnchorElement>(null), tag = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    engine.figures.set(p.slug, { person: p, root: root.current!, tag: tag.current!, shift: { x: 0, y: 0, vx: 0, vy: 0 }, x: 0, y: 0, near: 0, shown: 0 })
    return () => { engine.figures.delete(p.slug) }
  }, [engine, p])
  // An outfit only appears once its picture is ready, so nobody ever blinks out. The small picture comes first, then the sharp one.
  const wanted = p.images[shot] ?? p.images[0]!
  const [on, setOn] = useState<{ shot: Shot; big: boolean } | null>(null), image = on?.shot ?? wanted
  useEffect(() => {
    if (rank === null) return
    let live = true
    const small = picture(wanted, 700), big = picture(wanted, 1800)
    const show = (isBig: boolean) => { if (live) setOn(old => old?.shot === wanted && (old.big || !isBig) ? old : { shot: wanted, big: isBig }) }
    if (ready(big)) { show(true); return () => { live = false } }
    void load(small, rank ? rank + 1 : 0).then(() => {
      show(false)
      if (live && sharp) void load(big, rank ? rank + 10 : 1).then(ok => { if (ok) show(true) })
    })
    return () => { live = false; drop(big) }
  }, [wanted, rank, sharp])
  return <a ref={root} href={`/m/${p.slug}`} className={`figure ${image.cutout ? '' : 'photo'}`} aria-label={p.name} draggable={false}
    tabIndex={hidden ? -1 : 0} aria-hidden={hidden}
    onPointerMove={e => { if (e.pointerType === 'mouse') onHover(true) }} onPointerLeave={() => onHover(false)}
    onFocus={e => { if (e.currentTarget.matches(':focus-visible')) onFocus() }}
    onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onClick() }}>
    {on && <motion.span className="shadow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: .3 }} />}
    <AnimatePresence initial={false}>
      {on && <motion.img key={image.key} src={picture(image, on.big ? 1800 : 700)} alt="" draggable={false} decoding="async" style={{ '--cx': `${-image.cx * 100}%` } as object}
        initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: .3 } }} exit={{ opacity: 0, transition: { duration: .3, delay: .15 } }} />}
    </AnimatePresence>
    <span ref={tag} className="tag">{p.name}</span>
  </a>
}

function Share({ name }: { name: string }) {
  const [done, setDone] = useState(false)
  return <button onClick={async () => {
    const url = location.origin + location.pathname
    try {
      if (navigator.share && matchMedia('(pointer:coarse)').matches) { await navigator.share({ title: name, url }); return }
      await navigator.clipboard.writeText(url)
      setDone(true)
      setTimeout(() => setDone(false), 2000)
    } catch (e) { if ((e as Error).name !== 'AbortError') prompt('Copy this link', url) }
  }}>{done ? 'Link copied' : 'Share'}</button>
}
