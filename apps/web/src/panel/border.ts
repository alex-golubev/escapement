import { Boolean, Effect, Function, Number, Option, Queue, Schema, Stream } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import type { PanelHeight } from '../services/view-store'

/** The keys that move the border. */
const ArrowKey = Schema.Literals(['ArrowUp', 'ArrowDown'])

/** What the border tells, each length a share of the room the panel has with the middle. */
export const BorderEvent = UiSchema.TaggedEnum({
  /** Held by the main button, `grab` below the panel's top edge. */
  Pressed: { grab: Schema.Finite },
  /** The held pointer `at` over the room's foot; the panel and the middle are `least` high at the least. */
  Dragged: { at: Schema.Finite, least: Schema.Finite },
  /** Let go, or the browser took the pointer. */
  LetGo: {},
  /** An arrow key. */
  Keyed: { key: ArrowKey, least: Schema.Finite },
  DoubleClicked: {}
})
export type BorderEvent = typeof BorderEvent.Type

/** What an arrow key moves the border by: a twentieth of the room. */
const keySteps: Record<typeof ArrowKey.Type, number> = { ArrowUp: 0.05, ArrowDown: -0.05 }

/**
 * Where the panel can stand, in shares of the room: at its least and the middle's; in a room too low for both, the
 * middle keeps its least, or all of a room lower than that, and the panel has what is left.
 */
const kept = (at: number, least: number) =>
  Number.clamp(Number.clamp(at, { minimum: least, maximum: 1 - least }), { minimum: 0, maximum: 1 })

/** The panel unfolded, its top edge `at` over the room's foot, in a share of the room: its share in percent. */
const unfolded = (at: number, least: number): PanelHeight => ({
  share: Number.round(kept(at, least) * 100, 2),
  folded: false
})

/**
 * The panel with its top edge `at` over the room's foot, in shares of the room: folded below half its least, keeping
 * `share`, the one it unfolds to; else as high, kept to its least and the middle's.
 */
export const placed = (at: number, least: number, share: number): PanelHeight =>
  Boolean.match(at < least / 2, {
    onTrue: () => ({ share, folded: true }),
    onFalse: () => unfolded(at, least)
  })

/**
 * The panel an arrow key leaves: moved a step from where it shows it, never folded; folded, a key up unfolds it to its
 * least. From what it is, not from the page: a key held down comes again before the page shows the last.
 */
export const keyed = (panel: PanelHeight, key: typeof ArrowKey.Type, least: number): PanelHeight =>
  Boolean.match(panel.folded, {
    onTrue: () => ({ ArrowUp: unfolded(least, least), ArrowDown: panel })[key],
    onFalse: () => unfolded(kept(panel.share / 100, least) + keySteps[key], least)
  })

/** What the room has the panel and the middle at the least, as its `--least` says. */
const leastOf = (room: HTMLElement) => parseFloat(getComputedStyle(room).getPropertyValue('--least'))

/**
 * The border's pointer, arrow keys and double clicks, in the order they come, each measured against the room as it
 * comes: a press of the main button holds the pointer until it is let go. Nothing while the border isn't in a panel in
 * its room.
 */
export const BorderInput = Mount.makeStream('BorderInput', {}, (border: HTMLElement) =>
  Stream.callback<BorderEvent>((queue) =>
    Option.match(
      Option.flatMap(Option.fromNullishOr(border.parentElement), (panel) =>
        Option.map(Option.fromNullishOr(panel.parentElement), (room) => ({ panel, room }))
      ),
      {
        onNone: () => Effect.void,
        onSome: ({ panel, room }) => {
          const offer = (event: BorderEvent) => Queue.offerUnsafe(queue, event)
          /** Pixels over the room's foot, and the least, as shares of the room; the panel's top edge, in pixels. */
          const measured = () => {
            const { bottom, height } = room.getBoundingClientRect()
            return {
              over: (y: number) => (bottom - y) / height,
              share: (pixels: number) => pixels / height,
              least: leastOf(room) / height,
              top: panel.getBoundingClientRect().top
            }
          }
          const listen = <K extends keyof HTMLElementEventMap>(
            type: K,
            listener: (event: HTMLElementEventMap[K]) => void
          ) =>
            Effect.acquireRelease(
              Effect.sync(() => border.addEventListener(type, listener)),
              () => Effect.sync(() => border.removeEventListener(type, listener))
            )
          return Effect.all([
            // Kept from the press: no text chosen on the way, and the focus where it was.
            listen('pointerdown', (press) =>
              Option.match(
                Option.liftPredicate(press, ({ button }) => button === 0),
                {
                  onNone: Function.constVoid,
                  onSome: ({ pointerId, clientY }) => {
                    press.preventDefault()
                    border.setPointerCapture(pointerId)
                    const { share, top } = measured()
                    offer(BorderEvent.Pressed({ grab: share(clientY - top) }))
                  }
                }
              )
            ),
            listen('pointermove', (move) =>
              Option.match(
                Option.liftPredicate(move, ({ pointerId }) => border.hasPointerCapture(pointerId)),
                {
                  onNone: Function.constVoid,
                  // No button down: its release went where the page didn't hear it, as into a menu.
                  onSome: ({ pointerId, buttons, clientY }) =>
                    Boolean.match(buttons === 0, {
                      onTrue: () => {
                        border.releasePointerCapture(pointerId)
                        offer(BorderEvent.LetGo())
                      },
                      onFalse: () => {
                        const { over, least } = measured()
                        offer(BorderEvent.Dragged({ at: over(clientY), least }))
                      }
                    })
                }
              )
            ),
            listen('lostpointercapture', () => offer(BorderEvent.LetGo())),
            // With Alt, Ctrl or Cmd, the key is the browser's or the system's.
            listen('keydown', (press) =>
              Option.match(
                Option.filter(
                  Option.liftPredicate(press.key, Schema.is(ArrowKey)),
                  () => !(press.altKey || press.ctrlKey || press.metaKey)
                ),
                {
                  onNone: Function.constVoid,
                  onSome: (key) => {
                    press.preventDefault()
                    offer(BorderEvent.Keyed({ key, least: measured().least }))
                  }
                }
              )
            ),
            listen('dblclick', () => offer(BorderEvent.DoubleClicked()))
          ])
        }
      }
    )
  )
)
