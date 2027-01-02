import crypto from "crypto";
import http from "http";
import "dotenv/config";
import express from "express";
import cors from "cors";
import pg from "pg";
import liveProofsRouter from "./routes/liveProofs.js";
import trackingRouter from "./routes/tracking.js";
import createLocalPaymentsRouter from "./routes/localPayments.js";
import {
  evaluateOnboardingOptionB,
  createAiExtensionsRouter,
} from "./routes/aiValidation.js";
import createCounterOffersRouter from "./routes/counterOffers.js";
import createMarketplaceAuctionsRouter from "./routes/marketplaceAuctions.js";
import createMarketplaceOrdersRouter from "./routes/marketplaceOrders.js";
import attachLiveRealtimeSocket from "./routes/liveRealtimeSocket.js";
import createProductionSecurityRouter from "./routes/productionSecurity.js";
import createAffiliatesRouter, {
  attachReferralOnRegistration,
  creditAffiliateCommission,
} from "./routes/affiliates.js";
import { createFeedbackRouter } from "./routes/feedback.js";
import { createUsMiamiShippingRouter } from "./routes/usMiamiShipping.js";
import { createSupportRouter } from "./routes/support.js";
import createVehicleLogisticsRouter from "./routes/vehicleLogisticsRouter.js";
import {
  registerAnalyticsRoutes,
  createAnalyticsRouter,
} from "./routes/analyticsRoutes.js";
import createBillingSettingsRouter, {
  ensureBillingSettingsSchema,
} from "./routes/billingSettings.js";

const { Pool } = pg;
const app = express();

app.set("trust proxy", 1);

const PORT = process.env.PORT || 4000;
const PAYPAL_API_BASE =
  process.env.PAYPAL_ENV === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const JWT_TTL_SECONDS = Math.max(
  3600,
  Number(process.env.AUTH_JWT_TTL_SECONDS) || 60 * 60 * 24 * 7
);
const ALLOW_LEGACY_HEADER_AUTH =
  String(process.env.ALLOW_LEGACY_HEADER_AUTH || "").toLowerCase() === "true";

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

const JWT_SECRET = getJwtSecret();
if (!process.env.AUTH_JWT_SECRET) {
  console.warn(
    "[AUTH] Advertencia: configura AUTH_JWT_SECRET (>=32 chars) en Render para producción."
  );
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.DATABASE_URL?.includes("render.com") ||
    process.env.DATABASE_URL?.includes("supabase")
      ? { rejectUnauthorized: false }
      : false,
});

const allowedOrigins = (process.env.FRONTEND_URL || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (
        !origin ||
        allowedOrigins.length === 0 ||
        allowedOrigins.includes("*")
      ) {
        return callback(null, true);
      }
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origen no permitido por CORS."));
    },
  })
);

app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf.toString("utf8");
    },
  })
);

// Seguridad de producción, cabeceras HTTP, rate limiting, recuperación de contraseña, verificación de correo y worker 60s de subastas
app.use((req, res, next) => {
  if (!app.locals.productionSecurityMiddleware) {
    app.locals.productionSecurityMiddleware = createProductionSecurityRouter({
      pool,
      loadUserContext: (r, s, n) => loadUserContext(r, s, n),
      requireAdmin: (r, s, n) => requireAdmin(r, s, n),
      writeLog: (entry) => writeLog(entry),
    });
  }
  return app.locals.productionSecurityMiddleware(req, res, next);
});

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function generateSecretToken(prefix, bytes = 24) {
  return `${prefix}${crypto.randomBytes(bytes).toString("hex")}`;
}

function getAdminEmails() {
  return (
    process.env.ADMIN_EMAILS ||
    "haroldocana@comptech.lat,harold.ocana@gmail.com"
  )
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isAdminUser(user) {
  if (!user) return false;
  if (String(user.role_type || "").toUpperCase() === "ADMIN") return true;
  const email = String(user.email || "").trim().toLowerCase();
  return Boolean(email && getAdminEmails().includes(email));
}

function normalizeShippingMode(mode, originCountry = "GT") {
  const cleanOrigin = String(originCountry || "GT").trim().toUpperCase();
  const raw = String(mode || "").trim().toUpperCase();
  if (raw === "US_TO_GT") {
    return cleanOrigin === "US" ? "US_TO_GT" : "LOCAL";
  }
  if (raw === "INTERNATIONAL") return "INTERNATIONAL";
  return "LOCAL";
}

function computeCarrierCommission(grossShipping, carrierRow) {
  const gross = Math.max(0, Number(grossShipping) || 0);
  const type = String(carrierRow?.commission_type || "FIXED").toUpperCase();
  const val = Math.max(0, Number(carrierRow?.commission_value ?? 4) || 0);
  const commission =
    type === "PERCENT"
      ? Number(((gross * val) / 100).toFixed(2))
      : Number(Math.min(gross, val).toFixed(2));
  const netPayable = Math.max(0, Number((gross - commission).toFixed(2)));
  return {
    commissionType: type,
    commissionValue: val,
    commissionAmount: commission,
    netPayable,
  };
}

function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password_hash: _ph, ...safe } = user;
  return {
    ...safe,
    has_password: Boolean(user.password_hash),
  };
}

// ==========================================
// CONTRASEÑAS (scrypt) Y JWT (HS256 NATIVO)
// ==========================================
function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString("hex");
    crypto.scrypt(
      String(password),
      salt,
      64,
      { N: 16384, r: 8, p: 1 },
      (err, derived) => {
        if (err) return reject(err);
        resolve(`scrypt$${salt}$${derived.toString("hex")}`);
      }
    );
  });
}

function verifyPassword(password, storedHash) {
  return new Promise((resolve) => {
    if (!storedHash || typeof storedHash !== "string") return resolve(false);
    const parts = storedHash.split("$");
    if (parts.length !== 3 || parts[0] !== "scrypt") return resolve(false);
    const [, salt, keyHex] = parts;
    const expectedBuf = Buffer.from(keyHex, "hex");
    crypto.scrypt(
      String(password),
      salt,
      expectedBuf.length,
      { N: 16384, r: 8, p: 1 },
      (err, derived) => {
        if (err || derived.length !== expectedBuf.length) return resolve(false);
        resolve(crypto.timingSafeEqual(derived, expectedBuf));
      }
    );
  });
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

function signAuthJwt(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: Number(user.id),
      email: String(user.email || "").toLowerCase(),
      role: String(user.role_type || "BUYER").toUpperCase(),
      iat: nowSec,
      exp: nowSec + JWT_TTL_SECONDS,
    })
  );
  const signingInput = `${header}.${payload}`;
  const sig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(signingInput)
    .digest();
  return `${signingInput}.${base64UrlEncode(sig)}`;
}

function verifyAuthJwt(token) {
  if (!token || typeof token !== "string") {
    return { valid: false, code: "MISSING_TOKEN" };
  }
  const parts = token.trim().split(".");
  if (parts.length !== 3) {
    return { valid: false, code: "INVALID_TOKEN" };
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = base64UrlEncode(
    crypto.createHmac("sha256", JWT_SECRET).update(signingInput).digest()
  );

  const a = Buffer.from(expectedSig, "utf8");
  const b = Buffer.from(sigB64, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, code: "INVALID_TOKEN" };
  }

  try {
    const payload = JSON.parse(base64UrlDecodeToString(payloadB64));
    const nowSec = Math.floor(Date.now() / 1000);
    if (!payload?.sub || !payload?.exp) {
      return { valid: false, code: "INVALID_TOKEN" };
    }
    if (nowSec >= Number(payload.exp)) {
      return { valid: false, code: "TOKEN_EXPIRED" };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, code: "INVALID_TOKEN" };
  }
}

function extractBearerToken(req) {
  const auth = req.headers?.authorization || "";
  if (typeof auth !== "string") return "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : "";
}

// Límite anti fuerza bruta en login (memoria)
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 12;

function checkLoginRateLimit(key) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now > entry.resetAt) {
    loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    return { allowed: true };
  }
  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
    };
  }
  entry.count += 1;
  return { allowed: true };
}

function clearLoginRateLimit(key) {
  loginAttempts.delete(key);
}

async function ensureAuthSchemaAndAdminBootstrap() {
  try {
    await pool.query(`
      ALTER TABLE public.users
        ADD COLUMN IF NOT EXISTS password_hash TEXT,
        ADD COLUMN IF NOT EXISTS password_updated_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ
    `);
  } catch (err) {
    console.warn(
      "[AUTH] No se pudieron crear columnas auth automáticamente (ejecuta el SQL en Supabase):",
      err.message
    );
  }

  // Tablas de auditoría de comunicaciones (chat rooms + correos)
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS public.chat_rooms (
        id BIGSERIAL PRIMARY KEY,
        room_type TEXT NOT NULL CHECK (room_type IN ('LIVE_ROOM', 'ORDER_ROOM', 'SUPPORT_ROOM')),
        reference_code TEXT NOT NULL,
        listing_id BIGINT,
        order_id BIGINT,
        country_code TEXT NOT NULL DEFAULT 'GT',
        created_by_user_id BIGINT,
        status TEXT NOT NULL DEFAULT 'OPEN',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS public.chat_messages (
        id BIGSERIAL PRIMARY KEY,
        room_id BIGINT NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
        sender_user_id BIGINT,
        sender_email TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        body TEXT NOT NULL,
        attachments_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        message_hash_sha256 TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_chat_messages_room_created
        ON public.chat_messages (room_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS public.support_emails_log (
        id BIGSERIAL PRIMARY KEY,
        direction TEXT NOT NULL DEFAULT 'OUTBOUND' CHECK (direction IN ('INBOUND', 'OUTBOUND')),
        reference_code TEXT,
        user_id BIGINT,
        from_email TEXT NOT NULL,
        to_email TEXT NOT NULL,
        subject TEXT NOT NULL,
        body_text TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT 'AUDIT_LOG',
        provider_message_id TEXT,
        status TEXT NOT NULL DEFAULT 'RECORDED',
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS idx_support_emails_ref
        ON public.support_emails_log (reference_code, created_at DESC);
    `);
  } catch (err) {
    console.warn("[COMMS] Aviso creando tablas de chat/correo:", err.message);
  }

  // Esquema de comisiones por guía, separación facturación/envío y cuadre logístico
  try {
    await pool.query(`
      ALTER TABLE public.carrier_api_keys
        ADD COLUMN IF NOT EXISTS commission_type TEXT NOT NULL DEFAULT 'FIXED',
        ADD COLUMN IF NOT EXISTS commission_value NUMERIC(12,2) NOT NULL DEFAULT 4.00,
        ADD COLUMN IF NOT EXISTS settlement_currency TEXT NOT NULL DEFAULT 'GTQ',
        ADD COLUMN IF NOT EXISTS payout_cycle TEXT NOT NULL DEFAULT 'WEEKLY';

      ALTER TABLE public.listings
        ADD COLUMN IF NOT EXISTS origin_country_code TEXT NOT NULL DEFAULT 'GT',
        ADD COLUMN IF NOT EXISTS shipping_mode TEXT NOT NULL DEFAULT 'LOCAL',
        ADD COLUMN IF NOT EXISTS allowed_us_carriers JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS gt_network_mode TEXT NOT NULL DEFAULT 'OPEN_REGISTERED',
        ADD COLUMN IF NOT EXISTS shipping_options JSONB NOT NULL DEFAULT '[]'::jsonb;

      ALTER TABLE public.dispatch_labels
        ADD COLUMN IF NOT EXISTS carrier_id BIGINT,
        ADD COLUMN IF NOT EXISTS shipping_mode TEXT NOT NULL DEFAULT 'LOCAL',
        ADD COLUMN IF NOT EXISTS origin_country_code TEXT NOT NULL DEFAULT 'GT',
        ADD COLUMN IF NOT EXISTS destination_country_code TEXT NOT NULL DEFAULT 'GT',
        ADD COLUMN IF NOT EXISTS us_carrier_code TEXT,
        ADD COLUMN IF NOT EXISTS us_tracking_number TEXT,
        ADD COLUMN IF NOT EXISTS billing_full_name TEXT,
        ADD COLUMN IF NOT EXISTS billing_tax_id TEXT,
        ADD COLUMN IF NOT EXISTS billing_address TEXT,
        ADD COLUMN IF NOT EXISTS billing_country_code TEXT,
        ADD COLUMN IF NOT EXISTS paypal_confirmed_address TEXT,
        ADD COLUMN IF NOT EXISTS platform_commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS carrier_net_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS settlement_status TEXT NOT NULL DEFAULT 'PENDING_DELIVERY';

      CREATE TABLE IF NOT EXISTS public.carrier_settlement_ledger (
        id BIGSERIAL PRIMARY KEY,
        dispatch_label_id BIGINT NOT NULL REFERENCES public.dispatch_labels(id) ON DELETE CASCADE,
        carrier_id BIGINT NOT NULL REFERENCES public.carrier_api_keys(id) ON DELETE RESTRICT,
        tracking_number TEXT NOT NULL,
        shipping_mode TEXT NOT NULL DEFAULT 'LOCAL',
        event_code TEXT NOT NULL DEFAULT 'DELIVERED',
        currency_code TEXT NOT NULL DEFAULT 'GTQ',
        gross_shipping NUMERIC(12,2) NOT NULL DEFAULT 0,
        commission_type TEXT NOT NULL DEFAULT 'FIXED',
        commission_value NUMERIC(12,2) NOT NULL DEFAULT 0,
        commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        net_payable NUMERIC(12,2) NOT NULL DEFAULT 0,
        entry_type TEXT NOT NULL DEFAULT 'ACCRUAL' CHECK (entry_type IN ('ACCRUAL', 'REVERSAL', 'ADJUSTMENT')),
        status TEXT NOT NULL DEFAULT 'ACCRUED' CHECK (status IN ('ACCRUED', 'IN_SETTLEMENT', 'PAID', 'REVERSED')),
        payout_batch_id TEXT,
        payout_reference TEXT,
        admin_note TEXT,
        settled_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS uq_carrier_ledger_label_accrual
        ON public.carrier_settlement_ledger (dispatch_label_id, entry_type)
        WHERE entry_type = 'ACCRUAL';
      CREATE INDEX IF NOT EXISTS idx_carrier_ledger_carrier_status
        ON public.carrier_settlement_ledger (carrier_id, status, created_at DESC);
    `);
  } catch (err) {
    console.warn("[LOGISTICS_LEDGER] Aviso asegurando columnas/tablas:", err.message);
  }

  // Esquema dinámico de facturación, comisión e impuesto local (editable desde Admin)
  try {
    await ensureBillingSettingsSchema(pool);
  } catch (err) {
    console.warn("[BILLING_SETTINGS] Aviso asegurando tabla:", err.message);
  }

  const bootstrapPassword = (process.env.ADMIN_INITIAL_PASSWORD || "").trim();
  const adminEmails = getAdminEmails();

  if (bootstrapPassword && bootstrapPassword.length >= 8 && adminEmails.length > 0) {
    for (const adminEmail of adminEmails) {
      try {
        const { rows } = await pool.query(
          "SELECT id, password_hash FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
          [adminEmail]
        );
        if (rows.length === 0) {
          const pwHash = await hashPassword(bootstrapPassword);
          await pool.query(
            `INSERT INTO public.users (
               email, full_name, country_code, role, role_type,
               account_status, declared_country_code, country_verified, security_hold,
               can_enter_platform, can_interact, can_buy, can_sell, can_broadcast_live, can_transport,
               password_hash, password_updated_at, updated_at
             )
             VALUES (
               $1, 'Administrador SubastaLatam', 'GT', 'ADMIN', 'ADMIN',
               'APPROVED', 'GT', true, false,
               true, true, true, true, true, true,
               $2, now(), now()
             )`,
            [adminEmail, pwHash]
          );
          console.log(`[AUTH] Cuenta admin inicializada para ${adminEmail}.`);
        } else {
          const pwHash = rows[0].password_hash
            ? rows[0].password_hash
            : await hashPassword(bootstrapPassword);
          await pool.query(
            `UPDATE public.users
             SET password_hash = $1,
                 password_updated_at = COALESCE(password_updated_at, now()),
                 role = 'ADMIN',
                 role_type = 'ADMIN',
                 account_status = 'APPROVED',
                 country_verified = true,
                 security_hold = false,
                 can_enter_platform = true,
                 can_interact = true,
                 can_buy = true,
                 can_sell = true,
                 can_broadcast_live = true,
                 can_transport = true,
                 updated_at = now()
             WHERE id = $2`,
            [pwHash, rows[0].id]
          );
          console.log(`[AUTH] Permisos admin asegurados para ${adminEmail}.`);
        }
      } catch (err) {
        console.error(`[AUTH] Error en bootstrap de admin (${adminEmail}):`, err.message);
      }
    }
  }
}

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

// Parche: sin bypass silencioso en producción/LIVE cuando falta PAYPAL_WEBHOOK_ID
async function verifyPayPalWebhookSignature(req) {
  const webhookId = (process.env.PAYPAL_WEBHOOK_ID || "").trim();
  const strictWebhook =
    process.env.PAYPAL_ENV === "live" ||
    process.env.NODE_ENV === "production";

  if (!webhookId) {
    return !strictWebhook;
  }

  const transmissionId = req.headers["paypal-transmission-id"];
  const transmissionTime = req.headers["paypal-transmission-time"];
  const certUrl = req.headers["paypal-cert-url"];
  const authAlgo = req.headers["paypal-auth-algo"];
  const transmissionSig = req.headers["paypal-transmission-sig"];

  if (
    !transmissionId ||
    !transmissionTime ||
    !certUrl ||
    !authAlgo ||
    !transmissionSig
  ) {
    return false;
  }

  const accessToken = await getPayPalAccessToken();
  const res = await fetch(
    `${PAYPAL_API_BASE}/v1/notifications/verify-webhook-signature`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        transmission_id: transmissionId,
        transmission_time: transmissionTime,
        cert_url: certUrl,
        auth_algo: authAlgo,
        transmission_sig: transmissionSig,
        webhook_id: webhookId,
        webhook_event: req.body,
      }),
    }
  );

  if (!res.ok) return false;
  const data = await res.json();
  return data.verification_status === "SUCCESS";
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
  const bearer = extractBearerToken(req);
  if (bearer) {
    const verification = verifyAuthJwt(bearer);
    if (!verification.valid) {
      req.authErrorCode = verification.code;
      return null;
    }
    const uid = parsePositiveInt(verification.payload.sub);
    if (!uid) {
      req.authErrorCode = "INVALID_TOKEN";
      return null;
    }
    const { rows } = await pool.query("SELECT * FROM public.users WHERE id = $1", [
      uid,
    ]);
    if (rows.length > 0) {
      req.authMethod = "jwt";
      return rows[0];
    }
    req.authErrorCode = "INVALID_TOKEN";
    return null;
  }

  // Modo heredado solo si se habilita explícitamente por variable de entorno
  if (!ALLOW_LEGACY_HEADER_AUTH) {
    return null;
  }

  const email = (
    req.headers["x-user-email"] ||
    req.query.email ||
    req.body?.email ||
    ""
  )
    .toString()
    .trim()
    .toLowerCase();
  const rawUserId =
    req.headers["x-user-id"] || req.query.userId || req.body?.userId;
  const userId = parsePositiveInt(rawUserId);

  if (userId) {
    const { rows } = await pool.query("SELECT * FROM public.users WHERE id = $1", [
      userId,
    ]);
    if (rows.length > 0) {
      req.authMethod = "legacy_header";
      return rows[0];
    }
  }
  if (email) {
    const { rows } = await pool.query(
      "SELECT * FROM public.users WHERE LOWER(email) = $1",
      [email]
    );
    if (rows.length > 0) {
      req.authMethod = "legacy_header";
      return rows[0];
    }
  }
  return null;
}

async function loadUserContext(req, res, next) {
  try {
    const user = await resolveUser(req);
    if (!user) {
      const expired = req.authErrorCode === "TOKEN_EXPIRED";
      return res.status(401).json({
        code: req.authErrorCode || "AUTH_REQUIRED",
        error: expired
          ? "Tu sesión expiró. Inicia sesión nuevamente."
          : "Debes iniciar sesión con tu cuenta para realizar esta acción.",
      });
    }
    req.currentUser = user;
    next();
  } catch (err) {
    res.status(500).json({ error: `Error verificando usuario: ${err.message}` });
  }
}

function requireApprovedAccess(req, res, next) {
  const u = req.currentUser;
  if (isAdminUser(u)) return next();
  if (
    !u.can_enter_platform ||
    u.account_status !== "APPROVED" ||
    u.security_hold
  ) {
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
  if (isAdminUser(u)) return next();
  if (
    !u.can_enter_platform ||
    !u.can_buy ||
    u.account_status !== "APPROVED" ||
    u.security_hold
  ) {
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
  if (!isAdminUser(req.currentUser)) {
    return res.status(403).json({
      error: "Acceso restringido al administrador del sistema SubastaLatam.",
    });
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

// ==========================================
// AUTENTICACIÓN REAL (REGISTRO, LOGIN, JWT)
// ==========================================
app.post("/api/auth/register", async (req, res) => {
  try {
    const {
      email,
      password,
      fullNameOrBusiness,
      roleType = "BUYER",
      countryCode = "GT",
      taxOrNationalId,
      phoneNumber,
      addressLine,
      evidenceUrl,
      legalConsent = null,
      referralCode = "",
      utmSource = "",
      utmMedium = "",
      utmCampaign = "",
      privacyOptIn = true,
      marketingOptIn = false,
    } = req.body || {};

    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanPassword = String(password || "");
    const cleanName = String(fullNameOrBusiness || "").trim();
    const cleanTaxId = String(taxOrNationalId || "").trim();

    if (!cleanEmail || !cleanEmail.includes("@")) {
      return res
        .status(400)
        .json({ error: "Ingresa un correo electrónico válido." });
    }
    if (cleanPassword.length < 8) {
      return res
        .status(400)
        .json({ error: "La contraseña debe tener al menos 8 caracteres." });
    }
    if (!cleanName || !cleanTaxId) {
      return res.status(400).json({
        error:
          "Completa nombre/negocio e identificación fiscal o nacional (NIT/DPI/RUC/RFC).",
      });
    }

    const allowedRoles = [
      "BUYER",
      "SELLER_BASIC",
      "SELLER_LIVE_PRO",
      "LOGISTICS_PROVIDER",
    ];
    const safeRole = allowedRoles.includes(String(roleType).toUpperCase())
      ? String(roleType).toUpperCase()
      : "BUYER";

    const { rows: existing } = await pool.query(
      "SELECT id FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
      [cleanEmail]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        error: "Este correo ya está registrado. Inicia sesión con tu contraseña.",
      });
    }

    const declaredCountry = String(countryCode || "GT").trim().toUpperCase();
    const detectedCountry = detectCountryFromRequest(req);
    const ipAddress = getClientIp(req);

    const fraudFlags = [];
    let fraudRiskScore = 0;

    if (detectedCountry && detectedCountry !== declaredCountry) {
      fraudFlags.push(
        `COUNTRY_MISMATCH: declarado=${declaredCountry}, detectado=${detectedCountry}`
      );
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
    ].includes(safeRole);
    const hasMismatch = Boolean(
      detectedCountry && detectedCountry !== declaredCountry
    );
    const passwordHash = await hashPassword(cleanPassword);

    const { rows: userRows } = await pool.query(
      `INSERT INTO public.users (
         email, full_name, country_code, role, role_type,
         account_status, declared_country_code, detected_country_code,
         country_verified, security_hold,
         can_enter_platform, can_interact, can_buy, can_sell, can_broadcast_live, can_transport,
         password_hash, password_updated_at, last_login_at, updated_at
       )
       VALUES (
         $1::text, $2::text, $3::text, $4::text, $4::text,
         'PENDING_ADMIN_REVIEW', $3::text, $5::text,
         false, $6::boolean,
         false, false, false, false, false, false,
         $7::text, now(), now(), now()
       )
       RETURNING *`,
      [
        cleanEmail,
        cleanName,
        declaredCountry,
        safeRole,
        detectedCountry ?? null,
        Boolean(hasMismatch),
        passwordHash,
      ]
    );

    const user = userRows[0];

    await attachReferralOnRegistration(pool, {
      userId: user.id,
      referralCode,
      utmSource,
      utmMedium,
      utmCampaign,
      privacyOptIn: privacyOptIn !== false,
      marketingOptIn: Boolean(marketingOptIn),
      userEmail: cleanEmail,
      countryCode: declaredCountry,
    });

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
        safeRole,
        declaredCountry,
        cleanName,
        cleanEmail,
        cleanTaxId,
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

    const aiEval = await evaluateOnboardingOptionB({
      pool,
      user,
      application: appRows[0],
      callGeminiJson,
      writeLog,
      legalConsent,
    });
    const finalUser = aiEval.user || user;
    const finalApplication = aiEval.application || appRows[0];
    const token = signAuthJwt(finalUser);

    await writeLog({
      eventType: "REGISTRO_AUTH_JWT",
      actor: cleanEmail,
      countryCode: declaredCountry,
      detail: `Cuenta creada (rol ${safeRole}, riesgo=${aiEval.riskScore}, decisión IA=${aiEval.decision}, legal=${legalConsent?.clauseVersion || "N/D"}, ref=${referralCode || "directo"}).`,
    });

    const registerMsg =
      aiEval.decision === "AUTO_APPROVED"
        ? "Cuenta de comprador verificada y aprobada automáticamente por IA. ¡Ya puedes comprar y participar!"
        : aiEval.decision === "REJECTED"
        ? "Tu solicitud fue retenida/rechazada automáticamente por seguridad antifraude. El administrador recibió el reporte."
        : "Cuenta registrada y pre-auditada por IA. Pendiente de suscripción/aprobación final del administrador.";

    res.status(201).json({
      message: registerMsg,
      token,
      expiresInSeconds: JWT_TTL_SECONDS,
      isAdmin: isAdminUser(finalUser),
      user: sanitizeUser(finalUser),
      application: finalApplication,
      aiValidation: aiEval.report,
    });
  } catch (err) {
    res
      .status(500)
      .json({ error: `Error al registrar cuenta: ${err.message}` });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const cleanEmail = String(req.body?.email || "").trim().toLowerCase();
    const password = String(req.body?.password || "");

    if (!cleanEmail || !password) {
      return res
        .status(400)
        .json({ error: "Ingresa tu correo electrónico y contraseña." });
    }

    const rateKey = `${getClientIp(req) || "ip"}:${cleanEmail}`;
    const rate = checkLoginRateLimit(rateKey);
    if (!rate.allowed) {
      return res.status(429).json({
        error: `Demasiados intentos de inicio de sesión. Intenta nuevamente en ${rate.retryAfterSeconds}s.`,
      });
    }

    const { rows } = await pool.query(
      "SELECT * FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
      [cleanEmail]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: "Correo o contraseña incorrectos." });
    }

    const user = rows[0];
    if (!user.password_hash) {
      return res.status(401).json({
        error:
          "Esta cuenta aún no tiene contraseña configurada. Contacta al administrador o configura ADMIN_INITIAL_PASSWORD si es la cuenta administradora.",
      });
    }

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      return res.status(401).json({ error: "Correo o contraseña incorrectos." });
    }

    clearLoginRateLimit(rateKey);

    await pool.query(
      "UPDATE public.users SET last_login_at = now() WHERE id = $1",
      [user.id]
    );

    const token = signAuthJwt(user);

    await writeLog({
      eventType: "LOGIN_JWT",
      actor: user.email,
      countryCode: user.country_code || "GT",
      detail: `Inicio de sesión verificado desde IP ${getClientIp(req) || "N/D"}.`,
    });

    res.json({
      token,
      expiresInSeconds: JWT_TTL_SECONDS,
      isAdmin: isAdminUser(user),
      user: sanitizeUser(user),
    });
  } catch (err) {
    res.status(500).json({ error: `Error al iniciar sesión: ${err.message}` });
  }
});

app.get("/api/auth/me", loadUserContext, async (req, res) => {
  try {
    const user = req.currentUser;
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
      isAdmin: isAdminUser(user),
      user: sanitizeUser(user),
      latestApplication: apps[0] || null,
      paymentMethods: methods,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/auth/change-password", loadUserContext, async (req, res) => {
  try {
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");

    if (newPassword.length < 8) {
      return res
        .status(400)
        .json({ error: "La nueva contraseña debe tener al menos 8 caracteres." });
    }

    if (req.currentUser.password_hash) {
      const valid = await verifyPassword(
        currentPassword,
        req.currentUser.password_hash
      );
      if (!valid) {
        return res
          .status(401)
          .json({ error: "La contraseña actual es incorrecta." });
      }
    }

    const newHash = await hashPassword(newPassword);
    await pool.query(
      `UPDATE public.users
       SET password_hash = $1,
           password_updated_at = now(),
           updated_at = now()
       WHERE id = $2`,
      [newHash, req.currentUser.id]
    );

    await writeLog({
      eventType: "PASSWORD_UPDATED",
      actor: req.currentUser.email,
      countryCode: req.currentUser.country_code || "GT",
      detail: "Contraseña actualizada correctamente.",
    });

    res.json({ ok: true, message: "Contraseña actualizada correctamente." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// MÓDULO DE IA (GEMINI + RESPALDO HEURÍSTICO)
// ==========================================
function buildHeuristicAiResult(task, payload = {}) {
  const currency = String(payload.currencyCode || "GTQ").toUpperCase();
  const countryCode = String(payload.countryCode || "GT").toUpperCase();

  if (task === "LISTING_DRAFT") {
    const rawTitle = String(payload.title || "Lote SubastaLatam").trim();
    const spec = String(payload.spec || "").trim();
    const price = Number(payload.price) || 0;
    const suggestedMinOffer =
      price > 0 ? Number((price * 0.85).toFixed(2)) : null;

    return {
      source: "heuristic",
      suggestedTitle: rawTitle,
      suggestedCategory: payload.category || "Ropa y Moda",
      suggestedCondition: payload.condition || "Nuevo con etiquetas",
      suggestedSpec:
        spec || `Verificado para ${countryCode} (${currency}) · Pago con PayPal`,
      suggestedMinOffer,
      shippingTip:
        "Incluye costo de shipping claro y código de lote para agilizar el despacho POS.",
    };
  }

  if (task === "OFFER_COUNTER") {
    const currentAmount = Number(payload.currentAmount) || 0;
    const basePrice = Number(payload.basePrice) || currentAmount;
    const midpoint =
      currentAmount > 0 && basePrice > 0
        ? Number(((currentAmount + basePrice) / 2).toFixed(2))
        : Number((currentAmount * 1.08).toFixed(2));

    return {
      source: "heuristic",
      suggestedCounterAmount: midpoint || 0,
      summary: `Oferta actual: ${currency} ${currentAmount}. Contraoferta sugerida: ${currency} ${midpoint || 0}.`,
      negotiationTip:
        "Confirma si el envío courier está incluido antes de aceptar o cerrar la negociación.",
    };
  }

  if (task === "FRAUD_REVIEW") {
    const application = payload.application || {};
    const flags = Array.isArray(application.fraud_flags)
      ? application.fraud_flags
      : [];
    const mismatch =
      application.detected_country_code &&
      application.declared_country_code &&
      application.detected_country_code !== application.declared_country_code;

    const riskLevel =
      Number(application.fraud_risk_score || 0) >= 60 || mismatch
        ? "ALTO"
        : "MODERADO";

    return {
      source: "heuristic",
      advisoryOnly: true,
      riskLevel,
      summary: `Expediente ${application.email || "sin correo"} (${application.role_type || "ROL"}) · Riesgo ${application.fraud_risk_score ?? 0} · ${
        mismatch
          ? `Diferencia de país (${application.declared_country_code} vs ${application.detected_country_code}).`
          : "País coherente."
      }`,
      flags,
      recommendation:
        "La aprobación o rechazo final corresponde exclusivamente al administrador del sistema.",
    };
  }

  if (task === "DISPATCH_TRACKING_AUDIT") {
    const label = payload.dispatchLabel || {};
    const events = Array.isArray(payload.events) ? payload.events : [];
    const flags = [];

    if (!label.tracking_number) flags.push("MISSING_TRACKING_NUMBER");
    if (
      !label.shipping_address ||
      String(label.shipping_address).trim().length < 6
    ) {
      flags.push("WEAK_SHIPPING_ADDRESS");
    }
    if (!label.authorization_code) flags.push("MISSING_PAYMENT_AUTH");

    const hasDelivered = events.some((e) => e.event_code === "DELIVERED");
    const hasPickedUp = events.some((e) => e.event_code === "PICKED_UP");
    if (hasDelivered && !hasPickedUp) {
      flags.push("DELIVERED_WITHOUT_PICKUP");
    }
    const exceptionCount = events.filter(
      (e) => e.event_code === "EXCEPTION"
    ).length;
    if (exceptionCount > 0) {
      flags.push(`CARRIER_EXCEPTIONS:${exceptionCount}`);
    }

    return {
      source: "heuristic",
      advisoryOnly: true,
      riskLevel:
        flags.length >= 2 || exceptionCount > 0
          ? "ALTO"
          : flags.length === 1
          ? "MODERADO"
          : "BAJO",
      flags,
      summary: `Guía ${label.tracking_number || "sin asignar"} · Estado ${label.tracking_status || label.dispatch_status || "N/A"} · Eventos: ${events.length}.`,
      recommendation:
        "Revisión orientativa para soporte/POS; no bloquea entregas automáticamente.",
    };
  }

  if (task === "LIVE_SELLER_REPLY") {
    const question = String(payload.question || payload.prompt || "").trim();
    const buyerName = String(payload.buyerName || "").trim();
    const title = String(payload.title || "el lote en vivo").trim();
    const prefix = buyerName ? `@${buyerName} ` : "";
    const bidRef = payload.currentBidLocal
      ? ` Puja actual: ${payload.currentBidLocal}.`
      : "";
    const shipRef = payload.shippingLocal
      ? ` Envío estimado: ${payload.shippingLocal} (combinable en la misma sesión).`
      : " Envío combinado disponible con courier verificado.";

    return {
      source: "heuristic",
      reply: `${prefix}Sobre ${title}:${bidRef}${shipRef} Pagos protegidos con custodia hasta entrega confirmada (DELIVERED) y prueba en video SHA-256${
        question ? `. Respecto a "${question}": confirmado en directo.` : "."
      }`,
      recommendation:
        "Confirma medidas, condición real en cámara y costo de envío antes de cerrar el reloj.",
    };
  }

  if (task === "SELLER_ANALYTICS") {
    const totalListings = Number(payload.totalListings || 0);
    const liveListings = Number(payload.liveListings || 0);
    const activeBidsCount = Number(
      payload.activeBidsCount || payload.bidsCount || 0
    );
    const offersCount = Number(payload.offersCount || 0);
    const avgPriceUsd = Number(payload.avgPriceUsd || 0);
    const topCategory = String(payload.topCategory || "Subasta Live").trim();
    const goal = String(payload.goal || "").trim();

    const recommendedTimerSeconds =
      avgPriceUsd >= 150 ? 60 : avgPriceUsd >= 40 ? 45 : 30;
    const bidRatio =
      totalListings > 0
        ? Math.round((activeBidsCount / totalListings) * 100)
        : 0;

    return {
      source: "heuristic",
      headline: `Diagnóstico de ventas en ${countryCode} (${currency}) · Categoría líder: ${topCategory}`,
      summary: `Tienes ${totalListings} lote(s) (${liveListings} en vivo), ${activeBidsCount} puja(s) activa(s) (~${bidRatio}% de tracción) y ${offersCount} oferta(s) en negociación.${
        goal ? ` Objetivo consultado: "${goal}".` : ""
      }`,
      recommendedTimerSeconds,
      recommendedAntiSniping: true,
      insights: [
        `Usa reloj de ${recommendedTimerSeconds}s con anti-sniping (+10s) para maximizar la puja final en lotes de ${topCategory}.`,
        liveListings === 0
          ? "No tienes lotes marcados para Live: activar al menos 3 lotes encadenados incrementa la retención del chat."
          : `Mantén lotes gancho de bajo precio al inicio del Live y deja los de mayor ticket después del minuto 5.`,
        "Destaca la custodia del pago hasta entrega (DELIVERED) y la prueba de video SHA-256 para aumentar la confianza del comprador.",
      ],
      recommendedActions: [
        "Fija un mensaje anclado en el chat Live con tarifa de envío combinado y tiempo de despacho.",
        "Habilita 'Mejor oferta' con mínimo del 85% en lotes que lleven más de 48h sin pujas.",
        "Responde las consultas rápidas del chat en menos de 15 segundos usando respuestas asistidas por IA.",
      ],
    };
  }

  if (task === "BUYER_ANALYTICS") {
    const watchlistCount = Number(payload.watchlistCount || 0);
    const activeBidsCount = Number(payload.activeBidsCount || 0);
    const purchasesCount = Number(payload.purchasesCount || 0);
    const avgBaseUsd = Number(payload.avgBaseUsd || 0);
    const favoriteCategory = String(payload.favoriteCategory || "Todos").trim();
    const goal = String(payload.goal || "").trim();

    const suggestedBidCapUsd =
      avgBaseUsd > 0 ? Number((avgBaseUsd * 1.15).toFixed(2)) : null;

    return {
      source: "heuristic",
      headline: `Analítica de compra inteligente en ${countryCode} (${currency})`,
      summary: `Sigues ${watchlistCount} favorito(s), participas en ${activeBidsCount} puja(s) y acumulas ${purchasesCount} compra(s) en categoría ${favoriteCategory}.${
        goal ? ` Consulta: "${goal}".` : ""
      }`,
      recommendedMaxBidStrategy: suggestedBidCapUsd
        ? `Define una puja máxima automática cercana a USD ${suggestedBidCapUsd} (convertida a ${currency}) y no superes tu presupuesto + envío.`
        : `Define tu puja máxima incluyendo el envío combinado en ${currency} antes de los últimos 10 segundos del reloj.`,
      insights: [
        "Agrupar varios lotes del mismo vendedor en una sola sesión Live reduce el costo de envío por artículo adicional.",
        "En publicaciones con 'Mejor oferta', iniciar entre 82% y 88% del precio base suele generar contraofertas rápidas.",
        "Verifica siempre el certificado SHA-256 de la subasta ganada y el tracking en 'Mis Compras' antes de cerrar tu evaluación.",
      ],
      recommendedActions: [
        "Usa el filtro por condición y precio máximo local para detectar lotes subvaluados antes del Live.",
        "Pregunta en el chat del Live sobre estado real, accesorios incluidos y fecha exacta de despacho.",
        "Guarda tus lotes objetivo en Favoritos para recibir seguimiento y comparar precios por categoría.",
      ],
    };
  }

  if (task === "ADMIN_RISK_DIGEST") {
    const appsCount = Number(payload.applicationsCount || 0);
    const listingsCount = Number(payload.listingsCount || 0);
    const carriersCount = Number(payload.carriersCount || 0);
    return {
      source: "heuristic",
      advisoryOnly: true,
      riskLevel: appsCount > 0 ? "MODERADO" : "BAJO",
      summary: `Resumen operativo (${countryCode}): ${appsCount} expediente(s) de registro, ${listingsCount} lote(s) y ${carriersCount} courier(s).`,
      recommendation:
        "Revisa primero los expedientes con diferencia de país y guías sin eventos de recolección.",
    };
  }

  const subject = String(payload.subject || "").toLowerCase();
  const body = String(payload.message || "").toLowerCase();
  const combined = `${subject} ${body}`;

  let category = "GENERAL";
  let priority = "MEDIA";
  if (
    combined.includes("paypal") ||
    combined.includes("cobro") ||
    combined.includes("pago")
  ) {
    category = "PAGOS_PAYPAL";
    priority = "ALTA";
  } else if (
    combined.includes("envío") ||
    combined.includes("envio") ||
    combined.includes("courier") ||
    combined.includes("despacho")
  ) {
    category = "LOGISTICA_DESPACHO";
    priority = "MEDIA";
  } else if (
    combined.includes("fraude") ||
    combined.includes("bloqueado") ||
    combined.includes("cuenta")
  ) {
    category = "VALIDACION_ACCESO";
    priority = "ALTA";
  }

  return {
    source: "heuristic",
    category,
    priority,
    draftReply: `Recibimos tu ticket sobre "${payload.subject || "consulta"}" en ${countryCode}. Nuestro equipo está revisando la referencia ${payload.referenceCode || "indicada"} y te responderá a la brevedad.`,
  };
}

function getTaskSchemaHint(task) {
  switch (task) {
    case "SELLER_ANALYTICS":
      return 'Devuelve JSON con: {"headline": string, "summary": string, "recommendedTimerSeconds": number, "recommendedAntiSniping": boolean, "insights": string[], "recommendedActions": string[]}.';
    case "BUYER_ANALYTICS":
      return 'Devuelve JSON con: {"headline": string, "summary": string, "recommendedMaxBidStrategy": string, "insights": string[], "recommendedActions": string[]}.';
    case "LIVE_SELLER_REPLY":
      return 'Devuelve JSON con: {"reply": string, "recommendation": string}. Respuesta breve, cordial y lista para pegar en el chat en vivo.';
    case "LISTING_DRAFT":
      return 'Devuelve JSON con: {"suggestedTitle": string, "suggestedCategory": string, "suggestedCondition": string, "suggestedSpec": string, "suggestedMinOffer": number|null, "shippingTip": string}.';
    case "OFFER_COUNTER":
      return 'Devuelve JSON con: {"suggestedCounterAmount": number, "summary": string, "negotiationTip": string}.';
    case "SUPPORT_TRIAGE":
      return 'Devuelve JSON con: {"category": string, "priority": "ALTA"|"MEDIA"|"BAJA", "draftReply": string}.';
    case "FRAUD_REVIEW":
    case "DISPATCH_TRACKING_AUDIT":
    case "ADMIN_RISK_DIGEST":
      return 'Devuelve JSON con: {"advisoryOnly": true, "riskLevel": "BAJO"|"MODERADO"|"ALTO", "summary": string, "flags": string[], "recommendation": string}.';
    default:
      return "Devuelve un objeto JSON válido y conciso en español.";
  }
}

async function callGeminiJson(task, payload) {
  if (!GEMINI_API_KEY) return null;

  const prompt = [
    "Eres el copiloto operativo de SubastaLatam (plataforma latinoamericana de subastas en vivo, mejor oferta, alquileres, logística y custodia de pagos).",
    "Responde ÚNICAMENTE con un objeto JSON válido en español, sin markdown ni texto fuera del JSON.",
    getTaskSchemaHint(task),
    `Tarea: ${task}`,
    `Contexto: ${JSON.stringify(payload)}`,
  ].join("\n");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      GEMINI_MODEL
    )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const cleaned = String(rawText)
      .trim()
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "");

    const parsed = JSON.parse(cleaned);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return { source: "gemini", ...parsed };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

app.post(
  "/api/ai/assist",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const { task, payload = {} } = req.body || {};
      const allowedTasks = [
        "LISTING_DRAFT",
        "OFFER_COUNTER",
        "FRAUD_REVIEW",
        "DISPATCH_TRACKING_AUDIT",
        "SUPPORT_TRIAGE",
        "LIVE_SELLER_REPLY",
        "ADMIN_RISK_DIGEST",
        "SELLER_ANALYTICS",
        "BUYER_ANALYTICS",
      ];

      if (!allowedTasks.includes(task)) {
        return res.status(400).json({
          error: `Tarea IA no soportada. Usa una de: ${allowedTasks.join(", ")}.`,
        });
      }

      if (task === "FRAUD_REVIEW" || task === "ADMIN_RISK_DIGEST") {
        if (!isAdminUser(req.currentUser)) {
          return res.status(403).json({
            error:
              "El resumen antifraude/administrativo con IA está restringido al administrador.",
          });
        }
      }

      const geminiResult = await callGeminiJson(task, payload);
      const result = geminiResult || buildHeuristicAiResult(task, payload);

      if (
        task === "FRAUD_REVIEW" ||
        task === "DISPATCH_TRACKING_AUDIT" ||
        task === "ADMIN_RISK_DIGEST"
      ) {
        result.advisoryOnly = true;
      }

      await writeLog({
        eventType: `IA_${task}`,
        actor: req.currentUser.email,
        countryCode: String(
          payload.countryCode || req.currentUser.country_code || "GT"
        ).toUpperCase(),
        detail: `Asistencia IA (${result.source}) ejecutada para ${task}.`,
      });

      res.json({ task, result });
    } catch (err) {
      res
        .status(500)
        .json({ error: `Error en asistencia IA: ${err.message}` });
    }
  }
);

// Webhook de transportistas (usa x-carrier-api-key) y consulta por guía
app.use(trackingRouter);

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, service: "subastalatam-api", timestamp: new Date().toISOString() });
});

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({
      ok: true,
      service: "subastalatam-api",
      realtime: "socket.io",
      securityHardening: true,
      affiliatesEnabled: true,
      feedbackEnabled: true,
      usMiamiShippingEnabled: true,
      supportTicketsEnabled: true,
      communicationsAuditEnabled: true,
      authMode: ALLOW_LEGACY_HEADER_AUTH ? "jwt+legacy" : "jwt-strict",
      aiConfigured: Boolean(GEMINI_API_KEY),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ==========================================
// COMUNICACIONES (CHAT ROOMS + CORREOS) Y AUDITORÍA ADMIN
// ==========================================
app.post("/api/chat/rooms/open", loadUserContext, async (req, res) => {
  try {
    const roomType = String(req.body?.roomType || "SUPPORT_ROOM").toUpperCase();
    const referenceCode = String(req.body?.referenceCode || "").trim();
    const listingId = req.body?.listingId ? parsePositiveInt(req.body.listingId) : null;
    const orderId = req.body?.orderId ? parsePositiveInt(req.body.orderId) : null;
    const countryCode = String(
      req.body?.countryCode || req.currentUser.country_code || "GT"
    ).toUpperCase();

    if (!["LIVE_ROOM", "ORDER_ROOM", "SUPPORT_ROOM"].includes(roomType)) {
      return res.status(400).json({ error: "roomType inválido." });
    }
    if (!referenceCode) {
      return res.status(400).json({ error: "referenceCode es obligatorio." });
    }

    const existing = await pool.query(
      `SELECT * FROM public.chat_rooms
       WHERE room_type = $1 AND reference_code = $2
       ORDER BY id DESC LIMIT 1`,
      [roomType, referenceCode]
    );
    if (existing.rows.length > 0) {
      return res.json({ ok: true, room: existing.rows[0] });
    }

    const { rows } = await pool.query(
      `INSERT INTO public.chat_rooms
         (room_type, reference_code, listing_id, order_id, country_code, created_by_user_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [roomType, referenceCode, listingId, orderId, countryCode, req.currentUser.id]
    );

    res.status(201).json({ ok: true, room: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/chat/rooms/:roomId/messages", loadUserContext, async (req, res) => {
  try {
    const roomId = parsePositiveInt(req.params.roomId);
    const body = String(req.body?.body || "").trim();
    const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];

    if (!roomId) {
      return res.status(400).json({ error: "roomId inválido." });
    }
    if (!body) {
      return res.status(400).json({ error: "El mensaje no puede estar vacío." });
    }

    const roomRes = await pool.query(
      "SELECT * FROM public.chat_rooms WHERE id = $1 LIMIT 1",
      [roomId]
    );
    if (roomRes.rowCount === 0) {
      return res.status(404).json({ error: "Sala no encontrada." });
    }

    const senderRole = isAdminUser(req.currentUser)
      ? "ADMIN"
      : String(req.currentUser.role_type || "BUYER").toUpperCase();
    const hash = sha256Hex(`${roomId}|${req.currentUser.email}|${Date.now()}|${body}`);

    const { rows } = await pool.query(
      `INSERT INTO public.chat_messages
         (room_id, sender_user_id, sender_email, sender_role, body, attachments_json, message_hash_sha256)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       RETURNING *`,
      [
        roomId,
        req.currentUser.id,
        req.currentUser.email,
        senderRole,
        body.slice(0, 4000),
        JSON.stringify(attachments.slice(0, 5)),
        hash,
      ]
    );

    const message = rows[0];
    req.app?.get("io")?.to(`chat_room_${roomId}`).emit("chat:message", message);

    res.status(201).json({ ok: true, message });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/chat/rooms/:roomId/messages", loadUserContext, async (req, res) => {
  try {
    const roomId = parsePositiveInt(req.params.roomId);
    if (!roomId) {
      return res.status(400).json({ error: "roomId inválido." });
    }

    const roomRes = await pool.query(
      "SELECT * FROM public.chat_rooms WHERE id = $1 LIMIT 1",
      [roomId]
    );
    if (roomRes.rowCount === 0) {
      return res.status(404).json({ error: "Sala no encontrada." });
    }

    const isAdmin = isAdminUser(req.currentUser);
    if (!isAdmin) {
      const part = await pool.query(
        `SELECT 1 FROM public.chat_messages
         WHERE room_id = $1 AND sender_user_id = $2 LIMIT 1`,
        [roomId, req.currentUser.id]
      );
      const room = roomRes.rows[0];
      if (part.rowCount === 0 && Number(room.created_by_user_id) !== Number(req.currentUser.id)) {
        return res.status(403).json({ error: "Sin acceso a esta conversación." });
      }
    }

    const { rows } = await pool.query(
      `SELECT * FROM public.chat_messages
       WHERE room_id = $1 ORDER BY created_at ASC, id ASC LIMIT 300`,
      [roomId]
    );
    res.json({ room: roomRes.rows[0], messages: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/support/emails/send", loadUserContext, async (req, res) => {
  try {
    const toEmail = String(req.body?.toEmail || "soporte@subastalatam.com")
      .trim()
      .toLowerCase();
    const subject = String(req.body?.subject || "").trim();
    const bodyText = String(req.body?.bodyText || "").trim();
    const referenceCode = String(req.body?.referenceCode || "").trim() || null;

    if (!subject || !bodyText) {
      return res.status(400).json({ error: "Asunto y mensaje son obligatorios." });
    }

    const messageId = `msg_${crypto.randomBytes(8).toString("hex")}`;
    const { rows } = await pool.query(
      `INSERT INTO public.support_emails_log
         (direction, reference_code, user_id, from_email, to_email, subject, body_text, provider, provider_message_id, status)
       VALUES ('OUTBOUND', $1, $2, $3, $4, $5, $6, 'AUDIT_LOG', $7, 'RECORDED')
       RETURNING *`,
      [
        referenceCode,
        req.currentUser.id,
        req.currentUser.email,
        toEmail,
        subject.slice(0, 240),
        bodyText.slice(0, 8000),
        messageId,
      ]
    );

    await writeLog({
      eventType: "SOPORTE_EMAIL_GRABADO",
      actor: req.currentUser.email,
      countryCode: req.currentUser.country_code || "GT",
      detail: `Correo ${messageId} (${subject}) ref=${referenceCode || "N/A"}.`,
    });

    res.status(201).json({ ok: true, emailLog: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get(
  "/api/admin/communications/audit",
  loadUserContext,
  requireAdmin,
  async (req, res) => {
    try {
      const q = String(req.query?.q || "").trim().toLowerCase();
      const channel = String(req.query?.channel || "ALL").toUpperCase();
      const format = String(req.query?.format || "json").toLowerCase();

      const chatsRes =
        channel === "EMAIL"
          ? { rows: [] }
          : await pool.query(
              `SELECT m.id, 'CHAT' AS channel, r.room_type, r.reference_code,
                      m.sender_email AS actor, m.sender_role AS role,
                      m.body AS content, m.message_hash_sha256 AS integrity_ref,
                      m.created_at
               FROM public.chat_messages m
               JOIN public.chat_rooms r ON r.id = m.room_id
               ORDER BY m.created_at DESC LIMIT 300`
            );

      const emailsRes =
        channel === "CHAT"
          ? { rows: [] }
          : await pool.query(
              `SELECT id, 'EMAIL' AS channel, direction AS room_type, reference_code,
                      from_email AS actor, status AS role,
                      (subject || ' — ' || body_text) AS content,
                      provider_message_id AS integrity_ref, created_at
               FROM public.support_emails_log
               ORDER BY created_at DESC LIMIT 300`
            );

      let items = [...chatsRes.rows, ...emailsRes.rows].sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at)
      );

      if (q) {
        items = items.filter(
          (it) =>
            String(it.reference_code || "").toLowerCase().includes(q) ||
            String(it.actor || "").toLowerCase().includes(q) ||
            String(it.content || "").toLowerCase().includes(q)
        );
      }

      if (format === "csv") {
        const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const csv = [
          "id,channel,room_type,reference_code,actor,role,integrity_ref,created_at,content",
          ...items.map((i) =>
            [
              i.id,
              i.channel,
              i.room_type,
              i.reference_code,
              i.actor,
              i.role,
              i.integrity_ref,
              i.created_at,
              i.content,
            ]
              .map(esc)
              .join(",")
          ),
        ].join("\r\n");
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="comunicaciones-audit.csv"'
        );
        return res.send(`\uFEFF${csv}`);
      }

      res.json({ total: items.length, items });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Registro auditable de consentimientos legales (LegalTermsGate)
app.post("/api/legal/consents", async (req, res) => {
  try {
    const {
      clauseVersion,
      countryCode = "GT",
      role = "BUYER",
      operationType = "AUCTION_PURCHASE",
      planId = "CATALOG_FREE",
      categoryId = "LIVE_AUCTION",
      acceptedAtUtc = new Date().toISOString(),
      snapshot = {},
      email = "",
    } = req.body || {};

    if (!clauseVersion || !operationType) {
      return res.status(400).json({
        error: "clauseVersion y operationType son obligatorios.",
      });
    }

    const user = await resolveUser(req).catch(() => null);
    const actorEmail = (user?.email || email || "anonymous@subastalatam")
      .toString()
      .trim()
      .toLowerCase();
    const cleanCountry = String(countryCode || "GT").trim().toUpperCase();
    const ipAddress = getClientIp(req);
    const userAgent = String(req.headers["user-agent"] || "").slice(0, 300);

    const consentHash = sha256Hex(
      JSON.stringify({
        actorEmail,
        clauseVersion,
        countryCode: cleanCountry,
        role,
        operationType,
        planId,
        categoryId,
        acceptedAtUtc,
        snapshot,
      })
    );

    let savedRow = null;
    let persistedInTable = false;

    try {
      const { rows } = await pool.query(
        `INSERT INTO public.legal_consents (
           user_id, actor_email, clause_version, country_code,
           role, operation_type, plan_id, category_id,
           financial_snapshot, consent_hash_sha256,
           ip_address, user_agent, accepted_at_utc
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13::timestamptz)
         RETURNING *`,
        [
          user?.id || null,
          actorEmail,
          String(clauseVersion),
          cleanCountry,
          String(role).toUpperCase(),
          String(operationType).toUpperCase(),
          String(planId).toUpperCase(),
          String(categoryId).toUpperCase(),
          JSON.stringify(snapshot || {}),
          consentHash,
          ipAddress,
          userAgent,
          acceptedAtUtc,
        ]
      );
      savedRow = rows[0] || null;
      persistedInTable = true;
    } catch (dbErr) {
      if (dbErr.code !== "42P01") {
        throw dbErr;
      }
    }

    await writeLog({
      eventType: "CONSENTIMIENTO_LEGAL",
      actor: actorEmail,
      countryCode: cleanCountry,
      detail: `Versión ${clauseVersion} · ${role} · ${operationType} · Plan ${planId} · Categoría ${categoryId} · Hash ${consentHash.slice(0, 16)} · IP ${ipAddress || "N/D"}`,
    });

    res.status(201).json({
      ok: true,
      consentHash,
      persistedInTable,
      consent: savedRow,
    });
  } catch (err) {
    res.status(500).json({
      error: `Error registrando consentimiento legal: ${err.message}`,
    });
  }
});

app.get("/api/legal/consents", loadUserContext, async (req, res) => {
  try {
    const isAdmin = isAdminUser(req.currentUser);

    try {
      const { rows } = isAdmin
        ? await pool.query(
            `SELECT * FROM public.legal_consents ORDER BY accepted_at_utc DESC LIMIT 100`
          )
        : await pool.query(
            `SELECT * FROM public.legal_consents
             WHERE user_id = $1 OR LOWER(actor_email) = LOWER($2)
             ORDER BY accepted_at_utc DESC LIMIT 100`,
            [req.currentUser.id, req.currentUser.email]
          );
      return res.json({ consents: rows, source: "legal_consents" });
    } catch (dbErr) {
      if (dbErr.code !== "42P01") throw dbErr;
      const { rows } = isAdmin
        ? await pool.query(
            `SELECT * FROM audit_logs
             WHERE event_type = 'CONSENTIMIENTO_LEGAL'
             ORDER BY id DESC LIMIT 100`
          )
        : await pool.query(
            `SELECT * FROM audit_logs
             WHERE event_type = 'CONSENTIMIENTO_LEGAL' AND LOWER(actor) = LOWER($1)
             ORDER BY id DESC LIMIT 100`,
            [req.currentUser.email]
          );
      return res.json({ consents: rows, source: "audit_logs" });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Estado de acceso y permisos del usuario autenticado (protegido por JWT)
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
      isAdmin: isAdminUser(user),
      user: sanitizeUser(user),
      latestApplication: apps[0] || null,
      paymentMethods: methods,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Solicitud de registro/actualización de expediente antifraude
app.post("/api/onboarding/apply", async (req, res) => {
  try {
    const {
      email,
      password,
      fullNameOrBusiness,
      roleType = "BUYER",
      countryCode = "GT",
      taxOrNationalId,
      phoneNumber,
      addressLine,
      evidenceUrl,
      legalConsent = null,
      referralCode = "",
      utmSource = "",
      utmMedium = "",
      utmCampaign = "",
      privacyOptIn = true,
      marketingOptIn = false,
    } = req.body || {};

    if (!email || !fullNameOrBusiness || !countryCode || !taxOrNationalId) {
      return res.status(400).json({
        error:
          "Completa correo, nombre/negocio, país e identificación/NIT/DPI/RUC para validar.",
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const authUser = await resolveUser(req);
    const { rows: existingUsers } = await pool.query(
      "SELECT * FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
      [cleanEmail]
    );

    if (
      existingUsers.length > 0 &&
      (!authUser ||
        (authUser.id !== existingUsers[0].id && !isAdminUser(authUser)))
    ) {
      return res.status(409).json({
        error:
          "Este correo ya está registrado. Inicia sesión con tu contraseña para actualizar tu expediente o solicitar rol.",
      });
    }

    if (
      existingUsers.length === 0 &&
      (!password || String(password).length < 8)
    ) {
      return res.status(400).json({
        error:
          "Crea una contraseña de al menos 8 caracteres para registrar tu cuenta segura.",
      });
    }

    const declaredCountry = String(countryCode).trim().toUpperCase();
    const detectedCountry = detectCountryFromRequest(req);
    const ipAddress = getClientIp(req);

    const fraudFlags = [];
    let fraudRiskScore = 0;

    if (detectedCountry && detectedCountry !== declaredCountry) {
      fraudFlags.push(
        `COUNTRY_MISMATCH: declarado=${declaredCountry}, detectado=${detectedCountry}`
      );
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

    const allowedRoles = [
      "BUYER",
      "SELLER_BASIC",
      "SELLER_LIVE_PRO",
      "LOGISTICS_PROVIDER",
    ];
    const safeRole = allowedRoles.includes(String(roleType).toUpperCase())
      ? String(roleType).toUpperCase()
      : "BUYER";

    const subscriptionRequired = [
      "SELLER_BASIC",
      "SELLER_LIVE_PRO",
      "LOGISTICS_PROVIDER",
    ].includes(safeRole);
    const hasMismatch = Boolean(
      detectedCountry && detectedCountry !== declaredCountry
    );
    const newPasswordHash =
      existingUsers.length === 0 && password
        ? await hashPassword(password)
        : null;

    const { rows: userRows } = await pool.query(
      `INSERT INTO public.users (
         email, full_name, country_code, role, role_type,
         account_status, declared_country_code, detected_country_code,
         country_verified, security_hold,
         can_enter_platform, can_interact, can_buy, can_sell, can_broadcast_live, can_transport,
         password_hash, password_updated_at, updated_at
       )
       VALUES (
         $1::text, $2::text, $3::text, $4::text, $4::text,
         'PENDING_ADMIN_REVIEW', $3::text, $5::text,
         false, $6::boolean,
         false, false, false, false, false, false,
         $7::text, CASE WHEN $7::text IS NOT NULL THEN now() ELSE NULL END, now()
       )
       ON CONFLICT (email) DO UPDATE SET
         full_name = EXCLUDED.full_name,
         country_code = EXCLUDED.country_code,
         role = CASE WHEN public.users.role_type = 'ADMIN' THEN 'ADMIN' ELSE EXCLUDED.role END,
         role_type = CASE WHEN public.users.role_type = 'ADMIN' THEN 'ADMIN' ELSE EXCLUDED.role_type END,
         account_status = CASE WHEN public.users.role_type = 'ADMIN' THEN public.users.account_status ELSE 'PENDING_ADMIN_REVIEW' END,
         declared_country_code = EXCLUDED.declared_country_code,
         detected_country_code = COALESCE(EXCLUDED.detected_country_code, public.users.detected_country_code),
         country_verified = CASE WHEN public.users.role_type = 'ADMIN' THEN true ELSE false END,
         security_hold = CASE WHEN public.users.role_type = 'ADMIN' THEN false ELSE EXCLUDED.security_hold END,
         can_enter_platform = CASE WHEN public.users.role_type = 'ADMIN' THEN true ELSE false END,
         can_interact = CASE WHEN public.users.role_type = 'ADMIN' THEN true ELSE false END,
         can_buy = CASE WHEN public.users.role_type = 'ADMIN' THEN true ELSE false END,
         can_sell = CASE WHEN public.users.role_type = 'ADMIN' THEN true ELSE false END,
         can_broadcast_live = CASE WHEN public.users.role_type = 'ADMIN' THEN true ELSE false END,
         can_transport = CASE WHEN public.users.role_type = 'ADMIN' THEN true ELSE false END,
         updated_at = now()
       RETURNING *`,
      [
        cleanEmail,
        String(fullNameOrBusiness).trim(),
        declaredCountry,
        safeRole,
        detectedCountry ?? null,
        Boolean(hasMismatch),
        newPasswordHash ?? null,
      ]
    );

    const user = userRows[0];

    await attachReferralOnRegistration(pool, {
      userId: user.id,
      referralCode,
      utmSource,
      utmMedium,
      utmCampaign,
      privacyOptIn: privacyOptIn !== false,
      marketingOptIn: Boolean(marketingOptIn),
      userEmail: cleanEmail,
      countryCode: declaredCountry,
    });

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
        safeRole,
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

    const aiEval = await evaluateOnboardingOptionB({
      pool,
      user,
      application: appRows[0],
      callGeminiJson,
      writeLog,
      legalConsent,
    });
    const finalUser = aiEval.user || user;
    const finalApplication = aiEval.application || appRows[0];
    const token =
      existingUsers.length === 0 ? signAuthJwt(finalUser) : undefined;

    await writeLog({
      eventType: "SOLICITUD_REGISTRO_ANTIFRAUDE",
      actor: cleanEmail,
      countryCode: declaredCountry,
      detail: `Rol ${safeRole} evaluado por IA (riesgo=${aiEval.riskScore}, decisión=${aiEval.decision}, legal=${legalConsent?.clauseVersion || "N/D"}, ref=${referralCode || "directo"}).`,
    });

    res.status(201).json({
      message:
        aiEval.decision === "AUTO_APPROVED"
          ? "Registro de comprador aprobado automáticamente por validación IA (Opción B)."
          : "Registro enviado y pre-auditado por IA. Queda pendiente de validación administrativa.",
      ...(token ? { token, expiresInSeconds: JWT_TTL_SECONDS } : {}),
      application: finalApplication,
      user: sanitizeUser(finalUser),
      aiValidation: aiEval.report,
    });
  } catch (err) {
    res
      .status(500)
      .json({ error: `Error en registro antifraude: ${err.message}` });
  }
});

// Panel Admin: listar solicitudes de incorporación
app.get(
  "/api/admin/onboarding",
  loadUserContext,
  requireAdmin,
  async (_req, res) => {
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
  }
);

// Panel Admin: aprobar, rechazar o suspender un expediente
app.post(
  "/api/admin/onboarding/:id/decision",
  loadUserContext,
  requireAdmin,
  async (req, res) => {
    try {
      const appId = parsePositiveInt(req.params.id);
      if (!appId) {
        return res.status(400).json({ error: "ID de solicitud inválido." });
      }
      const {
        decision,
        adminNotes = "",
        forceCountryOverride = false,
      } = req.body || {};

      if (!["APPROVED", "REJECTED", "SUSPENDED"].includes(decision)) {
        return res.status(400).json({
          error: "Decisión inválida. Usa APPROVED, REJECTED o SUSPENDED.",
        });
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
          application.detected_country_code !==
            application.declared_country_code;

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
        user: sanitizeUser(updatedUsers[0]),
      });
    } catch (err) {
      res.status(500).json({
        error: `Error en decisión administrativa: ${err.message}`,
      });
    }
  }
);

// Panel Admin: listar API keys de transportistas
app.get(
  "/api/admin/carriers",
  loadUserContext,
  requireAdmin,
  async (_req, res) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, carrier_name, country_code, provider_user_id, key_prefix,
                service_leg, miami_hub_address, supported_destinations, rate_per_lb_usd, website_url,
                (webhook_secret IS NOT NULL) AS has_webhook_secret,
                status, created_at, last_used_at
         FROM public.carrier_api_keys
         ORDER BY created_at DESC`
      );
      res.json({ carriers: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Panel Admin: generar API key y secreto HMAC de webhook para un transportista (SOLO EMPRESAS LEGALMENTE CONSTITUIDAS)
app.post(
  "/api/admin/carriers",
  loadUserContext,
  requireAdmin,
  async (req, res) => {
    try {
      const {
        carrierName,
        countryCode = "GT",
        providerUserId = null,
        withWebhookSecret = true,
        entityType = "COMPANY",
        taxId = "",
        yearsExperience = 0,
        corporateEmail = "",
      } = req.body || {};

      if (String(entityType || "").toUpperCase() !== "COMPANY" && String(entityType || "").toUpperCase() !== "LEGAL_ENTITY") {
        return res.status(403).json({
          code: "COMPANY_ONLY_API",
          error: "El acceso a la API de logística y aduanas está restringido exclusivamente a empresas legalmente constituidas. No se autorizan personas individuales.",
        });
      }

      const cleanName = String(carrierName || "").trim();
      if (!cleanName) {
        return res.status(400).json({ error: "carrierName es obligatorio." });
      }

      const cleanTaxId = String(taxId || "").trim();
      const expYears = Number(yearsExperience) || 0;
      const cleanCorpEmail = String(corporateEmail || "").trim().toLowerCase();
      if (cleanTaxId.length < 4) {
        return res.status(400).json({
          code: "TAX_ID_REQUIRED",
          error: "Debes registrar el número fiscal/tributario de la empresa (EIN, USDOT, MC, RTU o equivalente).",
        });
      }
      if (expYears < 1) {
        return res.status(400).json({
          code: "EXPERIENCE_REQUIRED",
          error: "La empresa debe acreditar al menos 1 año de experiencia comprobada en transporte, carga o agenciamiento aduanal.",
        });
      }

      const cleanCountry = String(countryCode || "GT").trim().toUpperCase();
      const apiKey = generateSecretToken("sl_car_", 24);
      const keyPrefix = apiKey.slice(0, 12);
      const keyHash = sha256Hex(apiKey);
      const webhookSecret = withWebhookSecret
        ? generateSecretToken("whsec_", 24)
        : null;

      const { rows } = await pool.query(
        `INSERT INTO public.carrier_api_keys (
           carrier_name, country_code, provider_user_id,
           key_prefix, key_hash_sha256, webhook_secret, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE')
         RETURNING id, carrier_name, country_code, provider_user_id, key_prefix, status, created_at`,
        [
          cleanName,
          cleanCountry,
          providerUserId ? Number(providerUserId) : null,
          keyPrefix,
          keyHash,
          webhookSecret,
        ]
      );

      await writeLog({
        eventType: "ADMIN_CARRIER_KEY_CREATED",
        actor: req.currentUser.email,
        countryCode: cleanCountry,
        detail: `API key ${keyPrefix}... creada para transportista ${cleanName}.`,
      });

      res.status(201).json({
        warning: "Guarda apiKey y webhookSecret ahora; no volverán a mostrarse.",
        carrier: rows[0],
        credentials: {
          apiKey,
          webhookSecret,
        },
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Panel Admin: revocar API key de un transportista
app.patch(
  "/api/admin/carriers/:id/revoke",
  loadUserContext,
  requireAdmin,
  async (req, res) => {
    try {
      const carrierId = parsePositiveInt(req.params.id);
      if (!carrierId) {
        return res.status(400).json({ error: "ID de transportista inválido." });
      }

      const { rows } = await pool.query(
        `UPDATE public.carrier_api_keys
         SET status = 'REVOKED'
         WHERE id = $1
         RETURNING id, carrier_name, country_code, key_prefix, status, last_used_at`,
        [carrierId]
      );

      if (rows.length === 0) {
        return res.status(404).json({ error: "Transportista no encontrado." });
      }

      await writeLog({
        eventType: "ADMIN_CARRIER_KEY_REVOKED",
        actor: req.currentUser.email,
        countryCode: rows[0].country_code,
        detail: `API key ${rows[0].key_prefix}... (${rows[0].carrier_name}) revocada.`,
      });

      res.json({ carrier: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);


// ==========================================
// VINCULACIÓN AUTOMÁTICA DE PAYPAL (SIN TOKEN MANUAL)
// ==========================================
app.post(
  "/api/payment-methods/paypal/setup",
  loadUserContext,
  requireCanBuy,
  async (req, res) => {
    try {
      const accessToken = await getPayPalAccessToken();
      const frontendUrl =
        allowedOrigins[0] && allowedOrigins[0] !== "*"
          ? allowedOrigins[0]
          : "https://subastalatam.onrender.com";

      const returnUrl = `${frontendUrl}?paypal_vault_return=1`;
      const cancelUrl = `${frontendUrl}?paypal_vault_cancel=1`;

      // PayPal Payment Method Tokens API v3 (Setup Token)
      const ppRes = await fetch(`${PAYPAL_API_BASE}/v3/vault/setup-tokens`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          payment_source: {
            paypal: {
              description: "Autorización de cobros automáticos en SubastaLatam Live",
              usage_type: "MERCHANT",
              customer_type: "CONSUMER",
              experience_context: {
                brand_name: "SubastaLatam",
                locale: "es-GT",
                return_url: returnUrl,
                cancel_url: cancelUrl,
                shipping_preference: "NO_SHIPPING",
              },
            },
          },
        }),
      });

      if (!ppRes.ok) {
        const errText = await ppRes.text();
        console.error("[PAYPAL_VAULT_SETUP_ERR]", ppRes.status, errText);
        return res.status(ppRes.status === 403 ? 403 : 502).json({
          code: "PAYPAL_VAULT_NOT_ENABLED",
          error: `PayPal no permitió iniciar la vinculación (${ppRes.status}). Verifica que tu app tenga habilitado Vault/Save PayPal.`,
          details: errText,
        });
      }

      const setupData = await ppRes.json();
      const approveLink = (setupData.links || []).find(
        (l) => l.rel === "approve" || l.rel === "payer-action"
      )?.href;

      if (!approveLink) {
        return res.status(502).json({
          error: "PayPal no devolvió el enlace de aprobación.",
        });
      }

      return res.json({
        ok: true,
        setupTokenId: setupData.id,
        approveUrl: approveLink,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
);

app.post(
  "/api/payment-methods/paypal/confirm",
  loadUserContext,
  requireCanBuy,
  async (req, res) => {
    try {
      const setupTokenId = String(req.body?.setupTokenId || "").trim();
      if (!setupTokenId) {
        return res.status(400).json({ error: "Falta setupTokenId de PayPal." });
      }

      const accessToken = await getPayPalAccessToken();
      const ppRes = await fetch(`${PAYPAL_API_BASE}/v3/vault/payment-tokens`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          payment_source: {
            token: {
              id: setupTokenId,
              type: "SETUP_TOKEN",
            },
          },
        }),
      });

      if (!ppRes.ok) {
        const errText = await ppRes.text();
        return res.status(502).json({
          error: `PayPal no confirmó la autorización (${ppRes.status}).`,
          details: errText,
        });
      }

      const tokenData = await ppRes.json();
      const paymentTokenId = tokenData.id;
      const payerEmail =
        tokenData.payment_source?.paypal?.email_address ||
        req.currentUser.email ||
        "PayPal";
      const countryRef = (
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
         VALUES ($1, 'PAYPAL', $2, $3, $4, true, 'ACTIVE')
         RETURNING id, user_id, provider, billing_country_code, label, is_default, status, created_at`,
        [
          req.currentUser.id,
          paymentTokenId,
          countryRef,
          `PayPal (${payerEmail})`,
        ]
      );

      await writeLog({
        eventType: "PAYPAL_VAULT_VINCULADO",
        actor: req.currentUser.email,
        countryCode: countryRef,
        detail: `PayPal conectado automáticamente (${payerEmail}) para cobros en Live.`,
      });

      return res.status(201).json({
        ok: true,
        paymentMethod: rows[0],
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
);


// ==========================================
// VINCULACIÓN DE TARJETA TOKENIZADA (SIN PAN NI CVV EN SERVIDOR)
// ==========================================
app.post(
  "/api/payment-methods/card/tokenize",
  loadUserContext,
  requireCanBuy,
  async (req, res) => {
    try {
      const {
        provider = "CARD",
        gateway = "RECURRENTE_VAULT",
        tokenReference = "",
        paymentTokenId = "",
        cardBrand = "CARD",
        last4 = "",
        expMonth = "",
        expYear = "",
        billingCountryCode = "",
      } = req.body || {};

      const rawToken = String(tokenReference || paymentTokenId || "").trim();
      const cleanLast4 = String(last4 || "").replace(/\D/g, "").slice(-4);

      if (rawToken.length < 6) {
        return res.status(400).json({
          error:
            "Token de pasarela inválido o faltante. La tarjeta debe tokenizarse en la pasarela antes de guardarse.",
        });
      }
      if (cleanLast4.length !== 4) {
        return res.status(400).json({
          error: "Indica los últimos 4 dígitos de la tarjeta tokenizada.",
        });
      }

      const brandClean = String(cardBrand || "CARD")
        .trim()
        .toUpperCase()
        .slice(0, 20);
      const gatewayClean = String(gateway || "RECURRENTE_VAULT")
        .trim()
        .toUpperCase()
        .slice(0, 32);
      const countryRef = (
        billingCountryCode ||
        req.currentUser.declared_country_code ||
        req.currentUser.country_code ||
        "GT"
      )
        .trim()
        .toUpperCase();

      const expiryLabel =
        expMonth && expYear ? ` · vence ${expMonth}/${expYear}` : "";
      const label = `${brandClean} •••• ${cleanLast4}${expiryLabel} (${gatewayClean})`;
      const safeRef = `tok_${gatewayClean.toLowerCase()}_${sha256Hex(rawToken).slice(0, 24)}`;

      // Parche: deduplicación por (user_id, provider_reference) antes de insertar
      const { rows: dupCard } = await pool.query(
        `SELECT id, user_id, provider, billing_country_code, label, is_default, status, created_at
         FROM public.buyer_payment_methods
         WHERE user_id = $1 AND provider_reference = $2 AND status = 'ACTIVE'
         LIMIT 1`,
        [req.currentUser.id, safeRef]
      );
      if (dupCard.length > 0) {
        return res.status(200).json({
          ok: true,
          paymentMethod: dupCard[0],
          deduplicated: true,
        });
      }

      await pool.query(
        "UPDATE public.buyer_payment_methods SET is_default = false WHERE user_id = $1",
        [req.currentUser.id]
      );

      const { rows } = await pool.query(
        `INSERT INTO public.buyer_payment_methods (
           user_id, provider, provider_reference, billing_country_code, label, is_default, status
         )
         VALUES ($1, 'CARD', $2, $3, $4, true, 'ACTIVE')
         RETURNING id, user_id, provider, billing_country_code, label, is_default, status, created_at`,
        [req.currentUser.id, safeRef, countryRef, label]
      );

      await writeLog({
        eventType: "TARJETA_TOKENIZADA_VINCULADA",
        actor: req.currentUser.email,
        countryCode: countryRef,
        detail: `Tarjeta tokenizada (${brandClean} •••• ${cleanLast4}) guardada vía ${gatewayClean} para cobros en Live.`,
      });

      return res.status(201).json({
        ok: true,
        paymentMethod: rows[0],
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
);

// Registrar método de pago autorizado/guardado (tarjeta o PayPal) para cobro automático en el Live
app.post(
  "/api/payment-methods",
  loadUserContext,
  requireCanBuy,
  async (req, res) => {
    try {
      const {
        provider = "PAYPAL",
        providerReference,
        billingCountryCode,
        label = "",
      } = req.body || {};

      if (!providerReference || String(providerReference).trim().length < 4) {
        return res.status(400).json({
          error:
            "Proporciona una referencia/token de autorización válida emitida por la pasarela.",
        });
      }

      const cleanProvider =
        String(provider).toUpperCase() === "CARD" ? "CARD" : "PAYPAL";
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
  }
);

// Catálogo con filtros por categoría, modalidad, condición, precio y búsqueda
app.get("/api/listings", async (req, res) => {
  try {
    const { country, category, format, condition, minPrice, maxPrice, q } =
      req.query;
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
    if (
      minPrice !== undefined &&
      minPrice !== "" &&
      Number.isFinite(Number(minPrice))
    ) {
      params.push(Number(minPrice));
      conditions.push(`price >= $${params.length}`);
    }
    if (
      maxPrice !== undefined &&
      maxPrice !== "" &&
      Number.isFinite(Number(maxPrice))
    ) {
      params.push(Number(maxPrice));
      conditions.push(`price <= $${params.length}`);
    }
    if (q) {
      params.push(`%${String(q).trim()}%`);
      conditions.push(
        `(title ILIKE $${params.length} OR description ILIKE $${params.length})`
      );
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

// Configurar parámetros de subasta en vivo para un producto
app.patch(
  "/api/listings/:id/live-config",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const listingId = parsePositiveInt(req.params.id);
      if (!listingId) {
        return res.status(400).json({ error: "ID de lote inválido." });
      }
      const {
        itemCode,
        title,
        categorySlug,
        description,
        startingBid,
        shippingAmount = 0,
        promoLabel,
      } = req.body || {};

      const { rows: existing } = await pool.query(
        "SELECT * FROM public.listings WHERE id = $1",
        [listingId]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: "Producto no encontrado." });
      }

      const item = existing[0];
      if (
        req.currentUser.id !== item.seller_user_id &&
        !isAdminUser(req.currentUser)
      ) {
        return res.status(403).json({
          error:
            "Solo el vendedor dueño del lote o el administrador puede configurar este Live.",
        });
      }

      if (item.auction_locked && item.auction_ends_at) {
        return res.status(403).json({
          code: "AUCTION_IMMUTABLE",
          error:
            "Este producto tiene una subasta Marketplace en curso e inalterable. Solo puede detenerse eliminando el producto.",
        });
      }

      const startNum =
        startingBid !== undefined ? Number(startingBid) : Number(item.price);
      const shipNum =
        shippingAmount !== undefined
          ? Number(shippingAmount)
          : Number(item.shipping_amount || 0);

      if (
        !Number.isFinite(startNum) ||
        startNum < 0 ||
        !Number.isFinite(shipNum) ||
        shipNum < 0
      ) {
        return res.status(400).json({
          error: "startingBid y shippingAmount deben ser números válidos.",
        });
      }

      const { rows } = await pool.query(
        `UPDATE public.listings
         SET item_code = COALESCE($1, item_code),
             title = COALESCE($2, title),
             category_slug = COALESCE($3, category_slug),
             description = COALESCE($4, description),
             starting_bid = $5,
             reserve_or_min_bid = $5,
             price = $5,
             shipping_amount = $6,
             promo_label = COALESCE($7, promo_label),
             is_live_auction = true
         WHERE id = $8
         RETURNING *`,
        [
          itemCode ? String(itemCode).trim() : null,
          title ? String(title).trim() : null,
          categorySlug ? String(categorySlug).trim() : null,
          description !== undefined ? String(description).trim() : null,
          startNum,
          shipNum,
          promoLabel !== undefined ? String(promoLabel).trim() : null,
          listingId,
        ]
      );

      res.json({
        message: "Configuración de subasta Live actualizada.",
        listing: rows[0],
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Cerrar subasta en vivo y marcar WON para el comprador ganador
app.post(
  "/api/live/declare-winner",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const { listingId, winnerUserId, winningBid } = req.body || {};
      const parsedListingId = parsePositiveInt(listingId);
      const parsedWinnerId = parsePositiveInt(winnerUserId);

      if (!parsedListingId) {
        return res.status(400).json({ error: "listingId inválido." });
      }

      const { rows: listingRows } = await pool.query(
        "SELECT * FROM public.listings WHERE id = $1",
        [parsedListingId]
      );
      if (listingRows.length === 0) {
        return res.status(404).json({ error: "Lote no encontrado." });
      }

      const item = listingRows[0];
      if (
        req.currentUser.id !== item.seller_user_id &&
        !isAdminUser(req.currentUser)
      ) {
        return res.status(403).json({
          error: "No autorizado para declarar ganador en este Live.",
        });
      }

      const winAmount = Number(winningBid);
      if (!parsedWinnerId || !Number.isFinite(winAmount) || winAmount <= 0) {
        return res
          .status(400)
          .json({ error: "Indica el ganador y el monto ganador válido." });
      }

      const { rows: winnerRows } = await pool.query(
        "SELECT id, full_name, email, country_code FROM public.users WHERE id = $1",
        [parsedWinnerId]
      );
      if (winnerRows.length === 0) {
        return res
          .status(404)
          .json({ error: "Comprador ganador no encontrado." });
      }

      const { rows: updated } = await pool.query(
        `UPDATE public.listings
         SET winner_user_id = $1,
             winning_bid = $2,
             auction_outcome = 'WON',
             status = 'SOLD'
         WHERE id = $3
         RETURNING *`,
        [winnerRows[0].id, winAmount, item.id]
      );

      await writeLog({
        eventType: "SUBASTA_LIVE_WON",
        actor: req.currentUser.email,
        countryCode: item.country_code,
        detail: `Lote ${item.item_code || `#${item.id}`} ("${item.title}") marcado WON para ${winnerRows[0].email} por ${item.currency_code} ${winAmount}.`,
      });

      res.json({
        outcome: "WON",
        winner: winnerRows[0],
        listing: updated[0],
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Cobro automático al ganar una subasta en el Live (transacción FOR UPDATE + idempotencia)
app.post(
  "/api/live/settle-winner",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    const client = await pool.connect();
    try {
      const {
        listingId,
        winnerUserId,
        winningAmount,
        currencyCode = "GTQ",
      } = req.body || {};
      const parsedListingId = parsePositiveInt(listingId);
      const parsedWinnerId = parsePositiveInt(winnerUserId);

      if (!parsedListingId || !parsedWinnerId) {
        return res.status(400).json({
          error: "listingId y winnerUserId válidos son obligatorios.",
        });
      }

      const amountNum = Number(winningAmount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        return res.status(400).json({ error: "Monto ganador inválido." });
      }

      const cleanCurrency = String(currencyCode || "GTQ").toUpperCase();

      await client.query("BEGIN");

      const { rows: listingRows } = await client.query(
        "SELECT * FROM public.listings WHERE id = $1 FOR UPDATE",
        [parsedListingId]
      );
      if (listingRows.length === 0) {
        await client.query("ROLLBACK");
        return res
          .status(404)
          .json({ error: "Lote de subasta no encontrado." });
      }

      const listing = listingRows[0];
      if (
        req.currentUser.id !== listing.seller_user_id &&
        !isAdminUser(req.currentUser)
      ) {
        await client.query("ROLLBACK");
        return res.status(403).json({
          error:
            "Solo el vendedor dueño del lote o un administrador puede cerrar y cobrar el Live.",
        });
      }

      // Idempotencia: si ya existe un cobro PAID para este lote y ganador, devolverlo sin duplicar
      const { rows: existingPaid } = await client.query(
        `SELECT * FROM public.live_settlement_charges
         WHERE listing_id = $1 AND buyer_user_id = $2 AND status = 'PAID'
         ORDER BY id DESC
         LIMIT 1`,
        [listing.id, parsedWinnerId]
      );
      if (existingPaid.length > 0) {
        await client.query("COMMIT");
        return res.json({
          message: "El lote ya contaba con un cobro PAID registrado (idempotente).",
          charge: existingPaid[0],
          idempotent: true,
        });
      }

      const { rows: methods } = await client.query(
        `SELECT * FROM public.buyer_payment_methods
         WHERE user_id = $1 AND status = 'ACTIVE'
         ORDER BY is_default DESC, id DESC
         LIMIT 1`,
        [parsedWinnerId]
      );

      if (methods.length === 0) {
        const { rows: failedCharge } = await client.query(
          `INSERT INTO public.live_settlement_charges (
             listing_id, buyer_user_id, payment_method_id, amount, currency_code, status, failure_reason
           )
           VALUES ($1, $2, NULL, $3, $4, 'FAILED', 'Comprador ganador sin método de pago guardado activo')
           RETURNING *`,
          [listing.id, parsedWinnerId, amountNum, cleanCurrency]
        );
        await client.query("COMMIT");
        return res.status(402).json({
          error:
            "El ganador no tiene un método de pago autorizado guardado para cobro automático.",
          charge: failedCharge[0],
        });
      }

      const method = methods[0];
      const captureId = `LIVE-${Date.now()}-${method.provider}`;

      const { rows: chargeRows } = await client.query(
        `INSERT INTO public.live_settlement_charges (
           listing_id, buyer_user_id, payment_method_id, amount, currency_code, provider_capture_id, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, 'PAID')
         RETURNING *`,
        [listing.id, parsedWinnerId, method.id, amountNum, cleanCurrency, captureId]
      );

      await client.query(
        `UPDATE public.listings
         SET status = 'SOLD',
             auction_outcome = 'WON',
             winner_user_id = $2,
             winning_bid = $3
         WHERE id = $1`,
        [listing.id, parsedWinnerId, amountNum]
      );

      await client.query("COMMIT");

      await writeLog({
        eventType: "COBRO_AUTOMATICO_LIVE",
        actor: req.currentUser.email,
        countryCode: listing.country_code,
        detail: `Cobro automático ${captureId} por ${cleanCurrency} ${amountNum} al ganador #${parsedWinnerId} vía ${method.provider}.`,
      });

      res.json({
        message: "Cobro automático ejecutado y lote marcado como WON / vendido.",
        charge: chargeRows[0],
      });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  }
);

// Etiquetas de despacho y recibos POS
app.post(
  "/api/dispatch-labels/generate",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const {
        settlementChargeId = null,
        listingId,
        buyerUserId,
        winnerFullName,
        winnerEmail,
        winnerPhone,
        shippingAddress,
        shippingCityRegion = "",
        shippingNotes = "",
        paymentMethodType = "PAYPAL",
        authorizationCode,
        itemAmount,
        shippingAmount = 0,
        promoDiscountAmount = 0,
        currencyCode = "GTQ",
        countryCode = "GT",
        carrierName = "",
        trackingNumber = "",
      } = req.body || {};

      if (
        !listingId ||
        !buyerUserId ||
        !winnerFullName ||
        !winnerEmail ||
        !winnerPhone ||
        !shippingAddress ||
        !authorizationCode
      ) {
        return res.status(400).json({
          error:
            "Faltan datos obligatorios para generar la etiqueta de despacho y recibo POS (ganador, correo, teléfono, dirección o autorización).",
        });
      }

      const itemNum = Number(itemAmount) || 0;
      const shipNum = Number(shippingAmount) || 0;
      const discNum = Number(promoDiscountAmount) || 0;
      const totalCharged = Math.max(
        0,
        Number((itemNum + shipNum - discNum).toFixed(2))
      );
      const cleanTracking = String(trackingNumber || "").trim() || null;
      const cleanCountry = String(countryCode || "GT").trim().toUpperCase();

      const { rows: listingRows } = await pool.query(
        "SELECT id, seller_user_id, country_code, origin_country_code, shipping_mode, allowed_us_carriers, gt_network_mode, shipping_amount FROM public.listings WHERE id = $1 LIMIT 1",
        [Number(listingId)]
      );
      const listingObj = listingRows[0] || null;
      const originCountry = String(
        req.body?.originCountryCode ||
          listingObj?.origin_country_code ||
          listingObj?.country_code ||
          cleanCountry
      ).toUpperCase();
      const shippingMode = normalizeShippingMode(
        req.body?.shippingMode || listingObj?.shipping_mode || "LOCAL",
        originCountry
      );

      const allowedUsCarriers = ["USPS", "FEDEX", "DHL"];
      const usCarrierCode = req.body?.usCarrierCode
        ? String(req.body.usCarrierCode).trim().toUpperCase()
        : null;
      const usTrackingNumber = req.body?.usTrackingNumber
        ? String(req.body.usTrackingNumber).trim()
        : null;

      if (shippingMode === "US_TO_GT") {
        if (originCountry !== "US") {
          return res.status(400).json({
            error: "La modalidad US_TO_GT solo está permitida para vendedores con origen en EE. UU.",
          });
        }
        if (usCarrierCode && !allowedUsCarriers.includes(usCarrierCode)) {
          return res.status(400).json({
            error: "Para US_TO_GT el transportista interno en EE. UU. debe ser USPS, FedEx o DHL.",
          });
        }
      }

      let resolvedCarrierId = req.body?.carrierId ? parsePositiveInt(req.body.carrierId) : null;
      let resolvedCarrierName = String(carrierName || "").trim();
      if (resolvedCarrierId) {
        const { rows: cRows } = await pool.query(
          "SELECT id, carrier_name, status FROM public.carrier_api_keys WHERE id = $1 LIMIT 1",
          [resolvedCarrierId]
        );
        if (cRows.length === 0 || cRows[0].status !== "ACTIVE") {
          return res.status(400).json({ error: "Transportista no registrado o inactivo." });
        }
        if (!resolvedCarrierName) resolvedCarrierName = cRows[0].carrier_name;
      }

      const billingFullName = String(req.body?.billingFullName || winnerFullName).trim();
      const billingTaxId = String(req.body?.billingTaxId || "CF").trim();
      const billingAddress = String(req.body?.billingAddress || shippingAddress).trim();
      const billingCountryCode = String(req.body?.billingCountryCode || cleanCountry).trim().toUpperCase();
      const paypalConfirmedAddress = req.body?.paypalConfirmedAddress
        ? String(req.body.paypalConfirmedAddress).trim()
        : null;

      const { rows } = await pool.query(
        `INSERT INTO public.dispatch_labels (
           settlement_charge_id, listing_id, seller_user_id, buyer_user_id,
           country_code, destination_country_code, origin_country_code, shipping_mode,
           carrier_id, us_carrier_code, us_tracking_number,
           billing_full_name, billing_tax_id, billing_address, billing_country_code,
           paypal_confirmed_address, currency_code,
           winner_full_name, winner_email, winner_phone,
           shipping_address, shipping_city_region, shipping_notes,
           payment_method_type, authorization_code,
           item_amount, shipping_amount, promo_discount_amount, total_charged_amount,
           carrier_name, tracking_number, tracking_status, dispatch_status, settlement_status
         )
         VALUES (
           $1, $2, $3, $4,
           $5, $5, $6, $7,
           $8, $9, $10,
           $11, $12, $13, $14,
           $15, $16,
           $17, $18, $19,
           $20, $21, $22,
           $23, $24,
           $25, $26, $27, $28,
           $29, $30, 'LABEL_CREATED', 'READY_TO_PRINT', 'PENDING_DELIVERY'
         )
         RETURNING *`,
        [
          settlementChargeId,
          Number(listingId),
          req.currentUser.id,
          Number(buyerUserId),
          cleanCountry,
          originCountry,
          shippingMode,
          resolvedCarrierId,
          usCarrierCode,
          usTrackingNumber,
          billingFullName,
          billingTaxId,
          billingAddress,
          billingCountryCode,
          paypalConfirmedAddress,
          String(currencyCode).toUpperCase(),
          String(winnerFullName).trim(),
          String(winnerEmail).trim().toLowerCase(),
          String(winnerPhone).trim(),
          String(shippingAddress).trim(),
          String(shippingCityRegion).trim(),
          String(shippingNotes).trim(),
          String(paymentMethodType).toUpperCase(),
          String(authorizationCode).trim(),
          itemNum,
          shipNum,
          discNum,
          totalCharged,
          resolvedCarrierName,
          cleanTracking,
        ]
      );

      await writeLog({
        eventType: "ETIQUETA_DESPACHO_POS_CREADA",
        actor: req.currentUser.email,
        countryCode: String(countryCode).toUpperCase(),
        detail: `Etiqueta #${rows[0].id} para ${winnerFullName} (${winnerEmail}, ${winnerPhone}) · Auth: ${authorizationCode} · Total: ${currencyCode} ${totalCharged}.`,
      });

      res.status(201).json({ label: rows[0] });
    } catch (err) {
      res
        .status(500)
        .json({ error: `Error generando etiqueta POS: ${err.message}` });
    }
  }
);

app.get(
  "/api/dispatch-labels",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const isAdmin = isAdminUser(req.currentUser);
      const { rows } = isAdmin
        ? await pool.query(
            `SELECT dl.*, l.title AS listing_title, l.item_code
             FROM public.dispatch_labels dl
             LEFT JOIN public.listings l ON l.id = dl.listing_id
             ORDER BY dl.created_at DESC LIMIT 50`
          )
        : await pool.query(
            `SELECT dl.*, l.title AS listing_title, l.item_code
             FROM public.dispatch_labels dl
             LEFT JOIN public.listings l ON l.id = dl.listing_id
             WHERE dl.seller_user_id = $1 OR dl.buyer_user_id = $1
             ORDER BY dl.created_at DESC LIMIT 50`,
            [req.currentUser.id]
          );
      res.json({ labels: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Asignar o actualizar número de guía y transportista en una etiqueta
app.patch(
  "/api/dispatch-labels/:id/tracking",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    const client = await pool.connect();
    try {
      const labelId = parsePositiveInt(req.params.id);
      if (!labelId) {
        return res.status(400).json({ error: "ID de etiqueta inválido." });
      }

      const { rows: existing } = await client.query(
        "SELECT * FROM public.dispatch_labels WHERE id = $1",
        [labelId]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: "Etiqueta no encontrada." });
      }

      const label = existing[0];
      const allowed =
        isAdminUser(req.currentUser) ||
        req.currentUser.id === label.seller_user_id;
      if (!allowed) {
        return res.status(403).json({
          error:
            "Solo el vendedor dueño del despacho o el administrador puede asignar guía.",
        });
      }

      const isDualLeg = String(label.shipping_mode || "LOCAL").toUpperCase() === "US_TO_GT";
      const usCarrierCode =
        req.body?.usCarrierCode !== undefined
          ? String(req.body.usCarrierCode).trim().toUpperCase()
          : label.us_carrier_code;
      const usTrackingNumber =
        req.body?.usTrackingNumber !== undefined
          ? String(req.body.usTrackingNumber).trim()
          : label.us_tracking_number;

      if (!isDualLeg && (req.body?.usCarrierCode || req.body?.usTrackingNumber)) {
        return res.status(400).json({
          error: "Esta orden es de envío LOCAL; no admite guías ni transportistas de EE. UU.",
        });
      }
      if (isDualLeg && usCarrierCode && !["USPS", "FEDEX", "DHL"].includes(usCarrierCode)) {
        return res.status(400).json({
          error: "Para US_TO_GT el transportista interno en EE. UU. debe ser USPS, FedEx o DHL.",
        });
      }

      const trackingNumber =
        String(req.body?.trackingNumber || label.tracking_number || "").trim();
      if (!trackingNumber) {
        return res
          .status(400)
          .json({ error: "trackingNumber es obligatorio." });
      }

      const carrierName =
        req.body?.carrierName !== undefined
          ? String(req.body.carrierName).trim()
          : label.carrier_name;

      const allowedEventCodes = [
        "LABEL_CREATED",
        "PICKED_UP",
        "IN_TRANSIT",
        "OUT_FOR_DELIVERY",
        "DELIVERED",
        "EXCEPTION",
      ];
      const requestedEvent = String(req.body?.eventCode || "")
        .trim()
        .toUpperCase();
      const eventCode = allowedEventCodes.includes(requestedEvent)
        ? requestedEvent
        : "LABEL_CREATED";

      const nextDispatchStatus =
        eventCode === "DELIVERED"
          ? "DELIVERED"
          : eventCode === "LABEL_CREATED"
          ? label.dispatch_status || "READY_TO_PRINT"
          : "IN_PROGRESS";

      const locationText =
        String(req.body?.locationText || "").trim() ||
        label.shipping_city_region ||
        label.country_code ||
        "GT";
      const eventNote =
        String(req.body?.note || "").trim() ||
        (eventCode === "LABEL_CREATED"
          ? `Guía asignada por ${req.currentUser.email} (${carrierName || "courier"}).`
          : `Estado ${eventCode} registrado por ${req.currentUser.email} (${carrierName || "courier"}).`);

      await client.query("BEGIN");

      const { rows } = await client.query(
        `UPDATE public.dispatch_labels
         SET tracking_number = $1,
             carrier_name = $2,
             tracking_status = $3,
             dispatch_status = $4,
             last_tracking_location = $5,
             last_tracking_at = now(),
             us_carrier_code = COALESCE($6, us_carrier_code),
             us_tracking_number = COALESCE($7, us_tracking_number),
             delivered_at = CASE WHEN $3 = 'DELIVERED' THEN COALESCE(delivered_at, now()) ELSE delivered_at END
         WHERE id = $8
         RETURNING *`,
        [
          trackingNumber,
          carrierName,
          eventCode,
          nextDispatchStatus,
          locationText,
          isDualLeg ? (usCarrierCode || null) : null,
          isDualLeg ? (usTrackingNumber || null) : null,
          labelId,
        ]
      );

      await client.query(
        `INSERT INTO public.shipment_tracking_events (
           dispatch_label_id, tracking_number, event_code, location_text, country_code, note, occurred_at_utc
         )
         VALUES ($1, $2, $3, $4, $5, $6, now())`,
        [
          labelId,
          trackingNumber,
          eventCode,
          locationText,
          label.country_code || "GT",
          eventNote,
        ]
      );

      // Devengar comisión por guía despachada/entregada (idempotente)
      let settlementEntry = null;
      if (eventCode === "DELIVERED" && label.carrier_id) {
        const { rows: carrierRows } = await client.query(
          "SELECT id, carrier_name, commission_type, commission_value, settlement_currency FROM public.carrier_api_keys WHERE id = $1 LIMIT 1",
          [label.carrier_id]
        );
        if (carrierRows.length > 0) {
          const calc = computeCarrierCommission(label.shipping_amount, carrierRows[0]);
          const { rows: ledgerRows } = await client.query(
            `INSERT INTO public.carrier_settlement_ledger (
               dispatch_label_id, carrier_id, tracking_number, shipping_mode, event_code,
               currency_code, gross_shipping, commission_type, commission_value,
               commission_amount, net_payable, entry_type, status
             )
             VALUES ($1, $2, $3, $4, 'DELIVERED', $5, $6, $7, $8, $9, $10, 'ACCRUAL', 'ACCRUED')
             ON CONFLICT (dispatch_label_id, entry_type) WHERE entry_type = 'ACCRUAL'
             DO NOTHING
             RETURNING *`,
            [
              labelId,
              label.carrier_id,
              trackingNumber,
              label.shipping_mode || "LOCAL",
              label.currency_code || carrierRows[0].settlement_currency || "GTQ",
              Number(label.shipping_amount || 0),
              calc.commissionType,
              calc.commissionValue,
              calc.commissionAmount,
              calc.netPayable,
            ]
          );
          settlementEntry = ledgerRows[0] || null;
          await client.query(
            `UPDATE public.dispatch_labels
             SET platform_commission_amount = $1,
                 carrier_net_amount = $2,
                 settlement_status = CASE WHEN settlement_status = 'PAID' THEN 'PAID' ELSE 'ACCRUED' END
             WHERE id = $3`,
            [calc.commissionAmount, calc.netPayable, labelId]
          );
        }
      }

      await client.query("COMMIT");

      await writeLog({
        eventType: "GUIA_DESPACHO_ASIGNADA",
        actor: req.currentUser.email,
        countryCode: label.country_code || "GT",
        detail: `Etiqueta #${labelId} vinculada a guía ${trackingNumber} (${carrierName || "courier"}).`,
      });

      res.json({ label: rows[0], settlementEntry });
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  }
);

// Consultar historial de tracking de una etiqueta
app.get(
  "/api/dispatch-labels/:id/tracking",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const labelId = parsePositiveInt(req.params.id);
      if (!labelId) {
        return res.status(400).json({ error: "ID de etiqueta inválido." });
      }

      const { rows: labelRows } = await pool.query(
        "SELECT * FROM public.dispatch_labels WHERE id = $1",
        [labelId]
      );
      if (labelRows.length === 0) {
        return res.status(404).json({ error: "Etiqueta no encontrada." });
      }

      const label = labelRows[0];
      const allowed =
        isAdminUser(req.currentUser) ||
        req.currentUser.id === label.seller_user_id ||
        req.currentUser.id === label.buyer_user_id;
      if (!allowed) {
        return res
          .status(403)
          .json({ error: "No autorizado para ver el tracking de esta compra." });
      }

      const { rows: events } = await pool.query(
        `SELECT id, event_code, location_text, country_code, latitude, longitude, note, occurred_at_utc
         FROM public.shipment_tracking_events
         WHERE dispatch_label_id = $1
         ORDER BY occurred_at_utc DESC, id DESC`,
        [labelId]
      );

      res.json({
        ok: true,
        shipment: {
          id: label.id,
          listing_id: label.listing_id,
          carrier_id: label.carrier_id,
          carrier_name: label.carrier_name,
          country_code: label.country_code,
          origin_country_code: label.origin_country_code,
          destination_country_code: label.destination_country_code,
          shipping_mode: label.shipping_mode,
          us_carrier_code: label.us_carrier_code,
          us_tracking_number: label.us_tracking_number,
          tracking_number: label.tracking_number,
          tracking_status: label.tracking_status,
          dispatch_status: label.dispatch_status,
          settlement_status: label.settlement_status,
          platform_commission_amount: label.platform_commission_amount,
          carrier_net_amount: label.carrier_net_amount,
          last_tracking_location: label.last_tracking_location,
          last_tracking_at: label.last_tracking_at,
          shipping_address: label.shipping_address,
          billing_full_name: label.billing_full_name,
          billing_tax_id: label.billing_tax_id,
          billing_address: label.billing_address,
          billing_country_code: label.billing_country_code,
          paypal_confirmed_address: label.paypal_confirmed_address,
          authorization_code: label.authorization_code,
        },
        events,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.post(
  "/api/dispatch-labels/:id/mark-printed",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const labelId = parsePositiveInt(req.params.id);
      if (!labelId) {
        return res.status(400).json({ error: "ID de etiqueta inválido." });
      }

      const { rows: existing } = await pool.query(
        "SELECT id, seller_user_id FROM public.dispatch_labels WHERE id = $1",
        [labelId]
      );
      if (existing.length === 0) {
        return res.status(404).json({ error: "Etiqueta no encontrada." });
      }
      if (
        !isAdminUser(req.currentUser) &&
        req.currentUser.id !== existing[0].seller_user_id
      ) {
        return res.status(403).json({
          error:
            "Solo el vendedor dueño de la etiqueta o el administrador puede marcarla impresa.",
        });
      }

      const { rows } = await pool.query(
        `UPDATE public.dispatch_labels
         SET dispatch_status = 'PRINTED_POS',
             printed_at = now()
         WHERE id = $1
         RETURNING *`,
        [labelId]
      );
      res.json({ label: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Anuncios / banners FUERA del Live
app.get("/api/ads/external", async (req, res) => {
  try {
    const country = (req.query.country || "").toString().trim().toUpperCase();
    const { rows } = country
      ? await pool.query(
          `SELECT * FROM public.external_ad_banners
           WHERE status = 'ACTIVE' AND country_code = $1
           ORDER BY created_at DESC`,
          [country]
        )
      : await pool.query(
          `SELECT * FROM public.external_ad_banners
           WHERE status = 'ACTIVE'
           ORDER BY created_at DESC`
        );
    res.json({ ads: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post(
  "/api/ads/external",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const {
        countryCode = "GT",
        placementZone = "MARKETPLACE_TOP",
        bannerTitle,
        bannerSubtitle = "",
        targetUrl = "",
        priceAmount = 0,
        currencyCode = "GTQ",
      } = req.body || {};

      if (!bannerTitle) {
        return res.status(400).json({ error: "bannerTitle es obligatorio." });
      }

      const { rows } = await pool.query(
        `INSERT INTO public.external_ad_banners (
           advertiser_email, country_code, placement_zone,
           banner_title, banner_subtitle, target_url,
           price_amount, currency_code, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING_ADMIN_REVIEW')
         RETURNING *`,
        [
          req.currentUser.email,
          String(countryCode).toUpperCase(),
          String(placementZone).toUpperCase(),
          String(bannerTitle).trim(),
          String(bannerSubtitle).trim(),
          String(targetUrl).trim(),
          Number(priceAmount) || 0,
          String(currencyCode).toUpperCase(),
        ]
      );

      res.status(201).json({ ad: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Crear oferta en publicación con "Mejor oferta"
app.post(
  "/api/listings/:id/offers",
  loadUserContext,
  requireCanBuy,
  async (req, res) => {
    try {
      const listingId = parsePositiveInt(req.params.id);
      if (!listingId) {
        return res.status(400).json({ error: "ID de publicación inválido." });
      }
      const { offerAmount, quantity = 1, buyerMessage = "" } = req.body || {};

      const { rows: listingRows } = await pool.query(
        "SELECT * FROM public.listings WHERE id = $1 AND status = 'ACTIVE'",
        [listingId]
      );
      if (listingRows.length === 0) {
        return res
          .status(404)
          .json({ error: "Publicación no encontrada o no disponible." });
      }

      const listing = listingRows[0];
      if (
        !listing.allows_best_offer &&
        !["BEST_OFFER", "BUY_IT_NOW_AND_OFFER"].includes(listing.listing_format)
      ) {
        return res
          .status(400)
          .json({ error: "Esta publicación no acepta ofertas." });
      }

      const numericOffer = Number(offerAmount);
      if (!Number.isFinite(numericOffer) || numericOffer <= 0) {
        return res
          .status(400)
          .json({ error: "Ingresa un monto de oferta válido." });
      }

      if (
        listing.min_offer_amount &&
        numericOffer < Number(listing.min_offer_amount)
      ) {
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
          Math.max(1, Number(quantity) || 1),
          buyerMessage,
        ]
      );

      const offer = offerRows[0];

      await pool.query(
        `INSERT INTO public.offer_history_logs (
           offer_id, actor_role, actor_user_id, action_type, amount, quantity, note
         )
         VALUES ($1, 'BUYER', $2, 'OFFER_CREATED', $3, $4, $5)`,
        [
          offer.id,
          req.currentUser.id,
          offer.offer_amount,
          offer.quantity,
          buyerMessage,
        ]
      );

      const { rows: sellerRows } = await pool.query(
        "SELECT id, email, full_name FROM public.users WHERE id = $1",
        [listing.seller_user_id]
      );
      const seller = sellerRows[0] || null;

      // 1. Registrar notificación en bitácora persistente de correos
      let emailLogRow = null;
      if (seller?.email) {
        const messageId = `offer_${offer.id}_${crypto.randomBytes(5).toString("hex")}`;
        const emailSubject = `Nueva oferta #${offer.id} en "${listing.title}" (${listing.currency_code} ${numericOffer})`;
        const emailBody = [
          `Hola ${seller.full_name || "vendedor"},`,
          `Recibiste una oferta en SubastaLatam:`,
          `- Lote: ${listing.title} (ID #${listing.id})`,
          `- Monto: ${listing.currency_code} ${numericOffer} (Cantidad: ${offer.quantity})`,
          `- Comprador: ${req.currentUser.email}`,
          buyerMessage ? `- Mensaje: ${buyerMessage}` : null,
          `Revisa y responde desde Ofertas y Bitácora.`,
        ]
          .filter(Boolean)
          .join("\n");

        const { rows: logRows } = await pool.query(
          `INSERT INTO public.support_emails_log
             (direction, reference_code, user_id, from_email, to_email, subject, body_text, provider, provider_message_id, status)
           VALUES ('OUTBOUND', $1, $2, $3, $4, $5, $6, 'AUDIT_LOG', $7, 'RECORDED')
           RETURNING *`,
          [
            `OFFER-${offer.id}`,
            seller.id,
            process.env.SUPPORT_FROM_EMAIL || "notificaciones@subastalatam.com",
            String(seller.email).trim().toLowerCase(),
            emailSubject.slice(0, 240),
            emailBody.slice(0, 8000),
            messageId,
          ]
        );
        emailLogRow = logRows[0] || null;

        // Opcional: envío real vía Resend si está configurado (no bloquea la oferta)
        if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) {
          try {
            const mailRes = await fetch("https://api.resend.com/emails", {
              method: "POST",
              headers: {
                Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                from: process.env.MAIL_FROM,
                to: [seller.email],
                subject: emailSubject,
                text: emailBody,
              }),
            });
            const nextStatus = mailRes.ok ? "SENT" : "FAILED";
            await pool.query(
              `UPDATE public.support_emails_log
               SET provider = 'RESEND', status = $1
               WHERE id = $2`,
              [nextStatus, emailLogRow.id]
            );
            emailLogRow.provider = "RESEND";
            emailLogRow.status = nextStatus;
          } catch {
            await pool.query(
              `UPDATE public.support_emails_log
               SET status = 'FAILED'
               WHERE id = $1`,
              [emailLogRow.id]
            );
          }
        }
      }

      // 2. Notificación en tiempo real por Socket.IO
      const io = req.app?.get("io");
      const notificationPayload = {
        offerId: offer.id,
        listingId: listing.id,
        listingTitle: listing.title,
        offerAmount: numericOffer,
        currencyCode: listing.currency_code,
        quantity: offer.quantity,
        buyerEmail: req.currentUser.email,
        sellerUserId: listing.seller_user_id,
        createdAt: offer.created_at,
      };
      if (io) {
        io.to(`user_${listing.seller_user_id}`).emit("offer:created", notificationPayload);
        io.to(`listing_${listing.id}`).emit("offer:created", notificationPayload);
      }

      await writeLog({
        eventType: "NUEVA_OFERTA",
        actor: req.currentUser.email,
        countryCode: listing.country_code,
        detail: `Oferta #${offer.id} por ${listing.currency_code} ${numericOffer} en "${listing.title}" (notificar a ${seller?.email || "vendedor"}).`,
      });

      res.status(201).json({
        message: "Oferta enviada al vendedor, notificada y registrada en la bitácora.",
        offer,
        sellerEmail: seller?.email || null,
        emailLogId: emailLogRow?.id || null,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Listar ofertas recibidas o enviadas por el usuario
app.get(
  "/api/offers",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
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
  }
);

// Contraofertar (vendedor o comprador) y registrar en bitácora
app.post(
  "/api/offers/:offerId/counter",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const offerId = parsePositiveInt(req.params.offerId);
      if (!offerId) {
        return res.status(400).json({ error: "ID de oferta inválido." });
      }
      const { counterAmount, note = "" } = req.body || {};
      const numericCounter = Number(counterAmount);

      if (!Number.isFinite(numericCounter) || numericCounter <= 0) {
        return res
          .status(400)
          .json({ error: "Monto de contraoferta inválido." });
      }

      const { rows } = await pool.query(
        "SELECT * FROM public.item_offers WHERE id = $1",
        [offerId]
      );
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
  }
);

// Aceptar o rechazar oferta / contraoferta
app.post(
  "/api/offers/:offerId/respond",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const offerId = parsePositiveInt(req.params.offerId);
      if (!offerId) {
        return res.status(400).json({ error: "ID de oferta inválido." });
      }
      const { action, note = "" } = req.body || {};

      if (!["ACCEPT", "REJECT"].includes(action)) {
        return res
          .status(400)
          .json({ error: "Acción inválida (ACCEPT o REJECT)." });
      }

      const { rows } = await pool.query(
        "SELECT * FROM public.item_offers WHERE id = $1",
        [offerId]
      );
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
        [
          offerId,
          actorRole,
          req.currentUser.id,
          nextStatus,
          offer.offer_amount,
          offer.quantity,
          note,
        ]
      );

      res.json({
        message: `Oferta ${nextStatus.toLowerCase()}.`,
        offer: updated[0],
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Bitácora cronológica de una oferta
app.get(
  "/api/offers/:offerId/timeline",
  loadUserContext,
  requireApprovedAccess,
  async (req, res) => {
    try {
      const offerId = parsePositiveInt(req.params.offerId);
      if (!offerId) {
        return res.status(400).json({ error: "ID de oferta inválido." });
      }
      const { rows: offerRows } = await pool.query(
        "SELECT * FROM public.item_offers WHERE id = $1",
        [offerId]
      );
      if (offerRows.length === 0) {
        return res.status(404).json({ error: "Oferta no encontrada." });
      }

      const offer = offerRows[0];
      const allowed =
        isAdminUser(req.currentUser) ||
        req.currentUser.id === offer.buyer_user_id ||
        req.currentUser.id === offer.seller_user_id;

      if (!allowed) {
        return res
          .status(403)
          .json({ error: "No autorizado para ver esta bitácora." });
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
  }
);

// Suscripciones PayPal para clientes subastadores
app.post("/api/subscriptions/create", async (req, res) => {
  try {
    const {
      email,
      fullName,
      countryCode = "GT",
      planCode = "SELLER_BASIC",
      legalConsent = null,
    } = req.body || {};

    const authUser = await resolveUser(req);
    const effectiveEmail = (authUser?.email || email || "").trim().toLowerCase();
    const effectiveName = (authUser?.full_name || fullName || "").trim();

    if (!effectiveEmail || !effectiveName) {
      return res
        .status(400)
        .json({ error: "email y fullName son obligatorios." });
    }

    const planResult = await pool.query(
      `SELECT code, name, paypal_plan_id FROM subscription_plans WHERE code = $1`,
      [planCode]
    );

    if (planResult.rowCount === 0) {
      return res
        .status(404)
        .json({ error: "Plan de suscripción no encontrado." });
    }

    const plan = planResult.rows[0];

    const userResult = await pool.query(
      `INSERT INTO users (email, full_name, country_code, role, role_type)
       VALUES ($1, $2, $3, 'SELLER_PENDING', $4)
       ON CONFLICT (email)
       DO UPDATE SET
         full_name = EXCLUDED.full_name,
         country_code = EXCLUDED.country_code,
         role_type = CASE WHEN users.role_type = 'ADMIN' THEN 'ADMIN' ELSE EXCLUDED.role_type END
       RETURNING id, email, full_name, country_code, role, role_type`,
      [effectiveEmail, effectiveName, countryCode, plan.code]
    );
    const user = userResult.rows[0];

    const accessToken = await getPayPalAccessToken();
    const frontendUrl =
      allowedOrigins[0] && allowedOrigins[0] !== "*"
        ? allowedOrigins[0]
        : "https://subastalatam.onrender.com";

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
      return res
        .status(502)
        .json({ error: `PayPal rechazó la suscripción: ${errText}` });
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
      detail: `Suscripción ${ppSub.id} creada para plan ${plan.code} (legal=${legalConsent?.clauseVersion || "N/D"}).`,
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
    const authUser = await resolveUser(req);
    const email = (authUser?.email || req.query.email || "")
      .toString()
      .trim()
      .toLowerCase();
    if (!email) {
      return res
        .status(400)
        .json({ canCreateAuction: false, reason: "Falta email." });
    }

    const result = await pool.query(
      `SELECT s.status, s.plan_code, s.current_period_end, p.max_active_auctions, p.allows_live,
              u.account_status, u.can_sell, u.can_broadcast_live
       FROM users u
       JOIN subscriptions s ON s.user_id = u.id
       JOIN subscription_plans p ON p.code = s.plan_code
       WHERE LOWER(u.email) = $1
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
    return res
      .status(500)
      .json({ canCreateAuction: false, error: err.message });
  }
});

app.post("/api/webhooks/paypal", async (req, res) => {
  try {
    const verified = await verifyPayPalWebhookSignature(req);
    if (!verified) {
      return res.status(401).json({ error: "Firma de webhook PayPal inválida." });
    }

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
        const { rows: updatedSubs } = await pool.query(
          `UPDATE subscriptions
           SET status = $1,
               current_period_end = COALESCE($2::timestamp, current_period_end),
               updated_at = CURRENT_TIMESTAMP
           WHERE paypal_subscription_id = $3
           RETURNING user_id, plan_code`,
          [mappedStatus, nextPeriodEnd, subId]
        );

        if (
          eventType === "PAYMENT.SALE.COMPLETED" &&
          mappedStatus === "ACTIVE" &&
          updatedSubs[0]?.user_id
        ) {
          const paidUsd = Number(
            resource.amount?.total ||
              resource.billing_info?.last_payment?.amount?.value ||
              (updatedSubs[0].plan_code === "SELLER_LIVE_PRO" ? 49 : 19)
          );
          const billingMonth = new Date().toISOString().slice(0, 7);
          const refKey = `sub_${subId}_${billingMonth}`;
          await creditAffiliateCommission(pool, {
            referredUserId: updatedSubs[0].user_id,
            sourceType: "SUBSCRIPTION_PAYMENT",
            referenceId: refKey,
            grossAmountUsd: paidUsd,
            notes: `Suscripción ${updatedSubs[0].plan_code} (${eventType})`,
          });
        }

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

// ==========================================
// CUADRE LOGÍSTICO: ADMIN + TRANSPORTISTAS (COMISIÓN POR GUÍA)
// ==========================================
app.patch(
  "/api/admin/carriers/:id/commission",
  loadUserContext,
  requireAdmin,
  async (req, res) => {
    try {
      const carrierId = parsePositiveInt(req.params.id);
      if (!carrierId) return res.status(400).json({ error: "ID inválido." });
      const commissionType = String(req.body?.commissionType || "FIXED").toUpperCase();
      const commissionValue = Number(req.body?.commissionValue);
      const settlementCurrency = String(req.body?.settlementCurrency || "GTQ").toUpperCase();
      const payoutCycle = String(req.body?.payoutCycle || "WEEKLY").toUpperCase();

      if (!["FIXED", "PERCENT"].includes(commissionType)) {
        return res.status(400).json({ error: "commissionType debe ser FIXED o PERCENT." });
      }
      if (!Number.isFinite(commissionValue) || commissionValue < 0) {
        return res.status(400).json({ error: "commissionValue inválido." });
      }

      const { rows } = await pool.query(
        `UPDATE public.carrier_api_keys
         SET commission_type = $1,
             commission_value = $2,
             settlement_currency = $3,
             payout_cycle = $4
         WHERE id = $5
         RETURNING id, carrier_name, country_code, commission_type, commission_value, settlement_currency, payout_cycle, status`,
        [commissionType, commissionValue, settlementCurrency, payoutCycle, carrierId]
      );
      if (rows.length === 0) return res.status(404).json({ error: "Transportista no encontrado." });
      res.json({ ok: true, carrier: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.get(
  "/api/admin/logistics/settlements",
  loadUserContext,
  requireAdmin,
  async (req, res) => {
    try {
      const status = String(req.query?.status || "ALL").toUpperCase();
      const carrierId = req.query?.carrierId ? parsePositiveInt(req.query.carrierId) : null;
      const conds = [];
      const params = [];
      if (status !== "ALL") {
        params.push(status);
        conds.push(`l.status = $${params.length}`);
      }
      if (carrierId) {
        params.push(carrierId);
        conds.push(`l.carrier_id = $${params.length}`);
      }
      const where = conds.length ? `WHERE ${conds.join(" AND ")}` : "";

      const { rows } = await pool.query(
        `SELECT l.*, c.carrier_name, c.country_code
         FROM public.carrier_settlement_ledger l
         JOIN public.carrier_api_keys c ON c.id = l.carrier_id
         ${where}
         ORDER BY l.created_at DESC LIMIT 300`,
        params
      );

      const totals = rows.reduce(
        (acc, r) => {
          acc.guides += 1;
          acc.gross += Number(r.gross_shipping || 0);
          acc.commission += Number(r.commission_amount || 0);
          acc.netPayable += Number(r.net_payable || 0);
          return acc;
        },
        { guides: 0, gross: 0, commission: 0, netPayable: 0 }
      );

      res.json({ ok: true, totals, items: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.post(
  "/api/admin/logistics/settlements/close",
  loadUserContext,
  requireAdmin,
  async (req, res) => {
    try {
      const carrierId = parsePositiveInt(req.body?.carrierId);
      const payoutReference = String(req.body?.payoutReference || "").trim();
      const adminNote = String(req.body?.adminNote || "").trim();
      if (!carrierId || !payoutReference) {
        return res.status(400).json({ error: "carrierId y payoutReference son obligatorios." });
      }
      const batchId = `BATCH-${Date.now()}`;
      const { rows } = await pool.query(
        `UPDATE public.carrier_settlement_ledger
         SET status = 'PAID',
             payout_batch_id = $1,
             payout_reference = $2,
             admin_note = COALESCE(NULLIF($3, ''), admin_note),
             settled_at = now()
         WHERE carrier_id = $4 AND status IN ('ACCRUED', 'IN_SETTLEMENT')
         RETURNING *`,
        [batchId, payoutReference, adminNote, carrierId]
      );

      for (const r of rows) {
        await pool.query(
          "UPDATE public.dispatch_labels SET settlement_status = 'PAID' WHERE id = $1",
          [r.dispatch_label_id]
        );
      }

      await writeLog({
        eventType: "CUADRE_LOGISTICO_CERRADO",
        actor: req.currentUser.email,
        countryCode: "GT",
        detail: `Corte ${batchId} cerrado para carrier #${carrierId} (${rows.length} guía(s), ref=${payoutReference}).`,
      });

      res.json({ ok: true, batchId, settledCount: rows.length, items: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.get(
  "/api/carrier/settlements/summary",
  loadUserContext,
  async (req, res) => {
    try {
      const { rows: carriers } = await pool.query(
        "SELECT id, carrier_name, country_code, commission_type, commission_value, settlement_currency, payout_cycle FROM public.carrier_api_keys WHERE provider_user_id = $1 AND status = 'ACTIVE'",
        [req.currentUser.id]
      );
      if (carriers.length === 0 && !isAdminUser(req.currentUser)) {
        return res.status(403).json({ error: "No tienes transportista asignado." });
      }
      const carrierIds = carriers.map((c) => c.id);
      const { rows: ledger } = carrierIds.length
        ? await pool.query(
            `SELECT status, COUNT(*)::int AS guides,
                    COALESCE(SUM(gross_shipping),0)::numeric(12,2) AS gross,
                    COALESCE(SUM(commission_amount),0)::numeric(12,2) AS commission,
                    COALESCE(SUM(net_payable),0)::numeric(12,2) AS net_payable
             FROM public.carrier_settlement_ledger
             WHERE carrier_id = ANY($1::bigint[])
             GROUP BY status`,
            [carrierIds]
          )
        : { rows: [] };

      const { rows: heldRows } = carrierIds.length
        ? await pool.query(
            `SELECT COUNT(*)::int AS held_guides
             FROM public.dispatch_labels
             WHERE carrier_id = ANY($1::bigint[]) AND tracking_status <> 'DELIVERED'`,
            [carrierIds]
          )
        : { rows: [{ held_guides: 0 }] };

      res.json({
        ok: true,
        carriers,
        byStatus: ledger,
        heldGuides: heldRows[0]?.held_guides || 0,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

app.get(
  "/api/carrier/settlements/items",
  loadUserContext,
  async (req, res) => {
    try {
      const { rows: carriers } = await pool.query(
        "SELECT id FROM public.carrier_api_keys WHERE provider_user_id = $1 AND status = 'ACTIVE'",
        [req.currentUser.id]
      );
      const carrierIds = carriers.map((c) => c.id);
      if (carrierIds.length === 0 && !isAdminUser(req.currentUser)) {
        return res.status(403).json({ error: "No tienes transportista asignado." });
      }
      const { rows } = isAdminUser(req.currentUser) && carrierIds.length === 0
        ? await pool.query("SELECT * FROM public.carrier_settlement_ledger ORDER BY created_at DESC LIMIT 200")
        : await pool.query(
            "SELECT * FROM public.carrier_settlement_ledger WHERE carrier_id = ANY($1::bigint[]) ORDER BY created_at DESC LIMIT 200",
            [carrierIds]
          );
      res.json({ ok: true, items: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  }
);

// Rutas Marketplace real, Wasabi fotos, PayPal Orders v2, Analítica CSV/JSON, Reporte IA Admin, Feedback, Strikes y Sesiones Live
app.use(
  createMarketplaceOrdersRouter({
    pool,
    loadUserContext,
    requireApprovedAccess,
    requireCanBuy,
    requireAdmin,
    isAdminUser,
    getPayPalAccessToken,
    paypalApiBase: PAYPAL_API_BASE,
    writeLog,
  })
);

app.use(
  createAiExtensionsRouter({
    pool,
    loadUserContext,
    requireApprovedAccess,
    isAdminUser,
    callGeminiJson,
    writeLog,
  })
);

// Contraofertas exclusivas del Marketplace (con precio mínimo del vendedor)
app.use(
  createCounterOffersRouter({
    pool,
    loadUserContext,
    requireApprovedAccess,
    isAdminUser,
    writeLog,
  })
);

// Subastas sin Live en el Marketplace (6 días por defecto, comprador con tarjeta sin suscripción, inalterables)
app.use(
  createMarketplaceAuctionsRouter({
    pool,
    loadUserContext,
    requireApprovedAccess,
    isAdminUser,
    writeLog,
  })
);

// Programa de Creadores / Influencers, Referidos (?ref=), Privacidad ARCO y Telemetría First-Party ML
app.use(
  createAffiliatesRouter({
    pool,
    loadUserContext,
    requireAdmin,
    writeLog,
    frontendBaseUrl:
      process.env.FRONTEND_URL || "https://subastalatam.onrender.com",
  })
);

// Pagos Locales (Transferencia Bancaria GTQ con Gemini IA, Billetera Poder de Puja Live, Validación DPI + Tarjeta y Conector Visa/Mastercard Recurrente) — PayPal LIVE intacto
app.use(
  createLocalPaymentsRouter({
    pool,
    loadUserContext,
    requireApprovedAccess,
    requireCanBuy,
    requireAdmin,
    isAdminUser,
    writeLog,
    geminiApiKey: GEMINI_API_KEY,
    geminiModel: GEMINI_MODEL,
  })
);

// Feedback verificado tipo eBay para subastas en vivo (tabla public.live_feedback en Supabase)
app.use(
  "/api/feedback",
  createFeedbackRouter({ pool, requireAuth: loadUserContext })
);

// Logística US -> Miami Hub (UPS, FedEx, USPS + Registro API CPX/QuickBox/TráeloYa)
app.use(createUsMiamiShippingRouter({ pool, writeLog }));

// Logística multi-tramo por VIN para vehículos importados (EE. UU. -> Guatemala) y consola Admin
app.use(
  createVehicleLogisticsRouter({
    pool,
    loadUserContext,
    requireAdmin,
    writeLog,
  })
);

// Tickets de soporte persistentes (colas por rol + escalamiento ACCOUNT_RECOVERY)
app.use(
  createSupportRouter({
    pool,
    loadUserContext,
    requireAdmin,
    isAdminUser,
    writeLog,
  })
);

// Analítica y Machine Learning (protegido por RBAC ADMIN)
registerAnalyticsRoutes(app, {
  pool,
  requireAuth: loadUserContext,
  requireAdmin,
});

// Ingesta automática de píxeles (Meta / TikTok) y refresco protegido de MVs en Supabase
if (typeof createAnalyticsRouter === "function") {
  app.use(
    "/api/analytics",
    createAnalyticsRouter({
      pool,
      supabaseUrl: process.env.SUPABASE_URL || "",
      supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || "",
      refreshToken: process.env.ANALYTICS_REFRESH_TOKEN || null,
    })
  );
}

// Configuración dinámica de facturación, comisión e impuesto local (editable en Admin)
app.use(
  createBillingSettingsRouter({
    pool,
    loadUserContext,
    requireAdmin,
    writeLog,
  })
);

// Rutas de prueba en vivo protegidas por usuario aprobado (montadas al final para no interceptar rutas públicas)
app.use(loadUserContext, requireApprovedAccess, liveProofsRouter);

// Servidor HTTP + WebSockets Socket.IO en tiempo real para SubastaLatam Live
const httpServer = http.createServer(app);

const ioInstance = attachLiveRealtimeSocket({
  httpServer,
  pool,
  verifyAuthJwt,
  isAdminUser,
  allowedOrigins,
  writeLog,
});
if (ioInstance) {
  app.set("io", ioInstance);
}

ensureAuthSchemaAndAdminBootstrap().finally(() => {
  httpServer.listen(PORT, () => {
    console.log(
      `SubastaLatam API + WebSockets Live + Seguridad Producción escuchando en puerto ${PORT}`
    );
  });
});

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    console.log(`[SHUTDOWN] Recibido ${sig}, cerrando servidor...`);
    try { ioInstance?.close(); } catch {}
    httpServer.close(() => {
      pool.end().catch(() => {}).finally(() => process.exit(0));
    });
  });
}
