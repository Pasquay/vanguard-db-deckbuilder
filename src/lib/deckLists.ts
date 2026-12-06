import { useEffect, useRef } from 'react'
import type { UIEvent } from 'react'
import type { Settings } from './settings.tsx'

/** Shared list options for the Decks page (Your Decks, Official, Tournament). */
export type DecksSettings = Settings['decks']

const KEY = 'vg-decks-last-v1'

type Saved = Record<string, Record<string, unknown>>

function readAll(): Saved {
  try {
    const raw = sessionStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Saved) : {}
  } catch {
    return {}
  }
}

/** Remember where a part of the Decks page was left. */
export function saveLast(tab: string, value: Record<string, unknown>) {
  try {
    const all = readAll()
    sessionStorage.setItem(KEY, JSON.stringify({ ...all, [tab]: { ...(all[tab] ?? {}), ...value } }))
  } catch {
    // Storage can be blocked; the page still works.
  }
}

const SIG_KEY = 'vg-decks-sig-v1'

/** What the page remembered for a tab. If any Decks setting changed since it was saved, the old memory is dropped so the new setting wins. */
const lastOf = (dk: DecksSettings, tab: string): Record<string, unknown> => {
  try {
    const sig = JSON.stringify(dk)
    if (sessionStorage.getItem(SIG_KEY) !== sig) {
      sessionStorage.removeItem(KEY)
      sessionStorage.removeItem('vg-decks-scroll-v1')
      sessionStorage.setItem(SIG_KEY, sig)
    }
  } catch {
    // Storage can be blocked; the page still works.
  }
  return dk.rememberState === 'last' ? (readAll()[tab] ?? {}) : {}
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback
}
const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
const numOr = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const numMap = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {}
  if (v && typeof v === 'object') {
    for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === 'number' && n > 0) out[k] = n
  }
  return out
}

const VIEWS = ['grid', 'list'] as const

/** Direction from the settings: Automatic and Ascending both start ascending. */
const startAsc = (dk: DecksSettings) => dk.sortDir !== 'desc'

/** Tab to show when the Decks page opens. */
export function subInit(dk: DecksSettings) {
  const l = lastOf(dk, 'page')
  return pick(l.sub, ['mine', 'official', 'tournament', 'community'] as const, dk.openTab)
}

export function mineInit(dk: DecksSettings) {
  const l = lastOf(dk, 'mine')
  return {
    view: pick(l.view, VIEWS, dk.view),
    groupBy: pick(l.groupBy, ['none', 'clan', 'nation', 'era'] as const, dk.group),
    sortBy: pick(l.sortBy, ['name', 'clan', 'nation', 'modified', 'cards'] as const, dk.sort === 'default' ? 'name' : dk.sort),
    sortAsc: bool(l.sortAsc, startAsc(dk)),
    clans: strArr(l.clans),
  }
}

export function officialInit(dk: DecksSettings) {
  const l = lastOf(dk, 'official')
  return {
    kind: pick(l.kind, ['trial', 'icon', 'legend', 'other'] as const, 'trial'),
    view: pick(l.view, VIEWS, dk.view),
    groupBy: pick(l.groupBy, ['none', 'clan', 'nation', 'era'] as const, dk.group),
    sortBy: pick(l.sortBy, ['default', 'name', 'clan', 'nation', 'set'] as const, dk.sort),
    sortAsc: bool(l.sortAsc, startAsc(dk)),
    clans: strArr(l.clans),
  }
}

export function tournamentInit(dk: DecksSettings) {
  const l = lastOf(dk, 'tournament')
  // Tournament decks have no era, so Era groups by year there.
  const group = dk.group === 'era' ? 'year' : dk.group
  return {
    view: pick(l.view, VIEWS, dk.view),
    groupBy: pick(l.groupBy, ['none', 'clan', 'nation', 'format', 'year'] as const, group),
    sortBy: pick(l.sortBy, ['default', 'name', 'clan', 'nation'] as const, dk.sort),
    sortAsc: bool(l.sortAsc, startAsc(dk)),
    format: typeof l.format === 'string' ? l.format : 'all',
    nations: strArr(l.nations),
    shown: numMap(l.shown),
    cols: numOr(l.cols, dk.tGridCols),
    showFilters: bool(l.showFilters, dk.tFiltersOpen),
    filterW: numOr(l.filterW, dk.tFilterWidth),
    pageSize: dk.tPageSize,
  }
}

/** Row background: two close shades so neighbouring rows are easy to tell apart. */
export const zebra = (i: number) => (i % 2 === 0 ? 'bg-slate-950/50' : 'bg-blue-950/40')

/** Whether a group is shut, given the Groups start setting. `toggled` holds the groups flipped from the start state. */
export const isShut = (startOpen: boolean, toggled: Set<string>, key: string) => (startOpen ? toggled.has(key) : !toggled.has(key))

const SCROLL_KEY = 'vg-decks-scroll-v1'

function readScroll(key: string): number {
  try {
    const v = (JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? '{}') as Record<string, unknown>)[key]
    return typeof v === 'number' && v > 0 ? v : 0
  } catch {
    return 0
  }
}

function writeScroll(key: string, top: number) {
  try {
    const all = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? '{}') as Record<string, number>
    all[key] = Math.round(top)
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify(all))
  } catch {
    // Storage can be blocked; the page still works.
  }
}

/** Remembers how far a scrolling box is scrolled. When `remember` is on, it puts the box back there when it returns. It retries for a few seconds because the lists load after the page opens. */
export function useScrollMemory(key: string, remember: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!remember) return
    const target = readScroll(key)
    let tries = 0
    if (ref.current) ref.current.scrollTop = 0
    const id = window.setInterval(() => {
      const el = ref.current
      tries++
      if (el) {
        const max = el.scrollHeight - el.clientHeight
        if (el.scrollTop > 2) { window.clearInterval(id); return } // you scrolled first
        if (target <= max || tries >= 30) {
          el.scrollTop = Math.min(target, Math.max(0, max))
          window.clearInterval(id)
        }
      } else if (tries >= 30) {
        window.clearInterval(id)
      }
    }, 100)
    return () => window.clearInterval(id)
  }, [key, remember])
  const onScroll = (e: UIEvent<HTMLDivElement>) => writeScroll(key, e.currentTarget.scrollTop)
  return { ref, onScroll }
}