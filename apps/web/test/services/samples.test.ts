import { SoundStatus } from '@escapement/compiler'
import { Sha256 } from '@escapement/engine-description'
import { Effect, Layer, Logger } from 'effect'
import { Digest } from 'effect/crypto'
import { FetchHttpClient } from 'effect/http'
import { expect, test, vi } from 'vitest'
import manifest from '../../../../samples/manifest.json'
import { manifestLibrary, sampleUrls } from '../../src/services/samples'

test("every sample of the manifest is found, with a URL to fetch it by: the glob's path is where the samples are", () => {
  expect(manifest.samples.length).toBeGreaterThan(0)
  expect(manifest.samples.filter(({ file }) => !sampleUrls.has(file)).map(({ file }) => file)).toEqual([])
})

test("a sound that doesn't get into the engine is logged by its name, one the library hasn't by its hash; one stored or evicted isn't", () => {
  const log = vi.fn<(options: Logger.Options<unknown>) => void>()
  const [{ name, sha256 }] = manifest.samples
  const sample = Sha256(sha256)
  return Effect.gen(function* () {
    const loading = yield* Layer.build(Layer.mergeAll(FetchHttpClient.layer, Digest.layerWebCrypto))
    const library = manifestLibrary({ decodeAudioData: () => Promise.reject(new Error('Not here')) }, loading)
    yield* library.show(sample, SoundStatus.Stored())
    yield* library.show(sample, SoundStatus.Evicted())
    yield* library.show(sample, SoundStatus.Refused({ reason: 'InvalidValue' }))
    yield* library.show(sample, SoundStatus.Unavailable({ message: 'could not load it' }))
    yield* library.show(Sha256('ab'.repeat(32)), SoundStatus.Missing())
    expect(log.mock.calls.map(([{ logLevel, message }]) => [logLevel, message])).toEqual([
      ['Warn', [`The engine refused the sound ${name}: InvalidValue`]],
      ['Warn', [`The sound ${name} didn't load: could not load it`]],
      ['Warn', [`The library has no sound ${'ab'.repeat(6)}…`]]
    ])
  }).pipe(Effect.scoped, Effect.provide(Logger.layer([Logger.make(log)])), Effect.runPromise)
})
