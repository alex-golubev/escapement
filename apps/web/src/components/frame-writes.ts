import { Boolean, Option } from 'effect'

/**
 * Writes for a frame, straight into the DOM past the view, each only on a change. Text goes into the text there: a new
 * node would change the page's tree.
 */
export const setText = (element: HTMLElement | null, text: string) =>
  Option.map(
    Option.filter(Option.fromNullishOr(element), (drawn) => drawn.textContent !== text),
    (drawn) =>
      Option.match(
        Option.filter(
          Option.fromNullishOr(drawn.firstChild),
          (child): child is Text => child instanceof Text && child === drawn.lastChild
        ),
        {
          onNone: () => {
            drawn.textContent = text
          },
          onSome: (written) => {
            written.data = text
          }
        }
      )
  )

/** A custom property of the element's style. */
export const setStyleVar = (element: HTMLElement | null, name: string, value: string) =>
  Option.map(
    Option.filter(Option.fromNullishOr(element), (drawn) => drawn.style.getPropertyValue(name) !== value),
    (drawn) => drawn.style.setProperty(name, value)
  )

/** A `data-` flag of the element, "true" or absent. */
export const setFlag = (element: HTMLElement | null, name: string, on: boolean) =>
  Option.map(
    Option.filter(Option.fromNullishOr(element), (drawn) => drawn.hasAttribute(name) !== on),
    (drawn) =>
      Boolean.match(on, {
        onTrue: () => drawn.setAttribute(name, 'true'),
        onFalse: () => drawn.removeAttribute(name)
      })
  )
