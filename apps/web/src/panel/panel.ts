import { Boolean, Effect, Option, Schema } from 'effect'
import { Command, Component, Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ChevronDown } from 'lucide'
import { Icon } from '../components/icons'
import { logged } from '../components/logged'
import { coreAtom } from '../queries/core-atom'
import { ProjectView } from '../services/project-view'
import { firstView, PanelHeight } from '../services/view-store'
import { BorderEvent, BorderInput, keyed, placed } from './border'
import './panel.css'

/** The panel as high as it was left, or folded: kept for the project, as the view is. */
export class PlacePanel extends Command.Service<PlacePanel>()('panel/PlacePanel', {
  args: { panel: PanelHeight }
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ panel }) =>
          logged(Effect.sync(() => view.resized(panel.share, panel.folded)))
    )
  )
}

export const PanelMessage = UiSchema.TaggedEnum({
  ChangedPanel: { panel: PanelHeight },
  Bordered: { event: BorderEvent },
  DoubleClickedBorder: {},
  ClickedFold: {}
})

/** The border held: where, below the panel's top edge, in a share of the room, and where it has the panel now. */
const Held = Schema.Struct({ grab: Schema.Finite, panel: PanelHeight })

const PanelModel = Schema.Struct({
  /** As the view keeps it: folded by the border, the panel unfolds to its share. */
  panel: PanelHeight,
  /** Shown over `panel` until let go. */
  held: Schema.Option(Held)
})

const borderHint = `Drag to make the panel higher or lower, past its least to fold it; double-click for ${firstView.panel.share}% again`

/**
 * Under the middle: a line saying what the panel shows, nothing yet, with an arrow folding it to the line. Its top
 * border is dragged or moved by the arrow keys; held, the panel follows it, and is kept once let go.
 */
export const PanelNoDeps = Html.component({
  name: 'Panel',
  model: PanelModel,
  message: PanelMessage
}).make({
  init: () => ({ panel: firstView.panel, held: Option.none() }),
  update: {
    ChangedPanel: ($, { panel }) => $.evolve({ panel }),
    Bordered: ($, { event }) =>
      BorderEvent.match(event, {
        Pressed: ({ grab }) => $.evolve({ held: Option.some({ grab, panel: $.model.panel }) }),
        Dragged: ({ at, least }) =>
          Option.match($.model.held, {
            onNone: () => $.model,
            onSome: (held) =>
              $.evolve({ held: Option.some({ ...held, panel: placed(at + held.grab, least, $.model.panel.share) }) })
          }),
        // Taken as kept at once: the view sends nothing when it keeps what it had.
        LetGo: () =>
          Option.match($.model.held, {
            onNone: () => $.model,
            onSome: ({ panel }) => $.evolve({ panel, held: Option.none() }).run(PlacePanel.make({ panel }))
          }),
        Keyed: ({ key, least }) => {
          const panel = keyed($.model.panel, key, least)
          return $.evolve({ panel }).run(PlacePanel.make({ panel }))
        }
      }),
    DoubleClickedBorder: ($) => $.evolve({ panel: firstView.panel }).run(PlacePanel.make({ panel: firstView.panel })),
    ClickedFold: ($) => {
      const panel = { ...$.model.panel, folded: !$.model.panel.folded }
      return $.evolve({ panel }).run(PlacePanel.make({ panel }))
    }
  },
  view: (h, model) => {
    const { share, folded } = Option.match(model.held, { onNone: () => model.panel, onSome: ({ panel }) => panel })
    return h.section
      .class('panel')
      .attrs({ 'aria-label': 'Nothing chosen', 'data-folded': String(folded) })
      .style({ '--share': String(share) })
      .children(
        h.div
          .class('border')
          .attrs({
            role: 'separator',
            tabindex: '0',
            'aria-orientation': 'horizontal',
            'aria-label': "Panel's height",
            'aria-valuenow': String(Boolean.match(folded, { onTrue: () => 0, onFalse: () => Math.round(share) })),
            'aria-valuetext': Boolean.match(folded, { onTrue: () => 'Folded', onFalse: () => `${Math.round(share)}%` }),
            'data-held': String(Option.isSome(model.held)),
            'data-hint': borderHint
          })
          .on('dblclick', PanelMessage.DoubleClickedBorder())
          .onMount(BorderInput().pipe(Mount.map((event) => PanelMessage.Bordered({ event })))),
        h.div.class('panel__line').children(
          h.span.class('panel__what').children('Nothing chosen'),
          h.button
            .class('btn btn--icon panel__fold')
            .attrs({
              type: 'button',
              'aria-expanded': `${!folded}` as const,
              ...Boolean.match(folded, {
                onTrue: () => ({
                  'aria-label': 'Unfold the panel',
                  'data-hint': 'Unfold the panel to the height it had'
                }),
                onFalse: () => ({
                  'aria-label': 'Fold the panel',
                  'data-hint': 'Fold the panel to this line, for the middle to have the room'
                })
              })
            })
            .on('click', PanelMessage.ClickedFold())
            .children(Icon(h, ChevronDown))
        ),
        Boolean.match(folded, {
          onTrue: () => null,
          onFalse: () => h.p.class('panel__none').children("A track's devices and a clip's notes open here")
        })
      )
  },
  subscriptions: () => [
    coreAtom(
      'panel',
      ProjectView,
      (view) => view.panel,
      (panel) => PanelMessage.ChangedPanel({ panel })
    )
  ]
})

export const Panel = PanelNoDeps.pipe(Component.provide(PlacePanel.layer))
