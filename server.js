import "dotenv/config";
import express from "express";
import cors from "cors";
import pg from "pg";

const { Pool } = pg;
const app = express();

const PORT = process.env.PORT || 4000;
const PAYPAL_API_BASE =
  process.env.PAYPAL_ENV === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("render.com")
    ? { rejectUnauthorized: false }
    : false,
});

app.use(
  cors({
    origin: process.env.FRONTEND_URL || "*",
  })
);
app.use(express.json());

async function writeLog({ eventType, actor, countryCode = "GT", detail }) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (event_type, actor, country_code, detail)
       VALUES ($1, $2, $3, $4)`,
      [eventType, actor, countryCode, detail]
    );
  } catch (err) {
    console.error("Error guardando bitácora:", err.message);
  }
}

async function getPayPalAccessToken() {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("Faltan PAYPAL_CLIENT_ID o PAYPAL_CLIENT_SECRET.");
  }

  const auth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(`${PAYPAL_API_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Error de autenticación PayPal: ${errText}`);
  }

  const data = await res.json();
  return data.access_token;
}

function detectCountryFromRequest(req) {
  const headerCountry =
    req.headers["cf-ipcountry"] ||
    req.headers["x-vercel-ip-country"] ||
    req.headers["x-country-code"] ||
    req.headers["x-geo-country"];

  if (!headerCountry || typeof headerCountry !== "string") return null;
  const normalized = headerCountry.trim().toUpperCase();
  if (normalized === "XX" || normalized === "T1" || normalized.length !== 2) {
    return null;
  }
  return normalized;
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length > 0) {
    return forwarded.split(",")[0].trim();
  }
  return req.ip || null;
}

async function resolveUser(req) {
  const email = (req.headers["x-user-email"] || req.query.email || req.body?.email || "")
    .toString()
    .trim()
    .toLowerCase();
  const userId = req.headers["x-user-id"] || req.query.userId || req.body?.userId;

  if (userId) {
    const { rows } = await pool.query("SELECT * FROM public.users WHERE id = $1", [userId]);
    if (rows.length > 0) return rows[0];
  }
  if (email) {
    const { rows } = await pool.query(
      "SELECT * FROM public.users WHERE LOWER(email) = $1",
      [email]
    );
    if (rows.length > 0) return rows[0];
  }
  return null;
}

async function loadUserContext(req, res, next) {
  try {
    const user = await resolveUser(req);
    if (!user) {
      return res
        .status(401)
        .json({ error: "Debes registrarte o iniciar sesión para realizar esta acción." });
    }
    req.currentUser = user;
    next();
  } catch (err) {
    res.status(500).json({ error: `Error verificando usuario: ${err.message}` });
  }
}

function requireApprovedAccess(req, res, next) {
  const u = req.currentUser;
  if (!u.can_enter_platform || u.account_status !== "APPROVED" || u.security_hold) {
    return res.status(403).json({
      error:
        "Acceso bloqueado: tu registro por país, control antifraude o aprobación del administrador aún está pendiente.",
      account_status: u.account_status,
      security_hold: u.security_hold,
    });
  }
  next();
}

function requireCanBuy(req, res, next) {
  const u = req.currentUser;
  if (!u.can_enter_platform || !u.can_buy || u.account_status !== "APPROVED" || u.security_hold) {
    return res.status(403).json({
      error:
        "No puedes comprar, pujar ni enviar ofertas hasta que tu información sea validada y aprobada por el administrador.",
      can_buy: u.can_buy,
      account_status: u.account_status,
    });
  }
  next();
}

function requireAdmin(req, res, next) {
  const adminEmails = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  const isAdmin =
    req.currentUser?.role_type === "ADMIN" ||
    adminEmails.includes((req.currentUser?.email || "").toLowerCase());

  if (!isAdmin) {
    return res
      .status(403)
      .json({ error: "Acceso restringido al administrador del sistema SubastaLatam." });
  }
  next();
}

async function hasActiveSubscriptionForRole(userId, roleType) {
  if (roleType === "BUYER" || roleType === "ADMIN") return true;

  if (roleType === "LOGISTICS_PROVIDER") {
    const { rows } = await pool.query(
      `SELECT 1 FROM public.logistics_subscriptions
       WHERE user_id = $1 AND status = 'ACTIVE'
       LIMIT 1`,
      [userId]
    );
    return rows.length > 0;
  }

  const planFilter = roleType === "SELLER_LIVE_PRO" ? "SELLER_LIVE_PRO" : null;
  const { rows } = await pool.query(
    `SELECT 1 FROM public.subscriptions
     WHERE user_id = $1 AND status = 'ACTIVE'
       AND ($2::text IS NULL OR plan_code = $2)
     LIMIT 1`,
    [userId, planFilter]
  );
  return rows.length > 0;
}

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, service: "subastalatam-api" });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Estado de acceso y permisos del usuario
app.get("/api/me/access", async (req, res) => {
  try {
    const user = await resolveUser(req);
    if (!user) {
      return res.json({
        authenticated: false,
        can_enter_platform: false,
        can_interact: false,
        can_buy: false,
        can_sell: false,
        can_broadcast_live: false,
        can_transport: false,
        account_status: "PENDING_REGISTRATION",
      });
    }

    const { rows: apps } = await pool.query(
      `SELECT * FROM public.onboarding_applications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [user.id]
    );

    const { rows: methods } = await pool.query(
      `SELECT id, provider, billing_country_code, label, is_default, status
       FROM public.buyer_payment_methods
       WHERE user_id = $1 AND status = 'ACTIVE'
       ORDER BY is_default DESC, id DESC`,
      [user.id]
    );

    res.json({
      authenticated: true,
      user,
      latestApplication: apps[0] || null,
      paymentMethods: methods,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Solicitud de registro antifraude por país (bloqueado por defecto hasta aprobación del Admin)
app.post("/api/onboarding/apply", async (req, res) => {
  try {
    const {
      email,
      fullNameOrBusiness,
      roleType = "BUYER",
      countryCode = "GT",
      taxOrNationalId,
      phoneNumber,
      addressLine,
      evidenceUrl,
    } = req.body;

    if (!email || !fullNameOrBusiness || !countryCode || !taxOrNationalId) {
      return res.status(400).json({
        error:
          "Completa correo, nombre/negocio, país e identificación/NIT/DPI/RUC para validar.",
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const declaredCountry = String(countryCode).trim().toUpperCase();
    const detectedCountry = detectCountryFromRequest(req);
    const ipAddress = getClientIp(req);

    const fraudFlags = [];
    let fraudRiskScore = 0;

    if (detectedCountry && detectedCountry !== declaredCountry) {
      fraudFlags.push(`COUNTRY_MISMATCH: declarado=${declaredCountry}, detectado=${detectedCountry}`);
      fraudRiskScore += 60;
    }
    if (!phoneNumber || String(phoneNumber).trim().length < 7) {
      fraudFlags.push("WEAK_OR_MISSING_PHONE");
      fraudRiskScore += 15;
    }
    if (!addressLine || String(addressLine).trim().length < 6) {
      fraudFlags.push("WEAK_OR_MISSING_ADDRESS");
      fraudRiskScore += 15;
    }

    const subscriptionRequired = [
      "SELLER_BASIC",
      "SELLER_LIVE_PRO",
      "LOGISTICS_PROVIDER",
    ].includes(roleType);
    const hasMismatch = Boolean(detectedCountry && detectedCountry !== declaredCountry);

    const { rows: userRows } = await pool.query(
      `INSERT INTO public.users (
         email, full_name, country_code, role, role_type,
         account_status, declared_country_code, detected_country_code,
         country_verified, security_hold,
         can_enter_platform, can_interact, can_buy, can_sell, can_broadcast_live, can_transport,
         updated_at
       )
       VALUES (
         $1, $2, $3, $4, $4,
         'PENDING_ADMIN_REVIEW', $3, $5,
         false, $6,
         false, false, false, false, false, false,
         now()
       )
       ON CONFLICT (email) DO UPDATE SET
         full_name = EXCLUDED.full_name,
         country_code = EXCLUDED.country_code,
         role = EXCLUDED.role,
         role_type = EXCLUDED.role_type,
         account_status = 'PENDING_ADMIN_REVIEW',
         declared_country_code = EXCLUDED.declared_country_code,
         detected_country_code = COALESCE(EXCLUDED.detected_country_code, public.users.detected_country_code),
         country_verified = false,
         security_hold = EXCLUDED.security_hold,
         can_enter_platform = false,
         can_interact = false,
         can_buy = false,
         can_sell = false,
         can_broadcast_live = false,
         can_transport = false,
         updated_at = now()
       RETURNING *`,
      [
        cleanEmail,
        String(fullNameOrBusiness).trim(),
        declaredCountry,
        roleType,
        detectedCountry,
        hasMismatch,
      ]
    );

    const user = userRows[0];

    const { rows: appRows } = await pool.query(
      `INSERT INTO public.onboarding_applications (
         user_id, role_type, country_code, full_name_or_business, email,
         tax_or_national_id, phone_number, address_line,
         declared_country_code, detected_country_code, ip_address,
         fraud_risk_score, fraud_flags, evidence_url,
         subscription_required, subscription_status, admin_review_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14, $15, $16, 'PENDING_ADMIN_REVIEW')
       RETURNING *`,
      [
        user.id,
        roleType,
        declaredCountry,
        String(fullNameOrBusiness).trim(),
        cleanEmail,
        String(taxOrNationalId).trim(),
        phoneNumber || null,
        addressLine || null,
        declaredCountry,
        detectedCountry,
        ipAddress,
        fraudRiskScore,
        JSON.stringify(fraudFlags),
        evidenceUrl || null,
        subscriptionRequired,
        subscriptionRequired ? "APPROVAL_PENDING" : "NOT_REQUIRED",
      ]
    );

    await writeLog({
      eventType: "SOLICITUD_REGISTRO_ANTIFRAUDE",
      actor: cleanEmail,
      countryCode: declaredCountry,
      detail: `Rol ${roleType} enviado a revisión del administrador (riesgo=${fraudRiskScore}, flags=${fraudFlags.join(",") || "ninguno"}).`,
    });

    res.status(201).json({
      message:
        "Registro enviado. Permanece bloqueado para operar hasta la validación del administrador del sistema.",
      application: appRows[0],
      user,
    });
  } catch (err) {
    res.status(500).json({ error: `Error en registro antifraude: ${err.message}` });
  }
});

// Panel Admin: listar solicitudes de incorporación
app.get("/api/admin/onboarding", loadUserContext, requireAdmin, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT *
       FROM public.onboarding_applications
       ORDER BY created_at DESC`
    );
    res.json({ applications: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Panel Admin: aprobar, rechazar o suspender un expediente
app.post("/api/admin/onboarding/:id/decision", loadUserContext, requireAdmin, async (req, res) => {
  try {
    const appId = Number(req.params.id);
    const { decision, adminNotes = "", forceCountryOverride = false } = req.body;

    if (!["APPROVED", "REJECTED", "SUSPENDED"].includes(decision)) {
      return res
        .status(400)
        .json({ error: "Decisión inválida. Usa APPROVED, REJECTED o SUSPENDED." });
    }

    const { rows: appRows } = await pool.query(
      "SELECT * FROM public.onboarding_applications WHERE id = $1",
      [appId]
    );
    if (appRows.length === 0) {
      return res.status(404).json({ error: "Solicitud no encontrada." });
    }

    const application = appRows[0];

    if (decision === "APPROVED") {
      const mismatch =
        application.detected_country_code &&
        application.detected_country_code !== application.declared_country_code;

      if (mismatch && !forceCountryOverride) {
        return res.status(409).json({
          error:
            "El país detectado difiere del país declarado. Marca 'Autorizar diferencia de país' si lo apruebas bajo excepción.",
        });
      }

      if (application.subscription_required) {
        const subActive = await hasActiveSubscriptionForRole(
          application.user_id,
          application.role_type
        );
        if (!subActive) {
          return res.status(409).json({
            error: `El rol ${application.role_type} exige una suscripción activa antes de aprobarse.`,
          });
        }
      }
    }

    await pool.query(
      `UPDATE public.onboarding_applications
       SET admin_review_status = $1,
           admin_notes = $2,
           reviewed_by_admin = $3,
           reviewed_at = now(),
           updated_at = now()
       WHERE id = $4`,
      [decision, adminNotes, req.currentUser.email, appId]
    );

    const isApproved = decision === "APPROVED";
    const r = application.role_type;

    const { rows: updatedUsers } = await pool.query(
      `UPDATE public.users
       SET account_status = $1,
           country_verified = $2,
           security_hold = $3,
           can_enter_platform = $2,
           can_interact = $2,
           can_buy = $2,
           can_sell = $4,
           can_broadcast_live = $5,
           can_transport = $6,
           updated_at = now()
       WHERE id = $7
       RETURNING *`,
      [
        decision,
        isApproved,
        !isApproved,
        isApproved && (r === "SELLER_BASIC" || r === "SELLER_LIVE_PRO"),
        isApproved && r === "SELLER_LIVE_PRO",
        isApproved && r === "LOGISTICS_PROVIDER",
        application.user_id,
      ]
    );

    await writeLog({
      eventType: `ADMIN_${decision}`,
      actor: req.currentUser.email,
      countryCode: application.country_code,
      detail: `Expediente #${appId} (${application.email}, rol ${r}) marcado como ${decision}.`,
    });

    res.json({
      message: `Expediente marcado como ${decision}.`,
      user: updatedUsers[0],
    });
  } catch (err) {
    res.status(500).json({ error: `Error en decisión administrativa: ${err.message}` });
  }
});

// Registrar método de pago autorizado/guardado (tarjeta o PayPal) para cobro automático en el Live
app.post("/api/payment-methods", loadUserContext, requireCanBuy, async (req, res) => {
  try {
    const {
      provider = "PAYPAL",
      providerReference,
      billingCountryCode,
      label = "",
    } = req.body;

    if (!providerReference || String(providerReference).trim().length < 4) {
      return res.status(400).json({
        error: "Proporciona una referencia/token de autorización válida emitida por la pasarela.",
      });
    }

    const cleanProvider = String(provider).toUpperCase() === "CARD" ? "CARD" : "PAYPAL";
    const countryRef = (
      billingCountryCode ||
      req.currentUser.declared_country_code ||
      req.currentUser.country_code ||
      "GT"
    ).toUpperCase();

    await pool.query(
      "UPDATE public.buyer_payment_methods SET is_default = false WHERE user_id = $1",
      [req.currentUser.id]
    );

    const { rows } = await pool.query(
      `INSERT INTO public.buyer_payment_methods (
         user_id, provider, provider_reference, billing_country_code, label, is_default, status
       )
       VALUES ($1, $2, $3, $4, $5, true, 'ACTIVE')
       RETURNING id, user_id, provider, billing_country_code, label, is_default, status, created_at`,
      [
        req.currentUser.id,
        cleanProvider,
        String(providerReference).trim(),
        countryRef,
        label || `${cleanProvider} guardado (${countryRef})`,
      ]
    );

    await writeLog({
      eventType: "METODO_PAGO_GUARDADO",
      actor: req.currentUser.email,
      countryCode: countryRef,
      detail: `Método ${cleanProvider} habilitado para cobros automáticos en subastas/Live.`,
    });

    res.status(201).json({ paymentMethod: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Catálogo con filtros por categoría, modalidad, condición, precio y búsqueda
app.get("/api/listings", async (req, res) => {
  try {
    const { country, category, format, condition, minPrice, maxPrice, q } = req.query;
    const conditions = ["status = 'ACTIVE'"];
    const params = [];

    if (country) {
      params.push(String(country).toUpperCase());
      conditions.push(`country_code = $${params.length}`);
    }
    if (category && category !== "Todos") {
      params.push(String(category));
      conditions.push(`category_slug = $${params.length}`);
    }
    if (format && format !== "ALL") {
      params.push(String(format));
      conditions.push(`listing_format = $${params.length}`);
    }
    if (condition && condition !== "ALL") {
      params.push(String(condition).toUpperCase());
      conditions.push(`condition_label = $${params.length}`);
    }
    if (minPrice) {
      params.push(Number(minPrice));
      conditions.push(`price >= $${params.length}`);
    }
    if (maxPrice) {
      params.push(Number(maxPrice));
      conditions.push(`price <= $${params.length}`);
    }
    if (q) {
      params.push(`%${String(q).trim()}%`);
      conditions.push(`(title ILIKE $${params.length} OR description ILIKE $${params.length})`);
    }

    const { rows } = await pool.query(
      `SELECT *
       FROM public.listings
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC`,
      params
    );

    res.json({ listings: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Crear oferta en publicación con "Mejor oferta" (requiere comprador validado)
app.post("/api/listings/:id/offers", loadUserContext, requireCanBuy, async (req, res) => {
  try {
    const listingId = Number(req.params.id);
    const { offerAmount, quantity = 1, buyerMessage = "" } = req.body;

    const { rows: listingRows } = await pool.query(
      "SELECT * FROM public.listings WHERE id = $1 AND status = 'ACTIVE'",
      [listingId]
    );
    if (listingRows.length === 0) {
      return res.status(404).json({ error: "Publicación no encontrada o no disponible." });
    }

    const listing = listingRows[0];
    if (
      !listing.allows_best_offer &&
      !["BEST_OFFER", "BUY_IT_NOW_AND_OFFER"].includes(listing.listing_format)
    ) {
      return res.status(400).json({ error: "Esta publicación no acepta ofertas." });
    }

    const numericOffer = Number(offerAmount);
    if (!Number.isFinite(numericOffer) || numericOffer <= 0) {
      return res.status(400).json({ error: "Ingresa un monto de oferta válido." });
    }

    if (listing.min_offer_amount && numericOffer < Number(listing.min_offer_amount)) {
      return res.status(400).json({
        error: `La oferta mínima permitida es ${listing.currency_code} ${listing.min_offer_amount}.`,
      });
    }

    const { rows: offerRows } = await pool.query(
      `INSERT INTO public.item_offers (
         listing_id, buyer_user_id, seller_user_id,
         offer_amount, currency_code, quantity, buyer_message, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'PENDING_SELLER')
       RETURNING *`,
      [
        listing.id,
        req.currentUser.id,
        listing.seller_user_id,
        numericOffer,
        listing.currency_code,
        Number(quantity) || 1,
        buyerMessage,
      ]
    );

    const offer = offerRows[0];

    await pool.query(
      `INSERT INTO public.offer_history_logs (
         offer_id, actor_role, actor_user_id, action_type, amount, quantity, note
       )
       VALUES ($1, 'BUYER', $2, 'OFFER_CREATED', $3, $4, $5)`,
      [offer.id, req.currentUser.id, offer.offer_amount, offer.quantity, buyerMessage]
    );

    const { rows: sellerRows } = await pool.query(
      "SELECT email, full_name FROM public.users WHERE id = $1",
      [listing.seller_user_id]
    );

    await writeLog({
      eventType: "NUEVA_OFERTA",
      actor: req.currentUser.email,
      countryCode: listing.country_code,
      detail: `Oferta #${offer.id} por ${listing.currency_code} ${numericOffer} en "${listing.title}" (notificar a ${sellerRows[0]?.email || "vendedor"}).`,
    });

    res.status(201).json({
      message: "Oferta enviada al vendedor y registrada en la bitácora.",
      offer,
      sellerEmail: sellerRows[0]?.email || null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Listar ofertas recibidas o enviadas por el usuario
app.get("/api/offers", loadUserContext, requireApprovedAccess, async (req, res) => {
  try {
    const uid = req.currentUser.id;
    const { rows } = await pool.query(
      `SELECT o.*, l.title AS listing_title, l.category_slug,
              b.email AS buyer_email, s.email AS seller_email
       FROM public.item_offers o
       JOIN public.listings l ON l.id = o.listing_id
       JOIN public.users b ON b.id = o.buyer_user_id
       JOIN public.users s ON s.id = o.seller_user_id
       WHERE o.buyer_user_id = $1 OR o.seller_user_id = $1
       ORDER BY o.updated_at DESC`,
      [uid]
    );
    res.json({ offers: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Contraofertar (vendedor o comprador) y registrar en bitácora
app.post("/api/offers/:offerId/counter", loadUserContext, requireApprovedAccess, async (req, res) => {
  try {
    const offerId = Number(req.params.offerId);
    const { counterAmount, note = "" } = req.body;
    const numericCounter = Number(counterAmount);

    if (!Number.isFinite(numericCounter) || numericCounter <= 0) {
      return res.status(400).json({ error: "Monto de contraoferta inválido." });
    }

    const { rows } = await pool.query("SELECT * FROM public.item_offers WHERE id = $1", [offerId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: "Oferta no encontrada." });
    }

    const offer = rows[0];
    const isSeller = req.currentUser.id === offer.seller_user_id;
    const isBuyer = req.currentUser.id === offer.buyer_user_id;

    if (!isSeller && !isBuyer) {
      return res.status(403).json({ error: "No participas en esta oferta." });
    }

    const actorRole = isSeller ? "SELLER" : "BUYER";
    const nextStatus = isSeller ? "COUNTERED_BY_SELLER" : "COUNTERED_BY_BUYER";

    const { rows: updated } = await pool.query(
      `UPDATE public.item_offers
       SET offer_amount = $1,
           status = $2,
           updated_at = now()
       WHERE id = $3
       RETURNING *`,
      [numericCounter, nextStatus, offerId]
    );

    await pool.query(
      `INSERT INTO public.offer_history_logs (
         offer_id, actor_role, actor_user_id, action_type, amount, quantity, note
       )
       VALUES ($1, $2, $3, 'COUNTER_OFFER', $4, $5, $6)`,
      [offerId, actorRole, req.currentUser.id, numericCounter, offer.quantity, note]
    );

    res.json({ message: "Contraoferta registrada.", offer: updated[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Aceptar o rechazar oferta / contraoferta
app.post("/api/offers/:offerId/respond", loadUserContext, requireApprovedAccess, async (req, res) => {
  try {
    const offerId = Number(req.params.offerId);
    const { action, note = "" } = req.body; // 'ACCEPT' | 'REJECT'

    if (!["ACCEPT", "REJECT"].includes(action)) {
      return res.status(400).json({ error: "Acción inválida (ACCEPT o REJECT)." });
    }

    const { rows } = await pool.query("SELECT * FROM public.item_offers WHERE id = $1", [offerId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: "Oferta no encontrada." });
    }

    const offer = rows[0];
    const isSeller = req.currentUser.id === offer.seller_user_id;
    const isBuyer = req.currentUser.id === offer.buyer_user_id;

    if (!isSeller && !isBuyer) {
      return res.status(403).json({ error: "No participas en esta oferta." });
    }

    const actorRole = isSeller ? "SELLER" : "BUYER";
    const nextStatus = action === "ACCEPT" ? "ACCEPTED" : "REJECTED";

    const { rows: updated } = await pool.query(
      `UPDATE public.item_offers
       SET status = $1,
           updated_at = now()
       WHERE id = $2
       RETURNING *`,
      [nextStatus, offerId]
    );

    await pool.query(
      `INSERT INTO public.offer_history_logs (
         offer_id, actor_role, actor_user_id, action_type, amount, quantity, note
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [offerId, actorRole, req.currentUser.id, nextStatus, offer.offer_amount, offer.quantity, note]
    );

    res.json({ message: `Oferta ${nextStatus.toLowerCase()}.`, offer: updated[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Bitácora cronológica de una oferta
app.get("/api/offers/:offerId/timeline", loadUserContext, requireApprovedAccess, async (req, res) => {
  try {
    const offerId = Number(req.params.offerId);
    const { rows: offerRows } = await pool.query("SELECT * FROM public.item_offers WHERE id = $1", [
      offerId,
    ]);
    if (offerRows.length === 0) {
      return res.status(404).json({ error: "Oferta no encontrada." });
    }

    const offer = offerRows[0];
    const allowed =
      req.currentUser.role_type === "ADMIN" ||
      req.currentUser.id === offer.buyer_user_id ||
      req.currentUser.id === offer.seller_user_id;

    if (!allowed) {
      return res.status(403).json({ error: "No autorizado para ver esta bitácora." });
    }

    const { rows: logs } = await pool.query(
      `SELECT *
       FROM public.offer_history_logs
       WHERE offer_id = $1
       ORDER BY created_at ASC, id ASC`,
      [offerId]
    );

    res.json({ offer, timeline: logs });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Cobro automático al ganar una subasta en el Live usando método de pago guardado del ganador
app.post("/api/live/settle-winner", loadUserContext, requireApprovedAccess, async (req, res) => {
  try {
    const { listingId, winnerUserId, winningAmount, currencyCode = "GTQ" } = req.body;

    const { rows: listingRows } = await pool.query(
      "SELECT * FROM public.listings WHERE id = $1",
      [listingId]
    );
    if (listingRows.length === 0) {
      return res.status(404).json({ error: "Lote de subasta no encontrado." });
    }

    const listing = listingRows[0];
    if (
      req.currentUser.id !== listing.seller_user_id &&
      req.currentUser.role_type !== "ADMIN"
    ) {
      return res.status(403).json({
        error: "Solo el vendedor dueño del lote o un administrador puede cerrar y cobrar el Live.",
      });
    }

    const { rows: methods } = await pool.query(
      `SELECT * FROM public.buyer_payment_methods
       WHERE user_id = $1 AND status = 'ACTIVE'
       ORDER BY is_default DESC, id DESC
       LIMIT 1`,
      [winnerUserId]
    );

    const amountNum = Number(winningAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      return res.status(400).json({ error: "Monto ganador inválido." });
    }

    if (methods.length === 0) {
      const { rows: failedCharge } = await pool.query(
        `INSERT INTO public.live_settlement_charges (
           listing_id, buyer_user_id, payment_method_id, amount, currency_code, status, failure_reason
         )
         VALUES ($1, $2, NULL, $3, $4, 'FAILED', 'Comprador ganador sin método de pago guardado activo')
         RETURNING *`,
        [listing.id, winnerUserId, amountNum, currencyCode]
      );
      return res.status(402).json({
        error: "El ganador no tiene un método de pago autorizado guardado para cobro automático.",
        charge: failedCharge[0],
      });
    }

    const method = methods[0];

    // Aquí conectas la captura real con tu pasarela (tarjeta tokenizada o acuerdo/orden PayPal)
    // usando `method.provider` y `method.provider_reference`.
    const simulatedCaptureId = `LIVE-${Date.now()}-${method.provider}`;

    const { rows: chargeRows } = await pool.query(
      `INSERT INTO public.live_settlement_charges (
         listing_id, buyer_user_id, payment_method_id, amount, currency_code, provider_capture_id, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'PAID')
       RETURNING *`,
      [listing.id, winnerUserId, method.id, amountNum, currencyCode, simulatedCaptureId]
    );

    await pool.query("UPDATE public.listings SET status = 'SOLD' WHERE id = $1", [listing.id]);

    await writeLog({
      eventType: "COBRO_AUTOMATICO_LIVE",
      actor: req.currentUser.email,
      countryCode: listing.country_code,
      detail: `Cobro automático ${simulatedCaptureId} por ${currencyCode} ${amountNum} al ganador #${winnerUserId} vía ${method.provider}.`,
    });

    res.json({
      message: "Cobro automático ejecutado y lote marcado como vendido.",
      charge: chargeRows[0],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Suscripciones PayPal para clientes subastadores
app.post("/api/subscriptions/create", async (req, res) => {
  try {
    const { email, fullName, countryCode = "GT", planCode = "SELLER_BASIC" } = req.body;

    if (!email || !fullName) {
      return res.status(400).json({ error: "email y fullName son obligatorios." });
    }

    const planResult = await pool.query(
      `SELECT code, name, paypal_plan_id FROM subscription_plans WHERE code = $1`,
      [planCode]
    );

    if (planResult.rowCount === 0) {
      return res.status(404).json({ error: "Plan de suscripción no encontrado." });
    }

    const plan = planResult.rows[0];

    const userResult = await pool.query(
      `INSERT INTO users (email, full_name, country_code, role, role_type)
       VALUES ($1, $2, $3, 'SELLER_PENDING', $4)
       ON CONFLICT (email)
       DO UPDATE SET full_name = EXCLUDED.full_name, country_code = EXCLUDED.country_code, role_type = EXCLUDED.role_type
       RETURNING id, email, full_name, country_code, role, role_type`,
      [email.trim().toLowerCase(), fullName.trim(), countryCode, plan.code]
    );
    const user = userResult.rows[0];

    const accessToken = await getPayPalAccessToken();
    const frontendUrl = process.env.FRONTEND_URL || "https://subastalatam.onrender.com";

    const ppRes = await fetch(`${PAYPAL_API_BASE}/v1/billing/subscriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        plan_id: plan.paypal_plan_id,
        custom_id: String(user.id),
        subscriber: {
          name: { given_name: user.full_name },
          email_address: user.email,
        },
        application_context: {
          brand_name: "SubastaLatam",
          user_action: "SUBSCRIBE_NOW",
          return_url: `${frontendUrl}?subscription=success`,
          cancel_url: `${frontendUrl}?subscription=cancel`,
        },
      }),
    });

    if (!ppRes.ok) {
      const errText = await ppRes.text();
      return res.status(502).json({ error: `PayPal rechazó la suscripción: ${errText}` });
    }

    const ppSub = await ppRes.json();
    const approveLink = ppSub.links?.find((l) => l.rel === "approve")?.href;

    await pool.query(
      `INSERT INTO subscriptions (user_id, plan_code, paypal_subscription_id, status)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (paypal_subscription_id)
       DO UPDATE SET status = EXCLUDED.status, updated_at = CURRENT_TIMESTAMP`,
      [user.id, plan.code, ppSub.id, ppSub.status || "APPROVAL_PENDING"]
    );

    await writeLog({
      eventType: "SUSCRIPCION_INICIADA",
      actor: user.email,
      countryCode: user.country_code,
      detail: `Suscripción ${ppSub.id} creada para plan ${plan.code}.`,
    });

    return res.json({
      subscriptionId: ppSub.id,
      status: ppSub.status,
      approveUrl: approveLink,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.get("/api/me/can-auction", async (req, res) => {
  try {
    const email = (req.query.email || "").toString().trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ canCreateAuction: false, reason: "Falta email." });
    }

    const result = await pool.query(
      `SELECT s.status, s.plan_code, s.current_period_end, p.max_active_auctions, p.allows_live,
              u.account_status, u.can_sell, u.can_broadcast_live
       FROM users u
       JOIN subscriptions s ON s.user_id = u.id
       JOIN subscription_plans p ON p.code = s.plan_code
       WHERE u.email = $1
       ORDER BY s.updated_at DESC
       LIMIT 1`,
      [email]
    );

    if (result.rowCount === 0) {
      return res.json({
        canCreateAuction: false,
        status: "NONE",
        reason: "No tienes una suscripción activa para crear subastas.",
      });
    }

    const sub = result.rows[0];
    const isActive = sub.status === "ACTIVE";

    return res.json({
      canCreateAuction: isActive,
      status: sub.status,
      planCode: sub.plan_code,
      maxActiveAuctions: sub.max_active_auctions,
      allowsLive: isActive && sub.allows_live,
      currentPeriodEnd: sub.current_period_end,
      accountStatus: sub.account_status,
      canSell: Boolean(sub.can_sell),
      canBroadcastLive: Boolean(sub.can_broadcast_live),
    });
  } catch (err) {
    return res.status(500).json({ canCreateAuction: false, error: err.message });
  }
});

app.post("/api/webhooks/paypal", async (req, res) => {
  try {
    const event = req.body;
    const eventType = event?.event_type || "";
    const resource = event?.resource || {};
    const subId = resource.id || resource.billing_agreement_id;

    if (subId) {
      let mappedStatus = null;
      if (
        eventType === "BILLING.SUBSCRIPTION.ACTIVATED" ||
        eventType === "PAYMENT.SALE.COMPLETED"
      ) {
        mappedStatus = "ACTIVE";
      } else if (eventType === "BILLING.SUBSCRIPTION.SUSPENDED") {
        mappedStatus = "SUSPENDED";
      } else if (
        eventType === "BILLING.SUBSCRIPTION.CANCELLED" ||
        eventType === "BILLING.SUBSCRIPTION.EXPIRED"
      ) {
        mappedStatus = "CANCELLED";
      }

      if (mappedStatus) {
        const nextPeriodEnd = resource.billing_info?.next_billing_time || null;
        await pool.query(
          `UPDATE subscriptions
           SET status = $1,
               current_period_end = COALESCE($2::timestamp, current_period_end),
               updated_at = CURRENT_TIMESTAMP
           WHERE paypal_subscription_id = $3`,
          [mappedStatus, nextPeriodEnd, subId]
        );

        await writeLog({
          eventType: `PAYPAL_${eventType}`,
          actor: resource.subscriber?.email_address || "PayPal Webhook",
          detail: `Suscripción ${subId} actualizada a ${mappedStatus}.`,
        });
      }
    }

    return res.status(200).json({ received: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`SubastaLatam API escuchando en puerto ${PORT}`);
});
