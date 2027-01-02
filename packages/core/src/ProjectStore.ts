import { Context, Effect, Layer, Stream, SubscriptionRef } from "effect"
import type { Project } from "./Project.ts"
import { applyCommand, type ProjectCommand, type TrackNotFound } from "./ProjectCommand.ts"

export interface ProjectStoreShape {
  readonly execute: (command: ProjectCommand) => Effect.Effect<void, TrackNotFound>
  /** Starts with the current project. A slow subscriber skips to the latest one. */
  readonly changes: Stream.Stream<Project>
}

/** Holds the open project. Commands are the only way to change it. */
export class ProjectStore extends Context.Service<ProjectStore, ProjectStoreShape>()("@escapement/core/ProjectStore") {}

/** Each call makes a separate store, so share the result. */
export const ProjectStoreLayer = (project: Project) =>
  Layer.effect(
    ProjectStore,
    Effect.gen(function* () {
      const ref = yield* SubscriptionRef.make(project)
      return ProjectStore.of({
        execute: (command) =>
          SubscriptionRef.updateEffect(ref, (project) => Effect.fromResult(applyCommand(project, command))),
        changes: SubscriptionRef.changes(ref).pipe(Stream.buffer({ capacity: 1, strategy: "sliding" }))
      })
    })
  )
