const TOKEN_STORAGE_KEY = "subastalatam_auth_token";
const AUTH_EXPIRED_EVENT = "subastalatam:auth-expired";

let interceptorInstalled = false;

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, String(token));
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignorar en entornos sin localStorage
  }
}

export function clearAuthToken() {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // Ignorar
  }
}

export function buildAuthHeaders(extra = {}) {
  const headers = { ...extra };
  const token = getAuthToken();
  if (token && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export function onAuthExpired(listener) {
  window.addEventListener(AUTH_EXPIRED_EVENT, listener);
  return () => window.removeEventListener(AUTH_EXPIRED_EVENT, listener);
}

/**
 * Adjunta automáticamente Authorization: Bearer <JWT> en todas las llamadas
 * hacia apiUrl (incluyendo todos los subcomponentes y subidas de clips).
 */
export function installAuthFetchInterceptor(apiUrl = "") {
  if (interceptorInstalled || typeof window === "undefined" || !window.fetch) {
    return;
  }
  const cleanApiBase = String(apiUrl || "").replace(/\/+$/, "");
  if (!cleanApiBase) return;

  const originalFetch = window.fetch.bind(window);

  window.fetch = async (input, init = undefined) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
        ? input.toString()
        : input?.url || "";

    const isApiTarget =
      url.startsWith(cleanApiBase) ||
      (cleanApiBase === "" && url.startsWith("/api/"));

    if (!isApiTarget) {
      return originalFetch(input, init);
    }

    const token = getAuthToken();
    let nextInit = init;

    if (token) {
      const headers = new Headers(
        init?.headers || (input instanceof Request ? input.headers : undefined)
      );
      if (!headers.has("Authorization")) {
        headers.set("Authorization", `Bearer ${token}`);
      }
      nextInit = { ...(init || {}), headers };
    }

    const response = await originalFetch(input, nextInit);

    if (response.status === 401 && token && !url.includes("/api/auth/login")) {
      try {
        const clone = response.clone();
        const body = await clone.json().catch(() => ({}));
        if (body?.code === "TOKEN_EXPIRED" || body?.code === "INVALID_TOKEN") {
          clearAuthToken();
          window.dispatchEvent(
            new CustomEvent(AUTH_EXPIRED_EVENT, {
              detail: { code: body.code, message: body.error || "Sesión expirada." },
            })
          );
        }
      } catch {
        // Ignorar errores al inspeccionar respuesta
      }
    }

    return response;
  };

  interceptorInstalled = true;
}
