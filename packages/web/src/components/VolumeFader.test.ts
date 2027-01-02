import { Track, TrackId } from "@escapement/core"
import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Slider, SliderEvents } from "effect/ui/kit"
import { volumeAt } from "../fader.ts"
import { ResetAfterMoves, SetTrackVolume, VolumeFader, VolumeFaderMessage } from "./VolumeFader.ts"

const trackId = TrackId.make("track")
const at = (position: number) => ({ track: Track.make({ id: trackId, volume: volumeAt(position) }) })
const request = (position: number) => SetTrackVolume.make({ trackId, volume: volumeAt(position) })
const moved = (value: number) => SliderEvents.Moved({ value })
const finished = VolumeFaderMessage.FinishedSetTrackVolume()
const slider = HtmlLocator.role("slider", { name: "Volume" })

describe("VolumeFader", () => {
  it.effect("keeps the requested position until the project has it", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(VolumeFader, at(0.5))
      scene
        .childEmit(Slider, moved(0.505))
        .expectExact(request(0.505))
        .keepPending(SetTrackVolume)
        .childEmit(Slider, moved(0.51))
        .expectExact(request(0.505), request(0.51))
        .keepPending(SetTrackVolume)
        .expect(slider)
        .toHaveValue("0.51")
        .resolve(SetTrackVolume, finished)
        .resolve(SetTrackVolume, finished)
        .props(at(0.505))
        .expect(slider)
        .toHaveValue("0.51")
        .props(at(0.51))
        .props(at(0.2))
        .expect(slider)
        .toHaveValue("0.2")
    })
  )

  it.effect("follows the project after a request that changes nothing", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(VolumeFader, at(0.795))
      scene
        .fire(slider, "dblclick")
        .resolve(ResetAfterMoves, VolumeFaderMessage.Reset())
        .expectExact(request(0.795))
        .resolve(SetTrackVolume, finished)
        .props(at(0.2))
        .expect(slider)
        .toHaveValue("0.2")
    })
  )
})
