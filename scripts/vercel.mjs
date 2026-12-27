// Vercel serves files from public/ only, so its build puts the scripts, styles and font there.
import { cpSync } from 'node:fs'

if (!process.env.VERCEL) throw new Error('Only for the Vercel build. On a computer the server finds these files itself.')
cpSync('dist/assets', 'public/app/assets', { recursive: true })
cpSync('node_modules/@fontsource-variable/familjen-grotesk/files', 'public/font', { recursive: true })
