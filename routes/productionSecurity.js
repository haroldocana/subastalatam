import crypto from "crypto";
import express from "express";

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function hashPasswordScrypt(password) {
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

function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

function getClientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.trim()) {
    return fwd.split(",")[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || "unknown";
}

function maskEmail(email = "") {
  const clean = String(email || "").trim().toLowerCase();
  const [local, domain] = clean.split("@");
  if (!local || !domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

async function sendSecurityEmail({ to, subject, text, html }) {
  const resendKey = (process.env.RESEND_API_KEY || "").trim();
  const webhookUrl = (process.env.EMAIL_WEBHOOK_URL || "").trim();

  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from:
            process.env.EMAIL_FROM ||
            "SubastaLatam Seguridad <seguridad@subastalatam.com>",
          to: [to],
          subject,
          text,
          html,
        }),
      });
      if (res.ok) return { sent: true, provider: "resend" };
    } catch (err) {
      console.error("[SECURITY-EMAIL] Error Resend:", err.message);
    }
  }

  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, subject, text, html }),
      });
      if (res.ok) return { sent: true, provider: "webhook" };
    } catch (err) {
      console.error("[SECURITY-EMAIL] Error webhook:", err.message);
    }
  }

  return { sent: false, provider: "in_app_admin_assist" };
}

// =========================================================================
// 1. CABECERAS DE SEGURIDAD HTTP (Sin dependencias externas)
// =========================================================================
export function securityHeadersMiddleware(req, res, next) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
  // Permite cámara, micrófono y pagos en el propio origen para SubastaLatam Live
  res.setHeader(
    "Permissions-Policy",
    "camera=(self), microphone=(self), geolocation=(), payment=(self)"
  );

  const isHttps =
    req.secure ||
    String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
  if (isHttps) {
    res.setHeader(
      "Strict-Transport-Security",
      "max-age=31536000; includeSubDomains"
    );
  }

  res.removeHeader("X-Powered-By");
  next();
}

// =========================================================================
// 2. RATE LIMITER NATIVO POR VENTANA DESLIZANTE (Protege Auth, Pujas y Gemini)
// =========================================================================
function createSlidingRateLimiter({
  name,
  windowMs,
  maxRequests,
  keyFn,
  message,
  statsRef,
}) {
  const buckets = new Map();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }, Math.max(30_000, Math.min(windowMs, 300_000)));
  if (typeof cleanupTimer.unref === "function") cleanupTimer.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const key = keyFn ? keyFn(req) : getClientIp(req);
    const prev = buckets.get(key) || [];
    const recent = prev.filter((t) => now - t < windowMs);

    if (recent.length >= maxRequests) {
      const oldest = recent[0] || now;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((windowMs - (now - oldest)) / 1000)
      );

      if (statsRef) {
        statsRef.totalBlocked += 1;
        statsRef.byBucket[name] = (statsRef.byBucket[name] || 0) + 1;
        statsRef.lastBlockedAt = new Date().toISOString();
      }

      res.setHeader("Retry-After", String(retryAfterSec));
      res.setHeader("X-RateLimit-Limit", String(maxRequests));
      res.setHeader("X-RateLimit-Remaining", "0");
      return res.status(429).json({
        error:
          message ||
          `Demasiadas solicitudes. Intenta nuevamente en ${retryAfterSec} segundos.`,
        code: "RATE_LIMITED",
        retryAfterSeconds: retryAfterSec,
      });
    }

    recent.push(now);
    buckets.set(key, recent);
    res.setHeader("X-RateLimit-Limit", String(maxRequests));
    res.setHeader(
      "X-RateLimit-Remaining",
      String(Math.max(0, maxRequests - recent.length))
    );
    next();
  };
}

// =========================================================================
// 3. ROUTER DE SEGURIDAD DE PRODUCCIÓN, PASSWORD RESET Y WORKER DE SUBASTAS
// =========================================================================
export default function createProductionSecurityRouter({
  pool,
  loadUserContext,
  requireAdmin,
  writeLog,
}) {
  const router = express.Router();
  let schemaReadyPromise = null;

  const rateLimitStats = {
    startedAt: new Date().toISOString(),
    totalBlocked: 0,
    byBucket: {},
    lastBlockedAt: null,
  };

  const workerStats = {
    running: false,
    intervalSeconds: 60,
    lastRunAt: null,
    totalFinalized: 0,
    totalSold: 0,
    totalNoBids: 0,
    lastError: null,
  };

  // Registro en memoria SOLO para soporte manual del Admin cuando no hay RESEND_API_KEY
  // Nunca se expone al público; se borra automáticamente al expirar o usarse.
  const adminAssistCodes = new Map();

  function rememberAdminAssistCode(email, purpose, code, expiresAtIso) {
    const key = `${purpose}:${String(email).toLowerCase()}`;
    adminAssistCodes.set(key, {
      email: String(email).toLowerCase(),
      purpose,
      code,
      expiresAt: expiresAtIso,
      createdAt: new Date().toISOString(),
    });
  }

  function clearAdminAssistCode(email, purpose) {
    const key = `${purpose}:${String(email).toLowerCase()}`;
    adminAssistCodes.delete(key);
  }

  async function ensureSecuritySchema() {
    if (!schemaReadyPromise) {
      schemaReadyPromise = (async () => {
        await pool.query(`
          ALTER TABLE public.users
            ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
        `);

        await pool.query(`
          CREATE TABLE IF NOT EXISTS public.security_verification_codes (
            id BIGSERIAL PRIMARY KEY,
            user_id BIGINT REFERENCES public.users(id) ON DELETE CASCADE,
            email TEXT NOT NULL,
            purpose TEXT NOT NULL,
            code_hash TEXT NOT NULL,
            attempts INT NOT NULL DEFAULT 0,
            max_attempts INT NOT NULL DEFAULT 5,
            used_at TIMESTAMPTZ,
            expires_at TIMESTAMPTZ NOT NULL,
            requested_ip TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
        `);

        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_sec_codes_email_purpose
            ON public.security_verification_codes (LOWER(email), purpose, created_at DESC);
        `);
      })().catch((err) => {
        schemaReadyPromise = null;
        console.error("[SECURITY] Error preparando esquema:", err.message);
      });
    }
    return schemaReadyPromise;
  }

  ensureSecuritySchema();

  // Aplicar cabeceras HTTP a todas las rutas de la app
  router.use(securityHeadersMiddleware);

  // Rate limiters específicos por sensibilidad
  const authLimiter = createSlidingRateLimiter({
    name: "auth",
    windowMs: 15 * 60 * 1000,
    maxRequests: 20,
    message:
      "Demasiados intentos de autenticación o recuperación. Espera unos minutos e intenta de nuevo.",
    statsRef: rateLimitStats,
  });

  const aiLimiter = createSlidingRateLimiter({
    name: "ai",
    windowMs: 10 * 60 * 1000,
    maxRequests: 25,
    keyFn: (req) =>
      String(
        req.headers["x-user-email"] ||
          req.headers["x-user-id"] ||
          getClientIp(req)
      ).toLowerCase(),
    message:
      "Límite temporal de consultas IA alcanzado. Intenta nuevamente en unos minutos.",
    statsRef: rateLimitStats,
  });

  const biddingLimiter = createSlidingRateLimiter({
    name: "bidding",
    windowMs: 60 * 1000,
    maxRequests: 45,
    keyFn: (req) =>
      String(
        req.headers["x-user-id"] ||
          req.headers["x-user-email"] ||
          getClientIp(req)
      ).toLowerCase(),
    message:
      "Estás enviando pujas u ofertas demasiado rápido. Espera unos segundos.",
    statsRef: rateLimitStats,
  });

  router.use("/api/auth/login", authLimiter);
  router.use("/api/auth/register", authLimiter);
  router.use("/api/auth/forgot-password", authLimiter);
  router.use("/api/auth/reset-password", authLimiter);
  router.use("/api/auth/send-verification", authLimiter);
  router.use("/api/auth/verify-email", authLimiter);
  router.use("/api/ai", aiLimiter);
  router.use("/api/marketplace/auctions/:id/bid", biddingLimiter);
  router.use("/api/marketplace/counter-offers", biddingLimiter);

  // =========================================================================
  // 4. CONFIGURACIÓN RUNTIME DE PRODUCCIÓN (Sin datos demo mezclados)
  // =========================================================================
  router.get("/api/config/runtime", (_req, res) => {
    const allowDemoFallback =
      String(process.env.ALLOW_DEMO_FALLBACK || "").toLowerCase() === "true";

    res.json({
      productionCleanMode: !allowDemoFallback,
      allowDemoFallback,
      emailProviderConfigured: Boolean(
        process.env.RESEND_API_KEY || process.env.EMAIL_WEBHOOK_URL
      ),
      paypalEnv: process.env.PAYPAL_ENV === "live" ? "live" : "sandbox",
      version: "1.3.0",
    });
  });

  // =========================================================================
  // 5. RECUPERACIÓN DE CONTRASEÑA (Forgot Password + Reset Password)
  // =========================================================================
  router.post("/api/auth/forgot-password", async (req, res) => {
    try {
      await ensureSecuritySchema();
      const email = String(req.body?.email || "").trim().toLowerCase();
      if (!email || !email.includes("@")) {
        return res
          .status(400)
          .json({ error: "Ingresa un correo electrónico válido." });
      }

      const { rows: users } = await pool.query(
        `SELECT id, email, full_name, country_code
         FROM public.users
         WHERE LOWER(email) = $1
         LIMIT 1`,
        [email]
      );

      // Respuesta neutra para no revelar si el correo existe (protección contra enumeración)
      if (users.length === 0) {
        return res.json({
          ok: true,
          emailSent: false,
          deliveryMode: "neutral",
          message:
            "Si el correo está registrado en SubastaLatam, recibirás un código de recuperación de 6 dígitos (válido por 15 minutos).",
        });
      }

      const user = users[0];
      const code = generateSixDigitCode();
      const codeHash = sha256Hex(`reset:${email}:${code}`);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

      await pool.query(
        `UPDATE public.security_verification_codes
         SET used_at = now()
         WHERE LOWER(email) = $1
           AND purpose = 'PASSWORD_RESET'
           AND used_at IS NULL`,
        [email]
      );

      await pool.query(
        `INSERT INTO public.security_verification_codes (
           user_id, email, purpose, code_hash, expires_at, requested_ip
         )
         VALUES ($1, $2, 'PASSWORD_RESET', $3, $4, $5)`,
        [user.id, email, codeHash, expiresAt.toISOString(), getClientIp(req)]
      );

      const mailResult = await sendSecurityEmail({
        to: email,
        subject: "Código de recuperación de contraseña — SubastaLatam",
        text: `Hola ${user.full_name || ""}, tu código de recuperación de contraseña en SubastaLatam es: ${code}. Expira en 15 minutos. Si no solicitaste esto, ignora este mensaje.`,
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin-top:0;color:#0f172a;">Recuperación de contraseña</h2>
          <p>Hola <strong>${user.full_name || email}</strong>,</p>
          <p>Usa este código de 6 dígitos para crear tu nueva contraseña en <strong>SubastaLatam</strong>:</p>
          <div style="font-size:30px;font-weight:900;letter-spacing:6px;text-align:center;padding:14px;background:#f8fafc;border-radius:10px;border:1px solid #cbd5e1;color:#1d4ed8;">${code}</div>
          <p style="font-size:12px;color:#64748b;margin-top:14px;">Este código vence en 15 minutos. Nunca compartas este código con terceros.</p>
        </div>`,
      });

      if (!mailResult.sent) {
        rememberAdminAssistCode(
          email,
          "PASSWORD_RESET",
          code,
          expiresAt.toISOString()
        );
      }

      if (writeLog) {
        await writeLog({
          eventType: "PASSWORD_RESET_REQUESTED",
          actor: email,
          countryCode: user.country_code || "GT",
          detail: `Solicitud de recuperación de contraseña (${mailResult.provider}) para ${maskEmail(email)}.`,
        });
      }

      return res.json({
        ok: true,
        emailSent: mailResult.sent,
        deliveryMode: mailResult.provider,
        expiresInMinutes: 15,
        message: mailResult.sent
          ? "Enviamos un código de 6 dígitos a tu correo electrónico. Revisa tu bandeja de entrada o spam."
          : "Código generado. Como el servidor no tiene correo saliente configurado aún, solicita tu código temporal al soporte/administrador de SubastaLatam.",
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  router.post("/api/auth/reset-password", async (req, res) => {
    try {
      await ensureSecuritySchema();
      const email = String(req.body?.email || "").trim().toLowerCase();
      const code = String(req.body?.code || "").trim();
      const newPassword = String(req.body?.newPassword || "");

      if (!email || !email.includes("@")) {
        return res.status(400).json({ error: "Correo electrónico inválido." });
      }
      if (!/^\d{6}$/.test(code)) {
        return res
          .status(400)
          .json({ error: "El código de recuperación debe tener 6 dígitos." });
      }
      if (newPassword.length < 8) {
        return res.status(400).json({
          error: "La nueva contraseña debe tener al menos 8 caracteres.",
        });
      }

      const { rows } = await pool.query(
        `SELECT *
         FROM public.security_verification_codes
         WHERE LOWER(email) = $1
           AND purpose = 'PASSWORD_RESET'
           AND used_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`,
        [email]
      );

      if (rows.length === 0) {
        return res.status(400).json({
          error: "No hay un código activo para este correo. Solicita uno nuevo.",
        });
      }

      const record = rows[0];
      if (new Date(record.expires_at).getTime() < Date.now()) {
        return res.status(400).json({
          error: "El código expiró. Solicita un código nuevo.",
        });
      }
      if (Number(record.attempts) >= Number(record.max_attempts || 5)) {
        return res.status(429).json({
          error:
            "Demasiados intentos incorrectos con este código. Solicita uno nuevo.",
        });
      }

      const expectedHash = sha256Hex(`reset:${email}:${code}`);
      const bufA = Buffer.from(record.code_hash, "hex");
      const bufB = Buffer.from(expectedHash, "hex");
      const matches =
        bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);

      if (!matches) {
        await pool.query(
          `UPDATE public.security_verification_codes
           SET attempts = attempts + 1
           WHERE id = $1`,
          [record.id]
        );
        return res.status(400).json({
          error: "Código incorrecto. Verifica los 6 dígitos e intenta de nuevo.",
        });
      }

      const newHash = await hashPasswordScrypt(newPassword);

      await pool.query(
        `UPDATE public.users
         SET password_hash = $1,
             password_updated_at = now(),
             updated_at = now()
         WHERE LOWER(email) = $2`,
        [newHash, email]
      );

      await pool.query(
        `UPDATE public.security_verification_codes
         SET used_at = now()
         WHERE id = $1`,
        [record.id]
      );

      clearAdminAssistCode(email, "PASSWORD_RESET");

      if (writeLog) {
        await writeLog({
          eventType: "PASSWORD_RESET_COMPLETED",
          actor: email,
          countryCode: "GT",
          detail: `Contraseña restablecida correctamente mediante código de verificación para ${maskEmail(email)}.`,
        });
      }

      return res.json({
        ok: true,
        message:
          "Contraseña actualizada con éxito. Ya puedes iniciar sesión con tu nueva contraseña.",
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  // =========================================================================
  // 6. VERIFICACIÓN DE CORREO ELECTRÓNICO (Usuario autenticado)
  // =========================================================================
  router.post(
    "/api/auth/send-verification",
    loadUserContext,
    async (req, res) => {
      try {
        await ensureSecuritySchema();
        if (!req.currentUser?.id || !req.currentUser?.email) {
          return res
            .status(401)
            .json({ error: "Inicia sesión para verificar tu correo." });
        }

        const email = String(req.currentUser.email).trim().toLowerCase();
        const code = generateSixDigitCode();
        const codeHash = sha256Hex(`verify:${email}:${code}`);
        const expiresAt = new Date(Date.now() + 20 * 60 * 1000);

        await pool.query(
          `UPDATE public.security_verification_codes
           SET used_at = now()
           WHERE LOWER(email) = $1
             AND purpose = 'EMAIL_VERIFY'
             AND used_at IS NULL`,
          [email]
        );

        await pool.query(
          `INSERT INTO public.security_verification_codes (
             user_id, email, purpose, code_hash, expires_at, requested_ip
           )
           VALUES ($1, $2, 'EMAIL_VERIFY', $3, $4, $5)`,
          [
            req.currentUser.id,
            email,
            codeHash,
            expiresAt.toISOString(),
            getClientIp(req),
          ]
        );

        const mailResult = await sendSecurityEmail({
          to: email,
          subject: "Verifica tu correo en SubastaLatam",
          text: `Tu código de verificación de correo en SubastaLatam es: ${code}. Válido por 20 minutos.`,
          html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">
            <h2 style="margin-top:0;color:#0f172a;">Verifica tu correo electrónico</h2>
            <p>Ingresa este código de 6 dígitos en SubastaLatam:</p>
            <div style="font-size:30px;font-weight:900;letter-spacing:6px;text-align:center;padding:14px;background:#f0fdf4;border-radius:10px;border:1px solid #86efac;color:#15803d;">${code}</div>
            <p style="font-size:12px;color:#64748b;margin-top:14px;">Válido por 20 minutos.</p>
          </div>`,
        });

        if (!mailResult.sent) {
          rememberAdminAssistCode(
            email,
            "EMAIL_VERIFY",
            code,
            expiresAt.toISOString()
          );
        }

        return res.json({
          ok: true,
          emailSent: mailResult.sent,
          deliveryMode: mailResult.provider,
          message: mailResult.sent
            ? "Código de verificación enviado a tu correo electrónico."
            : "Código generado. Si aún no hay correo saliente en Render, el administrador puede confirmarlo desde el panel de seguridad.",
        });
      } catch (err) {
        return res.status(500).json({ error: err.message });
      }
    }
  );

  router.post("/api/auth/verify-email", loadUserContext, async (req, res) => {
    try {
      await ensureSecuritySchema();
      if (!req.currentUser?.id || !req.currentUser?.email) {
        return res
          .status(401)
          .json({ error: "Inicia sesión para verificar tu correo." });
      }

      const email = String(req.currentUser.email).trim().toLowerCase();
      const code = String(req.body?.code || "").trim();
      if (!/^\d{6}$/.test(code)) {
        return res
          .status(400)
          .json({ error: "El código de verificación debe tener 6 dígitos." });
      }

      const { rows } = await pool.query(
        `SELECT *
         FROM public.security_verification_codes
         WHERE LOWER(email) = $1
           AND purpose = 'EMAIL_VERIFY'
           AND used_at IS NULL
         ORDER BY created_at DESC
         LIMIT 1`,
        [email]
      );

      if (rows.length === 0) {
        return res.status(400).json({
          error: "No hay código de verificación pendiente. Solicita uno nuevo.",
        });
      }

      const record = rows[0];
      if (new Date(record.expires_at).getTime() < Date.now()) {
        return res
          .status(400)
          .json({ error: "El código expiró. Solicita uno nuevo." });
      }
      if (Number(record.attempts) >= Number(record.max_attempts || 5)) {
        return res.status(429).json({
          error: "Demasiados intentos incorrectos. Solicita un nuevo código.",
        });
      }

      const expectedHash = sha256Hex(`verify:${email}:${code}`);
      const bufA = Buffer.from(record.code_hash, "hex");
      const bufB = Buffer.from(expectedHash, "hex");
      const matches =
        bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);

      if (!matches) {
        await pool.query(
          `UPDATE public.security_verification_codes
           SET attempts = attempts + 1
           WHERE id = $1`,
          [record.id]
        );
        return res.status(400).json({ error: "Código incorrecto." });
      }

      await pool.query(
        `UPDATE public.users
         SET email_verified = TRUE,
             email_verified_at = now(),
             updated_at = now()
         WHERE id = $1`,
        [req.currentUser.id]
      );

      await pool.query(
        `UPDATE public.security_verification_codes
         SET used_at = now()
         WHERE id = $1`,
        [record.id]
      );

      clearAdminAssistCode(email, "EMAIL_VERIFY");

      if (writeLog) {
        await writeLog({
          eventType: "EMAIL_VERIFIED",
          actor: email,
          countryCode: req.currentUser.country_code || "GT",
          detail: `Correo electrónico verificado correctamente para ${maskEmail(email)}.`,
        });
      }

      return res.json({
        ok: true,
        email_verified: true,
        message: "Correo electrónico verificado correctamente.",
      });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  });

  // =========================================================================
  // 7. PANEL ADMIN DE SEGURIDAD Y CÓDIGOS DE ASISTENCIA
  // =========================================================================
  router.get(
    "/api/admin/security/overview",
    loadUserContext,
    requireAdmin,
    async (_req, res) => {
      try {
        const nowMs = Date.now();
        const activeAssistCodes = [];
        for (const [key, item] of adminAssistCodes.entries()) {
          if (new Date(item.expiresAt).getTime() <= nowMs) {
            adminAssistCodes.delete(key);
          } else {
            activeAssistCodes.push(item);
          }
        }

        res.json({
          environment: {
            nodeEnv: process.env.NODE_ENV || "development",
            jwtSecretConfigured:
              (process.env.AUTH_JWT_SECRET || "").trim().length >= 16,
            paypalEnv: process.env.PAYPAL_ENV === "live" ? "live" : "sandbox",
            paypalWebhookConfigured: Boolean(process.env.PAYPAL_WEBHOOK_ID),
            emailProviderConfigured: Boolean(
              process.env.RESEND_API_KEY || process.env.EMAIL_WEBHOOK_URL
            ),
            geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
            wasabiConfigured: Boolean(
              process.env.WASABI_ACCESS_KEY_ID &&
                process.env.WASABI_SECRET_ACCESS_KEY &&
                process.env.WASABI_BUCKET
            ),
            legacyHeaderAuthEnabled:
              String(process.env.ALLOW_LEGACY_HEADER_AUTH || "").toLowerCase() ===
              "true",
          },
          rateLimitStats,
          auctionWorker: workerStats,
          pendingAdminAssistCodes: activeAssistCodes,
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // =========================================================================
  // 8. WORKER AUTOMÁTICO CADA 60s PARA FINALIZAR SUBASTAS DE 6 DÍAS VENCIDAS
  //    (Cierra subastas en 00:00:00 aunque ningún usuario tenga la página abierta)
  // =========================================================================
  async function sweepExpiredMarketplaceAuctions() {
    if (workerStats.running) return;
    workerStats.running = true;
    workerStats.lastRunAt = new Date().toISOString();

    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const { rows: expired } = await client.query(`
        SELECT id, title, country_code, currency_code,
               bids_count, current_bidder_id, current_bidder_name, current_bid_amount
        FROM public.listings
        WHERE status = 'ACTIVE'
          AND auction_ends_at IS NOT NULL
          AND auction_ends_at <= now()
        ORDER BY auction_ends_at ASC
        LIMIT 25
        FOR UPDATE SKIP LOCKED
      `);

      const logQueue = [];

      for (const item of expired) {
        const hasBids =
          Number(item.bids_count || 0) > 0 && item.current_bidder_id != null;
        const newStatus = hasBids ? "SOLD" : "ENDED_NO_BIDS";

        await client.query(
          `UPDATE public.listings
           SET status = $1,
               winner_user_id = CASE WHEN $2::boolean THEN current_bidder_id ELSE NULL END,
               winner_name = CASE WHEN $2::boolean THEN current_bidder_name ELSE NULL END,
               winning_amount = CASE WHEN $2::boolean THEN current_bid_amount ELSE NULL END
           WHERE id = $3`,
          [newStatus, hasBids, item.id]
        );

        workerStats.totalFinalized += 1;
        if (hasBids) {
          workerStats.totalSold += 1;
        } else {
          workerStats.totalNoBids += 1;
        }

        logQueue.push({
          eventType: hasBids
            ? "SUBASTA_MARKETPLACE_GANADA"
            : "SUBASTA_MARKETPLACE_SIN_PUJAS",
          actor: hasBids ? item.current_bidder_name || "Comprador" : "SYSTEM",
          countryCode: item.country_code || "GT",
          detail: hasBids
            ? `[Worker automático] Subasta #${item.id} "${item.title}" finalizada en 00:00:00. Ganador: ${item.current_bidder_name} por ${item.currency_code || "GTQ"} ${item.current_bid_amount}.`
            : `[Worker automático] Subasta #${item.id} "${item.title}" finalizada sin pujas.`,
        });
      }

      await client.query("COMMIT");

      if (writeLog) {
        for (const entry of logQueue) {
          await writeLog(entry);
        }
      }

      workerStats.lastError = null;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Ignorar error de rollback si la conexión ya se cerró
      }
      if (!String(err.message || "").includes("auction_ends_at")) {
        workerStats.lastError = err.message;
        console.error("[AUCTION-WORKER] Error cerrando subastas:", err.message);
      }
    } finally {
      client.release();
      workerStats.running = false;
    }
  }

  const bootTimer = setTimeout(() => {
    sweepExpiredMarketplaceAuctions();
  }, 15_000);
  if (typeof bootTimer.unref === "function") bootTimer.unref();

  const sweepTimer = setInterval(() => {
    sweepExpiredMarketplaceAuctions();
  }, 60_000);
  if (typeof sweepTimer.unref === "function") sweepTimer.unref();

  return router;
}
