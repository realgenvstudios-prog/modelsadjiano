import { useEffect, useState } from 'react'
import { picture, type Shot } from './types'

type Job = { src: string; rank: number; go: (ok: boolean) => void }
const loaded = new Set<string>(), asked = new Map<string, { job: Job; done: Promise<boolean> }>()
let waiting: Job[] = [], busy = 0

function next() {
  while (busy < 3 && waiting.length) {
    const job = waiting.reduce((a, b) => b.rank < a.rank ? b : a)
    waiting = waiting.filter(j => j !== job)
    busy++
    const pic = new Image()
    pic.fetchPriority = job.rank < 2 ? 'high' : 'low'
    pic.src = job.src
    pic.decode().then(() => { loaded.add(job.src); return true }, () => false).then(ok => { busy--; asked.delete(job.src); job.go(ok); next() })
  }
}
export const ready = (src: string) => loaded.has(src)
/** Loads a picture ahead of showing it. Low ranks go first, so what someone is looking at never waits for the rest. */
export function load(src: string, rank: number): Promise<boolean> {
  if (loaded.has(src)) return Promise.resolve(true)
  const old = asked.get(src)
  if (old) { old.job.rank = Math.min(old.job.rank, rank); return old.done }
  let go!: Job['go']
  const done = new Promise<boolean>(r => { go = r }), job = { src, rank, go }
  asked.set(src, { job, done })
  waiting.push(job)
  // Everything asked for in the same moment is ranked together.
  queueMicrotask(next)
  return done
}
/** Forgets a picture nobody needs any more, unless it has started or someone wants it sooner than `rank`. */
export function drop(src: string, rank = 0) {
  const old = asked.get(src)
  if (!old || old.job.rank < rank || !waiting.includes(old.job)) return
  waiting = waiting.filter(j => j !== old.job)
  asked.delete(src)
  old.job.go(false)
}
/** The address of a picture: the small one at once, then the large one when it has arrived. */
export function useSharp(shot: Pick<Shot, 'from' | 'key'>, size: 700 | 1800, wait = false) {
  const small = picture(shot, 700), big = picture(shot, 1800), [, again] = useState(0), step = size === 1800 && !wait
  useEffect(() => {
    if (!step || ready(big)) return
    let live = true
    void load(small, 0).then(() => live && load(big, 1)).then(ok => { if (live && ok) again(n => n + 1) })
    return () => { live = false; drop(big) }
  }, [small, big, step])
  return size === 700 || (step && !ready(big)) ? small : big
}
