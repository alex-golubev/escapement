import { Effect } from 'effect'
import { vi } from 'vitest'
import { until } from './frames'

/**
 * The listeners added to the page's elements, until the scope ends: a mount adds its own a moment after its element is
 * drawn. happy-dom's elements have them from an EventTarget of its own, above Node, not from the global one.
 */
export const listening = Effect.map(
  Effect.acquireRelease(
    Effect.sync(() => vi.spyOn(Object.getPrototypeOf(Node.prototype) as EventTarget, 'addEventListener')),
    (spy) => Effect.sync(() => spy.mockRestore())
  ),
  (spy) => ({
    /** Waits until `element` listens to `type`. */
    until: (element: Element, type: string) =>
      until(
        () => spy.mock.contexts.some((target, at) => target === element && spy.mock.calls[at]?.[0] === type),
        `<${element.localName}> listening to ${type}`
      )
  })
)
