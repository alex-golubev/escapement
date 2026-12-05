import { describe, expect, it } from '@effect/vitest'
import { vi } from 'vitest'
import { createProject, followProject, Id, newWriter } from '@escapement/model'
import { Context, Effect, Layer, Schema } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { type Atom, AtomRegistry } from 'effect/reactivity'
import * as Y from 'yjs'
import { coreInRegistry, coreShared } from '../../src/queries/core-shared'
import { ProjectView, projectViewOf } from '../../src/services/project-view'
import { centres, PanelHeight, viewStoreOf } from '../../src/services/view-store'

const Height = coreShared('Height', PanelHeight, ProjectView, (view, get) => get(view.panel))

/** A new project's view as a page opens it, in the page's registry, and the registry. */
const opened = Effect.suspend(() => {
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
    return { registry, view }
  }).pipe(Effect.provideService(AtomRegistry.AtomRegistry, registry))
})

describe('coreShared', () => {
  it.effect("reads what a core service has, as the page's registry has it, then each change", () =>
    Effect.gen(function* () {
      const { registry, view } = yield* opened
      yield* Layer.build(coreInRegistry<ProjectView>()).pipe(
        Effect.provideService(ProjectView, view),
        Effect.provideService(AtomRegistry.AtomRegistry, registry)
      )
      const read = vi.fn<(height: PanelHeight) => void>()
      // Let go of before the core is, as a page's components are.
      yield* Effect.acquireRelease(
        Effect.sync(() => registry.subscribe(Height.atom, read, { immediate: true })),
        (unsubscribe) => Effect.sync(unsubscribe)
      )
      view.resized(62.5, false)
      expect(read.mock.calls.map(([height]) => height)).toEqual([
        { share: 44, folded: false },
        { share: 62.5, folded: false }
      ])
    }).pipe(Effect.scoped)
  )

  it('read before the core is in the registry, it fails, saying so', () => {
    expect(() => AtomRegistry.make().get(Height.atom)).toThrow("The page's core isn't in its registry")
  })

  it.effect('read once the core is gone, it fails as before it came', () =>
    Effect.gen(function* () {
      const { registry, view } = yield* opened
      yield* Effect.scoped(
        Layer.build(coreInRegistry<ProjectView>()).pipe(
          Effect.provideService(ProjectView, view),
          Effect.provideService(AtomRegistry.AtomRegistry, registry)
        )
      )
      expect(() => registry.get(Height.atom)).toThrow("The page's core isn't in its registry")
    })
  )

  it("takes only the core's services", () => {
    const Other = Context.Service<{ readonly count: Atom.Atom<number> }>('Other')
    // @ts-expect-error: not a service of the core's
    // @effect-diagnostics-next-line missingEffectContext:off
    coreShared('Other', Schema.Finite, Other, (other, get) => get(other.count))
  })
})
