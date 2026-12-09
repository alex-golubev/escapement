import { describe, expect, it } from '@effect/vitest'
import { Tick, ticksPerQuarter } from '@escapement/engine-description'
import { type ArrangementClip, barTicks, Id } from '@escapement/model'
import { Option } from 'effect'
import { type ClipStep, type Seen, steppedClip } from '../../src/services/clip-steps'

describe('steppedClip', () => {
  const beat = ticksPerQuarter
  const bar = barTicks
  const clip = (id: string, track: string, tick: number, length: number): ArrangementClip => ({
    id: Id(id),
    track: Id(track),
    tick: Tick(tick),
    pattern: Id('pattern'),
    ownLength: Option.some(length),
    offset: 0,
    length,
    period: length
  })
  // The second track has no clip; on the first, two start together, the earlier in the document first.
  const clips = [
    clip('a1', 'a', 0, bar),
    clip('a2', 'a', 2 * bar, bar),
    clip('a3', 'a', 2 * bar, beat),
    clip('c1', 'c', bar, bar),
    clip('c2', 'c', 3 * bar, bar),
    clip('d1', 'd', 2 * bar, bar)
  ]
  const sheet = {
    tracks: ['a', 'b', 'c', 'd'].map(Id),
    clipsOf: (track: Id) => clips.filter((clip) => clip.track === track)
  }
  const byId = (id: string) => Option.fromUndefinedOr(clips.find((clip) => clip.id === id))
  /** In sight: from track `top` up to `bottom`, from bar `left` up to `right`. */
  const seen = (top: number, bottom: number, left: number, right: number): Seen => ({
    top,
    bottom,
    left: left * bar,
    right: right * bar
  })
  /** Where `step` takes the choice from the clip `from`, by its ID; none for none. */
  const stepped = (from: string, step: ClipStep) =>
    Option.getOrUndefined(Option.map(steppedClip(sheet, byId(from), step, seen(0, 4, 0, 8)), ({ id }) => id))

  it('along its track, to the clip before or after, those starting together in their order; none past the ends', () => {
    expect(
      [
        ['a1', 'right'],
        ['a2', 'right'],
        ['a3', 'right'],
        ['a3', 'left'],
        ['a2', 'left'],
        ['a1', 'left'],
        ['c2', 'right']
      ].map(([from, step]) => stepped(from, step as ClipStep))
    ).toEqual(['a2', 'a3', undefined, 'a2', 'a1', undefined, undefined])
  })

  it('onto the nearest track that way with clips, to the one starting nearest, the earlier of two as near; none past the last', () => {
    expect(
      [
        // Past the track with none.
        ['a1', 'down'],
        // A bar either way: the earlier.
        ['a2', 'down'],
        ['c2', 'down'],
        ['d1', 'down'],
        ['c1', 'up'],
        // Of two starting as near, together, the one first in order.
        ['c2', 'up'],
        ['d1', 'up'],
        ['a2', 'up']
      ].map(([from, step]) => stepped(from, step as ClipStep))
    ).toEqual(['c1', 'c1', 'd1', undefined, 'a1', 'a2', 'c1', undefined])
  })

  it('where it is: the clip chosen', () => {
    expect(stepped('c2', 'here')).toBe('c2')
  })

  it("from a clip the sheet doesn't have yet: none along its track, nor off a track it doesn't have either", () => {
    const from = (chosen: ArrangementClip) =>
      (['left', 'right', 'up', 'down'] as const).map((step) =>
        Option.getOrUndefined(
          Option.map(steppedClip(sheet, Option.some(chosen), step, seen(0, 4, 0, 8)), ({ id }) => id)
        )
      )
    expect([from(clip('x1', 'a', bar, bar)), from(clip('x2', 'x', bar, bar))]).toEqual([
      [undefined, undefined, undefined, 'c1'],
      [undefined, undefined, undefined, undefined]
    ])
  })

  it('with none chosen, whatever the step: the clip in sight nearest its top left; none in sight, the first from its top left on; none there, the first of all', () => {
    const fromSight = (at: Seen) =>
      (['here', 'left', 'right', 'up', 'down'] as const).map((step) =>
        Option.getOrUndefined(Option.map(steppedClip(sheet, Option.none(), step, at), ({ id }) => id))
      )
    expect(
      [
        seen(0, 4, 0, 1.5),
        // Half the top track in sight: in sight still.
        seen(0.5, 1.5, 0, 1),
        // On the highest track in sight, one ends at its left, the next starts past its right; one below is in sight.
        seen(2, 4, 2, 2.9),
        // Starting before its left, ending in it.
        seen(0, 2, 2.1, 2.8),
        // None in sight: past the track with none, the first to end past its left.
        seen(1, 2, 0, 0.5),
        // Of no size, as on a sheet not laid out: the same.
        seen(1, 1, 0, 0),
        // None in sight, none past it: the first of all.
        seen(3, 4, 10, 12)
      ].map((at) => fromSight(at))
    ).toEqual(['a1', 'a1', 'd1', 'a2', 'c1', 'c1', 'a1'].map((id) => Array.from({ length: 5 }, () => id)))
  })

  it('none on the sheet: none', () => {
    expect(
      steppedClip({ tracks: [Id('a')], clipsOf: () => [] }, Option.none(), 'down', seen(0, 1, 0, 1)).pipe(Option.isNone)
    ).toBe(true)
  })
})
