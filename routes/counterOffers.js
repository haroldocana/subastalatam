import express from "express";

function parsePositiveInt(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Envía correo al vendedor (o comprador) usando Resend API o un Webhook de correo si está configurado en Render.
 * No requiere instalar dependencias extra (usa fetch nativo de Node 20+).
 */
async function sendCounterOfferEmail({ to, subject, html, text }) {
  const cleanTo = String(to || "").trim();
  if (!cleanTo || !cleanTo.includes("@")) {
    return { status: "SKIPPED_NO_EMAIL", detail: "Destinatario sin correo válido." };
  }

  const resendKey = String(process.env.RESEND_API_KEY || "").trim();
  const fromAddress =
    String(process.env.EMAIL_FROM || "").trim() ||
    "SubastaLatam <notificaciones@subastalatam.com>";

  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [cleanTo],
          subject,
          html,
          text,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          status: "EMAIL_ERROR",
          detail: data?.message || `HTTP ${res.status}`,
        };
      }
      return {
        status: "SENT",
        provider: "resend",
        messageId: data?.id || null,
      };
    } catch (err) {
      return { status: "EMAIL_ERROR", detail: err.message };
    }
  }

  const webhookUrl = String(process.env.EMAIL_WEBHOOK_URL || "").trim();
  if (webhookUrl) {
    try {
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: cleanTo, subject, html, text }),
      });
      if (!res.ok) {
        return { status: "EMAIL_ERROR", detail: `Webhook HTTP ${res.status}` };
      }
      return { status: "SENT", provider: "webhook" };
    } catch (err) {
      return { status: "EMAIL_ERROR", detail: err.message };
    }
  }

  return {
    status: "IN_APP_ONLY",
    detail:
      "Configura RESEND_API_KEY (o EMAIL_WEBHOOK_URL) en Render para entrega directa a bandeja de entrada; notificación guardada en la app.",
  };
}

export default function createCounterOffersRouter({
  pool,
  loadUserContext,
  requireApprovedAccess,
  isAdminUser,
  writeLog,
}) {
  const router = express.Router();
  let schemaReadyPromise = null;

  async function ensureCounterOffersSchema() {
    if (!schemaReadyPromise) {
      schemaReadyPromise = (async () => {
        await pool.query(`
          ALTER TABLE public.listings
            ADD COLUMN IF NOT EXISTS allow_counter_offer BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS min_counter_offer_amount NUMERIC(14, 2);
        `);

        await pool.query(`
          CREATE TABLE IF NOT EXISTS public.marketplace_counter_offers (
            id BIGSERIAL PRIMARY KEY,
            listing_id BIGINT NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
            seller_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
            buyer_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
            buyer_email TEXT,
            buyer_name TEXT,
            seller_email TEXT,
            published_price NUMERIC(14, 2) NOT NULL,
            min_allowed_price NUMERIC(14, 2) NOT NULL,
            offered_price NUMERIC(14, 2) NOT NULL,
            currency_code TEXT NOT NULL DEFAULT 'GTQ',
            country_code TEXT NOT NULL DEFAULT 'GT',
            buyer_message TEXT,
            seller_response TEXT,
            status TEXT NOT NULL DEFAULT 'PENDING',
            email_status TEXT NOT NULL DEFAULT 'PENDING',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            responded_at TIMESTAMPTZ
          );
        `);

        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_counter_offers_seller
            ON public.marketplace_counter_offers (seller_user_id, status, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_counter_offers_buyer
            ON public.marketplace_counter_offers (buyer_user_id, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_counter_offers_listing
            ON public.marketplace_counter_offers (listing_id, status);
        `);
      })().catch((err) => {
        schemaReadyPromise = null;
        console.error("[COUNTER-OFFERS] Error preparando esquema:", err.message);
      });
    }
    return schemaReadyPromise;
  }

  ensureCounterOffersSchema();

  // =========================================================================
  // 1. VENDEDOR: Configurar si un producto del Marketplace acepta contraoferta
  //    y cuál es el precio mínimo aceptado
  // =========================================================================
  router.patch(
    "/api/listings/:id/counter-offer-settings",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        await ensureCounterOffersSchema();
        const listingId = parsePositiveInt(req.params.id);
        if (!listingId) {
          return res.status(400).json({ error: "ID de producto inválido." });
        }

        const { rows: found } = await pool.query(
          "SELECT * FROM public.listings WHERE id = $1 LIMIT 1",
          [listingId]
        );
        if (found.length === 0) {
          return res.status(404).json({ error: "Producto no encontrado." });
        }

        const listing = found[0];
        if (
          Number(listing.seller_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(403).json({
            error: "Solo el vendedor dueño del producto puede cambiar su contraoferta.",
          });
        }

        const allow = Boolean(req.body?.allowCounterOffer);
        const minAmountRaw = req.body?.minCounterOfferAmount;
        const publishedPrice = Number(listing.price || listing.starting_bid || 0);

        let cleanMin = null;
        if (allow) {
          const parsedMin = Number(minAmountRaw);
          if (!Number.isFinite(parsedMin) || parsedMin <= 0) {
            return res.status(400).json({
              error:
                "Indica un precio mínimo aceptado mayor a 0 para activar la contraoferta.",
            });
          }
          if (publishedPrice > 0 && parsedMin >= publishedPrice) {
            return res.status(400).json({
              error: `El mínimo de contraoferta (${parsedMin}) debe ser menor al precio publicado (${publishedPrice}).`,
            });
          }
          cleanMin = Number(parsedMin.toFixed(2));
        }

        const { rows: updated } = await pool.query(
          `UPDATE public.listings
           SET allow_counter_offer = $1,
               min_counter_offer_amount = $2
           WHERE id = $3
           RETURNING *`,
          [allow, cleanMin, listingId]
        );

        await writeLog({
          eventType: "CONFIG_CONTRAOFERTA_MARKETPLACE",
          actor: req.currentUser.email,
          countryCode: listing.country_code || "GT",
          detail: allow
            ? `Contraoferta habilitada en "${listing.title}" (mínimo ${listing.currency_code || "GTQ"} ${cleanMin} / publicado ${publishedPrice}).`
            : `Contraoferta deshabilitada en "${listing.title}".`,
        });

        res.json({
          message: allow
            ? "Contraoferta configurada correctamente para el Marketplace."
            : "Contraoferta desactivada para este producto.",
          listing: updated[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // =========================================================================
  // 2. COMPRADOR: Enviar contraoferta SOLO en el Marketplace (NUNCA en Live)
  //    Valida rango [min_counter_offer_amount, price) y envía correo al vendedor
  // =========================================================================
  router.post(
    "/api/marketplace/counter-offers",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        await ensureCounterOffersSchema();

        const channel = String(req.body?.channel || "MARKETPLACE").toUpperCase();
        if (channel === "LIVE") {
          return res.status(400).json({
            error:
              "Las contraofertas NO están permitidas durante transmisiones Live. Usa el Marketplace para enviar una contraoferta.",
          });
        }

        const listingId = parsePositiveInt(req.body?.listingId);
        const offeredPrice = Number(req.body?.offeredPrice);
        const buyerMessage = String(req.body?.message || "").trim().slice(0, 400);

        if (!listingId) {
          return res
            .status(400)
            .json({ error: "Selecciona un producto válido del Marketplace." });
        }
        if (!Number.isFinite(offeredPrice) || offeredPrice <= 0) {
          return res
            .status(400)
            .json({ error: "Ingresa un monto válido para tu contraoferta." });
        }

        const { rows: found } = await pool.query(
          `SELECT l.*, u.email AS seller_email, u.full_name AS seller_name
           FROM public.listings l
           LEFT JOIN public.users u ON u.id = l.seller_user_id
           WHERE l.id = $1
           LIMIT 1`,
          [listingId]
        );

        if (found.length === 0) {
          return res
            .status(404)
            .json({ error: "Producto no encontrado en el Marketplace." });
        }

        const listing = found[0];

        if (listing.status && String(listing.status).toUpperCase() !== "ACTIVE") {
          return res
            .status(400)
            .json({ error: "Este producto ya no está disponible para contraofertas." });
        }

        if (!listing.allow_counter_offer) {
          return res.status(400).json({
            error:
              "El vendedor no habilitó contraofertas para este producto. Solo está disponible al precio publicado.",
          });
        }

        if (
          Number(listing.seller_user_id) === Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(400).json({
            error: "No puedes enviar una contraoferta a tu propio producto.",
          });
        }

        const publishedPrice = Number(listing.price || listing.starting_bid || 0);
        const minAllowed = Number(listing.min_counter_offer_amount || 0);
        const currency = listing.currency_code || "GTQ";

        if (minAllowed > 0 && offeredPrice < minAllowed) {
          return res.status(400).json({
            code: "BELOW_SELLER_MIN",
            minAllowed,
            publishedPrice,
            currency,
            error: `Tu contraoferta (${currency} ${offeredPrice.toFixed(2)}) está por debajo del mínimo configurado por el vendedor (${currency} ${minAllowed.toFixed(2)}). Ingresa un monto dentro del rango permitido.`,
          });
        }

        if (publishedPrice > 0 && offeredPrice >= publishedPrice) {
          return res.status(400).json({
            code: "ABOVE_PUBLISHED_PRICE",
            error: `Tu oferta (${currency} ${offeredPrice.toFixed(2)}) iguala o supera el precio publicado (${currency} ${publishedPrice.toFixed(2)}). Puedes comprarlo directamente.`,
          });
        }

        const sellerEmail =
          listing.seller_email || listing.paypal_account || "";
        const buyerName =
          req.currentUser.full_name || req.currentUser.email || "Comprador";

        const frontendUrl = (
          process.env.FRONTEND_URL || "https://subastalatam.onrender.com"
        ).replace(/\/+$/, "");

        const emailSubject = `Nueva contraoferta en SubastaLatam: ${listing.title} (${currency} ${offeredPrice.toFixed(2)})`;
        const emailText = [
          `Hola ${listing.seller_name || "Vendedor"},`,
          ``,
          `Has recibido una nueva contraoferta en el Marketplace de SubastaLatam:`,
          `- Producto: ${listing.title} (#${listing.item_code || listing.id})`,
          `- Precio publicado: ${currency} ${publishedPrice.toFixed(2)}`,
          `- Mínimo que configuraste: ${currency} ${minAllowed.toFixed(2)}`,
          `- Contraoferta del comprador: ${currency} ${offeredPrice.toFixed(2)}`,
          `- Comprador: ${buyerName} (${req.currentUser.email})`,
          buyerMessage ? `- Mensaje: ${buyerMessage}` : "",
          ``,
          `Ingresa a tu panel en ${frontendUrl} para Aceptar o Rechazar esta contraoferta.`,
        ]
          .filter(Boolean)
          .join("\n");

        const emailHtml = `
          <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:12px;">
            <h2 style="margin:0 0 12px;color:#0f172a;">Nueva contraoferta recibida en SubastaLatam</h2>
            <p style="color:#334155;">Hola <strong>${escapeHtml(listing.seller_name || "Vendedor")}</strong>, un comprador envió una contraoferta dentro del rango que configuraste:</p>
            <table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:14px;">
              <tr><td style="padding:6px 0;color:#64748b;">Producto:</td><td style="padding:6px 0;font-weight:bold;">${escapeHtml(listing.title)} (#${escapeHtml(listing.item_code || listing.id)})</td></tr>
              <tr><td style="padding:6px 0;color:#64748b;">Precio publicado:</td><td style="padding:6px 0;">${escapeHtml(currency)} ${publishedPrice.toFixed(2)}</td></tr>
              <tr><td style="padding:6px 0;color:#64748b;">Mínimo permitido:</td><td style="padding:6px 0;">${escapeHtml(currency)} ${minAllowed.toFixed(2)}</td></tr>
              <tr><td style="padding:6px 0;color:#64748b;">Contraoferta:</td><td style="padding:6px 0;font-weight:bold;color:#059669;font-size:16px;">${escapeHtml(currency)} ${offeredPrice.toFixed(2)}</td></tr>
              <tr><td style="padding:6px 0;color:#64748b;">Comprador:</td><td style="padding:6px 0;">${escapeHtml(buyerName)} (${escapeHtml(req.currentUser.email)})</td></tr>
              ${buyerMessage ? `<tr><td style="padding:6px 0;color:#64748b;">Mensaje:</td><td style="padding:6px 0;">${escapeHtml(buyerMessage)}</td></tr>` : ""}
            </table>
            <a href="${escapeHtml(frontendUrl)}" style="display:inline-block;padding:10px 18px;background:#1d4ed8;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold;">Responder en SubastaLatam</a>
          </div>
        `;

        const emailResult = await sendCounterOfferEmail({
          to: sellerEmail,
          subject: emailSubject,
          html: emailHtml,
          text: emailText,
        });

        const { rows: createdRows } = await pool.query(
          `INSERT INTO public.marketplace_counter_offers (
             listing_id, seller_user_id, buyer_user_id,
             buyer_email, buyer_name, seller_email,
             published_price, min_allowed_price, offered_price,
             currency_code, country_code, buyer_message,
             status, email_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'PENDING', $13)
           RETURNING *`,
          [
            listingId,
            listing.seller_user_id || null,
            req.currentUser.id,
            req.currentUser.email,
            buyerName,
            sellerEmail || null,
            publishedPrice,
            minAllowed,
            Number(offeredPrice.toFixed(2)),
            currency,
            listing.country_code || "GT",
            buyerMessage || null,
            emailResult.status,
          ]
        );

        await writeLog({
          eventType: "CONTRAOFERTA_MARKETPLACE",
          actor: req.currentUser.email,
          countryCode: listing.country_code || "GT",
          detail: `Contraoferta #${createdRows[0].id} por ${currency} ${offeredPrice.toFixed(2)} en "${listing.title}" -> vendedor ${sellerEmail || "registrado"} (correo: ${emailResult.status}).`,
        });

        res.status(201).json({
          message:
            emailResult.status === "SENT"
              ? `Contraoferta enviada y notificada por correo a ${sellerEmail}.`
              : "Contraoferta enviada y registrada en el buzón del vendedor.",
          offer: createdRows[0],
          emailNotification: emailResult,
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // =========================================================================
  // 3. CONSULTAR CONTRAOFERTAS (recibidas como vendedor y enviadas como comprador)
  // =========================================================================
  router.get(
    "/api/marketplace/counter-offers",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        await ensureCounterOffersSchema();
        const uid = req.currentUser.id;
        const isAdmin = isAdminUser(req.currentUser);

        const receivedQuery = isAdmin
          ? `SELECT co.*, l.title AS listing_title, l.item_code, l.image_url AS listing_image_url
             FROM public.marketplace_counter_offers co
             LEFT JOIN public.listings l ON l.id = co.listing_id
             ORDER BY co.created_at DESC
             LIMIT 100`
          : `SELECT co.*, l.title AS listing_title, l.item_code, l.image_url AS listing_image_url
             FROM public.marketplace_counter_offers co
             LEFT JOIN public.listings l ON l.id = co.listing_id
             WHERE co.seller_user_id = $1
             ORDER BY co.created_at DESC
             LIMIT 100`;

        const { rows: receivedOffers } = await pool.query(
          receivedQuery,
          isAdmin ? [] : [uid]
        );

        const { rows: sentOffers } = await pool.query(
          `SELECT co.*, l.title AS listing_title, l.item_code, l.image_url AS listing_image_url
           FROM public.marketplace_counter_offers co
           LEFT JOIN public.listings l ON l.id = co.listing_id
           WHERE co.buyer_user_id = $1
           ORDER BY co.created_at DESC
           LIMIT 100`,
          [uid]
        );

        res.json({ receivedOffers, sentOffers });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // =========================================================================
  // 4. VENDEDOR: Aceptar o Rechazar una contraoferta (y notificar al comprador)
  // =========================================================================
  router.patch(
    "/api/marketplace/counter-offers/:id",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        await ensureCounterOffersSchema();
        const offerId = parsePositiveInt(req.params.id);
        if (!offerId) {
          return res.status(400).json({ error: "ID de contraoferta inválido." });
        }

        const decision = String(req.body?.decision || "").toUpperCase();
        if (!["ACCEPTED", "REJECTED"].includes(decision)) {
          return res.status(400).json({
            error: "decision debe ser ACCEPTED o REJECTED.",
          });
        }
        const sellerResponse = String(req.body?.sellerResponse || "")
          .trim()
          .slice(0, 400);

        const { rows: found } = await pool.query(
          `SELECT co.*, l.title AS listing_title
           FROM public.marketplace_counter_offers co
           LEFT JOIN public.listings l ON l.id = co.listing_id
           WHERE co.id = $1
           LIMIT 1`,
          [offerId]
        );
        if (found.length === 0) {
          return res.status(404).json({ error: "Contraoferta no encontrada." });
        }

        const offer = found[0];
        if (
          Number(offer.seller_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(403).json({
            error: "No tienes permiso para responder esta contraoferta.",
          });
        }

        const { rows: updated } = await pool.query(
          `UPDATE public.marketplace_counter_offers
           SET status = $1,
               seller_response = $2,
               responded_at = now()
           WHERE id = $3
           RETURNING *`,
          [decision, sellerResponse || null, offerId]
        );

        if (offer.buyer_email) {
          const subject =
            decision === "ACCEPTED"
              ? `¡Tu contraoferta fue ACEPTADA! ${offer.listing_title}`
              : `Respuesta a tu contraoferta en SubastaLatam: ${offer.listing_title}`;
          const text =
            decision === "ACCEPTED"
              ? `El vendedor aceptó tu contraoferta de ${offer.currency_code} ${offer.offered_price} por "${offer.listing_title}". Ingresa a SubastaLatam para completar tu pago protegido.`
              : `El vendedor rechazó tu contraoferta de ${offer.currency_code} ${offer.offered_price} por "${offer.listing_title}". ${sellerResponse}`;
          await sendCounterOfferEmail({
            to: offer.buyer_email,
            subject,
            text,
            html: `<p>${escapeHtml(text)}</p>`,
          });
        }

        await writeLog({
          eventType:
            decision === "ACCEPTED"
              ? "CONTRAOFERTA_ACEPTADA"
              : "CONTRAOFERTA_RECHAZADA",
          actor: req.currentUser.email,
          countryCode: offer.country_code || "GT",
          detail: `Contraoferta #${offerId} (${offer.currency_code} ${offer.offered_price}) marcada como ${decision}.`,
        });

        res.json({
          message:
            decision === "ACCEPTED"
              ? "Contraoferta aceptada. El comprador ya puede completar el pago."
              : "Contraoferta rechazada.",
          offer: updated[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  return router;
}
