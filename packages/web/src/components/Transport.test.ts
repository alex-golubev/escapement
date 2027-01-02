import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Component } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { LoadEngine, StartPlayback, StopPlayback, TransportMessage, TransportNoDeps } from "./Transport.ts"

const play = HtmlLocator.role("button", { name: "Play" })
const stop = HtmlLocator.role("button", { name: "Stop" })
const alert = HtmlLocator.role("alert")

const ready = HtmlScene.make(TransportNoDeps, {}).pipe(
  Effect.map((scene) => scene.resolve(LoadEngine, TransportMessage.SucceededLoadEngine()))
)

describe("Transport", () => {
  it.effect("cannot play until the engine is ready", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TransportNoDeps, {})
      scene
        .keepPending(LoadEngine)
        .expect(play)
        .toHaveAttribute("aria-disabled", "true")
        .click(play)
        .expectIgnored()
        .resolve(LoadEngine, TransportMessage.SucceededLoadEngine())
        .click(play)
        .expectExact(StartPlayback)
        .resolve(StartPlayback, TransportMessage.SucceededStartPlayback())
    })
  )

  it.effect("cannot play without the engine", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TransportNoDeps, {})
      scene
        .resolve(LoadEngine, TransportMessage.FailedLoadEngine())
        .expect(play)
        .toHaveAttribute("aria-disabled", "true")
        .expect(alert)
        .toHaveText("Audio is unavailable")
    })
  )

  it.effect("plays and stops", () =>
    Effect.gen(function* () {
      const scene = yield* ready
      scene
        .click(play)
        .expectExact(StartPlayback)
        .expect(play)
        .toHaveAttribute("aria-disabled", "true")
        .resolve(StartPlayback, TransportMessage.SucceededStartPlayback())
        .click(stop)
        .expectExact(StopPlayback)
        .resolve(StopPlayback, Component.noop)
        .expect(play)
        .toBeEnabled()
    })
  )

  // The native attribute would drop the keyboard focus.
  it.effect("is never disabled natively", () =>
    Effect.gen(function* () {
      const scene = yield* ready
      scene
        .click(play)
        .expect(play)
        .toHaveAttribute("disabled", false)
        .resolve(StartPlayback, TransportMessage.SucceededStartPlayback())
    })
  )

  it.effect("shows why playback did not start and allows another attempt", () =>
    Effect.gen(function* () {
      const scene = yield* ready
      scene
        .click(play)
        .resolve(StartPlayback, TransportMessage.FailedStartPlayback({ reason: "Audio could not be started" }))
        .expect(alert)
        .toHaveText("Audio could not be started")
        .click(play)
        .expect(alert)
        .toBeAbsent()
        .resolve(StartPlayback, TransportMessage.SucceededStartPlayback())
        .expect(stop)
        .toBeEnabled()
    })
  )
})
