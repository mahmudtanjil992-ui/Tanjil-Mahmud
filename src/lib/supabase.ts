import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const STORAGE_URL_KEY = 'fundmate_supabase_url';
const STORAGE_ANON_KEY = 'fundmate_supabase_anon_key';

export interface SupabaseConfigState {
  url: string;
  anonKey: string;
  source: 'env' | 'local' | 'missing';
}

export interface SupabaseDiagnosticEntry {
  timestamp: string;
  method: string;
  url: string;
  status: number;
  statusText?: string;
  errorName?: string;
  errorMessage?: string;
}

const MAX_DIAGNOSTICS = 25;
const diagnosticLog: SupabaseDiagnosticEntry[] = [];

function recordDiagnostic(entry: SupabaseDiagnosticEntry): void {
  diagnosticLog.push(entry);
  if (diagnosticLog.length > MAX_DIAGNOSTICS) {
    diagnosticLog.shift();
  }
}

export function getRecentSupabaseDiagnostics(): SupabaseDiagnosticEntry[] {
  return [...diagnosticLog];
}

export function getLastFailedSupabaseRequest(): SupabaseDiagnosticEntry | null {
  for (let i = diagnosticLog.length - 1; i >= 0; i -= 1) {
    const item = diagnosticLog[i];
    if (item.status === 0 || item.status >= 400) {
      return item;
    }
  }
  return null;
}

/**
 * Strips any sensitive query parameters (tokens, keys, passwords, codes)
 * before logging or displaying a request URL.
 */
export function sanitizeUrlForLog(input: RequestInfo | URL): string {
  const raw =
    typeof input === 'string'
      ? input
      : input instanceof URL
      ? input.toString()
      : input.url;

  try {
    const parsed = new URL(raw);
    const sensitiveParams = ['apikey', 'token', 'access_token', 'refresh_token', 'password', 'code'];
    for (const key of sensitiveParams) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return raw.split('?')[0];
  }
}

function safeReadStorage(key: string): string {
  try {
    return typeof window !== 'undefined' ? (window.localStorage.getItem(key) || '').trim() : '';
  } catch {
    return '';
  }
}

/**
 * Normalizes a Supabase URL to its bare origin (e.g. https://xyz.supabase.co)
 * so paths like /rest/v1/, /auth/v1/, or trailing slashes are never appended twice.
 */
export function normalizeSupabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.origin;
  } catch {
    return trimmed
      .replace(/\/(rest|auth|storage|functions|realtime)\/v1.*$/i, '')
      .replace(/\/+$/, '');
  }
}

/**
 * Guards against accidentally using a secret `service_role` or `sb_secret_*` key in frontend code.
 */
export function isServiceRoleJwt(token: string): boolean {
  if (token.trim().startsWith('sb_secret_')) {
    return true;
  }
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = atob(base64);
    const payload = JSON.parse(json) as { role?: string };
    return payload.role === 'service_role';
  } catch {
    return false;
  }
}

export function isValidSupabaseUrl(url: string): boolean {
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

/**
 * Purges outdated localStorage keys (from old manual setup or another Supabase project)
 * when authoritative environment variables are loaded.
 */
function purgeOutdatedLocalStorage(activeUrl: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_URL_KEY);
    window.localStorage.removeItem(STORAGE_ANON_KEY);

    const activeRef = new URL(activeUrl).hostname.split('.')[0];
    const expectedAuthPrefix = `sb-${activeRef}-`;
    for (let i = window.localStorage.length - 1; i >= 0; i -= 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('sb-') && !k.startsWith(expectedAuthPrefix)) {
        window.localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage access issues
  }
}

export function getSupabaseConfig(): SupabaseConfigState {
  const rawEnvUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
  const envUrl = normalizeSupabaseUrl(rawEnvUrl);
  const envKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '';

  if (envUrl && envKey && isValidSupabaseUrl(envUrl) && !isServiceRoleJwt(envKey)) {
    purgeOutdatedLocalStorage(envUrl);
    return { url: envUrl, anonKey: envKey, source: 'env' };
  }

  const rawLocalUrl = safeReadStorage(STORAGE_URL_KEY);
  const localUrl = normalizeSupabaseUrl(rawLocalUrl);
  const localKey = safeReadStorage(STORAGE_ANON_KEY);

  if (localUrl && localKey && isValidSupabaseUrl(localUrl) && !isServiceRoleJwt(localKey)) {
    return { url: localUrl, anonKey: localKey, source: 'local' };
  }

  return { url: '', anonKey: '', source: 'missing' };
}

export function isSupabaseConfigured(): boolean {
  return getSupabaseConfig().source !== 'missing';
}

export interface SupabaseAuthDiagnosticResult {
  ok: boolean;
  category: 'ok' | 'http_error' | 'cors_or_network_error' | 'offline' | 'missing_config';
  endpoint: string;
  status: number;
  statusText?: string;
  corsAllowedOrigin: string | null;
  latencyMs: number;
  inIframe: boolean;
  errorName?: string;
  errorMessage?: string;
  checkedAt: string;
}

/**
 * Safely checks reachability of the Supabase Auth settings endpoint (`GET /auth/v1/settings`)
 * using only the public apikey header. Never logs or returns API keys, passwords, or tokens.
 */
export async function checkSupabaseAuthEndpoint(): Promise<SupabaseAuthDiagnosticResult> {
  const checkedAt = new Date().toISOString();
  const inIframe = typeof window !== 'undefined' && window.self !== window.top;
  const config = getSupabaseConfig();

  if (config.source === 'missing' || !config.url || !config.anonKey) {
    return {
      ok: false,
      category: 'missing_config',
      endpoint: '',
      status: 0,
      corsAllowedOrigin: null,
      latencyMs: 0,
      inIframe,
      errorMessage: 'Supabase URL or public publishable key is not configured.',
      checkedAt,
    };
  }

  const endpoint = `${config.url}/auth/v1/settings`;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      category: 'offline',
      endpoint,
      status: 0,
      corsAllowedOrigin: null,
      latencyMs: 0,
      inIframe,
      errorName: 'OfflineError',
      errorMessage: 'Browser reports navigator.onLine === false.',
      checkedAt,
    };
  }

  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      headers: {
        apikey: config.anonKey,
      },
    });
    const latencyMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start)
    );
    const corsAllowedOrigin = response.headers.get('access-control-allow-origin');

    recordDiagnostic({
      timestamp: checkedAt,
      method: 'GET',
      url: endpoint,
      status: response.status,
      statusText: response.statusText || undefined,
    });

    if (!response.ok) {
      return {
        ok: false,
        category: 'http_error',
        endpoint,
        status: response.status,
        statusText: response.statusText || undefined,
        corsAllowedOrigin,
        latencyMs,
        inIframe,
        errorMessage: `Supabase Auth endpoint responded with HTTP ${response.status}${
          response.statusText ? ` (${response.statusText})` : ''
        }.`,
        checkedAt,
      };
    }

    return {
      ok: true,
      category: 'ok',
      endpoint,
      status: response.status,
      statusText: response.statusText || undefined,
      corsAllowedOrigin,
      latencyMs,
      inIframe,
      checkedAt,
    };
  } catch (err) {
    const latencyMs = Math.max(
      1,
      Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start)
    );
    const errorName = err instanceof Error ? err.name : 'FetchError';
    const errorMessage = err instanceof Error ? err.message : String(err);

    const entry: SupabaseDiagnosticEntry = {
      timestamp: checkedAt,
      method: 'GET',
      url: endpoint,
      status: 0,
      errorName,
      errorMessage,
    };
    recordDiagnostic(entry);
    console.warn('[FundMate Auth Diagnostic]', entry);

    return {
      ok: false,
      category: 'cors_or_network_error',
      endpoint,
      status: 0,
      corsAllowedOrigin: null,
      latencyMs,
      inIframe,
      errorName,
      errorMessage,
      checkedAt,
    };
  }
}

let cachedClient: SupabaseClient | null = null;
let cachedSignature = '';

export function getSupabaseClient(): SupabaseClient | null {
  const config = getSupabaseConfig();
  if (config.source === 'missing') {
    cachedClient = null;
    cachedSignature = '';
    return null;
  }

  const signature = `${config.url}::${config.anonKey}`;
  if (!cachedClient || cachedSignature !== signature) {
    cachedClient = createClient(config.url, config.anonKey, {
      global: {
        headers: {
          apikey: config.anonKey,
        },
        fetch: async (input, init) => {
          const method = (
            init?.method ||
            (input instanceof Request ? input.method : 'GET')
          ).toUpperCase();
          const safeUrl = sanitizeUrlForLog(input);

          const headers = new Headers(input instanceof Request ? input.headers : undefined);
          if (init?.headers) {
            new Headers(init.headers).forEach((value, key) => {
              headers.set(key, value);
            });
          }
          if (!headers.has('apikey')) {
            headers.set('apikey', config.anonKey);
          }
          // Supabase publishable keys (sb_publishable_*) are not JWTs and belong only in `apikey`.
          if (
            config.anonKey.startsWith('sb_publishable_') &&
            headers.get('Authorization') === `Bearer ${config.anonKey}`
          ) {
            headers.delete('Authorization');
          }

          try {
            // Single-attempt fetch: never automatically retry auth/token or mutation requests.
            const response = await fetch(input, { ...init, headers });

            if (!response.ok) {
              const entry: SupabaseDiagnosticEntry = {
                timestamp: new Date().toISOString(),
                method,
                url: safeUrl,
                status: response.status,
                statusText: response.statusText,
              };
              recordDiagnostic(entry);
              console.warn('[FundMate Supabase HTTP]', entry);
            } else {
              recordDiagnostic({
                timestamp: new Date().toISOString(),
                method,
                url: safeUrl,
                status: response.status,
              });
            }

            return response;
          } catch (err) {
            const errorName = err instanceof Error ? err.name : 'FetchError';
            const errorMessage = err instanceof Error ? err.message : String(err);
            const entry: SupabaseDiagnosticEntry = {
              timestamp: new Date().toISOString(),
              method,
              url: safeUrl,
              status: 0,
              errorName,
              errorMessage,
            };
            recordDiagnostic(entry);
            console.warn('[FundMate Supabase Fetch Failed]', entry);
            throw err;
          }
        },
      },
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    cachedSignature = signature;
  }

  return cachedClient;
}

export function saveSupabaseConfig(url: string, anonKey: string): { ok: boolean; error?: string } {
  const cleanUrl = normalizeSupabaseUrl(url);
  const cleanKey = anonKey.trim();

  if (!isValidSupabaseUrl(cleanUrl)) {
    return { ok: false, error: 'Please enter a valid HTTPS Supabase Project URL (without /rest/v1/).' };
  }
  if (!cleanKey || cleanKey.length < 20) {
    return { ok: false, error: 'Please enter a valid Supabase public publishable or anon key.' };
  }
  if (isServiceRoleJwt(cleanKey)) {
    return {
      ok: false,
      error: 'Security Violation: Never use a service_role or secret key in the frontend.',
    };
  }

  try {
    window.localStorage.setItem(STORAGE_URL_KEY, cleanUrl);
    window.localStorage.setItem(STORAGE_ANON_KEY, cleanKey);
    cachedClient = null;
    cachedSignature = '';
    return { ok: true };
  } catch {
    return { ok: false, error: 'Unable to save configuration to browser storage.' };
  }
}

export function clearSupabaseConfig(): void {
  try {
    window.localStorage.removeItem(STORAGE_URL_KEY);
    window.localStorage.removeItem(STORAGE_ANON_KEY);
  } catch {
    // ignore storage errors
  }
  cachedClient = null;
  cachedSignature = '';
}
