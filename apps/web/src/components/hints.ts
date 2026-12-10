import { Effect, Function, Option, Queue, Stream } from 'effect'
import { Mount } from 'effect/ui'
import { listen } from './events'

export const idleHint = 'Point at a control: this line says what it is and whose it is'

type Lead = 'pointer' | 'focus'

/**
 * Where the hand is: what the pointer is on, what has the focus, whether a key the page took was pressed there, and
 * which of them was used last.
 */
export interface Hand {
  readonly pointed: Option.Option<Element>
  readonly focused: Option.Option<Element>
  readonly keyed: boolean
  readonly lead: Lead
}

export const nowhere: Hand = { pointed: Option.none(), focused: Option.none(), keyed: false, lead: 'pointer' }

const elementOf = (target: EventTarget | null) =>
  Option.liftPredicate(target, (node): node is Element => node instanceof Element)

/** The pointer onto `target`, the page moved under it as a scroll does; off the page, onto none. It leads as it did. */
export const under =
  (target: EventTarget | null) =>
  (hand: Hand): Hand => ({ ...hand, pointed: elementOf(target) })

/** The pointer moved, pressed or turned its wheel on `target`: it leads. */
export const pointing =
  (target: EventTarget | null) =>
  (hand: Hand): Hand => ({ ...hand, pointed: elementOf(target), lead: 'pointer' })

/** The focus onto `target`, or a key pressed there; off the page, onto none. Moved, no key the page took is there yet. */
export const focusing =
  (target: EventTarget | null) =>
  (hand: Hand): Hand => {
    const focused = elementOf(target)
    return {
      ...hand,
      focused,
      keyed: hand.keyed && Option.getOrNull(focused) === Option.getOrNull(hand.focused),
      lead: 'focus'
    }
  }

/** A key the page took, pressed on `target`: the focus is there, and counts. */
export const keying =
  (target: EventTarget | null) =>
  (hand: Hand): Hand => ({ ...hand, focused: elementOf(target), keyed: true, lead: 'focus' })

/** What the pointer reads; the focus reads first what the keys do there, where an element tells that apart. */
const hintsFor: Record<Lead, ReadonlyArray<string>> = {
  pointer: ['data-hint'],
  focus: ['data-keys-hint', 'data-hint']
}

/** The hint of the element nearest to `element` with one of `kinds`, of the first of them it has. */
const hintAt = (element: Option.Option<Element>, kinds: ReadonlyArray<string>) =>
  Option.flatMap(
    Option.flatMap(
      Option.filter(element, ({ isConnected }) => isConnected),
      (there) => Option.fromNullishOr(there.closest(kinds.map((kind) => `[${kind}]`).join(', ')))
    ),
    (hinted) => Option.firstSomeOf(kinds.map((kind) => Option.fromNullishOr(hinted.getAttribute(kind))))
  )

const other: Record<Lead, Lead> = { pointer: 'focus', focus: 'pointer' }

/**
 * What the line tells of: the hint nearest to what was used last, or else to the other; as the page has it now. A focus
 * counts only while the page shows it, as from the keyboard, or once a key the page took is pressed there, which the
 * browser doesn't show with Alt: one from a click would stay on a button the pointer left. It tells what the keys do
 * there, where that is told apart.
 */
export const hintOf = ({ pointed, focused, keyed, lead }: Hand) => {
  const told: Record<Lead, Option.Option<string>> = {
    pointer: hintAt(pointed, hintsFor.pointer),
    focus: hintAt(
      Option.filter(focused, (there) => keyed || there.matches(':focus-visible')),
      hintsFor.focus
    )
  }
  return Option.orElse(told[lead], () => told[other[lead]])
}

/**
 * What the page's hint line tells, each time it changes: the pointer and the focus as they move, and the hints as the
 * page changes them or takes their elements away. What scrolls under a pointer at rest doesn't take the line from the
 * keys: the browser tells the pointer is over it, but not that it moved.
 */
export const HintInput = Mount.makeStream('HintInput', {}, (page: HTMLElement) =>
  Stream.callback<(hand: Hand) => Hand>((queue) => {
    const offer = (moved: (hand: Hand) => Hand) => Queue.offerUnsafe(queue, moved)
    return Effect.all([
      listen(page, 'pointerover', ({ target }) => offer(under(target))),
      // A finger lifted stays where it was, for its hint to be read: touch has no hover.
      listen(page, 'pointerout', ({ relatedTarget, pointerType }) => {
        if (pointerType !== 'touch') offer(under(relatedTarget))
      }),
      ...(['pointermove', 'pointerdown', 'wheel'] as const).map((used) =>
        listen(page, used, ({ target }) => offer(pointing(target)), { passive: true })
      ),
      listen(page, 'focusin', ({ target }) => offer(focusing(target))),
      // Onto where it goes, so a Tab tells of no gap between the two.
      listen(page, 'focusout', ({ relatedTarget }) => offer(focusing(relatedTarget))),
      // A key shows a focus a click gave, with no new focus; one the page took counts there. Listened to as it bubbles up,
      // after the elements under it take it.
      listen(page, 'keydown', ({ target, defaultPrevented }) =>
        offer(defaultPrevented ? keying(target) : focusing(target))
      ),
      // The frames write no hint and keep their elements, so they don't wake it.
      Effect.acquireRelease(
        Effect.sync(() => {
          const observer = new MutationObserver(() => offer(Function.identity))
          observer.observe(page, { subtree: true, childList: true, attributeFilter: hintsFor.focus.slice() })
          return observer
        }),
        (observer) => Effect.sync(() => observer.disconnect())
      )
    ])
  }).pipe(
    Stream.scan(
      () => nowhere,
      (hand, moved) => moved(hand)
    ),
    Stream.map(hintOf),
    Stream.changes
  )
)
