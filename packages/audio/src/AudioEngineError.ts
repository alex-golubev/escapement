import { Schema } from "effect"

export class AudioEngineError extends Schema.TaggedError<AudioEngineError, { readonly brand: unique symbol }>()(
  "AudioEngineError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect())
  }
) {}
