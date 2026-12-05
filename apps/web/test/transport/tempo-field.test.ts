// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { createProject, HoldTarget, newWriter, setTempo } from '@escapement/model'
import { Context, Effect, Exit, Layer, Option, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { Component } from 'effect/ui'
import { BrowserHost } from 'effect/ui/html'
import * as Y from 'yjs'
import { coreInRegistry } from '../../src/queries/core-shared'
import { DomainOps, domainOpsLayer } from '../../src/services/domain-ops'
import { ProjectSession, sessionOf } from '../../src/services/session'
import { turnsLayer } from '../../src/services/turns'
import { Tempo } from '../../src/transport/tempo'
import { container, until } from '../frames'
import { listening } from '../listening'
import { savedIn } from '../saved-in'

/** The tempo's field over a project at 98 BPM, a session behind it that outlasts the field. */
const mounted = Effect.gen(function* () {
  const registry = AtomRegistry.make()
  const doc = new Y.Doc()
  createProject(doc, newWriter('test'))
  setTempo(doc, newWriter('test'), 98)
  const built = yield* Layer.build(
    Layer.mergeAll(turnsLayer, coreInRegistry<ProjectSession>()).pipe(
      Layer.provideMerge(domainOpsLayer),
      Layer.provideMerge(Layer.effect(ProjectSession, sessionOf(savedIn(doc), newWriter('page')))),
      Layer.provideMerge(Layer.succeed(AtomRegistry.AtomRegistry, registry))
    )
  )
  const session = Context.get(built, ProjectSession)
  const ops = Context.get(built, DomainOps)
  registry.mount(ops.canUndo)
  const listeners = yield* listening
  const room = yield* container
  const shown = yield* Scope.fork(yield* Effect.scope)
  yield* BrowserHost.mountEffect(Tempo.pipe(Component.provide(Layer.succeedContext(built))), {}, room).pipe(
    Scope.provide(shown)
  )
  yield* until(() => room.querySelector('.tempo') !== null)
  const field = room.querySelector<HTMLElement>('.tempo')!
  // Its mount listens to a double click last.
  yield* listeners.until(field, 'dblclick')
  const told = <E extends Event>(event: E) => {
    field.dispatchEvent(event)
    return event.defaultPrevented
  }
  return {
    field,
    pointer: (type: string, clientY: number, buttons: number, held: PointerEventInit = {}) =>
      told(new PointerEvent(type, { pointerId: 1, button: 0, buttons, clientY, bubbles: true, ...held })),
    key: (type: 'keydown' | 'keyup', key: string, held: KeyboardEventInit = {}) =>
      told(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...held })),
    told,
    tempo: () => registry.get(session.project.tempo),
    held: () => registry.get(session.held(HoldTarget.Tempo())),
    ops,
    canUndo: () => registry.get(ops.canUndo),
    unmount: Scope.close(shown, Exit.void)
  }
})

describe("the tempo's field", () => {
  it.live('a drag of the main button turns it, with Shift by hundredths; another button does nothing', () =>
    Effect.gen(function* () {
      const { field, pointer, held, tempo } = yield* mounted
      pointer('pointerdown', 100, 2, { button: 2 })
      expect(field.hasPointerCapture(1)).toBe(false)
      pointer('pointerdown', 100, 1)
      expect(field.hasPointerCapture(1)).toBe(true)
      pointer('pointermove', 99, 1, { shiftKey: true })
      yield* until(() => Option.contains(held(), 98.01))
      // 30 pixels up, 3 a BPM: a drag without Shift lands on a whole BPM.
      pointer('pointermove', 69, 1)
      yield* until(() => Option.contains(held(), 108))
      field.releasePointerCapture(1)
      field.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
      yield* until(() => tempo() !== 98)
      expect([tempo(), held()]).toEqual([108, Option.none()])
    }).pipe(Effect.scoped)
  )

  it.live("lets go at a move with no button down, its release gone where the page didn't hear it", () =>
    Effect.gen(function* () {
      const { field, pointer, held, tempo } = yield* mounted
      pointer('pointerdown', 100, 1)
      pointer('pointermove', 70, 1)
      yield* until(() => Option.contains(held(), 108))
      pointer('pointermove', 40, 0)
      yield* until(() => tempo() !== 98)
      expect([tempo(), held(), field.hasPointerCapture(1)]).toEqual([108, Option.none(), false])
      // Over it, a move does nothing.
      pointer('pointermove', 10, 0)
      yield* Effect.sleep('20 millis')
      expect([tempo(), held()]).toEqual([108, Option.none()])
    }).pipe(Effect.scoped)
  )

  it.live('a key that turns it moves it until let go, no other key and none with Alt, Ctrl or Cmd', () =>
    Effect.gen(function* () {
      const { key, held, tempo } = yield* mounted
      expect([
        key('keydown', 'a'),
        key('keydown', 'ArrowUp', { altKey: true }),
        key('keydown', 'ArrowUp', { ctrlKey: true }),
        key('keydown', 'Home', { metaKey: true })
      ]).toEqual([false, false, false, false])
      expect(key('keydown', 'ArrowUp')).toBe(true)
      yield* until(() => Option.contains(held(), 99))
      key('keyup', 'Shift')
      yield* Effect.sleep('20 millis')
      expect(held()).toEqual(Option.some(99))
      key('keyup', 'ArrowUp')
      yield* until(() => tempo() !== 98)
      expect([tempo(), held()]).toEqual([99, Option.none()])
    }).pipe(Effect.scoped)
  )

  it.live('a menu or the focus gone lets go; a double click puts 120', () =>
    Effect.gen(function* () {
      const { pointer, key, told, held, tempo } = yield* mounted
      pointer('pointerdown', 100, 1)
      pointer('pointermove', 70, 1)
      yield* until(() => Option.contains(held(), 108))
      told(new MouseEvent('contextmenu', { bubbles: true }))
      yield* until(() => tempo() !== 98)
      expect([tempo(), held()]).toEqual([108, Option.none()])
      key('keydown', 'ArrowUp')
      yield* until(() => Option.contains(held(), 109))
      told(new FocusEvent('blur'))
      yield* until(() => tempo() !== 108)
      expect([tempo(), held()]).toEqual([109, Option.none()])
      told(new MouseEvent('dblclick', { bubbles: true }))
      yield* until(() => tempo() !== 109)
      expect(tempo()).toBe(120)
    }).pipe(Effect.scoped)
  )

  it.live('removed mid-turn, it lets go: its last value goes into the project, and undo works again', () =>
    Effect.gen(function* () {
      const { pointer, held, tempo, ops, canUndo, unmount } = yield* mounted
      // A step of its own to undo: undo goes quiet while it turns.
      ops.setTempo(100)
      expect(canUndo()).toBe(true)
      pointer('pointerdown', 100, 1)
      pointer('pointermove', 70, 1)
      yield* until(() => Option.contains(held(), 110))
      expect(canUndo()).toBe(false)
      yield* unmount
      yield* until(() => tempo() !== 100)
      expect([tempo(), held(), canUndo()]).toEqual([110, Option.none(), true])
    }).pipe(Effect.scoped)
  )
})
