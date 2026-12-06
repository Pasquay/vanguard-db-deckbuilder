import { useSyncExternalStore } from 'react'
import { EMPTY_FILTERS } from './types.ts'
import type { Filters, GroupBy, SortDir, SortKey, ViewMode } from './types.ts'

/** Everything a search preset (or the remembered last session) stores about the Card DB search. */
export interface SearchState {
  filters: Filters
  group: GroupBy
  sort: SortKey
  /** null = the sort key's natural direction. */
  sortDir: SortDir | null
}

export interface SearchPreset extends SearchState {
  id: string
  name: string
}

/** Last Card DB session: the search plus how it was laid out. */
export interface LastState extends SearchState {
  view: ViewMode
  gridCols: number
  stackCols: number
  showFilters: boolean
  filterW: number
}

const VIEWS: ViewMode[] = ['table', 'compressed', 'grid', 'stacked']
const GROUPS: GroupBy[] = ['none', 'grade', 'card_type', 'clan', 'nation', 'set_code', 'trigger_type', 'era']
const SORTS: SortKey[] = ['set', 'name', 'grade', 'power', 'clan']

const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const nums = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : [])
const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d

export function cleanFilters(raw: unknown): Filters {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    ...EMPTY_FILTERS,
    query: typeof r.query === 'string' ? r.query : '',
    clans: strs(r.clans),
    nations: strs(r.nations),
    grades: nums(r.grades),
    card_types: strs(r.card_types),
    trigger_types: strs(r.trigger_types),
    sets: strs(r.sets),
    rarities: strs(r.rarities),
    eras: strs(r.eras),
  }
}

function cleanState(raw: unknown): SearchState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    filters: cleanFilters(r.filters),
    group: GROUPS.includes(r.group as GroupBy) ? (r.group as GroupBy) : 'none',
    sort: SORTS.includes(r.sort as SortKey) ? (r.sort as SortKey) : 'set',
    sortDir: r.sortDir === 'asc' || r.sortDir === 'desc' ? r.sortDir : null,
  }
}

// ---------- Presets (kept apart from settings so "Reset" never deletes them) ----------

const PRESETS_KEY = 'vg-presets-v1'

function loadPresets(): SearchPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESETS_KEY) ?? '[]')
    if (!Array.isArray(raw)) return []
    return raw
      .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
      .map((p) => ({ id: p.id as string, name: p.name as string, ...cleanState(p) }))
  } catch {
    return []
  }
}

let presets: SearchPreset[] = loadPresets()
const listeners = new Set<() => void>()

function commit(next: SearchPreset[]) {
  presets = next
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(next))
  } catch { /* storage unavailable: presets last for this session only */ }
  listeners.forEach((l) => l())
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

export const presetStore = {
  add(name: string, state: SearchState): SearchPreset {
    const p: SearchPreset = { id: newId(), name, ...state }
    commit([...presets, p])
    return p
  },
  update(id: string, patch: Partial<Omit<SearchPreset, 'id'>>) {
    commit(presets.map((p) => (p.id === id ? { ...p, ...patch } : p)))
  },
  remove(id: string) {
    commit(presets.filter((p) => p.id !== id))
  },
  clear() {
    commit([])
  },
}

export function usePresets(): SearchPreset[] {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => presets,
  )
}

// ---------- Last session ----------

const LAST_KEY = 'vg-cardDb-last-v1'

export function loadLast(): LastState | null {
  try {
    const raw = localStorage.getItem(LAST_KEY)
    if (!raw) return null
    const r = JSON.parse(raw) as Record<string, unknown>
    return {
      ...cleanState(r),
      view: VIEWS.includes(r.view as ViewMode) ? (r.view as ViewMode) : 'grid',
      gridCols: clamp(r.gridCols, 0, 12, 6),
      stackCols: clamp(r.stackCols, 1, 8, 2),
      showFilters: r.showFilters === true,
      filterW: clamp(r.filterW, 150, 420, 232),
    }
  } catch {
    return null
  }
}

export function clearLast() {
  try {
    localStorage.removeItem(LAST_KEY)
  } catch { /* ignore */ }
}

export function saveLast(s: LastState) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(s))
  } catch { /* ignore */ }
}