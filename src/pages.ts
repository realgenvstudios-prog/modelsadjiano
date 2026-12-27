import type { Link, Model, onSale, Post, Settings } from './store.ts'
import { HOST, MEDIA } from './cloud.ts'

export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

export function contactLink(s: Settings, model?: string) {
  const text = model ? `Hi, I'd like to know more about ${model}.` : `Hi, I'd like to know more about your models.`
  const digits = s.whatsapp.replace(/\D/g, '')
  if (digits) return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
  if (s.email) return `mailto:${encodeURIComponent(s.email).replace('%40', '@')}?subject=${encodeURIComponent(model ?? s.siteName)}&body=${encodeURIComponent(text)}`
  const handle = s.instagram.replace(/^.*instagram\.com\//i, '').replace(/^@/, '').replace(/[/?].*$/, '').replace(/[^\w.]/g, '')
  return handle ? `https://instagram.com/${handle}` : ''
}

/** What visitors may see. */
export type Site = { models: Model[]; products: ReturnType<typeof onSale>; posts: Post[]; settings: Settings }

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
<link rel="preload" href="/font/familjen-grotesk-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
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
function shell({ models, products, posts, settings: s }: Site, assets: Assets, open: Model | null, p: Omit<Page, 'head' | 'body' | 'plain'>) {
  const data = {
    site: { name: s.siteName, tagline: s.tagline, contact: contactLink(s), store: products.length > 0, feed: products.length + posts.length > 0 }, open: open?.slug ?? null,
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
const goods = (products: Site['products']) => products.map(p => ({
  slug: p.slug, name: p.name, price: p.price, note: p.note, sizes: p.sizes.split(',').map(x => x.trim()).filter(Boolean),
  flat: { key: p.key, w: p.w, h: p.h, cutout: p.cutout, edge: p.edge, from: MEDIA },
  worn: p.worn.map(({ model: m, image: { id, ...i } }) => ({ ...i, from: MEDIA, model: { slug: m.slug, name: m.name, category: m.category, height: m.height, size: m.size } })),
}))

/** The example shop. */
export function shop(open: Site['products'][number] | null, { models, products, settings: s }: Site, base: string, assets: Assets) {
  const data = {
    page: 'store', site: { name: s.siteName, contact: contactLink(s) }, open: open?.slug ?? null, cast: castOf(models), products: goods(products),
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
export function feed(open: string | null, { models, products, posts, settings: s }: Site, base: string, assets: Assets) {
  const photos = posts.map(({ id, ...p }) => ({ ...p, id: `photo-${id}`, from: MEDIA }))
  if (!photos.length && !products.length) return null
  if (open && !photos.some(p => p.id === open) && !products.some(p => p.slug === open)) return null
  const one = products.find(p => p.slug === open), face = (one ?? products[0])?.worn[0]!.model.slug ?? 'home'
  return page({
    kind: 'shop', title: one ? `${one.name} | Example feed by ${s.siteName}` : `Example feed | ${s.siteName}`,
    description: 'See how a brand’s social feed looks with its products on our digital models.',
    url: `${base}/feed${open ? `/${open}` : ''}`, image: `${base}/og/${face}.jpg`,
    ...app({ page: 'feed', site: { name: s.siteName, contact: contactLink(s) }, open, cast: castOf(models), photos, products: goods(products) }, assets, true),
    plain: `<h1>Example feed</h1>${products.map(p => `<a href="/store/${p.slug}"><img src="${MEDIA}${p.worn[0]!.image.key}-700.webp" height="500" alt="${esc(p.name)} on ${esc(p.worn[0]!.model.name)}">${esc(p.name)}</a>`).join('\n')}`,
  })
}

/** The example style book: every store product as a numbered style. */
export function lookbook(open: Site['products'][number] | null, { models, products, settings: s }: Site, base: string, assets: Assets) {
  return page({
    kind: 'shop', title: open ? `${open.name} | Example style book by ${s.siteName}` : `Example style book | ${s.siteName}`,
    description: 'A digital style book for designers and tailors. Customers look through it and pick the numbers they like.',
    url: `${base}/lookbook${open ? `/${open.slug}` : ''}`, image: `${base}/og/${(open ?? products[0]!).worn[0]!.model.slug}.jpg`,
    ...app({ page: 'lookbook', site: { name: s.siteName, contact: contactLink(s) }, open: open?.slug ?? null, cast: castOf(models), products: goods(products) }, assets, true),
    plain: `<h1>Example style book</h1>${products.map(p => `<a href="/store/${p.slug}"><img src="${MEDIA}${p.worn[0]!.image.key}-700.webp" height="500" alt="${esc(p.name)} on ${esc(p.worn[0]!.model.name)}">${esc(p.name)}</a>`).join('\n')}`,
  })
}

/** The front door of a private link: the brand's own name, and the three examples. */
export function welcome(link: Link, { models, products, settings: s }: Site, base: string, assets: Assets) {
  const some = ['Women', 'Men', 'Kids'].flatMap(c => products.filter(p => p.worn[0]!.model.category === c).slice(0, 2))
  const p = page({
    kind: 'shop', title: `Made for ${link.brand} | ${s.siteName}`, description: `See how ${link.brand} could look on our digital models.`,
    url: `${base}/for/${link.code}`, image: `${base}/og/home.jpg`,
    ...app({ page: 'welcome', site: { name: s.siteName, contact: contactLink(s) }, code: link.code, brand: link.brand, cast: castOf(models), products: goods(some.length ? some : products.slice(0, 6)) }, assets, true),
    plain: `<h1>${esc(link.brand)}</h1><a href="/store">Store</a> <a href="/feed">Feed</a> <a href="/lookbook">Lookbook</a>`,
  })
  return p.replace('<link rel="canonical"', '<meta name="robots" content="noindex">\n<link rel="canonical"')
}

export const missing = (s: Settings) => page({
  title: `Not here | ${s.siteName}`, description: s.tagline, url: '/', image: '/og/home.jpg',
  body: '<main style="padding:38vh 20px;text-align:center;font-size:28px">Nobody is standing here.<br><a href="/" style="display:inline-block;padding:6px 0">See the models</a></main>',
})
