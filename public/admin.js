const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
let state = { models: [], products: [], posts: [], links: [], enquiries: [], settings: {} }
let current = null

function say(text, bad = false) {
  $('status').textContent = text
  $('status').classList.toggle('bad', bad)
}
function signIn() { $('app').hidden = true; $('login').hidden = false; $('password').focus() }

async function api(method, url, body) {
  const res = await fetch('/api' + url, {
    method, headers: { 'x-admin': '1', ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body),
  }).catch(() => { throw Object.assign(new Error('Could not reach the server.'), { offline: true }) })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401 && url !== '/login') signIn()
  if (!res.ok) throw new Error(data.error || 'That did not work.')
  if (data.models) state = data
  return data
}
/** The same, but it waits out a short break in the connection, such as a server restart. */
async function steady(...request) {
  for (let tries = 1; ; tries++) try { return await api(...request) } catch (e) {
    if (!e.offline || tries > 5) throw e
    await new Promise(r => setTimeout(r, 1500))
  }
}
/** Runs a change and reports how it went. Returns the response, or null if it failed. */
async function run(fn, done = 'Saved') {
  say('Saving')
  try { const r = await fn(); say(done); return r } catch (e) { say(e.message, true); return null }
}
/** Which half of the admin is showing. */
let tab = 'models', product = null
const model = () => state.models.find(m => m.id === current)
const image = (i, size = 700) => `<img src="${state.media}${i.key}-${size}.webp" alt="" class="${i.cutout ? '' : 'photo'}" draggable="false">`

function list() {
  $('site').textContent = state.settings.siteName
  $('list').innerHTML = state.models.map((m, i) => `<li draggable="true" data-id="${m.id}" class="${m.id === current ? 'now' : ''}">
<button class="open" ${m.id === current ? 'aria-current="true"' : ''}><span class="chip">${m.images[0] ? image(m.images[0]) : ''}</span><span><b>${esc(m.name)}</b><small>${m.published ? 'On the site' : 'Hidden'}</small></span></button>
<button class="move" data-move="-1" aria-label="Move ${esc(m.name)} earlier" ${i ? '' : 'disabled'}>↑</button>
<button class="move" data-move="1" aria-label="Move ${esc(m.name)} later" ${i < state.models.length - 1 ? '' : 'disabled'}>↓</button></li>`).join('')
}

function live() {
  const m = model(), box = document.querySelector('.live')
  if (!m || !box) return
  box.innerHTML = `<button class="solid" id="publish">${m.published ? 'Hide from site' : 'Put on site'}</button>${m.published ? `<a href="/m/${esc(m.slug)}" target="_blank">Open their page</a>` : '<span>Hidden. Only you can see this model.</span>'}`
  $('publish').onclick = () => save({ published: !m.published }, m.published ? 'Hidden from the site' : 'On the site')
}
async function save(patch, done) {
  const id = current
  await run(() => api('PATCH', `/models/${id}`, patch), done)
  list(); live()
}

const KINDS = {
  pose: { title: 'Poses', hint: 'These come first on the model\'s page. The very first one stands in the line-up.', add: 'Add poses', other: 'outfit', move: 'Move to outfits', name: 'Pose name' },
  outfit: { title: 'Outfits', hint: 'Shown under the poses, so visitors can see the model in different clothes.', add: 'Add outfits', other: 'pose', move: 'Move to poses', name: 'Outfit name' },
}
function shelf(m, kind) {
  const k = KINDS[kind], own = m.images.filter(i => i.kind === kind)
  return `<section class="shelf" data-kind="${kind}"><h2>${k.title}</h2><p class="hint">${k.hint} Drop images here, as many as you like.</p>
<ul class="shots">${own.map((i, n) => `<li data-image="${i.id}"><span class="chip" draggable="true" title="Drag to change the order">${image(i)}</span><input aria-label="${k.name}" placeholder="${k.name}" maxlength="40" value="${esc(i.label)}"><div class="shot-actions">${n ? '<button data-first>Put first</button>' : ''}<button data-swap>${k.move}</button><button class="danger" data-remove>Delete</button></div></li>`).join('')}</ul>
<label class="pick"><input type="file" data-more accept="image/png,image/webp,image/jpeg" multiple>${k.add}</label></section>`
}
/** Puts an image in a section, before another image or at the end. */
async function place(id, kind, before = null) {
  const m = model(), ids = k => m.images.filter(i => i.kind === k && i.id !== id).map(i => i.id)
  const next = { pose: ids('pose'), outfit: ids('outfit') }, at = next[kind].indexOf(before)
  next[kind].splice(at < 0 ? next[kind].length : at, 0, id)
  await run(() => api('PUT', `/models/${m.id}/images`, next)); render()
}

function editor() {
  const m = model()
  if (!m) { $('editor').innerHTML = `<p class="none">${state.models.length ? 'Choose a model to edit.' : 'Drop an image to add your first model.'}</p>`; return }
  const first = m.images[0]
  const groups = [...new Set(['Women', 'Men', ...state.models.map(x => x.category)].filter(Boolean))]
  $('editor').innerHTML = `<div class="preview">${first ? image(first, 1800) : ''}</div>
<div class="fields">
<div class="live row"></div>
<label>Name<input id="f-name" maxlength="40" value="${esc(m.name)}"></label>
${shelf(m, 'pose')}
${shelf(m, 'outfit')}
${first && first.h < 1400 ? `<p class="warn">The first image is ${first.h} px tall from head to toe, so it will look soft on large screens. Aim for 1,800 px or more.</p>` : ''}
${m.images.some(i => !i.cutout) ? '<p class="warn">An image here has no transparent background, so its backdrop will show on the site. A transparent PNG looks best.</p>' : ''}
<h2>Details</h2>
<div class="pair"><label>Group<input id="f-category" maxlength="30" list="groups" value="${esc(m.category)}"></label>
<label>Height in cm<input id="f-height" type="number" min="50" max="230" value="${esc(m.height)}"></label></div>
<div class="pair"><label>Clothing size<input id="f-size" maxlength="60" placeholder="M, or UK 10" value="${esc(m.size)}"></label>
<label>Age look<input id="f-age" maxlength="60" placeholder="20s" value="${esc(m.age)}"></label></div>
<div class="pair"><label>Hair<input id="f-hair" maxlength="60" value="${esc(m.hair)}"></label>
<label>Best for<input id="f-suits" maxlength="60" placeholder="Streetwear, tailoring" value="${esc(m.suits)}"></label></div>
<p class="hint">Anything left empty stays off the site.</p>
<datalist id="groups">${groups.map(g => `<option value="${esc(g)}">`).join('')}</datalist>
<label>About this model<textarea id="f-note" rows="3" maxlength="400">${esc(m.note)}</textarea></label>
<div><button class="danger" id="delete">Delete ${esc(m.name)}</button></div>
</div>`
  live()
  for (const k of ['name', 'category', 'height', 'size', 'age', 'hair', 'suits', 'note']) $('f-' + k).onchange = e => save({ [k]: e.target.value })
  for (const box of document.querySelectorAll('.shelf'))
    box.querySelector('[data-more]').onchange = e => sendTo(m.id, box.dataset.kind, e.target.files)
  $('delete').onclick = async () => {
    if (!await sure(`Delete ${m.name} and all their images? This can't be undone.`)) return
    if (await run(() => api('DELETE', `/models/${m.id}`), 'Deleted')) current = null
    render()
  }
  for (const li of document.querySelectorAll('[data-image]')) {
    const id = +li.dataset.image
    li.querySelector('input').onchange = e => run(() => api('PATCH', `/images/${id}`, { label: e.target.value }))
    li.querySelector('[data-remove]').onclick = async () => {
      if (await sure("Delete this image? This can't be undone.")) { await run(() => api('DELETE', `/images/${id}`), 'Deleted'); render() }
    }
    const kind = li.closest('.shelf').dataset.kind, top = li.querySelector('[data-first]')
    if (top) top.onclick = () => place(id, kind, m.images.find(i => i.kind === kind).id)
    li.querySelector('[data-swap]').onclick = () => place(id, KINDS[kind].other)
  }
}
const render = () => { list(); editor(); productList(); productEditor(); postList(); linkList(); enquiryList() }

function sure(question, yes = 'Delete') {
  $('question').textContent = question
  $('yes').textContent = yes
  const d = $('confirm')
  d.returnValue = 'no'
  d.showModal()
  return new Promise(r => d.addEventListener('close', () => r(d.returnValue === 'yes'), { once: true }))
}

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
/** "Ken 02.png" and "ken_3.png" are both Ken. */
const personIn = file => file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').replace(/[\s(]*\d+[\s)]*$/, '').trim() || 'New model'
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Works out which images belong together, asking when there is more than one way to read them. */
async function addModels(fileList) {
  const files = [...fileList].sort(byName), groups = new Map()
  if (!files.length) return
  files.forEach((f, i) => {
    const name = personIn(f), key = name.toLowerCase()
    if (!groups.has(key)) groups.set(key, { name, id: state.models.find(m => m.name.toLowerCase() === key)?.id ?? null, files: [] })
    groups.get(key).files.push(i)
  })
  const sorted = [...groups.values()], known = sorted.some(g => g.id)
  let how = 'each'
  if (files.length > 1 || known) {
    const d = $('sort')
    $('sort-title').textContent = `Add ${count(files.length, 'image')}`
    $('by-name').hidden = !known && sorted.length === files.length
    $('by-name-list').innerHTML = sorted.map(g => `<li><b>${esc(g.id ? state.models.find(m => m.id === g.id).name : g.name)}</b> ${g.id ? `gets ${g.files.length} more` : `new, ${count(g.files.length, 'image')}`}</li>`).join('')
    $('one').hidden = files.length < 2
    $('one-text').textContent = `${count(files.length, 'image')} on one new model`
    $('each-text').textContent = count(files.length, 'new model')
    d.returnValue = ''
    d.showModal()
    how = await new Promise(r => d.addEventListener('close', () => r(d.returnValue), { once: true }))
  }
  if (how === 'name') await send(files, sorted)
  if (how === 'one') await send(files, [{ name: personIn(files[0]), id: null, files: files.map((_, i) => i) }])
  if (how === 'each') await send(files, files.map((f, i) => ({ name: f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim(), id: null, files: [i] })))
}

const sendTo = (id, kind, fileList) => {
  const files = [...fileList].sort(byName)
  return send(files, [{ id, kind, files: files.map((_, i) => i) }])
}
/** Runs a job for each item, a few at a time. */
async function each(items, job, limit = 4) {
  const queue = [...items]
  await Promise.all(Array.from({ length: limit }, async () => { while (queue.length) await job(queue.shift()) }))
}
const BIGGEST = 10 * 1024 * 1024
/** Sends the original straight to Cloudinary, where only the server can read it. */
async function toCloud(file, ticket) {
  if (file.size > BIGGEST) throw new Error('is over 10 MB, the most Cloudinary takes.')
  const form = new FormData()
  for (const [k, v] of Object.entries(ticket.fields)) form.append(k, v)
  form.append('file', file)
  const res = await fetch(ticket.url, { method: 'POST', body: form }).catch(() => { throw new Error('could not be sent. Check your connection.') })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(/format|invalid image/i.test(data.error?.message) ? 'is not an image this site can read. Use PNG, WebP or JPG.' : data.error?.message || 'could not be sent.')
  return data.format
}
let sending = false
addEventListener('beforeunload', e => { if (sending) e.preventDefault() })
/** Uploads files into groups, one per model. A file that can't be used is named, and the rest carry on. */
async function send(files, groups) {
  if (!files.length) return
  if (sending) { say('Wait for the last images to finish.', true); return }
  sending = true
  const problems = [], arrived = new Map(), first = []
  let done = 0, added = 0
  const step = () => say(`Adding images: ${Math.round(done / files.length / 2 * 100)}%`)
  const attempt = async (i, job) => { try { await job(); return true } catch (e) { problems.push(`${files[i].name} ${e.message}`); return false } finally { done++; step() } }
  try {
    step()
    const { tickets } = await steady('POST', '/uploads', { count: files.length })
    if (groups === 'products') {
      await each(files.keys(), i => attempt(i, async () => {
        const format = await toCloud(files[i], tickets[i])
        done++
        const r = await steady('POST', '/products', { key: tickets[i].key, format, name: files[i].name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() })
        added++
        first.push(r.added)
      }))
      groups = []
    } else if (groups === 'posts') {
      await each(files.keys(), i => attempt(i, async () => {
        const format = await toCloud(files[i], tickets[i])
        done++
        await steady('POST', '/posts', { key: tickets[i].key, format })
        added++
      }))
      groups = []
    } else await each(files.keys(), async i => { await attempt(i, async () => arrived.set(i, await toCloud(files[i], tickets[i]))) })
    for (const g of groups) {
      const ready = g.files.filter(i => arrived.has(i))
      if (!ready.length) continue
      const known = state.models.find(m => m.id === g.id)
      const id = known?.id ?? (await api('POST', '/models', { name: g.name })).added
      // Someone new starts with poses; extra images for someone already here are most likely outfits.
      const kind = g.kind ?? (known?.images.length ? 'outfit' : 'pose'), before = added
      await each(ready, async i => { if (await attempt(i, () => steady('POST', `/models/${id}/images`, { key: tickets[i].key, format: arrived.get(i), kind }))) added++ })
      if (added > before) first.push(id)
      else if (!known) await api('DELETE', `/models/${id}`)
    }
  } catch (e) { problems.push(e.message) }
  sending = false
  await api('GET', '/state').catch(() => {})
  if (tab === 'posts') {} else if (tab === 'products') { if (first.length) product = state.products.find(p => first.includes(p.id))?.id ?? product }
  else if (first.length && !groups.some(g => g.id === current)) current = first[0]
  if (problems.length) say(`${added ? `Added ${count(added, 'image')}. ` : ''}${problems.join(' ')}`, true)
  else say(`Added ${count(added, 'image')}`)
  render()
}
$('new-model').onclick = async () => {
  const r = await run(() => api('POST', '/models', {}), 'New model added')
  if (!r) return
  current = r.added
  render()
  $('editor').scrollIntoView({ block: 'nearest' })
  $('f-name').select()
}
$('new-files').onchange = async e => { await addModels(e.target.files); e.target.value = '' }
$('new-flats').onchange = async e => { await send([...e.target.files].sort(byName), 'products'); e.target.value = '' }

// Products: a flat lay, and the model images wearing it.
const flatImage = (p, size = 700) => `<img src="${state.media}${p.key}-${size}.webp" alt="" class="${p.cutout ? '' : 'photo'}" draggable="false">`
function productList() {
  $('product-list').innerHTML = state.products.map((p, i) => `<li data-id="${p.id}" class="${p.id === product ? 'now' : ''}">
<button class="open" ${p.id === product ? 'aria-current="true"' : ''}><span class="chip flatlay">${flatImage(p)}</span><span><b>${esc(p.name)}</b><small>${p.published ? 'In the store' : 'Hidden'}, ${count(p.looks.length, 'model image')}</small></span></button>
<button class="move" data-move="-1" aria-label="Move ${esc(p.name)} earlier" ${i ? '' : 'disabled'}>↑</button>
<button class="move" data-move="1" aria-label="Move ${esc(p.name)} later" ${i < state.products.length - 1 ? '' : 'disabled'}>↓</button></li>`).join('')
}
const wearer = (m, i, on) => `<button data-look="${i.id}" aria-pressed="${on}" title="${esc(m.name)}" aria-label="${esc(m.name)}${i.label ? `, ${esc(i.label)}` : ''}"><img loading="lazy" src="${state.media}${i.key}-700.webp" alt="" class="${i.cutout ? '' : 'photo'}" style="--cx:${-i.cx * 100}%"></button>`
function productEditor() {
  const p = state.products.find(x => x.id === product), box = $('product-editor')
  if (!p) { box.innerHTML = `<p class="none">${state.products.length ? 'Choose a product to edit.' : 'Drop your flat lays on the left to add your first products.'}</p>`; return }
  const all = state.models.flatMap(m => m.images.map(i => ({ m, i }))), worn = p.looks.map(id => all.find(x => x.i.id === id)).filter(Boolean)
  box.innerHTML = `<div class="preview flatlay">${flatImage(p, 1800)}</div>
<div class="fields">
<div class="row live"><button class="solid" id="p-publish">${p.published ? 'Take off the store' : 'Put in the store'}</button>${p.published ? `<a href="/store/${esc(p.slug)}" target="_blank">Open its page</a>` : `<span>${worn.length ? 'Hidden. Only you can see it.' : 'Choose who wears it below, then put it in the store.'}</span>`}</div>
<label>Name<input id="p-name" maxlength="60" value="${esc(p.name)}"></label>
<div class="pair"><label>Price<input id="p-price" maxlength="20" placeholder="GH₵ 350" value="${esc(p.price)}"></label>
<label>Sizes<input id="p-sizes" maxlength="80" placeholder="S, M, L, XL" value="${esc(p.sizes)}"></label></div>
<label>About it<textarea id="p-note" rows="2" maxlength="400">${esc(p.note)}</textarea></label>
<section><h2>Worn by</h2><p class="hint">${worn.length ? 'The first one is the photo in the store. Press another to put it first.' : 'Nobody yet. Tick every image below where a model is wearing this piece.'}</p>
<div class="wearers" id="chosen">${worn.map(({ m, i }, n) => wearer(m, i, !n)).join('')}</div></section>
<section id="pool"><h2>Choose who wears it</h2><p class="hint">Press an image to tick it, and again to untick it.</p>
${state.models.filter(m => m.images.length).map(m => `<h3>${esc(m.name)}${m.published ? '' : ' (hidden, so not shown in the store)'}</h3><div class="wearers">${[...m.images].sort((a, b) => (a.kind === 'pose') - (b.kind === 'pose')).map(i => wearer(m, i, p.looks.includes(i.id))).join('')}</div>`).join('')}</section>
<div class="row"><label class="pick"><input type="file" id="p-flat" accept="image/png,image/webp,image/jpeg">Replace the flat lay</label><button class="danger" id="p-delete">Delete ${esc(p.name)}</button></div>
</div>`
  const change = async (fn, done) => { const y = scrollY; await run(fn, done); productList(); productEditor(); scrollTo(0, y) }
  for (const k of ['name', 'price', 'sizes', 'note']) $('p-' + k).onchange = async e => { await run(() => api('PATCH', `/products/${p.id}`, { [k]: e.target.value })); productList() }
  $('p-publish').onclick = () => change(() => api('PATCH', `/products/${p.id}`, { published: !p.published }), p.published ? 'Off the store' : 'In the store')
  const looks = ids => change(() => api('PUT', `/products/${p.id}/looks`, { ids }))
  $('chosen').onclick = e => { const id = +e.target.closest('[data-look]')?.dataset.look; if (id && id !== p.looks[0]) looks([id, ...p.looks.filter(x => x !== id)]) }
  $('pool').onclick = e => { const id = +e.target.closest('[data-look]')?.dataset.look; if (id) looks(p.looks.includes(id) ? p.looks.filter(x => x !== id) : [...p.looks, id]) }
  $('p-flat').onchange = async e => {
    const file = e.target.files[0]
    if (!file) return
    await change(async () => {
      const { tickets: [t] } = await api('POST', '/uploads', { count: 1 })
      await api('PUT', `/products/${p.id}/flat`, { key: t.key, format: await toCloud(file, t) })
      await api('GET', '/state')
    }, 'Flat lay replaced')
  }
  $('p-delete').onclick = async () => {
    if (!await sure(`Delete ${p.name} and its flat lay? The model images stay. This can't be undone.`)) return
    if (await run(() => api('DELETE', `/products/${p.id}`), 'Deleted')) product = null
    render()
  }
}
$('product-list').addEventListener('click', async e => {
  const id = +e.target.closest('li')?.dataset.id, move = e.target.closest('[data-move]')
  if (!id) return
  if (!move) { if (e.target.closest('.open')) { product = id; productList(); productEditor() } return }
  const ids = state.products.map(p => p.id), i = ids.indexOf(id), j = i + +move.dataset.move
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  await run(() => api('PUT', '/order/products', { ids })); productList()
})
// The feed: pictures made for it come first, then one post for each store product.
function postList() {
  const live = state.products.filter(p => p.published).length
  $('post-hint').textContent = `${state.posts.length ? 'These come first in the feed, in this order.' : 'Nothing here yet.'} Your ${count(live, 'store product')} ${live === 1 ? 'is' : 'are'} in the feed already.`
  $('post-list').innerHTML = state.posts.map((p, i) => `<li data-post="${p.id}"><span class="chip">${image(p)}</span><textarea rows="2" aria-label="Caption" placeholder="Caption" maxlength="200">${esc(p.caption)}</textarea>
<div class="row"><button data-move="-1" aria-label="Move earlier" ${i ? '' : 'disabled'}>←</button><button data-move="1" aria-label="Move later" ${i < state.posts.length - 1 ? '' : 'disabled'}>→</button><button class="danger" data-remove>Delete</button></div></li>`).join('')
}
$('post-list').onchange = e => run(() => api('PATCH', `/posts/${e.target.closest('[data-post]').dataset.post}`, { caption: e.target.value }))
$('post-list').onclick = async e => {
  const id = +e.target.closest('[data-post]')?.dataset.post, move = e.target.closest('[data-move]')
  if (move) {
    const ids = state.posts.map(p => p.id), i = ids.indexOf(id), j = i + +move.dataset.move
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    await run(() => api('PUT', '/order/posts', { ids }))
  } else if (e.target.closest('[data-remove]') && await sure("Delete this picture from the feed? This can't be undone.")) await run(() => api('DELETE', `/posts/${id}`), 'Deleted')
  else return
  postList()
}
$('new-posts').onchange = async e => { await send([...e.target.files].sort(byName), 'posts'); e.target.value = '' }
// Links made for one brand each.
const PAGE = { models: 'Models', store: 'Store', feed: 'Feed', lookbook: 'Lookbook' }
const when = t => new Date(t).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const address = l => `${location.origin}/for/${l.code}`
function linkList() {
  $('link-local').hidden = !/^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)
  $('link-list').innerHTML = state.links.map(l => {
    const saw = l.pages.filter(p => PAGE[p]).map(p => PAGE[p]), sent = state.enquiries.some(e => e.via === l.code)
    const hello = `Hi ${l.brand}, I made this for you, to show how your products could look on our models: ${address(l)}`
    return `<li data-link="${l.id}"><div><b>${esc(l.brand)}</b><a href="${esc(address(l))}" target="_blank">${esc(address(l).replace(/^https?:\/\//, ''))}</a>
<p>${l.opens || l.last ? `Opened ${l.opens > 1 ? `${l.opens} times` : 'once'}, last ${esc(when(l.last))}.${saw.length ? ` Looked at: ${saw.join(', ')}.` : ''}` : `Not opened yet. Made ${esc(when(l.at))}.`}${sent ? ' <strong>Sent you their products.</strong>' : ''}</p></div>
<div class="row"><button class="solid" data-copy>Copy link</button><a href="https://wa.me/?text=${esc(encodeURIComponent(hello))}" target="_blank" rel="noopener">Send on WhatsApp</a><button class="danger" data-delete>Delete</button></div></li>`
  }).join('')
}
$('new-link').onsubmit = async e => {
  e.preventDefault()
  if (await run(() => api('POST', '/links', { brand: $('link-brand').value }), 'Link made')) $('link-brand').value = ''
  linkList()
}
$('link-list').onclick = async e => {
  const l = state.links.find(x => x.id === +e.target.closest('[data-link]')?.dataset.link)
  if (!l) return
  if (e.target.closest('[data-copy]')) {
    try { await navigator.clipboard.writeText(address(l)); say('Link copied') } catch { prompt('Copy this link', address(l)) }
  } else if (e.target.closest('[data-delete]') && await sure(`Delete the link for ${l.brand}? It will stop working for them.`)) {
    await run(() => api('DELETE', `/links/${l.id}`), 'Deleted')
    linkList()
  }
}
function openTab(name) {
  tab = name
  for (const t of ['models', 'products', 'posts', 'links', 'enquiries']) { $(t).hidden = t !== name; $('tab-' + t).setAttribute('aria-pressed', t === name) }
  if (name === 'enquiries' || name === 'links') refresh()
  if (name === 'posts') postList()
  if (name === 'products') { product ??= state.products[0]?.id ?? null; productList(); productEditor() }
}
$('tab-models').onclick = () => openTab('models')
$('tab-products').onclick = () => openTab('products')
$('tab-posts').onclick = () => openTab('posts')
$('tab-links').onclick = () => openTab('links')
$('tab-enquiries').onclick = () => openTab('enquiries')

// Enquiries: what visitors sent from the site.
/** Opens a reply in WhatsApp, email or the phone, depending on what they left. */
function replyTo(e) {
  const hello = `Hi ${e.brand}, thank you for sending your products.`
  if (e.contact.includes('@')) return { href: `mailto:${encodeURIComponent(e.contact).replace('%40', '@')}?subject=${encodeURIComponent('Your products on our models')}&body=${encodeURIComponent(hello)}`, label: 'Reply by email' }
  const digits = e.contact.replace(/\D/g, '').replace(/^00/, '')
  // Without a country code WhatsApp can't find them, but a phone call still works.
  return digits.startsWith('0') ? { href: `tel:${digits}`, label: 'Call' } : { href: `https://wa.me/${digits}?text=${encodeURIComponent(hello)}`, label: 'Reply on WhatsApp' }
}
const via = e => { const l = state.links.find(l => l.code === e.via); return l ? `<p><b>Came from:</b> the link you made for ${esc(l.brand)}</p>` : '' }
function enquiryList() {
  const waiting = state.enquiries.filter(e => !e.done).length
  $('tab-enquiries').textContent = waiting ? `Enquiries (${waiting})` : 'Enquiries'
  document.title = waiting ? `(${waiting}) Admin` : 'Admin'
  $('enquiries').innerHTML = state.enquiries.map(e => {
    const reply = replyTo(e)
    return `<article data-enquiry="${e.id}" class="${e.done ? 'done' : ''}"><div class="who"><h2>${esc(e.brand)}</h2><p>${esc(e.contact)}</p><p>${esc(new Date(e.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</p></div>
<div class="what">${via(e)}${e.models.length ? `<p><b>Models:</b> ${esc(e.models.join(', '))}</p>` : '<p>No model chosen</p>'}${e.liked.length ? `<p><b>Liked:</b> ${esc(e.liked.join(', '))}</p>` : ''}${e.message ? `<p class="said">${esc(e.message)}</p>` : ''}
${e.files.length ? `<div class="sent">${e.files.map((url, n) => `<a href="${esc(url)}" target="_blank" rel="noopener" title="Open picture ${n + 1}"><img src="${esc(url)}" alt="Product picture ${n + 1}" loading="lazy"></a>`).join('')}</div>` : '<p>No pictures sent</p>'}
<div class="row"><a class="solid" href="${esc(reply.href)}" target="_blank" rel="noopener">${reply.label}</a><button data-done>${e.done ? 'Move back to new' : 'Mark as done'}</button><button class="danger" data-delete>Delete</button></div></div></article>`
  }).join('') || '<p class="none">Nothing yet. When someone presses “Send your product” or “Use this model” on your site, it lands here.</p>'
}
$('enquiries').onclick = async e => {
  const id = +e.target.closest('[data-enquiry]')?.dataset.enquiry, it = state.enquiries.find(x => x.id === id)
  if (!it) return
  if (e.target.closest('[data-done]')) await run(() => api('PATCH', `/enquiries/${id}`, { done: !it.done }), it.done ? 'Moved back' : 'Marked as done')
  else if (e.target.closest('[data-delete]') && await sure(`Delete the enquiry from ${it.brand}, with its pictures? This can't be undone.`)) await run(() => api('DELETE', `/enquiries/${id}`), 'Deleted')
  else return
  enquiryList()
}
/** Looks for new enquiries without touching what is being edited. */
async function refresh() {
  if ($('app').hidden || sending) return
  const res = await fetch('/api/state').catch(() => null)
  if (!res?.ok) return
  const now = await res.json()
  state.enquiries = now.enquiries
  state.links = now.links
  enquiryList()
  linkList()
}
setInterval(() => { if (!document.hidden) refresh() }, 60_000)

// Files dropped on a section go there. Elsewhere on the open model they fill the first empty section, or outfits.
function target(e) {
  const m = model(), over = e.target.closest?.('.shelf')
  if (!m || !e.target.closest?.('#editor')) return null
  return over?.dataset.kind ?? (m.images.some(i => i.kind === 'pose') ? 'outfit' : 'pose')
}
const unmark = () => { for (const el of document.querySelectorAll('.drop.over,.shelf.over')) el.classList.remove('over') }
const mark = e => { const kind = target(e); unmark(); (tab === 'products' ? $('flat-drop') : tab === 'posts' ? $('post-drop') : kind ? document.querySelector(`.shelf[data-kind=${kind}]`) : $('drop')).classList.add('over') }
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); mark(e) } })
addEventListener('dragleave', e => { if (!e.relatedTarget) unmark() })
addEventListener('drop', e => {
  const kind = target(e)
  unmark()
  if (!e.dataTransfer.files.length) return
  e.preventDefault()
  if ($('app').hidden || document.querySelector('dialog[open]')) return
  if (tab === 'enquiries' || tab === 'links') return
  if (tab === 'posts') send([...e.dataTransfer.files].sort(byName), 'posts')
  else if (tab === 'products') send([...e.dataTransfer.files].sort(byName), 'products')
  else if (kind) sendTo(current, kind, e.dataTransfer.files)
  else addModels(e.dataTransfer.files)
})

// Pictures can be dragged into any order, and from one section to the other.
let held = null
const spot = e => { const li = e.target.closest('[data-image]'); return li && +li.dataset.image !== held ? li : null }
const after = (e, li) => { const r = li.getBoundingClientRect(); return e.clientX > r.left + r.width / 2 }
const clear = () => { for (const el of $('editor').querySelectorAll('.before,.after,.over')) el.classList.remove('before', 'after', 'over') }
$('editor').addEventListener('dragstart', e => {
  const li = e.target.closest?.('.chip')?.closest('[data-image]')
  if (!li) return
  held = +li.dataset.image
  e.dataTransfer.effectAllowed = 'move'
  e.dataTransfer.setData('text/plain', '')
})
$('editor').addEventListener('dragover', e => {
  if (held === null) return
  clear()
  const box = e.target.closest('.shelf'), li = spot(e)
  if (!box) return
  e.preventDefault()
  if (li) li.classList.add(after(e, li) ? 'after' : 'before')
  else box.classList.add('over')
})
$('editor').addEventListener('dragend', () => { held = null; clear() })
$('editor').addEventListener('drop', e => {
  const box = e.target.closest('.shelf'), id = held
  if (id === null || !box) return
  e.preventDefault()
  held = null
  clear()
  if (+e.target.closest('[data-image]')?.dataset.image === id) return
  const li = spot(e), next = li && after(e, li) ? li.nextElementSibling : li
  // Dropping just before itself changes nothing.
  place(id, box.dataset.kind, next ? (+next.dataset.image === id ? +(next.nextElementSibling?.dataset.image ?? 0) : +next.dataset.image) : null)
})

async function order(ids) { await run(() => api('PUT', '/order/models', { ids })); list() }
$('list').addEventListener('click', e => {
  const id = +e.target.closest('li')?.dataset.id
  if (!id) return
  const move = e.target.closest('[data-move]')
  if (!move) { if (e.target.closest('.open')) { current = id; render() } return }
  const ids = state.models.map(m => m.id), i = ids.indexOf(id), j = i + +move.dataset.move
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  order(ids)
})
let dragged = null
$('list').addEventListener('dragstart', e => { dragged = +e.target.closest('li').dataset.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', '') })
$('list').addEventListener('dragover', e => {
  if (dragged === null) return
  e.preventDefault()
  const over = e.target.closest('li')
  for (const li of $('list').children) li.classList.toggle('over', li === over)
})
$('list').addEventListener('dragend', () => { dragged = null; for (const li of $('list').children) li.classList.remove('over') })
$('list').addEventListener('drop', e => {
  const to = +e.target.closest('li')?.dataset.id
  if (dragged === null || !to) return
  e.preventDefault()
  if (to === dragged) return
  const ids = state.models.map(m => m.id).filter(i => i !== dragged)
  ids.splice(ids.indexOf(to), 0, dragged)
  order(ids)
})

const settings = $('settings'), fields = settings.querySelector('form').elements
$('open-settings').onclick = async () => {
  await api('GET', '/state').catch(() => {})
  $('cloud').textContent = `${count(state.models.reduce((n, m) => n + m.images.length, 0), 'image')} on Cloudinary (${state.cloud}). Names and details are on Supabase.`
  for (const [k, v] of Object.entries(state.settings)) fields[k].value = v
  settings.returnValue = ''
  settings.showModal()
}
settings.addEventListener('close', async () => {
  if (settings.returnValue !== 'save') return
  await run(() => api('PUT', '/settings', Object.fromEntries(Object.keys(state.settings).map(k => [k, fields[k].value]))))
  list()
})
$('logout').onclick = async () => { await api('POST', '/logout'); signIn() }
async function start() {
  await api('GET', '/state')
  current ??= state.models[0]?.id ?? null
  $('login').hidden = true
  $('app').hidden = false
  product ??= state.products[0]?.id ?? null
  render()
}
$('login').onsubmit = async e => {
  e.preventDefault()
  $('login-error').textContent = ''
  try { await api('POST', '/login', { password: $('password').value }); $('password').value = ''; await start() } catch (err) { $('login-error').textContent = err.message }
}
start().catch(signIn)
