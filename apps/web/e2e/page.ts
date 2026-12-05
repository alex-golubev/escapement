import { test as base, expect, type Page } from '@playwright/test'
import type { PageFaults } from '../src/services/faults'

declare global {
  interface Window {
    /** On a page whose address asks for them. */
    readonly faults: PageFaults
  }
}

/**
 * Fails any test a tab of it throws or complains in, as it does, unless the complaint is one the test `expects`: the
 * test goes on, and the report says each, a timeout's included.
 */
export const test = base.extend<{ expects: RegExp; complaints: undefined }>({
  // None.
  expects: [/(?!)/, { option: true }],
  complaints: [
    async ({ context, page, expects }, use) => {
      const complains = (type: string, text: string) => /^(?:error|warning)$/.test(type) && text.search(expects) < 0
      const watch = (tab: Page) => {
        tab.on('pageerror', (error) => expect.soft(error.message, 'thrown on the page').toBeUndefined())
        tab.on('console', (message) =>
          expect.soft(complains(message.type(), message.text()), message.text()).toBe(false)
        )
      }
      watch(page)
      context.on('page', watch)
      await use(undefined)
    },
    { auto: true }
  ]
})

/** A new project, from the list of projects: its page drawn once its core is up. */
export const newProject = async (page: Page) => {
  await page.getByRole('button', { name: 'New project', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Arrangement', exact: true })).toBeVisible()
}

/** Once what the page wrote is in IndexedDB: a read of every store starts only after the writes before it end. */
const written = (page: Page) =>
  page.evaluate(async () => {
    const done = <A>(request: IDBRequest<A>) => {
      const answered = Promise.withResolvers<A>()
      request.onsuccess = () => answered.resolve(request.result)
      request.onerror = () => answered.reject(request.error)
      return answered.promise
    }
    const read = (db: IDBDatabase) => {
      const ended = Promise.withResolvers<void>()
      const transaction = db.transaction(Array.from(db.objectStoreNames), 'readonly')
      transaction.oncomplete = () => ended.resolve()
      transaction.onabort = () => ended.reject(transaction.error)
      return ended.promise
    }
    const opened = await Promise.all((await indexedDB.databases()).map(({ name = '' }) => done(indexedDB.open(name))))
    // One deleted meanwhile comes back empty, with nothing to read, and is closed too.
    await Promise.all(opened.filter((db) => db.objectStoreNames.length > 0).map(read)).finally(() =>
      opened.map((db) => db.close())
    )
  })

/** The page reloaded once what it wrote is in IndexedDB: a reload cuts short a write still going. */
export const reload = async (page: Page) => {
  await written(page)
  await page.reload()
}

/** The project's page opened anew with its faults, as `reload` does. */
export const withFaults = async (page: Page) => {
  await written(page)
  const address = new URL(page.url())
  address.searchParams.set('faults', '')
  await page.goto(address.href)
  await expect.poll(() => page.evaluate(() => 'faults' in window)).toBe(true)
}

/** Breaks the page as the fault does, once it has the faults. */
export const breaks = (page: Page, fault: keyof PageFaults) => page.evaluate((fault) => window.faults[fault](), fault)
