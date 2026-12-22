import crypto from "crypto";
import express from "express";

const VALID_PLATFORMS = new Set([
  "TIKTOK",
  "INSTAGRAM",
  "FACEBOOK",
  "YOUTUBE",
  "WHATSAPP",
]);

const VALID_BEHAVIOR_EVENTS = new Set([
  "REF_CLICK",
  "VIEW_LISTING",
  "JOIN_LIVE",
  "BID_PLACED",
  "BID_LOST",
  "CHECKOUT_START",
  "PURCHASE_OK",
]);

export const CREATOR_CONTRACT_VERSION = "2026.12-creator-v2";
export const PRIVACY_POLICY_VERSION = "2026.12-privacy-v1";
export const MAX_RECURRING_SUBSCRIPTION_MONTHS = 6;

export const AFFILIATE_TIERS = {
  BRONZE: {
    tier: "BRONZE",
    label: "Bronce",
    minActiveSellers: 0,
    subCommissionPercent: 10,
    gmvCommissionPercent: 1.0,
  },
  SILVER: {
    tier: "SILVER",
    label: "Plata",
    minActiveSellers: 10,
    subCommissionPercent: 12,
    gmvCommissionPercent: 1.25,
  },
  GOLD: {
    tier: "GOLD",
    label: "Oro",
    minActiveSellers: 25,
    subCommissionPercent: 15,
    gmvCommissionPercent: 1.5,
  },
};

export function getAffiliatePolicySummary() {
  return {
    contractVersion: CREATOR_CONTRACT_VERSION,
    privacyPolicyVersion: PRIVACY_POLICY_VERSION,
    maxRecurringSubscriptionMonths: MAX_RECURRING_SUBSCRIPTION_MONTHS,
    maturityDays: 15,
    tiers: [
      AFFILIATE_TIERS.BRONZE,
      AFFILIATE_TIERS.SILVER,
      AFFILIATE_TIERS.GOLD,
    ],
    recurringTermsClause: `Las comisiones recurrentes por suscripción de vendedores referidos aplican únicamente durante los primeros ${MAX_RECURRING_SUBSCRIPTION_MONTHS} meses (6 ciclos mensuales efectivamente pagados y sin contracargo). A partir del mes 7, la suscripción deja de generar comisión recurrente.`,
  };
}

function sha256Hex(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

export function normalizeReferralCode(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 24);
}

function generateDefaultReferralCode(displayName = "", userId = "") {
  const base = String(displayName || "CREATOR")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 8);
  const suffix = String(userId || Math.floor(100 + Math.random() * 899)).slice(
    -4
  );
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${base || "SL"}${suffix}${rand}`.slice(0, 16);
}

export function computeAffiliateTier(activeSellersCount = 0) {
  const count = Number(activeSellersCount) || 0;
  if (count >= AFFILIATE_TIERS.GOLD.minActiveSellers) {
    return {
      ...AFFILIATE_TIERS.GOLD,
      nextTier: null,
      sellersNeededForNext: 0,
    };
  }
  if (count >= AFFILIATE_TIERS.SILVER.minActiveSellers) {
    return {
      ...AFFILIATE_TIERS.SILVER,
      nextTier: "GOLD",
      sellersNeededForNext: Math.max(
        0,
        AFFILIATE_TIERS.GOLD.minActiveSellers - count
      ),
    };
  }
  return {
    ...AFFILIATE_TIERS.BRONZE,
    nextTier: "SILVER",
    sellersNeededForNext: Math.max(
      0,
      AFFILIATE_TIERS.SILVER.minActiveSellers - count
    ),
  };
}

export async function attachReferralOnRegistration(
  pool,
  {
    userId,
    referralCode = "",
    utmSource = "",
    utmMedium = "",
    utmCampaign = "",
    privacyOptIn = true,
    marketingOptIn = false,
    userEmail = "",
    countryCode = "GT",
  }
) {
  if (!userId) return { attributed: false };
  const cleanCode = normalizeReferralCode(referralCode);
  let referredByUserId = null;
  let matchedCode = null;

  try {
    if (cleanCode) {
      const { rows } = await pool.query(
        `SELECT user_id, referral_code
         FROM public.affiliate_partners
         WHERE UPPER(referral_code) = $1
           AND status = 'ACTIVE'
         LIMIT 1`,
        [cleanCode]
      );
      if (rows.length > 0 && Number(rows[0].user_id) !== Number(userId)) {
        referredByUserId = rows[0].user_id;
        matchedCode = rows[0].referral_code;
      }
    }

    const privacyHash = sha256Hex(
      `${PRIVACY_POLICY_VERSION}|u:${userId}|e:${String(userEmail).toLowerCase()}|c:${countryCode}|p:${Boolean(privacyOptIn)}|m:${Boolean(marketingOptIn)}`
    );

    await pool.query(
      `UPDATE public.users
       SET referred_by_code = COALESCE($2, referred_by_code),
           referred_by_user_id = COALESCE($3, referred_by_user_id),
           utm_source = COALESCE(NULLIF($4, ''), utm_source),
           utm_medium = COALESCE(NULLIF($5, ''), utm_medium),
           utm_campaign = COALESCE(NULLIF($6, ''), utm_campaign),
           privacy_opt_in = $7,
           marketing_opt_in = $8,
           privacy_consent_hash = $9,
           privacy_accepted_at = COALESCE(privacy_accepted_at, NOW())
       WHERE id = $1`,
      [
        userId,
        matchedCode,
        referredByUserId,
        String(utmSource || "").trim().slice(0, 80),
        String(utmMedium || "").trim().slice(0, 80),
        String(utmCampaign || "").trim().slice(0, 120),
        Boolean(privacyOptIn),
        Boolean(marketingOptIn),
        privacyHash,
      ]
    );

    return {
      attributed: Boolean(referredByUserId),
      referredByUserId,
      referredByCode: matchedCode,
      privacyConsentHash: privacyHash,
    };
  } catch (err) {
    console.warn("[AFFILIATES] Error atribuyendo registro:", err.message);
    return { attributed: false };
  }
}

export async function matureEligibleAffiliateCommissions(pool) {
  try {
    const { rowCount } = await pool.query(
      `UPDATE public.affiliate_commissions
       SET status = 'AVAILABLE'
       WHERE status = 'PENDING_MATURITY'
         AND matures_at <= NOW()`
    );
    return rowCount || 0;
  } catch {
    return 0;
  }
}

export async function creditAffiliateCommission(
  pool,
  {
    referredUserId,
    sourceType, // "SUBSCRIPTION_PAYMENT" | "ORDER_DELIVERED"
    referenceId,
    grossAmountUsd = 0,
    countryCode = "GT",
    notes = "",
  }
) {
  const gross = Math.max(0, Number(grossAmountUsd) || 0);
  if (!referredUserId || !referenceId || gross <= 0) {
    return { credited: false, reason: "INVALID_INPUT" };
  }

  try {
    const { rows: userRows } = await pool.query(
      `SELECT id, referred_by_user_id, referred_by_code
       FROM public.users
       WHERE id = $1
       LIMIT 1`,
      [referredUserId]
    );
    const refUser = userRows[0];
    if (!refUser?.referred_by_user_id) {
      return { credited: false, reason: "NO_REFERRER" };
    }
    if (Number(refUser.referred_by_user_id) === Number(referredUserId)) {
      return { credited: false, reason: "SELF_REFERRAL_BLOCKED" };
    }

    const { rows: partnerRows } = await pool.query(
      `SELECT *
       FROM public.affiliate_partners
       WHERE user_id = $1 AND status = 'ACTIVE'
       LIMIT 1`,
      [refUser.referred_by_user_id]
    );
    const partner = partnerRows[0];
    if (!partner) {
      return { credited: false, reason: "PARTNER_INACTIVE" };
    }

    // Tope estricto de 6 meses (6 ciclos pagados) para comisiones recurrentes de suscripción
    let cycleTag = "";
    if (sourceType === "SUBSCRIPTION_PAYMENT") {
      const { rows: cycleRows } = await pool.query(
        `SELECT COUNT(*)::int AS paid_cycles
         FROM public.affiliate_commissions
         WHERE affiliate_user_id = $1
           AND referred_user_id = $2
           AND source_type = 'SUBSCRIPTION_PAYMENT'
           AND status <> 'REVERSED'`,
        [partner.user_id, referredUserId]
      );
      const paidCycles = Number(cycleRows[0]?.paid_cycles || 0);
      if (paidCycles >= MAX_RECURRING_SUBSCRIPTION_MONTHS) {
        return {
          credited: false,
          reason: "MAX_RECURRING_MONTHS_REACHED",
          maxRecurringMonths: MAX_RECURRING_SUBSCRIPTION_MONTHS,
        };
      }
      cycleTag = ` [Mes ${paidCycles + 1}/${MAX_RECURRING_SUBSCRIPTION_MONTHS}]`;
    }

    // Recalcula rango del creador según vendedores activos referidos
    const { rows: activeSellerRows } = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM public.users
       WHERE referred_by_user_id = $1
         AND role_type IN ('SELLER_BASIC', 'SELLER_LIVE_PRO')
         AND can_sell = TRUE`,
      [partner.user_id]
    );
    const tierInfo = computeAffiliateTier(activeSellerRows[0]?.total || 0);

    if (
      tierInfo.tier !== partner.tier ||
      Number(partner.sub_commission_percent) !== tierInfo.subCommissionPercent ||
      Number(partner.gmv_commission_percent) !== tierInfo.gmvCommissionPercent
    ) {
      await pool.query(
        `UPDATE public.affiliate_partners
         SET tier = $2,
             sub_commission_percent = $3,
             gmv_commission_percent = $4,
             updated_at = NOW()
         WHERE id = $1`,
        [
          partner.id,
          tierInfo.tier,
          tierInfo.subCommissionPercent,
          tierInfo.gmvCommissionPercent,
        ]
      );
    }

    const ratePercent =
      sourceType === "SUBSCRIPTION_PAYMENT"
        ? tierInfo.subCommissionPercent
        : tierInfo.gmvCommissionPercent;
    const commissionUsd = Number(((gross * ratePercent) / 100).toFixed(2));
    if (commissionUsd <= 0) {
      return { credited: false, reason: "ZERO_COMMISSION" };
    }

    const finalNotes = `${String(notes || "").trim()}${cycleTag}`.trim().slice(0, 240);

    const { rows: inserted } = await pool.query(
      `INSERT INTO public.affiliate_commissions (
         affiliate_user_id, referred_user_id, referral_code,
         source_type, reference_id, country_code,
         gross_amount_usd, commission_rate_percent, commission_usd,
         status, matures_at, notes
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING_MATURITY', NOW() + INTERVAL '15 days', $10)
       ON CONFLICT (source_type, reference_id) DO NOTHING
       RETURNING *`,
      [
        partner.user_id,
        referredUserId,
        partner.referral_code,
        sourceType,
        String(referenceId).slice(0, 120),
        String(countryCode || "GT").toUpperCase().slice(0, 4),
        gross,
        ratePercent,
        commissionUsd,
        finalNotes,
      ]
    );

    if (inserted.length === 0) {
      return { credited: false, reason: "DUPLICATE_REFERENCE" };
    }

    return {
      credited: true,
      commission: inserted[0],
      tier: tierInfo.tier,
    };
  } catch (err) {
    console.warn("[AFFILIATES] Error acreditando comisión:", err.message);
    return { credited: false, reason: "DB_ERROR" };
  }
}

export default function createAffiliatesRouter({
  pool,
  loadUserContext,
  requireAdmin,
  writeLog,
  frontendBaseUrl = "https://subastalatam.onrender.com",
}) {
  const router = express.Router();
  const baseUrl = String(frontendBaseUrl || "https://subastalatam.onrender.com")
    .split(",")[0]
    .trim()
    .replace(/\/+$/, "");

  // 0) Política vigente del Programa de Creadores (pública para sincronizar UI y términos)
  router.get("/api/affiliates/policy", (_req, res) => {
    res.json({ ok: true, policy: getAffiliatePolicySummary() });
  });

  // 1) Registrar clic de referido + UTM (público y liviano)
  router.post("/api/affiliates/track-click", async (req, res) => {
    try {
      const code = normalizeReferralCode(req.body?.referralCode);
      const utmSource = String(req.body?.utmSource || "").trim().slice(0, 80);
      const utmMedium = String(req.body?.utmMedium || "").trim().slice(0, 80);
      const utmCampaign = String(req.body?.utmCampaign || "").trim().slice(0, 120);
      const countryCode = String(req.body?.countryCode || "GT")
        .trim()
        .toUpperCase()
        .slice(0, 4);
      const sessionKey = String(req.body?.sessionKey || "").trim().slice(0, 64);

      let validPartner = false;
      if (code) {
        const { rowCount } = await pool.query(
          `UPDATE public.affiliate_partners
           SET clicks_count = clicks_count + 1,
               updated_at = NOW()
           WHERE UPPER(referral_code) = $1
             AND status = 'ACTIVE'`,
          [code]
        );
        validPartner = (rowCount || 0) > 0;
      }

      if (code || utmSource || utmCampaign) {
        await pool.query(
          `INSERT INTO public.user_behavior_events (
             session_key, country_code, event_type,
             referral_code, utm_source, utm_medium, utm_campaign, metadata
           )
           VALUES ($1, $2, 'REF_CLICK', $3, $4, $5, $6, $7)`,
          [
            sessionKey || null,
            countryCode || "GT",
            code || null,
            utmSource || null,
            utmMedium || null,
            utmCampaign || null,
            JSON.stringify({ validPartner }),
          ]
        );
      }

      res.json({ ok: true, validPartner, referralCode: code || null });
    } catch (err) {
      res.status(500).json({ error: `Error registrando clic: ${err.message}` });
    }
  });

  // 2) Telemetría First-Party legal (sin PII, lista para ML y recomendaciones)
  router.post("/api/affiliates/event", async (req, res) => {
    try {
      const eventType = String(req.body?.eventType || "")
        .trim()
        .toUpperCase();
      if (!VALID_BEHAVIOR_EVENTS.has(eventType)) {
        return res.status(400).json({ error: "Tipo de evento no permitido." });
      }

      const countryCode = String(req.body?.countryCode || "GT")
        .trim()
        .toUpperCase()
        .slice(0, 4);
      const categorySlug = String(req.body?.categorySlug || "")
        .trim()
        .slice(0, 80);
      const listingId = String(req.body?.listingId || "").trim().slice(0, 80);
      const referralCode = normalizeReferralCode(req.body?.referralCode);
      const sessionKey = String(req.body?.sessionKey || "").trim().slice(0, 64);
      const userId = Number.isInteger(Number(req.body?.userId))
        ? Number(req.body.userId)
        : null;

      const safeMeta =
        req.body?.metadata && typeof req.body.metadata === "object"
          ? JSON.stringify(req.body.metadata).slice(0, 800)
          : "{}";

      await pool.query(
        `INSERT INTO public.user_behavior_events (
           user_id, session_key, country_code, event_type,
           category_slug, listing_id, referral_code, metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [
          userId,
          sessionKey || null,
          countryCode,
          eventType,
          categorySlug || null,
          listingId || null,
          referralCode || null,
          safeMeta,
        ]
      );

      res.json({ ok: true });
    } catch {
      res.json({ ok: false });
    }
  });

  // 3) Alta en el Programa de Creadores / Influencers (con contrato SHA-256)
  router.post("/api/affiliates/enroll", loadUserContext, async (req, res) => {
    try {
      const user = req.currentUser;
      const platform = String(req.body?.primaryPlatform || "TIKTOK")
        .trim()
        .toUpperCase();
      const socialHandle = String(req.body?.socialHandle || "")
        .trim()
        .slice(0, 80);
      const payoutPaypalEmail = String(
        req.body?.payoutPaypalEmail || user.email || ""
      )
        .trim()
        .toLowerCase()
        .slice(0, 120);
      const acceptedTerms = Boolean(req.body?.acceptedCreatorTerms);

      if (!VALID_PLATFORMS.has(platform)) {
        return res.status(400).json({
          error:
            "Selecciona una red social válida (TikTok, Instagram, Facebook, YouTube o WhatsApp).",
        });
      }
      if (!socialHandle || socialHandle.length < 2) {
        return res
          .status(400)
          .json({ error: "Ingresa tu @usuario o nombre de canal/página." });
      }
      if (!payoutPaypalEmail || !payoutPaypalEmail.includes("@")) {
        return res.status(400).json({
          error:
            "Ingresa un correo PayPal válido para recibir tus comisiones.",
        });
      }
      if (!acceptedTerms) {
        return res.status(400).json({
          error:
            "Debes aceptar las reglas del Programa de Creadores (incluyendo el tope de 6 meses en comisiones recurrentes de suscripción y #AliadoSubastaLatam).",
        });
      }

      const existingRes = await pool.query(
        "SELECT * FROM public.affiliate_partners WHERE user_id = $1 LIMIT 1",
        [user.id]
      );
      if (existingRes.rows.length > 0) {
        const current = existingRes.rows[0];
        const updated = await pool.query(
          `UPDATE public.affiliate_partners
           SET primary_platform = $2,
               social_handle = $3,
               payout_paypal_email = $4,
               contract_version = $5,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            current.id,
            platform,
            socialHandle,
            payoutPaypalEmail,
            CREATOR_CONTRACT_VERSION,
          ]
        );
        return res.json({
          ok: true,
          partner: updated.rows[0],
          policy: getAffiliatePolicySummary(),
          shareUrl: `${baseUrl}/?ref=${encodeURIComponent(updated.rows[0].referral_code)}`,
          message: "Perfil de Creador actualizado correctamente.",
        });
      }

      let desiredCode = normalizeReferralCode(req.body?.referralCode);
      if (!desiredCode || desiredCode.length < 4) {
        desiredCode = generateDefaultReferralCode(
          user.full_name || socialHandle,
          user.id
        );
      }

      const conflict = await pool.query(
        "SELECT 1 FROM public.affiliate_partners WHERE UPPER(referral_code) = $1 LIMIT 1",
        [desiredCode]
      );
      if (conflict.rows.length > 0) {
        return res.status(409).json({
          error: `El código "${desiredCode}" ya está en uso. Prueba otro código personalizado.`,
        });
      }

      const bronze = AFFILIATE_TIERS.BRONZE;
      const consentHash = sha256Hex(
        `${CREATOR_CONTRACT_VERSION}|u:${user.id}|code:${desiredCode}|handle:${socialHandle}|paypal:${payoutPaypalEmail}|maxMonths:${MAX_RECURRING_SUBSCRIPTION_MONTHS}`
      );

      const { rows } = await pool.query(
        `INSERT INTO public.affiliate_partners (
           user_id, referral_code, display_name, primary_platform,
           social_handle, country_code, payout_paypal_email,
           tier, sub_commission_percent, gmv_commission_percent,
           status, contract_version, consent_hash
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'ACTIVE', $11, $12)
         RETURNING *`,
        [
          user.id,
          desiredCode,
          String(user.full_name || user.email || "Creador").slice(0, 120),
          platform,
          socialHandle,
          String(user.country_code || "GT").toUpperCase(),
          payoutPaypalEmail,
          bronze.tier,
          bronze.subCommissionPercent,
          bronze.gmvCommissionPercent,
          CREATOR_CONTRACT_VERSION,
          consentHash,
        ]
      );

      writeLog?.({
        eventType: "CREATOR_ENROLLED",
        actor: user.email || String(user.id),
        countryCode: user.country_code || "GT",
        detail: `Creador afiliado ${desiredCode} (${platform}: ${socialHandle}) · contrato ${CREATOR_CONTRACT_VERSION} (tope ${MAX_RECURRING_SUBSCRIPTION_MONTHS}m) · hash ${consentHash.slice(0, 16)}.`,
      });

      res.status(201).json({
        ok: true,
        partner: rows[0],
        policy: getAffiliatePolicySummary(),
        shareUrl: `${baseUrl}/?ref=${encodeURIComponent(rows[0].referral_code)}`,
        message: `¡Bienvenido al Programa de Creadores! Tu código ${rows[0].referral_code} ya está activo.`,
      });
    } catch (err) {
      res
        .status(500)
        .json({ error: `Error activando cuenta de creador: ${err.message}` });
    }
  });

  // 4) Panel personal del Creador / Influencer + preferencias de privacidad ARCO
  router.get("/api/affiliates/me", loadUserContext, async (req, res) => {
    try {
      const user = req.currentUser;
      await matureEligibleAffiliateCommissions(pool);

      const { rows: partnerRows } = await pool.query(
        "SELECT * FROM public.affiliate_partners WHERE user_id = $1 LIMIT 1",
        [user.id]
      );
      const partner = partnerRows[0] || null;
      const policy = getAffiliatePolicySummary();

      const privacy = {
        privacyOptIn: user.privacy_opt_in !== false,
        marketingOptIn: Boolean(user.marketing_opt_in),
        privacyAcceptedAt: user.privacy_accepted_at || null,
        referredByCode: user.referred_by_code || null,
      };

      if (!partner) {
        return res.json({
          enrolled: false,
          partner: null,
          shareUrl: null,
          policy,
          privacy,
        });
      }

      const [refSummaryRes, commSummaryRes, recentCommRes, recentRefsRes] =
        await Promise.all([
          pool.query(
            `SELECT
               COUNT(*)::int AS total_referrals,
               COUNT(*) FILTER (WHERE role_type = 'BUYER')::int AS referred_buyers,
               COUNT(*) FILTER (WHERE role_type IN ('SELLER_BASIC', 'SELLER_LIVE_PRO'))::int AS referred_sellers,
               COUNT(*) FILTER (WHERE role_type IN ('SELLER_BASIC', 'SELLER_LIVE_PRO') AND can_sell = TRUE)::int AS active_sellers
             FROM public.users
             WHERE referred_by_user_id = $1`,
            [user.id]
          ),
          pool.query(
            `SELECT
               COALESCE(SUM(commission_usd) FILTER (WHERE status = 'PENDING_MATURITY'), 0)::numeric(12,2) AS pending_maturity_usd,
               COALESCE(SUM(commission_usd) FILTER (WHERE status = 'AVAILABLE'), 0)::numeric(12,2) AS available_usd,
               COALESCE(SUM(commission_usd) FILTER (WHERE status = 'PAID'), 0)::numeric(12,2) AS paid_usd,
               COALESCE(SUM(gross_amount_usd) FILTER (WHERE status <> 'REVERSED'), 0)::numeric(12,2) AS total_generated_usd
             FROM public.affiliate_commissions
             WHERE affiliate_user_id = $1`,
            [user.id]
          ),
          pool.query(
            `SELECT id, source_type, reference_id, country_code,
                    gross_amount_usd, commission_rate_percent, commission_usd,
                    status, matures_at, paid_at, payout_reference, notes, created_at
             FROM public.affiliate_commissions
             WHERE affiliate_user_id = $1
             ORDER BY created_at DESC
             LIMIT 25`,
            [user.id]
          ),
          pool.query(
            `SELECT id, full_name, role_type, country_code, account_status, can_sell, created_at
             FROM public.users
             WHERE referred_by_user_id = $1
             ORDER BY created_at DESC
             LIMIT 20`,
            [user.id]
          ),
        ]);

      const refStats = refSummaryRes.rows[0] || {};
      const commStats = commSummaryRes.rows[0] || {};
      const tierInfo = computeAffiliateTier(refStats.active_sellers || 0);

      res.json({
        enrolled: true,
        policy,
        partner: {
          ...partner,
          tier: tierInfo.tier,
          tier_label: tierInfo.label,
          sub_commission_percent: tierInfo.subCommissionPercent,
          gmv_commission_percent: tierInfo.gmvCommissionPercent,
        },
        shareUrl: `${baseUrl}/?ref=${encodeURIComponent(partner.referral_code)}`,
        stats: {
          clicks: Number(partner.clicks_count || 0),
          totalReferrals: Number(refStats.total_referrals || 0),
          referredBuyers: Number(refStats.referred_buyers || 0),
          referredSellers: Number(refStats.referred_sellers || 0),
          activeSubscribedSellers: Number(refStats.active_sellers || 0),
          pendingMaturityUsd: Number(commStats.pending_maturity_usd || 0),
          availableUsd: Number(commStats.available_usd || 0),
          paidUsd: Number(commStats.paid_usd || 0),
          totalGeneratedUsd: Number(commStats.total_generated_usd || 0),
          nextTier: tierInfo.nextTier,
          sellersNeededForNext: tierInfo.sellersNeededForNext,
          maxRecurringSubscriptionMonths: MAX_RECURRING_SUBSCRIPTION_MONTHS,
        },
        recentCommissions: recentCommRes.rows,
        recentReferrals: recentRefsRes.rows.map((r) => ({
          id: r.id,
          nameMasked:
            String(r.full_name || "Usuario").slice(0, 2) +
            "***" +
            String(r.full_name || "").slice(-2),
          role_type: r.role_type,
          country_code: r.country_code,
          account_status: r.account_status,
          can_sell: Boolean(r.can_sell),
          created_at: r.created_at,
        })),
        privacy,
      });
    } catch (err) {
      res
        .status(500)
        .json({ error: `Error cargando panel de creador: ${err.message}` });
    }
  });

  // 5) Derechos ARCO y Preferencias de Privacidad del Usuario
  router.post(
    "/api/affiliates/privacy-preferences",
    loadUserContext,
    async (req, res) => {
      try {
        const user = req.currentUser;
        const privacyOptIn = req.body?.privacyOptIn !== false;
        const marketingOptIn = Boolean(req.body?.marketingOptIn);
        const hash = sha256Hex(
          `${PRIVACY_POLICY_VERSION}|u:${user.id}|p:${privacyOptIn}|m:${marketingOptIn}|ts:${Date.now()}`
        );

        await pool.query(
          `UPDATE public.users
           SET privacy_opt_in = $2,
               marketing_opt_in = $3,
               privacy_consent_hash = $4,
               privacy_accepted_at = NOW()
           WHERE id = $1`,
          [user.id, privacyOptIn, marketingOptIn, hash]
        );

        writeLog?.({
          eventType: "PRIVACY_PREFERENCES_UPDATED",
          actor: user.email || String(user.id),
          countryCode: user.country_code || "GT",
          detail: `Opt-in analítica: ${privacyOptIn} · Alertas comerciales: ${marketingOptIn} · hash ${hash.slice(0, 14)}`,
        });

        res.json({
          ok: true,
          privacyOptIn,
          marketingOptIn,
          privacyConsentHash: hash,
        });
      } catch (err) {
        res.status(500).json({
          error: `No se pudieron guardar tus preferencias de privacidad: ${err.message}`,
        });
      }
    }
  );

  // 6) Consola Admin: Ranking de Influencers, Liquidaciones y Señales First-Party para ML
  router.get(
    "/api/admin/affiliates/overview",
    loadUserContext,
    requireAdmin,
    async (_req, res) => {
      try {
        const maturedNow = await matureEligibleAffiliateCommissions(pool);

        const [partnersRes, commissionsRes, mlSignalsRes, churnAlertsRes] =
          await Promise.all([
            pool.query(
              `SELECT
                 ap.*,
                 (SELECT COUNT(*)::int FROM public.users u WHERE u.referred_by_user_id = ap.user_id) AS referred_total,
                 (SELECT COUNT(*)::int FROM public.users u WHERE u.referred_by_user_id = ap.user_id AND u.role_type IN ('SELLER_BASIC','SELLER_LIVE_PRO') AND u.can_sell = TRUE) AS active_sellers,
                 COALESCE((SELECT SUM(c.commission_usd) FROM public.affiliate_commissions c WHERE c.affiliate_user_id = ap.user_id AND c.status = 'AVAILABLE'), 0)::numeric(12,2) AS available_usd,
                 COALESCE((SELECT SUM(c.commission_usd) FROM public.affiliate_commissions c WHERE c.affiliate_user_id = ap.user_id AND c.status = 'PAID'), 0)::numeric(12,2) AS paid_usd,
                 COALESCE((SELECT SUM(c.gross_amount_usd) FROM public.affiliate_commissions c WHERE c.affiliate_user_id = ap.user_id AND c.status <> 'REVERSED'), 0)::numeric(12,2) AS generated_usd
               FROM public.affiliate_partners ap
               ORDER BY generated_usd DESC, referred_total DESC
               LIMIT 50`
            ),
            pool.query(
              `SELECT c.*, ap.display_name AS affiliate_name, ap.payout_paypal_email
               FROM public.affiliate_commissions c
               LEFT JOIN public.affiliate_partners ap ON ap.user_id = c.affiliate_user_id
               ORDER BY c.created_at DESC
               LIMIT 50`
            ),
            pool.query(
              `SELECT
                 event_type,
                 COALESCE(category_slug, 'general') AS category_slug,
                 COUNT(*)::int AS events_count
               FROM public.user_behavior_events
               WHERE created_at >= NOW() - INTERVAL '30 days'
               GROUP BY event_type, COALESCE(category_slug, 'general')
               ORDER BY events_count DESC
               LIMIT 15`
            ),
            pool.query(
              `SELECT u.id, u.full_name, u.email, u.role_type, u.country_code,
                      COUNT(l.id)::int AS total_listings,
                      MAX(l.created_at) AS last_listing_at
               FROM public.users u
               LEFT JOIN public.listings l ON l.seller_user_id = u.id
               WHERE u.role_type IN ('SELLER_BASIC', 'SELLER_LIVE_PRO')
                 AND u.can_sell = TRUE
               GROUP BY u.id
               HAVING COUNT(l.id) = 0 OR MAX(l.created_at) < NOW() - INTERVAL '7 days'
               ORDER BY last_listing_at ASC NULLS FIRST
               LIMIT 15`
            ),
          ]);

        res.json({
          ok: true,
          maturedNow,
          policy: getAffiliatePolicySummary(),
          partners: partnersRes.rows,
          commissions: commissionsRes.rows,
          mlSignals30d: mlSignalsRes.rows,
          sellerChurnAlerts: churnAlertsRes.rows,
        });
      } catch (err) {
        res.status(500).json({
          error: `Error cargando analítica de creadores: ${err.message}`,
        });
      }
    }
  );

  // 7) Admin: Marcar comisión como PAID o REVERSED
  router.post(
    "/api/admin/affiliates/commissions/:id/pay",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const commId = Number(req.params.id);
        if (!Number.isInteger(commId) || commId <= 0) {
          return res.status(400).json({ error: "ID de comisión inválido." });
        }
        const nextStatus =
          String(req.body?.status || "PAID").toUpperCase() === "REVERSED"
            ? "REVERSED"
            : "PAID";
        const payoutReference = String(req.body?.payoutReference || "")
          .trim()
          .slice(0, 120);

        const { rows } = await pool.query(
          `UPDATE public.affiliate_commissions
           SET status = $2,
               paid_at = CASE WHEN $2 = 'PAID' THEN NOW() ELSE paid_at END,
               payout_reference = COALESCE(NULLIF($3, ''), payout_reference)
           WHERE id = $1
           RETURNING *`,
          [commId, nextStatus, payoutReference]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: "Comisión no encontrada." });
        }

        writeLog?.({
          eventType:
            nextStatus === "PAID"
              ? "AFFILIATE_COMMISSION_PAID"
              : "AFFILIATE_COMMISSION_REVERSED",
          actor: req.currentUser.email,
          countryCode: rows[0].country_code || "GT",
          detail: `Comisión #${commId} ($${rows[0].commission_usd} USD) marcada como ${nextStatus}. Ref: ${payoutReference || "N/A"}`,
        });

        res.json({ ok: true, commission: rows[0] });
      } catch (err) {
        res.status(500).json({
          error: `Error actualizando comisión: ${err.message}`,
        });
      }
    }
  );

  return router;
}
