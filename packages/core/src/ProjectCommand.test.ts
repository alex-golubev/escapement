import { assert, describe, it } from "@effect/vitest"
import { Result } from "effect"
import { Project, Track, TrackId, Volume } from "./Project.ts"
import { applyCommand, TrackNotFound } from "./ProjectCommand.ts"

const drums = Track.make({ id: TrackId.make("drums") })
const bass = Track.make({ id: TrackId.make("bass") })
const project = Project.make({ tracks: [drums, bass] })

describe("SetTrackVolume", () => {
  it.prop("changes only the volume of its track", { volume: Volume }, ({ volume }) => {
    const changed = Result.getOrThrow(applyCommand(project, { _tag: "SetTrackVolume", trackId: bass.id, volume }))
    assert.deepStrictEqual(changed, { tracks: [drums, { id: bass.id, volume }] })
    assert.strictEqual(changed.tracks[0], project.tracks[0])
  })

  it("is rejected when the track does not exist", () => {
    const trackId = TrackId.make("deleted")
    assert.deepStrictEqual(
      applyCommand(project, { _tag: "SetTrackVolume", trackId, volume: Volume.make(0.5) }),
      Result.fail(new TrackNotFound({ trackId }))
    )
  })
})
