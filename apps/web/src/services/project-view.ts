import { Tick, ticksPerQuarter } from '@escapement/engine-description'
import {
  type ArrangementClip,
  byContent,
  type ClipPlace,
  type Id,
  latestEnd,
  type ProjectAtoms
} from '@escapement/model'
import { Context, Effect, Equal, FiberSet, Layer, Number, Option, Schema } from 'effect'
import { Atom, AtomRegistry } from 'effect/reactivity'
import { type ClipStep, type Seen, steppedClip } from './clip-steps'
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
  /** The clip whose notes the panel shows. */
  readonly clip: Atom.Atom<Option.Option<Id>>
  /**
   * The clip chosen on the sheet, what a key acts on: this page's alone, not kept with the view. A clip gone is chosen
   * no more; back with an undo, it is again.
   */
  readonly chosenClip: Atom.Atom<Option.Option<Id>>
  readonly chooseClip: (clip: Option.Option<Id>) => void
  /**
   * The clip a key chooses, a `step` from the one chosen, as `steppedClip` finds it from what is `seen`; the choice
   * stays where there is none that way. The clip chosen then, if one is.
   */
  readonly stepClip: (step: ClipStep, seen: Seen) => Option.Option<Id>
  /**
   * The clip a pointer holds on the sheet, where it goes and how long it is once let go: as the pointer asks, over the
   * clip as the document has it now. This page's alone, as the choice is, and not in the document until then. None once
   * the clip, or the track it goes onto, is gone.
   */
  readonly heldClip: Atom.Atom<Option.Option<HeldClip>>
  readonly holdClip: (held: Option.Option<{ readonly clip: Id; readonly to: HeldTo }>) => void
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

/** How a clip is held: whole, to move it, or by its end, to make it longer or shorter. */
export const HeldBy = Schema.Literals(['whole', 'end'])
export type HeldBy = typeof HeldBy.Type

/** What a pointer holding a clip asks: held whole, a track and a tick to start at; by its end, a tick to end at. */
export type HeldTo =
  | { readonly by: 'whole'; readonly track: Id; readonly tick: number }
  | { readonly by: 'end'; readonly end: number }

/** A clip held, by what, and where it goes and how long it is, in ticks. */
export interface HeldClip extends ClipPlace {
  readonly clip: Id
  readonly by: HeldBy
  readonly length: number
}

/** The last beat at or before `ticks`, in ticks. */
const beatBy = (ticks: number) => Math.floor(ticks / ticksPerQuarter) * ticksPerQuarter

/** The end asked of a clip from `tick`: a beat past its start's beat at least, kept in time. */
const endFrom = (tick: number, end: number) => {
  const soonest = Math.min(beatBy(tick) + ticksPerQuarter, latestEnd)
  return Number.clamp(end, { minimum: soonest, maximum: Math.max(beatBy(latestEnd), soonest) })
}

/**
 * Where the clip held goes, as `to` asks, over the clip as the document has it now, `live`. Whole: onto the track and
 * from the tick asked, as long as it is, kept in time. By its end: where it is, up to the end asked.
 */
export const heldOver = (clip: Id, to: HeldTo, live: Pick<ArrangementClip, 'track' | 'tick' | 'length'>): HeldClip =>
  to.by === 'whole'
    ? {
        clip,
        by: to.by,
        track: to.track,
        tick: Tick(Math.min(to.tick, beatBy(latestEnd - live.length))),
        length: live.length
      }
    : { clip, by: to.by, track: live.track, tick: live.tick, length: endFrom(live.tick, to.end) - live.tick }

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
  const clipHeld = Atom.make(Option.none<{ readonly clip: Id; readonly to: HeldTo }>()).pipe(Atom.keepAlive)
  const heldClip = byContent((get) =>
    Option.flatMap(get(clipHeld), ({ clip, to }) =>
      Option.filter(
        Option.map(get(project.arrangementClip(clip)), (live) => heldOver(clip, to, live)),
        ({ track }) => Option.isSome(get(project.track(track)))
      )
    )
  ).pipe(Atom.keepAlive)
  const placing = (place: (panel: PanelHeight) => PanelHeight) =>
    registry.update(state, (view) => ({ ...view, panel: place(view.panel) }))
  const view: ProjectView = {
    centre: byContent((get) => get(state).centre).pipe(Atom.keepAlive),
    below,
    track,
    isChosen: Atom.family((id: Id) => byContent((get) => Option.contains(get(track), id))),
    clip,
    chosenClip,
    chooseClip: (id) => registry.set(clipChosen, id),
    stepClip: (step, seen) => {
      Option.map(
        steppedClip(
          { tracks: registry.get(project.trackIds), clipsOf: (track) => registry.get(project.trackClips(track)) },
          Option.flatMap(registry.get(chosenClip), (id) => registry.get(project.arrangementClip(id))),
          step,
          seen
        ),
        ({ id }) => registry.set(clipChosen, Option.some(id))
      )
      return registry.get(chosenClip)
    },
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
