import { barTicks, type Id, storedId } from '@escapement/model'
import { Option, Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { coreFamily } from '../queries/core-shared'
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
  clips: Schema.Array(LaneClip)
})
export type TrackLane = typeof TrackLane.Type

/** A track's lane, by its ID; none for a track not live. */
export const TrackLaneShared = coreFamily('TrackLane', Schema.Option(TrackLane), (core, track: Id, get) => {
  const session = core(ProjectSession)
  return Option.map(
    get(session.project.track(track)),
    ({ name, colour }): TrackLane => ({
      name,
      colour,
      heard: get(session.isHeard(track)),
      clips: get(session.project.trackClips(track)).map(({ id, tick, length }) => ({ id, tick, length }))
    })
  )
})

/** Ticks as the sheet places what is on it: in bars. */
const inBars = (ticks: number) => ticks / barTicks

/**
 * A track's lane on its row: its clips in the bars drawn, each from where it starts and as long as it plays, in the
 * track's colour and named by it. A double click on it asks for a clip: the sheet tells where.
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
      onSome: ({ name, colour, heard, clips }) =>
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
                  .attr('data-hint', `A clip on ${name}`)
                  .children(h.div.class('clip__box').children(h.span.class('clip__name').children(name)))
              )
          )
    })
  }
})
