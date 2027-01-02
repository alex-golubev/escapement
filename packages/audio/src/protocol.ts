// Generated from crates/engine/src/protocol.rs by `pnpm generate`. Do not edit.
import { Schema } from "effect"

export const protocolVersion = 662885669

export const Message = Schema.TaggedUnion({
  Play: {},
  Stop: {}
})
export type Message = typeof Message.Type

export const encodeMessage: (value: Message) => ReadonlyArray<number> = Message.match({
  Play: () => [0],
  Stop: () => [1]
})
