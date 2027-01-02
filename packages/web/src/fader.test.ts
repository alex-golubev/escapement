import { Volume } from "@escapement/core"
import { assert, describe, it } from "@effect/vitest"
import { formatVolume, positionOf, volumeAt } from "./fader.ts"

describe("fader", () => {
  it.each([
    [0, "-∞ dB"],
    [0.5, "-12.0 dB"],
    [0.79, "-0.1 dB"],
    [0.795, "0.0 dB"],
    [0.8, "+0.2 dB"],
    [1, "+6.0 dB"]
  ])("shows position %d as %s", (position, text) => {
    assert.strictEqual(formatVolume(volumeAt(position)), text)
  })

  it("gives exactly the original level at its step", () => {
    assert.strictEqual(volumeAt(0.795), 1)
  })

  // The step of the original level stands for the volumes around it.
  it.prop("finds the position of every volume", { volume: Volume }, ({ volume }) => {
    assert.closeTo(volumeAt(positionOf(volume)), volume, 0.015)
  })
})
