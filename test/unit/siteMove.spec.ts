import { beforeEach, describe, expect, it } from 'vitest'
import { isBlankNote, isPastDeadline, readStoredNotes, removeMoved, MOVE_DEADLINE, NOTES_KEY, SETTINGS_KEY } from '~/utils/siteMove'

const doc = (...content: unknown[]) => ({ type: 'doc', content })
const heading = (text?: string) => ({ type: 'heading', attrs: { level: 1 }, content: text ? [{ type: 'text', text }] : undefined })

function note(id: string, text = 'body') {
  return {
    id,
    slug: id,
    title: id,
    content: doc(heading(id), { type: 'paragraph', content: [{ type: 'text', text }] }),
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

const blank = { ...note('blank'), title: '', content: doc(heading(), { type: 'paragraph' }) }

const store = (value: unknown) => localStorage.setItem(NOTES_KEY, JSON.stringify(value))
const stored = () => JSON.parse(localStorage.getItem(NOTES_KEY)!)

describe('isPastDeadline', () => {
  it('is false up to the deadline and true after it', () => {
    const deadline = Date.parse(MOVE_DEADLINE)
    expect(isPastDeadline(deadline)).toBe(false)
    expect(isPastDeadline(deadline + 1)).toBe(true)
  })
})

describe('isBlankNote', () => {
  it('accepts empty headings and paragraphs', () => {
    expect(isBlankNote(blank)).toBe(true)
    expect(isBlankNote({ title: '', content: { type: 'doc' } })).toBe(true)
  })

  it.each([
    ['a title', { ...blank, title: 'x' }],
    ['text', { ...blank, content: doc(heading(), { type: 'paragraph', content: [{ type: 'text', text: ' ' }] }) }],
    ['a divider', { ...blank, content: doc({ type: 'horizontalRule' }) }],
    ['an empty table', { ...blank, content: doc({ type: 'table', content: [] }) }],
    ['a line break', { ...blank, content: doc({ type: 'paragraph', content: [{ type: 'hardBreak' }] }) }],
    ['no content', { title: '' }],
    ['a non-array content', { title: '', content: { type: 'doc', content: 'text' } }],
    ['not an object', null],
  ])('keeps a note with %s', (_, value) => {
    expect(isBlankNote(value)).toBe(false)
  })
})

describe('readStoredNotes', () => {
  beforeEach(() => localStorage.clear())

  it('reads nothing as no notes', () => {
    expect(readStoredNotes()).toEqual({ readable: true, notes: [] })
  })

  it('leaves blank notes out', () => {
    store([blank, note('a')])
    expect(readStoredNotes()).toEqual({ readable: true, notes: [note('a')] })
  })

  it.each(['not json', '{"a":1}', '"text"', ''])('reports %j as unreadable', (raw) => {
    localStorage.setItem(NOTES_KEY, raw)
    expect(readStoredNotes()).toEqual({ readable: false, raw })
  })
})

describe('removeMoved', () => {
  beforeEach(() => localStorage.clear())

  const sentAs = (...notes: unknown[]) => new Set(notes.map(n => JSON.stringify(n)))

  it('removes both keys when everything sent was acknowledged', () => {
    store([note('a'), blank])
    localStorage.setItem(SETTINGS_KEY, '{}')
    expect(removeMoved(sentAs(note('a')), new Set(['a']))).toBe(true)
    expect(localStorage.getItem(NOTES_KEY)).toBeNull()
    expect(localStorage.getItem(SETTINGS_KEY)).toBeNull()
  })

  it('keeps a note edited after it was sent', () => {
    store([note('a', 'edited'), note('b')])
    removeMoved(sentAs(note('a'), note('b')), new Set(['a', 'b']))
    expect(stored()).toEqual([note('a', 'edited')])
  })

  it('keeps a note that was not acknowledged, and one written since', () => {
    store([note('a'), note('b'), note('new')])
    removeMoved(sentAs(note('a'), note('b')), new Set(['a']))
    expect(stored()).toEqual([note('b'), note('new')])
  })

  it('keeps the settings while a note remains', () => {
    store([note('a')])
    localStorage.setItem(SETTINGS_KEY, '{}')
    removeMoved(sentAs(), new Set())
    expect(localStorage.getItem(SETTINGS_KEY)).toBe('{}')
  })

  it('touches nothing when storage is unreadable', () => {
    localStorage.setItem(NOTES_KEY, 'broken')
    expect(removeMoved(sentAs(), new Set(['a']))).toBe(false)
    expect(localStorage.getItem(NOTES_KEY)).toBe('broken')
  })
})
