import { barTicks, type Id, storedId } from '@escapement/model'
import { Effect, Option, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { logged } from '../components/logged'
import { coreFamily } from '../queries/core-shared'
import { ProjectView } from '../services/project-view'
import { ProjectSession } from '../services/session'
import { meets, Span } from './sheet'

/** A clip as its lane draws it: from its tick, as long as it plays. */
const LaneClip = Schema.Struct({ id: storedId, tick: Schema.Int, length: Schema.Int })

/** A track as its lane shows it. */
export const TrackLane = Schema.Struct({
  name: Schema.String,
  colour: Schema.String,
  /** Heard now, by the project and this page's solo. */
  heard: Schema.Boolean,
  /** The earliest first: a later one over an earlier where they meet. */
  clips: Schema.Array(LaneClip),
  /** Its clip chosen on this page, if one is. */
  chosen: Schema.Option(storedId)
})
export type TrackLane = typeof TrackLane.Type

/** A track's lane, by its ID; none for a track not live. */
export const TrackLaneShared = coreFamily('TrackLane', Schema.Option(TrackLane), (core, track: Id, get) => {
  const session = core(ProjectSession)
  return Option.map(get(session.project.track(track)), ({ name, colour }): TrackLane => {
    const clips = get(session.project.trackClips(track)).map(({ id, tick, length }) => ({ id, tick, length }))
    return {
      name,
      colour,
      heard: get(session.isHeard(track)),
      clips,
      chosen: Option.filter(get(core(ProjectView).chosenClip), (chosen) => clips.some(({ id }) => id === chosen))
    }
  })
})

/** The clip chosen on this page, or none: what a key acts on. */
export class ChooseClip extends Command.Service<ChooseClip>()('arrangement/ChooseClip', {
  args: { clip: Schema.Option(storedId) }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ clip }) =>
          logged(Effect.sync(() => view.chooseClip(clip)))
    )
  )
}

export const LaneMessage = UiSchema.TaggedEnum({
  /** On a clip, or on an empty place: none. */
  Pressed: { clip: Schema.Option(storedId) }
})

/** A press of the main button chooses the clip pressed, or none on an empty place. */
const pressed =
  (clip: Option.Option<Id>) =>
  ({ button }: Html.PointerPayload) =>
    button === 0 ? LaneMessage.Pressed({ clip }) : undefined

/** Ticks as the sheet places what is on it: in bars. */
const inBars = (ticks: number) => ticks / barTicks

/**
 * A track's lane on its row: its clips in the bars drawn, each from where it starts and as long as it plays, in the
 * track's colour and named by it; the chosen one framed. A press on a clip chooses it, on an empty place none. A double
 * click on it asks for a clip: the sheet tells where.
 */
export const LaneNoDeps = Html.component({
  name: 'Lane',
  /** Its row, from 0; the bars drawn. */
  props: Schema.Struct({ track: storedId, row: Schema.Int, bars: Span }),
  model: Schema.Struct({}),
  message: LaneMessage,
  reads: { lane: { owner: TrackLaneShared, select: (_model, { track }) => track } }
}).make({
  init: () => ({}),
  update: { Pressed: ($, { clip }) => $.run(ChooseClip.make({ clip })) },
  view: (h) => {
    const { track, row, bars } = h.props
    const lane = h.div.class('lane').attr('data-lane', track)
    return Option.match(h.reads.lane, {
      // A track gone: empty until the sheet drops it.
      onNone: () => lane.style({ '--row': String(row) }),
      onSome: ({ name, colour, heard, clips, chosen }) =>
        lane
          .style({ '--row': String(row), '--colour': colour })
          .attrs({
            'data-unheard': heard ? undefined : '',
            'data-hint': "Double-click for a clip here, a bar long from the bar's start"
          })
          .on('pointerdown', pressed(Option.none()))
          .children(
            ...clips
              .filter(({ tick, length }) => meets(bars, inBars(tick), inBars(tick + length)))
              .map(({ id, tick, length }) =>
                h.div
                  .key(id)
                  .class('clip')
                  .style({ '--at': String(inBars(tick)), '--length': String(inBars(length)) })
                  .attrs({
                    'data-chosen': Option.contains(chosen, id) ? '' : undefined,
                    'data-hint': `A clip on ${name}: a click chooses it, Delete erases it`
                  })
                  .on('pointerdown', pressed(Option.some(id)))
                  .children(h.div.class('clip__box').children(h.span.class('clip__name').children(name)))
              )
          )
    })
  }
})

export const Lane = LaneNoDeps.pipe(Component.provide(ChooseClip.layer))
