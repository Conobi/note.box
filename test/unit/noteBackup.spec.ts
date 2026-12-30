import { describe, expect, it } from 'vitest'
import { createBackup, mergeNotes, parseBackup } from '~/utils/noteBackup'
import type { Note } from '~/types/note'

function note(id: string, over: Partial<Note> = {}): Note {
  return {
    id,
    slug: `${id}-slug`,
    title: id,
    content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: id }] }] },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    ...over,
  }
}

const backup = (notes: unknown, extra: Record<string, unknown> = {}) =>
  ({ app: 'note.box', version: 1, exportedAt: '2026-12-30T00:00:00.000Z', notes, ...extra })

describe('createBackup', () => {
  it('round-trips through parseBackup', () => {
    const parsed = parseBackup(JSON.parse(JSON.stringify(createBackup([note('a')], { font: 'lexend', colorScheme: 'dark' }))))
    expect(parsed).toMatchObject({ notes: [note('a')], leftOut: 0, settings: { font: 'lexend', colorScheme: 'dark' } })
  })
})

describe('parseBackup', () => {
  it.each([
    ['null', null],
    ['a string', 'note.box'],
    ['an array', []],
    ['another app', { ...backup([]), app: 'other' }],
    ['another version', { ...backup([]), version: 2 }],
    ['a string version', { ...backup([]), version: '1' }],
    ['non-array notes', backup({ 0: note('a') })],
  ])('rejects %s', (_, value) => {
    expect(parseBackup(value)).toBeNull()
  })

  it.each([
    ['null', null],
    ['an empty id', note('')],
    ['a numeric id', { ...note('a'), id: 1 }],
    ['a huge non-string title', { ...note('a'), title: Array.from({ length: 10_000 }) }],
    ['no slug', { ...note('a'), slug: undefined }],
    ['no content', { ...note('a'), content: undefined }],
    ['string content', { ...note('a'), content: '<img onerror=alert(1)>' }],
    ['non-doc content', { ...note('a'), content: { type: 'paragraph' } }],
    ['an invalid createdAt', { ...note('a'), createdAt: 'yesterday' }],
    ['a numeric updatedAt', { ...note('a'), updatedAt: 5 }],
  ])('leaves out a note with %s and keeps the others', (_, bad) => {
    const parsed = parseBackup(backup([bad, note('good')]))!
    expect(parsed.notes).toEqual([note('good')])
    expect(parsed.leftOut).toBe(1)
  })

  it('reports the ids of the notes left out', () => {
    const parsed = parseBackup(backup([{ ...note('a'), title: 1 }]))!
    expect([...parsed.leftOutIds]).toEqual(['a'])
  })

  it('copies only the known note fields', () => {
    const hostile = JSON.parse(`{"__proto__":{"polluted":true},"constructor":"x","extra":1,${JSON.stringify(note('a')).slice(1)}`)
    const [parsed] = parseBackup(backup([hostile]))!.notes
    expect(Object.keys(parsed!).sort()).toEqual(['content', 'createdAt', 'id', 'slug', 'title', 'updatedAt'])
    expect(Object.getPrototypeOf(parsed)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('does not take note fields from a __proto__ key', () => {
    const hostile = JSON.parse(`{"__proto__":${JSON.stringify(note('a'))}}`)
    expect(parseBackup(backup([hostile]))!.notes).toEqual([])
  })

  it('keeps only allowed setting values', () => {
    const settings = JSON.parse('{"font":"comic","colorScheme":"dark","locale":"xx","copyFormat":"markdown","__proto__":{"a":1},"other":1}')
    expect(parseBackup(backup([], { settings }))!.settings).toEqual({ colorScheme: 'dark', copyFormat: 'markdown' })
  })

  it.each([null, 'dark', 5, []])('ignores settings %j', (settings) => {
    expect(parseBackup(backup([], { settings }))!.settings).toEqual({})
  })
})

describe('mergeNotes', () => {
  it('adds an unknown id, keeping its dates and regenerating its slug', () => {
    const result = mergeNotes([], [note('a', { title: 'Hello World' })])
    expect(result.notes).toEqual([note('a', { title: 'Hello World', slug: 'hello-world' })])
    expect(result).toMatchObject({ acknowledged: ['a'], added: 1 })
  })

  it('skips the same id with the same title and content, whatever the key order', () => {
    const reordered = note('a', { content: { content: [{ content: [{ text: 'a', type: 'text' }], type: 'paragraph' }], type: 'doc' } })
    const result = mergeNotes([note('a')], [reordered])
    expect(result).toMatchObject({ notes: [note('a')], acknowledged: ['a'], added: 0 })
  })

  it.each([
    ['content', { content: { type: 'doc', content: [] } }],
    ['title', { title: 'other' }],
  ])('keeps both when the %s differs under the same id', (_, change) => {
    const result = mergeNotes([note('a')], [note('a', change)])
    expect(result.notes[0]).toEqual(note('a'))
    expect(result.notes).toHaveLength(2)
    expect(result.notes[1]!.id).not.toBe('a')
    expect(result.notes[1]).toMatchObject(change)
    expect(result).toMatchObject({ acknowledged: ['a'], added: 1 })
  })

  it('adds no second copy when a conflicting backup is imported again', () => {
    const incoming = [note('a', { title: 'other' })]
    const once = mergeNotes([note('a')], incoming)
    const twice = mergeNotes(once.notes, incoming)
    expect(twice).toMatchObject({ notes: once.notes, acknowledged: ['a'], added: 0 })
  })

  it('handles duplicate ids inside one backup', () => {
    const result = mergeNotes([], [note('a'), note('a'), note('a', { title: 'other' })])
    expect(result.added).toBe(2)
    expect(new Set(result.notes.map(n => n.id)).size).toBe(2)
    expect(result.acknowledged).toEqual(['a', 'a', 'a'])
  })

  it('makes colliding slugs unique', () => {
    const result = mergeNotes([note('x', { slug: 'same' })], [note('a', { title: 'Same' }), note('b', { title: 'Same' })])
    expect(result.notes.map(n => n.slug)).toEqual(['same', 'same-2', 'same-3'])
  })

  it('does not mutate its inputs', () => {
    const existing = [note('a')]
    const incoming = [note('a', { title: 'other' }), note('b')]
    const copies = structuredClone([existing, incoming])
    mergeNotes(existing, incoming)
    expect([existing, incoming]).toEqual(copies)
  })
})
