// Generated from crates/engine/src/protocol.rs by `pnpm generate`. Do not edit.
import { Schema } from "effect"
import * as Wire from "./wire.ts"

export const protocolVersion = 1139152541

export const Message = Schema.TaggedUnion({
  Play: {},
  Stop: {},
  SetVolume: { volume: Wire.F32 }
})
export type Message = typeof Message.Type

export const encodeMessage: (value: Message) => ReadonlyArray<number> = Message.match({
  Play: () => [0],
  Stop: () => [1],
  SetVolume: ({ volume }) => [2, ...Wire.f32(volume)]
})
