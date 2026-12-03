import { Schema } from 'effect'
import { Html } from 'effect/ui/html'
import './project.css'

/** A project's page: the transport on top, the Arrangement, and the panel under it. */
export const Project = Html.component({
  name: 'Project',
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.div
      .class('project-page')
      .children(
        h.header.class('transport').attr('aria-label', 'Transport'),
        h.main
          .class('work')
          .children(
            h.section.class('arrangement').attr('aria-label', 'Arrangement'),
            h.section.class('panel').attr('aria-label', 'Panel')
          )
      )
})
