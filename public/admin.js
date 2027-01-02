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
let tab = 'models'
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
const render = () => { list(); editor(); productList(); postList(); bookList(); pageSets(); linkList(); enquiryList(); clientList(); clientEditor() }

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
async function send(files, groups, caption = '') {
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
        await steady('POST', '/posts', { files: [{ key: tickets[i].key, format }], caption })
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
  if (tab === 'posts' || tab === 'clients' || tab === 'products') {} else if (first.length && !groups.some(g => g.id === current)) current = first[0]
  if (problems.length) say(`${added ? `Added ${count(added, 'image')}. ` : ''}${problems.join(' ')}`, true)
  else say(tab === 'products' ? `Added ${count(added, 'product')}. Press each one to choose who wears it.` : `Added ${count(added, 'image')}`)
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
$('new-flats').onchange = e => { const files = [...e.target.files]; e.target.value = ''; newProducts(files) }

// Products: a flat lay, and the model images wearing it.
const flatImage = (p, size = 700) => `<img src="${state.media}${p.key}-${size}.webp" alt="" class="${p.cutout ? '' : 'photo'}" draggable="false">`
const lazy = html => html.replace('<img ', '<img loading="lazy" ')
/** One picture in a grid. Press it to change it. */
const card = ({ id, face, flat, n = '', badge = '', line, small = '', label }) => `<li data-id="${id}" draggable="true"><button class="card-post" aria-label="${esc(label)}"><span class="chip ${flat ? 'flatlay' : ''}">${lazy(face)}${badge ? `<i class="kind">${badge}</i>` : ''}</span>${n ? `<i class="nth">${n}</i>` : ''}<small><b>${esc(line)}</b>${esc(small)}</small></button></li>`
/** The picture a product is known by: the model wearing it, or the flat lay until there is one. */
function faceOf(p) {
  const i = state.models.flatMap(m => m.images).find(i => i.id === p.looks[0])
  return i ? { face: image(i) } : { face: flatImage(p), flat: true }
}

// The store: every product, and which of them still need something.
const SHELVES = { all: ['All', () => true], store: ['In the store', p => isIn(p, 'store')], todo: ['Need a model', p => !p.looks.length], off: ['Not in the store', p => p.looks.length && !isIn(p, 'store')] }
let onShelf = 'all'
function productList() {
  const all = state.products, find = $('product-find').value.trim().toLowerCase(), list = all.filter(p => SHELVES[onShelf][1](p) && p.name.toLowerCase().includes(find))
  $('product-shelves').innerHTML = Object.entries(SHELVES).map(([k, [name, fits]]) => `<button data-shelf="${k}" aria-pressed="${k === onShelf}">${name} <small>${all.filter(fits).length}</small></button>`).join('')
  $('product-hint').textContent = !all.length ? 'No products yet.' : !list.length ? 'Nothing here.' : onShelf === 'todo' ? 'Press one to choose which model is wearing it. Then it can go in the store.' : 'Press one to change it, or drag it to move it.'
  const inStore = all.filter(p => isIn(p, 'store'))
  $('product-list').innerHTML = list.map(p => card({ id: p.id, ...faceOf(p), n: inStore.indexOf(p) + 1, badge: !p.looks.length ? 'Needs a model' : isIn(p, 'store') ? '' : 'Not in store', line: p.name, small: p.price || 'No price', label: `Change ${p.name}` })).join('')
}
$('product-shelves').onclick = e => { const k = e.target.closest('[data-shelf]')?.dataset.shelf; if (k) { onShelf = k; productList(); document.querySelector(`[data-shelf=${k}]`).focus() } }
$('product-find').oninput = () => productList()
$('product-list').onclick = e => { const id = +e.target.closest('[data-id]')?.dataset.id; if (id) openItem(id) }

// One window makes a product and changes it, wherever it is opened from. Nothing is kept until Save is pressed.
let item = null
const tellItem = text => { $('item-say').textContent = text }
const FIELDS = ['name', 'price', 'sizes', 'note']
const itemNow = () => JSON.stringify([FIELDS.map(k => $(`item-${k}`).value), item.looks, item.in, $('item-size').value, $('item-place').value, $('item-page').value, !!item.file])
/** Opens a product, or a new one made from a flat lay. `into` is the page a new one starts on. */
function openItem(id, file = null, into = ['store', 'feed', 'book']) {
  const p = id ? state.products.find(x => x.id === id) : null
  if (id && !p) return
  if (file && !usable(file)) return say(`${file.name} can't be used. Flat lays must be PNG, JPG or WebP, up to 10 MB each.`, true)
  item = { id, p, file, url: file && URL.createObjectURL(file), looks: [...p?.looks ?? []], into, in: Object.fromEntries(PLACES.map(([, w]) => [w, p ? isIn(p, w) : into.includes(w)])), fresh: !p?.looks.length }
  // Something nobody wears yet goes live once a model is chosen, unless it is switched off first.
  if (p && item.fresh) for (const w of into) item.in[w] = true
  item.who = state.models.find(m => m.images.some(i => i.id === item.looks[0]))?.id ?? state.models.find(m => m.images.length)?.id
  $('item-title').textContent = p ? 'Change product' : 'New product'
  for (const k of FIELDS) $(`item-${k}`).value = p ? p[k] : k === 'name' ? fileTitle(file).slice(0, 60) : ''
  $('item-size').innerHTML = Object.entries(SIZE).map(([k, v]) => `<option value="${k}" ${k === p?.book_size ? 'selected' : ''}>${v}</option>`).join('')
  const sold = state.products.filter(x => isIn(x, 'store')), chapter = p && chapters().find(([, s]) => s.some(x => x.p.id === id))
  item.place = p ? sold.indexOf(p) + 1 : 0
  item.page = chapter ? chapter[1].findIndex(x => x.p.id === id) + 1 : 0
  $('item-place').value = item.place || ''; $('item-place').max = sold.length
  $('item-page').value = item.page || ''; $('item-page').max = chapter?.[1].length ?? 1
  $('item-delete').hidden = !p
  tellItem('')
  drawItem()
  item.before = itemNow()
  $('item').showModal()
  $('item-title').focus({ preventScroll: true })
  $('item').scrollTop = 0
}
function drawItem() {
  const { p, looks, who, file, url } = item, all = new Map(state.models.flatMap(m => m.images.map(i => [i.id, { m, i }]))), worn = looks.map(id => all.get(id)).filter(Boolean), m = state.models.find(x => x.id === who)
  $('item-flat').innerHTML = file ? `<img src="${url}" alt="" draggable="false">` : flatImage(p)
  $('item-worn').innerHTML = worn.map(({ m, i }, n) => wearer(m, i, !n)).join('')
  $('item-worn-hint').textContent = !worn.length ? 'Nobody yet. Press the pictures below where a model is wearing it.' : worn.length > 1 ? 'The ticked one shows first. Press another to put it first.' : 'This picture shows in the store.'
  $('item-models').innerHTML = state.models.filter(x => x.images.length).map(x => { const n = x.images.filter(i => looks.includes(i.id)).length; return `<button type="button" data-who="${x.id}" aria-pressed="${x.id === who}">${esc(x.name)}${n ? ` <small>${n}</small>` : ''}</button>` }).join('')
  $('item-pool').innerHTML = m ? [...m.images].sort((a, b) => (a.kind === 'pose') - (b.kind === 'pose')).map(i => wearer(m, i, looks.includes(i.id))).join('') : ''
  $('item-hidden').hidden = !m || m.published
  $('item-in').innerHTML = PLACES.map(([, w, label]) => `<button type="button" data-in="${w}" aria-pressed="${!!worn.length && item.in[w]}" ${worn.length ? '' : 'disabled'}>${label}</button>`).join('')
  $('item-in-hint').textContent = !worn.length ? 'Choose who wears it first. Until then it stays hidden.' : PLACES.some(([, w]) => item.in[w]) ? '' : 'Hidden from visitors.'
  $('item-book').hidden = !(worn.length && item.in.book)
  $('item-page-box').hidden = !item.page
  $('item-place-box').hidden = !(item.place && item.in.store)
  $('item-open').hidden = !(p && p.published && worn.length)
  if (p) $('item-open').href = `/store/${p.slug}`
  $('item-go').textContent = p ? 'Save' : 'Add product'
}
async function leaveItem(ask = true) {
  if (!item || item.busy) return
  if (ask && (!item.id || item.before !== itemNow()) && !await sure(item.id ? 'Close without saving your changes?' : 'Close without adding this product?', 'Close')) return
  if (item.url) URL.revokeObjectURL(item.url)
  item = null
  $('item').close()
}
/** The ids with one moved to a place, counted among those in `seen`. */
const placedAt = (ids, seen, id, n) => { const others = seen.filter(x => x !== id); return moved(ids, id, others[n - 1] ?? (others.length ? ids[ids.indexOf(others.at(-1)) + 1] : undefined)) }
async function saveItem() {
  if (item.busy) return
  if (sending) return tellItem('Wait for the last images to finish.')
  const d = item, go = $('item-go'), val = Object.fromEntries(FIELDS.map(k => [k, $(`item-${k}`).value.trim()])), size = $('item-size').value, place = +$('item-place').value, page = +$('item-page').value
  if (!val.name) { tellItem('Give it a name first.'); $('item-name').focus(); return }
  d.busy = sending = true
  $('item-body').inert = true
  tellItem('')
  go.textContent = d.file ? 'Sending the picture' : 'Saving'
  try {
    if (d.file) {
      const { tickets: [t] } = await steady('POST', '/uploads', { count: 1 }), sent = { key: t.key, format: await toCloud(d.file, t) }
      if (d.id) await api('PUT', `/products/${d.id}/flat`, sent)
      else d.id = (await steady('POST', '/products', { ...sent, name: val.name })).added
      // From here it exists, so trying again carries on instead of adding it twice.
      d.file = null
      await api('GET', '/state')
      d.p = state.products.find(x => x.id === d.id)
    }
    const at = `/products/${d.id}`, on = w => !!d.looks.length && d.in[w], looks = async () => { if (d.looks.join() !== d.p.looks.join()) await api('PUT', `${at}/looks`, { ids: d.looks }) }
    if (d.looks.length) await looks()
    await api('PATCH', at, { ...val, book_size: size, ...(PLACES.some(([, w]) => on(w) !== isIn(d.p, w)) && Object.fromEntries(PLACES.map(([k, w]) => [k, on(w)]))) })
    if (!d.looks.length) await looks()
    if (d.place && place && place !== d.place && on('store')) await api('PUT', '/order/products', { ids: placedAt(state.products.map(x => x.id), state.products.filter(x => isIn(x, 'store')).map(x => x.id), d.id, place) })
    if (d.page && page && page !== d.page && on('book')) {
      const all = chapters().map(([, s]) => s.map(x => x.p.id)), c = all.find(c => c.includes(d.id))
      if (c) { c.splice(c.indexOf(d.id), 1); c.splice(Math.max(0, page - 1), 0, d.id); await api('PUT', '/order/book', { ids: all.flat().map(x => `product-${x}`) }) }
    }
    const added = $('item-title').textContent === 'New product', where = PLACES.filter(([, w]) => on(w)).map(x => x[2])
    d.busy = false
    leaveItem(false)
    say(`${added ? 'Added' : 'Saved'}. ${where.length ? `Showing in: ${where.join(', ')}` : 'Hidden from visitors'}`)
    shelves()
  } catch (e) { tellItem(`${e.message} Nothing was lost, so you can press the button again.`) }
  d.busy = sending = false
  $('item-body').inert = false
  if (item) drawItem()
}
/** Draws every grid again, without moving the page. */
const shelves = () => stay(async () => { productList(); postList(); bookList() })
$('item-form').onsubmit = e => { e.preventDefault(); saveItem() }
$('item-cancel').onclick = () => leaveItem()
$('item').oncancel = e => { if (e.target !== $('item')) return; e.preventDefault(); leaveItem() }
$('item').onclose = () => { if (!$('item').open) item = null }
const again = (box, pick) => { drawItem(); $(box).querySelector(pick)?.focus({ preventScroll: true }) }
$('item-models').onclick = e => { const id = +e.target.closest('[data-who]')?.dataset.who; if (id) { item.who = id; again('item-models', `[data-who="${id}"]`) } }
$('item-pool').onclick = e => { const id = +e.target.closest('[data-look]')?.dataset.look; if (id) { item.looks = item.looks.includes(id) ? item.looks.filter(x => x !== id) : [...item.looks, id]; again('item-pool', `[data-look="${id}"]`) } }
$('item-worn').onclick = e => { const id = +e.target.closest('[data-look]')?.dataset.look; if (id) { item.looks = [id, ...item.looks.filter(x => x !== id)]; again('item-worn', `[data-look="${id}"]`) } }
$('item-in').onclick = e => { const w = e.target.closest('[data-in]')?.dataset.in; if (w) { item.in[w] = !item.in[w]; again('item-in', `[data-in=${w}]`) } }
const usable = f => /^image\/(png|jpeg|webp)$/.test(f.type) && f.size <= BIGGEST
const swapFlat = file => {
  if (!usable(file)) return tellItem(`${file.name} can't be used. Flat lays must be PNG, JPG or WebP, up to 10 MB each.`)
  if (item.url) URL.revokeObjectURL(item.url)
  item.file = file; item.url = URL.createObjectURL(file); tellItem(''); drawItem()
}
$('item-file').onchange = e => { if (e.target.files[0]) swapFlat(e.target.files[0]); e.target.value = '' }
$('item-delete').onclick = async () => {
  const { p } = item
  if (!await sure(`Delete ${p.name} and its flat lay? It leaves the store, feed and lookbook. The model pictures stay. This can't be undone.`)) return
  leaveItem(false)
  await run(() => api('DELETE', `/products/${p.id}`), 'Deleted')
  shelves()
}
/** One flat lay opens a new product to fill in. Several are added together, to be finished one by one. */
async function newProducts(fileList, into) {
  const files = [...fileList].sort(byName)
  if (files.length < 2) { if (files[0]) openItem(null, files[0], into); return }
  onShelf = 'todo'
  $('product-find').value = ''
  openTab('products')
  await send(files, 'products')
}
const wearer = (m, i, on) => `<button type="button" data-look="${i.id}" aria-pressed="${on}" title="${esc(m.name)}" aria-label="${esc(m.name)}${i.label ? `, ${esc(i.label)}` : ''}"><img loading="lazy" src="${state.media}${i.key}-700.webp" alt="" class="${i.cutout ? '' : 'photo'}" style="--cx:${-i.cx * 100}%"></button>`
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
const adding = (box, key, redraw) => { $(box).onclick = async e => { const id = e.target.closest('[data-add]')?.dataset.add; if (id) { await run(() => api('PATCH', `/products/${id}`, { [key]: true }), 'Added'); redraw(); productList(); bookList() } } }
const stay = async fn => { const y = scrollY; await fn(); scrollTo(0, y) }

// The feed: your own pictures and one post for each product, in any order.
const COVER = { '': 'Automatic', close: 'Close up', full: 'Full length', group: 'Several models', flat: 'Flat lay' }
/** The post behind an id such as "photo-3" or "product-8", and the picture it opens with. */
function postOf(id, all = shots()) {
  const [kind, num] = id.split('-'), own = kind === 'photo' ? state.posts.find(p => p.id === +num) : null, p = kind === 'product' ? state.products.find(p => p.id === +num) : null
  if (!own && !p) return null
  const face = p && p.feed_cover !== 'flat' ? wornBy(p, all)[0]?.i : null
  return { own, p, flat: !!p && !face, face: own ? image(own) : face ? image(face) : flatImage(p), caption: own ? own.caption : p.feed_caption || p.name }
}
function postList() {
  if (!state.lists) return
  const all = shots(), ids = state.lists.feed
  $('post-hint').textContent = ids.length ? `${count(ids.length, 'post')}, in the order visitors see them. Press one to change it, or drag it to move it.` : 'Nothing in the feed yet.'
  $('post-list').innerHTML = ids.map((id, n) => {
    const post = postOf(id, all)
    if (!post) return ''
    const many = post.own?.more.length ? `${post.own.more.length + 1} pictures` : ''
    return card({ id, face: post.face, flat: post.flat, n: n + 1, badge: many, line: post.caption || 'No caption', label: `Change post ${n + 1}${post.caption ? `, ${post.caption}` : ''}` })
  }).join('')
  rest('feed-rest', 'feed', 'feed')
}
const feedOrder = ids => stay(async () => { await run(() => api('PUT', '/order/feed', { ids })); postList() })
$('post-list').onclick = e => { const id = e.target.closest('[data-id]')?.dataset.id; if (id) openPost(id) }

// One window makes a post and changes it. `draft` is what it holds until it is posted or saved.
const MOST = 10
let draft = null, picked = 0
const tellPost = (text, bad = false) => { $('post-say').textContent = text; $('post-say').className = bad ? 'warn' : '' }
const changed = () => !!draft && (draft.pics.some(p => p.file) || draft.before !== snapshot())
const snapshot = () => JSON.stringify([draft.pics.map(p => p.id), $('post-caption').value, $('post-place').value, $('post-likes').value, $('post-cover').value])
function openPost(id, files = []) {
  const post = id ? postOf(id) : null
  if (id && !post) return
  const { own, p } = post ?? {}, n = id ? state.lists.feed.indexOf(id) + 1 : 1
  draft = { id, own, p, n, pics: own ? [own, ...own.more].map(i => ({ id: i.key, html: image(i) })) : [] }
  $('post-title').textContent = id ? 'Change post' : 'New post'
  $('post-own').hidden = !!p
  $('post-product').hidden = !p
  if (p) $('post-face').innerHTML = `<span class="chip ${post.flat ? 'flatlay' : ''}">${post.face}</span><p>Made from <b>${esc(p.name)}</b>. Visitors swipe through the flat lay and the models wearing it. <button type="button" id="post-goto">Change the product</button></p>`
  $('post-cover').innerHTML = Object.entries(COVER).map(([k, v]) => `<option value="${k}" ${k === p?.feed_cover ? 'selected' : ''}>${v}</option>`).join('')
  $('post-caption').value = own ? own.caption : p?.feed_caption ?? ''
  $('post-caption').placeholder = p ? p.name : ''
  $('post-spot').hidden = !id
  $('post-place').value = n
  $('post-place').max = state.lists.feed.length
  $('post-likes').value = (own ? own.likes : p?.feed_likes) ?? ''
  $('post-remove').hidden = !id
  $('post-remove').textContent = p ? 'Take out of the feed' : 'Delete post'
  tellPost('')
  draft.before = snapshot()
  addPics(files)
  $('post').showModal()
  $('post-title').focus({ preventScroll: true })
  $('post').scrollTop = 0
}
function addPics(files) {
  const good = [...files].filter(f => /^image\/(png|jpeg|webp)$/.test(f.type) && f.size <= BIGGEST), bad = [...files].filter(f => !good.includes(f))
  for (const file of good.sort(byName)) { const url = URL.createObjectURL(file); draft.pics.push({ id: `new${++picked}`, file, url, html: `<img src="${url}" alt="" draggable="false">` }) }
  drawPics()
  if (bad.length) tellPost(`${bad.map(f => f.name).join(', ')} can't be used. Pictures must be PNG, JPG or WebP, up to 10 MB each.`, true)
}
function drawPics() {
  const { pics, id, p } = draft, n = pics.length, over = n > MOST
  $('post-pics').innerHTML = pics.map((x, i) => `<li data-id="${x.id}" draggable="true"><span class="chip">${x.html}</span><i class="nth">${i + 1}</i>${i || n < 2 ? '' : '<i class="kind">Cover</i>'}<div><button type="button" data-by="-1" aria-label="Move picture ${i + 1} earlier" ${i ? '' : 'disabled'}>←</button><button type="button" data-by="1" aria-label="Move picture ${i + 1} later" ${i < n - 1 ? '' : 'disabled'}>→</button><button type="button" class="danger" data-drop aria-label="Take out picture ${i + 1}">✕</button></div></li>`).join('')
  $('post-count').textContent = over ? `One post can hold ${MOST} pictures. Take out ${n - MOST}${id ? '.' : ', or post them separately.'}` : n > 1 ? `A carousel of ${n} pictures. Visitors swipe through them in this order.` : n ? 'One picture. Add more to make it a carousel.' : 'Choose at least one picture.'
  $('post-count').className = over ? 'warn' : 'hint'
  $('post-add').textContent = n ? 'Add more pictures' : 'Choose pictures'
  $('post-go').textContent = id ? 'Save' : n > 1 ? `Post as one carousel` : 'Post'
  $('post-go').disabled = !p && (!n || over)
  $('post-split').hidden = !!id || n < 2
  $('post-split').textContent = `Post as ${n} separate posts`
}
/** Closes the window, asking first if something in it would be lost. */
async function leavePost(ask = true) {
  if (!draft || draft.busy) return
  if (ask && changed() && !await sure(draft.id ? 'Close without saving your changes?' : 'Close without posting?', 'Close')) return
  for (const p of draft.pics) if (p.url) URL.revokeObjectURL(p.url)
  draft = null
  $('post').close()
}
async function savePost() {
  if (draft.busy || $('post-go').disabled) return
  if (sending) return tellPost('Wait for the last images to finish.', true)
  const d = draft, go = $('post-go'), fresh = d.pics.filter(p => p.file), caption = $('post-caption').value, likes = $('post-likes').value, place = Math.min(Math.max(1, +$('post-place').value || d.n), state.lists.feed.length)
  const verb = d.id ? 'Saving' : 'Posting'
  d.busy = sending = true
  $('post-body').inert = true
  tellPost('')
  go.textContent = verb
  try {
    const files = new Map()
    if (fresh.length) {
      const { tickets } = await steady('POST', '/uploads', { count: fresh.length })
      await each(fresh.keys(), async i => {
        const { file, id } = fresh[i]
        try { files.set(id, { key: tickets[i].key, format: await toCloud(file, tickets[i]) }) } catch (e) { throw new Error(`${file.name} ${e.message}`) }
        go.textContent = files.size < fresh.length ? `${verb} ${files.size} of ${fresh.length}` : 'Almost done'
      })
    }
    const keys = d.pics.map(p => files.get(p.id)?.key ?? p.id)
    if (!d.id) await steady('POST', '/posts', { files: d.pics.map(p => files.get(p.id)), caption })
    else {
      if (d.own && keys.join() !== [d.own, ...d.own.more].map(i => i.key).join()) await steady('PUT', `/posts/${d.own.id}/pictures`, { keys, files: [...files.values()] })
      await api('PATCH', d.p ? `/products/${d.p.id}` : `/posts/${d.own.id}`, d.p ? { feed_caption: caption, feed_likes: likes, feed_cover: $('post-cover').value } : { caption, likes })
      if (place !== d.n) { const ids = state.lists.feed.filter(x => x !== d.id); ids.splice(place - 1, 0, d.id); await api('PUT', '/order/feed', { ids }) }
    }
    await api('GET', '/state').catch(() => {})
    d.busy = false
    leavePost(false)
    say(d.id ? 'Saved' : keys.length > 1 ? `Posted a carousel of ${keys.length} pictures` : 'Posted')
    stay(async () => { postList(); productList(); bookList() })
  } catch (e) { tellPost(`${e.message} Nothing was lost, so you can press the button again.`, true) }
  d.busy = sending = false
  $('post-body').inert = false
  if (draft) drawPics()
}
$('post-form').onsubmit = e => { e.preventDefault(); savePost() }
$('post-cancel').onclick = () => leavePost()
// The browser can close it by itself too. By the time it says so, another post may already be open.
$('post').onclose = () => { if (!$('post').open) draft = null }
$('post').oncancel = e => { if (e.target !== $('post')) return; e.preventDefault(); leavePost() }
$('post-split').onclick = async () => {
  if (sending) return tellPost('Wait for the last images to finish.', true)
  const files = draft.pics.map(p => p.file), caption = $('post-caption').value
  leavePost(false)
  await send(files, 'posts', caption)
}
$('post-remove').onclick = async () => {
  const { own, p } = draft
  if (own && !await sure(`Delete this post${own.more.length ? ` and its ${own.more.length + 1} pictures` : ''}? This can't be undone.`)) return
  leavePost(false)
  if (own) await run(() => api('DELETE', `/posts/${own.id}`), 'Deleted')
  else await run(() => api('PATCH', `/products/${p.id}`, { in_feed: false }), 'Taken out of the feed')
  stay(async () => { postList(); productList(); bookList() })
}
$('post-face').onclick = async e => { if (!e.target.closest('#post-goto')) return; const { id } = draft.p; await leavePost(); if (!draft) openItem(id) }
$('more-pics').onchange = e => { tellPost(''); addPics(e.target.files); e.target.value = '' }
const movePic = (id, to) => { const from = draft.pics.findIndex(p => p.id === id), [x] = draft.pics.splice(from, 1); draft.pics.splice(to, 0, x); drawPics() }
$('post-pics').onclick = e => {
  const li = e.target.closest('[data-id]'), by = e.target.closest('[data-by]')?.dataset.by, i = draft.pics.findIndex(p => p.id === li?.dataset.id)
  if (by) {
    movePic(li.dataset.id, i + +by)
    const now = $('post-pics').children[i + +by], same = now.querySelector(`[data-by="${by}"]`)
    ;(same.disabled ? now.querySelector('[data-by]:enabled') : same).focus()
  } else if (e.target.closest('[data-drop]')) {
    const [x] = draft.pics.splice(i, 1)
    if (x.url) URL.revokeObjectURL(x.url)
    drawPics()
    ;($('post-pics').children[Math.min(i, draft.pics.length - 1)]?.querySelector('[data-drop]') ?? $('more-pics')).focus()
  }
}
dragOrder($('post-pics'), 'li[data-id]', (id, before) => { const ids = moved(draft.pics.map(p => p.id), id, before); movePic(id, ids.indexOf(id)) })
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
  $('book-list').innerHTML = (all.length ? '<p class="hint">Visitors turn the pages in this order. Press a style to change it, or drag it to move it.</p>' : '<p class="hint">Nothing in the lookbook yet.</p>') + all.map(([name, styles], c) => `<section class="chapter" data-chapter="${c}"><div class="row"><h2>${esc(name || 'Others')}</h2>${all.length > 1 ? `<button data-chapter-move="-1" ${c ? '' : 'disabled'}>Move chapter up</button><button data-chapter-move="1" ${c < all.length - 1 ? '' : 'disabled'}>Move chapter down</button>` : ''}</div>
<ul class="cards">${styles.map(({ p, first }) => card({ id: p.id, face: image(first.i), n: ++n, badge: { one: 'Large', four: 'Small' }[p.book_size], line: p.name, label: `Change style ${n}, ${p.name}` })).join('')}</ul></section>`).join('')
}
const bookOrder = ids => stay(async () => { await run(() => api('PUT', '/order/book', { ids: ids.map(id => `product-${id}`) })); bookList() })
/** The whole order again, after one chapter has been changed. */
const withChapter = change => { const all = chapters().map(([, s]) => s.map(x => x.p.id)); change(all); return bookOrder(all.flat()) }
$('book-list').onclick = e => {
  const id = +e.target.closest('[data-id]')?.dataset.id, by = e.target.closest('[data-chapter-move]')
  if (by) { const c = +by.closest('[data-chapter]').dataset.chapter, d = c + +by.dataset.chapterMove; return withChapter(all => { [all[c], all[d]] = [all[d], all[c]] }) }
  if (id) openItem(id)
}
dragOrder($('book-list'), 'li[data-id]', (id, before) => withChapter(all => {
  const from = all.find(c => c.includes(+id)), i = before ? from.indexOf(+before) : from.length
  // A style can't leave its chapter, because that comes from who wears it.
  if (i < 0) return say('A style stays in the chapter of the model wearing it.', true)
  const next = moved(from, +id, +before || undefined); from.splice(0, from.length, ...next)
}))
dragOrder($('product-list'), 'li[data-id]', (id, before) => stay(async () => { await run(() => api('PUT', '/order/products', { ids: moved(state.products.map(p => p.id), +id, before && +before) })); productList() }))

// Adding to the lookbook: tick products that are already here, or bring a new flat lay.
let styles = null
function drawStyles() {
  const all = shots(), out = state.products.filter(p => !isIn(p, 'book') && wornBy(p, all).length)
  $('styles-hint').textContent = out.length ? 'Press the ones to add. They go at the end of their chapter.' : 'Every product with a model is already in the lookbook.'
  $('styles-list').innerHTML = out.map(p => `<li><button type="button" class="card-post" data-style="${p.id}" aria-pressed="${styles.has(p.id)}" aria-label="${esc(p.name)}"><span class="chip">${lazy(image(wornBy(p, all)[0].i))}</span><small><b>${esc(p.name)}</b></small></button></li>`).join('')
  $('styles-go').textContent = styles.size ? `Add ${count(styles.size, 'style')}` : 'Add styles'
  $('styles-go').disabled = !styles.size
}
$('new-style').onclick = () => { styles = new Set(); $('styles-say').textContent = ''; drawStyles(); $('styles').showModal(); $('styles-title').focus({ preventScroll: true }); $('styles').scrollTop = 0 }
$('styles-list').onclick = e => { const id = +e.target.closest('[data-style]')?.dataset.style; if (!id) return; styles.delete(id) || styles.add(id); drawStyles(); document.querySelector(`[data-style="${id}"]`).focus({ preventScroll: true }) }
$('styles-cancel').onclick = () => $('styles').close()
$('styles-form').onsubmit = async e => {
  e.preventDefault()
  if (!styles.size || $('styles-go').disabled) return
  const n = styles.size
  $('styles-go').disabled = true
  try {
    for (const id of [...styles]) { await api('PATCH', `/products/${id}`, { in_book: true }); styles.delete(id) }
    $('styles').close()
    say(`Added ${count(n, 'style')} to the lookbook`)
  } catch (err) { $('styles-say').textContent = err.message; drawStyles() }
  shelves()
}
$('style-flat').onchange = e => { const files = [...e.target.files]; e.target.value = ''; if (files.length) { $('styles').close(); newProducts(files, ['book']) } }
$('new-posts').onchange = e => { if (e.target.files.length) openPost(null, e.target.files); e.target.value = '' }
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
  if (name === 'products') productList()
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
const mark = e => { const kind = target(e); unmark(); if (tab === 'clients') { e.target.closest?.('[data-send]')?.classList.add('over'); return } (tab === 'products' ? $('flat-drop') : tab === 'book' ? $('new-style') : tab === 'posts' ? $('post-drop') : kind ? document.querySelector(`.shelf[data-kind=${kind}]`) : $('drop')).classList.add('over') }
addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); mark(e) } })
addEventListener('dragleave', e => { if (!e.relatedTarget) unmark() })
addEventListener('drop', e => {
  const kind = target(e)
  unmark()
  if (!e.dataTransfer.files.length) return
  e.preventDefault()
  if (item && !item.busy) { swapFlat(e.dataTransfer.files[0]); return }
  if (draft && !draft.p && !draft.busy) { addPics(e.dataTransfer.files); return }
  if ($('app').hidden || document.querySelector('dialog[open]')) return
  if (tab === 'enquiries' || tab === 'links') return
  if (tab === 'book') { newProducts(e.dataTransfer.files, ['book']); return }
  if (tab === 'clients') { const box = e.target.closest?.('[data-send]'); if (box) sendWork(box.dataset, e.dataTransfer.files); return }
  if (tab === 'posts') openPost(null, e.dataTransfer.files)
  else if (tab === 'products') newProducts(e.dataTransfer.files)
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
  render()
}
$('login').onsubmit = async e => {
  e.preventDefault()
  $('login-error').textContent = ''
  try { await api('POST', '/login', { password: $('password').value }); $('password').value = ''; await start() } catch (err) { $('login-error').textContent = err.message }
}
start().catch(signIn)
