export const KIND_ORDER = ['Booster', 'Extra Booster', 'Clan Booster', 'Character Booster', 'Title Booster', 'Technical Booster', 'Lyrical Booster', 'Fighters Collection', 'Start Deck', 'Trial Deck', 'Title Trial Deck', 'Other Decks', 'Stand Up Deckset', 'Stride Deckset', 'Master Deckset', 'Premium Deckset', 'Special Series', 'Premium', 'V Premium', 'Premium & V Premium', 'Promo', 'Event Promo', 'Other']

export interface CardRecord {
  schema_version: string
  card_number: string
  file: string | null
  set_code: string
  name: string
  card_type: string | null
  clan: string | null
  nation: string | null
  nation_era: string | null
  race: string | null
  grade: number | null
  power: number | null
  critical: number | null
  shield: number | null
  skill_icons_raw: string | null
  drive: number | null
  can_boost: boolean
  can_intercept: boolean
  persona_ride: boolean
  extra_icons: string[]
  gift: string | null
  trigger_type: string | null
  trigger_power: number | null
  skill_text: string
  flavor_text: string | null
  regulation: string | null
  rarity: string | null
  illustrator: string | null
  source_url: string | null
  // derived by indexer
  era: string
  era_order: number
  set_name: string
  set_kind: string
  image_raw: string | null
  image_upscaled: string | null
}

export interface SetInfo {
  code: string
  name: string
  kind: string
  count: number
  featured: string[]
  date?: string
}

export interface IndexMeta {
  eras: { name: string; order: number; sets: SetInfo[] }[]
  clans: string[]
  nations: string[]
  races: string[]
  card_types: string[]
  trigger_types: string[]
  rarities: string[]
  total: number
}

export type ViewMode = 'table' | 'compressed' | 'grid' | 'stacked'
export type GroupBy = 'none' | 'grade' | 'card_type' | 'clan' | 'nation' | 'set_code' | 'trigger_type' | 'era'

export type SortKey = 'set' | 'name' | 'grade' | 'power' | 'clan'

export function compareCards(a: CardRecord, b: CardRecord, sort: SortKey): number {
  switch (sort) {
    case 'name':
      return a.name.localeCompare(b.name)
    case 'grade':
      return (b.grade ?? -1) - (a.grade ?? -1) || a.name.localeCompare(b.name)
    case 'power':
      return (b.power ?? -1) - (a.power ?? -1) || a.name.localeCompare(b.name)
    case 'clan':
      return (a.clan ?? '').localeCompare(b.clan ?? '') || a.name.localeCompare(b.name)
    default:
      return a.era_order - b.era_order
        || promoBand(a) - promoBand(b)
        || a.card_number.localeCompare(b.card_number)
  }
}

/** Promo sort band: PR, pre-2018 events, V-PR, 2018-2020 events, D-PR, 2021+ events.
    Non-promo cards return 0, so they keep their original order. */
export function promoBand(c: CardRecord): number {
  if (c.set_kind !== 'Promo' && c.set_kind !== 'Event Promo') return 0
  const code = c.set_code.toUpperCase()
  if (code === 'PR') return 1
  if (code === 'V-PR') return 3
  if (code === 'D-PR') return 5
  const year = promoYear(code)
  if (year === null) return 6
  if (year < 2018) return 2
  if (year < 2021) return 4
  return 6
}

/** Pull a year out of set codes like BCS2019, BSFO2021, or BCS2526 (= 2025). */
function promoYear(code: string): number | null {
  const m4 = code.match(/(20\d{2})/)
  if (m4) return parseInt(m4[1], 10)
  const m = code.match(/(\d{4})$/)
  if (m) return 2000 + parseInt(m[1].slice(0, 2), 10)
  return null
}

export type SortDir = 'asc' | 'desc'

/** Natural direction of each sort key: grade and power list highest first, the rest A-Z / oldest first. */
export function defaultSortDir(sort: SortKey): SortDir {
  return sort === 'grade' || sort === 'power' ? 'desc' : 'asc'
}

/** Sort cards. `dir` is the true direction (asc = low to high / A-Z); omit it for the key's natural direction. */
export function sortCards<T extends CardRecord>(arr: T[], sort: SortKey, dir?: SortDir): T[] {
  const natural = defaultSortDir(sort)
  const flip = (dir ?? natural) !== natural
  return [...arr].sort((a, b) => (flip ? -1 : 1) * compareCards(a, b, sort))
}

export interface Filters {
  query: string
  clans: string[]
  nations: string[]
  grades: number[]
  card_types: string[]
  trigger_types: string[]
  sets: string[]
  rarities: string[]
  eras: string[]
}

export const EMPTY_FILTERS: Filters = {
  query: '',
  clans: [],
  nations: [],
  grades: [],
  card_types: [],
  trigger_types: [],
  sets: [],
  rarities: [],
  eras: [],
}

/** Effective trigger kind: scraped value, Heal backfill, else Unknown. */
export function triggerKind(c: CardRecord): string {
  if (c.trigger_type) return c.trigger_type
  if (c.card_type === 'Trigger Unit') return 'Unknown'
  return ''
}

/** Max cards per stacked column before wrapping to a new column. */
export const STACK_CHUNK = 12

export function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n))
  return out
}

/** Split items into exactly N columns as evenly as possible; the remainder
    goes to the earlier columns. Trailing columns may be empty (kept, so card
    sizes stay uniform across groups). */
export function distribute<T>(arr: T[], n: number): T[][] {
  const cols = Math.max(1, Math.min(12, Math.floor(n) || 1))
  const base = Math.floor(arr.length / cols)
  const rem = arr.length % cols
  const out: T[][] = []
  let k = 0
  for (let c = 0; c < cols; c++) {
    const take = base + (c < rem ? 1 : 0)
    out.push(arr.slice(k, k + take))
    k += take
  }
  return out
}
export function thumbUrl(c: CardRecord): string {
  return c.image_raw ?? c.image_upscaled ?? ''
}
export function fullUrl(c: CardRecord): string {
  return c.image_upscaled ?? c.image_raw ?? ''
}

/** Normalize [Token] search so "counter blast" matches "[Counter-Blast 1]". */
export function normText(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().replace(/[\[\]-]/g, ' ').replace(/\s+/g, ' ').trim()
}

export type SearchScope = 'name' | 'nameText' | 'all'

/** Letter variants (-A, -B, -W ...), SGRs and SP cards. */
export function isAltPrint(c: CardRecord): boolean {
  const n = c.card_number
  return /-(?:[A-Z]|SGR)$/i.test(n) || /\/SP\d/i.test(n) || /^(?:SP|SGR)$/i.test(c.rarity ?? '')
}

/** Series a card belongs to for reprint hiding: OG and G count as one, V and D are separate. */
function printSeries(c: CardRecord): string {
  if (/^V-/i.test(c.set_code) || /^V /.test(c.era)) return 'V'
  if (/^D-/i.test(c.set_code) || /^D /.test(c.era)) return 'D'
  return 'OG/G'
}

/** Lower = better print to keep: earliest era, then a regular (non-alt) print, then a non-promo, then lowest number. */
function printRank(a: CardRecord, b: CardRecord): number {
  return a.era_order - b.era_order
    || Number(isAltPrint(a)) - Number(isAltPrint(b))
    || Number(a.set_kind === 'Promo') - Number(b.set_kind === 'Promo')
    || a.card_number.localeCompare(b.card_number)
}

/** Keep one print per card name and grade within each series (OG & G, V, D), the earliest one.
    Works on the list you pass in, so a list already filtered to one set keeps that set's cards. */
export function hideReprints<T extends CardRecord>(cards: T[]): T[] {
  const key = (c: T) => `${printSeries(c)}|${normText(c.name)}|${c.grade ?? ''}`
  const best = new Map<string, T>()
  for (const c of cards) {
    const k = key(c)
    const cur = best.get(k)
    if (!cur || printRank(c, cur) < 0) best.set(k, c)
  }
  return cards.filter((c) => best.get(key(c)) === c)
}

export function cardMatches(c: CardRecord, f: Filters, scope: SearchScope = 'all'): boolean {
  if (f.eras.length && !f.eras.includes(c.era)) return false
    if (f.sets.length) {
    const isPromo = c.set_kind === 'Promo' || c.set_kind === 'Event Promo'
    if (!f.sets.includes(isPromo ? `${c.era}::${c.set_code}` : c.set_code)) return false
  }
  if (f.clans.length && !(c.clan && f.clans.includes(c.clan))) return false
  if (f.nations.length && !(c.nation && f.nations.includes(c.nation))) return false
  if (f.grades.length && !(c.grade !== null && f.grades.includes(c.grade))) return false
  if (f.card_types.length && !(c.card_type && f.card_types.includes(c.card_type))) return false
  if (f.trigger_types.length && !(c.trigger_type ? f.trigger_types.includes(c.trigger_type) : f.trigger_types.includes('None'))) return false
  if (f.rarities.length && !(c.rarity && f.rarities.includes(c.rarity))) return false
  const q = f.query.trim().toLowerCase()
  if (q) {
    const fields = scope === 'name'
      ? [c.name, c.card_number]
      : scope === 'nameText'
        ? [c.name, c.card_number, c.skill_text]
        : [
          c.name, c.skill_text, c.flavor_text, c.clan, c.nation, c.race,
          c.card_number, c.set_code, c.set_name, c.illustrator, c.skill_icons_raw,
          c.card_type, c.trigger_type, c.rarity, c.regulation,
        ]
    const hay = fields
      .map(normText)
      .join(' | ')
    for (const tok of q.split(/\s+/)) {
      if (!hay.includes(normText(tok))) return false
    }
  }
  return true
}

export function groupKey(c: CardRecord, g: GroupBy): string {
  switch (g) {
    case 'grade': return c.grade === null ? 'No grade' : `Grade ${c.grade}`
    case 'card_type': return c.card_type ?? 'Unknown type'
    case 'clan': return c.clan ?? 'No clan'
    case 'nation': return c.nation ?? 'No nation'
    case 'set_code': return `${c.set_code} — ${c.set_name}`
    case 'trigger_type': return c.trigger_type ? `${c.trigger_type} Trigger` : (c.card_type === 'Trigger Unit' ? 'Trigger (other)' : 'Non-trigger')
    case 'era': return c.era ?? 'No era'
    default: return ''
  }
}

/** Effective trigger kind: scraped value, Heal backfill, else Unknown. */
