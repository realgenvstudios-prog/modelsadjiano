import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { Enquiry, usePicks } from './Enquiry'
import { View } from './Feed'
import { Num } from './Lookbook'
import { Arrow, Rights } from './parts'
import { Flat, Person } from './Store'
import type { WelcomeData } from './types'

const ease = [.2, .75, .2, 1] as const

/** Where a private link opens: their name, and three doors. */
export function Welcome({ data }: { data: WelcomeData }) {
  const { products, brand, site } = data
  const [picks, setPicks] = usePicks(data.cast)
  const [asking, setAsking] = useState(false)
  const [name, setName] = useState(brand)
  const [turn, setTurn] = useState(0)
  // The store's picture goes from flat lay to model and on to the next product, slowly.
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) setTurn(n => n + 1) }, 2600); return () => clearInterval(t) }, [])
  const one = products[Math.floor(turn / 2) % products.length], book = products[1] ?? products[0]
  const doors = one && book ? [
    { to: '/store', title: 'Your store', text: 'Flat lays that become photos on models.', art: <AnimatePresence initial={false}><motion.span key={turn} className="fill" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .7 }}>
      {turn % 2 ? <Person w={one.worn[0]!} size={700} alt="" /> : <Flat p={one} size={700} alt="" />}</motion.span></AnimatePresence> },
    { to: '/feed', title: 'Your feed', text: 'Posts ready for Instagram and TikTok.', art: <span className="mini">{products.slice(0, 4).map((p, i) => <span key={p.slug}><View s={{ kind: i % 3 ? 'full' : 'close', w: p.worn[0]! }} alt="" /></span>)}</span> },
    { to: '/lookbook', title: 'Your lookbook', text: 'Numbered styles your customers pick.', art: <><Person w={book.worn[0]!} size={700} alt="" /><Later><Num s={{ n: 7 }} on /></Later></> },
  ].filter(d => data.doors.includes(d.to)) : []
  return <MotionConfig reducedMotion="user">
    <main className="welcome">
      <p className="from">Made for you by {site.name}</p>
      <h1 style={{ '--len': Math.max(8, brand.length), '--word': Math.max(6, ...brand.split(' ').map(w => w.length)) } as object}>{brand.split(' ').map((word, w, all) => <span className="word" key={w} aria-hidden="true">{[...word].map((c, i) => <span className="slot" key={i}><motion.span initial={{ y: '110%' }} animate={{ y: 0 }} transition={{ duration: .7, delay: .1 + (all.slice(0, w).join(' ').length + i) * .025, ease }}>{c}</motion.span></span>)} </span>)}<span className="sr">{brand}</span></h1>
      <p className="lead">This is how your products could look on our digital models.</p>
      <ul className="doors">{doors.map((d, i) => <motion.li key={d.to} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .7, delay: .35 + i * .1, ease }}>
        <a href={d.to}><span className="frame" aria-hidden="true">{d.art}</span><span className="label"><b>{d.title}<Arrow /></b><span>{d.text}</span></span></a></motion.li>)}</ul>
      <div className="acts"><button className="on" onClick={() => setAsking(true)}>Send your product</button><a href="/">Meet the models</a></div>
      <p className="soft fine">The clothes and numbers are examples. We can see when this link is opened.</p>
      <Rights name={site.name} />
    </main>
    <Enquiry open={asking} onClose={() => setAsking(false)} cast={data.cast} picks={picks} onPicks={setPicks} contact={site.contact} brand={name} onBrand={setName} />
  </MotionConfig>
}
/** Waits a moment, so the pen circle is seen being drawn. */
function Later({ children }: { children: React.ReactNode }) {
  const [on, setOn] = useState(false)
  useEffect(() => { const t = setTimeout(() => setOn(true), 1300); return () => clearTimeout(t) }, [])
  return <span className="ringed">{on ? children : <span className="num">7</span>}</span>
}
