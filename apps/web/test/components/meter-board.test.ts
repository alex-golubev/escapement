import { expect, test } from 'vitest'
import { masterMeter, meterBoard } from '../../src/components/meter-board'
import { frameOf } from '../frames'

test("the board reads the master's peaks; a lamp lights when its side's count of overs moves, until put out", () => {
  const board = meterBoard()
  const shown = () => [
    [board.level(masterMeter, 0), board.level(masterMeter, 1)],
    [board.lit(masterMeter, 0), board.lit(masterMeter, 1)]
  ]
  // Counted before the page first looked: not news.
  board.follow(frameOf({ peaks: [0.1, 0.5], overs: [0, 4] }))
  expect(shown()).toEqual([
    [0.1, 0.5],
    [false, false]
  ])
  // The peak fell back below full scale between two looks; the count tells.
  board.follow(frameOf({ peaks: [0, 0.5], overs: [0, 5] }))
  expect(shown()).toEqual([
    [0, 0.5],
    [false, true]
  ])
  // A frame whose board wasn't read leaves it as it was.
  board.follow(frameOf())
  expect(shown()).toEqual([
    [0, 0.5],
    [false, true]
  ])
  board.putOut(masterMeter, 1)
  expect(board.lit(masterMeter, 1)).toBe(false)
  // A new engine counts from zero: what it counted before the board first saw it went over too.
  board.follow(frameOf({ engine: 2, peaks: [0, 0], overs: [0, 2] }))
  expect(shown()[1]).toEqual([false, true])
  board.putOut(masterMeter, 1)
  board.follow(frameOf({ engine: 2, peaks: [0, 0], overs: [0, 2] }))
  expect(shown()[1]).toEqual([false, false])
  board.follow(frameOf({ engine: 2, peaks: [1.5, 0], overs: [1, 2] }))
  expect(shown()).toEqual([
    [1.5, 0],
    [true, false]
  ])
  // No engine: no level, the lamp still lit.
  board.follow(undefined)
  expect(shown()).toEqual([
    [0, 0],
    [true, false]
  ])
})
