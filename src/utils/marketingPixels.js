const COOKIE_CONSENT_KEY = "subastalatam_cookie_consent_v1";
export const COOKIE_CONSENT_VERSION = "2026.12-cookies-v1";

const META_PIXEL_ID = String(import.meta.env.VITE_META_PIXEL_ID || "").trim();
const TIKTOK_PIXEL_ID = String(import.meta.env.VITE_TIKTOK_PIXEL_ID || "").trim();

let metaLoaded = false;
let tiktokLoaded = false;

function buildEventId(prefix = "sl") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 9)}`;
}

export function getCookieConsent() {
  try {
    const raw = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      version: parsed.version || COOKIE_CONSENT_VERSION,
      essential: true,
      analytics: Boolean(parsed.analytics),
      marketing: Boolean(parsed.marketing),
      updatedAt: parsed.updatedAt || null,
    };
  } catch {
    return null;
  }
}

export function saveCookieConsent({ analytics = false, marketing = false } = {}) {
  const payload = {
    version: COOKIE_CONSENT_VERSION,
    essential: true,
    analytics: Boolean(analytics),
    marketing: Boolean(marketing),
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(payload));
  } catch {
    // Sin acceso a localStorage
  }

  if (payload.marketing) {
    loadMetaPixelIfConfigured();
    loadTikTokPixelIfConfigured();
    try {
      if (typeof window !== "undefined" && typeof window.fbq === "function") {
        window.fbq("consent", "grant");
      }
      if (typeof window !== "undefined" && window.ttq?.grantConsent) {
        window.ttq.grantConsent();
      }
    } catch {
      // ignore
    }
  } else {
    try {
      if (typeof window !== "undefined" && typeof window.fbq === "function") {
        window.fbq("consent", "revoke");
      }
      if (typeof window !== "undefined" && window.ttq?.revokeConsent) {
        window.ttq.revokeConsent();
      }
    } catch {
      // ignore
    }
  }

  return payload;
}

export function getPixelStatus() {
  const consent = getCookieConsent();
  return {
    metaConfigured: Boolean(META_PIXEL_ID),
    tiktokConfigured: Boolean(TIKTOK_PIXEL_ID),
    marketingConsented: Boolean(consent?.marketing),
    analyticsConsented: Boolean(consent?.analytics),
  };
}

function loadMetaPixelIfConfigured() {
  if (!META_PIXEL_ID || metaLoaded || typeof window === "undefined") return;
  metaLoaded = true;

  try {
    if (!window.fbq) {
      const fbq = function () {
        if (fbq.callMethod) {
          fbq.callMethod.apply(fbq, arguments);
        } else {
          fbq.queue.push(arguments);
        }
      };
      fbq.push = fbq;
      fbq.loaded = true;
      fbq.version = "2.0";
      fbq.queue = [];
      window.fbq = fbq;
      window._fbq = fbq;

      const script = document.createElement("script");
      script.async = true;
      script.src = "https://connect.facebook.net/en_US/fbevents.js";
      const firstScript = document.getElementsByTagName("script")[0];
      if (firstScript?.parentNode) {
        firstScript.parentNode.insertBefore(script, firstScript);
      } else {
        document.head.appendChild(script);
      }
    }

    window.fbq("consent", "grant");
    window.fbq("init", META_PIXEL_ID);
    window.fbq("track", "PageView");
  } catch {
    metaLoaded = false;
  }
}

function loadTikTokPixelIfConfigured() {
  if (!TIKTOK_PIXEL_ID || tiktokLoaded || typeof window === "undefined") return;
  tiktokLoaded = true;

  try {
    if (!window.ttq) {
      window.TiktokAnalyticsObject = "ttq";
      const ttq = (window.ttq = window.ttq || []);
      ttq.methods = [
        "page",
        "track",
        "identify",
        "instances",
        "debug",
        "on",
        "off",
        "once",
        "ready",
        "alias",
        "group",
        "enableCookie",
        "disableCookie",
        "holdConsent",
        "revokeConsent",
        "grantConsent",
      ];
      ttq.setAndDefer = function (target, method) {
        target[method] = function () {
          target.push([method].concat(Array.prototype.slice.call(arguments, 0)));
        };
      };
      for (let i = 0; i < ttq.methods.length; i += 1) {
        ttq.setAndDefer(ttq, ttq.methods[i]);
      }
      ttq.instance = function (id) {
        const inst = ttq._i[id] || [];
        for (let n = 0; n < ttq.methods.length; n += 1) {
          ttq.setAndDefer(inst, ttq.methods[n]);
        }
        return inst;
      };
      ttq.load = function (id, opts) {
        const src = "https://analytics.tiktok.com/i18n/pixel/events.js";
        ttq._i = ttq._i || {};
        ttq._i[id] = [];
        ttq._i[id]._u = src;
        ttq._t = ttq._t || {};
        ttq._t[id] = +new Date();
        ttq._o = ttq._o || {};
        ttq._o[id] = opts || {};

        const script = document.createElement("script");
        script.type = "text/javascript";
        script.async = true;
        script.src = `${src}?sdkid=${encodeURIComponent(id)}&lib=ttq`;
        const firstScript = document.getElementsByTagName("script")[0];
        if (firstScript?.parentNode) {
          firstScript.parentNode.insertBefore(script, firstScript);
        } else {
          document.head.appendChild(script);
        }
      };
    }

    window.ttq.load(TIKTOK_PIXEL_ID);
    window.ttq.grantConsent?.();
    window.ttq.page();
  } catch {
    tiktokLoaded = false;
  }
}

export function initPixelsIfConsented() {
  const consent = getCookieConsent();
  if (!consent?.marketing) return false;
  loadMetaPixelIfConfigured();
  loadTikTokPixelIfConfigured();
  return true;
}

const META_STANDARD_EVENTS = new Set([
  "PageView",
  "ViewContent",
  "CompleteRegistration",
  "InitiateCheckout",
  "Purchase",
  "Subscribe",
  "Search",
  "AddToWishlist",
]);

const TIKTOK_EVENT_MAP = {
  PageView: "PAGE",
  ViewContent: "ViewContent",
  CompleteRegistration: "CompleteRegistration",
  InitiateCheckout: "InitiateCheckout",
  Purchase: "CompletePayment",
  Subscribe: "Subscribe",
  Search: "Search",
  AddToWishlist: "AddToWishlist",
  LiveBid: "ClickButton",
};

/**
 * Dispara eventos estándar a Meta Pixel y TikTok Pixel únicamente si:
 * 1) El usuario otorgó consentimiento explícito de cookies de marketing.
 * 2) El Pixel ID correspondiente está configurado en Render (VITE_META_PIXEL_ID / VITE_TIKTOK_PIXEL_ID).
 * Nunca envía PII sin cifrar (ni DPI, ni NIT, ni direcciones).
 */
export function trackMarketingEvent(eventName, params = {}) {
  if (typeof window === "undefined") return;
  const consent = getCookieConsent();
  if (!consent?.marketing) return;

  if (META_PIXEL_ID && !metaLoaded) loadMetaPixelIfConfigured();
  if (TIKTOK_PIXEL_ID && !tiktokLoaded) loadTikTokPixelIfConfigured();

  const eventId = params.eventId || buildEventId(eventName.toLowerCase());
  const valueNum = Number(params.value);
  const currency = String(params.currency || "USD").toUpperCase();

  const safePayload = {};
  if (Number.isFinite(valueNum) && valueNum >= 0) {
    safePayload.value = Number(valueNum.toFixed(2));
    safePayload.currency = currency;
  }
  if (params.contentId) {
    safePayload.content_ids = [String(params.contentId)];
    safePayload.content_id = String(params.contentId);
  }
  if (params.contentName) {
    safePayload.content_name = String(params.contentName).slice(0, 120);
  }
  if (params.contentCategory) {
    safePayload.content_category = String(params.contentCategory).slice(0, 80);
  }
  if (params.contentType) {
    safePayload.content_type = String(params.contentType).slice(0, 40);
  } else if (params.contentId) {
    safePayload.content_type = "product";
  }

  // 1) Meta Pixel
  if (META_PIXEL_ID && typeof window.fbq === "function") {
    try {
      if (META_STANDARD_EVENTS.has(eventName)) {
        window.fbq("track", eventName, safePayload, { eventID: eventId });
      } else {
        window.fbq("trackCustom", eventName, safePayload, { eventID: eventId });
      }
    } catch {
      // No interrumpir UX
    }
  }

  // 2) TikTok Pixel (esquema oficial v2: contents, value, currency, event_id en 3er parámetro)
  if (TIKTOK_PIXEL_ID && window.ttq) {
    try {
      const ttEvent = TIKTOK_EVENT_MAP[eventName] || eventName;
      if (ttEvent === "PAGE") {
        window.ttq.page();
      } else {
        const ttPayload = {};
        if (Number.isFinite(valueNum) && valueNum >= 0) {
          ttPayload.value = Number(valueNum.toFixed(2));
          ttPayload.currency = currency;
        }
        if (params.contentName) {
          ttPayload.description = String(params.contentName).slice(0, 120);
        }
        if (params.contentId) {
          ttPayload.contents = [
            {
              content_id: String(params.contentId),
              content_type: safePayload.content_type || "product",
              content_name: safePayload.content_name || "SubastaLatam",
              quantity: 1,
              ...(Number.isFinite(valueNum) && valueNum >= 0
                ? { price: Number(valueNum.toFixed(2)) }
                : {}),
            },
          ];
        }
        window.ttq.track(ttEvent, ttPayload, { event_id: eventId });
      }
    } catch {
      // No interrumpir UX
    }
  }
}
