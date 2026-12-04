import { Number, Option } from 'effect'
import { describe, expect, test } from 'vitest'
import {
  type TurnEvent as Event,
  TurnEvent,
  type TurnScale,
  TurnStep,
  type Turning,
  turned,
  turnHandlers
} from '../../src/components/turn'

/** As the tempo turns: whole units, 3 pixels each, hundredths with Shift, a pixel each; 10 to 500. */
const scale: TurnScale = {
  units: (value) => value,
  value: Math.round,
  range: { minimum: 10, maximum: 500 },
  pixelsPerUnit: 3,
  fine: { pixelsPerUnit: 100, value: (units) => Number.round(units, 2) },
  step: 1,
  default: 120
}

/** Events one after another, each from what plays then; what each step took `Turns` through. */
const run = (events: ReadonlyArray<readonly [shown: number, event: Event]>, from = Option.none<Turning>()) =>
  events.reduce(
    ({ turning, steps }, [shown, event]) => {
      const next = turned(scale, shown, turning, event)
      return { turning: next.turning, steps: [...steps, next.steps] }
    },
    { turning: from, steps: [] as ReadonlyArray<ReadonlyArray<TurnStep>> }
  )

const pressed = (pointer: number, y: number) => TurnEvent.Pressed({ pointer, y })
const moved = (pointer: number, y: number, fine = false) => TurnEvent.Moved({ pointer, y, fine })
const move = (value: number) => [TurnStep.Move({ value })]

describe('turned', () => {
  test("a drag turns a unit per 3 pixels up, hundredths with Shift, kept in range; other pointers' moves do nothing", () => {
    const { turning, steps } = run([
      [120, pressed(1, 100)],
      [120, moved(1, 94)],
      // Sideways, no turn.
      [122, moved(1, 94)],
      [122, moved(1, 93, true)],
      [122.01, moved(2, 0)],
      [122.01, moved(1, 102)],
      [119, moved(1, -10_000)],
      [500, moved(1, 10_000)],
      [10, TurnEvent.Released({ pointer: 2 })],
      [10, TurnEvent.Released({ pointer: 1 })]
    ])
    expect(steps).toEqual([
      [TurnStep.Begin({ value: 120 })],
      move(122),
      [],
      move(122.01),
      [],
      // Nine pixels down from 122.01, three units: whole again.
      move(119),
      move(500),
      move(10),
      [],
      [TurnStep.Release()]
    ])
    expect(turning).toEqual(Option.none())
  })

  test('until its first move, a turn goes from what plays, which another tab may be turning', () => {
    const { steps } = run([
      [120, pressed(1, 100)],
      [130, moved(1, 97)],
      [140, moved(1, 94)]
    ])
    expect(steps).toEqual([[TurnStep.Begin({ value: 120 })], move(131), move(132)])
  })

  test('keys: a step for an arrow, ten for a page key, the ends for Home and End; one turn while one is held', () => {
    const keyed = (key: string) => TurnEvent.Keyed({ key })
    const { turning, steps } = run([
      [120.37, keyed('ArrowUp')],
      [121.37, keyed('ArrowRight')],
      [122.37, keyed('PageDown')],
      [112.37, keyed('ArrowLeft')],
      [111.37, keyed('Home')],
      [10, keyed('Enter')],
      [10, keyed('End')],
      [500, TurnEvent.KeysUp()],
      [500, TurnEvent.KeysUp()]
    ])
    expect(steps).toEqual([
      // A step keeps what Shift set finer.
      [TurnStep.Begin({ value: 120.37 }), ...move(121.37)],
      move(122.37),
      move(112.37),
      move(111.37),
      move(10),
      [],
      move(500),
      [TurnStep.Release()],
      []
    ])
    expect(turning).toEqual(Option.none())
  })

  test('a drag keeps the control from the keys; a press begins its own turn over any going', () => {
    const byPointer = run([
      [120, pressed(1, 100)],
      [120, TurnEvent.Keyed({ key: 'ArrowUp' })],
      [120, TurnEvent.KeysUp()]
    ])
    expect(byPointer.steps).toEqual([[TurnStep.Begin({ value: 120 })], [], []])
    const byKeys = run([
      [120, TurnEvent.Keyed({ key: 'ArrowUp' })],
      [121, pressed(1, 100)],
      [121, moved(1, 97)],
      [122, TurnEvent.Keyed({ key: 'ArrowUp' })]
    ])
    expect(byKeys.steps).toEqual([
      [TurnStep.Begin({ value: 120 }), ...move(121)],
      [TurnStep.Begin({ value: 121 })],
      move(122),
      []
    ])
    // A release lost outside the page: the next press is a turn of its own, from where the last left it.
    const lost = run([
      [120, pressed(1, 100)],
      [120, moved(1, 97)],
      [121, pressed(1, 40)],
      [121, moved(1, 34)]
    ])
    expect(lost.steps).toEqual([
      [TurnStep.Begin({ value: 120 })],
      move(121),
      [TurnStep.Begin({ value: 121 })],
      move(123)
    ])
  })

  test('the focus gone or a menu opened lets go of whatever turns it', () => {
    const byPointer = run([
      [120, pressed(1, 100)],
      [120, TurnEvent.Lost()],
      [120, moved(1, 90)],
      [120, TurnEvent.Lost()]
    ])
    expect(byPointer.steps).toEqual([[TurnStep.Begin({ value: 120 })], [TurnStep.Release()], [], []])
    const byKeys = run([
      [120, TurnEvent.Keyed({ key: 'ArrowUp' })],
      [121, TurnEvent.Lost()]
    ])
    expect(byKeys.steps).toEqual([[TurnStep.Begin({ value: 120 }), ...move(121)], [TurnStep.Release()]])
    expect(byKeys.turning).toEqual(Option.none())
  })

  test('a double click puts the control where it starts, and ends its turn', () => {
    const { turning, steps } = run([
      [130, pressed(1, 100)],
      [130, TurnEvent.DoubleClicked()],
      [120, TurnEvent.Released({ pointer: 1 })]
    ])
    expect(steps).toEqual([[TurnStep.Begin({ value: 130 })], [TurnStep.Set({ value: 120 })], []])
    expect(turning).toEqual(Option.none())
  })
})

describe('turnHandlers', () => {
  const told = (event: Event) => event
  const pointer = (pointerId: number, button = 0) => ({ button, pointerId, y: 40, shift: true })
  const byPointer = Option.some<Turning>({ by: 1, units: 120, moved: false, y: 50 })
  const byKeys = Option.some<Turning>({ by: 'keys', units: 120, moved: true, y: 0 })

  test("a press of the main button begins a turn; a move or a release tells only the turning pointer's", () => {
    const idle = turnHandlers(Option.none(), told)
    expect(idle.pointerdown(pointer(1))).toEqual(pressed(1, 40))
    expect(idle.pointerdown(pointer(1, 2))).toBeUndefined()
    expect(idle.pointermove(pointer(1))).toBeUndefined()
    expect(idle.released(pointer(1))).toBeUndefined()
    const turning = turnHandlers(byPointer, told)
    expect(turning.pointermove(pointer(1))).toEqual(moved(1, 40, true))
    expect(turning.pointermove(pointer(2))).toBeUndefined()
    expect(turning.released(pointer(1))).toEqual(TurnEvent.Released({ pointer: 1 }))
    expect(turning.released(pointer(2))).toBeUndefined()
  })

  test("a key that turns is told, no other and none with Alt, Ctrl or Cmd; letting go, only a turning key's", () => {
    const key = (name: string, held: Partial<Record<'alt' | 'ctrl' | 'meta', boolean>> = {}) => ({
      key: name,
      alt: false,
      ctrl: false,
      meta: false,
      ...held
    })
    const idle = turnHandlers(Option.none(), told)
    expect(idle.keydown(key('PageUp'))).toEqual(TurnEvent.Keyed({ key: 'PageUp' }))
    expect(idle.keydown(key('a'))).toBeUndefined()
    expect(idle.keydown(key('ArrowLeft', { alt: true }))).toBeUndefined()
    expect(idle.keydown(key('ArrowUp', { ctrl: true }))).toBeUndefined()
    expect(idle.keydown(key('Home', { meta: true }))).toBeUndefined()
    expect(turnHandlers(byKeys, told).keyup({ key: 'ArrowDown' })).toEqual(TurnEvent.KeysUp())
    expect(turnHandlers(byKeys, told).keyup({ key: 'Shift' })).toBeUndefined()
    expect(turnHandlers(byPointer, told).keyup({ key: 'ArrowDown' })).toBeUndefined()
    expect(idle.keyup({ key: 'ArrowDown' })).toBeUndefined()
  })

  test('the focus gone or a menu tells only while something turns it', () => {
    expect(turnHandlers(byPointer, told).lost()).toEqual(TurnEvent.Lost())
    expect(turnHandlers(byKeys, told).lost()).toEqual(TurnEvent.Lost())
    expect(turnHandlers(Option.none(), told).lost()).toBeUndefined()
  })
})
