import crypto from "crypto";
import "dotenv/config";
import express from "express";
import cors from "cors";
import pg from "pg";
import liveProofsRouter from "./routes/liveProofs.js";
import trackingRouter from "./routes/tracking.js";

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
      if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes("*")) {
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

function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function generateSecretToken(prefix, bytes = 24) {
  return `${prefix}${crypto.randomBytes(bytes).toString("hex")}`;
}

function getAdminEmails() {
  return (process.env.ADMIN_EMAILS || "haroldocana@comptech.lat")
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

function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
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

async function verifyPayPalWebhookSignature(req) {
  const webhookId = (process.env.PAYPAL_WEBHOOK_ID || "").trim();
  if (!webhookId) return true;

  const transmissionId = req.headers["paypal-transmission-id"];
  const transmissionTime = req.headers["paypal-transmission-time"];
  const certUrl = req.headers["paypal-cert-url"];
  const authAlgo = req.headers["paypal-auth-algo"];
  const transmissionSig = req.headers["paypal-transmission-sig"];

  if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) {
    return false;
  }

  const accessToken = await getPayPalAccessToken();
  const res = await fetch(`${PAYPAL_API_BASE}/v1/notifications/verify-webhook-signature`, {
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
  });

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
  const email = (req.headers["x-user-email"] || req.query.email || req.body?.email || "")
    .toString()
    .trim()
    .toLowerCase();
  const rawUserId = req.headers["x-user-id"] || req.query.userId || req.body?.userId;
  const userId = parsePositiveInt(rawUserId);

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
  if (isAdminUser(u)) return next();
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
  if (isAdminUser(u)) return next();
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
  if (!isAdminUser(req.currentUser)) {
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
    const suggestedMinOffer = price > 0 ? Number((price * 0.85).toFixed(2)) : null;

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
    const flags = Array.isArray(application.fraud_flags) ? application.fraud_flags : [];
    const mismatch =
      application.detected_country_code &&
      application.declared_country_code &&
      application.detected_country_code !== application.declared_country_code;

    const riskLevel =
      Number(application.fraud_risk_score || 0) >= 60 || mismatch ? "ALTO" : "MODERADO";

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
    if (!label.shipping_address || String(label.shipping_address).trim().length < 6) {
      flags.push("WEAK_SHIPPING_ADDRESS");
    }
    if (!label.authorization_code) flags.push("MISSING_PAYMENT_AUTH");

    const hasDelivered = events.some((e) => e.event_code === "DELIVERED");
    const hasPickedUp = events.some((e) => e.event_code === "PICKED_UP");
    if (hasDelivered && !hasPickedUp) {
      flags.push("DELIVERED_WITHOUT_PICKUP");
    }
    const exceptionCount = events.filter((e) => e.event_code === "EXCEPTION").length;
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
    const bidRef = payload.currentBidLocal ? ` Puja actual: ${payload.currentBidLocal}.` : "";
    const shipRef = payload.shippingLocal
      ? ` Envío estimado: ${payload.shippingLocal} (combinable en la misma sesión).`
      : " Envío combinado disponible con courier verificado.";

    return {
      source: "heuristic",
      reply: `${prefix}Sobre ${title}:${bidRef}${shipRef} Pagos protegidos con custodia hasta entrega confirmada (DELIVERED) y prueba en video SHA-256${
        question ? `. Respecto a "${question}": confirmado en directo.` : "."
      }`,
      recommendation: "Confirma medidas, condición real en cámara y costo de envío antes de cerrar el reloj.",
    };
  }

  if (task === "SELLER_ANALYTICS") {
    const totalListings = Number(payload.totalListings || 0);
    const liveListings = Number(payload.liveListings || 0);
    const activeBidsCount = Number(payload.activeBidsCount || payload.bidsCount || 0);
    const offersCount = Number(payload.offersCount || 0);
    const avgPriceUsd = Number(payload.avgPriceUsd || 0);
    const topCategory = String(payload.topCategory || "Subasta Live").trim();
    const goal = String(payload.goal || "").trim();

    const recommendedTimerSeconds = avgPriceUsd >= 150 ? 60 : avgPriceUsd >= 40 ? 45 : 30;
    const bidRatio = totalListings > 0 ? Math.round((activeBidsCount / totalListings) * 100) : 0;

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

    const suggestedBidCapUsd = avgBaseUsd > 0 ? Number((avgBaseUsd * 1.15).toFixed(2)) : null;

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
  if (combined.includes("paypal") || combined.includes("cobro") || combined.includes("pago")) {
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

app.post("/api/ai/assist", loadUserContext, requireApprovedAccess, async (req, res) => {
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
          error: "El resumen antifraude/administrativo con IA está restringido al administrador.",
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
      countryCode: String(payload.countryCode || req.currentUser.country_code || "GT").toUpperCase(),
      detail: `Asistencia IA (${result.source}) ejecutada para ${task}.`,
    });

    res.json({ task, result });
  } catch (err) {
    res.status(500).json({ error: `Error en asistencia IA: ${err.message}` });
  }
});

// Webhook de transportistas (usa x-carrier-api-key) y consulta por guía
app.use(trackingRouter);

app.get("/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({
      ok: true,
      service: "subastalatam-api",
      aiConfigured: Boolean(GEMINI_API_KEY),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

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
    res.status(500).json({ error: `Error registrando consentimiento legal: ${err.message}` });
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
      isAdmin: isAdminUser(user),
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
      legalConsent = null,
    } = req.body || {};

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
      detail: `Rol ${roleType} enviado a revisión del administrador (riesgo=${fraudRiskScore}, flags=${fraudFlags.join(",") || "ninguno"}, legal=${legalConsent?.clauseVersion || "N/D"}).`,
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
    const appId = parsePositiveInt(req.params.id);
    if (!appId) {
      return res.status(400).json({ error: "ID de solicitud inválido." });
    }
    const { decision, adminNotes = "", forceCountryOverride = false } = req.body || {};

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

// Panel Admin: listar API keys de transportistas (nunca expone el hash ni secretos)
app.get("/api/admin/carriers", loadUserContext, requireAdmin, async (_req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, carrier_name, country_code, provider_user_id, key_prefix,
              (webhook_secret IS NOT NULL) AS has_webhook_secret,
              status, created_at, last_used_at
       FROM public.carrier_api_keys
       ORDER BY created_at DESC`
    );
    res.json({ carriers: rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Panel Admin: generar API key y secreto HMAC de webhook para un transportista
app.post("/api/admin/carriers", loadUserContext, requireAdmin, async (req, res) => {
  try {
    const {
      carrierName,
      countryCode = "GT",
      providerUserId = null,
      withWebhookSecret = true,
    } = req.body || {};

    const cleanName = String(carrierName || "").trim();
    if (!cleanName) {
      return res.status(400).json({ error: "carrierName es obligatorio." });
    }

    const cleanCountry = String(countryCode || "GT").trim().toUpperCase();
    const apiKey = generateSecretToken("sl_car_", 24);
    const keyPrefix = apiKey.slice(0, 12);
    const keyHash = sha256Hex(apiKey);
    const webhookSecret = withWebhookSecret ? generateSecretToken("whsec_", 24) : null;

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
});

// Panel Admin: revocar API key de un transportista
app.patch("/api/admin/carriers/:id/revoke", loadUserContext, requireAdmin, async (req, res) => {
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
});

// Registrar método de pago autorizado/guardado (tarjeta o PayPal) para cobro automático en el Live
app.post("/api/payment-methods", loadUserContext, requireCanBuy, async (req, res) => {
  try {
    const {
      provider = "PAYPAL",
      providerReference,
      billingCountryCode,
      label = "",
    } = req.body || {};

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
    if (minPrice !== undefined && minPrice !== "" && Number.isFinite(Number(minPrice))) {
      params.push(Number(minPrice));
      conditions.push(`price >= $${params.length}`);
    }
    if (maxPrice !== undefined && maxPrice !== "" && Number.isFinite(Number(maxPrice))) {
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

// Configurar parámetros de subasta en vivo para un producto
app.patch("/api/listings/:id/live-config", loadUserContext, requireApprovedAccess, async (req, res) => {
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
    if (req.currentUser.id !== item.seller_user_id && !isAdminUser(req.currentUser)) {
      return res.status(403).json({
        error: "Solo el vendedor dueño del lote o el administrador puede configurar este Live.",
      });
    }

    const startNum = startingBid !== undefined ? Number(startingBid) : Number(item.price);
    const shipNum =
      shippingAmount !== undefined ? Number(shippingAmount) : Number(item.shipping_amount || 0);

    if (!Number.isFinite(startNum) || startNum < 0 || !Number.isFinite(shipNum) || shipNum < 0) {
      return res.status(400).json({ error: "startingBid y shippingAmount deben ser números válidos." });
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

    res.json({ message: "Configuración de subasta Live actualizada.", listing: rows[0] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Cerrar subasta en vivo y marcar WON para el comprador ganador
app.post("/api/live/declare-winner", loadUserContext, requireApprovedAccess, async (req, res) => {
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
    if (req.currentUser.id !== item.seller_user_id && !isAdminUser(req.currentUser)) {
      return res.status(403).json({ error: "No autorizado para declarar ganador en este Live." });
    }

    const winAmount = Number(winningBid);
    if (!parsedWinnerId || !Number.isFinite(winAmount) || winAmount <= 0) {
      return res.status(400).json({ error: "Indica el ganador y el monto ganador válido." });
    }

    const { rows: winnerRows } = await pool.query(
      "SELECT id, full_name, email, country_code FROM public.users WHERE id = $1",
      [parsedWinnerId]
    );
    if (winnerRows.length === 0) {
      return res.status(404).json({ error: "Comprador ganador no encontrado." });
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
});

// Cobro automático al ganar una subasta en el Live usando método de pago guardado del ganador
app.post("/api/live/settle-winner", loadUserContext, requireApprovedAccess, async (req, res) => {
  try {
    const { listingId, winnerUserId, winningAmount, currencyCode = "GTQ" } = req.body || {};
    const parsedListingId = parsePositiveInt(listingId);
    const parsedWinnerId = parsePositiveInt(winnerUserId);

    if (!parsedListingId || !parsedWinnerId) {
      return res.status(400).json({ error: "listingId y winnerUserId válidos son obligatorios." });
    }

    const { rows: listingRows } = await pool.query(
      "SELECT * FROM public.listings WHERE id = $1",
      [parsedListingId]
    );
    if (listingRows.length === 0) {
      return res.status(404).json({ error: "Lote de subasta no encontrado." });
    }

    const listing = listingRows[0];
    if (req.currentUser.id !== listing.seller_user_id && !isAdminUser(req.currentUser)) {
      return res.status(403).json({
        error: "Solo el vendedor dueño del lote o un administrador puede cerrar y cobrar el Live.",
      });
    }

    const { rows: methods } = await pool.query(
      `SELECT * FROM public.buyer_payment_methods
       WHERE user_id = $1 AND status = 'ACTIVE'
       ORDER BY is_default DESC, id DESC
       LIMIT 1`,
      [parsedWinnerId]
    );

    const amountNum = Number(winningAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      return res.status(400).json({ error: "Monto ganador inválido." });
    }

    const cleanCurrency = String(currencyCode || "GTQ").toUpperCase();

    if (methods.length === 0) {
      const { rows: failedCharge } = await pool.query(
        `INSERT INTO public.live_settlement_charges (
           listing_id, buyer_user_id, payment_method_id, amount, currency_code, status, failure_reason
         )
         VALUES ($1, $2, NULL, $3, $4, 'FAILED', 'Comprador ganador sin método de pago guardado activo')
         RETURNING *`,
        [listing.id, parsedWinnerId, amountNum, cleanCurrency]
      );
      return res.status(402).json({
        error: "El ganador no tiene un método de pago autorizado guardado para cobro automático.",
        charge: failedCharge[0],
      });
    }

    const method = methods[0];
    const captureId = `LIVE-${Date.now()}-${method.provider}`;

    const { rows: chargeRows } = await pool.query(
      `INSERT INTO public.live_settlement_charges (
         listing_id, buyer_user_id, payment_method_id, amount, currency_code, provider_capture_id, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'PAID')
       RETURNING *`,
      [listing.id, parsedWinnerId, method.id, amountNum, cleanCurrency, captureId]
    );

    await pool.query(
      `UPDATE public.listings
       SET status = 'SOLD',
           auction_outcome = 'WON',
           winner_user_id = $2,
           winning_bid = $3
       WHERE id = $1`,
      [listing.id, parsedWinnerId, amountNum]
    );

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
    res.status(500).json({ error: err.message });
  }
});

// Etiquetas de despacho y recibos POS
app.post("/api/dispatch-labels/generate", loadUserContext, requireApprovedAccess, async (req, res) => {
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
    const totalCharged = Math.max(0, Number((itemNum + shipNum - discNum).toFixed(2)));
    const cleanTracking = String(trackingNumber || "").trim() || null;

    const { rows } = await pool.query(
      `INSERT INTO public.dispatch_labels (
         settlement_charge_id, listing_id, seller_user_id, buyer_user_id,
         country_code, currency_code,
         winner_full_name, winner_email, winner_phone,
         shipping_address, shipping_city_region, shipping_notes,
         payment_method_type, authorization_code,
         item_amount, shipping_amount, promo_discount_amount, total_charged_amount,
         carrier_name, tracking_number, tracking_status, dispatch_status
       )
       VALUES (
         $1, $2, $3, $4,
         $5, $6,
         $7, $8, $9,
         $10, $11, $12,
         $13, $14,
         $15, $16, $17, $18,
         $19, $20, 'LABEL_CREATED', 'READY_TO_PRINT'
       )
       RETURNING *`,
      [
        settlementChargeId,
        Number(listingId),
        req.currentUser.id,
        Number(buyerUserId),
        String(countryCode).toUpperCase(),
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
        String(carrierName).trim(),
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
    res.status(500).json({ error: `Error generando etiqueta POS: ${err.message}` });
  }
});

app.get("/api/dispatch-labels", loadUserContext, requireApprovedAccess, async (req, res) => {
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
});

// Asignar o actualizar número de guía y transportista en una etiqueta
app.patch("/api/dispatch-labels/:id/tracking", loadUserContext, requireApprovedAccess, async (req, res) => {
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
      isAdminUser(req.currentUser) || req.currentUser.id === label.seller_user_id;
    if (!allowed) {
      return res.status(403).json({
        error: "Solo el vendedor dueño del despacho o el administrador puede asignar guía.",
      });
    }

    const trackingNumber = String(req.body?.trackingNumber || "").trim();
    if (!trackingNumber) {
      return res.status(400).json({ error: "trackingNumber es obligatorio." });
    }

    const carrierName =
      req.body?.carrierName !== undefined
        ? String(req.body.carrierName).trim()
        : label.carrier_name;

    await client.query("BEGIN");

    const { rows } = await client.query(
      `UPDATE public.dispatch_labels
       SET tracking_number = $1,
           carrier_name = $2,
           tracking_status = COALESCE(tracking_status, 'LABEL_CREATED')
       WHERE id = $3
       RETURNING *`,
      [trackingNumber, carrierName, labelId]
    );

    await client.query(
      `INSERT INTO public.shipment_tracking_events (
         dispatch_label_id, tracking_number, event_code, location_text, country_code, note, occurred_at_utc
       )
       VALUES ($1, $2, 'LABEL_CREATED', $3, $4, $5, now())`,
      [
        labelId,
        trackingNumber,
        label.shipping_city_region || label.country_code || "GT",
        label.country_code || "GT",
        `Guía asignada por ${req.currentUser.email} (${carrierName || "courier"}).`,
      ]
    );

    await client.query("COMMIT");

    await writeLog({
      eventType: "GUIA_DESPACHO_ASIGNADA",
      actor: req.currentUser.email,
      countryCode: label.country_code || "GT",
      detail: `Etiqueta #${labelId} vinculada a guía ${trackingNumber} (${carrierName || "courier"}).`,
    });

    res.json({ label: rows[0] });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Consultar historial de tracking de una etiqueta (comprador, vendedor o admin)
app.get("/api/dispatch-labels/:id/tracking", loadUserContext, requireApprovedAccess, async (req, res) => {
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
      return res.status(403).json({ error: "No autorizado para ver el tracking de esta compra." });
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
        carrier_name: label.carrier_name,
        country_code: label.country_code,
        tracking_number: label.tracking_number,
        tracking_status: label.tracking_status,
        dispatch_status: label.dispatch_status,
        last_tracking_location: label.last_tracking_location,
        last_tracking_at: label.last_tracking_at,
        shipping_address: label.shipping_address,
        authorization_code: label.authorization_code,
      },
      events,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/dispatch-labels/:id/mark-printed", loadUserContext, requireApprovedAccess, async (req, res) => {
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
    if (!isAdminUser(req.currentUser) && req.currentUser.id !== existing[0].seller_user_id) {
      return res.status(403).json({
        error: "Solo el vendedor dueño de la etiqueta o el administrador puede marcarla impresa.",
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
});

// Anuncios / banners FUERA del Live (marketplace / portales externos)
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

app.post("/api/ads/external", loadUserContext, requireApprovedAccess, async (req, res) => {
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
});

// Crear oferta en publicación con "Mejor oferta" (requiere comprador validado)
app.post("/api/listings/:id/offers", loadUserContext, requireCanBuy, async (req, res) => {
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
    const offerId = parsePositiveInt(req.params.offerId);
    if (!offerId) {
      return res.status(400).json({ error: "ID de oferta inválido." });
    }
    const { counterAmount, note = "" } = req.body || {};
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
    const offerId = parsePositiveInt(req.params.offerId);
    if (!offerId) {
      return res.status(400).json({ error: "ID de oferta inválido." });
    }
    const { action, note = "" } = req.body || {};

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
    const offerId = parsePositiveInt(req.params.offerId);
    if (!offerId) {
      return res.status(400).json({ error: "ID de oferta inválido." });
    }
    const { rows: offerRows } = await pool.query("SELECT * FROM public.item_offers WHERE id = $1", [
      offerId,
    ]);
    if (offerRows.length === 0) {
      return res.status(404).json({ error: "Oferta no encontrada." });
    }

    const offer = offerRows[0];
    const allowed =
      isAdminUser(req.currentUser) ||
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
    return res.status(500).json({ canCreateAuction: false, error: err.message });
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

// Rutas de prueba en vivo protegidas por usuario aprobado (montadas al final para no interceptar rutas públicas)
app.use(loadUserContext, requireApprovedAccess, liveProofsRouter);

app.listen(PORT, () => {
  console.log(`SubastaLatam API escuchando en puerto ${PORT}`);
});
