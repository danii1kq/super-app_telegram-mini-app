/**
 * HTTP client for /api/v1. The session token lives in memory only and travels
 * in the Authorization header; nothing is written to localStorage.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

let sessionToken = '';
let onUnauthorized: (() => void) | undefined;

export function setSessionToken(token: string): void {
  sessionToken = token;
}

export function clearSessionToken(): void {
  sessionToken = '';
}

export function setUnauthorizedHandler(handler: (() => void) | undefined): void {
  onUnauthorized = handler;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Idempotency key for repeatable writes (messages, expenses). */
  clientId?: string;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  const form = options.body instanceof FormData ? options.body : undefined;
  if (!form && options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.clientId) headers['Idempotency-Key'] = options.clientId;

  const response = await send(path, {
    method: options.method ?? 'GET',
    headers,
    body: form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    signal: options.signal,
  });

  return readResponse<T>(response);
}

/**
 * Uploads a binary body with the session token.
 *
 * The token is module-private, so a file upload goes through here instead of
 * reaching for it from a component.
 */
export async function apiUpload<T>(path: string, file: Blob, mime: string, consent?: 'deepseek'): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': mime };
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  if (consent) headers['X-AI-Consent'] = consent;

  const response = await send(path, { method: 'POST', headers, body: file });
  return readResponse<T>(response);
}

/**
 * Sends a request and waits out a busy server once.
 *
 * The API holds one shared slot for image uploads, so a second upload gets 429
 * with Retry-After instead of waiting. The slot frees in seconds, so one
 * automatic retry saves the person a second tap on a failed publish.
 */
async function send(path: string, init: RequestInit): Promise<Response> {
  const response = await fetch(`/api/v1${path}`, init);
  if (response.status !== 429) return response;
  const wait = retryDelay(response.headers.get('Retry-After'));
  if (wait === undefined) return response;
  await new Promise(resolve => setTimeout(resolve, wait));
  return fetch(`/api/v1${path}`, init);
}

/** Retry-After in seconds, capped so a bad header cannot freeze the screen. */
export function retryDelay(header: string | null): number | undefined {
  if (header === null || header.trim() === '') return undefined;
  const seconds = Number(header);
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return Math.min(seconds, 10) * 1000;
}

/** Fetch private media using the same in-memory session as JSON requests. */
export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const headers: Record<string, string> = {};
  if (sessionToken) headers.Authorization = `Bearer ${sessionToken}`;
  const response = await fetch(`/api/v1${path}`, { headers, signal, cache: 'no-store' });
  if (response.status === 401) {
    clearSessionToken();
    onUnauthorized?.();
  }
  if (!response.ok) throw new ApiError(response.status, 'blob_failed', `Запрос не выполнен (${response.status})`);
  return response.blob();
}

async function readResponse<T>(response: Response): Promise<T> {
  if (response.status === 401) {
    clearSessionToken();
    onUnauthorized?.();
  }

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as unknown) : undefined;

  if (!response.ok) {
    const error = payload as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | undefined;
    throw new ApiError(
      response.status,
      error?.error?.code ?? 'unknown',
      error?.error?.message ?? `Запрос не выполнен (${response.status})`,
      error?.error?.fields,
    );
  }

  return payload as T;
}

/** Server returns bigint IDs and money as strings; keep them as strings. */
export type Id = string;
