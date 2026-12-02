import { RingBuffer } from 'ringbuf.js'
import { expect } from 'vitest'

// Tests reach past the protocol into the threads' shared memory. Like the protocol, this is plain JS.

export const waitingBytes = (storage: SharedArrayBuffer) => new RingBuffer(storage, Uint8Array).availableRead()

export const takeBytes = (storage: SharedArrayBuffer) => {
  const ring = new RingBuffer(storage, Uint8Array)
  const bytes = new Uint8Array(ring.availableRead())
  ring.pop(bytes)
  return bytes
}

/** The bytes put into the ring as they are, whatever the protocol makes of them. */
export const putBytes = (storage: SharedArrayBuffer, bytes: Uint8Array) => {
  expect(new RingBuffer(storage, Uint8Array).push(bytes), 'The ring has room for the bytes').toBe(bytes.length)
}

export const fillWords = (board: SharedArrayBuffer, word: number, from: number) => {
  new Uint32Array(board).fill(word, from)
}
