import { Array, Schema } from "effect"

const maximum = 3.4028234663852886e38

/** A number that fits in 32 bits. Precision beyond that is lost. */
export const F32 = Schema.Finite.check(Schema.isBetween({ minimum: -maximum, maximum }))

/** Encodes a number as postcard does: four bytes, the lowest first. */
export const f32 = (value: number): ReadonlyArray<number> => {
  const view = new DataView(new ArrayBuffer(4))
  view.setFloat32(0, value, true)
  return Array.fromIterable(new Uint8Array(view.buffer))
}
