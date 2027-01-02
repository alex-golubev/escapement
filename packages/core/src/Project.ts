import { Effect, Schema } from "effect"

/** A multiplier: 0 is silence, 1 keeps the level, 2 adds 6 dB. */
export const Volume = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 2 })).pipe(Schema.brand("Volume"))
export type Volume = typeof Volume.Type

export const TrackId = Schema.String.pipe(Schema.brand("TrackId"))
export type TrackId = typeof TrackId.Type

export const Track = Schema.Struct({
  id: TrackId,
  volume: Volume.pipe(Schema.withConstructorDefault(Effect.succeed(Volume.make(1))))
})
export type Track = typeof Track.Type

export const Project = Schema.Struct({
  tracks: Schema.Array(Track)
})
export type Project = typeof Project.Type
