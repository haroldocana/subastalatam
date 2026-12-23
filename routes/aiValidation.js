import express from "express";

const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com",
  "tempmail.com",
  "temp-mail.org",
  "guerrillamail.com",
  "10minutemail.com",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "dispostable.com",
  "getnada.com",
  "mohmal.com",
  "fakeinbox.com",
]);

const AUCTION_PHRASE_MAP_ES_TO_EN = [
  [/\bhola\b/gi, "hello"],
  [/\bcu[aá]nto cuesta\b/gi, "how much is it"],
  [/\bprecio\b/gi, "price"],
  [/\bm[aá]s env[ií]o\b/gi, "plus shipping"],
  [/\benv[ií]o gratis\b/gi, "free shipping"],
  [/\benv[ií]o\b/gi, "shipping"],
  [/\bnuevo\b/gi, "new"],
  [/\busado\b/gi, "used"],
  [/\boriginal\b/gi, "authentic"],
  [/\btalla\b/gi, "size"],
  [/\bdisponible\b/gi, "available"],
  [/\bvendido\b/gi, "sold"],
  [/\bganador\b/gi, "winner"],
  [/\bpuja\b/gi, "bid"],
  [/\bsubasta\b/gi, "auction"],
  [/\bgracias\b/gi, "thank you"],
];

const AUCTION_PHRASE_MAP_EN_TO_ES = [
  [/\bhello\b|\bhi\b/gi, "hola"],
  [/\bhow much\b/gi, "cuánto cuesta"],
  [/\bplus shipping\b/gi, "más envío"],
  [/\bfree shipping\b/gi, "envío gratis"],
  [/\bshipping\b/gi, "envío"],
  [/\bprice\b/gi, "precio"],
  [/\bbrand new\b|\bnew\b/gi, "nuevo"],
  [/\bused\b/gi, "usado"],
  [/\bauthentic\b/gi, "original"],
  [/\bsize\b/gi, "talla"],
  [/\bavailable\b/gi, "disponible"],
  [/\bsold\b/gi, "vendido"],
  [/\bwinner\b/gi, "ganador"],
  [/\bbid\b/gi, "puja"],
  [/\bauction\b/gi, "subasta"],
  [/\bthank you\b|\bthanks\b/gi, "gracias"],
];

function isWeakTaxId(taxId) {
  const clean = String(taxId || "").replace(/[^a-zA-Z0-9]/g, "");
  if (clean.length < 5) return true;
  if (/^(.)\1+$/.test(clean)) return true;
  if (/^(12345|123456|1234567|12345678|abcdef)/i.test(clean)) return true;
  return false;
}

function getEmailDomain(email) {
  const parts = String(email || "").trim().toLowerCase().split("@");
  return parts.length === 2 ? parts[1] : "";
}

function heuristicTranslate(text, targetLang) {
  let out = String(text || "").trim();
  const pairs =
    targetLang === "en"
      ? AUCTION_PHRASE_MAP_ES_TO_EN
      : AUCTION_PHRASE_MAP_EN_TO_ES;
  for (const [regex, replacement] of pairs) {
    out = out.replace(regex, replacement);
  }
  return out;
}

export async function evaluateOnboardingOptionB({
  pool,
  user,
  application,
  callGeminiJson,
  writeLog,
  legalConsent = null,
}) {
  const email = String(user?.email || application?.email || "")
    .trim()
    .toLowerCase();
  const roleType = String(
    application?.role_type || user?.role_type || "BUYER"
  ).toUpperCase();
  const declaredCountry = String(
    application?.declared_country_code || user?.country_code || "GT"
  ).toUpperCase();
  const detectedCountry = application?.detected_country_code
    ? String(application.detected_country_code).toUpperCase()
    : null;
  const fullName = String(
    application?.full_name_or_business || user?.full_name || ""
  ).trim();
  const taxId = String(application?.tax_or_national_id || "").trim();
  const phone = String(application?.phone_number || "").trim();
  const address = String(application?.address_line || "").trim();
  const ipAddress = application?.ip_address || null;

  const reasons = [];
  let riskScore = 0;

  const hasCountryMismatch = Boolean(
    detectedCountry && detectedCountry !== declaredCountry
  );
  if (hasCountryMismatch) {
    riskScore += 55;
    reasons.push(
      `Discrepancia de país: declaró ${declaredCountry}, IP detectó ${detectedCountry}.`
    );
  } else if (detectedCountry) {
    reasons.push(`País coherente con conexión (${declaredCountry}).`);
  }

  const domain = getEmailDomain(email);
  const isDisposableEmail = DISPOSABLE_EMAIL_DOMAINS.has(domain);
  if (isDisposableEmail) {
    riskScore += 50;
    reasons.push(`Correo de dominio temporal/desechable detectado (${domain}).`);
  }

  if (isWeakTaxId(taxId)) {
    riskScore += 35;
    reasons.push(
      "Identificación fiscal o nacional (NIT/DPI/RFC/RUC) demasiado corta o con patrón repetitivo."
    );
  }

  if (fullName.length < 4 || !/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/.test(fullName)) {
    riskScore += 25;
    reasons.push("Nombre completo o razón social incompleto o sospechoso.");
  }

  if (phone.length < 7) {
    riskScore += 10;
    reasons.push("Teléfono faltante o incompleto.");
  }

  if (address.length < 6) {
    riskScore += 10;
    reasons.push("Dirección física faltante o demasiado breve.");
  }

  let priorRejectedSameIp = 0;
  if (ipAddress) {
    try {
      const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM public.onboarding_applications
         WHERE ip_address = $1::text
           AND admin_review_status = 'REJECTED'
           AND id <> $2::bigint`,
        [String(ipAddress), Number(application?.id || 0)]
      );
      priorRejectedSameIp = rows[0]?.cnt || 0;
    } catch {
      priorRejectedSameIp = 0;
    }
  }
  if (priorRejectedSameIp > 0) {
    riskScore += 40;
    reasons.push(
      `La IP tiene ${priorRejectedSameIp} solicitud(es) rechazada(s) previamente.`
    );
  }

  if (legalConsent?.clauseVersion) {
    riskScore = Math.max(0, riskScore - 5);
    reasons.push(`Términos legales aceptados (${legalConsent.clauseVersion}).`);
  }

  let decisionSource = "ML_RULES_ENGINE";
  let aiSummary = "";

  if (typeof callGeminiJson === "function") {
    try {
      const gem = await callGeminiJson("FRAUD_REVIEW", {
        countryCode: declaredCountry,
        roleType,
        fullName,
        emailDomain: domain,
        taxIdLength: taxId.length,
        hasPhone: phone.length >= 7,
        hasAddress: address.length >= 6,
        declaredCountry,
        detectedCountry,
        preliminaryRiskScore: riskScore,
        preliminaryReasons: reasons,
      });

      if (gem && gem.source === "gemini") {
        decisionSource = "HYBRID_ML_GEMINI";
        if (gem.summary) aiSummary = String(gem.summary).trim();
        if (gem.riskLevel === "ALTO" && riskScore < 60) {
          riskScore = Math.min(100, riskScore + 25);
          reasons.push("Gemini clasificó el perfil en nivel de riesgo ALTO.");
        } else if (gem.riskLevel === "MODERADO" && riskScore < 30) {
          riskScore = Math.min(100, riskScore + 10);
        }
        if (Array.isArray(gem.flags)) {
          for (const f of gem.flags.slice(0, 3)) {
            const text = String(f || "").trim();
            if (text && !reasons.includes(text)) reasons.push(`IA: ${text}`);
          }
        }
      }
    } catch {
      // Mantiene el motor ML determinístico sin interrumpir el registro
    }
  }

  riskScore = Math.min(100, Math.max(0, Math.round(riskScore)));

  let decision = "HOLD_FOR_ADMIN";
  let updatedUser = user;
  let updatedApplication = application;

  const isBuyer = roleType === "BUYER";
  if (isBuyer) {
    if (
      riskScore <= 25 &&
      !hasCountryMismatch &&
      !isDisposableEmail &&
      priorRejectedSameIp === 0
    ) {
      decision = "AUTO_APPROVED";
      if (!aiSummary) {
        aiSummary =
          "Comprador verificado con bajo riesgo por el motor IA/ML. Aprobación automática activada (Opción B).";
      }
    } else if (riskScore >= 75) {
      decision = "REJECTED";
      if (!aiSummary) {
        aiSummary =
          "Solicitud de comprador bloqueada automáticamente por alto riesgo antifraude. Revisar factores en el reporte.";
      }
    } else {
      decision = "HOLD_FOR_ADMIN";
      if (!aiSummary) {
        aiSummary =
          "Comprador retenido para validación manual del administrador por señales de riesgo moderado.";
      }
    }
  } else {
    reasons.push(
      `Rol ${roleType} requiere suscripción activa y validación final del administrador (Política Opción B).`
    );
    if (riskScore >= 80) {
      decision = "REJECTED";
      if (!aiSummary) {
        aiSummary = `Pre-auditoría IA marcó riesgo alto (${riskScore}/100) para ${roleType}. Recomendado rechazar salvo evidencia adicional.`;
      }
    } else {
      decision = "HOLD_FOR_ADMIN";
      if (!aiSummary) {
        aiSummary = `Pre-auditoría IA completada para ${roleType} (riesgo ${riskScore}/100). En espera de suscripción y aprobación administrativa.`;
      }
    }
  }

  try {
    if (decision === "AUTO_APPROVED" && user?.id) {
      const { rows: uRows } = await pool.query(
        `UPDATE public.users
         SET account_status = 'APPROVED',
             country_verified = true,
             security_hold = false,
             can_enter_platform = true,
             can_interact = true,
             can_buy = true,
             updated_at = now()
         WHERE id = $1::bigint AND role_type <> 'ADMIN'
         RETURNING *`,
        [Number(user.id)]
      );
      if (uRows[0]) updatedUser = uRows[0];

      if (application?.id) {
        const { rows: aRows } = await pool.query(
          `UPDATE public.onboarding_applications
           SET fraud_risk_score = $1::integer,
               fraud_flags = $2::jsonb,
               admin_review_status = 'APPROVED',
               admin_review_notes = $3::text,
               reviewed_at = now()
           WHERE id = $4::bigint
           RETURNING *`,
          [
            Number(riskScore),
            JSON.stringify(reasons),
            String(aiSummary),
            Number(application.id),
          ]
        );
        if (aRows[0]) updatedApplication = aRows[0];
      }
    } else if (decision === "REJECTED" && user?.id) {
      const { rows: uRows } = await pool.query(
        `UPDATE public.users
         SET account_status = 'REJECTED',
             security_hold = true,
             can_enter_platform = false,
             can_interact = false,
             can_buy = false,
             updated_at = now()
         WHERE id = $1::bigint AND role_type <> 'ADMIN'
         RETURNING *`,
        [Number(user.id)]
      );
      if (uRows[0]) updatedUser = uRows[0];

      if (application?.id) {
        const { rows: aRows } = await pool.query(
          `UPDATE public.onboarding_applications
           SET fraud_risk_score = $1::integer,
               fraud_flags = $2::jsonb,
               admin_review_status = 'REJECTED',
               admin_review_notes = $3::text,
               reviewed_at = now()
           WHERE id = $4::bigint
           RETURNING *`,
          [
            Number(riskScore),
            JSON.stringify(reasons),
            String(aiSummary),
            Number(application.id),
          ]
        );
        if (aRows[0]) updatedApplication = aRows[0];
      }
    } else if (application?.id) {
      const { rows: aRows } = await pool.query(
        `UPDATE public.onboarding_applications
         SET fraud_risk_score = $1::integer,
             fraud_flags = $2::jsonb,
             admin_review_notes = $3::text
         WHERE id = $4::bigint
         RETURNING *`,
        [
          Number(riskScore),
          JSON.stringify(reasons),
          String(aiSummary),
          Number(application.id),
        ]
      );
      if (aRows[0]) updatedApplication = aRows[0];
    }
  } catch (updateErr) {
    console.error("Error aplicando resultado IA Opción B:", updateErr.message);
  }

  let report = null;
  try {
    const { rows: repRows } = await pool.query(
      `INSERT INTO public.ai_validation_reports (
         application_id, user_id, applicant_email, applicant_name,
         requested_role, country_code, risk_score, decision,
         decision_source, reasons, ai_summary, raw_signals
       )
       VALUES (
         $1::bigint, $2::bigint, $3::text, $4::text,
         $5::text, $6::text, $7::integer, $8::text,
         $9::text, $10::jsonb, $11::text, $12::jsonb
       )
       RETURNING *`,
      [
        application?.id ? Number(application.id) : null,
        user?.id ? Number(user.id) : null,
        email,
        fullName || null,
        roleType,
        declaredCountry,
        Number(riskScore),
        decision,
        decisionSource,
        JSON.stringify(reasons),
        aiSummary,
        JSON.stringify({
          declaredCountry,
          detectedCountry,
          hasCountryMismatch,
          isDisposableEmail,
          priorRejectedSameIp,
          hasLegalConsent: Boolean(legalConsent?.clauseVersion),
        }),
      ]
    );
    report = repRows[0] || null;
  } catch (repErr) {
    console.error("Error guardando ai_validation_reports:", repErr.message);
  }

  if (typeof writeLog === "function") {
    await writeLog({
      eventType: `VALIDACION_IA_${decision}`,
      actor: email || "sistema",
      countryCode: declaredCountry,
      detail: `Motor ${decisionSource} evaluó ${roleType} con riesgo=${riskScore}/100 -> ${decision}. ${aiSummary}`,
    });
  }

  return {
    decision,
    riskScore,
    reasons,
    aiSummary,
    user: updatedUser,
    application: updatedApplication,
    report,
  };
}

export function createAiExtensionsRouter({
  pool,
  loadUserContext,
  requireApprovedAccess,
  isAdminUser,
  callGeminiJson,
  writeLog,
}) {
  const router = express.Router();

  router.post("/api/ai/translate", loadUserContext, async (req, res) => {
    try {
      const text = String(req.body?.text || "").trim();
      const targetLang =
        String(req.body?.targetLang || "es").toLowerCase() === "en"
          ? "en"
          : "es";
      if (!text) {
        return res
          .status(400)
          .json({ error: "Envía el texto a traducir en el campo 'text'." });
      }

      const clipped = text.slice(0, 600);
      let translatedText = "";
      let source = "heuristic";

      if (process.env.GEMINI_API_KEY) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 7000);
        try {
          const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
          const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
            model
          )}:generateContent?key=${encodeURIComponent(
            process.env.GEMINI_API_KEY
          )}`;
          const prompt =
            targetLang === "en"
              ? `Translate this live auction chat message accurately into natural English. Return ONLY valid JSON: {"translatedText": string, "detectedLang": "es"|"en"}. Text: ${JSON.stringify(
                  clipped
                )}`
              : `Traduce este mensaje de subasta en vivo al español latinoamericano natural. Devuelve ÚNICAMENTE JSON válido: {"translatedText": string, "detectedLang": "en"|"es"}. Texto: ${JSON.stringify(
                  clipped
                )}`;

          const gRes = await fetch(endpoint, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json" },
            }),
          });
          if (gRes.ok) {
            const gData = await gRes.json();
            const raw = gData?.candidates?.[0]?.content?.parts?.[0]?.text || "";
            const cleaned = raw
              .trim()
              .replace(/^```(?:json)?\s*/i, "")
              .replace(/\s*```$/i, "");
            const parsed = JSON.parse(cleaned);
            if (parsed?.translatedText) {
              translatedText = String(parsed.translatedText).trim();
              source = "gemini";
            }
          }
        } catch {
          // Usa fallback heurístico abajo
        } finally {
          clearTimeout(timeout);
        }
      }

      if (!translatedText) {
        translatedText = heuristicTranslate(clipped, targetLang);
      }

      res.json({
        ok: true,
        source,
        targetLang,
        originalText: clipped,
        translatedText,
      });
    } catch (err) {
      res.status(500).json({ error: `Error al traducir: ${err.message}` });
    }
  });

  router.post(
    "/api/ai/fixed-price-coach",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const countryCode = String(
          req.body?.countryCode || req.currentUser.country_code || "GT"
        ).toUpperCase();
        const isAdmin = isAdminUser(req.currentUser);

        const params = [];
        let where = "status = 'ACTIVE' AND COALESCE(is_live_auction, false) = false";
        if (!isAdmin) {
          params.push(req.currentUser.id);
          where += ` AND seller_user_id = $${params.length}`;
        }

        const { rows: fixedListings } = await pool.query(
          `SELECT id, title, category_slug, price, shipping_amount, currency_code,
                  promo_label, image_url, created_at
           FROM public.listings
           WHERE ${where}
           ORDER BY created_at DESC
           LIMIT 30`,
          params
        );

        const sampleItems = fixedListings.slice(0, 10).map((l) => ({
          id: l.id,
          title: l.title,
          category: l.category_slug,
          price: Number(l.price),
          shipping: Number(l.shipping_amount || 0),
          hasPhoto: Boolean(l.image_url),
          hasPromo: Boolean(l.promo_label),
          currency: l.currency_code,
        }));

        const requestedItem = req.body?.item || null;
        let result = null;

        if (typeof callGeminiJson === "function") {
          result = await callGeminiJson("SELLER_ANALYTICS", {
            countryCode,
            focus: "FIXED_PRICE_MARKETPLACE_OPTIMIZATION",
            activeFixedListingsCount: fixedListings.length,
            sampleFixedItems: sampleItems,
            targetItem: requestedItem,
            instruction:
              "Actúa como experto en Machine Learning de e-commerce para productos de PRECIO FIJO en Marketplace (no solo subastas). Analiza los precios, envío, fotos y títulos, y devuelve recomendaciones concretas para aumentar conversión y ventas rápidas.",
          });
        }

        if (!result) {
          const withoutPhoto = sampleItems.filter((i) => !i.hasPhoto).length;
          const highShipping = sampleItems.filter(
            (i) => i.shipping > i.price * 0.18
          ).length;

          result = {
            source: "heuristic",
            headline: `Diagnóstico IA para ${fixedListings.length} producto(s) de precio fijo (${countryCode})`,
            summary:
              "Optimizar foto principal, habilitar Mejor Oferta con mínimo automático y ofrecer envío combinado incrementa la conversión de productos de precio fijo entre 18% y 35%.",
            insights: [
              withoutPhoto > 0
                ? `${withoutPhoto} publicación(es) no tienen fotografía subida a Wasabi; agregar fotos claras duplica clics.`
                : "Tus productos activos cuentan con soporte visual adecuado.",
              highShipping > 0
                ? `${highShipping} producto(s) tienen envío superior al 18% del precio; considera absorber parte del envío en el precio final.`
                : "La relación envío/precio está dentro del rango competitivo.",
              "Destaca garantía, condición y entrega estimada del transportista en las primeras 80 letras del título.",
            ],
            recommendedActions: [
              "Activar botón 'Mejor Oferta' con contraoferta automática al 88%-92% del precio fijo.",
              "Agrupar artículos complementarios con envío combinado (+25% por unidad extra).",
              "Promocionar tus productos fijos más rentables fijándolos por ID durante tu transmisión Live.",
            ],
          };
        }

        if (typeof writeLog === "function") {
          await writeLog({
            eventType: "IA_FIXED_PRICE_COACH",
            actor: req.currentUser.email,
            countryCode,
            detail: `Coach IA de productos fijos ejecutado sobre ${fixedListings.length} publicaciones (${result.source}).`,
          });
        }

        res.json({
          ok: true,
          activeFixedListingsCount: fixedListings.length,
          result,
        });
      } catch (err) {
        res
          .status(500)
          .json({ error: `Error en Coach IA de precio fijo: ${err.message}` });
      }
    }
  );

  return router;
}
