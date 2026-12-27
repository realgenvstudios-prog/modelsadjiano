/** One function to reach Postgres. DATABASE_URL=memory gives the tests a throwaway database. */
export type Query = (text: string, values?: unknown[]) => Promise<any[]>

async function connect(): Promise<Query> {
  const url = (process.env.DATABASE_URL ?? '').trim()
  if (!url) throw new Error('Set DATABASE_URL to the Supabase connection string (Connect, Transaction pooler).')
  if (url === 'memory') {
    const { PGlite } = await import('@electric-sql/pglite')
    const lite = new PGlite()
    return async (text, values) => (await lite.query(text, values as any[])).rows
  }
  const { default: postgres } = await import('postgres')
  // The pooler hands each query to a different connection, so prepared statements can't be used,
  // and it stalls for good if a second query is sent before the first is answered.
  const hosted = !!process.env.VERCEL, idle = hosted ? 5 : 60
  const sql = postgres(url, { ssl: 'require', prepare: false, max_pipeline: 1, max: 8, idle_timeout: idle, connect_timeout: 15, onnotice: () => {} })
  const ask: Query = async (text, values) => [...await sql.unsafe(text, values as any[])]
  if (!hosted) return ask
  // Vercel freezes the server between visits, which would leave connections dead but still in use.
  // So it is asked to stay awake just long enough for them to close.
  const { waitUntil } = await import('@vercel/functions')
  let awake = 0
  return async (text, values) => {
    try { return await ask(text, values) } finally {
      if (Date.now() > awake) { awake = Date.now() + 1000; waitUntil(new Promise(r => setTimeout(r, (idle + 2) * 1000))) }
    }
  }
}
export const query = await connect()
