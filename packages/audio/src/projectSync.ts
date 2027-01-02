import { ProjectStore, type Volume } from "@escapement/core"
import { Array, type Effect, Filter, Stream } from "effect"

/**
 * Sends the volume of the first track, the only one for now, at the start and each time it
 * changes. It follows the project, not the commands, so the cause of a change does not matter.
 */
export const syncProject = (setVolume: (volume: Volume) => Effect.Effect<void>) =>
  Stream.unwrap(ProjectStore.useSync(({ changes }) => changes)).pipe(
    Stream.filterMap(Filter.fromPredicateOption(({ tracks }) => Array.head(tracks))),
    Stream.map(({ volume }) => volume),
    Stream.changes,
    Stream.runForEach(setVolume)
  )
