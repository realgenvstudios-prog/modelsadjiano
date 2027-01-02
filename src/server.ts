import compression from 'compression'
import express, { type NextFunction, type Request, type Response } from 'express'
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import * as store from './store.ts'
import * as clients from './clients.ts'
import * as accounts from './accounts.ts'
import { BadImage, mark, prepare, preview } from './images.ts'
import { account as accountPage, accountOf, client as clientPage, closed, detail, feed, home, lookbook, missing, shop, terms, welcome } from './pages.ts'
import * as cloud from './cloud.ts'

const PASSWORD = process.env.ADMIN_PASSWORD || ''
const PORT = Number(process.env.PORT || 3114)
const WEEK = 7 * 24 * 3600_000
const root = path.resolve(import.meta.dirname, '..')
const secret = await store.secret()

const manifest = path.join(root, 'dist/.vite/manifest.json')
if (!existsSync(manifest)) { console.error('The site is not built yet. Run: npm run build'); process.exit(1) }
const entry = JSON.parse(readFileSync(manifest, 'utf8'))['web/main.tsx']
const assets = { js: entry.file as string, css: (entry.css ?? []) as string[] }

const app = express()
app.disable('x-powered-by')
app.set('trust proxy', process.env.NODE_ENV === 'production' ? 1 : false)
app.use((_req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: ${cloud.HOST}; connect-src 'self' ${cloud.API}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
  })
  next()
})
// Vercel compresses everything itself.
if (!process.env.VERCEL) app.use(compression())
app.use(express.static(path.join(root, 'public'), { index: false, extensions: ['html'] }))
// Every build gives these files new names, so they can be kept for good. On Vercel too they come from here:
// it only serves public/ files that are in the repository, not ones made by the build.
app.use('/app', express.static(path.join(root, 'dist'), { index: false, fallthrough: false, setHeaders: res => { res.set('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable') } }))

// Public pages
const base = (req: Request) => (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '')
const shown = async () => {
  const [models, products, posts, settings, own] = await Promise.all([store.liveModels(), store.allProducts(), store.allPosts(), store.getSettings(), store.getPages()])
  const on = store.pagesOf(products, posts, models, own)
  return { models, products: on.store, feed: on.feed, book: on.book, posts: on.posts, settings, words: own.words, order: own.order.feed }
}
app.get('/', async (req, res) => { res.send(home(await shown(), base(req), assets)) })
app.get('/m/:slug', async (req, res) => {
  const site = await shown(), m = site.models.find(x => x.slug === req.params.slug)
  if (!m) { res.status(404).send(missing(site.settings)); return }
  res.send(detail(m, site, base(req), assets))
})
app.get(['/store', '/store/:slug'], async (req, res) => {
  const site = await shown(), p = site.products.find(x => x.slug === req.params.slug)
  if (!site.products.length || (req.params.slug && !p)) { res.status(404).send(missing(site.settings)); return }
  res.send(shop(p ?? null, site, base(req), assets))
})
app.get(['/feed', '/feed/:post'], async (req, res) => {
  const site = await shown(), page = feed(req.params.post ? String(req.params.post) : null, site, base(req), assets)
  if (!page) { res.status(404).send(missing(site.settings)); return }
  res.send(page)
})
app.get(['/lookbook', '/lookbook/:slug'], async (req, res) => {
  const site = await shown(), p = site.book.find(x => x.slug === req.params.slug)
  if (!site.book.length || (req.params.slug && !p)) { res.status(404).send(missing(site.settings)); return }
  res.send(lookbook(p ?? null, site, base(req), assets))
})
app.get('/terms', async (req, res) => { res.send(terms(await store.getSettings(), base(req))) })
app.get('/for/:code', async (req, res) => {
  const [site, link] = await Promise.all([shown(), store.getLink(req.params.code)])
  if (!link) { res.status(404).send(missing(site.settings)); return }
  res.set('Cache-Control', 'no-store').send(welcome(link, site, base(req), assets))
})
const previews = new Map<string, Buffer>()
app.get('/og/:slug.jpg', async (req, res) => {
  const live = await store.liveModels(), m = live.find(x => x.slug === req.params.slug)
  if (!live.length || (!m && req.params.slug !== 'home')) { res.sendStatus(404); return }
  const images = m ? [m.images[0]!] : live.slice(0, 5).map(x => x.images[0]!)
  const id = images.map(i => i.key).join()
  if (!previews.has(id)) {
    if (previews.size > 100) previews.clear()
    previews.set(id, await preview(images, key => cloud.fetchImage(key, 1800)))
  }
  res.type('jpg').set('Cache-Control', 'public, max-age=3600, s-maxage=86400').send(previews.get(id))
})

const whole = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0 }
const text = (v: unknown, max: number) => String(v ?? '').replace(/\0/g, '').trim().slice(0, max)
/** Tells visitors apart without keeping their address. */
const visitor = (req: Request, what: string) => createHash('sha256').update(secret + what + (req.ip ?? '')).digest('hex')

// What visitors send: a few details, and pictures of their products that go straight to Cloudinary.
const MAX_FILES = 6, MAX_SENT = 12, MAX_PICS = 10
const claimMac = (id: number) => createHmac('sha256', secret).update(`claim ${id}`).digest('hex').slice(0, 32)
/** Lets a visitor's browser put this many pictures on Cloudinary. */
async function tickets(v: unknown, most: number) {
  const count = Number(v)
  if (!Number.isInteger(count) || count < 1 || count > most) throw new BadImage(`You can send up to ${most} pictures.`)
  await cloud.sweep()
  const keys = Array.from({ length: count }, () => randomBytes(9).toString('hex'))
  await store.expect(keys)
  return keys.map(cloud.ticket)
}
const list = (v: unknown, max: number): any[] => Array.isArray(v) ? v.slice(0, max) : []
/** The pictures a visitor says they have sent. */
function sentFiles(v: unknown, most: number) {
  const files = list(v, most).map(f => ({ key: text(f?.key, 40), format: text(f?.format, 5) }))
  if (files.some(f => !/^[0-9a-f]{18}$/.test(f.key) || !/^(png|jpg|webp)$/.test(f.format)) || new Set(files.map(f => f.key)).size < files.length) throw new BadImage('A picture could not be read. Use PNG, JPG or WebP.')
  return files
}
const enquiries = express.Router()
app.use('/enquiries', enquiries)
enquiries.use(express.json({ limit: '20kb' }), async (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (req.method !== 'POST') { res.sendStatus(405); return }
  if (await store.countTry(visitor(req, 'enquiry')) > 20) { res.status(429).json({ error: 'That is a lot of messages. Try again in 15 minutes.' }); return }
  next()
})
enquiries.post('/files', async (req, res) => {
  res.json({ tickets: await tickets(req.body?.count, MAX_FILES) })
})
enquiries.post('/', async (req, res) => {
  const b = req.body ?? {}, brand = text(b.brand, 60), contact = text(b.contact, 80)
  // People never see this field, so only a bot fills it in.
  if (b.website) { res.json({ ok: true }); return }
  if (!brand) throw new BadImage('Add your brand name.')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) && !(/^[\d\s()+.-]+$/.test(contact) && contact.replace(/\D/g, '').length >= 7)) throw new BadImage('Add a WhatsApp number or an email, so we can reply.')
  const files = sentFiles(b.files, MAX_FILES)
  // Only names that are really on the site are kept.
  const { models, products: sold, feed: posted, book } = await shown(), products = [...new Map([...sold, ...posted, ...book].map(p => [p.slug, p])).values()], chosen = list(b.models, 50), liked = list(b.liked, 50)
  const link = typeof b.link === 'string' ? await store.getLink(b.link) : null
  const sent = await store.addEnquiry({ brand, contact, via: link?.code ?? '', message: text(b.message, 1000), files,
    models: models.filter(m => chosen.includes(m.slug)).map(m => m.name), liked: products.filter(p => liked.includes(p.slug)).map(p => p.name),
  })
  if (!sent) throw new BadImage('The pictures took too long to arrive. Send it again.')
  // Lets whoever sent it, and nobody else, take it into an account afterwards.
  res.json({ ok: true, claim: `${sent}.${claimMac(sent)}` })
})

// Pages tell the server when they are seen through a private link. Chat apps that only fetch a preview don't run this.
app.post('/seen', express.json({ limit: '1kb' }), async (req, res) => {
  const { code, page, first } = req.body ?? {}
  // Looking at your own links while signed in doesn't count.
  if (typeof code === 'string' && store.PAGES.includes(page) && !signedIn(req) && await store.countTry(visitor(req, 'seen')) <= 60) await store.seeLink(code, page, first === true)
  res.sendStatus(204)
})

// A client's own page: their work, what they think of it, and the finished files.
const theirs = async (req: Request, res: Response) => {
  const c = await clients.byCode(String(req.params.code))
  res.set('Cache-Control', 'no-store')
  if (c && !c.closed) return c
  const settings = await store.getSettings()
  if (req.method === 'GET') res.status(c ? 410 : 404).send(c ? closed(settings) : missing(settings))
  else res.status(410).json({ error: 'This page has closed.' })
  return null
}
app.get('/client/:code', async (req, res) => {
  const c = await theirs(req, res)
  if (!c) return
  const me = await customer(req), keep = c.account ? c.account.id === me?.id ? 'mine' : '' : me ? 'add' : 'new'
  res.send(clientPage(c, await store.getSettings(), base(req), assets, keep))
})
app.post('/client/:code/seen', async (req, res) => {
  if (!signedIn(req) && await store.countTry(visitor(req, 'seen')) <= 60) await clients.seen(String(req.params.code))
  res.sendStatus(204)
})
// The same three things work from a private link and from an account: `of` finds whose work it is.
type Whose = (req: Request, res: Response) => Promise<clients.Client[] | null>
const judge = (of: Whose) => async (req: Request, res: Response) => {
  const all = await of(req, res), id = whole(req.params.id)
  if (!all) return
  if (await store.countTry(visitor(req, 'answer')) > 400) { res.status(429).json({ error: 'That is a lot at once. Try again in 15 minutes.' }); return }
  const status = req.body?.status, note = status === 'change' ? text(req.body?.note, 600) : ''
  if (!['new', 'approved', 'change'].includes(status)) throw new BadImage('That answer could not be read.')
  if (status === 'change' && !note) throw new BadImage('Write what should change.')
  const c = all.find(c => c.jobs.some(j => j.results.some(r => r.id === id)))
  if (!c || !await clients.answer(c.id, id, status, note)) throw new BadImage('This picture has moved on. Load the page again.')
  res.json({ ok: true })
}
const onePicture = (of: Whose) => async (req: Request, res: Response) => {
  const all = await of(req, res)
  if (!all) return
  const r = all.flatMap(c => c.jobs).filter(j => j.stage === 'final').flatMap(j => j.results).find(r => r.id === whole(req.params.id))
  if (!r) { res.status(404).send(missing(await store.getSettings())); return }
  res.redirect(cloud.downloadUrl(r.key, r.format))
}
const onePack = (of: Whose) => async (req: Request, res: Response) => {
  const all = await of(req, res)
  if (!all) return
  const c = all.find(c => c.jobs.some(j => j.id === whole(req.params.id))), j = c?.jobs.find(j => j.id === whole(req.params.id) && j.stage === 'final')
  const packs = clients.parts(j?.results ?? []), part = packs[whole(req.params.part) - 1]
  if (!part) { res.status(404).send(missing(await store.getSettings())); return }
  res.redirect(cloud.zipUrl(`${c!.name} ${j!.title}${packs.length > 1 ? ` ${req.params.part} of ${packs.length}` : ''}`, part.map(r => r.key)))
}
const byLink: Whose = async (req, res) => { const c = await theirs(req, res); return c && [c] }
app.post('/client/:code/pictures/:id', express.json({ limit: '10kb' }), judge(byLink))
app.get('/client/:code/pictures/:id', onePicture(byLink))
app.get('/client/:code/jobs/:id/:part', onePack(byLink))

// Customers with an account: they sign in, send products, follow them, write to us and download.
const SEASON = 90 * 24 * 3600_000
// The password is part of the signature, so a new one signs every other device out.
const stamp = (a: accounts.Account, expires: string) => createHmac('sha256', secret).update(`account ${a.id} ${expires} ${a.pass}`).digest('hex')
async function customer(req: Request) {
  const [id = '', expires = '', mac = ''] = (/(?:^|;\s*)account=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '').split('.')
  if (!whole(id) || !(Number(expires) > Date.now())) return null
  const a = await accounts.byId(whole(id))
  return a && same(mac, stamp(a, expires)) ? a : null
}
// Lax, not strict: they often arrive from a chat, and would look signed out.
const pass = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' } as const
function welcomeIn(res: Response, a: accounts.Account) {
  const expires = String(Date.now() + SEASON)
  res.cookie('account', `${a.id}.${expires}.${stamp(a, expires)}`, { ...pass, maxAge: SEASON })
}
const goodPassword = (v: unknown) => {
  const p = String(v ?? '')
  if (p.length < 8) throw new BadImage('Use at least 8 characters for the password.')
  if (p.length > 200) throw new BadImage('That password is too long.')
  return p
}
/** Copies what someone sent with an enquiry into a job, so either can be deleted without touching the other. */
async function copyIn(job: number, files: store.Enquiry['files']) {
  const problems: string[] = [], keys = files.map(() => randomBytes(9).toString('hex'))
  // Asked for together, so they keep their order however long each one takes.
  if (keys.length) await store.expect(keys)
  await inTurns(files.map((f, n) => [f, n] as const), async ([f, n]) => {
    const key = keys[n]!
    try {
      const file = await cloud.fetchOriginal(f.key, f.format), [ready] = await Promise.all([dress(key, file), cloud.putOriginal(key, file)])
      await clients.addItem(job, `Product ${n + 1}`, ready, f.format)
    } catch (err) { console.error(err); await store.discard(key); problems.push(`Picture ${n + 1} could not be copied.`) }
  })
  return problems
}
/** Three at a time, because pictures take a lot of memory to prepare. */
async function inTurns<T>(all: T[], use: (x: T) => Promise<unknown>) {
  const left = [...all]
  await Promise.all(Array.from({ length: 3 }, async () => { for (let x; (x = left.shift()) !== undefined;) await use(x) }))
}
const dated = () => `Products, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`
/** Work they already have with us joins the account: from their private link, or from an enquiry they just sent. */
async function bring(a: accounts.Account, body: any) {
  let problem = ''
  if (typeof body?.keep === 'string' && body.keep) {
    const c = await clients.byCode(body.keep)
    if (!c || c.closed) problem = 'That private page has closed, so it could not be added.'
    else if (!await accounts.give(c.id, a.id)) problem = 'Those pictures are already in another account.'
  }
  const [id, mac = ''] = typeof body?.claim === 'string' ? body.claim.split('.') : []
  if (whole(id) && same(mac, claimMac(whole(id)))) {
    const e = await store.getEnquiry(whole(id)), made = await clients.byEnquiry(whole(id))
    if (made) await accounts.give(made.id, a.id)
    else if (e) {
      const c = await clients.add(e.brand, e.contact, e.id)
      await accounts.give(c, a.id)
      const job = await clients.addJob(c, dated(), { message: [e.message, e.liked.length ? `Liked: ${e.liked.join(', ')}` : ''].filter(Boolean).join('\n'), models: e.models })
      if ((await copyIn(job, e.files)).length) problem = 'Some of your pictures could not be copied. We still have them.'
      else await store.markEnquiry(e.id, true)
    }
  }
  if (!(await clients.byAccount(a.id)).length) await accounts.give(await clients.add(a.name, a.contact), a.id)
  return problem
}

const mine = express.Router()
app.use('/account', mine)
mine.use(express.json({ limit: '20kb' }), async (_req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
const often = async (req: Request, res: Response, what: string, most: number) => {
  if (await store.countTry(visitor(req, what)) <= most) return false
  res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' })
  return true
}
mine.get('/', async (req, res) => {
  const [a, models, settings] = await Promise.all([customer(req), store.liveModels(), store.getSettings()])
  if (a) await accounts.seen(a.id)
  res.send(accountPage(a && accountOf(a, await clients.byAccount(a.id)), 'in', { models, settings }, base(req), assets))
})
mine.get('/reset/:token', async (req, res) => {
  const [a, models, settings] = await Promise.all([accounts.byReset(String(req.params.token)), store.liveModels(), store.getSettings()])
  res.status(a ? 200 : 410).send(accountPage(null, a ? 'reset' : 'expired', { models, settings }, base(req), assets))
})
// Any page may ask who is signed in, so this always answers.
mine.get('/me', async (req, res) => {
  const a = await customer(req)
  res.json({ me: a && { name: a.name, unread: await clients.unread(a.id) } })
})
mine.post('/join', async (req, res) => {
  const b = req.body ?? {}, name = text(b.name, 60), contact = accounts.reach(text(b.contact, 80))
  if (b.website) { res.json({ ok: true }); return }
  if (!name) throw new BadImage('Add your name or brand.')
  if (!contact) throw new BadImage('Add an email, or a WhatsApp number with its country code.')
  const password = goodPassword(b.password)
  if (await often(req, res, 'join', 10)) return
  const a = await accounts.add(name, contact, password)
  if (!a) throw new BadImage('There is already an account with this. Sign in instead.')
  welcomeIn(res, a)
  res.json({ ok: true, problem: await bring(a, b) })
})
mine.post('/in', async (req, res) => {
  const b = req.body ?? {}, contact = accounts.reach(text(b.contact, 80)), who = visitor(req, 'sign-in')
  if (await store.countTry(who) > 10 || await store.countTry(createHash('sha256').update(`${secret}for ${contact}`).digest('hex')) > 30) { res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' }); return }
  const a = contact ? await accounts.byContact(contact) : null
  if (!await accounts.right(String(b.password ?? '').slice(0, 200), a?.pass) || !a) { res.status(401).json({ error: 'That doesn’t match an account. Check both and try again.' }); return }
  await store.forgetTries(who)
  welcomeIn(res, a)
  res.json({ ok: true, problem: await bring(a, b) })
})
mine.post('/out', (_req, res) => { res.clearCookie('account', pass).json({ ok: true }) })
mine.post('/forgot', async (req, res) => {
  if (await often(req, res, 'forgot', 5)) return
  const contact = accounts.reach(text(req.body?.contact, 80))
  if (!contact) throw new BadImage('Type the email or WhatsApp number of your account first.')
  // The answer is the same either way, so nobody learns who has an account.
  await accounts.askReset(contact)
  res.json({ ok: true })
})
mine.post('/reset', async (req, res) => {
  const password = goodPassword(req.body?.password)
  if (await often(req, res, 'reset', 20)) return
  const a = await accounts.finishReset(String(req.body?.token ?? ''), password)
  if (!a) throw new BadImage('This link has been used or is too old. Ask us for a new one.')
  welcomeIn(res, a)
  res.json({ ok: true })
})
// Everything after this needs an account.
const whose = new WeakMap<Request, accounts.Account>()
mine.use(async (req, res, next) => {
  const a = await customer(req)
  if (a) { whose.set(req, a); next() } else if (req.method === 'GET' && req.accepts(['html', 'json']) === 'html') res.redirect('/account')
  else res.status(401).json({ error: 'You have been signed out. Load the page and sign in again.' })
})
const me = (req: Request) => whose.get(req)!
const own: Whose = req => clients.byAccount(me(req).id)
const now = async (req: Request) => ({ me: accountOf(me(req), await clients.byAccount(me(req).id)) })
/** Where new work goes: the newest client, or a new one if the admin deleted them all. */
const homeOf = async (a: accounts.Account) => {
  const c = (await clients.byAccount(a.id))[0]?.id
  if (c) return c
  const made = await clients.add(a.name, a.contact)
  await accounts.give(made, a.id)
  return made
}
mine.get('/state', async (req, res) => { res.json(await now(req)) })
mine.post('/password', async (req, res) => {
  if (await often(req, res, 'password', 10)) return
  if (!await accounts.right(String(req.body?.old ?? '').slice(0, 200), me(req).pass)) throw new BadImage('Your current password is not right.')
  welcomeIn(res, await accounts.setPassword(me(req).id, goodPassword(req.body?.password)))
  res.json({ ok: true })
})
mine.post('/keep', async (req, res) => {
  const problem = await bring(me(req), { keep: req.body?.keep })
  if (problem) throw new BadImage(problem)
  res.json({ ok: true })
})
mine.post('/files', async (req, res) => {
  if (await often(req, res, 'files', 30)) return
  res.json({ tickets: await tickets(req.body?.count, MAX_SENT) })
})
mine.post('/jobs', async (req, res) => {
  const b = req.body ?? {}, files = sentFiles(b.files, MAX_SENT), chosen = list(b.models, 50)
  if (!files.length) throw new BadImage('Add at least one photo of a product.')
  if (await often(req, res, 'jobs', 20)) return
  const ready: { n: number; format: string; i: Arrived }[] = []
  try {
    if (!(await Promise.all(files.map(f => store.expected(f.key)))).every(Boolean)) throw new BadImage('The pictures took too long to arrive. Send it again.')
    await inTurns(files.map((f, n) => [f, n] as const), async ([f, n]) => { ready.push({ n, format: f.format, i: await dress(f.key, await cloud.fetchOriginal(f.key, f.format)) }) })
  } catch (e) {
    // All of it arrives or none of it does, so sending again never doubles anything.
    await Promise.all(files.map(f => store.discard(f.key)))
    await cloud.sweep()
    throw e
  }
  const names = (await store.liveModels()).filter(m => chosen.includes(m.slug)).map(m => m.name)
  const job = await clients.addJob(await homeOf(me(req)), text(b.title, 60) || dated(), { message: text(b.message, 1000), models: names })
  for (const { n, format, i } of ready.sort((x, y) => x.n - y.n)) await clients.addItem(job, `Product ${n + 1}`, i, format)
  res.json({ ...await now(req), added: job })
})
mine.post('/messages', async (req, res) => {
  const body = text(req.body?.body, 1000)
  if (!body) throw new BadImage('Write a message first.')
  if (await often(req, res, 'message', 60)) return
  await clients.write(await homeOf(me(req)), true, body)
  res.json(await now(req))
})
mine.post('/seen', async (req, res) => {
  await clients.readNotes((await clients.byAccount(me(req).id)).map(c => c.id), false)
  res.json({ ok: true })
})
mine.post('/pictures/:id', judge(own))
mine.get('/pictures/:id', onePicture(own))
mine.get('/jobs/:id/:part', onePack(own))

// Signing in
const digest = (s: string) => createHash('sha256').update(s).digest()
const same = (a: string, b: string) => timingSafeEqual(digest(a), digest(b))
// The password is part of the signature, so changing it signs everyone out.
const sign = (expires: string) => createHmac('sha256', secret + PASSWORD).update(expires).digest('hex')
function signedIn(req: Request) {
  const [expires = '', mac = ''] = (/(?:^|;\s*)admin=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '').split('.')
  return !!PASSWORD && Number(expires) > Date.now() && same(mac, sign(expires))
}
const cookie = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' } as const

const api = express.Router()
app.use('/api', api)
api.use((req, res, next) => {
  res.set('Cache-Control', 'no-store')
  // Other sites can't set this header, so they can't act for a signed-in admin.
  if (req.method !== 'GET' && !req.get('x-admin')) { res.sendStatus(403); return }
  next()
})
api.use(express.json({ limit: '100kb' }))
api.post('/login', async (req, res) => {
  if (!PASSWORD) { res.status(503).json({ error: 'Set ADMIN_PASSWORD on the server, then restart it.' }); return }
  const who = visitor(req, 'login')
  if (await store.countTry(who) > 10) { res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' }); return }
  if (!same(String(req.body?.password ?? ''), PASSWORD)) { res.status(401).json({ error: 'That password is not right.' }); return }
  await store.forgetTries(who)
  const expires = String(Date.now() + WEEK)
  res.cookie('admin', `${expires}.${sign(expires)}`, { ...cookie, maxAge: WEEK }).json({ ok: true })
})
api.post('/logout', (_req, res) => { res.clearCookie('admin', cookie).json({ ok: true }) })
api.use((req, res, next) => { if (signedIn(req)) next(); else res.status(401).json({ error: 'Sign in first.' }) })

// Admin
async function state() {
  const [models, products, posts, settings, sent, links, work, own] = await Promise.all([store.allModels(), store.allProducts(), store.allPosts(), store.getSettings(), store.allEnquiries(), store.allLinks(), clients.all(), store.getPages()])
  const enquiries = sent.map(e => ({ ...e, files: e.files.map(f => cloud.originalUrl(f.key, f.format)) }))
  const customers = work.map(c => ({ ...c, jobs: c.jobs.map(j => ({ ...j, items: j.items.map(i => ({ ...i, full: i.format && cloud.originalUrl(i.key, i.format) })), results: j.results.map(r => ({ ...r, small: cloud.cleanUrl(r.key, 700), full: cloud.originalUrl(r.key, r.format) })) })) }))
  const on = store.pagesOf(products, posts, models.filter(m => m.published && m.images.length), { ...own, words: { ...own.words, feedOn: 'on', bookOn: 'on' } })
  // What each page shows, in order, whether or not the page itself is on.
  const lists = { feed: store.arranged([...on.posts.map(p => `photo-${p.id}`), ...on.feed.map(p => `product-${p.id}`)], own.order.feed, x => x), book: on.book.map(p => p.id) }
  return { models, products, posts, settings, words: own.words, usual: store.WORDS, lists, enquiries, links, clients: customers, media: cloud.MEDIA, cloud: cloud.NAME }
}
const model = async (req: Request) => {
  const m = await store.getModel(whole(req.params.id))
  if (!m) throw new BadImage('That model no longer exists.')
  return m
}

api.get('/state', async (_req, res) => { res.json(await state()) })
api.post('/models', async (req, res) => {
  const name = text(req.body?.name, 40) || 'New model'
  const m = await store.addModel(name[0]!.toUpperCase() + name.slice(1))
  res.json({ ...await state(), added: m.id })
})
// Images go from the browser straight to Cloudinary, because hosts such as Vercel limit how much a request may carry.
// Then each one is prepared here: cropped to the figure, sized, and given to its model.
api.post('/uploads', async (req, res) => {
  const count = Math.min(whole(req.body?.count), 400)
  if (!count) throw new BadImage('No files were chosen.')
  await cloud.sweep()
  const keys = Array.from({ length: count }, () => randomBytes(9).toString('hex'))
  await store.expect(keys)
  res.json({ tickets: keys.map(cloud.ticket) })
})
type Arrived = store.NewImage & { edge: string; bytes: number }
/** Makes the web sizes. A client's finished picture is public only with the preview mark on it; its clean copies are private. */
async function dress(key: string, file: Buffer, client = false): Promise<Arrived> {
  const { image, files } = await prepare(file)
  if (client) await Promise.all([...files.map(f => cloud.put(key, f.size, f.data, 'private')), ...(await mark(files[0]!.data)).map(f => cloud.put(key, f.size, f.data))])
  else await Promise.all(files.map(f => cloud.put(key, f.size, f.data)))
  return { key, ...image, bytes: file.length }
}
/** Prepares an image that has arrived on Cloudinary and hands it over. If anything fails, it is cleared from there. */
async function receive(body: any, use: (i: Arrived) => Promise<unknown>, client = false) {
  const key = text(body?.key, 40), format = text(body?.format, 5)
  if (!/^[a-z]+$/.test(format)) throw new BadImage('This is not an image this site can read. Use PNG, WebP or JPG.')
  if (!await store.expected(key)) throw new BadImage('This upload took too long. Add the image again.')
  try {
    await use(await dress(key, await cloud.fetchOriginal(key, format), client))
  } catch (e) {
    await store.discard(key)
    await cloud.sweep()
    throw e
  }
}
api.post('/models/:id/images', async (req, res) => {
  const m = await model(req)
  if (await store.placed(text(req.body?.key, 40))) { res.json({ ok: true }); return }
  await receive(req.body, i => store.addImage(m.id, i, req.body?.kind === 'outfit' ? 'outfit' : 'pose'))
  res.json({ ok: true })
})

/** An example number of likes. Empty leaves it to the page. */
const likes = (v: unknown) => { const n = Math.round(Number(v)); return v === '' || v === null || !Number.isFinite(n) ? null : Math.min(Math.max(0, n), 99_999_999) }
const product = async (req: Request) => {
  const p = await store.getProduct(whole(req.params.id))
  if (!p) throw new BadImage('That product no longer exists.')
  return p
}
api.post('/products', async (req, res) => {
  const name = text(req.body?.name, 60) || 'New product'
  let added = await store.placed(text(req.body?.key, 40))
  if (!added) await receive(req.body, async i => { added = await store.addProduct(name[0]!.toUpperCase() + name.slice(1), i) })
  res.json({ added })
})
api.put('/products/:id/flat', async (req, res) => {
  const p = await product(req)
  await receive(req.body, i => store.replaceFlat(p, i))
  await cloud.sweep()
  res.json({ ok: true })
})
api.patch('/products/:id', async (req, res) => {
  const p = await product(req), b = req.body ?? {}, patch: store.ProductPatch = {}
  if ('name' in b) { patch.name = text(b.name, 60); if (!patch.name) throw new BadImage('A product needs a name.') }
  if ('price' in b) patch.price = text(b.price, 20)
  if ('sizes' in b) patch.sizes = text(b.sizes, 80)
  if ('note' in b) patch.note = text(b.note, 400)
  for (const k of ['published', 'in_feed', 'in_book'] as const) if (k in b) {
    if (b[k] && !p.looks.length) throw new BadImage('Choose at least one model image wearing it first.')
    patch[k] = !!b[k]
  }
  if ('feed_caption' in b) patch.feed_caption = text(b.feed_caption, 200)
  if (store.COVERS.includes(b.feed_cover)) patch.feed_cover = b.feed_cover
  if (store.BOOK_SIZES.includes(b.book_size)) patch.book_size = b.book_size
  if ('feed_likes' in b) patch.feed_likes = likes(b.feed_likes)
  await store.updateProduct(p, patch)
  res.json(await state())
})
api.put('/products/:id/looks', async (req, res) => {
  const p = await product(req), ids = idList(req.body?.ids)
  if ((['store', 'feed', 'book'] as const).some(w => store.placedIn(p, w)) && !ids.length) throw new BadImage('This is the only image wearing it. Take the product off the site first, or choose another.')
  await store.setLooks(p.id, ids)
  res.json(await state())
})
api.delete('/products/:id', async (req, res) => {
  await store.deleteProduct((await product(req)).id)
  await cloud.sweep()
  res.json(await state())
})
/** Prepares a post's new pictures and hands them over in order. All of them arrive or none does, so posting again never doubles anything. */
async function gather(files: store.File[], use: (pics: Arrived[]) => Promise<unknown>) {
  const ready: Arrived[] = []
  try {
    if (!(await Promise.all(files.map(f => store.expected(f.key)))).every(Boolean)) throw new BadImage('The pictures took too long to arrive. Try again.')
    await inTurns(files.map((f, n) => [f, n] as const), async ([f, n]) => { ready[n] = await dress(f.key, await cloud.fetchOriginal(f.key, f.format)) })
    if (!await use(ready)) throw new BadImage('This post changed while it was being saved. Close it and try again.')
  } catch (e) {
    // The browser asks twice when an answer gets lost. The other one may have finished.
    if (files.length && await store.placed(files[0]!.key)) return
    await Promise.all(files.map(f => store.discard(f.key)))
    await cloud.sweep()
    throw e
  }
}
api.post('/posts', async (req, res) => {
  const b = req.body ?? {}, files = sentFiles(Array.isArray(b.files) ? b.files : [b], MAX_PICS + 1)
  if (!files.length) throw new BadImage('Choose at least one picture.')
  if (files.length > MAX_PICS) throw new BadImage(`A post can have up to ${MAX_PICS} pictures.`)
  if (!await store.placed(files[0]!.key)) await gather(files, pics => store.addPost(pics, text(b.caption, 200)))
  res.json({ ok: true })
})
/** The pictures of a post, in order: ones it has, and new ones that were just sent. */
api.put('/posts/:id/pictures', async (req, res) => {
  const b = req.body ?? {}, keys = [...new Set(list(b.keys, MAX_PICS + 1).map(k => text(k, 40)))], files = sentFiles(b.files, MAX_PICS)
  const post = (await store.allPosts()).find(p => p.id === whole(req.params.id))
  if (!post) throw new BadImage('This post is no longer there.')
  if (!keys.length) throw new BadImage('A post needs at least one picture.')
  if (keys.length > MAX_PICS) throw new BadImage(`A post can have up to ${MAX_PICS} pictures.`)
  const has = new Map<string, store.Pic>([post, ...post.more].map(p => [p.key, p]))
  const fresh = files.filter(f => !has.has(f.key))
  if (keys.some(k => !has.has(k) && !fresh.some(f => f.key === k)) || fresh.some(f => !keys.includes(f.key))) throw new BadImage('This post changed while it was being saved. Close it and try again.')
  await gather(fresh, pics => { for (const p of pics) has.set(p.key, p); return store.setPics(post, keys.map(k => has.get(k)!)) })
  await cloud.sweep()
  res.json(await state())
})
api.patch('/posts/:id', async (req, res) => {
  const id = whole(req.params.id), b = req.body ?? {}
  if ('caption' in b) await store.captionPost(id, text(b.caption, 200))
  if ('likes' in b) await store.likePost(id, likes(b.likes))
  res.json(await state())
})
api.delete('/posts/:id', async (req, res) => {
  await store.deletePost(whole(req.params.id))
  await cloud.sweep()
  res.json(await state())
})
api.patch('/models/:id', async (req, res) => {
  const m = await model(req), b = req.body ?? {}, patch: store.ModelPatch = {}
  if ('name' in b) { patch.name = text(b.name, 40); if (!patch.name) throw new BadImage('A model needs a name.') }
  if ('category' in b) patch.category = text(b.category, 30)
  if ('note' in b) patch.note = text(b.note, 400)
  for (const k of store.DETAILS) if (k in b) patch[k] = text(b[k], 60)
  if ('height' in b) {
    const h = b.height === '' || b.height === null ? null : Math.round(Number(b.height))
    if (h !== null && !(h >= 50 && h <= 230)) throw new BadImage('Height should be between 50 and 230 cm.')
    patch.height = h
  }
  if ('published' in b) {
    if (b.published && !m.images.length) throw new BadImage('Add an image before showing this model.')
    patch.published = !!b.published
  }
  await store.updateModel(m, patch)
  res.json(await state())
})
api.delete('/models/:id', async (req, res) => {
  await store.deleteModel((await model(req)).id)
  await cloud.sweep()
  res.json(await state())
})
api.patch('/images/:id', async (req, res) => { await store.labelImage(whole(req.params.id), text(req.body?.label, 40)); res.json(await state()) })
api.delete('/images/:id', async (req, res) => {
  const id = whole(req.params.id), m = await store.ownerOf(id)
  if (!m) throw new BadImage('That image no longer exists.')
  if (m.published && m.images.length === 1) throw new BadImage('This is the only image. Hide the model first, or add another image.')
  await store.deleteImage(id)
  await cloud.sweep()
  res.json(await state())
})
const idList = (v: unknown) => {
  if (!Array.isArray(v)) throw new BadImage('No order was sent.')
  return v.map(whole).filter(Boolean)
}
api.put('/models/:id/images', async (req, res) => {
  const m = await model(req), poses = idList(req.body?.pose), outfits = idList(req.body?.outfit)
  await store.arrange(m.id, 'pose', poses)
  await store.arrange(m.id, 'outfit', outfits)
  res.json(await state())
})
api.put('/order/models', async (req, res) => {
  await store.reorder(idList(req.body?.ids))
  res.json(await state())
})
api.put('/order/products', async (req, res) => {
  await store.reorder(idList(req.body?.ids), 'products')
  res.json(await state())
})
for (const page of ['feed', 'book'] as const) api.put(`/order/${page}`, async (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? [...new Set<string>(req.body.ids.map(String))].filter(x => /^(photo|product)-\d{1,9}$/.test(x)).slice(0, 2000) : null
  if (!ids) throw new BadImage('No order was sent.')
  await store.setValue(`_${page}Order`, JSON.stringify(ids))
  res.json(await state())
})
api.put('/words', async (req, res) => {
  for (const k of store.WORD_KEYS) if (k in (req.body ?? {})) {
    let value = text(req.body[k], 200)
    if (k.endsWith('On')) value = value === 'off' ? 'off' : 'on'
    if ((k === 'feedFollowers' || k === 'feedFollowing') && value) value = String(likes(value.replace(/[\s,]/g, '')) ?? '')
    await store.setValue(k, value)
  }
  res.json(await state())
})
api.patch('/enquiries/:id', async (req, res) => { await store.markEnquiry(whole(req.params.id), !!req.body?.done); res.json(await state()) })
api.delete('/enquiries/:id', async (req, res) => {
  await store.deleteEnquiry(whole(req.params.id))
  await cloud.sweep()
  res.json(await state())
})
api.post('/links', async (req, res) => {
  const brand = text(req.body?.brand, 24)
  if (!brand) throw new BadImage('Type the brand name first.')
  const { code } = await store.addLink(brand)
  res.json({ ...await state(), code })
})
api.delete('/links/:id', async (req, res) => { await store.deleteLink(whole(req.params.id)); res.json(await state()) })
// Clients and the work made for them
const found = <T>(x: T | null | undefined, what: string) => { if (!x) throw new BadImage(`That ${what} no longer exists.`); return x }
const jobOf = async (req: Request) => { const id = whole(req.params.id), c = found(await clients.byJob(id), 'job'); return c.jobs.find(j => j.id === id)! }
const resultOf = async (req: Request) => { const id = whole(req.params.id), c = found(await clients.byResult(id), 'picture'); return c.jobs.flatMap(j => j.results).find(r => r.id === id)! }
api.post('/clients', async (req, res) => {
  const e = req.body?.enquiry ? found(await store.getEnquiry(whole(req.body.enquiry)), 'enquiry') : null, name = e?.brand ?? text(req.body?.name, 60)
  if (!name) throw new BadImage('Type the client’s name first.')
  const added = await clients.add(name, e?.contact, e?.id), job = await clients.addJob(added, 'First job')
  const problems = await copyIn(job, e?.files ?? [])
  res.json({ ...await state(), added, problems })
})
api.patch('/clients/:id', async (req, res) => {
  const c = found(await clients.byId(whole(req.params.id)), 'client'), b = req.body ?? {}, patch: Parameters<typeof clients.update>[1] = {}
  if ('name' in b) { patch.name = text(b.name, 60); if (!patch.name) throw new BadImage('A client needs a name.') }
  if ('contact' in b) patch.contact = text(b.contact, 80)
  if ('days' in b) patch.days = b.days === null ? null : Math.min(Math.max(0, Math.round(Number(b.days) || 0)), 3650)
  await clients.update(c.id, patch)
  res.json(await state())
})
api.post('/clients/:id/messages', async (req, res) => {
  const c = found(await clients.byId(whole(req.params.id)), 'client'), body = text(req.body?.body, 1000)
  if (!body) throw new BadImage('Write a message first.')
  await clients.write(c.id, false, body)
  await clients.readNotes([c.id], true)
  res.json(await state())
})
api.post('/clients/:id/seen', async (req, res) => { await clients.readNotes([whole(req.params.id)], true); res.json(await state()) })
api.post('/accounts/:id/reset', async (req, res) => {
  const token = found(await accounts.startReset(whole(req.params.id)), 'account')
  res.json({ ...await state(), url: `${base(req)}/account/reset/${token}` })
})
api.delete('/accounts/:id', async (req, res) => { await accounts.remove(whole(req.params.id)); res.json(await state()) })
api.post('/clients/:id/jobs', async (req, res) => {
  const c = found(await clients.byId(whole(req.params.id)), 'client')
  await clients.addJob(c.id, text(req.body?.title, 60) || `Job ${c.jobs.length + 1}`)
  res.json(await state())
})
api.patch('/jobs/:id', async (req, res) => {
  const j = await jobOf(req), b = req.body ?? {}, patch: Parameters<typeof clients.updateJob>[1] = {}
  if ('title' in b) { patch.title = text(b.title, 60); if (!patch.title) throw new BadImage('A job needs a name.') }
  if ('stage' in b) {
    if (!clients.STAGES.includes(b.stage)) throw new BadImage('That stage could not be read.')
    if (b.stage !== 'making' && !j.results.length) throw new BadImage('Add the finished pictures first.')
    patch.stage = b.stage
  }
  await clients.updateJob(j.id, patch)
  // They read how it is going in their account, without anyone having to write it.
  const c = (await clients.byJob(j.id))!, title = patch.title ?? j.title
  if (patch.stage && (patch.stage !== j.stage || j.waiting) && c.account) {
    if (patch.stage === 'making' && j.waiting) await clients.write(c.id, false, `We’ve started on “${title}”.`)
    if (patch.stage === 'preview') await clients.write(c.id, false, `“${title}” is ready for you to check.`)
    if (patch.stage === 'final') await clients.write(c.id, false, `“${title}” is finished. You can download your pictures now.`)
  }
  res.json(await state())
})
const fileName = (req: Request) => text(req.body?.name, 60) || 'Picture'
api.post('/jobs/:id/items', async (req, res) => {
  const j = await jobOf(req)
  if (!await store.placed(text(req.body?.key, 40))) await receive(req.body, i => clients.addItem(j.id, fileName(req), i, text(req.body?.format, 5)))
  res.json({ ok: true })
})
api.post('/jobs/:id/results', async (req, res) => {
  const j = await jobOf(req), name = fileName(req), item = j.items.find(i => i.id === whole(req.body?.item))?.id ?? clients.match(name, j.items)
  if (!await store.placed(text(req.body?.key, 40))) await receive(req.body, i => clients.addResult(j.id, item, name, text(req.body?.format, 5), i), true)
  res.json({ ok: true })
})
api.put('/results/:id/file', async (req, res) => {
  const r = await resultOf(req)
  if (!await store.placed(text(req.body?.key, 40))) await receive(req.body, i => clients.replaceResult(r, text(req.body?.format, 5), i), true)
  await cloud.sweep()
  res.json({ ok: true })
})
api.patch('/results/:id', async (req, res) => { await clients.setItem((await resultOf(req)).id, whole(req.body?.item) || null); res.json(await state()) })
api.patch('/items/:id', async (req, res) => {
  const name = text(req.body?.name, 60)
  if (!name) throw new BadImage('A flat lay needs a name.')
  await clients.nameItem(whole(req.params.id), name)
  res.json(await state())
})
for (const what of ['client', 'job', 'item', 'result'] as const) api.delete(`/${what}s/:id`, async (req, res) => {
  await clients.remove(what, whole(req.params.id))
  await cloud.sweep()
  res.json(await state())
})
api.put('/settings', async (req, res) => {
  for (const k of store.SETTING_KEYS) if (k in (req.body ?? {})) {
    const value = text(req.body[k], 160)
    if (k === 'siteName' && !value) throw new BadImage('The site needs a name.')
    await store.setValue(k, value)
  }
  res.json(await state())
})

app.use(async (_req, res) => { res.status(404).send(missing(await store.getSettings())) })
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof BadImage) { res.status(400).json({ error: err.message }); return }
  if (err?.status >= 400 && err.status < 500) { res.sendStatus(err.status); return }
  console.error(err)
  res.status(500).json({ error: 'Something went wrong on the server.' })
})

export default app
if (!process.env.VERCEL) app.listen(PORT, () => console.log(`Site   http://localhost:${PORT}\nAdmin  http://localhost:${PORT}/admin${PASSWORD ? '' : '  (locked: set ADMIN_PASSWORD)'}`))
