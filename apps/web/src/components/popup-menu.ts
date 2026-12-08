import { Option, Schema } from 'effect'
import type { Html } from 'effect/ui/html'
import './popup-menu.css'

/** Where a menu opened: under its ⋯, or where what it acts on was right-clicked. */
export const MenuAt = Schema.Literals(['more', 'pointer'])
export type MenuAt = typeof MenuAt.Type

/** Under ⋯, the menu's right edge on the button's; at the pointer, the menu places itself. */
const placements: Record<MenuAt, { readonly align?: 'end'; readonly sideOffset?: number }> = {
  more: { align: 'end', sideOffset: 2 },
  pointer: {}
}

/** A menu's props for where it is open, if it is. */
export const openAt = (at: Option.Option<MenuAt>) =>
  Option.match(at, { onNone: () => ({ open: false }), onSome: (at) => ({ open: true, ...placements[at] }) })

/** Where a menu asked to open from: only ⋯ has an ID of its own. */
export const askedAt = (triggerId: string | null): MenuAt =>
  Option.match(Option.fromNullishOr(triggerId), { onNone: () => 'pointer', onSome: () => 'more' })

/** The key that does an item's work, at its right: a screen reader tells it from the item's `aria-keyshortcuts`. */
export const MenuKey = <M>(h: Html.H<M>, key: string) =>
  h.span.class('popup-menu__key').attr('aria-hidden', 'true').children(key)
