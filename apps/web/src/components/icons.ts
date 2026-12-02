import type { Html } from 'effect/ui/html'

/** A line icon on a 24 grid, in the colour of the text around it. */
const Lined = <M>(h: Html.H<M>) =>
  h.svg.attrs({
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'aria-hidden': 'true'
  })

export const PlusIcon = <M>(h: Html.H<M>) =>
  Lined(h).children(h.path.attr('d', 'M5 12h14'), h.path.attr('d', 'M12 5v14'))

/** Three dots in a row: there is more to do with this. */
export const MoreIcon = <M>(h: Html.H<M>) =>
  h.svg
    .attrs({ viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' })
    .children(...['5', '12', '19'].map((cx) => h.circle.attrs({ cx, cy: '12', r: '1.6' })))
