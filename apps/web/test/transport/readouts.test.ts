// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { ticksPerQuarter } from '@escapement/engine-description'
import { Effect, Layer, Schedule, Schema } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { Component, UiSchema } from 'effect/ui'
import { BrowserHost, Html } from 'effect/ui/html'
import { TestAnimationFrames } from 'effect/ui/html/testing'
import { vi } from 'vitest'
import { type Draw, Frames, makeFrames } from '../../src/components/frames'
import { EngineState, type Frame, Measuring } from '../../src/services/engine-host'
import { Clock } from '../../src/transport/clock'
import { LoadMeter, MasterMeter } from '../../src/transport/meters'
import { frameOf, heardAt } from '../frames'

const ReadoutsMessage = UiSchema.TaggedEnum({ Clicked: {} })

/** The transport's readouts as it draws them, measuring on. */
const Readouts = Html.component({
  name: 'Readouts',
  model: Schema.Struct({ measuring: Measuring }),
  message: ReadoutsMessage
}).make({
  init: () => ({ measuring: 'on' }),
  update: { Clicked: ($) => $.model },
  view: (h, { measuring }) =>
    h.div(
      Clock(h, { key: 'clock' }),
      LoadMeter(h, { measuring, clicked: ReadoutsMessage.Clicked() }),
      MasterMeter(h, ReadoutsMessage.Clicked())
    )
})

/** Waits, a millisecond at a time and two seconds at most, until `done`: the expectation after it says what wasn't. */
const until = (done: () => boolean) =>
  Effect.sync(done).pipe(
    Effect.repeat({ until: (met) => met, schedule: Schedule.spaced('1 millis') }),
    Effect.timeout('2 seconds'),
    Effect.ignore
  )

/** The readouts on the page, drawn from frames the test reads to them. */
const drawn = Effect.gen(function* () {
  const registry = AtomRegistry.make()
  const state = Atom.make<EngineState>(EngineState.Ready()).pipe(Atom.keepAlive)
  const measuring = Atom.make<Measuring>('on').pipe(Atom.keepAlive)
  const host: { frame: Frame | undefined } = { frame: undefined }
  const clock = TestAnimationFrames.make()
  const drawing = vi.fn()
  const frames = Layer.effect(
    Frames,
    Effect.map(makeFrames({ state, measuring, frame: () => host.frame }, registry, clock), (made) => ({
      ...made,
      draw: (draw: Draw) => Effect.andThen(Effect.sync(drawing), made.draw(draw))
    }))
  )
  const container = document.createElement('div')
  document.body.append(container)
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()))
  yield* BrowserHost.mountEffect(Readouts.pipe(Component.provide(frames)), {}, container)
  // The bar, the time, the load and the master.
  yield* until(() => drawing.mock.calls.length === 4)
  expect(drawing).toHaveBeenCalledTimes(4)
  /** Reads `frame` on the next frame, `after` ms on. */
  const show = (frame: Frame | undefined, after = 16) =>
    Effect.sync(() => {
      host.frame = frame
      clock.fire(after)
    })
  const text = (selector: string) => container.querySelector(selector)?.textContent
  return { registry, state, measuring, show, text, container }
})

describe('the readouts', () => {
  it.live('show where the arrangement is heard, playing or stopped', () =>
    Effect.gen(function* () {
      const { show, text } = yield* drawn
      const shown = () => [text('[aria-label="Position"]'), text('[aria-label="Time"]')]
      expect(shown()).toEqual(['BAR001.01.000', 'TIME00:00.000'])
      // Five seconds in at 120: two bars and a half.
      yield* show(frameOf({ heard: heardAt(10 * ticksPerQuarter) }))
      expect(shown()).toEqual(['BAR003.03.000', 'TIME00:05.000'])
      yield* show(frameOf({ heard: heardAt(ticksPerQuarter, false) }))
      expect(shown()).toEqual(['BAR001.02.000', 'TIME00:00.500'])
    }).pipe(Effect.scoped)
  )

  it.live(
    'the DSP load shows the last burst to a tenth, red once a block took 90% of its time or the sound broke',
    () =>
      Effect.gen(function* () {
        const { registry, measuring, show, container } = yield* drawn
        const meter = container.querySelector<HTMLElement>('[aria-label="DSP load"]')
        const shown = () => [
          meter?.querySelector('.dsp-load__value')?.textContent,
          meter?.querySelector<HTMLElement>('.dsp-load__fill')?.style.getPropertyValue('--share'),
          meter?.hasAttribute('data-alarm')
        ]
        yield* show(frameOf())
        expect(shown()).toEqual(['—', '0.000', false])
        yield* show(frameOf({ dspLoad: { share: 0.182, longest: 0.5, broke: false } }))
        expect(shown()).toEqual(['18.2%', '0.182', false])
        yield* show(frameOf({ dspLoad: { share: 0.3, longest: 0.95, broke: false } }))
        expect(shown()).toEqual(['30.0%', '0.300', true])
        yield* show(frameOf({ dspLoad: { share: 0.3, longest: 0.5, broke: true } }))
        expect(shown()).toEqual(['30.0%', '0.300', true])
        // Not playing: the burst before is not shown.
        registry.set(measuring, 'waiting')
        yield* show(frameOf({ dspLoad: { share: 0.3, longest: 0.5, broke: true } }))
        expect(shown()).toEqual(['—', '0.000', false])
      }).pipe(Effect.scoped)
  )

  it.live("the master shows each side's level in segments, and latches its lamp", () =>
    Effect.gen(function* () {
      const { registry, state, show, container } = yield* drawn
      /** Per side, the segments its level lights and whether its lamp is lit. */
      const sides = () =>
        Array.from(container.querySelectorAll('.master__side'), (side) => [
          side.querySelectorAll('.master__segment[data-on="true"]').length,
          side.querySelector('.master__lamp')?.getAttribute('data-lit') === 'true'
        ])
      yield* show(frameOf({ peaks: [0, 0], overs: [0, 0] }))
      expect(sides()).toEqual([
        [0, false],
        [0, false]
      ])
      // −20 dB is two thirds of the scale, five segments of seven; full scale, all of them.
      yield* show(frameOf({ peaks: [0.1, 1], overs: [0, 1] }))
      expect(sides()).toEqual([
        [5, false],
        [7, true]
      ])
      // No engine: no level, the lamp still lit.
      registry.set(state, EngineState.Starting({ afterFailure: true }))
      yield* until(() => sides()[1]?.[0] === 0)
      expect(sides()).toEqual([
        [0, false],
        [0, true]
      ])
    }).pipe(Effect.scoped)
  )

  it.live(
    "the master's number holds the loudest peak of the last two seconds; anything below its floor is silence",
    () =>
      Effect.gen(function* () {
        const { registry, state, show, text } = yield* drawn
        const peak = () => text('.master__peak')
        yield* show(frameOf({ peaks: [0.5, 0] }))
        expect(peak()).toBe('−6.0 dB')
        yield* show(frameOf({ peaks: [0.316, 0] }), 1000)
        yield* show(frameOf({ peaks: [0.1, 0] }), 900)
        expect(peak()).toBe('−6.0 dB')
        // The −6 dB two seconds gone, the −10 dB a second before is the loudest left.
        yield* show(frameOf({ peaks: [0.1, 0] }), 200)
        expect(peak()).toBe('−10.0 dB')
        yield* show(frameOf({ peaks: [0.0005, 0] }), 2000)
        expect(peak()).toBe('−∞ dB')
        // No engine: no peak held over from the one gone.
        yield* show(frameOf({ peaks: [0.5, 0] }))
        registry.set(state, EngineState.Starting({ afterFailure: true }))
        yield* until(() => peak() === '−∞ dB')
        expect(peak()).toBe('−∞ dB')
      }).pipe(Effect.scoped)
  )
})
