import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { picture, type Cast, type Me } from './types'

export const remember = (key: string, value: string) => { try { sessionStorage.setItem(key, value) } catch { /* private window */ } }
export const recall = (key: string) => { try { return sessionStorage.getItem(key) } catch { return null } }

/** The models a visitor has chosen. They stay chosen from page to page. */
export function usePicks(cast: Cast[]) {
  const [picks, set] = useState<string[]>(() => {
    try { return (JSON.parse(recall('picks') ?? '[]') as string[]).filter(s => cast.some(c => c.slug === s)) } catch { return [] }
  })
  const change = useCallback((next: string[]) => { set(next); remember('picks', JSON.stringify(next)) }, [])
  return [picks, change] as const
}

/** The contact link with a message of its own. */
function withText(link: string, text: string) {
  const [base, query] = link.split('?'), key = /^mailto:/.test(link) ? 'body' : 'text'
  if (!query) return link
  return `${base}?${query.split('&').filter(q => !q.startsWith(`${key}=`)).concat(`${key}=${encodeURIComponent(text)}`).join('&')}`
}
const names = (list: string[]) => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0] ?? ''

const linkCode = () => { try { return localStorage.getItem('link') ?? '' } catch { return '' } }

type Ticket = { key: string; url: string; fields: Record<string, string> }
/** Sends something to the server. If it fails, the error says why in words a visitor can use. */
export async function ask(path: string, body: object) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('That didn’t send. Check your connection and try again.') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || 'That didn’t send. Try again in a moment.')
  return data
}
export type Signed = { name: string; unread: number }
let asked: Promise<Signed | null> | undefined
/** Who is signed in, if anyone. Every part of the page shares one answer. */
export function useMe(when = true) {
  const [me, set] = useState<Signed | null>(null)
  useEffect(() => {
    if (!when) return
    let live = true
    asked ??= fetch('/account/me').then(r => r.json()).then(d => d.me ?? null).catch(() => null)
    void asked.then(m => { if (live) set(m) })
    return () => { live = false }
  }, [when])
  return me
}
async function sendPicture(file: File, t: Ticket) {
  const form = new FormData()
  for (const [k, v] of Object.entries(t.fields)) form.append(k, v)
  form.append('file', file)
  const res = await fetch(t.url, { method: 'POST', body: form }).catch(() => null)
  const data = await res?.json().catch(() => null)
  if (!res?.ok || !data?.format) throw new Error(`${file.name} didn’t arrive. Try again, or remove it.`)
  return { key: t.key, format: data.format as string }
}

const BIGGEST = 10 * 1024 * 1024
type Item = { file: File; url: string }
type Props = {
  open: boolean; onClose: () => void; cast: Cast[]; picks: string[]; onPicks: (p: string[]) => void
  contact: string; brand?: string; onBrand?: (b: string) => void
  /** Products they put in the bag or liked. */
  liked?: { slug: string; name: string }[]
  /** On the account page, sending adds to what is already there. */
  onSent?: (me: Me) => void
}
/** One short form: who they are, their products, and the models they want. */
export function Enquiry({ open, onClose, cast, picks, onPicks, contact, brand: known, onBrand, liked = [], onSent }: Props) {
  const box = useRef<HTMLDialogElement>(null)
  const [own, setOwn] = useState(() => { try { return localStorage.getItem('brand') ?? '' } catch { return '' } })
  const [items, setItems] = useState<Item[]>([])
  const [reach, setReach] = useState('')
  const [message, setMessage] = useState('')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState('')
  const [sent, setSent] = useState(false)
  const [over, setOver] = useState(false)
  const [title, setTitle] = useState('')
  const [claim, setClaim] = useState('')
  const me = useMe(open), MOST = me ? 12 : 6
  const brand = known ?? own
  const setBrand = (b: string) => { onBrand ? onBrand(b) : setOwn(b); if (!onBrand) try { localStorage.setItem('brand', b) } catch { /* private window */ } }
  useEffect(() => {
    if (open) { if (!box.current!.open) box.current!.showModal() } else box.current!.close()
  }, [open])

  const add = (files: FileList | null) => {
    const list = [...files ?? []], fine = list.filter(f => /^image\/(png|jpeg|webp)$/.test(f.type) && f.size <= BIGGEST), room = MOST - items.length
    setProblem(fine.length < list.length ? 'Pictures need to be PNG, JPG or WebP, up to 10 MB each.' : fine.length > room ? `You can send up to ${MOST} pictures.` : '')
    setItems([...items, ...fine.slice(0, room).map(file => ({ file, url: URL.createObjectURL(file) }))])
  }
  const drop = (i: number) => { URL.revokeObjectURL(items[i]!.url); setItems(items.filter((_, n) => n !== i)) }
  const chosen = cast.filter(c => picks.includes(c.slug)).map(c => c.name)

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (me && !items.length) { setProblem('Add at least one photo of a product.'); return }
    const website = new FormData(e.currentTarget).get('website')
    setProblem('')
    try {
      const files: { key: string; format: string }[] = []
      if (items.length) {
        setBusy('Sending pictures')
        const { tickets } = await ask(me ? '/account/files' : '/enquiries/files', { count: items.length }) as { tickets: Ticket[] }
        files.push(...await Promise.all(items.map((it, i) => sendPicture(it.file, tickets[i]!))))
      }
      setBusy('Sending')
      if (me) {
        setBusy('Getting them ready')
        const words = [message, liked.length ? `Liked: ${liked.map(l => l.name).join(', ')}` : ''].filter(Boolean).join('\n')
        onSent?.((await ask('/account/jobs', { title, message: words, files, models: picks })).me)
      } else {
        const done = await ask('/enquiries', { brand, contact: reach, message, website, link: linkCode(), files, models: picks, liked: liked.map(l => l.slug) })
        setClaim(done.claim ?? '')
        remember('join', JSON.stringify({ name: brand, contact: reach }))
      }
      for (const it of items) URL.revokeObjectURL(it.url)
      setItems([])
      setMessage('')
      setTitle('')
      setSent(true)
      box.current!.scrollTo(0, 0)
    } catch (err) { setProblem((err as Error).message) }
    setBusy('')
  }

  return <dialog ref={box} className="drawer" aria-labelledby="ask-title" onClose={() => { onClose(); setSent(false); setProblem('') }}
    onClick={e => { if (e.target === e.currentTarget) box.current!.close() }}>
    <div className="inner"><div className="top"><h2 id="ask-title">{sent ? 'Got it. Thank you.' : me ? 'Send products' : 'Send your product'}</h2><button type="button" onClick={() => box.current!.close()}>Close</button></div>
      {sent ? <div className="pitch">
        {me ? <p>You can follow {onSent ? 'it here' : 'it in your account'}, from the first picture to the downloads.</p>
          : <p>We’ll reply on {reach}.{chosen.length > 0 && ` You chose ${names(chosen)}.`} Create an account to follow it here, see your pictures and download them.</p>}
        {me ? !onSent && <a className="add" href="/account">Open your account</a> : claim && <a className="add" href={`/account?claim=${claim}`}>Create an account</a>}
        {!me && contact && <a href={withText(contact, `Hi, this is ${brand}. I just sent you my products${chosen.length ? ` for ${names(chosen)}` : ''}.`)}>Message us as well</a>}
        <button type="button" className="plain" onClick={() => box.current!.close()}>{onSent ? 'Close' : 'Keep looking'}</button>
      </div> : <form className="ask-form" onSubmit={submit}>
        <p>Send plain photos of your products. We’ll show them on the models you choose.</p>
        <fieldset><legend>Your products <span>up to {MOST}</span></legend>
          <div className="files">
            <AnimatePresence initial={false}>{items.map((it, i) => <motion.div key={it.url} className="file" initial={{ opacity: 0, scale: .9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: .9 }}>
              <img src={it.url} alt={it.file.name} /><button type="button" aria-label={`Remove ${it.file.name}`} onClick={() => drop(i)}>×</button></motion.div>)}</AnimatePresence>
            {items.length < MOST && <label className={`more-files ${over ? 'over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
              onDrop={e => { e.preventDefault(); setOver(false); add(e.dataTransfer.files) }}>
              <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={e => { add(e.target.files); e.target.value = '' }} /><span>{items.length ? 'Add more' : 'Add photos'}</span></label>}
          </div>
        </fieldset>
        <fieldset><legend>Your models <span>{chosen.length ? names(chosen) : 'choose any, or leave it to us'}</span></legend>
          <div className="cast">{cast.map(c => { const on = picks.includes(c.slug); return <button type="button" key={c.slug} aria-pressed={on} onClick={() => onPicks(on ? picks.filter(p => p !== c.slug) : [...picks, c.slug])}>
            <span className="face"><img src={picture(c.face, 700)} alt="" loading="lazy" style={{ '--cx': `${-c.face.cx * 100}%` } as object} /></span>{c.name}</button> })}</div>
        </fieldset>
        {me ? <label>Name this order <span>optional</span><input value={title} maxLength={60} placeholder="Summer dresses" onChange={e => setTitle(e.target.value)} /></label> : <><label>Your brand<input value={brand} maxLength={24} required autoComplete="organization" onChange={e => setBrand(e.target.value)} /></label>
        <label>WhatsApp number or email<input value={reach} maxLength={80} required placeholder="+233 24 000 0000" onChange={e => setReach(e.target.value)} /></label></>}
        <label>Anything else <span>optional</span><textarea value={message} rows={3} maxLength={1000} onChange={e => setMessage(e.target.value)} /></label>
        <label className="trap" aria-hidden="true">Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
        <p className="problem" role="alert">{problem}</p>
        <button className="add" disabled={!!busy}>{busy || 'Send'}</button>
        <p className="small">{me ? 'Only we see your photos.' : 'Only we see your photos and details, and we use them to reply to you.'} By sending, you confirm that you may use these photos, and you agree to our <a href="/terms" target="_blank">terms</a>.</p>
      </form>}
    </div>
  </dialog>
}
