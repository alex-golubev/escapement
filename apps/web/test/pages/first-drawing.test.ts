// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { vi } from 'vitest'
import { createProject, followProject, Id, newWriter, setTempo } from '@escapement/model'
import { Effect, Layer } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { AtomRegistry } from 'effect/reactivity'
import { Component } from 'effect/ui'
import { BrowserHost } from 'effect/ui/html'
import * as Y from 'yjs'
import { Panel } from '../../src/panel/panel'
import { coreInRegistry } from '../../src/queries/core-shared'
import { domainOpsLayer } from '../../src/services/domain-ops'
import { ProjectView, projectViewOf } from '../../src/services/project-view'
import { ProjectSession, sessionOf } from '../../src/services/session'
import { turnsLayer } from '../../src/services/turns'
import { centres, viewStoreOf } from '../../src/services/view-store'
import { Tempo } from '../../src/transport/tempo'
import { container, until } from '../frames'
import { savedIn } from '../saved-in'

/**
 * Each value `attribute` of the element at `selector` had, from when `mounted` drew it in a new room: what it was
 * before each change, `none` before it had one, then what it is once all is drawn.
 */
const drawnValues = <R>(
  mounted: (room: HTMLElement) => Effect.Effect<unknown, never, R>,
  selector: string,
  attribute: string
) =>
  Effect.gen(function* () {
    const room = yield* container
    const noted = vi.fn<(batch: Array<MutationRecord>) => void>()
    const observer = new MutationObserver(noted)
    observer.observe(room, { subtree: true, attributes: true, attributeOldValue: true })
    yield* mounted(room)
    yield* until(() => room.querySelector(selector) !== null)
    // Time for what a subscription would bring after the first drawing.
    yield* Effect.sleep('50 millis')
    const records = [...noted.mock.calls.flatMap(([batch]) => batch), ...observer.takeRecords()]
    observer.disconnect()
    const before = records
      .filter((record) => record.attributeName === attribute && (record.target as Element).matches(selector))
      .map((record) => record.oldValue ?? 'none')
    return [...before, room.querySelector(selector)?.getAttribute(attribute)]
  })

const doc = () => {
  const made = new Y.Doc()
  createProject(made, newWriter('test'))
  return made
}

describe("what the page draws first is the core's", () => {
  it.live('the panel as high as the view has it', () => {
    const registry = AtomRegistry.make()
    return Effect.gen(function* () {
      const store = yield* Effect.provide(Effect.service(KeyValueStore.KeyValueStore), KeyValueStore.layerMemory)
      const view = yield* projectViewOf(
        yield* viewStoreOf(store, Id('project'), () => true),
        yield* followProject(doc()),
        centres
      )
      view.resized(62.5, false)
      const core = Layer.mergeAll(Layer.succeed(ProjectView, view), Layer.succeed(AtomRegistry.AtomRegistry, registry))
      yield* Layer.build(coreInRegistry<ProjectView>().pipe(Layer.provide(core)))
      const shares = yield* drawnValues(
        (room) => BrowserHost.mountEffect(Panel.pipe(Component.provide(core)), {}, room),
        '.panel',
        'style'
      )
      expect(shares).toEqual(['--share:62.5'])
    }).pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry), Effect.scoped)
  })

  it.live('the tempo as the project has it', () =>
    Effect.gen(function* () {
      const registry = AtomRegistry.make()
      const project = doc()
      setTempo(project, newWriter('test'), 98)
      const core = Layer.mergeAll(turnsLayer, coreInRegistry<ProjectSession>()).pipe(
        Layer.provideMerge(domainOpsLayer),
        Layer.provideMerge(Layer.effect(ProjectSession, sessionOf(savedIn(project), newWriter('page')))),
        Layer.provideMerge(Layer.succeed(AtomRegistry.AtomRegistry, registry))
      )
      const built = yield* Layer.build(core)
      const tempos = yield* drawnValues(
        (room) => BrowserHost.mountEffect(Tempo.pipe(Component.provide(Layer.succeedContext(built))), {}, room),
        '.tempo',
        'aria-valuenow'
      )
      expect(tempos).toEqual(['98'])
    }).pipe(Effect.scoped)
  )
})
