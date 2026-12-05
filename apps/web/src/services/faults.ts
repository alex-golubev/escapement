/**
 * What a test may break on the page, each as `A`: the engine's own and the saving. Nothing imported, so the e2e tests
 * take the names from here too.
 */
export interface Faults<A> {
  /** Panics the engine's audio thread, for the watchdog to recover from. */
  readonly panicAudio: A
  /** Panics the engine's build thread, as `panicAudio` does the audio thread. */
  readonly panicBuild: A
  /** Hangs the engine's audio thread, for the page to reopen. */
  readonly hangAudio: A
  /** Hangs the engine's build thread, for the watchdog to recover from. */
  readonly hangBuild: A
  /** Breaks the engine's command stream, for the watchdog to recover from. */
  readonly breakStream: A
  /** A device edit and a live edit the engine must refuse. */
  readonly sendBadCommand: A
  /** Makes the browser refuse a write, so the page's recovery can be checked. */
  readonly breakSaving: A
}

/** The engine's: the saving is the session's. */
export type EngineFaults<A> = Omit<Faults<A>, 'breakSaving'>

/** The page's, as the address `?faults` puts them on `window`: each ends once done. */
export type PageFaults = Faults<() => Promise<void>>
