export type CollectionSource = 'feed' | 'art';
export type CollectionRef = { source: CollectionSource; id: string };
export type CollectionFolder = { id: string; name: string; items: CollectionRef[] };

export const collectionFolderLimit = 20;
export const collectionItemLimit = 100;
export const collectionPageSize = 20;
export const collectionNameLimit = 60;

const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const postId = /^[1-9]\d{0,18}$/;

export const collectionRefKey = ({ source, id }: CollectionRef) => `${source}:${id}`;

export function parseCollections(raw: string | null): CollectionFolder[] {
  try {
    const data: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(data)) return [];
    const folders = new Map<string, CollectionFolder>();
    for (const folder of data.slice(0, collectionFolderLimit)) {
      if (typeof folder?.id !== 'string' || !uuid.test(folder.id) || folders.has(folder.id)
        || typeof folder.name !== 'string' || !Array.isArray(folder.items)) continue;
      const name = [...folder.name.trim()].slice(0, collectionNameLimit).join('');
      if (!name) continue;
      const items = new Map<string, CollectionRef>();
      for (const item of folder.items.slice(0, collectionItemLimit)) {
        if ((item?.source !== 'feed' && item?.source !== 'art') || typeof item.id !== 'string'
          || !postId.test(item.id) || (item.id.length === 19 && item.id > '9223372036854775807')) continue;
        const ref: CollectionRef = { source: item.source, id: item.id };
        items.set(collectionRefKey(ref), ref);
      }
      folders.set(folder.id, { id: folder.id, name, items: [...items.values()] });
    }
    return [...folders.values()];
  } catch {
    return [];
  }
}

export function withoutCollectionRef(folders: CollectionFolder[], item: CollectionRef, onlyFolder?: string): CollectionFolder[] {
  const key = collectionRefKey(item);
  return folders.map(folder => !onlyFolder || folder.id === onlyFolder
    ? { ...folder, items: folder.items.filter(ref => collectionRefKey(ref) !== key) }
    : folder);
}
