import { ticksPerQuarter } from '@escapement/engine-description'
import { barTicks } from '@escapement/model'

const padded = (count: number) => String(count).padStart(2, '0')

/** Where a tick is, as the ruler writes it: the bar and the beat it is in, from 1, as `03.02.00`. */
export const beatText = (tick: number) =>
  `${padded(Math.floor(tick / barTicks) + 1)}.${padded(Math.floor((tick % barTicks) / ticksPerQuarter) + 1)}.00`
