import { Effect } from 'effect'
import { Command } from 'effect/ui'
import type { Html } from 'effect/ui/html'

/** As long as a name gets, as every name typed in the app. */
export const nameLength = 80

/** Whether the page's window holds the focus: a field left for another window stays, to come back to. */
export const CheckWindowFocus = Command.make('components/CheckWindowFocus', {}, () =>
  Effect.sync(() => document.hasFocus())
)

/** F2 alone, as the key that starts typing a name over; not while an input method composes. */
export const isRenameKey = ({ key, shift, ctrl, alt, meta, composing }: Html.KeyPayload) =>
  key === 'F2' && !shift && !ctrl && !alt && !meta && !composing

/** What a name field tells, as its component's messages. */
interface Tells<M> {
  readonly typed: (draft: string) => M
  readonly escaped: M
  readonly left: M
}

/**
 * A name typed over where it is shown, as `draft`: each change of it `typed`; Escape, unless it ends an input method's
 * composing, which only drops what was composed, `escaped`; the focus gone, `left`.
 */
export const NameField = <M>(h: Html.H<M>, draft: string, { typed, escaped, left }: Tells<M>) =>
  h.input
    .attrs({ autocomplete: 'off', spellcheck: 'false', maxlength: `${nameLength}` })
    .value(draft)
    .on('input', ({ value }) => typed(value))
    .on('keydown', ({ key, composing }) => (key === 'Escape' && !composing ? escaped : undefined), {
      preventDefault: true
    })
    .on('blur', left)
