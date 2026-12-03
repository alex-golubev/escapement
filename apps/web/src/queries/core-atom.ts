import { type Context, Effect, Stream } from 'effect'
import { type Atom, AtomRegistry } from 'effect/reactivity'
import { Subscription } from 'effect/ui'

/**
 * An atom of a core service, as messages while the subscription lasts: the value it holds at once, then each it changes
 * to. The service and the page's registry come from the core's layer.
 */
export const coreAtom = <I, S, A, Msg>(
  name: string,
  service: Context.Key<I, S>,
  atomOf: (service: S) => Atom.Atom<A>,
  message: (value: A) => Msg
) =>
  Subscription.make(
    name,
    Stream.unwrap(
      Effect.map(Effect.zip(AtomRegistry.AtomRegistry, service), ([registry, core]) =>
        AtomRegistry.toStream(registry, atomOf(core))
      )
    ).pipe(Stream.map(message))
  )
