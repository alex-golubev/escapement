import { AudioEngine, AudioEngineLayer } from "@escapement/audio"
import { Effect, Layer, Schema } from "effect"
import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Button } from "effect/ui/kit"

export const TransportMessage = UiSchema.TaggedEnum({
  SucceededLoadEngine: {},
  FailedLoadEngine: {},
  ClickedPlay: {},
  ClickedStop: {},
  SucceededStartPlayback: {},
  FailedStartPlayback: { reason: Schema.String }
})

/** Completes when the engine is ready, since a command waits for its services. */
export class LoadEngine extends Command.Service<LoadEngine>()("transport/LoadEngine", { success: TransportMessage }) {}

export const LoadEngineLayer = LoadEngine.toLayer(
  AudioEngine.useSync(() => () => Effect.succeed(TransportMessage.SucceededLoadEngine()))
)

export class StartPlayback extends Command.Service<StartPlayback>()("transport/StartPlayback", {
  success: TransportMessage
}) {}

export const StartPlaybackLayer = StartPlayback.toLayer(
  AudioEngine.useSync(
    (engine) => () =>
      engine.play.pipe(
        Effect.match({
          onSuccess: () => TransportMessage.SucceededStartPlayback(),
          onFailure: ({ message }) => TransportMessage.FailedStartPlayback({ reason: message })
        })
      )
  )
)

export class StopPlayback extends Command.Service<StopPlayback>()("transport/StopPlayback", {}) {}

export const StopPlaybackLayer = StopPlayback.toLayer(AudioEngine.useSync((engine) => () => engine.stop))

export const TransportNoDeps = Html.component({
  name: "Transport",
  model: Schema.Struct({
    status: Schema.Literals(["Loading", "Stopped", "Playing", "Unavailable"]),
    error: Schema.NullOr(Schema.String)
  }),
  message: TransportMessage
}).make({
  init: ($) => $.set({ status: "Loading", error: null }).run(LoadEngine.make()),
  update: {
    SucceededLoadEngine: ($) => $.evolve({ status: "Stopped" }),
    FailedLoadEngine: ($) => $.evolve({ status: "Unavailable", error: "Audio is unavailable" }),
    ClickedPlay: ($) => $.evolve({ error: null }).run(StartPlayback.make()),
    ClickedStop: ($) => $.evolve({ status: "Stopped" }).run(StopPlayback.make()),
    SucceededStartPlayback: ($) => $.evolve({ status: "Playing" }),
    FailedStartPlayback: ($, { reason }) => $.evolve({ error: reason })
  },
  view: (h, { status, error }) =>
    h.section.attr("aria-label", "Transport").children(
      Button(h, {
        props: {
          disabled: status === "Loading" || status === "Unavailable" || h.isRunning(StartPlayback),
          // Keeps the keyboard focus while playback starts.
          focusableWhenDisabled: true
        },
        onPress: status === "Playing" ? TransportMessage.ClickedStop() : TransportMessage.ClickedPlay()
      }).children(status === "Playing" ? "Stop" : "Play"),
      error !== null && h.p.attr("role", "alert").children(error)
    )
})

export const Transport = Component.provide(
  TransportNoDeps,
  Layer.mergeAll(LoadEngineLayer, StartPlaybackLayer, StopPlaybackLayer).pipe(Layer.provide(AudioEngineLayer)),
  { onFailure: () => TransportMessage.FailedLoadEngine() }
)
