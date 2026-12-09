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
  LaneEvent,
  lanePointerIn,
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

/**
 * Lanes 64 pixels a row and 50 a bar, at 100 from the window's left and 20 from its top until scrolled, in a scroller:
 * a lane of track `a` with a clip `c`, an end to drag in it; what they tell, in order.
 */
const lanesTelling = (laidOut = true) =>
  Effect.gen(function* () {
    const scroller = document.createElement('div')
    scroller.innerHTML = `<div class="lanes" style="${laidOut ? '--row-h: 64px; --bar-w: 50px' : ''}"><div data-lane="a" style="--bar-w: 50px"><div class="clip" data-clip="c"><span>a</span><span data-clip-end></span></div><div class="clip" data-clip="d"></div></div></div>`
    document.body.append(scroller)
    yield* Effect.addFinalizer(() => Effect.sync(() => scroller.remove()))
    const found = <E extends Element>(selector: string) =>
      Option.getOrThrow(Option.fromNullishOr(scroller.querySelector<E & HTMLElement>(selector)))
    const lanes = found('.lanes')
    const rect = vi.spyOn(lanes, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 20, 800, 640))
    const told = yield* Queue.unbounded<LaneEvent>()
    yield* Effect.forkScoped(
      Stream.runForEach(lanePointerIn(lanes), (event) => Queue.offer(told, event)),
      { startImmediately: true }
    )
    const pointer = (type: string, on: Element, x: number, y: number, init: PointerEventInit = {}) =>
      on.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, buttons: 1, clientX: x, clientY: y, ...init })
      )
    /** The next `count` it tells, in order: what it tells last in a test shows nothing came before it but these. */
    const tellings = (count: number) =>
      Effect.map(Queue.takeN(told, count).pipe(Effect.timeout('1 second')), (taken) => Array.from(taken))
    return {
      scroller,
      lanes,
      lane: found('[data-lane]'),
      clip: found('.clip'),
      other: found('[data-clip="d"]'),
      name: found('.clip span'),
      end: found('[data-clip-end]'),
      rect,
      pointer,
      tellings
    }
  })

describe('lanePointerIn', () => {
  it.live(
    'a press on a clip grabs it, telling where on the sheet in rows and bars; a move or a scroll drags it, until let go; while it is held, other presses do nothing',
    () =>
      Effect.gen(function* () {
        const { scroller, lanes, lane, clip, name, rect, pointer, tellings } = yield* lanesTelling()
        pointer('pointerdown', name, 125, 52)
        expect(lanes.hasPointerCapture(1)).toBe(true)
        pointer('pointermove', lanes, 175, 84)
        // Scrolled a bar across and a row down, the pointer standing still.
        rect.mockReturnValue(new DOMRect(50, -44, 800, 640))
        scroller.dispatchEvent(new Event('scroll'))
        pointer('pointerdown', clip, 175, 84, { pointerId: 2 })
        pointer('pointerdown', lane, 175, 84, { pointerId: 2 })
        lanes.releasePointerCapture(1)
        lanes.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
        pointer('pointermove', lanes, 200, 84)
        scroller.dispatchEvent(new Event('scroll'))
        pointer('pointerdown', lane, 300, 52)
        expect(yield* tellings(5)).toEqual([
          LaneEvent.Grabbed({ clip: Id('c'), by: 'whole', at: { row: 0.5, bar: 0.5 } }),
          LaneEvent.Dragged({ at: { row: 1, bar: 1.5 } }),
          LaneEvent.Dragged({ at: { row: 2, bar: 2.5 } }),
          LaneEvent.LetGo(),
          LaneEvent.Pressed()
        ])
      }).pipe(Effect.scoped)
  )

  it.live('a press on its end grabs a clip by its end', () =>
    Effect.gen(function* () {
      const { end, pointer, tellings } = yield* lanesTelling()
      pointer('pointerdown', end, 145, 52)
      expect(yield* tellings(1)).toEqual([LaneEvent.Grabbed({ clip: Id('c'), by: 'end', at: { row: 0.5, bar: 0.9 } })])
    }).pipe(Effect.scoped)
  )

  it.live(
    'a press of the main button on an empty place of a lane tells so; on lanes not laid out, a clip is not grabbed',
    () =>
      Effect.gen(function* () {
        const { lanes, lane, clip, pointer, tellings } = yield* lanesTelling(false)
        pointer('pointerdown', clip, 125, 52)
        pointer('pointerdown', lane, 300, 52, { button: 2 })
        pointer('pointerdown', lanes, 300, 600)
        pointer('pointerdown', lane, 300, 52)
        expect([yield* tellings(1), lanes.hasPointerCapture(1)]).toEqual([[LaneEvent.Pressed()], false])
      }).pipe(Effect.scoped)
  )

  it.live(
    'a double click on an empty place of a lane tells its track and the bar under the pointer: not past the lanes',
    () =>
      Effect.gen(function* () {
        const { lanes, lane, tellings } = yield* lanesTelling()
        vi.spyOn(lane, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 800, 64))
        const doubleClick = (on: Element, clientX: number) =>
          on.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX }))
        doubleClick(lanes, 130)
        doubleClick(lane, 99)
        doubleClick(lane, 275)
        expect(yield* tellings(1)).toEqual([LaneEvent.DoubleClickedLane({ spot: { track: Id('a'), bar: 3 } })])
      }).pipe(Effect.scoped)
  )

  it.live(
    'a double click on a clip tells it; on the lanes, as a pointer they hold clicks them, the clip its last press grabbed, which any other press forgets, by another pointer too',
    () =>
      Effect.gen(function* () {
        const { lanes, lane, clip, other, name, end, pointer, tellings } = yield* lanesTelling()
        const doubleClick = (on: Element) =>
          on.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 125 }))
        const letGo = (pointerId: number) => {
          lanes.releasePointerCapture(pointerId)
          lanes.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId }))
        }
        doubleClick(clip)
        pointer('pointerdown', name, 125, 52)
        letGo(1)
        doubleClick(lanes)
        pointer('pointerdown', lane, 300, 52)
        doubleClick(lanes)
        pointer('pointerdown', end, 145, 52)
        // The one it is on, not the one held.
        doubleClick(other)
        pointer('pointerdown', lane, 300, 52, { pointerId: 2 })
        letGo(1)
        doubleClick(lanes)
        pointer('pointerdown', lane, 300, 52)
        expect(yield* tellings(9)).toEqual([
          LaneEvent.DoubleClickedClip({ clip: Id('c') }),
          LaneEvent.Grabbed({ clip: Id('c'), by: 'whole', at: { row: 0.5, bar: 0.5 } }),
          LaneEvent.LetGo(),
          LaneEvent.DoubleClickedClip({ clip: Id('c') }),
          LaneEvent.Pressed(),
          LaneEvent.Grabbed({ clip: Id('c'), by: 'end', at: { row: 0.5, bar: 0.9 } }),
          LaneEvent.DoubleClickedClip({ clip: Id('d') }),
          LaneEvent.LetGo(),
          LaneEvent.Pressed()
        ])
      }).pipe(Effect.scoped)
  )
})
