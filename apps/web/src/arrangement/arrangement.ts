import { Tick, ticksPerQuarter } from '@escapement/engine-description'
import { arrangementEnd, barTicks, storedId } from '@escapement/model'
import { Effect, Layer, Option, Schema } from 'effect'
import { Command, Component, Mount, UiSchema } from 'effect/ui'
import { Html, HtmlSubscription } from 'effect/ui/html'
import { Plus } from 'lucide'
import { beatText } from '../components/beats'
import { setStyleVar } from '../components/frame-writes'
import { frameMount, heardOf } from '../components/frames'
import { Icon } from '../components/icons'
import { logged } from '../components/logged'
import { coreShared } from '../queries/core-shared'
import { ClipHolds, SheetPoint } from '../services/clip-holds'
import { DomainOps } from '../services/domain-ops'
import { HeldBy, ProjectView } from '../services/project-view'
import { ProjectSession } from '../services/session'
import { Head } from './head'
import { Lane } from './lane'
import {
  byFocus,
  HeadFocus,
  Holder,
  LaneEvent,
  LanePointer,
  LaneSpot,
  Place,
  SheetEvent,
  SheetScroll,
  Sight,
  within
} from './sheet'
import './arrangement.css'

/** Bars past the arrangement's end on the sheet: room for what comes next. */
export const roomBars = 16

const barBeats = barTicks / ticksPerQuarter

/** A bar's number on the ruler, from 0, written as where it starts: `01.01.00`. */
export const barText = (bar: number) => beatText(bar * barTicks)

/** So many of what, none at 0: `1 bar`, `2 beats`. */
const counted = (count: number, what: string) =>
  Option.liftPredicate(`${count} ${what}${count === 1 ? '' : 's'}`, () => count > 0)

/**
 * How long a clip from `tick` is, `length` ticks, as bars and beats, `1 bar 2 beats`: the beats it reaches into,
 * from the one it starts in.
 */
export const lengthText = (tick: number, length: number) => {
  const beats = Math.ceil((tick + length) / ticksPerQuarter) - Math.floor(tick / ticksPerQuarter)
  return [counted(Math.floor(beats / barBeats), 'bar'), counted(beats % barBeats, 'beat')]
    .flatMap(Option.toArray)
    .join(' ')
}

/** Where the arrangement is heard, in bars from its start, as the playhead's `--at`. */
export const DrawPlayhead = frameMount('DrawPlayhead', (playhead) => ({ frame }) => {
  setStyleVar(playhead, '--at', String(heardOf(frame).tick / barTicks))
})

/** The live tracks, in their order. */
export const TrackIdsShared = coreShared('TrackIds', Schema.Array(storedId), (core, get) =>
  get(core(ProjectSession).project.trackIds)
)

/** Where the arrangement ends, in bars: at the end of its last clip's bar, a bar at least. */
export const EndShared = coreShared(
  'End',
  Schema.Int,
  (core, get) => arrangementEnd(get(core(ProjectSession).project.arrangementClips)) / barTicks
)

/** The clip chosen on this page, if one is. */
export const ChosenClipShared = coreShared('ChosenClip', Schema.Option(storedId), (core, get) =>
  get(core(ProjectView).chosenClip)
)

/** The clip held on the sheet: by what, and where it goes, onto which track by its name, from which tick, how long. */
export const HeldShared = coreShared(
  'Held',
  Schema.Option(Schema.Struct({ by: HeldBy, track: Schema.String, tick: Schema.Int, length: Schema.Int })),
  (core, get) =>
    Option.flatMap(get(core(ProjectView).heldClip), ({ by, track, tick, length }) =>
      Option.map(get(core(ProjectSession).project.track(track)), ({ name }) => ({ by, track: name, tick, length }))
    )
)

/** How far the Arrangement is scrolled, down in tracks and across in bars. */
export const ScrolledToShared = coreShared('ScrolledTo', Place, (core, get) => {
  const { down, across } = core(ProjectView).arrangementScroll
  return { down: get(down), across: get(across) }
})

/** The Arrangement scrolled to the place, kept in the view. */
export class ScrollTo extends Command.Service<ScrollTo>()('arrangement/ScrollTo', { args: Place.fields }) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ down, across }) =>
          logged(
            Effect.sync(() => {
              view.scrollArrangement('down', down)
              view.scrollArrangement('across', across)
            })
          )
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
 * A clip from the start of the bar, from 0, as long as a new one with no notes is: a bar. Chosen: a step of undo, as
 * the choice isn't. None past the end of time.
 */
export class AddClip extends Command.Service<AddClip>()('arrangement/AddClip', { args: LaneSpot.fields }) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.all([DomainOps, ProjectView]),
      ([ops, view]) =>
        ({ track, bar }) =>
          logged(
            Effect.sync(() =>
              view.chooseClip(Option.flatMap(Tick.option(bar * barTicks), (tick) => ops.addClip({ track, tick })))
            )
          )
    )
  )
}

/** The clip erased: a step of undo, which brings it back, chosen if it was. */
export class EraseClip extends Command.Service<EraseClip>()('arrangement/EraseClip', { args: { clip: storedId } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      DomainOps,
      (ops) =>
        ({ clip }) =>
          logged(Effect.asVoid(Effect.sync(() => ops.eraseClips([clip]))))
    )
  )
}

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

/** The clip's notes shown in the panel, unfolded: kept with the view, as what the panel shows is. */
export class OpenClip extends Command.Service<OpenClip>()('arrangement/OpenClip', { args: { clip: storedId } }) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ clip }) =>
          logged(Effect.sync(() => view.open(clip)))
    )
  )
}

/** A step of a clip's hold, as its `ClipHold` takes it. */
export const HoldStep = UiSchema.TaggedEnum({
  Grab: { clip: storedId, by: HeldBy, at: SheetPoint },
  Drag: { at: SheetPoint },
  LetGo: {}
})
export type HoldStep = typeof HoldStep.Type

/**
 * A clip held on the sheet, step by step in the order they came: a release never goes before the move it ends with.
 * Each Arrangement its own hold, let go of as it goes.
 */
export class HoldClip extends Command.Service<HoldClip>()('arrangement/HoldClip', {
  args: { step: HoldStep },
  mode: 'queue'
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.flatMap(ClipHolds, (holds) => holds.hold),
      (hold) =>
        ({ step }) =>
          logged(
            HoldStep.match(step, {
              Grab: ({ clip, by, at }) => hold.grab(clip, by, at),
              Drag: ({ at }) => hold.drag(at),
              LetGo: () => hold.letGo
            })
          )
    )
  )
}

/** Before the sheet tells what of it is in sight: no row, no bar. */
const unseen: Sight = {
  rows: { from: 0, to: Option.some(0) },
  bars: { from: 0, to: Option.some(0) },
  reach: 0
}

export const ArrangementMessage = UiSchema.TaggedEnum({
  ClickedAddTrack: {},
  Pointed: { event: LaneEvent },
  PressedErase: {},
  Scrolled: { event: SheetEvent },
  Focused: { focused: Schema.Option(Holder) }
})

/**
 * The tracks' heads on the left, a row each, + Track under them; their lanes with their clips, the bars along the ruler
 * and down the lanes, and the playhead across them, drawn every frame. A double click on a lane adds a clip there,
 * chosen; a press on a clip chooses it, and dragged, it goes by beats onto the track under the pointer, or by its end,
 * its end goes by beats, the hint line telling where; a double click on one shows its notes in the panel; Delete or
 * Backspace erases the chosen one. The lanes scroll down under the ruler and across under the heads, as far as the view
 * keeps, to `roomBars` past the arrangement's end. Only the rows in sight are drawn, and three each way, and the head
 * with the focus wherever it is, and those by it; of their bars, only the pieces in sight, and one each way.
 */
export const ArrangementNoDeps = Html.component({
  name: 'Arrangement',
  /** What of the sheet is in sight; the head with the focus. */
  model: Schema.Struct({ sight: Sight, focused: Schema.Option(Holder) }),
  message: ArrangementMessage,
  reads: {
    tracks: TrackIdsShared,
    place: ScrolledToShared,
    end: EndShared,
    chosen: ChosenClipShared,
    held: HeldShared
  }
}).make({
  init: () => ({ sight: unseen, focused: Option.none() }),
  update: {
    ClickedAddTrack: ($) => $.run(AddTrack.make()),
    Pointed: ($, { event }) =>
      LaneEvent.match(event, {
        Pressed: () => $.run(ChooseClip.make({ clip: Option.none() })),
        Grabbed: ({ clip, by, at }) => $.run(HoldClip.make({ step: HoldStep.Grab({ clip, by, at }) })),
        Dragged: ({ at }) => $.run(HoldClip.make({ step: HoldStep.Drag({ at }) })),
        LetGo: () => $.run(HoldClip.make({ step: HoldStep.LetGo() })),
        DoubleClickedLane: ({ spot }) => $.run(AddClip.make(spot)),
        DoubleClickedClip: ({ clip }) => $.run(OpenClip.make({ clip }))
      }),
    PressedErase: ($) => $.run(...Option.toArray(Option.map($.reads.chosen, (clip) => EraseClip.make({ clip })))),
    Scrolled: ($, { event }) =>
      SheetEvent.match(event, {
        Sighted: ({ sight }) => $.evolve({ sight }),
        Stood: ({ place }) => $.run(ScrollTo.make(place))
      }),
    Focused: ($, { focused }) => $.evolve({ focused })
  },
  view: (h, { sight, focused }) => {
    const { tracks, place, end, held } = h.reads
    const { rows, bars } = sight
    const length = Math.max(end + roomBars, sight.reach)
    // Past the sheet's bars, the window's: the ruler cuts off what is past both.
    const ruled = Option.getOrElse(bars.to, () => length)
    // Where the head with the focus is now; gone, where it was: the focus goes on to one by it.
    const near = Option.map(focused, ({ track, row }) => {
      const at = tracks.indexOf(track)
      return at < 0 ? row : at
    })
    return h.section
      .class('arrangement')
      .attr('aria-label', 'Arrangement')
      .style({ '--beats': String(barBeats), '--bars': String(length), '--tracks': String(tracks.length) })
      .children(
        h.div
          .class('arrangement__scroller')
          .onMount(SheetScroll({ place }).pipe(Mount.map((event) => ArrangementMessage.Scrolled({ event }))))
          .children(
            h.div.class('arrangement__sheet').children(
              h.div
                .class('arrangement__corner cap')
                .children(h.span.children('Track name'), h.span.children('In / Pan · Vol')),
              h.div
                .class('ruler')
                .attr('aria-hidden', 'true')
                .children(
                  ...Array.from({ length: Math.max(0, ruled - bars.from) }, (_, at) => {
                    const bar = bars.from + at
                    return h.span
                      .key(String(bar))
                      .class('ruler__bar')
                      .style({ '--bar': String(bar) })
                      .children(barText(bar))
                  })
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
                        within(rows, row) || byFocus(near, row)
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
                .attrs({
                  // A screen reader hears of clips once the keys reach them.
                  'aria-hidden': 'true',
                  'data-held': Option.getOrUndefined(Option.map(held, ({ by }) => by)),
                  // Holding a clip, they hold the pointer: what it is on, telling where the clip goes, or its end.
                  'data-hint': Option.getOrUndefined(
                    Option.map(held, ({ by, track, tick, length }) =>
                      by === 'whole'
                        ? `To ${beatText(tick)} on ${track}`
                        : `Length: ${lengthText(tick, length)}, to ${beatText(tick + length)}`
                    )
                  )
                })
                .onMount(LanePointer().pipe(Mount.map((event) => ArrangementMessage.Pointed({ event }))))
                .children(
                  ...tracks.flatMap((track, row) =>
                    within(rows, row) ? [Lane(h, { key: track, props: { track, row, bars } })] : []
                  )
                ),
              h.div.class('playhead').attr('aria-hidden', 'true').onMount(DrawPlayhead())
            )
          ),
        tracks.length === 0 ? h.p.class('arrangement__none').children('No tracks yet: + Track adds one') : null
      )
  },
  // Outside text and menus: there, the keys are theirs.
  subscriptions: () => [
    HtmlSubscription.shortcuts([
      { key: 'Delete', shift: false, message: ArrangementMessage.PressedErase() },
      { key: 'Backspace', shift: false, message: ArrangementMessage.PressedErase() }
    ])
  ]
})

export const Arrangement = ArrangementNoDeps.pipe(
  Component.provide(HoldClip.layer, { local: true }),
  Component.provide(
    Layer.mergeAll(AddTrack.layer, AddClip.layer, EraseClip.layer, ScrollTo.layer, ChooseClip.layer, OpenClip.layer)
  )
)
