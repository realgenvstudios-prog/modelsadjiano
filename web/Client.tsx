import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ask, recall, remember } from './Enquiry'
import { load, ready } from './load'
import { Arrow } from './parts'
import { lean, Tell, useTell } from './tell'
import type { ClientData, ClientJob, Made, Piece } from './types'

const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
export const several = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
export type Answer = (id: number, status: Made['status'], note?: string) => Promise<void>

/** The small picture at once, then the sharp one. */
export function Pic({ p, big, alt }: { p: Piece; big?: boolean; alt: string }) {
  const [, again] = useState(0)
  useEffect(() => {
    if (!big || ready(p.big)) return
    let live = true
    void load(p.big, 1).then(ok => { if (live && ok) again(n => n + 1) })
    return () => { live = false }
  }, [p.big, big])
  return <img src={big && ready(p.big) ? p.big : p.small} alt={alt} loading={big ? 'eager' : 'lazy'} draggable={false} className={p.cutout ? 'cut' : ''} />
}

export const answered = (jobs: ClientJob[], id: number, status: Made['status'], note: string) => jobs.map(j => ({ ...j, results: j.results.map(r => r.id === id ? { ...r, status, note } : r) }))

/** Offers to keep this work in an account, so nobody has to look for the link again. */
function KeepIt({ code, state }: { code: string; state: ClientData['account'] }) {
  const [now, setNow] = useState(state), [problem, setProblem] = useState('')
  if (!now) return null
  return <div className="keep">
    {now === 'mine' ? <a href="/account">See it in your account</a>
      : now === 'new' ? <><p>Keep these pictures in an account, and send us more products from there.</p><a className="add" href={`/account?keep=${encodeURIComponent(code)}`}>Create an account</a></>
      : <><p>You’re signed in.</p><button className="add" onClick={() => ask('/account/keep', { keep: code }).then(() => setNow('mine')).catch((e: Error) => setProblem(e.message))}>Add to your account</button></>}
    <p className="problem" role="alert">{problem}</p>
  </div>
}

/** A client's own page: each flat lay beside what was made from it, to check and then to download. */
export function Client({ data }: { data: ClientData }) {
  const { site, code, name } = data, base = `/client/${code}`
  const [jobs, setJobs] = useState(data.jobs)
  const [open, setOpen] = useState<{ job: number; at: number } | null>(null)
  useEffect(() => {
    if (recall(`client-${code}`)) return
    remember(`client-${code}`, '1')
    void fetch(`/client/${code}/seen`, { method: 'POST', keepalive: true }).catch(() => {})
  }, [code])
  const answer: Answer = async (id, status, note = '') => {
    await ask(`/client/${code}/pictures/${id}`, { status, note })
    setJobs(old => answered(old, id, status, note))
  }
  const shown = open && jobs.find(j => j.id === open.job)
  return <MotionConfig reducedMotion="user">
    <main className="client">
      <p className="from">Made for you by {site.name}</p>
      <h1>{name}</h1>
      <KeepIt code={code} state={data.account} />
      {jobs.some(j => j.items.length || j.results.length) ? jobs.map(j => <Work key={j.id} j={j} base={base} alone={jobs.length === 1} onOpen={at => setOpen({ job: j.id, at })} />)
        : <p className="lead">Your pictures will appear here. Keep this link.</p>}
      <footer className="client-foot">
        {site.contact && <a href={site.contact}>Message us</a>}
        <p>Anyone with this link can open this page, so share it only with people you trust. <a href="/terms">Terms</a></p>
      </footer>
    </main>
    {shown && <Viewer key={shown.id} j={shown} base={base} start={open.at} onAnswer={answer} onClose={() => setOpen(null)} />}
  </MotionConfig>
}

export const about = (j: ClientJob) => {
  const n = j.results.length, ok = j.results.filter(r => r.status === 'approved').length, change = j.results.filter(r => r.status === 'change').length
  if (j.waiting) return 'We have these. We’ll start on them soon.'
  if (j.stage === 'making') return 'We’re working on these. Your pictures will appear here.'
  if (j.stage === 'final') return `${several(n, 'picture')}, ready to download in full quality.`
  if (ok === n) return `You approved ${n === 1 ? 'it' : `all ${n}`}. Thank you. We’ll open the downloads next.`
  if (ok + change === n) return `You’ve checked ${n === 1 ? 'it' : `all ${n}`}. We’re making ${several(change, 'change')}.`
  return ok + change ? `${ok + change} of ${n} checked. Open a picture to approve it or ask for a change.` : `${several(n, 'picture')} to check. Open one to approve it or ask for a change.`
}

/** The downloads of a finished job, in as many parts as it needs. */
export const Packs = ({ j, base }: { j: ClientJob; base: string }) => j.packs.length > 0 && <div className="packs">{j.packs.map((n, i) => <a key={i} className="add" href={`${base}/jobs/${j.id}/${i + 1}`} download>{j.packs.length > 1 ? `Download part ${i + 1} (${several(n, 'picture')})` : n > 1 ? `Download all ${n}` : 'Download'}</a>)}</div>

/** Each flat lay with the pictures made from it. */
export function Pieces({ j, base, onOpen }: { j: ClientJob; base: string; onOpen: (at: number) => void }) {
  const loose = j.results.filter(r => r.item === null)
  const shot = (r: Made) => <li key={r.id}><button className="shot" onClick={() => onOpen(j.results.indexOf(r))} aria-label={`Open ${r.name}`}>
    <span className="frame" style={{ background: r.edge || undefined }}><Pic p={r} alt="" /></span></button>
    {j.stage === 'preview' && <span className={`mark ${r.status}`}>{r.status === 'approved' ? 'Approved' : r.status === 'change' ? 'Change asked' : 'To check'}</span>}
    {j.stage === 'final' && <a href={`${base}/pictures/${r.id}`} download>Download</a>}</li>
  return <>
    {j.items.map(i => { const made = j.results.filter(r => r.item === i.id); return <article key={i.id} className="piece"><h3>{i.name}</h3><ul className="made">
      <li className="was"><span className="frame flat-one" style={{ background: i.cutout ? undefined : i.edge }}><Pic p={i} alt={`${i.name}, your photo`} /></span><span className="mark">Your photo</span></li>
      {made.map(shot)}</ul></article> })}
    {loose.length > 0 && <article className="piece">{j.items.length > 0 && <h3>More pictures</h3>}<ul className="made">{loose.map(shot)}</ul></article>}
  </>
}

function Work({ j, base, alone, onOpen }: { j: ClientJob; base: string; alone: boolean; onOpen: (at: number) => void }) {
  return <section className="work" aria-label={j.title}>
    <div className="work-top"><div>{!alone && <h2>{j.title}</h2>}<p className="lead" aria-live="polite">{about(j)}</p></div><Packs j={j} base={base} /></div>
    <Pieces j={j} base={base} onOpen={onOpen} />
  </section>
}

/** One picture at a time, large, with the flat lay it came from. Swipe or press the arrows for the next. */
export function Viewer({ j, base, start, onAnswer, onClose }: { j: ClientJob; base: string; start: number; onAnswer: Answer; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null), row = useRef<HTMLUListElement>(null)
  const [at, setAt] = useState(start), [flat, setFlat] = useState(false), [asking, setAsking] = useState(false), [note, setNote] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('')
  const r = j.results[at]!, item = j.items.find(i => i.id === r.item)
  useLayoutEffect(() => { box.current!.showModal(); box.current!.focus(); const l = row.current!; l.scrollTo({ left: start * l.clientWidth, behavior: 'instant' }) }, [start])
  const go = useCallback((by: number) => { const l = row.current!; l.scrollTo({ left: (Math.round(l.scrollLeft / l.clientWidth) + by) * l.clientWidth, behavior: calm ? 'instant' : 'smooth' }) }, [])
  const tell = useTell('client', j.results.length > 1 && !asking && !flat, () => lean(row.current?.children, 'X', 44)), learned = tell.done
  useEffect(() => { if (at !== start) learned() }, [at, start, learned])
  // Turning the phone keeps the same picture in view.
  const now = useRef(at)
  now.current = at
  useEffect(() => {
    const l = row.current!, watch = new ResizeObserver(() => l.scrollTo({ left: now.current * l.clientWidth, behavior: 'instant' }))
    watch.observe(l)
    return () => watch.disconnect()
  }, [])
  const move = (to: number) => { if (to === at) return; setAt(to); setFlat(false); setAsking(false); setProblem('') }
  const tellUs = async (status: Made['status'], words = '') => {
    setBusy(true); setProblem('')
    try { await onAnswer(r.id, status, words); setAsking(false) } catch (e) { setProblem((e as Error).message) }
    setBusy(false)
  }
  return <dialog ref={box} className="viewer" tabIndex={-1} aria-label={r.name} onClose={onClose} onKeyDown={e => {
    if ((e.target as HTMLElement).closest('textarea')) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(e.key === 'ArrowRight' ? 1 : -1) }
  }}>
    <div className="viewer-top"><p><b>{item?.name ?? r.name}</b>{j.results.length > 1 && <span>{at + 1} of {j.results.length}</span>}</p><div>{item && <button className="peek" onClick={() => setFlat(!flat)}>{flat ? 'New picture' : 'Your photo'}</button>}<button onClick={() => box.current!.close()}>Close</button></div></div>
    <div className={`compare ${item ? '' : 'solo'}`}>
      {item && <div className="side-flat" style={{ background: item.cutout ? undefined : item.edge }}><Pic p={item} big alt={`${item.name}, your photo`} /><span className="mark">Your photo</span></div>}
      <div className="stage-one">
        <ul className="row-of" ref={row} onScroll={e => { const l = e.currentTarget; move(Math.min(j.results.length - 1, Math.max(0, Math.round(l.scrollLeft / l.clientWidth)))) }}>
          {j.results.map((x, i) => <li key={x.id} style={{ background: x.edge || undefined }}>{Math.abs(i - at) < 2 && <Pic p={x} big={i === at} alt={x.name} />}</li>)}</ul>
        <AnimatePresence>{flat && item && <motion.div className="over-flat" style={{ background: item.cutout ? undefined : item.edge }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: .25 }}><Pic p={item} big alt={`${item.name}, your photo`} /></motion.div>}</AnimatePresence>
        {j.results.length > 1 && !flat && <><button className="side-go prev" aria-label="Previous picture" disabled={!at} onClick={() => go(-1)}><Arrow back /></button>
          <button className="side-go" aria-label="Next picture" disabled={at === j.results.length - 1} onClick={() => go(1)}><Arrow /></button></>}
        <Tell shown={tell.shown}>Swipe</Tell>
      </div>
    </div>
    <div className="verdict">
      {j.stage === 'final' ? <a className="add" href={`${base}/pictures/${r.id}`} download>Download this picture</a>
        : asking ? <form onSubmit={e => { e.preventDefault(); void tellUs('change', note.trim()) }}>
          <label>What should change?<textarea autoFocus rows={3} maxLength={600} required value={note} onChange={e => setNote(e.target.value)} placeholder="The collar should be white." /></label>
          <div className="two"><button className="add" disabled={busy || !note.trim()}>{busy ? 'Sending' : 'Send'}</button><button type="button" className="add plainer" onClick={() => setAsking(false)}>Cancel</button></div></form>
        : <>{r.status === 'change' && <p className="asked">You asked: {r.note}</p>}
          <div className="two">
            {r.status === 'approved' ? <button className="add yes" disabled={busy} onClick={() => tellUs('new')}>Approved. Undo</button> : <button className="add" disabled={busy} onClick={() => tellUs('approved')}>Approve</button>}
            <button className="add plainer" disabled={busy} onClick={() => { setNote(r.note); setAsking(true) }}>{r.status === 'change' ? 'Edit your note' : 'Ask for a change'}</button></div></>}
      <p className="problem" role="alert">{problem}</p>
    </div>
  </dialog>
}
