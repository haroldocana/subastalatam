const PIXEL_ID_TIKTOK = 'DCK7P2RC77U6UE01LS3G';
const FX_RATE_GTQ_USD = 7.75;

const EVENT_MAP = {
  page_view: 'VIEW_LISTING',
  view_item: 'VIEW_LISTING',
  view_listing: 'VIEW_LISTING',
  viewcontent: 'VIEW_LISTING',
  live_join: 'JOIN_LIVE',
  join_live: 'JOIN_LIVE',
  bid_placed: 'BID_PLACED',
  add_to_cart: 'CHECKOUT_START',
  addtocart: 'CHECKOUT_START',
  checkout_start: 'CHECKOUT_START',
  initiatecheckout: 'CHECKOUT_START',
  purchase: 'PURCHASE_OK',
  purchase_ok: 'PURCHASE_OK',
};

const SESSION_STORAGE_KEY = 'sl_session_hash';

export function getSessionHash() {
  try {
    let hash = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!hash) {
      hash =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, hash);
    }
    return hash;
  } catch {
    return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function normalizeEventName(rawEventName) {
  const cleaned = String(rawEventName || '').trim().toLowerCase().replace(/\s+/g, '_');
  return EVENT_MAP[cleaned] || String(rawEventName || '').trim().toUpperCase();
}

export function installSlTrackEvent(apiBaseUrl = '') {
  window.slTrackEvent = function slTrackEvent(rawEventName, payload = {}) {
    const eventName = normalizeEventName(rawEventName);
    if (!eventName) return;

    const sessionHash = payload.session_hash || getSessionHash();
    const countryCode = String(payload.country_code || 'GT').toUpperCase();
    const currencyCode = String(payload.currency_code || 'GTQ').toUpperCase();
    const shippingLane = String(payload.shipping_lane || 'LOCAL').toUpperCase();
    const fxRate = Number(payload.fx_rate || FX_RATE_GTQ_USD);

    const amountGtq = payload.amount_gtq != null ? Number(payload.amount_gtq) : null;
    const amountUsd =
      payload.amount_usd != null
        ? Number(payload.amount_usd)
        : amountGtq != null && currencyCode === 'GTQ'
          ? Number((amountGtq / fxRate).toFixed(4))
          : null;

    if (typeof window.fbq === 'function') {
      window.fbq('trackCustom', eventName, {
        currency: currencyCode,
        value: amountUsd ?? amountGtq ?? 0,
        country: countryCode,
      });
    }

    if (window.ttq && typeof window.ttq.track === 'function') {
      window.ttq.track(eventName, {
        pixel_id: PIXEL_ID_TIKTOK,
        currency: currencyCode,
        value: amountUsd ?? amountGtq ?? 0,
      });
    }

    const body = {
      session_hash: sessionHash,
      event_name: eventName,
      country_code: countryCode,
      currency_code: currencyCode,
      shipping_lane: shippingLane,
      user_id_hash: payload.user_id_hash || null,
      listing_id: payload.listing_id || null,
      order_id: payload.order_id || null,
      referral_code: payload.referral_code || null,
      utm_source: payload.utm_source || `tiktok_pixel_${PIXEL_ID_TIKTOK}`,
      amount_gtq: amountGtq,
      amount_usd: eventName === 'PURCHASE_OK' ? amountUsd : payload.amount_usd ?? null,
    };

    const url = `${apiBaseUrl}/api/analytics/events`;
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch((err) => {
      console.error('[slTrackEvent] Error enviando evento a backend:', err);
    });
  };
}
