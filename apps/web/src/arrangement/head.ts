import { formatShort, gainText, type StripParam, type StripParamId, strip } from '@escapement/engine-description'
import { HoldTarget, type Id, storedId } from '@escapement/model'
import { Option, Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { coreFamily } from '../queries/core-shared'
import { ProjectSession } from '../services/session'

/** A track as its head shows it. */
export const TrackHead = Schema.Struct({
  name: Schema.String,
  colour: Schema.String,
  /** Its instrument's name; none if this build can't play the one it has. */
  instrument: Schema.Option(Schema.String),
  /** As heard: what a control turning them plays over the project's. */
  pan: Schema.Finite,
  volume: Schema.Finite
})
export type TrackHead = typeof TrackHead.Type

/** A track's head, by its ID; none for a track not live. */
export const TrackHeadShared = coreFamily(
  'TrackHead',
  Schema.Option(TrackHead),
  ProjectSession,
  (session, track: Id, get) => {
    const heard = (param: StripParamId, value: number) =>
      Option.getOrElse(get(session.held(HoldTarget.TrackStrip({ track, param }))), () => value)
    return Option.map(
      get(session.project.track(track)),
      ({ name, colour, instrument, strip }): TrackHead => ({
        name,
        colour,
        instrument: Option.map(instrument, ({ plugin }) => plugin.label),
        pan: heard('pan', strip.pan),
        volume: heard('volume', strip.volume)
      })
    )
  }
)

const panParam: Extract<StripParam, { readonly id: 'pan' }> = strip[1]

/** A track's number in the Arrangement, from 1: `01`. */
export const placeText = (row: number) => String(row + 1).padStart(2, '0')

/** How a track's strip sends it on, as a head reads it: `L14 • −3.2 dB`. */
export const mixText = ({ pan, volume }: Pick<TrackHead, 'pan' | 'volume'>) =>
  `${formatShort(panParam, pan)} • ${gainText(volume)}`

/**
 * A track's head, on its row: its colour down the left; its number and name; its instrument, and how its strip sends
 * it on.
 */
export const Head = Html.component({
  name: 'Head',
  /** Its row, from 0, of `of`. */
  props: Schema.Struct({ track: storedId, row: Schema.Int, of: Schema.Int }),
  model: Schema.Struct({}),
  message: Schema.Never,
  reads: { head: { owner: TrackHeadShared, select: (_model, { track }) => track } }
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const row = String(h.props.row)
    // Only the heads in sight are in the list: each says where it is among all.
    const placed = { 'aria-posinset': String(h.props.row + 1), 'aria-setsize': String(h.props.of) }
    return Option.match(h.reads.head, {
      // A track gone: empty until the list drops it.
      onNone: () => h.li.class('head').attrs(placed).style({ '--row': row }),
      onSome: (head) =>
        h.li
          .class('head')
          .attrs(placed)
          .style({ '--row': row, '--colour': head.colour })
          .children(
            h.div
              .class('head__line')
              .children(h.span.class('head__name').children(`${placeText(h.props.row)} ${head.name}`)),
            h.div
              .class('head__line head__sub')
              .children(
                h.span.class('head__instrument').children(Option.getOrElse(head.instrument, () => 'No instrument')),
                h.span
                  .class('head__mix num')
                  .attr('data-hint', `${head.name}'s pan and volume, in the project`)
                  .children(mixText(head))
              )
          )
    })
  }
})
