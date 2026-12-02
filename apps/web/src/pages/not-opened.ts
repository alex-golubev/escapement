import { Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { Panel, PanelAlarm, PanelText, Stage } from '../components/panel'
import { listUnavailable } from '../projects/projects'
import { appBase } from '../services/address'

const Reason = Schema.Literals(['NotInBrowser', 'ListUnavailable'])

const ProjectsLink = <M>(h: Html.H<M>) => h.a.class('btn').attr('href', appBase).children('Projects')

/** What the page says for each reason, at `address`: reading it again is going there again. */
const panels = {
  NotInBrowser: <M>(h: Html.H<M>) =>
    Panel(h, { title: 'Project', what: 'Not in this browser', actions: [ProjectsLink(h)] }).children(
      PanelText(h).children(
        "Its address names a project this browser doesn't keep. The projects it keeps are on the list."
      )
    ),
  ListUnavailable: <M>(h: Html.H<M>, address: string) =>
    Panel(h, {
      title: 'Project',
      what: "Didn't open",
      actions: [h.a.class('btn').attr('href', address).children('Reload'), ProjectsLink(h)]
    }).children(PanelAlarm(h).children(listUnavailable))
}

/** A project's page that didn't open: its address names no project here, or the list didn't answer. */
export const NotOpened = Html.component({
  name: 'NotOpened',
  props: Schema.Struct({ reason: Reason, address: Schema.String }),
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => Stage(h).children(panels[h.props.reason](h, h.props.address))
})
