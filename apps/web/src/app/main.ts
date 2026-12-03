// First, so a component's own rules come after the language's; the font before the language that names it.
import '@fontsource-variable/jetbrains-mono'
import './theme.css'
import { IndexedDb } from '@effect/platform-browser'
import { Effect, Layer, Option } from 'effect'
import { BrowserHost } from 'effect/ui/html'
import { projectListsLayer } from '../browser/project-list'
import { projectPagesLayer } from '../browser/project-pages'
import { projectStoreLayer } from '../browser/project-store'
import { viewStoresLayer } from '../browser/view-stores'
import { NotOpened } from '../pages/not-opened'
import { Project } from '../pages/project'
import { Projects } from '../projects/projects'
import { Address, addressOf, appBase } from '../services/address'
import { markOpened, openListed } from '../services/project-list'
import { OpenedProject } from '../services/session'
import { coreLayer, pageLoggerLayer } from './core'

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

/**
 * In place of the loading line, why the project's page didn't open, for as long as the page is. Its address goes
 * without a fragment: a link to the same address with one only scrolls.
 */
const notOpened = (reason: 'NotInBrowser' | 'ListUnavailable') =>
  Effect.flatMap(root, (root) =>
    Layer.launch(BrowserHost.mount(NotOpened, { reason, address: `${location.pathname}${location.search}` }, root))
  )

/**
 * The project the list has under `id`, for as long as the page is: drawn in place of the loading line once its core is
 * up, the engine starting with it.
 */
const projectPage = (id: string) =>
  Effect.gen(function* () {
    const opened = yield* openListed(id).pipe(Effect.provide(listsLayer))
    // The engine doesn't wait for the order of the list.
    yield* Effect.forkDetach(markOpened(opened).pipe(Effect.provide(listsLayer)))
    yield* Effect.sync(() => {
      document.title = `${opened.name} — Escapement`
    })
    return yield* Layer.launch(
      Layer.unwrap(Effect.map(root, (root) => BrowserHost.mount(Project, {}, root))).pipe(
        Layer.provide(coreLayer),
        Layer.provide(Layer.succeed(OpenedProject, opened))
      )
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
