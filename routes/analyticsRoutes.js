import express from "express";
import { createClient } from "@supabase/supabase-js";

const FX_RATE_GTQ_USD = 7.75;
const ALLOWED_EVENTS = new Set([
  "VIEW_LISTING",
  "JOIN_LIVE",
  "BID_PLACED",
  "CHECKOUT_START",
  "PURCHASE_OK",
]);

function normalizeEventRow(payload = {}) {
  const {
    session_hash,
    event_name,
    country_code = "GT",
    currency_code = "GTQ",
    shipping_lane = "LOCAL",
    user_id_hash = null,
    listing_id = null,
    order_id = null,
    referral_code = null,
    utm_source = null,
    amount_gtq = null,
    amount_usd = null,
  } = payload;

  const normalizedEvent = String(event_name || "").trim().toUpperCase();
  const cleanSessionHash = String(session_hash || "").trim();

  if (!cleanSessionHash || !ALLOWED_EVENTS.has(normalizedEvent)) {
    return {
      error: "session_hash obligatorio y event_name valido requerido",
    };
  }

  const normalizedCurrency = String(currency_code || "GTQ").toUpperCase();
  const resolvedUsd =
    normalizedEvent === "PURCHASE_OK"
      ? amount_usd != null
        ? Number(amount_usd)
        : amount_gtq != null && normalizedCurrency === "GTQ"
          ? Number((Number(amount_gtq) / FX_RATE_GTQ_USD).toFixed(4))
          : 0
      : amount_usd != null
        ? Number(amount_usd)
        : null;

  return {
    row: {
      session_hash: cleanSessionHash,
      event_name: normalizedEvent,
      country_code: String(country_code || "GT").toUpperCase(),
      currency_code: normalizedCurrency,
      shipping_lane: String(shipping_lane || "LOCAL").toUpperCase(),
      user_id_hash,
      listing_id,
      order_id,
      referral_code,
      utm_source,
      amount_usd: resolvedUsd,
    },
  };
}

/**
 * Router ESM para ingesta automÃ¡tica de pÃ­xeles (Meta / TikTok)
 * y refresco protegido de vistas materializadas en Supabase.
 * Montado en server.js en: app.use("/api/analytics", createAnalyticsRouter(...))
 */
export function createAnalyticsRouter({
  pool = null,
  supabaseUrl = process.env.SUPABASE_URL || "",
  supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  refreshToken = process.env.ANALYTICS_REFRESH_TOKEN || null,
} = {}) {
  const router = express.Router();

  const supabaseAdmin =
    supabaseUrl && supabaseServiceRoleKey
      ? createClient(supabaseUrl, supabaseServiceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;

  router.post("/events", async (req, res) => {
    try {
      const { row, error: validationError } = normalizeEventRow(req.body);
      if (validationError) {
        return res.status(400).json({ ok: false, error: validationError });
      }

      if (supabaseAdmin) {
        const { error } = await supabaseAdmin
          .schema("analytics")
          .from("events_raw")
          .insert(row);
        if (error) {
          console.error("[analytics/events] Supabase insert error:", error);
          return res.status(500).json({ ok: false, error: error.message });
        }
      } else if (pool) {
        await pool.query(
          `INSERT INTO analytics.events_raw (
             session_hash, event_name, country_code, currency_code, shipping_lane,
             user_id_hash, listing_id, order_id, referral_code, utm_source, amount_usd
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            row.session_hash,
            row.event_name,
            row.country_code,
            row.currency_code,
            row.shipping_lane,
            row.user_id_hash,
            row.listing_id,
            row.order_id,
            row.referral_code,
            row.utm_source,
            row.amount_usd,
          ]
        );
      } else {
        return res.status(503).json({
          ok: false,
          error: "Analitica no configurada en el servidor",
        });
      }

      return res.status(202).json({
        ok: true,
        event_name: row.event_name,
        amount_usd: row.amount_usd,
      });
    } catch (err) {
      console.error("[analytics/events] Unexpected error:", err);
      return res.status(500).json({ ok: false, error: "Error interno" });
    }
  });

  router.post("/refresh-mvs", async (req, res) => {
    try {
      const provided = req.headers["x-analytics-refresh-token"];
      if (refreshToken && provided !== refreshToken) {
        return res.status(401).json({ ok: false, error: "Token invalido" });
      }
      if (pool) {
        await pool.query("SELECT analytics.refresh_all_mvs();");
      } else if (supabaseAdmin) {
        const { error } = await supabaseAdmin.rpc("refresh_all_mvs");
        if (error) throw error;
      } else {
        return res.status(503).json({
          ok: false,
          error: "Base de datos no configurada para refrescar vistas",
        });
      }
      return res.json({ ok: true, refreshed_at: new Date().toISOString() });
    } catch (err) {
      console.error("[analytics/refresh-mvs] Error:", err);
      return res.status(500).json({ ok: false, error: "Error al refrescar" });
    }
  });

  return router;
}

/**
 * Registro de endpoints de analÃ­tica protegidos por RBAC ADMIN
 * compatible con la llamada existente en server.js:
 * registerAnalyticsRoutes(app, { pool, requireAuth, requireAdmin })
 */
export function registerAnalyticsRoutes(
  app,
  { pool, requireAuth, requireAdmin } = {}
) {
  if (!app || !pool) return;

  const authChain = [requireAuth, requireAdmin].filter(
    (fn) => typeof fn === "function"
  );

  app.get("/api/admin/analytics/funnel", ...authChain, async (_req, res) => {
    try {
      const { rows } = await pool.query(
        "SELECT * FROM analytics.mv_daily_funnel ORDER BY 1 DESC LIMIT 60"
      );
      res.json({ ok: true, items: rows });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/admin/analytics/carriers", ...authChain, async (_req, res) => {
    try {
      const { rows } = await pool.query(
        "SELECT * FROM analytics.mv_carrier_performance ORDER BY 1 DESC LIMIT 60"
      );
      res.json({ ok: true, items: rows });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/admin/analytics/events", ...authChain, async (req, res) => {
    try {
      const limit = Math.min(Math.max(Number(req.query?.limit) || 50, 1), 200);
      const { rows } = await pool.query(
        `SELECT session_hash, event_name, country_code, currency_code, shipping_lane,
                utm_source, referral_code, amount_usd, occurred_at
         FROM analytics.events_raw
         ORDER BY occurred_at DESC
         LIMIT $1`,
        [limit]
      );
      res.json({ ok: true, items: rows });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.post("/api/admin/analytics/refresh", ...authChain, async (_req, res) => {
    try {
      await pool.query("SELECT analytics.refresh_all_mvs();");
      res.json({ ok: true, refreshed_at: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });
}

export default createAnalyticsRouter;
