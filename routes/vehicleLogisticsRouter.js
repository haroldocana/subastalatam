import crypto from "crypto";
import express from "express";

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value || "")).digest("hex");
}

function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

const VALID_LEGS = ["US_GROUND", "OCEAN_FREIGHT", "GT_CUSTOMS"];

const VALID_EVENTS = [
  "VEHICLE_PICKED_UP",
  "INSPECTION_REPORT_UPLOADED",
  "ARRIVED_AT_PORT_MIAMI",
  "LOADED_ON_VESSEL",
  "IN_TRANSIT_OCEAN",
  "ARRIVED_AT_GT_PORT",
  "CUSTOMS_HOLD",
  "CUSTOMS_CLEARED",
  "READY_FOR_PICKUP_GT",
  "DELIVERED",
  "EXCEPTION",
];

function verifyHmacSignature(rawBody, secret, providedSignature) {
  if (!secret) return true;
  if (!providedSignature || typeof providedSignature !== "string") return false;
  const cleanSig = providedSignature.trim().replace(/^sha256=/i, "");
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody || "")
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(cleanSig, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Router de logística multi-tramo por VIN para vehículos importados (EE. UU. -> Guatemala / LATAM)
 * y vista consolidada de soporte/auditoría en la consola Admin.
 */
export default function createVehicleLogisticsRouter({
  pool,
  loadUserContext,
  requireAdmin,
  writeLog,
}) {
  const router = express.Router();
  let schemaReadyPromise = null;

  async function ensureSchema() {
    if (!schemaReadyPromise) {
      schemaReadyPromise = (async () => {
        await pool.query(`
          CREATE TABLE IF NOT EXISTS public.vehicle_shipment_events (
            id BIGSERIAL PRIMARY KEY,
            listing_id BIGINT REFERENCES public.listings(id) ON DELETE SET NULL,
            vin TEXT NOT NULL,
            carrier_api_key_id BIGINT,
            carrier_name TEXT,
            leg TEXT NOT NULL,
            event_code TEXT NOT NULL,
            bill_of_lading TEXT,
            vessel_or_container TEXT,
            location_text TEXT,
            country_code TEXT DEFAULT 'US',
            note TEXT,
            photos_json JSONB DEFAULT '[]'::jsonb,
            occurred_at_utc TIMESTAMPTZ NOT NULL DEFAULT now(),
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
        `);

        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_vehicle_ship_vin
            ON public.vehicle_shipment_events (UPPER(vin), occurred_at_utc DESC, id DESC);
          CREATE INDEX IF NOT EXISTS idx_vehicle_ship_listing
            ON public.vehicle_shipment_events (listing_id, occurred_at_utc DESC, id DESC);
        `);
      })().catch((err) => {
        schemaReadyPromise = null;
        console.error("[VEHICLE-LOGISTICS] Error preparando esquema:", err.message);
      });
    }
    return schemaReadyPromise;
  }

  ensureSchema();

  // Middleware de autenticación para empresas de transporte/aduanas vía API Key + HMAC
  async function requireVerifiedCarrierApi(req, res, next) {
    try {
      const apiKey = String(req.headers["x-carrier-api-key"] || "").trim();
      if (!apiKey) {
        return res.status(401).json({
          code: "CARRIER_API_KEY_REQUIRED",
          error: "Falta cabecera x-carrier-api-key.",
        });
      }

      const keyHash = sha256Hex(apiKey);
      const { rows } = await pool.query(
        `SELECT id, carrier_name, country_code, key_prefix, webhook_secret, status
         FROM public.carrier_api_keys
         WHERE key_hash_sha256 = $1
         LIMIT 1`,
        [keyHash]
      );

      if (rows.length === 0 || rows[0].status !== "ACTIVE") {
        return res.status(403).json({
          code: "CARRIER_API_KEY_INVALID",
          error: "API key de empresa inválida o revocada.",
        });
      }

      const carrier = rows[0];
      const sig = req.headers["x-carrier-signature"] || req.headers["x-hub-signature-256"] || "";
      if (carrier.webhook_secret) {
        const raw = req.rawBody || JSON.stringify(req.body || {});
        if (!verifyHmacSignature(raw, carrier.webhook_secret, sig)) {
          return res.status(401).json({
            code: "INVALID_HMAC_SIGNATURE",
            error: "Firma HMAC del webhook inválida.",
          });
        }
      }

      await pool.query(
        "UPDATE public.carrier_api_keys SET last_used_at = now() WHERE id = $1",
        [carrier.id]
      );

      req.verifiedCarrier = carrier;
      next();
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }

  // Webhook multi-tramo por VIN (exclusivo para empresas verificadas vía API)
  router.post(
    "/api/logistics/vehicles/webhook",
    requireVerifiedCarrierApi,
    async (req, res) => {
      try {
        await ensureSchema();
        const {
          vin,
          listingId = null,
          leg,
          eventCode,
          billOfLading = "",
          vesselOrContainer = "",
          locationText = "",
          countryCode = "US",
          note = "",
          photos = [],
          occurredAtUtc = new Date().toISOString(),
        } = req.body || {};

        const cleanVin = String(vin || "").trim().toUpperCase();
        const cleanLeg = String(leg || "").trim().toUpperCase();
        const cleanEvent = String(eventCode || "").trim().toUpperCase();

        if (!cleanVin || cleanVin.length < 8) {
          return res.status(400).json({ error: "VIN inválido o faltante." });
        }
        if (!VALID_LEGS.includes(cleanLeg)) {
          return res.status(400).json({
            error: `Tramo inválido. Usa uno de: ${VALID_LEGS.join(", ")}.`,
          });
        }
        if (!VALID_EVENTS.includes(cleanEvent)) {
          return res.status(400).json({
            error: `eventCode inválido. Usa uno de: ${VALID_EVENTS.join(", ")}.`,
          });
        }

        let resolvedListingId = parsePositiveInt(listingId);
        if (!resolvedListingId) {
          const { rows: found } = await pool.query(
            `SELECT id FROM public.listings WHERE UPPER(vehicle_vin) = $1 LIMIT 1`,
            [cleanVin]
          );
          resolvedListingId = found[0]?.id || null;
        }

        const safePhotos = Array.isArray(photos)
          ? photos.filter((u) => typeof u === "string" && u.trim()).slice(0, 12)
          : [];

        const { rows } = await pool.query(
          `INSERT INTO public.vehicle_shipment_events (
             listing_id, vin, carrier_api_key_id, carrier_name,
             leg, event_code, bill_of_lading, vessel_or_container,
             location_text, country_code, note, photos_json, occurred_at_utc
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::timestamptz)
           RETURNING *`,
          [
            resolvedListingId,
            cleanVin,
            req.verifiedCarrier.id,
            req.verifiedCarrier.carrier_name,
            cleanLeg,
            cleanEvent,
            String(billOfLading || "").trim() || null,
            String(vesselOrContainer || "").trim() || null,
            String(locationText || "").trim() || null,
            String(countryCode || req.verifiedCarrier.country_code || "US").toUpperCase(),
            String(note || "").trim().slice(0, 500) || null,
            JSON.stringify(safePhotos),
            occurredAtUtc,
          ]
        );

        await writeLog({
          eventType: "VEHICLE_WEBHOOK_EVENT",
          actor: req.verifiedCarrier.carrier_name,
          countryCode: String(countryCode || "US").toUpperCase(),
          detail: `VIN ${cleanVin} · Tramo ${cleanLeg} · Evento ${cleanEvent}${billOfLading ? ` · B/L ${billOfLading}` : ""}.`,
        });

        res.status(201).json({
          ok: true,
          event: rows[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // Consola Admin: resumen consolidado de expedientes de vehículos (soporte y auditoría)
  router.get(
    "/api/admin/vehicles/expedients",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        await ensureSchema();
        const vinFilter = String(req.query.vin || "").trim().toUpperCase();
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));

        const params = [];
        let whereClause = `
          (LOWER(COALESCE(l.category_slug, '')) ~ '(vehic|auto|carro|car|moto|truck|camion|suv|pickup)'
           OR l.vehicle_vin IS NOT NULL)
        `;
        if (vinFilter) {
          params.push(`%${vinFilter}%`);
          whereClause += ` AND UPPER(COALESCE(l.vehicle_vin, '')) LIKE $${params.length}`;
        }
        params.push(limit);

        const { rows: listings } = await pool.query(
          `SELECT l.id, l.title, l.status, l.currency_code, l.price,
                  l.current_bid_amount, l.hidden_reserve_price, l.bid_increment,
                  l.origin_country, l.destination_country,
                  l.vehicle_vin, l.vehicle_year, l.vehicle_make, l.vehicle_model,
                  l.title_status, l.customs_mode, l.assigned_carrier_id,
                  l.seller_user_id, l.winner_user_id, l.winner_name, l.winning_amount,
                  l.auction_ends_at,
                  s.email AS seller_email, s.full_name AS seller_name,
                  b.email AS buyer_email, b.full_name AS buyer_name,
                  c.carrier_name AS assigned_carrier_name
           FROM public.listings l
           LEFT JOIN public.users s ON s.id = l.seller_user_id
           LEFT JOIN public.users b ON b.id = l.winner_user_id
           LEFT JOIN public.carrier_api_keys c ON c.id = l.assigned_carrier_id
           WHERE ${whereClause}
           ORDER BY l.updated_at DESC NULLS LAST, l.id DESC
           LIMIT $${params.length}`,
          params
        );

        const vins = listings
          .map((l) => String(l.vehicle_vin || "").trim().toUpperCase())
          .filter(Boolean);

        let eventsByVin = {};
        if (vins.length > 0) {
          const { rows: evs } = await pool.query(
            `SELECT * FROM public.vehicle_shipment_events
             WHERE UPPER(vin) = ANY($1::text[])
             ORDER BY occurred_at_utc DESC, id DESC`,
            [vins]
          );
          for (const ev of evs) {
            const key = String(ev.vin || "").toUpperCase();
            if (!eventsByVin[key]) eventsByVin[key] = [];
            eventsByVin[key].push(ev);
          }
        }

        const expedients = listings.map((l) => {
          const key = String(l.vehicle_vin || "").toUpperCase();
          const events = key ? eventsByVin[key] || [] : [];
          return {
            ...l,
            events,
            last_event: events[0] || null,
          };
        });

        res.json({ ok: true, count: expedients.length, expedients });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  return router;
}
