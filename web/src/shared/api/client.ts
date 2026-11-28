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
let sessionGeneration = 0;
let sessionController = new AbortController();
let onUnauthorized: ((generation: number) => void) | undefined;

/** Starts a request generation. Login responses use this before becoming current. */
export function getSessionGeneration(): number {
  return sessionGeneration;
}

export function getSessionSignal(): AbortSignal {
  return sessionController.signal;
}

export function isCurrentSession(generation: number): boolean {
  return generation === sessionGeneration && !sessionController.signal.aborted;
}

export class StaleSessionError extends Error {
  constructor() {
    super('Ответ принадлежит предыдущей сессии');
    this.name = 'StaleSessionError';
  }
}

function ensureCurrentSession(generation: number): void {
  if (!isCurrentSession(generation)) throw new StaleSessionError();
}

/** Abort and invalidate every request belonging to the previous account/attempt. */
export function advanceSessionGeneration(): number {
  sessionController.abort();
  sessionController = new AbortController();
  sessionGeneration += 1;
  return sessionGeneration;
}

export function setSessionToken(token: string, generation = sessionGeneration): boolean {
  if (!isCurrentSession(generation)) return false;
  sessionToken = token;
  return true;
}

export function clearSessionToken(generation?: number): void {
  if (generation !== undefined && generation !== sessionGeneration) return;
  sessionToken = '';
}

export function setUnauthorizedHandler(handler: ((generation: number) => void) | undefined): void {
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
  const generation = getSessionGeneration();
  const token = sessionToken;
  const signal = requestSignal(generation, options.signal);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const form = options.body instanceof FormData ? options.body : undefined;
  if (!form && options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.clientId) headers['Idempotency-Key'] = options.clientId;

  const response = await send(path, {
    method: options.method ?? 'GET',
    headers,
    body: form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    signal,
  });

  return readResponse<T>(response, generation);
}

/**
 * Uploads a binary body with the session token.
 *
 * The token is module-private, so a file upload goes through here instead of
 * reaching for it from a component.
 */
export async function apiUpload<T>(path: string, file: Blob, mime: string, consent?: 'deepseek', signal?: AbortSignal): Promise<T> {
  const generation = getSessionGeneration();
  const token = sessionToken;
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': mime };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (consent) headers['X-AI-Consent'] = consent;

  const response = await send(path, { method: 'POST', headers, body: file, signal: requestSignal(generation, signal) });
  return readResponse<T>(response, generation);
}

/** Combine caller cancellation with the lifetime of the captured account. */
function requestSignal(generation: number, caller?: AbortSignal): AbortSignal {
  ensureCurrentSession(generation);
  const sessionSignal = getSessionSignal();
  if (!caller) return sessionSignal;
  if (caller.aborted) return caller;
  return AbortSignal.any([sessionSignal, caller]);
}

function handleUnauthorized(generation: number): void {
  // A late 401 belongs to the token captured by its request, never to a newer login.
  if (!isCurrentSession(generation)) return;
  clearSessionToken(generation);
  onUnauthorized?.(generation);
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
  if (init.signal?.aborted) throw new StaleSessionError();
  if (response.status !== 429) return response;
  const wait = retryDelay(response.headers.get('Retry-After'));
  if (wait === undefined) return response;
  await abortableDelay(wait, init.signal ?? undefined);
  return fetch(`/api/v1${path}`, init);
}

function abortableDelay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const abort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, milliseconds);
    signal?.addEventListener('abort', abort, { once: true });
  });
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
  const generation = getSessionGeneration();
  const token = sessionToken;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api/v1${path}`, { headers, signal: requestSignal(generation, signal), cache: 'no-store' });
  ensureCurrentSession(generation);
  if (response.status === 401) handleUnauthorized(generation);
  if (!response.ok) {
    ensureCurrentSession(generation);
    throw new ApiError(response.status, 'blob_failed', `Запрос не выполнен (${response.status})`);
  }
  const blob = await response.blob();
  ensureCurrentSession(generation);
  return blob;
}

async function readResponse<T>(response: Response, generation: number): Promise<T> {
  ensureCurrentSession(generation);
  if (response.status === 401) handleUnauthorized(generation);

  const text = await response.text();
  const payload = text ? (JSON.parse(text) as unknown) : undefined;
  ensureCurrentSession(generation);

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
