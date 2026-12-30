import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { useNoteImport } from '~/composables/useNoteImport'
import { useNotes } from '~/composables/useNotes'
import { _resetLocalStorage } from '~/composables/useLocalStorage'
import { createBackup } from '~/utils/noteBackup'
import { NOTES_KEY, SETTINGS_KEY } from '~/utils/siteMove'

const note = (id: string) => ({
  id,
  slug: id,
  title: id,
  content: { type: 'doc', content: [] },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
})

const titles = () => JSON.parse(localStorage.getItem(NOTES_KEY)!).map((n: { title: string }) => n.title)

async function run(value: unknown, duringWait: () => void = () => {}) {
  const pending = useNoteImport().importBackup(value)
  duringWait()
  await vi.advanceTimersByTimeAsync(5000)
  return pending
}

/** Write the notes as another tab would: storage changes, then this tab is told. */
function writeFromAnotherTab(notes: unknown[]) {
  const newValue = JSON.stringify(notes)
  localStorage.setItem(NOTES_KEY, newValue)
  window.dispatchEvent(new StorageEvent('storage', { key: NOTES_KEY, newValue }))
}

/** Make every write of the notes key fail as a full quota would, without replacing storage. */
function fillQuota() {
  const real = localStorage.setItem.bind(localStorage)
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key === NOTES_KEY) throw new DOMException('full', 'QuotaExceededError')
    real(key, value)
  })
}

describe('useNoteImport', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    _resetLocalStorage()
    localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('adds the notes to storage and to the shared list', async () => {
    localStorage.setItem(NOTES_KEY, JSON.stringify([note('mine')]))
    const { notes } = useNotes()
    const result = await run(createBackup([note('a')]))
    expect(result).toEqual({ ok: true, added: 1, notes: 1, leftOut: 0, acknowledged: ['a'] })
    expect(titles()).toEqual(['mine', 'a'])
    expect(notes.value).toHaveLength(2)
  })

  it('reports success only after the one second check', async () => {
    let done = false
    const pending = useNoteImport().importBackup(createBackup([note('a')])).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(999)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(done).toBe(true)
  })

  it('keeps a note this tab had not written yet', async () => {
    const { create } = useNotes()
    create()
    await nextTick()
    await run(createBackup([note('a')]))
    expect(titles()).toEqual(['', 'a'])
  })

  it('rejects something that is not a backup', async () => {
    expect(await run({ app: 'other' })).toEqual({ ok: false, reason: 'invalid' })
    expect(localStorage.getItem(NOTES_KEY)).toBeNull()
  })

  it('does not acknowledge an id shared with a note left out', async () => {
    const result = await run(createBackup([note('a'), { ...note('a'), title: 1 } as never]))
    expect(result).toMatchObject({ ok: true, leftOut: 1, acknowledged: [] })
  })

  it.each(['broken', '{}', ''])('writes nothing over unreadable storage %j', async (raw) => {
    localStorage.setItem(NOTES_KEY, raw)
    expect(await run(createBackup([note('a')]))).toEqual({ ok: false, reason: 'storage' })
    expect(localStorage.getItem(NOTES_KEY)).toBe(raw)
  })

  it('leaves the previous value when the quota is exceeded', async () => {
    const previous = JSON.stringify([note('mine')])
    localStorage.setItem(NOTES_KEY, previous)
    fillQuota()
    expect(await run(createBackup([note('a')]))).toEqual({ ok: false, reason: 'storage' })
    expect(localStorage.getItem(NOTES_KEY)).toBe(previous)
  })

  it('fails when a pending write of this tab cannot be saved', async () => {
    const { create, notes } = useNotes()
    create()
    await nextTick()
    fillQuota()
    expect(await run(createBackup([note('a')]))).toEqual({ ok: false, reason: 'storage' })
    expect(notes.value).toHaveLength(1)
  })

  it('repairs a stale write made during the wait', async () => {
    const result = await run(createBackup([note('a')]), () => writeFromAnotherTab([note('stale')]))
    expect(result).toMatchObject({ ok: true, added: 1 })
    expect(titles()).toEqual(['stale', 'a'])
  })

  it('gives up when the notes keep disappearing', async () => {
    const pending = useNoteImport().importBackup(createBackup([note('a')]))
    for (let i = 0; i < 3; i++) {
      writeFromAnotherTab([])
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(await pending).toEqual({ ok: false, reason: 'storage' })
  })

  it.each([
    ['none', null, 'lexend'],
    ['the defaults with a detected language', { font: 'inter', colorScheme: 'light', locale: 'fr' }, 'lexend'],
    ['a chosen font', { font: 'vollkorn', colorScheme: 'light' }, 'vollkorn'],
    ['a chosen copy format', { font: 'inter', colorScheme: 'light', copyFormat: 'markdown' }, 'inter'],
  ])('applies the settings only over %s', async (_, current, font) => {
    if (current) localStorage.setItem(SETTINGS_KEY, JSON.stringify(current))
    await run(createBackup([], { font: 'lexend', colorScheme: 'dark' }))
    await vi.advanceTimersByTimeAsync(500)
    const saved = localStorage.getItem(SETTINGS_KEY)
    expect(JSON.parse(saved!).font).toBe(font)
  })
})
