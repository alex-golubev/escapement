// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { Id } from '@escapement/model'
import { Effect, Option, Queue, Stream } from 'effect'
import { vi } from 'vitest'
import { type Holder, hasRow, headFocusIn, rowsInSight } from '../../src/arrangement/sheet'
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

describe('hasRow', () => {
  it('from the first up to the last, not with it; with no last, every one past the first', () => {
    const rows = { from: 2, to: Option.some(4) }
    expect([1, 2, 3, 4].map((row) => hasRow(rows, row))).toEqual([false, true, true, false])
    expect([0, 499].map((row) => hasRow({ from: 0, to: Option.none() }, row))).toEqual([true, true])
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
