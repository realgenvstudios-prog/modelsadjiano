import { arranged, WORDS, type Link, type Model, type onSale, type Post, type Settings, type Words } from './store.ts'
import { parts, type Client } from './clients.ts'
import type { Account } from './accounts.ts'
import { cleanUrl, HOST, MEDIA } from './cloud.ts'

export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export function contactLink(s: Settings, model?: string, own?: string) {
  const text = own ?? (model ? `Hi, I'd like to know more about ${model}.` : `Hi, I'd like to know more about your models.`)
  const digits = s.whatsapp.replace(/\D/g, '')
  if (digits) return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
  if (s.email) return `mailto:${encodeURIComponent(s.email).replace('%40', '@')}?subject=${encodeURIComponent(model ?? s.siteName)}&body=${encodeURIComponent(text)}`
  const handle = s.instagram.replace(/^.*instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '').replace(/[^\w.]/g, '')
  return handle ? `https://instagram.com/${handle}` : ''
}

/** What visitors may see. */
type Goods = ReturnType<typeof onSale>
/** `products` are the store's. The feed and the lookbook have their own choice and order. */
export type Site = { models: Model[]; products: Goods; feed?: Goods; book?: Goods; posts: Post[]; settings: Settings; words?: Words; order?: string[] }
const siteOf = (s: Settings, words = WORDS) => ({ name: s.siteName, contact: contactLink(s), words })

type Page = { kind?: string; title: string; description: string; url: string; image: string; head?: string; body: string; plain?: string }
const page = (p: Page) => `<!doctype html>
<html lang="en"${p.kind ? ` class="${p.kind}"` : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
<link rel="canonical" href="${esc(p.url)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${esc(p.url)}">
<meta property="og:image" content="${esc(p.image)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg">
<link rel="preload" href="/fonts/familjen-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/base.css">
${p.head ?? ''}
</head>
<body>
${p.body}
${p.plain ? `<noscript>${p.plain}</noscript>` : ''}
</body>
</html>`

export type Assets = { js: string; css: string[] }

/** The page the React app starts in, with everything it needs and a plain version for when scripts are off. */
function shell({ models, products, feed = products, book = products, posts, settings: s }: Site, assets: Assets, open: Model | null, p: Omit<Page, 'head' | 'body' | 'plain'>) {
  const data = {
    site: { name: s.siteName, tagline: s.tagline, contact: contactLink(s), store: products.length > 0, feed: feed.length + posts.length > 0, book: book.length > 0 }, open: open?.slug ?? null,
    models: models.map(m => ({
      slug: m.slug, name: m.name, category: m.category, note: m.note, height: m.height,
      size: m.size, age: m.age, hair: m.hair, suits: m.suits,
      images: m.images.map(({ id, ...i }) => ({ ...i, from: MEDIA })),
    })),
  }
  const plain = open ? [open] : models
  return page({
    ...p, ...app(data, assets, models.length > 0, (open ?? models[Math.floor((models.length - 1) / 2)])?.images[0]!.key),
    plain: `<style>body{overflow:auto!important}</style><h1>${esc(open?.name ?? s.siteName)}</h1><p>${esc(open?.note || s.tagline)}</p>
${plain.map(m => `<a href="/m/${m.slug}"><img src="${MEDIA}${m.images[0]!.key}-700.webp" height="500" alt="${esc(m.name)}, full length">${esc(m.name)}</a>`).join('\n')}`,
  })
}
/** `first` is the picture people see first, so the browser asks for it before the scripts have run. */
const app = (data: object, assets: Assets, some: boolean, first?: string) => ({
  head: `${first ? `<link rel="preload" as="image" href="${MEDIA}${first}-700.webp" fetchpriority="high">\n` : ''}<link rel="preconnect" href="${HOST}">
${assets.css.map(c => `<link rel="stylesheet" href="/app/${c}">`).join('\n')}
<script type="module" src="/app/${assets.js}"></script>`,
  body: `<div id="root">${some ? '' : '<p style="padding:40vh 20px;text-align:center;font-size:28px">The first models are on their way.</p>'}</div>
<script type="application/json" id="data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
})

export const home = (site: Site, base: string, assets: Assets) =>
  shell(site, assets, null, { title: site.settings.siteName, description: site.settings.tagline, url: `${base}/`, image: `${base}/og/home.jpg` })
export const detail = (m: Model, site: Site, base: string, assets: Assets) =>
  shell(site, assets, m, {
    title: `${m.name} | ${site.settings.siteName}`, description: m.note || `${m.name}, a digital model. ${site.settings.tagline}.`,
    url: `${base}/m/${m.slug}`, image: `${base}/og/${m.slug}.jpg`,
  })

const castOf = (models: Model[]) => models.map(m => ({ slug: m.slug, name: m.name, face: { key: m.images[0]!.key, cx: m.images[0]!.cx, from: MEDIA } }))
const goods = (products: Goods, sold = products) => products.map(p => ({
  slug: p.slug, name: p.name, price: p.price, note: p.note, sizes: p.sizes.split(',').map(x => x.trim()).filter(Boolean),
  caption: p.feed_caption, cover: p.feed_cover, likes: p.feed_likes, size: p.book_size, shop: sold.some(x => x.id === p.id),
  flat: { key: p.key, w: p.w, h: p.h, cutout: p.cutout, edge: p.edge, from: MEDIA },
  worn: p.worn.map(({ model: m, image: { id, ...i } }) => ({ ...i, from: MEDIA, model: { slug: m.slug, name: m.name, category: m.category, height: m.height, size: m.size } })),
}))

/** The example shop. */
export function shop(open: Site['products'][number] | null, { models, products, settings: s, words }: Site, base: string, assets: Assets) {
  const data = {
    page: 'store', site: siteOf(s, words), open: open?.slug ?? null, cast: castOf(models), products: goods(products),
  }
  return page({
    kind: 'shop', title: open ? `${open.name} | Example store by ${s.siteName}` : `Example store | ${s.siteName}`,
    description: 'See how an online store looks with its flat lays turned into photos on our digital models.',
    url: `${base}/store${open ? `/${open.slug}` : ''}`, image: `${base}/og/${(open ?? products[0]!).worn[0]!.model.slug}.jpg`,
    ...app(data, assets, true),
    plain: `<h1>Example store</h1>${(open ? [open] : products).map(p => `<a href="/store/${p.slug}"><img src="${MEDIA}${p.worn[0]!.image.key}-700.webp" height="500" alt="${esc(p.name)} on ${esc(p.worn[0]!.model.name)}">${esc(p.name)} ${esc(p.price)}</a>`).join('\n')}`,
  })
}

/** The example social feed: pictures added for it, then a post for each store product. Null if there is no such post. */
export function feed(open: string | null, { models, products: sold, feed: products = sold, posts, settings: s, words, order = [] }: Site, base: string, assets: Assets) {
  const photos = posts.map(({ id, more, ...p }) => ({ ...p, id: `photo-${id}`, from: MEDIA, more: more.map(m => ({ ...m, from: MEDIA })) }))
  const link = (p: Goods[number]) => `/${sold.some(x => x.id === p.id) ? 'store' : 'feed'}/${p.slug}`
  if (!photos.length && !products.length) return null
  if (open && !photos.some(p => p.id === open) && !products.some(p => p.slug === open)) return null
  const one = products.find(p => p.slug === open), face = (one ?? products[0])?.worn[0]!.model.slug ?? 'home'
  return page({
    kind: 'shop', title: one ? `${one.name} | Example feed by ${s.siteName}` : `Example feed | ${s.siteName}`,
    description: 'See how a brand’s social feed looks with its products on our digital models.',
    url: `${base}/feed${open ? `/${open}` : ''}`, image: `${base}/og/${face}.jpg`,
    ...app({ page: 'feed', site: siteOf(s, words), open, order: arranged([...photos.map(p => [p.id, p.id] as const), ...products.map(p => [`product-${p.id}`, p.slug] as const)], order, x => x[0]).map(x => x[1]), cast: castOf(models), photos, products: goods(products, sold) }, assets, true),
    plain: `<h1>Example feed</h1>${products.map(p => `<a href="${link(p)}"><img src="${MEDIA}${p.worn[0]!.image.key}-700.webp" height="500" alt="${esc(p.name)} on ${esc(p.worn[0]!.model.name)}">${esc(p.name)}</a>`).join('\n')}`,
  })
}

/** The example style book: every store product as a numbered style. */
export function lookbook(open: Site['products'][number] | null, { models, products: sold, book: products = sold, settings: s, words }: Site, base: string, assets: Assets) {
  return page({
    kind: 'shop', title: open ? `${open.name} | Example style book by ${s.siteName}` : `Example style book | ${s.siteName}`,
    description: 'A digital style book for designers and tailors. Customers look through it and pick the numbers they like.',
    url: `${base}/lookbook${open ? `/${open.slug}` : ''}`, image: `${base}/og/${(open ?? products[0]!).worn[0]!.model.slug}.jpg`,
    ...app({ page: 'lookbook', site: siteOf(s, words), open: open?.slug ?? null, cast: castOf(models), products: goods(products) }, assets, true),
    plain: `<h1>Example style book</h1>${products.map(p => `<a href="/lookbook/${p.slug}"><img src="${MEDIA}${p.worn[0]!.image.key}-700.webp" height="500" alt="${esc(p.name)} on ${esc(p.worn[0]!.model.name)}">${esc(p.name)}</a>`).join('\n')}`,
  })
}

/** The front door of a private link: the brand's own name, and the three examples. */
export function welcome(link: Link, { models, products: sold, feed = sold, book = sold, posts, settings: s }: Site, base: string, assets: Assets) {
  const products = [sold, feed, book].find(x => x.length) ?? []
  const some = ['Women', 'Men', 'Kids'].flatMap(c => products.filter(p => p.worn[0]!.model.category === c).slice(0, 2))
  const p = page({
    kind: 'shop', title: `Made for ${link.brand} | ${s.siteName}`, description: `See how ${link.brand} could look on our digital models.`,
    url: `${base}/for/${link.code}`, image: `${base}/og/home.jpg`,
    ...app({ page: 'welcome', site: { name: s.siteName, contact: contactLink(s) }, code: link.code, brand: link.brand, doors: [...(sold.length ? ['/store'] : []), ...(feed.length + posts.length ? ['/feed'] : []), ...(book.length ? ['/lookbook'] : [])], cast: castOf(models), products: goods(some.length ? some : products.slice(0, 6)) }, assets, true),
    plain: `<h1>${esc(link.brand)}</h1><a href="/">Meet the models</a>`,
  })
  return p.replace('<link rel="canonical"', '<meta name="robots" content="noindex">\n<link rel="canonical"')
}

export const missing = (s: Settings) => page({
  title: `Not here | ${s.siteName}`, description: s.tagline, url: '/', image: '/og/home.jpg',
  body: '<main style="padding:38vh 20px;text-align:center;font-size:28px">Nobody is standing here.<br><a href="/" style="display:inline-block;padding:6px 0">See the models</a></main>',
})

export const closed = (s: Settings) => {
  const contact = contactLink(s, undefined, 'Hi, the page with my pictures has closed. Can you open it again?')
  return page({ title: `Closed | ${s.siteName}`, description: s.tagline, url: '/', image: '/og/home.jpg',
    body: `<main style="padding:38vh 20px;text-align:center;font-size:28px">This page has closed.<br>${contact ? `<a href="${esc(contact)}" style="display:inline-block;padding:6px 0">Ask us to open it again</a>` : 'Ask us to open it again.'}</main>` })
}

/** A client's work as they may see it. Until a job is final, only marked copies are ever named here. */
export const workOf = (c: Client) => c.jobs.filter(j => j.items.length || j.results.length || j.waiting).map(j => {
    const final = j.stage === 'final', done = j.stage === 'making' ? [] : j.results
    const url = (key: string, size: number) => final ? cleanUrl(key, size) : `${MEDIA}${key}-${size}.webp`
    return { id: j.id, title: j.title, stage: j.stage, at: j.at, waiting: j.waiting, message: j.message, models: j.models, packs: final ? parts(done).map(p => p.length) : [],
      items: j.items.map(i => ({ id: i.id, name: i.name, cutout: i.cutout, edge: i.edge, small: `${MEDIA}${i.key}-700.webp`, big: `${MEDIA}${i.key}-1800.webp` })),
      results: done.map(r => ({ id: r.id, item: r.item, name: r.name, cutout: r.cutout, cx: r.cx, edge: r.edge, status: r.status, note: r.note, small: url(r.key, 700), big: url(r.key, 1800) })) }
  })
const secretly = (html: string) => html.replace('<link rel="canonical"', '<meta name="robots" content="noindex">\n<link rel="canonical"')

/** `account` says whether the visitor's own account holds this work, could take it, or needs making first. */
export type Keep = 'mine' | 'add' | 'new' | ''
export function client(c: Client, s: Settings, base: string, assets: Assets, account: Keep = '') {
  return secretly(page({
    kind: 'shop', title: `${c.name} | ${s.siteName}`, description: `Pictures made for ${c.name}.`, url: `${base}/client/${c.code}`, image: `${base}/og/home.jpg`,
    ...app({ page: 'client', site: { name: s.siteName, contact: contactLink(s, undefined, `Hi, this is ${c.name}, about my pictures.`) }, code: c.code, name: c.name, account, jobs: workOf(c) }, assets, true),
    plain: `<h1>${esc(c.name)}</h1><p>Turn on JavaScript to see your pictures.</p>`,
  }))
}

/** What a signed-in customer sees: their work, newest first, and the messages. */
export const accountOf = (a: Account, all: Client[]) => ({
  name: a.name, contact: a.contact, jobs: all.flatMap(workOf).sort((x, y) => y.id - x.id),
  notes: all.flatMap(c => c.notes).sort((x, y) => x.id - y.id).map(({ id, theirs, body, at, seen }) => ({ id, theirs, body, at, seen })),
})
/** `view` is the form shown when nobody is signed in: sign in, or a new password. */
export function account(me: ReturnType<typeof accountOf> | null, view: 'in' | 'reset' | 'expired', { models, settings: s }: Pick<Site, 'models' | 'settings'>, base: string, assets: Assets) {
  return secretly(page({
    kind: 'shop', title: `${me ? me.name : view === 'in' ? 'Your account' : 'New password'} | ${s.siteName}`, description: 'Send your products, follow your pictures and download them.', url: `${base}/account`, image: `${base}/og/home.jpg`,
    ...app({ page: 'account', view, site: { name: s.siteName, contact: contactLink(s, undefined, me ? `Hi, this is ${me.name}.` : undefined) }, cast: castOf(models), me }, assets, true),
    plain: '<h1>Your account</h1><p>Turn on JavaScript to sign in.</p>',
  }))
}

/** What people may and may not do with the pictures. */
export function terms(s: Settings, base: string) {
  const name = esc(s.siteName), contact = contactLink(s), ask = contact ? `<a href="${esc(contact)}">Message us</a>` : 'Use “Send your product” on the <a href="/">front page</a>'
  const part = (title: string, ...text: string[]) => `<h2>${title}</h2>${text.map(t => t.startsWith('<ul>') ? t : `<p>${t}</p>`).join('')}`
  return page({
    title: `Terms of use | ${s.siteName}`, description: `How the pictures and digital models of ${s.siteName} may be used.`, url: `${base}/terms`, image: `${base}/og/home.jpg`,
    body: `<style>body{background:#fff}main{max-width:680px;margin:auto;padding:20px 20px 80px;font-size:18px}h1{font-size:clamp(38px,9vw,64px);line-height:1.05;letter-spacing:-.04em;font-weight:500;margin:24px 0 12px}h2{font-size:21px;line-height:1.3;margin:34px 0 6px}main p+p{margin-top:10px}main ul{list-style:disc;padding-left:1.2em;margin-top:10px;display:grid;gap:6px}.back{display:inline-flex;align-items:center;min-height:44px}.soft{color:var(--soft)}</style>
<main><a class="back" href="/">Back to the models</a><h1>Terms of use</h1><p class="soft">Last updated 28 December 2026</p>
${part('Who these terms cover', `This site is run by ${name}. “We” and “us” mean ${name}. By using the site, you agree to these terms. If you don’t agree, please don’t use it.`)}
${part('The models and pictures', 'The people shown here are digital models that we made. They are not real people. As far as the law allows, we own the models, their names and looks as shown here, the pictures of them, and the design of this site.', 'You may look at the site and share links to it. A brand name or logo that appears on clothing belongs to its owner, and showing it doesn’t mean that owner works with us or approves of us.')}
${part('What you need our written permission for', 'Unless we have agreed to it in writing, you may not:', '<ul><li>use the pictures or models to sell, advertise or promote anything, or for any other business purpose</li><li>copy, download in bulk, republish, resell or share the pictures as files</li><li>edit the pictures, put other clothes on the models, or make new pictures or videos of them</li><li>remove or hide any name or notice on them</li><li>say or suggest that you made them, own them or represent them</li></ul>')}
${part('No AI training', 'You may not use any picture, model, text or other part of this site to train, test, fine-tune or improve an AI system, to build a dataset, or as a reference to recreate our models or ones that look like them. You may not use bots or other tools to collect them for these purposes.', 'We reserve all rights over text and data mining.')}
${part('Working with us', 'When we make pictures for your business, we agree in writing on what you get, where you may use it, for how long, and the price. Using the site or sending us a message doesn’t give you any rights to the models.')}
${part('What you send us', 'Only send photos, designs and logos that are yours or that you have permission to use. They stay yours. You let us use them to reply to you and to prepare the pictures you ask for. We won’t show them publicly without your permission.')}
${part('Your account', 'If you make an account, we keep your name, your email or WhatsApp number, what you send us, your messages and the pictures we make for you. Your password is stored scrambled, so we can’t read it. Keep it to yourself.', 'We use these only to do your work and to reach you about it. Ask us and we will delete your account.')}
${part('Examples', 'The store, feed and lookbook are examples. Nothing in them is for sale, and the prices, followers and likes are not real.')}
${part('If these terms are broken', 'We may ask for the pictures to be taken down, report the use to the website or platform it is on, charge for the use, and take legal action.')}
${part('The rest', 'We keep the site working as well as we can, but we can’t promise it will always be available or free of mistakes. We may change these terms, and the date at the top shows when we last did. The laws of Ghana apply to them.')}
${part('Asking for permission', `${ask} and tell us which model you want to use, and where.`)}
<p class="soft" style="margin-top:40px">© ${new Date().getFullYear()} ${name}. All rights reserved.</p></main>`,
  })
}
