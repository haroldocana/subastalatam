import crypto from "crypto";
import express from "express";
import pg from "pg";
import { creditAffiliateCommission } from "./affiliates.js";

const router = express.Router();

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_URL?.includes("supabase") ||
    process.env.DATABASE_URL?.includes("render.com")
      ? { rejectUnauthorized: false }
      : false,
});

const ALLOWED_EVENTS = new Set([
  "LABEL_CREATED",
  "PICKED_UP",
  "IN_TRANSIT",
  "CUSTOMS",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "EXCEPTION",
]);

const EVENT_TO_DISPATCH_STATUS = {
  LABEL_CREATED: "READY_TO_PRINT",
  PICKED_UP: "PICKED_UP",
  IN_TRANSIT: "IN_TRANSIT",
  CUSTOMS: "IN_CUSTOMS",
  OUT_FOR_DELIVERY: "OUT_FOR_DELIVERY",
  DELIVERED: "DELIVERED",
  EXCEPTION: "EXCEPTION",
};

const EVENT_RANK = {
  LABEL_CREATED: 1,
  PICKED_UP: 2,
  IN_TRANSIT: 3,
  CUSTOMS: 4,
  OUT_FOR_DELIVERY: 5,
  DELIVERED: 6,
};

// Tasas referenciales para normalizar comisiones de afiliados a USD
const CURRENCY_USD_RATE = {
  USD: 1,
  PAB: 1,
  GTQ: 7.8,
  MXN: 18.0,
  BZD: 2.0,
  HNL: 24.7,
  NIO: 36.8,
  CRC: 515.0,
  DOP: 60.0,
  COP: 4000.0,
  PEN: 3.75,
  CLP: 950.0,
  ARS: 1050.0,
  BOB: 6.9,
  PYG: 7700.0,
  UYU: 42.0,
  BRL: 5.7,
};

function convertToUsd(amount, currencyCode = "USD") {
  const num = Number(amount);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const code = String(currencyCode || "USD").trim().toUpperCase();
  const rate = CURRENCY_USD_RATE[code] || 1;
  return Number((num / rate).toFixed(2));
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

// Endurecimiento HMAC: en producción exige webhook_secret configurado
function verifyCarrierSignature(rawBody, signatureHeader, secret) {
  const isStrict = process.env.NODE_ENV === "production";
  if (!secret) {
    return !isStrict;
  }
  if (!signatureHeader || typeof signatureHeader !== "string") return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const provided = signatureHeader.replace(/^sha256=/i, "").trim();
  if (!/^[0-9a-f]+$/i.test(provided)) return false;

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(provided, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function parseCoordinate(value, min, max) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function getJwtSecret() {
  const explicit = (process.env.AUTH_JWT_SECRET || "").trim();
  if (explicit.length >= 16) return explicit;
  const fallbackSeed =
    process.env.PROOF_CERT_SECRET ||
    process.env.DATABASE_URL ||
    "subastalatam-dev-insecure-fallback";
  return crypto
    .createHash("sha256")
    .update(`sl_jwt_v1:${fallbackSeed}`)
    .digest("hex");
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function base64UrlDecodeToString(str) {
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64").toString("utf8");
}

function isAdminUser(user) {
  if (!user) return false;
  if (String(user.role_type || "").toUpperCase() === "ADMIN") return true;
  const adminEmails = (process.env.ADMIN_EMAILS || "haroldocana@comptech.lat")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return adminEmails.includes(String(user.email || "").trim().toLowerCase());
}

async function resolveOptionalUser(req) {
  const auth = req.headers?.authorization || "";
  const match = typeof auth === "string" ? auth.match(/^Bearer\s+(.+)$/i) : null;
  if (match) {
    const parts = match[1].trim().split(".");
    if (parts.length === 3) {
      const [h, p, sig] = parts;
      const expected = base64UrlEncode(
        crypto.createHmac("sha256", getJwtSecret()).update(`${h}.${p}`).digest()
      );
      const a = Buffer.from(expected, "utf8");
      const b = Buffer.from(sig, "utf8");
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        try {
          const payload = JSON.parse(base64UrlDecodeToString(p));
          const nowSec = Math.floor(Date.now() / 1000);
          const uid = parsePositiveInt(payload?.sub);
          if (uid && Number(payload?.exp) > nowSec) {
            const { rows } = await pool.query(
              "SELECT id, email, role_type FROM public.users WHERE id = $1 LIMIT 1",
              [uid]
            );
            if (rows.length > 0) return rows[0];
          }
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  if (String(process.env.ALLOW_LEGACY_HEADER_AUTH || "").toLowerCase() !== "true") {
    return null;
  }

  const uid = parsePositiveInt(req.headers["x-user-id"]);
  const email = String(req.headers["x-user-email"] || "").trim().toLowerCase();
  if (uid) {
    const { rows } = await pool.query(
      "SELECT id, email, role_type FROM public.users WHERE id = $1 LIMIT 1",
      [uid]
    );
    if (rows.length > 0) return rows[0];
  }
  if (email) {
    const { rows } = await pool.query(
      "SELECT id, email, role_type FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
      [email]
    );
    if (rows.length > 0) return rows[0];
  }
  return null;
}

// Acredita comisión de creador (1.5% - 2.0% con maduración de 15 días) al confirmarse entrega DELIVERED
async function triggerDeliveredOrderAffiliateCommission(updatedLabel, carrierName) {
  try {
    if (!updatedLabel?.id) return null;

    const grossLocal =
      Number(updatedLabel.item_amount) > 0
        ? Number(updatedLabel.item_amount)
        : Number(updatedLabel.total_charged_amount || 0);
    const grossUsd = convertToUsd(grossLocal, updatedLabel.currency_code || "USD");
    if (grossUsd <= 0) return null;

    const referenceId = `DL-${updatedLabel.id}`;
    const countryCode = String(updatedLabel.country_code || "GT").toUpperCase();
    const trackingTag = updatedLabel.tracking_number || referenceId;

    // 1) Prioriza al creador que refirió al comprador
    if (updatedLabel.buyer_user_id) {
      const buyerCredit = await creditAffiliateCommission(pool, {
        referredUserId: updatedLabel.buyer_user_id,
        sourceType: "ORDER_DELIVERED",
        referenceId,
        grossAmountUsd: grossUsd,
        countryCode,
        notes: `Entrega confirmada por ${carrierName} · Guía ${trackingTag} (comprador referido).`,
      });
      if (buyerCredit?.credited) return buyerCredit;
    }

    // 2) Si el comprador no tenía referido, acredita al creador que refirió al vendedor (sin duplicar por UNIQUE reference_id)
    if (updatedLabel.seller_user_id) {
      const sellerCredit = await creditAffiliateCommission(pool, {
        referredUserId: updatedLabel.seller_user_id,
        sourceType: "ORDER_DELIVERED",
        referenceId,
        grossAmountUsd: grossUsd,
        countryCode,
        notes: `Entrega confirmada por ${carrierName} · Guía ${trackingTag} (vendedor referido).`,
      });
      if (sellerCredit?.credited) return sellerCredit;
    }

    return null;
  } catch (err) {
    console.warn(
      "[TRACKING->AFFILIATES] Aviso acreditando comisión DELIVERED:",
      err.message
    );
    return null;
  }
}

// Webhook en tiempo real para transportistas (autenticado por x-carrier-api-key + HMAC estricto en producción)
router.post("/api/webhooks/tracking", async (req, res) => {
  const client = await pool.connect();
  try {
    const apiKey = String(req.headers["x-carrier-api-key"] || "").trim();
    if (!apiKey) {
      return res.status(401).json({ error: "Falta x-carrier-api-key." });
    }

    const keyHash = sha256Hex(apiKey);
    const { rows: keyRows } = await client.query(
      `SELECT id, carrier_name, country_code, webhook_secret
       FROM public.carrier_api_keys
       WHERE key_hash_sha256 = $1 AND status = 'ACTIVE'
       LIMIT 1`,
      [keyHash]
    );

    if (keyRows.length === 0) {
      return res
        .status(403)
        .json({ error: "API key de transportista inválida o revocada." });
    }

    const carrier = keyRows[0];
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const signatureHeader = req.headers["x-carrier-signature"];

    if (!verifyCarrierSignature(rawBody, signatureHeader, carrier.webhook_secret)) {
      return res
        .status(401)
        .json({ error: "Firma HMAC del transportista inválida o no configurada." });
    }

    const {
      dispatchLabelId,
      trackingNumber,
      eventCode,
      locationText = "",
      countryCode,
      latitude = null,
      longitude = null,
      note = "",
      occurredAtUtc,
    } = req.body || {};

    const cleanEvent = String(eventCode || "").trim().toUpperCase();
    if (!ALLOWED_EVENTS.has(cleanEvent)) {
      return res.status(400).json({
        error: `eventCode inválido. Usa uno de: ${Array.from(ALLOWED_EVENTS).join(", ")}.`,
      });
    }

    const cleanTracking = String(trackingNumber || "").trim();
    const parsedLabelId = parsePositiveInt(dispatchLabelId);

    if (!parsedLabelId && !cleanTracking) {
      return res.status(400).json({
        error: "Proporciona dispatchLabelId o trackingNumber.",
      });
    }

    const { rows: labelRows } = parsedLabelId
      ? await client.query(
          "SELECT * FROM public.dispatch_labels WHERE id = $1 LIMIT 1",
          [parsedLabelId]
        )
      : await client.query(
          `SELECT * FROM public.dispatch_labels
           WHERE tracking_number = $1
           ORDER BY created_at DESC
           LIMIT 1`,
          [cleanTracking]
        );

    if (labelRows.length === 0) {
      return res.status(404).json({
        error: "No se encontró ninguna etiqueta de despacho asociada.",
      });
    }

    const label = labelRows[0];
    const resolvedTracking = cleanTracking || label.tracking_number || `SL-${label.id}`;
    const resolvedCountry = String(
      countryCode || label.country_code || carrier.country_code || "GT"
    )
      .trim()
      .toUpperCase();
    const cleanLocation = String(locationText || "").trim();
    const cleanNote = String(note || "").trim();
    const lat = parseCoordinate(latitude, -90, 90);
    const lng = parseCoordinate(longitude, -180, 180);
    const occurredAt =
      occurredAtUtc && !Number.isNaN(Date.parse(occurredAtUtc))
        ? new Date(occurredAtUtc).toISOString()
        : new Date().toISOString();

    await client.query("BEGIN");

    // Idempotencia: evita duplicar el mismo evento si el courier reintenta el webhook
    const { rows: dupRows } = await client.query(
      `SELECT id FROM public.shipment_tracking_events
       WHERE dispatch_label_id = $1
         AND event_code = $2
         AND COALESCE(location_text, '') = $3
         AND occurred_at_utc = $4::timestamptz
       LIMIT 1`,
      [label.id, cleanEvent, cleanLocation, occurredAt]
    );

    let insertedEvent = null;
    if (dupRows.length === 0) {
      const { rows: evRows } = await client.query(
        `INSERT INTO public.shipment_tracking_events (
           dispatch_label_id, tracking_number, event_code,
           location_text, country_code, latitude, longitude,
           note, occurred_at_utc
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz)
         RETURNING *`,
        [
          label.id,
          resolvedTracking,
          cleanEvent,
          cleanLocation,
          resolvedCountry,
          lat,
          lng,
          cleanNote || `Actualizado por ${carrier.carrier_name}`,
          occurredAt,
        ]
      );
      insertedEvent = evRows[0];
    }

    // Evita retroceder un paquete que ya está DELIVERED si llega un evento retrasado
    const currentStatus = String(label.tracking_status || "").toUpperCase();
    const currentRank = EVENT_RANK[currentStatus] || 0;
    const incomingRank = EVENT_RANK[cleanEvent] || 0;
    const shouldAdvanceStatus =
      cleanEvent === "EXCEPTION"
        ? currentStatus !== "DELIVERED"
        : incomingRank >= currentRank;

    const nextTrackingStatus = shouldAdvanceStatus ? cleanEvent : currentStatus;
    const nextDispatchStatus = shouldAdvanceStatus
      ? EVENT_TO_DISPATCH_STATUS[cleanEvent] || label.dispatch_status
      : label.dispatch_status;

    const { rows: updatedLabelRows } = await client.query(
      `UPDATE public.dispatch_labels
       SET tracking_number = COALESCE(NULLIF(BTRIM(tracking_number), ''), $1),
           carrier_name = COALESCE(NULLIF(BTRIM(carrier_name), ''), $2),
           tracking_status = $3,
           dispatch_status = $4,
           last_tracking_location = CASE
             WHEN $5 <> '' THEN $5
             ELSE last_tracking_location
           END,
           last_tracking_at = GREATEST(COALESCE(last_tracking_at, $6::timestamptz), $6::timestamptz)
       WHERE id = $7
       RETURNING *`,
      [
        resolvedTracking,
        carrier.carrier_name,
        nextTrackingStatus,
        nextDispatchStatus,
        cleanLocation,
        occurredAt,
        label.id,
      ]
    );

    await client.query(
      "UPDATE public.carrier_api_keys SET last_used_at = now() WHERE id = $1",
      [carrier.id]
    );

    await client.query("COMMIT");

    // Al confirmarse DELIVERED: habilita liberación de escrow y acredita comisión de creador (1.5% - 2.0%)
    let affiliateCommission = null;
    if (nextTrackingStatus === "DELIVERED") {
      await pool
        .query(
          `UPDATE public.marketplace_orders
           SET escrow_status = CASE
                 WHEN escrow_status = 'HELD_UNTIL_DELIVERED' THEN 'DELIVERED_READY_FOR_RELEASE'
                 ELSE escrow_status
               END,
               updated_at = now()
           WHERE dispatch_label_id = $1`,
          [label.id]
        )
        .catch(() => {});

      affiliateCommission = await triggerDeliveredOrderAffiliateCommission(
        updatedLabelRows[0],
        carrier.carrier_name
      );
    }

    return res.status(dupRows.length > 0 ? 200 : 201).json({
      ok: true,
      deduplicated: dupRows.length > 0,
      carrier: carrier.carrier_name,
      event: insertedEvent,
      affiliateCommissionCredited: Boolean(affiliateCommission?.credited),
      shipment: {
        id: updatedLabelRows[0].id,
        tracking_number: updatedLabelRows[0].tracking_number,
        tracking_status: updatedLabelRows[0].tracking_status,
        dispatch_status: updatedLabelRows[0].dispatch_status,
        last_tracking_location: updatedLabelRows[0].last_tracking_location,
        last_tracking_at: updatedLabelRows[0].last_tracking_at,
      },
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    return res.status(500).json({ error: `Error procesando webhook tracking: ${err.message}` });
  } finally {
    client.release();
  }
});

// Consultar tracking por número de guía
router.get("/api/tracking/:trackingNumber", async (req, res) => {
  try {
    const trackingNumber = String(req.params.trackingNumber || "").trim();
    if (!trackingNumber) {
      return res.status(400).json({ error: "trackingNumber es obligatorio." });
    }

    const { rows: labelRows } = await pool.query(
      `SELECT dl.*, l.title AS listing_title, l.item_code
       FROM public.dispatch_labels dl
       LEFT JOIN public.listings l ON l.id = dl.listing_id
       WHERE dl.tracking_number = $1
       ORDER BY dl.created_at DESC
       LIMIT 1`,
      [trackingNumber]
    );

    if (labelRows.length === 0) {
      return res.status(404).json({ error: "Número de guía no encontrado." });
    }

    const label = labelRows[0];
    const user = await resolveOptionalUser(req);
    const isPrivileged =
      Boolean(user) &&
      (isAdminUser(user) ||
        Number(user.id) === Number(label.seller_user_id) ||
        Number(user.id) === Number(label.buyer_user_id));

    const { rows: events } = await pool.query(
      `SELECT id, event_code, location_text, country_code, latitude, longitude, note, occurred_at_utc
       FROM public.shipment_tracking_events
       WHERE dispatch_label_id = $1
       ORDER BY occurred_at_utc DESC, id DESC`,
      [label.id]
    );

    return res.json({
      ok: true,
      shipment: {
        id: label.id,
        listing_id: label.listing_id,
        listing_title: label.listing_title || null,
        item_code: label.item_code || null,
        carrier_name: label.carrier_name,
        country_code: label.country_code,
        tracking_number: label.tracking_number,
        tracking_status: label.tracking_status,
        dispatch_status: label.dispatch_status,
        last_tracking_location: label.last_tracking_location,
        last_tracking_at: label.last_tracking_at,
        ...(isPrivileged
          ? {
              shipping_address: label.shipping_address,
              authorization_code: label.authorization_code,
              winner_full_name: label.winner_full_name,
            }
          : {}),
      },
      events,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

export default router;
