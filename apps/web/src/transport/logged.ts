import { Effect } from 'effect'

/**
 * What the core did for a press, its failure logged: Play on a sound that won't wake fails, and the strip stays, as
 * the page does.
 */
export const logged = (effect: Effect.Effect<void>) => effect.pipe(Effect.catchCause(Effect.logError))
