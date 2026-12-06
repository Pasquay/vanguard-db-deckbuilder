import { useEffect, useRef, useState } from 'react'
import type { CardRecord, IndexMeta } from '../lib/types.ts'
import { presetStore, usePresets } from '../lib/presets.ts'
import type { SearchPreset, SearchState } from '../lib/presets.ts'
import PresetEditor from './PresetEditor.tsx'
import { IconChevronDown } from './icons.tsx'

/** "Presets" button for the Card DB toolbar: load, save, create and edit presets. */
export default function PresetMenu({ cards, meta, current, onApply }: {
  cards: CardRecord[]
  meta: IndexMeta
  /** The search as it is right now (what "Save current" stores). */
  current: SearchState
  onApply: (s: SearchState) => void
}) {
  const presets = usePresets()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<SearchPreset | 'new' | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])

  const trimmed = name.trim()
  const existing = presets.find((p) => p.name.toLowerCase() === trimmed.toLowerCase())
  const saveCurrent = () => {
    if (!trimmed) return
    if (existing) presetStore.update(existing.id, { ...current })
    else presetStore.add(trimmed, current)
    setName('')
    setOpen(false)
  }

  return (
    <>
      <div ref={box} className="relative">
        <button
          onClick={() => setOpen((o) => !o)}
          className="text-sm px-2 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500 flex items-center gap-1"
          title="Saved searches and filter presets"
        >
          Presets{presets.length > 0 ? ` (${presets.length})` : ''} <IconChevronDown />
        </button>
        {open && (
          <div className="absolute left-0 top-full mt-1 z-30 w-72 rounded-lg border border-slate-700 bg-slate-950 shadow-xl p-2">
            <div className="max-h-64 overflow-y-auto thin-scroll">
              {presets.length === 0 && <div className="px-2 py-3 text-sm text-slate-500">No presets yet.</div>}
              {presets.map((p) => (
                <div key={p.id} className="flex items-center gap-1 rounded hover:bg-slate-900">
                  <button
                    onClick={() => { onApply(p); setOpen(false) }}
                    className="flex-1 min-w-0 text-left text-sm text-slate-200 px-2 py-1.5 truncate"
                    title="Load this preset (replaces the current search)"
                  >
                    {p.name}
                  </button>
                  <button
                    onClick={() => { setOpen(false); setEditing(p) }}
                    className="shrink-0 text-xs text-slate-500 hover:text-slate-200 px-2 py-1"
                    title="Edit this preset"
                  >
                    Edit
                  </button>
                </div>
              ))}
            </div>
            <div className="mt-2 pt-2 border-t border-slate-800 space-y-2">
              <div className="flex gap-1">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveCurrent() }}
                  placeholder="Save current search as…"
                  className="flex-1 min-w-0 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-sm outline-none focus:border-amber-400"
                />
                <button
                  onClick={saveCurrent}
                  disabled={!trimmed}
                  title={existing ? 'A preset with this name exists: overwrite it with the current search' : 'Save the current search'}
                  className="text-sm px-2.5 py-1 rounded bg-slate-800 hover:bg-amber-400 hover:text-white font-semibold disabled:opacity-40 disabled:hover:bg-slate-800 disabled:hover:text-inherit"
                >
                  {existing ? 'Update' : 'Save'}
                </button>
              </div>
              <button
                onClick={() => { setOpen(false); setEditing('new') }}
                className="w-full text-sm px-2 py-1.5 rounded border border-slate-700 text-slate-300 hover:border-slate-500"
              >
                New preset…
              </button>
            </div>
          </div>
        )}
      </div>
      {editing && (
        <PresetEditor
          cards={cards}
          meta={meta}
          preset={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}