import { ticksPerQuarter } from '@escapement/engine-description'
import { barTicks } from '@escapement/model'
import { Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { setStyleVar } from '../components/frame-writes'
import { frameMount, heardOf } from '../components/frames'
import './arrangement.css'

/** The bars the ruler numbers, the lanes' lines as far: wider than a window gets, as the ruler doesn't scroll. */
export const rulerBars = 64

const barBeats = barTicks / ticksPerQuarter

/** A bar's number on the ruler, from 0, written as where it starts: `01.01.00`. */
export const barText = (bar: number) => `${String(bar + 1).padStart(2, '0')}.01.00`

/** Where the arrangement is heard, in bars from its start, as the playhead's `--at`. */
export const DrawPlayhead = frameMount('DrawPlayhead', (playhead) => ({ frame }) => {
  setStyleVar(playhead, '--at', String(heardOf(frame).tick / barTicks))
})

/**
 * The tracks' heads on the left, the bars along the ruler and down the lanes, and the playhead across them, drawn
 * every frame; no track shown yet.
 */
export const Arrangement = Html.component({
  name: 'Arrangement',
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.section
      .class('arrangement')
      .attr('aria-label', 'Arrangement')
      .style({ '--beats': String(barBeats), '--bars': String(rulerBars) })
      .children(
        h.div
          .class('arrangement__corner cap')
          .children(h.span.children('Track name'), h.span.children('In / Pan · Vol')),
        h.div
          .class('ruler')
          .attr('aria-hidden', 'true')
          .children(
            ...Array.from({ length: rulerBars }, (_, bar) => h.span.class('ruler__bar').children(barText(bar)))
          ),
        h.div.class('heads'),
        h.div.class('lanes'),
        h.div.class('playhead').attr('aria-hidden', 'true').onMount(DrawPlayhead())
      )
})
