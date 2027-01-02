import { Project, ProjectStore } from "@escapement/core"
import { Array, Schema, Stream } from "effect"
import { Component, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SetTrackVolumeLayer, VolumeFader } from "./VolumeFader.ts"

const MixerMessage = UiSchema.TaggedEnum({
  ChangedProject: { project: Project }
})

export const Mixer = Html.component({
  name: "Mixer",
  model: Schema.Struct({ tracks: Project.fields.tracks }),
  message: MixerMessage
})
  .make({
    init: () => ({ tracks: [] }),
    update: {
      ChangedProject: ($, { project }) => $.evolve({ tracks: project.tracks })
    },
    subscriptions: () => [
      Subscription.make(
        "project",
        Stream.unwrap(ProjectStore.useSync(({ changes }) => changes)).pipe(
          Stream.map((project) => MixerMessage.ChangedProject({ project }))
        )
      )
    ],
    view: (h, { tracks }) =>
      h.section
        .attr("aria-label", "Mixer")
        .children(Array.map(tracks, (track) => VolumeFader(h, { key: track.id, props: { track } })))
  })
  .pipe(Component.provide(SetTrackVolumeLayer))
