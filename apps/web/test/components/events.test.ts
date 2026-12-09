// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { vi } from 'vitest'
import { holdPointer, listen } from '../../src/components/events'

/** An element holding the pointers whose presses `takes`, and what it heard of them, in order. */
const holding = (takes: (press: PointerEvent) => boolean = () => true) =>
  Effect.gen(function* () {
    const element = document.createElement('div')
    const heard = vi.fn<(what: string) => void>()
    yield* holdPointer(element, {
      takes,
      pressed: (press) =>
        heard(`pressed ${press.pointerId} at ${press.clientX}, held ${element.hasPointerCapture(press.pointerId)}`),
      moved: (move) => heard(`moved ${move.pointerId} to ${move.clientX}`),
      letGo: (pointer) => heard(`let go ${pointer}`)
    })
    const pointer = (type: string, pointerId: number, clientX: number, init: PointerEventInit = {}) =>
      element.dispatchEvent(new PointerEvent(type, { pointerId, button: 0, buttons: 1, clientX, ...init }))
    return { element, heard: () => heard.mock.calls.flat(), pointer }
  })

describe('a pointer hold', () => {
  it.effect('a press of the main button holds its pointer: its moves are heard, until its capture goes, once', () =>
    Effect.gen(function* () {
      const { element, heard, pointer } = yield* holding()
      pointer('pointermove', 1, 5)
      pointer('pointerdown', 1, 10)
      expect(element.hasPointerCapture(1)).toBe(true)
      pointer('pointermove', 1, 20)
      // Another pointer, not held: not heard.
      pointer('pointermove', 2, 30)
      element.releasePointerCapture(1)
      element.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
      element.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
      pointer('pointermove', 1, 40)
      expect(heard()).toEqual(['pressed 1 at 10, held true', 'moved 1 to 20', 'let go 1'])
    }).pipe(Effect.scoped)
  )

  it.effect('a move with no button down lets go, once, as its capture goes after it', () =>
    Effect.gen(function* () {
      const { element, heard, pointer } = yield* holding()
      pointer('pointerdown', 1, 10)
      pointer('pointermove', 1, 20, { buttons: 0 })
      expect(element.hasPointerCapture(1)).toBe(false)
      element.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
      pointer('pointermove', 1, 30)
      expect(heard()).toEqual(['pressed 1 at 10, held true', 'let go 1'])
    }).pipe(Effect.scoped)
  )

  it.effect('only a press of the main button that it takes holds the pointer, and is heard', () =>
    Effect.gen(function* () {
      const { element, heard, pointer } = yield* holding((press) => press.clientX > 0)
      pointer('pointerdown', 1, 10, { button: 2 })
      pointer('pointerdown', 2, 0)
      pointer('pointermove', 2, 5)
      expect([element.hasPointerCapture(1), element.hasPointerCapture(2)]).toEqual([false, false])
      expect(heard()).toEqual([])
    }).pipe(Effect.scoped)
  )

  it.effect('as its scope closes, lets go of what it holds, telling nothing; then hears nothing', () =>
    Effect.gen(function* () {
      const { element, heard, pointer } = yield* Effect.scoped(
        Effect.gen(function* () {
          const held = yield* holding()
          held.pointer('pointerdown', 1, 10)
          return held
        })
      )
      expect([heard(), element.hasPointerCapture(1)]).toEqual([['pressed 1 at 10, held true'], false])
      const clicked = vi.fn<() => void>()
      yield* Effect.scoped(listen(element, 'click', clicked))
      pointer('pointerdown', 2, 10)
      pointer('pointermove', 1, 20)
      element.click()
      expect([heard().length, clicked.mock.calls.length, element.hasPointerCapture(2)]).toEqual([1, 0, false])
    })
  )
})
