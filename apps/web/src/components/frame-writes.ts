/**
 * Writes for a frame, straight into the DOM past the view, each only on a change. Text goes into the text there: a new
 * node would change the page's tree.
 */
export const setText = (element: HTMLElement | null, text: string) => {
  if (element === null || element.textContent === text) return
  const written = element.firstChild
  if (written instanceof Text && written === element.lastChild) {
    written.data = text
  } else {
    element.textContent = text
  }
}

export const setStyleVar = (element: HTMLElement | null, name: string, value: string) => {
  if (element !== null && element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value)
}

/** A `data-` flag of the element, "true" or absent. */
export const setFlag = (element: HTMLElement | null, name: string, on: boolean) => {
  if (element === null || element.hasAttribute(name) === on) return
  if (on) {
    element.setAttribute(name, 'true')
  } else {
    element.removeAttribute(name)
  }
}
