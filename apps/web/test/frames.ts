import type { DspLoad, Heard } from '@escapement/engine'
import { defaultTempo } from '@escapement/engine-description'
import { Duration, Effect, Layer, Option, Schedule } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { TestAnimationFrames } from 'effect/ui/html/testing'
import { vi } from 'vitest'
import { type Draw, Frames, makeFrames } from '../src/components/frames'
import { EngineState, type Frame, Measuring } from '../src/services/engine-host'

/** What a test's frame shows; the rest as a new engine stands. */
export interface Shown {
  /** Which engine: 1 unless told. */
  readonly engine?: number
  /** The master's, none before the engine played a block. */
  readonly peaks?: readonly [number, number]
  readonly overs?: readonly [number, number]
  readonly heard?: Heard
  readonly dspLoad?: DspLoad
}

/** A frame as the engine host reads it. */
export const frameOf = ({ engine = 1, peaks, overs = [0, 0], heard, dspLoad }: Shown = {}): Frame => ({
  engine,
  telemetry: Option.getOrUndefined(
    Option.map(Option.fromUndefinedOr(peaks), (master) => ({
      blocks: 1,
      epoch: 0,
      lostEvents: 0,
      lostNotes: 0,
      heapCalls: 0,
      peaks: master,
      playing: true,
      position: 0,
      loopTicks: 0,
      tempo: defaultTempo,
      streamLost: false,
      overs,
      meters: [],
      frame: 0,
      load: { burst: 0, busy: 0, blocks: 0, longest: 0 }
    }))
  ),
  meters: new Map(),
  heard,
  stats: undefined,
  dspLoad
})

/** Heard at `tick`, at a new engine's tempo. */
export const heardAt = (tick: number, playing = true): Heard => ({ tick, loop: 0, tempo: defaultTempo, playing })

const patience = Duration.seconds(2)

/** Waits, a millisecond at a time, until `done`; not so by `patience`, the test fails, saying `what` it waited for. */
export const until = (done: () => boolean, what = `${done}`) => {
  // Made at the call, so its stack names the test's line.
  const failure = new Error(`Not so in ${Duration.format(patience)}: ${what}`)
  return Effect.sync(done).pipe(
    Effect.repeat({ until: (met) => met, schedule: Schedule.spaced('1 millis') }),
    Effect.timeout(patience),
    Effect.mapError(() => failure),
    Effect.orDie
  )
}

/**
 * The page's frames as a test reads them to what it mounts: the engine ready and measuring, each draw counted.
 * `show` reads `frame` on the next frame, `after` ms on.
 */
export const testFrames = () => {
  const registry = AtomRegistry.make()
  const state = Atom.make<EngineState>(EngineState.Ready()).pipe(Atom.keepAlive)
  const measuring = Atom.make<Measuring>('on').pipe(Atom.keepAlive)
  const host: { frame: Frame | undefined } = { frame: undefined }
  const clock = TestAnimationFrames.make()
  const drawing = vi.fn()
  const layer = Layer.effect(
    Frames,
    Effect.map(makeFrames({ state, measuring, frame: () => host.frame }, registry, clock), (made) => ({
      ...made,
      draw: (draw: Draw) => Effect.andThen(Effect.sync(drawing), made.draw(draw))
    }))
  )
  const show = (frame: Frame | undefined, after = 16) =>
    Effect.sync(() => {
      host.frame = frame
      clock.fire(after)
    })
  return { registry, state, measuring, layer, show, drawing }
}

/** A new element on the page, gone at the end of the scope. */
export const container = Effect.acquireRelease(
  Effect.sync(() => document.body.appendChild(document.createElement('div'))),
  (element) => Effect.sync(() => element.remove())
)
