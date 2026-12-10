import { describe, expect, it } from '@effect/vitest'
import { Tick, ticksPerQuarter } from '@escapement/engine-description'
import {
  addClip,
  addTrack,
  barTicks,
  deleteTrack,
  eraseClips,
  Id,
  latestEnd,
  moveClip,
  newWriter,
  resizeClip,
  readProject,
  renameTrack
} from '@escapement/model'
import { Context, Effect, Exit, Option, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { ClipHolds, type Grabbed, heldAt, nudgedTo } from '../../src/services/clip-holds'
import { DomainOps } from '../../src/services/domain-ops'
import { type HeldClip, type HeldTo, heldOver, ProjectView } from '../../src/services/project-view'
import { ProjectSession } from '../../src/services/session'
import { sessionCore } from '../core'

describe('heldAt', () => {
  const [a, b, c] = [Id('a'), Id('b'), Id('c')]
  const beat = ticksPerQuarter
  /** Whole, a bar long from the second bar, grabbed half a row down, in the middle of the bar. */
  const grabbed: Grabbed = { by: 'whole', from: Tick(barTicks), length: barTicks, grab: { row: 0.5, bar: 1.5 } }
  const at = (row: number, bar: number, from = grabbed) => heldAt([a, b, c], from, { row, bar })
  const whole = (track: Id, tick: number) => Option.some<HeldTo>({ by: 'whole', track, tick })
  const ending = (end: number) => Option.some<HeldTo>({ by: 'end', end })

  it('whole, onto the track under the pointer, the first above them and the last below; none with no track', () => {
    expect([at(0, 1.5), at(1.99, 1.5), at(2, 1.5), at(-3, 1.5), at(7, 1.5)]).toEqual(
      [a, b, c, a, c].map((track) => whole(track, barTicks))
    )
    expect(heldAt([], grabbed, { row: 0, bar: 0 })).toEqual(Option.none())
  })

  it('whole, on a beat, as many whole beats on from its own as the pointer went, alike either way; not before the start', () => {
    // A beat and a half on, half a beat each way, under half each way, far back.
    expect([1.875, 1.625, 1.375, 1.6, 1.4, -100].map((bar) => at(0.5, bar))).toEqual(
      [barTicks + 2 * beat, barTicks + beat, barTicks - beat, barTicks, barTicks, 0].map((tick) => whole(a, tick))
    )
    // Off a beat, from the nearest.
    expect(at(0.5, 1.75, { ...grabbed, from: Tick(barTicks + beat / 3) })).toEqual(whole(a, barTicks + beat))
  })

  it('by its end, its end on a beat, as many whole beats on from its own as the pointer went, alike either way', () => {
    const end: Grabbed = { ...grabbed, by: 'end' }
    expect([1.875, 1.125, 1.6].map((bar) => at(2.5, bar, end))).toEqual(
      [2 * barTicks + 2 * beat, 2 * barTicks - 2 * beat, 2 * barTicks].map(ending)
    )
    // An end off a beat, from the nearest.
    expect(at(2.5, 1.75, { ...end, length: barTicks + beat / 3 })).toEqual(ending(2 * barTicks + beat))
  })
})

describe('nudgedTo', () => {
  const [a, b, c, clip] = [Id('a'), Id('b'), Id('c'), Id('clip')]
  const beat = ticksPerQuarter
  /** Shown held whole on `b`, a bar long from the second bar. */
  const shown: HeldClip = { clip, by: 'whole', track: b, tick: Tick(barTicks), length: barTicks }
  const nudge = (way: 'left' | 'right' | 'up' | 'down', from = shown) => nudgedTo([a, b, c], from, { by: 'whole', way })
  const ending = (way: 'left' | 'right', from = shown) => nudgedTo([a, b, c], from, { by: 'end', way })

  it('whole, a beat either way, on a beat, not before the start; the end of time is kept as it is shown', () => {
    expect([nudge('left'), nudge('right'), nudge('left', { ...shown, tick: Tick(0) })]).toEqual([
      { by: 'whole', track: b, tick: barTicks - beat },
      { by: 'whole', track: b, tick: barTicks + beat },
      { by: 'whole', track: b, tick: 0 }
    ])
    // Off a beat, from the nearest, as the pointer takes it.
    expect(nudge('right', { ...shown, tick: Tick(barTicks + beat / 3) })).toEqual({
      by: 'whole',
      track: b,
      tick: barTicks + beat
    })
  })

  it('whole, onto the track above or below, where it starts; past the first or the last, on its own', () => {
    const at = (track: Id) => ({ ...shown, track })
    expect([nudge('up'), nudge('down'), nudge('up', at(a)), nudge('down', at(c))]).toEqual(
      [a, c, a, c].map((track) => ({ by: 'whole', track, tick: barTicks }))
    )
    // A track gone: where it is.
    expect(nudge('down', at(Id('gone')))).toEqual({ by: 'whole', track: Id('gone'), tick: barTicks })
  })

  it('by its end, the end a beat either way, on a beat', () => {
    expect([ending('left'), ending('right'), ending('right', { ...shown, length: barTicks + beat / 3 })]).toEqual([
      { by: 'end', end: 2 * barTicks - beat },
      { by: 'end', end: 2 * barTicks + beat },
      { by: 'end', end: 2 * barTicks + beat }
    ])
  })
})

describe('heldOver', () => {
  const [a, b, clip] = [Id('a'), Id('b'), Id('c')]
  const beat = ticksPerQuarter
  /** A bar long on `a` from the second bar, as the document has it. */
  const live = { track: a, tick: Tick(barTicks), length: barTicks }

  it('held whole, onto the track and from the tick asked, as long as the clip is now; kept in time', () => {
    expect(heldOver(clip, { by: 'whole', track: b, tick: 3 * barTicks }, { ...live, length: 2 * barTicks })).toEqual({
      clip,
      by: 'whole',
      track: b,
      tick: 3 * barTicks,
      length: 2 * barTicks
    })
    expect(heldOver(clip, { by: 'whole', track: b, tick: latestEnd }, live).tick).toBe(
      Math.floor((latestEnd - barTicks) / beat) * beat
    )
  })

  it("by its end, where the clip is now, up to the end asked: a beat past its start's beat at least, kept in time", () => {
    const length = (end: number, from = live) => heldOver(clip, { by: 'end', end }, from).length
    expect(heldOver(clip, { by: 'end', end: 3 * barTicks }, live)).toEqual({
      clip,
      by: 'end',
      track: a,
      tick: barTicks,
      length: 2 * barTicks
    })
    expect([length(0), length(2 * latestEnd)]).toEqual([beat, Math.floor(latestEnd / beat) * beat - barTicks])
    // A start off a beat: to the beat after it at the least; past the last beat in time, to the end of time.
    expect([
      length(0, { ...live, tick: Tick(barTicks + beat / 3) }),
      length(0, { ...live, tick: Tick(latestEnd - 100) })
    ]).toEqual([beat - beat / 3, 100])
  })
})

/** Another client. */
const elsewhere = newWriter('elsewhere')

/**
 * A project with Bass and Keys, a clip a bar long at Bass's start and another at its third bar, as another client made
 * it; and the page's hold, its view and its edits, a step of them to undo: Keys named so.
 */
const holding = Effect.gen(function* () {
  const core = yield* sessionCore((doc, by) => {
    const bass = Option.getOrThrow(addTrack(doc, by))
    addTrack(doc, by)
    renameTrack(doc, by, bass, 'Bass')
    addClip(doc, by, { track: bass, tick: Tick(0) })
    addClip(doc, by, { track: bass, tick: Tick(2 * barTicks) })
  })
  const { doc } = Context.get(core, ProjectSession)
  const view = Context.get(core, ProjectView)
  const ops = Context.get(core, DomainOps)
  const registry = Context.get(core, AtomRegistry.AtomRegistry)
  const [bass, keys] = readProject(doc).value.tracks.map(({ id }) => id)
  const [first, second] = readProject(doc).value.clips.toSorted((one, other) => one.tick - other.tick)
  ops.renameTrack(keys, 'Keys')
  /** Where each clip is in the document, by its track and tick, the earliest first. */
  const placed = () =>
    readProject(doc)
      .value.clips.map(({ id, track, tick }) => ({ id, track, tick }))
      .toSorted((one, other) => one.tick - other.tick)
  return {
    core,
    doc,
    ops,
    bass,
    keys,
    first: first.id,
    second: second.id,
    placed,
    held: () => registry.get(view.heldClip),
    /** How long the clip plays, as the document has it. */
    lengthOf: (clip: Id) =>
      Option.map(registry.get(Context.get(core, ProjectSession).project.arrangementClip(clip)), ({ length }) => length),
    chosen: () => registry.get(view.chosenClip),
    canUndo: () => registry.get(ops.canUndo)
  }
})

describe('a clip hold', () => {
  it.effect(
    'a grab chooses the clip and holds it where it is, an action that undo waits for; a drag holds it where the pointer takes it, the document as it was; let go, it is written there, one step',
    () =>
      Effect.gen(function* () {
        const { core, ops, bass, keys, first, second, placed, held, chosen, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        const before = placed()
        yield* hold.grab(first, 'whole', { row: 0.5, bar: 0.5 })
        expect([chosen(), held(), canUndo(), ops.undo()]).toEqual([
          Option.some(first),
          Option.some({ clip: first, by: 'whole', track: bass, tick: 0, length: barTicks }),
          false,
          false
        ])
        yield* hold.drag({ row: 1.5, bar: 2.75 })
        expect([held(), placed()]).toEqual([
          Option.some({ clip: first, by: 'whole', track: keys, tick: 2.25 * barTicks, length: barTicks }),
          before
        ])
        yield* hold.letGo
        expect([held(), canUndo()]).toEqual([Option.none(), true])
        expect(placed()).toEqual([
          { id: second, track: bass, tick: 2 * barTicks },
          { id: first, track: keys, tick: 2.25 * barTicks }
        ])
        // Let go again: nothing held, nothing written.
        yield* hold.letGo
        expect(ops.undo()).toBe(true)
        expect(placed()).toEqual(before)
        expect(chosen()).toEqual(Option.some(first))
      }).pipe(Effect.scoped)
  )

  it.effect(
    'held by its end, it goes longer or shorter by beats where it is, the document as it was; let go, its length is written, one step; a press on it alone writes nothing',
    () =>
      Effect.gen(function* () {
        const { core, ops, bass, first, second, held, lengthOf, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.grab(first, 'end', { row: 0.5, bar: 0.95 })
        expect(held()).toEqual(Option.some({ clip: first, by: 'end', track: bass, tick: 0, length: barTicks }))
        // Down a track and two beats on: only the end goes.
        yield* hold.drag({ row: 1.5, bar: 1.45 })
        expect([held(), lengthOf(first)]).toEqual([
          Option.some({ clip: first, by: 'end', track: bass, tick: 0, length: barTicks + barTicks / 2 }),
          Option.some(barTicks)
        ])
        yield* hold.letGo
        expect([held(), lengthOf(first), canUndo()]).toEqual([
          Option.none(),
          Option.some(barTicks + barTicks / 2),
          true
        ])
        expect(ops.undo()).toBe(true)
        expect(lengthOf(first)).toEqual(Option.some(barTicks))
        yield* hold.grab(second, 'end', { row: 0.5, bar: 2.95 })
        yield* hold.letGo
        // Only the name is left to undo: nothing was written.
        expect([canUndo(), ops.undo(), canUndo()]).toEqual([true, true, false])
      }).pipe(Effect.scoped)
  )

  it.effect(
    'held, a clip is where the document has it now: moved elsewhere while held by its end, it still ends where the pointer asks; resized elsewhere while held whole, it is as long',
    () =>
      Effect.gen(function* () {
        const { core, doc, bass, keys, first, held, lengthOf } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.grab(first, 'end', { row: 0.5, bar: 0.95 })
        yield* hold.drag({ row: 0.5, bar: 1.45 })
        moveClip(doc, elsewhere, first, { track: keys, tick: Tick(barTicks / 2) })
        expect(held()).toEqual(
          Option.some({ clip: first, by: 'end', track: keys, tick: barTicks / 2, length: barTicks })
        )
        yield* hold.letGo
        expect(lengthOf(first)).toEqual(Option.some(barTicks))
        yield* hold.grab(first, 'whole', { row: 1.5, bar: 0.75 })
        yield* hold.drag({ row: 0.5, bar: 1.75 })
        resizeClip(doc, elsewhere, first, 2 * barTicks)
        expect(held()).toEqual(
          Option.some({ clip: first, by: 'whole', track: bass, tick: 1.5 * barTicks, length: 2 * barTicks })
        )
        yield* hold.letGo
        expect(lengthOf(first)).toEqual(Option.some(2 * barTicks))
      }).pipe(Effect.scoped)
  )

  it.effect(
    'a grab while a clip is held lets go of it first, written; a clip not live is chosen, not held, and no action opens',
    () =>
      Effect.gen(function* () {
        const { core, bass, keys, first, second, placed, held, chosen, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.grab(first, 'whole', { row: 0.5, bar: 0.5 })
        yield* hold.drag({ row: 1.5, bar: 0.5 })
        yield* hold.grab(second, 'whole', { row: 0.5, bar: 2.5 })
        expect([held(), chosen(), placed()]).toEqual([
          Option.some({ clip: second, by: 'whole', track: bass, tick: 2 * barTicks, length: barTicks }),
          Option.some(second),
          [
            { id: first, track: keys, tick: 0 },
            { id: second, track: bass, tick: 2 * barTicks }
          ]
        ])
        yield* hold.letGo
        yield* hold.grab(Id('nobody'), 'whole', { row: 0.5, bar: 0.5 })
        expect([held(), chosen(), canUndo()]).toEqual([Option.none(), Option.none(), true])
      }).pipe(Effect.scoped)
  )

  it.effect(
    'a press let go where it was writes nothing, what another wrote meanwhile staying; nor a drag back to it',
    () =>
      Effect.gen(function* () {
        const { core, doc, ops, bass, keys, first, second, placed, held, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.grab(first, 'whole', { row: 0.5, bar: 0.5 })
        moveClip(doc, elsewhere, first, { track: keys, tick: Tick(4 * barTicks) })
        yield* hold.letGo
        expect(placed()).toEqual([
          { id: second, track: bass, tick: 2 * barTicks },
          { id: first, track: keys, tick: 4 * barTicks }
        ])
        yield* hold.grab(second, 'whole', { row: 0.5, bar: 2.5 })
        yield* hold.drag({ row: 1.5, bar: 5.5 })
        yield* hold.drag({ row: 0.5, bar: 2.5 })
        yield* hold.letGo
        expect(held()).toEqual(Option.none())
        // Only the name is left to undo: nothing was written.
        expect([canUndo(), ops.undo(), canUndo()]).toEqual([true, true, false])
      }).pipe(Effect.scoped)
  )

  it.effect("one clip held on the page: another hold's grab lets go of it, written, and its let go is no more", () =>
    Effect.gen(function* () {
      const { core, bass, keys, first, second, placed, held } = yield* holding
      const [one, other] = [yield* Context.get(core, ClipHolds).hold, yield* Context.get(core, ClipHolds).hold]
      yield* one.grab(first, 'whole', { row: 0.5, bar: 0.5 })
      yield* one.drag({ row: 1.5, bar: 0.5 })
      yield* other.grab(second, 'whole', { row: 0.5, bar: 2.5 })
      yield* one.drag({ row: 1.5, bar: 5.5 })
      yield* one.letGo
      expect(held()).toEqual(
        Option.some({ clip: second, by: 'whole', track: bass, tick: 2 * barTicks, length: barTicks })
      )
      yield* other.drag({ row: 1.5, bar: 3.5 })
      yield* other.letGo
      expect(placed()).toEqual([
        { id: first, track: keys, tick: 0 },
        { id: second, track: keys, tick: 3 * barTicks }
      ])
    }).pipe(Effect.scoped)
  )

  it.effect(
    'erased elsewhere, or its track deleted, a clip is held no more: let go, nothing is written, and the action ends',
    () =>
      Effect.gen(function* () {
        const { core, doc, ops, keys, first, second, placed, held, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.grab(first, 'whole', { row: 0.5, bar: 0.5 })
        eraseClips(doc, elsewhere, [first])
        expect(held()).toEqual(Option.none())
        yield* hold.letGo
        expect([canUndo(), placed().map(({ id }) => id)]).toEqual([true, [second]])
        yield* hold.grab(second, 'whole', { row: 0.5, bar: 2.5 })
        yield* hold.drag({ row: 1.5, bar: 2.5 })
        deleteTrack(doc, elsewhere, keys)
        expect(held()).toEqual(Option.none())
        yield* hold.letGo
        // Only the name is left to undo: nothing was written.
        expect([canUndo(), ops.undo(), canUndo()]).toEqual([true, true, false])
      }).pipe(Effect.scoped)
  )

  it.effect(
    'a key holds the clip as a grab does, and takes it a step from where it is held each time, the document as it was; let go, it is written there, one step',
    () =>
      Effect.gen(function* () {
        const { core, ops, bass, keys, first, second, placed, held, chosen, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        const before = placed()
        yield* hold.nudge(first, { by: 'whole', way: 'right' })
        expect([chosen(), held(), canUndo(), ops.undo(), placed()]).toEqual([
          Option.some(first),
          Option.some({ clip: first, by: 'whole', track: bass, tick: ticksPerQuarter, length: barTicks }),
          false,
          false,
          before
        ])
        // Back past the start and on again: it goes at once. Then down onto Keys, past it, and a pointer's drag.
        yield* hold.nudge(first, { by: 'whole', way: 'left' })
        yield* hold.nudge(first, { by: 'whole', way: 'left' })
        yield* hold.nudge(first, { by: 'whole', way: 'right' })
        yield* hold.nudge(first, { by: 'whole', way: 'down' })
        yield* hold.nudge(first, { by: 'whole', way: 'down' })
        yield* hold.drag({ row: 0.5, bar: 3.5 })
        expect(held()).toEqual(
          Option.some({ clip: first, by: 'whole', track: keys, tick: ticksPerQuarter, length: barTicks })
        )
        yield* hold.letGo
        expect([held(), placed()]).toEqual([
          Option.none(),
          [
            { id: first, track: keys, tick: ticksPerQuarter },
            { id: second, track: bass, tick: 2 * barTicks }
          ]
        ])
        expect([ops.undo(), placed()]).toEqual([true, before])
      }).pipe(Effect.scoped)
  )

  it.effect(
    'a key by the end lets go of the clip held whole first, written, and holds it by its end; a key on another clip lets go of this one; one back where it was writes nothing',
    () =>
      Effect.gen(function* () {
        const { core, ops, bass, first, second, placed, held, lengthOf, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.nudge(first, { by: 'whole', way: 'right' })
        yield* hold.nudge(first, { by: 'end', way: 'right' })
        expect([placed()[0], held()]).toEqual([
          { id: first, track: bass, tick: ticksPerQuarter },
          Option.some({
            clip: first,
            by: 'end',
            track: bass,
            tick: ticksPerQuarter,
            length: barTicks + ticksPerQuarter
          })
        ])
        yield* hold.nudge(second, { by: 'end', way: 'left' })
        expect([lengthOf(first), held()]).toEqual([
          Option.some(barTicks + ticksPerQuarter),
          Option.some({ clip: second, by: 'end', track: bass, tick: 2 * barTicks, length: barTicks - ticksPerQuarter })
        ])
        yield* hold.nudge(second, { by: 'end', way: 'right' })
        yield* hold.letGo
        expect(lengthOf(second)).toEqual(Option.some(barTicks))
        // The move and the length: the name is left.
        expect([ops.undo(), ops.undo(), canUndo()]).toEqual([true, true, true])
        expect([placed()[0], lengthOf(first)]).toEqual([{ id: first, track: bass, tick: 0 }, Option.some(barTicks)])
        // A clip not live is chosen, not held.
        yield* hold.nudge(Id('nobody'), { by: 'whole', way: 'right' })
        expect(held()).toEqual(Option.none())
      }).pipe(Effect.scoped)
  )

  it.effect(
    'as its scope closes, it lets go of the clip it holds, writing nothing, and the action ends; gone, it grabs nothing',
    () =>
      Effect.gen(function* () {
        const { core, first, placed, held, canUndo } = yield* holding
        const before = placed()
        const scope = yield* Scope.make()
        const hold = yield* Scope.provide(Context.get(core, ClipHolds).hold, scope)
        yield* hold.grab(first, 'whole', { row: 0.5, bar: 0.5 })
        yield* hold.drag({ row: 1.5, bar: 3.5 })
        yield* Scope.close(scope, Exit.void)
        expect([held(), placed(), canUndo()]).toEqual([Option.none(), before, true])
        yield* hold.grab(first, 'whole', { row: 0.5, bar: 0.5 })
        yield* hold.drag({ row: 1.5, bar: 1.5 })
        yield* hold.letGo
        expect([held(), placed(), canUndo()]).toEqual([Option.none(), before, true])
      }).pipe(Effect.scoped)
  )
})
