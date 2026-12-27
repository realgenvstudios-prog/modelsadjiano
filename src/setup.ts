import { setup } from './store.ts'

await setup()
console.log('The database is ready.')
process.exit(0)
