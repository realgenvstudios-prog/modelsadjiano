import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { Account } from './Account'
import { App } from './App'
import { Client } from './Client'
import { Feed } from './Feed'
import { guard } from './guard'
import { Lookbook } from './Lookbook'
import { Store } from './Store'
import { Welcome } from './Welcome'
import './style.css'
import './store.css'
import './feed.css'
import './lookbook.css'
import './welcome.css'
import './client.css'
import './account.css'

const data = JSON.parse(document.getElementById('data')!.textContent!)
/** If something breaks, visitors get a way on instead of an empty page. */
class Safe extends Component<{ children: ReactNode }, { broken: boolean }> {
  state = { broken: false }
  static getDerivedStateFromError() { return { broken: true } }
  render() {
    if (!this.state.broken) return this.props.children
    return <main style={{ padding: '38vh 20px', textAlign: 'center', fontSize: 24 }}>This page didn’t load properly.<br /><a href={location.pathname}>Load it again</a></main>
  }
}
/** Someone who came through a private link: which page they are on, once per page and visit. */
try {
  if (data.page === 'welcome') { localStorage.setItem('link', data.code); localStorage.setItem('brand', data.brand) }
  const code = localStorage.getItem('link'), page = data.page ?? 'models', seen: string[] = JSON.parse(sessionStorage.getItem('seen') ?? '[]'), note = `${code} ${page}`
  if (code && !seen.includes(note)) {
    sessionStorage.setItem('seen', JSON.stringify([...seen, note]))
    void fetch('/seen', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code, page, first: !seen.some(s => s.startsWith(`${code} `)) }) }).catch(() => {})
  }
} catch { /* private window */ }
guard()
const show = (page: ReactNode) => createRoot(document.getElementById('root')!).render(<Safe>{page}</Safe>)
if (data.page === 'store') show(<Store data={data} />)
else if (data.page === 'feed') show(<Feed data={data} />)
else if (data.page === 'lookbook') show(<Lookbook data={data} />)
else if (data.page === 'client') show(<Client data={data} />)
else if (data.page === 'account') show(<Account data={data} />)
else if (data.page === 'welcome') show(<Welcome data={data} />)
else if (data.models.length) show(<App data={data} />)
