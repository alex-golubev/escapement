import { test as base, expect, type Page } from '@playwright/test'

/**
 * Fails any test the page throws or complains in, as it does: the test goes on, and the report says each, a timeout's
 * included.
 */
export const test = base.extend<{ complaints: undefined }>({
  complaints: [
    async ({ page }, use) => {
      page.on('pageerror', (error) => expect.soft(error.message, 'thrown on the page').toBeUndefined())
      page.on('console', (message) => expect.soft(message.type(), message.text()).not.toMatch(/^(?:error|warning)$/))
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

/**
 * The page reloaded once what it wrote is in IndexedDB: a reload cuts short a write still going, and a read of every
 * store starts only after the writes before it end.
 */
export const reload = async (page: Page) => {
  await page.evaluate(async () => {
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
      return ended.promise.finally(() => db.close())
    }
    const opened = await Promise.all((await indexedDB.databases()).map(({ name = '' }) => done(indexedDB.open(name))))
    await Promise.all(opened.filter((db) => db.objectStoreNames.length > 0).map(read))
  })
  await page.reload()
}
