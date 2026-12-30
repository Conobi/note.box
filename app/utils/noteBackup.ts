/**
 * The backup format shared by the backup file and the move between addresses,
 * and the rules for merging it without losing or overwriting a note.
 */
import type { Note } from '~/types/note'
import type { AppSettings, ColorScheme, CopyFormat, SupportedLocale, WritingFont } from '~/types/settings'

export interface NoteBackup {
  app: 'note.box'
  version: 1
  exportedAt: string
  notes: Note[]
  settings?: AppSettings
}

export interface ParsedBackup {
  notes: Note[]
  settings: Partial<AppSettings>
  leftOut: number
  leftOutIds: Set<string>
}

export interface MergeResult {
  notes: Note[]
  /** Incoming id of every note now present, added or already there. */
  acknowledged: string[]
  added: number
}

const ALLOWED_SETTINGS = {
  font: ['inter', 'google-sans-flex', 'vollkorn', 'source-serif-4', 'cascadia-code', 'inconsolata', 'lexend'] satisfies WritingFont[],
  colorScheme: ['light', 'dark'] satisfies ColorScheme[],
  locale: ['en', 'es', 'fr', 'de', 'pt', 'zh', 'ja', 'ko', 'ar'] satisfies SupportedLocale[],
  copyFormat: ['html', 'markdown'] satisfies CopyFormat[],
}

/** Wrap notes as they are stored: validation happens on the reading side. */
export function createBackup(notes: unknown[], settings?: unknown): NoteBackup {
  return {
    app: 'note.box',
    version: 1,
    exportedAt: new Date().toISOString(),
    notes: notes as Note[],
    ...(isObject(settings) && { settings: settings as unknown as AppSettings }),
  }
}

/** A backup as a file named after the day it was made. */
export function backupFile(backup: NoteBackup): File {
  const name = `note-box-backup-${backup.exportedAt.slice(0, 10)}.json`
  return new File([JSON.stringify(backup)], name, { type: 'application/json' })
}

/**
 * Validate untrusted data. Null if it is not a backup at all; an invalid note is
 * only left out and counted, so it cannot block the others.
 */
export function parseBackup(value: unknown): ParsedBackup | null {
  if (!isObject(value) || value.app !== 'note.box' || value.version !== 1 || !Array.isArray(value.notes)) return null

  const parsed: ParsedBackup = { notes: [], settings: parseSettings(value.settings), leftOut: 0, leftOutIds: new Set() }
  for (const candidate of value.notes) {
    const note = parseNote(candidate)
    if (note) {
      parsed.notes.push(note)
      continue
    }
    parsed.leftOut++
    if (isObject(candidate) && typeof candidate.id === 'string') parsed.leftOutIds.add(candidate.id)
  }
  return parsed
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isDate(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

/** Copy the known fields only; `content` is left whole for the editor schema to filter. */
function parseNote(value: unknown): Note | null {
  if (!isObject(value)) return null
  const { id, slug, title, content, createdAt, updatedAt } = value
  if (typeof id !== 'string' || !id || typeof slug !== 'string' || typeof title !== 'string') return null
  if (!isObject(content) || content.type !== 'doc' || !isDate(createdAt) || !isDate(updatedAt)) return null
  return { id, slug, title, content, createdAt, updatedAt }
}

/** Keep only the known settings whose value is allowed. */
export function parseSettings(value: unknown): Partial<AppSettings> {
  if (!isObject(value)) return {}
  const known = Object.entries(ALLOWED_SETTINGS)
    .filter(([key, allowed]) => (allowed as unknown[]).includes(value[key]))
    .map(([key]) => [key, value[key]])
  return Object.fromEntries(known)
}

/** Deep equality of JSON values, whatever the key order. */
function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false

  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.hasOwn(b, key)
      && isSame((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
}

function hasSameText(a: Note, b: Note): boolean {
  return a.title === b.title && isSame(a.content, b.content)
}

/**
 * Add the incoming notes to the existing ones, which are never changed. A clash
 * of ids with different text keeps both. Merging the same notes again adds
 * nothing, which is also how a save is verified. `updatedAt` is not consulted:
 * content edits do not bump it.
 */
export function mergeNotes(existing: Note[], incoming: Note[]): MergeResult {
  const result: MergeResult = { notes: [...existing], acknowledged: [], added: 0 }

  for (const note of incoming) {
    result.acknowledged.push(note.id)
    const holder = result.notes.find(n => n.id === note.id)
    const isStored = holder && (hasSameText(holder, note)
      || result.notes.some(n => n.createdAt === note.createdAt && hasSameText(n, note)))
    if (isStored) continue

    const slug = uniqueSlug(note.title, new Set(result.notes.map(n => n.slug)))
    result.notes.push({ ...note, slug, id: holder ? generateId() : note.id })
    result.added++
  }
  return result
}
