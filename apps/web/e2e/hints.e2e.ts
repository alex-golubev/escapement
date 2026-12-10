import { expect, type Page } from '@playwright/test'
import { newProject, test } from './page'

const idle = 'Point at a control: this line says what it is and whose it is'
const play = 'Play from where it stands: only for you, each tab listens on its own'
const pause = 'Pause: it stops where it is, only for you; the other tabs play on'
const stop = 'Stop: back to the start; only for you, the other tabs play on'

/** A new project's page with its sound started: the transport's hints are its own, not the wait's. */
const started = async (page: Page) => {
  await page.goto('/')
  await newProject(page)
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('')
}

test('the hint line tells of what the pointer is on, anew as its hint changes; past the controls, of nothing', async ({
  page
}) => {
  await started(page)
  const line = page.getByRole('contentinfo')
  await expect(line).toHaveText(idle)
  const button = page.getByRole('button', { name: 'Play' })
  await button.hover()
  await expect(line).toHaveText(play)
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(line).toHaveText(pause)
  // Play keeps the focus of the click, which the page doesn't show.
  await page.getByRole('region', { name: 'Arrangement', exact: true }).hover()
  await expect(line).toHaveText(idle)
  await page.getByRole('spinbutton', { name: 'Tempo' }).click()
  await expect(line).toHaveText(/^Tempo 120\.00 BPM: /)
  await page.getByRole('button', { name: 'Stop' }).hover()
  await expect(line).toHaveText(stop)
  // A key turns the tempo the click gave the focus to, and shows that focus: the line tells of it again.
  await page.keyboard.press('ArrowUp')
  await expect(line).toHaveText(/^Tempo 121\.00 BPM: /)
  await page.getByRole('region', { name: 'Arrangement', exact: true }).hover()
  await expect(line).toHaveText(/^Tempo 121\.00 BPM: /)
})

test('the hint line tells of the focus from the keyboard over where the pointer rests, until the pointer goes on', async ({
  page
}) => {
  await started(page)
  const line = page.getByRole('contentinfo')
  await page.getByRole('button', { name: 'Stop' }).hover()
  await expect(line).toHaveText(stop)
  const projects = page.getByRole('link', { name: 'Projects' })
  await page.keyboard.press('Tab')
  await expect(projects).toBeFocused()
  await expect(line).toHaveText('Projects: the list of projects in this browser')
  // The focus off the page: the pointer, which rests where it was.
  await page.keyboard.press('Shift+Tab')
  await expect(projects).not.toBeFocused()
  await expect(line).toHaveText(stop)
  await page.keyboard.press('Tab')
  const button = page.getByRole('button', { name: 'Play' })
  await button.focus()
  await expect(line).toHaveText(play)
  // Pressed from the keyboard, it tells as it plays.
  await page.keyboard.press('Enter')
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect(line).toHaveText(pause)
  await page.getByRole('spinbutton', { name: 'Tempo' }).hover()
  await expect(line).toHaveText(/^Tempo 120\.00 BPM: /)
})
