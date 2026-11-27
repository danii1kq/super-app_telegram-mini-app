import { deviceStorage } from '@/shared/telegram/sdk';
import { parseCollections, withoutCollectionRef, type CollectionFolder, type CollectionRef } from './model';

const key = (user: string) => `srunal.collections.v1.${user}`;

export function readCollections(user: string): CollectionFolder[] {
  return parseCollections(deviceStorage.get(key(user)));
}

export function updateCollections(user: string, update: (folders: CollectionFolder[]) => CollectionFolder[]): CollectionFolder[] {
  const name = key(user);
  const original = deviceStorage.get(name);
  const folders = update(parseCollections(original));
  const value = JSON.stringify(folders);
  if (value !== original) {
    deviceStorage.set(name, value);
    if (deviceStorage.get(name) !== value) throw new Error('Collections storage write failed');
  }
  return folders;
}

export function removeSavedFromCollections(user: string, item: CollectionRef) {
  if (!deviceStorage.get(key(user))) return;
  updateCollections(user, folders => withoutCollectionRef(folders, item));
}
