```javascript
import crypto from "crypto";
import express from "express";
import pg from "pg";

const router = express.Router();

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_URL?.includes("supabase") ||
    process.env.DATABASE_URL?.includes("render.com")
      ? { rejectUnauthorized: false }
      : undefined,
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
  CUSTOMS: 3,
  OUT_FOR_DELIVERY: 4,
  DELIVERED: 5,
  EXCEPTION: 6,
};

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function verifyCarrierSignature(rawBody, signatureHeader, secret) {
  if (!secret) return true;
  if (!signatureHeader || typeof signatureHeader !== "string") return false;

  const provided = signatureHeader.replace(/^sha256=/i, "").trim();
  if (!/^[a-f0-9]{64}$/i.test(provided)) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(provided, "hex");
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isTimestampWithinSkew(tsHeader, maxSkewMs = 10 * 60 * 1000) {
  if (!tsHeader) return true;
  const raw = String(tsHeader).trim();
  const numeric = Number(raw);
  const tsMs = Number.isFinite(numeric)
    ? numeric < 1e12
      ? numeric * 1000
      : numeric
    : Date.parse(raw);
  if (!Number.isFinite(tsMs)) return false;
  return Math.abs(Date.now() - tsMs) <= maxSkewMs;
}

function parseCoordinate(value, min, max) {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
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
  if (req.currentUser) return req.currentUser;
  const userId = req.headers["x-user-id"] || req.query.userId;
  const email = String(req.headers["x-user-email"] || req.query.email || "")
    .trim()
    .toLowerCase();

  if (userId && Number.isInteger(Number(userId)) && Number(userId) > 0) {
    const { rows } = await pool.query(
      "SELECT id, email, role_type FROM public.users WHERE id = $1 LIMIT 1",
      [Number(userId)]
    );
    if (rows[0]) return rows[0];
  }
  if (email) {
    const { rows } = await pool.query(
      "SELECT id, email, role_type FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
      [email]
    );
    if (rows[0]) return rows[0];
  }
  return null;
}

// Webhook en tiempo real para transportistas (estilo eBay)
router.post("/api/webhooks/tracking", async (req, res) => {
  const client = await pool.connect();
  try {
    const apiKey = String(req.headers["x-carrier-api-key"] || "").trim();
    if (!apiKey) {
      return res.status(401).json({ error: "Falta x-carrier-api-key." });
    }

    if (!isTimestampWithinSkew(req.headers["x-carrier-timestamp"])) {
      return res.status(401).json({
        error: "x-carrier-timestamp inválido o fuera de la ventana permitida.",
      });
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
        .json({ error: "Firma HMAC del transportista inválida." });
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
    const hasLabelId =
      dispatchLabelId !== undefined &&
      dispatchLabelId !== null &&
      String(dispatchLabelId).trim() !== "";
    const numericLabelId = Number(dispatchLabelId);

    if (hasLabelId && (!Number.isInteger(numericLabelId) || numericLabelId <= 0)) {
      return res.status(400).json({ error: "dispatchLabelId inválido." });
    }
    if (!hasLabelId && !cleanTracking) {
      return res.status(400).json({
        error: "Debes proporcionar trackingNumber o dispatchLabelId.",
      });
    }

    const { rows: labelRows } = hasLabelId
      ? await client.query("SELECT * FROM public.dispatch_labels WHERE id = $1", [
          numericLabelId,
        ])
      : await client.query(
          "SELECT * FROM public.dispatch_labels WHERE tracking_number = $1 LIMIT 1",
          [cleanTracking]
        );

    if (labelRows.length === 0) {
      return res
        .status(404)
        .json({ error: "Etiqueta de despacho / guía no encontrada." });
    }

    const label = labelRows[0];
    const finalTracking =
      cleanTracking || String(label.tracking_number || "").trim() || `SL-${label.id}`;
    const eventTime = occurredAtUtc ? new Date(occurredAtUtc) : new Date();
    if (Number.isNaN(eventTime.getTime())) {
      return res.status(400).json({ error: "occurredAtUtc inválido." });
    }

    const cleanLat = parseCoordinate(latitude, -90, 90);
    const cleanLng = parseCoordinate(longitude, -180, 180);
    const cleanLocation = String(locationText || "").trim() || null;
    const cleanNote = String(note || "").trim() || null;
    const cleanCountry = String(
      countryCode || label.country_code || carrier.country_code || "GT"
    )
      .trim()
      .toUpperCase();
    const eventIso = eventTime.toISOString();

    // Idempotencia: evita duplicar eventos exactos en reintentos de webhook
    const { rows: existingEvents } = await client.query(
      `SELECT *
       FROM public.shipment_tracking_events
       WHERE dispatch_label_id = $1
         AND event_code = $2
         AND occurred_at_utc = $3::timestamptz
         AND COALESCE(location_text, '') = COALESCE($4, '')
       LIMIT 1`,
      [label.id, cleanEvent, eventIso, cleanLocation]
    );

    if (existingEvents.length > 0) {
      return res.status(200).json({
        ok: true,
        idempotent: true,
        carrier: carrier.carrier_name,
        dispatchLabelId: label.id,
        trackingNumber: finalTracking,
        trackingStatus: label.tracking_status || cleanEvent,
        dispatchStatus: label.dispatch_status,
        event: existingEvents[0],
      });
    }

    await client.query("BEGIN");

    const { rows: inserted } = await client.query(
      `INSERT INTO public.shipment_tracking_events (
         dispatch_label_id, carrier_api_key_id, tracking_number,
         event_code, location_text, country_code,
         latitude, longitude, note, raw_payload, occurred_at_utc
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::timestamptz)
       RETURNING *`,
      [
        label.id,
        carrier.id,
        finalTracking,
        cleanEvent,
        cleanLocation,
        cleanCountry,
        cleanLat,
        cleanLng,
        cleanNote,
        JSON.stringify(req.body || {}),
        eventIso,
      ]
    );

    // Evita que un evento retrasado degrade un estado ya confirmado (ej. DELIVERED -> IN_TRANSIT)
    const prevTimeMs = label.last_tracking_at
      ? Date.parse(label.last_tracking_at)
      : NaN;
    const currentStatusUpper = String(label.tracking_status || "").toUpperCase();
    const isChronologicallyNewer =
      !Number.isFinite(prevTimeMs) || eventTime.getTime() >= prevTimeMs;
    const isDeliveredDowngrade =
      currentStatusUpper === "DELIVERED" &&
      cleanEvent !== "DELIVERED" &&
      cleanEvent !== "EXCEPTION";
    const isLowerRankEarlier =
      !isChronologicallyNewer &&
      (EVENT_RANK[cleanEvent] || 0) < (EVENT_RANK[currentStatusUpper] || 0);

    const shouldAdvanceLabelStatus =
      !isDeliveredDowngrade && !isLowerRankEarlier;

    const effectiveTrackingStatus = shouldAdvanceLabelStatus
      ? cleanEvent
      : label.tracking_status || cleanEvent;
    const effectiveDispatchStatus = shouldAdvanceLabelStatus
      ? EVENT_TO_DISPATCH_STATUS[cleanEvent] || label.dispatch_status
      : label.dispatch_status;
    const effectiveLocation =
      shouldAdvanceLabelStatus && cleanLocation
        ? cleanLocation
        : label.last_tracking_location;
    const effectiveLastAt = isChronologicallyNewer
      ? eventIso
      : label.last_tracking_at || eventIso;

    await client.query(
      `UPDATE public.dispatch_labels
       SET tracking_number = $1,
           tracking_status = $2,
           dispatch_status = $3,
           carrier_name = COALESCE(NULLIF(BTRIM(carrier_name), ''), $4),
           last_tracking_location = COALESCE($5, last_tracking_location),
           last_tracking_at = $6::timestamptz
       WHERE id = $7`,
      [
        finalTracking,
        effectiveTrackingStatus,
        effectiveDispatchStatus,
        carrier.carrier_name,
        effectiveLocation,
        effectiveLastAt,
        label.id,
      ]
    );

    await client.query(
      `UPDATE public.carrier_api_keys
       SET last_used_at = now()
       WHERE id = $1`,
      [carrier.id]
    );

    await client.query(
      `INSERT INTO public.audit_logs (event_type, actor, country_code, detail)
       VALUES ($1, $2, $3, $4)`,
      [
        `TRACKING_${cleanEvent}`,
        carrier.carrier_name,
        cleanCountry,
        `Guía ${finalTracking} (etiqueta #${label.id}) -> ${cleanEvent} en ${
          cleanLocation || "sin ubicación"
        }.`,
      ]
    );

    await client.query("COMMIT");

    return res.status(201).json({
      ok: true,
      idempotent: false,
      carrier: carrier.carrier_name,
      dispatchLabelId: label.id,
      trackingNumber: finalTracking,
      trackingStatus: effectiveTrackingStatus,
      dispatchStatus: effectiveDispatchStatus,
      escrowReleaseEligible: effectiveTrackingStatus === "DELIVERED",
      event: inserted[0],
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error en POST /api/webhooks/tracking:", err);
    return res
      .status(500)
      .json({ error: "No se pudo registrar el evento de tracking." });
  } finally {
    client.release();
  }
});

// Consulta de tracking por número de guía
router.get("/api/tracking/:trackingNumber", async (req, res) => {
  try {
    const trackingNumber = String(req.params.trackingNumber || "").trim();
    if (!trackingNumber) {
      return res.status(400).json({ error: "trackingNumber inválido." });
    }

    const { rows: labelRows } = await pool.query(
      `SELECT dl.id,
              dl.listing_id,
              dl.buyer_user_id,
              COALESCE(dl.seller_user_id, l.seller_user_id) AS seller_user_id,
              dl.carrier_name,
              dl.country_code,
              dl.tracking_number,
              dl.tracking_status,
              dl.dispatch_status,
              dl.last_tracking_location,
              dl.last_tracking_at
       FROM public.dispatch_labels dl
       LEFT JOIN public.listings l ON l.id = dl.listing_id
       WHERE dl.tracking_number = $1
       LIMIT 1`,
      [trackingNumber]
    );

    if (labelRows.length === 0) {
      return res.status(404).json({ error: "Guía no encontrada." });
    }

    const shipment = labelRows[0];
    const actor = await resolveOptionalUser(req);

    if (actor && !isAdminUser(actor)) {
      const uid = Number(actor.id);
      const isParticipant =
        Number(shipment.buyer_user_id) === uid ||
        Number(shipment.seller_user_id) === uid;
      if (!isParticipant) {
        return res
          .status(403)
          .json({ error: "No autorizado para consultar esta guía." });
      }
    }

    const { rows: events } = await pool.query(
      `SELECT id, event_code, location_text, country_code, latitude, longitude, note, occurred_at_utc
       FROM public.shipment_tracking_events
       WHERE dispatch_label_id = $1
       ORDER BY occurred_at_utc DESC, id DESC`,
      [shipment.id]
    );

    const { buyer_user_id: _b, seller_user_id: _s, ...publicShipment } = shipment;

    return res.json({
      ok: true,
      escrowReleaseEligible:
        String(publicShipment.tracking_status || "").toUpperCase() === "DELIVERED",
      shipment: publicShipment,
      events,
    });
  } catch (err) {
    console.error("Error en GET /api/tracking/:trackingNumber:", err);
    return res
      .status(500)
      .json({ error: "No se pudo consultar el tracking." });
  }
});

export default router;
```
