const express = require('express');
const router = express.Router();

const FX_RATE_GTQ_USD = 7.75;
const ALLOWED_EVENTS = new Set([
  'VIEW_LISTING',
  'JOIN_LIVE',
  'BID_PLACED',
  'CHECKOUT_START',
  'PURCHASE_OK',
]);

function createAnalyticsRouter({ supabaseAdmin, pgPool = null, refreshToken = null }) {
  router.post('/events', async (req, res) => {
    try {
      const {
        session_hash,
        event_name,
        country_code = 'GT',
        currency_code = 'GTQ',
        shipping_lane = 'LOCAL',
        user_id_hash = null,
        listing_id = null,
        order_id = null,
        referral_code = null,
        utm_source = null,
        amount_gtq = null,
        amount_usd = null,
      } = req.body || {};

      const normalizedEvent = String(event_name || '').trim().toUpperCase();
      const cleanSessionHash = String(session_hash || '').trim();

      if (!cleanSessionHash || !ALLOWED_EVENTS.has(normalizedEvent)) {
        return res.status(400).json({
          ok: false,
          error: 'session_hash obligatorio y event_name valido requerido',
        });
      }

      const normalizedCurrency = String(currency_code || 'GTQ').toUpperCase();
      const resolvedUsd =
        normalizedEvent === 'PURCHASE_OK'
          ? amount_usd != null
            ? Number(amount_usd)
            : amount_gtq != null && normalizedCurrency === 'GTQ'
              ? Number((Number(amount_gtq) / FX_RATE_GTQ_USD).toFixed(4))
              : 0
          : amount_usd != null
            ? Number(amount_usd)
            : null;

      const row = {
        session_hash: cleanSessionHash,
        event_name: normalizedEvent,
        country_code: String(country_code || 'GT').toUpperCase(),
        currency_code: normalizedCurrency,
        shipping_lane: String(shipping_lane || 'LOCAL').toUpperCase(),
        user_id_hash,
        listing_id,
        order_id,
        referral_code,
        utm_source,
        amount_usd: resolvedUsd,
      };

      const { error } = await supabaseAdmin
        .schema('analytics')
        .from('events_raw')
        .insert(row);

      if (error) {
        console.error('[analytics/events] Supabase insert error:', error);
        return res.status(500).json({ ok: false, error: error.message });
      }

      return res.status(202).json({ ok: true, event_name: normalizedEvent });
    } catch (err) {
      console.error('[analytics/events] Unexpected error:', err);
      return res.status(500).json({ ok: false, error: 'Error interno al registrar evento' });
    }
  });

  router.post('/refresh-mvs', async (req, res) => {
    try {
      const provided = req.headers['x-analytics-refresh-token'];
      if (refreshToken && provided !== refreshToken) {
        return res.status(401).json({ ok: false, error: 'Token de refresco invalido' });
      }

      if (pgPool) {
        await pgPool.query('SELECT analytics.refresh_all_mvs();');
      } else {
        const { error } = await supabaseAdmin.rpc('refresh_all_mvs');
        if (error) throw error;
      }

      return res.json({ ok: true, refreshed_at: new Date().toISOString() });
    } catch (err) {
      console.error('[analytics/refresh-mvs] Error:', err);
      return res.status(500).json({ ok: false, error: 'No se pudieron refrescar las vistas' });
    }
  });

  return router;
}

module.exports = { createAnalyticsRouter, ALLOWED_EVENTS, FX_RATE_GTQ_USD };
