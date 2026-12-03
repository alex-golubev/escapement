import { describe, expect, it } from '@effect/vitest'
import { ticksPerQuarter } from '@escapement/engine-description'
import { barTicks } from '@escapement/model'
import { Effect } from 'effect'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { test } from 'vitest'
import { Clock, DrawPosition, DrawTime, positionText, timeText } from '../../src/transport/clock'

test('a position is its bar and beat from 1 and its tick in the beat, a part of a tick left out', () => {
  expect(positionText(0)).toEqual({ bar: '001', beat: '01', tick: '000' })
  expect(positionText(116 * barTicks + 2 * ticksPerQuarter + 120.9)).toEqual({ bar: '117', beat: '03', tick: '120' })
  expect(positionText(barTicks - 1)).toEqual({ bar: '001', beat: '04', tick: '959' })
})

test('a time is in minutes, seconds and milliseconds at the tempo, the minutes going on past an hour', () => {
  expect(timeText(0, 120)).toBe('00:00.000')
  expect(timeText(65 * 2 * ticksPerQuarter + ticksPerQuarter, 120)).toBe('01:05.500')
  expect(timeText(61 * 60 * ticksPerQuarter, 60)).toBe('61:00.000')
  // A part of a millisecond is left out: 1 tick at 120 is 0.52 ms.
  expect(timeText(1, 120)).toBe('00:00.000')
})

describe('Clock', () => {
  it.effect('stands at the start before any frame, and draws the bar and the time on every frame', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Clock, {})
      s.expectMount(DrawPosition())
        .expectMount(DrawTime())
        .expect(HtmlLocator.role('timer', { name: 'Position' }))
        .toHaveText('BAR001.01.000')
        .expect(HtmlLocator.role('timer', { name: 'Time' }))
        .toHaveText('TIME00:00.000')
    })
  )
})
