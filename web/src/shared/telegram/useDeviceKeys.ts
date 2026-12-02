import { use } from 'react';
import { deviceStorage } from './sdk';

/** Restore native-only values before initial state or read-modify-write handlers use them. */
export function useDeviceKeys(...keys: string[]) {
  let first: Promise<void> | undefined;
  for (const key of keys) {
    const read = deviceStorage.restore(key);
    first ??= read;
  }
  if (first) use(first);
}
