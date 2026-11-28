import type { Query, QueryClient } from '@tanstack/react-query';

/** The only query whose data is safe to reuse without an authenticated account. */
export function isPrivateQuery(query: Pick<Query, 'queryKey'>): boolean {
  return query.queryKey[0] !== 'public-config';
}

/** Abort and synchronously remove old data before a new account can use the cache. */
export function clearPrivateQueries(cache: QueryClient): void {
  const filter = { predicate: isPrivateQuery };
  const cancellation = cache.cancelQueries(filter);
  cache.removeQueries(filter);
  cache.getMutationCache().clear();
  void cancellation;
}

/**
 * One controller and one identity per login attempt/account. Invalidation is
 * synchronous, so an old async continuation can never become current again.
 */
export class SessionGeneration {
  #generation = 0;
  #controller = new AbortController();

  get current(): number {
    return this.#generation;
  }

  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  isCurrent(generation: number): boolean {
    return generation === this.#generation && !this.#controller.signal.aborted;
  }

  next(): number {
    this.#controller.abort();
    this.#controller = new AbortController();
    this.#generation += 1;
    return this.#generation;
  }
}
