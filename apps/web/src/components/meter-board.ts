import { Boolean, Brand, Option } from 'effect'
import type { Frame } from '../services/engine-host'

/** Whose meter it is on the board: a key of its own, not a name shown. */
export type MeterKey = Brand.Branded<string, 'MeterKey'>

const MeterKey = Brand.nominal<MeterKey>()

/** The master's meter: the engine's output. */
export const masterMeter = MeterKey('master')

export type Side = 0 | 1

export const sides: ReadonlyArray<Side> = [0, 1]

/** A meter as a frame reads it. */
interface Reading {
  readonly owner: MeterKey
  readonly peaks: readonly [number, number]
  /** Blocks over full scale, per side, as its engine counts them. */
  readonly overs: readonly [number, number]
}

/**
 * The page's meters, by whose they are, as each frame tells them. A lamp lights when its side's count of blocks over
 * full scale moves, and stays lit until put out; a new engine counts afresh, and a frame whose board couldn't be read
 * leaves everything as it was.
 */
export interface MeterBoard {
  /** Once a frame; none when no engine plays. */
  readonly follow: (frame: Frame | undefined) => void
  /** 1 is full scale; 0 for a meter not on the board. */
  readonly level: (owner: MeterKey, side: Side) => number
  readonly lit: (owner: MeterKey, side: Side) => boolean
  readonly putOut: (owner: MeterKey, side: Side) => void
}

const lampOf = (owner: MeterKey, side: Side) => `${owner} ${side}`

const readingsOf = ({ telemetry }: Frame): Option.Option<ReadonlyArray<Reading>> =>
  Option.map(Option.fromUndefinedOr(telemetry), ({ peaks, overs }) => [{ owner: masterMeter, peaks, overs }])

export const meterBoard = (): MeterBoard => {
  const state = {
    levels: new Map<MeterKey, Reading['peaks']>(),
    seen: new Map<MeterKey, { readonly engine: number; readonly overs: Reading['overs'] }>(),
    lit: new Set<string>()
  }
  const take = (engine: number, readings: ReadonlyArray<Reading>) => {
    state.levels = new Map(readings.map(({ owner, peaks }) => [owner, peaks]))
    readings.forEach(({ owner, overs }) => {
      // Before the page's first look, nothing; an engine new since counted from none.
      const before = Option.map(Option.fromUndefinedOr(state.seen.get(owner)), (seen) =>
        Boolean.match(seen.engine === engine, { onTrue: () => seen.overs, onFalse: () => [0, 0] as const })
      )
      sides.forEach((side) =>
        Boolean.match(
          Option.exists(before, (counted) => counted[side] !== overs[side]),
          { onTrue: () => void state.lit.add(lampOf(owner, side)), onFalse: () => {} }
        )
      )
    })
    state.seen = new Map(readings.map(({ owner, overs }) => [owner, { engine, overs }]))
  }
  return {
    follow: (frame) =>
      Option.match(Option.fromUndefinedOr(frame), {
        // No engine plays.
        onNone: () => {
          state.levels = new Map()
        },
        onSome: (played) => Option.map(readingsOf(played), (readings) => take(played.engine, readings))
      }),
    level: (owner, side) =>
      Option.match(Option.fromUndefinedOr(state.levels.get(owner)), {
        onNone: () => 0,
        onSome: (peaks) => peaks[side]
      }),
    lit: (owner, side) => state.lit.has(lampOf(owner, side)),
    putOut: (owner, side) => void state.lit.delete(lampOf(owner, side))
  }
}
