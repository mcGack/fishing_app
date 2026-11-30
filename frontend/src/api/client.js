// Domyślnie ścieżki względne: w dev Vite proxuje /api -> backend (vite.config.js),
// w produkcji robi to nginx / load balancer. VITE_API_URL pozwala nadpisać (np. https://api.domen.pl/api).
export const API_BASE = import.meta.env.VITE_API_URL || '/api';

// Adres serwera Socket.IO. Pusty string = ten sam origin co frontend.
export const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || '';

// Token dostępu trzymamy WYŁĄCZNIE w pamięci modułu – nie trafia do localStorage/dysku,
// więc podatność XSS nie pozwoli odczytać go „z magazynu”. Sesję po odświeżeniu strony
// odtwarza refresh token w cookie HttpOnly (patrz tryRefresh).
let accessToken = null;
let accessExp = 0; // ms
let currentUser = null;

// Sprzątanie po starszych wersjach aplikacji, które zapisywały JWT w localStorage.
try {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
} catch { /* brak dostępu do storage – ignorujemy */ }

const decodeExpMs = (token) => {
  try {
    const b64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(b64)).exp * 1000;
  } catch {
    return 0;
  }
};

export const getToken = () => accessToken;
export const getUser = () => currentUser;

export const saveSession = ({ token, user }) => {
  accessToken = token;
  accessExp = decodeExpMs(token);
  currentUser = user;
};

export const clearSession = () => {
  accessToken = null;
  accessExp = 0;
  currentUser = null;
};

/** Czy JWT w pamięci jest jeszcze ważny (z 10-sekundowym marginesem). */
export const hasValidToken = () => !!accessToken && accessExp > Date.now() + 10_000;

// Jedno odświeżanie naraz – równoległe żądania z wygasłym tokenem czekają na ten sam wynik.
let refreshPromise = null;

const doRefresh = async () => {
  const r = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
  if (!r.ok) throw new Error('refresh failed');
  const data = await r.json();
  saveSession(data);
  return data.user;
};

// Refresh token jest rotowany, a cookie jest współdzielone między kartami – bez blokady
// dwie karty odświeżające jednocześnie mogłyby się wzajemnie wylogować.
const withRefreshLock = (fn) =>
    typeof navigator !== 'undefined' && navigator.locks
        ? navigator.locks.request('auth-refresh', fn)
        : fn();

/**
 * Wymienia refresh token (cookie HttpOnly, wysyłane automatycznie) na nowy JWT.
 * Zwraca użytkownika albo null, gdy sesja wygasła.
 */
export const tryRefresh = () => {
  if (!refreshPromise) {
    refreshPromise = withRefreshLock(doRefresh)
        .catch(() => {
          clearSession();
          window.dispatchEvent(new Event('auth:logout'));
          return null;
        })
        .finally(() => { refreshPromise = null; });
  }
  return refreshPromise;
};

/** Zwraca ważny token – odświeża, jeśli obecny wygasł. */
export const ensureToken = async () => {
  if (hasValidToken()) return getToken();
  await tryRefresh();
  return getToken();
};

const isAuthEndpoint = (endpoint) => endpoint.startsWith('/auth/');

export const apiRequest = async (endpoint, method = 'GET', body = null, { retry = true } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  // Dla zwykłych wywołań dbamy o ważny token zawczasu; endpointy /auth/* idą bez niego
  const token = isAuthEndpoint(endpoint) ? getToken() : await ensureToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(`${API_BASE}${endpoint}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null,
    credentials: 'include', // cookie refresh tokena (ten sam origin)
  });

  // Token odrzucony mimo wszystko (np. zmiana sekretu) – spróbuj raz odświeżyć i powtórzyć
  if (response.status === 401 && retry && !isAuthEndpoint(endpoint) && token) {
    const user = await tryRefresh();
    if (user) return apiRequest(endpoint, method, body, { retry: false });
  }

  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || 'Wystąpił błąd podczas połączenia z serwerem');
  }
  return data;
};

export const logoutRequest = async () => {
  try {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' });
  } catch {
    // brak sieci – sesję lokalną i tak czyścimy poniżej
  } finally {
    clearSession();
  }
};