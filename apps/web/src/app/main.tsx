// First, so a component's own rules come after the language's; the font before the language that names it.
import '@fontsource-variable/jetbrains-mono'
import './theme.css'
import { RegistryContext } from '@effect/atom-react'
import { IndexedDb } from '@effect/platform-browser'
import { Effect, Layer, ManagedRuntime, Option } from 'effect'
import { BrowserHost } from 'effect/ui/html'
import { type ComponentChildren, render } from 'preact'
import { projectListsLayer } from '../browser/project-list'
import { projectPagesLayer } from '../browser/project-pages'
import { projectStoreLayer } from '../browser/project-store'
import { viewStoresLayer } from '../browser/view-stores'
import { NotOpened } from '../pages/not-opened'
import { Projects } from '../projects/projects'
import { Address, addressOf, appBase } from '../services/address'
import { markOpened, openListed } from '../services/project-list'
import { OpenedProject } from '../services/session'
import { type Core, CoreContext } from '../ui/core-context'
import { App } from '../ui/screens/project/project'
import { coreLayer, coreServices, pageLoggerLayer } from './core'

/** The browser's list of projects, its IndexedDB opened only where a failure is caught: a browser may have none. */
const listsLayer = projectListsLayer(IndexedDb.layerWindow)

/** The page's root, the loading line gone from it: what is drawn there draws next to what is there. */
const root = Effect.suspend(() =>
  Option.match(Option.fromNullishOr(document.getElementById('app')), {
    onNone: () => Effect.die('The page has no #app'),
    onSome: (root) =>
      Effect.as(
        Effect.sync(() => root.replaceChildren()),
        root
      )
  })
)

/** Draws `page` in place of the loading line. */
const draw = (page: ComponentChildren) => Effect.flatMap(root, (root) => Effect.sync(() => render(page, root)))

/**
 * In place of the loading line, why the project's page didn't open, for as long as the page is. Its address goes
 * without a fragment: a link to the same address with one only scrolls.
 */
const notOpened = (reason: 'NotInBrowser' | 'ListUnavailable') =>
  Effect.flatMap(root, (root) =>
    Layer.launch(BrowserHost.mount(NotOpened, { reason, address: `${location.pathname}${location.search}` }, root))
  )

/** Runs an action in `runtime`; a failure is logged. */
const runIn =
  <R, E>(runtime: ManagedRuntime.ManagedRuntime<R, E>): Core['run'] =>
  (effect) => {
    runtime.runFork(effect.pipe(Effect.tapCause(Effect.logError)))
  }

/** The project the list has under `id`, drawn once it is open; the engine starts with it, once the list has it. */
const projectPage = (id: string) =>
  Effect.gen(function* () {
    const opened = yield* openListed(id).pipe(Effect.provide(listsLayer))
    // The engine doesn't wait for the order of the list.
    yield* Effect.forkDetach(markOpened(opened).pipe(Effect.provide(listsLayer)))
    const runtime = ManagedRuntime.make(coreLayer.pipe(Layer.provide(Layer.succeed(OpenedProject, opened))))
    const services = yield* Effect.provideContext(Effect.all(coreServices), yield* runtime.contextEffect)
    const core: Core = { ...services, run: runIn(runtime) }
    yield* Effect.sync(() => {
      document.title = `${opened.name} — Escapement`
    })
    yield* draw(
      <RegistryContext.Provider value={core.registry}>
        <CoreContext.Provider value={core}>
          <App />
        </CoreContext.Provider>
      </RegistryContext.Provider>
    )
  }).pipe(
    Effect.catchTags({
      ListUnavailable: () => notOpened('ListUnavailable'),
      NotInBrowser: () => notOpened('NotInBrowser')
    })
  )

/** The list of projects in this browser, for as long as the page is. */
const projectsPage = Effect.flatMap(root, (root) =>
  Layer.launch(
    BrowserHost.mount(Projects, {}, root).pipe(
      Layer.provide(Layer.mergeAll(listsLayer, projectStoreLayer, viewStoresLayer, projectPagesLayer))
    )
  )
)

Effect.runFork(
  Address.$match(addressOf(location.pathname, appBase), {
    Projects: () => projectsPage,
    Project: ({ id }) => projectPage(id)
  }).pipe(Effect.tapCause(Effect.logError), Effect.provide(pageLoggerLayer))
)
