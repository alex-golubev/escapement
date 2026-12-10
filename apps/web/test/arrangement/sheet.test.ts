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
  laneInputIn,
  meets,
  nearest,
  reachOf,
  rowsInSight,
  type Seek,
  seeksIn,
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

describe('nearest', () => {
  it('scrolls as little as it can for what is from its start up to its end to be in sight; to its start if it is longer', () => {
    expect(
      [
        // In sight: where it is.
        [100, 300, 150, 200],
        // Before: to its start; past: to its end.
        [100, 300, 40, 90],
        [100, 300, 380, 450],
        // Longer than the sight, past it or over it: to its start.
        [100, 300, 200, 700],
        [100, 300, 0, 900]
      ].map(([at, size, from, to]) => nearest(at, size, from, to))
    ).toEqual([100, 40, 150, 200, 0])
  })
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
      Stream.runForEach(laneInputIn(lanes), (event) => Queue.offer(told, event)),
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

describe('laneInputIn', () => {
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

  it.live(
    'an arrow steps the choice that way, Enter asks for the notes, Delete or Backspace for the erase, kept from the page; not with Shift, Ctrl or Cmd or another key; with a clip held, kept from the page, telling nothing',
    () =>
      Effect.gen(function* () {
        const { scroller, lanes, name, pointer, tellings } = yield* lanesTelling()
        // The sheet scrolled two rows down and two bars across: five rows and eight bars in sight, under the ruler and
        // right of the heads.
        laidOut(scroller, { top: 128, left: 100 })
        const seen = Option.some({ top: 2, bottom: 7, left: 2, right: 10 })
        const key = (key: string, init: KeyboardEventInit = {}) =>
          lanes.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }))
        const kept = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Delete', 'Backspace'].map(
          (pressed) => key(pressed)
        )
        const passed = [
          key('ArrowLeft', { shiftKey: true }),
          key('ArrowRight', { altKey: true, ctrlKey: true }),
          key('ArrowUp', { ctrlKey: true }),
          key('Enter', { metaKey: true }),
          key('Delete', { shiftKey: true }),
          key('Backspace', { metaKey: true }),
          key('a')
        ]
        pointer('pointerdown', name, 125, 52)
        const held = key('ArrowDown')
        lanes.releasePointerCapture(1)
        lanes.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
        key('ArrowUp')
        expect([kept, passed, held]).toEqual([
          Array.from({ length: 7 }, () => false),
          Array.from({ length: 7 }, () => true),
          // Held, kept from the page too: its scroll would move the clip.
          false
        ])
        expect(yield* tellings(10)).toEqual([
          ...(['left', 'right', 'up', 'down'] as const).map((step) => LaneEvent.Stepped({ step, seen })),
          LaneEvent.Opened(),
          LaneEvent.Erased(),
          LaneEvent.Erased(),
          LaneEvent.Grabbed({ clip: Id('c'), by: 'whole', at: { row: 0.5, bar: 0.5 } }),
          LaneEvent.LetGo(),
          LaneEvent.Stepped({ step: 'up', seen })
        ])
      }).pipe(Effect.scoped)
  )

  it.live(
    'Alt and an arrow holds the chosen clip by the keys and nudges it that way, and with Shift and ← or →, its end, kept from the page; let go with that key, Alt or Shift, or the focus; Alt with Shift and ↑ or ↓, or Ctrl or Cmd, is not a nudge',
    () =>
      Effect.gen(function* () {
        const { lanes, tellings } = yield* lanesTelling()
        lanes.setAttribute('aria-activedescendant', 'clip-c')
        const key = (type: string, key: string, init: KeyboardEventInit = {}) =>
          lanes.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...init }))
        const alt = { altKey: true }
        const kept = [
          key('keydown', 'ArrowLeft', alt),
          key('keydown', 'ArrowRight', { ...alt, repeat: true }),
          key('keydown', 'ArrowUp', alt),
          key('keydown', 'ArrowDown', alt),
          key('keydown', 'ArrowLeft', { ...alt, shiftKey: true }),
          key('keydown', 'ArrowRight', { ...alt, shiftKey: true })
        ]
        const passed = [
          key('keydown', 'ArrowUp', { ...alt, shiftKey: true }),
          key('keydown', 'ArrowLeft', { ...alt, metaKey: true }),
          key('keydown', 'ArrowLeft', { ...alt, ctrlKey: true })
        ]
        // Let go with the arrow; other keys up let go of nothing held; then by Alt, by Shift and by the focus.
        key('keyup', 'ArrowRight')
        key('keyup', 'ArrowRight')
        key('keyup', 'a')
        key('keydown', 'ArrowRight', alt)
        key('keyup', 'Alt')
        key('keydown', 'ArrowRight', { ...alt, shiftKey: true })
        key('keyup', 'Shift')
        key('keydown', 'ArrowLeft', alt)
        lanes.dispatchEvent(new FocusEvent('blur'))
        lanes.dispatchEvent(new FocusEvent('blur'))
        expect([kept, passed]).toEqual([Array.from({ length: 6 }, () => false), Array.from({ length: 3 }, () => true)])
        const whole = (way: 'left' | 'right' | 'up' | 'down') => LaneEvent.Nudged({ nudge: { by: 'whole', way } })
        const end = (way: 'left' | 'right') => LaneEvent.Nudged({ nudge: { by: 'end', way } })
        expect(yield* tellings(13)).toEqual([
          whole('left'),
          whole('right'),
          whole('up'),
          whole('down'),
          end('left'),
          end('right'),
          LaneEvent.LetGo(),
          whole('right'),
          LaneEvent.LetGo(),
          end('right'),
          LaneEvent.LetGo(),
          whole('left'),
          LaneEvent.LetGo()
        ])
      }).pipe(Effect.scoped)
  )

  it.live(
    'once the keys let go of a clip, an arrow held repeats nothing until pressed anew; with none chosen, Alt and an arrow hold nothing; a press elsewhere lets go',
    () =>
      Effect.gen(function* () {
        const { lanes, lane, pointer, tellings } = yield* lanesTelling()
        const key = (type: string, key: string, init: KeyboardEventInit = {}) =>
          lanes.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...init }))
        // None chosen: the press after it is heard.
        key('keydown', 'ArrowRight', { altKey: true })
        pointer('pointerdown', lane, 300, 52)
        key('keyup', 'ArrowRight')
        lanes.setAttribute('aria-activedescendant', 'clip-c')
        key('keydown', 'ArrowRight', { altKey: true, shiftKey: true })
        key('keyup', 'Shift')
        // → still down: its repeats, with Alt and then alone, are still of that hold.
        const repeats = [
          key('keydown', 'ArrowRight', { altKey: true, repeat: true }),
          key('keydown', 'ArrowRight', { repeat: true })
        ]
        key('keyup', 'Alt')
        key('keyup', 'ArrowRight')
        key('keydown', 'ArrowLeft')
        key('keydown', 'ArrowLeft', { repeat: true })
        key('keydown', 'ArrowDown', { altKey: true })
        document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
        expect(repeats).toEqual([false, false])
        expect(yield* tellings(7)).toEqual([
          LaneEvent.Pressed(),
          LaneEvent.Nudged({ nudge: { by: 'end', way: 'right' } }),
          LaneEvent.LetGo(),
          LaneEvent.Stepped({ step: 'left', seen: Option.none() }),
          LaneEvent.Stepped({ step: 'left', seen: Option.none() }),
          LaneEvent.Nudged({ nudge: { by: 'whole', way: 'down' } }),
          LaneEvent.LetGo()
        ])
      }).pipe(Effect.scoped)
  )

  it.live(
    'while the keys hold a clip, the pointer on the lanes grabs and presses nothing, double clicks nothing, and the other keys tell nothing; while the pointer holds one, the keys nudge nothing',
    () =>
      Effect.gen(function* () {
        const { lanes, lane, name, pointer, tellings } = yield* lanesTelling()
        lanes.setAttribute('aria-activedescendant', 'clip-c')
        const key = (type: string, key: string, init: KeyboardEventInit = {}) =>
          lanes.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...init }))
        key('keydown', 'ArrowRight', { altKey: true })
        pointer('pointerdown', name, 125, 52)
        const captured = lanes.hasPointerCapture(1)
        pointer('pointerdown', lane, 300, 52)
        lane.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300 }))
        const muted = [key('keydown', 'Enter'), key('keydown', 'ArrowDown')]
        key('keydown', 'ArrowDown', { altKey: true })
        key('keyup', 'ArrowDown')
        pointer('pointerdown', name, 125, 52)
        const held = key('keydown', 'ArrowRight', { altKey: true })
        key('keyup', 'ArrowRight')
        lanes.releasePointerCapture(1)
        lanes.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
        key('keydown', 'Enter')
        expect([captured, muted, held]).toEqual([false, [false, false], false])
        expect(yield* tellings(6)).toEqual([
          LaneEvent.Nudged({ nudge: { by: 'whole', way: 'right' } }),
          LaneEvent.Nudged({ nudge: { by: 'whole', way: 'down' } }),
          LaneEvent.LetGo(),
          LaneEvent.Grabbed({ clip: Id('c'), by: 'whole', at: { row: 0.5, bar: 0.5 } }),
          LaneEvent.LetGo(),
          LaneEvent.Opened()
        ])
      }).pipe(Effect.scoped)
  )

  it.live(
    'the focus come by the keys from another element steps the choice to where it is; come by a press, or given back by the window, it does nothing',
    () =>
      Effect.gen(function* () {
        const { lanes, tellings } = yield* lanesTelling()
        lanes.tabIndex = 0
        const visible = vi.spyOn(lanes, 'matches')
        const before = document.createElement('button')
        const focus = (byKeys: boolean, from: Element | null) => {
          visible.mockImplementation((selector) => byKeys && selector === ':focus-visible')
          lanes.dispatchEvent(new FocusEvent('focus', { relatedTarget: from }))
        }
        focus(false, before)
        focus(true, null)
        focus(true, before)
        // Not laid out: what is in sight isn't known.
        expect(yield* tellings(1)).toEqual([LaneEvent.Stepped({ step: 'here', seen: Option.none() })])
      }).pipe(Effect.scoped)
  )
})

/** `scroller` laid out: 64 pixels a row, 50 a bar, a ruler 32 high, heads 200 wide, 352 by 600; scrolled `top`, `left`. */
const laidOut = (scroller: HTMLElement, { top, left }: { readonly top: number; readonly left: number }) => {
  scroller.className = 'arrangement__scroller'
  scroller.setAttribute('style', '--row-h: 64px; --bar-w: 50px; --ruler-h: 32px; --heads-w: 200px')
  Object.defineProperties(scroller, {
    clientHeight: { value: 352, configurable: true },
    clientWidth: { value: 600, configurable: true }
  })
  scroller.scrollTop = top
  scroller.scrollLeft = left
}

describe('seeksIn', () => {
  /**
   * `seeksIn` on a sheet not laid out from here on, its scrolls caught, told the seeks and what is in sight one at a
   * time: the sights shared as the sheet shares them, the latest first to each who asks, counted.
   */
  const seeking = Effect.gen(function* () {
    const scroller = document.createElement('div')
    document.body.append(scroller)
    yield* Effect.addFinalizer(() => Effect.sync(() => scroller.remove()))
    const scrolled = vi.spyOn(scroller, 'scrollTo').mockImplementation(() => undefined)
    const seeks = yield* Queue.unbounded<Option.Option<Seek>>()
    const sights = yield* Queue.unbounded<string>()
    const asked = vi.fn()
    const shared = yield* Stream.share(Stream.fromQueue(sights), { capacity: 'unbounded', replay: 1 })
    // Read all along, as the sheet reads them for what it tells.
    yield* Effect.forkScoped(Stream.runDrain(shared))
    yield* Effect.forkScoped(
      Stream.runDrain(seeksIn(scroller, Stream.fromQueue(seeks), Stream.onStart(shared, Effect.sync(asked))))
    )
    return {
      scroller,
      scrolled,
      asked,
      seek: (seek: Option.Option<Seek>) => Queue.offerUnsafe(seeks, seek),
      sight: (sight: string) => Queue.offerUnsafe(sights, sight)
    }
  })
  const seek = (clip: string, row: number, from: number, to: number, step: number): Option.Option<Seek> =>
    Option.some({ clip: Id(clip), row, from, to, step })

  it.live(
    'scrolls the sheet as little as it can for each clip sought to be in sight, once a step: none between, as the clip goes and comes back, is not a step',
    () =>
      Effect.gen(function* () {
        const { scroller, scrolled, seek: ask, sight } = yield* seeking
        laidOut(scroller, { top: 128, left: 100 })
        sight('in sight')
        ask(Option.none())
        // Below: its bottom at the sheet's.
        ask(seek('a', 8, 3, 4, 1))
        yield* until(() => scrolled.mock.calls.length === 1)
        ask(Option.none())
        ask(seek('a', 8, 3, 4, 1))
        // Before, above: to its start and top.
        ask(seek('b', 0, 0.5, 1.5, 2))
        yield* until(() => scrolled.mock.calls.length === 2)
        ask(seek('b', 0, 0.5, 1.5, 3))
        yield* until(() => scrolled.mock.calls.length === 3)
        expect(scrolled.mock.calls).toEqual([
          [{ top: 9 * 64 - 320, left: 100 }],
          [{ top: 0, left: 25 }],
          [{ top: 0, left: 25 }]
        ])
      }).pipe(Effect.scoped)
  )

  it.live(
    'a sheet not laid out scrolls once it tells what of it is in sight laid out: to the clip sought last, not to one before it',
    () =>
      Effect.gen(function* () {
        const { scroller, scrolled, asked, seek: ask, sight } = yield* seeking
        sight('hidden')
        ask(seek('a', 8, 3, 4, 1))
        yield* until(() => asked.mock.calls.length === 1)
        ask(seek('b', 0, 0.5, 1.5, 2))
        yield* until(() => asked.mock.calls.length === 2)
        expect(scrolled).not.toHaveBeenCalled()
        laidOut(scroller, { top: 128, left: 100 })
        sight('laid out')
        yield* until(() => scrolled.mock.calls.length === 1)
        expect(scrolled.mock.calls).toEqual([[{ top: 0, left: 25 }]])
      }).pipe(Effect.scoped)
  )
})
