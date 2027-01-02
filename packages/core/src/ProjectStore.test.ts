import { assert, describe, it } from "@effect/vitest"
import { Effect, Option, Queue, Stream } from "effect"
import { Project, Track, TrackId, Volume } from "./Project.ts"
import { ProjectStore, ProjectStoreLayer } from "./ProjectStore.ts"

const track = Track.make({ id: TrackId.make("track") })
const project = Project.make({ tracks: [track] })
const half = Volume.make(0.5)
const double = Volume.make(2)
const withVolume = (volume: Volume) => Project.make({ tracks: [Track.make({ id: track.id, volume })] })

describe("ProjectStore", () => {
  it.effect("publishes the project after each command", () =>
    Effect.gen(function* () {
      const store = yield* ProjectStore
      const seen = yield* Stream.toQueue(store.changes, { capacity: "unbounded" })
      assert.deepStrictEqual(yield* Queue.take(seen), project)
      yield* store.execute({ _tag: "SetTrackVolume", trackId: track.id, volume: half })
      assert.deepStrictEqual(yield* Queue.take(seen), withVolume(half))
      yield* store.execute({ _tag: "SetTrackVolume", trackId: track.id, volume: double })
      assert.deepStrictEqual(yield* Queue.take(seen), withVolume(double))
    }).pipe(Effect.provide(ProjectStoreLayer(project)))
  )

  it.effect("skips to the latest project for a slow subscriber", () =>
    Effect.gen(function* () {
      const store = yield* ProjectStore
      const next = yield* Stream.toPull(store.changes)
      assert.deepStrictEqual(yield* next, [project])
      yield* store.execute({ _tag: "SetTrackVolume", trackId: track.id, volume: half })
      yield* store.execute({ _tag: "SetTrackVolume", trackId: track.id, volume: double })
      assert.deepStrictEqual(yield* next, [withVolume(double)])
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
