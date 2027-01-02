// Generated from crates/engine/src/wasm.rs by `pnpm generate`. Do not edit.
export type EngineExports = {
  readonly memory: WebAssembly.Memory
  readonly protocol_version: () => number
  readonly input_ptr: () => number
  readonly input_len: () => number
  readonly output_ptr: () => number
  readonly output_len: () => number
  readonly create: (sample_rate: number) => 0 | 1
  readonly receive: (len: number) => 0 | 1
  readonly render: () => void
  readonly echo: (len: number) => number
}
