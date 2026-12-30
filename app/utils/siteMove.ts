/**
 * The move from note.box to notes.cono.bi: addresses, messages between the two,
 * and the rules for reading and deleting what is left on the old one.
 */
import type { NoteBackup } from '~/utils/noteBackup'

export const OLD_ORIGIN = 'https://note.box'
export const NEW_ORIGIN = 'https://notes.cono.bi'
export const MOVE_DEADLINE = '2027-01-05T23:59:59Z'

export const NOTES_KEY = 'note.box:notes'
export const SETTINGS_KEY = 'note.box:settings'

export const MOVE_READY = 'note.box:move:ready'
export const MOVE_NOTES = 'note.box:move:notes'
export const MOVE_SAVED = 'note.box:move:saved'
export const MOVE_FAILED = 'note.box:move:failed'

export type MoveMessage =
  | { type: typeof MOVE_READY }
  | { type: typeof MOVE_NOTES, backup: NoteBackup }
  | { type: typeof MOVE_SAVED, ids: string[] }
  | { type: typeof MOVE_FAILED, reason: 'invalid' | 'storage' }

export type StoredNotes =
  | { readable: true, notes: unknown[] }
  | { readable: false, raw: string }

/** Once the old domain can change hands, nothing it sends may be trusted. Relies on the device clock. */
export function isPastDeadline(now = Date.now()): boolean {
  return now > Date.parse(MOVE_DEADLINE)
}

/** True only for a note that certainly holds nothing: anything unexpected counts as content. */
export function isBlankNote(note: unknown): boolean {
  const { title, content } = (note ?? {}) as { title?: unknown, content?: unknown }
  return title === '' && (content as { type?: unknown } | undefined)?.type === 'doc' && isBlankNode(content)
}

function isBlankNode(node: unknown): boolean {
  const { type, content = [] } = (node ?? {}) as { type?: unknown, content?: unknown }
  return ['doc', 'heading', 'paragraph'].includes(type as string)
    && Array.isArray(content)
    && content.every(isBlankNode)
}

function parseArray(raw: string): unknown[] | null {
  try {
    const value: unknown = JSON.parse(raw)
    return Array.isArray(value) ? value : null
  }
  catch {
    return null
  }
}

/** Non-blank notes straight from storage, never from a ref that may hold pending or stale data. */
export function readStoredNotes(): StoredNotes {
  const raw = localStorage.getItem(NOTES_KEY)
  if (raw === null) return { readable: true, notes: [] }

  const notes = parseArray(raw)
  return notes
    ? { readable: true, notes: notes.filter(note => !isBlankNote(note)) }
    : { readable: false, raw }
}

/**
 * Delete the notes the new address has stored: acknowledged by id AND still
 * exactly as sent (`sent` holds their JSON). Blank notes go too, and both keys
 * once no note remains. False means storage was unreadable and left alone.
 */
export function removeMoved(sent: Set<string>, ids: Set<string>): boolean {
  const raw = localStorage.getItem(NOTES_KEY)
  const notes = raw === null ? [] : parseArray(raw)
  if (!notes) return false

  const remaining = notes.filter((note) => {
    if (isBlankNote(note)) return false
    const id = (note as { id?: string } | null)?.id
    return !(id !== undefined && ids.has(id) && sent.has(JSON.stringify(note)))
  })

  if (remaining.length) {
    localStorage.setItem(NOTES_KEY, JSON.stringify(remaining))
  }
  else {
    localStorage.removeItem(NOTES_KEY)
    localStorage.removeItem(SETTINGS_KEY)
  }
  return true
}

/** Stored settings as parsed, unvalidated. Undefined when absent or unreadable. */
export function readStoredSettings(): unknown {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '') as unknown
  }
  catch {
    return undefined
  }
}
