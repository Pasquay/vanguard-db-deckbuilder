import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { GroupBy, SearchScope, SortKey, ViewMode } from './types.ts'

export type ProductDisplay = 'cards' | 'art'

/** Holo overlay on high-rarity card images. */
export type HoloMode = 'off' | 'subtle' | 'always'

/** Everything configurable on the Card DB page. */
export interface CardDbSettings {
  // ----- Page defaults: start state -----
  /** 'defaults' = open using the defaults below; 'last' = restore the previous session. */
  rememberState: 'defaults' | 'last'
  view: ViewMode
  /** Grid view columns per row; 0 = auto-fill. */
  gridCols: number
  /** Stacked view columns per pile. */
  stackCols: number
  group: GroupBy
  sort: SortKey
  /** 'default' = each sort key's natural direction (grade/power high to low, others A-Z). */
  sortDir: 'default' | 'asc' | 'desc'
  // ----- Page defaults: filter panel -----
  filtersOpen: boolean
  /** Starting width of the filter panel in px (150-420). */
  filterWidth: number
  /** Whether the Set section of the filter panel starts open. */
  setSectionOpen: boolean
  /** How much of the Set list starts expanded. */
  setListOpen: 'collapsed' | 'eras' | 'all'
  // ----- Display -----
  /** Name/number overlay on Grid tiles. */
  showLabels: boolean
  /** Skill text length in Table view; 0 = full text. */
  tableTextLen: number
  /** Cards loaded per scroll. */
  pageSize: number
  // ----- Controls -----
  /** Which click opens the zoom popup, in every view. */
  zoomOn: 'single' | 'double'
}

/** Defaults for new decks and the deck builder. */
export interface DeckBuilderSettings {
  // ----- Page defaults: new decks -----
  /** 'latest' = the last format in the list, or a format id. */
  newFormat: string
  newRegion: 'EN' | 'JP'
  /** 'latest' = the newest banlist preset for the region, or a preset id. */
  newBanlist: string
  newStrictness: 'strict' | 'casual'
  /** Name template for new decks; see the codes in lib/deckName.ts. */
  newName: string

  // ----- Page defaults: deck view -----
  deckView: 'grid' | 'list'
  /** Cards per row in the deck grid (2-8). */
  gridCols: number
  group: GroupBy
  sort: SortKey
  /** 'default' = each sort's natural direction; asc / desc force one. */
  sortDir: 'default' | 'asc' | 'desc'
  groupsOpen: 'open' | 'collapsed'

  // ----- Page defaults: card pool -----
  poolView: 'compressed' | 'grid'
  poolSort: SortKey
  poolSortDir: 'default' | 'asc' | 'desc'
  poolFiltersOpen: boolean

  // ----- Page defaults: card controls -----
  /** Name strip on the pictures in the Grid pool. */
  poolNames: boolean
  /** Warn lets you go past the copy limit and flags it; Block stops at the limit. */
  maxCopies: 'warn' | 'block'
  /** Where rule problems show: on the cards and the panel, the panel only, or nowhere. */
  legalityWarnings: 'inline' | 'summary' | 'hidden'
  /** Pool cards loaded at first and each time you scroll to the bottom. The pool still stops at 150. */
  poolPageSize: number
  /** Export popup: whether "Label the starting vanguard and G units" starts ticked. */
  exportLabels: boolean
  /** Export popup: whether "Include card names" starts ticked. */
  exportNames: boolean

  // ----- Page defaults: panel widths (px) -----
  poolWidth: number
  previewWidth: number
}

/** Defaults for the Decks page. The list options are shared by Your Decks, Official Decks and Tournament Decks. */
export interface DecksSettings {
  // ----- Page defaults: start state -----
  /** 'defaults' = open using the settings below; 'last' = restore the previous session. */
  rememberState: 'defaults' | 'last'
  openTab: 'mine' | 'official' | 'tournament'

  // ----- Page defaults: lists (shared by every tab) -----
  view: 'grid' | 'list'
  group: 'none' | 'clan' | 'nation' | 'era'
  sort: 'default' | 'name' | 'clan' | 'nation'
  /** 'default' starts ascending; asc / desc force one direction. */
  sortDir: 'default' | 'asc' | 'desc'
  groupsOpen: 'open' | 'collapsed'

  // ----- Page defaults: Tournament tab -----
  tFiltersOpen: boolean
  tFilterWidth: number
  /** Cards per row in the Tournament grid; 0 = Auto (fills the width). */
  tGridCols: number
  /** Decks shown per group at first, and added by each "Show more". */
  tPageSize: number

  // ----- Page defaults: deck preview popup -----
  /** Spread shows every copy as its own image; Stack shows one image per card with a count. */
  previewLayout: 'spread' | 'stack'
  /** Cards per row in the popup. */
  previewCols: number
  previewGroup: 'none' | 'grade' | 'type' | 'trigger'
  previewSort: 'grade' | 'number' | 'power' | 'name' | 'trigger'
  /** 'default' starts ascending; asc / desc force one direction. */
  previewSortDir: 'default' | 'asc' | 'desc'
  previewGroupsOpen: 'open' | 'collapsed'
  /** What "Add to My Decks" does next: open the deck in the builder, or stay on the page. */
  afterAdd: 'builder' | 'stay'

  // ----- Safety -----
  confirmDelete: boolean
}

export interface ProxiesSettings {
  /** 'defaults' opens Proxies with these values every time; 'last' brings back the last sheet you used. */
  startWith: 'defaults' | 'last'
  startTab: 'page' | 'cards' | 'guides' | 'bleed' | 'image' | 'export'
  startOrder: 'deck' | 'set' | 'name' | 'grade' | 'power' | 'clan'
  rememberOrder: boolean
  pageSize: 'A4' | 'Letter' | 'Legal'
  pageOrient: 'portrait' | 'landscape'
  rows: number
  cols: number
  shiftDown: number
  /** Space between cards on the sheet, in mm. 0 = the cards touch. */
  cardGap: number
  cardPreset: 'vanguard' | 'standard' | 'sleeve'
  rotation: 'portrait' | 'landscape'
  guideOn: boolean
  guides: 'full' | 'corners' | 'dashed' | 'dash-corners' | 'none'
  guideColor: string
  thick: number
  tickLen: number
  dashCount: number
  dashLen: number
  gapLen: number
  bleedOn: boolean
  bleed: number
  bright: number
  contrast: number
  saturate: number
  vigOn: boolean
  vigStr: number
  vigReach: number
  targetDpi: number
  zoom: number
} 

export interface SetsSettings {
  /** 'defaults' opens Sets & Stats on the tab below; 'last' brings back the tab you used last. */
  startWith: 'defaults' | 'last'
  startTab: 'sets' | 'meta' | 'stats'
  /** Sets tab: how the set list is laid out. */
  setsView: 'cards' | 'rows'
  /** Sets tab: whether every era (and its set-type groups) starts expanded. */
  erasOpen: 'open' | 'collapsed'
  /** Sets tab: whether the Set impact panel starts open. */
  impactOpen: 'open' | 'collapsed'
  /** Sets tab: whether the "Other" group starts open. */
  otherOpen: 'open' | 'collapsed'
  /** Meta tab: which time window is selected first. */
  metaWindow: 'all' | 'year' | 'banlist'
  /** Stats tab, Drive odds: starting trigger count; 0 = Auto (the archetype's average). */
  driveTriggers: number
  /** Stats tab, Drive odds: starting deck size. */
  driveCards: number
}

export interface Settings {
  /** Sets & Stats page defaults. */
  sets: SetsSettings
  /** Proxies page defaults. */
  proxies: ProxiesSettings
  /** Sets page: show featured cards or official product art on each set. */
  setsDisplay: ProductDisplay
  /** Decks page (official decks): show featured cards or official product art. */
  decksDisplay: ProductDisplay
  /** Image used in the card zoom popup: 'upscaled' = sharpest, 'original' = smaller and quicker to load. */
  zoomQuality: 'upscaled' | 'original'
  /** Era names hidden from the browse screens (Card DB, sidebar, Sets). Decks still use every card. */
  hiddenEras: string[]
  /** What the search box looks in (Card DB). */
  searchScope: SearchScope
  /** Hide letter variants (-B, -W...), SGRs and SP cards from results. */
  hideAltPrints: boolean
  /** Holo overlay: off, on hover, or always on. */
  holo: HoloMode
  /** Per-page defaults. Add one block per page, e.g. decks, proxies, sets. */
  cardDb: CardDbSettings
  deckBuilder: DeckBuilderSettings
  decks: DecksSettings
}

/** Keys of the per-page default blocks inside Settings. */
export type PageKey = 'cardDb' | 'deckBuilder' | 'decks' | 'proxies' | 'sets'

export const DEFAULT_SETTINGS: Settings = {
  sets: { startWith: 'last', startTab: 'sets', setsView: 'cards', erasOpen: 'open', impactOpen: 'open', otherOpen: 'collapsed', metaWindow: 'all', driveTriggers: 0, driveCards: 50 },
  proxies: {
    startWith: 'last', startTab: 'page', startOrder: 'deck', rememberOrder: true,
    pageSize: 'A4', pageOrient: 'portrait', rows: 3, cols: 3, shiftDown: 12, cardGap: 0,
    cardPreset: 'vanguard', rotation: 'portrait',
    guideOn: true, guides: 'corners', guideColor: '#00ff00', thick: 0.2, tickLen: 4, dashCount: 3, dashLen: 1, gapLen: 1,
    bleedOn: true, bleed: 0.1,
    bright: 100, contrast: 100, saturate: 100, vigOn: false, vigStr: 10, vigReach: 10,
    targetDpi: 600, zoom: 1,
  },
  setsDisplay: 'cards',
  decksDisplay: 'cards',
  zoomQuality: 'upscaled',
  hiddenEras: [],
  searchScope: 'all',
  hideAltPrints: false,
  holo: 'always',
  cardDb: {
    rememberState: 'defaults', view: 'grid', gridCols: 6, stackCols: 6, group: 'none', sort: 'set', sortDir: 'default',
    filtersOpen: false, filterWidth: 232, setSectionOpen: true, setListOpen: 'collapsed',
    showLabels: true, tableTextLen: 220, pageSize: 100,
    zoomOn: 'single',
  },
  deckBuilder: {
    newFormat: 'latest', newRegion: 'EN', newBanlist: 'latest', newStrictness: 'strict', newName: 'New Deck {n}',
    deckView: 'grid', gridCols: 4, group: 'grade', sort: 'grade', sortDir: 'default', groupsOpen: 'open',
    poolView: 'grid', poolSort: 'set', poolSortDir: 'default', poolFiltersOpen: true,
    poolNames: true, maxCopies: 'warn', legalityWarnings: 'inline', poolPageSize: 50,
    exportLabels: true, exportNames: true,
    poolWidth: 380, previewWidth: 300,
  },
  decks: {
    rememberState: 'last', openTab: 'mine',
    view: 'grid', group: 'era', sort: 'default', sortDir: 'default', groupsOpen: 'open',
    tFiltersOpen: true, tFilterWidth: 220, tGridCols: 6, tPageSize: 100,
    previewLayout: 'spread', previewCols: 8, previewGroup: 'grade', previewSort: 'grade', previewSortDir: 'default', previewGroupsOpen: 'open',
    afterAdd: 'builder',
    confirmDelete: true,
  },
}

const LS_KEY = 'vg-settings-v1'

/** Keep only known keys; anything missing or of the wrong type falls back to its default. */
function mergeDefaults<T>(def: T, raw: unknown): T {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def
  const src = raw as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, d] of Object.entries(def as Record<string, unknown>)) {
    const r = src[k]
    if (Array.isArray(d)) out[k] = Array.isArray(r) ? r.filter((x) => typeof x === 'string') : d
    else if (d && typeof d === 'object') out[k] = mergeDefaults(d, r)
    else out[k] = r !== undefined && typeof r === typeof d ? r : d
  }
  return out as T
}

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}')
    const s = mergeDefaults(DEFAULT_SETTINGS, raw)
    // These two used to live in the Card DB block: carry any saved values over.
    const old = raw && typeof raw === 'object' ? raw.cardDb : null
    if (old && typeof old === 'object') {
      if (raw.searchScope === undefined && (old.searchScope === 'name' || old.searchScope === 'nameText' || old.searchScope === 'all')) s.searchScope = old.searchScope
      if (raw.hideAltPrints === undefined && typeof old.hideAltPrints === 'boolean') s.hideAltPrints = old.hideAltPrints
    }
    return s
  } catch {
    return DEFAULT_SETTINGS
  }
}

interface SettingsCtx {
  settings: Settings
  update: (patch: Partial<Settings>) => void
  /** Change some fields of one page's defaults. */
  updatePage: <K extends PageKey>(page: K, patch: Partial<Settings[K]>) => void
  /** Restore one page's defaults. */
  resetPage: (page: PageKey) => void
  reset: () => void
}

const Ctx = createContext<SettingsCtx>({
  settings: DEFAULT_SETTINGS,
  update: () => {},
  updatePage: () => {},
  resetPage: () => {},
  reset: () => {},
})

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(loadSettings)

  useEffect(() => {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(settings))
    } catch { /* storage unavailable: settings last for this session only */ }
  }, [settings])

  const update = useCallback((patch: Partial<Settings>) => setSettings((p) => ({ ...p, ...patch })), [])
  const updatePage = useCallback(<K extends PageKey>(page: K, patch: Partial<Settings[K]>) =>
    setSettings((p) => ({ ...p, [page]: { ...p[page], ...patch } })), [])
  const resetPage = useCallback((page: PageKey) =>
    setSettings((p) => ({ ...p, [page]: DEFAULT_SETTINGS[page] })), [])
  const reset = useCallback(() => setSettings(DEFAULT_SETTINGS), [])
  const value = useMemo(() => ({ settings, update, updatePage, resetPage, reset }), [settings, update, updatePage, resetPage, reset])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export const useSettings = () => useContext(Ctx)