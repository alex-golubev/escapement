import { Effect } from 'effect'

/** `listener` hears `element`'s events of `type` while the scope is open. */
export const listen = <K extends keyof HTMLElementEventMap>(
  element: HTMLElement,
  type: K,
  listener: (event: HTMLElementEventMap[K]) => void,
  options?: AddEventListenerOptions
) =>
  Effect.acquireRelease(
    Effect.sync(() => element.addEventListener(type, listener, options)),
    () => Effect.sync(() => element.removeEventListener(type, listener, options))
  )

/** What an element hears of the pointers that hold it, each as it comes. */
export interface PointerHold {
  /** Whether a press of the main button holds its pointer: each does, unless told. */
  readonly takes?: (press: PointerEvent) => boolean
  /** A press that holds its pointer, captured by the element until it is let go. */
  readonly pressed: (press: PointerEvent) => void
  /** A held pointer's move. */
  readonly moved: (move: PointerEvent) => void
  /** A held pointer let go, once: released, its capture taken, or moved with no button down. */
  readonly letGo: (pointer: number) => void
}

/**
 * The pointers holding `element` while the scope is open: a press of the main button that it takes captures its
 * pointer, whose moves it hears until it is let go. A move with no button down lets go too: its release went where the
 * page didn't hear it, as into a menu. As the scope closes, the element lets go of what it holds, telling nothing.
 */
export const holdPointer = (element: HTMLElement, { takes = () => true, pressed, moved, letGo }: PointerHold) =>
  Effect.suspend(() => {
    const held = new Set<number>()
    const end = (pointer: number) => {
      if (held.delete(pointer)) letGo(pointer)
    }
    return Effect.all([
      Effect.addFinalizer(() =>
        Effect.sync(() =>
          Array.from(held)
            .filter((pointer) => element.hasPointerCapture(pointer))
            .forEach((pointer) => element.releasePointerCapture(pointer))
        )
      ),
      listen(element, 'pointerdown', (press) => {
        if (press.button !== 0 || !takes(press)) return
        element.setPointerCapture(press.pointerId)
        held.add(press.pointerId)
        pressed(press)
      }),
      listen(element, 'pointermove', (move) => {
        if (!held.has(move.pointerId)) return
        if (move.buttons === 0) {
          element.releasePointerCapture(move.pointerId)
          end(move.pointerId)
        } else {
          moved(move)
        }
      }),
      listen(element, 'lostpointercapture', ({ pointerId }) => end(pointerId))
    ])
  })
