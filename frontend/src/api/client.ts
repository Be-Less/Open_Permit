/**
 * Tiny wrapper around fetch for the OpenPermit API.
 *
 * The access token is kept in localStorage so a page refresh keeps the user
 * signed in. That is acceptable for this beta; a production build should
 * prefer an httpOnly cookie so scripts cannot read the token.
 */

const API_BASE = import.meta.env.VITE_API_URL ?? '/api/v1';
const TOKEN_KEY = 'openpermit.token';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token: string) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

/** Called when the session has expired, so the app can send the user to sign in. */
let onSessionExpired: () => void = () => undefined;
export function setSessionExpiredHandler(handler: () => void): void {
  onSessionExpired = handler;
}

/** The API returns `message` as a string or a list of validation messages. */
function messageFrom(body: unknown, fallback: string): string {
  const message = (body as { message?: unknown } | null)?.message;
  if (Array.isArray(message)) return message.join('\n');
  if (typeof message === 'string') return message;
  return fallback;
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const token = tokenStore.get();
  // Files go as multipart form data; the browser sets that content type itself.
  const isForm = options.body instanceof FormData;
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(options.body !== undefined && !isForm && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: options.body === undefined ? undefined : isForm ? (options.body as FormData) : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the OpenPermit server. Check your connection and try again.');
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // An expired or revoked session on a protected call: sign in again.
    if (response.status === 401 && token && !path.startsWith('/auth/login')) {
      tokenStore.clear();
      onSessionExpired();
    }
    throw new ApiError(response.status, messageFrom(body, `Something went wrong (${response.status}).`));
  }
  return body as T;
}

export const get = <T>(path: string) => api<T>(path);
export const post = <T>(path: string, body: unknown = {}) => api<T>(path, { body });
export const patch = <T>(path: string, body: unknown) => api<T>(path, { method: 'PATCH', body });
export const put = <T>(path: string, body: unknown) => api<T>(path, { method: 'PUT', body });
export const del = <T>(path: string) => api<T>(path, { method: 'DELETE' });

/**
 * Downloads a protected file (sent with the sign-in token) and opens it in a
 * new tab. A plain link cannot carry the token, so the file is fetched first.
 */
export async function openProtectedFile(path: string): Promise<void> {
  // Opened before the download starts so pop-up blockers allow it.
  const tab = window.open('', '_blank');
  const token = tokenStore.get();
  const response = await fetch(`${API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }).catch(() => null);
  if (!response?.ok) {
    tab?.close();
    throw new ApiError(response?.status ?? 0, 'The document could not be opened. Try again.');
  }
  const url = URL.createObjectURL(await response.blob());
  if (tab) tab.location.href = url;
  else window.location.assign(url);
  // Long enough for the new tab to load it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
