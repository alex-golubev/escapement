import { type Holds, HoldTarget, holding, lettingGo } from '@escapement/model'
import { Array, Context, Effect, Equal, FiberSet, Layer, Option } from 'effect'
import { type Atom, AtomRegistry } from 'effect/reactivity'
import { DomainOps } from './domain-ops'
import { ProjectSession } from './session'

export interface Turns {
  /**
   * Turns the control from its value now until released, ending a turn of it still going: an action of the undo
   * history, one step, and undo does nothing meanwhile. Its first move holds it: it plays over the document's from then
   * on. Only its last value goes into the document, since undo keeps every value a step replaced; a turn that never
   * moved writes nothing.
   */
  readonly begin: (target: HoldTarget, value: number) => void
  /** Plays the value at once; the document gets the last one on release. Nothing without a turn of the control. */
  readonly move: (target: HoldTarget, value: number) => void
  /** Writes the turn's last value to the document, lets go and ends the action. Nothing without a turn of the control. */
  readonly release: (target: HoldTarget) => void
  /** A double click, or a choice: ends a turn of the control, then into the document at once, a step of undo on its own. */
  readonly set: (target: HoldTarget, value: number) => void
}

export const Turns = Context.Service<Turns>('Turns')

/** A turn going on: its control, its last value, whether it moved, and how its action ends. */
interface Turning {
  readonly target: HoldTarget
  readonly last: { value: number; moved: boolean }
  readonly end: () => void
}

/** Turns through the operations, holding values in `holds`. */
export const turnsOf = Effect.fnUntraced(function* (ops: DomainOps, holds: Atom.Writable<Holds>) {
  const registry = yield* AtomRegistry.AtomRegistry
  // What a release does happens at once; a bug in it is logged, and the turn still lets go and ends.
  const run = yield* FiberSet.makeRuntime<never>()
  /** One a control at a time: a second would let go of the first's hold. */
  const turning: { active: ReadonlyArray<Turning> } = { active: [] }
  const write = (target: HoldTarget, value: number) =>
    HoldTarget.$match(target, {
      TrackParam: ({ track, param }) => ops.setTrackParam(track, param, value),
      TrackStrip: ({ track, param }) => ops.setTrackStrip(track, param, value),
      SlotParam: ({ slot, param }) => ops.setMasterParam(slot, param, value),
      MasterStrip: ({ param }) => ops.setMasterStrip(param, value),
      Tempo: () => ops.setTempo(value)
    })
  const turnOf = (target: HoldTarget) =>
    Array.findFirst(turning.active, (active) => Equal.equals(active.target, target))
  const release = (target: HoldTarget) =>
    Option.map(turnOf(target), ({ last, end }) => {
      turning.active = turning.active.filter((active) => !Equal.equals(active.target, target))
      // A press alone writes nothing: what others changed meanwhile stays.
      const moved = Effect.succeed(last.moved)
      run(
        // Into the document before the hold goes, so the engine never hears the older value between.
        Effect.sync(() => write(target, last.value)).pipe(
          Effect.when(moved),
          Effect.ensuring(
            Effect.sync(() => registry.update(holds, (held) => lettingGo(held, target))).pipe(Effect.when(moved))
          ),
          Effect.ensuring(Effect.sync(end)),
          Effect.tapCause(Effect.logError)
        )
      )
    })
  const turns: Turns = {
    begin: (target, value) => {
      release(target)
      turning.active = [...turning.active, { target, last: { value, moved: false }, end: ops.begin() }]
    },
    move: (target, value) =>
      Option.map(
        Option.filter(turnOf(target), ({ last }) => value !== last.value),
        ({ last }) => {
          last.value = value
          last.moved = true
          registry.update(holds, (held) => holding(held, target, value))
        }
      ),
    release,
    set: (target, value) => {
      release(target)
      run(Effect.sync(() => write(target, value)).pipe(Effect.tapCause(Effect.logError)))
    }
  }
  return turns
})

export const turnsLayer = Layer.effect(
  Turns,
  Effect.gen(function* () {
    const { holds } = yield* ProjectSession
    return yield* turnsOf(yield* DomainOps, holds)
  })
)
