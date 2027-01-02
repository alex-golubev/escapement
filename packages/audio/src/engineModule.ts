import type { EngineExports } from "./engineExports.ts"

export const processorName = "escapement-engine"

export interface ProcessorOptions {
  readonly module: WebAssembly.Module
}

// TypeScript can't see inside a WebAssembly module, so the type comes from the Rust source.
export const engineExports = (instance: WebAssembly.Instance): EngineExports => instance.exports as EngineExports

/** The engine never grows its memory, so these views stay valid. */
export const engineBuffers = (engine: EngineExports) => ({
  input: new Uint8Array(engine.memory.buffer, engine.input_ptr(), engine.input_len()),
  output: new Float32Array(engine.memory.buffer, engine.output_ptr(), engine.output_len())
})
