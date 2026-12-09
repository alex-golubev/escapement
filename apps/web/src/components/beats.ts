import { ticksPerQuarter } from '@escapement/engine-description'
import { barBeats, barTicks } from '@escapement/model'
import { Option } from 'effect'

const padded = (count: number) => String(count).padStart(2, '0')

/** Where a tick is, as the ruler writes it: the bar and the beat it is in, from 1, as `03.02.00`. */
export const beatText = (tick: number) =>
  `${padded(Math.floor(tick / barTicks) + 1)}.${padded(Math.floor((tick % barTicks) / ticksPerQuarter) + 1)}.00`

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
