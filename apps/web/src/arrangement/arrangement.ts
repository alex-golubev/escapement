import { Tick, ticksPerQuarter } from '@escapement/engine-description'
import { arrangementEnd, barBeats, barTicks, storedId } from '@escapement/model'
import { Effect, Layer, Option, Schema } from 'effect'
import { Command, Component, Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Plus } from 'lucide'
import { beatText, lengthText } from '../components/beats'
import { setStyleVar } from '../components/frame-writes'
import { frameMount, heardOf } from '../components/frames'
import { Icon } from '../components/icons'
import { logged } from '../components/logged'
import { coreShared } from '../queries/core-shared'
import { ClipHolds, Nudge, SheetPoint } from '../services/clip-holds'
import { ClipStep } from '../services/clip-steps'
import { DomainOps } from '../services/domain-ops'
import { HeldBy, ProjectView } from '../services/project-view'
import { ProjectSession } from '../services/session'
import { Head } from './head'
import { clipElementId, Lane } from './lane'
import {
  byFocus,
  HeadFocus,
  Holder,
  InSight,
  LaneEvent,
  LaneInput,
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

/** A bar's number on the ruler, from 0, written as where it starts: `01.01.00`. */
export const barText = (bar: number) => beatText(bar * barTicks)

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

/** A clip chosen: which, on which track, from which tick and how long. */
export const ChosenClip = Schema.Struct({ clip: storedId, track: storedId, tick: Schema.Int, length: Schema.Int })

/** The clip chosen on this page, if one is. */
export const ChosenClipShared = coreShared('ChosenClip', Schema.Option(ChosenClip), (core, get) =>
  Option.flatMap(get(core(ProjectView).chosenClip), (clip) =>
    Option.map(get(core(ProjectSession).project.arrangementClip(clip)), ({ track, tick, length }) => ({
      clip,
      track,
      tick,
      length
    }))
  )
)

/** Whether the arrangement has a clip: the keys reach the clips only then. */
export const HasClipsShared = coreShared(
  'HasClips',
  Schema.Boolean,
  (core, get) => get(core(ProjectSession).project.arrangementClips).length > 0
)

/** A clip held on the sheet: which, by what, and where it goes, onto which track, named so, from which tick, how long. */
export const Held = Schema.Struct({
  clip: storedId,
  by: HeldBy,
  track: storedId,
  name: Schema.String,
  tick: Schema.Int,
  length: Schema.Int
})
export type Held = typeof Held.Type

/** The clip held on the sheet, if one is. */
export const HeldShared = coreShared('Held', Schema.Option(Held), (core, get) =>
  Option.flatMap(get(core(ProjectView).heldClip), ({ clip, by, track, tick, length }) =>
    Option.map(get(core(ProjectSession).project.track(track)), ({ name }) => ({ clip, by, track, name, tick, length }))
  )
)

/** Where a clip held goes, or how long it gets: as the hint line tells it, and a screen reader as a key moves it. */
export const heldText = ({ by, name, tick, length }: Held) =>
  by === 'whole'
    ? `To ${beatText(tick)} on ${name}`
    : `Length: ${lengthText(tick, length)}, to ${beatText(tick + length)}`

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

/** Before the sheet tells what of it is in sight: no row, no bar. */
const unseen: Sight = {
  rows: { from: 0, to: Option.some(0) },
  bars: { from: 0, to: Option.some(0) },
  reach: 0
}

export const ArrangementMessage = UiSchema.TaggedEnum({
  ClickedAddTrack: {},
  Pointed: { event: LaneEvent },
  Scrolled: { event: SheetEvent },
  Focused: { focused: Schema.Option(Holder) },
  /** The clip a key chose or moved, if one is chosen: the sheet scrolls to it, or to where it goes held. */
  Sought: { clip: Schema.Option(storedId) }
})

/** A step of a clip's hold, as its `ClipHold` takes it. */
export const HoldStep = UiSchema.TaggedEnum({
  Grab: { clip: storedId, by: HeldBy, at: SheetPoint },
  Drag: { at: SheetPoint },
  Nudge: { clip: storedId, nudge: Nudge },
  LetGo: {}
})
export type HoldStep = typeof HoldStep.Type

/**
 * A clip held on the sheet, step by step in the order they came: a release never goes before the move it ends with.
 * Each Arrangement its own hold, let go of as it goes. A nudge tells it sought the clip.
 */
export class HoldClip extends Command.Service<HoldClip>()('arrangement/HoldClip', {
  args: { step: HoldStep },
  success: Schema.Union([ArrangementMessage, Component.Noop]),
  mode: 'queue'
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      Effect.flatMap(ClipHolds, (holds) => holds.hold),
      (hold) =>
        ({ step }) =>
          HoldStep.match(step, {
            Grab: ({ clip, by, at }) => Effect.as(hold.grab(clip, by, at), Component.noop),
            Drag: ({ at }) => Effect.as(hold.drag(at), Component.noop),
            Nudge: ({ clip, nudge }) =>
              Effect.as(hold.nudge(clip, nudge), ArrangementMessage.Sought({ clip: Option.some(clip) })),
            LetGo: () => Effect.as(hold.letGo, Component.noop)
          }).pipe(
            // Failed, logged: nothing to tell.
            Effect.catchCause((cause) => Effect.as(Effect.logError(cause), Component.noop))
          )
    )
  )
}

/**
 * The clip a key chooses, a step from the one chosen; with none chosen, the one in sight nearest its top left. It tells
 * the clip chosen then.
 */
export class StepClip extends Command.Service<StepClip>()('arrangement/StepClip', {
  args: { step: ClipStep, seen: InSight },
  success: ArrangementMessage
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ step, seen }) =>
          Effect.sync(() =>
            view.stepClip(step, {
              top: seen.top,
              bottom: seen.bottom,
              left: seen.left * barTicks,
              right: seen.right * barTicks
            })
          ).pipe(
            // Failed, logged: none sought.
            Effect.catchCause((cause) => Effect.as(Effect.logError(cause), Option.none())),
            Effect.map((clip) => ArrangementMessage.Sought({ clip }))
          )
    )
  )
}

/** Where the sheet stands, of no size: what is in sight of a sheet not laid out. */
const placed = ({ down, across }: Place): InSight => ({ top: down, bottom: down, left: across, right: across })

/** What the hint line tells of the clips the keys are on. */
const keysHint =
  'Clips: arrows go from clip to clip, Alt+arrows move it, Alt+Shift+←/→ its end; Enter shows its notes in the panel, Delete erases it'

/**
 * The tracks' heads on the left, a row each, + Track under them; their lanes with their clips, the bars along the ruler
 * and down the lanes, and the playhead across them, drawn every frame. A double click on a lane adds a clip there,
 * chosen; a press on a clip chooses it, and dragged, it goes by beats onto the track under the pointer, or by its end,
 * its end goes by beats, the hint line telling where; a double click on one shows its notes in the panel. The lanes are
 * a list of clips to a screen reader, one stop of Tab, which a press on them gives them too, the chosen clip the one it
 * is on: the arrows go from clip to clip, Enter shows the notes, Delete or Backspace erases it; Alt and an arrow hold
 * it and move it as a drag does, onto the track above or below, and with Shift too, its end, the hint line telling
 * where, and a screen reader where they let it go. The lanes scroll down under the ruler and across under the heads, as far as the view
 * keeps, to `roomBars` past the arrangement's end, and to a clip a key chooses or moves, or its end. Only the rows in
 * sight are drawn, and three each way, and the head with the focus wherever it is, and those by it, and the lanes of
 * the chosen clip and of the one held; of their bars, only the pieces in sight, and one each way.
 */
export const ArrangementNoDeps = Html.component({
  name: 'Arrangement',
  /**
   * What of the sheet is in sight; the head with the focus; the clip the keys chose or moved last, until a press of the
   * pointer, the sheet scrolling to it; the steps they took, each scrolling anew; whether the keys hold the clip held;
   * and where they let one go last, as a screen reader heard it, each time anew.
   */
  model: Schema.Struct({
    sight: Sight,
    focused: Schema.Option(Holder),
    sought: Schema.Option(storedId),
    steps: Schema.Int,
    keysHold: Schema.Boolean,
    told: Schema.Struct({ text: Schema.String, count: Schema.Int })
  }),
  message: ArrangementMessage,
  reads: {
    tracks: TrackIdsShared,
    place: ScrolledToShared,
    end: EndShared,
    chosen: ChosenClipShared,
    held: HeldShared,
    anyClips: HasClipsShared
  }
}).make({
  init: () => ({
    sight: unseen,
    focused: Option.none(),
    sought: Option.none(),
    steps: 0,
    keysHold: false,
    told: { text: '', count: 0 }
  }),
  update: {
    ClickedAddTrack: ($) => $.run(AddTrack.make()),
    Pointed: ($, { event }) =>
      LaneEvent.match(event, {
        Pressed: () => $.evolve({ sought: Option.none() }).run(ChooseClip.make({ clip: Option.none() })),
        Grabbed: ({ clip, by, at }) =>
          $.evolve({ sought: Option.none() }).run(HoldClip.make({ step: HoldStep.Grab({ clip, by, at }) })),
        Dragged: ({ at }) => $.run(HoldClip.make({ step: HoldStep.Drag({ at }) })),
        LetGo: () =>
          $.evolve({
            keysHold: false,
            told: Option.getOrElse(
              Option.map(
                Option.filter($.reads.held, () => $.model.keysHold),
                (held) => ({ text: heldText(held), count: $.model.told.count + 1 })
              ),
              () => $.model.told
            )
          }).run(HoldClip.make({ step: HoldStep.LetGo() })),
        DoubleClickedLane: ({ spot }) => $.run(AddClip.make(spot)),
        DoubleClickedClip: ({ clip }) => $.run(OpenClip.make({ clip })),
        Stepped: ({ step, seen }) =>
          $.run(StepClip.make({ step, seen: Option.getOrElse(seen, () => placed($.reads.place)) })),
        Nudged: ({ nudge }) =>
          Option.match($.reads.chosen, {
            onNone: () => $.model,
            onSome: ({ clip }) =>
              $.evolve({ keysHold: true }).run(HoldClip.make({ step: HoldStep.Nudge({ clip, nudge }) }))
          }),
        Opened: () => $.run(...Option.toArray(Option.map($.reads.chosen, ({ clip }) => OpenClip.make({ clip })))),
        Erased: () => $.run(...Option.toArray(Option.map($.reads.chosen, ({ clip }) => EraseClip.make({ clip }))))
      }),
    Scrolled: ($, { event }) =>
      SheetEvent.match(event, {
        Sighted: ({ sight }) => $.evolve({ sight }),
        Stood: ({ place }) => $.run(ScrollTo.make(place))
      }),
    Focused: ($, { focused }) => $.evolve({ focused }),
    Sought: ($, { clip }) => $.evolve({ sought: clip, steps: $.model.steps + 1 })
  },
  view: (h, { sight, focused, sought, steps, keysHold, told }) => {
    const { tracks, place, end, chosen, held, anyClips } = h.reads
    const { rows, bars } = sight
    const chosenRow = Option.map(chosen, ({ track }) => tracks.indexOf(track))
    const heldRow = Option.map(held, ({ track }) => tracks.indexOf(track))
    // Where the clip sought is: held, where it goes, its last beat if by its end; else where it is. Sought only once it is
    // the one chosen: not the one before it as the step goes.
    const seek = Option.map(
      Option.filter(
        Option.orElse(
          Option.map(held, ({ clip, by, track, tick, length }) => ({
            clip,
            track,
            from: by === 'whole' ? tick : tick + length - ticksPerQuarter,
            to: tick + length
          })),
          () => Option.map(chosen, ({ clip, track, tick, length }) => ({ clip, track, from: tick, to: tick + length }))
        ),
        ({ clip }) => Option.contains(sought, clip)
      ),
      ({ clip, track, from, to }) => ({
        clip,
        row: tracks.indexOf(track),
        from: from / barTicks,
        to: to / barTicks,
        step: steps
      })
    )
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
          .onMount(SheetScroll({ place, seek }).pipe(Mount.map((event) => ArrangementMessage.Scrolled({ event }))))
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
                  role: 'listbox',
                  'aria-label': 'Clips',
                  // With no clip, out of the way of Tab; the focus it has stays as the last one is erased.
                  tabindex: anyClips ? '0' : '-1',
                  'aria-activedescendant': Option.getOrUndefined(Option.map(chosen, ({ clip }) => clipElementId(clip))),
                  // Held by the pointer: its cursor; the keys leave it be.
                  'data-held': keysHold ? undefined : Option.getOrUndefined(Option.map(held, ({ by }) => by)),
                  // Holding a clip, they hold the pointer: what it is on, telling where the clip goes, or its end.
                  'data-hint': Option.getOrUndefined(Option.map(held, heldText)),
                  // Held by the keys too: where it goes.
                  'data-keys-hint': Option.match(held, {
                    onSome: heldText,
                    onNone: () => (anyClips ? keysHint : undefined)
                  })
                })
                .onMount(LaneInput().pipe(Mount.map((event) => ArrangementMessage.Pointed({ event }))))
                .children(
                  ...tracks.flatMap((track, row) =>
                    within(rows, row) || Option.contains(chosenRow, row) || Option.contains(heldRow, row)
                      ? [Lane(h, { key: track, props: { track, row, bars } })]
                      : []
                  )
                ),
              h.div.class('playhead').attr('aria-hidden', 'true').onMount(DrawPlayhead())
            )
          ),
        tracks.length === 0 ? h.p.class('arrangement__none').children('No tracks yet: + Track adds one') : null,
        // Heard, not seen: anew each time, the same place too.
        h.p
          .class('arrangement__told')
          .attr('role', 'status')
          .children(h.span.key(String(told.count)).children(told.text))
      )
  }
})

export const Arrangement = ArrangementNoDeps.pipe(
  Component.provide(HoldClip.layer, { local: true }),
  Component.provide(
    Layer.mergeAll(
      AddTrack.layer,
      AddClip.layer,
      EraseClip.layer,
      ScrollTo.layer,
      ChooseClip.layer,
      StepClip.layer,
      OpenClip.layer
    )
  )
)
