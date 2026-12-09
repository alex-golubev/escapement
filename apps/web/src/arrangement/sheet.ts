import { Id, storedId } from '@escapement/model'
import { Effect, MutableRef, Option, Queue, Record, Schema, Stream } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import { holdPointer, listen } from '../components/events'
import { SheetPoint } from '../services/clip-holds'
import { HeldBy } from '../services/project-view'

/** Rows drawn past those in sight, above and below: a quick scroll finds them there. */
const overscan = 3

/** Bars are drawn in pieces so long: those in sight and one each way, told again only as a scroll reaches another. */
const piece = 16

/** From `from` up to `to`, not with it; with none, to the last. */
export const Span = Schema.Struct({ from: Schema.Int, to: Schema.Option(Schema.Int) })
export type Span = typeof Span.Type

const untilOf = ({ to }: Span) => Option.getOrElse(to, () => Number.POSITIVE_INFINITY)

export const within = (span: Span, at: number) => at >= span.from && at < untilOf(span)

/** Whether what lasts from `start` up to `end` is in the span at all. */
export const meets = (span: Span, start: number, end: number) => start < untilOf(span) && end > span.from

/** On a sheet not laid out, which can't tell what is in sight: all. */
const all: Span = { from: 0, to: Option.none() }

/**
 * What of the sheet is drawn: the rows in sight and three each way, the pieces of bars in sight and one each way; and
 * how far its sight reaches, in bars, which the sheet is never shorter than: a clip gone at its end doesn't take it from
 * under the view.
 */
export const Sight = Schema.Struct({ rows: Span, bars: Span, reach: Schema.Int })
export type Sight = typeof Sight.Type

const sameSight = Schema.toEquivalence(Sight)

/** Where the sheet stands: so many tracks down, so many bars across. */
export const Place = Schema.Struct({ down: Schema.Finite, across: Schema.Finite })
export type Place = typeof Place.Type

const samePlace = Schema.toEquivalence(Place)

/** What the sheet tells as it scrolls and resizes. */
export const SheetEvent = UiSchema.TaggedEnum({
  /** What of it is drawn, once it changes. */
  Sighted: { sight: Sight },
  /** Where it stands, once it stands. */
  Stood: { place: Place }
})
export type SheetEvent = typeof SheetEvent.Type

/**
 * In pixels: how far the sheet is scrolled down and across, how much of it is in sight under the ruler and right of the
 * heads, how wide its bars are, how high a row is and how wide a bar.
 */
interface Seen {
  readonly top: number
  readonly left: number
  readonly height: number
  readonly width: number
  readonly long: number
  readonly row: number
  readonly bar: number
}

/** The rows in sight and three each way. */
export const rowsInSight = ({ top, height, row }: Pick<Seen, 'top' | 'height' | 'row'>): Span =>
  row > 0
    ? {
        from: Math.max(0, Math.floor(top / row) - overscan),
        to: Option.some(Math.ceil((top + height) / row) + overscan)
      }
    : all

/** The pieces of bars in sight and one each way. */
export const barsInSight = ({ left, width, bar }: Pick<Seen, 'left' | 'width' | 'bar'>): Span =>
  bar > 0
    ? {
        from: Math.max(0, Math.floor(left / bar / piece) - 1) * piece,
        to: Option.some((Math.ceil((left + width) / bar / piece) + 1) * piece)
      }
    : all

/**
 * The end of the piece the sight reaches once scrolled across, and no further than the sheet: told again only as it
 * reaches another, and holding the sheet no longer than it is. At its start, none: the window holds the sheet then.
 */
export const reachOf = ({ left, width, long, bar }: Pick<Seen, 'left' | 'width' | 'long' | 'bar'>) =>
  bar > 0 && left > 0 ? Math.min(Math.ceil((left + width) / bar / piece) * piece, Math.round(long / bar)) : 0

/** A length the sheet's CSS registers, in pixels. */
const lengthOf = (element: Element, name: string) => parseFloat(getComputedStyle(element).getPropertyValue(name))

/** How high a row and the ruler are, how wide a bar and the heads, in pixels. */
interface Lengths {
  readonly row: number
  readonly bar: number
  readonly ruler: number
  readonly heads: number
}

const noLengths: Lengths = { row: 0, bar: 0, ruler: 0, heads: 0 }

/** The sheet's lengths; none on a sheet not laid out, as a hidden one. */
const lengthsOf = (scroller: HTMLElement): Lengths =>
  scroller.clientHeight > 0
    ? {
        row: lengthOf(scroller, '--row-h'),
        bar: lengthOf(scroller, '--bar-w'),
        ruler: lengthOf(scroller, '--ruler-h'),
        heads: lengthOf(scroller, '--heads-w')
      }
    : noLengths

/** Each way the sheet scrolls: down by rows, across by bars. */
const axes = {
  down: { scroll: 'scrollTop', unit: 'row' },
  across: { scroll: 'scrollLeft', unit: 'bar' }
} as const

type Axis = keyof typeof axes

/**
 * What of the sheet in `scroller` is in sight, and its place, opened at `start`, as it scrolls and resizes. Its pixels
 * are read with the lengths they were scrolled at: with a new row's height or bar's width, as the window or the text
 * resizes, it scrolls to keep its place in tracks and bars, and only then, not to stop a scroll under way. A sheet that
 * ends sooner keeps the place it ends at.
 */
const sightsOf = (scroller: HTMLElement, start: Place) =>
  Stream.callback<{ readonly sight: Sight; readonly place: Place }>((queue) => {
    // None read yet: the first reading places the sheet.
    const lengths = MutableRef.make(noLengths)
    const place = MutableRef.make(start)
    // Where the place put the sheet, as the browser rounds it: standing there, the place stays as it was, unrounded.
    const placedAt = MutableRef.make<Place>({ down: Number.NaN, across: Number.NaN })
    const sighted = () => {
      const now = MutableRef.get(lengths)
      const placed = MutableRef.get(placedAt)
      const scrolled = Record.map(axes, ({ scroll }) => scroller[scroll])
      // Not laid out, or not moved, it keeps the place it had; once moved, back there too it is where it stands.
      const moved = Record.map(axes, ({ unit }, axis) => now[unit] > 0 && scrolled[axis] !== placed[axis])
      MutableRef.set(
        placedAt,
        Record.map(placed, (at, axis) => (moved[axis] ? Number.NaN : at))
      )
      MutableRef.update(place, (was) =>
        Record.map(was, (at, axis) => (moved[axis] ? scrolled[axis] / now[axes[axis].unit] : at))
      )
      const seen: Seen = {
        top: scrolled.down,
        left: scrolled.across,
        height: scroller.clientHeight - now.ruler,
        width: scroller.clientWidth - now.heads,
        long: scroller.scrollWidth - now.heads,
        row: now.row,
        bar: now.bar
      }
      Queue.offerUnsafe(queue, {
        sight: { rows: rowsInSight(seen), bars: barsInSight(seen), reach: reachOf(seen) },
        place: MutableRef.get(place)
      })
    }
    const placeAt = (axis: Axis, to: number) => {
      const { scroll } = axes[axis]
      scroller[scroll] = to
      const placed = scroller[scroll]
      // A sheet that ends sooner stops it there: the place is where it ends.
      MutableRef.update(placedAt, (at) => ({ ...at, [axis]: Math.abs(placed - to) < 1 ? placed : Number.NaN }))
    }
    const resized = () => {
      const now = lengthsOf(scroller)
      const before = MutableRef.getAndSet(lengths, now)
      const changed = (axis: Axis) => now[axes[axis].unit] > 0 && now[axes[axis].unit] !== before[axes[axis].unit]
      Record.keys(axes)
        .filter(changed)
        .forEach((axis) => placeAt(axis, MutableRef.get(place)[axis] * now[axes[axis].unit]))
      sighted()
    }
    return Effect.andThen(
      Effect.all([
        listen(scroller, 'scroll', sighted, { passive: true }),
        // The sheet in it grows with the rows' height and their number, and with its bars.
        Effect.acquireRelease(
          Effect.sync(() => {
            const observer = new ResizeObserver(resized)
            const observed = [scroller, ...scroller.children]
            observed.forEach((element) => observer.observe(element))
            return observer
          }),
          (observer) => Effect.sync(() => observer.disconnect())
        )
      ]),
      Effect.sync(resized)
    )
  })

/** How long a scroll stands still before its place is told: scrolling moves it many times a second. */
const scrollStands = '200 millis'

/**
 * The sheet at `place` as it opens; then what of it is in sight as that changes, and its place as it stands, in tracks
 * and bars: at any size of the page it shows the same.
 */
export const SheetScroll = Mount.makeStream(
  'SheetScroll',
  // Started as the view is drawn, not once the commands are there: the first frame shows the sheet at its place.
  { args: { place: Place }, beforeCommit: true },
  (scroller: HTMLElement, { place }) =>
    Stream.unwrap(
      Effect.map(Stream.share(sightsOf(scroller, place), { capacity: 'unbounded', replay: 1 }), (sights) =>
        Stream.merge(
          sights.pipe(
            Stream.map(({ sight }) => sight),
            Stream.changesWith(sameSight),
            Stream.map((sight) => SheetEvent.Sighted({ sight }))
          ),
          sights.pipe(
            Stream.map(({ place }) => place),
            Stream.debounce(scrollStands),
            Stream.changesWith(samePlace),
            Stream.map((place) => SheetEvent.Stood({ place }))
          )
        )
      )
    )
)

/** The head with the focus: its track, and its row, from 0, as it was drawn last. */
export const Holder = Schema.Struct({ track: storedId, row: Schema.Int })
export type Holder = typeof Holder.Type

const sameHolder = Schema.toEquivalence(Schema.Option(Holder))

/** Whether `row` is drawn as one by the head with the focus, on row `at`. */
export const byFocus = (at: Option.Option<number>, row: number) => Option.exists(at, (at) => Math.abs(row - at) <= 1)

/** The head in `heads` that has the focus; none past the heads. */
const headWithFocus = (heads: HTMLElement) =>
  Option.flatMapNullishOr(
    Option.filter(Option.fromNullishOr(heads.ownerDocument.activeElement), (active) => heads.contains(active)),
    (active) => active.closest<HTMLElement>('[data-track]')
  )

/** Where it stands among all, from 1. */
const placeOf = (head: Element) => Number(head.getAttribute('aria-posinset'))

const holderOf = (head: Element) =>
  Option.map(
    Option.fromNullishOr(head.getAttribute('data-track')),
    (track): Holder => ({ track: Id(track), row: placeOf(head) - 1 })
  )

/** Whether the focus fell out of the page: nothing has it, as when what had it was taken away. */
const fellOut = ({ activeElement, body }: Document) => activeElement === null || activeElement === body

/** Where the focus goes from `gone`, taken away with it: the head now in its place, else the one above, else + Track. */
const heirOf = (heads: HTMLElement, gone: Element) =>
  Option.firstSomeOf(
    [
      `[aria-posinset="${placeOf(gone)}"] button`,
      `[aria-posinset="${placeOf(gone) - 1}"] button`,
      '.heads__add button'
    ].map((selector) => Option.fromNullishOr(heads.querySelector<HTMLElement>(selector)))
  )

/** Each time the heads in `heads` come and go, or what is in them, or move to another row. */
const headsChanged = (heads: HTMLElement) =>
  Stream.callback<void>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const observer = new MutationObserver(() => Queue.offerUnsafe(queue, undefined))
        observer.observe(heads, { childList: true, subtree: true, attributeFilter: ['aria-posinset'] })
        return observer
      }),
      (observer) => Effect.sync(() => observer.disconnect())
    )
  )

/**
 * The head in `heads` with the focus, as it moves; none once the focus is past them. Read once the focus stands: it
 * leaves one element before it reaches the next, and stays where it was as the window loses it. A head taken away with
 * the focus in it may take it with no word: read again as the heads change. Its focus goes on to its heir, not to the
 * page, so the keys carry on from where they were; the heads by the one with the focus are drawn for that.
 */
export const headFocusIn = (heads: HTMLElement) => {
  const held = MutableRef.make(Option.none<HTMLElement>())
  const read = () => {
    const heir = Option.flatMap(
      Option.filter(MutableRef.get(held), (head) => !head.isConnected && fellOut(heads.ownerDocument)),
      (gone) => heirOf(heads, gone)
    )
    if (Option.isSome(heir)) heir.value.focus({ preventScroll: true })
    const now = headWithFocus(heads)
    MutableRef.set(held, now)
    return Option.flatMap(now, holderOf)
  }
  return Stream.mergeAll(
    [Stream.fromEventListener(heads, 'focusin'), Stream.fromEventListener(heads, 'focusout'), headsChanged(heads)],
    { concurrency: 'unbounded' }
  ).pipe(
    Stream.debounce('1 millis'),
    Stream.mapEffect(() => Effect.sync(read)),
    Stream.changesWith(sameHolder)
  )
}

export const HeadFocus = Mount.makeStream('HeadFocus', {}, headFocusIn)

/** Where a double click on a lane asks for a clip: on the track whose lane it is, in the bar under the pointer, from 0. */
export const LaneSpot = Schema.Struct({ track: storedId, bar: Schema.Int })
export type LaneSpot = typeof LaneSpot.Type

/** The bar under the pointer at `x`, on a lane from `left`, its bars `bar` wide; none on a lane not laid out. */
export const barAt = (x: number, left: number, bar: number) =>
  Option.liftPredicate(Math.floor((x - left) / bar), (at) => Number.isInteger(at) && at >= 0)

/** The lane a pointer event is on, at an empty place of it: not on a clip. */
const laneAt = (target: EventTarget | null) =>
  Option.flatMapNullishOr(
    Option.filter(
      Option.liftPredicate(target, (target) => target instanceof Element),
      (target) => target.closest('.clip') === null
    ),
    (target) => target.closest<HTMLElement>('[data-lane]')
  )

const spotOf = ({ target, clientX }: MouseEvent) =>
  Option.flatMap(laneAt(target), (lane) =>
    Option.zipWith(
      Option.fromNullishOr(lane.getAttribute('data-lane')),
      barAt(clientX, lane.getBoundingClientRect().left, lengthOf(lane, '--bar-w')),
      (track, bar): LaneSpot => ({ track: Id(track), bar })
    )
  )

/** What of a clip `target` is in: its end, or the rest of it. */
const partOf = (target: Element): HeldBy => (target.closest('[data-clip-end]') === null ? 'whole' : 'end')

/** The clip a pointer event is on, by its ID, and by what of it. */
const clipAt = (target: EventTarget | null) =>
  Option.flatMap(
    Option.liftPredicate(target, (target) => target instanceof Element),
    (target) =>
      Option.map(Option.fromNullishOr(target.closest('[data-clip]')?.getAttribute('data-clip')), (clip) => ({
        clip: Id(clip),
        by: partOf(target)
      }))
  )

/** How high a row of the lanes is and how wide a bar, in pixels; none on lanes not laid out. */
const laneLengthsOf = (lanes: HTMLElement) =>
  Option.liftPredicate(
    { row: lengthOf(lanes, '--row-h'), bar: lengthOf(lanes, '--bar-w') },
    ({ row, bar }) => row > 0 && bar > 0
  )

/** A pointer holding a clip on the lanes: the lanes' lengths as it grabbed it, and where it was last. */
interface Hold {
  readonly lengths: { readonly row: number; readonly bar: number }
  readonly x: number
  readonly y: number
}

/** What a press, a drag and a double click on the lanes tell. */
export const LaneEvent = UiSchema.TaggedEnum({
  /** A press of the main button on an empty place of a lane. */
  Pressed: {},
  /** A press of the main button on a clip, `by` what of it, `at` where on the sheet: it holds the clip. */
  Grabbed: { clip: storedId, by: HeldBy, at: SheetPoint },
  /** The pointer holding a clip `at` where on the sheet, as it moves or the sheet scrolls under it. */
  Dragged: { at: SheetPoint },
  /** The clip let go. */
  LetGo: {},
  /** A double click on an empty place of a lane: where it asks for a clip. */
  DoubleClickedLane: { spot: LaneSpot },
  /** A double click on a clip: it asks for its notes. */
  DoubleClickedClip: { clip: storedId }
})
export type LaneEvent = typeof LaneEvent.Type

/**
 * The presses, drags and double clicks on the lanes in `lanes`: the lanes hold the pointer that grabs a clip, so a
 * clip drawn on another lane, or a lane scrolled away, doesn't take it. One clip at a time: while one is held, other
 * presses do nothing. A double click is on what it is on: an empty place of a lane, or a clip; on the lanes themselves,
 * on the clip its last press grabbed, if it did, as a pointer the lanes hold clicks them, not the clip.
 */
export const lanePointerIn = (lanes: HTMLElement) =>
  Stream.callback<LaneEvent>((queue) => {
    const offer = (event: LaneEvent) => Queue.offerUnsafe(queue, event)
    const held = MutableRef.make(Option.none<Hold>())
    /** The last press of the main button, by any pointer, with the clip it grabbed; none if it grabbed none. */
    const grabbed = MutableRef.make(Option.none<{ readonly press: PointerEvent; readonly clip: Id }>())
    const free = () => Option.isNone(MutableRef.get(held))
    const grabOf = ({ target }: PointerEvent) =>
      Option.zipWith(clipAt(target), laneLengthsOf(lanes), (clip, lengths) => ({ ...clip, lengths }))
    /** Where on the sheet the pointer is, as the lanes stand now: scrolled, they stand elsewhere. */
    const pointOf = ({ lengths, x, y }: Hold): SheetPoint => {
      const { left, top } = lanes.getBoundingClientRect()
      return { row: (y - top) / lengths.row, bar: (x - left) / lengths.bar }
    }
    /** The pointer held now at `x`, `y`: where it takes the clip. */
    const dragged = (x: number, y: number) =>
      Option.map(MutableRef.get(held), (hold) => {
        MutableRef.set(held, Option.some({ ...hold, x, y }))
        offer(LaneEvent.Dragged({ at: pointOf({ ...hold, x, y }) }))
      })
    return Effect.all([
      holdPointer(lanes, {
        takes: (press) => free() && Option.isSome(grabOf(press)),
        pressed: (press) =>
          Option.map(grabOf(press), ({ clip, by, lengths }) => {
            const hold: Hold = { lengths, x: press.clientX, y: press.clientY }
            MutableRef.set(held, Option.some(hold))
            MutableRef.set(grabbed, Option.some({ press, clip }))
            offer(LaneEvent.Grabbed({ clip, by, at: pointOf(hold) }))
          }),
        moved: ({ clientX, clientY }) => dragged(clientX, clientY),
        letGo: () => {
          MutableRef.set(held, Option.none())
          offer(LaneEvent.LetGo())
        }
      }),
      listen(lanes, 'pointerdown', (press) => {
        if (press.button !== 0) return
        MutableRef.update(
          grabbed,
          Option.filter(({ press: grabbing }) => grabbing === press)
        )
        if (free() && Option.isSome(laneAt(press.target))) offer(LaneEvent.Pressed())
      }),
      listen(lanes, 'dblclick', (click) =>
        Option.map(
          Option.firstSomeOf([
            Option.map(spotOf(click), (spot) => LaneEvent.DoubleClickedLane({ spot })),
            Option.map(clipAt(click.target), ({ clip }) => LaneEvent.DoubleClickedClip({ clip })),
            Option.map(MutableRef.get(grabbed), ({ clip }) => LaneEvent.DoubleClickedClip({ clip }))
          ]),
          offer
        )
      ),
      // The sheet's scroll moves the lanes under a pointer standing still; it reaches what holds it as it goes down.
      listen(
        lanes.ownerDocument.documentElement,
        'scroll',
        () => Option.map(MutableRef.get(held), ({ x, y }) => dragged(x, y)),
        { capture: true, passive: true }
      )
    ])
  })

export const LanePointer = Mount.makeStream('LanePointer', {}, lanePointerIn)
