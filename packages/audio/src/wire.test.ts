import { assert, describe, it } from "@effect/vitest"
import { f32 } from "./wire.ts"

describe("f32", () => {
  it("writes the lowest byte first", () => {
    assert.deepStrictEqual(f32(0.1), [205, 204, 204, 61])
  })
})
