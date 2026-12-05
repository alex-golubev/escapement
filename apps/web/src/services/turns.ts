import { type Holds, HoldTarget, holding, lettingGo } from '@escapement/model'
import { Array, Boolean, Context, Effect, Equal, FiberSet, Function, Layer, Option, type Scope } from 'effect'
import { type Atom, AtomRegistry } from 'effect/reactivity'
import { DomainOps } from './domain-ops'
import { ProjectSession } from './session'

/** A control's turns: its own, so a release from another control, or a late one, ends none of them. */
export interface Control {
  /**
   * Turns `target` from its value now until released, ending a turn of it still going, this control's or another's: an
   * action of the undo history, one step, and undo does nothing meanwhile. Its first move holds it: it plays over the
   * document's from then on. Only its last value goes into the document, since undo keeps every value a step replaced;
   * a turn that never moved writes nothing.
   */
  readonly begin: (target: HoldTarget, value: number) => void
  /** Plays the value at once; the document gets the last one on release. Nothing without this control's turn of it. */
  readonly move: (target: HoldTarget, value: number) => void
  /** Writes the turn's last value to the document, lets go, ends the action. Nothing without this control's turn. */
  readonly release: (target: HoldTarget) => void
  /** A double click, or a choice: ends a turn of `target`, then into the document at once, a step of undo on its own. */
  readonly set: (target: HoldTarget, value: number) => void
}

export interface Turns {
  /** A control of its own while the scope lasts; as it closes, the control lets go, as one gone mid-turn. */
  readonly control: Effect.Effect<Control, never, Scope.Scope>
}

export const Turns = Context.Service<Turns>('Turns')

/** A control, by its identity: gone once its scope closes, and from then on it turns nothing. */
interface Owner {
  gone: boolean
}

/** A turn going on: whose it is, what it turns, its last value, whether it moved, and how its action ends. */
interface Turning {
  readonly control: Owner
  readonly target: HoldTarget
  readonly last: { value: number; moved: boolean }
  readonly end: () => void
}

/** Turns through the operations, holding values in `holds`. */
export const turnsOf = Effect.fnUntraced(function* (ops: DomainOps, holds: Atom.Writable<Holds>) {
  const registry = yield* AtomRegistry.AtomRegistry
  // What a release does happens at once; a bug in it is logged, and the turn still lets go and ends.
  const run = yield* FiberSet.makeRuntime<never>()
  /** One a target at a time: a second would let go of the first's hold. */
  const turning: { active: ReadonlyArray<Turning> } = { active: [] }
  const write = (target: HoldTarget, value: number) =>
    HoldTarget.$match(target, {
      TrackParam: ({ track, param }) => ops.setTrackParam(track, param, value),
      TrackStrip: ({ track, param }) => ops.setTrackStrip(track, param, value),
      SlotParam: ({ slot, param }) => ops.setMasterParam(slot, param, value),
      MasterStrip: ({ param }) => ops.setMasterStrip(param, value),
      Tempo: () => ops.setTempo(value)
    })
  const release = (which: (turn: Turning) => boolean) =>
    turning.active.filter(which).forEach((turn) => {
      turning.active = turning.active.filter((active) => active !== turn)
      // A press alone writes nothing: what others changed meanwhile stays.
      const moved = Effect.succeed(turn.last.moved)
      run(
        // Into the document before the hold goes, so the engine never hears the older value between.
        Effect.sync(() => write(turn.target, turn.last.value)).pipe(
          Effect.when(moved),
          Effect.ensuring(
            Effect.sync(() => registry.update(holds, (held) => lettingGo(held, turn.target))).pipe(Effect.when(moved))
          ),
          Effect.ensuring(Effect.sync(turn.end)),
          Effect.tapCause(Effect.logError)
        )
      )
    })
  const of = (target: HoldTarget) => (turn: Turning) => Equal.equals(turn.target, target)
  const controlOf = (control: Owner): Control => {
    const mine = (target: HoldTarget) => (turn: Turning) => turn.control === control && of(target)(turn)
    /** What it does while on the page; gone, it begins and sets nothing, and has no turn left to move or release. */
    const here = (act: (target: HoldTarget, value: number) => void) => (target: HoldTarget, value: number) =>
      Boolean.match(control.gone, { onTrue: Function.constVoid, onFalse: () => act(target, value) })
    return {
      begin: here((target, value) => {
        release(of(target))
        turning.active = [...turning.active, { control, target, last: { value, moved: false }, end: ops.begin() }]
      }),
      move: (target, value) =>
        Option.map(
          Option.filter(Array.findFirst(turning.active, mine(target)), ({ last }) => value !== last.value),
          ({ last }) => {
            last.value = value
            last.moved = true
            registry.update(holds, (held) => holding(held, target, value))
          }
        ),
      release: (target) => release(mine(target)),
      set: here((target, value) => {
        release(of(target))
        run(Effect.sync(() => write(target, value)).pipe(Effect.tapCause(Effect.logError)))
      })
    }
  }
  const turns: Turns = {
    control: Effect.acquireRelease(
      Effect.sync((): Owner => ({ gone: false })),
      (control) =>
        Effect.sync(() => {
          control.gone = true
          release((turn) => turn.control === control)
        })
    ).pipe(Effect.map(controlOf))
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
