import { api, apiBlob, ApiError } from '../../shared/api/client.ts';

export type Retention = 'none' | 'public' | 'restricted';
export type AttachmentState = { url?: string; error?: unknown };

const maxBytes = 32 * 1024 * 1024;
const maxImages = 48;
const loading: AttachmentState = {};
type Entry = {
  path: string;
  retention: Retention;
  consumers: Set<(state: AttachmentState) => void>;
  state: AttachmentState;
  image?: { url: string; size: number };
  request?: AbortController;
};
const entries = new Map<string, Entry>();
let bytes = 0;
let images = 0;

function publish(entry: Entry, state: AttachmentState) {
  entry.state = state;
  for (const consumer of entry.consumers) consumer(state);
}

function freeImage(entry: Entry) {
  if (!entry.image) return;
  bytes -= entry.image.size;
  images--;
  URL.revokeObjectURL(entry.image.url);
  entry.image = undefined;
}

function drop(entry: Entry) {
  entry.request?.abort();
  freeImage(entry);
  entries.delete(entry.path);
}

function trim() {
  if (bytes <= maxBytes && images <= maxImages) return;
  for (const entry of entries.values()) {
    if (entry.image && !entry.consumers.size) drop(entry);
    if (bytes <= maxBytes && images <= maxImages) return;
  }
}

export function attachmentUnavailable(error: unknown): boolean {
  return error instanceof ApiError && [401, 403, 404, 410].includes(error.status);
}

function load(entry: Entry) {
  if (entry.request || entries.get(entry.path) !== entry) return;
  const request = new AbortController();
  entry.request = request;
  const signal = request.signal;
  const check = Boolean(entry.image);
  publish(entry, check && entry.retention === 'public' ? { url: entry.image?.url } : loading);
  const transfer = check
    ? api<void>(entry.path, { method: 'HEAD', signal })
    : apiBlob(entry.path, signal);
  void transfer.then(blob => {
    if (signal.aborted) return;
    if (blob) {
      entry.image = { url: URL.createObjectURL(blob), size: blob.size };
      bytes += blob.size;
      images++;
      trim();
    }
    publish(entry, { url: entry.image?.url });
  }).catch(error => {
    if (signal.aborted) return;
    if (attachmentUnavailable(error)) freeImage(entry);
    publish(entry, entry.image && entry.retention === 'public' ? { url: entry.image.url } : { error });
  }).finally(() => {
    if (entry.request === request) entry.request = undefined;
  });
}

export function watchAttachment(path: string, retention: Retention, consumer: (state: AttachmentState) => void) {
  const entry: Entry = entries.get(path) ?? { path, retention, consumers: new Set(), state: loading };
  const freshConsumer = entry.consumers.size === 0;
  if (retention !== 'none') entry.retention = retention;
  entries.delete(path);
  entries.set(path, entry);
  entry.consumers.add(consumer);
  if (freshConsumer && !entry.request) load(entry);
  else consumer(entry.state);
  return {
    retry: () => load(entry),
    release: () => {
      entry.consumers.delete(consumer);
      if (entry.consumers.size || entries.get(path) !== entry) return;
      entry.request?.abort();
      entry.request = undefined;
      if (!entry.image || entry.retention === 'none') drop(entry);
      else trim();
    },
  };
}

export function recheckVisibleAttachments() {
  for (const entry of entries.values()) {
    if (entry.image && entry.consumers.size && entry.retention !== 'none') load(entry);
  }
}

export function clearAttachmentCache() {
  for (const entry of entries.values()) {
    drop(entry);
    publish(entry, loading);
  }
}
