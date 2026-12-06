import { Id } from '@escapement/model'
import { Effect, MutableRef, Option, Queue, Schema, Stream } from 'effect'
import { Mount, UiSchema } from 'effect/ui'

/** Rows drawn past those in sight, above and below: a quick scroll finds them there. */
const overscan = 3

/** How long a scroll stands still before its place is told: scrolling moves it many times a second. */
const scrollStands = '200 millis'

/** The rows from `from` up to `to`, not with it; with none, to the last. */
export const Rows = Schema.Struct({ from: Schema.Int, to: Schema.Option(Schema.Int) })
export type Rows = typeof Rows.Type

const sameRows = Schema.toEquivalence(Rows)

export const hasRow = ({ from, to }: Rows, row: number) =>
  row >= from && row < Option.getOrElse(to, () => Number.POSITIVE_INFINITY)

/** What the sheet tells as it scrolls and resizes. */
export const SheetEvent = UiSchema.TaggedEnum({
  /** The rows in sight and three each way, once they change. */
  Sighted: { rows: Rows },
  /** Scrolled down so many tracks, once it stands. */
  Stood: { down: Schema.Finite }
})
export type SheetEvent = typeof SheetEvent.Type

/** In pixels: how far the heads are scrolled, how high they are in sight, how high a row is. */
interface Sight {
  readonly top: number
  readonly height: number
  readonly row: number
}

/** The rows in sight and three each way; on a sheet not laid out, which can't tell, all. */
export const rowsInSight = ({ top, height, row }: Sight): Rows =>
  row > 0
    ? {
        from: Math.max(0, Math.floor(top / row) - overscan),
        to: Option.some(Math.ceil((top + height) / row) + overscan)
      }
    : { from: 0, to: Option.none() }

/** A length the sheet's CSS registers, in pixels. */
const lengthOf = (element: Element, name: string) => parseFloat(getComputedStyle(element).getPropertyValue(name))

/** How high a row and the ruler are, in pixels; a row of none on a sheet not laid out, as a hidden one. */
const lengthsOf = (scroller: HTMLElement) =>
  scroller.clientHeight > 0
    ? { row: lengthOf(scroller, '--row-h'), ruler: lengthOf(scroller, '--ruler-h') }
    : { row: 0, ruler: 0 }

/**
 * The rows in sight and the place, in tracks, of the sheet in `scroller`, opened `down` tracks down, as it scrolls and
 * resizes. Its pixels are read with the row's height they were scrolled at: with a new one, as the window or the text
 * resizes, it scrolls to keep its place in tracks, and only then, not to stop a scroll under way. A sheet that ends
 * sooner keeps the place it ends at.
 */
const sightsOf = (scroller: HTMLElement, down: number) =>
  Stream.callback<{ readonly rows: Rows; readonly down: number }>((queue) => {
    // None read yet: the first reading places the sheet.
    const lengths = MutableRef.make({ row: 0, ruler: 0 })
    const place = MutableRef.make(down)
    // Where the place put the sheet, as the browser rounds it: standing there, the place stays as it was, unrounded.
    const placedAt = MutableRef.make(Number.NaN)
    const sighted = () => {
      const { row, ruler } = MutableRef.get(lengths)
      const top = scroller.scrollTop
      // Not laid out, or not moved, it keeps the place it had; once moved, back there too it is where it stands.
      const moved = row > 0 && top !== MutableRef.get(placedAt)
      if (moved) MutableRef.set(placedAt, Number.NaN)
      const at = moved ? top / row : MutableRef.get(place)
      MutableRef.set(place, at)
      Queue.offerUnsafe(queue, { rows: rowsInSight({ top, height: scroller.clientHeight - ruler, row }), down: at })
    }
    const placeAt = (top: number) => {
      scroller.scrollTop = top
      const placed = scroller.scrollTop
      // A sheet that ends sooner stops it there: the place is where it ends.
      MutableRef.set(placedAt, Math.abs(placed - top) < 1 ? placed : Number.NaN)
    }
    const resized = () => {
      const now = lengthsOf(scroller)
      const before = MutableRef.getAndSet(lengths, now)
      if (now.row > 0 && now.row !== before.row) placeAt(MutableRef.get(place) * now.row)
      sighted()
    }
    return Effect.andThen(
      Effect.all([
        Effect.acquireRelease(
          Effect.sync(() => scroller.addEventListener('scroll', sighted, { passive: true })),
          () => Effect.sync(() => scroller.removeEventListener('scroll', sighted))
        ),
        // The sheet in it grows with the rows' height and their number.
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

/**
 * The sheet scrolled `down` tracks as it opens; then the rows in sight as they change, and the place as it stands, in
 * tracks: at any size of the page it shows the same.
 */
export const SheetScroll = Mount.makeStream(
  'SheetScroll',
  // Started as the view is drawn, not once the commands are there: the first frame shows the heads at their place.
  { args: { down: Schema.Finite }, beforeCommit: true },
  (scroller: HTMLElement, { down }) =>
    Stream.unwrap(
      Effect.map(Stream.share(sightsOf(scroller, down), { capacity: 'unbounded', replay: 1 }), (sights) =>
        Stream.merge(
          sights.pipe(
            Stream.map(({ rows }) => rows),
            Stream.changesWith(sameRows),
            Stream.map((rows) => SheetEvent.Sighted({ rows }))
          ),
          sights.pipe(
            Stream.map(({ down }) => down),
            Stream.debounce(scrollStands),
            Stream.changes,
            Stream.map((down) => SheetEvent.Stood({ down }))
          )
        )
      )
    )
)

/** The track whose head in `list` has the focus; none past the list. */
const focusedIn = (list: HTMLElement) =>
  Option.map(
    Option.flatMapNullishOr(
      Option.filter(Option.fromNullishOr(list.ownerDocument.activeElement), (active) => list.contains(active)),
      (active) => active.closest('[data-track]')?.getAttribute('data-track')
    ),
    Id
  )

/** Each time the heads in `list` come and go. */
const headsChanged = (list: HTMLElement) =>
  Stream.callback<void>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const observer = new MutationObserver(() => Queue.offerUnsafe(queue, undefined))
        observer.observe(list, { childList: true })
        return observer
      }),
      (observer) => Effect.sync(() => observer.disconnect())
    )
  )

/**
 * The track whose head in `list` has the focus, as it moves; none once it is past the list. Read once the focus stands:
 * it leaves one element before it reaches the next, and stays where it was as the window loses it. A head taken away
 * with the focus in it takes it with no word: read again as the heads change.
 */
export const HeadFocus = Mount.makeStream('HeadFocus', {}, (list: HTMLElement) =>
  Stream.mergeAll(
    [Stream.fromEventListener(list, 'focusin'), Stream.fromEventListener(list, 'focusout'), headsChanged(list)],
    { concurrency: 'unbounded' }
  ).pipe(
    Stream.debounce('1 millis'),
    Stream.map(() => focusedIn(list)),
    Stream.changes
  )
)
