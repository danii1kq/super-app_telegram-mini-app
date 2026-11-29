export interface ZenDraft {
  text: string;
  clientId: string;
  at: number;
}

export const ZEN_DRAFT_LIFETIME = 7 * 24 * 60 * 60 * 1000;

export function zenDraftKey(accountId: string): string {
  if (!/^[1-9]\d{0,18}$/.test(accountId)) throw new Error('Invalid account id');
  return `srunal.zen.draft.v1.${accountId}`;
}

export function parseZenDraft(raw: string | null, now = Date.now()): ZenDraft | null {
  try {
    const value = JSON.parse(raw ?? 'null') as Record<string, unknown> | null;
    if (!value || typeof value.text !== 'string' || typeof value.clientId !== 'string'
      || typeof value.at !== 'number' || value.at > now || now - value.at >= ZEN_DRAFT_LIFETIME
      || value.text.length > 4000 || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value.clientId)) return null;
    return { text: value.text, clientId: value.clientId, at: value.at };
  } catch {
    return null;
  }
}
