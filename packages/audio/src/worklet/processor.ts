import { engineBuffers, engineExports, processorName, type ProcessorOptions } from "../engineModule.ts"

class EngineProcessor extends AudioWorkletProcessor {
  readonly #render: () => void
  readonly #output: Float32Array

  constructor({ processorOptions }: { readonly processorOptions: ProcessorOptions }) {
    super()
    const engine = engineExports(new WebAssembly.Instance(processorOptions.module))
    if (engine.create(sampleRate) === 0) {
      throw new Error(`Unsupported sample rate: ${sampleRate}`)
    }
    const { input, output } = engineBuffers(engine)
    this.#output = output
    this.#render = engine.render
    this.port.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
      input.set(data)
      if (engine.receive(data.length) === 0) {
        throw new Error("The engine rejected a message")
      }
    }
  }

  process(_inputs: Array<Array<Float32Array>>, outputs: Array<Array<Float32Array>>) {
    this.#render()
    for (const channel of outputs[0] ?? []) {
      channel.set(this.#output)
    }
    return true
  }
}

registerProcessor(processorName, EngineProcessor)
