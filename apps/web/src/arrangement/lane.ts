import { barTicks, type Id, storedId } from '@escapement/model'
import { Option, Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { coreFamily } from '../queries/core-shared'
import { HeldBy, ProjectView } from '../services/project-view'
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
  /** The earliest first: a later one over an earlier where they meet; a clip held over it last, where it goes. */
  clips: Schema.Array(LaneClip),
  /** Its clip chosen on this page, if one is. */
  chosen: Schema.Option(storedId),
  /** The clip held over it, if one is, and by what: its own, or another track's. */
  held: Schema.Option(Schema.Struct({ id: storedId, by: HeldBy }))
})
export type TrackLane = typeof TrackLane.Type

/**
 * A track's lane, by its ID; none for a track not live. A clip held on the sheet is on the lane it is held over, not on
 * its own.
 */
export const TrackLaneShared = coreFamily('TrackLane', Schema.Option(TrackLane), (core, track: Id, get) => {
  const session = core(ProjectSession)
  const view = core(ProjectView)
  return Option.map(get(session.project.track(track)), ({ name, colour }): TrackLane => {
    const held = get(view.heldClip)
    const heldHere = Option.filter(held, (hold) => hold.track === track)
    const clips = [
      ...get(session.project.trackClips(track))
        .filter(({ id }) => !Option.exists(held, ({ clip }) => clip === id))
        .map(({ id, tick, length }) => ({ id, tick, length })),
      ...Option.toArray(Option.map(heldHere, ({ clip, tick, length }) => ({ id: clip, tick, length })))
    ]
    return {
      name,
      colour,
      heard: get(session.isHeard(track)),
      clips,
      chosen: Option.filter(get(view.chosenClip), (chosen) => clips.some(({ id }) => id === chosen)),
      held: Option.map(heldHere, ({ clip, by }) => ({ id: clip, by }))
    }
  })
})

/** Ticks as the sheet places what is on it: in bars. */
const inBars = (ticks: number) => ticks / barTicks

/**
 * A track's lane on its row: its clips in the bars drawn, each from where it starts and as long as it plays, in the
 * track's colour and named by it, an end to drag at its right; the chosen one framed, the one held whole lifted, the
 * one held by its end with it lit. The sheet hears the pointer on it.
 */
export const Lane = Html.component({
  name: 'Lane',
  /** Its row, from 0; the bars drawn. */
  props: Schema.Struct({ track: storedId, row: Schema.Int, bars: Span }),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: { lane: { owner: TrackLaneShared, select: (_model, { track }) => track } }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const { track, row, bars } = h.props
    const lane = h.div.class('lane').attr('data-lane', track)
    return Option.match(h.reads.lane, {
      // A track gone: empty until the sheet drops it.
      onNone: () => lane.style({ '--row': String(row) }),
      onSome: ({ name, colour, heard, clips, chosen, held }) =>
        lane
          .style({ '--row': String(row), '--colour': colour })
          .attrs({
            'data-unheard': heard ? undefined : '',
            'data-hint': "Double-click for a clip here, a bar long from the bar's start"
          })
          .children(
            ...clips
              .filter(({ tick, length }) => meets(bars, inBars(tick), inBars(tick + length)))
              .map(({ id, tick, length }) =>
                h.div
                  .key(id)
                  .class('clip')
                  .style({ '--at': String(inBars(tick)), '--length': String(inBars(length)) })
                  .attrs({
                    'data-clip': id,
                    'data-chosen': Option.contains(chosen, id) ? '' : undefined,
                    'data-held': Option.getOrUndefined(
                      Option.map(
                        Option.filter(held, (hold) => hold.id === id),
                        ({ by }) => by
                      )
                    ),
                    'data-hint': `A clip on ${name}: drag to move it, onto another track too; double-click for its notes in the panel; Delete erases it`
                  })
                  .children(
                    h.div.class('clip__box').children(
                      h.span.class('clip__name').children(name),
                      h.span.class('clip__end').attrs({
                        'data-clip-end': '',
                        'data-hint': "Drag the clip's end: longer or shorter, by beats"
                      })
                    )
                  )
              )
          )
    })
  }
})
