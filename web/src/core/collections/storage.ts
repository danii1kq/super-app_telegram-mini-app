import { deviceStorage } from '@/shared/telegram/sdk';
import { getSessionSignal } from '@/shared/api/client';
import { parseCollections, withoutCollectionRef, type CollectionFolder, type CollectionRef } from './model';

export const collectionsKey = (user: string) => `srunal.collections.v1.${user}`;

export function readCollections(user: string): CollectionFolder[] {
  return parseCollections(deviceStorage.get(collectionsKey(user)));
}

export function updateCollections(user: string, update: (folders: CollectionFolder[]) => CollectionFolder[]): CollectionFolder[] {
  const name = collectionsKey(user);
  const original = deviceStorage.get(name);
  const folders = update(parseCollections(original));
  const value = JSON.stringify(folders);
  if (value !== original) {
    deviceStorage.set(name, value);
    if (deviceStorage.get(name) !== value) throw new Error('Collections storage write failed');
  }
  return folders;
}

export async function removeSavedFromCollections(user: string, item: CollectionRef) {
  const signal = getSessionSignal();
  const key = collectionsKey(user);
  const pending = deviceStorage.restore(key);
  if (pending) await pending;
  if (signal.aborted || !deviceStorage.get(key)) return;
  updateCollections(user, folders => withoutCollectionRef(folders, item));
}
