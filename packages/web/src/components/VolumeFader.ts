import { ProjectStore, Track, TrackId, Volume } from "@escapement/core"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Field, Slider } from "effect/ui/kit"
import { faderStep, formatVolume, positionOf, volumeAt } from "../fader.ts"

export const VolumeFaderMessage = UiSchema.TaggedEnum({
  Moved: { position: Schema.Finite },
  DoubleClicked: {},
  Reset: {},
  FinishedSetTrackVolume: {},
  ChangedTrack: {}
})

export class SetTrackVolume extends Command.Service<SetTrackVolume>()("mixer/SetTrackVolume", {
  args: { trackId: TrackId, volume: Volume },
  success: VolumeFaderMessage
}) {}

export const SetTrackVolumeLayer = SetTrackVolume.toLayer(
  ProjectStore.useSync(
    (store) => (args) =>
      // The track may have been deleted in the meantime.
      store
        .execute({ _tag: "SetTrackVolume", ...args })
        .pipe(Effect.ignore({ log: true }), Effect.as(VolumeFaderMessage.FinishedSetTrackVolume()))
  )
)

/** The slider queues pointer moves, and one that comes before the double click must not undo it. */
export const ResetAfterMoves = Command.make("mixer/ResetAfterMoves", {}, () =>
  Effect.yieldNow.pipe(Effect.as(VolumeFaderMessage.Reset()))
)

const unconfirmed = (requested: Volume | null, track: Track) => (requested === track.volume ? null : requested)

/** A component rather than a view function, so moving one fader does not draw the others. */
export const VolumeFader = Html.component({
  name: "VolumeFader",
  props: Schema.Struct({ track: Track }),
  // The next key press counts from the requested volume, which the project confirms a little later.
  model: Schema.Struct({ requested: Schema.NullOr(Volume) }),
  message: VolumeFaderMessage
}).make({
  init: () => ({ requested: null }),
  onPropsChange: () => VolumeFaderMessage.ChangedTrack(),
  update: {
    Moved: ($, { position }) => {
      const volume = volumeAt(position)
      return $.evolve({ requested: volume }).run(SetTrackVolume.make({ trackId: $.props.track.id, volume }))
    },
    DoubleClicked: ($) => $.run(ResetAfterMoves.make()),
    Reset: ($) => {
      const volume = Volume.make(1)
      return $.evolve({ requested: volume }).run(SetTrackVolume.make({ trackId: $.props.track.id, volume }))
    },
    FinishedSetTrackVolume: ($) => $.evolve({ requested: unconfirmed($.model.requested, $.props.track) }),
    ChangedTrack: ($) => $.evolve({ requested: unconfirmed($.model.requested, $.props.track) })
  },
  view: (h, { requested }) => {
    const volume = requested ?? h.props.track.volume
    return Field(h, {
      view: (field) =>
        Slider(h, {
          props: { value: positionOf(volume), min: 0, max: 1, step: faderStep, largeStep: 0.05 },
          onEmit: {
            Moved: ({ value }) => VolumeFaderMessage.Moved({ position: Number(value) }),
            Committed: () => undefined
          },
          view: (slider) =>
            slider.root(field.root(h.div)).children(
              field.label(h.label).children("Volume"),
              slider
                .control(h.div.class("fader"))
                .on("dblclick", VolumeFaderMessage.DoubleClicked())
                .children(
                  slider.track(h.div.class("fader-track")).children(
                    slider.thumb({
                      element: h.div.class("fader-thumb"),
                      input: field.control(h.input).attr("aria-valuetext", formatVolume(volume))
                    })
                  )
                ),
              slider.value(h.output).children(formatVolume(volume))
            )
        })
    })
  }
})
