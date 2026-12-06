import {
  createProject,
  followProject,
  Id,
  newWriter,
  type ProjectAtoms,
  setTempo,
  type Writer
} from '@escapement/model'
import { type Context, Effect, Layer } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { AtomRegistry } from 'effect/reactivity'
import * as Y from 'yjs'
import { coreInRegistry } from '../src/queries/core-shared'
import { type DomainOps, domainOpsLayer } from '../src/services/domain-ops'
import { ProjectView, projectViewOf } from '../src/services/project-view'
import { ProjectSession, sessionOf } from '../src/services/session'
import { turnsLayer } from '../src/services/turns'
import { viewStoreOf } from '../src/services/view-store'
import { savedIn } from './saved-in'

/**
 * A mount as the page's: the core's services, its registry among them, in the mount's context, there before the first
 * drawing. Through `Component.provide` they may come after it — the page's scheduler yields by time — and a shared
 * value that finds no registry in a Layer that is ready fails for good.
 */
export const withCore =
  <Core>(core: Context.Context<Core | AtomRegistry.AtomRegistry>) =>
  <A, E, R>(mount: Effect.Effect<A, E, R>) =>
    Effect.provideContext(mount, core)

/** The view of `project`, its store in memory. */
const memoryView = (project: ProjectAtoms) =>
  Effect.gen(function* () {
    const store = yield* Effect.provide(Effect.service(KeyValueStore.KeyValueStore), KeyValueStore.layerMemory)
    return yield* projectViewOf(yield* viewStoreOf(store, Id('project'), () => true), project)
  })

/**
 * The core of a new project as `made` writes it, by a writer other than the page: the page's session of it and its
 * view, its edits and their undo, the turns of its controls.
 */
export const sessionCore = (made: (doc: Y.Doc, by: Writer) => void = () => {}) =>
  Effect.suspend(() => {
    const doc = new Y.Doc()
    const by = newWriter('test')
    createProject(doc, by)
    made(doc, by)
    return Layer.build(
      Layer.mergeAll(turnsLayer, coreInRegistry<ProjectSession | DomainOps | ProjectView>()).pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            domainOpsLayer,
            Layer.effect(
              ProjectView,
              Effect.flatMap(ProjectSession, ({ project }) => memoryView(project))
            )
          )
        ),
        Layer.provideMerge(Layer.effect(ProjectSession, sessionOf(savedIn(doc), newWriter('page')))),
        Layer.provideMerge(AtomRegistry.layer)
      )
    )
  })

/** The core the tempo's field reads and turns, the project at `bpm`. */
export const tempoCore = (bpm: number) => sessionCore((doc, by) => setTempo(doc, by, bpm))

/** The core the panel reads: a new project's view, its store in memory. */
export const viewCore = Effect.suspend(() => {
  const doc = new Y.Doc()
  createProject(doc, newWriter('test'))
  return Layer.build(
    coreInRegistry<ProjectView>().pipe(
      Layer.provideMerge(Layer.effect(ProjectView, Effect.flatMap(followProject(doc), memoryView))),
      Layer.provideMerge(AtomRegistry.layer)
    )
  )
})
