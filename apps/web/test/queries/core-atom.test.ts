import { describe, expect, it } from '@effect/vitest'
import { Context, Effect, Fiber, Stream } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { coreAtom } from '../../src/queries/core-atom'

const Counter = Context.Service<{ readonly count: Atom.Writable<number> }>('Counter')

describe('coreAtom', () => {
  it.effect("sends the atom's value at once, then each it changes to, from the page's registry", () =>
    Effect.gen(function* () {
      const registry = AtomRegistry.make()
      const count = Atom.make(1).pipe(Atom.keepAlive)
      const counted = yield* coreAtom(
        'count',
        Counter,
        ({ count }) => count,
        (value) => `count ${value}`
      ).stream.pipe(
        Stream.take(3),
        Stream.runCollect,
        Effect.provideService(AtomRegistry.AtomRegistry, registry),
        Effect.provideService(Counter, { count }),
        Effect.forkChild
      )
      yield* Effect.yieldNow
      registry.set(count, 2)
      registry.set(count, 3)
      expect(yield* Fiber.join(counted)).toEqual(['count 1', 'count 2', 'count 3'])
    })
  )
})
