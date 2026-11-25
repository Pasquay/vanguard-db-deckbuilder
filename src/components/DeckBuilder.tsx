import { useMemo, useRef, useState, useEffect } from 'react'
import type { CardRecord, GroupBy, SortKey } from '../lib/types.ts'
import { compareCards, fullUrl, groupKey, sortCards, thumbUrl } from '../lib/types.ts'
import CardImg from './CardImg.tsx'
import { IconChevronDown, IconChevronRight, IconSliders, IconX } from './icons.tsx'
import { BAN_PRESETS, FORMATS, presetDate, validateDeck, type Region, type Strictness } from '../lib/rules.ts'

export interface SavedDeck {
  id: string
  name: string
  formatId: string
  strictness: Strictness
  region: Region
  asOf: string
  /** Banlist preset id, or 'custom' for a hand-picked date. */
  asOfPreset?: string
  main: { [card_number: string]: number }
  g_zone?: { [card_number: string]: number }
  starter: string | null
  cover?: string | null
  era?: string
  rarity?: string
  updatedAt: number
}

export function deckCover(deck: SavedDeck, byNumber: Map<string, CardRecord>): CardRecord | undefined {
  if (deck.cover && byNumber.get(deck.cover)) return byNumber.get(deck.cover)
  if (deck.starter && byNumber.get(deck.starter)) return byNumber.get(deck.starter)
  const first = Object.keys(deck.main)[0]
  return first ? byNumber.get(first) : undefined
}

interface Props {
  cards: CardRecord[]
  deck: SavedDeck
  onChange: (d: SavedDeck) => void
  onZoom: (c: CardRecord, list?: CardRecord[]) => void
}

type DeckView = 'grid' | 'list'

export default function DeckBuilder({ cards, deck, onChange, onZoom }: Props) {
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 150)
    return () => clearTimeout(t)
  }, [q])
  const [searchView, setSearchView] = useState<'compressed' | 'grid'>('grid')
  const [poolSort, setPoolSort] = useState<SortKey>('set')
  const [deckView, setDeckView] = useState<DeckView>('grid')
  const [gridCols, setGridCols] = useState(4)
  const [deckGroup, setDeckGroup] = useState<GroupBy>('grade')
  const [deckSort, setDeckSort] = useState<SortKey>('grade')
  const [hovered, setHovered] = useState<CardRecord | null>(null)
  const [showPoolFilters, setShowPoolFilters] = useState(false)
  const [collapsedDeckGroups, setCollapsedDeckGroups] = useState<Set<string>>(new Set())
  const [importMsg, setImportMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [showPaste, setShowPaste] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [showExport, setShowExport] = useState(false)
  const [exportLabels, setExportLabels] = useState(true)
  const [exportNames, setExportNames] = useState(true)
  const fileRef = useRef<HTMLInputElement>(null)
  const [poolF, setPoolF] = useState({ clan: '', nation: '', grade: '', ct: '', trig: '', set: '', era: '', rarity: '' })
  const byNumber = useMemo(() => new Map(cards.map((c) => [c.card_number, c])), [cards])
  const format = FORMATS.find((x) => x.id === deck.formatId) ?? FORMATS[0]
  const [poolW, setPoolW] = useState(320)
  const [previewW, setPreviewW] = useState(300)
  const dragLeft = useRef<{ startX: number; startW: number } | null>(null)
  const dragRight = useRef<{ startX: number; startW: number } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const patch = (p: Partial<SavedDeck>) => onChange({ ...deck, ...p, updatedAt: Date.now() })
  const eff = presetDate(deck.region, deck.asOfPreset ?? 'custom', deck.asOf)

  const poolOpts = useMemo(() => {
    const u = (fn: (c: CardRecord) => string | null) => [...new Set(cards.map(fn).filter((x): x is string => !!x))].sort()
    return {
      clans: u((c) => c.clan),
      nations: u((c) => c.nation),
      types: u((c) => c.card_type),
      trigs: u((c) => c.trigger_type),
      sets: u((c) => c.set_code),
      eras: u((c) => c.era),
      rarities: u((c) => c.rarity),
    }
  }, [cards])

  const poolActive = Object.values(poolF).filter(Boolean).length

  const searchResults = useMemo(() => {
    const needle = debouncedQ.trim().toLowerCase()
    let r = cards
    if (needle) {
      r = r.filter((c) =>
        [c.name, c.skill_text, c.clan, c.nation, c.race, c.card_number, c.set_code]
          .filter(Boolean).join(' ').toLowerCase().includes(needle),
      )
    }
    if (poolF.clan) r = r.filter((c) => c.clan === poolF.clan)
    if (poolF.nation) r = r.filter((c) => c.nation === poolF.nation)
    if (poolF.grade !== '') r = r.filter((c) => c.grade === +poolF.grade)
    if (poolF.ct) r = r.filter((c) => c.card_type === poolF.ct)
    if (poolF.trig) r = r.filter((c) => c.trigger_type === poolF.trig)
    if (poolF.set) r = r.filter((c) => c.set_code === poolF.set)
    if (poolF.era) r = r.filter((c) => c.era === poolF.era)
    if (poolF.rarity) r = r.filter((c) => c.rarity === poolF.rarity)
    return sortCards(r, poolSort).slice(0, 150)
  }, [cards, debouncedQ, poolF, poolSort])

  const [poolVisible, setPoolVisible] = useState(50)
const poolSentinelRef = useRef<HTMLDivElement>(null)

useEffect(() => {
  const onMove = (e: MouseEvent) => {
    if (dragLeft.current) {
      const delta = e.clientX - dragLeft.current.startX
      setPoolW(Math.max(220, Math.min(600, dragLeft.current.startW + delta)))
    }
    if (dragRight.current) {
      const delta = e.clientX - dragRight.current.startX
      setPreviewW(Math.max(220, Math.min(500, dragRight.current.startW - delta)))
    }
  }
  const onUp = () => {
    dragLeft.current = null
    dragRight.current = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
  return () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
}, [])

useEffect(() => { setPoolVisible(50) }, [searchResults])

useEffect(() => {
  const el = poolSentinelRef.current
  if (!el) return
  const observer = new IntersectionObserver(
    ([entry]) => { if (entry.isIntersecting) setPoolVisible((n) => n + 50) },
    { threshold: 0.1 }
  )
  observer.observe(el)
  return () => observer.disconnect()
}, [])

const visiblePool = useMemo(() => searchResults.slice(0, poolVisible), [searchResults, poolVisible])

  const add = (c: CardRecord) =>
    c.card_type === 'G Unit'
      ? patch({ g_zone: { ...(deck.g_zone ?? {}), [c.card_number]: (deck.g_zone?.[c.card_number] ?? 0) + 1 } })
      : patch({ main: { ...deck.main, [c.card_number]: (deck.main[c.card_number] ?? 0) + 1 } })
  const countOf = (num: string) => (deck.main[num] ?? 0) + (deck.g_zone?.[num] ?? 0)
  const setCount = (num: string, n: number) => {
    if (byNumber.get(num)?.card_type === 'G Unit') {
      const g = { ...(deck.g_zone ?? {}) }
      if (n <= 0) delete g[num]
      else g[num] = n
      patch({ g_zone: g })
      return
    }
    const next = { ...deck.main }
    if (n <= 0) delete next[num]
    else next[num] = n
    patch({ main: next })
  }

  const issues = useMemo(
    () => validateDeck(deck.main, deck.starter, byNumber, format, { strictness: deck.strictness, region: deck.region, asOf: eff.date, gZone: deck.g_zone }),
    [deck, byNumber, format],
  )
  const errors = issues.filter((i) => i.level === 'error')
  const warns = issues.filter((i) => i.level === 'warn')

  const total = Object.values(deck.main).reduce((s, n) => s + n, 0)
  const gMax = format.gZoneMax ?? 0
  const gTotal = Object.values(deck.g_zone ?? {}).reduce((s, n) => s + n, 0)
  const gradeCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const [num, n] of Object.entries(deck.main)) {
      const c = byNumber.get(num)
      const k = c?.grade === null || c?.grade === undefined ? '—' : `G${c.grade}`
      m.set(k, (m.get(k) ?? 0) + n)
    }
    return [...m.entries()].sort()
  }, [deck.main, byNumber])
  const trigStats = useMemo(() => {
    const byKind = new Map<string, number>()
    let t = 0, h = 0
    for (const [num, n] of Object.entries(deck.main)) {
      const c = byNumber.get(num)
      if (c?.card_type === 'Trigger Unit') {
        t += n
        const k = c.trigger_type ?? 'Unknown'
        byKind.set(k, (byKind.get(k) ?? 0) + n)
        if (k.toLowerCase() === 'heal') h += n
      }
    }
    return { t, h, byKind: [...byKind.entries()] }
  }, [deck.main, byNumber])
  const clanCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const [num, n] of Object.entries(deck.main)) {
      const c = byNumber.get(num)
      m.set(c?.clan ?? 'No clan', (m.get(c?.clan ?? 'No clan') ?? 0) + n)
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [deck.main, byNumber])

  const sortedDeck = useMemo(() => {
    const rows = Object.entries(deck.main)
      .map(([num, n]) => ({ c: byNumber.get(num)!, n }))
      .filter((r) => r.c)
    rows.sort((a, b) => compareCards(a.c, b.c, deckSort))
    return rows
  }, [deck.main, byNumber, deckSort])
  const sortedG = useMemo(() => {
    const rows = Object.entries(deck.g_zone ?? {})
      .map(([num, n]) => ({ c: byNumber.get(num)!, n }))
      .filter((r) => r.c)
    rows.sort((a, b) => compareCards(a.c, b.c, deckSort))
    return rows
  }, [deck.g_zone, byNumber, deckSort])
  const deckCards = useMemo(() => [...sortedG, ...sortedDeck].map((r) => r.c), [sortedG, sortedDeck])

  const mainGroups = useMemo(() => {
    if (deckGroup === 'none') return [{ key: '', items: sortedDeck }]
    const m = new Map<string, { c: CardRecord; n: number }[]>()
    for (const r of sortedDeck) {
      const k = groupKey(r.c, deckGroup)
      if (!m.has(k)) m.set(k, [])
      m.get(k)!.push(r)
    }
    const arr = [...m.entries()].map(([key, items]) => ({ key, items }))
    return deckGroup === 'grade' ? arr.sort((a, b) => b.key.localeCompare(a.key)) : arr.sort((a, b) => a.key.localeCompare(b.key))
  }, [sortedDeck, deckGroup])
  const deckGroups = useMemo(
    () => (sortedG.length > 0 ? [{ key: 'G Zone', items: sortedG }, ...mainGroups] : mainGroups),
    [sortedG, mainGroups],
  )

  const starter = deck.starter ? byNumber.get(deck.starter) : undefined
  const preview = hovered ?? starter ?? sortedDeck[0]?.c ?? null

  const exportCode = (c: CardRecord) => c.card_number.replace('/', '-').replace(/(EN|JP)$/, '')
  const exportLine = (c: CardRecord, n: number) => n + 'x ' + exportCode(c) + (exportNames ? ' ' + c.name : '')
  const deckText = () => {
    const out: string[] = []
    if (exportLabels) {
      if (starter) out.push('Starting Vanguard', exportLine(starter, 1), '')
      const mainRows = sortedDeck
        .map(({ c, n }) => ({ c, n: starter && c.card_number === starter.card_number ? n - 1 : n }))
        .filter((r) => r.n > 0)
      out.push('Main Deck', ...mainRows.map(({ c, n }) => exportLine(c, n)))
      if (sortedG.length > 0) out.push('', 'G Zone', ...sortedG.map(({ c, n }) => exportLine(c, n)))
    } else {
      out.push(...sortedDeck.map(({ c, n }) => exportLine(c, n)))
      out.push(...sortedG.map(({ c, n }) => exportLine(c, n)))
    }
    return out.join('\n')
  }
  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(deckText())
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback for non-secure contexts: select-and-copy via textarea.
      const ta = document.createElement('textarea')
      ta.value = deckText()
      document.body.appendChild(ta)
      ta.select()
      document.execCommand('copy')
      document.body.removeChild(ta)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }
  const importFile = async (file: File) => {
    setImportMsg(null)
    const text = await file.text()
    importText(text, file.name)
  }

  const importText = (text: string, _sourceName: string, mode: 'replace' | 'add' = 'replace') => {
    setImportMsg(null)
    const errors: string[] = []
    // JSON backup format vs plain decklist text (sniffed, not by filename).
    if (text.trim().startsWith('{')) {
      try {
        const j = JSON.parse(text)
        if (!j.main || typeof j.main !== 'object') throw new Error('not a deck file (missing "main")')
        const main: { [k: string]: number } = {}
        for (const [num, n] of Object.entries(j.main)) {
          if (byNumber.has(num) && typeof n === 'number' && n > 0) main[num] = Math.min(99, Math.floor(n))
          else errors.push(`Unknown card: ${num}`)
        }
        const starter = typeof j.starter === 'string' && byNumber.has(j.starter) ? j.starter : null
        const gz: { [k: string]: number } = {}
        if (j.g_zone && typeof j.g_zone === 'object') {
          for (const [num, n] of Object.entries(j.g_zone)) {
            if (byNumber.has(num) && typeof n === 'number' && n > 0) gz[num] = Math.min(99, Math.floor(n))
            else errors.push(`Unknown card: ${num}`)
          }
        }
        if (mode === 'add') {
          const mm = { ...deck.main }
          for (const [k, v] of Object.entries(main)) mm[k] = (mm[k] ?? 0) + v
          const gg = { ...(deck.g_zone ?? {}) }
          for (const [k, v] of Object.entries(gz)) gg[k] = (gg[k] ?? 0) + v
          patch({ main: mm, g_zone: gg, starter: deck.starter ?? starter })
        } else {
          patch({
            name: typeof j.name === 'string' ? j.name : deck.name,
            formatId: typeof j.formatId === 'string' ? j.formatId : deck.formatId,
            main, starter, g_zone: gz,
            cover: typeof j.cover === 'string' && byNumber.has(j.cover) ? j.cover : null,
          })
        }
        setImportMsg(errors.length ? `Imported with ${errors.length} skipped (${errors.slice(0, 3).join('; ')})` : 'Deck imported.')
      } catch (e) {
        setImportMsg(`Import failed: ${e instanceof Error ? e.message : e}`)
      }
      return
    }
    // Text lists: our export (with or without names / section labels) and the older "Nx Name [NUM]" format.
    const addMode = mode === 'add'
    const norm = (s: string) => s.trim().toUpperCase().replace(/\//g, '-').replace(/(EN|JP)$/, '')
    const byCode = new Map<string, CardRecord>()
    const byName = new Map<string, CardRecord>()
    for (const c of cards) {
      const code = norm(c.card_number)
      if (!byCode.has(code) || c.card_number.endsWith(deck.region)) byCode.set(code, c)
      const k = c.name.toLowerCase()
      if (!byName.has(k)) byName.set(k, c)
    }
    const main: { [k: string]: number } = {}
    const gz: { [k: string]: number } = {}
    let starter: string | null = null
    let name: string | null = null
    let section: 'main' | 'starter' | 'g' = 'main'
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim()
      if (!line) continue
      if (line.startsWith('#')) {
        const m = /^#\s*(.+?)(?:\s*\(.*\))?$/.exec(line)
        if (m && !name) name = m[1]
        continue
      }
      const hdr = /^(starting vanguard|starter|main deck|g zone)\s*:?$/i.exec(line)
      if (hdr) {
        const h = hdr[1].toLowerCase()
        section = h === 'g zone' ? 'g' : h === 'main deck' ? 'main' : 'starter'
        continue
      }
      const m = /^(START:\s*)?(\d+)\s*x\s*(.+)$/i.exec(line)
      if (!m) { errors.push(`Skipped: ${line.slice(0, 40)}`); continue }
      const n = parseInt(m[2], 10)
      const rest = m[3].trim()
      const br = /\[([^\]]+)\]/.exec(rest)
      const first = rest.split(/\s+/)[0]
      const c = (br && (byNumber.get(br[1].toUpperCase()) ?? byCode.get(norm(br[1]))))
        || byCode.get(norm(first))
        || byName.get(rest.replace(/\s*\[[^\]]*\]\s*$/, '').toLowerCase())
      if (!c) { errors.push(`Unknown card: ${rest.slice(0, 40)}`); continue }
      if (m[1] || section === 'starter') {
        starter = c.card_number
        main[c.card_number] = (main[c.card_number] ?? 0) + n
      } else if (c.card_type === 'G Unit' || section === 'g') {
        gz[c.card_number] = (gz[c.card_number] ?? 0) + n
      } else {
        main[c.card_number] = (main[c.card_number] ?? 0) + n
      }
    }
    const nextMain: { [k: string]: number } = addMode ? { ...deck.main } : {}
    for (const [k, v] of Object.entries(main)) nextMain[k] = (nextMain[k] ?? 0) + v
    const nextG: { [k: string]: number } = addMode ? { ...(deck.g_zone ?? {}) } : {}
    for (const [k, v] of Object.entries(gz)) nextG[k] = (nextG[k] ?? 0) + v
    patch({
      ...(name && !addMode ? { name } : {}),
      main: nextMain,
      g_zone: nextG,
      starter: addMode ? (deck.starter ?? starter) : starter,
    })
    const count = Object.values(main).reduce((s, x) => s + x, 0) + Object.values(gz).reduce((s, x) => s + x, 0)
    setImportMsg(`${addMode ? 'Added' : 'Imported'} ${count} cards${starter && !addMode ? ' + starter' : ''}.${errors.length ? ` ${errors.length} line(s) skipped.` : ''}`)
  }

  const stepper = (num: string, n: number) => (
    <div className="flex items-center gap-1 shrink-0">
      <button onClick={() => setCount(num, n - 1)} className="w-6 h-6 rounded bg-slate-800 hover:bg-slate-700 text-sm leading-none">−</button>
      <span className="w-7 text-center text-sm font-bold">×{n}</span>
      <button onClick={() => setCount(num, n + 1)} className="w-6 h-6 rounded bg-slate-800 hover:bg-amber-400 hover:text-white text-sm leading-none">+</button>
    </div>
  )

  const vgButton = (c: CardRecord) => (
    <button
      onClick={() => patch({ cover: deck.cover === c.card_number ? null : c.card_number })}
      title={deck.cover === c.card_number ? 'Unset deck Vanguard' : 'Set as deck Vanguard (ace + cover photo)'}
      className={`text-[11px] font-black px-1.5 py-0.5 rounded border shrink-0 ${deck.cover === c.card_number ? 'bg-amber-400 text-white border-amber-400' : 'text-slate-500 border-slate-700 hover:text-amber-200 hover:border-amber-400/60'}`}
    >
      VG
    </button>
  )
  const starButton = (c: CardRecord) => (
    <button
      onClick={() => patch({ starter: c.card_number })}
      title="Set as starting Vanguard"
      className={`text-base px-1 shrink-0 ${deck.starter === c.card_number ? 'text-amber-400' : 'text-slate-600 hover:text-amber-200'}`}
    >
      ★
    </button>
  )
  const rowHL = (c: CardRecord) =>
    deck.cover === c.card_number
      ? 'border-amber-400/70 bg-amber-400/5'
      : deck.starter === c.card_number
        ? 'border-sky-400/50 bg-sky-400/5'
        : ''

  const isCustom = (deck.asOfPreset ?? 'custom') === 'custom'

  const actionControls = (
    <>
      <span className={`font-semibold px-2 py-1 rounded ${errors.length ? 'bg-red-500/15 text-red-300' : warns.length ? 'bg-amber-400/15 text-amber-200' : 'bg-emerald-500/15 text-emerald-300'}`}>
        {total}/{format.mainSize}{gMax > 0 || gTotal > 0 ? ` + G ${gTotal}/${gMax}` : ''} {errors.length ? `· ${errors.length} error${errors.length > 1 ? 's' : ''}` : warns.length ? `· ${warns.length} warning${warns.length > 1 ? 's' : ''}` : '· legal'}
      </span>
      <button onClick={() => setShowExport(true)} title="Export the deck list" className="px-2 py-1.5 rounded border border-slate-700 hover:border-slate-500">Export</button>
      <button onClick={() => { setPasteText(''); setShowPaste(true) }} title="Paste a deck list to import" className="px-2 py-1.5 rounded border border-slate-700 hover:border-slate-500">Import</button>
      <input ref={fileRef} type="file" accept=".txt,.json" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = '' }} />
      {importMsg && <span className="text-xs text-slate-400">{importMsg}</span>}
      <button onClick={() => { if (confirm('Clear this deck?')) patch({ main: {}, g_zone: {}, starter: null, cover: null }) }} title="Clear this deck" className="px-2 py-1.5 rounded bg-red-500/15 text-red-300 border border-red-900/30 hover:bg-red-500/25 font-semibold">Clear</button>
    </>
  )

  const copyLimit = format.maxCopies ?? 4

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex flex-wrap items-center gap-2 mb-2 text-sm">
        <div className="flex-1 min-w-0">
          <input
            value={deck.name}
            onChange={(e) => patch({ name: e.target.value })}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-sm font-semibold w-full max-w-xs outline-none focus:border-amber-400"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="flex rounded overflow-hidden border border-slate-700">
            {(['EN', 'JP'] as Region[]).map((r) => (
              <button key={r} onClick={() => patch({ region: r })} className={`px-2.5 py-1.5 ${deck.region === r ? 'bg-amber-400 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}>{r}</button>
            ))}
          </div>
          <select value={deck.asOfPreset ?? 'custom'} onChange={(e) => patch({ asOfPreset: e.target.value || undefined })} className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs" title="Banlist preset">
            <option value="custom">Custom date</option>
            {BAN_PRESETS.filter((p) => p.region === deck.region).map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
          <select value={deck.formatId} onChange={(e) => patch({ formatId: e.target.value })} className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs" title="Format">
            {FORMATS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
          {isCustom && (
            <input type="date" value={deck.asOf} onChange={(e) => patch({ asOf: e.target.value, asOfPreset: 'custom' })} className="bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-xs" title="Custom as-of date" />
          )}
          <div className="flex rounded overflow-hidden border border-slate-700">
            {(['strict', 'casual'] as Strictness[]).map((s) => (
              <button key={s} onClick={() => patch({ strictness: s })} className={`px-2.5 py-1.5 capitalize ${deck.strictness === s ? 'bg-amber-400 text-white font-semibold' : 'text-slate-300 hover:bg-slate-800'}`}>{s}</button>
            ))}
          </div>
          {actionControls}
        </div>
      </div>

      <div ref={containerRef} className="flex-1 flex gap-0 min-h-0">
        <div className="flex flex-col min-h-0 border border-slate-800 rounded-lg p-2 bg-slate-950/50 shrink-0" style={{ width: poolW }}>
          <div className="flex items-center gap-2 mb-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-2 py-1.5 text-sm outline-none focus:border-amber-400" />
            <button onClick={() => setShowPoolFilters((v) => !v)} title="Pool filters" className={`flex items-center gap-1 text-xs px-2 py-1.5 rounded border shrink-0 ${showPoolFilters || poolActive ? 'border-amber-400 text-amber-200' : 'border-slate-700 text-slate-300'}`}>
              <IconSliders className="w-3.5 h-3.5" />{poolActive ? ` ${poolActive}` : ''}
            </button>
            <select value={poolSort} onChange={(e) => setPoolSort(e.target.value as SortKey)} title="Sort pool" className="text-xs bg-slate-900 border border-slate-700 rounded px-1.5 py-1.5 shrink-0">
              <option value="set">Set</option>
              <option value="name">Name</option>
              <option value="grade">Grade</option>
              <option value="power">Power</option>
              <option value="clan">Clan</option>
            </select>
            <select value={searchView} onChange={(e) => setSearchView(e.target.value as 'compressed' | 'grid')} className="text-xs bg-slate-900 border border-slate-700 rounded px-2 py-1.5 shrink-0" title="View">
              <option value="compressed">Cards</option>
              <option value="grid">Grid</option>
            </select>
          </div>
          {showPoolFilters && (
            <div className="grid grid-cols-2 gap-1.5 mb-2 text-xs">
              <select value={poolF.clan} onChange={(e) => setPoolF((p) => ({ ...p, clan: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Clan: all</option>
                {poolOpts.clans.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={poolF.nation} onChange={(e) => setPoolF((p) => ({ ...p, nation: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Nation: all</option>
                {poolOpts.nations.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={poolF.grade} onChange={(e) => setPoolF((p) => ({ ...p, grade: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Grade: all</option>
                {[0, 1, 2, 3, 4].map((g) => <option key={g} value={g}>Grade {g}</option>)}
              </select>
              <select value={poolF.ct} onChange={(e) => setPoolF((p) => ({ ...p, ct: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Type: all</option>
                {poolOpts.types.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={poolF.trig} onChange={(e) => setPoolF((p) => ({ ...p, trig: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Trigger: all</option>
                {poolOpts.trigs.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={poolF.set} onChange={(e) => setPoolF((p) => ({ ...p, set: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Set: all</option>
                {poolOpts.sets.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <select value={poolF.era} onChange={(e) => setPoolF((p) => ({ ...p, era: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Era: all</option>
                {poolOpts.eras.map((e) => <option key={e} value={e}>{e}</option>)}
              </select>
              <select value={poolF.rarity} onChange={(e) => setPoolF((p) => ({ ...p, rarity: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded px-1.5 py-1">
                <option value="">Rarity: all</option>
                {poolOpts.rarities
                  .map(v => v?.trim())
                  .filter((v, i, arr) => v && arr.indexOf(v) === i)
                  .slice()
                  .sort((a, b) => {
                    const order: Record<string, number> = { 'TD': 1, 'C': 2, 'U': 3, 'R': 4, 'RR': 5, 'RRR': 6, 'SP': 7, 'PR': 8 }
                    return (order[a] ?? 99) - (order[b] ?? 99)
                  })
                  .map((e) => <option key={e} value={e}>{e}</option>)}
              </select>
              {poolActive > 0 && (
                <button onClick={() => setPoolF({ clan: '', nation: '', grade: '', ct: '', trig: '', set: '', era: '', rarity: '' })} className="col-span-2 w-full py-2 rounded bg-amber-400 text-white font-semibold hover:bg-amber-300 flex items-center justify-center gap-1.5">
                  <IconX className="w-4 h-4" />
                  Clear pool filters ({poolActive})
                </button>
              )}
            </div>
          )}
          <div className="flex-1 overflow-y-auto thin-scroll min-h-0">
            {searchView === 'compressed' ? (
              <div className="space-y-1">
                {visiblePool.map((c) => {
                  const inDeck = countOf(c.card_number)
                  const isMaxed = inDeck >= copyLimit
                  return (
                    <div key={c.card_number} className={`flex items-center gap-2 p-1 rounded hover:bg-slate-900 ${inDeck > 0 ? 'ring-1 ring-inset ring-amber-400/50' : ''}`} onMouseEnter={() => setHovered(c)} onMouseLeave={() => setHovered(null)}>
                      <div className={`relative shrink-0 ${isMaxed ? 'opacity-40 brightness-75' : ''}`}>
                        <CardImg src={thumbUrl(c)} alt="" onClick={() => onZoom(c, visiblePool)} className="w-9 h-12 object-cover rounded cursor-zoom-in bg-slate-800" />
                      </div>
                      <div className="min-w-0 flex-1 cursor-pointer" onClick={() => onZoom(c, visiblePool)} title={c.skill_text.slice(0, 200)}>
                        <div className="text-sm font-medium truncate">{c.name}</div>
                        <div className="text-xs text-slate-500 truncate">{c.card_number} · {c.grade !== null ? `G${c.grade}` : ''} {c.clan ?? ''} {inDeck > 0 ? `· ×${inDeck}` : ''}</div>
                      </div>
                      {isMaxed ? (
                        <button disabled className="text-xs px-2 py-1 rounded bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed font-semibold shrink-0">✓ {inDeck}</button>
                      ) : (
                        <button onClick={() => add(c)} className={`text-sm px-2 py-1 rounded font-bold shrink-0 ${inDeck > 0 ? 'bg-amber-400/20 border border-amber-400/50 text-amber-200 hover:bg-amber-400 hover:text-white' : 'bg-slate-800 hover:bg-amber-400 hover:text-white'}`}>+</button>
                      )}
                    </div>
                  )
                })}
                              </div>
                            ) : (
                              <div className="grid grid-cols-3 gap-1.5">
                                {visiblePool.map((c) => {
                  const inDeck = countOf(c.card_number)
                  const isMaxed = inDeck >= copyLimit || (c.card_type === 'G Unit' && gTotal >= gMax)
                  return (
                    <div key={c.card_number} className={`cursor-pointer rounded overflow-hidden border flex flex-col ${inDeck > 0 ? 'border-amber-400/70 ring-1 ring-amber-400/40' : 'border-slate-800 hover:border-amber-400'}`} onMouseEnter={() => setHovered(c)} onMouseLeave={() => setHovered(null)} onClick={() => onZoom(c, visiblePool)} title={`${c.name} — click to zoom`}>
                      <div className={`w-full aspect-[50/73] bg-black flex items-center justify-center overflow-hidden ${isMaxed ? 'opacity-40 brightness-75' : ''}`}>
                        <CardImg src={thumbUrl(c)} alt={c.name} className="w-full h-full object-contain" />
                      </div>
                      <div className="px-1 py-0.5 bg-slate-900">
                        <div className="text-[11px] font-medium truncate">{c.name}</div>
                      </div>
                      {isMaxed ? (
                        <button disabled onClick={(e) => e.stopPropagation()} className="text-xs py-0.5 bg-slate-800 border-t border-slate-700 text-slate-500 cursor-not-allowed font-semibold">✓ Maxed ({inDeck})</button>
                      ) : (
                        <button onClick={(e) => { e.stopPropagation(); add(c) }} className={`text-xs py-0.5 font-bold ${inDeck > 0 ? 'bg-amber-400/20 text-amber-200 hover:bg-amber-400 hover:text-white' : 'bg-slate-800 hover:bg-amber-400 hover:text-white'}`}>
                          + Add{inDeck > 0 ? ` (${inDeck})` : ''}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
            {searchResults.length === 0 && <div className="text-sm text-slate-500 p-2">No matches.</div>}
            <div ref={poolSentinelRef} className="h-4 w-full" />
          </div>
        </div>

        <div
          onMouseDown={(e) => {
            dragLeft.current = { startX: e.clientX, startW: poolW }
            document.body.style.cursor = 'col-resize'
            document.body.style.userSelect = 'none'
          }}
          className="w-2 shrink-0 cursor-col-resize flex items-center justify-center group"
        >
          <div className="w-1 h-16 rounded bg-slate-700 group-hover:bg-amber-400/60 transition-colors" />
        </div>

        <div className="flex flex-col min-h-0 border border-slate-800 rounded-lg p-2 bg-slate-950/50 flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
                        <div className="w-full flex items-center gap-1.5 justify-between">
              <div className="flex items-center gap-1.5 flex-shrink min-w-0">
                <select value={deckGroup} onChange={(e) => setDeckGroup(e.target.value as GroupBy)} className="text-xs bg-slate-900 border border-slate-700 rounded px-1 py-1 min-w-0" title="Group deck by">
                  <option value="none">Group: none</option>
                  <option value="grade">Group: grade</option>
                  <option value="card_type">Group: type</option>
                  <option value="clan">Group: clan</option>
                  <option value="nation">Group: nation</option>
                  <option value="trigger_type">Group: trigger</option>
                  <option value="era">Group: era</option>
                </select>
                <select value={deckSort} onChange={(e) => setDeckSort(e.target.value as SortKey)} className="text-xs bg-slate-900 border border-slate-700 rounded px-1 py-1 min-w-0" title="Sort deck by">
                  <option value="grade">Sort: grade</option>
                  <option value="set">Sort: set</option>
                  <option value="name">Sort: name</option>
                  <option value="power">Sort: power</option>
                  <option value="clan">Sort: clan</option>
                </select>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {deckView === 'grid' && (
                  <span className="flex items-center gap-1 text-xs text-slate-400">
                    <button onClick={() => setGridCols((v) => Math.max(2, v - 1))} className="w-5 h-5 rounded border border-slate-700 hover:border-slate-500 text-sm leading-none">−</button>
                    <span className="w-4 text-center">{gridCols}</span>
                    <button onClick={() => setGridCols((v) => Math.min(8, v + 1))} className="w-5 h-5 rounded border border-slate-700 hover:border-slate-500 text-sm leading-none">+</button>
                  </span>
                )}
                <select value={deckView} onChange={(e) => setDeckView(e.target.value as DeckView)} className="text-xs bg-slate-900 border border-slate-700 rounded px-1 py-1" title="View">
                  <option value="grid">Grid</option>
                  <option value="list">List</option>
                </select>
              </div>
            </div>
          </div>
          {starter ? (
            <div className={`flex items-center gap-2 p-1.5 rounded bg-amber-400/10 border border-amber-400/40 mb-2`} onMouseEnter={() => setHovered(starter)} onMouseLeave={() => setHovered(null)}>
              <CardImg src={thumbUrl(starter)} alt="" onClick={() => onZoom(starter)} className="w-9 h-12 object-cover rounded cursor-zoom-in" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold truncate">★ {starter.name} <span className="font-normal text-slate-400">(starter)</span></div>
                <div className="text-xs text-slate-400">{starter.card_number}</div>
              </div>
              <button onClick={() => patch({ starter: null })} className="text-sm text-slate-400 hover:text-white px-1">✕</button>
            </div>
          ) : (
            <div className="text-sm text-slate-500 border border-dashed border-slate-700 rounded p-2 mb-2">
              No starter — click ★ on a Grade 0 row below.
            </div>
          )}
                    <div className="flex-1 overflow-y-auto thin-scroll min-h-0">
            {deckGroups.map(({ key, items }) => {
              const gk = `${deckGroup}::${key || 'all'}`
              const gShut = collapsedDeckGroups.has(gk)
              const gCount = items.reduce((s, r) => s + r.n, 0)
              const gToggle = () => setCollapsedDeckGroups((p) => {
                const n = new Set(p)
                if (n.has(gk)) n.delete(gk)
                else n.add(gk)
                return n
              })
              return (
                <div key={key || 'all'}>
                  {key && (
                    <button onClick={gToggle} className="w-full flex items-center gap-1.5 text-xs font-semibold text-amber-200/90 uppercase tracking-wider pt-1 pb-0.5 hover:text-amber-100">
                      {gShut ? <IconChevronRight /> : <IconChevronDown />} {key} <span className="text-slate-500 normal-case">({gCount}{key === 'G Zone' && gMax > 0 ? `/${gMax}` : ''})</span>
                    </button>
                  )}
                  {deckView === 'list' ? (
                    <div className="space-y-1">
                      {(gShut ? [] : items).map(({ c, n }) => (
                        <div key={c.card_number} onMouseEnter={() => setHovered(c)} onMouseLeave={() => setHovered(null)} className={`flex items-center gap-2 p-1 rounded border border-transparent hover:bg-slate-900 ${rowHL(c)}`}>
                          <CardImg src={thumbUrl(c)} alt="" onClick={() => onZoom(c, deckCards)} className="w-9 h-12 object-cover rounded cursor-zoom-in bg-slate-800 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium truncate">
                              {c.name}
                              {deck.cover === c.card_number && <span className="ml-1.5 text-[10px] font-black text-amber-400 border border-amber-400/60 rounded px-1">VG</span>}
                              {deck.starter === c.card_number && <span className="ml-1.5 text-[10px] font-bold text-sky-300">★ starter</span>}
                            </div>
                            <div className="text-xs text-slate-500 truncate">{c.card_number} · {c.grade !== null ? `G${c.grade}` : ''} · {c.card_type}</div>
                          </div>
                          {vgButton(c)}
                          {starButton(c)}
                          {stepper(c.card_number, n)}
                        </div>
                      ))}
                    </div>
                                    ) : (
                    <div className="grid gap-1.5 py-1" style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
                      {(gShut ? [] : items).flatMap(({ c, n }) => Array.from({ length: n }, (_, k) => ({ c, k }))).map(({ c, k }) => (
                        <div key={`${c.card_number}#${k}`} onMouseEnter={() => setHovered(c)} onMouseLeave={() => setHovered(null)} className={`group/tile relative rounded overflow-hidden cursor-pointer ${deck.cover === c.card_number ? 'ring-2 ring-amber-400' : deck.starter === c.card_number ? 'ring-2 ring-sky-400' : 'ring-1 ring-slate-800 hover:ring-amber-400/60'}`}>
                          <div className="relative w-full aspect-[50/73] bg-black" onClick={() => onZoom(c, deckCards)}>
                            <CardImg src={thumbUrl(c)} alt={c.name} className="w-full h-full object-contain" />
                            {/* Hover overlay */}
                            <div className="absolute inset-0 bg-black/0 group-hover/tile:bg-black/50 transition-colors" />
                            {/* Name always visible at bottom */}
                            <div className="absolute bottom-0 left-0 right-0 px-1 py-0.5 bg-black/60 text-white text-[10px] font-medium truncate">{c.name}</div>
                            {/* Controls on hover */}
                            <div className="absolute inset-0 hidden group-hover/tile:flex flex-col items-center justify-center gap-1 pointer-events-none">
                              <div className="flex items-center gap-1 pointer-events-auto">
                                <button onClick={(e) => { e.stopPropagation(); patch({ cover: deck.cover === c.card_number ? null : c.card_number }) }} title="Set as deck Vanguard" className={`h-5 px-1.5 rounded text-[10px] font-black leading-none ${deck.cover === c.card_number ? 'bg-amber-400 text-white' : 'bg-black/70 text-white hover:bg-amber-400'}`}>VG</button>
                                <button onClick={(e) => { e.stopPropagation(); patch({ starter: c.card_number }) }} title="Set as starting Vanguard" className={`w-5 h-5 rounded text-xs leading-none ${deck.starter === c.card_number ? 'bg-black/70 text-amber-400' : 'bg-black/70 text-white hover:bg-amber-400 hover:text-white'}`}>★</button>
                                <button onClick={(e) => { e.stopPropagation(); setCount(c.card_number, countOf(c.card_number) - 1) }} title="Remove one copy" className="w-5 h-5 rounded bg-black/70 text-white hover:bg-red-500 text-xs leading-none">−</button>
                                <button onClick={(e) => { e.stopPropagation(); setCount(c.card_number, countOf(c.card_number) + 1) }} title="Add one copy" className="w-5 h-5 rounded bg-black/70 text-white hover:bg-amber-400 text-xs leading-none">+</button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
            {sortedDeck.length === 0 && <div className="text-sm text-slate-500 p-2">Empty deck — add cards from the left pool.</div>}
          </div>
        </div>

        <div
          onMouseDown={(e) => {
            dragRight.current = { startX: e.clientX, startW: previewW }
            document.body.style.cursor = 'col-resize'
            document.body.style.userSelect = 'none'
          }}
          className="w-2 shrink-0 cursor-col-resize flex items-center justify-center group"
        >
          <div className="w-1 h-16 rounded bg-slate-700 group-hover:bg-amber-400/60 transition-colors" />
        </div>

        <div className="flex flex-col min-h-0 border border-slate-800 rounded-lg p-3 bg-slate-950/50 overflow-y-auto thin-scroll text-sm shrink-0" style={{ width: previewW }}>
          {preview ? (
            <div className="mb-2 shrink-0">
              <div className="rounded-xl overflow-hidden border border-slate-800 bg-black">
                <CardImg src={fullUrl(preview)} alt={preview.name} loading="eager" onClick={() => onZoom(preview)} className="w-full cursor-zoom-in" />
              </div>
              <div className="text-sm font-semibold mt-1.5 px-1 truncate">{preview.name}</div>
              <div className="text-xs text-slate-500 px-1">{hovered ? 'hovering' : starter ? 'starter' : 'first card'} · {preview.card_number}</div>
            </div>
          ) : (
            <div className="text-xs text-slate-500 mb-2">Hover any card to preview it here.</div>
          )}
          <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-2">Validation</div>
          {issues.length === 0 && <div className="text-emerald-300 mb-3">✓ Deck is legal.</div>}
          {errors.map((i, k) => <div key={`e${k}`} className="text-red-300 mb-1.5">✕ {i.text}</div>)}
          {warns.map((i, k) => <div key={`w${k}`} className="text-amber-200/90 mb-1.5">⚠ {i.text}</div>)}
          <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold mt-3 mb-1">Grades</div>
          {gradeCounts.map(([g, n]) => (
            <div key={g} className="flex items-center gap-2 mb-1">
              <span className="w-8 text-slate-300">{g}</span>
              <div className="flex-1 h-2 bg-slate-800 rounded"><div className="h-2 bg-sky-400 rounded" style={{ width: `${Math.min(100, (n / total) * 100 || 0)}%` }} /></div>
              <span className="w-6 text-right text-slate-300">{n}</span>
            </div>
          ))}
          <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold mt-3 mb-1">
            Triggers <span className="normal-case font-normal">({trigStats.t}/{format.triggersExact} · Heal {trigStats.h}/{format.maxHeal})</span>
          </div>
          {trigStats.byKind.map(([k, n]) => (
            <div key={k} className="flex justify-between py-0.5 text-slate-300"><span>{k}</span><span>{n}</span></div>
          ))}
          <div className="flex-1 h-2 bg-slate-800 rounded my-2"><div className="h-2 bg-amber-400 rounded" style={{ width: `${Math.min(100, (trigStats.t / (format.triggersExact ?? 16)) * 100)}%` }} /></div>
          <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold mb-1">Clans</div>
          {clanCounts.map(([cl, n]) => (
            <div key={cl} className="flex justify-between py-0.5 text-slate-300"><span className="truncate mr-2">{cl}</span><span>{n}</span></div>
          ))}
        </div>
      </div>
      {showExport && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6" onClick={() => setShowExport(false)}>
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
      {showPaste && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-6" onClick={() => setShowPaste(false)}>
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-950 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm font-bold mb-1">Import deck list</div>
            <div className="text-xs text-slate-500 mb-2">One card per line, e.g. <span className="text-slate-300">4x BT01-001</span> or <span className="text-slate-300">4x BT01-001 King of Knights, Alfred</span>. "Starting Vanguard", "Main Deck" and "G Zone" headings are optional. Names alone also work.</div>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={12}
              autoFocus
              placeholder={'Starting Vanguard\n1x BT05-016\n\nMain Deck\n4x BT01-001\n4x BT01-S02\n…'}
              className="w-full bg-slate-900 border border-slate-700 rounded p-2 text-xs font-mono outline-none focus:border-amber-400"
            />
            <div className="flex gap-2 mt-3">
              <button
                onClick={() => { setShowPaste(false); if (pasteText.trim()) importText(pasteText, 'pasted list', 'replace') }}
                title="Replace the whole current deck with the pasted cards"
                className="flex-1 py-2 rounded bg-amber-400 text-white text-sm font-bold hover:brightness-110"
              >
                Import
              </button>
              <button
                onClick={() => { setShowPaste(false); if (pasteText.trim()) importText(pasteText, 'pasted list', 'add') }}
                title="Add the pasted cards to the current deck"
                className="flex-1 py-2 rounded border border-slate-700 text-sm font-bold hover:border-amber-400"
              >
                Add cards
              </button>
              <button onClick={() => setShowPaste(false)} className="px-4 py-2 rounded border border-slate-700 text-sm">Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
