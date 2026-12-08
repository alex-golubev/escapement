import { it } from '@effect/vitest'
import { Tick } from '@escapement/engine-description'
import { addClip, addTrack, createProject, editorOf, followProject, Id, newWriter } from '@escapement/model'
import { Effect, Option } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { AtomRegistry } from 'effect/reactivity'
import { expect, vi } from 'vitest'
import * as Y from 'yjs'
import { projectViewOf } from '../../src/services/project-view'
import { type Shown, type View, viewStoreOf } from '../../src/services/view-store'

const writer = newWriter('test')

/** A project of two tracks, the first with a clip, by their IDs. */
const twoTracks = () => {
  const doc = new Y.Doc()
  createProject(doc, writer)
  const [kick, lead] = [addTrack(doc, writer), addTrack(doc, writer)].map(Option.getOrThrow)
  const clip = Option.getOrThrow(addClip(doc, writer, { track: kick, tick: Tick(0) }))
  return { doc, kick, lead, clip }
}

const memory = Effect.provide(Effect.service(KeyValueStore.KeyValueStore), KeyValueStore.layerMemory)

/** The project's view kept in `store`, opened as a page opens it; what it shows now. */
const viewIn = (store: KeyValueStore.KeyValueStore, doc: Y.Doc) =>
  Effect.gen(function* () {
    const registry = yield* AtomRegistry.AtomRegistry
    const kept = yield* viewStoreOf(store, Id('project'), () => true)
    const view = yield* projectViewOf(kept, yield* followProject(doc))
    const shown = () => ({
      centre: registry.get(view.centre),
      below: registry.get(view.below),
      track: registry.get(view.track),
      clip: registry.get(view.clip)
    })
    return { view, shown, chosen: (track: Id) => registry.get(view.isChosen(track)) }
  })

const inRegistry = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.provideService(Effect.scoped(effect), AtomRegistry.AtomRegistry, AtomRegistry.make())

const trackShown = (track: Id): Shown => ({ _tag: 'Track', track })

const notesShown = (clip: Id): Shown => ({ _tag: 'Notes', clip })

it.effect(
  "a track shown below is chosen, and so is a clip's when its notes are; the middle turns apart from what is below",
  () =>
    Effect.gen(function* () {
      const { doc, kick, lead, clip } = twoTracks()
      const { view, shown, chosen } = yield* viewIn(yield* memory, doc)
      expect(shown()).toEqual({
        centre: 'arrangement',
        below: Option.none(),
        track: Option.none(),
        clip: Option.none()
      })
      view.turnTo('mixer')
      view.show(lead)
      expect(shown()).toEqual({
        centre: 'mixer',
        below: Option.some(trackShown(lead)),
        track: Option.some(lead),
        clip: Option.none()
      })
      view.open(clip)
      expect(shown()).toEqual({
        centre: 'mixer',
        below: Option.some(notesShown(clip)),
        track: Option.some(kick),
        clip: Option.some(clip)
      })
      expect([chosen(kick), chosen(lead)]).toEqual([true, false])
      view.show(kick)
      expect(shown()).toEqual({
        centre: 'mixer',
        below: Option.some(trackShown(kick)),
        track: Option.some(kick),
        clip: Option.none()
      })
    }).pipe(inRegistry)
)

it.effect('what is shown below, deleted, leaves nothing there; back with an undo, it is shown again', () =>
  Effect.gen(function* () {
    const { doc, kick, clip } = twoTracks()
    const { view, shown } = yield* viewIn(yield* memory, doc)
    const ops = yield* editorOf(doc, writer)
    const nothing = { centre: 'arrangement', below: Option.none(), track: Option.none(), clip: Option.none() }
    view.open(clip)
    ops.eraseClips([clip])
    expect(shown()).toEqual(nothing)
    ops.undo()
    expect(shown().below).toEqual(Option.some(notesShown(clip)))
    view.show(kick)
    ops.deleteTrack(kick)
    expect(shown()).toEqual(nothing)
    ops.undo()
    expect(shown().below).toEqual(Option.some(trackShown(kick)))
  }).pipe(inRegistry)
)

it.effect(
  "a clip chosen is this page's, apart from what is shown below; gone, it is chosen no more, back with an undo, it is again; opened again, none is",
  () =>
    Effect.gen(function* () {
      const store = yield* memory
      const { doc, kick, clip } = twoTracks()
      const registry = yield* AtomRegistry.AtomRegistry
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { view, shown } = yield* viewIn(store, doc)
          const ops = yield* editorOf(doc, writer)
          const chosen = () => registry.get(view.chosenClip)
          expect(chosen()).toEqual(Option.none())
          view.chooseClip(Option.some(clip))
          expect([chosen(), shown().below]).toEqual([Option.some(clip), Option.none()])
          ops.eraseClips([clip])
          expect(chosen()).toEqual(Option.none())
          ops.undo()
          expect(chosen()).toEqual(Option.some(clip))
          ops.deleteTrack(kick)
          expect(chosen()).toEqual(Option.none())
          ops.undo()
          view.chooseClip(Option.none())
          expect(chosen()).toEqual(Option.none())
          view.chooseClip(Option.some(clip))
          yield* Effect.yieldNow
        })
      )
      const { view } = yield* viewIn(store, doc)
      expect(registry.get(view.chosenClip)).toEqual(Option.none())
    }).pipe(inRegistry)
)

it.effect('each change is kept for the project: opened again, it is shown as it was left', () =>
  Effect.gen(function* () {
    const store = yield* memory
    const { doc, kick, clip } = twoTracks()
    yield* Effect.scoped(
      Effect.gen(function* () {
        const { view } = yield* viewIn(store, doc)
        view.open(clip)
        view.turnTo('mixer')
        yield* Effect.yieldNow
      })
    )
    const { shown } = yield* viewIn(store, doc)
    expect(shown()).toEqual({
      centre: 'mixer',
      below: Option.some(notesShown(clip)),
      track: Option.some(kick),
      clip: Option.some(clip)
    })
  }).pipe(inRegistry)
)

it.effect('a change to what is already shown writes nothing', () =>
  Effect.gen(function* () {
    const store = yield* memory
    const { doc, lead } = twoTracks()
    const kept = yield* viewStoreOf(store, Id('project'), () => true)
    const written = { count: 0 }
    const counting = {
      ...kept,
      save: (view: View) =>
        Effect.andThen(
          Effect.sync(() => (written.count += 1)),
          kept.save(view)
        )
    }
    const view = yield* projectViewOf(counting, yield* followProject(doc))
    view.show(lead)
    view.turnTo('mixer')
    yield* Effect.yieldNow
    expect(written.count).toBe(2)
    view.show(lead)
    view.turnTo('mixer')
    yield* Effect.yieldNow
    expect(written.count).toBe(2)
  }).pipe(inRegistry)
)

it.effect(
  "the panel folds keeping the share it had, and unfolds to the share given; a track chosen leaves it folded, a clip's notes unfold it",
  () =>
    Effect.gen(function* () {
      const { doc, lead, clip } = twoTracks()
      const { view } = yield* viewIn(yield* memory, doc)
      const registry = yield* AtomRegistry.AtomRegistry
      const panel = () => registry.get(view.panel)
      expect(panel()).toEqual({ share: 44, folded: false })
      view.resized(62.5, false)
      view.resized(4, true)
      expect(panel()).toEqual({ share: 62.5, folded: true })
      view.resized(62.5, false)
      expect(panel()).toEqual({ share: 62.5, folded: false })
      view.resized(4, true)
      view.show(lead)
      expect(panel()).toEqual({ share: 62.5, folded: true })
      view.open(clip)
      expect(panel()).toEqual({ share: 62.5, folded: false })
    }).pipe(inRegistry)
)

it.live('the scroll is written once it stands, the rest at once; opened again, the height and scroll are as left', () =>
  Effect.gen(function* () {
    const store = yield* memory
    const { doc } = twoTracks()
    const registry = yield* AtomRegistry.AtomRegistry
    const kept = yield* viewStoreOf(store, Id('project'), () => true)
    const write = vi.fn<(view: View) => void>()
    const watched = {
      ...kept,
      save: (view: View) =>
        Effect.andThen(
          Effect.sync(() => write(view)),
          kept.save(view)
        )
    }
    const written = () => write.mock.calls.map(([view]) => view)
    yield* Effect.scoped(
      Effect.gen(function* () {
        const view = yield* projectViewOf(watched, yield* followProject(doc))
        Array.from({ length: 3 }, (_, step) => view.scrollArrangement('down', (step + 1) * 0.5))
        view.scrollArrangement('across', 3.75)
        view.scrollRack(3.75)
        view.resized(44, true)
        yield* Effect.yieldNow
        expect(written().map(({ panel, scroll }) => ({ panel, scroll }))).toEqual([
          { panel: { share: 44, folded: true }, scroll: { arrangement: { down: 0, across: 0 }, rack: 0 } }
        ])
        yield* Effect.sleep('400 millis')
        expect(written().map(({ scroll }) => scroll)).toEqual([
          { arrangement: { down: 0, across: 0 }, rack: 0 },
          { arrangement: { down: 1.5, across: 3.75 }, rack: 3.75 }
        ])
      })
    )
    const reopened = yield* projectViewOf(
      yield* viewStoreOf(store, Id('project'), () => true),
      yield* followProject(doc)
    )
    expect({
      panel: registry.get(reopened.panel),
      down: registry.get(reopened.arrangementScroll.down),
      across: registry.get(reopened.arrangementScroll.across),
      rack: registry.get(reopened.rackScroll)
    }).toEqual({ panel: { share: 44, folded: true }, down: 1.5, across: 3.75, rack: 3.75 })
  }).pipe(inRegistry)
)
