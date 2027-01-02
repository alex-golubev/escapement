import { Array, Option, Result, Schema } from "effect"
import { type Project, TrackId, Volume } from "./Project.ts"

export const ProjectCommand = Schema.TaggedUnion({
  SetTrackVolume: { trackId: TrackId, volume: Volume }
})
export type ProjectCommand = typeof ProjectCommand.Type

export class TrackNotFound extends Schema.TaggedError<TrackNotFound, { readonly brand: unique symbol }>()(
  "TrackNotFound",
  { trackId: TrackId }
) {}

/** Tracks that the command does not change stay the same objects, so changes are cheap to find. */
export const applyCommand = (project: Project, command: ProjectCommand): Result.Result<Project, TrackNotFound> =>
  ProjectCommand.match(command, {
    SetTrackVolume: ({ trackId, volume }) =>
      Array.findFirstIndex(project.tracks, ({ id }) => id === trackId).pipe(
        Option.flatMap((index) => Array.modify(project.tracks, index, (track) => ({ ...track, volume }))),
        Option.map((tracks) => ({ ...project, tracks })),
        Result.fromOption(() => new TrackNotFound({ trackId }))
      )
  })
