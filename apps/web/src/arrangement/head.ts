import { formatShort, gainText, type StripParam, type StripParamId, strip } from '@escapement/engine-description'
import { HoldTarget, type Id, storedId } from '@escapement/model'
import { Effect, Layer, Option, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { logged } from '../components/logged'
import { coreFamily } from '../queries/core-shared'
import { DomainOps } from '../services/domain-ops'
import { ProjectView } from '../services/project-view'
import { ProjectSession } from '../services/session'

/** A track as its head shows it. */
export const TrackHead = Schema.Struct({
  name: Schema.String,
  colour: Schema.String,
  /** Its instrument's name; none if this build can't play the one it has. */
  instrument: Schema.Option(Schema.String),
  /** As heard: what a control turning them plays over the project's. */
  pan: Schema.Finite,
  volume: Schema.Finite,
  /** Muted in the project, for everyone. */
  mute: Schema.Boolean,
  /** In this page's solo. */
  solo: Schema.Boolean,
  /** Heard now, by the project and this page's solo. */
  heard: Schema.Boolean,
  /** Chosen on this page: the panel shows it, or a clip's notes on it. */
  chosen: Schema.Boolean
})
export type TrackHead = typeof TrackHead.Type

/** A track's head, by its ID; none for a track not live. */
export const TrackHeadShared = coreFamily('TrackHead', Schema.Option(TrackHead), (core, track: Id, get) => {
  const session = core(ProjectSession)
  const heard = (param: StripParamId, value: number) =>
    Option.getOrElse(get(session.held(HoldTarget.TrackStrip({ track, param }))), () => value)
  return Option.map(
    get(session.project.track(track)),
    ({ name, colour, instrument, strip, mute }): TrackHead => ({
      name,
      colour,
      instrument: Option.map(instrument, ({ plugin }) => plugin.label),
      pan: heard('pan', strip.pan),
      volume: heard('volume', strip.volume),
      mute,
      solo: get(session.isSoloed(track)),
      heard: get(session.isHeard(track)),
      chosen: get(core(ProjectView).isChosen(track))
    })
  )
})

/** The track muted for everyone in the project, or heard again: a step of undo. */
export class SetMute extends Command.Service<SetMute>()('arrangement/SetMute', {
  args: { track: storedId, mute: Schema.Boolean }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DomainOps,
      (ops) =>
        ({ track, mute }) =>
          logged(Effect.asVoid(Effect.sync(() => ops.setMute(track, mute))))
    )
  )
}

/** The track into this page's solo, or out of it: no one else hears it so, and undo doesn't take it back. */
export class ToggleSolo extends Command.Service<ToggleSolo>()('arrangement/ToggleSolo', {
  args: { track: storedId }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectSession,
      (session) =>
        ({ track }) =>
          logged(Effect.sync(() => session.toggleSolo(track)))
    )
  )
}

/** The track chosen on this page, the panel showing it: no one else sees it, and undo doesn't take it back. */
export class ChooseTrack extends Command.Service<ChooseTrack>()('arrangement/ChooseTrack', {
  args: { track: storedId }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ track }) =>
          logged(Effect.sync(() => view.show(track)))
    )
  )
}

export const HeadMessage = UiSchema.TaggedEnum({
  ClickedName: { track: storedId },
  /** M, to what it doesn't show: a click on what another tab changed just now doesn't take that back. */
  ClickedMute: { track: storedId, mute: Schema.Boolean },
  ClickedSolo: { track: storedId }
})
export type HeadMessage = typeof HeadMessage.Type

const panParam: Extract<StripParam, { readonly id: 'pan' }> = strip[1]

/** A track's number in the Arrangement, from 1: `01`. */
export const placeText = (row: number) => String(row + 1).padStart(2, '0')

/** How a track's strip sends it on, as a head reads it: `L14 • −3.2 dB`. */
export const mixText = ({ pan, volume }: Pick<TrackHead, 'pan' | 'volume'>) =>
  `${formatShort(panParam, pan)} • ${gainText(volume)}`

const nameHint = ({ name }: TrackHead) => `${name}: click to show it in the panel`

const muteHint = ({ name, mute }: TrackHead) =>
  mute
    ? `${name} is muted for everyone in the project: click to unmute it`
    : `Mute: silence ${name} for everyone in the project`

const soloHint = ({ name, solo }: TrackHead) =>
  solo
    ? `In your solo: you hear ${name} and the other tracks in it. Only for you; click to take it out`
    : `Solo: hear ${name} alone, or with the other tracks in your solo. Only for you, the others hear the project`

/**
 * A track's head, on its row: its colour down the left; its number and name, which chooses it, M and S; its
 * instrument, and how its strip sends it on, dim while the track isn't heard. Chosen, it is lighter.
 */
export const HeadNoDeps = Html.component({
  name: 'Head',
  /** Its row, from 0, of `of`. */
  props: Schema.Struct({ track: storedId, row: Schema.Int, of: Schema.Int }),
  model: Schema.Struct({}),
  message: HeadMessage,
  reads: { head: { owner: TrackHeadShared, select: (_model, { track }) => track } }
}).make({
  init: () => ({}),
  update: {
    ClickedName: ($, { track }) => $.run(ChooseTrack.make({ track })),
    ClickedMute: ($, { track, mute }) => $.run(SetMute.make({ track, mute })),
    ClickedSolo: ($, { track }) => $.run(ToggleSolo.make({ track }))
  },
  view: (h) => {
    const { track, row } = h.props
    // Only the heads in sight are in the list: each says where it is among all, and which track it is.
    const placed = {
      'aria-posinset': String(row + 1),
      'aria-setsize': String(h.props.of),
      'data-track': track
    }
    return Option.match(h.reads.head, {
      // A track gone: empty until the list drops it.
      onNone: () =>
        h.li
          .class('head')
          .attrs(placed)
          .style({ '--row': String(row) }),
      onSome: (head) => {
        // Named with the track's name: a screen reader tells each head's apart.
        const toggle = (does: 'Mute' | 'Solo', on: boolean, hint: string, clicked: HeadMessage) =>
          h.button
            .class('head__btn btn--on')
            .attrs({ type: 'button', 'aria-label': `${does} ${head.name}`, 'aria-pressed': `${on}` as const })
            .attr('data-hint', hint)
            .on('click', clicked)
            .children(does.charAt(0))
        return h.li
          .class('head')
          .attrs(placed)
          .attr('data-unheard', head.heard ? undefined : '')
          .attr('data-chosen', head.chosen ? '' : undefined)
          .style({ '--row': String(row), '--colour': head.colour })
          .children(
            h.div.class('head__line').children(
              h.button
                .class('head__name')
                .attrs({ type: 'button', 'data-hint': nameHint(head) })
                .attr('aria-current', head.chosen ? 'true' : undefined)
                .on('click', HeadMessage.ClickedName({ track }))
                .children(`${placeText(row)} ${head.name}`),
              h.span
                .class('head__buttons')
                .children(
                  toggle('Mute', head.mute, muteHint(head), HeadMessage.ClickedMute({ track, mute: !head.mute })),
                  toggle('Solo', head.solo, soloHint(head), HeadMessage.ClickedSolo({ track }))
                )
            ),
            h.div
              .class('head__line head__sub')
              .children(
                h.span.class('head__instrument').children(Option.getOrElse(head.instrument, () => 'No instrument')),
                h.span
                  .class('head__mix num')
                  .attr('data-hint', `${head.name}'s pan and volume, in the project`)
                  .children(mixText(head))
              )
          )
      }
    })
  }
})

export const Head = HeadNoDeps.pipe(
  Component.provide(Layer.mergeAll(SetMute.layer, ToggleSolo.layer, ChooseTrack.layer))
)
