import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Locator, Story } from 'effect/ui/testing'
import { PressTransport, Sound, StepHistory, TransportBarNoDeps, TransportMessage } from '../../src/transport/transport'

const ready = Sound.cases.Ready.make({})

const button = (name: string) => HtmlLocator.role('button', { name })
const status = HtmlLocator.role('status')

/** The strip with the engine ready, stopped, all saved and nothing to undo. */
const readyScene = Effect.map(HtmlScene.make(TransportBarNoDeps, {}), (s) =>
  s.given((model) => ({ ...model, sound: ready }))
)

describe('TransportBar', () => {
  it.effect('follows the core: the sound, Play, the saving, undo and redo', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(TransportBarNoDeps, {})
      expect(s.subscriptions).toEqual([
        'sound',
        'play',
        'saving',
        'can-undo',
        'can-redo',
        'effect/ui/html/document:"keydown"'
      ])
      s.send(TransportMessage.ChangedSound({ sound: ready }))
        .send(TransportMessage.ChangedPlay({ play: 'playing' }))
        .send(TransportMessage.ChangedSaving({ saving: 'refused' }))
        .send(TransportMessage.ChangedCanUndo({ can: true }))
        .send(TransportMessage.ChangedCanRedo({ can: true }))
      expect(s.model).toEqual({ sound: ready, play: 'playing', saving: 'refused', canUndo: true, canRedo: true })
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
      const s = yield* HtmlScene.make(TransportBarNoDeps, {})
      s.expect(button('Play'))
        .toBeDisabled()
        .expect(button('Play'))
        .toHaveAttribute('data-hint', 'Play waits while the sound starts')
        .expect(button('To start'))
        .toBeDisabled()
        .expect(status)
        .toHaveText('Starting the sound…')
        .given((model) => ({ ...model, sound: Sound.cases.Failed.make({ gaveUp: 'often' }) }))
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
        .given((model) => ({ ...model, play: 'starting' as const }))
        .expect(button('Play'))
        .toBeDisabled()
        .expect(status)
        .toHaveText('Starting the sound…')
        .given((model) => ({ ...model, play: 'playing' as const }))
        .expect(button('Play'))
        .toHaveAttribute('aria-pressed', 'true')
        .expect(button('Play'))
        .toHaveAttribute('data-hint', 'Pause: it stops where it is, only for you; the other tabs play on')
    })
  )

  it.effect('says the saving stopped, red, next to the sound', () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(TransportBarNoDeps, {})
      s.given((model) => ({
        ...model,
        sound: Sound.cases.Starting.make({ afterFailure: true }),
        saving: 'refused' as const
      }))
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
        .given((model) => ({ ...model, canUndo: true, canRedo: true }))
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
