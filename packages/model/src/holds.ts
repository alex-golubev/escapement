import { type ParamId, type Plugin, plugins, type StripParamId, strip } from '@escapement/engine-description'
import { Array, Data, Equal, Option, Schema } from 'effect'
import { type Id, storedId } from './id'

/** What a control this client turns sets. */
export type HoldTarget = Data.TaggedEnum<{
  /** A parameter of the track's instrument. */
  TrackParam: { readonly track: Id; readonly param: ParamId<Plugin> }
  /** A parameter of the track's strip: its volume or pan. */
  TrackStrip: { readonly track: Id; readonly param: StripParamId }
  /** A parameter of a plugin on the master. */
  SlotParam: { readonly slot: Id; readonly param: ParamId<Plugin> }
  /** A parameter of the master's strip: its volume or pan. */
  MasterStrip: { readonly param: StripParamId }
  Tempo: {}
}>

export const HoldTarget = Data.taggedEnum<HoldTarget>()

export interface Hold {
  readonly target: HoldTarget
  readonly value: number
}

/**
 * The values this client holds while it turns controls, its own and never in the document: each plays over the
 * document's until it is let go. Two fingers may turn two at once.
 */
export type Holds = ReadonlyArray<Hold>

export const noHolds: Holds = []

export const heldValue = (holds: Holds, target: HoldTarget): Option.Option<number> =>
  Option.map(Option.fromUndefinedOr(holds.find((hold) => Equal.equals(hold.target, target))), ({ value }) => value)

export const holding = (holds: Holds, target: HoldTarget, value: number): Holds => [
  ...holds.filter((hold) => !Equal.equals(hold.target, target)),
  { target, value }
]

export const lettingGo = (holds: Holds, target: HoldTarget): Holds =>
  holds.filter((hold) => !Equal.equals(hold.target, target))

const sameTarget = (one: Hold, other: Hold) => Equal.equals(one.target, other.target)

/**
 * `own` over `others`: theirs count only for the controls `own` doesn't hold, and of theirs for one, the first. With
 * nothing of theirs to add it is `own` itself, so what holds it sees no change.
 */
export const heldOver = (own: Holds, others: Holds): Holds =>
  Array.match(
    Array.dedupeWith(
      others.filter((hold) => !own.some((mine) => sameTarget(mine, hold))),
      sameTarget
    ),
    { onEmpty: () => own, onNonEmpty: (theirs) => [...own, ...theirs] }
  )

const param = Schema.Literals(Object.values(plugins).flatMap(({ params }) => params.map(({ id }) => id)))
const stripParam = Schema.Literals(strip.map(({ id }) => id))
/** A hold's target as data: as other clients send it, and as a command carries it. */
export const heldTarget = Schema.TaggedUnion({
  TrackParam: { track: storedId, param },
  TrackStrip: { track: storedId, param: stripParam },
  SlotParam: { slot: storedId, param },
  MasterStrip: { param: stripParam },
  Tempo: {}
})
const hold = Schema.decodeUnknownOption(Schema.Struct({ target: heldTarget, value: Schema.Finite }))

const targetOf = (target: typeof heldTarget.Type): HoldTarget =>
  heldTarget.match(target, {
    TrackParam: ({ track, param }) => HoldTarget.TrackParam({ track, param }),
    TrackStrip: ({ track, param }) => HoldTarget.TrackStrip({ track, param }),
    SlotParam: ({ slot, param }) => HoldTarget.SlotParam({ slot, param }),
    MasterStrip: ({ param }) => HoldTarget.MasterStrip({ param }),
    Tempo: () => HoldTarget.Tempo()
  })

/** Anything but a list is no holds. */
const entries = (found: unknown): ReadonlyArray<unknown> =>
  Option.getOrElse(
    Option.liftPredicate(found, (value) => Array.isArray(value)),
    () => []
  )

/**
 * The holds another client tells of, read as anything, since other clients, other versions and bugs send them: one
 * that isn't a hold of a control some plugin or the strip has, or of the tempo, with a number, is left out; of two for
 * one control, the first. Whatever plays them puts their values into range, as it does this client's.
 */
export const readHolds = (found: unknown): Holds =>
  heldOver(
    noHolds,
    entries(found).flatMap((entry) =>
      Option.toArray(Option.map(hold(entry), ({ target, value }) => ({ target: targetOf(target), value })))
    )
  )
