import crypto from "crypto";
import express from "express";
import multer from "multer";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";

const ALLOWED_PROOF_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const RECURRENTE_API_BASE = (
  process.env.RECURRENTE_API_BASE || "https://app.recurrente.com/api"
).replace(/\/+$/, "");

const uploadProof = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB por captura de boleta
});

function createWasabiClient() {
  return new S3Client({
    region: process.env.WASABI_REGION || "us-central-1",
    endpoint:
      process.env.WASABI_ENDPOINT || "https://s3.us-central-1.wasabisys.com",
    credentials: {
      accessKeyId: process.env.WASABI_ACCESS_KEY_ID || "",
      secretAccessKey: process.env.WASABI_SECRET_ACCESS_KEY || "",
    },
    forcePathStyle: true,
  });
}

function handleProofUpload(req, res, next) {
  uploadProof.single("receipt")(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: "La imagen de la boleta excede el tamaño máximo de 8 MB.",
      });
    }
    return res
      .status(400)
      .json({ error: `Error procesando imagen de boleta: ${err.message}` });
  });
}

const uploadKycCard = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 3 },
});

function handleKycCardUpload(req, res, next) {
  uploadKycCard.fields([
    { name: "dpiFront", maxCount: 1 },
    { name: "selfieDpi", maxCount: 1 },
    { name: "cardMaskedPhoto", maxCount: 1 },
  ])(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        error: "Una de las fotos de verificación excede el límite de 8 MB.",
      });
    }
    return res
      .status(400)
      .json({ error: `Error procesando archivos KYC: ${err.message}` });
  });
}

function normalizeTextTokens(str) {
  return String(str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function computeNameMatchScore(nameA, nameB) {
  const tokensA = normalizeTextTokens(nameA);
  const tokensB = normalizeTextTokens(nameB);
  if (tokensA.length === 0 || tokensB.length === 0) return 0;
  const setB = new Set(tokensB);
  let hits = 0;
  for (const t of tokensA) {
    if (setB.has(t)) hits += 1;
  }
  const denom = Math.max(Math.min(tokensA.length, tokensB.length), 1);
  return Math.min(100, Math.round((hits / denom) * 100));
}

function validateGuatemalaDpi(rawDigits) {
  const digits = String(rawDigits || "").replace(/\D/g, "");
  if (digits.length !== 13) {
    return { valid: false, digits, reason: "El DPI de Guatemala debe tener exactamente 13 dígitos numéricos." };
  }
  const depto = Number(digits.slice(9, 11));
  const muni = Number(digits.slice(11, 13));
  if (depto < 1 || depto > 22 || muni < 1 || muni > 34) {
    return {
      valid: false,
      digits,
      reason: "Los últimos 4 dígitos del DPI (código de departamento/municipio en Guatemala) no son válidos.",
    };
  }
  return { valid: true, digits, reason: null };
}

function maskDocumentNumber(digits) {
  const clean = String(digits || "").replace(/\s+/g, "");
  if (clean.length <= 6) return "••••" + clean.slice(-2);
  return `${clean.slice(0, 4)}${"•".repeat(Math.max(2, clean.length - 8))}${clean.slice(-4)}`;
}

async function analyzeDpiCardWithGemini({
  dpiFile,
  selfieFile,
  cardFile,
  declaredFullName,
  cardholderName,
  cardLast4,
  cardBrand,
  countryCode,
  documentType,
  geminiApiKey,
  geminiModel,
}) {
  if (!geminiApiKey || !dpiFile) {
    return null;
  }
  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      geminiModel || "gemini-2.5-flash"
    )}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;

    const parts = [
      {
        text: [
          "Eres un auditor antifraude KYC (Conoce a tu Cliente) y PCI-DSS para Guatemala y Latinoamérica.",
          `País: ${countryCode}, Tipo documento: ${documentType}.`,
          `Nombre declarado del titular: "${declaredFullName}".`,
          `Nombre declarado impreso en la tarjeta (${cardBrand}, últimos 4 dígitos ${cardLast4}): "${cardholderName}".`,
          "Se adjuntan en orden: (1) Foto del DPI/Documento, y opcionalmente (2) Selfie sosteniendo el DPI y/o (3) Foto de la tarjeta con primeros 12 dígitos tapados.",
          "Verifica visualmente autenticidad, legibilidad, coincidencia del nombre en DPI vs tarjeta, si la selfie corresponde a la persona del DPI, si los últimos 4 dígitos coinciden y si por error quedaron expuestos los 16 dígitos completos de la tarjeta.",
          "Devuelve EXCLUSIVAMENTE JSON válido con este esquema:",
          "{",
          '  "dpiLooksAuthentic": true,',
          '  "dpiNameExtracted": "nombre completo visible en el documento o null",',
          '  "dpiNumberLast4": "últimos 4 dígitos visibles del DPI o null",',
          '  "selfieMatchesDpi": true,',
          '  "cardNameExtracted": "nombre visible en la tarjeta o null",',
          '  "cardLast4Matches": true,',
          '  "fullPanExposed": false,',
          '  "tamperingSuspected": false,',
          '  "nameMatchScore": 0-100,',
          '  "riskScore": 0-100,',
          '  "summary": "resumen ejecutivo antifraude en español (máximo 180 caracteres)"',
          "}",
        ].join("\n"),
      },
      {
        inline_data: {
          mime_type: String(dpiFile.mimetype || "image/jpeg").toLowerCase(),
          data: dpiFile.buffer.toString("base64"),
        },
      },
    ];

    if (selfieFile?.buffer) {
      parts.push({
        inline_data: {
          mime_type: String(selfieFile.mimetype || "image/jpeg").toLowerCase(),
          data: selfieFile.buffer.toString("base64"),
        },
      });
    }
    if (cardFile?.buffer) {
      parts.push({
        inline_data: {
          mime_type: String(cardFile.mimetype || "image/jpeg").toLowerCase(),
          data: cardFile.buffer.toString("base64"),
        },
      });
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((pt) => pt.text || "")
        .join("")
        .trim() || "";
    if (!rawText) return null;
    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    return JSON.parse(cleaned);
  } catch (err) {
    console.warn("[LOCAL_PAYMENTS] Gemini KYC DPI+Card fallback:", err.message);
    return null;
  }
}

function parsePositiveInt(value) {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function parsePositiveMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Number(num.toFixed(2));
}

function buildOrderReferenceCode(orderId) {
  return `SL-ORD-${orderId}`;
}

function buildWalletReferenceCode(userId) {
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `SL-WAL-${userId}-${suffix}`;
}

async function analyzeReceiptWithGemini({
  buffer,
  mimeType,
  declaredAmount,
  currencyCode,
  expectedReference,
  geminiApiKey,
  geminiModel,
}) {
  if (!geminiApiKey || !buffer) {
    return {
      aiExtracted: null,
      aiConfidence: null,
      aiMatchStatus: "NOT_RUN",
    };
  }

  try {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      geminiModel || "gemini-2.5-flash"
    )}:generateContent?key=${encodeURIComponent(geminiApiKey)}`;

    const prompt = [
      "Eres un auditor antifraude bancario para Guatemala y Latinoamérica.",
      "Analiza la imagen de esta boleta/comprobante de transferencia o depósito bancario.",
      `El usuario declaró haber transferido ${currencyCode} ${declaredAmount} con referencia esperada "${expectedReference || ""}".`,
      "Devuelve EXCLUSIVAMENTE JSON válido con este esquema exacto:",
      "{",
      '  "isBankReceipt": true,',
      '  "bankName": "nombre del banco detectado o null",',
      '  "amount": 535.00,',
      '  "currency": "GTQ o USD",',
      '  "receiptNumber": "número de autorización, boleta o referencia bancaria o null",',
      '  "dateText": "fecha y hora visible o null",',
      '  "destinationHint": "últimos dígitos o titular destino si es visible o null",',
      '  "confidence": 0-100,',
      '  "notes": "breve resumen en español (máximo 160 caracteres) indicando si coincide con el monto declarado o si hay anomalías"',
      "}",
    ].join("\n");

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: mimeType,
                  data: buffer.toString("base64"),
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      return { aiExtracted: null, aiConfidence: null, aiMatchStatus: "NOT_RUN" };
    }

    const data = await res.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "";
    if (!rawText) {
      return {
        aiExtracted: null,
        aiConfidence: 0,
        aiMatchStatus: "UNREADABLE",
      };
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned);
    const detectedAmount = Number(parsed?.amount);
    const confidence = Math.max(
      0,
      Math.min(100, Number(parsed?.confidence) || 0)
    );

    let aiMatchStatus = "UNREADABLE";
    if (parsed?.isBankReceipt === false) {
      aiMatchStatus = "MISMATCH";
    } else if (Number.isFinite(detectedAmount) && detectedAmount > 0) {
      const diff = Math.abs(detectedAmount - Number(declaredAmount));
      const tolerance = Math.max(1, Number(declaredAmount) * 0.02);
      aiMatchStatus = diff <= tolerance ? "MATCHED" : "MISMATCH";
    }

    return {
      aiExtracted: parsed,
      aiConfidence: Number(confidence.toFixed(2)),
      aiMatchStatus,
    };
  } catch (err) {
    console.warn("[LOCAL_PAYMENTS] Gemini OCR fallback:", err.message);
    return { aiExtracted: null, aiConfidence: null, aiMatchStatus: "NOT_RUN" };
  }
}

export default function createLocalPaymentsRouter({
  pool,
  loadUserContext,
  requireApprovedAccess,
  requireCanBuy,
  requireAdmin,
  isAdminUser,
  writeLog,
  geminiApiKey = process.env.GEMINI_API_KEY || "",
  geminiModel = process.env.GEMINI_MODEL || "gemini-2.5-flash",
}) {
  const router = express.Router();
  const s3 = createWasabiClient();
  const wasabiBucket = process.env.WASABI_BUCKET || "";
  const frontendUrl = (
    process.env.FRONTEND_URL || "https://subastalatam.onrender.com"
  ).replace(/\/+$/, "");

  function isRecurrenteConfigured() {
    return Boolean(
      (process.env.RECURRENTE_PUBLIC_KEY || "").trim() &&
        (process.env.RECURRENTE_SECRET_KEY || "").trim()
    );
  }

  async function uploadReceiptToWasabi(userId, file) {
    const mimeType = String(file.mimetype || "").toLowerCase();
    const sha256 = crypto
      .createHash("sha256")
      .update(file.buffer)
      .digest("hex");

    if (
      !wasabiBucket ||
      !process.env.WASABI_ACCESS_KEY_ID ||
      !process.env.WASABI_SECRET_ACCESS_KEY
    ) {
      return {
        imageKey: null,
        imageUrl: null,
        sha256,
        storageWarning: "Wasabi S3 no configurado; se guardó solo el hash SHA-256.",
      };
    }

    const ext =
      mimeType === "image/png"
        ? "png"
        : mimeType === "image/webp"
        ? "webp"
        : "jpg";
    const rand = crypto.randomBytes(6).toString("hex");
    const imageKey = `payment-proofs/${userId}/${Date.now()}-${rand}.${ext}`;

    await s3.send(
      new PutObjectCommand({
        Bucket: wasabiBucket,
        Key: imageKey,
        Body: file.buffer,
        ContentType: mimeType,
        Metadata: {
          uploader: String(userId),
          sha256,
        },
      })
    );

    return {
      imageKey,
      imageUrl: `/api/payments/local/proof-image?key=${encodeURIComponent(
        imageKey
      )}`,
      sha256,
      storageWarning: null,
    };
  }

  async function uploadPrivateDocToWasabi(prefix, userId, file) {
    if (!file?.buffer) return { key: null, url: null, sha256: null };
    const mimeType = String(file.mimetype || "").toLowerCase();
    const sha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
    if (
      !wasabiBucket ||
      !process.env.WASABI_ACCESS_KEY_ID ||
      !process.env.WASABI_SECRET_ACCESS_KEY
    ) {
      return { key: null, url: null, sha256 };
    }
    const ext =
      mimeType === "image/png"
        ? "png"
        : mimeType === "image/webp"
        ? "webp"
        : "jpg";
    const rand = crypto.randomBytes(6).toString("hex");
    const key = `${prefix}/${userId}/${Date.now()}-${rand}.${ext}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: wasabiBucket,
        Key: key,
        Body: file.buffer,
        ContentType: mimeType,
        Metadata: { uploader: String(userId), sha256 },
      })
    );
    return {
      key,
      url: `/api/payments/kyc-card/doc-image?key=${encodeURIComponent(key)}`,
      sha256,
    };
  }

  async function requireDpiCardVerified(req, res, next) {
    try {
      if (!req.currentUser) {
        return res.status(401).json({ error: "Inicia sesión para continuar." });
      }
      if (isAdminUser(req.currentUser)) return next();

      const { rows } = await pool.query(
        `SELECT dpi_card_verified, verified_card_last4, verified_card_brand
         FROM public.users
         WHERE id = $1
         LIMIT 1`,
        [req.currentUser.id]
      );
      if (rows[0]?.dpi_card_verified) {
        return next();
      }
      return res.status(403).json({
        code: "DPI_CARD_VERIFICATION_REQUIRED",
        error:
          "Seguridad antifraude obligatoria: primero completa tu validación de DPI + titularidad de tarjeta (últimos 4 dígitos + foto DPI/Selfie) antes de pagar con Visa/Mastercard local.",
      });
    } catch (err) {
      return res.status(500).json({
        error: `Error verificando estado KYC DPI + Tarjeta: ${err.message}`,
      });
    }
  }

  async function createDispatchLabelForOrder(order, paymentLabel, authCode) {
    let dispatchLabel = null;
    try {
      const { rows: buyerRows } = await pool.query(
        "SELECT full_name, email FROM public.users WHERE id = $1 LIMIT 1",
        [order.buyer_user_id]
      );
      const buyer = buyerRows[0] || {
        full_name: "Comprador",
        email: "comprador@subastalatam",
      };

      const trackingNumber = `SL-${(order.country_code || "GT").toUpperCase()}-${Date.now()
        .toString(36)
        .toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
      const routeSummary = `Origen vendedor verificado -> Destino ${
        order.country_code || "GT"
      }`;

      const { rows: dlRows } = await pool.query(
        `INSERT INTO public.dispatch_labels (
           listing_id, seller_user_id, buyer_user_id,
           country_code, currency_code,
           winner_full_name, winner_email, winner_phone,
           shipping_address, shipping_city_region, shipping_notes,
           payment_method_type, authorization_code,
           item_amount, shipping_amount, promo_discount_amount, total_charged_amount,
           carrier_name, tracking_number, tracking_status, dispatch_status,
           committed_eta_text, carrier_route_summary
         )
         VALUES (
           $1, $2, $3,
           $4, $5,
           $6, $7, $8,
           $9, $10, $11,
           $12, $13,
           $14, $15, 0, $16,
           $17, $18, 'LABEL_CREATED', 'READY_TO_PRINT',
           $19, $20
         )
         RETURNING *`,
        [
          order.listing_id,
          order.seller_user_id,
          order.buyer_user_id,
          order.country_code || "GT",
          order.currency_code || "GTQ",
          buyer.full_name || buyer.email,
          buyer.email,
          "Ver perfil",
          order.shipping_address || "Dirección registrada en perfil",
          order.country_code || "GT",
          `Orden #${order.id} (${paymentLabel})`,
          paymentLabel,
          String(authCode || `ORD-${order.id}`).slice(0, 80),
          order.item_amount,
          order.shipping_amount,
          order.total_amount,
          order.carrier_name || "Courier SubastaLatam",
          trackingNumber,
          order.committed_eta_text || "24 a 72 horas",
          routeSummary,
        ]
      );
      dispatchLabel = dlRows[0] || null;

      if (dispatchLabel) {
        await pool.query(
          `INSERT INTO public.shipment_tracking_events (
             dispatch_label_id, tracking_number, carrier_name, event_code,
             event_description, location_text, event_time
           )
           VALUES ($1, $2, $3, 'LABEL_CREATED', $4, $5, now())`,
          [
            dispatchLabel.id,
            trackingNumber,
            dispatchLabel.carrier_name,
            `Pago confirmado (${paymentLabel} · ${authCode}). Guía creada con ETA: ${
              order.committed_eta_text || "24 a 72 horas"
            }.`,
            order.country_code || "GT",
          ]
        );

        await pool.query(
          `UPDATE public.marketplace_orders
           SET dispatch_label_id = $1, updated_at = now()
           WHERE id = $2`,
          [dispatchLabel.id, order.id]
        );
      }
    } catch (err) {
      console.warn(
        "[LOCAL_PAYMENTS] Aviso al generar dispatch_label:",
        err.message
      );
    }
    return dispatchLabel;
  }

  async function finalizeOrderPaid({
    orderId,
    paymentLabel,
    externalRef,
    actorEmail,
    localProofId = null,
  }) {
    const { rows: orderRows } = await pool.query(
      "SELECT * FROM public.marketplace_orders WHERE id = $1 LIMIT 1",
      [orderId]
    );
    if (orderRows.length === 0) return { order: null, dispatchLabel: null };
    const existing = orderRows[0];

    if (existing.payment_status === "PAID") {
      return { order: existing, dispatchLabel: null, alreadyPaid: true };
    }

    const { rows: updated } = await pool.query(
      `UPDATE public.marketplace_orders
       SET payment_status = 'PAID',
           escrow_status = 'HELD_UNTIL_DELIVERED',
           external_payment_ref = COALESCE($1, external_payment_ref),
           local_proof_id = COALESCE($2, local_proof_id),
           payment_method_label = COALESCE($3, payment_method_label),
           paid_at = now(),
           updated_at = now()
       WHERE id = $4
       RETURNING *`,
      [externalRef || null, localProofId, paymentLabel, orderId]
    );
    const paidOrder = updated[0];

    if (paidOrder.sale_channel !== "RENTAL") {
      await pool.query(
        `UPDATE public.listings
         SET status = 'SOLD',
             winner_user_id = $2,
             winning_bid = $3
         WHERE id = $1`,
        [paidOrder.listing_id, paidOrder.buyer_user_id, paidOrder.item_amount]
      );
    }

    const dispatchLabel = await createDispatchLabelForOrder(
      paidOrder,
      paymentLabel,
      externalRef || `ORD-${paidOrder.id}`
    );

    await writeLog({
      eventType: "PAGO_LOCAL_CONFIRMADO",
      actor: actorEmail || "system",
      countryCode: paidOrder.country_code || "GT",
      detail: `Orden #${paidOrder.id} pagada vía ${paymentLabel} (${paidOrder.currency_code} ${paidOrder.total_amount}). Ref: ${
        externalRef || "N/A"
      }. Guía: ${dispatchLabel?.tracking_number || "pendiente"}.`,
    });

    return { order: paidOrder, dispatchLabel, alreadyPaid: false };
  }

  async function creditWalletAtomic({
    userId,
    countryCode = "GT",
    currencyCode = "GTQ",
    amount,
    entryType,
    referenceType,
    referenceId,
    description,
  }) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const cur = String(currencyCode || "GTQ").toUpperCase();
      const ctry = String(countryCode || "GT").toUpperCase();

      await client.query(
        `INSERT INTO public.wallet_accounts (user_id, country_code, currency_code, available_balance, held_balance)
         VALUES ($1, $2, $3, 0, 0)
         ON CONFLICT (user_id, currency_code) DO NOTHING`,
        [userId, ctry, cur]
      );

      const { rows: walletRows } = await client.query(
        `SELECT * FROM public.wallet_accounts
         WHERE user_id = $1 AND currency_code = $2
         FOR UPDATE`,
        [userId, cur]
      );
      const wallet = walletRows[0];
      const nextBalance = Number(
        (Number(wallet.available_balance) + Number(amount)).toFixed(2)
      );

      const { rows: updatedWallets } = await client.query(
        `UPDATE public.wallet_accounts
         SET available_balance = $1,
             lifetime_deposited = lifetime_deposited + $2,
             updated_at = now()
         WHERE id = $3
         RETURNING *`,
        [nextBalance, Number(amount), wallet.id]
      );

      await client.query(
        `INSERT INTO public.wallet_ledger (
           wallet_id, user_id, currency_code, entry_type,
           amount, balance_after, reference_type, reference_id, description
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          wallet.id,
          userId,
          cur,
          entryType,
          Number(amount),
          nextBalance,
          referenceType,
          String(referenceId || ""),
          description,
        ]
      );

      await client.query("COMMIT");
      return updatedWallets[0];
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  // =========================================================================
  // 1. CONFIGURACIÓN PÚBLICA DE MÉTODOS DE PAGO POR PAÍS
  // =========================================================================
  router.get("/api/payments/local/config", async (req, res) => {
    try {
      const countryCode = String(req.query?.country || "GT").toUpperCase();
      let bankAccounts = [];
      try {
        const { rows } = await pool.query(
          `SELECT id, country_code, currency_code, bank_name, account_type,
                  account_number, account_holder, instructions, is_active
           FROM public.platform_bank_accounts
           WHERE is_active = TRUE
             AND (UPPER(country_code) = $1 OR UPPER(country_code) = 'ALL')
           ORDER BY id ASC`,
          [countryCode]
        );
        bankAccounts = rows;
      } catch (tableErr) {
        // Si aún no se corre el SQL, devolver lista vacía sin romper el frontend
        console.warn("[LOCAL_PAYMENTS] Tabla platform_bank_accounts pendiente:", tableErr.message);
      }

      res.json({
        countryCode,
        paypalEnabled: true,
        bankTransferEnabled: true,
        walletEnabled: true,
        cardGatewayEnabled: isRecurrenteConfigured(),
        cardGatewayProvider: "RECURRENTE",
        aiReceiptVerificationEnabled: Boolean(geminiApiKey),
        bankAccounts,
      });
    } catch (err) {
      res
        .status(500)
        .json({ error: `Error cargando configuración de pagos: ${err.message}` });
    }
  });

  // =========================================================================
  // 2. ADMIN: GESTIÓN DE CUENTAS BANCARIAS RECAUDADORAS (SIN QUEMAR EN CÓDIGO)
  // =========================================================================
  router.get(
    "/api/admin/payments/bank-accounts",
    loadUserContext,
    requireAdmin,
    async (_req, res) => {
      try {
        const { rows } = await pool.query(
          `SELECT * FROM public.platform_bank_accounts ORDER BY is_active DESC, id DESC`
        );
        res.json({ bankAccounts: rows });
      } catch (err) {
        res.status(500).json({
          error: `Error cargando cuentas bancarias (¿ejecutaste local_payments_wallet.sql?): ${err.message}`,
        });
      }
    }
  );

  router.post(
    "/api/admin/payments/bank-accounts",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const {
          id = null,
          countryCode = "GT",
          currencyCode = "GTQ",
          bankName = "",
          accountType = "Monetaria",
          accountNumber = "",
          accountHolder = "",
          instructions = "",
          isActive = true,
        } = req.body || {};

        if (!String(bankName).trim() || !String(accountNumber).trim() || !String(accountHolder).trim()) {
          return res.status(400).json({
            error: "Banco, número de cuenta y nombre del titular son obligatorios.",
          });
        }

        const parsedId = parsePositiveInt(id);
        let saved;
        if (parsedId) {
          const { rows } = await pool.query(
            `UPDATE public.platform_bank_accounts
             SET country_code = $1,
                 currency_code = $2,
                 bank_name = $3,
                 account_type = $4,
                 account_number = $5,
                 account_holder = $6,
                 instructions = $7,
                 is_active = $8,
                 updated_at = now()
             WHERE id = $9
             RETURNING *`,
            [
              String(countryCode).toUpperCase(),
              String(currencyCode).toUpperCase(),
              String(bankName).trim(),
              String(accountType).trim() || "Monetaria",
              String(accountNumber).trim(),
              String(accountHolder).trim(),
              String(instructions).trim() ||
                "Incluye el código de referencia en tu transferencia y sube la captura de la boleta.",
              Boolean(isActive),
              parsedId,
            ]
          );
          saved = rows[0];
        } else {
          const { rows } = await pool.query(
            `INSERT INTO public.platform_bank_accounts (
               country_code, currency_code, bank_name, account_type,
               account_number, account_holder, instructions, is_active, created_by
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING *`,
            [
              String(countryCode).toUpperCase(),
              String(currencyCode).toUpperCase(),
              String(bankName).trim(),
              String(accountType).trim() || "Monetaria",
              String(accountNumber).trim(),
              String(accountHolder).trim(),
              String(instructions).trim() ||
                "Incluye el código de referencia en tu transferencia y sube la captura de la boleta.",
              Boolean(isActive),
              req.currentUser.id,
            ]
          );
          saved = rows[0];
        }

        await writeLog({
          eventType: "ADMIN_CUENTA_BANCARIA",
          actor: req.currentUser.email,
          countryCode: saved.country_code,
          detail: `Cuenta bancaria ${saved.bank_name} (${saved.currency_code}) guardada/actualizada (activa=${saved.is_active}).`,
        });

        res.status(parsedId ? 200 : 201).json({ ok: true, bankAccount: saved });
      } catch (err) {
        res
          .status(500)
          .json({ error: `Error guardando cuenta bancaria: ${err.message}` });
      }
    }
  );

  router.patch(
    "/api/admin/payments/bank-accounts/:id/toggle",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const id = parsePositiveInt(req.params.id);
        if (!id) return res.status(400).json({ error: "ID inválido." });
        const { rows } = await pool.query(
          `UPDATE public.platform_bank_accounts
           SET is_active = NOT is_active, updated_at = now()
           WHERE id = $1
           RETURNING *`,
          [id]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: "Cuenta bancaria no encontrada." });
        }
        res.json({ ok: true, bankAccount: rows[0] });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // =========================================================================
  // 3. PROXY SEGURO PARA VER BOLETAS SUBIDAS (SOLO DUEÑO O ADMIN)
  // =========================================================================
  router.get(
    "/api/payments/local/proof-image",
    loadUserContext,
    async (req, res) => {
      try {
        if (!req.currentUser) {
          return res.status(401).json({ error: "Inicia sesión para ver comprobantes." });
        }
        const key = String(req.query?.key || "").trim();
        if (!key || !key.startsWith("payment-proofs/") || key.includes("..")) {
          return res.status(400).json({ error: "Clave de comprobante inválida." });
        }
        const ownPrefix = `payment-proofs/${req.currentUser.id}/`;
        if (!isAdminUser(req.currentUser) && !key.startsWith(ownPrefix)) {
          return res.status(403).json({
            error: "No tienes permiso para ver el comprobante de otro usuario.",
          });
        }
        if (!wasabiBucket) {
          return res.status(503).json({ error: "Wasabi S3 no configurado." });
        }

        const obj = await s3.send(
          new GetObjectCommand({ Bucket: wasabiBucket, Key: key })
        );
        if (obj.ContentType) res.setHeader("Content-Type", obj.ContentType);
        res.setHeader("Cache-Control", "private, max-age=300");
        obj.Body.pipe(res);
      } catch (err) {
        res
          .status(404)
          .json({ error: `Comprobante no disponible: ${err.message}` });
      }
    }
  );

  // =========================================================================
  // 4. BILLETERA / PODER DE PUJA LIVE (CONSULTA + RECARGA + PAGO EN 1 SEG)
  // =========================================================================
  router.get(
    "/api/wallet/me",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const currency = String(req.query?.currency || "GTQ").toUpperCase();
        const { rows: wallets } = await pool.query(
          `SELECT * FROM public.wallet_accounts
           WHERE user_id = $1
           ORDER BY CASE WHEN currency_code = $2 THEN 0 ELSE 1 END, id ASC`,
          [req.currentUser.id, currency]
        );
        const primaryWallet =
          wallets.find((w) => w.currency_code === currency) || {
            user_id: req.currentUser.id,
            currency_code: currency,
            available_balance: 0,
            held_balance: 0,
            lifetime_deposited: 0,
            lifetime_spent: 0,
          };

        const { rows: ledger } = await pool.query(
          `SELECT * FROM public.wallet_ledger
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 30`,
          [req.currentUser.id]
        );

        const { rows: proofs } = await pool.query(
          `SELECT id, proof_type, order_id, currency_code, reference_code, bank_name,
                  receipt_number, declared_amount, verified_amount, ai_match_status,
                  ai_confidence_score, duplicate_warning, status, admin_notes,
                  receipt_image_url, created_at, reviewed_at
           FROM public.local_payment_proofs
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 25`,
          [req.currentUser.id]
        );

        res.json({
          wallet: primaryWallet,
          wallets,
          ledger,
          proofs,
        });
      } catch (err) {
        res.status(500).json({
          error: `Error cargando billetera (¿ejecutaste local_payments_wallet.sql?): ${err.message}`,
        });
      }
    }
  );

  router.post(
    "/api/wallet/topup/submit",
    loadUserContext,
    requireCanBuy,
    handleProofUpload,
    async (req, res) => {
      try {
        const declaredAmount = parsePositiveMoney(req.body?.declaredAmount);
        if (!declaredAmount) {
          return res
            .status(400)
            .json({ error: "Ingresa un monto de recarga válido mayor a 0." });
        }
        if (!req.file) {
          return res.status(400).json({
            error: "Adjunta la foto o captura de tu boleta de transferencia.",
          });
        }
        const mimeType = String(req.file.mimetype || "").toLowerCase();
        if (!ALLOWED_PROOF_MIMES.has(mimeType)) {
          return res.status(400).json({
            error: "Formato de imagen no permitido. Usa JPG, PNG o WEBP.",
          });
        }

        const countryCode = String(req.body?.countryCode || "GT").toUpperCase();
        const currencyCode = String(req.body?.currencyCode || "GTQ").toUpperCase();
        const bankAccountId = parsePositiveInt(req.body?.bankAccountId);
        const bankNameInput = String(req.body?.bankName || "").trim();
        const receiptNumberInput = String(req.body?.receiptNumber || "").trim();
        const referenceCode =
          String(req.body?.referenceCode || "").trim() ||
          buildWalletReferenceCode(req.currentUser.id);

        const uploaded = await uploadReceiptToWasabi(
          req.currentUser.id,
          req.file
        );

        const aiResult = await analyzeReceiptWithGemini({
          buffer: req.file.buffer,
          mimeType,
          declaredAmount,
          currencyCode,
          expectedReference: referenceCode,
          geminiApiKey,
          geminiModel,
        });

        const finalReceiptNumber =
          receiptNumberInput ||
          String(aiResult.aiExtracted?.receiptNumber || "").trim() ||
          null;
        const finalBankName =
          bankNameInput ||
          String(aiResult.aiExtracted?.bankName || "").trim() ||
          "Banco local";

        // Detección antifraude de boleta o imagen duplicada
        let duplicateWarning = false;
        const dupChecks = await pool.query(
          `SELECT id FROM public.local_payment_proofs
           WHERE status <> 'REJECTED'
             AND (
               receipt_sha256 = $1
               OR ($2::text IS NOT NULL AND LOWER(TRIM(receipt_number)) = LOWER(TRIM($2)))
             )
           LIMIT 1`,
          [uploaded.sha256, finalReceiptNumber]
        );
        if (dupChecks.rows.length > 0) {
          duplicateWarning = true;
        }

        const finalAiMatchStatus = duplicateWarning
          ? "DUPLICATE_RISK"
          : aiResult.aiMatchStatus;

        const { rows } = await pool.query(
          `INSERT INTO public.local_payment_proofs (
             proof_type, user_id, order_id, bank_account_id,
             country_code, currency_code, reference_code, bank_name,
             receipt_number, declared_amount, receipt_image_key, receipt_image_url,
             receipt_sha256, ai_extracted_json, ai_confidence_score,
             ai_match_status, duplicate_warning, status
           )
           VALUES (
             'WALLET_TOPUP', $1, NULL, $2,
             $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12::jsonb, $13,
             $14, $15, 'PENDING_REVIEW'
           )
           RETURNING *`,
          [
            req.currentUser.id,
            bankAccountId,
            countryCode,
            currencyCode,
            referenceCode,
            finalBankName,
            finalReceiptNumber,
            declaredAmount,
            uploaded.imageKey,
            uploaded.imageUrl,
            uploaded.sha256,
            aiResult.aiExtracted ? JSON.stringify(aiResult.aiExtracted) : null,
            aiResult.aiConfidence,
            finalAiMatchStatus,
            duplicateWarning,
          ]
        );

        await writeLog({
          eventType: "RECARGA_BILLETERA_ENVIADA",
          actor: req.currentUser.email,
          countryCode,
          detail: `Boleta de recarga #${rows[0].id} enviada por ${currencyCode} ${declaredAmount} (${finalBankName}). IA=${finalAiMatchStatus}, duplicado=${duplicateWarning}.`,
        });

        res.status(201).json({
          ok: true,
          proof: rows[0],
          aiSummary: aiResult.aiExtracted,
          duplicateWarning,
          message: duplicateWarning
            ? "Boleta recibida con alerta de posible duplicado. El administrador revisará manualmente."
            : "Boleta enviada y pre-verificada con IA. En cuanto el administrador confirme tu transferencia se acreditará a tu Poder de Puja.",
        });
      } catch (err) {
        res
          .status(500)
          .json({ error: `Error enviando boleta de recarga: ${err.message}` });
      }
    }
  );

  // Pago instantáneo en 1 segundo usando Billetera / Poder de Puja (Live y Catálogo)
  router.post(
    "/api/orders/wallet/pay",
    loadUserContext,
    requireCanBuy,
    async (req, res) => {
      const client = await pool.connect();
      try {
        if (
          req.currentUser.is_sanctioned_unpaid ||
          Number(req.currentUser.unpaid_strikes || 0) >= 3
        ) {
          return res.status(403).json({
            code: "UNPAID_SANCTIONED",
            error: "Tu cuenta tiene sanción por compras impagas.",
          });
        }

        const {
          listingId,
          saleChannel = "LIVE",
          shippingAddress = "",
          carrierName = "Envío Estándar SubastaLatam",
          committedEtaText = "24 a 72 horas hábiles",
          commissionRatePercent = 5,
          legalConsentHash = "",
          overrideItemAmount = null,
          overrideShippingAmount = null,
          currencyCode = "GTQ",
        } = req.body || {};

        const parsedListingId = parsePositiveInt(listingId);
        if (!parsedListingId) {
          return res.status(400).json({ error: "listingId inválido." });
        }

        await client.query("BEGIN");

        const { rows: listingRows } = await client.query(
          "SELECT * FROM public.listings WHERE id = $1 FOR UPDATE",
          [parsedListingId]
        );
        if (listingRows.length === 0) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Producto no encontrado." });
        }
        const listing = listingRows[0];

        if (listing.status !== "ACTIVE" && !isAdminUser(req.currentUser)) {
          await client.query("ROLLBACK");
          return res
            .status(409)
            .json({ error: "Este producto ya no está disponible." });
        }
        if (
          Number(listing.seller_user_id) === Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          await client.query("ROLLBACK");
          return res
            .status(400)
            .json({ error: "No puedes comprar tu propia publicación." });
        }

        const itemAmount = parsePositiveMoney(
          overrideItemAmount !== null && overrideItemAmount !== undefined
            ? overrideItemAmount
            : listing.price
        );
        const shippingAmount = Math.max(
          0,
          Number(
            overrideShippingAmount !== null &&
              overrideShippingAmount !== undefined
              ? overrideShippingAmount
              : listing.shipping_amount || 0
          ) || 0
        );
        if (!itemAmount) {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: "Monto de artículo inválido." });
        }

        const safeRatePct = Math.min(
          25,
          Math.max(0, Number(commissionRatePercent) || 0)
        );
        const platformFeeAmount = Number(
          ((itemAmount * safeRatePct) / 100).toFixed(2)
        );
        const totalAmount = Number((itemAmount + shippingAmount).toFixed(2));
        const payCurrency = String(
          currencyCode || listing.currency_code || "GTQ"
        ).toUpperCase();

        const { rows: walletRows } = await client.query(
          `SELECT * FROM public.wallet_accounts
           WHERE user_id = $1 AND currency_code = $2
           FOR UPDATE`,
          [req.currentUser.id, payCurrency]
        );
        const wallet = walletRows[0];
        if (!wallet || Number(wallet.available_balance) < totalAmount) {
          await client.query("ROLLBACK");
          return res.status(402).json({
            code: "INSUFFICIENT_WALLET_BALANCE",
            error: `Saldo insuficiente en tu Billetera (${payCurrency} ${
              wallet ? Number(wallet.available_balance).toFixed(2) : "0.00"
            } disponibles; necesitas ${payCurrency} ${totalAmount.toFixed(
              2
            )}). Recarga tu Poder de Puja o paga con Tarjeta/PayPal.`,
            availableBalance: wallet ? Number(wallet.available_balance) : 0,
            requiredAmount: totalAmount,
          });
        }

        const cleanChannel = [
          "FIXED_PRICE",
          "AUCTION",
          "LIVE",
          "OFFER",
          "RENTAL",
        ].includes(String(saleChannel).toUpperCase())
          ? String(saleChannel).toUpperCase()
          : "LIVE";

        const walletRef = `WAL-${Date.now().toString(36).toUpperCase()}-${crypto
          .randomBytes(2)
          .toString("hex")
          .toUpperCase()}`;

        const { rows: orderRows } = await client.query(
          `INSERT INTO public.marketplace_orders (
             listing_id, buyer_user_id, seller_user_id,
             country_code, currency_code,
             item_amount, shipping_amount, platform_fee_amount, total_amount,
             sale_channel, payment_provider, external_payment_ref, payment_method_label,
             payment_status, escrow_status,
             carrier_name, committed_eta_text, shipping_address, legal_consent_hash,
             paid_at
           )
           VALUES (
             $1, $2, $3,
             $4, $5,
             $6, $7, $8, $9,
             $10, 'WALLET_ESCROW', $11, 'BILLETERA_PODER_PUJA',
             'PAID', 'HELD_UNTIL_DELIVERED',
             $12, $13, $14, $15,
             now()
           )
           RETURNING *`,
          [
            listing.id,
            req.currentUser.id,
            listing.seller_user_id,
            listing.country_code || "GT",
            payCurrency,
            itemAmount,
            shippingAmount,
            platformFeeAmount,
            totalAmount,
            cleanChannel,
            walletRef,
            String(carrierName || "").trim(),
            String(committedEtaText || "").trim(),
            String(shippingAddress || "").trim(),
            String(legalConsentHash || "").trim() || null,
          ]
        );
        const createdOrder = orderRows[0];

        const nextBalance = Number(
          (Number(wallet.available_balance) - totalAmount).toFixed(2)
        );
        await client.query(
          `UPDATE public.wallet_accounts
           SET available_balance = $1,
               lifetime_spent = lifetime_spent + $2,
               updated_at = now()
           WHERE id = $3`,
          [nextBalance, totalAmount, wallet.id]
        );

        await client.query(
          `INSERT INTO public.wallet_ledger (
             wallet_id, user_id, currency_code, entry_type,
             amount, balance_after, reference_type, reference_id, description
           )
           VALUES ($1, $2, $3, 'ORDER_PAYMENT', $4, $5, 'ORDER', $6, $7)`,
          [
            wallet.id,
            req.currentUser.id,
            payCurrency,
            -totalAmount,
            nextBalance,
            String(createdOrder.id),
            `Pago instantáneo lote #${listing.id} (${String(listing.title).slice(
              0,
              60
            )})`,
          ]
        );

        if (cleanChannel !== "RENTAL") {
          await client.query(
            `UPDATE public.listings
             SET status = 'SOLD',
                 winner_user_id = $2,
                 winning_bid = $3
             WHERE id = $1`,
            [listing.id, req.currentUser.id, itemAmount]
          );
        }

        await client.query("COMMIT");

        // Post-commit: autogenerar guía de despacho + log
        const dispatchLabel = await createDispatchLabelForOrder(
          createdOrder,
          "WALLET_ESCROW",
          walletRef
        );

        await writeLog({
          eventType: "ORDEN_BILLETERA_PAGADA",
          actor: req.currentUser.email,
          countryCode: createdOrder.country_code || "GT",
          detail: `Orden #${createdOrder.id} pagada en 1 seg con Billetera (${payCurrency} ${totalAmount}). Saldo restante: ${nextBalance}.`,
        });

        res.status(201).json({
          ok: true,
          order: createdOrder,
          dispatchLabel,
          paymentRef: walletRef,
          remainingBalance: nextBalance,
          message:
            "¡Pago instantáneo confirmado desde tu Poder de Puja! Fondos protegidos en custodia hasta entrega.",
        });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        res
          .status(500)
          .json({ error: `Error pagando con Billetera: ${err.message}` });
      } finally {
        client.release();
      }
    }
  );

  // =========================================================================
  // 5. TRANSFERENCIA BANCARIA LOCAL PARA CATÁLOGO / OFERTAS / INMUEBLES
  // =========================================================================
  router.post(
    "/api/orders/bank-transfer/create",
    loadUserContext,
    requireCanBuy,
    async (req, res) => {
      try {
        if (
          req.currentUser.is_sanctioned_unpaid ||
          Number(req.currentUser.unpaid_strikes || 0) >= 3
        ) {
          return res.status(403).json({
            code: "UNPAID_SANCTIONED",
            error: "Tu cuenta tiene sanción por compras impagas.",
          });
        }

        const {
          listingId,
          saleChannel = "FIXED_PRICE",
          shippingAddress = "",
          carrierName = "Envío Estándar SubastaLatam",
          committedEtaText = "24 a 72 horas hábiles",
          commissionRatePercent = 5,
          legalConsentHash = "",
          overrideItemAmount = null,
          overrideShippingAmount = null,
          currencyCode = "GTQ",
        } = req.body || {};

        const parsedListingId = parsePositiveInt(listingId);
        if (!parsedListingId) {
          return res.status(400).json({ error: "listingId inválido." });
        }

        const { rows: listingRows } = await pool.query(
          "SELECT * FROM public.listings WHERE id = $1 LIMIT 1",
          [parsedListingId]
        );
        if (listingRows.length === 0) {
          return res.status(404).json({ error: "Producto no encontrado." });
        }
        const listing = listingRows[0];
        if (listing.status !== "ACTIVE" && !isAdminUser(req.currentUser)) {
          return res
            .status(409)
            .json({ error: "Este producto ya no está disponible." });
        }
        if (
          Number(listing.seller_user_id) === Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res
            .status(400)
            .json({ error: "No puedes comprar tu propia publicación." });
        }

        const itemAmount = parsePositiveMoney(
          overrideItemAmount !== null && overrideItemAmount !== undefined
            ? overrideItemAmount
            : listing.price
        );
        const shippingAmount = Math.max(
          0,
          Number(
            overrideShippingAmount !== null &&
              overrideShippingAmount !== undefined
              ? overrideShippingAmount
              : listing.shipping_amount || 0
          ) || 0
        );
        if (!itemAmount) {
          return res.status(400).json({ error: "Monto de artículo inválido." });
        }

        const safeRatePct = Math.min(
          25,
          Math.max(0, Number(commissionRatePercent) || 0)
        );
        const platformFeeAmount = Number(
          ((itemAmount * safeRatePct) / 100).toFixed(2)
        );
        const totalAmount = Number((itemAmount + shippingAmount).toFixed(2));
        const cleanChannel = [
          "FIXED_PRICE",
          "AUCTION",
          "LIVE",
          "OFFER",
          "RENTAL",
        ].includes(String(saleChannel).toUpperCase())
          ? String(saleChannel).toUpperCase()
          : "FIXED_PRICE";

        const payCurrency = String(
          currencyCode || listing.currency_code || "GTQ"
        ).toUpperCase();

        const { rows: orderRows } = await pool.query(
          `INSERT INTO public.marketplace_orders (
             listing_id, buyer_user_id, seller_user_id,
             country_code, currency_code,
             item_amount, shipping_amount, platform_fee_amount, total_amount,
             sale_channel, payment_provider, payment_method_label,
             payment_status, escrow_status,
             carrier_name, committed_eta_text, shipping_address, legal_consent_hash
           )
           VALUES (
             $1, $2, $3,
             $4, $5,
             $6, $7, $8, $9,
             $10, 'BANK_TRANSFER_LOCAL', 'TRANSFERENCIA_BANCARIA',
             'PENDING_TRANSFER_PROOF', 'PENDING',
             $11, $12, $13, $14
           )
           RETURNING *`,
          [
            listing.id,
            req.currentUser.id,
            listing.seller_user_id,
            listing.country_code || "GT",
            payCurrency,
            itemAmount,
            shippingAmount,
            platformFeeAmount,
            totalAmount,
            cleanChannel,
            String(carrierName || "").trim(),
            String(committedEtaText || "").trim(),
            String(shippingAddress || "").trim(),
            String(legalConsentHash || "").trim() || null,
          ]
        );
        const order = orderRows[0];
        const referenceCode = buildOrderReferenceCode(order.id);

        await pool.query(
          `UPDATE public.marketplace_orders
           SET external_payment_ref = $1, updated_at = now()
           WHERE id = $2`,
          [referenceCode, order.id]
        );

        await writeLog({
          eventType: "ORDEN_TRANSFERENCIA_CREADA",
          actor: req.currentUser.email,
          countryCode: order.country_code || "GT",
          detail: `Orden #${order.id} (${referenceCode}) creada para pago por transferencia bancaria (${payCurrency} ${totalAmount}).`,
        });

        res.status(201).json({
          ok: true,
          order: { ...order, external_payment_ref: referenceCode },
          referenceCode,
          totalAmount,
          currencyCode: payCurrency,
        });
      } catch (err) {
        res.status(500).json({
          error: `Error creando orden por transferencia: ${err.message}`,
        });
      }
    }
  );

  router.post(
    "/api/orders/bank-transfer/:orderId/proof",
    loadUserContext,
    requireCanBuy,
    handleProofUpload,
    async (req, res) => {
      try {
        const orderId = parsePositiveInt(req.params.orderId);
        if (!orderId) {
          return res.status(400).json({ error: "orderId inválido." });
        }
        const { rows: orderRows } = await pool.query(
          "SELECT * FROM public.marketplace_orders WHERE id = $1 LIMIT 1",
          [orderId]
        );
        if (orderRows.length === 0) {
          return res.status(404).json({ error: "Orden no encontrada." });
        }
        const order = orderRows[0];
        if (
          Number(order.buyer_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res
            .status(403)
            .json({ error: "Esta orden pertenece a otro usuario." });
        }
        if (order.payment_status === "PAID") {
          return res
            .status(409)
            .json({ error: "Esta orden ya fue confirmada como pagada." });
        }
        if (!req.file) {
          return res
            .status(400)
            .json({ error: "Adjunta la foto o captura de la boleta." });
        }
        const mimeType = String(req.file.mimetype || "").toLowerCase();
        if (!ALLOWED_PROOF_MIMES.has(mimeType)) {
          return res.status(400).json({
            error: "Formato no permitido. Usa JPG, PNG o WEBP.",
          });
        }

        const bankAccountId = parsePositiveInt(req.body?.bankAccountId);
        const bankNameInput = String(req.body?.bankName || "").trim();
        const receiptNumberInput = String(req.body?.receiptNumber || "").trim();
        const referenceCode =
          order.external_payment_ref || buildOrderReferenceCode(order.id);
        const declaredAmount =
          parsePositiveMoney(req.body?.declaredAmount) ||
          Number(order.total_amount);

        const uploaded = await uploadReceiptToWasabi(
          req.currentUser.id,
          req.file
        );

        const aiResult = await analyzeReceiptWithGemini({
          buffer: req.file.buffer,
          mimeType,
          declaredAmount,
          currencyCode: order.currency_code || "GTQ",
          expectedReference: referenceCode,
          geminiApiKey,
          geminiModel,
        });

        const finalReceiptNumber =
          receiptNumberInput ||
          String(aiResult.aiExtracted?.receiptNumber || "").trim() ||
          null;
        const finalBankName =
          bankNameInput ||
          String(aiResult.aiExtracted?.bankName || "").trim() ||
          "Banco local";

        let duplicateWarning = false;
        const dupChecks = await pool.query(
          `SELECT id FROM public.local_payment_proofs
           WHERE status <> 'REJECTED'
             AND (
               receipt_sha256 = $1
               OR ($2::text IS NOT NULL AND LOWER(TRIM(receipt_number)) = LOWER(TRIM($2)))
             )
           LIMIT 1`,
          [uploaded.sha256, finalReceiptNumber]
        );
        if (dupChecks.rows.length > 0) {
          duplicateWarning = true;
        }

        const finalAiMatchStatus = duplicateWarning
          ? "DUPLICATE_RISK"
          : aiResult.aiMatchStatus;

        const { rows: proofRows } = await pool.query(
          `INSERT INTO public.local_payment_proofs (
             proof_type, user_id, order_id, bank_account_id,
             country_code, currency_code, reference_code, bank_name,
             receipt_number, declared_amount, receipt_image_key, receipt_image_url,
             receipt_sha256, ai_extracted_json, ai_confidence_score,
             ai_match_status, duplicate_warning, status
           )
           VALUES (
             'ORDER_PAYMENT', $1, $2, $3,
             $4, $5, $6, $7,
             $8, $9, $10, $11,
             $12, $13::jsonb, $14,
             $15, $16, 'PENDING_REVIEW'
           )
           RETURNING *`,
          [
            req.currentUser.id,
            order.id,
            bankAccountId,
            order.country_code || "GT",
            order.currency_code || "GTQ",
            referenceCode,
            finalBankName,
            finalReceiptNumber,
            declaredAmount,
            uploaded.imageKey,
            uploaded.imageUrl,
            uploaded.sha256,
            aiResult.aiExtracted ? JSON.stringify(aiResult.aiExtracted) : null,
            aiResult.aiConfidence,
            finalAiMatchStatus,
            duplicateWarning,
          ]
        );
        const proof = proofRows[0];

        await pool.query(
          `UPDATE public.marketplace_orders
           SET payment_status = 'PROOF_SUBMITTED',
               local_proof_id = $1,
               updated_at = now()
           WHERE id = $2`,
          [proof.id, order.id]
        );

        await writeLog({
          eventType: "BOLETA_ORDEN_ENVIADA",
          actor: req.currentUser.email,
          countryCode: order.country_code || "GT",
          detail: `Boleta #${proof.id} enviada para orden #${order.id} (${order.currency_code} ${declaredAmount}). IA=${finalAiMatchStatus}, duplicado=${duplicateWarning}.`,
        });

        res.status(201).json({
          ok: true,
          proof,
          aiSummary: aiResult.aiExtracted,
          duplicateWarning,
          message: duplicateWarning
            ? "Boleta cargada con alerta de duplicado para revisión del administrador."
            : "Boleta subida y pre-verificada con Gemini IA. En cuanto el administrador confirme el depósito se emitirá tu guía de envío.",
        });
      } catch (err) {
        res
          .status(500)
          .json({ error: `Error subiendo comprobante: ${err.message}` });
      }
    }
  );

  // =========================================================================
  // 6. ADMIN: COLA DE BOLETAS LOCALES + APROBACIÓN/RECHAZO EN 1 CLIC
  // =========================================================================
  router.get(
    "/api/admin/payments/local-proofs",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const statusFilter = String(req.query?.status || "PENDING_REVIEW").toUpperCase();
        const params = [];
        let whereSql = "";
        if (statusFilter !== "ALL") {
          params.push(statusFilter);
          whereSql = "WHERE p.status = $1";
        }

        const { rows } = await pool.query(
          `SELECT p.*,
                  u.email AS user_email,
                  u.full_name AS user_full_name,
                  o.listing_id,
                  o.total_amount AS order_total_amount,
                  o.payment_status AS order_payment_status,
                  l.title AS listing_title
           FROM public.local_payment_proofs p
           LEFT JOIN public.users u ON u.id = p.user_id
           LEFT JOIN public.marketplace_orders o ON o.id = p.order_id
           LEFT JOIN public.listings l ON l.id = o.listing_id
           ${whereSql}
           ORDER BY p.created_at DESC
           LIMIT 100`,
          params
        );

        res.json({ proofs: rows });
      } catch (err) {
        res.status(500).json({
          error: `Error cargando boletas pendientes: ${err.message}`,
        });
      }
    }
  );

  router.post(
    "/api/admin/payments/local-proofs/:id/review",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const proofId = parsePositiveInt(req.params.id);
        if (!proofId) return res.status(400).json({ error: "ID de boleta inválido." });

        const decision = String(req.body?.decision || "").toUpperCase();
        if (!["APPROVE", "REJECT"].includes(decision)) {
          return res
            .status(400)
            .json({ error: "decision debe ser APPROVE o REJECT." });
        }
        const adminNotes = String(req.body?.adminNotes || "").trim();

        const { rows: proofRows } = await pool.query(
          "SELECT * FROM public.local_payment_proofs WHERE id = $1 LIMIT 1",
          [proofId]
        );
        if (proofRows.length === 0) {
          return res.status(404).json({ error: "Comprobante no encontrado." });
        }
        const proof = proofRows[0];
        if (proof.status !== "PENDING_REVIEW") {
          return res.status(409).json({
            error: `Este comprobante ya fue revisado (${proof.status}).`,
          });
        }

        if (decision === "REJECT") {
          const { rows: rejected } = await pool.query(
            `UPDATE public.local_payment_proofs
             SET status = 'REJECTED',
                 admin_notes = $1,
                 reviewed_by = $2,
                 reviewed_at = now(),
                 updated_at = now()
             WHERE id = $3
             RETURNING *`,
            [
              adminNotes || "Boleta rechazada por el administrador.",
              req.currentUser.id,
              proofId,
            ]
          );

          if (proof.proof_type === "ORDER_PAYMENT" && proof.order_id) {
            await pool.query(
              `UPDATE public.marketplace_orders
               SET payment_status = 'PROOF_REJECTED', updated_at = now()
               WHERE id = $1 AND payment_status <> 'PAID'`,
              [proof.order_id]
            );
          }

          await writeLog({
            eventType: "BOLETA_LOCAL_RECHAZADA",
            actor: req.currentUser.email,
            countryCode: proof.country_code || "GT",
            detail: `Boleta #${proof.id} (${proof.proof_type}) rechazada. Motivo: ${
              adminNotes || "No verificado en banco"
            }.`,
          });

          return res.json({
            ok: true,
            proof: rejected[0],
            message: "Boleta rechazada correctamente.",
          });
        }

        // APPROVE
        const verifiedAmount =
          parsePositiveMoney(req.body?.verifiedAmount) ||
          Number(proof.declared_amount);

        const { rows: approvedRows } = await pool.query(
          `UPDATE public.local_payment_proofs
           SET status = 'APPROVED',
               verified_amount = $1,
               admin_notes = $2,
               reviewed_by = $3,
               reviewed_at = now(),
               updated_at = now()
           WHERE id = $4
           RETURNING *`,
          [
            verifiedAmount,
            adminNotes || "Transferencia confirmada en cuenta bancaria.",
            req.currentUser.id,
            proofId,
          ]
        );
        const approvedProof = approvedRows[0];

        let wallet = null;
        let orderResult = null;

        if (proof.proof_type === "WALLET_TOPUP") {
          wallet = await creditWalletAtomic({
            userId: proof.user_id,
            countryCode: proof.country_code || "GT",
            currencyCode: proof.currency_code || "GTQ",
            amount: verifiedAmount,
            entryType: "DEPOSIT_BANK_APPROVED",
            referenceType: "LOCAL_PROOF",
            referenceId: proof.id,
            description: `Recarga aprobada vía ${proof.bank_name || "Banco"} (Ref ${
              proof.receipt_number || proof.reference_code
            })`,
          });

          await writeLog({
            eventType: "RECARGA_BILLETERA_APROBADA",
            actor: req.currentUser.email,
            countryCode: proof.country_code || "GT",
            detail: `Acreditados ${proof.currency_code} ${verifiedAmount} a usuario #${proof.user_id} (boleta #${proof.id}).`,
          });
        } else if (proof.proof_type === "ORDER_PAYMENT" && proof.order_id) {
          orderResult = await finalizeOrderPaid({
            orderId: proof.order_id,
            paymentLabel: "BANK_TRANSFER_LOCAL",
            externalRef: proof.receipt_number || proof.reference_code,
            actorEmail: req.currentUser.email,
            localProofId: proof.id,
          });
        }

        res.json({
          ok: true,
          proof: approvedProof,
          wallet,
          order: orderResult?.order || null,
          dispatchLabel: orderResult?.dispatchLabel || null,
          message:
            proof.proof_type === "WALLET_TOPUP"
              ? `Recarga aprobada: ${proof.currency_code} ${verifiedAmount} acreditados al Poder de Puja del comprador.`
              : "Pago por transferencia confirmado en escrow y guía de envío generada.",
        });
      } catch (err) {
        res
          .status(500)
          .json({ error: `Error revisando boleta: ${err.message}` });
      }
    }
  );

  // =========================================================================
  // 7. CONECTOR VISA / MASTERCARD LOCAL — RECURRENTE (GUATEMALA GTQ / USD)
  // =========================================================================
  async function createRecurrenteCheckoutSession({
    title,
    currencyCode,
    amount,
    successUrl,
    cancelUrl,
    metadata,
  }) {
    const publicKey = (process.env.RECURRENTE_PUBLIC_KEY || "").trim();
    const secretKey = (process.env.RECURRENTE_SECRET_KEY || "").trim();
    if (!publicKey || !secretKey) {
      throw new Error(
        "Pasarela local Visa/Mastercard (Recurrente) aún no tiene RECURRENTE_PUBLIC_KEY y RECURRENTE_SECRET_KEY configuradas en Render."
      );
    }

    const amountInCents = Math.round(Number(amount) * 100);
    const cur = ["GTQ", "USD"].includes(String(currencyCode || "GTQ").toUpperCase())
      ? String(currencyCode || "GTQ").toUpperCase()
      : "GTQ";

    const res = await fetch(`${RECURRENTE_API_BASE}/checkouts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-PUBLIC-KEY": publicKey,
        "X-SECRET-KEY": secretKey,
      },
      body: JSON.stringify({
        items: [
          {
            name: String(title || "Compra SubastaLatam").slice(0, 120),
            currency: cur,
            amount_in_cents: amountInCents,
            quantity: 1,
          },
        ],
        success_url: successUrl,
        cancel_url: cancelUrl,
        metadata: metadata || {},
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.checkout_url) {
      throw new Error(
        data?.message ||
          data?.error ||
          `Recurrente respondió HTTP ${res.status} al crear checkout.`
      );
    }

    return {
      checkoutId: String(data.id || ""),
      checkoutUrl: String(data.checkout_url),
      amountInCents,
      currency: cur,
      raw: data,
    };
  }

  router.post(
    "/api/orders/card/recurrente/create",
    loadUserContext,
    requireCanBuy,
    requireDpiCardVerified,
    async (req, res) => {
      try {
        if (!isRecurrenteConfigured()) {
          return res.status(503).json({
            code: "RECURRENTE_NOT_CONFIGURED",
            error:
              "El pago directo con Visa/Mastercard local (Recurrente) está listo en el código y se activará apenas el administrador agregue RECURRENTE_PUBLIC_KEY y RECURRENTE_SECRET_KEY en Render. Mientras tanto puedes pagar con PayPal o Transferencia Bancaria Local.",
          });
        }

        const {
          listingId,
          saleChannel = "FIXED_PRICE",
          shippingAddress = "",
          carrierName = "Envío Estándar SubastaLatam",
          committedEtaText = "24 a 72 horas hábiles",
          commissionRatePercent = 5,
          legalConsentHash = "",
          overrideItemAmount = null,
          overrideShippingAmount = null,
          currencyCode = "GTQ",
        } = req.body || {};

        const parsedListingId = parsePositiveInt(listingId);
        if (!parsedListingId) {
          return res.status(400).json({ error: "listingId inválido." });
        }

        const { rows: listingRows } = await pool.query(
          "SELECT * FROM public.listings WHERE id = $1 LIMIT 1",
          [parsedListingId]
        );
        if (listingRows.length === 0) {
          return res.status(404).json({ error: "Producto no encontrado." });
        }
        const listing = listingRows[0];
        if (listing.status !== "ACTIVE" && !isAdminUser(req.currentUser)) {
          return res
            .status(409)
            .json({ error: "Este producto ya no está disponible." });
        }

        const itemAmount = parsePositiveMoney(
          overrideItemAmount !== null && overrideItemAmount !== undefined
            ? overrideItemAmount
            : listing.price
        );
        const shippingAmount = Math.max(
          0,
          Number(
            overrideShippingAmount !== null &&
              overrideShippingAmount !== undefined
              ? overrideShippingAmount
              : listing.shipping_amount || 0
          ) || 0
        );
        if (!itemAmount) {
          return res.status(400).json({ error: "Monto inválido." });
        }

        const safeRatePct = Math.min(
          25,
          Math.max(0, Number(commissionRatePercent) || 0)
        );
        const platformFeeAmount = Number(
          ((itemAmount * safeRatePct) / 100).toFixed(2)
        );
        const totalAmount = Number((itemAmount + shippingAmount).toFixed(2));
        const payCurrency = ["GTQ", "USD"].includes(
          String(currencyCode || "GTQ").toUpperCase()
        )
          ? String(currencyCode || "GTQ").toUpperCase()
          : "GTQ";

        const cleanChannel = [
          "FIXED_PRICE",
          "AUCTION",
          "LIVE",
          "OFFER",
          "RENTAL",
        ].includes(String(saleChannel).toUpperCase())
          ? String(saleChannel).toUpperCase()
          : "FIXED_PRICE";

        const { rows: orderRows } = await pool.query(
          `INSERT INTO public.marketplace_orders (
             listing_id, buyer_user_id, seller_user_id,
             country_code, currency_code,
             item_amount, shipping_amount, platform_fee_amount, total_amount,
             sale_channel, payment_provider, payment_method_label,
             payment_status, escrow_status,
             carrier_name, committed_eta_text, shipping_address, legal_consent_hash
           )
           VALUES (
             $1, $2, $3,
             $4, $5,
             $6, $7, $8, $9,
             $10, 'RECURRENTE_CARD', 'VISA_MASTERCARD_LOCAL',
             'CREATED', 'PENDING',
             $11, $12, $13, $14
           )
           RETURNING *`,
          [
            listing.id,
            req.currentUser.id,
            listing.seller_user_id,
            listing.country_code || "GT",
            payCurrency,
            itemAmount,
            shippingAmount,
            platformFeeAmount,
            totalAmount,
            cleanChannel,
            String(carrierName || "").trim(),
            String(committedEtaText || "").trim(),
            String(shippingAddress || "").trim(),
            String(legalConsentHash || "").trim() || null,
          ]
        );
        const order = orderRows[0];

        const session = await createRecurrenteCheckoutSession({
          title: `SubastaLatam · ${listing.title}`,
          currencyCode: payCurrency,
          amount: totalAmount,
          successUrl: `${frontendUrl}/?card_order_return=1&orderId=${order.id}`,
          cancelUrl: `${frontendUrl}/?card_order_cancel=1&orderId=${order.id}`,
          metadata: {
            purpose: "ORDER_PAYMENT",
            order_id: String(order.id),
            user_id: String(req.currentUser.id),
            listing_id: String(listing.id),
          },
        });

        await pool.query(
          `UPDATE public.marketplace_orders
           SET external_payment_ref = $1, updated_at = now()
           WHERE id = $2`,
          [session.checkoutId, order.id]
        );

        await pool.query(
          `INSERT INTO public.card_gateway_checkouts (
             provider, purpose, user_id, order_id, country_code, currency_code,
             amount, amount_in_cents, external_checkout_id, checkout_url,
             status, raw_response_json
           )
           VALUES (
             'RECURRENTE', 'ORDER_PAYMENT', $1, $2, $3, $4,
             $5, $6, $7, $8,
             'CREATED', $9::jsonb
           )`,
          [
            req.currentUser.id,
            order.id,
            listing.country_code || "GT",
            session.currency,
            totalAmount,
            session.amountInCents,
            session.checkoutId,
            session.checkoutUrl,
            JSON.stringify(session.raw),
          ]
        );

        await writeLog({
          eventType: "ORDEN_TARJETA_RECURRENTE_CREADA",
          actor: req.currentUser.email,
          countryCode: listing.country_code || "GT",
          detail: `Checkout Recurrente ${session.checkoutId} creado para orden #${order.id} (${session.currency} ${totalAmount}).`,
        });

        res.status(201).json({
          ok: true,
          order,
          checkoutId: session.checkoutId,
          checkoutUrl: session.checkoutUrl,
          currencyCode: session.currency,
          totalAmount,
        });
      } catch (err) {
        res.status(500).json({
          error: `Error creando pago con tarjeta local: ${err.message}`,
        });
      }
    }
  );

  router.post(
    "/api/wallet/topup/recurrente/create",
    loadUserContext,
    requireCanBuy,
    requireDpiCardVerified,
    async (req, res) => {
      try {
        if (!isRecurrenteConfigured()) {
          return res.status(503).json({
            code: "RECURRENTE_NOT_CONFIGURED",
            error:
              "La recarga instantánea con Visa/Mastercard (Recurrente) se activará cuando se configuren las llaves RECURRENTE_PUBLIC_KEY y RECURRENTE_SECRET_KEY en Render. Puedes recargar ahora mismo con transferencia bancaria local (0% comisión).",
          });
        }

        const amount = parsePositiveMoney(req.body?.amount);
        if (!amount) {
          return res.status(400).json({ error: "Monto de recarga inválido." });
        }
        const countryCode = String(req.body?.countryCode || "GT").toUpperCase();
        const currencyCode = ["GTQ", "USD"].includes(
          String(req.body?.currencyCode || "GTQ").toUpperCase()
        )
          ? String(req.body?.currencyCode || "GTQ").toUpperCase()
          : "GTQ";

        const session = await createRecurrenteCheckoutSession({
          title: `Recarga Poder de Puja SubastaLatam (${currencyCode} ${amount})`,
          currencyCode,
          amount,
          successUrl: `${frontendUrl}/?wallet_card_return=1`,
          cancelUrl: `${frontendUrl}/?wallet_card_cancel=1`,
          metadata: {
            purpose: "WALLET_TOPUP",
            user_id: String(req.currentUser.id),
            country_code: countryCode,
            currency_code: currencyCode,
            amount: String(amount),
          },
        });

        await pool.query(
          `INSERT INTO public.card_gateway_checkouts (
             provider, purpose, user_id, order_id, country_code, currency_code,
             amount, amount_in_cents, external_checkout_id, checkout_url,
             status, raw_response_json
           )
           VALUES (
             'RECURRENTE', 'WALLET_TOPUP', $1, NULL, $2, $3,
             $4, $5, $6, $7,
             'CREATED', $8::jsonb
           )`,
          [
            req.currentUser.id,
            countryCode,
            session.currency,
            amount,
            session.amountInCents,
            session.checkoutId,
            session.checkoutUrl,
            JSON.stringify(session.raw),
          ]
        );

        res.status(201).json({
          ok: true,
          checkoutId: session.checkoutId,
          checkoutUrl: session.checkoutUrl,
        });
      } catch (err) {
        res.status(500).json({
          error: `Error creando recarga con tarjeta local: ${err.message}`,
        });
      }
    }
  );

  // Webhook oficial de Recurrente (idempotente)
  router.post("/api/webhooks/recurrente", async (req, res) => {
    try {
      const configuredSecret = (
        process.env.RECURRENTE_WEBHOOK_SECRET || ""
      ).trim();
      if (configuredSecret) {
        const providedSecret =
          req.headers["x-recurrente-secret"] ||
          req.query?.secret ||
          "";
        if (String(providedSecret) !== configuredSecret) {
          return res
            .status(401)
            .json({ error: "Firma/secreto de webhook Recurrente inválido." });
        }
      }

      const event = req.body || {};
      const eventType = String(
        event.event_type || event.type || ""
      ).toLowerCase();
      const checkoutId = String(
        event.checkout?.id ||
          event.data?.checkout_id ||
          event.checkout_id ||
          ""
      ).trim();
      const paymentId = String(
        event.id || event.payment_intent?.id || event.data?.id || ""
      ).trim();

      const isSucceeded =
        eventType.includes("succeeded") ||
        eventType.includes("paid") ||
        String(event.status || "").toLowerCase() === "paid";

      if (!isSucceeded || !checkoutId) {
        return res.json({ received: true, ignored: true });
      }

      const { rows } = await pool.query(
        `SELECT * FROM public.card_gateway_checkouts
         WHERE external_checkout_id = $1
         LIMIT 1`,
        [checkoutId]
      );
      if (rows.length === 0) {
        return res.json({ received: true, unmatched: true });
      }
      const record = rows[0];
      if (record.status === "PAID") {
        return res.json({ received: true, idempotent: true });
      }

      await pool.query(
        `UPDATE public.card_gateway_checkouts
         SET status = 'PAID',
             external_payment_id = $1,
             webhook_payload_json = $2::jsonb,
             paid_at = now(),
             updated_at = now()
         WHERE id = $3`,
        [paymentId || checkoutId, JSON.stringify(event), record.id]
      );

      if (record.purpose === "WALLET_TOPUP") {
        await creditWalletAtomic({
          userId: record.user_id,
          countryCode: record.country_code || "GT",
          currencyCode: record.currency_code || "GTQ",
          amount: Number(record.amount),
          entryType: "DEPOSIT_CARD_RECURRENTE",
          referenceType: "RECURRENTE_CHECKOUT",
          referenceId: checkoutId,
          description: `Recarga instantánea Visa/Mastercard (${checkoutId})`,
        });
      } else if (record.order_id) {
        await finalizeOrderPaid({
          orderId: record.order_id,
          paymentLabel: "RECURRENTE_VISA_MC",
          externalRef: paymentId || checkoutId,
          actorEmail: "webhook:recurrente",
        });
      }

      return res.json({ received: true, processed: true });
    } catch (err) {
      console.error("[RECURRENTE_WEBHOOK] Error:", err.message);
      return res.status(500).json({ error: err.message });
    }
  });

  router.get(
    "/api/orders/card/recurrente/status/:orderId",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const orderId = parsePositiveInt(req.params.orderId);
        if (!orderId) return res.status(400).json({ error: "orderId inválido." });
        const { rows } = await pool.query(
          `SELECT o.*, dl.tracking_number, dl.carrier_name AS dl_carrier_name, dl.committed_eta_text AS dl_eta
           FROM public.marketplace_orders o
           LEFT JOIN public.dispatch_labels dl ON dl.id = o.dispatch_label_id
           WHERE o.id = $1
           LIMIT 1`,
          [orderId]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: "Orden no encontrada." });
        }
        const order = rows[0];
        if (
          Number(order.buyer_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(403).json({ error: "No autorizado." });
        }
        res.json({ ok: true, order });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // =========================================================================
  // 8. VALIDACIÓN ROBUSTA DPI + TARJETA (ANTIFRAUDE PCI-SAFE + GEMINI VISION)
  // =========================================================================
  router.get(
    "/api/payments/kyc-card/status",
    loadUserContext,
    async (req, res) => {
      try {
        if (!req.currentUser) {
          return res.status(401).json({ error: "Inicia sesión para consultar tu verificación." });
        }
        const { rows: uRows } = await pool.query(
          `SELECT dpi_card_verified, dpi_card_verified_at, verified_card_last4, verified_card_brand
           FROM public.users
           WHERE id = $1
           LIMIT 1`,
          [req.currentUser.id]
        );
        const { rows: vRows } = await pool.query(
          `SELECT id, country_code, document_type, document_number_masked,
                  declared_full_name, cardholder_name, card_brand, card_last4,
                  issuing_bank, name_match_score, risk_score, duplicate_dpi_flag,
                  full_pan_exposure_warning, status, admin_notes, created_at, reviewed_at,
                  ai_verification_json
           FROM public.card_dpi_verifications
           WHERE user_id = $1
           ORDER BY created_at DESC
           LIMIT 1`,
          [req.currentUser.id]
        );
        const u = uRows[0] || {};
        res.json({
          verified: Boolean(u.dpi_card_verified || isAdminUser(req.currentUser)),
          verifiedAt: u.dpi_card_verified_at || null,
          verifiedCardLast4: u.verified_card_last4 || null,
          verifiedCardBrand: u.verified_card_brand || null,
          latestSubmission: vRows[0] || null,
        });
      } catch (err) {
        res.status(500).json({
          error: `Error consultando verificación DPI + Tarjeta (¿ejecutaste local_payments_wallet.sql?): ${err.message}`,
        });
      }
    }
  );

  router.get(
    "/api/payments/kyc-card/doc-image",
    loadUserContext,
    async (req, res) => {
      try {
        if (!req.currentUser) {
          return res.status(401).json({ error: "No autenticado." });
        }
        const key = String(req.query?.key || "").trim();
        if (!key || !key.startsWith("kyc-card-docs/") || key.includes("..")) {
          return res.status(400).json({ error: "Clave de documento inválida." });
        }
        const ownPrefix = `kyc-card-docs/${req.currentUser.id}/`;
        if (!isAdminUser(req.currentUser) && !key.startsWith(ownPrefix)) {
          return res.status(403).json({ error: "No autorizado para ver este documento." });
        }
        if (!wasabiBucket) {
          return res.status(503).json({ error: "Wasabi S3 no configurado." });
        }
        const obj = await s3.send(
          new GetObjectCommand({ Bucket: wasabiBucket, Key: key })
        );
        if (obj.ContentType) res.setHeader("Content-Type", obj.ContentType);
        res.setHeader("Cache-Control", "private, max-age=180");
        obj.Body.pipe(res);
      } catch (err) {
        res.status(404).json({ error: `Documento no disponible: ${err.message}` });
      }
    }
  );

  router.post(
    "/api/payments/kyc-card/submit",
    loadUserContext,
    requireApprovedAccess,
    handleKycCardUpload,
    async (req, res) => {
      try {
        const countryCode = String(req.body?.countryCode || "GT").toUpperCase();
        const documentType = String(req.body?.documentType || "DPI").toUpperCase();
        const rawDocNumber = String(req.body?.documentNumber || "").trim();
        const declaredFullName = String(req.body?.declaredFullName || "").trim();
        const cardholderName = String(req.body?.cardholderName || "").trim();
        const cardBrand = String(req.body?.cardBrand || "VISA").toUpperCase();
        const cardLast4 = String(req.body?.cardLast4 || "").replace(/\D/g, "");
        const issuingBank = String(req.body?.issuingBank || "").trim();

        // Protección estricta PCI-DSS: rechazar si alguien pega los 16 dígitos completos
        if (/\d{12,19}/.test(String(req.body?.cardLast4 || "")) || /\d{12,19}/.test(cardholderName)) {
          return res.status(400).json({
            error: "Por seguridad PCI-DSS NUNCA ingreses los 16 dígitos completos de tu tarjeta. Escribe únicamente los últimos 4 dígitos.",
          });
        }
        if (!/^\d{4}$/.test(cardLast4)) {
          return res.status(400).json({
            error: "Ingresa exactamente los últimos 4 dígitos numéricos de tu tarjeta.",
          });
        }
        if (!["VISA", "MASTERCARD", "AMEX"].includes(cardBrand)) {
          return res.status(400).json({ error: "Marca de tarjeta inválida (VISA, MASTERCARD o AMEX)." });
        }
        if (declaredFullName.length < 5 || cardholderName.length < 5) {
          return res.status(400).json({
            error: "Ingresa tu nombre completo según DPI y el nombre exacto impreso en tu tarjeta.",
          });
        }

        let cleanDocDigits = rawDocNumber.replace(/[\s-]+/g, "");
        if (countryCode === "GT" && documentType === "DPI") {
          const gtCheck = validateGuatemalaDpi(rawDocNumber);
          if (!gtCheck.valid) {
            return res.status(400).json({ error: gtCheck.reason });
          }
          cleanDocDigits = gtCheck.digits;
        } else if (cleanDocDigits.length < 6) {
          return res.status(400).json({ error: "Ingresa un número de documento oficial válido." });
        }

        const dpiFile = req.files?.dpiFront?.[0] || null;
        const selfieFile = req.files?.selfieDpi?.[0] || null;
        const cardFile = req.files?.cardMaskedPhoto?.[0] || null;

        if (!dpiFile) {
          return res.status(400).json({
            error: "La foto frontal nítida de tu DPI / documento oficial es obligatoria.",
          });
        }
        for (const f of [dpiFile, selfieFile, cardFile].filter(Boolean)) {
          if (!ALLOWED_PROOF_MIMES.has(String(f.mimetype || "").toLowerCase())) {
            return res.status(400).json({
              error: "Formato de imagen no permitido. Usa JPG, PNG o WEBP.",
            });
          }
        }

        const docHash = crypto
          .createHash("sha256")
          .update(`sl_dpi_v1:${countryCode}:${cleanDocDigits}`)
          .digest("hex");
        const docMasked = maskDocumentNumber(cleanDocDigits);

        // Detección antifraude de DPI duplicado en OTRA cuenta
        const { rows: dupUsers } = await pool.query(
          `SELECT id FROM public.users
           WHERE dpi_number_hash = $1 AND id <> $2
           LIMIT 1`,
          [docHash, req.currentUser.id]
        );
        const { rows: dupSubs } = await pool.query(
          `SELECT id FROM public.card_dpi_verifications
           WHERE document_number_hash = $1 AND user_id <> $2 AND status <> 'REJECTED'
           LIMIT 1`,
          [docHash, req.currentUser.id]
        );
        const duplicateDpiFlag = dupUsers.length > 0 || dupSubs.length > 0;

        // Subida cifrada/privada a Wasabi S3
        const [dpiUp, selfieUp, cardUp] = await Promise.all([
          uploadPrivateDocToWasabi("kyc-card-docs", req.currentUser.id, dpiFile),
          uploadPrivateDocToWasabi("kyc-card-docs", req.currentUser.id, selfieFile),
          uploadPrivateDocToWasabi("kyc-card-docs", req.currentUser.id, cardFile),
        ]);

        // Validación local de coincidencia de nombre + Gemini Vision Antifraude
        const localNameScore = computeNameMatchScore(declaredFullName, cardholderName);
        const aiVerif = await analyzeDpiCardWithGemini({
          dpiFile,
          selfieFile,
          cardFile,
          declaredFullName,
          cardholderName,
          cardLast4,
          cardBrand,
          countryCode,
          documentType,
          geminiApiKey,
          geminiModel,
        });

        let nameMatchScore = localNameScore;
        if (aiVerif?.dpiNameExtracted) {
          const dpiToCard = computeNameMatchScore(aiVerif.dpiNameExtracted, cardholderName);
          nameMatchScore = Math.min(localNameScore, dpiToCard);
        }
        if (Number.isFinite(Number(aiVerif?.nameMatchScore))) {
          nameMatchScore = Math.round((nameMatchScore + Number(aiVerif.nameMatchScore)) / 2);
        }

        let riskScore = 15;
        if (duplicateDpiFlag) riskScore += 55;
        if (nameMatchScore < 60) riskScore += 40;
        else if (nameMatchScore < 85) riskScore += 18;
        if (!selfieFile) riskScore += 15;
        if (!cardFile) riskScore += 10;
        if (aiVerif?.tamperingSuspected) riskScore += 45;
        if (aiVerif?.dpiLooksAuthentic === false) riskScore += 40;
        if (aiVerif?.selfieMatchesDpi === false) riskScore += 35;
        if (aiVerif?.cardLast4Matches === false) riskScore += 30;
        if (Number.isFinite(Number(aiVerif?.riskScore))) {
          riskScore = Math.round(Math.max(riskScore, Number(aiVerif.riskScore)));
        }
        riskScore = Math.max(0, Math.min(100, riskScore));

        const fullPanExposureWarning = Boolean(aiVerif?.fullPanExposed);
        const ipAddress = String(req.headers["x-forwarded-for"] || req.ip || "").slice(0, 120);
        const userAgent = String(req.headers["user-agent"] || "").slice(0, 240);

        const { rows } = await pool.query(
          `INSERT INTO public.card_dpi_verifications (
             user_id, country_code, document_type, document_number_masked, document_number_hash,
             declared_full_name, cardholder_name, card_brand, card_last4, issuing_bank,
             dpi_front_key, dpi_front_url, dpi_front_sha256,
             selfie_dpi_key, selfie_dpi_url,
             card_masked_photo_key, card_masked_photo_url,
             ai_verification_json, name_match_score, risk_score,
             duplicate_dpi_flag, full_pan_exposure_warning,
             ip_address, user_agent, status
           )
           VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, $9, $10,
             $11, $12, $13,
             $14, $15,
             $16, $17,
             $18::jsonb, $19, $20,
             $21, $22,
             $23, $24, 'PENDING_REVIEW'
           )
           RETURNING *`,
          [
            req.currentUser.id,
            countryCode,
            documentType,
            docMasked,
            docHash,
            declaredFullName,
            cardholderName,
            cardBrand,
            cardLast4,
            issuingBank || null,
            dpiUp.key,
            dpiUp.url,
            dpiUp.sha256,
            selfieUp.key,
            selfieUp.url,
            cardUp.key,
            cardUp.url,
            aiVerif ? JSON.stringify(aiVerif) : null,
            nameMatchScore,
            riskScore,
            duplicateDpiFlag,
            fullPanExposureWarning,
            ipAddress,
            userAgent,
          ]
        );

        await writeLog({
          eventType: "KYC_DPI_TARJETA_ENVIADO",
          actor: req.currentUser.email,
          countryCode,
          detail: `Expediente KYC #${rows[0].id} (${documentType} ${docMasked} + ${cardBrand} ••••${cardLast4}). Coincidencia nombre=${nameMatchScore}%, riesgo=${riskScore}/100, duplicado=${duplicateDpiFlag}.`,
        });

        res.status(201).json({
          ok: true,
          submission: rows[0],
          aiSummary: aiVerif,
          message: duplicateDpiFlag
            ? "Expediente recibido con alerta de DPI duplicado. El administrador revisará tu caso."
            : fullPanExposureWarning
            ? "Expediente recibido, pero detectamos dígitos descubiertos en tu tarjeta. Te recomendamos tapar los primeros 12 dígitos antes de reenviar."
            : "Validación DPI + Tarjeta enviada y pre-auditada con Gemini IA. En cuanto el administrador la apruebe (1 clic), podrás pagar con Visa/Mastercard local y en Lives.",
        });
      } catch (err) {
        res.status(500).json({
          error: `Error enviando validación DPI + Tarjeta: ${err.message}`,
        });
      }
    }
  );

  router.get(
    "/api/admin/payments/kyc-card",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const statusFilter = String(req.query?.status || "PENDING_REVIEW").toUpperCase();
        const params = [];
        let whereSql = "";
        if (statusFilter !== "ALL") {
          params.push(statusFilter);
          whereSql = "WHERE v.status = $1";
        }
        const { rows } = await pool.query(
          `SELECT v.*, u.email AS user_email, u.full_name AS user_full_name, u.dpi_card_verified
           FROM public.card_dpi_verifications v
           LEFT JOIN public.users u ON u.id = v.user_id
           ${whereSql}
           ORDER BY v.created_at DESC
           LIMIT 100`,
          params
        );
        res.json({ verifications: rows });
      } catch (err) {
        res.status(500).json({
          error: `Error cargando expedientes DPI + Tarjeta: ${err.message}`,
        });
      }
    }
  );

  router.post(
    "/api/admin/payments/kyc-card/:id/review",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const id = parsePositiveInt(req.params.id);
        if (!id) return res.status(400).json({ error: "ID inválido." });
        const decision = String(req.body?.decision || "").toUpperCase();
        if (!["APPROVE", "REJECT", "REVOKE"].includes(decision)) {
          return res.status(400).json({ error: "decision debe ser APPROVE, REJECT o REVOKE." });
        }
        const adminNotes = String(req.body?.adminNotes || "").trim();

        const { rows } = await pool.query(
          "SELECT * FROM public.card_dpi_verifications WHERE id = $1 LIMIT 1",
          [id]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: "Expediente KYC no encontrado." });
        }
        const item = rows[0];
        const nextStatus =
          decision === "APPROVE"
            ? "APPROVED"
            : decision === "REVOKE"
            ? "REVOKED"
            : "REJECTED";

        const { rows: updated } = await pool.query(
          `UPDATE public.card_dpi_verifications
           SET status = $1,
               admin_notes = $2,
               reviewed_by = $3,
               reviewed_at = now(),
               updated_at = now()
           WHERE id = $4
           RETURNING *`,
          [
            nextStatus,
            adminNotes ||
              (decision === "APPROVE"
                ? "DPI y titularidad de tarjeta verificados."
                : "Validación rechazada o revocada por seguridad."),
            req.currentUser.id,
            id,
          ]
        );

        if (decision === "APPROVE") {
          await pool.query(
            `UPDATE public.users
             SET dpi_card_verified = TRUE,
                 dpi_card_verified_at = now(),
                 dpi_number_hash = $1,
                 verified_card_last4 = $2,
                 verified_card_brand = $3,
                 updated_at = now()
             WHERE id = $4`,
            [item.document_number_hash, item.card_last4, item.card_brand, item.user_id]
          );
        } else {
          await pool.query(
            `UPDATE public.users
             SET dpi_card_verified = FALSE,
                 updated_at = now()
             WHERE id = $1`,
            [item.user_id]
          );
        }

        await writeLog({
          eventType:
            decision === "APPROVE"
              ? "KYC_DPI_TARJETA_APROBADO"
              : "KYC_DPI_TARJETA_RECHAZADO",
          actor: req.currentUser.email,
          countryCode: item.country_code || "GT",
          detail: `Expediente DPI+Tarjeta #${item.id} (${item.card_brand} ••••${item.card_last4}) marcado como ${nextStatus}.`,
        });

        res.json({
          ok: true,
          verification: updated[0],
          message:
            decision === "APPROVE"
              ? `Usuario aprobado: DPI verificado con tarjeta ${item.card_brand} ••••${item.card_last4}.`
              : `Expediente marcado como ${nextStatus} y bloqueo de tarjeta aplicado.`,
        });
      } catch (err) {
        res.status(500).json({ error: `Error revisando expediente DPI+Tarjeta: ${err.message}` });
      }
    }
  );

  return router;
}
