import { describe, expect, it } from '@effect/vitest'
import { vi } from 'vitest'
import { createProject, followProject, Id, newWriter } from '@escapement/model'
import { Context, Effect, Layer, Schema } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { type Atom, AtomRegistry } from 'effect/reactivity'
import * as Y from 'yjs'
import { coreInRegistry, coreShared } from '../../src/queries/core-shared'
import { ProjectView, projectViewOf } from '../../src/services/project-view'
import { PanelHeight, viewStoreOf } from '../../src/services/view-store'

const Height = coreShared('Height', PanelHeight, (core, get) => get(core(ProjectView).panel))

/** A new project's view as a page opens it, in the page's registry, and the registry. */
const opened = Effect.suspend(() => {
  const registry = AtomRegistry.make()
  return Effect.gen(function* () {
    const doc = new Y.Doc()
    createProject(doc, newWriter('test'))
    const store = yield* Effect.provide(Effect.service(KeyValueStore.KeyValueStore), KeyValueStore.layerMemory)
    const view = yield* projectViewOf(yield* viewStoreOf(store, Id('project'), () => true), yield* followProject(doc))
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

  it.effect('made anew with the same content, it tells no change', () =>
    Effect.gen(function* () {
      const { registry, view } = yield* opened
      yield* Layer.build(coreInRegistry<ProjectView>()).pipe(
        Effect.provideService(ProjectView, view),
        Effect.provideService(AtomRegistry.AtomRegistry, registry)
      )
      const Share = coreShared('Share', Schema.Struct({ share: Schema.Finite }), (core, get) => ({
        share: get(core(ProjectView).panel).share
      }))
      const read = vi.fn<(share: { readonly share: number }) => void>()
      yield* Effect.acquireRelease(
        Effect.sync(() => registry.subscribe(Share.atom, read, { immediate: true })),
        (unsubscribe) => Effect.sync(unsubscribe)
      )
      // Folded, it keeps its share.
      view.resized(4, true)
      view.resized(62.5, false)
      expect(read.mock.calls.map(([share]) => share)).toEqual([{ share: 44 }, { share: 62.5 }])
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
    coreShared('Other', Schema.Finite, (core, get) =>
      // @ts-expect-error: not a service of the core's
      // @effect-diagnostics-next-line missingEffectContext:off
      get(core(Other).count)
    )
  })
})
