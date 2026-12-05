import { type SoundLibrary, SoundStatus } from '@escapement/compiler'
import { type SamplePcm, SampleUnavailable } from '@escapement/engine'
import { Sha256 } from '@escapement/engine-description'
import { Context, Effect, Option } from 'effect'
import { Digest } from 'effect/crypto'
import { HttpClient, HttpClientResponse } from 'effect/http'
// Built in, so TypeScript knows its fields: a field renamed by `pnpm samples` breaks this page's build.
import manifest from '../../../../samples/manifest.json'

// Vite finds every sample and gives each its URL, by its path from here.
const found = import.meta.glob<string>('../../../../samples/*.wav', { query: '?url', import: 'default', eager: true })

/** Each sample's URL, by its file's name: its path from here is written only in the glob, which a test checks. */
export const sampleUrls: ReadonlyMap<string, string> = new Map(
  Object.entries(found).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url])
)

/** What loading a sample takes from the page: the network, and a hash. */
export type SampleLoading = HttpClient.HttpClient | Digest.Digest

/** Those two alone, taken where the loads are made. */
export const sampleLoading = Effect.map(
  Effect.context<SampleLoading>(),
  Context.pick(HttpClient.HttpClient, Digest.Digest)
)

/** What a client's error says went wrong underneath, if anything. */
const causeOf = (reason: object) =>
  Option.flatMap(
    Option.liftPredicate(reason, (reason) => 'cause' in reason),
    ({ cause }) => Option.fromNullishOr(cause)
  )

/** A step that fails as the sample's error rather than stopping the page. */
const couldNot = (what: string) => (cause: unknown) =>
  new SampleUnavailable({ message: `could not ${what}: ${String(cause)}` })

/** The start of a hash: enough to tell samples apart. */
const shortHash = (sha256: string) => `${sha256.slice(0, 12)}…`

/** The decoded channels themselves, handed over without a copy: the buffer is empty after. */
const pcmOf = (audio: AudioBuffer): SamplePcm => ({
  sampleRate: audio.sampleRate,
  channels: Array.from({ length: audio.numberOfChannels }, (_, channel) => audio.getChannelData(channel))
})

type ManifestEntry = (typeof manifest.samples)[number]

/** What a sample takes of the audio context. */
type Decoding = Pick<BaseAudioContext, 'decodeAudioData'>

/** Fetched, checked against the manifest and decoded at the context's rate, anew each time. */
const manifestLoad = (context: Decoding, { file, sha256: expected }: ManifestEntry) =>
  Effect.gen(function* () {
    const url = yield* Effect.fromOption(
      Option.fromNullishOr(sampleUrls.get(file)),
      () => new SampleUnavailable({ message: `${file} is not in samples/` })
    )
    const bytes = yield* HttpClient.get(url).pipe(
      Effect.flatMap(HttpClientResponse.filterStatusOk),
      Effect.flatMap((response) => response.arrayBuffer),
      // The browser's own words are under the client's.
      Effect.mapError((error) => couldNot(`load ${file}`)([error, ...Option.toArray(causeOf(error.reason))].join(': ')))
    )
    const digest = yield* Digest.Digest
    // A sound is known by its hash: under another file it would be another sound.
    yield* digest.digestHex(Digest.sha256, new Uint8Array(bytes)).pipe(
      // A browser that won't hash fails the sound, not the page.
      Effect.catchDefect((cause) => Effect.fail(couldNot(`hash ${file}`)(cause))),
      Effect.filterOrFail(
        (sha256) => sha256 === expected,
        (sha256) =>
          new SampleUnavailable({ message: `${file} is ${shortHash(sha256)}, the manifest has ${shortHash(expected)}` })
      )
    )
    // Decoding takes the bytes over, so it comes after the hash.
    const audio = yield* Effect.tryPromise({
      try: () => context.decodeAudioData(bytes),
      catch: couldNot(`decode ${file}`)
    })
    return pcmOf(audio)
  })

/** What a sound that didn't get into the engine says; nothing for one stored or evicted. */
const lostText = (name: string) =>
  SoundStatus.$match({
    Stored: () => Option.none(),
    Evicted: () => Option.none(),
    Refused: ({ reason }) => Option.some(`The engine refused the sound ${name}: ${reason}`),
    Unavailable: ({ message }) => Option.some(`The sound ${name} didn't load: ${message}`),
    Missing: () => Option.some(`The library has no sound ${name}`)
  })

/** The manifest's samples as the compiler takes them, each loaded by the context; one that doesn't get in is logged. */
export const manifestLibrary = (context: Decoding, loading: Context.Context<SampleLoading>): SoundLibrary => {
  const samples = new Map(
    manifest.samples.map((entry) => [
      Sha256(entry.sha256),
      { name: entry.name, load: Effect.provide(manifestLoad(context, entry), loading) }
    ])
  )
  const sample = (hash: Sha256) => Option.fromUndefinedOr(samples.get(hash))
  return {
    load: (hash) => Option.map(sample(hash), ({ load }) => load),
    show: (hash, status) =>
      Option.match(
        lostText(Option.match(sample(hash), { onNone: () => shortHash(hash), onSome: ({ name }) => name }))(status),
        { onNone: () => Effect.void, onSome: (text) => Effect.logWarning(text) }
      )
  }
}
