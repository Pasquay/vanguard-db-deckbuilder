/** Which rarities get a holo overlay. Edit these lists to taste.
    Anything with a rarity that is in neither list below is treated as a full holo (ultra-rares etc.). */

/** No effect. */
export const HOLO_NONE = new Set([
  'C', 'R', 'TD', 'SD', 'T', 'TDR', 'LD', 'SDS', 'WO', 'PSC',
])

/** Lighter foil sheen: promos, re-prints, regional/gold-style rares. */
export const HOLO_FOIL = new Set([
  'PR', 'RE', 'RE+', 'R+', 'T+', 'AR', 'AR+', 'GBPR', 'GBPR+', 'RGR', 'RGGR', 'TGR', 'TGR+', 'IGR',
])

export type HoloTier = 'none' | 'foil' | 'holo'

export function holoTier(rarity: string | null | undefined): HoloTier {
  const r = (rarity ?? '').trim().toUpperCase()
  if (!r || HOLO_NONE.has(r)) return 'none'
  if (HOLO_FOIL.has(r)) return 'foil'
  return 'holo'
}

/** Only the few large "follow" images (zoom popup, preview panel) are registered; a single mouse
    listener updates just those elements, so the rest of the page is never restyled on mouse move. */
const followers = new Set<HTMLElement>()
let listening = false
let raf = 0, px = 42

function onMove(e: MouseEvent) {
  const fx = e.clientX / window.innerWidth, fy = e.clientY / window.innerHeight
  px = 8 + (fx * 0.7 + fy * 0.3) * 72 // keep the bands at least partly on the card
  if (raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    followers.forEach((el) => el.style.setProperty('--pn', px.toFixed(1)))
  })
}

export function registerHoloFollower(el: HTMLElement): () => void {
  followers.add(el)
  el.style.setProperty('--pn', px.toFixed(1))
  if (!listening) { listening = true; window.addEventListener('mousemove', onMove, { passive: true }) }
  return () => { followers.delete(el) }
}

/** Stable pick of one of the 8 pre-rendered holo textures for a card (public/holo/holo-0..7.webp). */
export function holoVariant(seed: string | null | undefined): number {
  let h = 2166136261
  const s = seed ?? ''
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return (h >>> 0) % 8
}
