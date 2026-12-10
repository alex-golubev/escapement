import { expect, type Page } from '@playwright/test'
import { newProject, reload, test } from './page'

const heads = (page: Page) => page.getByRole('list', { name: 'Tracks' }).getByRole('listitem')

/** The number of the track at the top of the sheet in sight, just under the ruler. */
const topTrack = (page: Page) =>
  page.evaluate(() => {
    const ruler = document.querySelector('.ruler')?.getBoundingClientRect()
    const list = document.querySelector('ol[aria-label="Tracks"]')?.getBoundingClientRect()
    const head = document.elementFromPoint((list?.left ?? 0) + 8, (ruler?.bottom ?? 0) + 2)?.closest('.head')
    return head?.getAttribute('aria-posinset')
  })

/** The number of the bar at the left of the lanes in sight, just right of the heads. */
const leftBar = (page: Page) =>
  page.evaluate(() => {
    const heads = document.querySelector('.heads')?.getBoundingClientRect()
    const ruler = document.querySelector('.ruler')?.getBoundingClientRect()
    const bar = document.elementFromPoint((heads?.right ?? 0) + 2, (ruler?.top ?? 0) + 4)?.closest('.ruler__bar')
    return bar?.textContent
  })

/** How wide a bar is, in pixels. */
const barWidth = (page: Page) =>
  page.evaluate(() =>
    parseFloat(getComputedStyle(document.querySelector('.arrangement') ?? document.body).getPropertyValue('--bar-w'))
  )

const scrolledAcross = (page: Page) =>
  page.locator('.arrangement__scroller').evaluate((scroller) => scroller.scrollLeft)

const scrolledToEnd = (page: Page) =>
  page
    .locator('.arrangement__scroller')
    .evaluate((scroller) => scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1)

/** How far down the project opens, in tracks: kept none, at the top. */
const opensDown = async (page: Page) => (await keptDown(page)) ?? 0

/** The head of the track at `place`, from 1, while it is drawn. */
const head = (page: Page, place: number) => page.locator(`ol[aria-label="Tracks"] > .head[aria-posinset="${place}"]`)

const button = (page: Page, place: number, name: 'Mute' | 'Solo') => head(page, place).getByRole('button', { name })

/** The name of the track at `place`, a button choosing it: first in its head. */
const trackName = (page: Page, place: number) => head(page, place).locator('.head__name')

/** Whether the element with the focus is seen at its middle: not under the ruler. */
const focusSeen = (page: Page) =>
  page.evaluate(() => {
    const focused = document.activeElement
    const box = focused?.getBoundingClientRect()
    return box !== undefined && document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === focused
  })

/**
 * How far the page keeps the project's Arrangement scrolled, down in tracks and across in bars: as Effect's store in
 * IndexedDB holds its view.
 */
const kept = (page: Page) =>
  page.evaluate(
    async (key) => {
      const open = Promise.withResolvers<IDBDatabase>()
      const opening = indexedDB.open('escapement-view')
      opening.onsuccess = () => open.resolve(opening.result)
      opening.onerror = () => open.reject(opening.error)
      const db = await open.promise
      const read = Promise.withResolvers<{ readonly value: string } | undefined>()
      const getting = db.transaction('entries', 'readonly').objectStore('entries').get(key)
      getting.onsuccess = () => read.resolve(getting.result)
      getting.onerror = () => read.reject(getting.error)
      const entry = await read.promise.finally(() => db.close())
      return entry === undefined
        ? undefined
        : (JSON.parse(entry.value).scroll.arrangement as { readonly down: number; readonly across: number })
    },
    `layout:${new URL(page.url()).pathname.split('/').at(-1)}`
  )

const keptDown = async (page: Page) => (await kept(page))?.down

const keptAcross = async (page: Page) => (await kept(page))?.across

test('only the heads in sight are drawn, each saying its place among all; the sheet keeps its place in tracks as the page opens again and the window grows', async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  const add = page.getByRole('button', { name: 'Add a track', exact: true })
  await Array.from({ length: 30 }).reduce<Promise<void>>((before) => before.then(() => add.click()), Promise.resolve())
  // Each click scrolled + Track into sight: the sheet is at its end, and keeps that place.
  await expect.poll(() => opensDown(page)).toBeGreaterThan(0)
  await expect(heads(page).last()).toHaveAttribute('aria-setsize', '30')
  await expect(heads(page).last()).toHaveAttribute('aria-posinset', '30')
  expect(await heads(page).count()).toBeLessThan(15)
  await page.getByRole('region', { name: 'Arrangement', exact: true }).hover()
  await page.mouse.wheel(0, -10_000)
  await expect.poll(() => topTrack(page)).toBe('1')
  await expect(heads(page).first()).toHaveAttribute('aria-posinset', '1')
  // Back where it opened, it keeps that place again.
  await expect.poll(() => opensDown(page)).toBe(0)

  // 10.6 tracks of 4rem at 16px: the 11th on top, past its middle.
  await page.mouse.wheel(0, 680)
  await expect.poll(() => topTrack(page)).toBe('11')
  await expect(heads(page).first()).toHaveAttribute('aria-posinset', '8')
  await expect.poll(() => keptDown(page)).toBeCloseTo(10.625, 1)
  await reload(page)
  await expect.poll(() => topTrack(page)).toBe('11')

  // Wider, the rem is too: the rows are higher, the same track on top.
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect.poll(() => topTrack(page)).toBe('11')
  expect(await heads(page).count()).toBeLessThan(30)

  // Scrolled to the end, + Track's track is drawn in sight.
  await page.mouse.wheel(0, 10_000)
  await add.click()
  await expect(heads(page).last()).toHaveAttribute('aria-posinset', '31')
  await expect(heads(page).last()).toBeInViewport()
})

test("M mutes a track for everyone, undone and kept; S is the page's own; the focus stays in a head scrolled away", async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  const add = page.getByRole('button', { name: 'Add a track', exact: true })
  await Array.from({ length: 20 }).reduce<Promise<void>>((before) => before.then(() => add.click()), Promise.resolve())
  const arrangement = page.getByRole('region', { name: 'Arrangement', exact: true })
  await arrangement.hover()
  await page.mouse.wheel(0, -10_000)
  await expect.poll(() => topTrack(page)).toBe('1')

  await button(page, 1, 'Mute').click()
  await expect(button(page, 1, 'Mute')).toHaveAttribute('aria-pressed', 'true')
  await expect(head(page, 1)).toHaveAttribute('data-unheard', '')
  await button(page, 2, 'Solo').click()
  await expect(button(page, 2, 'Solo')).toHaveAttribute('aria-pressed', 'true')
  await expect(head(page, 3)).toHaveAttribute('data-unheard', '')
  // Undo takes back M, not S.
  await page.keyboard.press('ControlOrMeta+z')
  await expect(button(page, 1, 'Mute')).toHaveAttribute('aria-pressed', 'false')
  await expect(button(page, 2, 'Solo')).toHaveAttribute('aria-pressed', 'true')
  await expect(head(page, 1)).toHaveAttribute('data-unheard', '')

  // The project keeps M; S goes with the page.
  await button(page, 1, 'Mute').click()
  await expect(button(page, 1, 'Mute')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => opensDown(page)).toBe(0)
  await reload(page)
  await expect(button(page, 1, 'Mute')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 2, 'Solo')).toHaveAttribute('aria-pressed', 'false')
  await expect(head(page, 2)).not.toHaveAttribute('data-unheard')

  // Scrolled away, the focus stays in its head; once it is past the list, the head goes.
  await button(page, 1, 'Mute').focus()
  await arrangement.hover()
  await page.mouse.wheel(0, 10_000)
  await expect.poll(() => topTrack(page)).not.toBe('1')
  await expect(button(page, 1, 'Mute')).toBeFocused()
  await arrangement.click({ position: { x: 600, y: 200 } })
  await expect(head(page, 1)).toHaveCount(0)

  // Shift+Tab reaches a head drawn over those in sight, and the sheet scrolls to it.
  await page.mouse.wheel(0, -10_000)
  await page.mouse.wheel(0, 640)
  await expect.poll(() => topTrack(page)).toBe('11')
  await trackName(page, 11).focus()
  await page.keyboard.press('Shift+Tab')
  await expect(button(page, 10, 'Solo')).toBeFocused()
  await expect.poll(() => focusSeen(page)).toBe(true)
})

test('the sheet scrolls across to sixteen bars past its last clip, drawing the clips in sight; it keeps its place in bars as the page opens again and the window grows, and stands as the clip at its end goes', async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  await page.getByRole('button', { name: 'Add a track', exact: true }).click()
  const arrangement = page.getByRole('region', { name: 'Arrangement', exact: true })
  const lane = page.locator('.lanes > .lane').first()
  const clips = page.locator('.clip')
  const drawnAt = () =>
    clips.evaluateAll((all) => all.map((clip) => (clip as HTMLElement).style.getPropertyValue('--at')))
  // A clip at the window's right edge, past those before it; scrolled to the end, room for the next past it.
  const atEdge = async () => {
    const last = Number((await drawnAt()).at(-1) ?? -1)
    const box = await lane.boundingBox()
    await page.mouse.dblclick((page.viewportSize()?.width ?? 0) - 20, (box?.y ?? 0) + (box?.height ?? 0) / 2)
    await expect.poll(async () => Number((await drawnAt()).at(-1))).toBeGreaterThan(last)
    return (await drawnAt()).at(-1)
  }
  const toEnd = async () => {
    await page.mouse.wheel(100_000, 0)
    await expect.poll(() => scrolledToEnd(page)).toBe(true)
  }
  const first = await atEdge()
  await Array.from({ length: 3 }).reduce<Promise<void>>(
    (before) =>
      before.then(async () => {
        await toEnd()
        await atEdge()
      }),
    Promise.resolve()
  )
  // Windows away, the first clip isn't drawn.
  await toEnd()
  await expect.poll(drawnAt).not.toContain(first)

  // Seven and a half bars across: the eighth at the left.
  await page.mouse.wheel(-100_000, 0)
  await expect.poll(() => leftBar(page)).toBe('01.01.00')
  await page.mouse.wheel(7.5 * (await barWidth(page)), 0)
  await expect.poll(() => leftBar(page)).toBe('08.01.00')
  await expect.poll(() => keptAcross(page)).toBeCloseTo(7.5, 1)
  await reload(page)
  await expect.poll(() => leftBar(page)).toBe('08.01.00')
  // The focus in a head, always in sight, leaves the sheet where it is.
  await trackName(page, 1).focus()
  await page.keyboard.press('Tab')
  await expect(head(page, 1).locator(':focus')).toHaveCount(1)
  expect(await leftBar(page)).toBe('08.01.00')
  // Wider, the rem is too: the bars are wider, the same one at the left.
  await page.setViewportSize({ width: 1920, height: 1080 })
  await expect.poll(() => leftBar(page)).toBe('08.01.00')

  // A clip at the end, scrolled to; gone, the sheet stays under the view.
  await arrangement.hover()
  await toEnd()
  const added = await atEdge()
  await toEnd()
  const atEnd = await scrolledAcross(page)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(drawnAt).not.toContain(added)
  expect(await scrolledAcross(page)).toBe(atEnd)
  expect(await scrolledToEnd(page)).toBe(true)
})

test('a click chooses a clip, and a new one is chosen; Delete erases the chosen clip at once, not while a name is typed, and undo brings it back chosen', async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  await page.getByRole('button', { name: 'Add a track', exact: true }).click()
  const lane = page.locator('.lanes > .lane').first()
  const clips = page.locator('.clip')
  const chosenAt = () =>
    page
      .locator('.clip[data-chosen]')
      .evaluateAll((all) => all.map((clip) => (clip as HTMLElement).style.getPropertyValue('--at')))
  const box = await lane.boundingBox()
  const bar = await barWidth(page)
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2
  /** The middle of the bar `at`, from 0, on the first lane. */
  const inBar = (at: number) => (box?.x ?? 0) + (at + 0.5) * bar

  await page.mouse.dblclick(inBar(0), y)
  await expect.poll(chosenAt).toEqual(['0'])
  await page.mouse.dblclick(inBar(2), y)
  await expect.poll(chosenAt).toEqual(['2'])
  await page.mouse.click(inBar(0), y)
  await page.keyboard.press('Delete')
  await expect(clips).toHaveCount(1)
  await expect.poll(chosenAt).toEqual([])
  await page.keyboard.press('ControlOrMeta+z')
  await expect(clips).toHaveCount(2)
  await expect.poll(chosenAt).toEqual(['0'])

  // While a name is typed, Delete is the field's. What a key erases is drawn by the time what comes after it is.
  await trackName(page, 1).dblclick()
  const field = page.getByRole('textbox')
  await expect(field).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(field).toHaveValue('')
  await page.keyboard.press('Escape')
  // An empty place chooses none: nothing to erase.
  await page.mouse.click(inBar(5), y)
  await expect.poll(chosenAt).toEqual([])
  await expect(clips).toHaveCount(2)
  await page.keyboard.press('Backspace')
  await page.mouse.click(inBar(2), y)
  await expect.poll(chosenAt).toEqual(['2'])
  await expect(clips).toHaveCount(2)
  await page.keyboard.press('Backspace')
  await expect(clips).toHaveCount(1)
})

test('a clip dragged goes by beats onto the track under the pointer, the hint line telling where; let go, it stays there, and undo takes it back', async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  const add = page.getByRole('button', { name: 'Add a track', exact: true })
  await add.click()
  await add.click()
  await expect(heads(page)).toHaveCount(2)
  const lanes = page.locator('.lanes > .lane')
  const line = page.getByRole('contentinfo')
  /** Where each lane's clips start, in bars, top to bottom. */
  const ats = () =>
    lanes.evaluateAll((all) =>
      all.map((lane) =>
        Array.from(lane.querySelectorAll<HTMLElement>('.clip'), (clip) => clip.style.getPropertyValue('--at'))
      )
    )
  const [first, second] = [await lanes.nth(0).boundingBox(), await lanes.nth(1).boundingBox()]
  const bar = await barWidth(page)
  const middle = (box: typeof first) => (box?.y ?? 0) + (box?.height ?? 0) / 2
  const x = (first?.x ?? 0) + bar / 2

  await page.mouse.dblclick(x, middle(first))
  await expect.poll(ats).toEqual([['0'], []])
  await page.mouse.move(x, middle(first))
  await page.mouse.down()
  // A bar and a beat on, a row down.
  await page.mouse.move(x + 1.25 * bar, middle(second), { steps: 5 })
  await expect(line).toHaveText('To 02.02.00 on Synth 2')
  await expect.poll(ats).toEqual([[], ['1.25']])
  await page.mouse.up()
  await expect(line).not.toHaveText(/^To /)
  await expect.poll(ats).toEqual([[], ['1.25']])
  await expect(page.locator('.clip[data-chosen]')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(ats).toEqual([['0'], []])
  // The clip is where it was: a press let go there writes nothing, and redo puts it back.
  await page.mouse.click(x, middle(first))
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await expect.poll(ats).toEqual([[], ['1.25']])
})

test("a clip's end dragged makes it longer or shorter by beats, the hint line telling how long; let go, it stays so, and undo takes it back", async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  await page.getByRole('button', { name: 'Add a track', exact: true }).click()
  await expect(heads(page)).toHaveCount(1)
  const lane = page.locator('.lanes > .lane')
  const line = page.getByRole('contentinfo')
  /** How long the lane's clips are, in bars. */
  const lengths = () =>
    lane.evaluateAll((all) =>
      all.flatMap((lane) =>
        Array.from(lane.querySelectorAll<HTMLElement>('.clip'), (clip) => clip.style.getPropertyValue('--length'))
      )
    )
  const box = await lane.boundingBox()
  const bar = await barWidth(page)
  const y = (box?.y ?? 0) + (box?.height ?? 0) / 2

  await page.mouse.dblclick((box?.x ?? 0) + bar / 2, y)
  await expect.poll(lengths).toEqual(['1'])
  // On its end, just inside the box's right edge.
  const end = await page.locator('.clip__end').boundingBox()
  const x = (end?.x ?? 0) + (end?.width ?? 0) / 2
  await page.mouse.move(x, y)
  await expect(line).toHaveText("Drag the clip's end: longer or shorter, by beats")
  await page.mouse.down()
  // Six beats on.
  await page.mouse.move(x + 1.5 * bar, y, { steps: 5 })
  await expect(line).toHaveText('Length: 2 bars 2 beats, to 03.03.00')
  await expect.poll(lengths).toEqual(['2.5'])
  await page.mouse.up()
  await expect(line).not.toHaveText(/^Length/)
  await expect.poll(lengths).toEqual(['2.5'])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(lengths).toEqual(['1'])
})

test('a double click on a clip shows its notes in the panel, unfolded, its line naming the track and where the clip starts; so the page opens again; erased, nothing is shown, and undo shows them again', async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  await page.getByRole('button', { name: 'Add a track', exact: true }).click()
  await expect(heads(page)).toHaveCount(1)
  const lane = page.locator('.lanes > .lane')
  const line = page.getByRole('contentinfo')
  const panelLine = page.locator('.panel__line')
  const box = await lane.boundingBox()
  const bar = await barWidth(page)
  const [x, y] = [(box?.x ?? 0) + 2.5 * bar, (box?.y ?? 0) + (box?.height ?? 0) / 2]

  await page.mouse.dblclick(x, y)
  await expect(page.locator('.clip')).toHaveCount(1)
  await page.getByRole('button', { name: 'Fold the panel', exact: true }).click()
  await page.mouse.move(x, y)
  await expect(line).toHaveText(
    'A clip on Synth: drag to move it, onto another track too; double-click for its notes in the panel; Delete erases it'
  )
  await page.mouse.dblclick(x, y)
  await expect(panelLine).toHaveText('Synth|Notes · 03.01.00')
  // Unfolded: what opens there is under the line.
  await expect(page.getByRole('region', { name: 'Synth', exact: true })).toContainText("The clip's notes open here")
  await expect(page.locator('.clip')).toHaveCount(1)

  await reload(page)
  await expect(panelLine).toHaveText('Synth|Notes · 03.01.00')
  await expect(page.locator('.clip')).toHaveCount(1)
  await page.mouse.click(x, y)
  await expect(page.locator('.clip[data-chosen]')).toHaveCount(1)
  await page.keyboard.press('Delete')
  await expect(panelLine).toHaveText('Nothing chosen')
  await page.keyboard.press('ControlOrMeta+z')
  await expect(panelLine).toHaveText('Synth|Notes · 03.01.00')
})

test('Tab reaches the clips, the sheet going to the chosen one; the arrows go from clip to clip, ringed and named, the sheet following; Enter shows the notes; after a click the arrows go on from it', async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  const add = page.getByRole('button', { name: 'Add a track', exact: true })
  await add.click()
  await add.click()
  await expect(heads(page)).toHaveCount(2)
  const lanes = page.locator('.lanes > .lane')
  const chosen = page.getByRole('listbox', { name: 'Clips' }).getByRole('option', { selected: true })
  const ring = () => page.locator('.clip[data-chosen] .clip__box').evaluate((box) => getComputedStyle(box).outlineStyle)
  const bar = await barWidth(page)
  /** Where on the lane of `row` it is so many bars on, as it is scrolled now. */
  const at = async (row: number, bars: number) => {
    const box = await lanes.nth(row).boundingBox()
    return [(box?.x ?? 0) + bars * bar, (box?.y ?? 0) + (box?.height ?? 0) / 2] as const
  }
  /** Whether the chosen clip is seen whole: right of the heads, left of the window's edge. */
  const chosenSeen = () =>
    page.evaluate(() => {
      const box = document.querySelector('.clip[data-chosen] .clip__box')?.getBoundingClientRect()
      const heads = document.querySelector('.heads')?.getBoundingClientRect()
      const scroller = document.querySelector('.arrangement__scroller')?.getBoundingClientRect()
      return box !== undefined && box.left >= (heads?.right ?? 0) && box.right <= (scroller?.right ?? 0)
    })

  const clips = page.locator('.clip')
  // A clip at the start of the first track, one a bar on the second.
  await page.mouse.dblclick(...(await at(0, 0.5)))
  await page.mouse.dblclick(...(await at(1, 1.5)))
  await expect(clips).toHaveCount(2)
  // Two at the window's edge on the first, the sheet scrolled to its end between them: the last, chosen, far across.
  const edge = async (count: number) => {
    const [, y] = await at(0, 0)
    await page.mouse.dblclick((page.viewportSize()?.width ?? 0) - 20, y)
    await expect(clips).toHaveCount(count)
  }
  await edge(3)
  await page.mouse.wheel(100_000, 0)
  await expect.poll(() => scrolledToEnd(page)).toBe(true)
  await edge(4)
  await expect(page.locator('.clip[data-chosen]')).toHaveCount(1)
  const far = await chosen.getAttribute('aria-label')
  await page.mouse.wheel(-100_000, 0)
  await expect.poll(() => leftBar(page)).toBe('01.01.00')

  // From + Track, Tab: onto the chosen clip, out of sight until then. The pointer rests on the sheet: what scrolls
  // under it doesn't take the line from the keys.
  await add.focus()
  await page.keyboard.press('Tab')
  await expect(page.locator('.lanes')).toBeFocused()
  await expect.poll(chosenSeen).toBe(true)
  await expect(chosen).toHaveAccessibleName(far ?? '')
  expect(await ring()).toBe('solid')
  await expect(page.getByRole('contentinfo')).toHaveText(
    'Clips: arrows go from clip to clip, Alt+arrows move it, Alt+Shift+←/→ its end; Enter shows its notes in the panel, Delete erases it'
  )
  // Back along the track to the first, the sheet following; down onto the second track.
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(chosen).toHaveAccessibleName('Synth, 01.01.00, 1 bar')
  await expect.poll(() => leftBar(page)).toBe('01.01.00')
  await expect(page.getByRole('contentinfo')).toHaveText(/^Clips: arrows/)
  await page.keyboard.press('ArrowDown')
  await expect(chosen).toHaveAccessibleName('Synth 2, 02.01.00, 1 bar')
  await page.keyboard.press('Enter')
  await expect(page.locator('.panel__line')).toHaveText('Synth 2|Notes · 02.01.00')

  // From a click on a track's name, a click on a clip chooses it, the focus on the sheet with no ring; an arrow goes on
  // from it, ringed.
  await trackName(page, 1).click()
  await page.mouse.click(...(await at(0, 0.5)))
  await expect(chosen).toHaveAccessibleName('Synth, 01.01.00, 1 bar')
  await expect(page.locator('.lanes')).toBeFocused()
  expect(await ring()).toBe('none')
  await page.keyboard.press('ArrowRight')
  await expect(chosen).not.toHaveAccessibleName('Synth, 01.01.00, 1 bar')
  expect(await ring()).toBe('solid')
  await expect.poll(chosenSeen).toBe(true)
})

test('Alt and the arrows move the chosen clip by beats, onto another track too, and with Shift its end, the hint line telling where, the sheet following; let go, it stays, a screen reader hearing where, a key held one step of undo', async ({
  page
}) => {
  await page.goto('/')
  await newProject(page)
  const add = page.getByRole('button', { name: 'Add a track', exact: true })
  await add.click()
  await add.click()
  await expect(heads(page)).toHaveCount(2)
  const lanes = page.locator('.lanes > .lane')
  const line = page.getByRole('contentinfo')
  const told = page.getByRole('region', { name: 'Arrangement' }).getByRole('status')
  /** Where each lane's clips start and how long they are, in bars, top to bottom. */
  const ats = () =>
    lanes.evaluateAll((all) =>
      all.map((lane) =>
        Array.from(
          lane.querySelectorAll<HTMLElement>('.clip'),
          ({ style }) => `${style.getPropertyValue('--at')}+${style.getPropertyValue('--length')}`
        )
      )
    )
  /** Whether the chosen clip is seen whole: right of the heads, left of the window's edge. */
  const chosenSeen = () =>
    page.evaluate(() => {
      const box = document.querySelector('.clip[data-chosen] .clip__box')?.getBoundingClientRect()
      const heads = document.querySelector('.heads')?.getBoundingClientRect()
      const scroller = document.querySelector('.arrangement__scroller')?.getBoundingClientRect()
      return box !== undefined && box.left >= (heads?.right ?? 0) && box.right <= (scroller?.right ?? 0)
    })
  /** → held down, so many repeats of it. */
  const repeated = (count: number) =>
    Array.from({ length: count }).reduce<Promise<void>>(
      (before) => before.then(() => page.keyboard.down('ArrowRight')),
      Promise.resolve()
    )
  const first = await lanes.nth(0).boundingBox()
  const bar = await barWidth(page)
  // A clip at the start of the first track, chosen, the focus on the sheet.
  await page.mouse.dblclick((first?.x ?? 0) + bar / 2, (first?.y ?? 0) + (first?.height ?? 0) / 2)
  await expect.poll(ats).toEqual([['0+1'], []])
  await page.mouse.move(0, 0)

  // Held down, a beat and three more as it repeats: a bar on. Let go; then down a track.
  await page.keyboard.down('Alt')
  await page.keyboard.down('ArrowRight')
  await expect(line).toHaveText('To 01.02.00 on Synth')
  await repeated(3)
  await expect(line).toHaveText('To 02.01.00 on Synth')
  await page.keyboard.up('ArrowRight')
  await expect(line).not.toHaveText(/^To /)
  await expect(told).toHaveText('To 02.01.00 on Synth')
  await page.keyboard.press('ArrowDown')
  await expect(told).toHaveText('To 02.01.00 on Synth 2')
  await page.keyboard.up('Alt')
  await expect.poll(ats).toEqual([[], ['1+1']])
  // Each key held, a step of undo.
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(ats).toEqual([['1+1'], []])
  await page.keyboard.press('ControlOrMeta+z')
  await expect.poll(ats).toEqual([['0+1'], []])

  // Its end, a beat on.
  await page.keyboard.press('Alt+Shift+ArrowRight')
  await expect(told).toHaveText('Length: 1 bar 1 beat, to 02.02.00')
  await expect.poll(ats).toEqual([['0+1.25'], []])

  // Far across, past the window's edge: the sheet follows.
  await page.keyboard.down('Alt')
  await repeated(100)
  await expect(line).toHaveText('To 26.01.00 on Synth')
  await expect.poll(chosenSeen).toBe(true)
  expect(await scrolledAcross(page)).toBeGreaterThan(0)
  await page.keyboard.up('ArrowRight')
  await page.keyboard.up('Alt')
  await expect(told).toHaveText('To 26.01.00 on Synth')
  await expect.poll(ats).toEqual([['25+1.25'], []])
})
