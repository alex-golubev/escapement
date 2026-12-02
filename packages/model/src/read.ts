import {
  type AnyParam,
  defaultTempo,
  highestKey,
  lastTick,
  lowestKey,
  MidiKey,
  maxTempo,
  maxVelocity,
  minTempo,
  minVelocity,
  nearestIn,
  type ParamDescription,
  type PluginName,
  pluginNameOf,
  plugins,
  type Range,
  Sha256,
  type StripParamId,
  type StripValues,
  strip,
  Tick
} from '@escapement/engine-description'
import { Array, Boolean, Option, Order, Predicate, Schema, Struct } from 'effect'
import type * as Y from 'yjs'
import { firstColour, storedColour } from './colour'
import {
  get,
  idsOf,
  type Key,
  mapAt,
  type NoteFields,
  notesName,
  type PluginFields,
  type ProjectMaps,
  patternNotes,
  projectMaps,
  type SlotFields,
  type Stored,
  type TrackFields
} from './document'
import { Id, storedId } from './id'
import type { Clip, Master, Note, Pattern, PluginInstance, Project, Slot, Track } from './project'
import { defaultNote } from './time'
import { trackStrip } from './track-strip'

/** A place where the document holds what reading couldn't take as it is, for the UI to point at. */
export interface Replacement {
  /** From the document's top, e.g. `['tracks', id, 'instrument', 'params', 'volume']`. */
  readonly path: ReadonlyArray<string>
  readonly found: unknown
  /** What reading took instead: the default, the nearest value in range, or nothing, leaving the object out. */
  readonly read: 'default' | 'nearest' | 'skipped'
}

/** A value read from a document, and every replacement made reading it. The document itself is never changed. */
export interface Read<A> {
  readonly value: A
  readonly replacements: ReadonlyArray<Replacement>
}

type Path = ReadonlyArray<string>

/** Most values are read as found, and share this list. */
const asFound: ReadonlyArray<Replacement> = []

const read = <A>(value: A, replacements = asFound): Read<A> => ({ value, replacements })

const replacedIf = <A>(value: A, replaced: boolean, replacement: Replacement): Read<A> =>
  read(value, Boolean.match(replaced, { onTrue: () => [replacement], onFalse: () => asFound }))

/** The replacements of each read in turn. */
const replacementsOf = (reads: ReadonlyArray<Read<unknown>>): ReadonlyArray<Replacement> =>
  Boolean.match(
    reads.every(({ replacements }) => replacements.length === 0),
    { onTrue: () => asFound, onFalse: () => reads.flatMap(({ replacements }) => replacements) }
  )

const mapRead = <A, B>({ value, replacements }: Read<A>, f: (value: A) => B): Read<B> => read(f(value), replacements)

/** What `next` reads from the value, its replacements after the first's. */
const andThen = <A, B>(first: Read<A>, next: (value: A) => Read<B>): Read<B> => {
  const second = next(first.value)
  return Array.match(first.replacements, {
    onEmpty: () => second,
    onNonEmpty: (replacements) => read(second.value, [...replacements, ...second.replacements])
  })
}

const andThenSome = <A, B>(
  first: Read<Option.Option<A>>,
  next: (value: A) => Read<Option.Option<B>>
): Read<Option.Option<B>> => andThen(first, Option.match({ onNone: () => read(Option.none<B>()), onSome: next }))

const readEach = <A>(reads: ReadonlyArray<Read<A>>): Read<ReadonlyArray<A>> =>
  read(
    reads.map(({ value }) => value),
    replacementsOf(reads)
  )

interface ValueOf extends Struct.Lambda {
  <A>(self: Read<A>): A
  readonly '~lambda.in': Read<unknown>
  readonly '~lambda.out': this['~lambda.in']['value']
}
const valueOf = Struct.lambda<ValueOf>(({ value }) => value)

/** Each value under its key, and their replacements in the order of the keys. */
const readFields = <S extends Record<string, Read<unknown>>>(reads: S) =>
  read(Struct.map(reads, valueOf), replacementsOf(Object.values(reads)))

/** The tick after the last: where the latest note can end. */
export const latestEnd = lastTick + 1

// A pattern's notes are read again on each change to it: plain values and a note's shape are checked with predicates,
// at a fraction of what Schema's decoding costs. What has more to it, read once a clip or track, keeps Schema.
const finiteNumber = (found: unknown): found is number => Number.isFinite(found)
export const finite = (found: unknown) => Option.liftPredicate(found, finiteNumber)
const string = (found: unknown) => Option.liftPredicate(found, Predicate.isString)
const boolean = (found: unknown) => Option.liftPredicate(found, Predicate.isBoolean)
const identifier = Schema.decodeUnknownOption(storedId)
export const colour = Schema.decodeUnknownOption(storedColour)
const sha256 = Schema.decodeUnknownOption(Schema.String.pipe(Schema.fromBrand('Sha256', Sha256)))
const pluginRef = Schema.decodeUnknownOption(Schema.Struct({ id: Schema.Int, version: Schema.Int }))
/** What makes a note itself; the rest has defaults. */
interface NoteFieldsRead {
  readonly tick: number
  readonly len?: unknown
  readonly key?: unknown
  readonly vel?: unknown
}
const isNoteFields = (found: unknown): found is NoteFieldsRead => Predicate.isObject(found) && finiteNumber(found.tick)
const noteFields = (found: unknown) => Option.liftPredicate(found, isNoteFields)
/** What makes a clip itself: no default puts it on a track, in time, or says what it plays. */
const clipFields = Schema.decodeUnknownOption(
  Schema.Struct({
    track: Schema.NonEmptyString,
    bounds: Schema.Struct({
      tick: Schema.Finite,
      length: Schema.optionalKey(Schema.Unknown),
      offset: Schema.optionalKey(Schema.Unknown)
    }),
    pattern: Schema.NonEmptyString
  })
)

/** Nothing there is the default as it is: a document older than the field. Anything but an `A` is replaced. */
const valueOr =
  <A>(decode: (found: unknown) => Option.Option<A>) =>
  (path: Path, found: unknown, fallback: A): Read<A> =>
    Option.match(Option.fromUndefinedOr(found), {
      onNone: () => read(fallback),
      onSome: (found) =>
        Option.match(decode(found), {
          onNone: () => read(fallback, [{ path, found, read: 'default' }]),
          onSome: (value) => read(value)
        })
    })

const stringOr = valueOr(string)
const booleanOr = valueOr(boolean)
const finiteOr = valueOr(finite)
const colourOr = valueOr(colour)

/** A number past the range reads as the nearest one in it, and a whole one as the nearest whole number. */
const numberOr = (path: Path, found: unknown, range: Range, fallback: number): Read<number> =>
  andThen(finiteOr(path, found, fallback), (value) => {
    const nearest = nearestIn(range, value)
    return replacedIf(nearest, nearest !== value, { path, found, read: 'nearest' })
  })

/** The map the layout puts under `key`; something else there is replaced as `read`, and so is nothing if `required`. */
const mapUnder = <F, K extends Key<F>>(
  path: Path,
  map: Stored<F>,
  key: K,
  readAs: 'default' | 'skipped',
  required = false
): Read<Option.Option<F[K] & Y.Map<unknown>>> => {
  const found = mapAt(map, key)
  const there = get(map, key)
  return replacedIf(found, Option.isNone(found) && (there !== undefined || required), {
    path: [...path, key],
    found: there,
    read: readAs
  })
}

const readDeleted = (map: Stored<{ readonly deleted: boolean }>, path: Path = []) =>
  booleanOr([...path, 'deleted'], get(map, 'deleted'), false)

export const isDeleted = (map: Stored<{ readonly deleted: boolean }>) => readDeleted(map).value

/** The plugin the map names, if this build has it. */
export const readPluginName = (map: Stored<PluginFields>): Option.Option<PluginName> =>
  Option.flatMap(pluginRef(get(map, 'plugin')), ({ id, version }) => pluginNameOf(id, version))

/** Every parameter of the plugin and every sample with a sound; none for a plugin this build doesn't have. */
export const readInstance = (map: Stored<PluginFields>, path: Path = []): Read<Option.Option<PluginInstance>> =>
  Option.match(readPluginName(map), {
    onNone: () => read(Option.none(), [{ path: [...path, 'plugin'], found: get(map, 'plugin'), read: 'skipped' }]),
    onSome: (name) => mapRead(instanceOf(name, map, path), Option.some)
  })

/** The named plugin's instance, from its own description: its parameters and samples, and no other. */
const instanceOf = (name: PluginName, map: Stored<PluginFields>, path: Path): Read<PluginInstance> => {
  const plugin = plugins[name]
  const params: ReadonlyArray<ParamDescription> = plugin.params
  const samples: ReadonlyArray<{ readonly id: string }> = plugin.samples
  return andThen(mapUnder(path, map, 'params', 'default'), (values) =>
    andThen(mapUnder(path, map, 'samples', 'default'), (sounds) =>
      mapRead(
        readFields({
          on: booleanOr([...path, 'on'], get(map, 'on'), true),
          params: readEach(
            params.map((param) =>
              mapRead(
                Option.match(values, {
                  onNone: () => read(param.default),
                  onSome: (stored) =>
                    numberOr([...path, 'params', param.id], get(stored, param.id), param, param.default)
                }),
                (value) => [param.id, value] as const
              )
            )
          ),
          samples: readEach(
            samples.map(
              ({ id }): Read<Option.Option<readonly [string, Sha256]>> =>
                Option.match(
                  // Nothing there is no sound; anything else that isn't one is replaced.
                  Option.flatMap(sounds, (stored) => Option.fromUndefinedOr(get(stored, id))),
                  {
                    onNone: () => read(Option.none()),
                    onSome: (found) =>
                      Option.match(sha256(found), {
                        onNone: () => read(Option.none(), [{ path: [...path, 'samples', id], found, read: 'default' }]),
                        onSome: (hash) => read(Option.some([id, hash] as const))
                      })
                  }
                )
            )
          )
        }),
        ({ on, params, samples }) =>
          ({
            name,
            plugin,
            on,
            params: Object.fromEntries(params),
            samples: Object.fromEntries(Array.getSomes(samples))
          }) as PluginInstance
      )
    )
  )
}

/** None for one without a tick: no default puts it anywhere. It ends by `latestEnd`. */
export const readNote = (id: Id, found: unknown, path: Path = []): Read<Option.Option<Note>> =>
  Option.flatMap(noteFields(found), (fields) =>
    Option.map(
      Option.liftPredicate(Math.round(fields.tick), (tick) => tick >= 0 && tick <= lastTick),
      (tick) => noteOf(id, fields, tick, path)
    )
  ).pipe(
    Option.match({
      onNone: () => read(Option.none(), [{ path, found, read: 'skipped' }]),
      onSome: (note) => mapRead(note, Option.some)
    })
  )

/**
 * A note with a tick in the pattern: the rest of its fields read into range. Put together by hand: over a pattern's
 * thousands of notes, readFields costs a sixth more.
 */
const noteOf = (id: Id, fields: NoteFieldsRead, tick: number, path: Path): Read<Note> => {
  const tickRead = replacedIf(tick, tick !== fields.tick, {
    path: [...path, 'tick'],
    found: fields.tick,
    read: 'nearest'
  })
  const length = numberOr(
    [...path, 'len'],
    fields.len,
    { min: 1, max: latestEnd - tick, whole: true },
    defaultNote.length
  )
  const key = numberOr([...path, 'key'], fields.key, { min: lowestKey, max: highestKey, whole: true }, defaultNote.key)
  const velocity = numberOr([...path, 'vel'], fields.vel, { min: minVelocity, max: maxVelocity }, defaultNote.velocity)
  return read(
    { id, tick: Tick(tickRead.value), length: length.value, key: MidiKey(key.value), velocity: velocity.value },
    replacementsOf([tickRead, length, key, velocity])
  )
}

const byId = Order.mapInput(Order.String, ({ id }: { readonly id: Id }) => id)

/** Every note that has a tick, by ID. */
export const readNotes = (notes: Stored<Record<string, NoteFields>>, path: Path = []): Read<ReadonlyArray<Note>> =>
  mapRead(readEach(idsOf(notes).map((id) => readNote(id, get(notes, id), [...path, id]))), (found) =>
    Array.sort(Array.getSomes(found), byId)
  )

export interface Ordered<A> {
  readonly order: string
  readonly value: A
}

/** By fractional index, and by ID where two clients picked the same one. */
export const inOrder = <A extends { readonly id: Id }>(entries: ReadonlyArray<Ordered<A>>): ReadonlyArray<A> =>
  Array.sort(
    entries,
    Order.combine<Ordered<A>>(
      Order.mapInput(Order.String, ({ order }) => order),
      Order.mapInput(byId, ({ value }) => value)
    )
  ).map(({ value }) => value)

/** The live map under `id`; one that isn't a map is replaced. */
const liveEntry = <F extends { readonly deleted: boolean }>(
  path: Path,
  map: Stored<Record<string, Stored<F>>>,
  id: Id
): Read<Option.Option<Stored<F>>> =>
  andThenSome(mapUnder(path, map, id, 'skipped'), (entry) =>
    mapRead(readDeleted(entry, [...path, id]), (deleted) => Option.liftPredicate(entry, () => !deleted))
  )

/** Every parameter of a strip of these descriptions, from the map's keys of their IDs. */
const readStrip = (
  map: Stored<Partial<StripValues>>,
  params: ReadonlyArray<AnyParam & { readonly id: StripParamId }>,
  path: Path
): Read<StripValues> =>
  mapRead(
    readEach(
      params.map((param) =>
        mapRead(numberOr([...path, param.id], get(map, param.id), param, param.default), (value) => [param.id, value])
      )
    ),
    (entries) => Object.fromEntries(entries) as StripValues
  )

export const readTrack = (
  tracks: Stored<Record<string, Stored<TrackFields>>>,
  id: Id
): Read<Option.Option<Ordered<Track>>> => {
  const path = ['tracks', id]
  return andThenSome(liveEntry(['tracks'], tracks, id), (map) =>
    mapRead(
      readFields({
        name: stringOr([...path, 'name'], get(map, 'name'), ''),
        colour: colourOr([...path, 'colour'], get(map, 'colour'), firstColour),
        mute: booleanOr([...path, 'mute'], get(map, 'mute'), false),
        strip: readStrip(map, trackStrip, path),
        instrument: andThenSome(mapUnder(path, map, 'instrument', 'skipped', true), (instrument) =>
          readInstance(instrument, [...path, 'instrument'])
        ),
        order: stringOr([...path, 'order'], get(map, 'order'), '')
      }),
      ({ order, ...track }) => Option.some({ value: { id, ...track }, order })
    )
  )
}

export const readPatternNotes = (doc: Y.Doc, id: Id) => readNotes(patternNotes(doc, id), [notesName(id)])

/** How far into its pattern's rounds a clip may start: whole, no further either way than the last tick. */
const clipOffset = { min: -lastTick, max: lastTick, whole: true }

/**
 * A clip's own length, whole and ending by `latestEnd`, as near as it can be; none while it has none, and for one that
 * isn't a number, which is replaced: the clip is then as long as its pattern.
 */
const clipLength = (path: Path, found: unknown, tick: number): Read<Option.Option<number>> =>
  Option.match(Option.fromUndefinedOr(found), {
    onNone: () => read(Option.none()),
    onSome: (found) =>
      Option.match(finite(found), {
        onNone: () => read(Option.none(), [{ path, found, read: 'default' }]),
        onSome: (value) => {
          const nearest = nearestIn({ min: 1, max: latestEnd - tick, whole: true }, value)
          return replacedIf(Option.some(nearest), nearest !== value, { path, found, read: 'nearest' })
        }
      })
  })

/**
 * A live clip, on a track and of a pattern by their IDs, from a tick in range, the nearest whole one; none for one
 * without them.
 */
export const readClip = (clips: ProjectMaps['clips'], id: Id): Read<Option.Option<Clip>> => {
  const path = ['clips', id]
  return andThenSome(liveEntry(['clips'], clips, id), (map) => {
    const found = { track: get(map, 'track'), bounds: get(map, 'bounds'), pattern: get(map, 'pattern') }
    return Option.flatMap(clipFields(found), ({ track, bounds, pattern }) =>
      Option.map(
        Option.liftPredicate(Math.round(bounds.tick), (tick) => tick >= 0 && tick <= lastTick),
        (tick) =>
          mapRead(
            readFields({
              tick: replacedIf(Tick(tick), tick !== bounds.tick, {
                path: [...path, 'bounds'],
                found: bounds,
                read: 'nearest'
              }),
              ownLength: clipLength([...path, 'bounds', 'length'], bounds.length, tick),
              offset: numberOr([...path, 'bounds', 'offset'], bounds.offset, clipOffset, 0)
            }),
            (fields): Option.Option<Clip> => Option.some({ id, track: Id(track), pattern: Id(pattern), ...fields })
          )
      )
    ).pipe(Option.getOrElse(() => read(Option.none<Clip>(), [{ path, found, read: 'skipped' }])))
  })
}

/**
 * The clips on the live tracks given, by ID. What is replaced reading one is told unless it is on a track not live,
 * which no one sees, as a deleted track's clips are hidden with it.
 */
export const readClips = (clips: ProjectMaps['clips'], tracks: ReadonlyArray<Id>): Read<ReadonlyArray<Clip>> => {
  const live = new Set<unknown>(tracks)
  const seen = (id: Id) =>
    Option.match(mapAt(clips, id), {
      onNone: () => true,
      onSome: (map) => !Predicate.isString(get(map, 'track')) || live.has(get(map, 'track'))
    })
  return mapRead(
    readEach(
      idsOf(clips).map((id) =>
        Boolean.match(seen(id), {
          onTrue: () => readClip(clips, id),
          onFalse: () => read(readClip(clips, id).value)
        })
      )
    ),
    (found) =>
      Array.sort(
        Array.getSomes(found).filter(({ track }) => live.has(track)),
        byId
      )
  )
}

/** A slot whose plugin this build doesn't have is left out. */
const readSlot = (
  path: Path,
  slots: Stored<Record<string, Stored<SlotFields>>>,
  id: Id
): Read<Option.Option<Ordered<Slot>>> =>
  andThenSome(liveEntry(path, slots, id), (map) =>
    andThenSome(readInstance(map, [...path, id]), (instance) =>
      mapRead(stringOr([...path, id, 'order'], get(map, 'order'), ''), (order) =>
        Option.some({ value: { ...instance, id }, order })
      )
    )
  )

/** Its slots missing or broken, it has none: the sound goes straight out. */
export const readMaster = (map: ProjectMaps['master']): Read<Master> => {
  const path = ['master']
  return andThen(mapUnder(path, map, 'slots', 'default'), (slots) =>
    readFields({
      strip: readStrip(map, strip, path),
      slots: Option.match(slots, {
        onNone: () => read<ReadonlyArray<Slot>>([]),
        onSome: (found) =>
          mapRead(readEach(idsOf(found).map((id) => readSlot([...path, 'slots'], found, id))), (slots) =>
            inOrder(Array.getSomes(slots))
          )
      })
    })
  )
}

export const readTempo = (meta: ProjectMaps['meta']) =>
  numberOr(['meta', 'bpm'], get(meta, 'bpm'), { min: minTempo, max: maxTempo }, defaultTempo)

/** The ID the project was made with; none in a project made before projects had one, or with something else there. */
export const readProjectId = (doc: Y.Doc): Option.Option<Id> => identifier(get(projectMaps(doc).meta, 'id'))

/** Replacements are told in the order of the project's parts. */
export const readProject = (doc: Y.Doc): Read<Project> => {
  const { meta, tracks, clips, master } = projectMaps(doc)
  const tracksRead = mapRead(readEach(idsOf(tracks).map((id) => readTrack(tracks, id))), (found) =>
    inOrder(Array.getSomes(found))
  )
  const clipsRead = readClips(
    clips,
    tracksRead.value.map(({ id }) => id)
  )
  const patterns = readEach(
    Array.sort(Array.dedupe(clipsRead.value.map(({ pattern }) => pattern)), Order.String).map((id) =>
      mapRead(readPatternNotes(doc, id), (notes): Pattern => ({ id, notes }))
    )
  )
  return readFields({
    tempo: readTempo(meta),
    tracks: tracksRead,
    clips: clipsRead,
    patterns,
    master: readMaster(master)
  })
}
