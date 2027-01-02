import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { Track, TrackId, Volume } from "./Project.ts"

describe("Volume", () => {
  it.each([0, 1, 2])("can be %d", (volume) => {
    assert.isTrue(Schema.is(Volume)(volume))
  })

  it.each([-0.001, 2.001, NaN])("cannot be %d", (volume) => {
    assert.isFalse(Schema.is(Volume)(volume))
  })
})

describe("Track", () => {
  it("keeps the level by default", () => {
    assert.strictEqual(Track.make({ id: TrackId.make("track") }).volume, 1)
  })
})
