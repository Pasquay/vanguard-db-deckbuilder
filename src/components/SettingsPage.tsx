import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { DEFAULT_SETTINGS, useSettings } from '../lib/settings.tsx'
import type { CardDbSettings, DecksSettings, PageKey, ProductDisplay, ProxiesSettings, Settings } from '../lib/settings.tsx'
import type { CardRecord, GroupBy, IndexMeta, SearchScope, SortKey, ViewMode } from '../lib/types.ts'
import { presetStore, usePresets } from '../lib/presets.ts'
import type { SearchPreset } from '../lib/presets.ts'
import PresetEditor from './PresetEditor.tsx'
import { BAN_PRESETS, FORMATS, latestPreset } from '../lib/rules.ts'
import { DEFAULT_NAME_TEMPLATE, NAME_CODES, SAMPLE_VALUES, fillCreationCodes, fillName, todayISO } from '../lib/deckName.ts'
import { desktop } from '../lib/desktop.ts'
import type { UpdateState } from '../lib/desktop.ts'
import { IconGrid, IconLayers, IconLibrary, IconSliders, IconX } from './icons.tsx'

// Flip to true once product art is wired into the Sets and Decks pages.
const ART_READY = false

// ---------- Registry ----------
// Every setting has a CATEGORY (what kind of setting it is) and a GROUP
// (what it applies to: everything, or one page). To add a setting:
//   1. add its field + default in lib/settings.tsx
//   2. add one entry to SETTINGS below (category, group, optional section)
// It then appears in its category, in the left nav and in search.
// New page: add a block in lib/settings.tsx (+ PageKey), then a GROUPS entry.
// New category: extend CategoryId and CATEGORIES.

type CategoryId = 'display' | 'pages' | 'controls' | 'directory'

interface Category { id: CategoryId; label: string; blurb: string; icon: ReactNode }

const CATEGORIES: Category[] = [
  { id: 'display', label: 'Display', blurb: 'How things look and how much is shown.', icon: <IconGrid /> },
  { id: 'pages', label: 'Page defaults', blurb: 'The state each page starts in when you open it.', icon: <IconLayers /> },
  { id: 'controls', label: 'Controls', blurb: 'Behaviour and interaction.', icon: <IconSliders /> },
  { id: 'directory', label: 'Directory', blurb: 'Where your card library lives and what is in it.', icon: <IconLibrary /> },
]

/** What a setting applies to. Shown as a divider inside each category. */
interface Group { id: string; label: string; page?: PageKey; note?: string }

const GROUPS: Group[] = [
  { id: 'global', label: 'Global', note: 'Applies to every page' },
  { id: 'cardDb', label: 'Card DB', page: 'cardDb' },
  { id: 'deckBuilder', label: 'Deck Builder', page: 'deckBuilder' },
  { id: 'decks', label: 'Decks', page: 'decks' },
  { id: 'proxies', label: 'Proxies', page: 'proxies' },
  { id: 'sets', label: 'Sets & Stats', page: 'sets' },
]

interface RenderCtx {
  settings: Settings
  update: (patch: Partial<Settings>) => void
  updatePage: <K extends PageKey>(page: K, patch: Partial<Settings[K]>) => void
  /** The card library, for the preset editor. Empty until the index has loaded. */
  cards: CardRecord[]
  meta: IndexMeta | null
}

interface SettingDef {
  id: string
  category: CategoryId
  group: string
  /** Optional small sub-heading inside a group; keep a section's settings together. */
  section?: string
  title: string
  desc: string
  /** Extra words the search should match (synonyms, related terms). */
  keywords?: string[]
  /** Field names this setting owns (inside its page block, or top-level for Global); used by Reset. */
  fields?: string[]
  /** Put the control under the text instead of beside it (wide controls). */
  stacked?: boolean
  render: (ctx: RenderCtx) => ReactNode
}

interface Opt<T extends string | number> { value: T; label: string; disabled?: boolean }

const DISPLAY_OPTS: Opt<ProductDisplay>[] = [
  { value: 'cards', label: 'Featured cards' },
  { value: 'art', label: 'Product art', disabled: !ART_READY },
]

const VIEW_OPTS: Opt<ViewMode>[] = [
  { value: 'table', label: 'Table' },
  { value: 'compressed', label: 'Cards' },
  { value: 'grid', label: 'Grid' },
  { value: 'stacked', label: 'Stacked' },
]

const GROUP_OPTS: Opt<GroupBy>[] = [
  { value: 'none', label: 'None' },
  { value: 'grade', label: 'Grade' },
  { value: 'card_type', label: 'Card type' },
  { value: 'clan', label: 'Clan' },
  { value: 'nation', label: 'Nation' },
  { value: 'set_code', label: 'Set' },
  { value: 'trigger_type', label: 'Trigger' },
]

const SORT_OPTS: Opt<SortKey>[] = [
  { value: 'set', label: 'Set' },
  { value: 'name', label: 'Name' },
  { value: 'grade', label: 'Grade' },
  { value: 'power', label: 'Power' },
  { value: 'clan', label: 'Clan' },
]

const SET_LIST_OPTS: Opt<CardDbSettings['setListOpen']>[] = [
  { value: 'collapsed', label: 'Collapsed' },
  { value: 'eras', label: 'Eras open' },
  { value: 'all', label: 'Everything open' },
]

const TABLE_TEXT_OPTS: Opt<number>[] = [
  { value: 120, label: 'Short (120 characters)' },
  { value: 220, label: 'Medium (220 characters)' },
  { value: 400, label: 'Long (400 characters)' },
  { value: 0, label: 'Full text' },
]

const PAGE_SIZE_OPTS: Opt<number>[] = [25, 50, 100, 200].map((n) => ({ value: n, label: `${n} cards` }))

const HOLO_OPTS: Opt<Settings['holo']>[] = [
  { value: 'off', label: 'Off' },
  { value: 'subtle', label: 'On hover' },
  { value: 'always', label: 'Always on' },
]

const ZOOM_OPTS: Opt<CardDbSettings['zoomOn']>[] = [
  { value: 'single', label: 'Single click' },
  { value: 'double', label: 'Double click' },
]

const REMEMBER_OPTS: Opt<CardDbSettings['rememberState']>[] = [
  { value: 'defaults', label: 'My defaults' },
  { value: 'last', label: 'Where I left off' },
]

const ZOOM_QUALITY_OPTS: Opt<Settings['zoomQuality']>[] = [
  { value: 'upscaled', label: 'Upscaled' },
  { value: 'original', label: 'Original' },
]

const SORT_DIR_OPTS: Opt<CardDbSettings['sortDir']>[] = [
  { value: 'default', label: 'Automatic' },
  { value: 'asc', label: 'Ascending' },
  { value: 'desc', label: 'Descending' },
]

const DECK_VIEW_OPTS: Opt<'grid' | 'list'>[] = [
  { value: 'grid', label: 'Grid' },
  { value: 'list', label: 'List' },
]

const DECK_GROUP_OPTS: Opt<GroupBy>[] = [
  { value: 'none', label: 'None' },
  { value: 'grade', label: 'Grade' },
  { value: 'card_type', label: 'Card type' },
  { value: 'clan', label: 'Clan' },
  { value: 'nation', label: 'Nation' },
  { value: 'trigger_type', label: 'Trigger' },
  { value: 'era', label: 'Era' },
]

const GROUPS_OPEN_OPTS: Opt<'open' | 'collapsed'>[] = [
  { value: 'open', label: 'Open' },
  { value: 'collapsed', label: 'Collapsed' },
]

const POOL_VIEW_OPTS: Opt<'compressed' | 'grid'>[] = [
  { value: 'grid', label: 'Grid' },
  { value: 'compressed', label: 'Cards' },
]

const POOL_FILTERS_OPTS: Opt<'open' | 'closed'>[] = [
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
]

const POOL_PAGE_OPTS: Opt<number>[] = [25, 50, 100].map((n) => ({ value: n, label: `${n} cards` }))

const PROXY_START_OPTS: Opt<ProxiesSettings['startWith']>[] = [
  { value: 'defaults', label: 'My defaults' },
  { value: 'last', label: 'Where I left off' },
]
const PROXY_TAB_OPTS: Opt<ProxiesSettings['startTab']>[] = [
  { value: 'page', label: 'Page' }, { value: 'cards', label: 'Cards' }, { value: 'guides', label: 'Guides' },
  { value: 'bleed', label: 'Bleed' }, { value: 'image', label: 'Image' }, { value: 'export', label: 'Export' },
]
const PROXY_ORDER_OPTS: Opt<ProxiesSettings['startOrder']>[] = [
  { value: 'deck', label: 'Deck order' }, { value: 'set', label: 'Set' }, { value: 'name', label: 'Name' },
  { value: 'grade', label: 'Grade' }, { value: 'power', label: 'Power' }, { value: 'clan', label: 'Clan' },
]
const PROXY_PAGE_OPTS: Opt<ProxiesSettings['pageSize']>[] = [
  { value: 'A4', label: 'A4' }, { value: 'Letter', label: 'Letter' }, { value: 'Legal', label: 'Legal' },
]
const PROXY_ORIENT_OPTS: Opt<ProxiesSettings['pageOrient']>[] = [
  { value: 'portrait', label: 'Portrait' }, { value: 'landscape', label: 'Landscape' },
]
const PROXY_CARD_OPTS: Opt<ProxiesSettings['cardPreset']>[] = [
  { value: 'vanguard', label: 'Vanguard / Yu-Gi-Oh! (59×86)' },
  { value: 'standard', label: 'MTG / Pokémon (63×88)' },
  { value: 'sleeve', label: 'Sleeve VG (63×88, stretched)' },
]
const PROXY_GUIDE_OPTS: Opt<ProxiesSettings['guides']>[] = [
  { value: 'full', label: 'Full lines' }, { value: 'corners', label: 'Corners' }, { value: 'dashed', label: 'Dashed lines' },
  { value: 'dash-corners', label: 'Dashed corners' }, { value: 'none', label: 'None' },
]

function pxDef<K extends keyof ProxiesSettings>(
  key: K, section: string, title: string, desc: string,
  control: (value: ProxiesSettings[K], set: (v: ProxiesSettings[K]) => void) => ReactNode,
  keywords: string[] = [],
): SettingDef {
  return {
    id: `proxies.${key}`, category: 'pages', group: 'proxies', section, fields: [key], title, desc,
    keywords: ['proxy', 'proxies', 'print', 'sheet', ...keywords],
    render: ({ settings, updatePage }) =>
      control(settings.proxies[key], (v) => updatePage('proxies', { [key]: v } as Partial<ProxiesSettings>)),
  }
}

const PROXY_SETTINGS: SettingDef[] = [
  // ----- Start -----
  pxDef('startWith', 'Start', 'Starts with',
    'My defaults opens Proxies with the values on this page every time. Where I left off brings back the sheet settings you last used there.',
    (v, set) => <Segmented value={v} options={PROXY_START_OPTS} onChange={set} />, ['remember', 'last', 'defaults']),
  pxDef('startTab', 'Start', 'Starting tab',
    'Which tab of the options panel is open when Proxies opens.',
    (v, set) => <Select value={v} options={PROXY_TAB_OPTS} onChange={set} />, ['tab', 'panel', 'section']),
  pxDef('startOrder', 'Start', 'Starting order',
    'The card order for decks that have no saved order of their own.',
    (v, set) => <Select value={v} options={PROXY_ORDER_OPTS} onChange={set} />, ['order', 'sort']),
  pxDef('rememberOrder', 'Start', 'Remember each deck\'s order',
    'Each deck keeps its own order, including a dragged one, and returns to it. Off: every deck opens in the starting order.',
    (v, set) => <Toggle value={v} onChange={set} />, ['order', 'remember', 'custom', 'drag']),
  // ----- Page -----
  pxDef('pageSize', 'Page', 'Page size',
    'Paper size the sheets are laid out on. Custom sizes are still available on the Proxies page.',
    (v, set) => <Segmented value={v} options={PROXY_PAGE_OPTS} onChange={set} />, ['paper', 'a4', 'letter', 'legal']),
  pxDef('pageOrient', 'Page', 'Page orientation', 'Which way the page is turned.',
    (v, set) => <Segmented value={v} options={PROXY_ORIENT_OPTS} onChange={set} />, ['portrait', 'landscape']),
  pxDef('rows', 'Page', 'Rows', 'How many rows of cards fit on a page.',
    (v, set) => <Stepper value={v} min={1} max={6} suffix={v === 1 ? 'row' : 'rows'} onChange={set} />, ['grid']),
  pxDef('cols', 'Page', 'Columns', 'How many columns of cards fit on a page.',
    (v, set) => <Stepper value={v} min={1} max={6} suffix={v === 1 ? 'column' : 'columns'} onChange={set} />, ['grid']),
  pxDef('cardGap', 'Page', 'Card spacing', 'Space between cards on the sheet, so there is room to cut along each card. 0 means the cards touch.',
    (v, set) => <Slider value={v} min={0} max={10} step={0.5} unit="mm" onChange={set} />, ['gap', 'gutter', 'margin', 'between', 'space']),
  pxDef('shiftDown', 'Page', 'Shift down', 'Moves the whole card grid down from the top of the page.',
    (v, set) => <Slider value={v} min={0} max={40} step={0.5} unit="mm" onChange={set} />, ['offset', 'margin', 'top']),
  // ----- Cards -----
  pxDef('cardPreset', 'Cards', 'Card size',
    'MTG size zooms and crops the art to fill the card. Sleeve VG stretches the whole card to 63×88 with nothing cropped. Custom sizes are still available on the Proxies page.',
    (v, set) => <Select value={v} options={PROXY_CARD_OPTS} onChange={set} />, ['size', 'mtg', 'sleeve', 'stretch', 'vanguard']),
  pxDef('rotation', 'Cards', 'Card rotation', 'Turns every card on the sheet.',
    (v, set) => <Segmented value={v} options={PROXY_ORIENT_OPTS} onChange={set} />, ['rotate', 'portrait', 'landscape']),
  // ----- Guides -----
  pxDef('guideOn', 'Guides', 'Guidelines', 'The cut lines drawn on the sheet. Off hides all of them.',
    (v, set) => <Toggle value={v} onChange={set} />, ['cut', 'lines', 'guides']),
  pxDef('guides', 'Guides', 'Guideline style',
    'Full draws continuous lines, Corners draws short ticks at each card corner, Dashed draws dashed lines and Dashed corners draws dashed ticks.',
    (v, set) => <Select value={v} options={PROXY_GUIDE_OPTS} onChange={set} />, ['cut', 'corners', 'dashed', 'full']),
  pxDef('guideColor', 'Guides', 'Guideline color', 'The color of the cut lines.',
    (v, set) => (
      <div className="flex items-center gap-2">
        <input type="color" value={v} onChange={(e) => set(e.target.value)} className="w-10 h-7 rounded border border-slate-700 bg-slate-900 cursor-pointer" />
        <span className="text-xs text-slate-500">{v}</span>
      </div>
    ), ['colour', 'green']),
  pxDef('thick', 'Guides', 'Guideline thickness', 'How thick the cut lines are.',
    (v, set) => <Slider value={v} min={0.1} max={2} step={0.1} unit="mm" onChange={set} />, ['width', 'line']),
  pxDef('tickLen', 'Guides', 'Corner tick length', 'Length of each corner tick. Used by Corners and Dashed corners.',
    (v, set) => <Slider value={v} min={1} max={15} step={0.1} unit="mm" onChange={set} />, ['corner', 'tick']),
  pxDef('dashCount', 'Guides', 'Dashes per corner', 'How many dashes each corner tick has. Used by Dashed corners.',
    (v, set) => <Stepper value={v} min={1} max={8} suffix={v === 1 ? 'dash' : 'dashes'} onChange={set} />, ['corner', 'dash']),
  pxDef('dashLen', 'Guides', 'Dash length', 'Length of each dash. Used by Dashed lines.',
    (v, set) => <Slider value={v} min={0.5} max={10} step={0.1} unit="mm" onChange={set} />, ['dash']),
  pxDef('gapLen', 'Guides', 'Gap length', 'Space between dashes. Used by Dashed lines.',
    (v, set) => <Slider value={v} min={0.5} max={10} step={0.1} unit="mm" onChange={set} />, ['dash', 'gap']),
  // ----- Bleed -----
  pxDef('bleedOn', 'Bleed', 'Bleed', 'Scales the art up slightly under a crop, so cuts land on art instead of white edges.',
    (v, set) => <Toggle value={v} onChange={set} />, ['edge', 'border', 'crop']),
  pxDef('bleed', 'Bleed', 'Bleed amount', 'How much the art is scaled up. 0.1 mm is a hairline. Use 1 to 3 mm for borderless cutting.',
    (v, set) => <Slider value={v} min={0} max={3} step={0.1} unit="mm" onChange={set} />, ['edge', 'border', 'crop']),
  // ----- Image -----
  pxDef('bright', 'Image', 'Brightness', 'Applied to every card on the sheet, in the preview and the print. Helps with dark scans.',
    (v, set) => <Slider value={v} min={20} max={200} step={1} unit="%" onChange={set} />, ['light', 'dark', 'scan']),
  pxDef('contrast', 'Image', 'Contrast', 'Applied to every card on the sheet, in the preview and the print.',
    (v, set) => <Slider value={v} min={20} max={200} step={1} unit="%" onChange={set} />, ['dark', 'scan']),
  pxDef('saturate', 'Image', 'Saturation', 'Applied to every card on the sheet, in the preview and the print.',
    (v, set) => <Slider value={v} min={0} max={200} step={1} unit="%" onChange={set} />, ['color', 'colour']),
  pxDef('vigOn', 'Image', 'Vignette', 'Darkens the edges of every card.',
    (v, set) => <Toggle value={v} onChange={set} />, ['edge', 'dark']),
  pxDef('vigStr', 'Image', 'Vignette strength', 'How dark the edges get.',
    (v, set) => <Slider value={v} min={0} max={80} step={1} unit="%" onChange={set} />, ['edge', 'dark']),
  pxDef('vigReach', 'Image', 'Vignette reach', 'How far in from the edge the darkening reaches.',
    (v, set) => <Slider value={v} min={2} max={40} step={0.5} unit="mm" onChange={set} />, ['edge', 'dark']),
  // ----- Export -----
  pxDef('targetDpi', 'Export', 'Target DPI',
    'The print quality the art resolution readout checks against. 300 DPI is the print-shop standard and 150 is the playable minimum.',
    (v, set) => <Slider value={v} min={150} max={800} step={50} unit="DPI" onChange={set} />, ['resolution', 'quality', 'dpi']),
  pxDef('zoom', 'Export', 'Preview zoom', 'How large the sheet preview is when Proxies opens.',
    (v, set) => <Slider value={Math.round(v * 100)} min={15} max={150} step={5} unit="%" onChange={(n) => set(n / 100)} />, ['size', 'view']),
]

const SHOW_HIDE_OPTS: Opt<'show' | 'hide'>[] = [
  { value: 'show', label: 'Show' },
  { value: 'hide', label: 'Hide' },
]

const MAX_COPIES_OPTS: Opt<'warn' | 'block'>[] = [
  { value: 'warn', label: 'Warn' },
  { value: 'block', label: 'Block' },
]

const LEGALITY_OPTS: Opt<'inline' | 'summary' | 'hidden'>[] = [
  { value: 'inline', label: 'Cards + panel' },
  { value: 'summary', label: 'Panel only' },
  { value: 'hidden', label: 'Off' },
]

const DECKS_REMEMBER_OPTS: Opt<'defaults' | 'last'>[] = [
  { value: 'defaults', label: 'My defaults' },
  { value: 'last', label: 'Where I left off' },
]

const SETS_VIEW_OPTS: Opt<'cards' | 'rows'>[] = [
  { value: 'cards', label: 'Cards' },
  { value: 'rows', label: 'Rows' },
]

const META_WINDOW_OPTS: Opt<'all' | 'year' | 'banlist'>[] = [
  { value: 'all', label: 'All time' },
  { value: 'year', label: 'Latest year' },
  { value: 'banlist', label: 'Since banlist' },
]

const SETS_TAB_OPTS: Opt<'sets' | 'meta' | 'stats'>[] = [
  { value: 'sets', label: 'Sets' },
  { value: 'meta', label: 'Meta' },
  { value: 'stats', label: 'Stats' },
]

const DECKS_TAB_OPTS: Opt<'mine' | 'official' | 'tournament'>[] = [
  { value: 'mine', label: 'Your Decks' },
  { value: 'official', label: 'Official' },
  { value: 'tournament', label: 'Tournament' },
]

const DECKS_VIEW_OPTS: Opt<'grid' | 'list'>[] = [
  { value: 'grid', label: 'Grid' },
  { value: 'list', label: 'Rows' },
]

const DECKS_GROUP_OPTS: Opt<DecksSettings['group']>[] = [
  { value: 'none', label: 'None' },
  { value: 'clan', label: 'Clan' },
  { value: 'nation', label: 'Nation' },
  { value: 'era', label: 'Era' },
]

const DECKS_SORT_OPTS: Opt<DecksSettings['sort']>[] = [
  { value: 'default', label: 'Default' },
  { value: 'name', label: 'Name' },
  { value: 'clan', label: 'Clan' },
  { value: 'nation', label: 'Nation' },
]

const TOURN_PAGE_OPTS: Opt<number>[] = [25, 50, 100, 200, 400].map((n) => ({ value: n, label: `${n} decks` }))

const PREVIEW_LAYOUT_OPTS: Opt<DecksSettings['previewLayout']>[] = [
  { value: 'spread', label: 'Spread' },
  { value: 'stack', label: 'Stack' },
]

const PREVIEW_GROUP_OPTS: Opt<DecksSettings['previewGroup']>[] = [
  { value: 'none', label: 'None' },
  { value: 'grade', label: 'Grade' },
  { value: 'type', label: 'Unit type' },
  { value: 'trigger', label: 'Trigger' },
]

const PREVIEW_SORT_OPTS: Opt<DecksSettings['previewSort']>[] = [
  { value: 'grade', label: 'Grade' },
  { value: 'number', label: 'Card number' },
  { value: 'power', label: 'Power' },
  { value: 'name', label: 'Name' },
  { value: 'trigger', label: 'Trigger' },
]

const AFTER_ADD_OPTS: Opt<DecksSettings['afterAdd']>[] = [
  { value: 'builder', label: 'Open in builder' },
  { value: 'stay', label: 'Stay on the page' },
]

const SCOPE_OPTS: Opt<SearchScope>[] = [
  { value: 'name', label: 'Name & number' },
  { value: 'nameText', label: 'Name & skill text' },
  { value: 'all', label: 'Everything' },
]

const latestFormat = FORMATS[FORMATS.length - 1]
const formatLabel = (id: string) => (FORMATS.find((f) => f.id === id) ?? latestFormat).label

const FORMAT_OPTS: Opt<string>[] = [
  { value: 'latest', label: `Latest (${latestFormat.label})` },
  ...FORMATS.map((f) => ({ value: f.id, label: f.label })),
]

const REGION_OPTS: Opt<'EN' | 'JP'>[] = [
  { value: 'EN', label: 'EN' },
  { value: 'JP', label: 'JP' },
]

const STRICT_OPTS: Opt<'strict' | 'casual'>[] = [
  { value: 'strict', label: 'Strict' },
  { value: 'casual', label: 'Casual' },
]

const banlistOpts = (region: 'EN' | 'JP'): Opt<string>[] => {
  const latest = BAN_PRESETS.find((p) => p.id === latestPreset(region))
  return [
    { value: 'latest', label: `Latest (auto${latest ? `: ${latest.label}` : ''})` },
    ...BAN_PRESETS.filter((p) => p.region === region).map((p) => ({ value: p.id, label: p.label })),
  ]
}

const SETTINGS: SettingDef[] = [
  // ===== Display =====
  {
    id: 'setsDisplay', category: 'display', group: 'global', fields: ['setsDisplay'],
    title: 'Set thumbnails',
    desc: 'What each set shows on the Sets page.',
    keywords: ['sets', 'thumbnail', 'art', 'cards', 'booster', 'pack', 'box', 'image', 'product'],
    render: ({ settings, update }) => (
      <Segmented value={settings.setsDisplay} options={DISPLAY_OPTS} onChange={(v) => update({ setsDisplay: v })} />
    ),
  },
  {
    id: 'decksDisplay', category: 'display', group: 'global', fields: ['decksDisplay'],
    title: 'Official deck thumbnails',
    desc: 'What each official deck shows on the Decks page.',
    keywords: ['decks', 'precon', 'trial', 'starter', 'thumbnail', 'art', 'cards', 'image', 'product'],
    render: ({ settings, update }) => (
      <Segmented value={settings.decksDisplay} options={DISPLAY_OPTS} onChange={(v) => update({ decksDisplay: v })} />
    ),
  },
  {
    id: 'holo', category: 'display', group: 'global', fields: ['holo'],
    title: 'Holo effect on rare cards',
    desc: 'Adds a rainbow holo sheen over the images of foil-style rarities (RR, RRR, SP, SR, FR and so on). The card files are not changed. On hover shows a soft sheen that follows your mouse. Always on keeps a faint sheen on every holo card and brightens it on hover, which is the heaviest on big grids. The effect only covers the artwork, so card text stays readable. Promos get a lighter foil sheen. Turn it Off if the app feels slow.',
    keywords: ['holo', 'holographic', 'foil', 'shine', 'shimmer', 'rarity', 'effect', 'rainbow', 'sparkle', 'overlay', 'animation', 'performance'],
    render: ({ settings, update }) => (
      <Segmented value={settings.holo} options={HOLO_OPTS} onChange={(v) => update({ holo: v })} />
    ),
  },
  {
    id: 'zoomQuality', category: 'display', group: 'global', fields: ['zoomQuality'],
    title: 'Card image quality (zoom and preview)',
    desc: 'Which image the card zoom popup and the Deck Builder preview panel load. Upscaled is the sharper scan when there is one. Original is the smaller scan, which opens faster.',
    keywords: ['zoom', 'image', 'quality', 'resolution', 'upscaled', 'original', 'lightbox', 'popup', 'sharp', 'fast', 'blurry'],
    render: ({ settings, update }) => (
      <Segmented value={settings.zoomQuality} options={ZOOM_QUALITY_OPTS} onChange={(v) => update({ zoomQuality: v })} />
    ),
  },
  {
    id: 'cardDb.showLabels', category: 'display', group: 'cardDb', fields: ['showLabels'],
    title: 'Card labels in Grid view',
    desc: 'Show the name and card number over the bottom of each tile.',
    keywords: ['label', 'name', 'number', 'overlay', 'caption', 'grid', 'tile', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Toggle value={settings.cardDb.showLabels} onChange={(v) => updatePage('cardDb', { showLabels: v })} />
    ),
  },
  {
    id: 'cardDb.tableTextLen', category: 'display', group: 'cardDb', fields: ['tableTextLen'],
    title: 'Table skill text length',
    desc: 'How much of each card’s skill text the Table view shows before cutting it off.',
    keywords: ['table', 'text', 'length', 'skill', 'truncate', 'short', 'long', 'full', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.cardDb.tableTextLen} options={TABLE_TEXT_OPTS} onChange={(v) => updatePage('cardDb', { tableTextLen: v })} />
    ),
  },
  {
    id: 'cardDb.pageSize', category: 'display', group: 'cardDb', fields: ['pageSize'],
    title: 'Cards loaded per scroll',
    desc: 'How many cards appear at first and each time you scroll to the bottom. Larger suits a big screen; smaller is lighter on slow machines.',
    keywords: ['load', 'loaded', 'scroll', 'batch', 'page', 'size', 'infinite', 'performance', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.cardDb.pageSize} options={PAGE_SIZE_OPTS} onChange={(v) => updatePage('cardDb', { pageSize: v })} />
    ),
  },

  {
    id: 'hideAltPrints', category: 'display', group: 'global', fields: ['hideAltPrints'],
    title: 'Hide alternate prints',
    desc: 'Show each card once. Reprints with the same name and grade are hidden within each series, keeping the earliest print. OG and G count as one series, V and D are each separate. It works on the results you are viewing, so filtering to one set still shows all of that set. Applies to the Card DB and the Deck Builder pool.',
    keywords: ['alt', 'alternate', 'prints', 'print', 'variant', 'sgr', 'sp', 'reprint', 'reprints', 'same name', 'era', 'series', 'duplicate', 'hide'],
    render: ({ settings, update }) => (
      <Toggle value={settings.hideAltPrints} onChange={(v) => update({ hideAltPrints: v })} />
    ),
  },

  // ===== Page defaults: Card DB =====
  {
    id: 'cardDb.rememberState', category: 'pages', group: 'cardDb', section: 'Start state', fields: ['rememberState'],
    title: 'When the Card DB opens',
    desc: 'My defaults uses the settings below. Where I left off brings back your last view, grid and stack size, filters, search text, grouping, sorting and filter panel instead. Opening the Card DB from the Sets page always starts on that set.',
    keywords: ['remember', 'restore', 'last', 'state', 'session', 'persist', 'left off', 'resume', 'start', 'filters', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.cardDb.rememberState} options={REMEMBER_OPTS} onChange={(v) => updatePage('cardDb', { rememberState: v })} />
    ),
  },
  {
    id: 'cardDb.view', category: 'pages', group: 'cardDb', section: 'Start state', fields: ['view'],
    title: 'Default view',
    desc: 'How cards are laid out when you open the Card DB. (The deck builder side panel always uses Cards.)',
    keywords: ['view', 'mode', 'layout', 'table', 'cards', 'grid', 'stacked', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.cardDb.view} options={VIEW_OPTS} onChange={(v) => updatePage('cardDb', { view: v })} />
    ),
  },
  {
    id: 'cardDb.gridCols', category: 'pages', group: 'cardDb', section: 'Start state', fields: ['gridCols'],
    title: 'Grid size',
    desc: 'Cards per row in Grid view. Going below 2 switches to Auto, which fills the available width.',
    keywords: ['grid', 'size', 'columns', 'cols', 'row', 'zoom', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Stepper value={settings.cardDb.gridCols} min={2} max={10} suffix="/row" autoLabel="Auto" onChange={(v) => updatePage('cardDb', { gridCols: v })} />
    ),
  },
  {
    id: 'cardDb.stackCols', category: 'pages', group: 'cardDb', section: 'Start state', fields: ['stackCols'],
    title: 'Stacked columns',
    desc: 'Columns per pile in Stacked view.',
    keywords: ['stacked', 'stack', 'pile', 'columns', 'cols', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Stepper value={settings.cardDb.stackCols} min={1} max={6} suffix={settings.cardDb.stackCols === 1 ? 'column' : 'columns'} onChange={(v) => updatePage('cardDb', { stackCols: v })} />
    ),
  },
  {
    id: 'cardDb.group', category: 'pages', group: 'cardDb', section: 'Start state', fields: ['group'],
    title: 'Group by',
    desc: 'How results are grouped when you open the Card DB.',
    keywords: ['group', 'grouping', 'organize', 'clan', 'nation', 'grade', 'set', 'trigger', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.cardDb.group} options={GROUP_OPTS} onChange={(v) => updatePage('cardDb', { group: v })} />
    ),
  },
  {
    id: 'cardDb.sort', category: 'pages', group: 'cardDb', section: 'Start state', fields: ['sort'],
    title: 'Sort by',
    desc: 'How results are ordered when you open the Card DB.',
    keywords: ['sort', 'order', 'ordering', 'name', 'power', 'grade', 'clan', 'set', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.cardDb.sort} options={SORT_OPTS} onChange={(v) => updatePage('cardDb', { sort: v })} />
    ),
  },
  {
    id: 'cardDb.sortDir', category: 'pages', group: 'cardDb', section: 'Start state', fields: ['sortDir'],
    title: 'Sort direction',
    desc: 'Automatic puts Grade and Power highest first and everything else A-Z or oldest first. Ascending and Descending force one direction for every sort.',
    keywords: ['sort', 'direction', 'order', 'ascending', 'descending', 'asc', 'desc', 'reverse', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.cardDb.sortDir} options={SORT_DIR_OPTS} onChange={(v) => updatePage('cardDb', { sortDir: v })} />
    ),
  },
  {
    id: 'cardDb.filtersOpen', category: 'pages', group: 'cardDb', section: 'Filter panel', fields: ['filtersOpen'],
    title: 'Filters open on start',
    desc: 'Show the filter panel as soon as the Card DB opens.',
    keywords: ['filter', 'filters', 'panel', 'open', 'show', 'sidebar', 'start', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Toggle value={settings.cardDb.filtersOpen} onChange={(v) => updatePage('cardDb', { filtersOpen: v })} />
    ),
  },
  {
    id: 'cardDb.filterWidth', category: 'pages', group: 'cardDb', section: 'Filter panel', fields: ['filterWidth'],
    title: 'Filter panel width',
    desc: `Starting width (default ${DEFAULT_SETTINGS.cardDb.filterWidth} px). You can still drag the panel edge to resize it.`,
    keywords: ['filter', 'panel', 'width', 'size', 'px', 'wide', 'narrow', 'sidebar', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Slider value={settings.cardDb.filterWidth} min={150} max={420} step={2} unit="px" onChange={(v) => updatePage('cardDb', { filterWidth: v })} />
    ),
  },
  {
    id: 'cardDb.setSectionOpen', category: 'pages', group: 'cardDb', section: 'Filter panel', fields: ['setSectionOpen'],
    title: 'Set filter section open',
    desc: 'Whether the Set section of the filter panel starts expanded.',
    keywords: ['filter', 'set', 'section', 'expand', 'expanded', 'collapse', 'open', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Toggle value={settings.cardDb.setSectionOpen} onChange={(v) => updatePage('cardDb', { setSectionOpen: v })} />
    ),
  },
  {
    id: 'cardDb.setListOpen', category: 'pages', group: 'cardDb', section: 'Filter panel', fields: ['setListOpen'],
    title: 'Set list starts',
    desc: 'How much of the era and set list is expanded when the filter panel opens.',
    keywords: ['filter', 'set', 'list', 'era', 'eras', 'expand', 'expanded', 'collapse', 'tree', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.cardDb.setListOpen} options={SET_LIST_OPTS} onChange={(v) => updatePage('cardDb', { setListOpen: v })} />
    ),
  },

  // ===== Page defaults: Deck Builder =====
  {
    id: 'deckBuilder.newFormat', category: 'pages', group: 'deckBuilder', section: 'New decks', fields: ['newFormat'],
    title: 'Format',
    desc: 'The format a new deck starts with. Latest follows the last format in the list.',
    keywords: ['deck', 'builder', 'new', 'format', 'pre-limit break', 'limit break', 'break ride', 'latest', 'default'],
    render: ({ settings, updatePage }) => (
      <Select
        value={FORMAT_OPTS.some((o) => o.value === settings.deckBuilder.newFormat) ? settings.deckBuilder.newFormat : 'latest'}
        options={FORMAT_OPTS}
        onChange={(v) => updatePage('deckBuilder', { newFormat: v })}
      />
    ),
  },
  {
    id: 'deckBuilder.newRegion', category: 'pages', group: 'deckBuilder', section: 'New decks', fields: ['newRegion'],
    title: 'Region',
    desc: 'The region a new deck starts with. It decides which banlists are offered below.',
    keywords: ['deck', 'builder', 'new', 'region', 'en', 'jp', 'english', 'japanese', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.newRegion} options={REGION_OPTS} onChange={(v) => updatePage('deckBuilder', { newRegion: v })} />
    ),
  },
  {
    id: 'deckBuilder.newBanlist', category: 'pages', group: 'deckBuilder', section: 'New decks', fields: ['newBanlist'],
    title: 'Banlist',
    desc: 'The banlist a new deck is checked against. Latest uses the newest banlist for the region.',
    keywords: ['deck', 'builder', 'new', 'banlist', 'ban', 'restriction', 'preset', 'latest', 'default', 'legality'],
    render: ({ settings, updatePage }) => {
      const opts = banlistOpts(settings.deckBuilder.newRegion)
      return (
        <Select
          value={opts.some((o) => o.value === settings.deckBuilder.newBanlist) ? settings.deckBuilder.newBanlist : 'latest'}
          options={opts}
          onChange={(v) => updatePage('deckBuilder', { newBanlist: v })}
        />
      )
    },
  },
  {
    id: 'deckBuilder.newStrictness', category: 'pages', group: 'deckBuilder', section: 'New decks', fields: ['newStrictness'],
    title: 'Strictness',
    desc: 'How strictly a new deck is checked.',
    keywords: ['deck', 'builder', 'new', 'strict', 'strictness', 'casual', 'legality', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.newStrictness} options={STRICT_OPTS} onChange={(v) => updatePage('deckBuilder', { newStrictness: v })} />
    ),
  },
  {
    id: 'deckBuilder.newName', category: 'pages', group: 'deckBuilder', section: 'New decks', fields: ['newName'],
    title: 'Deck name',
    desc: 'The name a new deck gets. Use codes to build it from the deck itself. The name keeps updating as the deck changes until you rename it by hand.',
    keywords: ['deck', 'builder', 'new', 'name', 'title', 'pattern', 'template', 'code', 'starter', 'vanguard', 'clan', 'nation', 'default'],
    stacked: true,
    render: ({ settings, updatePage }) => (
      <NameTemplate
        value={settings.deckBuilder.newName}
        format={formatLabel(settings.deckBuilder.newFormat)}
        region={settings.deckBuilder.newRegion}
        onChange={(v) => updatePage('deckBuilder', { newName: v })}
      />
    ),
  },

  // ===== Page defaults: Deck Builder, deck view =====
  {
    id: 'deckBuilder.deckView', category: 'pages', group: 'deckBuilder', section: 'Deck view', fields: ['deckView'],
    title: 'Deck view',
    desc: 'How the deck is shown when you open the Deck Builder.',
    keywords: ['deck', 'builder', 'view', 'grid', 'list', 'layout', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.deckView} options={DECK_VIEW_OPTS} onChange={(v) => updatePage('deckBuilder', { deckView: v })} />
    ),
  },
  {
    id: 'deckBuilder.gridCols', category: 'pages', group: 'deckBuilder', section: 'Deck view', fields: ['gridCols'],
    title: 'Grid size',
    desc: 'Cards per row in the deck grid.',
    keywords: ['deck', 'builder', 'grid', 'size', 'columns', 'cards per row', 'default'],
    render: ({ settings, updatePage }) => (
      <Stepper value={settings.deckBuilder.gridCols} min={2} max={8} suffix="/row" onChange={(v) => updatePage('deckBuilder', { gridCols: v })} />
    ),
  },
  {
    id: 'deckBuilder.group', category: 'pages', group: 'deckBuilder', section: 'Deck view', fields: ['group'],
    title: 'Group deck by',
    desc: 'How the deck is grouped when you open the Deck Builder.',
    keywords: ['deck', 'builder', 'group', 'grouping', 'grade', 'clan', 'nation', 'type', 'trigger', 'era', 'default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.deckBuilder.group} options={DECK_GROUP_OPTS} onChange={(v) => updatePage('deckBuilder', { group: v })} />
    ),
  },
  {
    id: 'deckBuilder.sort', category: 'pages', group: 'deckBuilder', section: 'Deck view', fields: ['sort'],
    title: 'Sort deck by',
    desc: 'How cards are ordered inside each group.',
    keywords: ['deck', 'builder', 'sort', 'order', 'grade', 'name', 'power', 'clan', 'set', 'default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.deckBuilder.sort} options={SORT_OPTS} onChange={(v) => updatePage('deckBuilder', { sort: v })} />
    ),
  },
  {
    id: 'deckBuilder.sortDir', category: 'pages', group: 'deckBuilder', section: 'Deck view', fields: ['sortDir'],
    title: 'Deck sort direction',
    desc: 'Automatic puts Grade and Power highest first and everything else A-Z or oldest first. Ascending and Descending force one direction for every sort.',
    keywords: ['deck', 'builder', 'sort', 'direction', 'order', 'ascending', 'descending', 'asc', 'desc', 'reverse'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.sortDir} options={SORT_DIR_OPTS} onChange={(v) => updatePage('deckBuilder', { sortDir: v })} />
    ),
  },
  {
    id: 'deckBuilder.groupsOpen', category: 'pages', group: 'deckBuilder', section: 'Deck view', fields: ['groupsOpen'],
    title: 'Deck groups start',
    desc: 'Whether the deck groups (Grade 3, Grade 2, G Zone...) start open or collapsed.',
    keywords: ['deck', 'builder', 'groups', 'collapse', 'collapsed', 'expand', 'open', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.groupsOpen} options={GROUPS_OPEN_OPTS} onChange={(v) => updatePage('deckBuilder', { groupsOpen: v })} />
    ),
  },

  // ===== Page defaults: Deck Builder, card pool =====
  {
    id: 'deckBuilder.poolView', category: 'pages', group: 'deckBuilder', section: 'Card pool', fields: ['poolView'],
    title: 'Pool view',
    desc: 'How the search pool on the left is shown.',
    keywords: ['deck', 'builder', 'pool', 'search', 'view', 'grid', 'cards', 'compressed', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.poolView} options={POOL_VIEW_OPTS} onChange={(v) => updatePage('deckBuilder', { poolView: v })} />
    ),
  },
  {
    id: 'deckBuilder.poolSort', category: 'pages', group: 'deckBuilder', section: 'Card pool', fields: ['poolSort'],
    title: 'Pool sort by',
    desc: 'How the search pool is ordered.',
    keywords: ['deck', 'builder', 'pool', 'search', 'sort', 'order', 'set', 'name', 'grade', 'power', 'clan', 'default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.deckBuilder.poolSort} options={SORT_OPTS} onChange={(v) => updatePage('deckBuilder', { poolSort: v })} />
    ),
  },
  {
    id: 'deckBuilder.poolSortDir', category: 'pages', group: 'deckBuilder', section: 'Card pool', fields: ['poolSortDir'],
    title: 'Pool sort direction',
    desc: 'Automatic puts Grade and Power highest first and everything else A-Z or oldest first. Ascending and Descending force one direction for every sort.',
    keywords: ['deck', 'builder', 'pool', 'search', 'sort', 'direction', 'ascending', 'descending', 'asc', 'desc', 'reverse'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.poolSortDir} options={SORT_DIR_OPTS} onChange={(v) => updatePage('deckBuilder', { poolSortDir: v })} />
    ),
  },
  {
    id: 'deckBuilder.poolFiltersOpen', category: 'pages', group: 'deckBuilder', section: 'Card pool', fields: ['poolFiltersOpen'],
    title: 'Pool filters start',
    desc: 'Whether the pool filter panel starts open.',
    keywords: ['deck', 'builder', 'pool', 'search', 'filters', 'panel', 'open', 'closed', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented
        value={settings.deckBuilder.poolFiltersOpen ? 'open' : 'closed'}
        options={POOL_FILTERS_OPTS}
        onChange={(v) => updatePage('deckBuilder', { poolFiltersOpen: v === 'open' })}
      />
    ),
  },

  {
    id: 'deckBuilder.poolPageSize', category: 'pages', group: 'deckBuilder', section: 'Card pool', fields: ['poolPageSize'],
    title: 'Pool cards per scroll',
    desc: 'How many pool cards appear at first and each time you scroll to the bottom. The pool still stops at 150 results to stay fast, so narrow the search to reach the rest.',
    keywords: ['deck', 'builder', 'pool', 'cards', 'scroll', 'load', 'loaded', 'batch', 'page', 'size', 'performance'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.deckBuilder.poolPageSize} options={POOL_PAGE_OPTS} onChange={(v) => updatePage('deckBuilder', { poolPageSize: v })} />
    ),
  },

  // ===== Page defaults: Deck Builder, card controls =====
  {
    id: 'deckBuilder.poolNames', category: 'pages', group: 'deckBuilder', section: 'Card controls', fields: ['poolNames'],
    title: 'Names on cards',
    desc: 'Show each card\'s name on its picture in the Deck Builder (pool and deck grid) and in the Card DB grid. The name is also on the card itself and in the preview, so you can hide it for a cleaner grid. The Card DB\'s own label setting still applies too.',
    keywords: ['deck', 'builder', 'pool', 'card', 'names', 'name', 'label', 'grid', 'show', 'hide'],
    render: ({ settings, updatePage }) => (
      <Segmented
        value={settings.deckBuilder.poolNames ? 'show' : 'hide'}
        options={SHOW_HIDE_OPTS}
        onChange={(v) => updatePage('deckBuilder', { poolNames: v === 'show' })}
      />
    ),
  },
  {
    id: 'deckBuilder.maxCopies', category: 'pages', group: 'deckBuilder', section: 'Card controls', fields: ['maxCopies'],
    title: 'Max copies',
    desc: 'Warn lets you add past a card\'s copy limit, and the + button turns red to show it is illegal. Block greys out the + button once a card is at its limit. Applies to the Deck Builder and the Card DB. Shift-click on + fills a card up to the limit.',
    keywords: ['deck', 'builder', 'copies', 'copy', 'limit', 'max', 'four', 'block', 'warn', 'add'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.maxCopies} options={MAX_COPIES_OPTS} onChange={(v) => updatePage('deckBuilder', { maxCopies: v })} />
    ),
  },
  {
    id: 'deckBuilder.legalityWarnings', category: 'pages', group: 'deckBuilder', section: 'Card controls', fields: ['legalityWarnings'],
    title: 'Legality warnings',
    desc: 'Cards + panel marks over-limit cards with a red chip and a red + button, and lists every problem in the Validation panel. Panel only keeps just the Validation list. Off removes the list and the red marks.',
    keywords: ['deck', 'builder', 'legal', 'legality', 'warning', 'warnings', 'validation', 'errors', 'inline', 'summary', 'hidden'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.deckBuilder.legalityWarnings} options={LEGALITY_OPTS} onChange={(v) => updatePage('deckBuilder', { legalityWarnings: v })} />
    ),
  },

  ...PROXY_SETTINGS,

  // ===== Page defaults: Deck Builder, export =====
  {
    id: 'deckBuilder.exportLabels', category: 'pages', group: 'deckBuilder', section: 'Export', fields: ['exportLabels'],
    title: 'Export: section labels',
    desc: 'Whether the Export popup starts with "Label the starting vanguard and G units" ticked. You can still change it in the popup each time.',
    keywords: ['deck', 'builder', 'export', 'labels', 'label', 'sections', 'starting', 'vanguard', 'g zone', 'list'],
    render: ({ settings, updatePage }) => (
      <Toggle value={settings.deckBuilder.exportLabels} onChange={(v) => updatePage('deckBuilder', { exportLabels: v })} />
    ),
  },
  {
    id: 'deckBuilder.exportNames', category: 'pages', group: 'deckBuilder', section: 'Export', fields: ['exportNames'],
    title: 'Export: card names',
    desc: 'Whether the Export popup starts with "Include card names" ticked. Lists without names still import fine. You can still change it in the popup each time.',
    keywords: ['deck', 'builder', 'export', 'names', 'name', 'card', 'codes', 'list'],
    render: ({ settings, updatePage }) => (
      <Toggle value={settings.deckBuilder.exportNames} onChange={(v) => updatePage('deckBuilder', { exportNames: v })} />
    ),
  },

  // ===== Page defaults: Deck Builder, panel widths =====
  {
    id: 'deckBuilder.poolWidth', category: 'pages', group: 'deckBuilder', section: 'Panel widths', fields: ['poolWidth'],
    title: 'Card pool width',
    desc: 'Width of the search pool panel when the Deck Builder opens. You can still drag the divider.',
    keywords: ['deck', 'builder', 'pool', 'width', 'panel', 'size', 'px', 'default'],
    render: ({ settings, updatePage }) => (
      <Slider value={settings.deckBuilder.poolWidth} min={360} max={600} step={2} unit="px" onChange={(v) => updatePage('deckBuilder', { poolWidth: v })} />
    ),
  },
  {
    id: 'deckBuilder.previewWidth', category: 'pages', group: 'deckBuilder', section: 'Panel widths', fields: ['previewWidth'],
    title: 'Preview width',
    desc: 'Width of the card preview panel when the Deck Builder opens. You can still drag the divider.',
    keywords: ['deck', 'builder', 'preview', 'width', 'panel', 'size', 'px', 'default'],
    render: ({ settings, updatePage }) => (
      <Slider value={settings.deckBuilder.previewWidth} min={220} max={500} step={2} unit="px" onChange={(v) => updatePage('deckBuilder', { previewWidth: v })} />
    ),
  },

  // ===== Page defaults: Sets & Stats =====
  {
    id: 'sets.startWith', category: 'pages', group: 'sets', section: 'Start state', fields: ['startWith'],
    title: 'When Sets & Stats opens',
    desc: 'My defaults opens on the tab chosen below. Where I left off reopens the tab you used last.',
    keywords: ['sets', 'stats', 'meta', 'remember', 'last', 'left off', 'restore', 'start', 'defaults'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.sets.startWith} options={DECKS_REMEMBER_OPTS} onChange={(v) => updatePage('sets', { startWith: v })} />
    ),
  },
  {
    id: 'sets.startTab', category: 'pages', group: 'sets', section: 'Start state', fields: ['startTab'],
    title: 'Page opens on',
    desc: 'The tab shown first when My defaults is chosen above.',
    keywords: ['sets', 'stats', 'meta', 'tab', 'start', 'open', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.sets.startTab} options={SETS_TAB_OPTS} onChange={(v) => updatePage('sets', { startTab: v })} />
    ),
  },

  {
    id: 'sets.setsView', category: 'pages', group: 'sets', section: 'Sets tab', fields: ['setsView'],
    title: 'Sets view',
    desc: 'How the sets list is laid out when the Sets tab opens.',
    keywords: ['sets', 'view', 'cards', 'rows', 'list', 'layout', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.sets.setsView} options={SETS_VIEW_OPTS} onChange={(v) => updatePage('sets', { setsView: v })} />
    ),
  },
  {
    id: 'sets.erasOpen', category: 'pages', group: 'sets', section: 'Sets tab', fields: ['erasOpen'],
    title: 'Eras',
    desc: 'Whether every era and its set-type groups start open or collapsed.',
    keywords: ['sets', 'eras', 'era', 'groups', 'collapse', 'collapsed', 'expand', 'open', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.sets.erasOpen} options={GROUPS_OPEN_OPTS} onChange={(v) => updatePage('sets', { erasOpen: v })} />
    ),
  },
  {
    id: 'sets.impactOpen', category: 'pages', group: 'sets', section: 'Sets tab', fields: ['impactOpen'],
    title: 'Set impact panel',
    desc: 'Whether the Set impact panel starts open or collapsed.',
    keywords: ['sets', 'impact', 'set impact', 'panel', 'collapse', 'collapsed', 'open', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.sets.impactOpen} options={GROUPS_OPEN_OPTS} onChange={(v) => updatePage('sets', { impactOpen: v })} />
    ),
  },
  {
    id: 'sets.otherOpen', category: 'pages', group: 'sets', section: 'Sets tab', fields: ['otherOpen'],
    title: '"Other" group',
    desc: 'Whether the Other group starts open or collapsed.',
    keywords: ['sets', 'other', 'group', 'collapse', 'collapsed', 'open', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.sets.otherOpen} options={GROUPS_OPEN_OPTS} onChange={(v) => updatePage('sets', { otherOpen: v })} />
    ),
  },

  {
    id: 'sets.metaWindow', category: 'pages', group: 'sets', section: 'Meta tab', fields: ['metaWindow'],
    title: 'Time window',
    desc: 'Which time window is selected when the Meta tab opens.',
    keywords: ['meta', 'time', 'window', 'all time', 'latest year', 'banlist', 'period', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.sets.metaWindow} options={META_WINDOW_OPTS} onChange={(v) => updatePage('sets', { metaWindow: v })} />
    ),
  },
  {
    id: 'sets.driveTriggers', category: 'pages', group: 'sets', section: 'Stats tab', fields: ['driveTriggers'],
    title: 'Drive odds: starting triggers',
    desc: 'Where the Triggers in deck slider starts. Auto uses the average trigger count of the selected archetype.',
    keywords: ['stats', 'drive', 'odds', 'triggers', 'trigger', 'twin', 'triple', 'auto', 'default'],
    render: ({ settings, updatePage }) => (
      <Stepper value={settings.sets.driveTriggers} min={1} max={16} suffix="triggers" autoLabel="Auto" onChange={(v) => updatePage('sets', { driveTriggers: v })} />
    ),
  },
  {
    id: 'sets.driveCards', category: 'pages', group: 'sets', section: 'Stats tab', fields: ['driveCards'],
    title: 'Drive odds: starting deck size',
    desc: 'Where the Cards in deck slider starts. It is raised to the trigger count if it would be lower.',
    keywords: ['stats', 'drive', 'odds', 'cards', 'deck size', 'deck', '50', 'default'],
    render: ({ settings, updatePage }) => (
      <Stepper value={settings.sets.driveCards} min={20} max={50} suffix="cards" onChange={(v) => updatePage('sets', { driveCards: v })} />
    ),
  },

  // ===== Page defaults: Decks =====
  {
    id: 'decks.rememberState', category: 'pages', group: 'decks', section: 'Start state', fields: ['rememberState'],
    title: 'When the Decks page opens',
    desc: 'My defaults uses the settings below. Where I left off brings back the tab you were on and each list\'s view, grouping, sorting, filters and scroll position until you close the app.',
    keywords: ['decks', 'remember', 'last', 'left off', 'restore', 'start', 'defaults'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.rememberState} options={DECKS_REMEMBER_OPTS} onChange={(v) => updatePage('decks', { rememberState: v })} />
    ),
  },
  {
    id: 'decks.openTab', category: 'pages', group: 'decks', section: 'Start state', fields: ['openTab'],
    title: 'Page opens on',
    desc: 'The tab shown first when My defaults is chosen above.',
    keywords: ['decks', 'tab', 'start', 'open', 'your decks', 'official', 'tournament', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.openTab} options={DECKS_TAB_OPTS} onChange={(v) => updatePage('decks', { openTab: v })} />
    ),
  },
  {
    id: 'decks.view', category: 'pages', group: 'decks', section: 'Lists', fields: ['view'],
    title: 'View',
    desc: 'Applies to Your Decks, Official Decks and Tournament Decks.',
    keywords: ['decks', 'view', 'grid', 'rows', 'list', 'layout', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.view} options={DECKS_VIEW_OPTS} onChange={(v) => updatePage('decks', { view: v })} />
    ),
  },
  {
    id: 'decks.group', category: 'pages', group: 'decks', section: 'Lists', fields: ['group'],
    title: 'Group by',
    desc: 'Tournament Decks has no era, so Era groups it by year.',
    keywords: ['decks', 'group', 'grouping', 'clan', 'nation', 'era', 'year', 'default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.decks.group} options={DECKS_GROUP_OPTS} onChange={(v) => updatePage('decks', { group: v })} />
    ),
  },
  {
    id: 'decks.sort', category: 'pages', group: 'decks', section: 'Lists', fields: ['sort'],
    title: 'Sort by',
    desc: 'Default keeps each tab\'s own order (name for Your Decks).',
    keywords: ['decks', 'sort', 'order', 'name', 'clan', 'nation', 'default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.decks.sort} options={DECKS_SORT_OPTS} onChange={(v) => updatePage('decks', { sort: v })} />
    ),
  },
  {
    id: 'decks.sortDir', category: 'pages', group: 'decks', section: 'Lists', fields: ['sortDir'],
    title: 'Sort direction',
    desc: 'Automatic starts ascending (A-Z). Ascending and Descending force one direction.',
    keywords: ['decks', 'sort', 'direction', 'order', 'ascending', 'descending', 'asc', 'desc', 'reverse'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.sortDir} options={SORT_DIR_OPTS} onChange={(v) => updatePage('decks', { sortDir: v })} />
    ),
  },
  {
    id: 'decks.groupsOpen', category: 'pages', group: 'decks', section: 'Lists', fields: ['groupsOpen'],
    title: 'Groups start',
    desc: 'Whether the groups in each list start open or collapsed.',
    keywords: ['decks', 'groups', 'collapse', 'collapsed', 'expand', 'open', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.groupsOpen} options={GROUPS_OPEN_OPTS} onChange={(v) => updatePage('decks', { groupsOpen: v })} />
    ),
  },
  {
    id: 'decks.tFiltersOpen', category: 'pages', group: 'decks', section: 'Tournament tab', fields: ['tFiltersOpen'],
    title: 'Filter panel starts',
    desc: 'Whether the filter panel on the Tournament Decks tab starts open.',
    keywords: ['decks', 'tournament', 'filters', 'filter panel', 'open', 'closed', 'sidebar', 'default'],
    render: ({ settings, updatePage }) => (
      <Segmented
        value={settings.decks.tFiltersOpen ? 'open' : 'closed'}
        options={POOL_FILTERS_OPTS}
        onChange={(v) => updatePage('decks', { tFiltersOpen: v === 'open' })}
      />
    ),
  },
  {
    id: 'decks.tFilterWidth', category: 'pages', group: 'decks', section: 'Tournament tab', fields: ['tFilterWidth'],
    title: 'Filter panel width',
    desc: 'Width of the filter panel on the Tournament Decks tab. You can still drag its divider.',
    keywords: ['decks', 'tournament', 'filters', 'filter panel', 'width', 'size', 'px', 'default'],
    render: ({ settings, updatePage }) => (
      <Slider value={settings.decks.tFilterWidth} min={160} max={400} step={2} unit="px" onChange={(v) => updatePage('decks', { tFilterWidth: v })} />
    ),
  },
  {
    id: 'decks.tGridCols', category: 'pages', group: 'decks', section: 'Tournament tab', fields: ['tGridCols'],
    title: 'Grid size',
    desc: 'Cards per row in Grid view on the Tournament Decks tab. Going below 2 switches to Auto, which fills the available width.',
    keywords: ['decks', 'tournament', 'grid', 'size', 'columns', 'cards per row', 'auto', 'default'],
    render: ({ settings, updatePage }) => (
      <Stepper value={settings.decks.tGridCols} min={2} max={10} suffix="/row" autoLabel="Auto" onChange={(v) => updatePage('decks', { tGridCols: v })} />
    ),
  },
  {
    id: 'decks.tPageSize', category: 'pages', group: 'decks', section: 'Tournament tab', fields: ['tPageSize'],
    title: 'Decks per group',
    desc: 'How many decks each group shows at first, and how many more each Show more press adds.',
    keywords: ['decks', 'tournament', 'show more', 'page size', 'load', 'per group', 'limit', 'default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.decks.tPageSize} options={TOURN_PAGE_OPTS} onChange={(v) => updatePage('decks', { tPageSize: v })} />
    ),
  },
  {
    id: 'decks.previewLayout', category: 'pages', group: 'decks', section: 'Deck preview popup', fields: ['previewLayout'],
    title: 'Layout',
    desc: 'Spread shows every copy of a card as its own image. Stack shows one image per card with a count.',
    keywords: ['decks','preview','popup','layout','spread','stack','copies','default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.previewLayout} options={PREVIEW_LAYOUT_OPTS} onChange={(v) => updatePage('decks', { previewLayout: v })} />
    ),
  },
  {
    id: 'decks.previewCols', category: 'pages', group: 'decks', section: 'Deck preview popup', fields: ['previewCols'],
    title: 'Cards per row',
    desc: 'How many cards fit across the popup when it opens. You can still change it inside the popup.',
    keywords: ['decks','preview','popup','cards per row','columns','size','default'],
    render: ({ settings, updatePage }) => (
      <Stepper value={settings.decks.previewCols} min={3} max={12} suffix="/row" onChange={(v) => updatePage('decks', { previewCols: v })} />
    ),
  },
  {
    id: 'decks.previewGroup', category: 'pages', group: 'decks', section: 'Deck preview popup', fields: ['previewGroup'],
    title: 'Group by',
    desc: 'How the popup groups cards when it opens.',
    keywords: ['decks','preview','popup','group','grade','type','trigger','default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.decks.previewGroup} options={PREVIEW_GROUP_OPTS} onChange={(v) => updatePage('decks', { previewGroup: v })} />
    ),
  },
  {
    id: 'decks.previewSort', category: 'pages', group: 'decks', section: 'Deck preview popup', fields: ['previewSort'],
    title: 'Sort by',
    desc: 'How the popup sorts cards when it opens.',
    keywords: ['decks','preview','popup','sort','order','grade','power','name','number','default'],
    render: ({ settings, updatePage }) => (
      <Select value={settings.decks.previewSort} options={PREVIEW_SORT_OPTS} onChange={(v) => updatePage('decks', { previewSort: v })} />
    ),
  },
  {
    id: 'decks.previewSortDir', category: 'pages', group: 'decks', section: 'Deck preview popup', fields: ['previewSortDir'],
    title: 'Sort direction',
    desc: 'Automatic and Ascending both start ascending. Descending starts reversed.',
    keywords: ['decks','preview','popup','sort','direction','ascending','descending','default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.previewSortDir} options={SORT_DIR_OPTS} onChange={(v) => updatePage('decks', { previewSortDir: v })} />
    ),
  },
  {
    id: 'decks.previewGroupsOpen', category: 'pages', group: 'decks', section: 'Deck preview popup', fields: ['previewGroupsOpen'],
    title: 'Groups start',
    desc: 'Whether the groups in the popup start open or collapsed.',
    keywords: ['decks','preview','popup','groups','collapse','collapsed','expand','open','default'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.previewGroupsOpen} options={GROUPS_OPEN_OPTS} onChange={(v) => updatePage('decks', { previewGroupsOpen: v })} />
    ),
  },
  {
    id: 'decks.afterAdd', category: 'pages', group: 'decks', section: 'Deck preview popup', fields: ['afterAdd'],
    title: 'After Add to my decks',
    desc: 'What happens after you add a deck from the popup. Stay on the page keeps the popup open and shows a confirmation.',
    keywords: ['decks','preview','popup','add','my decks','open','builder','stay','after'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.decks.afterAdd} options={AFTER_ADD_OPTS} onChange={(v) => updatePage('decks', { afterAdd: v })} />
    ),
  },
  {
    id: 'decks.confirmDelete', category: 'pages', group: 'decks', section: 'Safety', fields: ['confirmDelete'],
    title: 'Confirm before deleting a deck',
    desc: 'Ask before a deck is deleted from the Decks page. Turning this off deletes immediately.',
    keywords: ['decks', 'delete', 'confirm', 'confirmation', 'ask', 'remove', 'safety'],
    render: ({ settings, updatePage }) => (
      <Toggle value={settings.decks.confirmDelete} onChange={(v) => updatePage('decks', { confirmDelete: v })} />
    ),
  },

  // ===== Controls =====
  {
    id: 'cardDb.zoomOn', category: 'controls', group: 'cardDb', fields: ['zoomOn'],
    title: 'Open card zoom on',
    desc: 'Which click opens the zoom popup. It works the same in Grid, Cards, Table and Stacked views. The zoom button, thumbnail and card name still open it with one click.',
    keywords: ['click', 'double', 'single', 'zoom', 'open', 'lightbox', 'popup', 'preview', 'select', 'card db', 'search'],
    render: ({ settings, updatePage }) => (
      <Segmented value={settings.cardDb.zoomOn} options={ZOOM_OPTS} onChange={(v) => updatePage('cardDb', { zoomOn: v })} />
    ),
  },

  {
    id: 'searchScope', category: 'controls', group: 'global', fields: ['searchScope'],
    title: 'Search looks in',
    desc: 'Which fields the search box matches. Name & number is quickest to narrow; Everything also matches clan, set, illustrator, rarity, flavor text and more. Applies to the Card DB and the Deck Builder pool.',
    keywords: ['search', 'scope', 'fields', 'name', 'text', 'skill', 'match', 'everything', 'query'],
    render: ({ settings, update }) => (
      <Segmented value={settings.searchScope} options={SCOPE_OPTS} onChange={(v) => update({ searchScope: v })} />
    ),
  },

  {
    id: 'cardDb.presets', category: 'controls', group: 'cardDb', fields: [],
    title: 'Saved presets',
    desc: 'Saved searches you can load from the Presets button on the Card DB. A preset stores the filters, search text, grouping and sorting. Loading one replaces the current search.',
    keywords: ['preset', 'presets', 'saved', 'search', 'searches', 'filter', 'filters', 'save', 'rename', 'delete', 'edit', 'card db'],
    stacked: true,
    render: ({ cards, meta }) => <PresetManager cards={cards} meta={meta} />,
  },

  // ===== Directory =====
  {
    id: 'hiddenEras', category: 'directory', group: 'global', fields: ['hiddenEras'],
    title: 'Eras shown',
    desc: 'Untick an era to hide it from the Card DB, the sidebar and the Sets page. Your decks and proxies still find every card, so nothing in a saved deck breaks. The deck builder search panel still shows every era.',
    keywords: ['era', 'eras', 'scope', 'hide', 'show', 'og', 'limit break', 'break ride', 'legion', 'promos', 'filter', 'library', 'visible'],
    stacked: true,
    render: ({ settings, update, meta }) => <EraScope hidden={settings.hiddenEras} meta={meta} onChange={(v) => update({ hiddenEras: v })} />,
  },
  {
    id: 'cardDbFolder', category: 'directory', group: 'global', fields: [],
    title: 'CardDB folder',
    desc: 'The folder the app reads cards, images and decks from.',
    keywords: ['folder', 'path', 'library', 'rescan', 'index', 'location', 'carddb', 'refresh'],
    stacked: true,
    render: () => <CardDbFolder />,
  },
  {
    id: 'appUpdates', category: 'directory', group: 'global', fields: [],
    title: 'App updates',
    desc: 'The app checks GitHub for a new version a few seconds after launch and downloads it in the background. Your decks, settings and card library are not touched.',
    keywords: ['update', 'updates', 'upgrade', 'version', 'release', 'new version', 'auto update', 'github'],
    stacked: true,
    render: () => <AppUpdates />,
  },
]

// ---------- Controls ----------

function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: Opt<T>[]; onChange: (v: T) => void
}) {
  return (
    <div className="inline-flex rounded overflow-hidden border border-slate-700 text-sm">
      {options.map((o) => (
        <button
          key={o.value}
          disabled={o.disabled}
          onClick={() => onChange(o.value)}
          title={o.disabled ? 'Not available yet' : undefined}
          className={`px-3 py-1.5 ${value === o.value ? 'bg-amber-400 text-white font-semibold' : o.disabled ? 'text-slate-600 cursor-not-allowed' : 'text-slate-300 hover:bg-slate-800'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Select<T extends string | number>({ value, options, onChange }: {
  value: T; options: Opt<T>[]; onChange: (v: T) => void
}) {
  return (
    <select
      value={String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value)
        if (o) onChange(o.value)
      }}
      className="text-sm bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-slate-200 outline-none focus:border-amber-400"
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
      ))}
    </select>
  )
}

function Stepper({ value, min, max, suffix, autoLabel, onChange }: {
  value: number; min: number; max: number; suffix: string; autoLabel?: string; onChange: (v: number) => void
}) {
  const floor = autoLabel ? 0 : min
  const v = Math.min(max, Math.max(floor, value))
  const dec = () => onChange(autoLabel && v <= min ? 0 : Math.max(floor, v - 1))
  const inc = () => onChange(autoLabel && v === 0 ? min : Math.min(max, v + 1))
  const btn = 'w-8 h-8 flex items-center justify-center text-slate-300 hover:bg-slate-800 disabled:text-slate-600 disabled:hover:bg-transparent disabled:cursor-not-allowed text-lg leading-none'
  return (
    <div className="inline-flex items-center rounded overflow-hidden border border-slate-700">
      <button onClick={dec} disabled={v <= floor} className={btn} title="Fewer">−</button>
      <span className="min-w-24 px-2 text-center text-sm text-slate-200 tabular-nums">{v === 0 && autoLabel ? autoLabel : `${v} ${suffix}`}</span>
      <button onClick={inc} disabled={v >= max} className={btn} title="More">+</button>
    </div>
  )
}

function Toggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={value}
      onClick={() => onChange(!value)}
      className={`relative w-10 h-6 rounded-full border transition-colors ${value ? 'bg-amber-400 border-amber-400' : 'bg-slate-800 border-slate-700'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white transition-transform ${value ? 'translate-x-4' : ''}`} />
    </button>
  )
}

function Slider({ value, min, max, step, unit, onChange }: {
  value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void
}) {
  return (
    <div className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-40 accent-amber-400"
      />
      <span className="w-16 text-right text-sm text-slate-300 tabular-nums">{value} {unit}</span>
    </div>
  )
}

function EraScope({ hidden, meta, onChange }: { hidden: string[]; meta: IndexMeta | null; onChange: (v: string[]) => void }) {
  if (!meta) return <div className="text-sm text-slate-500">Loading eras…</div>
  const names = meta.eras.map((e) => e.name)
  const hiddenNow = hidden.filter((n) => names.includes(n))
  const shownCount = names.length - hiddenNow.length
  const toggle = (n: string) => {
    if (hiddenNow.includes(n)) onChange(hidden.filter((x) => x !== n))
    else if (shownCount > 1) onChange([...hidden, n])
  }
  return (
    <div>
      <div className="grid grid-flow-col grid-cols-2 gap-x-6" style={{ gridTemplateRows: `repeat(${Math.ceil(meta.eras.length / 2)}, auto)` }}>
        {meta.eras.map((e) => {
          const on = !hiddenNow.includes(e.name)
          const total = e.sets.reduce((s, x) => s + x.count, 0)
          const last = on && shownCount === 1
          return (
            <label key={e.name} className={`flex items-center gap-2 py-1 text-sm ${last ? 'text-slate-500' : 'text-slate-200 cursor-pointer'}`} title={last ? 'At least one era has to stay visible' : undefined}>
              <input type="checkbox" className="accent-amber-400" checked={on} disabled={last} onChange={() => toggle(e.name)} />
              <span className="flex-1 truncate">{e.name}</span>
              <span className="text-xs text-slate-500 tabular-nums">{total}</span>
            </label>
          )
        })}
      </div>
      {hiddenNow.length > 0 && (
        <button onClick={() => onChange([])} className="mt-2 text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500">
          Show all eras
        </button>
      )}
    </div>
  )
}

function NameTemplate({ value, format, region, onChange }: {
  value: string; format: string; region: string; onChange: (v: string) => void
}) {
  const template = value.trim() || DEFAULT_NAME_TEMPLATE
  const preview = fillName(fillCreationCodes(template, 1, todayISO()), { ...SAMPLE_VALUES, format, region })
  return (
    <div>
      <div className="flex items-center gap-2">
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={DEFAULT_NAME_TEMPLATE}
          className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm outline-none focus:border-amber-400"
        />
        <span
          tabIndex={0}
          title="Codes"
          className="relative group shrink-0 w-6 h-6 rounded-full border border-slate-600 text-slate-400 text-xs flex items-center justify-center cursor-help outline-none focus:border-amber-400"
        >
          ?
          <span className="hidden group-hover:block group-focus:block absolute right-0 top-full mt-2 z-20 w-96 max-w-[80vw] rounded-lg border border-slate-700 bg-slate-950 p-3 text-left shadow-xl cursor-default">
            <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Codes you can use</span>
            {NAME_CODES.map((c) => (
              <span key={c.code} className="flex gap-2 py-0.5 text-xs">
                <code className="shrink-0 w-20 text-amber-300">{c.code}</code>
                <span className="text-slate-300">{c.desc}</span>
              </span>
            ))}
          </span>
        </span>
      </div>
      <div className="mt-2 flex items-baseline gap-2 text-xs text-slate-500">
        <span className="shrink-0 uppercase tracking-wider">Preview</span>
        <span className="text-sm font-semibold text-slate-100 break-all">{preview}</span>
      </div>
      <div className="mt-0.5 text-[11px] text-slate-600">
        The preview uses sample cards. A real deck shows [Starter] and [Vanguard] until it has them.
      </div>
    </div>
  )
}

function PresetRow({ p, onEdit, canEdit }: { p: SearchPreset; onEdit: () => void; canEdit: boolean }) {
  const [name, setName] = useState(p.name)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => setName(p.name), [p.name])
  const commit = () => {
    const n = name.trim()
    if (n && n !== p.name) presetStore.update(p.id, { name: n })
    else setName(p.name)
  }
  return (
    <div className="flex items-center gap-2">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-sm outline-none focus:border-amber-400"
        title="Click to rename"
      />
      <button
        onClick={onEdit}
        disabled={!canEdit}
        title={canEdit ? 'Edit the filters, search, grouping and sorting' : 'Cards are still loading'}
        className="text-sm px-2.5 py-1 rounded border border-slate-700 text-slate-300 hover:border-slate-500 disabled:opacity-40"
      >
        Edit
      </button>
      <button
        onClick={() => { if (confirm) presetStore.remove(p.id); else setConfirm(true) }}
        onBlur={() => setConfirm(false)}
        className={`text-sm px-2.5 py-1 rounded border ${confirm ? 'border-red-400 text-red-300' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}
      >
        {confirm ? 'Click again to delete' : 'Delete'}
      </button>
    </div>
  )
}

function PresetManager({ cards, meta }: { cards: CardRecord[]; meta: IndexMeta | null }) {
  const presets = usePresets()
  const [editing, setEditing] = useState<SearchPreset | 'new' | null>(null)
  const canEdit = !!meta && cards.length > 0
  return (
    <div className="space-y-2">
      {presets.length === 0 && <div className="text-sm text-slate-500">No presets yet.</div>}
      {presets.map((p) => <PresetRow key={p.id} p={p} canEdit={canEdit} onEdit={() => setEditing(p)} />)}
      <button
        onClick={() => setEditing('new')}
        disabled={!canEdit}
        className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500 disabled:opacity-40"
      >
        New preset…
      </button>
      {editing && meta && (
        <PresetEditor cards={cards} meta={meta} preset={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

function CardDbFolder() {
  const [dir, setDir] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    desktop.getState().then((s) => setDir(s.cardDbDir)).catch(() => null)
  }, [])

  const change = async () => {
    const d = await desktop.pickFolder()
    if (d) window.location.reload()
  }
  const rescan = async () => {
    if (busy) return
    setBusy(true)
    setMsg(null)
    const r = await desktop.rescan()
    setBusy(false)
    if (r.ok) window.location.reload()
    else setMsg(r.error ?? 'Rescan failed.')
  }

  return (
    <div>
      <div className="rounded border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-slate-300 break-all" title={dir ?? undefined}>
        {dir ?? 'No folder selected'}
      </div>
      <div className="flex gap-2 mt-2">
        <button onClick={change} className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500">
          Change…
        </button>
        <button onClick={rescan} disabled={busy} className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500 disabled:opacity-50">
          {busy ? 'Scanning…' : 'Rescan'}
        </button>
      </div>
      {msg && <div className="text-xs text-red-300 mt-2">{msg}</div>}
    </div>
  )
}

function AppUpdates() {
  const [st, setSt] = useState<UpdateState | null>(null)

  useEffect(() => {
    let alive = true
    desktop.getUpdateState().then((s) => { if (alive) setSt(s) })
    const off = desktop.onUpdateState((s) => { if (alive) setSt(s) })
    return () => { alive = false; off() }
  }, [])

  if (!st) return null
  const busy = st.status === 'checking' || st.status === 'downloading'
  let line = ''
  if (st.status === 'unsupported') line = 'Updates work in the installed app only.'
  else if (st.status === 'checking') line = 'Checking for updates…'
  else if (st.status === 'latest') line = 'You are on the latest version.'
  else if (st.status === 'downloading') line = `Downloading ${st.version ?? 'update'}… ${st.percent}%`
  else if (st.status === 'ready') line = `Version ${st.version} is downloaded and ready.`
  else if (st.status === 'error') line = `Update check failed: ${st.error ?? 'unknown error'}`

  return (
    <div>
      <div className="text-sm text-slate-300">
        {st.current ? `Version ${st.current}` : 'Version unknown'}
      </div>
      {line && <div className={`text-xs mt-1 ${st.status === 'error' ? 'text-red-300' : 'text-slate-400'}`}>{line}</div>}
      {st.status !== 'unsupported' && (
        <div className="flex gap-2 mt-2">
          {st.status === 'ready' ? (
            <button onClick={() => desktop.installUpdate()} className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500">
              Restart and update
            </button>
          ) : (
            <button onClick={() => desktop.checkUpdate().then(setSt)} disabled={busy} className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500 disabled:opacity-50">
              {busy ? 'Working…' : 'Check for updates'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- Layout ----------

function Row({ def, ctx }: { def: SettingDef; ctx: RenderCtx }) {
  return (
    <div className={`py-3 border-b border-slate-800 last:border-b-0 ${def.stacked ? '' : 'flex items-center gap-6'}`}>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-slate-100">{def.title}</div>
        <div className="text-xs text-slate-500 mt-0.5">{def.desc}</div>
      </div>
      <div className={def.stacked ? 'mt-2' : 'shrink-0'}>{def.render(ctx)}</div>
    </div>
  )
}

function GroupHeader({ id, group, onReset }: { id: string; group: Group; onReset?: () => void }) {
  return (
    <div id={id} className="flex items-center gap-3 mb-2 px-1">
      <span className="text-sm font-bold text-slate-100 uppercase tracking-wide">{group.label}</span>
      {group.note && <span className="text-xs text-slate-500">{group.note}</span>}
      <span className="flex-1" />
      {onReset && (
        <button
          onClick={onReset}
          title={`Restore the ${group.label} settings in this category to their defaults`}
          className="text-xs font-medium px-2.5 py-1 rounded border border-slate-600 text-slate-300 hover:border-amber-400 hover:text-amber-300"
        >
          ↺ Reset
        </button>
      )}
    </div>
  )
}

const groupIndex = (id: string) => GROUPS.findIndex((g) => g.id === id)

/** Split a category's settings into one list per sub-section, keeping their order. */
function groupsOf(items: SettingDef[]) {
  const out: { group: Group; list: SettingDef[] }[] = []
  for (const s of items) {
    const g = GROUPS.find((x) => x.id === s.group)
    if (!g) continue
    const last = out[out.length - 1]
    if (last && last.group.id === g.id) last.list.push(s)
    else out.push({ group: g, list: [s] })
  }
  return out
}

/** Where the settings page was left (category, search, scroll), so coming back picks up there. Lasts until the app closes. */
const lastView: { cat: CategoryId; q: string; scroll: number } = { cat: 'display', q: '', scroll: 0 }

export default function SettingsPage({ cards = [], meta = null }: { cards?: CardRecord[]; meta?: IndexMeta | null }) {
  const { settings, update, updatePage, reset } = useSettings()
  const [cat, setCat] = useState<CategoryId>(lastView.cat)
  const [q, setQ] = useState(lastView.q)
  const scrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => { lastView.cat = cat; lastView.q = q }, [cat, q])
  useLayoutEffect(() => { if (scrollRef.current) scrollRef.current.scrollTop = lastView.scroll }, [])
  const query = q.trim().toLowerCase()
  const ctx: RenderCtx = { settings, update, updatePage, cards, meta }

  const matches = useMemo(() => {
    if (!query) return SETTINGS
    const terms = query.split(/\s+/)
    return SETTINGS.filter((s) => {
      const catLabel = CATEGORIES.find((c) => c.id === s.category)?.label ?? ''
      const groupLabel = GROUPS.find((g) => g.id === s.group)?.label ?? ''
      const hay = [s.title, s.desc, catLabel, groupLabel, s.section ?? '', ...(s.keywords ?? [])].join(' ').toLowerCase()
      return terms.every((t) => hay.includes(t))
    })
  }, [query])

  const countFor = (id: CategoryId) => matches.filter((s) => s.category === id).length
  const groupsIn = (id: CategoryId) => GROUPS.filter((g) => SETTINGS.some((s) => s.category === id && s.group === g.id))
  const visibleCats = query ? CATEGORIES.filter((c) => countFor(c.id) > 0) : CATEGORIES.filter((c) => c.id === cat)

  // Which sub-section (Card DB, Deck Builder...) is in view, for the sidebar highlight.
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  const spyLock = useRef(0)
  const updateSpy = (el: HTMLElement) => {
    if (Date.now() < spyLock.current) return
    const gs = groupsIn(cat)
    if (!gs.length) return
    const top = el.getBoundingClientRect().top + 80
    let cur = gs[0].id
    for (const g of gs) {
      const h = document.getElementById(`grp-${cat}-${g.id}`)
      if (h && h.getBoundingClientRect().top <= top) cur = g.id
    }
    if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 4) cur = gs[gs.length - 1].id
    setActiveGroup(cur)
  }
  useEffect(() => { if (scrollRef.current) updateSpy(scrollRef.current) }, [cat, query])

  const jumpTo = (c: CategoryId, g: string) => {
    setCat(c)
    setQ('')
    setActiveGroup(g)
    spyLock.current = Date.now() + 900
    setTimeout(() => document.getElementById(`grp-${c}-${g}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0)
  }

  /** Restore only the settings listed in `items` (one category + group). */
  const resetSection = (items: SettingDef[]) => {
    const root: Record<string, unknown> = {}
    const pages: Record<string, Record<string, unknown>> = {}
    for (const s of items) {
      const page = GROUPS.find((g) => g.id === s.group)?.page
      for (const f of s.fields ?? []) {
        if (page) {
          pages[page] = pages[page] ?? {}
          pages[page][f] = (DEFAULT_SETTINGS[page] as unknown as Record<string, unknown>)[f]
        } else {
          root[f] = (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[f]
        }
      }
    }
    if (Object.keys(root).length) update(root as Partial<Settings>)
    for (const [p, patch] of Object.entries(pages)) updatePage(p as PageKey, patch as Partial<Settings[PageKey]>)
  }

  return (
    <div className="flex-1 min-w-0 flex min-h-0">
      <div className="w-60 shrink-0 border-r border-slate-800 p-3 flex flex-col gap-3 overflow-y-auto thin-scroll">
        <div className="relative">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }}
            placeholder="Search settings…"
            className="w-full bg-slate-900 border border-slate-700 rounded pl-3 pr-8 py-1.5 text-sm outline-none focus:border-amber-400"
          />
          {q && (
            <button onClick={() => setQ('')} title="Clear search" className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white p-1">
              <IconX />
            </button>
          )}
        </div>
        <nav className="space-y-1">
          {CATEGORIES.map((c) => {
            const n = countFor(c.id)
            const active = !query && cat === c.id
            return (
              <div key={c.id}>
                <button
                  onClick={() => { setCat(c.id); setQ('') }}
                  className={`w-full flex items-center gap-2.5 text-[15px] px-3 py-2 rounded-lg ${active ? 'bg-amber-400 text-white font-semibold' : query && n === 0 ? 'text-slate-600 hover:bg-slate-900' : 'text-slate-300 hover:bg-slate-900'}`}
                >
                  {c.icon}
                  <span className="truncate">{c.label}</span>
                  {query && <span className="ml-auto text-xs opacity-70">{n}</span>}
                </button>
                {!query && groupsIn(c.id).length > 1 && groupsIn(c.id).map((g) => {
                  const on = cat === c.id && activeGroup === g.id
                  const groupItems = SETTINGS.filter((x) => x.category === c.id && x.group === g.id)
                  const canReset = groupItems.every((x) => x.fields)
                  return (
                    <div key={g.id} className={`flex items-center rounded ml-4 mr-2 mt-1 ${on ? 'bg-slate-800/50' : 'hover:bg-slate-900'}`}>
                      <button
                        onClick={() => jumpTo(c.id, g.id)}
                        className={`flex-1 min-w-0 text-left text-sm pl-6 pr-2 py-0.5 truncate ${on ? 'text-slate-200' : 'text-slate-400 hover:text-slate-200'}`}
                      >
                        {g.label}
                      </button>
                      {on && canReset && (
                        <button
                          onClick={() => { if (window.confirm(`Reset the ${g.label} settings in ${c.label} to their defaults?`)) resetSection(groupItems) }}
                          title={`Reset ${g.label} defaults`}
                          className="shrink-0 px-2 py-0.5 text-slate-500 hover:text-amber-300"
                        >
                          ↺
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })}
        </nav>
      </div>

      <div ref={scrollRef} onScroll={(e) => { lastView.scroll = e.currentTarget.scrollTop; updateSpy(e.currentTarget) }} className="flex-1 min-w-0 overflow-y-auto thin-scroll p-6">
        <div className="w-full">
          <h1 className="text-2xl font-bold text-slate-100 mb-1">Settings</h1>
          <p className="text-sm text-slate-500 mb-6">
            {query ? `${matches.length} result${matches.length === 1 ? '' : 's'} for “${q.trim()}”` : 'Saved on this computer and applied across the whole app.'}
          </p>

          {query && matches.length === 0 && (
            <div className="text-sm text-slate-400">No settings match. Try a shorter or different word.</div>
          )}

          {visibleCats.map((c) => {
            const items = matches
              .filter((s) => s.category === c.id)
              .sort((a, b) => groupIndex(a.group) - groupIndex(b.group))
            return (
              <section key={c.id} className="mb-8">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-0.5">{c.label}</h2>
                <p className="text-xs text-slate-500 mb-1.5">{c.blurb}</p>
                {items.length === 0
                  ? <div className="rounded-lg border border-slate-800 bg-slate-950/50 px-4 py-4 text-sm text-slate-500">No options here yet.</div>
                  : groupsOf(items).map(({ group, list }) => (
                    <div key={group.id} className="mb-6 last:mb-0">
                      <GroupHeader
                        id={`grp-${c.id}-${group.id}`}
                        group={group}
                        onReset={list.every((x) => x.fields) ? () => resetSection(list) : undefined}
                      />
                      <div className="rounded-lg border border-slate-800 bg-slate-950/50 px-4">
                        {list.map((s, i) => {
                          const newSection = !!s.section && s.section !== list[i - 1]?.section
                          return (
                            <Fragment key={s.id}>
                              {newSection && (
                                <div className="-mx-4 mt-3 first:mt-0 px-4 py-2 flex items-center gap-2 bg-blue-950/40 border-b border-slate-700 first:rounded-t-lg text-xs font-bold uppercase tracking-wider text-amber-200">
                                  <span className="w-1 h-4 rounded bg-amber-400" />
                                  {s.section}
                                </div>
                              )}
                              <Row def={s} ctx={ctx} />
                            </Fragment>
                          )
                        })}
                      </div>
                    </div>
                  ))}
              </section>
            )
          })}

          <div className="flex flex-wrap gap-2">
            {!query && (
              <button
                onClick={() => {
                  const label = CATEGORIES.find((c) => c.id === cat)?.label ?? 'this category'
                  if (window.confirm(`Reset every ${label} setting to its default?`)) resetSection(SETTINGS.filter((x) => x.category === cat))
                }}
                className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500"
              >
                Reset {CATEGORIES.find((c) => c.id === cat)?.label} to defaults
              </button>
            )}
            <button
              onClick={() => { if (window.confirm('Reset all settings to their defaults?')) reset() }}
              className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500"
            >
              Reset all settings
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}