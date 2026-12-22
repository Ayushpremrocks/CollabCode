import axios, { AxiosError, type InternalAxiosRequestConfig } from 'axios';

export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080/api';

export type TokenGetter = (options?: { fresh?: boolean }) => Promise<string | null>;

const TOKEN_STORAGE_KEY = 'collabcode-auth-token';

/**
 * Returns the stored JWT token. Uses the getter registered by AuthProvider and
 * falls back to localStorage so requests fired before effects run still work.
 */
let registeredGetter: TokenGetter | null = null;

export function setTokenGetter(getter: TokenGetter | null): void {
  registeredGetter = getter;
}

export async function getSessionToken(options?: { fresh?: boolean }): Promise<string | null> {
  if (registeredGetter) return registeredGetter(options);
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

// ── "Server is waking up" notifications (Render free tier cold starts take 1–2 min) ──

const SLOW_REQUEST_MS = 6000;
const slowListeners = new Set<() => void>();
export function onSlowRequest(listener: () => void): () => void {
  slowListeners.add(listener);
  return () => slowListeners.delete(listener);
}

/** Fire-and-forget request that starts waking the backend while the user signs in. */
export function warmUpBackend(): void {
  fetch(`${API_BASE_URL}/health`, { method: 'GET', mode: 'cors' }).catch(() => {
    /* best effort */
  });
}

// ── Axios instance ──────────────────────────────────────────────────────────

type RetryableConfig = InternalAxiosRequestConfig & { _slowTimer?: ReturnType<typeof setTimeout> };

const api = axios.create({
  baseURL: API_BASE_URL,
  // Generous: a cold Render instance can take ~2 minutes to answer, and the AI
  // debug agent runs several compile + Gemini round-trips.
  timeout: 180_000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use(async (config: RetryableConfig) => {
  const isAuthRoute = config.url?.startsWith('/auth/');
  if (!isAuthRoute) {
    const token = await getSessionToken();
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  config._slowTimer = setTimeout(() => slowListeners.forEach((l) => l()), SLOW_REQUEST_MS);
  return config;
});

function clearSlowTimer(config: RetryableConfig | undefined) {
  if (config?._slowTimer) clearTimeout(config._slowTimer);
}

api.interceptors.response.use(
  (response) => {
    clearSlowTimer(response.config as RetryableConfig);
    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as RetryableConfig | undefined;
    clearSlowTimer(config);

    const isAuthRoute = config?.url?.startsWith('/auth/');
    if (error.response?.status === 401 && !isAuthRoute) {
      try {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
      } catch {
        /* ignore */
      }
      if (!window.location.pathname.startsWith('/login') && !window.location.pathname.startsWith('/register')) {
        const back = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.assign(`/login?redirect=${back}`);
      }
    }
    return Promise.reject(error);
  },
);

/** Extracts the user-facing message from an API error. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  const e = err as AxiosError<{ error?: string }>;
  if (e?.response?.data?.error) return e.response.data.error;
  if (e?.response?.status === 401) return 'Your session has expired. Please sign in again.';
  if (e?.response?.status === 429) return 'Too many requests. Please wait a minute and try again.';
  if (e?.code === 'ECONNABORTED') return 'The server took too long to respond. Please try again.';
  if (e?.code === 'ERR_NETWORK') return 'Cannot reach the server. It may be starting up — try again in a moment.';
  return fallback;
}

export default api;
