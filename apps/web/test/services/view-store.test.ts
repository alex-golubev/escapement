import { it } from '@effect/vitest'
import { createProject, Id, newId, newWriter } from '@escapement/model'
import { Boolean, Data, Deferred, Duration, Effect, Fiber, Option, Scope } from 'effect'
import { KeyValueStore } from 'effect/persistence'
import { TestClock } from 'effect/testing'
import { expect, vi } from 'vitest'
import * as Y from 'yjs'
import { inTimeOrNone, openInTimeOrNone, storageTimeout } from '../../src/services/in-time'
import type { Saving } from '../../src/services/session'
import { firstView, forgetView, type View, ViewStores, viewStoreFor, viewStoreOf } from '../../src/services/view-store'
import { savedView } from '../saved-view'

class Refused extends Data.TaggedError('Refused') {}

const memory = Effect.provide(Effect.service(KeyValueStore.KeyValueStore), KeyValueStore.layerMemory)

it.effect('what answers in time is kept', () =>
  Effect.gen(function* () {
    const store = yield* memory
    expect(yield* inTimeOrNone(Effect.succeed(store), 'No store')).toEqual(Option.some(store))
  })
)

it.effect('a store the browser refuses, or that dies opening, costs the view and not the page', () =>
  Effect.gen(function* () {
    expect(yield* inTimeOrNone(Effect.fail(new Refused()), 'Refused')).toEqual(Option.none())
    expect(yield* inTimeOrNone(Effect.die(new Error('No IndexedDB')), 'Died')).toEqual(Option.none())
  })
)

it.effect("an open that hangs where it can't be interrupted is given up on after five seconds all the same", () =>
  Effect.gen(function* () {
    const opening = yield* Effect.forkChild(inTimeOrNone(Effect.uninterruptible(Effect.never), 'Hung'))
    yield* TestClock.adjust(Duration.millis(4999))
    expect(opening.pollUnsafe()).toBeUndefined()
    yield* TestClock.adjust(Duration.millis(1))
    expect(yield* Fiber.join(opening)).toEqual(Option.none())
  })
)

it.effect(
  'what opens after the page gave up on it closes once it opens, as what opened in time closes with the page',
  () =>
    Effect.gen(function* () {
      const shut = vi.fn<(name: string) => void>()
      // As IndexedDbDatabase's: its finalizer, added first, closes only a database that opened by then.
      const opened = (name: string, when: Effect.Effect<void>) => (scope: Scope.Scope) => {
        const database = { open: false }
        const close = Effect.sync(() => Boolean.match(database.open, { onTrue: () => shut(name), onFalse: () => {} }))
        return Scope.addFinalizer(scope, close).pipe(
          Effect.andThen(when),
          Effect.andThen(
            Effect.sync(() => {
              database.open = true
            })
          )
        )
      }
      const late = yield* Deferred.make<void>()
      yield* Effect.scoped(
        Effect.gen(function* () {
          expect(yield* openInTimeOrNone(opened('in time', Effect.void), 'Late')).toEqual(Option.some(undefined))
          const opening = yield* Effect.forkChild(openInTimeOrNone(opened('late', Deferred.await(late)), 'Late'))
          yield* TestClock.adjust(storageTimeout)
          expect(yield* Fiber.join(opening)).toEqual(Option.none())
        })
      )
      // Apart from the page, which doesn't wait for what may never open.
      yield* Effect.yieldNow
      yield* Effect.yieldNow
      const closed = () => shut.mock.calls.map(([name]) => name)
      expect(closed()).toEqual(['in time'])
      yield* Deferred.succeed(late, undefined)
      yield* Effect.yieldNow
      yield* Effect.yieldNow
      expect(closed()).toEqual(['in time', 'late'])
    })
)

const project = Id('project')

/** What `store` keeps for the project, as written. */
const kept = (store: KeyValueStore.KeyValueStore) =>
  Effect.map(store.get(`layout:${project}`), (saved) =>
    Option.map(Option.fromUndefinedOr(saved), (json) => JSON.parse(json))
  )

const mixer: View = { ...firstView, centre: 'mixer', below: Option.some({ _tag: 'Track', track: Id('kick') }) }

const notes: View = {
  centre: 'arrangement',
  below: Option.some({ _tag: 'Notes', clip: Id('clip') }),
  panel: { share: 62.5, folded: true },
  scroll: { arrangement: { down: 1.5, across: 3.75 }, rack: 3.75 }
}

it.effect('a view is written as it is asked to be, the latest last, and read again as the page opens', () =>
  Effect.gen(function* () {
    const store = yield* memory
    const view = yield* viewStoreOf(store, project, () => true)
    expect(view.saved).toEqual(Option.none())
    yield* view.save(mixer)
    yield* view.save(notes)
    yield* Effect.yieldNow
    expect(yield* kept(store)).toEqual(
      Option.some({
        version: 4,
        centre: 'arrangement',
        below: { _tag: 'Notes', clip: 'clip' },
        panel: { share: 62.5, folded: true },
        scroll: { arrangement: { down: 1.5, across: 3.75 }, rack: 3.75 }
      })
    )
    expect((yield* viewStoreOf(store, project, () => true)).saved).toEqual(Option.some(notes))
  })
)

it.effect('a store that never answers holds the page five seconds, and then the view is none', () =>
  Effect.gen(function* () {
    const store = yield* memory
    const hung = KeyValueStore.make({ ...store, get: () => Effect.never })
    const opening = yield* Effect.forkChild(viewStoreOf(hung, project, () => true))
    yield* TestClock.adjust(storageTimeout)
    const view = yield* Fiber.join(opening)
    expect(view.saved).toEqual(Option.none())
  })
)

it.effect.each([
  ['of another version, as the windows were', { version: 1, layout: '{}' }],
  ['with no height or scroll, as version 2 was', { version: 2, centre: 'arrangement', below: null }],
  ['of the version before, scrolled in pixels', savedView({ version: 3 })],
  ['with what the middle has not', savedView({ centre: 'track' })],
  ['with a track of no ID', savedView({ below: { _tag: 'Track', track: '' } })],
  ['with a shown of no kind', savedView({ below: { track: 'kick' } })],
  ['with a share past the whole', savedView({ panel: { share: 140, folded: false } })],
  ['scrolled before the start', savedView({ scroll: { arrangement: { down: -1, across: 0 }, rack: 0 } })]
])('a saved view %s is left for the first one', ([, saved]) =>
  Effect.gen(function* () {
    const store = yield* memory
    yield* store.set(`layout:${project}`, JSON.stringify(saved))
    expect((yield* viewStoreOf(store, project, () => true)).saved).toEqual(Option.none())
  })
)

it.effect("an unsaved project's view isn't kept: its ID is the page's alone", () =>
  Effect.gen(function* () {
    const store = yield* memory
    const doc = new Y.Doc()
    const id = newId()
    createProject(doc, newWriter('test'), id)
    const unsaved = yield* viewStoreFor(Option.some(store), doc, () => 'missing')
    yield* unsaved.save(mixer)
    yield* Effect.yieldNow
    expect(yield* store.size).toBe(0)
    const saved = yield* viewStoreFor(Option.some(store), doc, () => 'saved')
    yield* saved.save(mixer)
    yield* Effect.yieldNow
    expect(yield* store.has(`layout:${id}`)).toBe(true)
  })
)

it.effect("a project whose saving the browser refused keeps its view; a deleted one's is written no more", () =>
  Effect.gen(function* () {
    const store = yield* memory
    const doc = new Y.Doc()
    const id = newId()
    createProject(doc, newWriter('test'), id)
    const saving = { now: 'saved' as Saving }
    const view = yield* viewStoreFor(Option.some(store), doc, () => saving.now)
    saving.now = 'refused'
    yield* view.save(mixer)
    yield* Effect.yieldNow
    expect(yield* store.has(`layout:${id}`)).toBe(true)
    yield* store.remove(`layout:${id}`)
    saving.now = 'erased-elsewhere'
    yield* view.save(notes)
    yield* Effect.yieldNow
    expect(yield* store.size).toBe(0)
  })
)

it.effect("a deleted project's view is forgotten; the others' stay, and a store that doesn't open costs nothing", () =>
  Effect.gen(function* () {
    const store = yield* memory
    const [deleted, kept] = [newId(), newId()]
    const key = (id: Id) => `layout:${id}`
    yield* Effect.forEach([deleted, kept], (id) => store.set(key(id), '{}'))
    yield* forgetView(deleted).pipe(Effect.provideService(ViewStores, { open: Effect.succeedSome(store) }))
    expect(yield* store.has(key(deleted))).toBe(false)
    expect(yield* store.has(key(kept))).toBe(true)
    yield* forgetView(kept).pipe(Effect.provideService(ViewStores, { open: Effect.succeedNone }))
    // A store that refuses costs nothing but the view left.
    const refusing = KeyValueStore.make({
      ...store,
      remove: (key) => Effect.fail(new KeyValueStore.KeyValueStoreError({ message: 'Refused', method: 'remove', key }))
    })
    yield* forgetView(kept).pipe(Effect.provideService(ViewStores, { open: Effect.succeedSome(refusing) }))
    expect(yield* store.has(key(kept))).toBe(true)
  })
)
