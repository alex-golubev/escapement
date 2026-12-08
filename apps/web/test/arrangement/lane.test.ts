// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { barTicks, Id } from '@escapement/model'
import { Effect, Option } from 'effect'
import { HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { Lane, TrackLaneShared } from '../../src/arrangement/lane'

describe('a lane', () => {
  it.effect(
    'draws only the clips that meet the bars drawn, each from where it starts and as long as it plays, in bars',
    () =>
      Effect.map(HtmlScene.make(Lane, { track: Id('bass'), row: 2, bars: { from: 16, to: Option.some(48) } }), (s) => {
        const clip = (id: string, bar: number, bars: number) => ({
          id: Id(id),
          tick: bar * barTicks,
          length: bars * barTicks
        })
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
            ]
          })
        )
        expect(Locator.all(s.root, Locator.className('clip')).map(({ attrs }) => attrs?.style)).toEqual([
          '--at:8;--length:8.25',
          '--at:20;--length:1',
          '--at:47;--length:1'
        ])
      })
  )
})
