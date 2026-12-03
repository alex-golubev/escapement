import { Boolean, Option, Record } from 'effect'
import type { Html } from 'effect/ui/html'
import type { IconNode } from 'lucide'

/** The shapes Lucide draws with, by their tag. */
const shapes = <M>(h: Html.H<M>) =>
  Record.fromEntries([
    ['path', h.path],
    ['circle', h.circle],
    ['rect', h.rect],
    ['line', h.line],
    ['polyline', h.polyline],
    ['polygon', h.polygon],
    ['ellipse', h.ellipse]
  ] as const)

/** A shape's attributes as the page writes them: each a string, none left out. */
const attrsOf = (attrs: IconNode[number][1]) =>
  Record.getSomes(Record.map(attrs, (value) => Option.map(Option.fromUndefinedOr(value), String)))

/** A Lucide icon on its 24 grid, lined in the colour of the text around it, and filled with it too if `filled`. */
export const Icon = <M>(h: Html.H<M>, icon: IconNode, options: { readonly filled?: boolean } = {}) =>
  h.svg
    .attrs({
      viewBox: '0 0 24 24',
      fill: Boolean.match(options.filled ?? false, { onTrue: () => 'currentColor', onFalse: () => 'none' }),
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true'
    })
    .children(
      ...icon.flatMap(([tag, attrs]) =>
        Option.toArray(Option.map(Record.get(shapes(h), tag), (shape) => shape.attrs(attrsOf(attrs))))
      )
    )
