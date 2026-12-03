import { ticksPerQuarter } from '@escapement/engine-description'
import { barTicks } from '@escapement/model'
import { Schema } from 'effect'
import { Html } from 'effect/ui/html'
import { setText } from '../components/frame-writes'
import { frameMount, heardOf } from '../components/frames'

const padded = (value: number, digits: number) => String(value).padStart(digits, '0')

/** Where a tick of the arrangement is, from 1: its bar, three digits; its beat, two; its tick in the beat, three. */
export const positionText = (tick: number) => {
  const whole = Math.floor(tick)
  return {
    bar: padded(Math.floor(whole / barTicks) + 1, 3),
    beat: padded(Math.floor((whole % barTicks) / ticksPerQuarter) + 1, 2),
    tick: padded(whole % ticksPerQuarter, 3)
  }
}

/** How long into the arrangement a tick is at the tempo: minutes, seconds and milliseconds, as `00:32.480`. */
export const timeText = (tick: number, tempo: number) => {
  const milliseconds = Math.floor((tick * 60_000) / (tempo * ticksPerQuarter))
  const seconds = Math.floor(milliseconds / 1000)
  return `${padded(Math.floor(seconds / 60), 2)}:${padded(seconds % 60, 2)}.${padded(milliseconds % 1000, 3)}`
}

export const DrawPosition = frameMount('DrawPosition', (field) => {
  const part = (name: string) => field.querySelector<HTMLElement>(`.position__${name}`)
  const parts = { bar: part('bar'), beat: part('beat'), tick: part('tick') }
  return ({ frame }) => {
    const position = positionText(heardOf(frame).tick)
    setText(parts.bar, position.bar)
    setText(parts.beat, position.beat)
    setText(parts.tick, position.tick)
  }
})

export const DrawTime = frameMount('DrawTime', (value) => ({ frame }) => {
  const { tick, tempo } = heardOf(frame)
  setText(value, timeText(tick, tempo))
})

/** Before any frame: where a new engine stands. */
const standing = heardOf(undefined)

/** Where the arrangement is heard, in bars and in time, drawn every frame; stopped, where Play starts. */
export const Clock = Html.component({
  name: 'Clock',
  model: Schema.Struct({}),
  message: Schema.Never
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) => {
    const start = positionText(standing.tick)
    return h.div.class('clock').children(
      h.span
        .class('field field--readout')
        .attrs({
          role: 'timer',
          'aria-label': 'Position',
          'data-hint':
            'Position: the bar, the beat and the tick heard, or where Play starts. Only yours: each tab plays on its own'
        })
        .onMount(DrawPosition())
        .children(
          h.span.class('field__name').attr('aria-hidden', 'true').children('BAR'),
          h.span.class('position__bar').children(start.bar),
          h.span.class('field__dot').children('.'),
          h.span.class('position__beat').children(start.beat),
          h.span.class('field__dot').children('.'),
          h.span.class('field__fine position__tick').children(start.tick)
        ),
      h.span
        .class('field field--readout time')
        .attrs({
          role: 'timer',
          'aria-label': 'Time',
          'data-hint': "Time: how far into the arrangement the position is, at the project's tempo"
        })
        .children(
          h.span.class('field__name').attr('aria-hidden', 'true').children('TIME'),
          h.span.class('field__value').onMount(DrawTime()).children(timeText(standing.tick, standing.tempo))
        )
    )
  }
})
