import { describe, expect, it } from '@effect/vitest'
import { Option } from 'effect'
import { hasRow, rowsInSight } from '../../src/arrangement/sheet'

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

describe('hasRow', () => {
  it('from the first up to the last, not with it; with no last, every one past the first', () => {
    const rows = { from: 2, to: Option.some(4) }
    expect([1, 2, 3, 4].map((row) => hasRow(rows, row))).toEqual([false, true, true, false])
    expect([0, 499].map((row) => hasRow({ from: 0, to: Option.none() }, row))).toEqual([true, true])
  })
})
