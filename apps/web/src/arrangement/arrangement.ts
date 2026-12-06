import { ticksPerQuarter } from '@escapement/engine-description'
import { barTicks, storedId } from '@escapement/model'
import { Effect, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Plus } from 'lucide'
import { setStyleVar } from '../components/frame-writes'
import { frameMount, heardOf } from '../components/frames'
import { Icon } from '../components/icons'
import { logged } from '../components/logged'
import { coreShared } from '../queries/core-shared'
import { DomainOps } from '../services/domain-ops'
import { ProjectSession } from '../services/session'
import { Head } from './head'
import './arrangement.css'

/** The bars the ruler numbers, the lanes' lines as far: wider than a window gets, as the ruler doesn't scroll. */
export const rulerBars = 64

const barBeats = barTicks / ticksPerQuarter

/** A bar's number on the ruler, from 0, written as where it starts: `01.01.00`. */
export const barText = (bar: number) => `${String(bar + 1).padStart(2, '0')}.01.00`

/** Where the arrangement is heard, in bars from its start, as the playhead's `--at`. */
export const DrawPlayhead = frameMount('DrawPlayhead', (playhead) => ({ frame }) => {
  setStyleVar(playhead, '--at', String(heardOf(frame).tick / barTicks))
})

/** The live tracks, in their order. */
export const TrackIdsShared = coreShared('TrackIds', Schema.Array(storedId), ProjectSession, (session, get) =>
  get(session.project.trackIds)
)

/** A track after the others, playing a synth: a step of undo. */
export class AddTrack extends Command.Service<AddTrack>()('arrangement/AddTrack') {
  static readonly layer = this.toLayer(
    Effect.map(DomainOps, (ops) => () => logged(Effect.asVoid(Effect.sync(() => ops.addTrack()))))
  )
}

export const ArrangementMessage = UiSchema.TaggedEnum({
  ClickedAddTrack: {}
})

/**
 * The tracks' heads on the left, a row each, + Track under them; the bars along the ruler and down the lanes, and the
 * playhead across them, drawn every frame. The heads and the lanes scroll down under the ruler.
 */
export const ArrangementNoDeps = Html.component({
  name: 'Arrangement',
  model: Schema.Struct({}),
  message: ArrangementMessage,
  reads: { tracks: TrackIdsShared }
}).make({
  init: () => ({}),
  update: { ClickedAddTrack: ($) => $.run(AddTrack.make()) },
  view: (h) => {
    const { tracks } = h.reads
    return h.section
      .class('arrangement')
      .attr('aria-label', 'Arrangement')
      .style({ '--beats': String(barBeats), '--bars': String(rulerBars), '--tracks': String(tracks.length) })
      .children(
        h.div.class('arrangement__scroller').children(
          h.div.class('arrangement__sheet').children(
            h.div
              .class('arrangement__corner cap')
              .children(h.span.children('Track name'), h.span.children('In / Pan · Vol')),
            h.div
              .class('ruler')
              .attr('aria-hidden', 'true')
              .children(
                ...Array.from({ length: rulerBars }, (_, bar) => h.span.class('ruler__bar').children(barText(bar)))
              ),
            h.div.class('heads').children(
              h.ol
                .class('heads__list')
                .attr('aria-label', 'Tracks')
                .children(...tracks.map((track, row) => Head(h, { key: track, props: { track, row } }))),
              h.div.class('heads__add').children(
                h.button
                  .class('btn')
                  .attrs({
                    type: 'button',
                    'aria-label': 'Add a track',
                    'data-hint': 'Add a track playing a synth, after the last'
                  })
                  .on('click', ArrangementMessage.ClickedAddTrack())
                  .children(Icon(h, Plus), 'Track')
              )
            ),
            h.div.class('lanes'),
            h.div.class('playhead').attr('aria-hidden', 'true').onMount(DrawPlayhead())
          )
        ),
        tracks.length === 0 ? h.p.class('arrangement__none').children('No tracks yet: + Track adds one') : null
      )
  }
})

export const Arrangement = ArrangementNoDeps.pipe(Component.provide(AddTrack.layer))
