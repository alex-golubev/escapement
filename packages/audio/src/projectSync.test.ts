import { Project, ProjectStore, Track, TrackId, Volume } from "@escapement/core"
import { assert, describe, it } from "@effect/vitest"
import { Array, Effect, Layer, Ref, Stream } from "effect"
import { syncProject } from "./projectSync.ts"

const withVolume = (volume: number) =>
  Project.make({ tracks: [Track.make({ id: TrackId.make("track"), volume: Volume.make(volume) })] })

const changes = Stream.make(Project.make({ tracks: [] }), ...Array.map([1, 0.5, 0.5, 0], withVolume))

describe("syncProject", () => {
  it.effect("sends the volume at the start and only when it changes", () =>
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<number>>([])
      yield* syncProject((volume) => Ref.update(sent, Array.append(volume)))
      assert.deepStrictEqual(yield* Ref.get(sent), [1, 0.5, 0])
    }).pipe(Effect.provide(Layer.mock(ProjectStore, { changes })))
  )
})
