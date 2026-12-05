import { describe, expect, it } from '@effect/vitest'
import { HoldTarget } from '@escapement/model'
import { Effect, Option } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Story } from 'effect/ui/testing'
import { TurnControl, TurnEvent, TurnInput, TurnStep } from '../../src/components/turn'
import { TempoHeldShared, TempoMessage, TempoNoDeps, TempoShared } from '../../src/transport/tempo'

const field = HtmlLocator.role('spinbutton', { name: 'Tempo' })

/** The tempo's turn going through `Turns`, a step. */
const turn = (step: TurnStep) => TurnControl.make({ target: HoldTarget.Tempo(), step })

const turned = (event: TurnEvent) => TempoMessage.Turned({ event })

describe('Tempo', () => {
  it.effect("reads the project's tempo and what plays over it, keeping only its own turn", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(TempoNoDeps, {})
      expect(s.subscriptions).toEqual([])
      expect(s.model).toEqual({ turning: Option.none() })
    })
  )

  it.effect('shows what plays to the hundredth, a hold over the document, BPM beside it', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TempoNoDeps, {})
      s.shared(TempoShared, 98)
        .shared(TempoHeldShared, Option.none())
        .expectMount(TurnInput())
        .expect(field)
        .toHaveText('BPM98.00')
        .expect(field)
        .toHaveAttribute('aria-valuenow', '98')
        .shared(TempoHeldShared, Option.some(140.5))
        .expect(field)
        .toHaveText('BPM140.50')
        .expect(field)
        .toHaveAttribute('aria-valuetext', '140.50 BPM')
        .expect(field)
        .toHaveAttribute(
          'data-hint',
          'Tempo 140.50 BPM: in the project. Drag up or down, Shift for hundredths, double-click for 120.00'
        )
    })
  )

  it.effect('a drag turns it from what plays and lets go on release; a double click puts 120', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(TempoNoDeps, {})
      s.shared(TempoShared, 98)
        .shared(TempoHeldShared, Option.none())
        .send(turned(TurnEvent.Pressed({ pointer: 1, y: 100 })))
        .expectExact(turn(TurnStep.Begin({ value: 98 })))
        .resolve(TurnControl, Component.noop)
        .send(turned(TurnEvent.Moved({ pointer: 1, y: 70, fine: false })))
        .expectExact(turn(TurnStep.Move({ value: 108 })))
        .resolve(TurnControl, Component.noop)
        .send(turned(TurnEvent.Released({ pointer: 1 })))
        .expectExact(turn(TurnStep.Release()))
        .resolve(TurnControl, Component.noop)
        .send(turned(TurnEvent.DoubleClicked()))
        .expectExact(turn(TurnStep.Set({ value: 120 })))
        .resolve(TurnControl, Component.noop)
    })
  )

  it.effect("the field's input turns it: a pointer let go ends its own turn, not one by the keys", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TempoNoDeps, {})
      s.shared(TempoShared, 98)
        .shared(TempoHeldShared, Option.none())
        .expectMount(TurnInput())
        .mounted(TurnInput, TurnEvent.Pressed({ pointer: 1, y: 100 }))
        .expectExact(turn(TurnStep.Begin({ value: 98 })))
        .resolve(TurnControl, Component.noop)
        .mounted(TurnInput, TurnEvent.Released({ pointer: 1 }))
        .expectExact(turn(TurnStep.Release()))
        .resolve(TurnControl, Component.noop)
        .mounted(TurnInput, TurnEvent.Keyed({ key: 'ArrowUp' }))
        .expectExact(turn(TurnStep.Begin({ value: 98 })), turn(TurnStep.Move({ value: 99 })))
        .resolve(TurnControl, Component.noop)
        .resolve(TurnControl, Component.noop)
        .mounted(TurnInput, TurnEvent.Released({ pointer: 1 }))
        .expectNone()
        .mounted(TurnInput, TurnEvent.Lost())
        .expectExact(turn(TurnStep.Release()))
        .resolve(TurnControl, Component.noop)
    })
  )
})
