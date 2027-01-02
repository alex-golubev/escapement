import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { resume } from "./AudioEngine.ts"

describe("resume", () => {
  it.effect("fails when the browser does not answer", () =>
    Effect.gen(function* () {
      const pending = Promise.withResolvers<void>().promise
      const fiber = yield* resume({ resume: () => pending }).pipe(Effect.flip, Effect.forkChild)
      yield* TestClock.adjust("5 seconds")
      const error = yield* Fiber.join(fiber)
      assert.strictEqual(error.message, "The browser did not allow audio to start")
    })
  )

  it.effect("fails when the browser refuses", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(resume({ resume: () => Promise.reject(new Error("closed")) }))
      assert.strictEqual(error.message, "Audio could not be started")
    })
  )
})
