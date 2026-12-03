import { describe, expect, it } from '@effect/vitest'
import { Effect, Fiber } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { TestAnimationFrames } from 'effect/ui/html/testing'
import { vi } from 'vitest'
import { type Draw, makeFrames } from '../../src/components/frames'
import { masterMeter } from '../../src/components/meter-board'
import { EngineState, type Frame, type Measuring } from '../../src/services/engine-host'
import { frameOf } from '../frames'

/** The page's frames over a host the test drives: its state, whether it measures, and the frame it reads. */
const framesOver = Effect.gen(function* () {
  const registry = AtomRegistry.make()
  const state = Atom.make<EngineState>(EngineState.Starting({ afterFailure: false })).pipe(Atom.keepAlive)
  const measuring = Atom.make<Measuring>('on').pipe(Atom.keepAlive)
  const host: { frame: Frame | undefined } = { frame: frameOf() }
  const clock = TestAnimationFrames.make()
  const frames = yield* makeFrames({ state, measuring, frame: () => host.frame }, registry, clock)
  const draw = vi.fn<Draw>()
  const drawing = yield* Effect.forkChild(frames.draw(draw))
  yield* Effect.yieldNow
  /** Sets the engine's state, and lets the loop follow it. */
  const set = (to: EngineState) =>
    Effect.sync(() => registry.set(state, to)).pipe(Effect.andThen(Effect.yieldNow), Effect.andThen(Effect.yieldNow))
  return { registry, measuring, host, clock, frames, draw, drawing, set }
})

const ready = EngineState.Ready()

describe('Frames', () => {
  it.effect(
    'draws every frame while the sound is ready, once with none when it stops; a draw starts from the last',
    () =>
      Effect.gen(function* () {
        const { host, clock, frames, draw, drawing, set } = yield* framesOver
        const seen = () => draw.mock.calls.map(([drawn]) => [drawn.frame, drawn.time])
        // At once, with nothing read yet; no frames while the sound starts.
        clock.fire()
        expect(seen()).toEqual([[undefined, 0]])
        yield* set(ready)
        const first = frameOf({ peaks: [0.5, 0] })
        host.frame = first
        clock.fire()
        clock.fire()
        expect(seen()).toEqual([
          [undefined, 0],
          [first, 32],
          [first, 48]
        ])
        // A draw added now starts from that frame.
        const later = vi.fn<Draw>()
        const laterDrawing = yield* Effect.forkChild(frames.draw(later))
        yield* Effect.yieldNow
        expect(later.mock.calls.map(([drawn]) => drawn.frame)).toEqual([first])
        yield* Fiber.interrupt(laterDrawing)
        yield* set(EngineState.Starting({ afterFailure: true }))
        clock.fire()
        expect(seen().slice(3)).toEqual([[undefined, 48]])
        expect(later).toHaveBeenCalledTimes(1)
        // Interrupted, a draw is no longer called.
        yield* Fiber.interrupt(drawing)
        yield* set(ready)
        clock.fire()
        expect(draw).toHaveBeenCalledTimes(4)
      })
  )

  it.effect('a frame carries the DSP load only while it is measured', () =>
    Effect.gen(function* () {
      const { registry, measuring, host, clock, draw, set } = yield* framesOver
      yield* set(ready)
      const dspLoad = { share: 0.2, longest: 0.3, broke: false }
      host.frame = frameOf({ dspLoad })
      clock.fire()
      expect(draw.mock.lastCall?.[0].frame?.dspLoad).toEqual(dspLoad)
      registry.set(measuring, 'waiting')
      clock.fire()
      expect(draw.mock.lastCall?.[0].frame).toMatchObject({ engine: 1, dspLoad: undefined })
    })
  )

  it.effect("puts out a meter's lamps, and draws the last frame again", () =>
    Effect.gen(function* () {
      const { host, clock, frames, draw, set } = yield* framesOver
      yield* set(ready)
      host.frame = frameOf({ peaks: [1, 1], overs: [0, 0] })
      clock.fire()
      host.frame = frameOf({ peaks: [1, 1], overs: [1, 1] })
      clock.fire()
      const last = draw.mock.lastCall?.[0]
      expect([last?.board.lit(masterMeter, 0), last?.board.lit(masterMeter, 1)]).toEqual([true, true])
      yield* frames.putOut(masterMeter)
      expect(draw.mock.lastCall?.[0]).toBe(last)
      expect([last?.board.lit(masterMeter, 0), last?.board.lit(masterMeter, 1)]).toEqual([false, false])
    })
  )
})
