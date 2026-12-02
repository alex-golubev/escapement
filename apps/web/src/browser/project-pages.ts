import { Effect, Layer } from 'effect'
import { projectHref } from '../services/address'
import { ProjectPages } from '../services/project-pages'

/** A project's page by its address: this page goes, the project's loads. */
export const projectPagesLayer = Layer.succeed(ProjectPages, {
  open: (id) => Effect.sync(() => location.assign(projectHref(id)))
})
