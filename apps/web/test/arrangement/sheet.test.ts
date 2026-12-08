// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { Id } from '@escapement/model'
import { Effect, Option, Queue, Stream } from 'effect'
import { vi } from 'vitest'
import {
  barAt,
  barsInSight,
  type Holder,
  headFocusIn,
  type LaneSpot,
  laneSpotsIn,
  meets,
  reachOf,
  rowsInSight,
  within
} from '../../src/arrangement/sheet'
import { until } from '../frames'

describe('rowsInSight', () => {
  it('the rows in sight and three each way, from the first, as whole rows', () => {
    expect(
      [
        { top: 0, height: 300, row: 64 },
        { top: 640, height: 300, row: 64 },
        { top: 650, height: 290, row: 64 },
        { top: 128, height: 0, row: 64 }
      ].map(rowsInSight)
    ).toEqual([
      { from: 0, to: Option.some(8) },
      { from: 7, to: Option.some(18) },
      { from: 7, to: Option.some(18) },
      { from: 0, to: Option.some(5) }
    ])
  })

  it('on a sheet not laid out, all', () => {
    expect([0, Number.NaN].map((row) => rowsInSight({ top: 0, height: 0, row }))).toEqual([
      { from: 0, to: Option.none() },
      { from: 0, to: Option.none() }
    ])
  })
})

describe('barsInSight', () => {
  it('the pieces of sixteen bars in sight and one each way, from the first, as whole pieces', () => {
    expect(
      [
        { left: 0, width: 1312, bar: 64 },
        { left: 1056, width: 1312, bar: 64 },
        { left: 3 * 16 * 64, width: 16 * 64, bar: 64 }
      ].map(barsInSight)
    ).toEqual([
      { from: 0, to: Option.some(48) },
      { from: 0, to: Option.some(64) },
      { from: 32, to: Option.some(80) }
    ])
  })

  it('all of them on a sheet not laid out', () => {
    expect([0, Number.NaN].map((bar) => barsInSight({ left: 0, width: 0, bar }))).toEqual([
      { from: 0, to: Option.none() },
      { from: 0, to: Option.none() }
    ])
  })
})

describe('reachOf', () => {
  it('the end of the piece the sight reaches once scrolled across, as long as the sheet at most; none at the start, or not laid out', () => {
    const long = 85 * 64
    expect(
      [
        { left: 32, width: 1312, long, bar: 64 },
        { left: 32 * 64 - 1312, width: 1312, long, bar: 64 },
        { left: 32 * 64 - 1311, width: 1312, long, bar: 64 },
        // At its end.
        { left: 37 * 64 - 1312, width: 1312, long: 37 * 64, bar: 64 },
        { left: 0, width: 1312, long, bar: 64 },
        { left: 32, width: 1312, long, bar: 0 }
      ].map(reachOf)
    ).toEqual([32, 32, 48, 37, 0, 0])
  })
})

describe('within', () => {
  it('from the first up to the last, not with it; with no last, every one past the first', () => {
    const rows = { from: 2, to: Option.some(4) }
    expect([1, 2, 3, 4].map((row) => within(rows, row))).toEqual([false, true, true, false])
    expect([0, 499].map((row) => within({ from: 0, to: Option.none() }, row))).toEqual([true, true])
  })
})

describe('meets', () => {
  it('whether what lasts from its start up to its end is in the span at all', () => {
    const bars = { from: 16, to: Option.some(48) }
    expect(
      [
        [0, 16],
        [8, 16.25],
        [47, 48],
        [48, 50],
        [0, 100]
      ].map(([start, end]) => meets(bars, start, end))
    ).toEqual([false, true, true, false, true])
    expect(meets({ from: 16, to: Option.none() }, 1000, 1001)).toBe(true)
  })
})

describe('headFocusIn', () => {
  it.live('tells the head with the focus and its row, and again as the head moves to another row', () =>
    Effect.gen(function* () {
      const heads = document.createElement('div')
      heads.innerHTML = [
        '<ol>',
        '<li data-track="a" aria-posinset="1"><button>a</button></li>',
        '<li data-track="b" aria-posinset="2"><button>b</button></li>',
        '</ol>'
      ].join('')
      document.body.append(heads)
      yield* Effect.addFinalizer(() => Effect.sync(() => heads.remove()))
      const told = yield* Queue.unbounded<Option.Option<Holder>>()
      const listening = vi.spyOn(heads, 'addEventListener')
      const observing = yield* Effect.acquireRelease(
        Effect.sync(() => vi.spyOn(MutationObserver.prototype, 'observe')),
        (spy) => Effect.sync(() => spy.mockRestore())
      )
      yield* Effect.forkScoped(Stream.runForEach(headFocusIn(heads), (holder) => Queue.offer(told, holder)))
      // Listening before the focus moves: to the focus coming and going, and to the heads.
      yield* until(() => listening.mock.calls.length === 2 && observing.mock.calls.length === 1)
      const next = Queue.take(told).pipe(Effect.timeout('1 second'))
      heads.querySelector<HTMLElement>('[data-track="b"] button')?.focus()
      expect(yield* next).toEqual(Option.some({ track: Id('b'), row: 1 }))
      // The tracks above it gone, out of sight: no head comes or goes, its own place changes.
      heads.querySelector('[data-track="b"]')?.setAttribute('aria-posinset', '1')
      expect(yield* next).toEqual(Option.some({ track: Id('b'), row: 0 }))
    }).pipe(Effect.scoped)
  )
})

describe('barAt', () => {
  it('the bar under the pointer, from 0; none left of the lane, or on a lane not laid out', () => {
    expect([100, 149, 150, 275].map((x) => barAt(x, 100, 50))).toEqual([0, 0, 1, 3].map(Option.some))
    expect([barAt(99, 100, 50), barAt(120, 100, 0), barAt(120, 100, Number.NaN)]).toEqual([
      Option.none(),
      Option.none(),
      Option.none()
    ])
  })
})

describe('laneSpotsIn', () => {
  it.live(
    'tells the track and the bar of a double click on an empty place of a lane: not on a clip, nor past the lanes',
    () =>
      Effect.gen(function* () {
        const lanes = document.createElement('div')
        lanes.innerHTML = '<div data-lane="a" style="--bar-w: 50px"><div class="clip"><span>a</span></div></div>'
        const clip = lanes.querySelector('.clip')
        document.body.append(lanes)
        yield* Effect.addFinalizer(() => Effect.sync(() => lanes.remove()))
        const lane = lanes.firstElementChild
        const name = lanes.querySelector('.clip span')
        expect([lane, name]).not.toContain(null)
        vi.spyOn(lane as Element, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 800, 64))
        const told = yield* Queue.unbounded<LaneSpot>()
        yield* Effect.forkScoped(
          Stream.runForEach(laneSpotsIn(lanes), (spot) => Queue.offer(told, spot)),
          { startImmediately: true }
        )
        const doubleClick = (on: Element | null, clientX: number) =>
          on?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX }))
        doubleClick(name, 130)
        // By its box, in its time.
        doubleClick(clip, 145)
        doubleClick(lanes, 130)
        doubleClick(lane, 99)
        doubleClick(lane, 275)
        expect(yield* Queue.take(told).pipe(Effect.timeout('1 second'))).toEqual({ track: Id('a'), bar: 3 })
        expect(yield* Queue.size(told)).toBe(0)
      }).pipe(Effect.scoped)
  )
})
