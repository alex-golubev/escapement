import { expect, type Locator, type Page } from '@playwright/test'
import { newProject, reload, test } from './page'

/** A new project's page with its sound started. */
const opened = async (page: Page) => {
  await page.goto('/')
  await newProject(page)
  await expect(page.getByRole('banner').getByRole('status')).toHaveText('')
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const arrangement = (page: Page) => page.getByRole('region', { name: 'Arrangement', exact: true })
const border = (page: Page) => page.getByRole('separator', { name: "Panel's height" })
const time = (page: Page) => page.getByRole('timer', { name: 'Time' })

const secondsOf = (text: string) => {
  const [, minutes = '', rest = ''] = /(\d+):(\d+\.\d+)$/.exec(text) ?? []
  return Number(minutes) * 60 + Number(rest)
}
const seconds = async (page: Page) => secondsOf((await time(page).textContent()) ?? '')

const height = (locator: Locator) => locator.evaluate((element) => element.getBoundingClientRect().height)

const atStart = async (page: Page) => {
  await expect(page.getByRole('timer', { name: 'Position' })).toHaveText('BAR001.01.000')
  await expect(time(page)).toHaveText('TIME00:00.000')
}

/** The time as it stands: once what was heard as it stopped is drawn, still 300 ms later, some 18 frames. */
const stands = async (page: Page) => {
  await page.waitForTimeout(300)
  const stood = (await time(page).textContent()) ?? ''
  await page.waitForTimeout(300)
  expect(await time(page).textContent()).toBe(stood)
  return stood
}

test('a new project stands at the start with nothing to undo, its panel empty in 44% of the room, all in the window', async ({
  page
}) => {
  await opened(page)
  await atStart(page)
  await expect(button(page, 'Play')).toHaveAttribute('aria-pressed', 'false')
  await Promise.all(['Undo', 'Redo', 'Record'].map((name) => expect(button(page, name)).toBeDisabled()))
  await expect(arrangement(page).getByText('01.01.00', { exact: true })).toBeVisible()
  const panel = page.getByRole('region', { name: 'Nothing chosen' })
  await expect(panel).toContainText("A track's devices and a clip's notes open here")
  await expect(border(page)).toHaveAttribute('aria-valuenow', '44')
  expect(Math.abs((await height(panel)) - 0.44 * (await height(page.getByRole('main'))))).toBeLessThanOrEqual(1)
  const viewport = page.viewportSize()
  expect(
    await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight
    }))
  ).toEqual(viewport)
  await expect(page.getByRole('contentinfo')).toBeInViewport({ ratio: 1 })
})

test('Play plays on from where it paused, To start goes back playing on, Stop stands at the start; none is undone', async ({
  page
}) => {
  await opened(page)
  const play = button(page, 'Play')
  await play.click()
  await expect(play).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => seconds(page)).toBeGreaterThan(0.3)
  await play.click()
  await expect(play).toHaveAttribute('aria-pressed', 'false')
  const paused = await stands(page)
  await play.click()
  await expect(time(page)).not.toHaveText(paused)
  const resumed = await seconds(page)
  expect(resumed).toBeGreaterThan(secondsOf(paused))

  // A new project loops its one bar, 2 s: back at its start of itself no sooner than a second on.
  await button(page, 'To start').click()
  await expect.poll(() => seconds(page), { timeout: 500 }).toBeLessThan(resumed)
  await expect(play).toHaveAttribute('aria-pressed', 'true')
  await expect(time(page)).not.toHaveText((await time(page).textContent()) ?? '')

  await button(page, 'Stop').click()
  await expect(play).toHaveAttribute('aria-pressed', 'false')
  await atStart(page)
  await expect(button(page, 'Undo')).toBeDisabled()
})

test('the DSP load is measured while it plays, until it is switched off; switched on, it is measured again', async ({
  page
}) => {
  // On 4 cores or fewer it isn't measured, and CI's runners have 4.
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 8 }))
  await opened(page)
  const load = button(page, 'DSP load')
  const measured = /\d\.\d%$/
  await expect(load).toHaveAttribute('aria-pressed', 'true')
  await expect(load).toHaveText(/—$/)
  await button(page, 'Play').click()
  await expect(load).toHaveText(measured)
  await load.click()
  await expect(load).toHaveAttribute('aria-pressed', 'false')
  await expect(load).toHaveText(/—$/)
  await load.click()
  await expect(load).toHaveText(measured)
  await button(page, 'Stop').click()
  await expect(load).toHaveText(/—$/)
})

test('the border dragged and the panel folded stay so as the page opens again; a double click puts the border back', async ({
  page
}) => {
  await opened(page)
  const grabbed = await border(page).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return { x: x + width / 2, y: y + height / 2 }
  })
  await page.mouse.move(grabbed.x, grabbed.y)
  await page.mouse.down()
  await page.mouse.move(grabbed.x, grabbed.y - 100, { steps: 5 })
  await page.mouse.up()
  await expect(border(page)).not.toHaveAttribute('aria-valuenow', '44')
  const dragged = (await border(page).getAttribute('aria-valuenow')) ?? ''
  expect(Number(dragged)).toBeGreaterThan(44)
  await reload(page)
  await expect(border(page)).toHaveAttribute('aria-valuenow', dragged)

  const unfolded = await height(arrangement(page))
  await button(page, 'Fold the panel').click()
  await expect(border(page)).toHaveAttribute('aria-valuetext', 'Folded')
  await expect(page.getByText("A track's devices and a clip's notes open here")).toBeHidden()
  expect(await height(arrangement(page))).toBeGreaterThan(unfolded)
  await reload(page)
  await expect(border(page)).toHaveAttribute('aria-valuetext', 'Folded')

  await button(page, 'Unfold the panel').click()
  await expect(border(page)).toHaveAttribute('aria-valuenow', dragged)
  await border(page).dblclick()
  await expect(border(page)).toHaveAttribute('aria-valuenow', '44')
})

test("two tabs of a project play each on its own; a change reaches the other tab, whose Undo doesn't take it back", async ({
  page
}) => {
  await opened(page)
  const other = await page.context().newPage()
  await other.goto(page.url())
  await expect(arrangement(other)).toBeVisible()
  await button(page, 'Play').click()
  await expect.poll(() => seconds(page)).toBeGreaterThan(0)
  await page.getByRole('spinbutton', { name: 'Tempo' }).press('ArrowUp')
  await expect(other.getByRole('spinbutton', { name: 'Tempo' })).toHaveAttribute('aria-valuetext', '121.00 BPM')
  await expect(button(page, 'Undo')).toBeEnabled()
  await expect(button(other, 'Undo')).toBeDisabled()
  await expect(button(other, 'Play')).toHaveAttribute('aria-pressed', 'false')
  await atStart(other)
})
