import { expect, type Page } from '@playwright/test'
import type { PageFaults } from '../src/services/faults'
import { breaks, newProject, test, withFaults } from './page'

/** The failure the page logs, by its error. */
const failure = (error: string) => `level=ERROR .*cause="${error}: `

/** What else a fault makes the page log, each as it should. */
const lostStream = 'message="The engine lost the command stream"'
const reopened = 'message="The page reopened after its audio thread hung: '
const notSaved = 'message="The browser refused to save the project"'

/** A test that complains of nothing but what the fault makes the page log. */
const breaking = (name: string, logs: ReadonlyArray<string>, body: (page: Page) => Promise<void>) =>
  test.describe(() => {
    test.use({ expects: new RegExp(logs.join('|')) })
    test(name, ({ page }) => body(page))
  })

/** A new project's page with its faults, playing. */
const playing = async (page: Page) => {
  await page.goto('/')
  await newProject(page)
  await withFaults(page)
  const play = page.getByRole('button', { name: 'Play' })
  await play.click()
  await expect(play).toHaveAttribute('aria-pressed', 'true')
}

/** Breaks the page as the fault does, until it logs that it came back: the sound after a failure, or the page reopened. */
const cameBack = (page: Page, fault: keyof PageFaults, says = 'The sound came back') =>
  Promise.all([
    page.waitForEvent('console', { predicate: (message) => message.text().includes(says) }),
    breaks(page, fault)
  ])

/** The arrangement plays on: Play is on, and the time goes. */
const playsOn = async (page: Page) => {
  await expect(page.getByRole('button', { name: 'Play' })).toHaveAttribute('aria-pressed', 'true')
  const time = page.getByRole('timer', { name: 'Time' })
  await expect(time).not.toHaveText((await time.textContent()) ?? '')
}

/** A test that the watchdog makes a new engine after the fault, which plays on. */
const newEngineAfter = (
  fault: 'panicAudio' | 'panicBuild' | 'breakStream' | 'hangBuild',
  logs: ReadonlyArray<string>
) =>
  breaking(`after ${fault}, a new engine plays on`, logs, async (page) => {
    await playing(page)
    await cameBack(page, fault)
    await playsOn(page)
    await expect(page.getByRole('banner').getByRole('status')).toHaveText('')
  })

newEngineAfter('panicAudio', [failure('ProcessorError')])
newEngineAfter('panicBuild', [failure('BuildThreadError')])
// The engine says so too, before or after the page finds it out.
newEngineAfter('breakStream', [failure('CommandStreamError'), lostStream])
newEngineAfter('hangBuild', [failure('BuildThreadHung')])

breaking('a hung audio thread: the page reopens and plays on', [failure('AudioThreadHung'), reopened], async (page) => {
  await playing(page)
  await Promise.all([
    page.waitForEvent('framenavigated', (frame) => frame.url().endsWith('/reopen.html')),
    cameBack(page, 'hangAudio', 'The page reopened')
  ])
  await playsOn(page)
})

breaking(
  'on the third failure within a minute the sound stops, and the page says to reload',
  [failure('ProcessorError')],
  async (page) => {
    await playing(page)
    await cameBack(page, 'panicAudio')
    await cameBack(page, 'panicAudio')
    await breaks(page, 'panicAudio')
    await expect(page.getByRole('banner').getByRole('status')).toHaveText('Sound stopped — reload the page')
    await expect(page.getByRole('button', { name: 'Play' })).toHaveAttribute('aria-pressed', 'false')
  }
)

breaking(
  'a write the browser refuses: the page says the project is not saved, all of it in the hint line',
  [notSaved],
  async (page) => {
    await playing(page)
    await breaks(page, 'breakSaving')
    const status = page.getByRole('banner').getByRole('status')
    await expect(status).toHaveText('Not saved: the browser refused')
    await status.getByText('Not saved: the browser refused').hover()
    await expect(page.getByRole('contentinfo')).toHaveText(
      "Saving stopped: the browser refused to save the project, and the latest changes aren't saved"
    )
  }
)
