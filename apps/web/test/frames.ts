import type { DspLoad, Heard } from '@escapement/engine'
import { defaultTempo } from '@escapement/engine-description'
import { Option } from 'effect'
import type { Frame } from '../src/services/engine-host'

/** What a test's frame shows; the rest as a new engine stands. */
export interface Shown {
  /** Which engine: 1 unless told. */
  readonly engine?: number
  /** The master's, none before the engine played a block. */
  readonly peaks?: readonly [number, number]
  readonly overs?: readonly [number, number]
  readonly heard?: Heard
  readonly dspLoad?: DspLoad
}

/** A frame as the engine host reads it. */
export const frameOf = ({ engine = 1, peaks, overs = [0, 0], heard, dspLoad }: Shown = {}): Frame => ({
  engine,
  telemetry: Option.getOrUndefined(
    Option.map(Option.fromUndefinedOr(peaks), (master) => ({
      blocks: 1,
      epoch: 0,
      lostEvents: 0,
      lostNotes: 0,
      heapCalls: 0,
      peaks: master,
      playing: true,
      position: 0,
      loopTicks: 0,
      tempo: defaultTempo,
      streamLost: false,
      overs,
      meters: [],
      frame: 0,
      load: { burst: 0, busy: 0, blocks: 0, longest: 0 }
    }))
  ),
  meters: new Map(),
  heard,
  stats: undefined,
  dspLoad
})

/** Heard at `tick`, at a new engine's tempo. */
export const heardAt = (tick: number, playing = true): Heard => ({ tick, loop: 0, tempo: defaultTempo, playing })
