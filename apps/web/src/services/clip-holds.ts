import { type Tick, ticksPerQuarter } from '@escapement/engine-description'
import { barTicks, type Id, type ProjectAtoms } from '@escapement/model'
import { Array, Context, Effect, Equal, Function, Layer, MutableRef, Number, Option, Schema, type Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { DomainOps } from './domain-ops'
import { type HeldBy, type HeldTo, ProjectView } from './project-view'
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

const barBeats = barTicks / ticksPerQuarter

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

/** A hold, by its identity: gone once its scope closes, and from then on it grabs nothing. */
interface Owner {
  gone: boolean
}

/**
 * A clip held: by which hold, which clip, how it was as it was grabbed, what the pointer asked of it then and asks now,
 * and how its action ends.
 */
interface Holding extends Grabbed {
  readonly owner: Owner
  readonly clip: Id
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
  /** The clip held goes, or its end does, where the pointer `at` asks: over the document, which has it as it was. */
  readonly drag: (at: SheetPoint) => Effect.Effect<void>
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

/** Holds clips over the view, one at a time on the page, moving or resizing them through the operations once let go. */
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
  const holdOf = (owner: Owner): ClipHold => ({
    grab: (clip, by, at) =>
      Effect.andThen(
        release(() => !owner.gone, written),
        Effect.sync(() => {
          if (owner.gone) return
          view.chooseClip(Option.some(clip))
          Option.map(registry.get(project.arrangementClip(clip)), ({ track, tick, length }) => {
            const first: HeldTo = by === 'whole' ? { by, track, tick } : { by, end: tick + length }
            MutableRef.set(
              held,
              Option.some({ owner, clip, by, from: tick, length, grab: at, first, to: first, end: ops.begin() })
            )
            view.holdClip(Option.some({ clip, to: first }))
          })
        })
      ),
    drag: (at) =>
      Effect.sync(() =>
        Option.map(Option.filter(MutableRef.get(held), mine(owner)), (holding) =>
          Option.map(heldAt(registry.get(project.trackIds), holding, at), (to) => {
            MutableRef.set(held, Option.some({ ...holding, to }))
            view.holdClip(Option.some({ clip: holding.clip, to }))
          })
        )
      ),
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
