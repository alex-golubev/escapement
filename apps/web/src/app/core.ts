import { Layer, Logger } from 'effect'
import { Digest } from 'effect/crypto'
import { FetchHttpClient, HttpClient } from 'effect/http'
import { AtomRegistry } from 'effect/reactivity'
import { audioOutputLayer } from '../browser/audio-output'
import { faultsLayer } from '../browser/faults'
import { loadClocksLayer } from '../browser/load-clocks'
import { viewStoresLayer } from '../browser/view-stores'
import { pageLayer } from '../browser/page'
import { projectStoreLayer } from '../browser/project-store'
import { pageReopenLayer } from '../browser/reopen'
import { tabChannelsLayer } from '../browser/tab-channels'
import { clipHoldsLayer } from '../services/clip-holds'
import { domainOpsLayer } from '../services/domain-ops'
import { engineHostLayer, engineModuleLayer } from '../services/engine-host'
import { coreInRegistry } from '../queries/core-shared'
import { leavingLayer } from '../services/leaving'
import { preferencesLayer } from '../services/preferences'
import { projectSessionLayer } from '../services/session'
import { tabSyncLayer } from '../services/tab-sync'
import { turnsLayer } from '../services/turns'
import { projectViewLayer } from '../services/project-view'
import { keptViewsLayer, viewStoreLayer } from '../services/view-store'

/** By level: the browser shows an error as one, which Effect's own logger writes as a plain line. */
export const pageLoggerLayer = Logger.layer([Logger.withLeveledConsole(Logger.formatSimple)])

/**
 * The page's Effect core: the project it opened, its operations, the engine, the page's other tabs, how this browser
 * shows the project, and asking before the page goes with it unsaved, as long as it is open.
 */
const coreServicesLayer = Layer.mergeAll(
  turnsLayer,
  // With the faults its address may ask for.
  faultsLayer.pipe(Layer.provideMerge(engineHostLayer)),
  tabSyncLayer,
  clipHoldsLayer.pipe(Layer.provideMerge(projectViewLayer)),
  leavingLayer
).pipe(
  Layer.provideMerge(Layer.mergeAll(domainOpsLayer, viewStoreLayer, preferencesLayer)),
  // Built together: the engine's module compiles while the project, and the store of its view, load.
  Layer.provideMerge(
    Layer.mergeAll(engineModuleLayer, projectSessionLayer, keptViewsLayer, audioOutputLayer, pageReopenLayer)
  ),
  // What the browser gives the services: the page, its storage, the channels to its other tabs.
  Layer.provideMerge(Layer.mergeAll(pageLayer, projectStoreLayer, viewStoresLayer, tabChannelsLayer, loadClocksLayer)),
  Layer.provideMerge(AtomRegistry.layer),
  // The engine's module and the samples come over the network, the samples checked by their hashes.
  Layer.provideMerge(
    Layer.mergeAll(
      FetchHttpClient.layer,
      Digest.layerWebCrypto,
      // No tracer on the page: no spans, and no trace headers on each sample.
      Layer.succeed(HttpClient.TracerDisabledWhen, () => true),
      Layer.succeed(HttpClient.TracerPropagationEnabled, false)
    )
  ),
  Layer.provideMerge(pageLoggerLayer)
)

/** The core, in the page's registry once it is up: what the page draws first is already its. */
export const coreLayer = Layer.provideMerge(coreInRegistry(), coreServicesLayer)
