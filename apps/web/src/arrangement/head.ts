import { formatShort, gainText, type StripParam, type StripParamId, strip } from '@escapement/engine-description'
import { HoldTarget, type Id, storedId } from '@escapement/model'
import { Effect, Layer, Match, Option, Schema } from 'effect'
import { Command, Component, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'
import { Menu } from 'effect/ui/kit'
import { Ellipsis } from 'lucide'
import { Icon } from '../components/icons'
import { logged } from '../components/logged'
import { CheckWindowFocus, isRenameKey, NameField } from '../components/name-field'
import { askedAt, MenuAt, MenuKey, openAt } from '../components/popup-menu'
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

/** The track named so, without the spaces around: a step of undo. A name left empty, or as it was, changes nothing. */
export class RenameTrack extends Command.Service<RenameTrack>()('arrangement/RenameTrack', {
  args: { track: storedId, name: Schema.String }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DomainOps,
      (ops) =>
        ({ track, name }) =>
          logged(Effect.asVoid(Effect.sync(() => ops.renameTrack(track, name))))
    )
  )
}

/** The track and its clips taken away: a step of undo, which brings them back. */
export class DeleteTrack extends Command.Service<DeleteTrack>()('arrangement/DeleteTrack', {
  args: { track: storedId }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      DomainOps,
      (ops) =>
        ({ track }) =>
          logged(Effect.asVoid(Effect.sync(() => ops.deleteTrack(track))))
    )
  )
}

export const HeadMessage = UiSchema.TaggedEnum({
  ClickedName: { track: storedId },
  /** M, to what it doesn't show: a click on what another tab changed just now doesn't take that back. */
  ClickedMute: { track: storedId, mute: Schema.Boolean },
  ClickedSolo: { track: storedId },
  RequestedOpenMenu: { at: MenuAt },
  RequestedCloseMenu: {},
  /** From the menu, F2 in the head, or a double click on the name. */
  RequestedRename: {},
  PickedDelete: {},
  UpdatedNameField: { draft: Schema.String },
  SubmittedNameForm: {},
  BlurredNameField: {},
  /** After the field lost the focus: whether the page's window kept it, or another window took it. */
  CheckedWindowFocus: { focused: Schema.Boolean },
  PressedEscapeInNameField: {}
})
export type HeadMessage = typeof HeadMessage.Type

const panParam: Extract<StripParam, { readonly id: 'pan' }> = strip[1]

/** A track's number in the Arrangement, from 1: `01`. */
export const placeText = (row: number) => String(row + 1).padStart(2, '0')

/** How a track's strip sends it on, as a head reads it: `L14 • −3.2 dB`. */
export const mixText = ({ pan, volume }: Pick<TrackHead, 'pan' | 'volume'>) =>
  `${formatShort(panParam, pan)} • ${gainText(volume)}`

const nameHint = ({ name }: TrackHead) =>
  `${name}: click to show it in the panel, double-click to rename; right-click for more`

const muteHint = ({ name, mute }: TrackHead) =>
  mute
    ? `${name} is muted for everyone in the project: click to unmute it`
    : `Mute: silence ${name} for everyone in the project`

const soloHint = ({ name, solo }: TrackHead) =>
  solo
    ? `In your solo: you hear ${name} and the other tracks in it. Only for you; click to take it out`
    : `Solo: hear ${name} alone, or with the other tracks in your solo. Only for you, the others hear the project`

const headItems = [
  { value: 'rename', label: 'Rename' },
  { value: 'delete', label: 'Delete' }
]

/** F2 renames the track, from anywhere in its head. */
const renameKey = (press: Html.KeyPayload) => (isRenameKey(press) ? HeadMessage.RequestedRename() : undefined)

/** Its name, which chooses it. */
const HeadName = Html.ref('HeadName', 'button')

const HeadField = Html.ref('HeadField', 'input')

/** Back on the name once its field goes, so the keys carry on from there. */
const backToName = HtmlCommand.Focus.make({ ref: HeadName }).pipe(Command.asNoop)

const HeadDef = Html.component({
  name: 'Head',
  /** Its row, from 0, of `of`. */
  props: Schema.Struct({ track: storedId, row: Schema.Int, of: Schema.Int }),
  model: Schema.Struct({
    /** Where its menu is open. */
    menu: Schema.Option(MenuAt),
    /** Its name as typed over, while it is. */
    draft: Schema.Option(Schema.String)
  }),
  message: HeadMessage,
  reads: { head: { owner: TrackHeadShared, select: (_model, { track }) => track } }
})

/** The name typed given to the track, which keeps it without the spaces around; the field gone. */
const renamed = HeadDef.update(($) =>
  $.evolve({ draft: Option.none() }).run(
    ...Option.toArray(Option.map($.model.draft, (name) => RenameTrack.make({ track: $.props.track, name })))
  )
)

/**
 * A track's head, on its row: its colour down the left; its number and name, which chooses it, ⋯, M and S; its
 * instrument, and how its strip sends it on, dim while the track isn't heard. Chosen, it is lighter. ⋯ or a right click
 * opens its menu, to rename or delete the track; F2 or a double click on the name renames it, typed over in place.
 */
export const HeadNoDeps = HeadDef.make({
  init: () => ({ menu: Option.none(), draft: Option.none() }),
  update: {
    ClickedName: ($, { track }) => $.run(ChooseTrack.make({ track })),
    ClickedMute: ($, { track, mute }) => $.run(SetMute.make({ track, mute })),
    ClickedSolo: ($, { track }) => $.run(ToggleSolo.make({ track })),
    RequestedOpenMenu: ($, { at }) => $.evolve({ menu: Option.some(at) }),
    RequestedCloseMenu: ($) => $.evolve({ menu: Option.none() }),
    RequestedRename: ($) =>
      Option.match($.reads.head, {
        onNone: () => $.model,
        onSome: ({ name }) =>
          $.evolve({ draft: Option.some(name) }).run(
            HtmlCommand.Focus.make({ ref: HeadField }).pipe(Command.asNoop),
            HtmlCommand.Select.make({ ref: HeadField }).pipe(Command.asNoop)
          )
      }),
    PickedDelete: ($) => $.run(DeleteTrack.make({ track: $.props.track })),
    UpdatedNameField: ($, { draft }) => $.evolve({ draft: Option.map($.model.draft, () => draft) }),
    SubmittedNameForm: ($, message) => renamed($, message).run(backToName),
    BlurredNameField: ($) =>
      $.run(CheckWindowFocus.make().pipe(Command.map((focused) => HeadMessage.CheckedWindowFocus({ focused })))),
    // Leaving the field for another place on the page keeps what was typed, as Enter does, and the focus stays where it
    // went; leaving it for another window keeps the field, to come back to.
    CheckedWindowFocus: ($, message) => (message.focused ? renamed($, message) : $.model),
    PressedEscapeInNameField: ($) => $.evolve({ draft: Option.none() }).run(backToName)
  },
  view: (h, model) => {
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
        const name = Option.match(model.draft, {
          onNone: () =>
            h.button
              .ref(HeadName)
              .class('head__name')
              .attrs({ type: 'button', 'data-hint': nameHint(head) })
              .attr('aria-current', head.chosen ? 'true' : undefined)
              .on('click', HeadMessage.ClickedName({ track }))
              .on('dblclick', HeadMessage.RequestedRename())
              .children(`${placeText(row)} ${head.name}`),
          onSome: (draft) =>
            h.form
              .class('head__form')
              .on('submit', HeadMessage.SubmittedNameForm())
              .children(
                h.span.class('head__place').children(placeText(row)),
                NameField(h, draft, {
                  typed: (draft) => HeadMessage.UpdatedNameField({ draft }),
                  escaped: HeadMessage.PressedEscapeInNameField(),
                  left: HeadMessage.BlurredNameField()
                })
                  .ref(HeadField)
                  .class('head__rename')
                  .attrs({
                    'aria-label': "Track's name",
                    'data-hint': "The track's name: Enter keeps it, Escape leaves the one it had"
                  })
              )
        })
        // Its own tab stops are its name, ⋯, M and S: it takes the focus only from a click.
        const body = h.div.class('head__body').attr('tabindex', '-1')
        return Menu(h, {
          key: 'menu',
          props: { items: headItems, ...openAt(model.menu) },
          onEmit: {
            RequestedOpen: ({ triggerId }) => HeadMessage.RequestedOpenMenu({ at: askedAt(triggerId) }),
            RequestedClose: () => HeadMessage.RequestedCloseMenu(),
            Picked: ({ value }) =>
              Match.value(value).pipe(
                Match.when('rename', () => HeadMessage.RequestedRename()),
                Match.when('delete', () => HeadMessage.PickedDelete()),
                Match.orElse(() => undefined)
              ),
            Highlighted: () => undefined,
            RequestedQuery: () => undefined,
            Settled: () => undefined
          },
          view: (menu) =>
            h.li
              .class('head')
              .attrs(placed)
              .attr('data-unheard', head.heard ? undefined : '')
              .attr('data-chosen', head.chosen ? '' : undefined)
              .style({ '--row': String(row), '--colour': head.colour })
              .children(
                // While its name is typed over, a right click or a long press gives the field the browser's own
                // menu, to cut and paste.
                (Option.isSome(model.draft) ? body : menu.contextTrigger(body)).on('keydown', renameKey).children(
                  h.div.class('head__line').children(
                    name,
                    h.span.class('head__buttons').children(
                      menu
                        .trigger({
                          element: h.button
                            .id(`more-${track}`)
                            .class('head__btn head__more')
                            .attrs({
                              'aria-label': `More for ${head.name}`,
                              'data-hint': `More: rename or delete ${head.name}`
                            })
                            .on('keydown', renameKey)
                        })
                        .children(Icon(h, Ellipsis)),
                      toggle('Mute', head.mute, muteHint(head), HeadMessage.ClickedMute({ track, mute: !head.mute })),
                      toggle('Solo', head.solo, soloHint(head), HeadMessage.ClickedSolo({ track }))
                    )
                  ),
                  h.div
                    .class('head__line head__sub')
                    .children(
                      h.span
                        .class('head__instrument')
                        .children(Option.getOrElse(head.instrument, () => 'No instrument')),
                      h.span
                        .class('head__mix num')
                        .attr('data-hint', `${head.name}'s pan and volume, in the project`)
                        .children(mixText(head))
                    )
                ),
                menu.positioner(h.div.class('popup-menu-place')).children(
                  menu.popup(h.div.class('popup-menu')).children(
                    h.div.class('popup-menu__title').children(head.name),
                    menu
                      .item({
                        element: h.div.class('popup-menu__item').attrs({
                          'aria-keyshortcuts': 'F2',
                          'data-hint': 'Rename the track: type over its name in the head'
                        }),
                        value: 'rename'
                      })
                      .children('Rename', MenuKey(h, 'F2')),
                    menu.separator(h.div.class('popup-menu__line')),
                    menu
                      .item({
                        element: h.div
                          .class('popup-menu__item')
                          .attr('data-hint', 'Delete the track and its clips; Undo brings them back'),
                        value: 'delete'
                      })
                      .children('Delete')
                  )
                )
              )
        })
      }
    })
  }
})

export const Head = HeadNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(SetMute.layer, ToggleSolo.layer, ChooseTrack.layer, RenameTrack.layer, DeleteTrack.layer)
  )
)
