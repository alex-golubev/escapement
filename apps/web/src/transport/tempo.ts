import { defaultTempo, maxTempo, minTempo } from '@escapement/engine-description'
import { HoldTarget } from '@escapement/model'
import { Number, Option, Schema } from 'effect'
import { Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import {
  shownValue,
  TurnControl,
  TurnEvent,
  TurnInput,
  type TurnScale,
  Turning,
  turned,
  withTurnControl
} from '../components/turn'
import { coreShared } from '../queries/core-shared'
import { ProjectSession } from '../services/session'

const tempo = HoldTarget.Tempo()

/** Whole BPM, 3 pixels each, not a knob's 2.5 BPM a pixel; with Shift, hundredths, a pixel each. */
const scale: TurnScale = {
  units: (bpm) => bpm,
  value: Math.round,
  range: { minimum: minTempo, maximum: maxTempo },
  pixelsPerUnit: 3,
  fine: { pixelsPerUnit: 100, value: (bpm) => Number.round(bpm, 2) },
  step: 1,
  default: defaultTempo
}

/** As the field shows it, to the hundredth. */
const shownTempo = (bpm: number) => bpm.toFixed(2)

/** The project's tempo. */
export const TempoShared = coreShared('Tempo', Schema.Finite, ProjectSession, (session, get) =>
  get(session.project.tempo)
)

/** What plays over the project's tempo while this tab or another turns it. */
export const TempoHeldShared = coreShared('TempoHeld', Schema.Option(Schema.Finite), ProjectSession, (session, get) =>
  get(session.held(tempo))
)

export const TempoMessage = UiSchema.TaggedEnum({
  Turned: { event: TurnEvent }
})

/** The tempo as a number dragged up or down, BPM beside it in its frame. */
export const TempoNoDeps = Html.component({
  name: 'Tempo',
  model: Schema.Struct({ turning: Schema.Option(Turning) }),
  message: TempoMessage,
  reads: { tempo: TempoShared, held: TempoHeldShared }
}).make({
  init: () => ({ turning: Option.none() }),
  update: {
    Turned: ($, { event }) => {
      const { turning, steps } = turned(scale, shownValue(scale, $.reads.tempo, $.reads.held), $.model.turning, event)
      return $.evolve({ turning }).run(...steps.map((step) => TurnControl.make({ target: tempo, step })))
    }
  },
  view: (h) => {
    const value = shownValue(scale, h.reads.tempo, h.reads.held)
    const shown = shownTempo(value)
    return h.span
      .class('field tempo')
      .attrs({
        role: 'spinbutton',
        tabindex: '0',
        'aria-label': 'Tempo',
        'aria-valuemin': String(minTempo),
        'aria-valuemax': String(maxTempo),
        'aria-valuenow': String(value),
        'aria-valuetext': `${shown} BPM`,
        'data-hint': `Tempo ${shown} BPM: in the project. Drag up or down, Shift for hundredths, double-click for ${shownTempo(defaultTempo)}`
      })
      .onMount(TurnInput().pipe(Mount.map((event) => TempoMessage.Turned({ event }))))
      .children(
        h.span.class('field__name').attr('aria-hidden', 'true').children('BPM'),
        h.span.class('field__value').children(shown)
      )
  }
})

export const Tempo = TempoNoDeps.pipe(withTurnControl)
