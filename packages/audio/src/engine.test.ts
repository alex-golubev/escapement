import { Volume } from "@escapement/core"
import { assert, layer } from "@effect/vitest"
import { Array, Effect, Number } from "effect"
import { FetchHttpClient } from "effect/http"
import engineUrl from "../../../target/wasm32-unknown-unknown/release/escapement_engine.wasm?url&inline"
import { engineBuffers, engineExports } from "./engineModule.ts"
import { loadEngine } from "./loadEngine.ts"
import { encodeMessage, Message } from "./protocol.ts"

const makeEngine = Effect.gen(function* () {
  const module = yield* loadEngine(engineUrl)
  const engine = engineExports(yield* Effect.promise(() => WebAssembly.instantiate(module)))
  const { input, output } = engineBuffers(engine)
  const write = (bytes: ReadonlyArray<number>) => {
    input.set(bytes)
    return bytes.length
  }
  return {
    create: engine.create,
    receive: (bytes: ReadonlyArray<number>) => engine.receive(write(bytes)),
    echo: (bytes: ReadonlyArray<number>) => Array.fromIterable(input.subarray(0, engine.echo(write(bytes)))),
    peak: (blocks: number) =>
      Array.reduce(Array.range(1, blocks), 0, (peak) => {
        engine.render()
        return Array.reduce(output, peak, (peak, sample) => Number.max(peak, Math.abs(sample)))
      })
  }
})

layer(FetchHttpClient.layer)("engine", (it) => {
  it.effect.prop("reads every message as it was written", { message: Message }, ({ message }) =>
    Effect.gen(function* () {
      const engine = yield* makeEngine
      const bytes = encodeMessage(message)
      assert.deepStrictEqual(engine.echo(bytes), [...bytes])
    })
  )

  it.effect("plays a tone until it is stopped", () =>
    Effect.gen(function* () {
      const engine = yield* makeEngine
      assert.strictEqual(engine.create(48_000), 1)
      assert.strictEqual(engine.peak(10), 0)
      assert.strictEqual(engine.receive(encodeMessage({ _tag: "Play" })), 1)
      engine.peak(10)
      assert.closeTo(engine.peak(10), 0.2, 0.001)
      assert.strictEqual(engine.receive(encodeMessage({ _tag: "Stop" })), 1)
      engine.peak(10)
      assert.strictEqual(engine.peak(10), 0)
    })
  )

  it.effect("plays at the volume it was given", () =>
    Effect.gen(function* () {
      const engine = yield* makeEngine
      assert.strictEqual(engine.create(48_000), 1)
      assert.strictEqual(engine.receive(encodeMessage({ _tag: "Play" })), 1)
      Array.forEach([2, 0.5, 0], (volume) => {
        assert.strictEqual(engine.receive(encodeMessage({ _tag: "SetVolume", volume })), 1)
        engine.peak(10)
        assert.closeTo(engine.peak(10), 0.2 * volume, 0.001)
      })
    })
  )

  it.effect.prop("accepts every volume that a project can have", { volume: Volume }, ({ volume }) =>
    Effect.gen(function* () {
      const engine = yield* makeEngine
      assert.strictEqual(engine.create(48_000), 1)
      assert.strictEqual(engine.receive(encodeMessage({ _tag: "SetVolume", volume })), 1)
    })
  )

  it.effect("rejects invalid input", () =>
    Effect.gen(function* () {
      const engine = yield* makeEngine
      assert.strictEqual(engine.receive(encodeMessage({ _tag: "Play" })), 0, "no engine yet")
      assert.strictEqual(engine.create(NaN), 0)
      assert.strictEqual(engine.create(48_000), 1)
      assert.strictEqual(engine.receive([]), 0)
      assert.strictEqual(engine.receive([200]), 0)
      assert.strictEqual(engine.receive([0, 0]), 0, "trailing bytes")
      assert.strictEqual(engine.receive([2, 0, 0]), 0, "incomplete number")
      assert.strictEqual(engine.receive(encodeMessage({ _tag: "SetVolume", volume: NaN })), 0)
    })
  )

  it.effect("fails to load a file that is not an engine", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(loadEngine("data:application/wasm;base64,AAAA"))
      assert.strictEqual(error.message, "The audio engine could not be loaded")
    })
  )
})
