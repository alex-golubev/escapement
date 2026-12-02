import { Effect, Schema } from 'effect'
import { Query } from 'effect/ui'
import { ListedProject, ListUnavailable, listedBy, ProjectLists } from '../services/project-list'

/**
 * The projects this browser keeps, the last opened first. Never fresh: read again as a page shows it, and as the tab
 * comes back into sight, since another tab may have changed the list.
 */
export class ListProjects extends Query.Service<ListProjects>()('projects/ListProjects', {
  success: Schema.Array(ListedProject),
  error: ListUnavailable,
  staleTime: 0
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const listed = listedBy(yield* ProjectLists)
      return () => listed((list) => list.all)
    })
  )
}
