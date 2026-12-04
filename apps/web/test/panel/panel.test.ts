import { describe, expect, it } from '@effect/vitest'
import { Effect, Option } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Story } from 'effect/ui/testing'
import { BorderEvent, BorderInput, keyed, placed } from '../../src/panel/border'
import { PanelMessage, PanelNoDeps, PlacePanel } from '../../src/panel/panel'

const region = HtmlLocator.role('region', { name: 'Nothing chosen' })
const border = HtmlLocator.role('separator', { name: "Panel's height" })
const fold = HtmlLocator.role('button', { name: 'Fold the panel' })
const unfold = HtmlLocator.role('button', { name: 'Unfold the panel' })

/** The panel and the middle 15% of the room at the least, as in a room of 800 pixels. */
const least = 0.15

const bordered = (event: BorderEvent) => PanelMessage.Bordered({ event })

const place = (share: number, folded = false) => PlacePanel.make({ panel: { share, folded } })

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
  it.effect('follows how high the view has it', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(PanelNoDeps, {})
      expect(s.subscriptions).toEqual(['panel'])
      expect(s.model).toEqual({ panel: { share: 44, folded: false }, held: Option.none() })
      s.send(PanelMessage.ChangedPanel({ panel: { share: 62.5, folded: true } })).expectNone()
      expect(s.model.panel).toEqual({ share: 62.5, folded: true })
    })
  )

  it.effect('held, the panel follows its border where it was grabbed, folding and back; it is kept once let go', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(PanelNoDeps, {})
      s.send(bordered(BorderEvent.Pressed({ grab: 0.01 })))
        .expectNone()
        .send(bordered(BorderEvent.Dragged({ at: 0.6, least })))
        .expectNone()
      expect(s.model).toEqual({
        panel: { share: 44, folded: false },
        held: Option.some({ grab: 0.01, panel: { share: 61, folded: false } })
      })
      // Folded, it keeps the share the view has, not one it passed on the way.
      s.send(bordered(BorderEvent.Dragged({ at: 0.02, least })))
      expect(s.model.held).toEqual(Option.some({ grab: 0.01, panel: { share: 44, folded: true } }))
      s.send(bordered(BorderEvent.Dragged({ at: 0.3, least })))
        .send(bordered(BorderEvent.LetGo()))
        .expectExact(place(31))
        .resolve(PlacePanel, Component.noop)
      expect(s.model).toEqual({ panel: { share: 31, folded: false }, held: Option.none() })
    })
  )

  it.effect('folded, dragged open and folded again before it is let go, it unfolds to the share it had', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(PanelNoDeps, {})
      s.send(PanelMessage.ChangedPanel({ panel: { share: 44, folded: true } }))
        .send(bordered(BorderEvent.Pressed({ grab: 0 })))
        .send(bordered(BorderEvent.Dragged({ at: 0.3, least })))
        .send(bordered(BorderEvent.Dragged({ at: 0.02, least })))
        .send(bordered(BorderEvent.LetGo()))
        .expectExact(place(44, true))
        .resolve(PlacePanel, Component.noop)
        .send(PanelMessage.ClickedFold())
        .expectExact(place(44))
        .resolve(PlacePanel, Component.noop)
    })
  )

  it.effect('a move or a release without a press does nothing', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(PanelNoDeps, {})
      s.send(bordered(BorderEvent.Dragged({ at: 0.6, least })))
        .expectNone()
        .send(bordered(BorderEvent.LetGo()))
        .expectNone()
      expect(s.model.panel).toEqual({ share: 44, folded: false })
    })
  )

  it.effect('a key, a double click on the border and the arrow are each kept at once', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(PanelNoDeps, {})
      s.send(bordered(BorderEvent.Keyed({ key: 'ArrowUp', least })))
        .expectExact(place(49))
        .resolve(PlacePanel, Component.noop)
        .send(PanelMessage.ClickedFold())
        .expectExact(place(49, true))
        .resolve(PlacePanel, Component.noop)
        .send(PanelMessage.ClickedFold())
        .expectExact(place(49))
        .resolve(PlacePanel, Component.noop)
        .send(PanelMessage.DoubleClickedBorder())
        .expectExact(place(44))
        .resolve(PlacePanel, Component.noop)
    })
  )

  it.effect(
    'shows its share, or where its held border has it, its line, what comes here, and the border as a separator',
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(PanelNoDeps, {})
        s.given((model) => ({ ...model, panel: { share: 62.5, folded: false } }))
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
          .given((model) => ({ ...model, held: Option.some({ grab: 0, panel: { share: 30, folded: false } }) }))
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
      s.given((model) => ({ ...model, panel: { share: 62.5, folded: true } }))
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
        .expectExact(place(62.5))
        .resolve(PlacePanel, Component.noop)
    })
  )

  it.effect("the border's input and a double click on it reach the panel", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(PanelNoDeps, {})
      s.mounted(BorderInput, BorderEvent.Keyed({ key: 'ArrowDown', least }))
        .expectExact(place(39))
        .resolve(PlacePanel, Component.noop)
        .fire(border, 'dblclick')
        .expectExact(place(44))
        .resolve(PlacePanel, Component.noop)
    })
  )
})
