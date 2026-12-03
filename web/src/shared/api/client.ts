/**
 * HTTP client for /api/v1. The session token lives in memory only and travels
 * in the Authorization header; nothing is written to localStorage.
 */

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;
  readonly retryAt?: number;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>, retryAt?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAt = retryAt;
  }
}

let sessionToken = '';
let sessionGeneration = 0;
let sessionController = new AbortController();
let onUnauthorized: ((generation: number) => void) | undefined;
const holds = new Map<string, { until: number; status: number }>();

/** The transport already handles short Retry-After waits. */
export function retryQueryOnce(failures: number, error: unknown): boolean {
  return failures < 1 && !(error instanceof StaleSessionError) &&
    !(error instanceof ApiError && (error.retryAt !== undefined || error.status < 500));
}

function retryMessage(until: number): string {
  const lang = typeof document === 'undefined' ? 'ru' : document.documentElement.lang;
  const labels = lang === 'kk' ? 'Қайта көру уақыты' : lang === 'en' ? 'Try again at' : 'Повторите в';
  const at = new Date(until);
  const time = at.toLocaleTimeString(lang || 'ru', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const date = at.toDateString() === new Date().toDateString() ? '' : at.toLocaleDateString(lang || 'ru') + ', ';
  return `${labels} ${date}${time}`;
}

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
  method?: 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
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
    cache: options.method === 'HEAD' ? 'no-store' : undefined,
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
export async function apiUpload<T>(path: string, file: Blob, mime: string, consent?: 'deepseek', signal?: AbortSignal, clientId?: string): Promise<T> {
  const generation = getSessionGeneration();
  const token = sessionToken;
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': mime };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (consent) headers['X-AI-Consent'] = consent;
  if (clientId) headers['Idempotency-Key'] = clientId;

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
async function send(path: string, init: RequestInit, autoRetry = true): Promise<Response> {
  const generation = getSessionGeneration();
  const endpoint = path.split('?')[0];
  // Login creates a new generation even on a manual retry. Its limit is per address.
  const scope = endpoint === '/auth/telegram' || endpoint === '/auth/dev' ? 'login' : generation;
  const key = `${scope} ${init.method ?? 'GET'} ${endpoint}`;
  const hold = holds.get(key);
  if (hold && hold.until > Date.now()) {
    throw new ApiError(hold.status, 'retry_later', retryMessage(hold.until), undefined, hold.until);
  }
  const response = await fetch(`/api/v1${path}`, init);
  if (init.signal?.aborted) throw new StaleSessionError();
  if (response.status !== 429 && response.status !== 503) return response;
  const wait = retryDelay(response.headers.get('Retry-After'));
  if (wait === undefined) return response;
  const now = Date.now();
  for (const [heldKey, value] of holds) if (value.until <= now) holds.delete(heldKey);
  const until = Math.max(now + wait, holds.get(key)?.until ?? 0);
  holds.set(key, { until, status: response.status });
  // A 503 from a proxy does not prove that the upstream rejected a write.
  if (autoRetry && until - now <= 10_000 && (response.status === 429 || !init.method || init.method === 'GET' || init.method === 'HEAD')) {
    await response.body?.cancel();
    await abortableDelay(until - now, init.signal ?? undefined);
    return send(path, init, false);
  }
  throw await responseError(response, generation, until);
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

/** HTTP permits either nonnegative seconds or an HTTP-date. */
export function retryDelay(header: string | null, now = Date.now()): number | undefined {
  const value = header?.trim();
  if (!value) return undefined;
  if (/^\d+$/.test(value)) {
    const ms = Number(value) * 1000;
    return Number.isFinite(new Date(now + ms).getTime()) ? ms : undefined;
  }
  if (!/^[A-Za-z]{3}, /.test(value)) return undefined;
  const time = Date.parse(value);
  return Number.isFinite(time) ? Math.max(0, time - now) : undefined;
}

/** Fetch private media using the same in-memory session as JSON requests. */
export async function apiBlob(path: string, signal?: AbortSignal): Promise<Blob> {
  const generation = getSessionGeneration();
  const token = sessionToken;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await send(path, { headers, signal: requestSignal(generation, signal), cache: 'no-store' });
  ensureCurrentSession(generation);
  if (!response.ok) throw await responseError(response, generation);
  const blob = await response.blob();
  ensureCurrentSession(generation);
  return blob;
}

async function responseError(response: Response, generation: number, retryAt?: number): Promise<ApiError> {
  // A proxy may send HTML or an empty body. Keep its status and never render its HTML.
  const payload = await response.json().catch(() => undefined);
  ensureCurrentSession(generation);
  if (response.status === 401 && sessionToken) handleUnauthorized(generation);
  const error = payload?.error;
  return new ApiError(response.status, typeof error?.code === 'string' ? error.code : 'unknown',
    retryAt !== undefined && retryAt > Date.now() ? retryMessage(retryAt) :
      typeof error?.message === 'string' ? error.message : `HTTP ${response.status}`,
    error?.fields, retryAt);
}

async function readResponse<T>(response: Response, generation: number): Promise<T> {
  ensureCurrentSession(generation);
  if (!response.ok) throw await responseError(response, generation);
  const text = await response.text();
  ensureCurrentSession(generation);
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response', `HTTP ${response.status}: invalid JSON`);
  }
}

/** Server returns bigint IDs and money as strings; keep them as strings. */
export type Id = string;
