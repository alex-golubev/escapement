import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Option, Stream } from "effect"
import { Project, Track, TrackId, Volume } from "./Project.ts"
import { ProjectStore, ProjectStoreLayer } from "./ProjectStore.ts"

const track = Track.make({ id: TrackId.make("track") })
const project = Project.make({ tracks: [track] })
const half = Volume.make(0.5)
const double = Volume.make(2)

describe("ProjectStore", () => {
  it.effect("publishes the project after each command", () =>
    Effect.gen(function* () {
      const store = yield* ProjectStore
      const volumes = yield* store.changes.pipe(
        Stream.map(({ tracks }) => tracks[0]?.volume),
        Stream.take(3),
        Stream.runCollect,
        Effect.forkChild({ startImmediately: true })
      )
      yield* store.execute({ _tag: "SetTrackVolume", trackId: track.id, volume: half })
      yield* store.execute({ _tag: "SetTrackVolume", trackId: track.id, volume: double })
      assert.deepStrictEqual(yield* Fiber.join(volumes), [track.volume, half, double])
    }).pipe(Effect.provide(ProjectStoreLayer(project)))
  )

  it.effect("keeps the project when a command is rejected", () =>
    Effect.gen(function* () {
      const store = yield* ProjectStore
      const trackId = TrackId.make("deleted")
      const error = yield* Effect.flip(store.execute({ _tag: "SetTrackVolume", trackId, volume: half }))
      assert.strictEqual(error.trackId, trackId)
      assert.deepStrictEqual(yield* Stream.runHead(store.changes), Option.some(project))
    }).pipe(Effect.provide(ProjectStoreLayer(project)))
  )
})
