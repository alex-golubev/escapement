import type { Heard } from '@escapement/engine'
import { defaultTempo } from '@escapement/engine-description'
import { Boolean, Context, Effect, FiberHandle, Layer, Option, type Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { Mount } from 'effect/ui'
import { HtmlSubscription } from 'effect/ui/html'
import { EngineHost, EngineState, type Frame } from '../services/engine-host'
import { type MeterBoard, type MeterKey, meterBoard, sides } from './meter-board'

/** What a frame draws from. */
export interface Drawn {
  /** The engine's, none while no engine is ready. */
  readonly frame: Frame | undefined
  readonly board: MeterBoard
  /** In ms, on the clock of the page's frames. */
  readonly time: number
}

/** Draws straight into the DOM, past the view: only into what the view draws once and leaves alone. */
export type Draw = (drawn: Drawn) => void

/** As a new engine stands: at the start, at its own tempo, stopped. */
const standing: Heard = { tick: 0, loop: 0, tempo: defaultTempo, playing: false }

/** Where a frame hears the arrangement, stopped or playing; with none heard yet, where a new engine stands. */
export const heardOf = (frame: Frame | undefined): Heard =>
  Option.getOrElse(Option.fromUndefinedOr(frame?.heard), () => standing)

/** Where frames come from: the engine host, or a test's stand-in. */
export type FrameSource = Pick<EngineHost, 'state' | 'frame' | 'measuring'>

export interface FramesShape {
  /** Draws on every frame, and at once from the last, until interrupted. */
  readonly draw: (draw: Draw) => Effect.Effect<never>
  /** Puts out the lamps of `owner`'s meter, and draws the last frame again. */
  readonly putOut: (owner: MeterKey) => Effect.Effect<void>
}

/**
 * The page's frames: one loop while the sound is ready, each frame read once and handed to every draw. A frame carries
 * the DSP load only while it is measured: a burst finished after measuring stopped is no news.
 */
export const makeFrames = (
  source: FrameSource,
  registry: AtomRegistry.AtomRegistry,
  frames: HtmlSubscription.AnimationFrames
): Effect.Effect<FramesShape, never, Scope.Scope> =>
  Effect.gen(function* () {
    const board = meterBoard()
    const page: { readonly draws: Set<Draw>; last: Drawn } = {
      draws: new Set(),
      last: { frame: undefined, board, time: frames.now() }
    }
    const drawAll = (frame: Frame | undefined, time: number) => {
      board.follow(frame)
      page.last = { frame, board, time }
      page.draws.forEach((draw) => draw(page.last))
    }
    const read = () =>
      Option.getOrUndefined(
        Option.map(Option.fromUndefinedOr(source.frame()), (frame) =>
          Boolean.match(registry.get(source.measuring) === 'on', {
            onTrue: () => frame,
            onFalse: () => ({ ...frame, dspLoad: undefined })
          })
        )
      )
    const loop = Effect.acquireUseRelease(
      Effect.sync(() => frames.listen((time) => drawAll(read(), time))),
      () => Effect.never,
      (stop) =>
        Effect.sync(() => {
          stop()
          drawAll(undefined, frames.now())
        })
    )
    const run = yield* FiberHandle.makeRuntime<never, never, void>()
    const follow = (state: EngineState) => {
      const ready = EngineState.$is('Ready')(state)
      // Nothing in its place stops the loop; a loop running goes on.
      run(Boolean.match(ready, { onTrue: () => loop, onFalse: () => Effect.void }), { onlyIfMissing: ready })
    }
    yield* Effect.acquireRelease(
      Effect.sync(() => registry.subscribe(source.state, follow, { immediate: true })),
      (unsubscribe) => Effect.sync(unsubscribe)
    )
    return {
      draw: (draw) =>
        Effect.acquireUseRelease(
          Effect.sync(() => page.draws.add(draw)),
          // A draw that fails at once is let go of with its element.
          () => Effect.sync(() => draw(page.last)).pipe(Effect.andThen(Effect.never)),
          () => Effect.sync(() => page.draws.delete(draw))
        ),
      putOut: (owner) =>
        Effect.sync(() => {
          sides.forEach((side) => board.putOut(owner, side))
          page.draws.forEach((draw) => draw(page.last))
        })
    }
  })

export class Frames extends Context.Service<Frames, FramesShape>()('components/Frames') {
  /** Over the engine host and the page's own frames: provided where the page mounts, so it gets the window's. */
  static readonly layer = Layer.effect(
    Frames,
    Effect.gen(function* () {
      return yield* makeFrames(
        yield* EngineHost,
        yield* AtomRegistry.AtomRegistry,
        yield* HtmlSubscription.AnimationFrames
      )
    })
  )
}

/** A mount that draws its element on every frame while the element lives, as `drawer` sets it up for the element. */
export const frameMount = <const Name extends string>(name: Name, drawer: (node: HTMLElement) => Draw) =>
  Mount.make(name, {}, (node: HTMLElement) => Effect.flatMap(Frames, (frames) => frames.draw(drawer(node))))
