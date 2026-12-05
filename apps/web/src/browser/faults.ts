import { Effect, FiberSet, Layer, Record } from 'effect'
import { EngineHost } from '../services/engine-host'
import type { PageFaults } from '../services/faults'
import { ProjectSession } from '../services/session'

/**
 * The page's faults on `window` while it is open, if its address asks for them with `?faults`: the e2e tests break the
 * page as users get it, and only the page of their own tab. A reopening keeps the address, and so the faults.
 */
export const faultsLayer = Layer.effectDiscard(
  Effect.gen(function* () {
    const { faults } = yield* EngineHost
    const { breakSaving } = yield* ProjectSession
    const run = yield* FiberSet.makeRuntimePromise()
    const page: PageFaults = Record.map({ ...faults, breakSaving }, (fault) => () => run(fault))
    yield* Effect.acquireRelease(
      Effect.sync(() => Object.assign(window, { faults: page })),
      () => Effect.sync(() => Reflect.deleteProperty(window, 'faults'))
    )
  }).pipe(Effect.when(Effect.sync(() => new URLSearchParams(location.search).has('faults'))))
)
