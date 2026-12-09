import { lastTick, Tick, ticksPerQuarter } from '@escapement/engine-description'
import { barTicks, type ClipPlace, type Id, type ProjectAtoms } from '@escapement/model'
import { Array, Context, Effect, Function, Layer, MutableRef, Number, Option, Schema, type Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { DomainOps } from './domain-ops'
import { ProjectView } from './project-view'
import { ProjectSession } from './session'

/** Where on the sheet: so many rows down and bars across from its start, in parts of them. */
export const SheetPoint = Schema.Struct({ row: Schema.Finite, bar: Schema.Finite })
export type SheetPoint = typeof SheetPoint.Type

/** A clip as it was grabbed: where it started, how long it is, and where on the sheet the pointer took it. */
export interface Grabbed {
  readonly from: Tick
  readonly length: number
  readonly grab: SheetPoint
}

const barBeats = barTicks / ticksPerQuarter

/** To the nearest whole number, a half away from 0: as far one way rounds as far as the other. */
const rounded = (value: number) => Math.sign(value) * Math.round(Math.abs(value))

/** The beat nearest to `ticks`, in ticks. */
const onBeat = (ticks: number) => Math.round(ticks / ticksPerQuarter) * ticksPerQuarter

/**
 * Where a clip held goes with the pointer `at`: onto the track under it, of `tracks`, the first or the last past them;
 * on a beat, as many beats on from its own as the pointer went from where it grabbed the clip, kept in time. None with
 * no track.
 */
export const heldAt = (tracks: ReadonlyArray<Id>, { from, length, grab }: Grabbed, at: SheetPoint) =>
  Option.map(
    Array.get(tracks, Number.clamp(Math.floor(at.row), { minimum: 0, maximum: tracks.length - 1 })),
    (track): ClipPlace => ({
      track,
      tick: Tick(
        Number.clamp(onBeat(from) + rounded((at.bar - grab.bar) * barBeats) * ticksPerQuarter, {
          minimum: 0,
          maximum: Math.floor((lastTick + 1 - length) / ticksPerQuarter) * ticksPerQuarter
        })
      )
    })
  )

/** A hold, by its identity: gone once its scope closes, and from then on it grabs nothing. */
interface Owner {
  gone: boolean
}

/** A clip held: by which hold, which clip, where it was as it was grabbed, and how its action ends. */
interface Holding extends Grabbed {
  readonly owner: Owner
  readonly clip: Id
  readonly track: Id
  readonly end: () => void
}

/** The clip a pointer holds on the sheet. */
export interface ClipHold {
  /**
   * Chooses the clip and holds it, grabbed `at`, letting go of one held first, this hold's or another's: an action of
   * the undo history until let go, one step, and undo does nothing meanwhile. Held, it stays where it is until the
   * pointer moves; a clip not live is chosen, not held.
   */
  readonly grab: (clip: Id, at: SheetPoint) => Effect.Effect<void>
  /** The clip held goes where the pointer `at` takes it: over the document, which has it where it was. */
  readonly drag: (at: SheetPoint) => Effect.Effect<void>
  /**
   * Writes where the clip is held into the document, if not where it was grabbed, lets go, ends the action: a press
   * alone writes nothing, and what others changed meanwhile stays. Nothing without this hold's clip.
   */
  readonly letGo: Effect.Effect<void>
}

export interface ClipHolds {
  /** A hold of its own while the scope lasts; as it closes, it lets go of the clip it holds, writing nothing. */
  readonly hold: Effect.Effect<ClipHold, never, Scope.Scope>
}

export const ClipHolds = Context.Service<ClipHolds>('ClipHolds')

/** Holds clips over the view, one at a time on the page, moving them through the operations once let go. */
export const clipHoldsOf = Effect.fnUntraced(function* (ops: DomainOps, view: ProjectView, project: ProjectAtoms) {
  const registry = yield* AtomRegistry.AtomRegistry
  const held = MutableRef.make(Option.none<Holding>())
  /** Where the clip is held, if it and that track are still live and it is not where it was grabbed: into the document. */
  const written = (holding: Holding) =>
    Option.map(
      Option.filter(
        registry.get(view.heldClip),
        ({ clip, track, tick }) => clip === holding.clip && (track !== holding.track || tick !== holding.from)
      ),
      ({ clip, ...place }) => ops.moveClip(clip, place)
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
  const by = (owner: Owner) => (holding: Holding) => holding.owner === owner
  const holdOf = (owner: Owner): ClipHold => ({
    grab: (clip, at) =>
      Effect.andThen(
        release(() => !owner.gone, written),
        Effect.sync(() => {
          if (owner.gone) return
          view.chooseClip(Option.some(clip))
          Option.map(registry.get(project.arrangementClip(clip)), ({ track, tick, length }) => {
            MutableRef.set(held, Option.some({ owner, clip, track, from: tick, length, grab: at, end: ops.begin() }))
            view.holdClip(Option.some({ clip, track, tick }))
          })
        })
      ),
    drag: (at) =>
      Effect.sync(() =>
        Option.map(Option.filter(MutableRef.get(held), by(owner)), (holding) =>
          view.holdClip(
            Option.map(heldAt(registry.get(project.trackIds), holding, at), (place) => ({
              clip: holding.clip,
              ...place
            }))
          )
        )
      ),
    letGo: release(by(owner), written)
  })
  const hold = Effect.map(
    Effect.acquireRelease(
      Effect.sync((): Owner => ({ gone: false })),
      (owner) =>
        Effect.suspend(() => {
          owner.gone = true
          return Effect.ignoreCause(release(by(owner), Function.constVoid))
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
