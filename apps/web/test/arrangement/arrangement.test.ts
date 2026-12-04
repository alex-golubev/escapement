// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { barTicks } from '@escapement/model'
import { Effect } from 'effect'
import { Component } from 'effect/ui'
import { BrowserHost } from 'effect/ui/html'
import { Arrangement, rulerBars } from '../../src/arrangement/arrangement'
import { EngineState } from '../../src/services/engine-host'
import { container, frameOf, heardAt, testFrames, until } from '../frames'

/** The Arrangement on the page, its playhead drawn from frames the test reads to it. */
const drawn = Effect.gen(function* () {
  const frames = testFrames()
  const element = yield* container
  yield* BrowserHost.mountEffect(Arrangement.pipe(Component.provide(frames.layer)), {}, element)
  yield* until(() => frames.drawing.mock.calls.length === 1)
  expect(frames.drawing).toHaveBeenCalledTimes(1)
  const at = () => element.querySelector<HTMLElement>('.playhead')?.style.getPropertyValue('--at')
  return { ...frames, element, at }
})

describe('the Arrangement', () => {
  it.live("shows what a head's lines say, and the bars numbered along the ruler, their beats marked", () =>
    Effect.gen(function* () {
      const { element } = yield* drawn
      const region = element.querySelector<HTMLElement>('section[aria-label="Arrangement"]')
      // Four beats a bar marked on the ruler; the lanes' lines as far as it numbers the bars.
      expect(['--beats', '--bars'].map((name) => region?.style.getPropertyValue(name))).toEqual([
        '4',
        String(rulerBars)
      ])
      expect(region?.querySelector('.arrangement__corner')?.textContent).toBe('Track nameIn / Pan · Vol')
      const bars = Array.from(region?.querySelectorAll('.ruler__bar') ?? [], (bar) => bar.textContent)
      expect(bars).toHaveLength(rulerBars)
      expect([bars[0], bars[1], bars.at(-1)]).toEqual(['01.01.00', '02.01.00', '64.01.00'])
    }).pipe(Effect.scoped)
  )

  it.live(
    'the playhead stands where the arrangement is heard, in bars, playing or stopped; with no engine, at the start',
    () =>
      Effect.gen(function* () {
        const { registry, state, show, at } = yield* drawn
        expect(at()).toBe('0')
        yield* show(frameOf({ heard: heardAt(2.5 * barTicks) }))
        expect(at()).toBe('2.5')
        yield* show(frameOf({ heard: heardAt(3 * barTicks, false) }))
        expect(at()).toBe('3')
        registry.set(state, EngineState.Starting({ afterFailure: true }))
        yield* until(() => at() === '0')
        expect(at()).toBe('0')
      }).pipe(Effect.scoped)
  )
})
