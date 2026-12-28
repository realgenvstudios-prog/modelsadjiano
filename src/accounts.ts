import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { query } from './db.ts'
import { S } from './store.ts'

/** Customers who sign in. Their work belongs to their clients, which point here. */
export type Account = { id: number; contact: string; name: string; pass: string; at: string; last: string | null; asked: string | null }

/** An email or a WhatsApp number in one form, so it is found however it is typed. Empty if it is neither. */
export function reach(contact: string) {
  const s = contact.trim()
  if (s.includes('@')) return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s.toLowerCase() : ''
  if (!/^[\d\s()+.-]+$/.test(s)) return ''
  const digits = s.replace(/\D/g, '').replace(/^00/, '')
  // A Ghanaian number typed without its country code.
  const full = /^0\d{9}$/.test(digits) ? `233${digits.slice(1)}` : digits
  return full.length >= 9 && full.length <= 15 && !full.startsWith('0') ? `+${full}` : ''
}

const stretch = (password: string, salt: string) => new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => e ? no(e) : ok(key)))
export async function hash(password: string) {
  const salt = randomBytes(16).toString('hex')
  return `${salt}.${(await stretch(password, salt)).toString('hex')}`
}
const nobody = await hash(randomBytes(9).toString('hex'))
/** Takes as long whether or not the account exists, so the time gives nothing away. */
export async function right(password: string, kept: string | undefined) {
  const [salt = '', key = ''] = (kept ?? nobody).split('.')
  return timingSafeEqual(await stretch(password, salt), Buffer.from(key, 'hex')) && !!kept
}

const FIELDS = 'id, contact, name, pass, at, last, asked'
export const byId = async (id: number): Promise<Account | null> => (await query(`SELECT ${FIELDS} FROM ${S}.accounts WHERE id = $1`, [id]))[0] ?? null
export const byContact = async (contact: string): Promise<Account | null> => (await query(`SELECT ${FIELDS} FROM ${S}.accounts WHERE contact = $1`, [contact]))[0] ?? null
/** Null if someone already has an account with this contact. */
export const add = async (name: string, contact: string, password: string): Promise<Account | null> =>
  (await query(`INSERT INTO ${S}.accounts (name, contact, pass, last) VALUES ($1, $2, $3, now()) ON CONFLICT (contact) DO NOTHING RETURNING ${FIELDS}`, [name, contact, await hash(password)]))[0] ?? null
export const seen = async (id: number) => { await query(`UPDATE ${S}.accounts SET last = now() WHERE id = $1`, [id]) }
export const setPassword = async (id: number, password: string): Promise<Account> =>
  (await query(`UPDATE ${S}.accounts SET pass = $2, reset = '', until = NULL, asked = NULL WHERE id = $1 RETURNING ${FIELDS}`, [id, await hash(password)]))[0]

/** Gives a client's work to an account. False if it already belongs to another one. */
export const give = async (client: number, account: number): Promise<boolean> =>
  (await query(`UPDATE ${S}.clients SET account_id = $2 WHERE id = $1 AND (account_id IS NULL OR account_id = $2) RETURNING id`, [client, account])).length > 0

/** They forgot their password. The admin sees it and sends the link to the contact on the account. */
export const askReset = async (contact: string) => { await query(`UPDATE ${S}.accounts SET asked = now() WHERE contact = $1`, [contact]) }
const print = (token: string) => createHash('sha256').update(token).digest('hex')
/** A link that sets a new password once, within a day. Only its fingerprint is kept. */
export async function startReset(id: number): Promise<string | null> {
  const token = randomBytes(24).toString('base64url')
  return (await query(`UPDATE ${S}.accounts SET reset = $2, until = now() + interval '1 day' WHERE id = $1 RETURNING id`, [id, print(token)])).length ? token : null
}
export const byReset = async (token: string): Promise<Account | null> =>
  (await query(`SELECT ${FIELDS} FROM ${S}.accounts WHERE reset = $1 AND until > now()`, [print(token)]))[0] ?? null
/** Uses the link up and sets the password in one step, so it can't work twice. */
export const finishReset = async (token: string, password: string): Promise<Account | null> =>
  (await query(`UPDATE ${S}.accounts SET pass = $2, reset = '', until = NULL, asked = NULL, last = now() WHERE reset = $1 AND until > now() RETURNING ${FIELDS}`, [print(token), await hash(password)]))[0] ?? null
/** The clients and their work stay. */
export const remove = async (id: number) => { await query(`DELETE FROM ${S}.accounts WHERE id = $1`, [id]) }
