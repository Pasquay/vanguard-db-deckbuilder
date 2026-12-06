import type { CardRecord } from './types.ts'

/** Codes a new-deck name template can use. Shown in the Settings (?) blip. */
export const NAME_CODES: { code: string; desc: string }[] = [
  { code: '{n}', desc: 'Next unused deck number (fixed when the deck is created)' },
  { code: '{starter}', desc: 'Starting vanguard name, or [Starter] until one is set' },
  { code: '{vanguard}', desc: 'Deck vanguard (VG) name, or [Vanguard] until one is set' },
  { code: '{clan}', desc: 'Clan of the vanguard, else the starter, or [Clan]' },
  { code: '{nation}', desc: 'Nation of the vanguard, else the starter, or [Nation]' },
  { code: '{set}', desc: 'Latest set any card in the deck is from (latest era, then highest set code), or [Set]' },
  { code: '{set.vanguard}', desc: 'Set of the deck vanguard (VG), or [Set.Vanguard]' },
  { code: '{set.starter}', desc: 'Set of the starting vanguard, or [Set.Starter]' },
  { code: '{format}', desc: 'Deck format, for example Break Ride' },
  { code: '{region}', desc: 'EN or JP' },
  { code: '{date}', desc: 'Creation date, YYYY-MM-DD (fixed when the deck is created)' },
]

export const DEFAULT_NAME_TEMPLATE = 'New Deck {n}'

export interface NameValues {
  starter?: string | null
  vanguard?: string | null
  clan?: string | null
  nation?: string | null
  set?: string | null
  setVanguard?: string | null
  setStarter?: string | null
  format: string
  region: string
}

/** Values the Settings preview uses. They are never written into real decks. */
export const SAMPLE_VALUES = {
  starter: 'Barcgal',
  vanguard: 'King of Knights, Alfred',
  clan: 'Royal Paladin',
  nation: 'United Sanctuary',
  set: 'BT01',
  setVanguard: 'BT01',
  setStarter: 'BT01',
}

const DYNAMIC = /\{(starter|vanguard|clan|nation|set|set\.vanguard|set\.starter|format|region)\}/i

/** True if the name has to be recomputed when the deck changes. */
export const isDynamicTemplate = (template: string) => DYNAMIC.test(template)

/** Today as YYYY-MM-DD in local time. */
export function todayISO(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Fill the codes that stay fixed once a deck exists: {n} and {date}. */
export function fillCreationCodes(template: string, n: number, date: string): string {
  return template.replace(/\{n\}/gi, String(n)).replace(/\{date\}/gi, date)
}

/** Fill every other code; unknown codes are left as typed. */
export function fillName(template: string, v: NameValues): string {
  const out = template
    .replace(/\{([\w.]+)\}/g, (m, k: string) => {
      switch (k.toLowerCase()) {
        case 'starter': return v.starter || '[Starter]'
        case 'vanguard': return v.vanguard || '[Vanguard]'
        case 'clan': return v.clan || '[Clan]'
        case 'nation': return v.nation || '[Nation]'
        case 'set': return v.set || '[Set]'
        case 'set.vanguard': return v.setVanguard || '[Set.Vanguard]'
        case 'set.starter': return v.setStarter || '[Set.Starter]'
        case 'format': return v.format
        case 'region': return v.region
        default: return m
      }
    })
    .replace(/\s+/g, ' ')
    .trim()
  return out || 'New Deck'
}

/** Smallest number from 1 that no existing deck already uses for this template. */
export function nextDeckNumber(
  template: string,
  date: string,
  existing: { name: string; nameTemplate?: string }[],
  v: NameValues,
): number {
  if (!/\{n\}/i.test(template)) return 1
  for (let n = 1; n <= existing.length + 1; n++) {
    const t = fillCreationCodes(template, n, date)
    const name = fillName(t, v)
    if (!existing.some((d) => d.nameTemplate === t || d.name === name)) return n
  }
  return existing.length + 1
}

/** Set code of the newest set among these cards: latest era, then highest set code. Promos only count if nothing else is there. */
export function latestSetCode(cards: (CardRecord | undefined)[]): string | undefined {
  const all = cards.filter((c): c is CardRecord => !!c)
  const real = all.filter((c) => c.set_kind !== 'Promo')
  const pool = real.length ? real : all
  let best: CardRecord | undefined
  for (const c of pool) {
    if (!best || c.era_order > best.era_order
      || (c.era_order === best.era_order && c.set_code.localeCompare(best.set_code, undefined, { numeric: true }) > 0)) best = c
  }
  return best?.set_code
}

/** Code values for a real deck's cards. */
export function deckNameValues(
  deck: { main: Record<string, number>; g_zone?: Record<string, number>; starter: string | null; cover?: string | null; region: string },
  byNumber: Map<string, CardRecord>,
  formatLabel: string,
): NameValues {
  const vg = deck.cover ? byNumber.get(deck.cover) : undefined
  const st = deck.starter ? byNumber.get(deck.starter) : undefined
  const src = vg ?? st
  const nums = [...Object.keys(deck.main), ...Object.keys(deck.g_zone ?? {}), ...(deck.starter ? [deck.starter] : [])]
  return {
    starter: st?.name, vanguard: vg?.name, clan: src?.clan, nation: src?.nation,
    set: latestSetCode(nums.map((n) => byNumber.get(n))),
    setVanguard: vg?.set_code, setStarter: st?.set_code,
    format: formatLabel, region: deck.region,
  }
}

/** Typed deck name: fix {date}; keep it live if it still holds codes. Name is the filled text. */
export function resolveTypedName(typed: string, date: string): string | undefined {
  const t = typed.replace(/\{date\}/gi, date)
  return isDynamicTemplate(t) ? t : undefined
}