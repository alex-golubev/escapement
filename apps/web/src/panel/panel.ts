import type { Id } from '@escapement/model'
import { Effect, Option, Schema } from 'effect'
import { Command, Component, Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { ChevronDown } from 'lucide'
import { beatText } from '../components/beats'
import { Icon } from '../components/icons'
import { logged } from '../components/logged'
import { coreShared } from '../queries/core-shared'
import { ProjectView } from '../services/project-view'
import { ProjectSession } from '../services/session'
import { firstView, PanelHeight, Shown } from '../services/view-store'
import { BorderEvent, BorderInput, keyed, placed } from './border'
import './panel.css'

/** How high the view has the panel, from the page's first drawing on. */
export const PanelShared = coreShared('PanelHeight', PanelHeight, (core, get) => get(core(ProjectView).panel))

/** What the panel shows: a track, or the notes of a clip from `tick`; named by the track, the one whose clip it is. */
export const PanelShows = Schema.TaggedUnion({
  Track: { name: Schema.String },
  Notes: { name: Schema.String, tick: Schema.Int }
})
export type PanelShows = typeof PanelShows.Type

/** What the panel shows; none while nothing is. */
export const ShowsShared = coreShared('PanelShows', Schema.Option(PanelShows), (core, get) => {
  const { project } = core(ProjectSession)
  const named = (track: Id) => Option.map(get(project.track(track)), ({ name }) => name)
  return Option.flatMap(get(core(ProjectView).below), (shown) =>
    Shown.match(shown, {
      Track: ({ track }) => Option.map(named(track), (name) => PanelShows.cases.Track.make({ name })),
      Notes: ({ clip }) =>
        Option.flatMap(get(project.clip(clip)), ({ track, tick }) =>
          Option.map(named(track), (name) => PanelShows.cases.Notes.make({ name, tick }))
        )
    })
  )
})

export const PanelMessage = UiSchema.TaggedEnum({
  Bordered: { event: BorderEvent },
  ClickedFold: {},
  PlacedPanel: { placement: Schema.Int }
})

/** The panel as high as it was left, or folded: kept for the project, as the view is. Done, it tells its `placement`. */
export class PlacePanel extends Command.Service<PlacePanel>()('panel/PlacePanel', {
  args: { panel: PanelHeight, placement: Schema.Int },
  success: PanelMessage
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ProjectView,
      (view) =>
        ({ panel, placement }) =>
          logged(Effect.sync(() => view.resized(panel.share, panel.folded))).pipe(
            Effect.as(PanelMessage.PlacedPanel({ placement }))
          )
    )
  )
}

/**
 * The panel as shown over the view's: while its border is held, grabbed `grab` below its top edge, in a share of the
 * room; placed, until its placement is done, as the view doesn't have it at once.
 */
const Draft = Schema.TaggedUnion({
  Held: { grab: Schema.Finite, panel: PanelHeight },
  Placed: { panel: PanelHeight, placement: Schema.Int }
})
type Draft = typeof Draft.Type

const PanelModel = Schema.Struct({
  draft: Schema.Option(Draft),
  /** The number of its last placement. */
  placements: Schema.Int
})
type PanelModel = typeof PanelModel.Type

/** What the panel shows: its draft, or how the view has it. */
const shown = (draft: Option.Option<Draft>, view: PanelHeight) =>
  Option.match(draft, { onNone: () => view, onSome: ({ panel }) => panel })

const holding = (draft: Option.Option<Draft>) => Option.exists(draft, Draft.guards.Held)

/** `panel` placed by its next number, shown as placed until that placement is done. */
const placing = ({ placements }: PanelModel, panel: PanelHeight) => {
  const placement = placements + 1
  return {
    model: { draft: Option.some(Draft.cases.Placed.make({ panel, placement })), placements: placement },
    command: PlacePanel.make({ panel, placement })
  }
}

/** What of its track the panel shows, as its line names it: a clip by where it starts. */
const whatText = (shows: PanelShows) =>
  PanelShows.match(shows, { Track: () => 'Devices', Notes: ({ tick }) => `Notes · ${beatText(tick)}` })

/** What opens under the panel's line, for what it shows. */
const opensHere = (shows: Option.Option<PanelShows>) =>
  Option.match(shows, {
    onNone: () => "A track's devices and a clip's notes open here",
    onSome: (shows) =>
      PanelShows.match(shows, {
        Track: ({ name }) => `${name}'s devices open here`,
        Notes: () => "The clip's notes open here"
      })
  })

const borderHint = `Drag to make the panel higher or lower, past its least to fold it; double-click for ${firstView.panel.share}% again`

/**
 * Under the middle: a line naming what the panel shows, folded too, with an arrow folding it to the line. Its top border
 * is dragged or moved by the arrow keys; held, the panel follows it, and the view keeps it once let go. While the
 * pointer holds it, the keys, a double click and the arrow wait.
 */
export const PanelNoDeps = Html.component({
  name: 'Panel',
  model: PanelModel,
  message: PanelMessage,
  reads: { panel: PanelShared, shows: ShowsShared }
}).make({
  init: () => ({ draft: Option.none(), placements: 0 }),
  update: {
    Bordered: ($, { event }) => {
      const now = shown($.model.draft, $.reads.panel)
      const held = Option.filter($.model.draft, Draft.guards.Held)
      const place = (panel: PanelHeight) => {
        const { model, command } = placing($.model, panel)
        return $.evolve(model).run(command)
      }
      const unlessHeld = (panel: () => PanelHeight) =>
        Option.match(held, { onNone: () => place(panel()), onSome: () => $.model })
      return BorderEvent.match(event, {
        Pressed: ({ grab }) => $.evolve({ draft: Option.some(Draft.cases.Held.make({ grab, panel: now })) }),
        // Folded, it keeps the share the view has, not one it passed on the way.
        Dragged: ({ at, least }) =>
          Option.match(held, {
            onNone: () => $.model,
            onSome: ({ grab }) =>
              $.evolve({
                draft: Option.some(
                  Draft.cases.Held.make({ grab, panel: placed(at + grab, least, $.reads.panel.share) })
                )
              })
          }),
        LetGo: () => Option.match(held, { onNone: () => $.model, onSome: ({ panel }) => place(panel) }),
        Keyed: ({ key, least }) => unlessHeld(() => keyed(now, key, least)),
        DoubleClicked: () => unlessHeld(() => firstView.panel)
      })
    },
    ClickedFold: ($) => {
      if (holding($.model.draft)) return $.model
      const now = shown($.model.draft, $.reads.panel)
      const { model, command } = placing($.model, { ...now, folded: !now.folded })
      return $.evolve(model).run(command)
    },
    // What the view has now, folded with the share it keeps, shows once no later placement is under way.
    PlacedPanel: ($, { placement }) =>
      $.evolve({
        draft: Option.filter($.model.draft, (draft) => !(Draft.guards.Placed(draft) && draft.placement === placement))
      })
  },
  view: (h, model) => {
    const { share, folded } = shown(model.draft, h.reads.panel)
    const shows = h.reads.shows
    return h.section
      .class('panel')
      .attrs({
        'aria-label': Option.match(shows, { onNone: () => 'Nothing chosen', onSome: ({ name }) => name }),
        'data-folded': String(folded)
      })
      .style({ '--share': String(share) })
      .children(
        h.div
          .class('border')
          .attrs({
            role: 'separator',
            tabindex: '0',
            'aria-orientation': 'horizontal',
            'aria-label': "Panel's height",
            'aria-valuenow': String(folded ? 0 : Math.round(share)),
            'aria-valuetext': folded ? 'Folded' : `${Math.round(share)}%`,
            'data-held': String(holding(model.draft)),
            'data-hint': borderHint
          })
          .onMount(BorderInput().pipe(Mount.map((event) => PanelMessage.Bordered({ event })))),
        h.div.class('panel__line').children(
          ...Option.match(shows, {
            onNone: () => [h.span.class('panel__what').children('Nothing chosen')],
            onSome: (shows) => [
              h.span.class('panel__name').children(shows.name),
              h.span.class('panel__sep').attr('aria-hidden', 'true').children('|'),
              h.span.class('panel__what').children(whatText(shows))
            ]
          }),
          h.button
            .class('btn btn--icon panel__fold')
            .attrs({
              type: 'button',
              'aria-expanded': `${!folded}` as const,
              ...(folded
                ? { 'aria-label': 'Unfold the panel', 'data-hint': 'Unfold the panel to the height it had' }
                : {
                    'aria-label': 'Fold the panel',
                    'data-hint': 'Fold the panel to this line, for the middle to have the room'
                  })
            })
            .on('click', PanelMessage.ClickedFold())
            .children(Icon(h, ChevronDown))
        ),
        folded ? null : h.p.class('panel__none').children(opensHere(shows))
      )
  }
})

export const Panel = PanelNoDeps.pipe(Component.provide(PlacePanel.layer))
