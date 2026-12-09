// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { newTrackVolume, Tick, ticksPerQuarter } from '@escapement/engine-description'
import {
  addClip,
  addTrack,
  barTicks,
  HoldTarget,
  holding,
  Id,
  noHolds,
  renameTrack,
  resizeClip,
  setTrackStrip,
  trackColours
} from '@escapement/model'
import { Context, Effect, Option } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { Component, MessageLog, Mount } from 'effect/ui'
import { BrowserHost } from 'effect/ui/html'
import { HtmlScene } from 'effect/ui/html/testing'
import { Locator, Scene, Story } from 'effect/ui/testing'
import * as Y from 'yjs'
import {
  Arrangement,
  ArrangementMessage,
  ArrangementNoDeps,
  ChosenClipShared,
  DrawPlayhead,
  EndShared,
  EraseClip,
  HeldShared,
  lengthText,
  roomBars,
  ScrolledToShared,
  ScrollTo,
  TrackIdsShared
} from '../../src/arrangement/arrangement'
import { Head, mixText } from '../../src/arrangement/head'
import { Lane } from '../../src/arrangement/lane'
import { HeadFocus, type Holder, LanePointer, type Place, SheetEvent, SheetScroll } from '../../src/arrangement/sheet'
import { Panel } from '../../src/panel/panel'
import { DomainOps } from '../../src/services/domain-ops'
import { EngineState } from '../../src/services/engine-host'
import { ProjectSession } from '../../src/services/session'
import { sessionCore, withCore } from '../core'
import { container, frameOf, heardAt, testFrames, until } from '../frames'

type Core = Effect.Success<ReturnType<typeof sessionCore>>

/**
 * The Arrangement on the page, reading `core`, its playhead drawn from frames the test reads to it; the head it was told
 * has the focus.
 */
const drawn = (core: Core) =>
  Effect.gen(function* () {
    const frames = testFrames()
    const element = yield* container
    const log = MessageLog.makeMemory({ size: 10_000 })
    yield* BrowserHost.mountEffect(Arrangement.pipe(Component.provide(frames.layer)), {}, element).pipe(
      withCore(core),
      Effect.provideService(MessageLog.MessageLog, log)
    )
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
    const addButton = () => element.querySelector<HTMLButtonElement>('button[aria-label="Add a track"]')
    const add = () => addButton()?.click()
    const button = (row: number, label: 'Mute' | 'Solo') =>
      element.querySelectorAll('ol[aria-label="Tracks"] > .head')[row]?.querySelector(`button[aria-label^="${label} "]`)
    const press = (row: number, label: 'Mute' | 'Solo') =>
      button(row, label)?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    /** Each head's M and S, pressed or not, and whether its track is heard. */
    const listened = () =>
      Array.from(element.querySelectorAll('ol[aria-label="Tracks"] > .head'), (head) => ({
        mute: head.querySelector('[aria-label^="Mute "]')?.getAttribute('aria-pressed'),
        solo: head.querySelector('[aria-label^="Solo "]')?.getAttribute('aria-pressed'),
        heard: !head.hasAttribute('data-unheard')
      }))
    const hint = (row: number, label: 'Mute' | 'Solo') => button(row, label)?.getAttribute('data-hint')
    const named = (row: number, label: 'Mute' | 'Solo') => button(row, label)?.getAttribute('aria-label')
    const name = (row: number) =>
      element.querySelectorAll('ol[aria-label="Tracks"] > .head')[row]?.querySelector<HTMLElement>('.head__name')
    const choose = (row: number) => name(row)?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    /** Each head, chosen or not, as it looks and as its name says. */
    const chosen = () =>
      Array.from(element.querySelectorAll('ol[aria-label="Tracks"] > .head'), (head) => ({
        lighter: head.hasAttribute('data-chosen'),
        current: head.querySelector('.head__name')?.getAttribute('aria-current') ?? undefined
      }))
    const nameHint = (row: number) => name(row)?.getAttribute('data-hint')
    const trackAt = (row: number) =>
      Id(element.querySelectorAll('ol[aria-label="Tracks"] > .head')[row]?.getAttribute('data-track') ?? '')
    const laneAt = (row: number) => element.querySelectorAll<HTMLElement>('.lanes > .lane')[row]
    /** What each lane shows, top to bottom: its clips, each where it starts and how long, in bars. */
    const lanes = () =>
      Array.from(element.querySelectorAll<HTMLElement>('.lanes > .lane'), (lane) => ({
        row: lane.style.getPropertyValue('--row'),
        colour: lane.style.getPropertyValue('--colour'),
        heard: !lane.hasAttribute('data-unheard'),
        clips: Array.from(lane.querySelectorAll<HTMLElement>('.clip'), (clip) => ({
          at: clip.style.getPropertyValue('--at'),
          length: clip.style.getPropertyValue('--length'),
          name: text(clip, '.clip__name'),
          hint: clip.getAttribute('data-hint')
        }))
      }))
    /** Where each chosen clip starts, in bars. */
    const chosenAt = () =>
      Array.from(element.querySelectorAll<HTMLElement>('.clip[data-chosen]'), (clip) =>
        clip.style.getPropertyValue('--at')
      )
    const lanesOf = () => element.querySelector<HTMLElement>('.lanes')
    /**
     * The pointer at `x`, `y`, as `type` says: over the lanes, laid out here as rows 64 pixels high and bars as wide,
     * from the window's top left.
     */
    const pointer = (type: string, target: Element | null | undefined, x = 0, y = 0, buttons = 1) => {
      lanesOf()?.style.setProperty('--row-h', '64px')
      lanesOf()?.style.setProperty('--bar-w', '64px')
      return target?.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, buttons, clientX: x, clientY: y })
      )
    }
    const pointerDown = (target: Element | null | undefined, x = 0, y = 0) => pointer('pointerdown', target, x, y)
    const clipOn = (row: number, at: string) =>
      Array.from(laneAt(row)?.querySelectorAll<HTMLElement>('.clip') ?? []).find(
        (clip) => clip.style.getPropertyValue('--at') === at
      )
    /** A press on the clip on row `row` starting at `at` bars, `x`, `y` from the lanes' top left. */
    const pressClip = (row: number, at: string, x = 0, y = 0) => pointerDown(clipOn(row, at), x, y)
    /** A press on the end of the clip on row `row` starting at `at` bars, `x`, `y` from the lanes' top left. */
    const pressEnd = (row: number, at: string, x = 0, y = 0) =>
      pointerDown(clipOn(row, at)?.querySelector('.clip__end'), x, y)
    /** The pointer holding a clip moved to `x`, `y`, or let go there. */
    const drag = (x: number, y: number) => pointer('pointermove', lanesOf(), x, y)
    const letGo = () => {
      lanesOf()?.releasePointerCapture(1)
      lanesOf()?.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }))
    }
    /** A press on the clip on row `row` starting at `at` bars, let go at once. */
    const clickClip = (row: number, at: string) => {
      pressClip(row, at)
      letGo()
    }
    const pressLane = (row: number) => pointerDown(laneAt(row))
    const key = (key: string) =>
      element.ownerDocument.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    /** What has the focus, by its text. */
    const focused = () => element.ownerDocument.activeElement?.textContent
    /** The track whose head the Arrangement was told last has the focus. */
    const held = () =>
      Option.flatMap(
        Option.fromUndefinedOr(
          log
            .entries()
            .flatMap((entry) =>
              entry._tag === 'Update' && ArrangementMessage.guards.Focused(entry.message) ? [entry.message.focused] : []
            )
            .at(-1)
        ),
        (focused) => Option.map(focused, ({ track }) => track)
      )
    return {
      ...frames,
      region,
      at,
      heads,
      none,
      add,
      addButton,
      press,
      listened,
      hint,
      named,
      choose,
      chosen,
      nameHint,
      name,
      trackAt,
      focused,
      held,
      laneAt,
      lanes,
      chosenAt,
      pressClip,
      pressEnd,
      clickClip,
      pressLane,
      drag,
      letGo,
      lanesOf,
      key
    }
  })

/** The panel on the page, reading `core`: its name and what its line says. */
const panelOf = (core: Core) =>
  Effect.gen(function* () {
    const element = yield* container
    yield* BrowserHost.mountEffect(Panel, {}, element).pipe(withCore(core))
    yield* until(() => element.querySelector('section') !== null)
    return () => {
      const panel = element.querySelector('section')
      return { name: panel?.getAttribute('aria-label'), line: panel?.querySelector('.panel__line')?.textContent }
    }
  })

/** The IDs of the tracks in the document. */
const tracksIn = (doc: Y.Doc) => Array.from(doc.getMap('tracks').keys(), (key) => Id(key))

/** What a clip on `track` says of itself. */
const clipHint = (track: string) =>
  `A clip on ${track}: drag to move it, onto another track too; double-click for its notes in the panel; Delete erases it`

describe('the Arrangement', () => {
  it.live("shows what a head's lines say, and the bars numbered along the ruler, their beats marked", () =>
    Effect.gen(function* () {
      const { region } = yield* drawn(yield* sessionCore())
      // Four beats a bar marked on the ruler; a bar of a project with no clip, and room past it.
      expect(['--beats', '--bars'].map((name) => region()?.style.getPropertyValue(name))).toEqual([
        '4',
        String(1 + roomBars)
      ])
      expect(region()?.querySelector('.arrangement__corner')?.textContent).toBe('Track nameIn / Pan · Vol')
      // Not laid out, the sheet has all its bars in sight.
      const bars = () => Array.from(region()?.querySelectorAll('.ruler__bar') ?? [], (bar) => bar.textContent)
      yield* until(() => bars().length === 1 + roomBars)
      expect([bars()[0], bars()[1], bars().at(-1)]).toEqual(['01.01.00', '02.01.00', '17.01.00'])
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

  it.live(
    "a lane a track, on its row: its clips from where they start and as long as they play, in its colour and named by it, the earliest first; dim while it isn't heard",
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const [bass, keys] = [addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
          renameTrack(doc, by, bass, 'Bass')
          renameTrack(doc, by, keys, 'Keys')
          addClip(doc, by, { track: bass, tick: Tick(2 * barTicks) })
          addClip(doc, by, { track: bass, tick: Tick(0) })
          const long = Option.getOrThrow(addClip(doc, by, { track: keys, tick: Tick(barTicks / 4) }))
          resizeClip(doc, by, long, 3 * barTicks)
        })
        const { lanes, press, trackAt } = yield* drawn(core)
        yield* until(() => lanes().length === 2)
        const clip = (name: string, at: string, length: string) => ({ name, at, length, hint: clipHint(name) })
        expect(lanes()).toEqual([
          {
            row: '0',
            colour: trackColours[0].colour,
            heard: true,
            clips: [clip('Bass', '0', '1'), clip('Bass', '2', '1')]
          },
          { row: '1', colour: trackColours[1].colour, heard: true, clips: [clip('Keys', '0.25', '3')] }
        ])
        press(1, 'Solo')
        yield* until(() => !lanes()[0].heard)
        expect(lanes()[1].heard).toBe(true)
        Context.get(core, DomainOps).renameTrack(trackAt(0), 'Bass line')
        yield* until(() => lanes()[0].clips[0].name === 'Bass line')
        expect(lanes()[0].clips.map(({ hint }) => hint)).toEqual([clipHint('Bass line'), clipHint('Bass line')])
      }).pipe(Effect.scoped)
  )

  it.live(
    "a double click on an empty place of a lane adds a clip there, a bar long from the bar's start, chosen: a step of undo",
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const bass = Option.getOrThrow(addTrack(doc, by))
          renameTrack(doc, by, bass, 'Bass')
          addClip(doc, by, { track: bass, tick: Tick(0) })
        })
        const { lanes, laneAt, chosenAt, clickClip } = yield* drawn(core)
        yield* until(() => lanes().length === 1)
        clickClip(0, '0')
        yield* until(() => chosenAt().length === 1)
        // Nothing is laid out here: the lane stands at the window's left, its bars as wide as given.
        laneAt(0)?.style.setProperty('--bar-w', '64px')
        laneAt(0)?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 3 * 64 + 50 }))
        yield* until(() => lanes()[0].clips.length === 2)
        expect(lanes()[0].clips[1]).toEqual({ name: 'Bass', at: '3', length: '1', hint: clipHint('Bass') })
        yield* until(() => chosenAt()[0] === '3')
        expect(chosenAt()).toEqual(['3'])
        expect(Context.get(core, DomainOps).undo()).toBe(true)
        yield* until(() => lanes()[0].clips.length === 1)
        expect(chosenAt()).toEqual([])
      }).pipe(Effect.scoped)
  )

  it.live(
    'a double click on a clip shows its notes in the panel, named by its track, whose head is lighter, and by where it starts; moved, onto another track too, the panel follows it; erased, it shows nothing, and undo shows it again',
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const [bass, keys] = [addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
          renameTrack(doc, by, bass, 'Bass')
          renameTrack(doc, by, keys, 'Keys')
          addClip(doc, by, { track: bass, tick: Tick(barTicks) })
        })
        const { lanes, chosen, chosenAt, clickClip, lanesOf, trackAt } = yield* drawn(core)
        const panel = yield* panelOf(core)
        const none = { lighter: false, current: undefined }
        const one = { lighter: true, current: 'true' }
        yield* until(() => lanes()[0]?.clips.length === 1)
        // Two clicks the lanes hold the pointer through: the double click is theirs.
        clickClip(0, '1')
        clickClip(0, '1')
        lanesOf()?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
        yield* until(() => panel().name === 'Bass')
        yield* until(() => chosen()[0]?.lighter === true)
        expect([panel(), chosen(), chosenAt()]).toEqual([
          { name: 'Bass', line: 'Bass|Notes · 02.01.00' },
          [one, none],
          ['1']
        ])
        const ops = Context.get(core, DomainOps)
        const [clip] = Context.get(core, AtomRegistry.AtomRegistry)
          .get(Context.get(core, ProjectSession).project.arrangementClips)
          .map(({ id }) => id)
        ops.moveClip(clip, { track: trackAt(1), tick: Tick(2 * barTicks + ticksPerQuarter) })
        yield* until(() => panel().name === 'Keys')
        yield* until(() => chosen()[1]?.lighter === true)
        expect([panel(), chosen()]).toEqual([{ name: 'Keys', line: 'Keys|Notes · 03.02.00' }, [none, one]])
        ops.eraseClips([clip])
        yield* until(() => panel().name === 'Nothing chosen')
        expect(chosen()).toEqual([none, none])
        expect(ops.undo()).toBe(true)
        yield* until(() => panel().name === 'Keys')
        expect(panel()).toEqual({ name: 'Keys', line: 'Keys|Notes · 03.02.00' })
      }).pipe(Effect.scoped)
  )

  it.live(
    'a press on a clip chooses it, framed, and on an empty place none; Delete or Backspace erases the chosen clip, a step of undo, which brings it back chosen',
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const [bass, keys] = [addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
          addClip(doc, by, { track: bass, tick: Tick(0) })
          addClip(doc, by, { track: bass, tick: Tick(2 * barTicks) })
          addClip(doc, by, { track: keys, tick: Tick(barTicks) })
        })
        const { lanes, chosenAt, clickClip, pressLane, key } = yield* drawn(core)
        const ats = () => lanes().map(({ clips }) => clips.map(({ at }) => at))
        const { undo, canUndo } = Context.get(core, DomainOps)
        const registry = Context.get(core, AtomRegistry.AtomRegistry)
        yield* until(() => lanes().length === 2)
        // Nothing chosen, nothing erased.
        key('Delete')
        expect(registry.get(canUndo)).toBe(false)

        clickClip(0, '2')
        yield* until(() => chosenAt().length === 1)
        expect(chosenAt()).toEqual(['2'])
        clickClip(1, '1')
        yield* until(() => chosenAt()[0] === '1')
        expect(chosenAt()).toEqual(['1'])
        pressLane(0)
        yield* until(() => chosenAt().length === 0)

        clickClip(0, '2')
        yield* until(() => chosenAt().length === 1)
        key('Delete')
        yield* until(() => ats()[0].length === 1)
        expect(ats()).toEqual([['0'], ['1']])
        expect(chosenAt()).toEqual([])
        expect(undo()).toBe(true)
        yield* until(() => chosenAt().length === 1)
        expect([ats(), chosenAt()]).toEqual([[['0', '2'], ['1']], ['2']])
        key('Backspace')
        yield* until(() => ats()[0].length === 1)
        expect(ats()).toEqual([['0'], ['1']])
      }).pipe(Effect.scoped)
  )

  it.live(
    'a clip held goes by beats onto the track under the pointer, the line telling where, and undo does nothing meanwhile; let go, it is there, a step of undo; a press let go where it was writes nothing',
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const [bass] = [addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
          renameTrack(doc, by, bass, 'Bass')
          addClip(doc, by, { track: bass, tick: Tick(0) })
        })
        const { lanes, chosenAt, pressClip, drag, letGo, lanesOf, trackAt } = yield* drawn(core)
        const ats = () => lanes().map(({ clips }) => clips.map(({ at }) => at))
        const held = () =>
          Array.from(lanesOf()?.querySelectorAll<HTMLElement>('.clip[data-held]') ?? [], ({ style }) =>
            style.getPropertyValue('--at')
          )
        const told = () => lanesOf()?.getAttribute('data-hint') ?? undefined
        const ops = Context.get(core, DomainOps)
        const registry = Context.get(core, AtomRegistry.AtomRegistry)
        yield* until(() => lanes().length === 2)
        // A step to undo, which the hold keeps from undo.
        ops.renameTrack(trackAt(1), 'Keys')
        yield* until(() => registry.get(ops.canUndo))
        // Half a bar in and half a row down: rows and bars are 64 pixels.
        pressClip(0, '0', 32, 32)
        yield* until(() => told() !== undefined)
        expect([told(), held(), chosenAt(), registry.get(ops.canUndo), ops.undo()]).toEqual([
          'To 01.01.00 on Bass',
          ['0'],
          ['0'],
          false,
          false
        ])
        // Down a row and nine beats and a quarter on: the nine.
        drag(32 + 2.3125 * 64, 96)
        yield* until(() => told() === 'To 03.02.00 on Keys')
        expect([ats(), held(), chosenAt()]).toEqual([[[], ['2.25']], ['2.25'], ['2.25']])
        // Past the start and above the first track: at the start, on it.
        drag(-500, -500)
        yield* until(() => told() === 'To 01.01.00 on Bass')
        expect(ats()).toEqual([['0'], []])
        drag(32 + 2.25 * 64, 96)
        yield* until(() => told() === 'To 03.02.00 on Keys')
        letGo()
        yield* until(() => told() === undefined)
        expect([ats(), held(), chosenAt()]).toEqual([[[], ['2.25']], [], ['2.25']])
        expect(ops.undo()).toBe(true)
        yield* until(() => ats()[0].length === 1)
        expect([ats(), chosenAt(), registry.get(ops.canRedo)]).toEqual([[['0'], []], ['0'], true])
        pressClip(0, '0', 32, 32)
        yield* until(() => told() === 'To 01.01.00 on Bass')
        // A sixteenth of a bar: under half a beat.
        drag(36, 32)
        letGo()
        yield* until(() => told() === undefined)
        expect([ats(), registry.get(ops.canRedo)]).toEqual([[['0'], []], true])
      }).pipe(Effect.scoped)
  )

  it.live(
    'a clip held by its end goes longer or shorter by beats where it is, the line telling how long and to where; let go, it is so long, a step of undo',
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const bass = Option.getOrThrow(addTrack(doc, by))
          addClip(doc, by, { track: bass, tick: Tick(barTicks) })
        })
        const { lanes, chosenAt, pressEnd, drag, letGo, lanesOf } = yield* drawn(core)
        const lengths = () => lanes().map(({ clips }) => clips.map(({ length }) => length))
        const heldBy = () => [
          lanesOf()?.querySelector('.clip')?.getAttribute('data-held'),
          lanesOf()?.getAttribute('data-held')
        ]
        const told = () => lanesOf()?.getAttribute('data-hint') ?? undefined
        const ops = Context.get(core, DomainOps)
        yield* until(() => lanes().length === 1)
        // By its end, a bar long from the second bar: rows and bars are 64 pixels.
        pressEnd(0, '1', 126, 32)
        yield* until(() => told() !== undefined)
        expect([told(), heldBy(), chosenAt()]).toEqual(['Length: 1 bar, to 03.01.00', ['end', 'end'], ['1']])
        // Down a row and six beats and a quarter on: six, on its own track.
        drag(126 + 1.5625 * 64, 96)
        yield* until(() => told() === 'Length: 2 bars 2 beats, to 04.03.00')
        expect(lengths()).toEqual([['2.5']])
        // Far back: a beat long.
        drag(-500, 32)
        yield* until(() => told() === 'Length: 1 beat, to 02.02.00')
        drag(126 + 0.25 * 64, 32)
        yield* until(() => told() === 'Length: 1 bar 1 beat, to 03.02.00')
        letGo()
        yield* until(() => told() === undefined)
        expect([lengths(), heldBy()]).toEqual([[['1.25']], [null, null]])
        expect(ops.undo()).toBe(true)
        yield* until(() => lengths()[0][0] === '1')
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

  it.live(
    "M mutes a track for everyone, a step of undo; S is this page's solo, which undo leaves; a track not heard dims",
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const [bass, keys] = [addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
          renameTrack(doc, by, bass, 'Bass')
          renameTrack(doc, by, keys, 'Keys')
        })
        const { listened, press, hint, named } = yield* drawn(core)
        const as = (mute: boolean, solo: boolean, heard: boolean) => ({ mute: `${mute}`, solo: `${solo}`, heard })
        yield* until(() => listened().length === 2)
        expect(listened()).toEqual([as(false, false, true), as(false, false, true)])
        expect([named(0, 'Mute'), named(1, 'Solo')]).toEqual(['Mute Bass', 'Solo Keys'])
        expect([hint(0, 'Mute'), hint(0, 'Solo')]).toEqual([
          'Mute: silence Bass for everyone in the project',
          'Solo: hear Bass alone, or with the other tracks in your solo. Only for you, the others hear the project'
        ])

        press(0, 'Mute')
        yield* until(() => listened()[0]?.mute === 'true')
        expect(listened()).toEqual([as(true, false, false), as(false, false, true)])
        expect(hint(0, 'Mute')).toBe('Bass is muted for everyone in the project: click to unmute it')

        press(1, 'Solo')
        yield* until(() => listened()[1]?.solo === 'true')
        expect(hint(1, 'Solo')).toBe(
          'In your solo: you hear Keys and the other tracks in it. Only for you; click to take it out'
        )
        // In solo, a muted track is heard.
        press(0, 'Solo')
        yield* until(() => listened()[0]?.solo === 'true')
        expect(listened()).toEqual([as(true, true, true), as(false, true, true)])

        const { undo } = Context.get(core, DomainOps)
        expect(undo()).toBe(true)
        yield* until(() => listened()[0]?.mute === 'false')
        expect(listened()).toEqual([as(false, true, true), as(false, true, true)])
        expect(undo()).toBe(false)

        press(1, 'Solo')
        yield* until(() => listened()[1]?.solo === 'false')
        expect(listened()).toEqual([as(false, true, true), as(false, false, false)])
      }).pipe(Effect.scoped)
  )

  it.live(
    "a click on a track's name chooses it on this page, its head lighter, the panel naming it; + Track chooses the track it adds; undo leaves the choice, and a track gone is chosen no more",
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const [bass, keys] = [addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
          renameTrack(doc, by, bass, 'Bass')
          renameTrack(doc, by, keys, 'Keys')
        })
        const { chosen, choose, nameHint, add } = yield* drawn(core)
        const panel = yield* panelOf(core)
        const none = { lighter: false, current: undefined }
        const one = { lighter: true, current: 'true' }
        yield* until(() => chosen().length === 2)
        expect(chosen()).toEqual([none, none])
        expect(panel()).toEqual({ name: 'Nothing chosen', line: 'Nothing chosen' })
        expect(nameHint(0)).toBe('Bass: click to show it in the panel, double-click to rename; right-click for more')

        // The heads and the panel are drawn apart: each is waited for.
        choose(1)
        yield* until(() => chosen()[1]?.lighter === true)
        expect(chosen()).toEqual([none, one])
        yield* until(() => panel().name === 'Keys')
        expect(panel()).toEqual({ name: 'Keys', line: 'Keys|Devices' })
        choose(0)
        yield* until(() => panel().name === 'Bass')
        yield* until(() => chosen()[0]?.lighter === true)
        expect(chosen()).toEqual([one, none])
        const { undo, redo } = Context.get(core, DomainOps)
        expect(undo()).toBe(false)

        add()
        yield* until(() => panel().name === 'Synth')
        yield* until(() => chosen()[2]?.lighter === true)
        expect(chosen()).toEqual([none, none, one])
        // Undo takes the track away, not the choice: it is back with the track.
        expect(undo()).toBe(true)
        yield* until(() => panel().name === 'Nothing chosen')
        yield* until(() => chosen().length === 2)
        expect(chosen()).toEqual([none, none])
        expect(redo()).toBe(true)
        yield* until(() => panel().name === 'Synth')
        yield* until(() => chosen()[2]?.lighter === true)
        expect(chosen()).toEqual([none, none, one])
      }).pipe(Effect.scoped)
  )

  it.live(
    'a head taken away with the focus in it hands it on: to the head now in its place, else the one above, else + Track; a focus gone elsewhere stays',
    () =>
      Effect.gen(function* () {
        const core = yield* sessionCore((doc, by) => {
          const [bass, keys, pads] = [addTrack(doc, by), addTrack(doc, by), addTrack(doc, by)].map(Option.getOrThrow)
          renameTrack(doc, by, bass, 'Bass')
          renameTrack(doc, by, keys, 'Keys')
          renameTrack(doc, by, pads, 'Pads')
        })
        const { heads, name, trackAt, focused, held, addButton } = yield* drawn(core)
        yield* until(() => heads().length === 3)
        const [bass, keys, pads] = [trackAt(0), trackAt(1), trackAt(2)]
        const ops = Context.get(core, DomainOps)
        name(1)?.focus()
        yield* until(() => Option.contains(held(), keys))
        ops.deleteTrack(keys)
        yield* until(() => focused() === '02 Pads')
        ops.deleteTrack(pads)
        yield* until(() => focused() === '01 Bass')
        ops.deleteTrack(bass)
        yield* until(() => focused() === 'Track')

        // Back, and gone again as the focus goes elsewhere, as a menu opened by a right click gives it back: it stays.
        expect([ops.undo(), ops.undo()]).toEqual([true, true])
        yield* until(() => heads().length === 2)
        name(1)?.focus()
        yield* until(() => Option.contains(held(), pads))
        addButton()?.focus()
        ops.deleteTrack(pads)
        yield* until(() => Option.isNone(held()))
        expect(focused()).toBe('Track')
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

interface Drawing {
  readonly place?: Place
  readonly focused?: Option.Option<Holder>
  /** Where the arrangement ends, in bars. */
  readonly end?: number
  readonly reach?: number
}

/**
 * What the sheet draws of six tracks, the third and the fourth in sight, and of the bars from 16 up to 48: its heads and
 * lanes, by their key and props; how long it is, in bars, and the bars its ruler numbers. The sheet opened at `place`,
 * the arrangement ending at `end`, its sight reaching `reach`; the focus in the head `focused`.
 */
const sheetDrawn = ({ place = { down: 1.5, across: 20 }, focused = Option.none(), end = 1, reach = 0 }: Drawing = {}) =>
  Effect.map(HtmlScene.make(ArrangementNoDeps, {}), (s) => {
    s.shared(TrackIdsShared, ids(6))
      .shared(ScrolledToShared, place)
      .shared(EndShared, end)
      .shared(ChosenClipShared, Option.none())
      .shared(HeldShared, Option.none())
      .given({ sight: { rows: { from: 2, to: Option.some(4) }, bars: drawnBars, reach }, focused })
      .expectMount(SheetScroll({ place }).pipe(Mount.map((event) => ArrangementMessage.Scrolled({ event }))))
      .expectMount(HeadFocus().pipe(Mount.map((focused) => ArrangementMessage.Focused({ focused }))))
      .expectMount(LanePointer().pipe(Mount.map((event) => ArrangementMessage.Pointed({ event }))))
      .expectMount(DrawPlayhead())
    const drawn = (component: typeof Head | typeof Lane) =>
      Scene.children(s.view, component).map(({ key, props }) => ({ key, props }))
    const style = Locator.get(s.root, Locator.className('arrangement')).attrs?.style ?? ''
    return {
      heads: drawn(Head),
      lanes: drawn(Lane),
      length: Number(/--bars:([^;]+)/.exec(style)?.[1]),
      ruled: Locator.all(s.root, Locator.className('ruler__bar')).map(Locator.textOf)
    }
  })

const drawnBars = { from: 16, to: Option.some(48) }

/** A head drawn on its row, of `of` tracks. */
const drawnRow = (of: number) => (row: number) => ({ key: `track-${row}`, props: { track: `track-${row}`, row, of } })

describe('the sheet', () => {
  it.effect('draws as many tracks as are in sight, keeps the place once it stands in the view', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(ArrangementNoDeps, {})
      const sight = { rows: { from: 7, to: Option.some(18) }, bars: { from: 16, to: Option.some(64) }, reach: 40 }
      s.shared(TrackIdsShared, ids(500))
        .shared(ScrolledToShared, { down: 0, across: 0 })
        .shared(EndShared, 1)
        .send(scrolled(SheetEvent.Sighted({ sight })))
      expect(s.model.sight).toEqual(sight)
      s.send(scrolled(SheetEvent.Stood({ place: { down: 10.25, across: 30.5 } })))
        .expectExact(ScrollTo.make({ down: 10.25, across: 30.5 }))
        .resolve(ScrollTo, Component.noop)
        .send(ArrangementMessage.Focused({ focused: Option.some({ track: Id('track-2'), row: 2 }) }))
      expect(s.model.focused).toEqual(Option.some({ track: Id('track-2'), row: 2 }))
    })
  )

  it.effect(
    'Delete or Backspace erases the chosen clip: not in text or a menu, not held down, not with another key',
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(ArrangementNoDeps, {})
        const place = { down: 0, across: 0 }
        const clip = Id('clip')
        s.shared(TrackIdsShared, ids(1))
          .shared(ScrolledToShared, place)
          .shared(EndShared, 1)
          .shared(ChosenClipShared, Option.some(clip))
          .shared(HeldShared, Option.none())
          .expectMount(SheetScroll({ place }).pipe(Mount.map((event) => ArrangementMessage.Scrolled({ event }))))
          .expectMount(HeadFocus().pipe(Mount.map((focused) => ArrangementMessage.Focused({ focused }))))
          .expectMount(LanePointer().pipe(Mount.map((event) => ArrangementMessage.Pointed({ event }))))
          .expectMount(DrawPlayhead())
        ;['Delete', 'Backspace'].forEach((key) => {
          s.fireDocument('keydown', { key })
            .expectDefaultPrevented()
            .expectExact(EraseClip.make({ clip }))
            .resolve(EraseClip, Component.noop)
        })
        ;[
          { editable: true },
          { modal: true },
          { repeat: true },
          { shift: true },
          { meta: true },
          { alt: true }
        ].forEach((press) => {
          s.fireDocument('keydown', { key: 'Delete', ...press }).expectIgnored()
        })
        // Nothing chosen, nothing erased.
        s.shared(ChosenClipShared, Option.none()).fireDocument('keydown', { key: 'Delete' }).expectHandled()
      }).pipe(Effect.scoped)
  )

  it.effect(
    'opens where the view has it; a head and a lane each row in sight, the head with its row among all, the lane with the bars drawn',
    () =>
      Effect.gen(function* () {
        const { heads, lanes } = yield* sheetDrawn()
        expect(heads).toEqual([2, 3].map(drawnRow(6)))
        expect(lanes).toEqual(
          [2, 3].map((row) => ({ key: `track-${row}`, props: { track: `track-${row}`, row, bars: drawnBars } }))
        )
      })
  )

  it.effect(
    'as long as the arrangement and sixteen bars past its end, never shorter than its sight reaches; the ruler numbers the bars drawn',
    () =>
      Effect.gen(function* () {
        const drawn = yield* Effect.forEach([{ end: 1 }, { end: 40 }, { end: 1, reach: 60 }], sheetDrawn)
        expect(drawn.map(({ length }) => length)).toEqual([17, 56, 60])
        const { ruled } = drawn[0]
        expect([ruled.length, ruled[0], ruled.at(-1)]).toEqual([32, '17.01.00', '48.01.00'])
      })
  )

  it.effect(
    'the head with the focus is drawn out of sight too, in its row now, and those by it; with its track gone, those by its row',
    () =>
      Effect.gen(function* () {
        const drawn = yield* Effect.forEach(
          [
            { track: Id('track-5'), row: 5 },
            // Moved up since it was told.
            { track: Id('track-0'), row: 1 },
            { track: Id('gone'), row: 5 }
          ],
          (focused) =>
            Effect.map(
              sheetDrawn({ place: { down: 2, across: 0 }, focused: Option.some(focused) }),
              ({ heads }) => heads
            )
        )
        expect(drawn).toEqual(
          [
            [2, 3, 4, 5],
            [0, 1, 2, 3],
            [2, 3, 4, 5]
          ].map((rows) => rows.map(drawnRow(6)))
        )
      })
  )
})

describe('lengthText', () => {
  it('a length as bars and beats: the beats it reaches into, from the one it starts in', () => {
    const beat = ticksPerQuarter
    expect([
      lengthText(0, beat),
      lengthText(barTicks, 6 * beat),
      lengthText(0, 2 * barTicks),
      lengthText(barTicks + beat / 3, (2 * beat) / 3),
      lengthText(beat / 2, beat),
      lengthText(barTicks, beat / 3)
    ]).toEqual(['1 beat', '1 bar 2 beats', '2 bars', '1 beat', '2 beats', '1 beat'])
  })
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
