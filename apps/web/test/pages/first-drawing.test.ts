// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { vi } from 'vitest'
import { Context, Effect, Scheduler } from 'effect'
import { BrowserHost, HtmlScheduler } from 'effect/ui/html'
import { Panel } from '../../src/panel/panel'
import { ProjectView } from '../../src/services/project-view'
import { Tempo } from '../../src/transport/tempo'
import { sessionCore, tempoCore, withCore } from '../core'
import { container, until } from '../frames'

/**
 * Each value `attribute` of the element at `selector` had, from when `mounted` drew it in a new room: what it was
 * before each change, `none` before it had one, then what it is once all is drawn; one element throughout, or the test
 * fails. Drawn on a scheduler with no budget, as the page's under load: each fiber yields at once, so a Layer a
 * component provides comes after its first drawing.
 */
const drawnValues = <R>(
  mounted: (room: HTMLElement) => Effect.Effect<unknown, never, R>,
  selector: string,
  attribute: string
) =>
  Effect.gen(function* () {
    const room = yield* container
    const noted = vi.fn<(batch: Array<MutationRecord>) => void>()
    const observer = new MutationObserver(noted)
    observer.observe(room, { subtree: true, childList: true, attributes: true, attributeOldValue: true })
    yield* mounted(room).pipe(Effect.provideService(Scheduler.Scheduler, HtmlScheduler.make({ budget: 0 })))
    yield* until(() => room.querySelector(selector) !== null)
    // Time for what a subscription would bring after the first drawing.
    yield* Effect.sleep('50 millis')
    const records = [...noted.mock.calls.flatMap(([batch]) => batch), ...observer.takeRecords()]
    observer.disconnect()
    const drawn = new Set(
      records
        .flatMap(({ addedNodes }) => [...addedNodes])
        .filter((node) => node instanceof Element)
        .flatMap((node) => [node, ...node.querySelectorAll(selector)].filter((element) => element.matches(selector)))
    )
    // A new element in its place would hide what the one before showed.
    expect([...drawn]).toEqual([room.querySelector(selector)])
    const before = records
      .filter((record) => record.attributeName === attribute && (record.target as Element).matches(selector))
      .map((record) => record.oldValue ?? 'none')
    return [...before, room.querySelector(selector)?.getAttribute(attribute)]
  })

describe("what the page draws first is the core's", () => {
  it.live('the panel as high as the view has it', () =>
    Effect.gen(function* () {
      const core = yield* sessionCore()
      Context.get(core, ProjectView).resized(62.5, false)
      const shares = yield* drawnValues(
        (room) => BrowserHost.mountEffect(Panel, {}, room).pipe(withCore(core)),
        '.panel',
        'style'
      )
      expect(shares).toEqual(['--share:62.5'])
    }).pipe(Effect.scoped)
  )

  it.live('the tempo as the project has it', () =>
    Effect.gen(function* () {
      const core = yield* tempoCore(98)
      const tempos = yield* drawnValues(
        (room) => BrowserHost.mountEffect(Tempo, {}, room).pipe(withCore(core)),
        '.tempo',
        'aria-valuenow'
      )
      expect(tempos).toEqual(['98'])
    }).pipe(Effect.scoped)
  )
})
