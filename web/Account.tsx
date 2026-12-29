import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { about, answered, Packs, Pic, Pieces, several, Viewer, type Answer } from './Client'
import { ask, Enquiry, recall, usePicks } from './Enquiry'
import { Arrow, Rights } from './parts'
import type { AccountData, ClientJob, Me } from './types'

/** How many finished orders show before “Show all”. */
const SHOWN = 6
const STEPS = ['Sent', 'In progress', 'To check', 'Ready']
const stepOf = (j: ClientJob) => j.waiting ? 0 : j.stage === 'making' ? 1 : j.stage === 'preview' ? 2 : 3
const day = (at: string) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })
const moment = (at: string) => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

export const Account = ({ data }: { data: AccountData }) => <MotionConfig reducedMotion="user">{data.me ? <Inside data={data} first={data.me} /> : <Door data={data} />}</MotionConfig>

/** Signing in, making an account, or choosing a new password. */
function Door({ data: { site, view } }: { data: AccountData }) {
  const where = new URLSearchParams(location.search), keep = where.get('keep') ?? '', claim = where.get('claim') ?? ''
  const known = (() => { try { return JSON.parse(recall('join') ?? '{}') as { name?: string; contact?: string } } catch { return {} } })()
  const [mode, setMode] = useState<'in' | 'join' | 'forgot'>(keep || claim ? 'join' : 'in')
  const [name, setName] = useState(known.name ?? ''), [contact, setContact] = useState(known.contact ?? ''), [password, setPassword] = useState('')
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [told, setTold] = useState(false)
  const swap = (m: typeof mode) => { setMode(m); setProblem(''); setTold(false) }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const website = new FormData(e.currentTarget).get('website')
    setBusy(true); setProblem('')
    try {
      if (view === 'reset') await ask('/account/reset', { token: location.pathname.split('/').pop(), password })
      else if (mode === 'forgot') { await ask('/account/forgot', { contact }); setTold(true); setBusy(false); return }
      else await ask(mode === 'join' ? '/account/join' : '/account/in', { name, contact, password, website, keep, claim })
      location.replace('/account')
    } catch (err) { setProblem((err as Error).message); setBusy(false) }
  }
  const secret = <label>{view === 'reset' ? 'New password' : 'Password'}<span className="pass"><input type={open ? 'text' : 'password'} name="password" value={password} required minLength={mode === 'in' && view === 'in' ? 1 : 8} maxLength={200}
    autoComplete={mode === 'in' && view === 'in' ? 'current-password' : 'new-password'} onChange={e => setPassword(e.target.value)} /><button type="button" aria-pressed={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button></span></label>
  const title = view === 'expired' ? 'This link is too old' : view === 'reset' ? 'Choose a new password' : mode === 'join' ? 'Create an account' : mode === 'forgot' ? 'Forgot your password?' : 'Sign in'
  return <main className="door">
    <a className="back" href="/"><Arrow back />{site.name}</a>
    <h1>{title}</h1>
    {view === 'expired' ? <><p className="lead">New-password links work once, for one day.</p><a className="add" href="/account">Go to sign in</a></>
      : told ? <><p className="lead">We’ll send a link for a new password to {contact}.</p>{site.contact && <a className="add" href={site.contact}>Message us to speed it up</a>}<button className="plain" onClick={() => swap('in')}>Back to sign in</button></>
      : <>
        <p className="lead">{view === 'reset' ? 'Use at least 8 characters.' : mode === 'join' ? keep ? 'Your pictures will be in your account, with everything you send us next.' : claim ? 'What you just sent will be waiting inside.' : 'Send your products, follow the pictures we make, and download them in one place.' : mode === 'forgot' ? 'Tell us which account is yours, and we’ll send you a link for a new one.' : 'See your pictures, send products and write to us.'}</p>
        <form className="ask-form" onSubmit={submit} key={`${view}${mode}`}>
          {view === 'in' && mode === 'join' && <label>Your name or brand<input name="name" value={name} required maxLength={60} autoComplete="organization" onChange={e => setName(e.target.value)} /></label>}
          {view === 'in' && <label>WhatsApp number or email<input name="username" value={contact} required maxLength={80} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="+233 24 000 0000" onChange={e => setContact(e.target.value)} /></label>}
          {(view === 'reset' || mode !== 'forgot') && secret}
          <label className="trap" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
          <p className="problem" role="alert">{problem}</p>
          <button className="add" disabled={busy}>{busy ? 'One moment' : view === 'reset' ? 'Save and sign in' : mode === 'join' ? 'Create account' : mode === 'forgot' ? 'Ask for a link' : 'Sign in'}</button>
          {mode === 'join' && view === 'in' && <p className="small">By creating an account, you agree to our <a href="/terms" target="_blank">terms</a>, which also say what we keep.</p>}
        </form>
        {view === 'in' && <div className="ways">{mode === 'in' ? <><button onClick={() => swap('join')}>Create an account</button><button onClick={() => swap('forgot')}>Forgot your password?</button></> : <button onClick={() => swap('in')}>I have an account</button>}</div>}
      </>}
  </main>
}

/** Everything a customer has with us: what they sent, how far it is, the pictures, and the messages. */
function Inside({ data, first }: { data: AccountData; first: Me }) {
  const { site } = data
  const [me, setMe] = useState(first)
  const [open, setOpen] = useState<{ job: number; at: number } | null>(null)
  const [sending, setSending] = useState(false), [talking, setTalking] = useState(false), [settings, setSettings] = useState(false)
  const [picks, setPicks] = usePicks(data.cast)
  const { jobs, notes } = me, fresh = notes.filter(n => !n.theirs && !n.seen), check = jobs.filter(j => j.stage === 'preview').flatMap(j => j.results).filter(r => r.status === 'new').length
  // Looks for news now and then, and whenever they come back to the page. Never under an open picture.
  const quiet = useRef(false)
  quiet.current = !!open
  const look = useCallback(async () => {
    if (document.hidden || quiet.current) return
    const res = await fetch('/account/state', { headers: { Accept: 'application/json' } }).catch(() => null)
    if (res?.status === 401) { location.reload(); return }
    const next = res?.ok ? await res.json().catch(() => null) : null
    if (next && !quiet.current) setMe(old => JSON.stringify(old) === JSON.stringify(next.me) ? old : next.me)
  }, [])
  useEffect(() => {
    const t = setInterval(look, 45_000)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [look])
  const answer: Answer = async (id, status, note = '') => {
    await ask(`/account/pictures/${id}`, { status, note })
    setMe(old => ({ ...old, jobs: answered(old.jobs, id, status, note) }))
  }
  const read = () => { setTalking(true); if (fresh.length) void ask('/account/seen', {}).catch(() => {}) }
  const doneTalking = () => { setTalking(false); setMe(old => ({ ...old, notes: old.notes.map(n => n.theirs ? n : { ...n, seen: true }) })) }
  const shown = open && jobs.find(j => j.id === open.job)
  // Finished orders become history. Of the others, the ones to look at are open, and so is an only one.
  const active = jobs.filter(j => j.stage !== 'final').sort((a, b) => +(b.stage === 'preview') - +(a.stage === 'preview')), past = jobs.filter(j => j.stage === 'final')
  const [turned, setTurned] = useState<Record<number, boolean>>({}), [all, setAll] = useState(false)
  const card = (j: ClientJob) => { const on = turned[j.id] ?? (j.stage === 'preview' || (active.length === 1 && j.stage !== 'final'))
    return <Order key={j.id} j={j} on={on} onTurn={() => setTurned({ ...turned, [j.id]: !on })} onOpen={at => setOpen({ job: j.id, at })} /> }
  return <>
    <main className="client account">
      <div className="account-top"><a href="/"><Arrow back />{site.name}</a><div><button onClick={() => setSettings(true)}>Password</button><button onClick={() => void ask('/account/out', {}).then(() => location.replace('/')).catch(() => {})}>Sign out</button></div></div>
      <h1>{me.name}</h1>
      <p className="lead" aria-live="polite">{check ? `${check} picture${check === 1 ? '' : 's'} to check.` : active.length ? `${several(active.length, 'order')} on the way.` : jobs.length ? 'Everything is finished. Send us more whenever you like.' : 'Send plain photos of your products, and choose who wears them. You’ll follow each step here.'}</p>
      <div className="account-acts"><button className="add" onClick={() => setSending(true)}>Send products</button><button className="add plainer" onClick={read}>Messages{fresh.length > 0 && <span className="unread">{fresh.length}<span className="sr"> new</span></span>}</button></div>
      {fresh.length > 0 && <motion.button className="newest" onClick={read} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>{fresh.at(-1)!.body}</motion.button>}
      {active.length > 0 && <section className="orders" aria-label="Orders">{active.map(card)}</section>}
      {past.length > 0 && <section className="orders"><h2>History</h2>{(all ? past : past.slice(0, SHOWN)).map(card)}
        {past.length > SHOWN && !all && <button className="plain" onClick={() => setAll(true)}>Show all {past.length}</button>}</section>}
      <footer className="client-foot"><Rights name={site.name} /></footer>
    </main>
    {shown && <Viewer key={shown.id} j={shown} base="/account" start={open.at} onAnswer={answer} onClose={() => setOpen(null)} />}
    <Enquiry open={sending} onClose={() => setSending(false)} cast={data.cast} picks={picks} onPicks={setPicks} contact={site.contact} onSent={setMe} />
    <Drawer open={talking} title="Messages" onClose={doneTalking}><Talk me={me} onSent={setMe} /></Drawer>
    <Drawer open={settings} title="Change your password" onClose={() => setSettings(false)}><NewPassword /></Drawer>
  </>
}

/** One order as a card. It opens to show every picture. */
function Order({ j, on, onTurn, onOpen }: { j: ClientJob; on: boolean; onTurn: () => void; onOpen: (at: number) => void }) {
  const faces = (j.results.length ? j.results : j.items).slice(0, 3), final = j.stage === 'final'
  return <article className={`order ${on ? 'on' : ''}`} aria-label={j.title}>
    <button className="order-top" aria-expanded={on} onClick={onTurn}>
      <span className="thumbs-3" aria-hidden="true">{faces.map(p => <span key={p.id} style={{ background: p.edge || undefined }}><Pic p={p} alt="" /></span>)}</span>
      <span className="order-name"><b>{j.title}</b><span>{final ? `${several(j.results.length, 'picture')}, sent ${day(j.at)}` : about(j)}</span></span>
      <svg className="fold" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    {!final && <ol className="track" aria-label="Progress">{STEPS.map((s, i) => <li key={s} className={i < stepOf(j) ? 'past' : i === stepOf(j) ? 'now' : ''} aria-current={i === stepOf(j) ? 'step' : undefined}>{s}</li>)}</ol>}
    {final && <Packs j={j} base="/account" />}
    <AnimatePresence initial={false}>{on && <motion.div className="order-in" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: .4, ease: [.2, .75, .2, 1] }}>
      {(!final || j.models.length > 0 || j.message) && <p className="told">{!final && `Sent ${day(j.at)}`}{j.models.length > 0 && `${final ? 'For' : ', for'} ${j.models.join(', ')}`}{j.message && <span>“{j.message}”</span>}</p>}
      <Pieces j={j} base="/account" onOpen={onOpen} />
    </motion.div>}</AnimatePresence>
  </article>
}

function Drawer({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (open) box.current!.showModal(); else box.current!.close() }, [open])
  return <dialog ref={box} className="drawer" aria-label={title} onClose={onClose} onClick={e => { if (e.target === e.currentTarget) box.current!.close() }}>
    <div className="inner"><div className="top"><h2>{title}</h2><button onClick={() => box.current!.close()}>Close</button></div>{open && children}</div></dialog>
}

function Talk({ me, onSent }: { me: Me; onSent: (me: Me) => void }) {
  const [words, setWords] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [me.notes.length])
  return <>
    <div className="talk" role="log" aria-label="Messages">{me.notes.length ? me.notes.map(n => <p key={n.id} className={n.theirs ? 'yours' : ''}><span className="sr">{n.theirs ? 'You: ' : 'Us: '}</span>{n.body}<small>{moment(n.at)}</small></p>) : <p className="none">Ask us anything about your pictures. We’ll answer here.</p>}</div>
    <form className="ask-form say" onSubmit={async e => {
      e.preventDefault()
      if (busy || !words.trim()) return
      setBusy(true); setProblem('')
      try { onSent((await ask('/account/messages', { body: words })).me); setWords('') } catch (err) { setProblem((err as Error).message) }
      setBusy(false)
    }}><label>Your message<textarea rows={3} maxLength={1000} value={words} onChange={e => setWords(e.target.value)} /></label><p className="problem" role="alert">{problem}</p><button className="add" disabled={busy || !words.trim()}>{busy ? 'Sending' : 'Send'}</button></form>
    <div ref={end} />
  </>
}

function NewPassword() {
  const [old, setOld] = useState(''), [next, setNext] = useState(''), [state, setState] = useState<'' | 'busy' | 'done'>(''), [problem, setProblem] = useState('')
  if (state === 'done') return <p className="lead" role="status">Your password is changed. Other devices are signed out.</p>
  return <form className="ask-form" onSubmit={async e => {
    e.preventDefault()
    setState('busy'); setProblem('')
    try { await ask('/account/password', { old, password: next }); setState('done') } catch (err) { setProblem((err as Error).message); setState('') }
  }}>
    <label>Current password<input type="password" autoComplete="current-password" required value={old} onChange={e => setOld(e.target.value)} /></label>
    <label>New password<input type="password" autoComplete="new-password" required minLength={8} maxLength={200} value={next} onChange={e => setNext(e.target.value)} /></label>
    <p className="problem" role="alert">{problem}</p><button className="add" disabled={state === 'busy'}>Change password</button></form>
}
