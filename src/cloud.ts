import { createHash } from 'node:crypto'
import * as store from './store.ts'

type Account = { name: string; key: string; secret: string }
/** Reads the one-line setting Cloudinary shows on its dashboard: cloudinary://key:secret@name */
export function parseAccount(line = ''): Account | null {
  // The dashboard shows the key and secret as <your_api_key>, and the brackets often stay when they are filled in.
  const m = /^(?:CLOUDINARY_URL=)?cloudinary:\/\/<?([^:<>\s]+)>?:<?([^@<>\s]+)>?@<?([\w-]+)>?/.exec(line.trim())
  if (!m || /your_api/i.test(m[1]! + m[2]!)) return null
  return { key: m[1]!, secret: m[2]!, name: m[3]! }
}
function connect() {
  const a = parseAccount(process.env.CLOUDINARY_URL)
  if (!a) throw new Error('Set CLOUDINARY_URL to the line on the Cloudinary dashboard. It looks like cloudinary://key:secret@name')
  return a
}
const account = connect()
export const NAME = account.name
export const HOST = 'https://res.cloudinary.com', API = 'https://api.cloudinary.com'
/** Where every web image lives, followed by its key and size. */
export const MEDIA = `${HOST}/${NAME}/image/upload/models/`

const original = (key: string) => `models/originals/${key}`
const sha1 = (s: string) => createHash('sha1').update(s)
export const sign = (params: Record<string, string>, secret: string) =>
  sha1(Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&') + secret).digest('hex')
const signed = (params: Record<string, string>) => {
  const all = { ...params, timestamp: String(Math.floor(Date.now() / 1000)) }
  return { ...all, api_key: account.key, signature: sign(all, account.secret) }
}
async function answer(res: Response) {
  const body: any = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`Cloudinary: ${body?.error?.message || res.status}`)
  return body
}

/** Lets a browser send one original straight to Cloudinary. Originals are private there. */
export const ticket = (key: string) => ({
  key, url: `${API}/v1_1/${NAME}/image/upload`,
  fields: signed({ public_id: original(key), type: 'private', allowed_formats: 'png,jpg,webp,heic,tiff' }),
})
/** Cloudinary only finds a private file when its type is in the address. */
export function originalUrl(key: string, format: string) {
  return privateUrl(`${original(key)}.${format}`)
}
function privateUrl(file: string, change = '') {
  const mark = sha1(change + file + account.secret).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').slice(0, 8)
  return `${HOST}/${NAME}/image/private/s--${mark}--/${change}v1/${file}`
}
/** A web size of a client's finished picture without the preview mark. */
export const cleanUrl = (key: string, size: number) => privateUrl(`models/${key}-${size}.webp`)
/** The original as it was uploaded, saved under its own file name. */
export const downloadUrl = (key: string, format: string) => privateUrl(`${original(key)}.${format}`, 'fl_attachment/')
/** Cloudinary packs the originals itself. The address works for an hour. */
export function zipUrl(name: string, keys: string[]) {
  const ids = keys.map(original), rest = { mode: 'download', target_format: 'zip', type: 'private', flatten_folders: 'true', use_original_filename: 'true',
    target_public_id: name.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim() || 'Pictures' }
  const { public_ids, ...sent }: Record<string, string> = signed({ ...rest, public_ids: ids.join(',') })
  return `${API}/v1_1/${NAME}/image/generate_archive?${new URLSearchParams([...Object.entries(sent), ...ids.map(id => ['public_ids[]', id])])}`
}
export async function fetchOriginal(key: string, format: string) {
  const res = await fetch(originalUrl(key, format), { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`Cloudinary: ${res.headers.get('x-cld-error') || res.status}`)
  return Buffer.from(await res.arrayBuffer())
}
export async function fetchImage(key: string, size: number) {
  const res = await fetch(`${MEDIA}${key}-${size}.webp`, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`Cloudinary: ${res.status} for ${key}`)
  return Buffer.from(await res.arrayBuffer())
}
export async function put(key: string, size: number, file: Buffer, type: 'upload' | 'private' = 'upload') {
  const form = new FormData()
  for (const [k, v] of Object.entries(signed({ public_id: `models/${key}-${size}`, overwrite: 'true', ...(type === 'private' && { type }) }))) form.append(k, v)
  form.append('file', new Blob([new Uint8Array(file)], { type: 'image/webp' }), 'image.webp')
  await answer(await fetch(`${API}/v1_1/${NAME}/image/upload`, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) }))
}

/** Keeps a second original, for when a picture is copied somewhere else. */
export async function putOriginal(key: string, file: Buffer) {
  const { url, fields } = ticket(key), form = new FormData()
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  form.append('file', new Blob([new Uint8Array(file)]), 'original')
  await answer(await fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(60_000) }))
}

async function remove(type: 'upload' | 'private', ids: string[]) {
  const form = new URLSearchParams({ invalidate: 'true' })
  for (const id of ids) form.append('public_ids[]', id)
  await answer(await fetch(`${API}/v1_1/${NAME}/resources/image/${type}`, {
    method: 'DELETE', body: form, signal: AbortSignal.timeout(30_000),
    headers: { authorization: `Basic ${Buffer.from(`${account.key}:${account.secret}`).toString('base64')}` },
  }))
}
/** Clears images no model uses any more. If Cloudinary can't be reached they stay listed for next time. */
export async function sweep() {
  try {
    for (let keys = await store.dueImages(); keys.length; keys = await store.dueImages()) {
      // Clients' pictures also have private copies without the preview mark.
      const web = keys.flatMap(k => [`models/${k}-700`, `models/${k}-1800`])
      await Promise.all([remove('upload', web), remove('private', keys.map(original)), remove('private', web)])
      await store.cleared(keys)
    }
  } catch (e) { console.error((e as Error).message) }
}
