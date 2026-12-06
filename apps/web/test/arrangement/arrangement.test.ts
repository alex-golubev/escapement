// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { newTrackVolume } from '@escapement/engine-description'
import {
  addTrack,
  barTicks,
  HoldTarget,
  holding,
  Id,
  noHolds,
  renameTrack,
  setTrackStrip,
  trackColours
} from '@escapement/model'
import { Context, Effect, Option } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { Component, Mount } from 'effect/ui'
import { BrowserHost } from 'effect/ui/html'
import { HtmlScene } from 'effect/ui/html/testing'
import { Scene, Story } from 'effect/ui/testing'
import * as Y from 'yjs'
import {
  Arrangement,
  ArrangementMessage,
  ArrangementNoDeps,
  DrawPlayhead,
  rulerBars,
  ScrollDown,
  ScrolledDownShared,
  TrackIdsShared
} from '../../src/arrangement/arrangement'
import { Head, mixText } from '../../src/arrangement/head'
import { SheetEvent, SheetScroll } from '../../src/arrangement/sheet'
import { DomainOps } from '../../src/services/domain-ops'
import { EngineState } from '../../src/services/engine-host'
import { ProjectSession } from '../../src/services/session'
import { sessionCore, withCore } from '../core'
import { container, frameOf, heardAt, testFrames, until } from '../frames'

type Core = Effect.Success<ReturnType<typeof sessionCore>>

/** The Arrangement on the page, reading `core`, its playhead drawn from frames the test reads to it. */
const drawn = (core: Core) =>
  Effect.gen(function* () {
    const frames = testFrames()
    const element = yield* container
    yield* BrowserHost.mountEffect(Arrangement.pipe(Component.provide(frames.layer)), {}, element).pipe(withCore(core))
    yield* until(() => frames.drawing.mock.calls.length === 1)
    const region = () => element.querySelector<HTMLElement>('section[aria-label="Arrangement"]')
    const at = () => element.querySelector<HTMLElement>('.playhead')?.style.getPropertyValue('--at')
    const text = (head: Element, part: string) => head.querySelector(part)?.textContent
    /** What each head shows, top to bottom. */
    const heads = () =>
      Array.from(element.querySelectorAll<HTMLElement>('ol[aria-label="Tracks"] > .head'), (head) => ({
        row: head.style.getPropertyValue('--row'),
        of: `${head.getAttribute('aria-posinset')} of ${head.getAttribute('aria-setsize')}`,
        colour: head.style.getPropertyValue('--colour'),
        name: text(head, '.head__name'),
        instrument: text(head, '.head__instrument'),
        mix: text(head, '.head__mix')
      }))
    const none = () => element.querySelector('.arrangement__none')?.textContent
    const add = () => element.querySelector<HTMLButtonElement>('button[aria-label="Add a track"]')?.click()
    return { ...frames, region, at, heads, none, add }
  })

/** The IDs of the tracks in the document. */
const tracksIn = (doc: Y.Doc) => Array.from(doc.getMap('tracks').keys(), (key) => Id(key))

describe('the Arrangement', () => {
  it.live("shows what a head's lines say, and the bars numbered along the ruler, their beats marked", () =>
    Effect.gen(function* () {
      const { region } = yield* drawn(yield* sessionCore())
      // Four beats a bar marked on the ruler; the lanes' lines as far as it numbers the bars.
      expect(['--beats', '--bars'].map((name) => region()?.style.getPropertyValue(name))).toEqual([
        '4',
        String(rulerBars)
      ])
      expect(region()?.querySelector('.arrangement__corner')?.textContent).toBe('Track nameIn / Pan · Vol')
      const bars = Array.from(region()?.querySelectorAll('.ruler__bar') ?? [], (bar) => bar.textContent)
      expect(bars).toHaveLength(rulerBars)
      expect([bars[0], bars[1], bars.at(-1)]).toEqual(['01.01.00', '02.01.00', '64.01.00'])
    }).pipe(Effect.scoped)
  )

  it.live(
    'the playhead stands where the arrangement is heard, in bars, playing or stopped; with no engine, at the start',
    () =>
      Effect.gen(function* () {
        const { registry, state, show, at } = yield* drawn(yield* sessionCore())
        expect(at()).toBe('0')
        yield* show(frameOf({ heard: heardAt(2.5 * barTicks) }))
        expect(at()).toBe('2.5')
        yield* show(frameOf({ heard: heardAt(3 * barTicks, false) }))
        expect(at()).toBe('3')
        registry.set(state, EngineState.Starting({ afterFailure: true }))
        yield* until(() => at() === '0')
      }).pipe(Effect.scoped)
  )

  it.live('a head a track, in their order, each on its row: colour, number and name, instrument, pan and volume', () =>
    Effect.gen(function* () {
      const core = yield* sessionCore((doc, by) => {
        const [bass, lead] = [addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
        renameTrack(doc, by, bass, 'Bass')
        setTrackStrip(doc, by, lead, 'pan', -0.14)
        setTrackStrip(doc, by, lead, 'volume', 1)
      })
      const { region, heads, none } = yield* drawn(core)
      yield* until(() => heads().length === 2)
      expect(heads()).toEqual([
        {
          row: '0',
          of: '1 of 2',
          colour: trackColours[0].colour,
          name: '01 Bass',
          instrument: 'Synth',
          mix: 'C • −5.2 dB'
        },
        {
          row: '1',
          of: '2 of 2',
          colour: trackColours[1].colour,
          name: '02 Synth 2',
          instrument: 'Synth',
          mix: 'L14 • 0.0 dB'
        }
      ])
      expect(region()?.style.getPropertyValue('--tracks')).toBe('2')
      expect(none()).toBeUndefined()
    }).pipe(Effect.scoped)
  )

  it.live("a track's pan and volume as heard: what a control turning them plays, then the project's again", () =>
    Effect.gen(function* () {
      const core = yield* sessionCore((doc, by) => void addTrack(doc, by))
      const { heads } = yield* drawn(core)
      const registry = Context.get(core, AtomRegistry.AtomRegistry)
      const { holds, doc } = Context.get(core, ProjectSession)
      const [track] = tracksIn(doc)
      const mix = () => heads()[0]?.mix
      registry.set(holds, holding(noHolds, HoldTarget.TrackStrip({ track, param: 'volume' }), 0.5))
      yield* until(() => mix() === 'C • −6.0 dB')
      registry.set(holds, noHolds)
      yield* until(() => mix() === 'C • −5.2 dB')
    }).pipe(Effect.scoped)
  )

  it.live("an instrument this build can't play: the head says it has none", () =>
    Effect.gen(function* () {
      const core = yield* sessionCore((doc, by) => {
        const track = Option.getOrThrow(addTrack(doc, by))
        const stored = doc.getMap('tracks').get(track)
        const instrument = stored instanceof Y.Map ? stored.get('instrument') : undefined
        if (instrument instanceof Y.Map) instrument.set('plugin', { id: 99, version: 1 })
      })
      const { heads } = yield* drawn(core)
      yield* until(() => heads().length === 1)
      expect(heads().map(({ name, instrument }) => ({ name, instrument }))).toEqual([
        { name: '01 Synth', instrument: 'No instrument' }
      ])
    }).pipe(Effect.scoped)
  )

  it.live('+ Track adds a track playing a synth after the last, on the next row; undo takes it away', () =>
    Effect.gen(function* () {
      const core = yield* sessionCore((doc, by) => void addTrack(doc, by))
      const { heads, add, region } = yield* drawn(core)
      add()
      yield* until(() => heads().length === 2)
      expect(heads().map(({ of }) => of)).toEqual(['1 of 2', '2 of 2'])
      expect(heads()[1]).toMatchObject({ row: '1', name: '02 Synth 2', instrument: 'Synth' })
      expect(region()?.style.getPropertyValue('--tracks')).toBe('2')
      expect(Context.get(core, DomainOps).undo()).toBe(true)
      yield* until(() => heads().length === 1)
    }).pipe(Effect.scoped)
  )

  it.live('with no track, a line says what to do, + Track on top; gone with the first track', () =>
    Effect.gen(function* () {
      const { heads, add, none, region } = yield* drawn(yield* sessionCore())
      expect(none()).toBe('No tracks yet: + Track adds one')
      expect(heads()).toEqual([])
      expect(region()?.style.getPropertyValue('--tracks')).toBe('0')
      add()
      yield* until(() => heads().length === 1)
      expect(none()).toBeUndefined()
    }).pipe(Effect.scoped)
  )
})

const scrolled = (event: SheetEvent) => ArrangementMessage.Scrolled({ event })

/** The IDs of `count` tracks, in order. */
const ids = (count: number) => Array.from({ length: count }, (_, at) => Id(`track-${at}`))

describe('the sheet', () => {
  it.effect('draws as many tracks as are in sight, keeps the place once it stands in the view', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ArrangementNoDeps, {})
      s.shared(TrackIdsShared, ids(500))
        .shared(ScrolledDownShared, 0)
        .send(scrolled(SheetEvent.Sighted({ rows: { from: 7, to: Option.some(18) } })))
      expect(s.model.rows).toEqual({ from: 7, to: Option.some(18) })
      s.send(scrolled(SheetEvent.Stood({ down: 10.25 })))
        .expectExact(ScrollDown.make({ down: 10.25 }))
        .resolve(ScrollDown, Component.noop)
    })
  )

  it.effect('opens where the view has it; a head each row in sight, with its row among all', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(ArrangementNoDeps, {})
      s.shared(TrackIdsShared, ids(6))
        .shared(ScrolledDownShared, 1.5)
        .given({ rows: { from: 2, to: Option.some(4) } })
        .expectMount(SheetScroll({ down: 1.5 }).pipe(Mount.map((event) => ArrangementMessage.Scrolled({ event }))))
        .expectMount(DrawPlayhead())
      expect(Scene.children(s.view, Head).map(({ key, props }) => ({ key, props }))).toEqual(
        [2, 3].map((row) => ({ key: `track-${row}`, props: { track: `track-${row}`, row, of: 6 } }))
      )
    })
  )
})

describe('mixText', () => {
  it('a pan as C, L or R and its percent, a volume in tenths of a dB, silence as −∞', () => {
    expect([
      mixText({ pan: 0, volume: newTrackVolume }),
      mixText({ pan: -0.004, volume: 1.9054607 }),
      mixText({ pan: 0.22, volume: 0 })
    ]).toEqual(['C • −5.2 dB', 'C • +5.6 dB', 'R22 • −∞ dB'])
  })
})
