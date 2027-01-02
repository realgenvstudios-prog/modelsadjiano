import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Enquiry, recall, remember, usePicks } from './Enquiry'
import { Arrow, Rights } from './parts'
import { Flat, Person, Sign, useBrand } from './Store'
import { lean, Tell, useTell } from './tell'
import { picture, type FeedData, type Photo, type Product, type Words, type Worn } from './types'

type Slide = { kind: 'full' | 'close'; w: Worn } | { kind: 'group'; people: Worn[] } | { kind: 'flat'; p: Product } | { kind: 'photo'; photo: Photo | Photo['more'][number] }
type Post = { id: string; caption: string; slides: Slide[]; people: Worn['model'][]; product?: Product; groups: string[]; likes: number }

const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
/** On a phone a tile is small enough for the small picture. */
const tiny = innerWidth < 700
const number = (n: number) => n.toLocaleString('en')
const idIn = (path: string) => /^\/feed\/([^/]+)/.exec(path)?.[1] ?? null
/** An example count that stays the same for each post. */
const example = (id: string) => { let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 640 + h % 8200 }
export const listed = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? ''

/** One post per product. What it opens with changes from post to post, like a feed someone put together. */
function posts({ photos, products, order }: FeedData): Post[] {
  const covers = ['close', 'full', 'group', 'flat', 'close', 'full'] as const
  const all = [
    ...photos.map((photo): Post => ({ id: photo.id, caption: photo.caption, slides: [photo, ...photo.more].map((photo): Slide => ({ kind: 'photo', photo })), people: [], groups: [], likes: photo.likes ?? example(photo.id) })),
    ...products.map((p, i): Post => {
      const each = p.worn.filter((w, n) => p.worn.findIndex(x => x.model.slug === w.model.slug) === n), turn = i % each.length
      const people = [...each.slice(turn), ...each.slice(0, turn)], first = people[0]!, line = people.slice(0, 3)
      const flat: Slide = { kind: 'flat', p }, group: Slide = { kind: 'group', people: line }, close: Slide = { kind: 'close', w: first }
      const fulls = people.slice(0, 4).map((w): Slide => ({ kind: 'full', w }))
      const cover = p.cover || covers[i % covers.length]!
      const slides: Slide[] = cover === 'flat' ? [flat, ...fulls, close] : cover === 'full' ? [...fulls, flat, close]
        : cover === 'group' && line.length > 1 ? [group, flat, ...fulls, close] : [close, flat, ...fulls]
      return { id: p.slug, caption: p.caption || p.name, slides, people: people.map(w => w.model), product: p, groups: people.map(w => w.model.category), likes: p.likes ?? example(p.slug) }
    }),
  ]
  return all.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
}

/** The original picture, shown full length, closer, in a line with others, or as the flat lay. */
export function View({ s, big, alt, first }: { s: Slide; big?: boolean; alt: string; first?: boolean }) {
  const size = big ? 1800 : 700
  if (s.kind === 'flat') return <Flat p={s.p} size={size} alt={alt} lazy={!big && !first} first={first} />
  if (s.kind === 'photo') return s.photo.cutout ? <Person w={s.photo as unknown as Worn} size={size} alt={alt} lazy={!big && !first} first={first} />
    : <img className={`photo-shot ${big ? 'whole' : ''}`} style={{ background: s.photo.edge || undefined }} src={picture(s.photo, big || !tiny ? 1800 : 700)} alt={alt} loading={big || first ? 'eager' : 'lazy'} fetchPriority={first ? 'high' : big ? 'auto' : 'low'} />
  if (s.kind === 'group') {
    const tall = Math.max(...s.people.map(w => w.model.height ?? 170))
    return <span className="group" style={{ '--n': s.people.length } as object}>{s.people.map((w, i) => <img key={w.key} src={picture(w, size)} alt={i ? '' : alt} loading={big || first ? 'eager' : 'lazy'} fetchPriority={first ? 'high' : big ? 'auto' : 'low'}
      style={{ '--cx': `${-w.cx * 100}%`, '--at': `${(i + .5) / s.people.length * 100}%`, '--tall': (w.model.height ?? 170) / tall } as object} />)}</span>
  }
  return <span className={s.kind === 'close' ? 'closer' : ''}><Person w={s.w} size={s.kind === 'close' && !tiny ? 1800 : size} alt={alt} lazy={!big && !first} first={first} /></span>
}
const about = (p: Post) => p.product ? `${p.caption} on ${listed([...new Set(p.people.map(m => m.name))])}` : p.caption || 'Feed picture'

/** A set of post ids that stays for the visit. */
export function useMarks(key: string) {
  const [marks, set] = useState<string[]>(() => { try { return JSON.parse(recall(key) ?? '[]') } catch { return [] } })
  const mark = useCallback((id: string, on?: boolean) => set(old => {
    const has = old.includes(id), want = on ?? !has
    if (has === want) return old
    const next = want ? [...old, id] : old.filter(x => x !== id)
    remember(key, JSON.stringify(next))
    return next
  }), [key])
  return [marks, mark] as const
}

export function Feed({ data }: { data: FeedData }) {
  const all = useMemo(() => posts(data), [data]), { words } = data.site
  const [brand, setBrand] = useBrand()
  const [group, setGroup] = useState('')
  const [likes, like] = useMarks('likes')
  const [saves, save] = useMarks('saves')
  const [following, setFollowing] = useState(false)
  const [picks, setPicks] = usePicks(data.cast)
  const [asking, setAsking] = useState(false)
  const groups = useMemo(() => [...new Set(all.flatMap(p => p.groups).filter(Boolean))], [all])
  const list = all.filter(p => !group || (group === 'Saved' ? saves.includes(p.id) : p.groups.includes(group)))
  /** The posts being swiped through, fixed while they are open, and the one on show. */
  const [reel, setReel] = useState<{ list: Post[]; start: number } | null>(() => { const start = all.findIndex(p => p.id === data.open); return start < 0 ? null : { list: all, start } })
  const grid = useRef<HTMLUListElement>(null)
  const handle = (brand || 'yourbrand').normalize('NFKD').toLowerCase().replace(/[^a-z0-9._]+/g, '') || 'yourbrand'

  const open = (from: Post[], id: string) => { history.pushState(null, '', `/feed/${id}`); setReel({ list: from, start: from.findIndex(p => p.id === id) }) }
  const close = useCallback((push = true) => {
    const last = idIn(location.pathname)
    if (push) history.pushState(null, '', '/feed')
    setReel(null)
    if (last) requestAnimationFrame(() => { const tile = grid.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(last)}"]`); tile?.scrollIntoView({ block: 'nearest' }); tile?.focus({ preventScroll: true }) })
  }, [])
  useEffect(() => {
    const back = () => {
      const start = all.findIndex(p => p.id === idIn(location.pathname))
      if (start < 0) setReel(null); else setReel({ list: all, start })
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [all])
  useEffect(() => { document.title = `${brand || 'Example feed'} | ${data.site.name}` }, [brand, data.site.name])
  useEffect(() => { document.documentElement.style.overflow = reel ? 'hidden' : '' }, [reel])
  const ask = (models: string[] = []) => { setPicks([...new Set([...picks, ...models])]); setAsking(true) }

  return <MotionConfig reducedMotion="user">
    <div className="profile" inert={!!reel}>
      <div className="strip"><a href="/"><Arrow back />{data.site.name}</a><p>{words.feedLine}</p><button onClick={() => ask()}>Send your product</button></div>
      <header className="who-brand">
        <span className="avatar" aria-hidden="true">{(brand || 'Your brand').trim()[0]?.toUpperCase()}</span>
        <div>
          <Sign brand={brand} onBrand={setBrand} />
          <p className="handle">@{handle}</p>
        </div>
        <ul className="stats"><li><b>{all.length}</b> posts</li><li><b>{number(+words.feedFollowers + +following)}</b> followers</li><li><b>{number(+words.feedFollowing)}</b> following</li></ul>
        <p className="bio">{!brand && `${words.feedHint} `}{words.feedBio}</p>
        <div className="acts"><button className={following ? 'on' : ''} aria-pressed={following} onClick={() => setFollowing(!following)}>{following ? 'Following' : 'Follow'}</button><button className="on" onClick={() => ask()}>Send your product</button></div>
      </header>
      <main>
        <div className="tools"><div className="filters" role="group" aria-label="Show">{['', ...groups, 'Saved'].map(g =>
          <button key={g} aria-pressed={g === group} onClick={() => setGroup(g)}>{g || 'All'}{g === group && <motion.i layoutId="mark" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}</button>)}</div></div>
        <ul className="tiles" ref={grid}>
          <AnimatePresence mode="popLayout" initial={false}>
            {list.map((p, i) => <motion.li key={p.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: .15 } }} transition={{ duration: .4, ease: [.2, .75, .2, 1] }}>
              <Tile p={p} first={i < 9} liked={likes.includes(p.id)} onOpen={() => open(list, p.id)} /></motion.li>)}
          </AnimatePresence>
          {group !== 'Saved' && <li key="yours"><button className="tile yours" onClick={() => ask()}><b>Your product here</b><span>Send a photo</span></button></li>}
        </ul>
        {group === 'Saved' && !list.length && <p className="empty">Nothing saved yet. Open a post and press the bookmark to keep it here.</p>}
      </main>
      <footer className="shop-foot"><p>This is an example. The models are digital, and the numbers aren’t real.</p><Rights name={data.site.name} /></footer>
    </div>
    <AnimatePresence>{reel && <Reel key="reel" list={reel.list} start={reel.start} name={brand || 'Your brand'} handle={handle} likes={likes} saves={saves} following={following}
      onLike={like} onSave={save} onFollow={() => setFollowing(!following)} onClose={close} onAsk={ask} busy={asking} words={words} />}</AnimatePresence>
    <Enquiry open={asking} onClose={() => setAsking(false)} cast={data.cast} picks={picks} onPicks={setPicks} contact={data.site.contact} brand={brand} onBrand={setBrand}
      liked={all.flatMap(p => p.product && (likes.includes(p.id) || saves.includes(p.id)) ? [p.product] : [])} />
  </MotionConfig>
}

/** A square in the grid. Resting the mouse on it shows the post's next picture. */
function Tile({ p, first, liked, onOpen }: { p: Post; first: boolean; liked: boolean; onOpen: () => void }) {
  const [over, setOver] = useState(false), next = p.slides[1]
  return <a className="tile frame" data-id={p.id} href={`/feed/${p.id}`} aria-label={about(p)} onPointerEnter={e => { if (e.pointerType === 'mouse') setOver(true) }} onPointerLeave={() => setOver(false)}
    onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onOpen() }}>
    <View s={p.slides[0]!} alt="" first={first} />
    <AnimatePresence>{over && next && <motion.span className="fill next" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .3 }}><View s={next} alt="" /></motion.span>}</AnimatePresence>
    {p.slides.length > 1 && <svg className="many" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h12v12M4 8h12v12H4z" /></svg>}
    <span className={`count ${over ? 'show' : ''}`}><Heart on={liked} />{number(p.likes + +liked)}</span>
  </a>
}

type ReelProps = {
  list: Post[]; start: number; name: string; handle: string; likes: string[]; saves: string[]; following: boolean; busy: boolean; words: Words
  onLike: (id: string, on?: boolean) => void; onSave: (id: string) => void; onFollow: () => void; onClose: () => void; onAsk: (models?: string[]) => void
}
/** Swipe up, sideways for more of the same one. */
function Reel({ list, start, onClose, busy, words, ...rest }: ReelProps) {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(start)
  // One thing at a time: first that the next post is below, and on that post, that there are more pictures beside it.
  const tell = useTell('posts', at < list.length && !busy, () => lean(box.current?.children, 'Y', 56)), learned = tell.done
  useEffect(() => { if (at !== start) learned() }, [at, start, learned])
  useLayoutEffect(() => { const b = box.current!; b.scrollTop = start * b.clientHeight; b.focus({ preventScroll: true }) }, [start])
  const go = useCallback((by: number) => { const b = box.current!; b.scrollTo({ top: (Math.round(b.scrollTop / b.clientHeight) + by) * b.clientHeight, behavior: calm ? 'auto' : 'smooth' }) }, [])
  useEffect(() => { const p = list[at]; if (p && idIn(location.pathname) && idIn(location.pathname) !== p.id) history.replaceState(null, '', `/feed/${p.id}`) }, [at, list])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (busy || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); go(e.key === 'ArrowDown' ? 1 : -1) }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); box.current!.querySelector<HTMLElement>(`[data-post="${at}"] [data-go="${e.key === 'ArrowRight' ? 1 : -1}"]`)?.click() }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [at, busy, go, onClose])
  return <motion.div className="reel" role="region" aria-label="Posts" initial={{ opacity: 0, scale: .97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .98 }} transition={{ duration: .28, ease: [.2, .75, .2, 1] }}>
    <button className="leave" onClick={() => onClose()}><Arrow back />All posts</button>
    <div className="reel-box" ref={box} tabIndex={-1} onScroll={e => { const b = e.currentTarget; setAt(Math.round(b.scrollTop / b.clientHeight)) }}>
      {list.map((p, i) => <PostView key={p.id} p={p} i={i} near={Math.abs(i - at) < 2} now={i === at} up={tell.shown} side={tell.learned && !busy} {...rest} />)}
      <section className="reel-end" inert={at !== list.length}><h2>{words.feedEndTitle}</h2><p>{words.feedEndText}</p>
        <button className="add" onClick={() => rest.onAsk()}>Send your product</button></section>
    </div>
    <div className="updown"><button aria-label="Previous post" disabled={!at} onClick={() => go(-1)}><Arrow back /></button><button aria-label="Next post" disabled={at >= list.length} onClick={() => go(1)}><Arrow /></button></div>
  </motion.div>
}

type PostProps = Omit<ReelProps, 'list' | 'start' | 'onClose' | 'busy' | 'words'> & { p: Post; i: number; near: boolean; now: boolean; up: boolean; side: boolean }
function PostView({ p, i, near, now, up, side, name, handle, likes, saves, following, onLike, onSave, onFollow, onAsk }: PostProps) {
  const row = useRef<HTMLUListElement>(null)
  const [slide, setSlide] = useState(0)
  const [hearts, setHearts] = useState<{ id: number; x: number; y: number }[]>([])
  const tap = useRef({ at: 0, x: 0, y: 0 })
  const liked = likes.includes(p.id), saved = saves.includes(p.id), s = p.slides[slide]
  const tell = useTell('pictures', now && side && p.slides.length > 1, () => lean(row.current?.children, 'X', 44)), learned = tell.done
  useEffect(() => { if (slide) learned() }, [slide, learned])
  const go = (by: number) => { const r = row.current!; r.scrollTo({ left: (Math.round(r.scrollLeft / r.clientWidth) + by) * r.clientWidth, behavior: calm ? 'auto' : 'smooth' }) }
  // The picture on show decides whose name is here.
  const shown = !s || s.kind === 'flat' || s.kind === 'photo' ? [] : s.kind === 'group' ? s.people.map(w => w.model) : [s.w.model]
  const models = shown.length ? shown : p.people.slice(0, 1)
  return <section className="post" data-post={i} inert={!now} aria-label={about(p)}>
    <div className="media" onClick={e => {
      // Two quick taps in one place like the post.
      const t = tap.current, r = e.currentTarget.getBoundingClientRect(), quick = e.timeStamp - t.at < 350 && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 40
      tap.current = { at: quick ? 0 : e.timeStamp, x: e.clientX, y: e.clientY }
      if (!quick) return
      onLike(p.id, true)
      setHearts(h => [...h, { id: e.timeStamp, x: e.clientX - r.left, y: e.clientY - r.top }])
    }}>
      <ul className="slides" ref={row} onScroll={e => setSlide(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        {near && p.slides.map((x, n) => <li key={n}>{(now ? Math.abs(n - slide) < 2 : !n) && <View s={x} big alt={n ? '' : about(p)} />}</li>)}
      </ul>
      {hearts.map(h => <motion.span key={h.id} className="burst" style={{ left: h.x, top: h.y }} initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1.15, 1, 1.25], opacity: [0, 1, 1, 0] }} transition={{ duration: .9, times: [0, .25, .6, 1] }}
        onAnimationComplete={() => setHearts(old => old.filter(o => o.id !== h.id))}><Heart on /></motion.span>)}
      {p.slides.length > 1 && <div onClick={e => e.stopPropagation()}>
        <button className="side-go prev" data-go="-1" aria-label="Previous picture" disabled={!slide} onClick={() => go(-1)}><Arrow back /></button>
        <button className="side-go" data-go="1" aria-label="Next picture" disabled={slide === p.slides.length - 1} onClick={() => go(1)}><Arrow /></button>
        <p className="dots" aria-label={`Picture ${slide + 1} of ${p.slides.length}`}>{p.slides.map((_, n) => <i key={n} className={n === slide ? 'on' : ''} />)}</p>
      </div>}
      <Tell shown={now && up} up>Swipe up</Tell>
      <Tell shown={tell.shown}>Swipe</Tell>
    </div>
    <div className="post-side">
      <div className="rail">
        <button aria-pressed={liked} aria-label="Like" onClick={() => onLike(p.id)}><motion.span key={`${liked}`} initial={{ scale: liked ? .5 : 1 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}><Heart on={liked} /></motion.span><small>{number(p.likes + +liked)}</small></button>
        <button aria-pressed={saved} aria-label="Save" onClick={() => onSave(p.id)}><motion.span key={`${saved}`} initial={{ scale: saved ? .5 : 1 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 14 }}>
          <svg viewBox="0 0 24 24" className={saved ? 'solid' : ''} aria-hidden="true"><path d="M6 4h12v16l-6-4.5L6 20z" /></svg></motion.span><small>{saved ? 'Saved' : 'Save'}</small></button>
      </div>
      <div className="by"><span className="avatar" aria-hidden="true">{name.trim()[0]?.toUpperCase()}</span><b>{handle}</b><button aria-pressed={following} onClick={onFollow}>{following ? 'Following' : 'Follow'}</button></div>
      {p.caption && <p className="caption">{p.caption}{shown.length > 0 && <span>{/[.!?]$/.test(p.caption) ? '' : '.'} Worn by {listed(shown.map(m => m.name))}.</span>}</p>}
      <div className="post-acts">
        <button className="on" onClick={() => onAsk(models.map(m => m.slug))}>{!models.length ? 'Send your product' : models.length > 1 ? 'Use these models' : `Use ${models[0]!.name}`}</button>
        {p.product?.shop && <a href={`/store/${p.product.slug}`}>See it in the store</a>}
      </div>
    </div>
  </section>
}
const Heart = ({ on }: { on?: boolean }) => <svg viewBox="0 0 24 24" className={`heart ${on ? 'solid' : ''}`} aria-hidden="true"><path d="M12 20.5C5 15.5 3 12 3 8.8 3 6 5.1 4 7.6 4 9.500 4 11.100 5 12 6.700 12.900 5 14.500 4 16.400 4 18.900 4 21 6 21 8.800 21 12 19 15.500 12 20.500z" /></svg>
