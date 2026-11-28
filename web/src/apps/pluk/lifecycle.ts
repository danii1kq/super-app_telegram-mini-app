/**
 * The tank is decorative while it is idle, but food must still fall and be
 * eaten when the user prefers reduced motion.
 */
export function shouldRunCanvas(active: boolean, reducedMotion: boolean, feeding: boolean): boolean {
  return active && (!reducedMotion || feeding);
}

/** Time left on a timeout when the app is paused. */
export function remainingDelay(deadline: number, now: number): number {
  return Math.max(0, deadline - now);
}

/** A resumed timeout gets a new deadline; hidden wall-clock time is not spent. */
export function resumedDeadline(remaining: number, now: number): number {
  return now + Math.max(0, remaining);
}
