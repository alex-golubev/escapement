import { type Tick, ticksPerQuarter } from '@escapement/engine-description'
import { barBeats, type Id, type ProjectAtoms } from '@escapement/model'
import { Array, Context, Effect, Equal, Function, Layer, MutableRef, Number, Option, Schema, type Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { DomainOps } from './domain-ops'
import { type HeldBy, type HeldClip, type HeldTo, ProjectView } from './project-view'
import { ProjectSession } from './session'

/** Where on the sheet: so many rows down and bars across from its start, in parts of them. */
export const SheetPoint = Schema.Struct({ row: Schema.Finite, bar: Schema.Finite })
export type SheetPoint = typeof SheetPoint.Type

/** A clip as it was grabbed: by what, where it started and how long, and where on the sheet the pointer took it. */
export interface Grabbed {
  readonly by: HeldBy
  readonly from: Tick
  readonly length: number
  readonly grab: SheetPoint
}

/** To the nearest whole number, a half away from 0: as far one way rounds as far as the other. */
const rounded = (value: number) => Math.sign(value) * Math.round(Math.abs(value))

/** The beat nearest to `ticks`, in ticks. */
const onBeat = (ticks: number) => Math.round(ticks / ticksPerQuarter) * ticksPerQuarter

/** The pointer `at` as so many whole beats on from where it grabbed, alike either way, in ticks. */
const beatsOn = (grab: SheetPoint, at: SheetPoint) => rounded((at.bar - grab.bar) * barBeats) * ticksPerQuarter

/**
 * What the pointer `at` asks of a clip held. Whole: the track under it, of `tracks`, the first or the last past them,
 * and a beat as many beats on from its own as the pointer went from where it grabbed the clip, not before the start;
 * none with no track. By its end: its end on a beat, as many beats on from its own.
 */
export const heldAt = (tracks: ReadonlyArray<Id>, { by, from, length, grab }: Grabbed, at: SheetPoint) =>
  by === 'whole'
    ? Option.map(
        Array.get(tracks, Number.clamp(Math.floor(at.row), { minimum: 0, maximum: tracks.length - 1 })),
        (track): HeldTo => ({ by: 'whole', track, tick: Math.max(0, onBeat(from) + beatsOn(grab, at)) })
      )
    : Option.some<HeldTo>({ by: 'end', end: onBeat(from + length) + beatsOn(grab, at) })

/** Which way a key takes a clip held: whole, along its track either way or onto the track above or below; by its end, either way. */
export const Nudge = Schema.Union([
  Schema.Struct({ by: Schema.Literal('whole'), way: Schema.Literals(['left', 'right', 'up', 'down']) }),
  Schema.Struct({ by: Schema.Literal('end'), way: Schema.Literals(['left', 'right']) })
])
export type Nudge = typeof Nudge.Type

/** A beat either way, in beats. */
const beatsTo = { left: -1, right: 1 } as const

/** The track `by` rows on from `track` among `tracks`; past them, `track`. */
const trackOn = (tracks: ReadonlyArray<Id>, track: Id, by: number) =>
  Option.getOrElse(
    Option.flatMap(
      Array.findFirstIndex(tracks, (one) => one === track),
      (at) => Array.get(tracks, at + by)
    ),
    () => track
  )

/** Where a key takes a clip held whole, from where it is `shown`. */
const wholeNudges: Record<
  Extract<Nudge, { by: 'whole' }>['way'],
  (tracks: ReadonlyArray<Id>, shown: HeldClip) => HeldTo
> = {
  left: (_tracks, { track, tick }) => ({ by: 'whole', track, tick: Math.max(0, onBeat(tick) - ticksPerQuarter) }),
  right: (_tracks, { track, tick }) => ({ by: 'whole', track, tick: onBeat(tick) + ticksPerQuarter }),
  up: (tracks, { track, tick }) => ({ by: 'whole', track: trackOn(tracks, track, -1), tick }),
  down: (tracks, { track, tick }) => ({ by: 'whole', track: trackOn(tracks, track, 1), tick })
}

/**
 * Where a key `nudge` takes a clip held, from where it is `shown`, kept in time, so a key back moves it at once. Whole: a
 * beat on from its own, as the pointer takes it, not before the start; or onto the track of `tracks` above or below,
 * where there is one. By its end: its end a beat on from its own.
 */
export const nudgedTo = (tracks: ReadonlyArray<Id>, shown: HeldClip, nudge: Nudge): HeldTo =>
  nudge.by === 'whole'
    ? wholeNudges[nudge.way](tracks, shown)
    : { by: 'end', end: onBeat(shown.tick + shown.length) + beatsTo[nudge.way] * ticksPerQuarter }

/** A hold, by its identity: gone once its scope closes, and from then on it grabs nothing. */
interface Owner {
  gone: boolean
}

/**
 * A clip held: by which hold, which clip, how the pointer grabbed it, what was asked of it at first and is now, and how
 * its action ends.
 */
interface Holding {
  readonly owner: Owner
  readonly clip: Id
  /** None, held by a key. */
  readonly grabbed: Option.Option<Grabbed>
  readonly first: HeldTo
  readonly to: HeldTo
  readonly end: () => void
}

/** The clip a pointer holds on the sheet. */
export interface ClipHold {
  /**
   * Chooses the clip and holds it `by` what, grabbed `at`, letting go of one held first, this hold's or another's: an
   * action of the undo history until let go, one step, and undo does nothing meanwhile. Held, it stays as it is until
   * the pointer moves; a clip not live is chosen, not held.
   */
  readonly grab: (clip: Id, by: HeldBy, at: SheetPoint) => Effect.Effect<void>
  /**
   * The clip held goes, or its end does, where the pointer `at` asks: over the document, which has it as it was. Held by
   * a key, it stays.
   */
  readonly drag: (at: SheetPoint) => Effect.Effect<void>
  /**
   * Holds the clip as a key does, by what `nudge` moves, unless this hold holds it so already, letting go of one held
   * first as `grab` does; and takes it a step that way from where it is held, over the document. A clip not live is
   * chosen, not held.
   */
  readonly nudge: (clip: Id, nudge: Nudge) => Effect.Effect<void>
  /**
   * Writes where the clip is held into the document, or how long, if the pointer asked for other than as it grabbed it;
   * lets go, ends the action: a press alone writes nothing, and what others changed meanwhile stays. Nothing without
   * this hold's clip.
   */
  readonly letGo: Effect.Effect<void>
}

export interface ClipHolds {
  /** A hold of its own while the scope lasts; as it closes, it lets go of the clip it holds, writing nothing. */
  readonly hold: Effect.Effect<ClipHold, never, Scope.Scope>
}

export const ClipHolds = Context.Service<ClipHolds>('ClipHolds')

/**
 * Holds clips over the view, by the pointer or the keys, one at a time on the page, moving or resizing them through the
 * operations once let go.
 */
export const clipHoldsOf = Effect.fnUntraced(function* (ops: DomainOps, view: ProjectView, project: ProjectAtoms) {
  const registry = yield* AtomRegistry.AtomRegistry
  const held = MutableRef.make(Option.none<Holding>())
  /** Where the clip is held, or how long, if it still is: into the document, if the pointer asks other than at first. */
  const written = (holding: Holding) =>
    Option.map(
      Option.filter(
        registry.get(view.heldClip),
        ({ clip }) => clip === holding.clip && !Equal.equals(holding.to, holding.first)
      ),
      ({ clip, by, track, tick, length }) =>
        by === 'whole' ? ops.moveClip(clip, { track, tick }) : ops.resizeClip(clip, length)
    )
  /** Lets go of the clip held, if `which` holds it, after `write`, ending its action whatever `write` does. */
  const release = (which: (holding: Holding) => boolean, write: (holding: Holding) => void) =>
    Effect.suspend(() =>
      Option.match(Option.filter(MutableRef.get(held), which), {
        onNone: () => Effect.void,
        onSome: (holding) =>
          Effect.sync(() => MutableRef.set(held, Option.none())).pipe(
            Effect.andThen(Effect.sync(() => write(holding))),
            Effect.ensuring(Effect.sync(() => view.holdClip(Option.none()))),
            Effect.ensuring(Effect.sync(holding.end))
          )
      })
    )
  const mine = (owner: Owner) => (holding: Holding) => holding.owner === owner
  /**
   * Chooses the clip and holds it for `owner` by what, where the document has it, grabbed by the pointer `at` there, if
   * it was: an action until let go. A clip not live is chosen alone.
   */
  const take = (owner: Owner, clip: Id, by: HeldBy, at: Option.Option<SheetPoint>) => {
    view.chooseClip(Option.some(clip))
    Option.map(registry.get(project.arrangementClip(clip)), ({ track, tick, length }) => {
      const first: HeldTo = by === 'whole' ? { by, track, tick } : { by, end: tick + length }
      const grabbed = Option.map(at, (grab): Grabbed => ({ by, from: tick, length, grab }))
      MutableRef.set(held, Option.some({ owner, clip, grabbed, first, to: first, end: ops.begin() }))
      view.holdClip(Option.some({ clip, to: first }))
    })
  }
  /** The clip `holding` holds goes where `to` asks. */
  const holdTo = (holding: Holding, to: HeldTo) => {
    MutableRef.set(held, Option.some({ ...holding, to }))
    view.holdClip(Option.some({ clip: holding.clip, to }))
  }
  const holdOf = (owner: Owner): ClipHold => ({
    grab: (clip, by, at) =>
      Effect.andThen(
        release(() => !owner.gone, written),
        Effect.sync(() => {
          if (!owner.gone) take(owner, clip, by, Option.some(at))
        })
      ),
    drag: (at) =>
      Effect.sync(() =>
        Option.map(Option.filter(MutableRef.get(held), mine(owner)), (holding) =>
          Option.map(
            Option.flatMap(holding.grabbed, (grabbed) => heldAt(registry.get(project.trackIds), grabbed, at)),
            (to) => holdTo(holding, to)
          )
        )
      ),
    nudge: (clip, nudge) => {
      const so = (holding: Holding) => mine(owner)(holding) && holding.clip === clip && holding.first.by === nudge.by
      return Effect.andThen(
        release((holding) => !owner.gone && !so(holding), written),
        Effect.sync(() => {
          if (owner.gone) return
          if (!Option.exists(MutableRef.get(held), so)) take(owner, clip, nudge.by, Option.none())
          Option.map(Option.filter(MutableRef.get(held), so), (holding) =>
            Option.map(
              Option.filter(registry.get(view.heldClip), (shown) => shown.clip === clip),
              (shown) => holdTo(holding, nudgedTo(registry.get(project.trackIds), shown, nudge))
            )
          )
        })
      )
    },
    letGo: release(mine(owner), written)
  })
  const hold = Effect.map(
    Effect.acquireRelease(
      Effect.sync((): Owner => ({ gone: false })),
      (owner) =>
        Effect.suspend(() => {
          owner.gone = true
          return Effect.ignoreCause(release(mine(owner), Function.constVoid))
        })
    ),
    holdOf
  )
  return ClipHolds.of({ hold })
})

export const clipHoldsLayer = Layer.effect(
  ClipHolds,
  Effect.gen(function* () {
    const { project } = yield* ProjectSession
    return yield* clipHoldsOf(yield* DomainOps, yield* ProjectView, project)
  })
)
