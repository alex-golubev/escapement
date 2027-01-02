/// <reference types="vite/client" />
import { Context, Effect, Layer, Stream } from "effect"
import engineUrl from "../../../target/wasm32-unknown-unknown/release/escapement_engine.wasm?url"
import { AudioEngineError } from "./AudioEngineError.ts"
import { type ProcessorOptions, processorName } from "./engineModule.ts"
import { loadEngine } from "./loadEngine.ts"
import { syncProject } from "./projectSync.ts"
import { encodeMessage, type Message } from "./protocol.ts"
import processorUrl from "./worklet/processor.ts?worker&url"

export interface AudioEngineShape {
  /** Browsers allow this only after the user has interacted with the page. */
  readonly play: Effect.Effect<void, AudioEngineError>
  readonly stop: Effect.Effect<void>
}

const startError = (cause: unknown) => new AudioEngineError({ message: "Audio could not be started", cause })

const makeContext = Effect.acquireRelease(Effect.try({ try: () => new AudioContext(), catch: startError }), (context) =>
  Effect.promise(() => context.close())
).pipe(
  Effect.tap((context) =>
    Effect.tryPromise({ try: () => context.audioWorklet.addModule(processorUrl), catch: startError })
  )
)

const makeNode = (context: AudioContext, processorOptions: ProcessorOptions) =>
  Effect.try({
    try: () => {
      const node = new AudioWorkletNode(context, processorName, { numberOfInputs: 0, processorOptions })
      node.connect(context.destination)
      return node
    },
    catch: startError
  })

/** Browsers that don't allow audio leave `resume` pending instead of rejecting it. */
export const resume = (context: Pick<AudioContext, "resume">) =>
  Effect.tryPromise({ try: () => context.resume(), catch: startError }).pipe(
    Effect.timeoutOrElse({
      duration: "5 seconds",
      orElse: () => Effect.fail(new AudioEngineError({ message: "The browser did not allow audio to start" }))
    })
  )

export class AudioEngine extends Context.Service<AudioEngine, AudioEngineShape>()("@escapement/audio/AudioEngine") {}

export const AudioEngineLayer = Layer.effect(
  AudioEngine,
  Effect.gen(function* () {
    const [module, context] = yield* Effect.all([loadEngine(engineUrl), makeContext], { concurrency: "unbounded" })
    const node = yield* makeNode(context, { module })
    yield* Stream.fromEventListener(node, "processorerror").pipe(
      Stream.runForEach(() => Effect.logError("The audio engine has failed")),
      Effect.forkScoped
    )

    const send = (message: Message) => Effect.sync(() => node.port.postMessage(Uint8Array.from(encodeMessage(message))))

    yield* syncProject((volume) => send({ _tag: "SetVolume", volume })).pipe(Effect.forkScoped)

    return AudioEngine.of({
      play: resume(context).pipe(Effect.andThen(send({ _tag: "Play" }))),
      stop: send({ _tag: "Stop" })
    })
  })
).pipe(Layer.tapCause(Effect.logError))
