import { useEffect, useRef, useState } from 'react'
import { useSettings } from '../lib/settings.tsx'
import { holoTier, holoVariant, registerHoloFollower } from '../lib/holo.ts'

export const CARD_BACK = '/card-images/VanguardBack.png'

/** Image with card-back fallback: broken/missing art degrades to the card back,
    and if even that is absent, to a neutral placeholder (never a broken icon). */
export default function CardImg({ src, alt, rarity, follow, className, title, onClick, onDoubleClick, loading }: {
  src: string
  alt: string
  /** Card rarity; enables the holo overlay for foil-style rarities. */
  rarity?: string | null
  /** Holo band follows the mouse (for large zoom/preview images); thumbnails keep it still. */
  follow?: boolean
  className?: string
  title?: string
  onClick?: (e: React.MouseEvent) => void
  onDoubleClick?: (e: React.MouseEvent) => void
  loading?: 'lazy' | 'eager'
}) {
  const [stage, setStage] = useState(0)
  const [fullLoaded, setFullLoaded] = useState(false)
  const { settings } = useSettings()
  const holoMode = (settings.holo as string) === 'always' ? 'always' : (settings.holo as string) === 'off' ? 'off' : 'subtle'
  const tier = holoMode === 'off' ? 'none' : holoTier(rarity)
  const wrapRef = useRef<HTMLDivElement>(null)
  const follows = tier !== 'none' && !!follow
  useEffect(() => (follows && wrapRef.current ? registerHoloFollower(wrapRef.current) : undefined), [follows])

  if (stage === 2) {
    return (
      <div className={`flex items-center justify-center bg-slate-900 text-slate-500 text-center p-2 ${className ?? ''}`} title={title ?? alt} onClick={onClick}>
        <span className="text-2xl">⚔</span>
      </div>
    )
  }

  const shown = stage === 1 ? CARD_BACK : src || CARD_BACK
  return (
    <div
      ref={wrapRef}
      data-holo={tier === 'none' ? undefined : holoMode}
      data-tier={tier === 'none' ? undefined : tier}
      data-hv={tier === 'none' ? undefined : holoVariant(src || alt)}
      data-follow={tier !== 'none' && follow ? '' : undefined}
      className={`relative flex items-center justify-center ${tier === 'none' ? '' : 'holo-wrap'} ${className ?? ''}`}
    >
      {!fullLoaded && stage === 0 && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900 text-slate-500">
          <span className="text-2xl">⚔</span>
        </div>
      )}
      <img
        src={shown}
        alt={alt}
        loading={loading ?? 'lazy'}
        onLoad={() => setFullLoaded(true)}
        onError={() => setStage((s) => Math.min(2, s + 1))}
        className={`relative w-full object-contain transition-opacity duration-150 ${!fullLoaded && stage === 0 ? 'opacity-0' : 'opacity-100'}`}
        title={title}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
      />
      {tier !== 'none' && fullLoaded && stage === 0 && <div className="holo-fx" aria-hidden />}
    </div>
  )
}

/** Holo wrapper for plain <img> elements (zoom popups). */
export function HoloFrame({ rarity, seed, className, children }: { rarity?: string | null; seed?: string; className?: string; children: React.ReactNode }) {
  const { settings } = useSettings()
  const holoMode = (settings.holo as string) === 'always' ? 'always' : (settings.holo as string) === 'off' ? 'off' : 'subtle'
  const tier = holoMode === 'off' ? 'none' : holoTier(rarity)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => (tier !== 'none' && ref.current ? registerHoloFollower(ref.current) : undefined), [tier])
  if (tier === 'none') return <div className={className}>{children}</div>
  return (
    <div
      ref={ref}
      data-holo={holoMode}
      data-tier={tier}
      data-hv={holoVariant(seed)}
      data-follow=""
      className={`holo-wrap relative ${className ?? ''}`}
    >
      {children}
      <div className="holo-fx" aria-hidden />
    </div>
  )
}
