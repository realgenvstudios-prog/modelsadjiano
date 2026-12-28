import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Enquiry, recall, remember, usePicks } from './Enquiry'
import { load, useSharp } from './load'
import { Arrow, Rights } from './parts'
import { picture, type Product, type StoreData, type Worn } from './types'

type View = 'flat' | 'worn'
type Line = { slug: string; size: string; look: string; n: number }
const slugIn = (path: string) => /^\/store\/([^/]+)/.exec(path)?.[1] ?? null
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches

/** What the visitor calls their shop. Kept for this browser, and it can arrive in the link. */
export function useBrand() {
  const [brand, set] = useState(() => {
    const given = new URLSearchParams(location.search).get('brand')
    try { return (given ?? localStorage.getItem('brand') ?? '').slice(0, 24) } catch { return (given ?? '').slice(0, 24) }
  })
  return [brand, (v: string) => { set(v); try { localStorage.setItem('brand', v) } catch { /* private window */ } }] as const
}

/** The brand name, typed right where it shows. */
export const Sign = ({ brand, onBrand }: { brand: string; onBrand: (b: string) => void }) => <label className="sign"><span className="sr">Your brand name</span>
  <span className="grow" data-text={brand || 'Your brand'}><input value={brand} placeholder="Your brand" maxLength={24} spellCheck={false} autoComplete="organization"
    onChange={e => onBrand(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} /></span></label>

export function Store({ data }: { data: StoreData }) {
  const { products, site } = data
  const [brand, setBrand] = useBrand()
  const [open, setOpen] = useState(data.open)
  const [group, setGroup] = useState('')
  const [view, setView] = useState<View>('flat')
  const [bag, setBag] = useState<Line[]>(() => { try { return (JSON.parse(recall('bag') ?? '[]') as Line[]).filter(l => products.some(p => p.slug === l.slug && p.worn.some(w => w.key === l.look))) } catch { return [] } })
  useEffect(() => remember('bag', JSON.stringify(bag)), [bag])
  const [done, setDone] = useState(false), count = bag.reduce((n, l) => n + l.n, 0)
  const [picks, setPicks] = usePicks(data.cast)
  const [asking, setAsking] = useState(false)
  const drawer = useRef<HTMLDialogElement>(null)
  const touched = useRef(false)
  const wall = useRef(0)
  const product = products.find(p => p.slug === open) ?? null
  const groups = useMemo(() => [...new Set(products.flatMap(p => p.worn.map(w => w.model.category)).filter(Boolean))], [products])
  // In a group, a product is shown on someone from that group.
  const list = useMemo(() => products.map(p => ({ p, on: p.worn.find(w => !group || w.model.category === group) })).filter(x => x.on) as { p: Product; on: Worn }[], [products, group])

  // The shop opens on flat lays, then changes to models once by itself, as soon as those pictures are ready.
  useEffect(() => {
    if (open || touched.current) return
    let live = true
    const ready = list.slice(0, 8).map(x => { const i = new Image(); i.src = picture(x.on, 700); return i.decode().catch(() => {}) })
    void Promise.all([...ready, new Promise(r => setTimeout(r, calm ? 0 : 1700))]).then(() => { if (live && !touched.current) { touched.current = true; setView('worn') } })
    return () => { live = false }
  }, [open, list])
  const choose = (v: View) => { touched.current = true; setView(v) }

  const go = useCallback((slug: string | null, push = true) => {
    if (slug) wall.current = scrollY
    if (push) history.pushState(null, '', slug ? `/store/${slug}` : '/store')
    setOpen(slug)
    requestAnimationFrame(() => scrollTo(0, slug ? 0 : wall.current))
  }, [])
  useEffect(() => {
    const back = () => go(slugIn(location.pathname), false)
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [go])
  useEffect(() => { document.title = `${product?.name ?? 'Example store'} | ${brand || site.name}` }, [product, brand, site.name])

  const add = (line: Omit<Line, 'n'>, buy = false) => {
    const same = bag.findIndex(l => l.slug === line.slug && l.size === line.size && l.look === line.look)
    // Buying straight away doesn't add a second one of what is already in the bag.
    setBag(same < 0 ? [...bag, { ...line, n: 1 }] : buy ? bag : bag.map((l, i) => i === same ? { ...l, n: l.n + 1 } : l))
    setDone(buy)
    drawer.current!.showModal()
  }

  return <MotionConfig reducedMotion="user">
    <div className="strip"><a href="/"><Arrow back />{site.name}</a><p>An example store, made with our digital models</p><button onClick={() => setAsking(true)}>Send your product</button></div>
    <header className={`shop-head ${product ? 'small' : ''}`}>
      <Sign brand={brand} onBrand={setBrand} />
      <button className="bag" onClick={() => drawer.current!.showModal()}>Bag{count > 0 && <motion.span key={count} initial={{ scale: 1.5 }} animate={{ scale: 1 }}>{count}</motion.span>}</button>
      {!product && !brand && <p className="hint">Type your brand name to see it as your store.</p>}
    </header>

    <main className="shop-main">
      {product ? <Detail key={product.slug} p={product} others={products.filter(x => x !== product).slice(0, 4)} group={group} onBack={() => go(null)} onOpen={go} onAdd={add} /> : <>
        <div className="tools">
          {groups.length > 1 && <div className="filters" role="group" aria-label="Show">{['', ...groups].map(g =>
            <button key={g} aria-pressed={g === group} onClick={() => setGroup(g)}>{g || 'All'}{g === group && <motion.i layoutId="mark" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}</button>)}</div>}
          <div className="switch" role="group" aria-label="Product photos">{([['flat', 'Flat lay'], ['worn', 'On model']] as const).map(([v, label]) =>
            <button key={v} aria-pressed={view === v} onClick={() => choose(v)}>{view === v && <motion.i layoutId="thumb" transition={{ type: 'spring', stiffness: 380, damping: 34 }} />}<span>{label}</span></button>)}</div>
        </div>
        <ul className={`wall ${view}`}>{list.map(({ p, on }, i) => <Card key={p.slug} p={p} on={on} i={i} onOpen={() => go(p.slug)} onAdd={add} />)}</ul>
      </>}
    </main>
    <footer className="shop-foot"><p>This is an example. The clothes aren’t for sale, and the models are digital.</p><Rights name={site.name} /></footer>
    <Bag refTo={drawer} lines={bag} products={products} done={done} onDone={setDone} onCount={(i, n) => setBag(n < 1 ? bag.filter((_, k) => k !== i) : bag.map((l, k) => k === i ? { ...l, n } : l))} onAsk={models => {
      drawer.current!.close()
      setPicks([...new Set([...picks, ...models])])
      setAsking(true)
    }} />
    <Enquiry open={asking} onClose={() => setAsking(false)} cast={data.cast} picks={picks} onPicks={setPicks} contact={site.contact} brand={brand} onBrand={setBrand}
      liked={products.filter(p => bag.some(l => l.slug === p.slug))} />
  </MotionConfig>
}

/** A flat lay. A photo's own background colour fills the card around it. */
export const Flat = ({ p, size, alt, lazy, first }: { p: Product; size: 700 | 1800; alt: string; lazy?: boolean; first?: boolean }) => {
  const src = useSharp(p.flat, size, lazy)
  return <span className={`flat ${p.flat.cutout ? '' : 'photo'}`} style={{ background: p.flat.edge || undefined }}><img src={src} alt={alt} loading={lazy ? 'lazy' : 'eager'} fetchPriority={first ? 'high' : lazy ? 'low' : 'auto'} /></span>
}
function Card({ p, on, i, onOpen, onAdd }: { p: Product; on: Worn; i: number; onOpen: () => void; onAdd: (l: Omit<Line, 'n'>) => void }) {
  const [asks, setAsks] = useState(false)
  const put = (size: string) => { setAsks(false); onAdd({ slug: p.slug, size, look: on.key }) }
  return <li onKeyDown={e => { if (e.key === 'Escape') setAsks(false) }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setAsks(false) }} style={{ '--i': i % 8 } as object}><a href={`/store/${p.slug}`} onClick={e => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); onOpen() }}>
    <span className="frame">
      <Flat p={p} size={700} alt={`${p.name}, flat lay`} lazy={i >= 8} first={i < 4} />
      <span className="worn"><Person w={on} size={700} lazy={i >= 8} alt={`${p.name} on ${on.model.name}`} /></span>
    </span>
    <span className="line"><b>{p.name}</b>{p.price && <span>{p.price}</span>}</span>
  </a>
    <div className={`quick ${asks ? 'asks' : ''}`}>
      {asks && p.sizes.map(s => <button key={s} aria-label={`Add ${p.name} in size ${s}`} onClick={() => put(s)}>{s}</button>)}
      <button className="plus" aria-label={asks ? 'Close sizes' : `Add ${p.name} to bag`} aria-expanded={p.sizes.length > 1 ? asks : undefined} onClick={() => p.sizes.length > 1 ? setAsks(!asks) : put(p.sizes[0] ?? '')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
    </div></li>
}
/** A full figure with the head centred, so people don't shift from one picture to the next. */
export const Person = ({ w, size, alt, lazy, first }: { w: Worn; size: 700 | 1800; alt: string; lazy?: boolean; first?: boolean }) => {
  const src = useSharp(w, size, lazy)
  return <img className={`person ${w.cutout ? '' : 'photo'}`} src={src} alt={alt} loading={lazy ? 'lazy' : 'eager'} fetchPriority={first ? 'high' : lazy ? 'low' : 'auto'} style={{ '--cx': `${-w.cx * 100}%` } as object} />
}

type DetailProps = { p: Product; others: Product[]; group: string; onBack: () => void; onOpen: (slug: string) => void; onAdd: (l: Omit<Line, 'n'>, buy?: boolean) => void }
function Detail({ p, others, group, onBack, onOpen, onAdd }: DetailProps) {
  // One button per model, even if someone wears the piece in several pictures.
  const people = useMemo(() => p.worn.filter((w, i) => p.worn.findIndex(x => x.model.slug === w.model.slug) === i), [p])
  const [first] = useState(() => p.worn.find(w => w.model.category === group) ?? p.worn[0]!)
  /** The picture on show. Null is the flat lay, and the model chosen stays as they were. */
  const [shown, setShown] = useState<Worn | null>(first)
  const [who, setWho] = useState(first.model.slug)
  const [size, setSize] = useState(p.sizes[Math.floor((p.sizes.length - 1) / 2)] ?? '')
  const own = p.worn.filter(w => w.model.slug === who), model = own[0]!.model
  const line = { slug: p.slug, size, look: (shown ?? own[0]!).key }
  const pick = (w: Worn) => { setWho(w.model.slug); setShown(w) }
  useEffect(() => { if (innerWidth >= 900) for (const w of p.worn) void load(picture(w, 1800), 30) }, [p])
  return <motion.article className="detail" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: .35 } }}>
    <button className="back" onClick={onBack}><Arrow back />All products</button>
    <div className="shots">
      <div className="frame big"><AnimatePresence initial={false}>
        <motion.span key={shown?.key ?? 'flat'} className="fill" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: .35 } }} exit={{ opacity: 0, transition: { duration: .35, delay: .1 } }}>
          {shown ? <Person w={shown} size={1800} alt={`${p.name} on ${shown.model.name}`} /> : <Flat p={p} size={1800} alt={`${p.name}, flat lay`} />}
        </motion.span></AnimatePresence></div>
      <ul className="thumbs">
        <li><button aria-pressed={!shown} onClick={() => setShown(null)}><span className="frame"><Flat p={p} size={700} alt="" /></span>Flat lay</button></li>
        {own.map((w, i) => <li key={w.key}><button aria-pressed={shown === w} onClick={() => setShown(w)}><span className="frame"><Person w={w} size={700} alt="" /></span>{own.length > 1 ? `On model ${i + 1}` : 'On model'}</button></li>)}
      </ul>
    </div>
    <div className="buy">
      <h1>{p.name}</h1>
      {p.price && <p className="price">{p.price}</p>}
      {people.length > 1 && <section><h2>See it on</h2><ul className="faces">{people.map(w => <li key={w.model.slug}><button aria-pressed={w.model.slug === who} onClick={() => pick(w)}>
        <span className="face"><img src={picture(w, 700)} alt="" style={{ '--cx': `${-w.cx * 100}%` } as object} /></span>{w.model.name}</button></li>)}</ul></section>}
      <p className="soft">{model.name}{model.height ? ` is ${model.height} cm` : ' is wearing it'}{model.height && model.size ? ` and wears size ${model.size}` : ''}.</p>
      {p.sizes.length > 0 && <section><h2>Size</h2><div className="sizes" role="group" aria-label="Size">{p.sizes.map(s => <button key={s} aria-pressed={s === size} onClick={() => setSize(s)}>{s}</button>)}</div></section>}
      <div className="cta"><button className="add" onClick={() => onAdd(line, true)}>Buy now</button><button className="add plainer" onClick={() => onAdd(line)}>Add to bag</button></div>
      {p.note && <p>{p.note}</p>}
      <a className="soft" href={`/m/${model.slug}`}>See more of {model.name}</a>
    </div>
    {others.length > 0 && <section className="more"><h2>More from the store</h2><ul className="wall worn">{others.map((o, i) => <Card key={o.slug} p={o} on={o.worn.find(w => w.model.slug === who) ?? o.worn[0]!} i={i} onOpen={() => onOpen(o.slug)} onAdd={onAdd} />)}</ul></section>}
  </motion.article>
}

/** Reads "GH₵ 2,800" as its currency and amount. */
const cost = (price: string) => { const m = /^([^\d]*)([\d,]+(?:\.\d+)?)/.exec(price); return m ? { sign: m[1]!, amount: Number(m[2]!.replace(/,/g, '')) } : null }

type BagProps = { refTo: React.RefObject<HTMLDialogElement | null>; lines: Line[]; products: Product[]; done: boolean; onDone: (d: boolean) => void; onCount: (i: number, n: number) => void; onAsk: (models: string[]) => void }
function Bag({ refTo, lines, products, done, onDone, onCount, onAsk }: BagProps) {
  const items = lines.map(l => { const p = products.find(x => x.slug === l.slug)!; return { ...l, p, w: p.worn.find(w => w.key === l.look)! } })
  const names = [...new Set(items.map(i => i.w.model.name))]
  const people = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]
  const close = () => refTo.current!.close()
  const costs = items.map(i => cost(i.p.price)), sign = costs[0]?.sign
  // A total only makes sense when everything has a price in the same currency.
  const total = costs.every(c => c && c.sign === sign) ? sign + costs.reduce((sum, c, k) => sum + c!.amount * items[k]!.n, 0).toLocaleString('en') : ''
  return <dialog ref={refTo} className="drawer" aria-label="Bag" onClose={() => onDone(false)} onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="inner"><div className="top"><h2>{done ? 'Want your store to look like this?' : 'Bag'}</h2><button onClick={close}>Close</button></div>
      {done ? <div className="pitch">
        <p>Nothing here is for sale. This is what your own products could look like.</p>
        <ol><li>Send a flat lay of your product.</li><li>{people ? `We put it on ${people}, or anyone else you choose.` : 'Choose the models you like.'}</li><li>You get photos ready for your store.</li></ol>
        <button className="add" onClick={() => onAsk(items.map(i => i.w.model.slug))}>Send your product</button>
        <a className="soft" href="/">See all the models</a>
      </div> : items.length ? <>
        <ul>{items.map((i, n) => <li key={n}><span className="frame"><Person w={i.w} size={700} alt="" /></span><span><b>{i.p.name}</b>{i.size && <span>Size {i.size}</span>}{i.p.price && <span>{i.p.price}</span>}<span className="many-of"><button aria-label={`One less ${i.p.name}`} onClick={() => onCount(n, i.n - 1)}>−</button><span aria-live="polite">{i.n}</span><button aria-label={`One more ${i.p.name}`} onClick={() => onCount(n, i.n + 1)}>+</button><button className="out" onClick={() => onCount(n, 0)}>Remove</button></span></span></li>)}</ul>
        <div className="pay">{total && <p><span>Total</span><b>{total}</b></p>}<button className="add" onClick={() => onDone(true)}>Checkout</button></div>
      </> : <p className="soft">Your bag is empty.</p>}
    </div>
  </dialog>
}
