// ============================================================================
// SubastaLatam - Módulo de Analítica y ML (Admin API + Helper de ingesta)
// Archivo: analyticsRoutes.js
// Uso en server.js:
//   const registerAnalyticsRoutes = require("./analyticsRoutes");
//   registerAnalyticsRoutes(app, { pool, requireAuth, requireAdmin });
// ============================================================================

const crypto = require("crypto");

/**
 * Hashea identificadores para no guardar PII directa en analytics.events_raw.
 * Configura ANALYTICS_HASH_SALT en las variables de entorno de Render.
 */
function hashAnalyticsId(value) {
  if (value === null || value === undefined || value === "") return null;
  const salt = process.env.ANALYTICS_HASH_SALT || "subastalatam-default-salt-change-me";
  return crypto
    .createHmac("sha256", salt)
    .update(String(value))
    .digest("hex");
}

/**
 * Registra un evento en analytics.events_raw (append-only, sin bloquear el flujo).
 * Respeta privacy_opt_in si se pasa en el objeto.
 */
async function trackAnalyticsEvent(pool, payload = {}) {
  try {
    if (payload.privacyOptIn === false) {
      return { skipped: true, reason: "PRIVACY_OPT_OUT" };
    }

    const eventName = String(payload.eventName || "").trim().toUpperCase();
    if (!eventName) {
      return { skipped: true, reason: "MISSING_EVENT_NAME" };
    }

    const sessionHash =
      payload.sessionHash || hashAnalyticsId(payload.sessionId || `anon-${Date.now()}`);
    const userIdHash = payload.userId ? hashAnalyticsId(payload.userId) : null;

    await pool.query(
      `
      INSERT INTO analytics.events_raw (
        event_name,
        country_code,
        currency_code,
        shipping_lane,
        session_hash,
        user_id_hash,
        listing_id,
        order_id,
        referral_code,
        utm_source,
        utm_campaign,
        amount_usd,
        metadata
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb)
      `,
      [
        eventName,
        String(payload.countryCode || "GT").trim().toUpperCase().slice(0, 4),
        String(payload.currencyCode || "GTQ").trim().toUpperCase().slice(0, 8),
        String(payload.shippingLane || "LOCAL").trim().toUpperCase(),
        sessionHash,
        userIdHash,
        payload.listingId || null,
        payload.orderId || null,
        payload.referralCode ? String(payload.referralCode).trim() : null,
        payload.utmSource ? String(payload.utmSource).trim() : null,
        payload.utmCampaign ? String(payload.utmCampaign).trim() : null,
        Number(payload.amountUsd || 0),
        JSON.stringify(payload.metadata || {}),
      ]
    );

    return { ok: true };
  } catch (err) {
    console.error("[analytics/trackEvent]", err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * Registra los endpoints internos protegidos por RBAC (ADMIN) para Analítica IA.
 */
function registerAnalyticsRoutes(app, { pool, requireAuth, requireAdmin }) {
  // GET /api/admin/analytics/overview?days=30&country=GT
  app.get("/api/admin/analytics/overview", requireAuth, requireAdmin, async (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const country = String(req.query.country || "GT").trim().toUpperCase().slice(0, 4);

    try {
      const [funnelRes, creatorsRes, carriersRes] = await Promise.all([
        pool.query(
          `
          SELECT
            day_gt,
            country_code,
            shipping_lane,
            views,
            live_joins,
            bids,
            checkouts,
            purchases,
            gmv_usd
          FROM analytics.mv_daily_funnel
          WHERE country_code = $1
            AND day_gt >= (CURRENT_DATE - ($2::int * INTERVAL '1 day'))::date
          ORDER BY day_gt DESC, shipping_lane ASC
          `,
          [country, days]
        ),
        pool.query(
          `
          SELECT
            referral_code,
            country_code,
            attributed_views,
            attributed_bids,
            attributed_purchases,
            attributed_gmv_usd,
            last_event_at
          FROM analytics.mv_creator_attribution
          WHERE country_code = $1
          ORDER BY attributed_gmv_usd DESC, attributed_purchases DESC
          LIMIT 50
          `,
          [country]
        ),
        pool.query(
          `
          SELECT
            carrier_name,
            shipping_mode,
            total_labels,
            delivered_labels,
            delivery_rate_pct,
            accrued_usd,
            settled_usd
          FROM analytics.mv_carrier_performance
          ORDER BY total_labels DESC, carrier_name ASC
          LIMIT 50
          `
        ),
      ]);

      return res.json({
        ok: true,
        filters: { country, days },
        funnel: funnelRes.rows,
        creators: creatorsRes.rows,
        carriers: carriersRes.rows,
      });
    } catch (err) {
      console.error("[admin/analytics/overview]", err);
      return res.status(500).json({
        ok: false,
        error: "No se pudo consultar la capa analítica en Supabase.",
      });
    }
  });

  // POST /api/admin/analytics/refresh
  app.post("/api/admin/analytics/refresh", requireAuth, requireAdmin, async (_req, res) => {
    try {
      await pool.query("SELECT analytics.refresh_all_mvs()");
      return res.json({ ok: true, refreshed_at: new Date().toISOString() });
    } catch (err) {
      console.error("[admin/analytics/refresh]", err);
      return res.status(500).json({
        ok: false,
        error: "No se pudieron refrescar las vistas materializadas.",
      });
    }
  });

  // GET /api/admin/analytics/carrier-ledger-check?order=SL-GT-6159967
  app.get(
    "/api/admin/analytics/carrier-ledger-check",
    requireAuth,
    requireAdmin,
    async (req, res) => {
      const ref = String(req.query.order || "").trim();
      if (!ref) {
        return res.status(400).json({ ok: false, error: "Parámetro ?order= requerido." });
      }
      try {
        const result = await pool.query(
          `
          SELECT
            dl.id AS dispatch_label_id,
            dl.carrier_name,
            dl.shipping_mode,
            dl.delivered_at,
            csl.*
          FROM public.dispatch_labels dl
          LEFT JOIN public.carrier_settlement_ledger csl
            ON csl.dispatch_label_id = dl.id
          WHERE dl.tracking_number = $1
             OR dl.order_reference = $1
          ORDER BY dl.id DESC
          `,
          [ref]
        );
        return res.json({ ok: true, order: ref, rows: result.rows });
      } catch (err) {
        console.error("[admin/analytics/carrier-ledger-check]", err);
        return res.status(500).json({
          ok: false,
          error: "No se pudo verificar el asiento en carrier_settlement_ledger.",
        });
      }
    }
  );
}

module.exports = {
  registerAnalyticsRoutes,
  trackAnalyticsEvent,
  hashAnalyticsId,
};
