// @vitest-environment happy-dom
import { expect, test } from 'vitest'
import { setFlag, setStyleVar, setText } from '../../src/components/frame-writes'

test("a text written on every frame goes into the element's own text, the page's tree unchanged", () => {
  const shown = document.createElement('span')
  shown.textContent = '001'
  document.body.append(shown)
  const text = shown.firstChild
  const changes = new MutationObserver(() => {})
  changes.observe(document.body, { subtree: true, childList: true })
  setText(shown, '002')
  setText(shown, '002')
  expect([shown.textContent, shown.firstChild === text, changes.takeRecords()]).toEqual(['002', true, []])
  changes.disconnect()
  // An empty one gets its text.
  const empty = document.createElement('span')
  setText(empty, '003')
  expect(empty.textContent).toBe('003')
  shown.remove()
})

test('a custom property and a flag are written only on a change; a flag off is gone', () => {
  const shown = document.createElement('span')
  const changes = new MutationObserver(() => {})
  changes.observe(shown, { attributes: true })
  setStyleVar(shown, '--share', '0.5')
  setStyleVar(shown, '--share', '0.5')
  setFlag(shown, 'data-on', true)
  setFlag(shown, 'data-on', true)
  expect([
    shown.style.getPropertyValue('--share'),
    shown.getAttribute('data-on'),
    changes.takeRecords().length
  ]).toEqual(['0.5', 'true', 2])
  setFlag(shown, 'data-on', false)
  expect(shown.hasAttribute('data-on')).toBe(false)
  changes.disconnect()
})
