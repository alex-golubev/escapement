import { Effect } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { AudioEngineError } from "./AudioEngineError.ts"
import { engineExports } from "./engineModule.ts"
import { protocolVersion } from "./protocol.ts"

const instantiate = Effect.fnUntraced(
  function* (url: string) {
    const response = yield* HttpClient.get(url)
    const { arrayBuffer } = yield* HttpClientResponse.filterStatusOk(response)
    const bytes = yield* arrayBuffer
    const { module, instance } = yield* Effect.tryPromise(() => WebAssembly.instantiate(bytes))
    return { module, engine: engineExports(instance) }
  },
  Effect.mapError((cause) => new AudioEngineError({ message: "The audio engine could not be loaded", cause }))
)

/** Loads the engine and checks that it was built for the same protocol. */
export const loadEngine = Effect.fn("loadEngine")(function* (url: string) {
  const { module, engine } = yield* instantiate(url)
  if (engine.protocol_version() !== protocolVersion) {
    return yield* new AudioEngineError({ message: "The audio engine does not match this version of the application" })
  }
  return module
})
