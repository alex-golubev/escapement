import { expect, test } from 'vitest'
import { meterPosition, peakChars, peakText } from '../../src/components/levels'

/** A peak this many decibels from full scale. */
const atDb = (db: number) => 10 ** (db / 20)

test('a peak stands on the meter in decibels: 0 at the floor, 1 at full scale and over', () => {
  expect([
    meterPosition(0),
    meterPosition(atDb(-60)),
    meterPosition(atDb(-30)),
    meterPosition(1),
    meterPosition(2)
  ]).toEqual([0, 0, 0.5, 1, 1])
})

test('a peak reads in decibels to a tenth, silence below the floor, never wider than its place', () => {
  expect(peakText(0)).toBe('−∞ dB')
  expect(peakText(atDb(-61))).toBe('−∞ dB')
  expect(peakText(atDb(-19.3))).toBe('−19.3 dB')
  expect(peakText(atDb(3.7))).toBe('+3.7 dB')
  // As wide as the floor's and the loudest's own.
  expect(peakChars).toBe('−59.9 dB'.length)
  expect(peakText(atDb(99.9)).length).toBe(peakChars)
})
