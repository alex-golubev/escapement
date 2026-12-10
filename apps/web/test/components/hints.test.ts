// @vitest-environment happy-dom
import { Option } from 'effect'
import { describe, expect, test } from 'vitest'
import { focusing, type Hand, hintOf, keying, nowhere, pointing, under } from '../../src/components/hints'

/**
 * A strip with a hint, on it the tempo with its own and its value in it, Stop with its own, a notice with none; past
 * the strip, nothing. In happy-dom a focus is always one the page shows.
 */
const page = () => {
  document.body.innerHTML = `
    <div data-hint="The strip">
      <button class="tempo" data-hint="Tempo"><b class="value">120</b></button>
      <button class="stop" data-hint="Stop">Stop</button>
      <span class="notice">Not saved</span>
    </div>
    <p class="past">Nothing</p>`
  const at = <E extends Element = HTMLElement>(selector: string) =>
    Option.getOrThrow(Option.fromNullishOr(document.body.querySelector<E>(selector)))
  return { tempo: at('.tempo'), value: at('.value'), stop: at('.stop'), notice: at('.notice'), past: at('.past') }
}

/** Where the hand is after the moves, one after another. */
const after = (...moves: ReadonlyArray<(hand: Hand) => Hand>) => moves.reduce((hand, moved) => moved(hand), nowhere)

/** What the line tells of after the moves, as the page is now. */
const told = (...moves: ReadonlyArray<(hand: Hand) => Hand>) => Option.getOrUndefined(hintOf(after(...moves)))

describe('the hint line', () => {
  test('tells of the nearest element with a hint the pointer is on; past them and past the page, of nothing', () => {
    const { value, notice, past } = page()
    expect(told()).toBe(undefined)
    expect(told(pointing(value))).toBe('Tempo')
    expect(told(pointing(notice))).toBe('The strip')
    expect(told(pointing(value), pointing(past))).toBe(undefined)
    expect(told(pointing(value), pointing(null))).toBe(undefined)
  })

  test('tells of what moved last, the pointer or the focus, and of the other when it has nothing to tell', () => {
    const { value, stop, past } = page()
    stop.focus()
    expect(told(pointing(value), focusing(stop))).toBe('Stop')
    expect(told(focusing(stop), pointing(value))).toBe('Tempo')
    expect(told(focusing(stop), pointing(past))).toBe('Stop')
    stop.blur()
    // The focus gone off the page: the pointer, which rests where it was.
    expect(told(pointing(value), focusing(stop), focusing(null))).toBe('Tempo')
  })

  test('the page moved under the pointer at rest: it tells of what is under it now, if the pointer was used last', () => {
    const { value, stop, notice } = page()
    stop.focus()
    expect([
      told(pointing(value), focusing(stop), under(notice)),
      told(focusing(stop), pointing(value), under(notice))
    ]).toEqual(['Stop', 'The strip'])
  })

  test('tells the focus what the keys do, where an element tells that apart: not the pointer, which hears the rest', () => {
    const { tempo, value, stop } = page()
    tempo.setAttribute('data-keys-hint', 'Tempo: arrows turn it')
    stop.focus()
    // Inside the tempo, the nearest element with either.
    value.setAttribute('tabindex', '-1')
    value.focus()
    expect([told(focusing(value)), told(pointing(value)), told(pointing(stop), focusing(stop))]).toEqual([
      'Tempo: arrows turn it',
      'Tempo',
      'Stop'
    ])
  })

  test('tells of no focus the page does not show', () => {
    const { stop, past } = page()
    expect(told(pointing(past), focusing(stop))).toBe(undefined)
  })

  test('tells of a focus the page does not show once a key the page took is pressed there; moved on, no more', () => {
    const { tempo, stop, past } = page()
    // None has the focus here: as one a click gave, which the browser doesn't show after a key with Alt.
    expect([
      told(pointing(past), keying(stop)),
      told(pointing(past), keying(stop), focusing(stop)),
      told(pointing(past), keying(stop), focusing(tempo)),
      told(pointing(past), keying(stop), focusing(tempo), focusing(stop))
    ]).toEqual(['Stop', 'Stop', undefined, undefined])
  })

  test('tells anew of a hint the page changes, and no more of an element it takes away', () => {
    const { tempo, value, stop } = page()
    stop.focus()
    const hand = after(focusing(stop), pointing(value))
    tempo.setAttribute('data-hint', 'Tempo 121')
    expect(Option.getOrUndefined(hintOf(hand))).toBe('Tempo 121')
    tempo.remove()
    expect(Option.getOrUndefined(hintOf(hand))).toBe('Stop')
  })
})
