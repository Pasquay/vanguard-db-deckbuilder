import { useEffect, useRef, useState } from 'react'
import type { CardRecord, IndexMeta } from '../lib/types.ts'
import { EMPTY_FILTERS } from '../lib/types.ts'
import { presetStore } from '../lib/presets.ts'
import type { SearchPreset, SearchState } from '../lib/presets.ts'
import { useSettings } from '../lib/settings.tsx'
import Searcher from './Searcher.tsx'
import { IconX } from './icons.tsx'

const noop = () => {}

/** Pop-up that holds the full search tab, so a preset can be built or changed without leaving the page. */
export default function PresetEditor({ cards, meta, preset, onClose }: {
  cards: CardRecord[]
  meta: IndexMeta
  /** The preset to edit, or null to create a new one. */
  preset: SearchPreset | null
  onClose: () => void
}) {
  const { settings } = useSettings()
  const [name, setName] = useState(preset?.name ?? '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [initial] = useState<SearchState>(() =>
    preset ?? { filters: EMPTY_FILTERS, group: settings.cardDb.group, sort: settings.cardDb.sort, sortDir: null })
  const draft = useRef<SearchState>(initial)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const trimmed = name.trim()
  const save = () => {
    if (!trimmed) return
    if (preset) presetStore.update(preset.id, { name: trimmed, ...draft.current })
    else presetStore.add(trimmed, draft.current)
    onClose()
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="w-full max-w-[1250px] h-[90vh] flex flex-col rounded-xl border border-slate-700 bg-slate-950 shadow-2xl">
        <div className="shrink-0 flex items-center gap-3 px-4 py-3 border-b border-slate-800">
          <div className="text-sm font-bold text-slate-100 whitespace-nowrap">{preset ? 'Edit preset' : 'New preset'}</div>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') save() }}
            placeholder="Preset name"
            className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-3 py-1.5 text-sm outline-none focus:border-amber-400"
          />
          {preset && (
            <button
              onClick={() => { if (confirmDelete) { presetStore.remove(preset.id); onClose() } else setConfirmDelete(true) }}
              onBlur={() => setConfirmDelete(false)}
              className={`text-sm px-3 py-1.5 rounded border ${confirmDelete ? 'border-red-400 text-red-300' : 'border-slate-700 text-slate-300 hover:border-slate-500'}`}
            >
              {confirmDelete ? 'Click again to delete' : 'Delete'}
            </button>
          )}
          <button onClick={onClose} className="text-sm px-3 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500">Cancel</button>
          <button
            onClick={save}
            disabled={!trimmed}
            className="text-sm px-4 py-1.5 rounded bg-amber-400 text-white font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {preset ? 'Save changes' : 'Create preset'}
          </button>
          <button onClick={onClose} title="Close" className="text-slate-500 hover:text-white p-1"><IconX /></button>
        </div>
        <div className="shrink-0 px-4 pt-2 text-xs text-slate-500">
          Set up the search below as you want it saved: filters, search text, grouping and sorting. Clicking cards does nothing here.
        </div>
        <div className="flex-1 min-h-0 p-3">
          <Searcher
            cards={cards}
            meta={meta}
            selected={null}
            onSelect={noop}
            onZoom={noop}
            editor={{ initial, onChange: (s) => { draft.current = s } }}
          />
        </div>
      </div>
    </div>
  )
}