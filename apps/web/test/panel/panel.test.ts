import { describe, expect, it } from '@effect/vitest'
import { ticksPerQuarter } from '@escapement/engine-description'
import { barTicks } from '@escapement/model'
import { Effect, Option } from 'effect'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Story } from 'effect/ui/testing'
import { BorderEvent, BorderInput, keyed, placed } from '../../src/panel/border'
import { PanelMessage, PanelNoDeps, PanelShared, PanelShows, PlacePanel, ShowsShared } from '../../src/panel/panel'

const region = HtmlLocator.role('region', { name: 'Nothing chosen' })
const border = HtmlLocator.role('separator', { name: "Panel's height" })
const fold = HtmlLocator.role('button', { name: 'Fold the panel' })
const unfold = HtmlLocator.role('button', { name: 'Unfold the panel' })

/** The panel and the middle 15% of the room at the least, as in a room of 800 pixels. */
const least = 0.15

const bordered = (event: BorderEvent) => PanelMessage.Bordered({ event })

/** The panel placed `share` high, by its `placement`'s number. */
const place = (placement: number, share: number, folded = false) =>
  PlacePanel.make({ panel: { share, folded }, placement })

const done = (placement: number) => PanelMessage.PlacedPanel({ placement })

const height = (share: number, folded = false) => ({ share, folded })

/** The panel shown while its border is held, grabbed `grab` below its top edge. */
const held = (grab: number, share: number, folded = false) =>
  Option.some({ _tag: 'Held' as const, grab, panel: height(share, folded) })

/** The panel shown as placed, until its placement is done. */
const drafted = (placement: number, share: number, folded = false) =>
  Option.some({ _tag: 'Placed' as const, panel: height(share, folded), placement })

/** The panel as the view has it, `share` high. */
const story = (share: number, folded = false) =>
  Effect.map(Story.make(PanelNoDeps, {}), (s) => s.shared(PanelShared, height(share, folded)))

describe('placed', () => {
  it('as high as the border is, to a hundredth of a percent; kept to its least and the middle', () => {
    expect([0.5, 0.123456, 0.1, 0.95].map((at) => placed(at, least, 44))).toEqual([
      { share: 50, folded: false },
      { share: 15, folded: false },
      { share: 15, folded: false },
      { share: 85, folded: false }
    ])
    expect(placed(0.123456, 0.1, 44)).toEqual({ share: 12.35, folded: false })
  })

  it('below half its least it folds, keeping the share it unfolds to', () => {
    expect([0.0749, 0.075].map((at) => placed(at, least, 44))).toEqual([
      { share: 44, folded: true },
      { share: 15, folded: false }
    ])
  })

  it('in a room too low for both leasts, it stays in the room', () => {
    expect([placed(0.5, 0.6, 44), placed(0.9, 1.2, 44)]).toEqual([
      { share: 40, folded: false },
      { share: 0, folded: false }
    ])
  })
})

describe('keyed', () => {
  it('an arrow key moves the border a twentieth of the room, from where it shows the panel', () => {
    const shown = { share: 44, folded: false }
    expect([keyed(shown, 'ArrowUp', least), keyed(shown, 'ArrowDown', least)]).toEqual([
      { share: 49, folded: false },
      { share: 39, folded: false }
    ])
    // Kept higher than it shows, as the room got lower: from where it shows it.
    expect(keyed({ share: 90, folded: false }, 'ArrowDown', least)).toEqual({ share: 80, folded: false })
  })

  it('a key never folds it, in a room of any height; folded, a key up unfolds it to its least, a key down does nothing', () => {
    // A tall room: its least, 8%, is less than two steps.
    expect([
      keyed({ share: 16, folded: false }, 'ArrowDown', least),
      keyed({ share: 8, folded: false }, 'ArrowDown', 0.08)
    ]).toEqual([
      { share: 15, folded: false },
      { share: 8, folded: false }
    ])
    const folded = { share: 62.5, folded: true }
    expect([keyed(folded, 'ArrowUp', least), keyed(folded, 'ArrowDown', least)]).toEqual([
      { share: 15, folded: false },
      folded
    ])
  })
})

describe('Panel', () => {
  it.effect('reads how high the view has it, keeping only a draft of its own', () =>
    Effect.gen(function* () {
      const s = yield* story(62.5, true)
      expect(s.subscriptions).toEqual([])
      s.shared(PanelShared, height(50)).expectNone()
      expect(s.model).toEqual({ draft: Option.none(), placements: 0 })
    })
  )

  it.effect(
    'held, the panel follows its border where it was grabbed, folding and back; let go, until its placement is done',
    () =>
      Effect.gen(function* () {
        const s = yield* story(44)
        s.send(bordered(BorderEvent.Pressed({ grab: 0.01 })))
          .expectNone()
          .send(bordered(BorderEvent.Dragged({ at: 0.6, least })))
          .expectNone()
        expect(s.model.draft).toEqual(held(0.01, 61))
        // Folded, it keeps the share the view has, not one it passed on the way.
        s.send(bordered(BorderEvent.Dragged({ at: 0.02, least })))
        expect(s.model.draft).toEqual(held(0.01, 44, true))
        s.send(bordered(BorderEvent.Dragged({ at: 0.3, least })))
          .send(bordered(BorderEvent.LetGo()))
          .expectExact(place(1, 31))
          .shared(PanelShared, height(31))
        expect(s.model.draft).toEqual(drafted(1, 31))
        s.resolve(PlacePanel, done(1))
        expect(s.model.draft).toEqual(Option.none())
      })
  )

  it.effect('folded, dragged open and folded again before it is let go, it unfolds to the share it had', () =>
    Effect.gen(function* () {
      const s = yield* story(44, true)
      s.send(bordered(BorderEvent.Pressed({ grab: 0 })))
        .send(bordered(BorderEvent.Dragged({ at: 0.3, least })))
        .send(bordered(BorderEvent.Dragged({ at: 0.02, least })))
        .send(bordered(BorderEvent.LetGo()))
        .expectExact(place(1, 44, true))
        .resolve(PlacePanel, done(1))
        .send(PanelMessage.ClickedFold())
        .expectExact(place(2, 44))
        .resolve(PlacePanel, done(2))
    })
  )

  it.effect('a move or a release without a press does nothing', () =>
    Effect.gen(function* () {
      const s = yield* story(44)
      s.send(bordered(BorderEvent.Dragged({ at: 0.6, least })))
        .expectNone()
        .send(bordered(BorderEvent.LetGo()))
        .expectNone()
      expect(s.model.draft).toEqual(Option.none())
    })
  )

  it.effect('while its border is held, the keys, a double click and the arrow wait: the pointer has the panel', () =>
    Effect.gen(function* () {
      const s = yield* story(44)
      s.send(bordered(BorderEvent.Pressed({ grab: 0 })))
        .send(bordered(BorderEvent.Keyed({ key: 'ArrowUp', least })))
        .expectNone()
        .send(bordered(BorderEvent.DoubleClicked()))
        .expectNone()
        .send(PanelMessage.ClickedFold())
        .expectNone()
        .send(bordered(BorderEvent.Dragged({ at: 0.6, least })))
      expect(s.model.draft).toEqual(held(0, 60))
      s.send(bordered(BorderEvent.LetGo())).expectExact(place(1, 60)).resolve(PlacePanel, done(1))
    })
  )

  it.effect('placed by a key, the arrow or a double click, it shows where until the last placement is done', () =>
    Effect.gen(function* () {
      const s = yield* story(44)
      s.send(bordered(BorderEvent.Keyed({ key: 'ArrowUp', least })))
        .expectExact(place(1, 49))
        // A key held down comes again before the view has the last: from where it shows it.
        .keepPending(PlacePanel)
        .send(bordered(BorderEvent.Keyed({ key: 'ArrowUp', least })))
        .expectExact(place(1, 49), place(2, 54))
        .shared(PanelShared, height(49))
        .resolve(PlacePanel, done(1))
      expect(s.model.draft).toEqual(drafted(2, 54))
      s.shared(PanelShared, height(54))
        .resolve(PlacePanel, done(2))
        .send(PanelMessage.ClickedFold())
        .expectExact(place(3, 54, true))
      expect(s.model.draft).toEqual(drafted(3, 54, true))
      s.shared(PanelShared, height(54, true))
        .resolve(PlacePanel, done(3))
        .send(PanelMessage.ClickedFold())
        .expectExact(place(4, 54))
        .shared(PanelShared, height(54))
        .resolve(PlacePanel, done(4))
        .send(bordered(BorderEvent.DoubleClicked()))
        .expectExact(place(5, 44))
        .shared(PanelShared, height(44))
        .resolve(PlacePanel, done(5))
      expect(s.model.draft).toEqual(Option.none())
    })
  )

  it.effect('its placement done, it shows what the view has, though the view kept other than it placed', () =>
    Effect.gen(function* () {
      const s = yield* story(44)
      s.send(bordered(BorderEvent.Keyed({ key: 'ArrowUp', least })))
        .expectExact(place(1, 49))
        .shared(PanelShared, height(44, true))
        .resolve(PlacePanel, done(1))
      expect(s.model.draft).toEqual(Option.none())
    })
  )

  it.effect(
    'shows its share, or where its held border has it, its line, what comes here, and the border as a separator',
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(PanelNoDeps, {})
        s.shared(PanelShared, height(62.5))
          .shared(ShowsShared, Option.none())
          .expectMount(BorderInput())
          .expect(region)
          .toHaveAttribute('data-folded', 'false')
          .expect(region)
          .toHaveStyle({ '--share': '62.5' })
          .expect(region)
          .toHaveText(/^Nothing chosenA track's devices and a clip's notes open here$/)
          .expect(border)
          .toHaveAttribute('aria-valuenow', '63')
          .expect(border)
          .toHaveAttribute('aria-valuetext', '63%')
          .expect(border)
          .toHaveAttribute('data-held', 'false')
          .expect(border)
          .toHaveAttribute(
            'data-hint',
            'Drag to make the panel higher or lower, past its least to fold it; double-click for 44% again'
          )
          .expect(fold)
          .toHaveAttribute('aria-expanded', 'true')
          .expect(fold)
          .toHaveAttribute('data-hint', 'Fold the panel to this line, for the middle to have the room')
          .given({ draft: held(0, 30), placements: 0 })
          .expectMount(BorderInput())
          .expect(border)
          .toHaveAttribute('data-held', 'true')
          .expect(region)
          .toHaveStyle({ '--share': '30' })
      })
  )

  it.effect('folded, it shows only its line, and the arrow unfolds it', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(PanelNoDeps, {})
      s.shared(PanelShared, height(62.5, true))
        .shared(ShowsShared, Option.none())
        .expectMount(BorderInput())
        .expect(region)
        .toHaveAttribute('data-folded', 'true')
        .expect(region)
        .toHaveText('Nothing chosen')
        .expect(border)
        .toHaveAttribute('aria-valuenow', '0')
        .expect(border)
        .toHaveAttribute('aria-valuetext', 'Folded')
        .expect(unfold)
        .toHaveAttribute('aria-expanded', 'false')
        .expect(unfold)
        .toHaveAttribute('data-hint', 'Unfold the panel to the height it had')
        .click(unfold)
        .expectExact(place(1, 62.5))
        .resolve(PlacePanel, done(1))
    })
  )

  it.effect('named by the track it shows and what of it, a clip by its start; folded, its line names it so', () =>
    Effect.gen(function* () {
      /** The panel, as it shows `shows`, `folded` or not, says `text`, named by the track. */
      const says = (shows: PanelShows, folded: boolean, text: string) =>
        Effect.map(HtmlScene.make(PanelNoDeps, {}), (s) => {
          s.shared(PanelShared, height(62.5, folded))
            .shared(ShowsShared, Option.some(shows))
            .expectMount(BorderInput())
            .expect(HtmlLocator.role('region', { name: shows.name }))
            .toHaveText(text)
        })
      yield* says(PanelShows.cases.Track.make({ name: 'Bass' }), false, "Bass|DevicesBass's devices open here")
      yield* says(
        PanelShows.cases.Notes.make({ name: 'Bass', tick: barTicks + 2 * ticksPerQuarter }),
        false,
        "Bass|Notes · 02.03.00The clip's notes open here"
      )
      yield* says(PanelShows.cases.Track.make({ name: 'Bass' }), true, 'Bass|Devices')
    })
  )

  it.effect("the border's input reaches the panel", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(PanelNoDeps, {})
      s.shared(PanelShared, height(44))
        .shared(ShowsShared, Option.none())
        .mounted(BorderInput, BorderEvent.Keyed({ key: 'ArrowDown', least }))
        .expectExact(place(1, 39))
        .resolve(PlacePanel, done(1))
    })
  )
})
