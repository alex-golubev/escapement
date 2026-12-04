import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'
import './box.css'

/** The page's middle, where a box stands a little above the centre. */
export const Stage = <M>(h: Html.H<M>) => h.main.class('stage')

/**
 * A box standing on the page: its line on top says what it is and what of it is shown, with its actions at the right.
 * What it holds comes after, as the caller's children.
 */
export const Box = <M, A extends View.Children<M>>(
  h: Html.H<M>,
  options: { readonly title: string; readonly what: string; readonly actions: A }
) =>
  h.section
    .class('box')
    .children(
      h.header
        .class('box__head')
        .children(
          h.span.class('box__title').children(options.title),
          h.span.class('box__sep').attr('aria-hidden', 'true').children('|'),
          h.span.class('box__what').children(options.what),
          h.div.class('box__actions').children(options.actions)
        )
    )

/** What went wrong, at the box's foot: a red square and a line. */
export const BoxAlarm = <M>(h: Html.H<M>) => h.p.class('box__alarm').attr('role', 'alert')

/** A plain line in the box. */
export const BoxText = <M>(h: Html.H<M>) => h.p.class('box__text')
