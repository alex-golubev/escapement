import { describe, expect, it } from '@effect/vitest'
import { lastTick, Tick, ticksPerQuarter } from '@escapement/engine-description'
import {
  addClip,
  addTrack,
  barTicks,
  deleteTrack,
  eraseClips,
  Id,
  moveClip,
  newWriter,
  readProject,
  renameTrack
} from '@escapement/model'
import { Context, Effect, Exit, Option, Scope } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { ClipHolds, heldAt } from '../../src/services/clip-holds'
import { DomainOps } from '../../src/services/domain-ops'
import { ProjectView } from '../../src/services/project-view'
import { ProjectSession } from '../../src/services/session'
import { sessionCore } from '../core'

describe('heldAt', () => {
  const [a, b, c] = [Id('a'), Id('b'), Id('c')]
  /** A bar long from the second bar, grabbed half a row down, in the middle of the bar. */
  const grabbed = { from: Tick(barTicks), length: barTicks, grab: { row: 0.5, bar: 1.5 } }
  const at = (row: number, bar: number) => heldAt([a, b, c], grabbed, { row, bar })
  const trackAt = (row: number) => Option.map(at(row, 1.5), ({ track }) => track)
  const tickAt = (bar: number) => Option.map(at(0.5, bar), ({ tick }) => tick)

  it('onto the track under the pointer, the first above them and the last below; none with no track', () => {
    expect([trackAt(0), trackAt(1.99), trackAt(2), trackAt(-3), trackAt(7)]).toEqual([a, b, c, a, c].map(Option.some))
    expect(heldAt([], grabbed, { row: 0, bar: 0 })).toEqual(Option.none())
  })

  it('on a beat, as many whole beats on from its own as the pointer went, alike either way; kept in time', () => {
    // A beat and a half on, half a beat each way, under half each way.
    expect([1.875, 1.625, 1.375, 1.6, 1.4].map(tickAt)).toEqual(
      [barTicks + barTicks / 2, barTicks + barTicks / 4, barTicks - barTicks / 4, barTicks, barTicks].map(Option.some)
    )
    expect([tickAt(-100), tickAt(2e6)]).toEqual(
      [0, Math.floor((lastTick + 1 - barTicks) / ticksPerQuarter) * ticksPerQuarter].map(Option.some)
    )
    // Off a beat, on the nearest.
    const off = { ...grabbed, from: Tick(barTicks + ticksPerQuarter / 3) }
    expect(Option.map(heldAt([a], off, { row: 0, bar: 1.75 }), ({ tick }) => tick)).toEqual(
      Option.some(barTicks + ticksPerQuarter)
    )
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
        yield* hold.grab(first, { row: 0.5, bar: 0.5 })
        expect([chosen(), held(), canUndo(), ops.undo()]).toEqual([
          Option.some(first),
          Option.some({ clip: first, track: bass, tick: 0 }),
          false,
          false
        ])
        yield* hold.drag({ row: 1.5, bar: 2.75 })
        expect([held(), placed()]).toEqual([Option.some({ clip: first, track: keys, tick: 2.25 * barTicks }), before])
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
    'a grab while a clip is held lets go of it first, written; a clip not live is chosen, not held, and no action opens',
    () =>
      Effect.gen(function* () {
        const { core, bass, keys, first, second, placed, held, chosen, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.grab(first, { row: 0.5, bar: 0.5 })
        yield* hold.drag({ row: 1.5, bar: 0.5 })
        yield* hold.grab(second, { row: 0.5, bar: 2.5 })
        expect([held(), chosen(), placed()]).toEqual([
          Option.some({ clip: second, track: bass, tick: 2 * barTicks }),
          Option.some(second),
          [
            { id: first, track: keys, tick: 0 },
            { id: second, track: bass, tick: 2 * barTicks }
          ]
        ])
        yield* hold.letGo
        yield* hold.grab(Id('nobody'), { row: 0.5, bar: 0.5 })
        expect([held(), chosen(), canUndo()]).toEqual([Option.none(), Option.none(), true])
      }).pipe(Effect.scoped)
  )

  it.effect(
    'a press let go where it was writes nothing, what another wrote meanwhile staying; nor a drag back to it',
    () =>
      Effect.gen(function* () {
        const { core, doc, ops, bass, keys, first, second, placed, held, canUndo } = yield* holding
        const hold = yield* Context.get(core, ClipHolds).hold
        yield* hold.grab(first, { row: 0.5, bar: 0.5 })
        moveClip(doc, elsewhere, first, { track: keys, tick: Tick(4 * barTicks) })
        yield* hold.letGo
        expect(placed()).toEqual([
          { id: second, track: bass, tick: 2 * barTicks },
          { id: first, track: keys, tick: 4 * barTicks }
        ])
        yield* hold.grab(second, { row: 0.5, bar: 2.5 })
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
      yield* one.grab(first, { row: 0.5, bar: 0.5 })
      yield* one.drag({ row: 1.5, bar: 0.5 })
      yield* other.grab(second, { row: 0.5, bar: 2.5 })
      yield* one.drag({ row: 1.5, bar: 5.5 })
      yield* one.letGo
      expect(held()).toEqual(Option.some({ clip: second, track: bass, tick: 2 * barTicks }))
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
        yield* hold.grab(first, { row: 0.5, bar: 0.5 })
        eraseClips(doc, elsewhere, [first])
        expect(held()).toEqual(Option.none())
        yield* hold.letGo
        expect([canUndo(), placed().map(({ id }) => id)]).toEqual([true, [second]])
        yield* hold.grab(second, { row: 0.5, bar: 2.5 })
        yield* hold.drag({ row: 1.5, bar: 2.5 })
        deleteTrack(doc, elsewhere, keys)
        expect(held()).toEqual(Option.none())
        yield* hold.letGo
        // Only the name is left to undo: nothing was written.
        expect([canUndo(), ops.undo(), canUndo()]).toEqual([true, true, false])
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
        yield* hold.grab(first, { row: 0.5, bar: 0.5 })
        yield* hold.drag({ row: 1.5, bar: 3.5 })
        yield* Scope.close(scope, Exit.void)
        expect([held(), placed(), canUndo()]).toEqual([Option.none(), before, true])
        yield* hold.grab(first, { row: 0.5, bar: 0.5 })
        yield* hold.drag({ row: 1.5, bar: 1.5 })
        yield* hold.letGo
        expect([held(), placed(), canUndo()]).toEqual([Option.none(), before, true])
      }).pipe(Effect.scoped)
  )
})
