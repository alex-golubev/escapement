import { expect } from '@playwright/test'
import { reload, test } from './page'

test('a project is made, named and deleted from the list', async ({ page }) => {
  await page.goto('/')
  const empty = page.getByText('No projects in this browser yet.')
  await expect(empty).toBeVisible()
  await page.getByRole('button', { name: 'New project', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add a track', exact: true })).toBeVisible()
  await page.goBack()

  await page.getByRole('link', { name: /^Untitled/ }).focus()
  await page.keyboard.press('F2')
  const field = page.getByRole('textbox', { name: 'Name' })
  await expect(field).toBeFocused()
  // The name is chosen as the field opens: what is typed takes its place.
  await page.keyboard.type('Night drive')
  await field.press('Enter')
  const renamed = page.getByRole('link', { name: /^Night drive/ })
  await expect(renamed).toBeFocused()
  await reload(page)

  await renamed.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Delete…' }).click()
  await page
    .getByRole('alertdialog', { name: 'Delete “Night drive”?' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click()
  await expect(empty).toBeVisible()
  await reload(page)
  await expect(empty).toBeVisible()
})
