import { Project, ProjectStore, ProjectStoreLayer, Track, TrackId, Volume } from "@escapement/core"
import { assert, layer } from "@effect/vitest"
import { Effect, Layer, Option, Stream } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { Mixer } from "./Mixer.ts"

const withVolume = (volume: number) =>
  Project.make({ tracks: [Track.make({ id: TrackId.make("track"), volume: Volume.make(volume) })] })

const slider = HtmlLocator.role("slider", { name: "Volume" })
const level = HtmlLocator.role("status")

const assertProject = Effect.fnUntraced(function* (expected: Project) {
  const store = yield* ProjectStore
  assert.deepStrictEqual(yield* Stream.runHead(store.changes), Option.some(expected))
})

layer(ProjectStoreLayer(withVolume(0.25)).pipe(Layer.provideMerge(TestHost.layer())), { buildPerTest: true })(
  "Mixer",
  (it) => {
    it.effect("shows the volume of the project", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Mixer, {})
        yield* play.expect(slider).toHaveValue("0.5")
        yield* play.expect(slider).toHaveAttribute("aria-valuetext", "-12.0 dB")
        yield* play.expect(level).toHaveText("-12.0 dB")
      })
    )

    it.effect("changes the volume of the project", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Mixer, {})
        yield* play.type(slider, "1")
        yield* assertProject(withVolume(2))
        yield* play.expect(level).toHaveText("+6.0 dB")
      })
    )

    it.effect("moves with the keyboard", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Mixer, {})
        yield* play.keydown(slider, "End")
        yield* assertProject(withVolume(2))
        yield* play.keydown(slider, "Home")
        yield* assertProject(withVolume(0))
        yield* play.expect(level).toHaveText("-∞ dB")
      })
    )

    it.effect("returns to the original level on a double click", () =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Mixer, {})
        yield* play.fire(slider, "dblclick")
        yield* assertProject(withVolume(1))
        yield* play.expect(level).toHaveText("0.0 dB")
      })
    )
  }
)
