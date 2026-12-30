/** Saving a backup into this address's storage, verified rather than assumed. */
import type { Note } from '~/types/note'
import type { AppSettings } from '~/types/settings'
import type { MergeResult, ParsedBackup } from '~/utils/noteBackup'

export type ImportResult =
  | { ok: true, added: number, notes: number, leftOut: number, acknowledged: string[] }
  | { ok: false, reason: 'invalid' | 'storage' }

const SAVE_ATTEMPTS = 3
const SETTLE_DELAY = 1000

/**
 * Import backups. Success is reported only once the notes are still in storage
 * a second after writing them, since another tab may write a stale list.
 */
export function useNoteImport() {
  const notes = useLocalStorage<Note[]>(NOTES_KEY, [])
  const settings = useLocalStorage<AppSettings>(SETTINGS_KEY, DEFAULT_SETTINGS)

  /**
   * Read, merge, write and read back without yielding. Null if anything is off,
   * with the previous value left in place. The shared notes ref is never merged
   * into: it shows unreadable storage as an empty list.
   */
  function writeMerged(incoming: Note[]): MergeResult | null {
    if (!flushPendingWrite(NOTES_KEY)) return null
    try {
      const previous = localStorage.getItem(NOTES_KEY)
      const existing: unknown = previous === null ? [] : JSON.parse(previous)
      if (!Array.isArray(existing)) return null

      const result = mergeNotes(existing as Note[], incoming)
      if (result.added) replaceStored(previous, JSON.stringify(result.notes))
      return result
    }
    catch {
      return null
    }
  }

  function replaceStored(previous: string | null, next: string): void {
    localStorage.setItem(NOTES_KEY, next)
    if (localStorage.getItem(NOTES_KEY) !== next) {
      if (previous === null) localStorage.removeItem(NOTES_KEY)
      else localStorage.setItem(NOTES_KEY, previous)
      throw new Error('Notes were not stored')
    }
    notes.value = JSON.parse(next) as Note[]
  }

  async function saveNotes(incoming: Note[]): Promise<MergeResult | null> {
    const first = writeMerged(incoming)
    if (!first) return null

    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt++) {
      await new Promise(resolve => setTimeout(resolve, SETTLE_DELAY))
      const check = writeMerged(incoming)
      if (!check) return null
      if (!check.added) return first
    }
    return null
  }

  /** Imported settings must not replace choices made here; a detected language is not a choice. */
  function applySettings(incoming: ParsedBackup['settings']): void {
    if (!Object.keys(incoming).length || !hasDefaultSettings()) return
    settings.value = { ...settings.value, ...incoming }
  }

  function hasDefaultSettings(): boolean {
    flushPendingWrite(SETTINGS_KEY)
    try {
      const raw = localStorage.getItem(SETTINGS_KEY)
      if (raw === null) return true
      const { locale, ...rest } = JSON.parse(raw) as AppSettings
      return Object.entries(rest).every(([key, value]) => DEFAULT_SETTINGS[key as keyof AppSettings] === value)
    }
    catch {
      return false
    }
  }

  async function importBackup(value: unknown): Promise<ImportResult> {
    const backup = parseBackup(value)
    if (!backup) return { ok: false, reason: 'invalid' }

    const saved = await saveNotes(backup.notes)
    if (!saved) return { ok: false, reason: 'storage' }

    applySettings(backup.settings)
    // An id shared with a note left out must not let the sender delete that note.
    const acknowledged = [...new Set(saved.acknowledged)].filter(id => !backup.leftOutIds.has(id))
    return { ok: true, added: saved.added, notes: backup.notes.length, leftOut: backup.leftOut, acknowledged }
  }

  return { importBackup }
}
