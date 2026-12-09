import type { ArrangementClip, Id } from '@escapement/model'
import { Array, Option, Schema } from 'effect'

/** Where a key takes the choice of a clip: where it is, along its track either way, or onto a track above or below. */
export const ClipStep = Schema.Literals(['here', 'left', 'right', 'up', 'down'])
export type ClipStep = typeof ClipStep.Type

/** The clips on the sheet: its tracks in their order, and the clips of each, the earliest first. */
export interface SheetClips {
  readonly tracks: ReadonlyArray<Id>
  readonly clipsOf: (track: Id) => ReadonlyArray<ArrangementClip>
}

/** What of the sheet is in sight: from so many tracks down up to so many, and from so many ticks across up to so many. */
export interface Seen {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

/**
 * The clip in sight nearest its top left: on the highest track in sight with one, the earliest. None in sight, the first
 * on the top track in sight or below to end past its left edge; none there either, the first of all.
 */
const fromSight = ({ tracks, clipsOf }: SheetClips, { top, bottom, left, right }: Seen) => {
  const first = (rows: ReadonlyArray<Id>, found: (clip: ArrangementClip) => boolean) =>
    Array.findFirst(rows, (track) => Array.findFirst(clipsOf(track), found))
  const fromTop = tracks.slice(Math.max(0, Math.floor(top)))
  return first(
    fromTop.slice(0, Math.ceil(bottom) - Math.floor(top)),
    (clip) => clip.tick < right && clip.tick + clip.length > left
  ).pipe(
    Option.orElse(() => first(fromTop, (clip) => clip.tick + clip.length > left)),
    Option.orElse(() => first(tracks, () => true))
  )
}

/** Of `clips`, the earliest first, the one starting nearest to `tick`: of two as near, the earlier. */
const nearestTo = (clips: ReadonlyArray<ArrangementClip>, tick: number) =>
  Option.map(Array.head(clips), (first) =>
    clips.reduce((best, clip) => (Math.abs(clip.tick - tick) < Math.abs(best.tick - tick) ? clip : best), first)
  )

type Step = (sheet: SheetClips, chosen: ArrangementClip) => Option.Option<ArrangementClip>

/** The clip so many on from the chosen along its track: the next, or the one before. */
const along =
  (by: number): Step =>
  ({ clipsOf }, chosen) => {
    const clips = clipsOf(chosen.track)
    return Option.flatMap(
      Array.findFirstIndex(clips, ({ id }) => id === chosen.id),
      (at) => Array.get(clips, at + by)
    )
  }

/**
 * Of the tracks `toward` lists from the chosen clip's row on, the first with clips: there, the clip starting nearest to
 * where the chosen does.
 */
const onto =
  (toward: (tracks: ReadonlyArray<Id>, row: number) => ReadonlyArray<Id>): Step =>
  ({ tracks, clipsOf }, chosen) =>
    Option.flatMap(
      Array.findFirstIndex(tracks, (track) => track === chosen.track),
      (row) => Array.findFirst(toward(tracks, row), (track) => nearestTo(clipsOf(track), chosen.tick))
    )

const steps: Record<ClipStep, Step> = {
  here: (_sheet, chosen) => Option.some(chosen),
  left: along(-1),
  right: along(1),
  up: onto((tracks, row) => Array.reverse(tracks.slice(0, row))),
  down: onto((tracks, row) => tracks.slice(row + 1))
}

/**
 * The clip a key chooses, a `step` from the clip `chosen`; none if there is none that way. With none chosen, whatever
 * the step, the one in sight nearest its top left, as `seen` has it.
 */
export const steppedClip = (
  sheet: SheetClips,
  chosen: Option.Option<ArrangementClip>,
  step: ClipStep,
  seen: Seen
): Option.Option<ArrangementClip> =>
  Option.match(chosen, { onNone: () => fromSight(sheet, seen), onSome: (clip) => steps[step](sheet, clip) })
