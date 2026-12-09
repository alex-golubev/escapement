import { byContent, type ClipPlace, type Id, type ProjectAtoms } from '@escapement/model'
import { Context, Effect, Equal, FiberSet, Layer, Option } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { ProjectSession } from './session'
import { type Centre, firstView, type PanelHeight, type Scroll, Shown, type View, ViewStore } from './view-store'

/** How this page shows the project, its own as solo is, kept for the project with each change. */
export interface ProjectView {
  /** What the middle shows. */
  readonly centre: Atom.Atom<Centre>
  /** What the panel shows, while it is live: none before anything is, and while it is gone. */
  readonly below: Atom.Atom<Option.Option<Shown>>
  /** The track chosen: the one the panel shows, or the one whose clip's notes it does. */
  readonly track: Atom.Atom<Option.Option<Id>>
  readonly isChosen: (track: Id) => Atom.Atom<boolean>
  /** Whether the panel shows the notes of a clip on the track. */
  readonly hasNotesBelow: (track: Id) => Atom.Atom<boolean>
  /** The clip whose notes the panel shows. */
  readonly clip: Atom.Atom<Option.Option<Id>>
  /**
   * The clip chosen on the sheet, what a key acts on: this page's alone, not kept with the view. A clip gone is chosen
   * no more; back with an undo, it is again.
   */
  readonly chosenClip: Atom.Atom<Option.Option<Id>>
  readonly chooseClip: (clip: Option.Option<Id>) => void
  /**
   * The clip a pointer holds on the sheet, where it goes once let go: this page's alone, as the choice is, and not in the
   * document until then. None once the clip or that track is gone.
   */
  readonly heldClip: Atom.Atom<Option.Option<HeldClip>>
  readonly holdClip: (held: Option.Option<HeldClip>) => void
  readonly turnTo: (centre: Centre) => void
  /**
   * The track shown in the panel, as a click on its name does, and + for the track it adds: folded, the panel's line
   * names it, and stays folded.
   */
  readonly show: (track: Id) => void
  /** The clip's notes shown in the panel, unfolded: as a double click on it does. */
  readonly open: (clip: Id) => void
  /** How high the panel is, as the page lays it out. */
  readonly panel: Atom.Atom<PanelHeight>
  /** The panel as high as `share`, or folded, keeping the share it had to unfold to. */
  readonly resized: (share: number, folded: boolean) => void
  /** How far the Arrangement is scrolled, in tracks and bars: kept as the middle shows another, written once it stands. */
  readonly arrangementScroll: { readonly [A in ArrangementAxis]: Atom.Atom<number> }
  /** The Arrangement scrolled down so many tracks, or across so many bars. */
  readonly scrollArrangement: (axis: ArrangementAxis, to: number) => void
  /** How far the mixer's rack is scrolled across, in strips: kept as the Arrangement's is. */
  readonly rackScroll: Atom.Atom<number>
  /** The rack scrolled across so many strips. */
  readonly scrollRack: (strips: number) => void
}

/** A clip held, and where it goes. */
export interface HeldClip extends ClipPlace {
  readonly clip: Id
}

/** Down, in tracks; across, in bars. */
export type ArrangementAxis = 'down' | 'across'

export const ProjectView = Context.Service<ProjectView>('ProjectView')

/** How long a scroll stands still before it is written: scrolling moves it many times a second. */
const scrollStands = '300 millis'

/** The project's view as `store` saved it, or a new project's, written as it changes: the scroll once it stands. */
export const projectViewOf = Effect.fnUntraced(function* (store: ViewStore, project: ProjectAtoms) {
  const registry = yield* AtomRegistry.AtomRegistry
  const { scroll: scrolledFrom, ...shownFrom } = Option.getOrElse(store.saved, () => firstView)
  const state = Atom.make<Omit<View, 'scroll'>>(shownFrom).pipe(
    Atom.withEquality<Omit<View, 'scroll'>>(Equal.equals),
    Atom.keepAlive
  )
  const scrolledTo = (start: number) => Atom.make(start).pipe(Atom.keepAlive)
  const arrangementScroll = {
    down: scrolledTo(scrolledFrom.arrangement.down),
    across: scrolledTo(scrolledFrom.arrangement.across)
  }
  const rackScroll = scrolledTo(scrolledFrom.rack)
  const stood = Atom.make(
    (get): Scroll => ({
      arrangement: { down: get(arrangementScroll.down), across: get(arrangementScroll.across) },
      rack: get(rackScroll)
    })
  ).pipe(Atom.debounce(scrollStands))
  // Set to what it already is, it writes nothing.
  const kept = Atom.make((get): View => ({ ...get(state), scroll: get(stood) })).pipe(
    Atom.withEquality<View>(Equal.equals)
  )
  const runFork = yield* FiberSet.makeRuntime<never>()
  yield* Effect.acquireRelease(
    Effect.sync(() => registry.subscribe(kept, (view) => void runFork(store.save(view)))),
    (unsubscribe) => Effect.sync(unsubscribe)
  )
  // Gone, none, and back with an undo, it again.
  const below = byContent((get) =>
    Option.filter(get(state).below, (shown) =>
      Shown.match(shown, {
        Track: ({ track }) => Option.isSome(get(project.track(track))),
        Notes: ({ clip }) => Option.isSome(get(project.clip(clip)))
      })
    )
  ).pipe(Atom.keepAlive)
  const clip = byContent((get) =>
    Option.flatMap(get(below), (shown) =>
      Shown.match(shown, { Track: () => Option.none(), Notes: ({ clip }) => Option.some(clip) })
    )
  ).pipe(Atom.keepAlive)
  const clipTrack = byContent((get) =>
    Option.flatMap(get(clip), (id) => Option.map(get(project.clip(id)), (found) => found.track))
  )
  const track = byContent((get) =>
    Option.flatMap(get(below), (shown) =>
      Shown.match(shown, { Track: ({ track }) => Option.some(track), Notes: () => get(clipTrack) })
    )
  ).pipe(Atom.keepAlive)
  const clipChosen = Atom.make(Option.none<Id>()).pipe(Atom.keepAlive)
  const chosenClip = byContent((get) =>
    Option.filter(get(clipChosen), (id) => Option.isSome(get(project.clip(id))))
  ).pipe(Atom.keepAlive)
  const clipHeld = Atom.make(Option.none<HeldClip>()).pipe(Atom.keepAlive)
  const heldClip = byContent((get) =>
    Option.filter(
      get(clipHeld),
      ({ clip, track }) => Option.isSome(get(project.clip(clip))) && Option.isSome(get(project.track(track)))
    )
  ).pipe(Atom.keepAlive)
  const placing = (place: (panel: PanelHeight) => PanelHeight) =>
    registry.update(state, (view) => ({ ...view, panel: place(view.panel) }))
  const view: ProjectView = {
    centre: byContent((get) => get(state).centre).pipe(Atom.keepAlive),
    below,
    track,
    isChosen: Atom.family((id: Id) => byContent((get) => Option.contains(get(track), id))),
    hasNotesBelow: Atom.family((id: Id) => byContent((get) => Option.contains(get(clipTrack), id))),
    clip,
    chosenClip,
    chooseClip: (id) => registry.set(clipChosen, id),
    heldClip,
    holdClip: (held) => registry.set(clipHeld, held),
    turnTo: (centre) => registry.update(state, (view) => ({ ...view, centre })),
    show: (id) =>
      registry.update(state, (view) => ({ ...view, below: Option.some(Shown.cases.Track.make({ track: id })) })),
    open: (id) =>
      registry.update(state, (view) => ({
        ...view,
        below: Option.some(Shown.cases.Notes.make({ clip: id })),
        panel: { ...view.panel, folded: false }
      })),
    panel: byContent((get) => get(state).panel).pipe(Atom.keepAlive),
    resized: (share, folded) => placing((panel) => (folded ? { ...panel, folded } : { share, folded })),
    arrangementScroll,
    scrollArrangement: (axis, to) => registry.set(arrangementScroll[axis], to),
    rackScroll,
    scrollRack: (strips) => registry.set(rackScroll, strips)
  }
  return view
})

export const projectViewLayer = Layer.effect(
  ProjectView,
  Effect.gen(function* () {
    const session = yield* ProjectSession
    return yield* projectViewOf(yield* ViewStore, session.project)
  })
)
