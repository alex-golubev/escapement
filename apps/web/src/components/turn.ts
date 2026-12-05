import { heldTarget } from '@escapement/model'
import { Boolean, Effect, Function, Number, Option, Queue, Record, Schema, Stream } from 'effect'
import { Command, Component, Mount, UiSchema } from 'effect/ui'
import { Turns } from '../services/turns'
import { logged } from './logged'

/** How far a drag moves a control, and where the value lands. */
export interface TurnMove {
  /** Pixels up per unit. */
  readonly pixelsPerUnit: number
  readonly value: (units: number) => number
}

/** How a control turns: in units a drag and a key move it by, kept in their range; with Shift, `fine`. */
export interface TurnScale extends TurnMove {
  readonly units: (value: number) => number
  readonly range: { readonly minimum: number; readonly maximum: number }
  readonly fine: TurnMove
  /** Units per arrow key press, landing on `fine`'s values: a step keeps what Shift set finer. */
  readonly step: number
  /** Where a double click puts it. */
  readonly default: number
}

/** What a control shows and plays: what is held over the document's value, its own or another tab's, kept in range. */
export const shownValue = (scale: TurnScale, value: number, held: Option.Option<number>) =>
  Number.clamp(
    Option.getOrElse(held, () => value),
    { minimum: scale.value(scale.range.minimum), maximum: scale.value(scale.range.maximum) }
  )

/** One step of a control's turn, as its `Control` takes it. */
export const TurnStep = UiSchema.TaggedEnum({
  Begin: { value: Schema.Finite },
  Move: { value: Schema.Finite },
  Release: {},
  Set: { value: Schema.Finite }
})
export type TurnStep = typeof TurnStep.Type

/** A control's turns step by step, in the order they came: a release never goes before the move it ends with. */
export class TurnControl extends Command.Service<TurnControl>()('components/TurnControl', {
  args: { target: heldTarget, step: TurnStep },
  mode: 'queue',
  group: ['target']
}) {}

/** A component's turns through `TurnControl`: each instance its own control, letting go of its turn as it goes. */
export const withTurnControl = Component.provide(
  TurnControl.toLayer(
    Effect.map(
      Effect.flatMap(Turns, (turns) => turns.control),
      (control) =>
        ({ target, step }) =>
          logged(
            Effect.sync(() =>
              TurnStep.match(step, {
                Begin: ({ value }) => control.begin(target, value),
                Move: ({ value }) => control.move(target, value),
                Release: () => control.release(target),
                Set: ({ value }) => control.set(target, value)
              })
            )
          )
    )
  ),
  { local: true }
)

/** Who turns it: a pointer, by its ID, or the keys while one is held down. */
const Turner = Schema.Union([Schema.Finite, Schema.Literal('keys')])
type Turner = typeof Turner.Type

/** A turn under way, as its control's model keeps it. */
export const Turning = Schema.Struct({
  by: Turner,
  /** Where it stands, in the scale's units: what plays, once it moved. */
  units: Schema.Finite,
  moved: Schema.Boolean,
  /** The pointer's height at its last move. */
  y: Schema.Finite
})
export type Turning = typeof Turning.Type

/** What the control's element tells of a turn. */
export const TurnEvent = UiSchema.TaggedEnum({
  Pressed: { pointer: Schema.Finite, y: Schema.Finite },
  Moved: { pointer: Schema.Finite, y: Schema.Finite, fine: Schema.Boolean },
  /** Let go, or the browser took the pointer. */
  Released: { pointer: Schema.Finite },
  Keyed: { key: Schema.String },
  /** A key that turns it let go: a turn by the keys ends. */
  KeysUp: {},
  /** The focus gone, or a menu opened: whatever turns it lets go, as its release may never come. */
  Lost: {},
  DoubleClicked: {}
})
export type TurnEvent = typeof TurnEvent.Type

/** Where a key takes the control, in units, from where it stands. */
type KeyMove = (scale: TurnScale, from: number) => number

const steps =
  (count: number): KeyMove =>
  ({ step }, from) =>
    from + count * step

/** Arrow keys a step, page keys ten; Home and End to the ends. */
const keyMoves: Record.ReadonlyRecord<string, KeyMove> = {
  ArrowUp: steps(1),
  ArrowRight: steps(1),
  ArrowDown: steps(-1),
  ArrowLeft: steps(-1),
  PageUp: steps(10),
  PageDown: steps(-10),
  Home: ({ range }) => range.minimum,
  End: ({ range }) => range.maximum
}

/** A control's turn after an event, and the steps it takes its `Control` through. */
export interface Turned {
  readonly turning: Option.Option<Turning>
  readonly steps: ReadonlyArray<TurnStep>
}

/**
 * Turning a control by dragging it up or down or by its keys, from `shown`, the value it shows: one turn a press, or a
 * key held down, until let go. A press begins its own turn, ending any going; a key does nothing while a pointer turns it.
 */
export const turned = (scale: TurnScale, shown: number, turning: Option.Option<Turning>, event: TurnEvent): Turned => {
  const unchanged: Turned = { turning, steps: [] }
  const by = (turner: Turner) => Option.filter(turning, (now) => now.by === turner)
  const begin = (turner: Turner, y: number): Turning => ({ by: turner, units: scale.units(shown), moved: false, y })
  /** Where a move goes from: until its first, what plays, which another tab may be turning meanwhile. */
  const from = (now: Turning) =>
    Boolean.match(now.moved, { onTrue: () => now.units, onFalse: () => scale.units(shown) })
  /** Kept in range, so a drag past an end turns back at once, and to a billionth, so moves adding up to an end land on it. */
  const moved = (now: Turning, units: number, { value }: TurnMove, y = now.y): Turned => {
    const kept = Number.clamp(Number.round(units, 9), scale.range)
    return {
      turning: Option.some({ ...now, units: kept, moved: true, y }),
      steps: [TurnStep.Move({ value: value(kept) })]
    }
  }
  const letGo = (turner: Turner): Turned =>
    Option.match(by(turner), {
      onNone: () => unchanged,
      onSome: () => ({ turning: Option.none(), steps: [TurnStep.Release()] })
    })
  return TurnEvent.match(event, {
    // Its `Control` ends a turn going first: one whose release was lost outside the page ends here.
    Pressed: ({ pointer, y }) => ({
      turning: Option.some(begin(pointer, y)),
      steps: [TurnStep.Begin({ value: shown })]
    }),
    Moved: ({ pointer, y, fine }) =>
      Option.match(
        // A move sideways is no turn: a value off a knob's grid would come back from its position changed.
        Option.filter(by(pointer), (now) => now.y !== y),
        {
          onNone: () => unchanged,
          onSome: (now) => {
            const move = Boolean.match(fine, { onTrue: () => scale.fine, onFalse: () => scale })
            return moved(now, from(now) + (now.y - y) / move.pixelsPerUnit, move, y)
          }
        }
      ),
    Released: ({ pointer }) => letGo(pointer),
    Keyed: ({ key }) =>
      Option.match(Record.get(keyMoves, key), {
        onNone: () => unchanged,
        onSome: (keyMove) =>
          Option.match(turning, {
            onNone: () => {
              const now = begin('keys', 0)
              const { turning: next, steps: moves } = moved(now, keyMove(scale, from(now)), scale.fine)
              return { turning: next, steps: [TurnStep.Begin({ value: shown }), ...moves] }
            },
            // A key held down repeats: one turn until it is let go. A drag under way keeps the control.
            onSome: (now) =>
              Boolean.match(now.by === 'keys', {
                onTrue: () => moved(now, keyMove(scale, from(now)), scale.fine),
                onFalse: () => unchanged
              })
          })
      }),
    KeysUp: () => letGo('keys'),
    Lost: () =>
      Option.match(turning, {
        onNone: () => unchanged,
        onSome: () => ({ turning: Option.none(), steps: [TurnStep.Release()] })
      }),
    DoubleClicked: () => ({ turning: Option.none(), steps: [TurnStep.Set({ value: scale.default })] })
  })
}

/** A key that turns the control: with Alt, Ctrl or Cmd, it is the browser's or the system's. */
const turningKey = ({ key, altKey, ctrlKey, metaKey }: KeyboardEvent) =>
  Record.has(keyMoves, key) && !(altKey || ctrlKey || metaKey)

/**
 * What a control's element tells of a turn, in the order it comes: a press of the main button captures its pointer, a
 * move tells only while a pointer holds it, and a key that turns it does nothing else. A pointer lets go as its capture
 * goes, or at a move with no button down, its release gone where the page didn't hear it.
 */
export const TurnInput = Mount.makeStream('TurnInput', {}, (element: HTMLElement) =>
  Stream.callback<TurnEvent>((queue) => {
    const offer = (event: TurnEvent) => Queue.offerUnsafe(queue, event)
    const listen = <K extends keyof HTMLElementEventMap>(type: K, listener: (event: HTMLElementEventMap[K]) => void) =>
      Effect.acquireRelease(
        Effect.sync(() => element.addEventListener(type, listener)),
        () => Effect.sync(() => element.removeEventListener(type, listener))
      )
    return Effect.all([
      listen('pointerdown', (press) =>
        Option.match(
          Option.liftPredicate(press, ({ button }) => button === 0),
          {
            onNone: Function.constVoid,
            onSome: ({ pointerId, clientY }) => {
              element.setPointerCapture(pointerId)
              offer(TurnEvent.Pressed({ pointer: pointerId, y: clientY }))
            }
          }
        )
      ),
      listen('pointermove', (move) =>
        Option.match(
          Option.liftPredicate(move, ({ pointerId }) => element.hasPointerCapture(pointerId)),
          {
            onNone: Function.constVoid,
            onSome: ({ pointerId, buttons, clientY, shiftKey }) =>
              Boolean.match(buttons === 0, {
                // Its capture's loss tells it again, to no turn.
                onTrue: () => {
                  element.releasePointerCapture(pointerId)
                  offer(TurnEvent.Released({ pointer: pointerId }))
                },
                onFalse: () => offer(TurnEvent.Moved({ pointer: pointerId, y: clientY, fine: shiftKey }))
              })
          }
        )
      ),
      listen('lostpointercapture', ({ pointerId }) => offer(TurnEvent.Released({ pointer: pointerId }))),
      listen('keydown', (press) =>
        Option.match(Option.liftPredicate(press, turningKey), {
          onNone: Function.constVoid,
          onSome: ({ key }) => {
            press.preventDefault()
            offer(TurnEvent.Keyed({ key }))
          }
        })
      ),
      listen('keyup', ({ key }) =>
        Boolean.match(Record.has(keyMoves, key), {
          onTrue: () => offer(TurnEvent.KeysUp()),
          onFalse: Function.constVoid
        })
      ),
      listen('blur', () => offer(TurnEvent.Lost())),
      listen('contextmenu', () => offer(TurnEvent.Lost())),
      listen('dblclick', () => offer(TurnEvent.DoubleClicked()))
    ])
  })
)
