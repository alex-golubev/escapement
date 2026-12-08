// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { barTicks, Id } from '@escapement/model'
import { Effect, Option } from 'effect'
import { Component } from 'effect/ui'
import { HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { ChooseClip, Lane, LaneNoDeps, TrackLaneShared } from '../../src/arrangement/lane'

const clip = (id: string, bar: number, bars: number) => ({ id: Id(id), tick: bar * barTicks, length: bars * barTicks })

describe('a lane', () => {
  it.effect(
    'draws only the clips that meet the bars drawn, each from where it starts and as long as it plays, in bars',
    () =>
      Effect.map(HtmlScene.make(Lane, { track: Id('bass'), row: 2, bars: { from: 16, to: Option.some(48) } }), (s) => {
        s.shared(
          TrackLaneShared,
          Option.some({
            name: 'Bass',
            colour: '#fff',
            heard: true,
            clips: [
              clip('ends-as-they-start', 0, 16),
              clip('into-them', 8, 8.25),
              clip('in-them', 20, 1),
              clip('last-in-them', 47, 1),
              clip('as-they-end', 48, 2)
            ],
            chosen: Option.none()
          })
        )
        expect(Locator.all(s.root, Locator.className('clip')).map(({ attrs }) => attrs?.style)).toEqual([
          '--at:8;--length:8.25',
          '--at:20;--length:1',
          '--at:47;--length:1'
        ])
      })
  )

  it.effect(
    'frames its chosen clip; a press of the main button on a clip chooses it, on an empty place none, and no other press',
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(LaneNoDeps, { track: Id('bass'), row: 0, bars: { from: 0, to: Option.none() } })
        s.shared(
          TrackLaneShared,
          Option.some({
            name: 'Bass',
            colour: '#fff',
            heard: true,
            clips: [clip('first', 0, 1), clip('second', 2, 1)],
            chosen: Option.some(Id('second'))
          })
        )
        const clips = Locator.className('clip')
        expect(Locator.all(s.root, clips).map(({ attrs }) => attrs?.['data-chosen'])).toEqual([undefined, ''])
        const second = Locator.and(clips, Locator.attr('style', /--at:2;/))
        s.fire(second, 'pointerdown', { button: 0 })
          .expectExact(ChooseClip.make({ clip: Option.some(Id('second')) }))
          .resolve(ChooseClip, Component.noop)
          .fire(Locator.className('lane'), 'pointerdown', { button: 0 })
          .expectExact(ChooseClip.make({ clip: Option.none() }))
          .resolve(ChooseClip, Component.noop)
          .fire(second, 'pointerdown', { button: 2 })
          .expectIgnored()
      }).pipe(Effect.scoped)
  )
})
