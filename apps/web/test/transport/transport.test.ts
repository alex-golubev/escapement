import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator, Story } from 'effect/ui/testing'
import {
  CanRedoShared,
  CanUndoShared,
  PlayShared,
  PressTransport,
  SavingShared,
  Sound,
  SoundShared,
  StepHistory,
  TransportBarNoDeps
} from '../../src/transport/transport'

const ready = Sound.cases.Ready.make({})

const button = (name: string) => HtmlLocator.role('button', { name })
const status = HtmlLocator.role('status')

/** The strip as a page opens: the sound starting, stopped, all saved, nothing to undo. */
const scene = Effect.map(HtmlScene.make(TransportBarNoDeps, {}), (s) =>
  s
    .shared(SoundShared, Sound.cases.Starting.make({ afterFailure: false }))
    .shared(PlayShared, 'stopped')
    .shared(SavingShared, 'saved')
    .shared(CanUndoShared, false)
    .shared(CanRedoShared, false)
)

/** The strip with the engine ready. */
const readyScene = Effect.map(scene, (s) => s.shared(SoundShared, ready))

describe('TransportBar', () => {
  it.effect("reads the core's values, keeping none of them: only the history keys come to it", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(TransportBarNoDeps, {})
      expect(s.subscriptions).toEqual(['effect/ui/html/document:"keydown"'])
      expect(s.model).toEqual({})
    })
  )

  it.effect('presses go to the engine', () =>
    Effect.gen(function* () {
      const s = yield* readyScene
      s.click(button('To start'))
        .expectExact(PressTransport.make({ press: 'toStart' }))
        .resolve(PressTransport, Component.noop)
        .click(button('Play'))
        .expectExact(PressTransport.make({ press: 'play' }))
        .resolve(PressTransport, Component.noop)
        .click(button('Stop'))
        .expectExact(PressTransport.make({ press: 'stop' }))
        .resolve(PressTransport, Component.noop)
    })
  )

  it.effect('waits for the sound, and says why', () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.expect(button('Play'))
        .toBeDisabled()
        .expect(button('Play'))
        .toHaveAttribute('data-hint', 'Play waits while the sound starts')
        .expect(button('To start'))
        .toBeDisabled()
        .expect(status)
        .toHaveText('Starting the sound…')
        .shared(SoundShared, Sound.cases.Failed.make({ gaveUp: 'often' }))
        .expect(button('Stop'))
        .toHaveAttribute('data-hint', 'Stop: the sound is stopped, as the status on the right says')
        .expect(status)
        .toHaveText('Sound stopped — reload the page')
    })
  )

  it.effect('lights Play while it plays, and tells Play waiting for the sound to wake', () =>
    Effect.gen(function* () {
      const s = yield* readyScene
      s.expect(button('Play'))
        .toHaveAttribute('aria-pressed', 'false')
        .expect(status)
        .toHaveText('')
        .shared(PlayShared, 'starting')
        .expect(button('Play'))
        .toBeDisabled()
        .expect(status)
        .toHaveText('Starting the sound…')
        .shared(PlayShared, 'playing')
        .expect(button('Play'))
        .toHaveAttribute('aria-pressed', 'true')
        .expect(button('Play'))
        .toHaveAttribute('data-hint', 'Pause: it stops where it is, only for you; the other tabs play on')
    })
  )

  it.effect('says the saving stopped, red, next to the sound', () =>
    Effect.gen(function* () {
      const s = yield* scene
      s.shared(SoundShared, Sound.cases.Starting.make({ afterFailure: true }))
        .shared(SavingShared, 'refused')
        .expect(status)
        .toHaveText('Sound is restarting…Not saved: the browser refused')
        .expect(Locator.attr('data-alarm', 'true'))
        .toHaveText('Not saved: the browser refused')
    })
  )

  it.effect('undoes and redoes from its buttons, grey with nothing to do', () =>
    Effect.gen(function* () {
      const s = yield* readyScene
      s.expect(button('Undo'))
        .toBeDisabled()
        .expect(button('Undo'))
        .toHaveAttribute('data-hint', 'Nothing of yours to undo now')
        .shared(CanUndoShared, true)
        .shared(CanRedoShared, true)
        .click(button('Undo'))
        .expectExact(StepHistory.make({ step: 'undo' }))
        .resolve(StepHistory, Component.noop)
        .click(button('Redo'))
        .expectExact(StepHistory.make({ step: 'redo' }))
        .resolve(StepHistory, Component.noop)
    })
  )

  it.effect('undoes with Cmd or Ctrl and Z, Shift redoes, as Ctrl+Y does; on any layout, never in text', () =>
    Effect.gen(function* () {
      const s = yield* readyScene
      s.fireDocument('keydown', { key: 'z', code: 'KeyZ', meta: true })
        .expectDefaultPrevented()
        .expectExact(StepHistory.make({ step: 'undo' }))
        .resolve(StepHistory, Component.noop)
        .fireDocument('keydown', { key: 'Z', code: 'KeyZ', ctrl: true, shift: true })
        .expectExact(StepHistory.make({ step: 'redo' }))
        .resolve(StepHistory, Component.noop)
        .fireDocument('keydown', { key: 'y', code: 'KeyY', ctrl: true })
        .expectExact(StepHistory.make({ step: 'redo' }))
        .resolve(StepHistory, Component.noop)
        // A Russian layout: the letter is Cyrillic, its place is Z's.
        .fireDocument('keydown', { key: 'я', code: 'KeyZ', meta: true })
        .expectExact(StepHistory.make({ step: 'undo' }))
        .resolve(StepHistory, Component.noop)
        // AZERTY: Z where QWERTY has W.
        .fireDocument('keydown', { key: 'z', code: 'KeyW', ctrl: true })
        .expectExact(StepHistory.make({ step: 'undo' }))
        .resolve(StepHistory, Component.noop)
        .fireDocument('keydown', { key: 'y', code: 'KeyY', meta: true })
        .expectIgnored()
        .fireDocument('keydown', { key: 'z', code: 'KeyZ', meta: true, editable: true })
        .expectIgnored()
        .fireDocument('keydown', { key: 'z', code: 'KeyZ', meta: true, alt: true })
        .expectIgnored()
        .fireDocument('keydown', { key: 'z', code: 'KeyZ' })
        .expectIgnored()
        // An input method still composing, a key something else took, a modal dialog open.
        .fireDocument('keydown', { key: 'z', code: 'KeyZ', meta: true, composing: true })
        .expectIgnored()
        .fireDocument('keydown', { key: 'z', code: 'KeyZ', meta: true, defaultPrevented: true })
        .expectIgnored()
        .fireDocument('keydown', { key: 'z', code: 'KeyZ', meta: true, modal: true })
        .expectIgnored()
        // Dvorak: ; where QWERTY has Z.
        .fireDocument('keydown', { key: ';', code: 'KeyZ', meta: true })
        .expectIgnored()
    })
  )
})
