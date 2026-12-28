const apiBaseUrl = import.meta.env?.VITE_API_BASE_URL ?? '';

export type AuthSession = {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAtUtc: string;
  userId: string;
  email: string;
  roles: string[];
};

const SESSION_KEY = 'kognia.session';
const SESSION_EVENT = 'kognia:session';

export function sessionSnapshot() {
  try { return localStorage.getItem(SESSION_KEY); } catch { return null; }
}

export function subscribeSession(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_KEY || event.key === null) listener();
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(SESSION_EVENT, listener);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SESSION_EVENT, listener);
  };
}

export function getSession(): AuthSession | null {
  try {
    const session = JSON.parse(sessionSnapshot() ?? 'null');
    if (session && ['accessToken', 'refreshToken', 'accessTokenExpiresAtUtc', 'userId', 'email']
      .every(key => typeof session[key] === 'string' && session[key].length > 0)
      && Number.isFinite(Date.parse(session.accessTokenExpiresAtUtc))
      && Array.isArray(session.roles) && session.roles.every((role: unknown) => typeof role === 'string')) return session;
  } catch { /* Invalid or inaccessible storage is treated as signed out. */ }
  return null;
}

export function saveSession(session: AuthSession) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  window.dispatchEvent(new Event(SESSION_EVENT));
}

export function clearSession() {
  localStorage.removeItem(SESSION_KEY);
  window.dispatchEvent(new Event(SESSION_EVENT));
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function revoke(refreshToken: string) {
  await fetch(`${apiBaseUrl}/api/auth/logout`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });
}

export async function logoutSession() {
  const current = getSession();
  clearSession();
  if (current) {
    try { await revoke(current.refreshToken); } catch { /* Local sign-out still succeeds offline. */ }
  }
}

let inFlight: { token: string; promise: Promise<AuthSession | null> } | null = null;

async function refresh(session: AuthSession): Promise<AuthSession | null> {
  const current = getSession();
  if (!current || current.userId !== session.userId) return null;
  if (current.refreshToken !== session.refreshToken) return current;
  if (inFlight?.token === session.refreshToken) return inFlight.promise;
  const rotate = async () => {
    const latest = getSession();
    if (!latest || latest.userId !== session.userId) return null;
    if (latest.refreshToken !== session.refreshToken) return latest;
    const response = await fetch(`${apiBaseUrl}/api/auth/refresh`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: session.refreshToken }),
    });
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        if (getSession()?.refreshToken === session.refreshToken) clearSession();
        return null;
      }
      throw new ApiError(response.status, 'No fue posible renovar la sesión. Intenta nuevamente.');
    }
    const renewed = await response.json() as AuthSession;
    if (getSession()?.refreshToken !== session.refreshToken) {
      // Never resurrect a session after logout or account switching.
      try { await revoke(renewed.refreshToken); } catch { /* Best effort. */ }
      return null;
    }
    saveSession(renewed);
    return renewed;
  };
  // Web Locks serialize refresh across tabs where supported; single-flight covers one tab.
  const promise = (async () => typeof navigator !== 'undefined' && navigator.locks
    ? await navigator.locks.request('kognia-session-refresh', rotate) : await rotate())()
    .finally(() => { if (inFlight?.token === session.refreshToken) inFlight = null; });
  inFlight = { token: session.refreshToken, promise };
  return promise;
}

const anonymousAuth = /^\/api\/auth\/(login|register|refresh|logout|confirm-email|forgot-password|reset-password|resend-confirmation)(?:\?|$)/;

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const publicRead = (!init?.method || init.method === 'GET') && /^\/api\/(catalog\/|billing\/plans(?:\?|$)|certificates\/verify\/)/.test(path);
  let session = anonymousAuth.test(path) || publicRead ? null : getSession();
  if (session && Date.parse(session.accessTokenExpiresAtUtc) <= Date.now() + 30_000) {
    session = await refresh(session);
    if (!session) throw new ApiError(401, 'Tu sesión ha expirado. Inicia sesión nuevamente.');
  }
  const send = (active: AuthSession | null) => {
    const headers = new Headers(init?.headers);
    if (!headers.has('Content-Type') && init?.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
    if (active) headers.set('Authorization', `Bearer ${active.accessToken}`);
    return fetch(`${apiBaseUrl}${path}`, { ...init, headers });
  };
  let response = await send(session);
  if (response.status === 401 && session && !init?.signal?.aborted) {
    const renewed = await refresh(session);
    if (renewed) response = await send(renewed);
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
      400: 'Verifica los datos enviados.', 401: 'Inicia sesión nuevamente.',
      403: 'No tienes permiso para realizar esta acción.', 404: 'El recurso no está disponible.',
      409: 'La operación entra en conflicto con el estado actual.', 429: 'Demasiadas solicitudes. Intenta más tarde.',
      503: 'Servicio no disponible temporalmente.',
    };
    throw new ApiError(response.status, messages[response.status] ?? 'No fue posible completar la solicitud.');
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
