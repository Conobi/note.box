import { readFile } from 'node:fs/promises'
import { expect, test } from '@nuxt/test-utils/playwright'
import type { BrowserContext, Page } from '@playwright/test'

/**
 * Both real origins, served by the local test server, so popups, postMessage and
 * storage partitioning are the browser's own. The resolver rule is a second
 * barrier: a request that escaped the routes could still not reach the real sites.
 */
const OLD = 'https://note.box'
const NEW = 'https://notes.cono.bi'
const EVIL = 'https://evil.example'
const NOTES = 'note.box:notes'
const SETTINGS = 'note.box:settings'
const BEFORE = new Date('2026-12-30T12:00:00Z')
const AFTER = new Date('2027-01-06T00:00:00Z')

test.use({
  launchOptions: {
    args: ['--host-resolver-rules=MAP note.box ~NOTFOUND, MAP notes.cono.bi ~NOTFOUND, MAP evil.example ~NOTFOUND'],
  },
})

test.beforeEach(async ({ context, baseURL }) => {
  await context.clock.install({ time: BEFORE })
  await context.route(/^https:\/\/(note\.box|notes\.cono\.bi|evil\.example)\//, async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/__blank' || url.origin === EVIL) {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' })
    }
    try {
      const local = new URL(url.pathname + url.search, baseURL)
      await route.fulfill({ response: await route.fetch({ url: local.href }) })
    }
    catch {
      // Already handled when the page closed under the request.
      await route.abort().catch(() => {})
    }
  })
})

function note(id: string, title = id, body = `Body of ${title}`) {
  return {
    id,
    slug: id,
    title,
    content: {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: title }] },
        { type: 'paragraph', content: [{ type: 'text', text: body }] },
      ],
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }
}

/** Fill one origin's storage from a page where the app does not run. */
async function seed(context: BrowserContext, origin: string, values: Record<string, unknown>) {
  const page = await context.newPage()
  await page.goto(`${origin}/__blank`)
  await page.evaluate((entries) => {
    for (const [key, value] of entries) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
  }, Object.entries(values))
  await page.close()
}

async function stored(context: BrowserContext, origin: string, key = NOTES) {
  const page = await context.newPage()
  await page.goto(`${origin}/__blank`)
  const raw = await page.evaluate(k => localStorage.getItem(k), key)
  await page.close()
  return raw === null ? null : JSON.parse(raw)
}

const titles = async (context: BrowserContext, origin: string) =>
  ((await stored(context, origin)) ?? []).map((n: { title: string }) => n.title).sort()

const moveButton = (page: Page) => page.getByRole('button', { name: 'Move my notes' })
const backupButton = (page: Page) => page.getByRole('button', { name: 'Download a backup' })

async function move(page: Page) {
  const popup = page.waitForEvent('popup')
  await moveButton(page).click()
  return popup
}

test('moves notes and settings, then removes the old copy', async ({ context, page }) => {
  const blank = { ...note('blank', ''), content: { type: 'doc', content: [{ type: 'paragraph' }] } }
  await seed(context, OLD, { [NOTES]: [note('a'), note('b'), blank], [SETTINGS]: { font: 'lexend', colorScheme: 'dark', locale: 'en' } })
  await page.goto(OLD)
  await expect(page.getByText('Notes to move: 2')).toBeVisible()
  await expect(page.getByText('Move them before January 5, 2027.')).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('.tiptap')).toHaveCount(0)

  const popup = await move(page)
  await expect(popup.getByText('Notes moved: 2').first()).toBeVisible()
  await expect(popup).toHaveURL(/notes\.cono\.bi\/notes\//)
  await expect(popup.locator('.font-lexend')).toBeVisible()
  await expect(popup.locator('.tiptap')).toContainText('Body of')
  expect(await popup.evaluate(() => window.opener)).toBeNull()

  await expect(page.getByText('Your notes are now at notes.cono.bi.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open notes.cono.bi' })).toHaveAttribute('href', NEW)
  expect(await stored(context, OLD)).toBeNull()
  expect(await stored(context, OLD, SETTINGS)).toBeNull()
  expect(await titles(context, NEW)).toEqual(['a', 'b'])
})

test('sends a reader with nothing to move to the new address', async ({ page }) => {
  await page.goto(OLD)
  await page.waitForURL(`${NEW}/**`)
  await expect(page.locator('.tiptap')).toBeVisible()
})

test('merges with the notes already there and keeps both sides of a clash', async ({ context, page }) => {
  await seed(context, NEW, { [NOTES]: [note('a', 'a', 'new side'), note('c')] })
  await seed(context, OLD, { [NOTES]: [note('a', 'a', 'old side'), note('b')] })
  await page.goto(OLD)
  const popup = await move(page)
  await expect(popup.getByText('Notes moved: 2').first()).toBeVisible()
  await expect(page.getByText('Your notes are now at notes.cono.bi.')).toBeVisible()

  const notes = await stored(context, NEW)
  expect(notes.map((n: { content: unknown }) => JSON.stringify(n.content)).join()).toContain('old side')
  expect(JSON.stringify(notes[0])).toContain('new side')
  expect(await titles(context, NEW)).toEqual(['a', 'a', 'b', 'c'])
})

test('deletes nothing when the new address cannot save', async ({ context, page }) => {
  await context.addInitScript(([origin, key]) => {
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (name: string, value: string) {
      if (location.origin === origin && name === key && value.includes('Body of')) {
        throw new DOMException('full', 'QuotaExceededError')
      }
      setItem.call(this, name, value)
    }
  }, [NEW, NOTES] as const)
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await page.goto(OLD)
  const popup = await move(page)

  await expect(popup.getByText('Your notes could not be saved here.')).toBeVisible()
  await expect(popup.getByRole('link', { name: 'Open your notes' })).toBeVisible()
  await expect(page.getByText('notes.cono.bi could not save your notes. Nothing was deleted.')).toBeVisible()
  await expect(moveButton(page)).toBeEnabled()
  await expect(backupButton(page)).toBeEnabled()
  expect(await titles(context, OLD)).toEqual(['a'])
  expect(await stored(context, NEW)).toBeNull()
})

test('keeps a note edited in another tab during the move, and says so', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: [note('a'), note('b')] })
  await page.goto(OLD)
  const other = await context.newPage()
  await other.goto(`${OLD}/__blank`)
  // The edit lands after the notes are sent and before the answer comes back.
  await context.addInitScript((origin) => {
    if (location.origin === origin && location.pathname === '/move') {
      const real = window.setTimeout
      window.setTimeout = ((handler: () => void, delay?: number) => real(handler, delay === 1000 ? 3000 : delay)) as typeof window.setTimeout
    }
  }, NEW)
  const popup = await move(page)
  await expect.poll(() => popup.evaluate(k => localStorage.getItem(k), NOTES)).toContain('Body of a')
  await other.evaluate(([key, value]) => localStorage.setItem(key, value), [NOTES, JSON.stringify([note('a', 'a', 'edited'), note('b')])] as const)

  await expect(page.getByText('Some notes are still here.')).toBeVisible()
  await expect(page.getByText('Notes to move: 1')).toBeVisible()
  expect(await titles(context, OLD)).toEqual(['a'])
})

test('ignores a confirmation from a third origin', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await context.addInitScript(() => { window.open = () => window })
  await page.goto(OLD)
  await moveButton(page).click()
  await page.evaluate((src) => {
    const frame = document.createElement('iframe')
    frame.src = src
    document.body.append(frame)
  }, `${EVIL}/`)
  await expect.poll(() => page.frames().some(f => f.url().startsWith(EVIL))).toBe(true)
  const frame = page.frames().find(f => f.url().startsWith(EVIL))!
  await frame.evaluate(() => {
    parent.postMessage({ type: 'note.box:move:ready' }, '*')
    parent.postMessage({ type: 'note.box:move:saved', ids: ['a'] }, '*')
  })
  await page.waitForTimeout(1000)
  await expect(page.getByText('Notes to move: 1')).toBeVisible()
  expect(await titles(context, OLD)).toEqual(['a'])
})

/** Open /move from a page under the test's control, which plays the other side by hand. */
async function openReceiver(context: BrowserContext, openerOrigin: string) {
  const opener = await context.newPage()
  await opener.goto(`${openerOrigin}/__blank`)
  const popup = opener.waitForEvent('popup')
  await opener.evaluate((url) => {
    (window as unknown as { child: Window }).child = window.open(url)!
  }, `${NEW}/move`)
  const receiver = await popup
  await expect(receiver.getByText('Receiving your notes')).toBeVisible()
  return { opener, receiver }
}

const send = (opener: Page, notes: unknown[]) => opener.evaluate(([notes, target]) => {
  const backup = { app: 'note.box', version: 1, exportedAt: new Date().toISOString(), notes }
  ;(window as unknown as { child: Window }).child.postMessage({ type: 'note.box:move:notes', backup }, target as string)
}, [notes, NEW] as const)

test('ignores notes from a third origin', async ({ context }) => {
  const { opener, receiver } = await openReceiver(context, EVIL)
  await send(opener, [note('evil')])
  await receiver.waitForTimeout(2000)
  expect(await receiver.evaluate(k => localStorage.getItem(k), NOTES)).toBeNull()
  await receiver.clock.runFor(31_000)
  await expect(receiver.getByText('No notes arrived.')).toBeVisible()
})

test('imports nothing after the deadline, even on a page already waiting', async ({ context }) => {
  const { opener, receiver } = await openReceiver(context, OLD)
  await context.clock.setSystemTime(AFTER)
  await send(opener, [note('late')])
  await receiver.waitForURL(url => url.pathname !== '/move')
  await receiver.waitForTimeout(2000)
  expect(await receiver.evaluate(k => localStorage.getItem(k), NOTES)).not.toContain('late')
})

test('leaves the move page at once after the deadline', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await page.goto(OLD)
  await expect(moveButton(page)).toBeVisible()
  await context.clock.setSystemTime(AFTER)
  const popup = await move(page)
  await popup.waitForURL(url => url.pathname !== '/move')
  await popup.waitForTimeout(2000)
  expect(await titles(context, OLD)).toEqual(['a'])
  expect(await popup.evaluate(k => localStorage.getItem(k), NOTES)).not.toContain('Body of a')

  await page.reload()
  await expect(backupButton(page)).toBeVisible()
  await expect(moveButton(page)).toHaveCount(0)
})

test('does not receive without an opener', async ({ page }) => {
  await page.goto(`${NEW}/move`)
  await expect(page).not.toHaveURL(/\/move/)
})

test('does not receive on any other address, such as a preview deployment', async ({ page, goto }) => {
  await goto('/', { waitUntil: 'hydration' })
  const popup = page.waitForEvent('popup')
  await page.evaluate(() => { window.open('/move') })
  await expect(await popup).not.toHaveURL(/\/move/)
})

test('points at the backup when the popup is blocked', async ({ context, page }) => {
  await context.addInitScript(() => { window.open = () => null })
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await page.goto(OLD)
  await moveButton(page).click()
  await expect(page.getByText('Your browser blocked the new window.')).toBeVisible()
  await expect(backupButton(page)).toBeEnabled()
})

test('carries notes over by backup file and Settings', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: [note('a'), note('b')] })
  await page.goto(OLD)
  const download = page.waitForEvent('download')
  await backupButton(page).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('note-box-backup-2026-12-30.json')
  const path = await file.path()
  expect(JSON.parse(await readFile(path, 'utf8')).notes).toHaveLength(2)
  expect(await titles(context, OLD)).toEqual(['a', 'b'])

  const target = await context.newPage()
  await target.goto(NEW)
  await expect(target.locator('.tiptap')).toBeVisible()
  await target.locator('aside').getByRole('button', { name: 'Settings' }).click({ force: true })
  const chooser = target.waitForEvent('filechooser')
  await target.getByRole('dialog').getByRole('button', { name: 'Import a backup' }).click()
  await (await chooser).setFiles(path)
  await expect(target.getByText('Notes added: 2').first()).toBeVisible()
  await expect(target.locator('aside').getByText('a', { exact: true })).toBeVisible()

  await target.getByRole('dialog').locator('input[type=file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('nope') })
  await expect(target.getByText('This file is not a note.box backup.').first()).toBeVisible()

  // Notes imported through Settings are still saved after later edits and a reload.
  await target.keyboard.press('Escape')
  await target.locator('aside').getByRole('button', { name: 'New note' }).click({ force: true })
  await expect.poll(async () => (await stored(context, NEW)).length).toBe(4)
})

test('keeps saving on the new address after a move', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await page.goto(OLD)
  const popup = await move(page)
  await expect(popup).toHaveURL(/notes\.cono\.bi\/notes\//)
  await popup.locator('aside').getByRole('button', { name: 'New note' }).click({ force: true })
  await expect.poll(async () => (await stored(context, NEW)).length).toBe(2)
})

test('lands on a moved note, not on a newer blank one already there', async ({ context, page }) => {
  const newer = '2026-12-01T00:00:00.000Z'
  const blank = { ...note('blank', ''), content: { type: 'doc', content: [{ type: 'paragraph' }] }, createdAt: newer, updatedAt: newer }
  await page.setViewportSize({ width: 390, height: 844 })
  await seed(context, NEW, { [NOTES]: [blank] })
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await page.goto(OLD)
  const popup = await move(page)
  await expect(popup).toHaveURL(`${NEW}/notes/a`)
  await expect(popup.locator('.tiptap')).toContainText('Body of a')
  expect((await stored(context, NEW)).map((n: { id: string }) => n.id)).toEqual(['blank', 'a'])
})

test('writes nothing on the new address before the notes arrive', async ({ context }) => {
  // Spaced out so that any rewrite, even of the same notes, would show.
  const raw = JSON.stringify([note('mine')], null, 2)
  await seed(context, NEW, { [NOTES]: raw })
  const { receiver } = await openReceiver(context, OLD)
  await receiver.waitForTimeout(1500)
  expect(await receiver.evaluate(k => localStorage.getItem(k), NOTES)).toBe(raw)
})

test('shows the notice on an unknown path too', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await page.goto(`${OLD}/no/such/page`)
  await expect(moveButton(page)).toBeVisible()
  const popup = await move(page)
  await expect(popup.getByText('Notes moved: 1').first()).toBeVisible()
  await expect(page.getByText('Your notes are now at notes.cono.bi.')).toBeVisible()
})

test('offers only a backup in an iOS home screen app', async ({ context, page }) => {
  await context.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }))
  await seed(context, OLD, { [NOTES]: [note('a')] })
  await page.goto(OLD)
  await expect(backupButton(page)).toBeVisible()
  await expect(page.getByText('import it in Settings on notes.cono.bi')).toBeVisible()
  await expect(moveButton(page)).toHaveCount(0)
})

test('neither redirects nor deletes when the old storage is unreadable', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: '{broken' })
  await page.goto(OLD)
  await expect(page.getByText('Your notes could not be read.')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download the raw data' }).click()
  expect(await readFile(await (await download).path(), 'utf8')).toBe('{broken')
  await expect(page).toHaveURL(`${OLD}/`)
  const probe = await context.newPage()
  await probe.goto(`${OLD}/__blank`)
  expect(await probe.evaluate(k => localStorage.getItem(k), NOTES)).toBe('{broken')
})

test('writes the notice right to left in Arabic', async ({ context, page }) => {
  await seed(context, OLD, { [NOTES]: [note('a')], [SETTINGS]: { font: 'inter', colorScheme: 'light', locale: 'ar' } })
  await page.goto(OLD)
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
})
