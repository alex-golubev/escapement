import { Option, Schema } from 'effect'
import { Component, Mount, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'
import { Arrangement } from '../arrangement/arrangement'
import { Frames } from '../components/frames'
import { HintInput, idleHint } from '../components/hints'
import { Panel } from '../panel/panel'
import { TransportBar } from '../transport/transport'
import './project.css'

const ProjectMessage = UiSchema.TaggedEnum({
  Hinted: { hint: Schema.Option(Schema.String) }
})

/**
 * A project's page: the transport on top, the Arrangement, the panel under it, and the hint line at its foot; one loop
 * of frames for them all.
 */
export const Project = Html.component({
  name: 'Project',
  model: Schema.Struct({ hint: Schema.Option(Schema.String) }),
  message: ProjectMessage
})
  .make({
    init: () => ({ hint: Option.none() }),
    update: { Hinted: ($, { hint }) => $.evolve({ hint }) },
    view: (h, { hint }) =>
      h.div
        .class('project-page')
        .onMount(HintInput().pipe(Mount.map((hint) => ProjectMessage.Hinted({ hint }))))
        .children(
          TransportBar(h, { key: 'transport' }),
          h.main.class('work').children(Arrangement(h, { key: 'arrangement' }), Panel(h, { key: 'panel' })),
          h.footer
            .class('hint')
            .attr('data-idle', String(Option.isNone(hint)))
            .children(Option.getOrElse(hint, () => idleHint))
        )
  })
  .pipe(Component.provide(Frames.layer))
