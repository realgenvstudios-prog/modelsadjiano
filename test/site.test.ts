import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

process.env.DATABASE_URL = 'memory'
process.env.CLOUDINARY_URL = 'cloudinary://1:2@test'
const store = await import('../src/store.ts')
const images = await import('../src/images.ts')
const pages = await import('../src/pages.ts')
const cloud = await import('../src/cloud.ts')
const clients = await import('../src/clients.ts')
const accounts = await import('../src/accounts.ts')
await store.setup()
await store.setup() // running it again changes nothing

/** A 200 x 300 transparent picture with a solid box at x. */
async function figure(x: number) {
  const box = await sharp({ create: { width: 40, height: 200, channels: 4, background: '#000' } }).png().toBuffer()
  return sharp({ create: { width: 200, height: 300, channels: 4, background: '#0000' } }).composite([{ input: box, left: x, top: 50 }]).png().toBuffer()
}
const shot = (key: string) => ({ key, w: 1, h: 2, cutout: true, cx: .5 })
async function add(model: number, key: string, kind: 'pose' | 'outfit') { await store.expect([key]); await store.addImage(model, shot(key), kind) }

test('a cut-out is cropped to the figure', async () => {
  const { image: i, files } = await images.prepare(await figure(60))
  assert.deepEqual([i.w, i.h, i.cutout, i.cx], [40, 200, true, .5])
  assert.deepEqual(files.map(f => f.size), [1800, 700])
})
test('a stray dot in a corner is not part of the figure', async () => {
  const dot = await sharp({ create: { width: 1, height: 1, channels: 4, background: '#eee' } }).png().toBuffer()
  const { image: i } = await images.prepare(await sharp(await figure(60)).composite([{ input: dot, left: 0, top: 0 }]).png().toBuffer())
  assert.deepEqual([i.w, i.h, i.cx], [40, 200, .5])
})
test('a photo keeps its frame and is flagged', async () => {
  const { image: i } = await images.prepare(await sharp({ create: { width: 90, height: 120, channels: 3, background: '#fff' } }).jpeg().toBuffer())
  assert.deepEqual([i.w, i.h, i.cutout, i.edge], [90, 120, false, '#ffffff'])
})
test('files that are not images are refused', async () => {
  await assert.rejects(images.prepare(await readFile(import.meta.filename)), images.BadImage)
})
test('addresses are unique and stay put once a model is public', async () => {
  const a = await store.addModel('Ama Ọlá'), b = await store.addModel('Ama Ọlá')
  assert.deepEqual([a.slug, b.slug], ['ama-ola', 'ama-ola-2'])
  await store.updateModel(a, { published: true })
  await store.updateModel((await store.getModel(a.id))!, { name: 'Efua' })
  const now = (await store.getModel(a.id))!
  assert.deepEqual([now.slug, now.name], ['ama-ola', 'Efua'])
  assert.equal((await store.liveModels()).length, 0, 'a model with no image is never public')
})
test('contact goes to WhatsApp, then email, then Instagram', async () => {
  const s = await store.getSettings()
  assert.equal(pages.contactLink(s), '')
  assert.equal(pages.contactLink({ ...s, instagram: 'https://www.instagram.com/some.one/?hl=en' }), 'https://instagram.com/some.one')
  assert.match(pages.contactLink({ ...s, instagram: '@x', email: 'a@b.co' }), /^mailto:a@b\.co\?/)
  assert.match(pages.contactLink({ ...s, email: 'a@b.co', whatsapp: '+233 20 000 0000' }, 'Esi'), /^https:\/\/wa\.me\/233200000000\?text=.*Esi/)
})
test('names cannot inject markup', async () => {
  const m = { ...await store.addModel('<script>x</script>'), images: [{ id: 1, key: 'k', label: '', w: 1, h: 2, cutout: true, cx: .5, kind: 'pose' as const }] }
  assert.doesNotMatch(pages.detail(m, { models: [m], products: [], posts: [], settings: await store.getSettings() }, 'http://x', { js: 'a.js', css: [] }), /<script>x|<\/script>x/)
})
test('details are saved and reach the page', async () => {
  const m = await store.addModel('Details')
  await store.updateModel(m, { hair: 'Long braids', size: 'M' })
  const saved = { ...(await store.getModel(m.id))!, images: [{ id: 1, key: 'k', label: '', w: 1, h: 2, cutout: true, cx: .5, kind: 'pose' as const }] }
  assert.deepEqual([saved.hair, saved.size, saved.age, saved.name], ['Long braids', 'M', '', 'Details'])
  assert.match(pages.detail(saved, { models: [saved], products: [], posts: [], settings: await store.getSettings() }, 'http://x', { js: 'a.js', css: [] }), /"size":"M","age":"","hair":"Long braids"/)
})
test('poses come before outfits, and images can move between them', async () => {
  const m = await store.addModel('Order'), other = await store.addModel('Other')
  await add(m.id, 'dress', 'outfit'); await add(m.id, 'front', 'pose'); await add(m.id, 'back', 'pose'); await add(other.id, 'theirs', 'pose')
  const keys = async () => (await store.getModel(m.id))!.images.map(i => i.key).join()
  const all = (await store.allModels()).flatMap(x => x.images), id = (key: string) => all.find(i => i.key === key)!.id
  assert.equal(await keys(), 'front,back,dress')
  await store.arrange(m.id, 'pose', [id('back')])
  await store.arrange(m.id, 'outfit', [id('front'), id('dress'), id('theirs')])
  assert.equal(await keys(), 'back,front,dress')
  assert.equal((await store.getModel(other.id))!.images[0]!.kind, 'pose', "another model's image is left alone")
  await add(m.id, 'new', 'outfit')
  assert.equal(await keys(), 'back,front,dress,new', 'a new image goes last')
})
test('images keep the order they were chosen in, however they arrive', async () => {
  const m = await store.addModel('Race')
  await store.expect(['one', 'two', 'three'])
  for (const key of ['three', 'one', 'two']) await store.addImage(m.id, shot(key), 'pose')
  assert.equal((await store.getModel(m.id))!.images.map(i => i.key).join(), 'one,two,three')
})
test('models can be reordered', async () => {
  const ids = (await store.allModels()).map(m => m.id).reverse()
  await store.reorder(ids)
  assert.deepEqual((await store.allModels()).map(m => m.id), ids)
})
test('deleted and failed images are listed for clearing, waiting ones are not', async () => {
  const m = await store.addModel('Gone')
  await add(m.id, 'g1', 'pose'); await add(m.id, 'g2', 'outfit')
  await store.expect(['waiting', 'failed'])
  await store.discard('failed')
  const one = (await store.getModel(m.id))!.images[0]!
  assert.equal((await store.ownerOf(one.id))!.id, m.id)
  await store.deleteImage(one.id)
  assert.deepEqual((await store.dueImages()).sort(), ['failed', 'g1'])
  await store.deleteModel(m.id)
  assert.deepEqual((await store.dueImages()).sort(), ['failed', 'g1', 'g2'])
  assert.deepEqual([await store.expected('waiting'), await store.expected('failed'), await store.expected('made-up')], [true, false, false])
  await store.cleared(['failed', 'g1', 'g2'])
  assert.deepEqual(await store.dueImages(), [])
  await assert.rejects(store.addImage((await store.addModel('Late')).id, shot('failed'), 'pose'))
})
test('the store shows only products that someone on the site is wearing', async () => {
  const flat = (key: string) => ({ key, w: 3, h: 2, cutout: false, edge: '#eeeeee' })
  const worn = await store.addModel('Wearer'), hidden = await store.addModel('Hidden')
  await add(worn.id, 'w1', 'outfit'); await add(worn.id, 'w2', 'outfit'); await add(hidden.id, 'h1', 'outfit')
  const [w1, w2] = (await store.getModel(worn.id))!.images.map(i => i.id) as [number, number], h1 = (await store.getModel(hidden.id))!.images[0]!.id
  await store.updateModel(worn, { published: true })
  await store.expect(['f1', 'f2'])
  const dress = await store.addProduct('Slip dress', flat('f1')), bag = await store.addProduct('Slip dress', flat('f2'))
  assert.deepEqual([await store.placed('f1'), await store.placed('w1'), await store.placed('nowhere')], [dress, worn.id, 0])
  await store.setLooks(dress, [h1, w1, w2, 999999]); await store.setLooks(bag, [h1])
  const sale = async () => store.onSale(await store.allProducts(), await store.liveModels())
  assert.equal((await sale()).length, 0, 'hidden until published')
  for (const p of await store.allProducts()) await store.updateProduct(p, { published: true, price: '£40', sizes: 'S, M' })
  let [p] = await sale()
  assert.deepEqual([(await sale()).length, p!.slug, p!.worn.map(x => x.image.key)], [1, 'slip-dress', ['w1', 'w2']])
  await store.setLooks(dress, [w2, w1])
  ;[p] = await sale()
  assert.deepEqual(p!.worn.map(x => x.image.key), ['w2', 'w1'], 'the best one can go first')
  const site = { models: await store.liveModels(), products: await sale(), posts: [], settings: await store.getSettings() }
  assert.match(pages.shop(p!, site, 'http://x', { js: 'a.js', css: [] }), /class="shop"[\s\S]*"sizes":\["S","M"\]/)
  assert.match(pages.lookbook(p!, site, 'http://x', { js: 'a.js', css: [] }), /"page":"lookbook"[\s\S]*"sizes":\["S","M"\]/)
  await store.expect(['f3'])
  await store.replaceFlat((await store.getProduct(dress))!, flat('f3'))
  await store.deleteImage(w2)
  await store.deleteProduct(bag)
  assert.deepEqual((await store.getProduct(dress))!.looks, [w1])
  const due = (await store.dueImages()).sort()
  assert.deepEqual(due, ['f1', 'f2', 'w2'])
  await store.cleared(due)
  await store.reorder([dress], 'products')
})
test('the feed shows its own pictures first, then the store products', async () => {
  const site = async () => { const models = await store.liveModels(); return { models, products: store.onSale(await store.allProducts(), models), posts: await store.allPosts(), settings: await store.getSettings() } }
  const page = async (open: string | null) => pages.feed(open, await site(), 'http://x', { js: 'a.js', css: [] })
  await store.expect(['walk', 'sit'])
  await store.addPost({ ...shot('sit'), edge: '' }); await store.addPost({ ...shot('walk'), cutout: false, edge: '#fff' })
  assert.deepEqual((await store.allPosts()).map(p => p.key), ['walk', 'sit'], 'in the order they were chosen')
  const [walk, sit] = await store.allPosts()
  await store.captionPost(walk!.id, 'Sunday </script>'); assert.deepEqual(store.arranged(await store.allPosts(), [`photo-${sit!.id}`, `photo-${walk!.id}`], p => `photo-${p.id}`).map(p => p.caption), ['', 'Sunday </script>'])
  assert.match((await page(`photo-${sit!.id}`))!, new RegExp(`"open":"photo-${sit!.id}"`))
  assert.doesNotMatch((await page(null))!, /Sunday <\/script>/)
  assert.equal(await page('nothing'), null)
  assert.equal(await store.placed('walk'), walk!.id)
  await store.deletePost(walk!.id)
  assert.ok((await store.dueImages()).includes('walk'))
  await store.deletePost(sit!.id)
  await store.cleared(['walk', 'sit'])
  if (!(await site()).products.length) assert.equal(await page(null), null, 'an empty feed has no page')
})
test('each page has its own products, order and wording', async () => {
  const one = (await store.allProducts())[0]!, flat = (key: string) => ({ key, w: 3, h: 2, cutout: false, edge: '' })
  await store.expect(['g1']); const id = await store.addProduct('Tote', flat('g1')); await store.setLooks(id, one.looks)
  const on = async () => { const live = await store.liveModels(), p = store.pagesOf(await store.allProducts(), await store.allPosts(), live, await store.getPages()); return [p.store, p.feed, p.book].map(l => l.map(x => x.name).join()) }
  const tote = async (patch: Parameters<typeof store.updateProduct>[1]) => store.updateProduct((await store.getProduct(id))!, patch)
  assert.deepEqual(await on(), [one.name, one.name, one.name])
  await tote({ in_feed: true }); assert.deepEqual(await on(), [one.name, `${one.name},Tote`, one.name], 'only in the feed')
  await tote({ in_feed: null as never, published: true }); assert.deepEqual(await on(), Array(3).fill(`${one.name},Tote`), 'the store brings the others along')
  await tote({ in_book: false }); await tote({ published: false }); assert.deepEqual(await on(), [one.name, `${one.name},Tote`, one.name], 'leaving the store changes nothing else')
  await store.setValue('_feedOrder', JSON.stringify([`product-${id}`, `product-${one.id}`])); assert.equal((await on())[1], `Tote,${one.name}`)
  await store.setValue('bookTitle', 'Kente </script>'); await store.setValue('feedOn', 'off'); assert.equal((await on())[1], '')
  const { words } = await store.getPages(), live = await store.liveModels(), site = { models: live, products: store.onSale(await store.allProducts(), live), posts: [], settings: await store.getSettings(), words }
  assert.match(pages.lookbook(null, site, 'http://x', { js: 'a.js', css: [] }), /"bookTitle":"Kente \\u003c\/script>"/)
  assert.doesNotMatch(pages.home({ ...site, feed: [] }, 'http://x', { js: 'a.js', css: [] }), /"feed":true/)
  await store.setValue('bookTitle', ''); await store.setValue('feedOn', 'on'); assert.equal((await store.getPages()).words.bookTitle, 'Style book', 'clearing brings the first wording back')
  await store.deleteProduct(id); await store.cleared(['g1']); await store.setValue('_feedOrder', '[]')
})
test('an enquiry keeps its pictures, and deleting it clears them', async () => {
  const e = { brand: 'Kente House', contact: 'a@b.co', message: 'Hi', models: ['Esi'], liked: ['Slip dress'] }
  await store.expect(['e1', 'e2'])
  assert.equal(await store.addEnquiry({ via: '', ...e, files: [{ key: 'e1', format: 'png' }, { key: 'never', format: 'png' }] }), 0)
  assert.equal(await store.expected('e1'), true, 'a refused enquiry leaves its pictures waiting')
  assert.equal(await store.addEnquiry({ via: '', ...e, files: [{ key: 'e1', format: 'png' }, { key: 'e2', format: 'jpg' }] }) > 0, true)
  assert.equal(await store.addEnquiry({ via: '', ...e, brand: 'No pictures', files: [] }) > 0, true)
  assert.equal(await store.expected('e1'), false)
  const [last, first] = await store.allEnquiries() as [any, any]
  assert.deepEqual([last.brand, first.models, first.files.length, first.done], ['No pictures', ['Esi'], 2, false])
  await store.markEnquiry(last.id, true)
  assert.equal((await store.allEnquiries())[0]!.id, first.id, 'open ones come first')
  await store.deleteEnquiry(first.id)
  const due = (await store.dueImages()).sort()
  assert.deepEqual(due, ['e1', 'e2'])
  await store.cleared(due)
})
test('a private link counts visits and pages, and stops working once deleted', async () => {
  const a = await store.addLink('Áma </title> Styles'), b = await store.addLink('Ama Styles')
  assert.match(b.code, /^ama-styles-[a-z2-9]{6}$/); assert.notEqual(a.code, b.code)
  await store.seeLink(b.code, 'welcome', true); await store.seeLink(b.code, 'store', false); await store.seeLink(b.code, 'store', true); await store.seeLink('nobody', 'store', true)
  const seen = (await store.getLink(b.code))!
  assert.deepEqual([seen.opens, seen.pages, !!seen.last], [2, ['welcome', 'store'], true])
  const models = await store.liveModels(), html = pages.welcome(a, { models, products: store.onSale(await store.allProducts(), models), posts: [], settings: await store.getSettings() }, 'http://x', { js: 'a.js', css: [] })
  assert.match(html, /noindex/); assert.doesNotMatch(html, /Áma <\/title>/)
  await store.deleteLink(b.id); assert.equal(await store.getLink(b.code), null); await store.deleteLink(a.id)
})
const work = (key: string) => ({ ...shot(key), edge: '', bytes: 10 })
test('a client sees marked pictures until the job is final, and only answers while checking', async () => {
  const id = await clients.add('Ama </script> Styles', 'a@b.co'), other = await clients.add('Other'), job = await clients.addJob(id, 'Dresses')
  await store.expect(['c1', 'c2', 'c3'])
  const item = await clients.addItem(job, 'Red dress', work('c1'))
  const one = await clients.addResult(job, clients.match('Red-dress on Anna_2', [{ id: item, name: 'Red dress' }]), 'Red dress on Anna 2', 'png', work('c2'))
  assert.equal(await store.placed('c2'), one)
  const settings = await store.getSettings(), html = async () => pages.client((await clients.byId(id))!, settings, 'http://x', { js: 'a.js', css: [] })
  assert.doesNotMatch(await html(), /c2-|Ama <\/script>/, 'nothing finished shows while it is being made')
  assert.equal(await clients.answer(id, one, 'approved', ''), false)
  await clients.updateJob(job, { stage: 'preview' })
  assert.match(await html(), /upload\/models\/c2-1800/); assert.doesNotMatch(await html(), /image\/private|originals/, 'clean addresses stay secret'); assert.match(await html(), /noindex/)
  assert.equal(await clients.answer(other, one, 'approved', ''), false, 'nobody answers for someone else')
  assert.equal(await clients.answer(id, one, 'change', 'White collar'), true)
  await clients.replaceResult((await clients.byResult(one))!.jobs[0]!.results[0]!, 'jpg', work('c3'))
  const r = (await clients.byId(id))!.jobs[0]!.results[0]!
  assert.deepEqual([r.key, r.format, r.status, r.note, r.item], ['c3', 'jpg', 'new', '', item])
  await clients.updateJob(job, { stage: 'final' })
  assert.match(await html(), /image\/private\/s--.{8}--\/v1\/models\/c3-1800/); assert.doesNotMatch(await html(), /upload\/models\/c3/)
  assert.equal(await clients.answer(id, one, 'approved', ''), false)
  await clients.update(id, { days: 0 }); assert.equal((await clients.byId(id))!.closed, true)
  await clients.update(id, { days: 30 }); assert.equal((await clients.byId(id))!.closed, false)
  await clients.update(id, { days: null }); assert.equal((await clients.byId(id))!.closes, null)
  await clients.remove('item', item); assert.equal((await clients.byId(id))!.jobs[0]!.results[0]!.item, null, 'finished pictures outlive their flat lay')
  await clients.remove('client', id); await clients.remove('client', other)
  const due = (await store.dueImages()).sort(); assert.deepEqual(due, ['c1', 'c2', 'c3']); await store.cleared(due)
})
test('a customer signs in however they type their number, and only sees their own work', async () => {
  assert.deepEqual(['0502243708', '+233 50 224 3708', '00233 502243708', ' Ama@Shop.COM ', 'ama', '12345', '@'].map(accounts.reach), ['+233502243708', '+233502243708', '+233502243708', 'ama@shop.com', '', '', ''])
  const a = (await accounts.add('Ama', '+233500000001', 'long enough'))!, b = (await accounts.add('Kojo', 'k@b.co', 'something else'))!
  assert.equal(await accounts.add('Copy', '+233500000001', 'long enough'), null)
  assert.doesNotMatch(a.pass, /long/)
  assert.deepEqual([await accounts.right('long enough', a.pass), await accounts.right('long enougH', a.pass), await accounts.right('long enough', b.pass), await accounts.right('x', undefined)], [true, false, false, false])
  const one = await clients.add('Ama', ''), two = await clients.add('Ama, older'), his = await clients.add('Kojo')
  assert.deepEqual([await accounts.give(one, a.id), await accounts.give(two, a.id), await accounts.give(his, b.id), await accounts.give(one, b.id)], [true, true, true, false], 'work that has an owner stays with them')
  const job = await clients.addJob(one, 'Dresses', { message: 'Soft light', models: ['Esi'] })
  await store.expect(['a1', 'a2'])
  await clients.addItem(job, 'Product 1', work('a1'), 'jpg')
  await clients.addResult(job, null, 'Done', 'png', work('a2'))
  const see = async (x: typeof a) => pages.accountOf(x, await clients.byAccount(x.id))
  const seen = await see(a)
  assert.deepEqual([seen.jobs.length, seen.jobs[0]!.waiting, seen.jobs[0]!.message, seen.jobs[0]!.models, seen.jobs[0]!.results], [1, true, 'Soft light', ['Esi'], []])
  assert.equal((await see(b)).jobs.length, 0)
  const html = pages.account(seen, 'in', { models: [], settings: await store.getSettings() }, 'http://x', { js: 'a.js', css: [] })
  assert.doesNotMatch(html, new RegExp(`${a.pass}|a2-|originals`)); assert.match(html, /noindex/)
  await clients.updateJob(job, { stage: 'making' }); assert.equal((await see(a)).jobs[0]!.waiting, false)
  await clients.write(one, false, 'Started'); await clients.write(one, true, 'Thanks'); await clients.write(his, false, 'Hello')
  assert.deepEqual([await clients.unread(a.id), await clients.unread(b.id)], [1, 1])
  await clients.readNotes([one, two], false)
  assert.deepEqual([await clients.unread(a.id), await clients.unread(b.id), (await see(a)).notes.map(n => n.seen)], [0, 1, [true, false]])
  // A new-password link works once, and changes what every sign-in is signed with.
  await accounts.askReset('+233500000001'); assert.ok((await clients.byId(one))!.account!.asked)
  const old = (await accounts.startReset(a.id))!, token = (await accounts.startReset(a.id))!
  assert.equal(await accounts.byReset(old), null, 'a newer link replaces the older one'); assert.equal(await accounts.finishReset('', 'whatever 1'), null)
  assert.notEqual((await accounts.finishReset(token, 'brand new one'))!.pass, a.pass)
  assert.equal(await accounts.finishReset(token, 'again and again'), null); assert.equal((await clients.byId(one))!.account!.asked, null)
  await clients.remove('client', one); assert.ok(await accounts.byId(a.id), 'still has other work')
  await clients.remove('client', two); assert.equal(await accounts.byId(a.id), null)
  await accounts.remove(b.id); assert.equal((await clients.byId(his))!.account, null, 'the work outlives the account'); await clients.remove('client', his)
  const due = (await store.dueImages()).sort(); assert.deepEqual(due, ['a1', 'a2']); await store.cleared(due)
})
test('finished pictures find their flat lay by name', () => {
  const items = [{ id: 1, name: 'Dress' }, { id: 2, name: 'Dress 1' }, { id: 3, name: 'Kente shirt' }]
  assert.deepEqual(['Dress 1 on Esi', 'dress_12', 'KENTE-SHIRT', 'Shirt', 'Dresses'].map(n => clients.match(n, items)), [2, 1, 3, null, null])
})
test('big jobs are split into downloads Cloudinary can pack', () => {
  const p = (...mb: number[]) => clients.parts(mb.map(m => ({ bytes: m * 1e6 }))).map(x => x.length)
  assert.deepEqual([p(), p(5), p(50, 40, 1), p(...Array(81).fill(1))], [[], [1], [2, 1], [80, 1]])
})
test('the preview mark changes the figure but not what surrounds it', async () => {
  const { files } = await images.prepare(await sharp(await figure(60)).resize({ height: 1500 }).png().toBuffer())
  const marked = await images.mark(files[0]!.data); assert.deepEqual(marked.map(m => m.size), [1800, 700])
  const meta = await sharp(marked[0]!.data).metadata(); assert.ok(meta.hasAlpha && meta.height <= 1200)
  const { max } = (await sharp(marked[0]!.data).stats()).channels[0]!; assert.ok(max > 60, 'something is drawn on the black figure')
})
test('sign-in tries are counted per visitor', async () => {
  assert.deepEqual([await store.countTry('a'), await store.countTry('a'), await store.countTry('b')], [1, 2, 1])
  await store.forgetTries('a')
  assert.equal(await store.countTry('a'), 1)
})
test('the signing secret is made once and never sent out', async () => {
  const s = await store.secret()
  assert.equal(await store.secret(), s)
  assert.doesNotMatch(JSON.stringify(await store.getSettings()), new RegExp(s))
})
test('Cloudinary requests are signed the way its guide shows', () => {
  const { sign, parseAccount } = cloud
  assert.equal(sign({ timestamp: '1315060510', public_id: 'sample_image' }, 'abcd'), 'b4ad47fb4e25c7bf5f92a20089f9db59bc302313')
  assert.deepEqual(parseAccount('CLOUDINARY_URL=cloudinary://123:abc@my-cloud'), { key: '123', secret: 'abc', name: 'my-cloud' })
  assert.deepEqual(parseAccount('cloudinary://<123>:<abc>@my-cloud'), { key: '123', secret: 'abc', name: 'my-cloud' })
  assert.equal(parseAccount('cloudinary://<your_api_key>:<your_api_secret>@x'), null)
})
test('Vercel sends the same protection headers as the server', async () => {
  const read = (f: string) => readFile(new URL(`../${f}`, import.meta.url), 'utf8')
  const rule = /'Content-Security-Policy': `([^`]+)`/.exec(await read('src/server.ts'))![1]!.replace('${cloud.HOST}', cloud.HOST).replace('${cloud.API}', cloud.API)
  const sent = JSON.parse(await read('vercel.json')).headers[0].headers
  assert.equal(sent.find((h: { key: string }) => h.key === 'Content-Security-Policy').value, rule)
})
test('the terms name the business and rule out AI training and business use', () => {
  const html = pages.terms({ siteName: 'A & B', tagline: '', email: '', whatsapp: '', instagram: '' }, 'https://x.test')
  for (const t of ['A &#38; B', 'train, test, fine-tune', 'written permission', 'laws of Ghana']) assert.ok(html.includes(t), t)
})
