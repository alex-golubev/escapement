import { Context, Effect, Layer, Option, type Schema } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { UiAtom } from 'effect/ui'
import type { DomainOps } from '../services/domain-ops'
import type { EngineHost } from '../services/engine-host'
import type { ProjectView } from '../services/project-view'
import type { ProjectSession } from '../services/session'

/** The core's services whose values the interface reads. */
export type CoreServices = EngineHost | ProjectSession | DomainOps | ProjectView

/** The core's services, in the page's registry once the core is up. */
const core = Atom.make(Option.none<Context.Context<never>>()).pipe(Atom.keepAlive)

const coreIn = (get: Atom.AtomContext) =>
  Option.getOrThrowWith(
    get(core),
    () => new Error("The page's core isn't in its registry: it goes there before the page is drawn")
  )

/**
 * Puts the core's services into the page's registry, for its components to read from their first drawing on, until the
 * core is gone: all of them, unless a test says which.
 */
export const coreInRegistry = <Services extends CoreServices = CoreServices>() =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const registry = yield* AtomRegistry.AtomRegistry
      const services = yield* Effect.context<Services>()
      yield* Effect.acquireRelease(
        Effect.sync(() => registry.set(core, Option.some(services))),
        () => Effect.sync(() => registry.set(core, Option.none()))
      )
    })
  )

/**
 * A value of the core's for components to read in `reads`: what `read` makes of `service`, as the page's registry has
 * it. Only read: a component changes the core through its services' commands.
 */
export const coreShared = <const Name extends string, I extends CoreServices, S, A>(
  name: Name,
  schema: Schema.Codec<A, unknown>,
  service: Context.Key<I, S>,
  read: (service: S, get: Atom.AtomContext) => A
) =>
  UiAtom.share(
    Atom.make((get) => read(Context.getUnsafe(coreIn(get), service), get)),
    { name, schema }
  )

/**
 * Values of the core's by an argument, such as a track's by its ID: as `coreShared`, each reader reading the one its
 * `reads` entry selects.
 */
export const coreFamily = <const Name extends string, I extends CoreServices, S, Arg, A>(
  name: Name,
  schema: Schema.Codec<A, unknown>,
  service: Context.Key<I, S>,
  read: (service: S, arg: Arg, get: Atom.AtomContext) => A
) =>
  UiAtom.family(
    Atom.family((arg: Arg) => Atom.make((get) => read(Context.getUnsafe(coreIn(get), service), arg, get))),
    { name, schema }
  )
