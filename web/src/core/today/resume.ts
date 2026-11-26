import { deviceStorage } from '@/shared/telegram/sdk';

type Resume = { kind: 'work' } | { kind: 'receipt'; groupId: string; receiptId: string };
const lifetime = 7 * 24 * 60 * 60 * 1000;
const key = (userId: string) => `srunal.today.resume.${userId}`;
const id = /^[\da-z-]{1,64}$/i;

export function readResume(userId: string): Resume | null {
  try {
    const item = JSON.parse(deviceStorage.get(key(userId)) ?? 'null');
    if (typeof item?.at !== 'number' || Date.now() - item.at >= lifetime || item.at > Date.now()) return null;
    if (item.kind === 'work') return { kind: 'work' };
    if (item.kind === 'receipt' && typeof item.groupId === 'string' && typeof item.receiptId === 'string'
      && id.test(item.groupId) && id.test(item.receiptId)) {
      return { kind: 'receipt', groupId: item.groupId, receiptId: item.receiptId };
    }
  } catch { /* Ignore invalid device storage. */ }
  return null;
}

export function saveResume(userId: string, item: Resume) {
  deviceStorage.set(key(userId), JSON.stringify({ ...item, at: Date.now() }));
}

export function clearResume(userId: string, item: Resume) {
  const saved = readResume(userId);
  if (saved?.kind === item.kind && (saved.kind === 'work'
    || (item.kind === 'receipt' && saved.groupId === item.groupId && saved.receiptId === item.receiptId))) {
    deviceStorage.remove(key(userId));
  }
}
