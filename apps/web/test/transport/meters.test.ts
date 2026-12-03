import { describe, expect, it } from '@effect/vitest'
import { Effect } from 'effect'
import { Component } from 'effect/ui'
import { HtmlLocator, HtmlScene } from 'effect/ui/html/testing'
import { Story } from 'effect/ui/testing'
import {
  DrawLoad,
  DrawMaster,
  MetersMessage,
  MetersNoDeps,
  PutOutLamps,
  SwitchMeasuring
} from '../../src/transport/meters'
import type { Measuring } from '../../src/services/engine-host'

const load = HtmlLocator.role('button', { name: 'DSP load' })
const master = HtmlLocator.role('button', { name: 'Master level' })

/** The meters with their mounts running, as the page has them, the core measuring as `measuring` says. */
const scene = (measuring: Measuring) =>
  Effect.map(HtmlScene.make(MetersNoDeps, {}), (s) =>
    s.given({ measuring }).expectMount(DrawLoad()).expectMount(DrawMaster())
  )

describe('Meters', () => {
  it.effect('follow whether the core measures the DSP load', () =>
    Effect.gen(function* () {
      const s = yield* Story.make(MetersNoDeps, {})
      expect(s.subscriptions).toEqual(['measuring'])
      s.send(MetersMessage.ChangedMeasuring({ measuring: 'waiting' }))
      expect(s.model).toEqual({ measuring: 'waiting' })
    })
  )

  it.effect('a click on the DSP load switches measuring, pressed while it measures or waits to, and says how', () =>
    Effect.gen(function* () {
      const pressed = (measuring: Measuring, value: string) =>
        Effect.map(scene(measuring), (s) => s.expect(load).toHaveAttribute('aria-pressed', value))
      const on = yield* pressed('on', 'true')
      on.click(load).expectExact(SwitchMeasuring.make()).resolve(SwitchMeasuring, Component.noop)
      const waiting = yield* pressed('waiting', 'true')
      waiting
        .expect(load)
        .toHaveAttribute(
          'data-hint',
          'DSP load: measured while it plays and the page is in sight. Click to stop measuring'
        )
      yield* pressed('off', 'false')
      const fewCores = yield* pressed('few-cores', 'false')
      fewCores
        .expect(load)
        .toBeDisabled()
        .expect(load)
        .toHaveAttribute(
          'data-hint',
          'DSP load: not measured on 4 cores or fewer, where its clock would take a core from the sound'
        )
    })
  )

  it.effect("a click on the master's level puts out its lamps", () =>
    Effect.gen(function* () {
      const s = yield* scene('on')
      s.expect(master)
        .toHaveText('MASTER−∞ dB')
        .click(master)
        .expectExact(PutOutLamps.make())
        .resolve(PutOutLamps, Component.noop)
    })
  )
})
