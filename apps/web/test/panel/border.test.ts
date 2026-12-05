// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { createProject, followProject, Id, newWriter } from '@escapement/model'
import { Effect, Layer, Option } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { AtomRegistry } from 'effect/reactivity'
import { Component } from 'effect/ui'
import { BrowserHost } from 'effect/ui/html'
import * as Y from 'yjs'
import { Panel } from '../../src/panel/panel'
import { coreInRegistry } from '../../src/queries/core-shared'
import { ProjectView, projectViewOf } from '../../src/services/project-view'
import { centres, viewStoreOf } from '../../src/services/view-store'
import { container, until } from '../frames'
import { listening } from '../listening'

/** `element` from `top` to `bottom` as the test says, with no layout to place it. */
const standing = <E extends Element>(element: E, box: () => { readonly top: number; readonly bottom: number }) =>
  Object.assign(element, {
    getBoundingClientRect: () => {
      const { top, bottom } = box()
      return DOMRect.fromRect({ y: top, height: bottom - top })
    }
  })

const found = <E>(element: E | null) => Option.getOrThrow(Option.fromNullishOr(element))

/**
 * A new project's panel in a room 800 pixels high whose least is 120, a project view behind it: its top edge
 * where the view's share puts it, as a page lays it out.
 */
const mounted = Effect.suspend(() => {
  const registry = AtomRegistry.make()
  return Effect.gen(function* () {
    const doc = new Y.Doc()
    createProject(doc, newWriter('test'))
    const store = yield* Effect.provide(Effect.service(KeyValueStore.KeyValueStore), KeyValueStore.layerMemory)
    const view = yield* projectViewOf(
      yield* viewStoreOf(store, Id('project'), () => true),
      yield* followProject(doc),
      centres
    )
    yield* Layer.build(coreInRegistry<ProjectView>()).pipe(Effect.provideService(ProjectView, view))
    const listeners = yield* listening
    const room = standing(yield* container, () => ({ top: 0, bottom: 800 }))
    room.style.setProperty('--least', '120px')
    yield* BrowserHost.mountEffect(
      Panel.pipe(
        Component.provide(
          Layer.mergeAll(Layer.succeed(ProjectView, view), Layer.succeed(AtomRegistry.AtomRegistry, registry))
        )
      ),
      {},
      room
    )
    yield* until(() => room.querySelector('.panel') !== null)
    const section = standing(found(room.querySelector<HTMLElement>('.panel')), () => ({
      top: 800 * (1 - registry.get(view.panel).share / 100),
      bottom: 800
    }))
    const border = found(section.querySelector<HTMLElement>('.border'))
    // Its mount listens to a double click last.
    yield* listeners.until(border, 'dblclick')
    const pointer = (type: string, clientY: number, button = 0) =>
      border.dispatchEvent(new PointerEvent(type, { pointerId: 1, button, buttons: 1, clientY, bubbles: true }))
    const key = (name: string, held: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...held })
      border.dispatchEvent(event)
      return event.defaultPrevented
    }
    return {
      border,
      pointer,
      key,
      placed: () => registry.get(view.panel),
      share: () => section.style.getPropertyValue('--share')
    }
  }).pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry))
})

describe("the panel's border", () => {
  it.live('held, the panel follows the pointer from where it grabbed the border; let go, the view keeps it', () =>
    Effect.gen(function* () {
      const { border, pointer, placed, share } = yield* mounted
      // 44% of 800 high: its top edge at 448; grabbed 2 pixels under it.
      pointer('pointerdown', 450)
      expect(border.hasPointerCapture(1)).toBe(true)
      yield* until(() => border.dataset.held === 'true')
      pointer('pointermove', 300)
      yield* until(() => share() === '62.75')
      expect(share()).toBe('62.75')
      expect(placed()).toEqual({ share: 44, folded: false })
      border.releasePointerCapture(1)
      border.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
      yield* until(() => placed().share !== 44)
      expect(placed()).toEqual({ share: 62.75, folded: false })
      expect(border.dataset.held).toBe('false')
      // Not held: a move does nothing.
      pointer('pointermove', 100)
      yield* Effect.sleep('20 millis')
      expect(share()).toBe('62.75')
    }).pipe(Effect.scoped)
  )

  it.live('a move with no button down lets go: its release went where the page did not hear it', () =>
    Effect.gen(function* () {
      const { border, pointer, placed, share } = yield* mounted
      pointer('pointerdown', 450)
      pointer('pointermove', 300)
      yield* until(() => share() === '62.75')
      border.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 0, clientY: 200, bubbles: true }))
      yield* until(() => placed().share !== 44)
      expect(placed()).toEqual({ share: 62.75, folded: false })
      expect(border.hasPointerCapture(1)).toBe(false)
      expect(border.dataset.held).toBe('false')
    }).pipe(Effect.scoped)
  )

  it.live('only the main button holds it', () =>
    Effect.gen(function* () {
      const { border, pointer } = yield* mounted
      pointer('pointerdown', 450, 2)
      expect(border.hasPointerCapture(1)).toBe(false)
    }).pipe(Effect.scoped)
  )

  it.live('an arrow key moves it a twentieth of the room, kept at once; with Alt, Ctrl or Cmd, the key is left', () =>
    Effect.gen(function* () {
      const { key, placed } = yield* mounted
      expect(key('ArrowUp')).toBe(true)
      yield* until(() => placed().share === 49)
      expect(placed()).toEqual({ share: 49, folded: false })
      expect([
        key('ArrowDown', { ctrlKey: true }),
        key('ArrowDown', { altKey: true }),
        key('ArrowDown', { metaKey: true }),
        key('Home')
      ]).toEqual([false, false, false, false])
      yield* Effect.sleep('20 millis')
      expect(placed()).toEqual({ share: 49, folded: false })
    }).pipe(Effect.scoped)
  )

  it.live('a double click puts it where a new project has it', () =>
    Effect.gen(function* () {
      const { border, key, placed, share } = yield* mounted
      key('ArrowUp')
      yield* until(() => placed().share === 49)
      border.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      yield* until(() => placed().share === 44)
      expect([placed(), share()]).toEqual([{ share: 44, folded: false }, '44'])
    }).pipe(Effect.scoped)
  )
})
