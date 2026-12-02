import type { Id } from '@escapement/model'
import { Context, type Effect } from 'effect'

/** Going to a project's page: the browser leaves for its address. */
export interface ProjectPages {
  readonly open: (id: Id) => Effect.Effect<void>
}

export const ProjectPages = Context.Service<ProjectPages>('ProjectPages')
