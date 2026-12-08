import { Tick, ticksPerQuarter } from '@escapement/engine-description'
import { barTicks, storedId } from '@escapement/model'
import { Effect, Layer, Option, Schema } from 'effect'
import { Command, Component, Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Plus } from 'lucide'
import { setStyleVar } from '../components/frame-writes'
import { frameMount, heardOf } from '../components/frames'
import { Icon } from '../components/icons'
import { logged } from '../components/logged'
import { coreShared } from '../queries/core-shared'
import { DomainOps } from '../services/domain-ops'
import { ProjectView } from '../services/project-view'
import { ProjectSession } from '../services/session'
import { Head } from './head'
import { Lane } from './lane'
import { byFocus, HeadFocus, Holder, hasRow, LaneSpot, LaneSpots, Rows, SheetEvent, SheetScroll } from './sheet'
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
export const TrackIdsShared = coreShared('TrackIds', Schema.Array(storedId), (core, get) =>
  get(core(ProjectSession).project.trackIds)
)

/** How far the Arrangement is scrolled down, in tracks. */
export const ScrolledDownShared = coreShared('ScrolledDown', Schema.Finite, (core, get) =>
  get(core(ProjectView).arrangementScroll.down)
)

/** The Arrangement scrolled down so many tracks, kept in the view. */
export class ScrollDown extends Command.Service<ScrollDown>()('arrangement/ScrollDown', {
  args: { down: Schema.Finite }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ down }) =>
          logged(Effect.sync(() => view.scrollArrangement('down', down)))
    )
  )
}

/** A track after the others, playing a synth, chosen: a step of undo, as the choice isn't. */
export class AddTrack extends Command.Service<AddTrack>()('arrangement/AddTrack') {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.all([DomainOps, ProjectView]),
      ([ops, view]) =>
        () =>
          logged(Effect.asVoid(Effect.sync(() => Option.map(ops.addTrack(), view.show))))
    )
  )
}

/**
 * A clip from the start of the bar, from 0, as long as a new one with no notes is: a bar. A step of undo; none past the
 * end of time.
 */
export class AddClip extends Command.Service<AddClip>()('arrangement/AddClip', { args: LaneSpot.fields }) {
  static readonly layer = this.toLayer(
    Effect.map(
      DomainOps,
      (ops) =>
        ({ track, bar }) =>
          logged(
            Effect.asVoid(
              Effect.sync(() => Option.map(Tick.option(bar * barTicks), (tick) => ops.addClip({ track, tick })))
            )
          )
    )
  )
}

export const ArrangementMessage = UiSchema.TaggedEnum({
  ClickedAddTrack: {},
  DoubleClickedLane: { spot: LaneSpot },
  Scrolled: { event: SheetEvent },
  Focused: { focused: Schema.Option(Holder) }
})

/**
 * The tracks' heads on the left, a row each, + Track under them; their lanes with their clips, the bars along the
 * ruler and down the lanes, and the playhead across them, drawn every frame. A double click on a lane adds a clip
 * there. The heads and the lanes scroll down under the ruler, as far as the view keeps: only the rows in sight are
 * drawn, and three each way, and the head with the focus wherever it is, and those by it.
 */
export const ArrangementNoDeps = Html.component({
  name: 'Arrangement',
  /** The rows in sight; the head with the focus. */
  model: Schema.Struct({ rows: Rows, focused: Schema.Option(Holder) }),
  message: ArrangementMessage,
  reads: { tracks: TrackIdsShared, down: ScrolledDownShared }
}).make({
  init: () => ({ rows: { from: 0, to: Option.some(0) }, focused: Option.none() }),
  update: {
    ClickedAddTrack: ($) => $.run(AddTrack.make()),
    DoubleClickedLane: ($, { spot }) => $.run(AddClip.make(spot)),
    Scrolled: ($, { event }) =>
      SheetEvent.match(event, {
        Sighted: ({ rows }) => $.evolve({ rows }),
        Stood: ({ down }) => $.run(ScrollDown.make({ down }))
      }),
    Focused: ($, { focused }) => $.evolve({ focused })
  },
  view: (h, { rows, focused }) => {
    const { tracks, down } = h.reads
    // Where the head with the focus is now; gone, where it was: the focus goes on to one by it.
    const near = Option.map(focused, ({ track, row }) => {
      const at = tracks.indexOf(track)
      return at < 0 ? row : at
    })
    return h.section
      .class('arrangement')
      .attr('aria-label', 'Arrangement')
      .style({ '--beats': String(barBeats), '--bars': String(rulerBars), '--tracks': String(tracks.length) })
      .children(
        h.div
          .class('arrangement__scroller')
          .onMount(SheetScroll({ down }).pipe(Mount.map((event) => ArrangementMessage.Scrolled({ event }))))
          .children(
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
              h.div
                .class('heads')
                .onMount(HeadFocus().pipe(Mount.map((focused) => ArrangementMessage.Focused({ focused }))))
                .children(
                  h.ol
                    .class('heads__list')
                    // A list to Safari too, with no marks: each head says where it stands among all.
                    .attrs({ role: 'list', 'aria-label': 'Tracks' })
                    .children(
                      // Out of sight, the focus stays in its head: not lost to the page.
                      ...tracks.flatMap((track, row) =>
                        hasRow(rows, row) || byFocus(near, row)
                          ? [Head(h, { key: track, props: { track, row, of: tracks.length } })]
                          : []
                      )
                    ),
                  h.div.class('heads__add').children(
                    h.button
                      .class('btn')
                      .attrs({
                        type: 'button',
                        'aria-label': 'Add a track',
                        'data-hint': 'Add a track playing a synth, after the last, and show it in the panel'
                      })
                      .on('click', ArrangementMessage.ClickedAddTrack())
                      .children(Icon(h, Plus), 'Track')
                  )
                ),
              h.div
                .class('lanes')
                // A screen reader hears of clips once they can be chosen.
                .attr('aria-hidden', 'true')
                .onMount(LaneSpots().pipe(Mount.map((spot) => ArrangementMessage.DoubleClickedLane({ spot }))))
                .children(
                  ...tracks.flatMap((track, row) =>
                    hasRow(rows, row) ? [Lane(h, { key: track, props: { track, row } })] : []
                  )
                ),
              h.div.class('playhead').attr('aria-hidden', 'true').onMount(DrawPlayhead())
            )
          ),
        tracks.length === 0 ? h.p.class('arrangement__none').children('No tracks yet: + Track adds one') : null
      )
  }
})

export const Arrangement = ArrangementNoDeps.pipe(
  Component.provide(Layer.mergeAll(AddTrack.layer, AddClip.layer, ScrollDown.layer))
)
