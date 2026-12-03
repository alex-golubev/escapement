import { Schema } from 'effect'
import { Component } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Frames } from '../components/frames'
import { TransportBar } from '../transport/transport'
import './project.css'

/** A project's page: the transport on top, the Arrangement, and the panel under it; one loop of frames for them all. */
export const Project = Html.component({
  name: 'Project',
  model: Schema.Struct({}),
  message: Schema.Never
})
  .make({
    init: () => ({}),
    update: ($) => $.model,
    view: (h) =>
      h.div
        .class('project-page')
        .children(
          TransportBar(h, { key: 'transport' }),
          h.main
            .class('work')
            .children(
              h.section.class('arrangement').attr('aria-label', 'Arrangement'),
              h.section.class('panel').attr('aria-label', 'Panel')
            )
        )
  })
  .pipe(Component.provide(Frames.layer))
