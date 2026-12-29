const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
let state = { models: [], products: [], posts: [], links: [], enquiries: [], clients: [], settings: {} }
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
const render = () => { list(); editor(); productList(); productEditor(); postList(); bookList(); pageSets(); linkList(); enquiryList(); clientList(); clientEditor() }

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
const fileTitle = f => f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim()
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
    if (groups.to) {
      const { to, item } = groups
      await each(files.keys(), i => attempt(i, async () => {
        const format = await toCloud(files[i], tickets[i])
        done++
        await steady('POST', to, { key: tickets[i].key, format, item, name: fileTitle(files[i]) })
        added++
      }))
      groups = []
    } else if (groups === 'products') {
      await each(files.keys(), i => attempt(i, async () => {
        const format = await toCloud(files[i], tickets[i])
        done++
        const r = await steady('POST', '/products', { key: tickets[i].key, format, name: fileTitle(files[i]) })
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
  if (tab === 'posts' || tab === 'clients') {} else if (tab === 'products') { if (first.length) product = state.products.find(p => first.includes(p.id))?.id ?? product }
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
  $('product-list').innerHTML = state.products.map((p, i) => `<li draggable="true" data-id="${p.id}" class="${p.id === product ? 'now' : ''}">
<button class="open" ${p.id === product ? 'aria-current="true"' : ''}><span class="chip flatlay">${flatImage(p)}</span><span><b>${esc(p.name)}</b><small>${esc(places(p))}, ${count(p.looks.length, 'model image')}</small></span></button>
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
<div class="row live"><div class="switches" role="group" aria-label="Show it in">${PLACES.map(([k, where, label]) => `<button data-place="${k}" aria-pressed="${isIn(p, where)}" ${worn.length ? '' : 'disabled'}>${label}</button>`).join('')}</div>${isIn(p, 'store') ? `<a href="/store/${esc(p.slug)}" target="_blank">Open its page</a>` : `<span>${worn.length ? places(p) === 'Hidden' ? 'Hidden. Press where it should show.' : '' : 'Choose who wears it below, then where it shows.'}</span>`}</div>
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
  for (const b of box.querySelectorAll('[data-place]')) b.onclick = () => change(() => api('PATCH', `/products/${p.id}`, { [b.dataset.place]: b.getAttribute('aria-pressed') !== 'true' }), 'Saved')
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
dragOrder($('product-list'), 'li[data-id]', async (id, before) => { await run(() => api('PUT', '/order/products', { ids: moved(state.products.map(p => p.id), +id, before && +before) })); productList() })
$('product-list').addEventListener('click', async e => {
  const id = +e.target.closest('li')?.dataset.id, move = e.target.closest('[data-move]')
  if (!id) return
  if (!move) { if (e.target.closest('.open')) { product = id; productList(); productEditor() } return }
  const ids = state.products.map(p => p.id), i = ids.indexOf(id), j = i + +move.dataset.move
  ;[ids[i], ids[j]] = [ids[j], ids[i]]
  await run(() => api('PUT', '/order/products', { ids })); productList()
})
// Where products show, and the wording of the three example pages.
const PLACES = [['published', 'store', 'Store'], ['in_feed', 'feed', 'Feed'], ['in_book', 'book', 'Lookbook']]
const isIn = (p, where) => where === 'store' ? p.published : (where === 'feed' ? p.in_feed : p.in_book) ?? p.published
const places = p => PLACES.filter(([, w]) => isIn(p, w)).map(x => x[2]).join(', ') || 'Hidden'
const PAGE_SETS = {
  store: { path: '/store', title: 'Store page', fields: [['storeLine', 'Line at the very top'], ['storeHint', 'Hint under the brand name']] },
  feed: { path: '/feed', title: 'Feed page', fields: [['feedLine', 'Line at the very top'], ['feedHint', 'Hint before they type their brand'], ['feedBio', 'Bio'], ['feedFollowers', 'Followers (example number)'], ['feedFollowing', 'Following (example number)'], ['feedEndTitle', 'Last post, heading'], ['feedEndText', 'Last post, text']] },
  book: { path: '/lookbook', title: 'Lookbook page', fields: [['bookLine', 'Line at the very top'], ['bookTitle', 'Name of the book'], ['bookHint', 'Hint under the brand name'], ['bookEndTitle', 'Last page, heading'], ['bookEndText', 'Last page, text']] },
}
function pageSets() {
  if (!state.words) return
  for (const [k, set] of Object.entries(PAGE_SETS)) {
    const box = $(`${k}-set`), on = state.words[`${k}On`] !== 'off', open = box.querySelector('details')?.open
    box.innerHTML = `<div class="row"><h2>${set.title}</h2><button data-on aria-pressed="${on}">${on ? 'Hide this page' : 'Show this page'}</button>${on ? `<a href="${set.path}" target="_blank">Open it</a>` : '<span class="warn">Hidden. Visitors can’t find or open it.</span>'}</div>
<details ${open ? 'open' : ''}><summary>Change the wording</summary><div class="words">${set.fields.map(([f, label]) => `<label>${label}<input data-word="${f}" maxlength="200" value="${esc(state.words[f] === state.usual[f] ? '' : state.words[f])}" placeholder="${esc(state.usual[f])}"></label>`).join('')}</div><p class="hint">Leave one empty to use the wording shown in grey. The note that these are examples always stays at the bottom of the page.</p></details>`
    box.querySelector('[data-on]').onclick = async () => { await run(() => api('PUT', '/words', { [`${k}On`]: on ? 'off' : 'on' }), on ? 'Page hidden' : 'Page showing'); pageSets() }
    box.querySelector('.words').onchange = e => run(() => api('PUT', '/words', { [e.target.dataset.word]: e.target.value }))
  }
}
/** The list with one item moved before another, or to the end. */
const moved = (ids, id, before) => { const rest = ids.filter(x => x !== id), at = before ? rest.indexOf(before) : -1; rest.splice(at < 0 ? rest.length : at, 0, id); return rest }
/** Lets the items in a box be dragged into another order. */
function dragOrder(box, item, done) {
  let held = null
  const over = e => { const el = e.target.closest(item); return el && el !== held ? el : null }, wipe = () => { for (const el of box.querySelectorAll('.before,.after')) el.classList.remove('before', 'after') }
  const past = (e, el) => { const r = el.getBoundingClientRect(); return r.width < 300 ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2 }
  box.addEventListener('dragstart', e => { if (e.target.closest('input,textarea,select')) return; held = e.target.closest(item); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', '') })
  box.addEventListener('dragover', e => { if (!held) return; e.preventDefault(); wipe(); const el = over(e); if (el) el.classList.add(past(e, el) ? 'after' : 'before') })
  box.addEventListener('dragend', () => { held = null; wipe() })
  box.addEventListener('drop', e => {
    const el = held && over(e), id = held?.dataset.id
    if (held) e.preventDefault()
    held = null; wipe()
    if (!el) return
    const next = past(e, el) ? el.nextElementSibling?.closest(item) : el
    if (next?.dataset.id !== id) done(id, next?.dataset.id)
  })
}
const shots = () => new Map(state.models.filter(m => m.published).flatMap(m => m.images.map(i => [i.id, { m, i }])))
const wornBy = (p, all = shots()) => p.looks.map(id => all.get(id)).filter(Boolean)
const mover = (n, of) => `<label class="spot">Place<input data-spot type="number" inputmode="numeric" min="1" max="${of}" value="${n}"></label>`
/** Products that could be on a page but aren't. */
function rest(box, where, page) {
  const all = shots(), out = state.products.filter(p => !isIn(p, where) && wornBy(p, all).length)
  $(box).innerHTML = out.length ? `<h2>Not in the ${page}</h2><p class="hint">Press one to add it.</p><div class="wearers">${out.map(p => `<button data-add="${p.id}" title="${esc(p.name)}" aria-label="Add ${esc(p.name)}">${flatImage(p)}</button>`).join('')}</div>` : ''
}
const adding = (box, key, redraw) => { $(box).onclick = async e => { const id = e.target.closest('[data-add]')?.dataset.add; if (id) { await run(() => api('PATCH', `/products/${id}`, { [key]: true }), 'Added'); redraw(); productList(); productEditor() } } }
const stay = async fn => { const y = scrollY; await fn(); scrollTo(0, y) }

// The feed: your own pictures and one post for each product, in any order.
const COVER = { '': 'Automatic', close: 'Close up', full: 'Full length', group: 'Several models', flat: 'Flat lay' }
function postList() {
  if (!state.lists) return
  const all = shots(), ids = state.lists.feed
  $('post-hint').textContent = `${count(ids.length, 'post')}, in this order. Drag one, or type its place. Product posts open with the picture you choose.`
  $('post-list').innerHTML = ids.map((id, n) => {
    const [kind, num] = id.split('-'), own = kind === 'photo' && state.posts.find(p => p.id === +num), p = !own && state.products.find(p => p.id === +num)
    if (!own && !p) return ''
    const face = p && (p.feed_cover === 'flat' ? null : wornBy(p, all)[0]?.i)
    return `<li data-id="${id}"><span class="chip ${p && !face ? 'flatlay' : ''}" draggable="true" title="Drag to move">${own ? image(own) : face ? image(face) : flatImage(p)}</span>
${mover(n + 1, ids.length)}<textarea rows="2" aria-label="Caption" placeholder="${esc(p ? p.name : 'Caption')}" maxlength="200">${esc(own ? own.caption : p.feed_caption)}</textarea>
${p ? `<label>Opens with<select data-cover>${Object.entries(COVER).map(([k, v]) => `<option value="${k}" ${k === p.feed_cover ? 'selected' : ''}>${v}</option>`).join('')}</select></label>` : ''}
<label>Likes<input data-likes type="number" inputmode="numeric" min="0" placeholder="Automatic" value="${(own ? own.likes : p.feed_likes) ?? ''}"></label>
<button class="danger" data-remove>${own ? 'Delete' : 'Take out of the feed'}</button></li>`
  }).join('')
  rest('feed-rest', 'feed', 'feed')
}
const feedOrder = ids => stay(async () => { await run(() => api('PUT', '/order/feed', { ids })); postList() })
$('post-list').onchange = e => {
  const id = e.target.closest('[data-id]').dataset.id, [kind, num] = id.split('-'), product = kind === 'product', send = patch => run(() => api('PATCH', `/${product ? 'products' : 'posts'}/${num}`, patch)), t = e.target
  if (t.matches('[data-spot]')) { const left = state.lists.feed.filter(x => x !== id); left.splice(Math.max(0, (+t.value || 1) - 1), 0, id); feedOrder(left) }
  else if (t.matches('[data-cover]')) stay(async () => { await send({ feed_cover: t.value }); postList() })
  else if (t.matches('[data-likes]')) send({ [product ? 'feed_likes' : 'likes']: t.value })
  else if (t.matches('textarea')) send({ [product ? 'feed_caption' : 'caption']: t.value })
}
$('post-list').onclick = async e => {
  if (!e.target.closest('[data-remove]')) return
  const [kind, num] = e.target.closest('[data-id]').dataset.id.split('-')
  if (kind === 'photo') { if (!await sure("Delete this picture from the feed? This can't be undone.")) return; await run(() => api('DELETE', `/posts/${num}`), 'Deleted') }
  else await run(() => api('PATCH', `/products/${num}`, { in_feed: false }), 'Taken out of the feed')
  stay(async () => { postList(); productList(); productEditor() })
}
dragOrder($('post-list'), 'li[data-id]', (id, before) => feedOrder(moved(state.lists.feed, id, before)))
adding('feed-rest', 'in_feed', postList)

// The lookbook: numbered styles, one chapter for each group.
const SIZE = { '': 'Automatic', one: 'Large, two pages', four: 'Small, with others' }
function chapters() {
  const all = shots(), out = new Map()
  for (const id of state.lists.book) {
    const p = state.products.find(p => p.id === id), first = p && wornBy(p, all)[0]
    if (!first) continue
    if (!out.has(first.m.category)) out.set(first.m.category, [])
    out.get(first.m.category).push({ p, first })
  }
  return [...out]
}
function bookList() {
  if (!state.lists) return
  const all = chapters()
  let n = 0
  $('book-list').innerHTML = (all.length ? '<p class="hint">Styles are numbered in this order. Drag one, or type its place in the chapter. Small ones share two pages, and need at least three in a row.</p>' : '<p class="hint">Nothing in the lookbook yet.</p>') + all.map(([name, styles], c) => `<section class="chapter" data-chapter="${c}"><div class="row"><h2>${esc(name || 'Others')}</h2>${all.length > 1 ? `<button data-chapter-move="-1" ${c ? '' : 'disabled'}>Move chapter earlier</button><button data-chapter-move="1" ${c < all.length - 1 ? '' : 'disabled'}>Move chapter later</button>` : ''}</div>
<ul class="shots">${styles.map(({ p, first }, i) => `<li data-id="${p.id}"><span class="chip" draggable="true" title="Drag to move">${image(first.i)}</span><b>No. ${++n}. ${esc(p.name)}</b>${mover(i + 1, styles.length)}
<label>Size<select data-size>${Object.entries(SIZE).map(([k, v]) => `<option value="${k}" ${k === p.book_size ? 'selected' : ''}>${v}</option>`).join('')}</select></label><button data-edit>Name and models</button><button class="danger" data-remove>Take out</button></li>`).join('')}</ul></section>`).join('')
  rest('book-rest', 'book', 'lookbook')
}
const bookOrder = ids => stay(async () => { await run(() => api('PUT', '/order/book', { ids: ids.map(id => `product-${id}`) })); bookList() })
/** The whole order again, after one chapter has been changed. */
const withChapter = change => { const all = chapters().map(([, s]) => s.map(x => x.p.id)); change(all); return bookOrder(all.flat()) }
$('book-list').onchange = e => {
  const id = +e.target.closest('[data-id]').dataset.id, t = e.target
  if (t.matches('[data-size]')) run(() => api('PATCH', `/products/${id}`, { book_size: t.value }))
  else if (t.matches('[data-spot]')) withChapter(all => { const c = all.find(x => x.includes(id)); c.splice(c.indexOf(id), 1); c.splice(Math.max(0, (+t.value || 1) - 1), 0, id) })
}
$('book-list').onclick = async e => {
  const id = +e.target.closest('[data-id]')?.dataset.id, by = e.target.closest('[data-chapter-move]')
  if (by) { const c = +by.closest('[data-chapter]').dataset.chapter, d = c + +by.dataset.chapterMove; return withChapter(all => { [all[c], all[d]] = [all[d], all[c]] }) }
  if (e.target.closest('[data-edit]')) { product = id; openTab('products'); scrollTo(0, 0) }
  else if (e.target.closest('[data-remove]')) { await run(() => api('PATCH', `/products/${id}`, { in_book: false }), 'Taken out of the lookbook'); stay(async () => { bookList(); productList(); productEditor() }) }
}
dragOrder($('book-list'), 'li[data-id]', (id, before) => withChapter(all => {
  const from = all.find(c => c.includes(+id)), i = before ? from.indexOf(+before) : from.length
  // A style can't leave its chapter, because that comes from who wears it.
  if (i < 0) return say('A style stays in the chapter of the model wearing it.', true)
  const next = moved(from, +id, +before || undefined); from.splice(0, from.length, ...next)
}))
adding('book-rest', 'in_book', bookList)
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
  for (const t of ['models', 'products', 'posts', 'book', 'links', 'enquiries', 'clients']) { $(t).hidden = t !== name; $('tab-' + t).setAttribute('aria-pressed', t === name) }
  if (name === 'enquiries' || name === 'links' || name === 'clients') refresh()
  if (name === 'clients') { client ??= state.clients[0]?.id ?? null; clientList(); clientEditor() }
  if (name === 'posts') postList()
  if (name === 'book') bookList()
  if (name === 'products') { product ??= state.products[0]?.id ?? null; productList(); productEditor() }
}
$('tab-models').onclick = () => openTab('models')
$('tab-products').onclick = () => openTab('products')
$('tab-posts').onclick = () => openTab('posts')
$('tab-book').onclick = () => openTab('book')
$('tab-links').onclick = () => openTab('links')
$('tab-enquiries').onclick = () => openTab('enquiries')
$('tab-clients').onclick = () => openTab('clients')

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
  const kept = $('enquiries').querySelector('details')?.open, one = e => {
    const reply = replyTo(e)
    return `<article data-enquiry="${e.id}" class="${e.done ? 'done' : ''}"><div class="who"><h2>${esc(e.brand)}</h2><p>${esc(e.contact)}</p><p>${esc(new Date(e.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</p></div>
<div class="what">${via(e)}${e.models.length ? `<p><b>Models:</b> ${esc(e.models.join(', '))}</p>` : '<p>No model chosen</p>'}${e.liked.length ? `<p><b>Liked:</b> ${esc(e.liked.join(', '))}</p>` : ''}${e.message ? `<p class="said">${esc(e.message)}</p>` : ''}
${e.files.length ? `<div class="sent">${e.files.map((url, n) => `<a href="${esc(url)}" target="_blank" rel="noopener" title="Open picture ${n + 1}"><img src="${esc(url)}" alt="Product picture ${n + 1}" loading="lazy"></a>`).join('')}</div>` : '<p>No pictures sent</p>'}
<div class="row"><a class="solid" href="${esc(reply.href)}" target="_blank" rel="noopener">${reply.label}</a><button data-client>${state.clients.some(c => c.enquiry === e.id) ? 'Open client' : 'Make a client'}</button><button data-done>${e.done ? 'Move back to new' : 'Mark as done'}</button><button class="danger" data-delete>Delete</button></div></div></article>`
  }, open = state.enquiries.filter(e => !e.done), done = state.enquiries.filter(e => e.done)
  $('enquiries').innerHTML = (open.map(one).join('') || (done.length ? '<p class="none">Nothing new.</p>' : '<p class="none">Nothing yet. When someone presses “Send your product” or “Use this model” on your site, it lands here.</p>'))
    + (done.length ? `<details class="past" ${kept ? 'open' : ''}><summary>History (${done.length})</summary>${done.map(one).join('')}</details>` : '')
}
$('enquiries').onclick = async e => {
  const id = +e.target.closest('[data-enquiry]')?.dataset.enquiry, it = state.enquiries.find(x => x.id === id)
  if (!it) return
  if (e.target.closest('[data-client]')) {
    client = state.clients.find(c => c.enquiry === id)?.id ?? null
    if (!client) {
      e.target.disabled = true
      say(it.files.length ? 'Copying their pictures' : 'Saving')
      const r = await api('POST', '/clients', { enquiry: id }).catch(err => { say(err.message, true) })
      if (r) { client = r.added; say(r.problems.join(' ') || 'Client added', r.problems.length > 0) }
    }
    if (client) openTab('clients')
  } else if (e.target.closest('[data-done]')) await run(() => api('PATCH', `/enquiries/${id}`, { done: !it.done }), it.done ? 'Moved back' : 'Marked as done')
  else if (e.target.closest('[data-delete]') && await sure(`Delete the enquiry from ${it.brand}, with its pictures? This can't be undone.`)) await run(() => api('DELETE', `/enquiries/${id}`), 'Deleted')
  else return
  enquiryList()
}
// Clients: their jobs, the flat lays they sent, and the pictures made from them.
let client = null
const STAGE = { making: 'Working on it', preview: 'Preview', final: 'Final' }
const STAGE_SAYS = {
  making: 'They see their flat lays and that you are working on them. Finished pictures stay hidden.',
  preview: 'They see smaller pictures marked “Preview”, and can approve each one or ask for a change. No downloads.',
  final: 'They see clean pictures and can download the originals.',
}
const pageOf = c => `${location.origin}/client/${c.code}`
const fresh = c => c.notes.filter(n => n.theirs && !n.seen).length
const agreed = j => j.stage === 'preview' && j.results.length > 0 && j.results.every(r => r.status === 'approved')
/** What is waiting for you with this client, most urgent first. */
const todo = c => [
  c.account?.asked && 'Forgot their password', ...c.jobs.filter(j => j.waiting).map(() => 'Sent new products'),
  fresh(c) && count(fresh(c), 'new message'), asked(c) && `${count(asked(c), 'change')} asked`, ...c.jobs.filter(agreed).map(j => `Approved all of “${j.title}”`),
].filter(Boolean)
const asked = c => c.jobs.reduce((n, j) => n + (j.stage === 'preview' ? j.results.filter(r => r.status === 'change').length : 0), 0)
const standing = j => {
  const n = j.results.length, ok = j.results.filter(r => r.status === 'approved').length, change = j.results.filter(r => r.status === 'change').length
  return !n ? 'No finished pictures yet' : j.stage === 'preview' ? ok === n ? `All ${n} approved` : `${ok} of ${n} approved${change ? `, ${count(change, 'change')} asked` : ''}` : count(n, 'finished picture')
}
function clientList() {
  const waiting = state.clients.filter(c => todo(c).length).length
  $('tab-clients').textContent = waiting ? `Clients (${waiting})` : 'Clients'
  $('client-list').innerHTML = state.clients.map(c => `<li data-id="${c.id}" class="${c.id === client ? 'now' : ''}"><button class="open" ${c.id === client ? 'aria-current="true"' : ''}><span><b>${esc(c.name)}</b><small>${todo(c)[0] ? `<strong>${esc(todo(c)[0])}</strong>` : c.closed ? 'Page closed' : c.jobs[0] ? `${STAGE[c.jobs[0].stage]}. ${standing(c.jobs[0])}` : 'No jobs yet'}</small></span></button></li>`).join('')
}
/** The message that goes with the link, depending on how far the newest job is. */
function news(c) {
  const stage = c.jobs[0]?.stage ?? 'making', page = c.account ? `${location.origin}/account` : pageOf(c), text = `Hi ${c.name}, ${stage === 'final' ? 'your pictures are ready to download' : stage === 'preview' ? 'your pictures are ready to check' : 'you can follow your pictures here'}: ${page}`
  return messageTo(c.account?.contact ?? c.contact, text, 'Your pictures')
}
/** Opens WhatsApp or email with the message written. */
function messageTo(contact, text, subject) {
  if (contact.includes('@')) return { label: 'Send by email', href: `mailto:${encodeURIComponent(contact).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}` }
  const digits = contact.replace(/\D/g, '').replace(/^00/, '')
  // Without a country code WhatsApp can't find them, so it asks who to send it to.
  return { label: 'Send on WhatsApp', href: `https://wa.me/${digits && !digits.startsWith('0') ? digits : ''}?text=${encodeURIComponent(text)}` }
}
const adder = (to, text, kind = '', item = '') => `<label class="pick ${kind}" data-send data-to="${to}" data-item="${item}"><input type="file" accept="image/png,image/webp,image/jpeg" multiple>${text}</label>`
const finished = (r, j) => `<li data-result="${r.id}"><a class="shot-link" href="${esc(r.full)}" target="_blank" rel="noopener" title="Open the original"><img loading="lazy" src="${esc(r.small)}" alt="${esc(r.name)}"></a>
<p class="tag-${r.status}">${r.status === 'approved' ? 'Approved' : r.status === 'change' ? 'Change asked' : j.stage === 'preview' ? 'Not checked yet' : ''}</p>${r.note ? `<p class="said">${esc(r.note)}</p>` : ''}
<div class="shot-actions"><label class="swap"><input type="file" data-swap accept="image/png,image/webp,image/jpeg">Replace</label>${j.items.length ? `<select data-match aria-label="Flat lay for ${esc(r.name)}"><option value="">No flat lay</option>${j.items.map(i => `<option value="${i.id}" ${i.id === r.item ? 'selected' : ''}>${esc(i.name)}</option>`).join('')}</select>` : ''}<button class="danger" data-remove="results">Delete</button></div></li>`
/** Jobs opened or closed by hand. The others open when they need something, or when nothing else is going on. */
const turned = new Map()
const isOpen = (j, c) => turned.get(j.id) ?? (j.stage !== 'final' && (j.waiting || agreed(j) || j.results.some(r => r.status === 'change') || c.jobs.filter(x => x.stage !== 'final').length === 1))
function jobCard(j, c, inside) {
  const on = isOpen(j, c), faces = j.results.length ? j.results.map(r => r.small) : j.items.map(i => `${state.media}${i.key}-700.webp`)
  return `<section class="job ${on ? 'on' : ''}" data-job="${j.id}"><button class="job-top" data-turn aria-expanded="${on}"><span class="faces">${faces.slice(0, 3).map(u => `<img loading="lazy" src="${esc(u)}" alt="">`).join('')}</span>
<span class="job-name"><b>${esc(j.title)}</b><small>${j.waiting ? '<strong>New, not started</strong>' : `${STAGE[j.stage]}. ${standing(j)}`}. ${esc(new Date(j.at).toLocaleDateString(undefined, { dateStyle: 'medium' }))}</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>${on ? inside() : ''}</section>`
}
/** Who they are, and what you have written to each other. Folded until there is something to read. */
function about(c) {
  const on = turned.get(`c${c.id}`) ?? !!(c.account?.asked || fresh(c)), last = c.notes.at(-1)
  return `<section class="job ${on ? 'on' : ''}" id="c-about"><button class="job-top plain-top" id="c-turn" aria-expanded="${on}"><span class="job-name"><b>${c.account ? 'Messages and details' : 'Details'}</b><small>${c.account?.asked ? '<strong>Forgot their password</strong>' : fresh(c) ? `<strong>${count(fresh(c), 'new message')}</strong>` : last ? `${last.theirs ? 'They wrote' : 'You wrote'}: ${esc(last.body.slice(0, 80))}` : esc(c.account?.contact ?? c.contact) || 'Name, contact and link'}</small></span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>${on ? `${c.account ? `<p class="hint">Signs in with <b>${esc(c.account.contact)}</b>. Joined ${esc(when(c.account.at))}${c.account.last ? `, last here ${esc(when(c.account.last))}` : ''}.</p>
${c.account.asked ? `<p class="warn">They asked for a new password ${esc(when(c.account.asked))}. Press “New password link”, then send it to ${esc(c.account.contact)} and nowhere else.</p>` : ''}
<div class="talk" role="log" aria-label="Messages">${c.notes.map(n => `<p class="${n.theirs ? '' : 'yours'}">${esc(n.body)}<small>${esc(when(n.at))}</small></p>`).join('') || '<p class="none">No messages yet.</p>'}</div>
<form id="c-write"><label>Write to them<textarea rows="2" maxlength="1000" required placeholder="They read this in their account."></textarea></label><div class="row"><button class="solid">Send</button>${fresh(c) ? '<button type="button" id="c-read">Mark as read</button>' : ''}</div></form>` : ''}
<div class="pair three"><label>Name<input id="c-name" maxlength="60" value="${esc(c.name)}"></label><label>WhatsApp or email<input id="c-contact" maxlength="80" placeholder="+233 24 000 0000" value="${esc(c.contact)}"></label>
<label>${c.account ? 'Their private link' : 'Their page'}<select id="c-days"><option value="">${c.closes ? 'Change when it closes' : 'Stays open'}</option>${c.closes ? '<option value="open">Keep it open</option>' : ''}<option value="30">Close in 30 days</option><option value="60">Close in 60 days</option><option value="0">Close it now</option></select></label></div>
${c.account ? '<div class="row"><button id="a-reset">New password link</button><button class="danger" id="a-delete">Remove account</button></div>' : ''}` : ''}</section>`
}
function clientEditor() {
  const c = state.clients.find(x => x.id === client), box = $('client-editor')
  if (!c) { box.innerHTML = `<p class="none">${state.clients.length ? 'Choose a client.' : 'Add a client, or press “Make a client” on an enquiry. People who create an account on your site appear here too. They get a private page to check and download their pictures.'}</p>`; return }
  const send = news(c), local = /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)
  box.innerHTML = `<div class="client-top"><div class="row"><button class="solid" id="c-copy">Copy their link</button><a href="${esc(send.href)}" target="_blank" rel="noopener">${send.label}</a><a href="${esc(pageOf(c))}" target="_blank">Open their page</a></div>
<p class="hint">${c.account ? 'Private link: ' : ''}${c.closed ? 'Their page is closed.' : c.last ? `Opened ${c.opens > 1 ? `${c.opens} times` : 'once'}, last ${esc(when(c.last))}.` : 'Not opened yet.'}${!c.closed && c.closes ? ` Closes ${esc(when(c.closes))}.` : ''}</p>
${local ? '<p class="warn">You are on your own computer, so this link won’t open for anyone else. Copy it from the admin on your live site.</p>' : ''}</div>
${about(c)}
<div class="row jobs-top"><h2>Jobs</h2><button id="c-job">New job</button></div>
${[false, true].map(past => { const some = c.jobs.filter(j => (j.stage === 'final') === past); return `${past && some.length ? '<h2 class="past-top">History</h2>' : ''}${some.map(j => jobCard(j, c, () => { const loose = j.results.filter(r => r.item === null || !j.items.some(i => i.id === r.item)); return `
<label>Job name<input data-title maxlength="60" value="${esc(j.title)}"></label>
${j.waiting ? `<div class="row"><button class="solid" data-start>Start this job</button><p class="warn">Sent ${esc(when(j.at))}. Starting it tells them you’re on it.</p></div>` : ''}${j.models.length ? `<p><b>Models:</b> ${esc(j.models.join(', '))}</p>` : ''}${j.message ? `<p class="said">${esc(j.message)}</p>` : ''}
<div class="stages" role="group" aria-label="Stage">${Object.entries(STAGE).map(([k, v]) => `<button data-stage="${k}" aria-pressed="${k === j.stage && !j.waiting}">${v}</button>`).join('')}</div>
<p class="hint">${j.waiting ? 'They see that you have it and haven’t started.' : STAGE_SAYS[j.stage]} <b>${standing(j)}.</b></p>
<div class="row">${adder(`/jobs/${j.id}/items`, 'Add flat lays')}${adder(`/jobs/${j.id}/results`, 'Add finished pictures')}</div>
<p class="hint">Finished pictures named after a flat lay, such as “Red dress 2”, go beside it. You can move the others yourself.</p>
${j.items.map(i => `<div class="match" data-item="${i.id}" data-send data-to="/jobs/${j.id}/results"><div class="was"><img loading="lazy" src="${state.media}${i.key}-700.webp" alt=""><input data-name aria-label="Flat lay name" maxlength="60" value="${esc(i.name)}">${i.full ? `<a class="orig" href="${esc(i.full)}" target="_blank" rel="noopener">Open the original</a>` : ''}<button class="danger" data-remove="items">Delete</button></div>
<ul>${j.results.filter(r => r.item === i.id).map(r => finished(r, j)).join('')}<li class="more">${adder(`/jobs/${j.id}/results`, 'Add', '', i.id)}</li></ul></div>`).join('')}
${loose.length ? `<div class="match"><div class="was"><p>${j.items.length ? 'Not matched to a flat lay' : 'Finished pictures'}</p></div><ul>${loose.map(r => finished(r, j)).join('')}</ul></div>` : ''}
<div><button class="danger" data-remove="jobs">Delete this job</button></div>` })).join('')}` }).join('')}${c.jobs.length ? '' : '<p class="hint">No jobs yet.</p>'}
<div class="end"><button class="danger" id="c-delete">Delete ${esc(c.name)}</button></div>`
  const change = async (fn, done) => { const y = scrollY; await run(fn, done); clientList(); clientEditor(); scrollTo(0, y) }
  $('c-copy').onclick = async () => { try { await navigator.clipboard.writeText(pageOf(c)); say('Link copied') } catch { prompt('Copy this link', pageOf(c)) } }
  $('c-turn').onclick = () => { turned.set(`c${c.id}`, $('c-turn').getAttribute('aria-expanded') !== 'true'); clientEditor(); $('c-turn').focus({ preventScroll: true }) }
  const detailed = $('c-turn').getAttribute('aria-expanded') === 'true', keepOpen = () => turned.set(`c${c.id}`, true)
  if (detailed) for (const k of ['name', 'contact']) $('c-' + k).onchange = e => { keepOpen(); change(() => api('PATCH', `/clients/${c.id}`, { [k]: e.target.value })) }
  if (detailed) $('c-days').onchange = e => { keepOpen(); const v = e.target.value; if (v !== '') change(() => api('PATCH', `/clients/${c.id}`, { days: v === 'open' ? null : +v })) }
  if (c.account && detailed) {
    const talk = box.querySelector('.talk')
    talk.scrollTop = talk.scrollHeight
    $('c-write').onsubmit = e => { e.preventDefault(); keepOpen(); change(() => api('POST', `/clients/${c.id}/messages`, { body: e.target.querySelector('textarea').value }), 'Sent') }
    if ($('c-read')) $('c-read').onclick = () => { keepOpen(); change(() => api('POST', `/clients/${c.id}/seen`), 'Marked as read') }
    $('a-reset').onclick = async () => {
      const r = await run(() => api('POST', `/accounts/${c.account.id}/reset`), 'Link made')
      if (!r) return
      const to = messageTo(c.account.contact, `Hi ${c.name}, choose a new password here. The link works once, for one day: ${r.url}`, 'Your new password')
      $('a-reset').outerHTML = `<a class="solid" href="${esc(to.href)}" target="_blank" rel="noopener">${to.label}</a>`
    }
    $('a-delete').onclick = async () => { if (await sure(`Remove the account of ${c.name}? They can no longer sign in. Their jobs and pictures stay here, and their private link still works.`, 'Remove account')) change(() => api('DELETE', `/accounts/${c.account.id}`), 'Account removed') }
  }
  $('c-job').onclick = () => change(() => api('POST', `/clients/${c.id}/jobs`, {}), 'Job added')
  $('c-delete').onclick = async () => {
    if (!await sure(`Delete ${c.name} with all their jobs and pictures? Their link stops working. This can't be undone.`)) return
    if (await run(() => api('DELETE', `/clients/${c.id}`), 'Deleted')) client = state.clients[0]?.id ?? null
    clientList(); clientEditor(); enquiryList()
  }
}
function sendWork({ to, item }, files) { return send([...files].sort(byName), { to, item: +item || undefined }) }
$('client-editor').onclick = async e => {
  const b = e.target.closest('button'), job = +e.target.closest('[data-job]')?.dataset.job, redo = async (fn, done) => { const y = scrollY; await run(fn, done); clientList(); clientEditor(); scrollTo(0, y) }
  if (!b || !job) return
  const j = state.clients.flatMap(c => c.jobs).find(x => x.id === job)
  if ('turn' in b.dataset) {
    turned.set(job, b.getAttribute('aria-expanded') !== 'true')
    clientEditor()
    document.querySelector(`[data-job="${job}"] [data-turn]`).focus({ preventScroll: true })
    return
  }
  // Whatever you are working on stays open, even once it moves to the history.
  turned.set(job, true)
  if ('start' in b.dataset) await redo(() => api('PATCH', `/jobs/${job}`, { stage: 'making' }), 'Started. They can see it.')
  else if (b.dataset.stage && (b.dataset.stage !== j.stage || j.waiting)) {
    const open = j.results.filter(r => r.status !== 'approved').length
    if (b.dataset.stage === 'final' && !await sure(`Make this job final? They can then download every picture in full quality.${j.stage === 'preview' && open ? ` ${count(open, 'picture')} not approved yet.` : ''} Best done once they have paid.`, 'Make it final')) return
    await redo(() => api('PATCH', `/jobs/${job}`, { stage: b.dataset.stage }), `Now: ${STAGE[b.dataset.stage]}`)
  } else if (b.dataset.remove) {
    const what = b.dataset.remove, id = what === 'jobs' ? job : what === 'items' ? +b.closest('[data-item]').dataset.item : +b.closest('[data-result]').dataset.result
    if (await sure({ jobs: `Delete “${j.title}” and all its pictures?`, items: 'Delete this flat lay? The finished pictures stay.', results: 'Delete this finished picture?' }[what] + " This can't be undone.")) await redo(() => api('DELETE', `/${what}/${id}`), 'Deleted')
  }
}
$('client-editor').onchange = async e => {
  const t = e.target, job = t.closest('[data-job]')?.dataset.job
  if (!job) return
  const redo = async (fn, done) => { const y = scrollY; await run(fn, done); clientList(); clientEditor(); scrollTo(0, y) }
  if (t.matches('[data-title]')) await redo(() => api('PATCH', `/jobs/${job}`, { title: t.value }))
  else if (t.matches('[data-name]')) await redo(() => api('PATCH', `/items/${t.closest('[data-item]').dataset.item}`, { name: t.value }))
  else if (t.matches('[data-match]')) await redo(() => api('PATCH', `/results/${t.closest('[data-result]').dataset.result}`, { item: t.value }))
  else if (t.matches('[data-swap]') && t.files[0]) {
    const file = t.files[0], id = t.closest('[data-result]').dataset.result
    await redo(async () => {
      const { tickets: [ticket] } = await api('POST', '/uploads', { count: 1 })
      await api('PUT', `/results/${id}/file`, { key: ticket.key, format: await toCloud(file, ticket) })
      await api('GET', '/state')
    }, 'Picture replaced')
  } else if (t.type === 'file' && t.files.length) await sendWork(t.closest('[data-send]').dataset, t.files)
}
$('client-list').onclick = e => { const id = +e.target.closest('li')?.dataset.id; if (id) { client = id; clientList(); clientEditor() } }
$('new-client').onsubmit = async e => {
  e.preventDefault()
  const r = await run(() => api('POST', '/clients', { name: $('client-name').value }), 'Client added')
  if (r) { client = r.added; $('client-name').value = ''; clientList(); clientEditor() }
}
/** Looks for new enquiries without touching what is being edited. */
async function refresh() {
  if ($('app').hidden || sending) return
  const res = await fetch('/api/state').catch(() => null)
  if (!res?.ok) return
  const now = await res.json()
  state.enquiries = now.enquiries
  state.links = now.links
  const same = JSON.stringify(state.clients) === JSON.stringify(now.clients)
  state.clients = now.clients
  enquiryList()
  linkList()
  clientList()
  // Never redraws under someone's hands.
  if (!same && !$('client-editor').contains(document.activeElement)) clientEditor()
}
setInterval(() => { if (!document.hidden) refresh() }, 60_000)

// Files dropped on a section go there. Elsewhere on the open model they fill the first empty section, or outfits.
function target(e) {
  const m = model(), over = e.target.closest?.('.shelf')
  if (!m || !e.target.closest?.('#editor')) return null
  return over?.dataset.kind ?? (m.images.some(i => i.kind === 'pose') ? 'outfit' : 'pose')
}
const unmark = () => { for (const el of document.querySelectorAll('.drop.over,.shelf.over,[data-send].over')) el.classList.remove('over') }
const mark = e => { const kind = target(e); unmark(); if (tab === 'clients') { e.target.closest?.('[data-send]')?.classList.add('over'); return } (tab === 'products' ? $('flat-drop') : tab === 'posts' ? $('post-drop') : kind ? document.querySelector(`.shelf[data-kind=${kind}]`) : $('drop')).classList.add('over') }
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); mark(e) } })
addEventListener('dragleave', e => { if (!e.relatedTarget) unmark() })
addEventListener('drop', e => {
  const kind = target(e)
  unmark()
  if (!e.dataTransfer.files.length) return
  e.preventDefault()
  if ($('app').hidden || document.querySelector('dialog[open]')) return
  if (tab === 'enquiries' || tab === 'links' || tab === 'book') return
  if (tab === 'clients') { const box = e.target.closest?.('[data-send]'); if (box) sendWork(box.dataset, e.dataTransfer.files); return }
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
