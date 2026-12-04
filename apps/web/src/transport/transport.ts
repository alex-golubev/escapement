import { ticksPerQuarter } from '@escapement/engine-description'
import { barTicks } from '@escapement/model'
import { Array, Boolean, Effect, Layer, Match, Option, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlSubscription } from 'effect/ui/html'
import { Circle, List, Play, Redo2, Rewind, Square, Undo2 } from 'lucide'
import { Icon } from '../components/icons'
import { coreAtom } from '../queries/core-atom'
import { appBase } from '../services/address'
import { DomainOps } from '../services/domain-ops'
import { EngineHost, EngineState, GaveUp, Transport } from '../services/engine-host'
import { ProjectSession, Saving } from '../services/session'
import { Clock } from './clock'
import { logged } from '../components/logged'
import { Meters } from './meters'
import { Tempo } from './tempo'
import './transport.css'

/** The engine as the transport tells it; why it failed is the log's to say. */
export const Sound = Schema.TaggedUnion({
  Starting: { afterFailure: Schema.Boolean },
  Ready: {},
  Failed: { gaveUp: GaveUp },
  Hung: {}
})
export type Sound = typeof Sound.Type

const soundOf = (state: EngineState): Sound =>
  EngineState.$match(state, {
    Starting: ({ afterFailure }) => Sound.cases.Starting.make({ afterFailure }),
    Ready: () => Sound.cases.Ready.make({}),
    Failed: ({ gaveUp }) => Sound.cases.Failed.make({ gaveUp }),
    Hung: () => Sound.cases.Hung.make({})
  })

/** A transport button's press: the engine does it, or nothing while it isn't ready. */
const Press = Schema.Literals(['toStart', 'play', 'stop'])

/** Each at once, in the order they came: Stop stops a Play still waking the sound. */
export class PressTransport extends Command.Service<PressTransport>()('transport/PressTransport', {
  args: { press: Press }
}) {
  static readonly layer = this.toLayer(
    Effect.map(EngineHost, (host) => {
      const presses = { toStart: host.toStart, play: host.togglePlay, stop: host.stop }
      return ({ press }) => logged(presses[press])
    })
  )
}

const Step = Schema.Literals(['undo', 'redo'])

/** This page's last edit of the project taken back, or made again. */
export class StepHistory extends Command.Service<StepHistory>()('transport/StepHistory', {
  args: { step: Step }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DomainOps,
      (ops) =>
        ({ step }) =>
          logged(Effect.asVoid(Effect.sync(() => ops[step]())))
    )
  )
}

export const TransportMessage = UiSchema.TaggedEnum({
  ChangedSound: { sound: Sound },
  ChangedPlay: { play: Transport },
  ChangedSaving: { saving: Saving },
  ChangedCanUndo: { can: Schema.Boolean },
  ChangedCanRedo: { can: Schema.Boolean },
  ClickedToStart: {},
  ClickedPlay: {},
  ClickedStop: {},
  ClickedUndo: {},
  ClickedRedo: {},
  PressedHistoryKey: { step: Step }
})

const TransportModel = Schema.Struct({
  sound: Sound,
  play: Transport,
  saving: Saving,
  canUndo: Schema.Boolean,
  canRedo: Schema.Boolean
})

type TransportModel = typeof TransportModel.Type

/** Something the page must tell: a few words on the strip, cut short if there is no room; all of it in the hint. */
interface Notice {
  readonly text: string
  readonly hint: string
  /** Something is lost or stopped, not only on its way. */
  readonly alarm: boolean
}

const starting: Notice = { text: 'Starting the sound…', hint: 'The sound is starting; Play waits for it', alarm: false }

const restarting: Notice = {
  text: 'Sound is restarting…',
  hint: 'The sound engine failed; a new one starts in its place and plays on',
  alarm: false
}

const gaveUpNotice: Record<GaveUp, Notice> = {
  load: {
    text: "Sound didn't load — reload the page",
    hint: "The sound engine's module didn't load: reload the page",
    alarm: true
  },
  start: {
    text: "Sound can't start here",
    hint: 'The sound engine failed to start, and another would fail the same way',
    alarm: true
  },
  often: {
    text: 'Sound stopped — reload the page',
    hint: 'The sound engine failed three times within a minute, and the page stopped starting new ones: reload the page',
    alarm: true
  }
}

const hung: Notice = {
  text: 'Sound hung',
  hint: "The sound's thread stopped answering. The page reopens on its own, unless it hung three times within a minute",
  alarm: true
}

const soundNotice = (sound: Sound, play: Transport): Option.Option<Notice> =>
  Sound.match(sound, {
    Starting: ({ afterFailure }) =>
      Option.some(Boolean.match(afterFailure, { onTrue: () => restarting, onFalse: () => starting })),
    Ready: () => Option.liftPredicate(starting, () => play === 'starting'),
    Failed: ({ gaveUp }) => Option.some(gaveUpNotice[gaveUp]),
    Hung: () => Option.some(hung)
  })

const notSaved = (text: string, hint: string): Option.Option<Notice> =>
  Option.some({ text: `Not saved: ${text}`, hint, alarm: true })

const savingNotice: Record<Saving, Option.Option<Notice>> = {
  saved: Option.none(),
  'not-loaded': notSaved("the project didn't load", "The project didn't load, and this one isn't saved"),
  missing: notSaved('the project is missing', "This browser no longer keeps the project, and this one isn't saved"),
  'erased-elsewhere': notSaved(
    'the project was deleted',
    "The project was deleted from this browser, on the list of projects or with the site's data, and this one isn't saved"
  ),
  'out-of-space': notSaved(
    'the browser is out of space',
    "Saving stopped: the browser is out of space for this site, and the latest changes aren't saved"
  ),
  refused: notSaved(
    'the browser refused',
    "Saving stopped: the browser refused to save the project, and the latest changes aren't saved"
  )
}

/** Why a transport button can't be pressed now; none while the engine is ready. */
const unready = (sound: Sound, name: string): Option.Option<string> =>
  Sound.match(sound, {
    Starting: () => Option.some(`${name} waits while the sound starts`),
    Ready: () => Option.none(),
    Failed: () => Option.some(`${name}: the sound is stopped, as the status on the right says`),
    Hung: () => Option.some(`${name}: the sound is stopped, as the status on the right says`)
  })

const playHint: Record<Transport, string> = {
  stopped: 'Play from where it stands: only for you, each tab listens on its own',
  starting: 'Play waits while the sound starts',
  playing: 'Pause: it stops where it is, only for you; the other tabs play on'
}

/**
 * The letter of the key; for a letter of another script, as on Russian, the one in its place on QWERTY. Punctuation a
 * Latin layout puts there, as Dvorak's ; on Z, is no letter.
 */
const latinLetter = ({ key, code }: Html.KeyPayload) =>
  Option.orElse(
    Option.liftPredicate(key.toLowerCase(), (letter) => /^[a-z]$/.test(letter)),
    () =>
      Option.map(
        Option.liftPredicate(code, (place) => /^\p{L}$/u.test(key) && /^Key[A-Z]$/.test(place)),
        (place) => place.slice(3).toLowerCase()
      )
  )

/**
 * Cmd or Ctrl and Z undoes, with Shift redoes; Ctrl+Y redoes too, as Cmd+Y is the browser's history. Not in text, nor
 * under a modal dialog.
 */
const historyKey = (press: HtmlSubscription.GlobalPayload<Html.KeyPayload>) =>
  Option.getOrUndefined(
    Option.flatMap(
      Option.filter(
        latinLetter(press),
        () =>
          !press.alt &&
          (press.ctrl || press.meta) &&
          !press.editable &&
          !press.composing &&
          !press.defaultPrevented &&
          !press.modal
      ),
      (letter) =>
        Match.value({ letter, shift: press.shift, ctrl: press.ctrl, meta: press.meta }).pipe(
          Match.when({ letter: 'z', shift: false }, () => TransportMessage.PressedHistoryKey({ step: 'undo' })),
          Match.when({ letter: 'z', shift: true }, () => TransportMessage.PressedHistoryKey({ step: 'redo' })),
          Match.when({ letter: 'y', ctrl: true, meta: false, shift: false }, () =>
            TransportMessage.PressedHistoryKey({ step: 'redo' })
          ),
          Match.option
        )
    )
  )

const TransportDef = Html.component({
  name: 'TransportBar',
  model: TransportModel,
  message: TransportMessage
})

/** A transport button that does its press once the engine is ready, and says why not before. */
const ReadyButton = TransportDef.fragment(
  (
    h,
    model: TransportModel,
    button: { readonly label: string; readonly hint: string; readonly clicked: typeof TransportMessage.Type }
  ) =>
    h.button
      .class('btn btn--icon')
      .attrs({
        type: 'button',
        'aria-label': button.label,
        'data-hint': Option.getOrElse(unready(model.sound, button.label), () => button.hint)
      })
      .disabled(!Sound.guards.Ready(model.sound))
      .on('click', button.clicked)
)

/** Undo or redo of this page's edits, grey when there is nothing to take back or make again. */
const HistoryButton = TransportDef.fragment(
  (
    h,
    button: {
      readonly label: string
      readonly can: boolean
      readonly hint: string
      readonly none: string
      readonly clicked: typeof TransportMessage.Type
    }
  ) =>
    h.button
      .class('btn btn--icon')
      .attrs({
        type: 'button',
        'aria-label': button.label,
        'data-hint': Boolean.match(button.can, { onTrue: () => button.hint, onFalse: () => button.none })
      })
      .disabled(!button.can)
      .on('click', button.clicked)
)

/** Empty while all is well; otherwise what is wrong with the sound or the saving, in a few words. */
const Status = TransportDef.fragment((h, model: TransportModel) =>
  h.div
    .class('status')
    .attr('role', 'status')
    .children(
      Array.getSomes([soundNotice(model.sound, model.play), savingNotice[model.saving]]).map(({ text, hint, alarm }) =>
        h.span
          .key(text)
          .class('status__notice')
          .attrs({ 'data-alarm': String(alarm), 'data-hint': hint })
          .children(h.span.class('status__text').children(text))
      )
    )
)

/** Every bar is as many quarter notes as the model's: read only, until a project has a time signature of its own. */
const signature = `${barTicks / ticksPerQuarter}/4`

/**
 * The projects, the transport, undo and redo, where it is heard, the bar's length; on the right, what is wrong, the
 * load and the level.
 */
export const TransportBarNoDeps = TransportDef.make({
  init: () => ({
    sound: Sound.cases.Starting.make({ afterFailure: false }),
    play: 'stopped',
    saving: 'saved',
    canUndo: false,
    canRedo: false
  }),
  update: {
    ChangedSound: ($, { sound }) => $.evolve({ sound }),
    ChangedPlay: ($, { play }) => $.evolve({ play }),
    ChangedSaving: ($, { saving }) => $.evolve({ saving }),
    ChangedCanUndo: ($, { can }) => $.evolve({ canUndo: can }),
    ChangedCanRedo: ($, { can }) => $.evolve({ canRedo: can }),
    ClickedToStart: ($) => $.run(PressTransport.make({ press: 'toStart' })),
    ClickedPlay: ($) => $.run(PressTransport.make({ press: 'play' })),
    ClickedStop: ($) => $.run(PressTransport.make({ press: 'stop' })),
    ClickedUndo: ($) => $.run(StepHistory.make({ step: 'undo' })),
    ClickedRedo: ($) => $.run(StepHistory.make({ step: 'redo' })),
    PressedHistoryKey: ($, { step }) => $.run(StepHistory.make({ step }))
  },
  view: (h, model) =>
    h.header.class('transport').children(
      h.a
        .class('btn btn--icon')
        .attrs({
          href: appBase,
          'aria-label': 'Projects',
          'data-hint': 'Projects: the list of projects in this browser'
        })
        .children(Icon(h, List)),
      h.div
        .class('btn-group')
        .attrs({ role: 'group', 'aria-label': 'Transport' })
        .children(
          ReadyButton(h, model, {
            label: 'To start',
            hint: 'To the start: playing on if it plays; only for you',
            clicked: TransportMessage.ClickedToStart()
          }).children(Icon(h, Rewind)),
          // Lit while it plays from where it stood; pressed again, it stops there.
          h.button
            .class('btn btn--icon btn--main btn--on')
            .attrs({
              type: 'button',
              'aria-label': 'Play',
              'aria-pressed': `${model.play === 'playing'}` as const,
              'data-hint': Option.getOrElse(unready(model.sound, 'Play'), () => playHint[model.play])
            })
            .disabled(!Sound.guards.Ready(model.sound) || model.play === 'starting')
            .on('click', TransportMessage.ClickedPlay())
            .children(Icon(h, Play, { filled: true })),
          ReadyButton(h, model, {
            label: 'Stop',
            hint: 'Stop: back to the start; only for you, the other tabs play on',
            clicked: TransportMessage.ClickedStop()
          }).children(Icon(h, Square, { filled: true })),
          h.button
            .class('btn btn--icon btn--record')
            .attrs({
              type: 'button',
              'aria-label': 'Record',
              'data-hint': 'Record: not yet, there is nothing to record into'
            })
            .disabled(true)
            .children(Icon(h, Circle, { filled: true }))
        ),
      h.div
        .class('btn-group')
        .attrs({ role: 'group', 'aria-label': 'History' })
        .children(
          HistoryButton(h, {
            label: 'Undo',
            can: model.canUndo,
            hint: "Undo your last change to the project, Cmd+Z or Ctrl+Z; the other tabs' changes stay",
            none: 'Nothing of yours to undo now',
            clicked: TransportMessage.ClickedUndo()
          }).children(Icon(h, Undo2)),
          HistoryButton(h, {
            label: 'Redo',
            can: model.canRedo,
            hint: 'Redo your change, Cmd+Shift+Z or Ctrl+Shift+Z',
            none: 'Nothing to redo now',
            clicked: TransportMessage.ClickedRedo()
          }).children(Icon(h, Redo2))
        ),
      Clock(h, { key: 'clock' }),
      h.div
        .class('transport__metre')
        .children(
          Tempo(h, { key: 'tempo' }),
          h.span
            .class('field field--readout field--quiet')
            .attr('data-hint', `${signature}: every bar, until time signatures come`)
            .children(signature)
        ),
      Status(h, model),
      Meters(h, { key: 'meters' })
    ),
  subscriptions: () => [
    coreAtom(
      'sound',
      EngineHost,
      (host) => host.state,
      (state) => TransportMessage.ChangedSound({ sound: soundOf(state) })
    ),
    coreAtom(
      'play',
      EngineHost,
      (host) => host.transport,
      (play) => TransportMessage.ChangedPlay({ play })
    ),
    coreAtom(
      'saving',
      ProjectSession,
      (session) => session.saving,
      (saving) => TransportMessage.ChangedSaving({ saving })
    ),
    coreAtom(
      'can-undo',
      DomainOps,
      (ops) => ops.canUndo,
      (can) => TransportMessage.ChangedCanUndo({ can })
    ),
    coreAtom(
      'can-redo',
      DomainOps,
      (ops) => ops.canRedo,
      (can) => TransportMessage.ChangedCanRedo({ can })
    ),
    // Outside text, the browser has nothing of its own to undo on the page.
    HtmlSubscription.onDocument('keydown', historyKey, { preventDefault: true })
  ]
})

export const TransportBar = TransportBarNoDeps.pipe(
  Component.provide(Layer.mergeAll(PressTransport.layer, StepHistory.layer))
)
