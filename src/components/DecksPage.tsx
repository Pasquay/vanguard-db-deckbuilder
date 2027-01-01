import { useEffect, useMemo, useState } from 'react'
import type { CardRecord } from '../lib/types.ts'
import { thumbUrl, fullUrl } from '../lib/types.ts'
import CardImg, { HoloFrame } from './CardImg.tsx'
import { IconCopy, IconPrinter, IconTrash, IconChevronDown, IconChevronRight } from './icons.tsx'
import { deckCover, type SavedDeck } from './DeckBuilder.tsx'
import type { IndexMeta } from '../lib/types.ts'
import { useSettings } from '../lib/settings.tsx'
import { CheckDropdown } from './Searcher.tsx'
import { isShut, mineInit, officialInit, saveLast, subInit, tournamentInit, useScrollMemory, zebra } from '../lib/deckLists.ts'

// ── Types ──────────────────────────────────────────────────────────────────────
type DecksSub = 'mine' | 'official' | 'tournament' | 'community'
type OfficialKind = 'trial' | 'icon' | 'legend' | 'other'

const KIND_LABELS: Record<OfficialKind, string> = {
  trial: 'Trial Decks',
  icon: 'Icon Decks',
  legend: 'Legend Decks',
  other: 'Other Prebuilt',
}

// ── Deck Records ──────────────────────────────────────────────────────────────────────
export interface PreconRecord extends SavedDeck {
  kind: OfficialKind
  set: string
  clan?: string
  preview?: string[]
  g_zone?: Record<string, number>
}

interface TournamentDeckRecord {
  event_url: string
  placement: string
  format: string
  deck_code: string
  decklog_url: string
  title: string
  series: string
  nation: string
  clan?: string
  year?: string | number
  main: Record<string, number>
  g_zone: Record<string, number>
}

type TGroup = {
  key: string
  items: TournamentDeckRecord[]
  subgroups: { key: string; items: TournamentDeckRecord[] }[] | null
}

function tournamentToPrecon(d: TournamentDeckRecord): PreconRecord {
  return {
    id: d.deck_code,
    name: d.title || `${d.nation} (${d.deck_code})`,
    kind: 'other' as OfficialKind,
    set: d.deck_code,
    clan: d.nation || undefined,
    formatId: d.format.toLowerCase(),
    strictness: 'strict',
    region: 'EN',
    asOf: '',
    asOfPreset: '',
    starter: Object.keys(d.main)[0] ?? null,
    cover: Object.keys(d.main)[0] ?? null,
    updatedAt: 0,
    main: d.main,
    g_zone: d.g_zone,
    preview: Object.keys(d.main).slice(0, 6),
  } as unknown as PreconRecord
}

// ── Helpers ────────────────────────────────────────────────────────────────────
function deckMainClan(d: SavedDeck, byNumber: Map<string, CardRecord>): string {
  const m = new Map<string, number>()
  for (const [num, n] of Object.entries(d.main)) {
    const c = byNumber.get(num)
    const k = c?.clan ?? 'No clan'
    m.set(k, (m.get(k) ?? 0) + n)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'No clan'
}

function deckNation(d: SavedDeck, byNumber: Map<string, CardRecord>): string {
  const m = new Map<string, number>()
  for (const [num, n] of Object.entries(d.main)) {
    const k = byNumber.get(num)?.nation
    if (k) m.set(k, (m.get(k) ?? 0) + n)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? deckCover(d, byNumber)?.nation ?? 'No nation'
}

function deckEra(d: SavedDeck, meta: IndexMeta): string {
  const eraCounts = new Map<string, number>()
  for (const [cardNum, count] of Object.entries(d.main)) {
    const setCode = cardNum.split('/')[0]
    for (const era of meta.eras) {
      if (era.sets.some((s) => s.code === setCode)) {
        eraCounts.set(era.name, (eraCounts.get(era.name) ?? 0) + count)
        break
      }
    }
  }
  if (eraCounts.size === 0) return 'Unknown'
  return [...eraCounts.entries()].sort((a, b) => b[1] - a[1])[0][0]
}

function preconFeatured(deck: PreconRecord, byNumber: Map<string, CardRecord>, count: number): CardRecord[] {
  const out: CardRecord[] = []
  const seen = new Set<string>()

  const add = (num: string | null | undefined) => {
    if (!num) return
    const c = byNumber.get(num)
    if (c && !seen.has(num)) { seen.add(num); out.push(c) }
  }

  add(deck.cover)
  add(deck.starter)

  if (deck.preview) {
    for (const num of deck.preview) {
      if (out.length >= count) break
      add(num)
    }
  }

  if (out.length < count) {
    const rest = Object.keys(deck.main).filter((num) => !seen.has(num)).sort()
    for (const num of rest) {
      if (out.length >= count) break
      add(num)
    }
  }

  return out.slice(0, count)
}

const uid = () => Math.random().toString(36).slice(2, 10)

// Some decks (older tournament recipes) list G units inside `main`. Move any G Unit into g_zone.
function splitGZone<T extends { main: Record<string, number>; g_zone?: Record<string, number> }>(d: T, byNumber: Map<string, CardRecord>): T {
  const main: Record<string, number> = {}
  const g: Record<string, number> = { ...(d.g_zone ?? {}) }
  for (const [num, n] of Object.entries(d.main)) {
    if (byNumber.get(num)?.card_type === 'G Unit') g[num] = (g[num] ?? 0) + n
    else main[num] = n
  }
  return { ...d, main, g_zone: g }
}

// Starter guess for decks with no starter field: the Normal Unit (grade 0) with the
// fewest copies, falling back to any grade 0 unit. Ties are broken by name.
function pickStarter(main: Record<string, number>, byNumber: Map<string, CardRecord>): string | null {
  const g0 = Object.entries(main)
    .map(([num, n]) => ({ num, n, c: byNumber.get(num) }))
    .filter((x): x is { num: string; n: number; c: CardRecord } => !!x.c && (x.c.grade ?? -1) === 0)
  const normals = g0.filter((x) => x.c.card_type === 'Normal Unit')
  const pool = normals.length > 0 ? normals : g0
  pool.sort((a, b) => a.n - b.n || a.c.name.localeCompare(b.c.name))
  return pool[0]?.num ?? null
}

// ── Deck Modal ─────────────────────────────────────────────────────────────────
function DeckModal({ deck: rawDeck, byNumber, onClose, onAddToDeck, onOpenInBuilder, onZoom, onStep, position, splitStarter = false, autoStarter = false }: {
  /** Given for decks that are already in My Decks: the footer button just opens the deck in the builder. */
  onOpenInBuilder?: (id: string) => void
  onStep?: (dir: 1 | -1) => void
  position?: string
  onZoom?: (c: CardRecord, list: CardRecord[]) => void
  splitStarter?: boolean
  autoStarter?: boolean
  deck: PreconRecord | SavedDeck
  byNumber: Map<string, CardRecord>
  onClose: () => void
  onAddToDeck: (d: SavedDeck, open: boolean) => void
}) {
  // Starting values come from Settings > Page defaults > Decks > Deck preview popup.
  const { settings } = useSettings()
  const dk = settings.decks
  const [cols, setCols] = useState(dk.previewCols)
  const [sortBy, setSortBy] = useState<'number' | 'grade' | 'power' | 'name' | 'trigger'>(dk.previewSort)
  const [groupBy, setGroupBy] = useState<'none' | 'grade' | 'type' | 'trigger'>(dk.previewGroup)
  const [sortAsc, setSortAsc] = useState(dk.previewSortDir !== 'desc')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [viewMode, setViewMode] = useState<'individual' | 'stacked'>(dk.previewLayout === 'stack' ? 'stacked' : 'individual')
  const [added, setAdded] = useState(false)
  const [zoomed, setZoomed] = useState<CardRecord | null>(null)
  const [showExport, setShowExport] = useState(false)
  const [exportLabels, setExportLabels] = useState(settings.deckBuilder.exportLabels)
  const [exportNames, setExportNames] = useState(settings.deckBuilder.exportNames)
  const [copied, setCopied] = useState(false)
  const deck = useMemo(() => splitGZone(rawDeck, byNumber), [rawDeck, byNumber])

    const { entries, gEntries, starterEntries } = useMemo(() => {
    const build = (m: Record<string, number> | undefined) => {
      const raw = Object.entries(m ?? {})
        .map(([num, n]) => ({ c: byNumber.get(num), n }))
        .filter((x): x is { c: CardRecord; n: number } => !!x.c)
      raw.sort((a, b) => {
        let cmp = 0
        switch (sortBy) {
          case 'grade': cmp = (b.c.grade ?? 0) - (a.c.grade ?? 0) || a.c.name.localeCompare(b.c.name); break
          case 'power': cmp = (b.c.power ?? 0) - (a.c.power ?? 0) || a.c.name.localeCompare(b.c.name); break
          case 'name': cmp = a.c.name.localeCompare(b.c.name); break
          case 'trigger': cmp = (a.c.trigger_type ?? '').localeCompare(b.c.trigger_type ?? '') || a.c.name.localeCompare(b.c.name); break
          default: cmp = a.c.card_number.localeCompare(b.c.card_number)
        }
        return sortAsc ? cmp : -cmp
      })
      return raw
    }
    let mainMap: Record<string, number> = deck.main
    let starterEntries: { c: CardRecord; n: number }[] = []
    const sNum = autoStarter ? pickStarter(deck.main, byNumber) : splitStarter ? deck.starter : null
    const sCard = sNum ? byNumber.get(sNum) : undefined
    if (sNum && sCard && (deck.main[sNum] ?? 0) > 0) {
      mainMap = { ...deck.main }
      if (mainMap[sNum] <= 1) delete mainMap[sNum]
      else mainMap[sNum] -= 1
      starterEntries = [{ c: sCard, n: 1 }]
    }
    return { entries: build(mainMap), gEntries: build(deck.g_zone), starterEntries }
  }, [deck, byNumber, sortBy, sortAsc, splitStarter, autoStarter])

  useEffect(() => {
    if (!onStep) return
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return
      if (document.querySelector('[data-card-lightbox]') || document.querySelector('[data-export-dialog]') || zoomed) return
      onStep(e.key === 'ArrowRight' ? 1 : -1)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onStep, zoomed])

  const total = Object.values(deck.main).reduce((s, n) => s + n, 0)
  const gTotal = Object.values(deck.g_zone ?? {}).reduce((s, n) => s + n, 0)
  const isEmpty = total === 0
  const headInfo = 'set' in deck ? `${deck.clan ?? ''}${deck.clan ? ' · ' : ''}${deck.set}` : `${deckMainClan(deck, byNumber)} · ${deck.formatId}`
  const zoomList = [...gEntries, ...starterEntries, ...entries]
    .map((x) => x.c)
    .filter((c, i, a) => a.findIndex((y) => y.card_number === c.card_number) === i)
  const openCard = (c: CardRecord) => (onZoom ? onZoom(c, zoomList) : setZoomed(c))

  // Export: same text format as the deck builder's Export dialog.
  const exportStarter = starterEntries[0]?.c ?? (deck.starter ? byNumber.get(deck.starter) : undefined)
  const deckText = () => {
    const code = (c: CardRecord) => c.card_number.replace('/', '-').replace(/(EN|JP)$/, '')
    const line = (c: CardRecord, n: number) => n + 'x ' + code(c) + (exportNames ? ' ' + c.name : '')
    const out: string[] = []
    if (exportLabels) {
      if (exportStarter) out.push('Starting Vanguard', line(exportStarter, 1), '')
      const mainRows = entries
        .map(({ c, n }) => ({ c, n: starterEntries.length === 0 && exportStarter && c.card_number === exportStarter.card_number ? n - 1 : n }))
        .filter((r) => r.n > 0)
      out.push('Main Deck', ...mainRows.map(({ c, n }) => line(c, n)))
      if (gEntries.length > 0) out.push('', 'G Zone', ...gEntries.map(({ c, n }) => line(c, n)))
    } else {
      const merged = new Map<string, { c: CardRecord; n: number }>()
      for (const { c, n } of [...starterEntries, ...entries]) {
        const cur = merged.get(c.card_number)
        if (cur) cur.n += n
        else merged.set(c.card_number, { c, n })
      }
      out.push(...[...merged.values()].map(({ c, n }) => line(c, n)))
      out.push(...gEntries.map(({ c, n }) => line(c, n)))
    }
    return out.join('\n')
  }
  const copyText = async () => {
    const text = deckText()
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const handleAddToDeck = () => {
    const copied: SavedDeck = {
      ...deck,
      id: uid(),
      name: deck.name,
      starter: autoStarter ? (pickStarter(deck.main, byNumber) ?? deck.starter) : deck.starter,
      cover: deck.cover ?? null,
      updatedAt: Date.now(),
    }
    if (dk.afterAdd === 'builder') {
      onAddToDeck(copied, true)
      onClose()
    } else {
      onAddToDeck(copied, false)
      setAdded(true)
      window.setTimeout(() => setAdded(false), 2000)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-4xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center gap-4 px-5 py-4 border-b border-slate-800 min-w-0">
          <div className="min-w-0 flex-1">
            <div className="text-lg font-bold text-slate-100 truncate">{deck.name}</div>
            <div className="text-xs text-slate-500 mt-0.5 truncate">
              {headInfo} · {total > 0 ? `${total}/50 cards${gTotal > 0 ? ` + ${gTotal} G` : ''}` : 'deck list coming soon'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex rounded overflow-hidden border border-slate-700 text-xs">
              <button onClick={() => setViewMode('individual')} className={`px-2.5 py-1 ${viewMode === 'individual' ? 'bg-amber-400 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}>Spread</button>
              <button onClick={() => setViewMode('stacked')} className={`px-2.5 py-1 ${viewMode === 'stacked' ? 'bg-amber-400 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}>Stack</button>
            </div>
            <select value={groupBy} onChange={(e) => { setGroupBy(e.target.value as typeof groupBy); setCollapsed(new Set()) }} className="text-xs bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-300">
              <option value="none">Group by</option>
              <option value="grade">Grade</option>
              <option value="type">Unit type</option>
              <option value="trigger">Trigger</option>
            </select>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="text-xs bg-slate-900 border border-slate-700 rounded px-2 py-1 text-slate-300">
              <option value="number">Sort by</option>
              <option value="name">Name</option>
              <option value="grade">Grade</option>
              <option value="power">Power</option>
              <option value="trigger">Trigger</option>
            </select>
            <button onClick={() => setSortAsc((v) => !v)} title={sortAsc ? 'Ascending' : 'Descending'} className="w-7 h-7 rounded border border-slate-700 hover:border-slate-500 text-slate-300 text-sm">
              {sortAsc ? '↑' : '↓'}
            </button>
            <div className="flex items-center gap-1 text-sm text-slate-300">
              <button onClick={() => setCols((v) => Math.max(3, v - 1))} className="w-7 h-7 rounded border border-slate-700 hover:border-slate-500">−</button>
              <span className="w-6 text-center">{cols}</span>
              <button onClick={() => setCols((v) => Math.min(12, v + 1))} className="w-7 h-7 rounded border border-slate-700 hover:border-slate-500">+</button>
            </div>
            {onStep && (
              <div className="flex items-center gap-1 text-sm text-slate-300">
                <button onClick={() => onStep(-1)} title="Previous deck (←)" className="w-7 h-7 rounded border border-slate-700 hover:border-amber-400 hover:text-amber-300">‹</button>
                {position && <span className="text-xs text-slate-500 w-14 text-center">{position}</span>}
                <button onClick={() => onStep(1)} title="Next deck (→)" className="w-7 h-7 rounded border border-slate-700 hover:border-amber-400 hover:text-amber-300">›</button>
              </div>
            )}
            <button onClick={onClose} className="text-slate-400 hover:text-white text-xl leading-none px-2">✕</button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto thin-scroll p-4">
          {isEmpty ? (
            <div className="flex items-center justify-center h-48 text-slate-500 text-sm">Deck list coming soon.</div>
          ) : (() => {
            const cardTile = (c: CardRecord, k: number) => (
              <div key={`${c.card_number}#${k}`} onClick={() => openCard(c)} className="group/tile relative rounded overflow-hidden ring-1 ring-slate-800 hover:ring-amber-400/60 cursor-zoom-in">
                <div className="w-full aspect-[50/73] bg-black">
                  <CardImg rarity={c.rarity} src={thumbUrl(c)} alt={c.name} className="w-full h-full object-contain" />
                </div>
                <div className="absolute bottom-0 left-0 right-0 px-1 py-0.5 bg-black/60 text-white text-[10px] font-medium truncate">{c.name}</div>
              </div>
            )

            const stackedTile = (c: CardRecord, n: number) => (
              <div key={c.card_number} onClick={() => openCard(c)} className="group/tile relative rounded overflow-hidden ring-1 ring-slate-800 hover:ring-amber-400/60 cursor-zoom-in">
                <div className="w-full aspect-[50/73] bg-black">
                  <CardImg rarity={c.rarity} src={thumbUrl(c)} alt={c.name} className="w-full h-full object-contain" />
                </div>
                <div className="absolute bottom-0 left-0 right-0 px-1 py-0.5 bg-black/60 text-white text-[10px] font-medium flex items-center justify-between">
                  <span className="truncate mr-1">{c.name}</span>
                  <span className="shrink-0 text-amber-300 font-bold">{n}x</span>
                </div>
              </div>
            )

            const renderGrid = (items: { c: CardRecord; n: number }[]) => (
              <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
                {viewMode === 'individual'
                  ? items.flatMap(({ c, n }) => Array.from({ length: n }, (_, k) => cardTile(c, k)))
                  : items.map(({ c, n }) => stackedTile(c, n))
                }
              </div>
            )

            const getGroupKey = (c: CardRecord) => {
              if (groupBy === 'grade') return `Grade ${c.grade ?? '?'}`
              if (groupBy === 'type') return c.card_type ?? 'Unknown'
              if (groupBy === 'trigger') return c.card_type === 'Trigger Unit' ? (c.trigger_type ?? 'Trigger') : 'Non-Trigger'
              return ''
            }

            const sectionHead = (label: string, n: number) => (
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-200 uppercase tracking-wider mb-2">
                <span>{label}</span>
                <span className="text-slate-500 normal-case">({n})</span>
              </div>
            )

            const mainCount = entries.reduce((s, x) => s + x.n, 0)
            const hasExtra = gEntries.length > 0 || starterEntries.length > 0

            let mainBody: React.ReactNode
            if (groupBy === 'none') {
              mainBody = renderGrid(entries)
            } else {
              const grouped = new Map<string, { c: CardRecord; n: number }[]>()
              for (const e of entries) {
                const k = getGroupKey(e.c)
                if (!grouped.has(k)) grouped.set(k, [])
                grouped.get(k)!.push(e)
              }
              mainBody = (
                <div className="space-y-4">
                  {[...grouped.entries()].map(([label, items]) => {
                    const isCollapsed = isShut(dk.previewGroupsOpen === 'open', collapsed, label)
                    return (
                      <div key={label}>
                        <button
                          onClick={() => setCollapsed((p) => { const n = new Set(p); if (n.has(label)) n.delete(label); else n.add(label); return n })}
                          className="flex items-center gap-2 text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2 hover:text-amber-100 w-full text-left"
                        >
                          <span>{isCollapsed ? '▸' : '▾'}</span>
                          <span>{label}</span>
                          <span className="text-slate-500 normal-case">({items.reduce((s, x) => s + x.n, 0)})</span>
                        </button>
                        {!isCollapsed && renderGrid(items)}
                      </div>
                    )
                  })}
                </div>
              )
            }

            return (
              <div className="space-y-5">
                {gEntries.length > 0 && (
                  <div>{sectionHead('G Zone', gTotal)}{renderGrid(gEntries)}</div>
                )}
                {starterEntries.length > 0 && (
                  <div>{sectionHead('Starter', 1)}{renderGrid(starterEntries)}</div>
                )}
                <div>
                  {hasExtra && sectionHead('Main Deck', mainCount)}
                  {mainBody}
                </div>
              </div>
            )
          })()}
        </div>

        {/* Lightbox */}
        {zoomed && (
          <div className="fixed inset-0 z-[60] bg-black/85 flex items-center justify-center p-6" onClick={() => setZoomed(null)}>
            <HoloFrame rarity={zoomed.rarity} seed={zoomed.card_number} className="inline-block leading-none"><img src={fullUrl(zoomed)} alt={zoomed.name} onClick={(e) => e.stopPropagation()} className="max-h-[90vh] max-w-[90vw] object-contain rounded-lg shadow-2xl" /></HoloFrame>
            <div className="absolute bottom-4 text-sm text-slate-400">{zoomed.name} · {zoomed.card_number} — click anywhere to close</div>
          </div>
        )}

        {/* Export dialog */}
        {showExport && (
          <div data-export-dialog className="fixed inset-0 z-[70] bg-black/70 flex items-center justify-center p-6" onClick={() => setShowExport(false)}>
            <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-950 p-4" onClick={(e) => e.stopPropagation()}>
              <div className="text-sm font-bold mb-1">Export deck list</div>
              <div className="text-xs text-slate-500 mb-3">One card per line, e.g. <span className="text-slate-300">4x BT01-001 Blaster Blade</span>.</div>
              <label className="flex items-center gap-2 text-sm text-slate-300 mb-3 cursor-pointer">
                <input type="checkbox" checked={exportLabels} onChange={(e) => setExportLabels(e.target.checked)} className="accent-amber-400" />
                Label the starting vanguard and G units
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-300 mb-3 cursor-pointer">
                <input type="checkbox" checked={exportNames} onChange={(e) => setExportNames(e.target.checked)} className="accent-amber-400" />
                Include card names
              </label>
              <textarea readOnly value={deckText()} rows={14} className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-xs font-mono outline-none" />
              <div className="flex gap-2 mt-3">
                <button
                  onClick={() => { void copyText().then(() => setTimeout(() => setShowExport(false), 700)) }}
                  className="flex-1 py-2 rounded bg-amber-400 text-white text-sm font-bold hover:brightness-110"
                >
                  {copied ? 'Copied!' : 'Copy to clipboard'}
                </button>
                <button onClick={() => setShowExport(false)} className="px-4 py-2 rounded border border-slate-700 text-sm">Close</button>
              </div>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-800 flex justify-end gap-2">
          <button onClick={() => setShowExport(true)} disabled={isEmpty} title="Export the deck list" className="px-4 py-2 rounded-lg border border-slate-700 text-sm font-semibold hover:border-slate-500 disabled:opacity-40 disabled:cursor-not-allowed">
            Export
          </button>
          {onOpenInBuilder ? (
            <button onClick={() => { onOpenInBuilder(rawDeck.id); onClose() }} className="px-4 py-2 rounded-lg bg-amber-400 text-white font-semibold text-sm hover:bg-amber-500">
              Open in Builder
            </button>
          ) : (
            <button onClick={handleAddToDeck} disabled={isEmpty} className="px-4 py-2 rounded-lg bg-amber-400 text-white font-semibold text-sm hover:bg-amber-500 disabled:opacity-40 disabled:cursor-not-allowed">
              {added ? '✓ Added to My Decks' : dk.afterAdd === 'builder' ? '+ Add to My Decks & Open in Builder' : '+ Add to My Decks'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

// ── Official / Tournament / Community List ─────────────────────────────────────
function PreconsList({ byNumber, navCollapsed, onAdd, onZoom }: {
  byNumber: Map<string, CardRecord>
  navCollapsed: boolean
  onAdd: (d: SavedDeck, open: boolean) => void
  onZoom: (c: CardRecord, list: CardRecord[]) => void
}) {
  // Starting values come from Settings > Page defaults > Decks.
  const { settings } = useSettings()
  const startOpen = settings.decks.groupsOpen === 'open'
  const [init] = useState(() => officialInit(settings.decks))
  const [officialKind, setOfficialKind] = useState<OfficialKind>(init.kind)
  const [precons, setPrecons] = useState<PreconRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<'grid' | 'list'>(init.view)
  const [clanFilter, setClanFilter] = useState<Set<string>>(new Set(init.clans))
  const [groupBy, setGroupBy] = useState<'none' | 'clan' | 'nation' | 'era'>(init.groupBy)
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'clan' | 'nation' | 'set'>(init.sortBy)
  const [sortAsc, setSortAsc] = useState(init.sortAsc)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  useEffect(() => {
    saveLast('official', { kind: officialKind, view, groupBy, sortBy, sortAsc, clans: [...clanFilter] })
  }, [officialKind, view, groupBy, sortBy, sortAsc, clanFilter])
  const [modal, setModal] = useState<PreconRecord | null>(null)
  const [previewZoom, setPreviewZoom] = useState<CardRecord | null>(null)

  useEffect(() => {
    fetch('/card-images/Decks/precons.json')
      .then((r) => r.json())
      .then(setPrecons)
      .catch(() => setPrecons([]))
      .finally(() => setLoading(false))
  }, [])



  const filtered = precons.filter((d) => d.kind === officialKind)
  const clans = [...new Set(filtered.map((d) => d.clan ?? '').filter(Boolean))].sort()
  const clanFilteredBase = filtered.filter((d) => clanFilter.size === 0 || (d.clan != null && clanFilter.has(d.clan)))
  const clanFiltered = sortBy === 'default'
    ? (sortAsc ? clanFilteredBase : [...clanFilteredBase].reverse())
    : [...clanFilteredBase].sort((a, b) => {
        const cmp = sortBy === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true })
          : sortBy === 'clan' ? (a.clan ?? '').localeCompare(b.clan ?? '') || a.name.localeCompare(b.name)
          : sortBy === 'nation' ? deckNation(a, byNumber).localeCompare(deckNation(b, byNumber)) || a.name.localeCompare(b.name)
          : a.set.localeCompare(b.set, undefined, { numeric: true }) || a.name.localeCompare(b.name)
        return sortAsc ? cmp : -cmp
      })

  const groups = useMemo(() => {
    if (groupBy === 'clan') {
      const m = new Map<string, PreconRecord[]>()
      for (const d of clanFiltered) {
        const k = d.clan ?? 'Unknown'
        if (!m.has(k)) m.set(k, [])
        m.get(k)!.push(d)
      }
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, items]) => ({ key, items }))
    }
    if (groupBy === 'nation') {
      const m = new Map<string, PreconRecord[]>()
      for (const d of clanFiltered) {
        const k = deckNation(d, byNumber)
        if (!m.has(k)) m.set(k, [])
        m.get(k)!.push(d)
      }
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, items]) => ({ key, items }))
    }
    if (groupBy === 'era') {
      const m = new Map<string, PreconRecord[]>()
      for (const d of clanFiltered) {
        const k = d.formatId ?? 'Unknown'
        if (!m.has(k)) m.set(k, [])
        m.get(k)!.push(d)
      }
      return [...m.entries()].map(([key, items]) => ({ key, items }))
    }
    return [{ key: '', items: clanFiltered }]
  }, [clanFiltered, groupBy, byNumber])

  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups])
  const toggleGroup = (k: string) => setCollapsedGroups((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const stepModal = (dir: 1 | -1) => {
    if (!modal || flat.length < 2) return
    const i = flat.findIndex((d) => d.id === modal.id)
    if (i < 0) return
    setModal(flat[(i + dir + flat.length) % flat.length])
  }

  const tile = (d: PreconRecord) => {
    const cover = deckCover(d, byNumber)
    const total = Object.values(d.main).reduce((s, n) => s + n, 0)
    return (
      <div key={d.id} className="rounded-lg overflow-hidden border border-slate-800 hover:border-amber-400/60 bg-slate-950/50 flex flex-col">
        <div className="w-full aspect-[50/73] bg-black flex items-center justify-center overflow-hidden cursor-pointer" onClick={() => setModal(d)} title="View deck">
          {cover
            ? <CardImg rarity={cover.rarity} src={thumbUrl(cover)} alt={cover.name} className="w-full h-full object-contain" />
            : <div className="text-slate-600 text-3xl">⚔</div>
          }
        </div>
        <div className="p-2">
          <div className="text-[15px] font-semibold truncate" title={d.name}>{d.name}</div>
          <div className="text-xs text-slate-500">{d.clan ? `${d.clan} · ` : ''}{d.set} · {total > 0 ? `${total}/50` : 'coming soon'}</div>
          <div className="flex gap-1 mt-1.5">
            <button onClick={() => setModal(d)} className="flex-1 text-xs px-2 py-1 rounded bg-slate-800 hover:bg-amber-400 hover:text-white font-semibold">View Deck</button>
          </div>
        </div>
      </div>
    )
  }

  const row = (d: PreconRecord, i: number) => {
    const total = Object.values(d.main).reduce((s, n) => s + n, 0)
    const feat = preconFeatured(d, byNumber, navCollapsed ? 8 : 6)
    const cl = feat.map((c) => c.clan).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · ')
    return (
      <div key={d.id} className={`flex items-center gap-4 border-b border-slate-800/60 last:border-b-0 px-5 py-4 ${zebra(i)}`}>
        <button onClick={() => setModal(d)} className="w-64 shrink-0 text-left">
          <div className="text-[15px] font-bold leading-snug">{d.name}</div>
          <div className="text-xs text-slate-500 mt-1">{d.clan ? `${d.clan} · ` : ''}{d.set} · {total > 0 ? `${total}/50` : 'coming soon'} → view deck</div>
          <div className="text-xs text-slate-400 mt-1.5 leading-snug">{cl}</div>
        </button>
        <div className="flex-1 min-w-0">
          <div className="grid gap-2 overflow-hidden" style={{ gridTemplateColumns: 'repeat(auto-fill, 112px)' }}>
            {feat.map((c) => (
              <span key={c.card_number} role="button" tabIndex={0} title={`${c.name} — click to zoom`} onClick={() => setPreviewZoom(c)} onKeyDown={(e) => { if (e.key === 'Enter') setPreviewZoom(c) }} className="cursor-zoom-in">
                <span className="block rounded overflow-hidden border border-slate-800 hover:border-amber-300 bg-black">
                  <CardImg rarity={c.rarity} src={thumbUrl(c)} alt={c.name} className="w-full aspect-[50/73] object-contain" />
                </span>
                <span className="block text-[11px] truncate text-slate-300 mt-0.5">{c.name}</span>
                <span className="block text-[10px] truncate text-slate-500">{c.clan ?? ''}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (loading) return <div className="flex items-center justify-center h-64 text-slate-500 text-sm">Loading…</div>

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-6">
        {(Object.keys(KIND_LABELS) as OfficialKind[]).map((k) => (
          <button key={k} onClick={() => { setOfficialKind(k); setClanFilter(new Set()) }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium border ${officialKind === k ? 'bg-amber-400 text-white border-amber-400' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}>
            {KIND_LABELS[k]}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <div className="flex rounded overflow-hidden border border-slate-700 text-sm">
            {(['grid', 'list'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={`px-2.5 py-1 capitalize ${view === v ? 'bg-amber-400 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}>{v === 'list' ? 'rows' : v}</button>
            ))}
          </div>
          <CheckDropdown popover="left" title="Clan" options={clans} active={[...clanFilter]} onToggle={(v) => setClanFilter((prev) => { const next = new Set(prev); const s = String(v); if (next.has(s)) next.delete(s); else next.add(s); return next })} onClear={() => setClanFilter(new Set())} />
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'none' | 'clan' | 'era')} className="text-sm bg-slate-900 border border-slate-700 rounded px-2 py-1">
            <option value="none">Group: none</option>
            <option value="clan">Group: clan</option>
            <option value="nation">Group: nation</option>
            <option value="era">Group: era</option>
          </select>
          <select value={sortBy} onChange={(e) => { setSortBy(e.target.value as typeof sortBy); setSortAsc(true) }} className="text-sm bg-slate-900 border border-slate-700 rounded px-2 py-1">
            <option value="default">Sort: default</option>
            <option value="name">Sort: name</option>
            <option value="clan">Sort: clan</option>
            <option value="nation">Sort: nation</option>
            <option value="set">Sort: set</option>
          </select>
          <button onClick={() => setSortAsc((v) => !v)} title={sortAsc ? 'Ascending' : 'Descending'} className="w-7 h-7 flex items-center justify-center rounded border border-slate-700 text-slate-300 hover:border-amber-400 hover:text-amber-400 text-base">
            {sortAsc ? '↑' : '↓'}
          </button>
        </div>
      </div>

      {clanFiltered.length === 0 ? (
        <div className="text-slate-500 text-sm text-center mt-16">No decks yet for this category.</div>
      ) : (
        groups.map((g) => {
          const isOpen = !isShut(startOpen, collapsedGroups, g.key)
          return (
            <div key={g.key || 'all'} className="mb-4">
              {g.key && (
                <button onClick={() => toggleGroup(g.key)} className="flex items-center gap-2 text-base font-semibold text-amber-200 mb-2 hover:text-amber-100">
                  {isOpen ? <IconChevronDown className="w-4 h-4" /> : <IconChevronRight className="w-4 h-4" />}
                  {g.key} <span className="text-slate-500 font-normal text-sm">({g.items.length})</span>
                </button>
              )}
              {isOpen && (view === 'list'
                ? <div className="rounded-lg border border-slate-800 overflow-hidden">{g.items.map(row)}</div>
                : <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${navCollapsed ? 6 : 5}, minmax(0, 1fr))` }}>{g.items.map(tile)}</div>
              )}
            </div>
          )
        })
      )}

      {modal && <DeckModal deck={modal} byNumber={byNumber} splitStarter onZoom={onZoom} onStep={stepModal} position={`${flat.findIndex((d) => d.id === modal.id) + 1} / ${flat.length}`} onClose={() => setModal(null)} onAddToDeck={onAdd} />}

      {previewZoom && (
        <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6" onClick={() => setPreviewZoom(null)}>
          <HoloFrame rarity={previewZoom.rarity} seed={previewZoom.card_number} className="inline-block leading-none"><img src={thumbUrl(previewZoom)} alt={previewZoom.name} className="max-h-[90vh] max-w-[90vw] object-contain rounded-lg shadow-2xl" onClick={(e) => e.stopPropagation()} /></HoloFrame>
          <div className="absolute bottom-4 text-sm text-slate-400">{previewZoom.name} · {previewZoom.card_number} — click anywhere to close</div>
        </div>
      )}
    </>
  )
}

// ── Your Decks List ────────────────────────────────────────────────────────────
function MyDecksList({ decks, byNumber, meta, onOpen, onProxy, onZoom, onNew, onDuplicate, onDelete }: {
  onZoom?: (c: CardRecord, list: CardRecord[]) => void
  decks: SavedDeck[]
  byNumber: Map<string, CardRecord>
  meta: IndexMeta
  onOpen: (id: string) => void
  onProxy: (id: string) => void
  onNew: () => void
  onDuplicate: (d: SavedDeck) => void
  onDelete: (d: SavedDeck) => void
}) {
  // Starting values come from Settings > Page defaults > Decks.
  const { settings } = useSettings()
  const startOpen = settings.decks.groupsOpen === 'open'
  const [init] = useState(() => mineInit(settings.decks))
  const [view, setView] = useState<'list' | 'grid'>(init.view)
  const [search, setSearch] = useState('')
  const [clanFilter, setClanFilter] = useState<Set<string>>(new Set(init.clans))
  const [groupBy, setGroupBy] = useState<'none' | 'clan' | 'nation' | 'era'>(init.groupBy)
  const [sortBy, setSortBy] = useState<'name' | 'clan' | 'nation' | 'modified' | 'cards'>(init.sortBy)
  const [sortAsc, setSortAsc] = useState(init.sortAsc)
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const [viewing, setViewing] = useState<SavedDeck | null>(null)
  useEffect(() => {
    saveLast('mine', { view, groupBy, sortBy, sortAsc, clans: [...clanFilter] })
  }, [view, groupBy, sortBy, sortAsc, clanFilter])


  const clans = useMemo(() => {
    const s = new Set<string>()
    for (const d of decks) s.add(deckMainClan(d, byNumber))
    return [...s].sort()
  }, [decks, byNumber])

  const filtered = decks.filter((d) => {
    if (clanFilter.size > 0 && !clanFilter.has(deckMainClan(d, byNumber))) return false
    if (search.trim()) {
      const q = search.trim().toLowerCase()
      if (!d.name.toLowerCase().includes(q) && !deckMainClan(d, byNumber).toLowerCase().includes(q)) return false
    }
    return true
  })

  const sorted = [...filtered].sort((a, b) => {
    const cmp = sortBy === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true })
      : sortBy === 'clan' ? deckMainClan(a, byNumber).localeCompare(deckMainClan(b, byNumber)) || a.name.localeCompare(b.name)
      : sortBy === 'nation' ? deckNation(a, byNumber).localeCompare(deckNation(b, byNumber)) || a.name.localeCompare(b.name)
      : sortBy === 'modified' ? (a.updatedAt ?? 0) - (b.updatedAt ?? 0)
      : Object.values(a.main).reduce((s, n) => s + n, 0) - Object.values(b.main).reduce((s, n) => s + n, 0)
    return sortAsc ? cmp : -cmp
  })

  const groups = useMemo(() => {
    if (groupBy === 'none') return [{ key: '', items: sorted }]
    const m = new Map<string, SavedDeck[]>()
    for (const d of sorted) {
      const k = groupBy === 'clan' ? deckMainClan(d, byNumber) : groupBy === 'nation' ? deckNation(d, byNumber) : deckEra(d, meta)
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(d)
    }
    return [...m.entries()].map(([key, items]) => ({ key, items })).sort((a, b) => a.key.localeCompare(b.key))
  }, [sorted, groupBy, byNumber, meta])

  const toggleGroup = (k: string) => setCollapsedGroups((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n })

  const deckTotal = (d: SavedDeck) => Object.values(d.main).reduce((s, n) => s + n, 0)
  const flatMine = groups.flatMap((g) => g.items)
  const stepViewing = (dir: 1 | -1) => {
    if (!viewing || flatMine.length < 2) return
    const i = flatMine.findIndex((d) => d.id === viewing.id)
    if (i < 0) return
    setViewing(flatMine[(i + dir + flatMine.length) % flatMine.length])
  }

  const row = (d: SavedDeck, i: number) => {
    const cover = deckCover(d, byNumber)
    return (
      <div key={d.id} onClick={(e) => { if (!(e.target as HTMLElement).closest('button')) setViewing(d) }} title="View deck" className={`flex items-center gap-3 border-b border-slate-800/60 last:border-b-0 px-3 py-2 cursor-pointer ${zebra(i)}`}>
        <CardImg rarity={cover?.rarity} src={cover ? thumbUrl(cover) : ''} alt="" className="w-10 h-14 object-cover rounded bg-slate-800 shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-semibold truncate">{d.name}</div>
          <div className="text-xs text-slate-500">{deckMainClan(d, byNumber)} · {d.formatId} · {d.region} {d.strictness} · {deckTotal(d)}/50 · as of {d.asOf}</div>
        </div>
        <button onClick={() => onOpen(d.id)} className="text-sm px-3 py-1.5 rounded bg-slate-800 hover:bg-amber-400 hover:text-white font-semibold">Open</button>
        <button onClick={() => onProxy(d.id)} title="Print proxies from this deck" className="flex items-center gap-1 text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-amber-400"><IconPrinter className="w-4 h-4" />Proxy</button>
        <button onClick={() => onDuplicate(d)} className="flex items-center gap-1 text-sm px-2 py-1.5 text-slate-400 hover:text-white"><IconCopy />Duplicate</button>
        <button onClick={() => onDelete(d)} className="flex items-center gap-1 text-sm px-2 py-1.5 text-red-400 hover:text-red-200"><IconTrash />Delete</button>
      </div>
    )
  }

  const tile = (d: SavedDeck) => {
    const cover = deckCover(d, byNumber)
    return (
      <div key={d.id} className="rounded-lg overflow-hidden border border-slate-800 hover:border-amber-400/60 bg-slate-950/50 flex flex-col">
        <div className="w-full aspect-[50/73] bg-black flex items-center justify-center overflow-hidden cursor-pointer" onClick={() => setViewing(d)} title="View deck">
          <CardImg rarity={cover?.rarity} src={cover ? thumbUrl(cover) : ''} alt={d.name} className="w-full h-full object-contain" />
        </div>
        <div className="p-2">
          <div className="text-[15px] font-semibold truncate" title={d.name}>{d.name}</div>
          <div className="text-xs text-slate-500">{deckMainClan(d, byNumber)} · {deckTotal(d)}/50 · {d.formatId}</div>
          <div className="flex gap-1 mt-1.5">
            <button onClick={() => onOpen(d.id)} className="flex-1 text-xs px-2 py-1 rounded bg-slate-800 hover:bg-amber-400 hover:text-white font-semibold">Open</button>
            <button onClick={() => onProxy(d.id)} title="Print proxies" className="flex-1 text-xs px-2 py-1 rounded border border-slate-700 text-slate-300 hover:border-amber-400 font-semibold">Proxy</button>
            <button onClick={() => onDuplicate(d)} title="Duplicate" className="flex items-center justify-center text-xs px-2 py-1 text-slate-400 hover:text-white"><IconCopy /></button>
            <button onClick={() => onDelete(d)} title="Delete" className="flex items-center justify-center text-xs px-2 py-1 text-red-400 hover:text-red-200"><IconTrash /></button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 mb-6">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search decks…"
          className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-sm outline-none focus:border-amber-400 flex-1 min-w-[12rem]"
        />
        <button onClick={onNew} className="text-sm px-3 py-1.5 rounded-lg bg-amber-400 text-white font-semibold shrink-0 whitespace-nowrap">+ New deck</button>
        <div className="flex items-center gap-2 shrink-0">
          <div className="flex rounded overflow-hidden border border-slate-700 text-sm">
            {(['grid', 'list'] as const).map((v) => (
              <button key={v} onClick={() => setView(v)} className={`px-2.5 py-1 capitalize ${view === v ? 'bg-amber-400 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}>{v === 'list' ? 'rows' : v}</button>
            ))}
          </div>
          <CheckDropdown popover="right" title="Clan" options={clans} active={[...clanFilter]} onToggle={(v) => setClanFilter((prev) => { const next = new Set(prev); const s = String(v); if (next.has(s)) next.delete(s); else next.add(s); return next })} onClear={() => setClanFilter(new Set())} />
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'none' | 'clan' | 'era')} className="text-sm bg-slate-900 border border-slate-700 rounded px-2 py-1">
            <option value="none">Group: none</option>
            <option value="clan">Group: clan</option>
            <option value="nation">Group: nation</option>
            <option value="era">Group: era</option>
          </select>
          <select value={sortBy} onChange={(e) => { const v = e.target.value as typeof sortBy; setSortBy(v); setSortAsc(v !== 'modified') }} className="text-sm bg-slate-900 border border-slate-700 rounded px-2 py-1">
            <option value="name">Sort: name</option>
            <option value="clan">Sort: clan</option>
            <option value="nation">Sort: nation</option>
            <option value="modified">Sort: last modified</option>
            <option value="cards">Sort: card count</option>
          </select>
          <button onClick={() => setSortAsc((v) => !v)} title={sortAsc ? 'Ascending' : 'Descending'} className="w-7 h-7 flex items-center justify-center rounded border border-slate-700 text-slate-300 hover:border-amber-400 hover:text-amber-400 text-base">
            {sortAsc ? '↑' : '↓'}
          </button>
        </div>
      </div>
      {decks.length === 0 && <div className="text-sm text-slate-500">No decks yet.</div>}
      {groups.map((g) => {
        const isOpen = !isShut(startOpen, collapsedGroups, g.key)
        return (
          <div key={g.key || 'all'} className="mb-3">
            {g.key && (
              <button onClick={() => toggleGroup(g.key)} className="flex items-center gap-2 text-base font-semibold text-amber-200 mb-2 hover:text-amber-100">
                {isOpen ? <IconChevronDown className="w-4 h-4" /> : <IconChevronRight className="w-4 h-4" />}
                {g.key} <span className="text-slate-500 font-normal text-sm">({g.items.length})</span>
              </button>
            )}
            {isOpen && (view === 'list'
              ? <div className="rounded-lg border border-slate-800 overflow-hidden">{g.items.map(row)}</div>
              : <div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>{g.items.map(tile)}</div>
            )}
          </div>
        )
      })}
      <div className="text-xs text-slate-600 mt-3">Tip: mark a deck's Vanguard with the VG button in the Deck Builder. ★ sets the starting Vanguard.</div>
      {viewing && (
        <DeckModal
          deck={viewing}
          byNumber={byNumber}
          splitStarter
          onZoom={onZoom}
          onStep={stepViewing}
          position={`${flatMine.findIndex((d) => d.id === viewing.id) + 1} / ${flatMine.length}`}
          onClose={() => setViewing(null)}
          onAddToDeck={() => {}}
          onOpenInBuilder={onOpen}
        />
      )}
    </>
  )
}

// ── Tournament Decks List ──────────────────────────────────────────────────────
const NATIONS = new Set(['United Sanctuary','Dragon Empire','Brandt Gate','Dark States','Stoicheia','Lyrical Monasterio','Zoo','Star Gate','Dark Zone','Magallanica'])
const CATEGORY_ORDER = ['Keter Sanctuary', 'Dragon Empire', 'Dark States', 'Brandt Gate', 'Stoicheia', 'Lyrical Monasterio', 'Collabs', 'Other', 'Unknown']
const NATION_NAMES = new Set(['Keter Sanctuary', 'Dragon Empire', 'Dark States', 'Brandt Gate', 'Stoicheia', 'Lyrical Monasterio', 'Lyrical', 'United Sanctuary', 'Magallanica', 'Zoo', 'Star Gate', 'Dark Zone'])

function clanOf(d: TournamentDeckRecord, byNumber: Map<string, CardRecord>): string {
  if (d.nation && !NATION_NAMES.has(d.nation)) return d.nation
  const m = new Map<string, number>()
  for (const [num, n] of Object.entries(d.main)) {
    const c = byNumber.get(num)?.clan
    if (c) m.set(c, (m.get(c) ?? 0) + n)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'Unknown'
}

function categoryOf(d: TournamentDeckRecord, byNumber: Map<string, CardRecord>, map: Record<string, string>): string {
  if (d.nation && map[d.nation]) return map[d.nation]
  const clan = clanOf(d, byNumber)
  return map[clan] ?? (clan === 'Unknown' ? 'Unknown' : 'Other')
}

const categoryRank = (c: string) => {
  const i = CATEGORY_ORDER.indexOf(c)
  return i === -1 ? 99 : i
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || 'th')
}

const placeLabel = (d: TournamentDeckRecord) => {
  const p = d.placement || ''
  if (/champion/i.test(p)) return '1st'
  const m = p.match(/(\d+)(?:st|nd|rd|th)\s+runner/i)
  if (m) return ordinal(Number(m[1]) + 1)
  return p.split(',')[0].trim() || 'Unknown'
}

type TSub = { key: string; items: TournamentDeckRecord[] }
function budgetSubs(subs: TSub[], limit: number) {
  let left = limit
  const out: (TSub & { shown: TournamentDeckRecord[] })[] = []
  for (const s of subs) {
    if (left <= 0) break
    const shown = s.items.slice(0, left)
    left -= shown.length
    out.push({ ...s, shown })
  }
  return out
}

function TournamentList({ byNumber, navCollapsed, onAdd, onZoom }: {
  byNumber: Map<string, CardRecord>
  navCollapsed: boolean
  onAdd: (d: SavedDeck, open: boolean) => void
  onZoom: (c: CardRecord, list: CardRecord[]) => void
}) {
  const [decks, setDecks] = useState<TournamentDeckRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [catMap, setCatMap] = useState<Record<string, string>>({})
  const [modal, setModal] = useState<PreconRecord | null>(null)
  const [previewZoom, setPreviewZoom] = useState<CardRecord | null>(null)
  // Starting values come from Settings > Page defaults > Decks.
  const { settings } = useSettings()
  const startOpen = settings.decks.groupsOpen === 'open'
  const [init] = useState(() => tournamentInit(settings.decks))
  const [formatFilter, setFormatFilter] = useState<string>(init.format)
  const [nationFilter, setNationFilter] = useState<Set<string>>(new Set(init.nations))
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'grid' | 'list'>(init.view)
  const [tCols, setTCols] = useState(init.cols)
  const [groupBy, setGroupBy] = useState<'none' | 'clan' | 'nation' | 'format' | 'year'>(init.groupBy)
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'clan' | 'nation'>(init.sortBy)
  const [sortAsc, setSortAsc] = useState(init.sortAsc)
  useEffect(() => {
    saveLast('tournament', { view, groupBy, sortBy, sortAsc, format: formatFilter, nations: [...nationFilter] })
  }, [view, groupBy, sortBy, sortAsc, formatFilter, nationFilter])
  const tScroll = useScrollMemory('tournament', settings.decks.rememberState === 'last')
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const [showFilters, setShowFilters] = useState(init.showFilters)
  const [filterW, setFilterW] = useState(init.filterW)
  useEffect(() => { saveLast('tournament', { cols: tCols, showFilters, filterW }) }, [tCols, showFilters, filterW])
  const [resizingFilters, setResizingFilters] = useState(false)
  const PAGE = init.pageSize
  const [shown, setShown] = useState<Record<string, number>>(init.shown)
  useEffect(() => { saveLast('tournament', { shown }) }, [shown])
  const limitFor = (k: string) => shown[k] ?? PAGE
  const showMore = (k: string, total: number, visible: number) => total > visible ? (
    <div className="flex justify-center mt-3">
      <button onClick={() => setShown(prev => ({ ...prev, [k]: limitFor(k) + PAGE }))} className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-amber-400 hover:text-amber-300">
        Show more ({total - visible} left)
      </button>
    </div>
  ) : null

  useEffect(() => {
    Promise.all([
      fetch('/card-images/Decks/tournament_decks.json').then((r) => r.json()),
      fetch('/card-images/Decks/clan_categories.json').then((r) => r.json()).catch(() => ({})),
    ])
      .then(([data, map]: [TournamentDeckRecord[], Record<string, string>]) => {
        setDecks(data.filter((d) => d.main && Object.keys(d.main).length > 0))
        setCatMap(map)
      })
      .catch(() => setDecks([]))
      .finally(() => setLoading(false))
  }, [])

  const startFilterResize = (e: React.MouseEvent) => {
    e.preventDefault()
    setResizingFilters(true)
    const startX = e.clientX
    const startW = filterW
    const onMove = (ev: MouseEvent) => setFilterW(Math.max(160, Math.min(400, startW + ev.clientX - startX)))
    const onUp = () => { setResizingFilters(false); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp) }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const formats = useMemo(() => ['all', ...([...new Set(decks.map((d) => d.format))].sort())], [decks])
  const nations = useMemo(() => [...new Set(decks.map((d) => d.nation).filter(Boolean))].sort(), [decks])
  const trueNations = nations.filter((n) => NATIONS.has(n))
  const clans = nations.filter((n) => !NATIONS.has(n))
  const activeFilterCount = (formatFilter !== 'all' ? 1 : 0) + nationFilter.size

  // Searchable text per deck: title, nation/clan, event and the names of every card in main + G zone.
  const deckText = useMemo(() => {
    const m = new Map<TournamentDeckRecord, string>()
    for (const d of decks) {
      const names = new Set<string>()
      for (const n of [...Object.keys(d.main), ...Object.keys(d.g_zone ?? {})]) {
        const c = byNumber.get(n)
        if (c) names.add(c.name)
      }
      m.set(d, [d.title, d.nation, d.clan ?? '', d.event_url, ...names].join('\n').toLowerCase())
    }
    return m
  }, [decks, byNumber])

  const filteredRaw = useMemo(() => {
    // Every space-separated term must appear somewhere (deck info or any card name).
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return decks.filter((d) => {
      if (formatFilter !== 'all' && d.format !== formatFilter) return false
      if (nationFilter.size > 0 && !nationFilter.has(d.nation)) return false
      if (terms.length) {
        const text = deckText.get(d) ?? ''
        if (!terms.every((t) => text.includes(t))) return false
      }
      return true
    })
  }, [decks, formatFilter, nationFilter, search, deckText])

  // Sort inside the groups. Default keeps the order of the data.
  const filtered = useMemo(() => {
    if (sortBy === 'default') return filteredRaw
    const key = (d: TournamentDeckRecord) =>
      sortBy === 'name' ? d.title : sortBy === 'clan' ? clanOf(d, byNumber) : categoryOf(d, byNumber, catMap)
    return [...filteredRaw].sort((a, b) => {
      const c = key(a).localeCompare(key(b), undefined, { numeric: true }) || a.title.localeCompare(b.title, undefined, { numeric: true })
      return sortAsc ? c : -c
    })
  }, [filteredRaw, sortBy, sortAsc, byNumber, catMap])

  const eventTitle = (d: TournamentDeckRecord) => {
    const slug = d.event_url.replace(/^https?:\/\/[^/]+/, '').replace(/^\/|\/$/g, '')
    const raw = slug.split('/').pop() ?? slug
    const cleaned = raw
      .replace(/^[A-Za-z]*\d{4}[_-]?/, '')
      .replace(/[_-]+/g, ' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .trim()
    return cleaned || raw
  }
  const yearOf = (d: TournamentDeckRecord) =>
    d.year ? String(d.year) : (d.event_url.match(/(20\d{2})/)?.[1] ?? 'Unknown')

    const groups = useMemo<TGroup[]>(() => {
    const cmp = (a: string, b: string) => (sortAsc ? a.localeCompare(b) : b.localeCompare(a))
    const bucket = (items: TournamentDeckRecord[], keyOf: (d: TournamentDeckRecord) => string) => {
      const m = new Map<string, TournamentDeckRecord[]>()
      for (const d of items) {
        const k = keyOf(d)
        if (!m.has(k)) m.set(k, [])
        m.get(k)!.push(d)
      }
      return [...m.entries()]
    }
    if (groupBy === 'none') return [{ key: '', items: filtered, subgroups: null }]
    if (groupBy === 'year') {
      return bucket(filtered, yearOf)
        .sort((a, b) => (a[0] === 'Unknown' ? 1 : b[0] === 'Unknown' ? -1 : cmp(a[0], b[0])))
        .map(([key, items]) => ({
          key,
          items,
          subgroups: bucket(items, eventTitle)
            .sort((a, b) => cmp(a[0], b[0]))
            .map(([k, v]) => ({ key: k, items: v })),
        }))
    }
    if (groupBy === 'clan') {
      return bucket(filtered, (d) => clanOf(d, byNumber))
        .sort((a, b) => (a[0] === 'Unknown' ? 1 : b[0] === 'Unknown' ? -1 : cmp(a[0], b[0])))
        .map(([key, items]) => ({ key, items, subgroups: null }))
    }
    if (groupBy === 'nation') {
      return bucket(filtered, (d) => categoryOf(d, byNumber, catMap))
        .sort((a, b) => categoryRank(a[0]) - categoryRank(b[0]))
        .map(([key, items]) => ({
          key,
          items,
          subgroups: bucket(items, (d) => clanOf(d, byNumber))
            .sort((a, b) => cmp(a[0], b[0]))
            .map(([k, v]) => ({ key: k, items: v })),
        }))
    }
    return bucket(filtered, (d) => d.format || 'Unknown')
      .sort((a, b) => cmp(a[0], b[0]))
      .map(([key, items]) => ({ key, items, subgroups: null }))
  }, [filtered, groupBy, sortAsc, byNumber, catMap])

  const allKeys = useMemo(() => {
    const keys: string[] = []
    for (const g of groups) {
      if (g.key) keys.push(g.key)
      for (const s of g.subgroups ?? []) keys.push(`${g.key}::${s.key}`)
    }
    return keys
  }, [groups])
    const flatT = useMemo(
    () => groups.flatMap((g) => (g.subgroups ? g.subgroups.flatMap((s) => s.items) : g.items)),
    [groups],
  )
  const stepModal = (dir: 1 | -1) => {
    if (!modal || flatT.length < 2) return
    const i = flatT.findIndex((d) => d.deck_code === modal.id)
    if (i < 0) return
    setModal(tournamentToPrecon(flatT[(i + dir + flatT.length) % flatT.length]))
  }
  const allCollapsed = allKeys.length > 0 && allKeys.every((k) => isShut(startOpen, collapsedGroups, k))
  // The set holds groups flipped from the start state, so what "all open" and "all shut" mean depends on that start state.
  const toggleAll = () => setCollapsedGroups(!allCollapsed === startOpen ? new Set(allKeys) : new Set())

  const tile = (d: TournamentDeckRecord) => {
    const precon = tournamentToPrecon(d)
    const feat = preconFeatured(precon, byNumber, 1)
    const cover = feat[0]
    return (
      <div key={d.deck_code} className="rounded-lg overflow-hidden border border-slate-800 hover:border-amber-400/60 bg-slate-950/50 flex flex-col cursor-pointer" onClick={() => setModal(precon)}>
        <div className="w-full aspect-[50/73] bg-black flex items-center justify-center overflow-hidden">
          <CardImg rarity={cover?.rarity} src={cover ? thumbUrl(cover) : ''} alt={d.title} className="w-full h-full object-contain" />
        </div>
        <div className="p-2">
          <div className="text-[13px] font-semibold truncate" title={d.title}>{d.title}</div>
          <div className="text-[11px] text-slate-500 truncate">{d.clan || d.nation || 'Unknown'} · {placeLabel(d)} · {d.series}</div>
          <div className="flex gap-1 mt-1.5">
            <button onClick={() => setModal(precon)} className="flex-1 text-xs px-2 py-1 rounded bg-slate-800 hover:bg-amber-400 hover:text-white font-semibold">View Deck</button>
          </div>
        </div>
      </div>
    )
  }

  const row = (d: TournamentDeckRecord, i: number) => {
    const precon = tournamentToPrecon(d)
    const feat = preconFeatured(precon, byNumber, navCollapsed ? 8 : 6)
    return (
      <div key={d.deck_code} className={`flex items-center gap-4 border-b border-slate-800/60 last:border-b-0 px-5 py-4 ${zebra(i)}`}>
        <button onClick={() => setModal(precon)} className="w-56 shrink-0 text-left">
          <div className="text-[15px] font-bold leading-snug">{d.title}</div>
          <div className="text-xs text-slate-500 mt-1">{d.clan || d.nation || 'Unknown'} · {placeLabel(d)} · {d.series} · {Object.values(d.main).reduce((s, n) => s + n, 0)} cards</div>
          <span className="text-[10px] text-amber-400 hover:underline mt-1 block">View deck</span>
        </button>
        <div className="flex-1 min-w-0">
          <div className="grid gap-2 overflow-hidden" style={{ gridTemplateColumns: 'repeat(auto-fill, 90px)' }}>
            {feat.map((c) => (
              <span key={c.card_number} role="button" tabIndex={0} onClick={() => setPreviewZoom(c)} className="cursor-zoom-in">
                <span className="block rounded overflow-hidden border border-slate-800 hover:border-amber-300 bg-black">
                  <CardImg rarity={c.rarity} src={thumbUrl(c)} alt={c.name} className="w-full aspect-[50/73] object-contain" />
                </span>
                <span className="block text-[11px] truncate text-slate-300 mt-0.5">{c.name}</span>
              </span>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (loading) return <div className="flex items-center justify-center h-64 text-slate-500 text-sm">Loading…</div>
  if (decks.length === 0) return <div className="flex items-center justify-center h-64 text-slate-500 text-sm">No tournament decks found.</div>

  return (
    <>
      <div className="flex flex-1 min-h-0">
        {/* Filter sidebar */}
        {showFilters && (
          <>
            <div className="shrink-0 overflow-y-auto thin-scroll pr-2 mr-1" style={{ width: filterW }}>
              {/* Format */}
              <div className="mb-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1">Format</div>
                <div className="flex flex-col gap-0.5">
                  {formats.map((f) => (
                    <label key={f} className="flex items-center gap-2 text-sm text-slate-300 hover:text-white cursor-pointer py-0.5 rounded hover:bg-slate-800 px-1">
                      <input type="checkbox" className="accent-amber-400" checked={formatFilter === f} onChange={() => setFormatFilter(f)} />
                      <span className="capitalize">{f === 'all' ? 'All formats' : f}</span>
                    </label>
                  ))}
                </div>
              </div>
              {/* Nation */}
              <CheckDropdown title="Nation" options={trueNations} active={[...nationFilter].filter((n) => NATIONS.has(n))} onToggle={(v) => setNationFilter((prev) => { const next = new Set(prev); const s = String(v); if (next.has(s)) next.delete(s); else next.add(s); return next })} onClear={() => setNationFilter((prev) => { const next = new Set(prev); trueNations.forEach((n) => next.delete(n)); return next })} />
              {/* Clan */}
              <CheckDropdown title="Clan" options={clans} active={[...nationFilter].filter((n) => !NATIONS.has(n))} onToggle={(v) => setNationFilter((prev) => { const next = new Set(prev); const s = String(v); if (next.has(s)) next.delete(s); else next.add(s); return next })} onClear={() => setNationFilter((prev) => { const next = new Set(prev); clans.forEach((n) => next.delete(n)); return next })} />
              {activeFilterCount > 0 && (
                <button onClick={() => { setFormatFilter('all'); setNationFilter(new Set()) }} className="text-sm text-amber-300 hover:text-amber-200 mb-2">
                  Clear all filters ({activeFilterCount})
                </button>
              )}
            </div>
            <div
              onMouseDown={startFilterResize}
              title="Drag to resize filters"
              className={`vsplit-handle shrink-0 w-2.5 mr-1 my-2 rounded flex items-center justify-center self-stretch ${resizingFilters ? 'active' : ''}`}
            >
              <div className="w-1 h-16 rounded bg-slate-700" />
            </div>
          </>
        )}

        {/* Main content */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Toolbar */}
          <div className="flex items-center gap-2 mb-3">
            <button onClick={() => setShowFilters(v => !v)} className={`text-sm px-2 py-1.5 rounded border ${showFilters || activeFilterCount > 0 ? 'border-amber-400 text-amber-200' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}>
              {showFilters ? 'Hide filters' : `Filters${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}`}
            </button>
            <button onClick={toggleAll} disabled={allKeys.length === 0} title={allCollapsed ? 'Expand all groups' : 'Collapse all groups'} className="text-sm px-2 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-amber-400 disabled:opacity-40 whitespace-nowrap">
              {allCollapsed ? 'Expand all' : 'Collapse all'}
            </button>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search decks or cards…" className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-sm outline-none focus:border-amber-400 flex-1 min-w-0" />
            <div className="ml-auto flex items-center gap-2">
              {view === 'grid' && (
                <div className="flex items-center gap-1 text-sm text-slate-400" title="Columns per row (auto = fill)">
                  <button onClick={() => setTCols((v) => Math.max(0, (v || 9) - 1))} className="w-7 h-7 rounded border border-slate-700 hover:border-slate-500">−</button>
                  <span className="w-14 text-center">{tCols === 0 ? 'Auto' : `${tCols}/row`}</span>
                  <button onClick={() => setTCols((v) => Math.min(10, (v || 3) + 1))} className="w-7 h-7 rounded border border-slate-700 hover:border-slate-500">+</button>
                </div>
              )}
              <div className="flex rounded overflow-hidden border border-slate-700 text-sm">
                {(['grid', 'list'] as const).map((v) => (
                  <button key={v} onClick={() => setView(v)} className={`px-2.5 py-1 capitalize ${view === v ? 'bg-amber-400 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}>{v === 'list' ? 'rows' : v}</button>
                ))}
              </div>
              <select value={groupBy} onChange={(e) => setGroupBy(e.target.value as typeof groupBy)} className="text-sm bg-slate-900 border border-slate-700 rounded px-2 py-1">
                <option value="year">Group: year</option>
                <option value="nation">Group: nation</option>
                <option value="clan">Group: clan</option>
                <option value="format">Group: format</option>
                <option value="none">Group: none</option>
              </select>
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)} className="text-sm bg-slate-900 border border-slate-700 rounded px-2 py-1">
                <option value="default">Sort: default</option>
                <option value="name">Sort: name</option>
                <option value="clan">Sort: clan</option>
                <option value="nation">Sort: nation</option>
              </select>
              <button onClick={() => setSortAsc(v => !v)} title={sortAsc ? 'Ascending' : 'Descending'} className="w-7 h-7 flex items-center justify-center rounded border border-slate-700 text-slate-300 hover:border-amber-400 hover:text-amber-400 text-base">
                {sortAsc ? '↑' : '↓'}
              </button>
            </div>
          </div>

          <div ref={tScroll.ref} onScroll={tScroll.onScroll} className="flex-1 min-h-0 overflow-y-auto thin-scroll pr-1">
            <div className="text-xs text-slate-500 mb-3">{filtered.length} deck{filtered.length !== 1 ? 's' : ''}</div>
            {filtered.length === 0 ? (
              <div className="text-slate-500 text-sm text-center mt-16">No decks match the current filters.</div>
            ) : (
              groups.map((g) => {
                const isCollapsed = isShut(startOpen, collapsedGroups, g.key)
                const toggle = (k: string) => setCollapsedGroups(prev => {
                  const next = new Set(prev)
                  if (next.has(k)) next.delete(k)
                  else next.add(k)
                  return next
                })
                const renderItems = (items: TournamentDeckRecord[]) =>
                  view === 'list'
                    ? <div className="rounded-lg border border-slate-800 overflow-hidden">{items.map(row)}</div>
                    : <div className="grid gap-3" style={tCols === 0 ? { gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))' } : { gridTemplateColumns: `repeat(${tCols}, minmax(0, 1fr))` }}>{items.map(tile)}</div>
                const limit = limitFor(g.key || 'all')
                const subs = g.subgroups ? budgetSubs(g.subgroups, limit) : null
                const shownTotal = subs ? subs.reduce((n, s) => n + s.shown.length, 0) : Math.min(limit, g.items.length)
                return (
                  <div key={g.key || 'all'} className="mb-6">
                    {g.key && (
                      <button onClick={() => toggle(g.key)} className="flex items-center gap-2 w-full text-left mb-2 group/hdr">
                        <span className="text-xs text-slate-400 transition-transform" style={{ display: 'inline-block', transform: isCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}>▼</span>
                        <span className="text-base font-bold text-amber-200 group-hover/hdr:text-amber-300">{g.key}</span>
                        <span className="text-slate-500 text-sm font-normal">({g.items.length})</span>
                      </button>
                    )}
                    {!isCollapsed && (subs
                      ? subs.map((s) => {
                          const subKey = `${g.key}::${s.key}`
                          const subCollapsed = isShut(startOpen, collapsedGroups, subKey)
                          return (
                            <div key={subKey} className="mb-3 pl-3 border-l border-slate-800">
                              <button onClick={() => toggle(subKey)} className="flex items-center gap-2 w-full text-left mb-2 group/sub">
                                <span className="text-xs text-slate-400 transition-transform" style={{ display: 'inline-block', transform: subCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)' }}>▼</span>
                                <span className="text-sm font-semibold text-slate-200 group-hover/sub:text-amber-300">{s.key}</span>
                                <span className="text-slate-500 text-xs font-normal">({s.items.length})</span>
                              </button>
                              {!subCollapsed && renderItems(s.shown)}
                            </div>
                          )
                        })
                      : renderItems(g.items.slice(0, limit)))}
                    {!isCollapsed && showMore(g.key || 'all', g.items.length, shownTotal)}
                  </div>
                )
              })
            )}
          </div>
          {modal && <DeckModal deck={modal} byNumber={byNumber} autoStarter onZoom={onZoom} onStep={stepModal} position={`${flatT.findIndex((d) => d.deck_code === modal.id) + 1} / ${flatT.length}`} onClose={() => setModal(null)} onAddToDeck={onAdd} />}
          {previewZoom && (
            <div className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6" onClick={() => setPreviewZoom(null)}>
              <HoloFrame rarity={previewZoom.rarity} seed={previewZoom.card_number} className="inline-block leading-none"><img src={thumbUrl(previewZoom)} alt={previewZoom.name} className="max-h-[90vh] max-w-[90vw] object-contain rounded-lg shadow-2xl" onClick={(e) => e.stopPropagation()} /></HoloFrame>
              <div className="absolute bottom-4 text-sm text-slate-400">{previewZoom.name} · {previewZoom.card_number} — click anywhere to close</div>
            </div>
          )}
        </div>
      </div>
    </>
  )
}

// ── Main Export ────────────────────────────────────────────────────────────────
export default function DecksPage({ decks, byNumber, meta, navCollapsed, onOpen, onAddDeck, onProxy, onZoom, onNew, onDuplicate, onDelete }: {
  decks: SavedDeck[]
  byNumber: Map<string, CardRecord>
  meta: IndexMeta
  navCollapsed: boolean
  onOpen: (id: string) => void
  onAddDeck: (d: SavedDeck, open: boolean) => void
  onProxy: (id: string) => void
  onZoom: (c: CardRecord, list: CardRecord[]) => void
  onNew: () => void
  onDuplicate: (d: SavedDeck) => void
  onDelete: (d: SavedDeck) => void
}) {
  const { settings } = useSettings()
  const [sub, setSub] = useState<DecksSub>(() => subInit(settings.decks))
  useEffect(() => { saveLast('page', { sub }) }, [sub])
  const scroll = useScrollMemory(`page-${sub}`, settings.decks.rememberState === 'last')

  const subTabs: { id: DecksSub; label: string; count?: number }[] = [
    { id: 'mine', label: 'Your Decks', count: decks.length },
    { id: 'official', label: 'Official Decks' },
    { id: 'tournament', label: 'Tournament Decks' },
    { id: 'community', label: 'Community Decks' },
  ]

  return (
    <div ref={scroll.ref} onScroll={scroll.onScroll} className={`flex-1 flex flex-col min-h-0 p-4 thin-scroll ${sub === 'tournament' ? 'overflow-hidden' : 'overflow-y-auto'}`}>
      <div className={`w-full ${sub === 'tournament' ? 'flex-1 flex flex-col min-h-0' : ''}`}>
        <h1 className="text-2xl font-bold text-slate-100 mb-4">Decks</h1>

        {/* Sub-tabs */}
        <div className="flex gap-1 mb-6 border-b border-slate-800">
          {subTabs.map((s) => (
            <button
              key={s.id}
              onClick={() => setSub(s.id)}
              className={`px-4 py-2 text-sm font-semibold rounded-t ${sub === s.id ? 'bg-slate-800 text-amber-400 border-b-2 border-amber-400' : 'text-slate-400 hover:text-slate-200'}`}
            >
              {s.label}{s.count !== undefined && s.count > 0 ? ` (${s.count})` : ''}
            </button>
          ))}
        </div>

        {sub === 'mine' && (
          <MyDecksList
            decks={decks}
            byNumber={byNumber}
            meta={meta}
            onOpen={onOpen}
            onProxy={onProxy}
            onZoom={onZoom}
            onNew={onNew}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
          />
        )}
        {sub === 'official' && (
          <PreconsList byNumber={byNumber} navCollapsed={navCollapsed} onAdd={onAddDeck} onZoom={onZoom} />
        )}
        {sub === 'tournament' && (
          <TournamentList byNumber={byNumber} navCollapsed={navCollapsed} onAdd={onAddDeck} onZoom={onZoom} />
        )}
        {sub === 'community' && (
          <div className="flex items-center justify-center h-64 text-slate-500 text-sm">🚧 Under construction</div>
        )}
      </div>
    </div>
  )
}