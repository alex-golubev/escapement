// @vitest-environment happy-dom
import { describe, expect, it } from '@effect/vitest'
import { addTrack, Id, renameTrack } from '@escapement/model'
import { Context, Effect, Option } from 'effect'
import { AtomRegistry } from 'effect/reactivity'
import { HtmlLocator, HtmlPlay } from 'effect/ui/html/testing'
import { Locator, TestHost } from 'effect/ui/testing'
import { vi } from 'vitest'
import { Head } from '../../src/arrangement/head'
import { DomainOps } from '../../src/services/domain-ops'
import { ProjectSession } from '../../src/services/session'
import { sessionCore, withCore } from '../core'

const more = HtmlLocator.role('button', { name: 'More for Bass' })
const field = HtmlLocator.role('textbox', { name: "Track's name" })
const item = (name: string) => HtmlLocator.role('menuitem', { name })

/** The head of a track named Bass, the first of one, on the page; its name as the project has it, and its edits. */
const played = Effect.gen(function* () {
  const core = yield* sessionCore((doc, by) => void renameTrack(doc, by, Option.getOrThrow(addTrack(doc, by)), 'Bass'))
  const { doc, project } = Context.get(core, ProjectSession)
  const [track = Id('')] = Array.from(doc.getMap('tracks').keys(), Id)
  const play = yield* HtmlPlay.make(Head, { track, row: 0, of: 1 }).pipe(withCore(core))
  const registry = Context.get(core, AtomRegistry.AtomRegistry)
  const named = () => Option.map(registry.get(project.track(track)), ({ name }) => name)
  return { play, named, ops: Context.get(core, DomainOps) }
})

/** Its name, the button that chooses it, as it reads with `name`. */
const nameButton = (name: string) => HtmlLocator.role('button', { name: `01 ${name}` })

describe('a head', () => {
  it.effect(
    "⋯ opens its menu, under the track's name; Rename types over the name in place, Enter keeps it without the spaces around, a step of undo, and the name has the focus again",
    () =>
      Effect.gen(function* () {
        const { play, named, ops } = yield* played
        yield* play.click(more)
        yield* play
          .expect(Locator.inside(HtmlLocator.role('menu'), Locator.className('popup-menu__title')))
          .toHaveText('Bass')
        yield* play.click(item('Rename'))
        yield* play.expect(field).toBeFocused()
        yield* play.expect(field).toHaveValue('Bass')
        yield* play.expect(Locator.className('head__place')).toHaveText('01')
        // Typed over, the head opens no menu at a right click or a long press: the field has the browser's own.
        const body = play.expect(Locator.className('head__body'))
        yield* body.toHaveAttribute('data-menu-context', false)
        yield* play.type(field, '  Bass line ')
        yield* play.submit(field)
        expect(named()).toEqual(Option.some('Bass line'))
        yield* play.expect(nameButton('Bass line')).toBeFocused()
        yield* body.toHaveAttribute('data-menu-context')
        expect(ops.undo()).toBe(true)
        expect(named()).toEqual(Option.some('Bass'))
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect(
    'F2 anywhere in the head renames it, and a double click on its name; Escape leaves the name, and so does one left empty',
    () =>
      Effect.gen(function* () {
        const { play, named, ops } = yield* played
        const mute = HtmlLocator.role('button', { name: 'Mute Bass' })
        // Only F2 alone.
        yield* play.keydown(mute, 'F2', { shift: true })
        yield* play.expectIgnored()
        yield* play.keydown(mute, 'F2', { composing: true })
        yield* play.expectIgnored()
        yield* play.keydown(mute, 'F2')
        yield* play.type(field, 'Keys')
        yield* play.keydown(field, 'Escape')
        yield* play.expect(nameButton('Bass')).toBeFocused()
        yield* play.keydown(more, 'F2')
        yield* play.expect(field).toBeFocused()
        yield* play.keydown(field, 'Escape')
        yield* play.fire(nameButton('Bass'), 'dblclick', { pointerType: 'mouse' })
        yield* play.type(field, '   ')
        yield* play.submit(field)
        expect(named()).toEqual(Option.some('Bass'))
        expect(ops.undo()).toBe(false)
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect(
    'leaving the field keeps what was typed; leaving it for another window keeps the field, to come back to',
    () =>
      Effect.gen(function* () {
        const { play, named } = yield* played
        const hasFocus = yield* Effect.acquireRelease(
          Effect.sync(() => vi.spyOn(document, 'hasFocus').mockReturnValue(false)),
          (spy) => Effect.sync(() => spy.mockRestore())
        )
        yield* play.fire(nameButton('Bass'), 'dblclick', { pointerType: 'mouse' })
        yield* play.type(field, 'Keys')
        yield* play.blur(field)
        yield* play.expect(field).toHaveValue('Keys')
        expect(named()).toEqual(Option.some('Bass'))
        hasFocus.mockReturnValue(true)
        yield* play.focus(field)
        yield* play.blur(field)
        yield* play.expect(field).toBeAbsent()
        expect(named()).toEqual(Option.some('Keys'))
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect(
    'a right click opens its menu at the pointer; Delete takes the track away, asking nothing: a step of undo, which brings it back',
    () =>
      Effect.gen(function* () {
        const { play, named, ops } = yield* played
        yield* play.fire(nameButton('Bass'), 'contextmenu', { x: 10, y: 10, pointerType: 'mouse' })
        yield* play.click(item('Delete'))
        expect(named()).toEqual(Option.none())
        yield* play.expect(more).toBeAbsent()
        expect(ops.undo()).toBe(true)
        expect(named()).toEqual(Option.some('Bass'))
        yield* play.expect(more).toExist()
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )
})
