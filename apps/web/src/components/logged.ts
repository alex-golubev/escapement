import { Effect } from 'effect'

/** A command's work, its failure logged: the page goes on, as the component that ran it does. */
export const logged = (effect: Effect.Effect<void>) => effect.pipe(Effect.catchCause(Effect.logError))
