import { compile } from '@escapement/compiler'
import {
  Command,
  compileEngine,
  DeviceEdit,
  type DspLoad,
  dspLoadReader,
  type EngineEvent,
  type EngineFailure,
  type EngineLoadError,
  type EngineStartError,
  type Heard,
  heardTickReader,
  measureLoad,
  NodeHandle,
  noPlace,
  type Place,
  PlacePress,
  type PlaybackStats,
  playbackStatsOf,
  type Send,
  type Telemetry,
  type Transaction
} from '@escapement/engine'
import { Tick } from '@escapement/engine-description'
import type { Id } from '@escapement/model'
import {
  Boolean,
  Cause,
  Clock,
  Context,
  Data,
  Duration,
  Effect,
  Fiber,
  FiberHandle,
  FiberSet,
  Layer,
  Match,
  Option,
  Ref,
  Schedule,
  Schema,
  Stream
} from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { AudioOutput, type OutputEngine } from './audio-output'
import { AudioThreadHung, type BuildThreadHung, hangs, startInTime } from './hang-watch'
import { LoadClocks } from './load-clocks'
import { Preferences } from './preferences'
import { PageReopen } from './reopen'
import { manifestLines, type SampleLine, type ShowSample, withStatus } from './samples'
import { ProjectSession } from './session'

/** How an engine's run fails, besides a bug. */
export type RunFailure = EngineStartError | EngineFailure | AudioThreadHung | BuildThreadHung

/** Why the watchdog gave up: the module didn't load, the first engine didn't start, or engines failed too often. */
export const GaveUp = Schema.Literals(['load', 'start', 'often'])
export type GaveUp = typeof GaveUp.Type

export type EngineState = Data.TaggedEnum<{
  /** After a failure, an engine in place of the one that failed; otherwise the first. */
  Starting: { readonly afterFailure: boolean }
  /** Built from the project. */
  Ready: {}
  Failed: { readonly cause: Cause.Cause<RunFailure | EngineLoadError>; readonly gaveUp: GaveUp }
  /** Its audio thread hung: nothing touches the context any more, and the page reopens unless it hung too often. */
  Hung: { readonly error: AudioThreadHung }
}>

export const EngineState = Data.taggedEnum<EngineState>()

/** What the watchdog has done since the page opened, or since the tab did, if the page reopened after a hang. */
export interface Restarts {
  /** Times it started a new engine after a failure, or reopened the page. */
  readonly count: number
  /** Why the engine failed before the last of them; none before the first. */
  readonly last: Option.Option<Cause.Cause<RunFailure>>
  /** Milliseconds from the page learning of the last failure to the new engine playing; none until it plays. */
  readonly backInMs: Option.Option<number>
}

/** An engine event as the page lists it: the number tells it apart from the same event again. */
export interface ShownEvent {
  readonly number: number
  readonly event: EngineEvent
}

/** What a frame draws, read once per frame. */
export interface Frame {
  /** Which engine it is, counted from the page's opening: each starts its board's counts afresh. */
  readonly engine: number
  /** None until the engine has played a block. */
  readonly telemetry: Telemetry | undefined
  /** Whose meter each node in the telemetry has, a track's by ID, by the node's handle. */
  readonly meters: ReadonlyMap<NodeHandle, Id>
  /** Where the transport is heard now, playing or standing; none before it is heard. */
  readonly heard: Heard | undefined
  /** Counts the browser keeps up to date; none where it reports none. */
  readonly stats: PlaybackStats | undefined
  /** The engine's last burst measured; none until one is. */
  readonly dspLoad: DspLoad | undefined
}

/** Whether the DSP load is measured now, or why not: not playing or hidden, switched off, or 4 cores or fewer. */
export const Measuring = Schema.Literals(['on', 'waiting', 'off', 'few-cores'])
export type Measuring = typeof Measuring.Type

/** On this many cores or fewer, the clock's busy core would take one from the sound. */
const fewCores = 4

/** Where Play stands: while the sound wakes, it waits for it. */
export const Transport = Schema.Literals(['stopped', 'starting', 'playing'])
export type Transport = typeof Transport.Type

/**
 * The engine, from when the page opens to when it closes: built from the project at once, on an AudioContext that
 * stays asleep until Play wakes it. An engine that fails is replaced by a new one on the same context, until the third
 * failure within a minute. One whose audio thread hangs makes the page reopen, playing on if it played, until the third
 * hang within a minute.
 */
export interface EngineHost {
  /** Failed once the watchdog gives up; hung for good once the page no longer reopens. */
  readonly state: Atom.Atom<EngineState>
  readonly restarts: Atom.Atom<Restarts>
  /** Whether the engine's context runs: asleep until Play wakes it, unless the browser lets it run at once. */
  readonly awake: Atom.Atom<boolean>
  /** Each engine plays the arrangement as this says. */
  readonly transport: Atom.Atom<Transport>
  /** Plays on from where it stands, waking the sound first, or pauses it; nothing while it wakes or isn't ready. */
  readonly togglePlay: Effect.Effect<void>
  /** Stops it, a Play still waking the sound too, back at its start in one change; nothing while it isn't ready. */
  readonly stop: Effect.Effect<void>
  /** Puts the arrangement back at its start, playing on if it plays; nothing while the engine isn't ready. */
  readonly toStart: Effect.Effect<void>
  /** Wakes the sound if it sleeps, as a note played by hand needs it; nothing while the engine isn't ready. */
  readonly wake: Effect.Effect<void>
  /** A device edit and a live edit the engine must refuse. */
  readonly sendBadCommand: Effect.Effect<void>
  /** Panics the engine's audio thread, for the watchdog to recover from. */
  readonly panicAudio: Effect.Effect<void>
  /** Panics the engine's build thread, as `panicAudio` does the audio thread. */
  readonly panicBuild: Effect.Effect<void>
  /** Hangs the engine's audio thread, for the watchdog to recover from. */
  readonly hangAudio: Effect.Effect<void>
  /** Hangs the engine's build thread, as `hangAudio` does the audio thread. */
  readonly hangBuild: Effect.Effect<void>
  /** Breaks the engine's command stream, for the watchdog to recover from. */
  readonly breakStream: Effect.Effect<void>
  readonly samples: Atom.Atom<ReadonlyArray<SampleLine>>
  /** The newest events first, since the page opened: an engine's stay after it fails, to show what came before. */
  readonly events: Atom.Atom<ReadonlyArray<ShownEvent>>
  /** Cheap enough for every frame; none without an engine. */
  readonly frame: () => Frame | undefined
  readonly measuring: Atom.Atom<Measuring>
  /** Switches measuring the DSP load off, or on again, kept in this browser; nothing on too few cores. */
  readonly toggleMeasuring: Effect.Effect<void>
}

export const EngineHost = Context.Service<EngineHost>('EngineHost')

/** The engine's module, compiled from when the page opens, apart from the project's load. */
export interface EngineModule {
  readonly module: Effect.Effect<WebAssembly.Module, EngineLoadError>
}

export const EngineModule = Context.Service<EngineModule>('EngineModule')

export const engineModuleLayer = Layer.effect(
  EngineModule,
  Effect.map(Effect.forkScoped(compileEngine), (compiling) => ({ module: Fiber.join(compiling) }))
)

/** Newest first. */
const shownEvents = 8

/** A device edit and a live edit for node 0, a handle the compiler never hands out: both refused. */
const badEdits: Transaction = {
  edits: [DeviceEdit.DestroyNode({ node: NodeHandle(0) })],
  commands: [Command.SetParam({ node: NodeHandle(0), param: 1, value: 0 })]
}

const ringFull = Effect.logWarning('The command ring is full')

/** Warns when the command ring had no room: whether it was written is the caller's to act on. */
const warnedSend =
  (send: Send, warn: () => void): Send =>
  (transaction) =>
    Boolean.match(send(transaction), {
      onTrue: () => true,
      onFalse: () => {
        warn()
        return false
      }
    })

/** The watchdog gives up on this many failures within `failureWindowNanos`. */
const failureLimit = 3

/** A minute. */
const failureWindowNanos = 60_000_000_000n

/** A minute of the time of day, which goes on across a reopening, unlike the page's own clocks. */
const hangWindowMillis = 60_000

/** How often a new engine is looked at until it plays, after a failure: a browser's chained timers go no oftener. */
const backEvery = Duration.millis(4)

const millisSince = (start: bigint, now: bigint) => Number(now - start) / 1_000_000

/** One engine from its start to the next restart, and what plays it. */
interface Run {
  readonly send: Send
  readonly frame: () => Frame
  readonly breakStream: () => boolean
}

export const engineHostLayer = Layer.effect(
  EngineHost,
  Effect.gen(function* () {
    const registry = yield* AtomRegistry.AtomRegistry
    const { project, listening, played, auditions } = yield* ProjectSession
    const { module: compiled } = yield* EngineModule
    const { context, startEngine, library } = yield* AudioOutput
    const clocks = yield* LoadClocks
    const { measureLoad: measureOn, setMeasureLoad } = yield* Preferences
    const { taken, reopen } = yield* PageReopen
    // A page reopened after a hang starts in place of the engine that hung.
    const state = Atom.make<EngineState>(EngineState.Starting({ afterFailure: Option.isSome(taken) })).pipe(
      Atom.keepAlive
    )
    // Playing on needs a context that runs without a click: a reopened page has the click the page before it had.
    const playsOn: Transport = Boolean.match(
      Option.exists(taken, ({ playing }) => playing) && context.state === 'running',
      {
        onTrue: () => 'playing',
        onFalse: () => 'stopped'
      }
    )
    const transport = Atom.make<Transport>(playsOn).pipe(Atom.keepAlive)
    const playing = Atom.make((get) => get(transport) === 'playing').pipe(Atom.keepAlive)
    /** Stops the arrangement where it is. */
    const stopped = () => registry.set(transport, 'stopped')
    const halt = Effect.sync(stopped)
    /** Where this page last put the position: each put a press of its own, so an engine takes it once. */
    const place = Atom.make<Place>(noPlace).pipe(Atom.keepAlive)
    /** The position put at the arrangement's start, by a press after the last, 0 left out as no press. */
    const backToStart = () =>
      registry.update(place, ({ press }) => ({ press: PlacePress((press % (2 ** 32 - 1)) + 1), tick: Tick(0) }))
    const samples = Atom.make(manifestLines).pipe(Atom.keepAlive)
    const events = Atom.make<ReadonlyArray<ShownEvent>>([]).pipe(Atom.keepAlive)
    const restarts = Atom.make<Restarts>(
      Option.match(taken, {
        onNone: () => ({ count: 0, last: Option.none(), backInMs: Option.none() }),
        onSome: ({ restarts, hang }) => ({
          count: restarts,
          last: Option.some(Cause.fail(new AudioThreadHung({ message: hang }))),
          backInMs: Option.none()
        })
      })
    ).pipe(Atom.keepAlive)
    const current = Atom.make(Option.none<Run>()).pipe(Atom.keepAlive)

    const show: ShowSample = (name, status) =>
      Effect.sync(() => registry.update(samples, (lines) => withStatus(lines, name, status)))
    const sounds = library(show)
    const stats = Option.getOrUndefined(playbackStatsOf(context))

    /** Whether the context runs: the compiler holds its changes while it doesn't. */
    const running = Atom.make(context.state === 'running').pipe(Atom.keepAlive)
    const followState = () => registry.set(running, context.state === 'running')
    yield* Effect.acquireRelease(
      Effect.sync(() => context.addEventListener('statechange', followState)),
      () => Effect.sync(() => context.removeEventListener('statechange', followState))
    )

    const measuring = Atom.make(
      (get): Measuring =>
        Boolean.match(clocks.cores > fewCores, {
          onFalse: () => 'few-cores',
          onTrue: () =>
            Boolean.match(get(measureOn), {
              onFalse: () => 'off',
              onTrue: () =>
                Boolean.match(get(playing) && get(running) && get(clocks.seen), {
                  onTrue: () => 'on',
                  onFalse: () => 'waiting'
                })
            })
        })
    ).pipe(Atom.keepAlive)
    /** An engine's load clock: its thread while measuring is on or waits for play, its bursts only while on. */
    const clockFor = (clock: SharedArrayBuffer, forget: () => void) =>
      Effect.gen(function* () {
        const run = yield* FiberHandle.makeRuntime<never, never, void>()
        const thread = clocks
          .thread(clock)
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("The load clock stopped: the DSP load isn't measured", cause)
            )
          )
        const follow = (now: Measuring) => {
          measureLoad(clock, now === 'on')
          Boolean.match(now === 'on', { onTrue: () => {}, onFalse: forget })
          const kept = now === 'on' || now === 'waiting'
          // A run of nothing in its place stops the thread; a thread running goes on.
          run(Boolean.match(kept, { onTrue: () => thread, onFalse: () => Effect.void }), { onlyIfMissing: kept })
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => registry.subscribe(measuring, follow, { immediate: true })),
          (unsubscribe) => Effect.sync(unsubscribe)
        )
      })

    /**
     * Since the sound went silent, on the monotonic clock: the first failure while playing that no engine has made good
     * yet, however many failed to start after it.
     */
    const silentSince = yield* Ref.make(Option.none<bigint>())

    /** How long since `since` once the engine plays; nothing if the arrangement stops first. */
    const backIn = (engine: OutputEngine, since: bigint) => {
      const plays = () => engine.readTelemetry()?.playing === true
      return Effect.void.pipe(
        Effect.repeat({ while: () => !plays() && registry.get(playing), schedule: Schedule.spaced(backEvery) }),
        Effect.andThen(Ref.set(silentSince, Option.none())),
        Effect.andThen(
          Clock.monotonicTimeNanos.pipe(
            Effect.flatMap((now) =>
              Effect.sync(() =>
                registry.update(restarts, (counted) => ({ ...counted, backInMs: Option.some(millisSince(since, now)) }))
              )
            ),
            Effect.when(Effect.sync(plays))
          )
        )
      )
    }

    const engines = yield* Ref.make(0)

    /** Until it fails, or the page closes; either stops its engine. */
    const run = (module: WebAssembly.Module, afterFailure: boolean) =>
      Effect.gen(function* () {
        registry.set(state, EngineState.Starting({ afterFailure }))
        const number = yield* Ref.updateAndGet(engines, (count) => count + 1)
        registry.set(samples, manifestLines)
        const engine = yield* startInTime(startEngine(module))
        // From the compiler's sending, which isn't Effect's.
        const warn = yield* FiberSet.makeRuntime<never>()
        const send = warnedSend(engine.send, () => warn(ringFull))
        const compiler = yield* compile(
          project,
          { listening, holds: played, playing, place, auditions },
          { send, storeSample: engine.storeSample, evictSample: engine.evictSample, running },
          sounds
        )
        const tickHeard = heardTickReader(context)
        const dspLoadOf = dspLoadReader(engine.loadClock, context.sampleRate)
        yield* clockFor(engine.loadClock, dspLoadOf.forget)
        const started: Run = {
          send,
          frame: () => {
            const telemetry = engine.readTelemetry()
            const heard = Option.getOrUndefined(tickHeard(telemetry, performance.now()))
            const meters = Option.match(Option.fromUndefinedOr(telemetry), {
              onNone: () => new Map(),
              onSome: ({ epoch }) => compiler.meters(epoch)
            })
            const dspLoad = Option.getOrUndefined(dspLoadOf.read(telemetry, stats?.underrunEvents ?? 0))
            return { engine: number, telemetry, meters, heard, stats, dspLoad }
          },
          breakStream: engine.breakStream
        }
        yield* Effect.acquireRelease(
          Effect.sync(() => {
            registry.set(current, Option.some(started))
            registry.set(state, EngineState.Ready())
          }),
          () => Effect.sync(() => registry.set(current, Option.none()))
        )
        yield* Effect.flatMap(
          Ref.get(silentSince),
          Option.match({
            onNone: () => Effect.void,
            onSome: (since) => Effect.asVoid(Effect.forkScoped(backIn(engine, since)))
          })
        )
        const eventLog = Stream.runForEach(engine.events, (event) =>
          Effect.sync(() =>
            registry.update(events, (shown) =>
              [{ number: (shown[0]?.number ?? 0) + 1, event }, ...shown].slice(0, shownEvents)
            )
          )
        )
        // A failure to read events is a bug and stops the engine.
        yield* Effect.raceAllFirst([engine.failure, eventLog, compiler.failure, hangs(engine, context)])
        // None of them ends but by failing; one that did would leave the page without an engine.
        return yield* Effect.die(new Error('The engine stopped without failing'))
      }).pipe(Effect.scoped, Effect.provideService(AtomRegistry.AtomRegistry, registry))

    /** Nothing plays the arrangement, and Play can't be pressed. */
    const giveUp = (cause: Cause.Cause<RunFailure>, gaveUp: GaveUp) =>
      Effect.sync(() => registry.set(state, EngineState.Failed({ cause, gaveUp }))).pipe(Effect.andThen(halt))

    /**
     * The engine let go of its audio thread, and the page reopens in a new process, which the thread doesn't follow;
     * playing, it plays on. On the `failureLimit`th hang within the window it stays instead, stopped, with a context
     * nothing may touch, as it does if it can't take along how often it hung.
     */
    const hung = (error: AudioThreadHung) =>
      Effect.gen(function* () {
        registry.set(state, EngineState.Hung({ error }))
        const now = yield* Clock.currentTimeMillis
        const before = Option.match(taken, { onNone: () => [], onSome: ({ hangs }) => hangs })
        const recent = [...before.filter((at) => now - at < hangWindowMillis), now]
        const restarted = registry.get(restarts).count + 1
        yield* Boolean.match(recent.length >= failureLimit, {
          onTrue: () => halt,
          onFalse: () =>
            reopen({ hangs: recent, playing: registry.get(playing), restarts: restarted, hang: error.message }).pipe(
              Effect.catch((cannot) =>
                Effect.logError("The page couldn't reopen after the hang", cannot).pipe(Effect.andThen(halt))
              )
            )
        })
      })

    /**
     * Engines one after another, each in place of one that failed, until `failureLimit` fail within the window. A first
     * start that fails isn't tried again: it would fail the same way.
     */
    const watched = (
      module: WebAssembly.Module,
      failures: ReadonlyArray<bigint>,
      afterFailure: boolean
    ): Effect.Effect<void> =>
      run(module, afterFailure).pipe(
        Effect.catchCause((cause) =>
          Boolean.match(Cause.hasInterruptsOnly(cause), {
            onTrue: () => Effect.void,
            onFalse: () =>
              Effect.logError(cause).pipe(
                // Unlike the time of day, it never jumps.
                Effect.andThen(Clock.monotonicTimeNanos),
                Effect.tap((now) =>
                  Effect.andThen(
                    Effect.sync(() =>
                      registry.update(restarts, (counted) => ({ ...counted, backInMs: Option.none() }))
                    ),
                    Ref.update(silentSince, (since) =>
                      Option.orElse(since, () => Option.liftPredicate(now, () => registry.get(playing)))
                    )
                  )
                ),
                Effect.flatMap((now) => {
                  const recent = [...failures.filter((at) => now - at < failureWindowNanos), now]
                  const restart = () =>
                    Boolean.match(recent.length >= failureLimit, {
                      onTrue: () => giveUp(cause, 'often'),
                      onFalse: () =>
                        Effect.andThen(
                          Effect.sync(() =>
                            registry.update(restarts, (counted) => ({
                              ...counted,
                              count: counted.count + 1,
                              last: Option.some(cause)
                            }))
                          ),
                          watched(module, recent, true)
                        )
                    })
                  return Option.match(Cause.findErrorOption(cause), {
                    // A bug.
                    onNone: restart,
                    onSome: (error) =>
                      Match.valueTags(error, {
                        AudioThreadHung: hung,
                        // A first start that fails isn't tried again: it would fail the same way.
                        EngineStartError: () =>
                          Boolean.match(failures.length === 0, {
                            onTrue: () => giveUp(cause, 'start'),
                            onFalse: restart
                          }),
                        ProcessorError: restart,
                        BuildThreadError: restart,
                        CommandStreamError: restart,
                        BuildThreadHung: restart
                      })
                  })
                })
              )
          })
        )
      )

    // The page draws meanwhile.
    yield* Effect.forkScoped(
      compiled.pipe(
        // Interrupted, as the page closes, it didn't fail.
        Effect.tapCause((cause) =>
          Effect.logError(cause).pipe(
            Effect.andThen(Effect.sync(() => registry.set(state, EngineState.Failed({ cause, gaveUp: 'load' })))),
            Effect.when(Effect.sync(() => !Cause.hasInterruptsOnly(cause)))
          )
        ),
        Effect.andThen((module) => watched(module, [], Option.isSome(taken))),
        Effect.ignore
      )
    )

    const withRun = (use: (run: Run) => Effect.Effect<void>) =>
      Effect.suspend(() => Option.match(registry.get(current), { onNone: () => Effect.void, onSome: use }))

    // Each press that breaks the engine has its own number: a panic's message names it.
    const presses = yield* Ref.make(0)
    const pressing = (send: (run: Run, code: number) => void) =>
      withRun((run) =>
        Effect.flatMap(
          Ref.updateAndGet(presses, (count) => count + 1),
          (code) => Effect.sync(() => send(run, code))
        )
      )

    const wake = Effect.promise(() => context.resume()).pipe(
      // One that runs is left alone: its audio thread may have hung, and the page would wait for it.
      Effect.when(Effect.sync(() => context.state !== 'running')),
      // At once, not at its event: what was held while asleep goes before the transport.
      Effect.andThen(Effect.sync(followState))
    )

    const whenReady = <E>(effect: Effect.Effect<void, E>) =>
      effect.pipe(Effect.when(Effect.sync(() => EngineState.$is('Ready')(registry.get(state)))), Effect.asVoid)

    /** What a press of Play does, by where it stands. */
    const playPress: Record<Transport, Effect.Effect<void>> = {
      stopped: Effect.sync(() => registry.set(transport, 'starting')).pipe(
        Effect.andThen(wake),
        // A context that won't wake leaves the arrangement stopped.
        Effect.onError(() => halt),
        Effect.andThen(
          Effect.sync(() => registry.set(transport, 'playing')).pipe(
            // Unless a failure stopped it meanwhile.
            Effect.when(Effect.sync(() => registry.get(transport) === 'starting'))
          )
        ),
        Effect.asVoid
      ),
      // The sound wakes already.
      starting: Effect.void,
      playing: halt
    }

    return {
      state,
      restarts,
      awake: running,
      transport,
      // As the buttons: an engine that isn't ready isn't pressed.
      togglePlay: Effect.suspend(() => playPress[registry.get(transport)]).pipe(whenReady),
      stop: Effect.sync(() =>
        Atom.batch(() => {
          stopped()
          backToStart()
        })
      ).pipe(whenReady),
      toStart: Effect.sync(backToStart).pipe(whenReady),
      wake: whenReady(wake),
      sendBadCommand: withRun((run) => Effect.sync(() => void run.send(badEdits))),
      panicAudio: pressing((run, code) => void run.send({ commands: [Command.PanicAudio({ code })] })),
      panicBuild: pressing((run, code) => void run.send({ edits: [DeviceEdit.PanicBuild({ code })] })),
      hangAudio: pressing((run, code) => void run.send({ commands: [Command.HangAudio({ code })] })),
      hangBuild: pressing((run, code) => void run.send({ edits: [DeviceEdit.HangBuild({ code })] })),
      breakStream: withRun((run) =>
        Effect.flatMap(Effect.sync(run.breakStream), (written) => ringFull.pipe(Effect.when(Effect.succeed(!written))))
      ),
      samples,
      events,
      frame: () => Option.getOrUndefined(Option.map(registry.get(current), ({ frame }) => frame())),
      measuring,
      toggleMeasuring: Effect.suspend(() => setMeasureLoad(!registry.get(measureOn))).pipe(
        Effect.when(Effect.sync(() => registry.get(measuring) !== 'few-cores')),
        Effect.asVoid
      )
    } satisfies EngineHost
  })
)
