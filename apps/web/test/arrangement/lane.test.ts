// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { barTicks, Id } from '@escapement/model'
import { Effect, Option } from 'effect'
import { HtmlScene } from 'effect/ui/html/testing'
import { Locator } from 'effect/ui/testing'
import { Lane, TrackLaneShared } from '../../src/arrangement/lane'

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
            chosen: Option.none(),
            held: Option.none()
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
    'names each clip by its ID for the sheet, an end to drag in each; frames the chosen one, tells by what one is held',
    () =>
      Effect.map(HtmlScene.make(Lane, { track: Id('bass'), row: 0, bars: { from: 0, to: Option.none() } }), (s) => {
        s.shared(
          TrackLaneShared,
          Option.some({
            name: 'Bass',
            colour: '#fff',
            heard: true,
            clips: [clip('first', 0, 1), clip('second', 2, 1), clip('third', 4, 1)],
            chosen: Option.some(Id('second')),
            held: Option.some({ id: Id('third'), by: 'end' })
          })
        )
        expect(
          Locator.all(s.root, Locator.className('clip')).map(({ attrs }) => [
            attrs?.['data-clip'],
            attrs?.['data-chosen'],
            attrs?.['data-held']
          ])
        ).toEqual([
          ['first', undefined, undefined],
          ['second', '', undefined],
          ['third', undefined, 'end']
        ])
        expect(
          Locator.all(s.root, Locator.className('clip__end')).map(({ attrs }) => [
            attrs?.['data-clip-end'],
            attrs?.['data-hint']
          ])
        ).toEqual(Array.from({ length: 3 }, () => ['', "Drag the clip's end: longer or shorter, by beats"]))
      })
  )
})
