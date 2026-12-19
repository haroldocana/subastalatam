import express from "express";

function parsePositiveInt(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

// Validación estándar Luhn para verificar que la tarjeta tenga formato válido (NO se guarda el número completo)
function passesLuhnCheck(digits) {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function detectCardBrand(digits) {
  if (/^4/.test(digits)) return "VISA";
  if (/^(5[1-5]|2[2-7])/.test(digits)) return "MASTERCARD";
  if (/^3[47]/.test(digits)) return "AMEX";
  return "CARD";
}

function maskDisplayName(name, email) {
  const base = String(name || email || "Comprador").trim();
  if (base.length <= 3) return `${base[0] || "C"}***`;
  return `${base.slice(0, 2)}***${base.slice(-2)}`;
}

export default function createMarketplaceAuctionsRouter({
  pool,
  loadUserContext,
  requireApprovedAccess,
  isAdminUser,
  writeLog,
}) {
  const router = express.Router();
  let schemaReadyPromise = null;

  async function ensureAuctionsSchema() {
    if (!schemaReadyPromise) {
      schemaReadyPromise = (async () => {
        await pool.query(`
          ALTER TABLE public.users
            ADD COLUMN IF NOT EXISTS payment_method_verified BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS payment_card_brand TEXT,
            ADD COLUMN IF NOT EXISTS payment_card_last4 TEXT,
            ADD COLUMN IF NOT EXISTS payment_card_exp TEXT,
            ADD COLUMN IF NOT EXISTS payment_card_holder TEXT,
            ADD COLUMN IF NOT EXISTS payment_verified_at TIMESTAMPTZ;
        `);

        await pool.query(`
          ALTER TABLE public.listings
            ADD COLUMN IF NOT EXISTS auction_duration_days INT,
            ADD COLUMN IF NOT EXISTS auction_ends_at TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS auction_locked BOOLEAN NOT NULL DEFAULT FALSE,
            ADD COLUMN IF NOT EXISTS current_bid_amount NUMERIC(14, 2),
            ADD COLUMN IF NOT EXISTS current_bidder_id BIGINT,
            ADD COLUMN IF NOT EXISTS current_bidder_name TEXT,
            ADD COLUMN IF NOT EXISTS current_max_bid_amount NUMERIC(14, 2),
            ADD COLUMN IF NOT EXISTS bids_count INT NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS winner_user_id BIGINT,
            ADD COLUMN IF NOT EXISTS winner_name TEXT,
            ADD COLUMN IF NOT EXISTS winning_amount NUMERIC(14, 2);
        `);

        await pool.query(`
          CREATE TABLE IF NOT EXISTS public.marketplace_auction_bids (
            id BIGSERIAL PRIMARY KEY,
            listing_id BIGINT NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
            bidder_user_id BIGINT REFERENCES public.users(id) ON DELETE SET NULL,
            bidder_email TEXT,
            bidder_name TEXT,
            bid_amount NUMERIC(14, 2) NOT NULL,
            max_bid_amount NUMERIC(14, 2),
            currency_code TEXT NOT NULL DEFAULT 'GTQ',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
          );
        `);

        await pool.query(`
          CREATE INDEX IF NOT EXISTS idx_mp_auction_bids_listing
            ON public.marketplace_auction_bids (listing_id, bid_amount DESC, created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_listings_auction_ends
            ON public.listings (auction_ends_at) WHERE auction_ends_at IS NOT NULL;
        `);
      })().catch((err) => {
        schemaReadyPromise = null;
        console.error("[MP-AUCTIONS] Error preparando esquema:", err.message);
      });
    }
    return schemaReadyPromise;
  }

  ensureAuctionsSchema();

  // Finaliza automáticamente la subasta cuando llega a 00:00:00
  async function finalizeAuctionIfExpired(client, listing) {
    if (!listing || !listing.auction_ends_at) return listing;
    const status = String(listing.status || "").toUpperCase();
    if (status !== "ACTIVE") return listing;

    const endsMs = new Date(listing.auction_ends_at).getTime();
    if (Number.isNaN(endsMs) || Date.now() < endsMs) return listing;

    const hasBids =
      Number(listing.bids_count || 0) > 0 && listing.current_bidder_id;
    const newStatus = hasBids ? "SOLD" : "ENDED_NO_BIDS";

    const { rows: updated } = await client.query(
      `UPDATE public.listings
       SET status = $1,
           winner_user_id = CASE WHEN $2::boolean THEN current_bidder_id ELSE NULL END,
           winner_name = CASE WHEN $2::boolean THEN current_bidder_name ELSE NULL END,
           winning_amount = CASE WHEN $2::boolean THEN current_bid_amount ELSE NULL END
       WHERE id = $3
       RETURNING *`,
      [newStatus, Boolean(hasBids), listing.id]
    );

    await writeLog({
      eventType: hasBids
        ? "SUBASTA_MARKETPLACE_GANADA"
        : "SUBASTA_MARKETPLACE_SIN_PUJAS",
      actor: hasBids ? listing.current_bidder_name || "Comprador" : "SYSTEM",
      countryCode: listing.country_code || "GT",
      detail: hasBids
        ? `Subasta Marketplace #${listing.id} "${listing.title}" finalizada. Ganador: ${listing.current_bidder_name} por ${listing.currency_code || "GTQ"} ${listing.current_bid_amount}.`
        : `Subasta Marketplace #${listing.id} "${listing.title}" finalizada sin pujas.`,
    });

    return updated[0] || listing;
  }

  // =========================================================================
  // 1. COMPRADOR: Validar tarjeta / PayPal (SIN suscripción, igual que eBay)
  // =========================================================================
  router.get("/api/buyer/payment-method", loadUserContext, async (req, res) => {
    try {
      await ensureAuctionsSchema();
      if (!req.currentUser?.id) {
        return res
          .status(401)
          .json({ error: "Inicia sesión para consultar tu método de pago." });
      }
      const { rows } = await pool.query(
        `SELECT id, email, account_status, payment_method_verified,
                payment_card_brand, payment_card_last4, payment_card_exp,
                payment_card_holder, payment_verified_at
         FROM public.users
         WHERE id = $1
         LIMIT 1`,
        [req.currentUser.id]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: "Usuario no encontrado." });
      }
      res.json({ paymentMethod: rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post("/api/buyer/payment-method", loadUserContext, async (req, res) => {
    try {
      await ensureAuctionsSchema();
      if (!req.currentUser?.id) {
        return res.status(401).json({
          error:
            "Debes estar registrado e iniciar sesión para validar tu tarjeta.",
        });
      }

      const methodType = String(req.body?.methodType || "CARD").toUpperCase();
      const holderName = String(
        req.body?.holderName || req.currentUser.full_name || ""
      )
        .trim()
        .slice(0, 120);

      let brand = "PAYPAL";
      let last4 = "PPAL";
      let expStr = "VERIFIED";

      if (methodType === "PAYPAL") {
        const ppEmail = String(
          req.body?.paypalEmail || req.currentUser.email || ""
        ).trim();
        if (!ppEmail || !ppEmail.includes("@")) {
          return res
            .status(400)
            .json({ error: "Ingresa un correo de PayPal válido." });
        }
        brand = "PAYPAL";
        last4 = ppEmail.slice(-4).toUpperCase();
        expStr = "PAYPAL";
      } else {
        const digits = String(req.body?.cardNumber || "").replace(/\D/g, "");
        const expMonth = Number(req.body?.expMonth);
        const expYear = Number(req.body?.expYear);
        const cvv = String(req.body?.cvv || "").replace(/\D/g, "");

        if (
          digits.length < 13 ||
          digits.length > 19 ||
          !passesLuhnCheck(digits)
        ) {
          return res.status(400).json({
            error:
              "Número de tarjeta inválido. Verifica los dígitos (Visa / Mastercard).",
          });
        }
        if (!Number.isInteger(expMonth) || expMonth < 1 || expMonth > 12) {
          return res
            .status(400)
            .json({ error: "Mes de vencimiento inválido (01-12)." });
        }
        const fullYear = expYear < 100 ? 2000 + expYear : expYear;
        const now = new Date();
        const expDate = new Date(fullYear, expMonth, 0, 23, 59, 59);
        if (!Number.isInteger(fullYear) || expDate < now) {
          return res
            .status(400)
            .json({ error: "La tarjeta ingresada está vencida." });
        }
        if (cvv.length < 3 || cvv.length > 4) {
          return res
            .status(400)
            .json({ error: "Código de seguridad (CVV) inválido." });
        }

        brand = detectCardBrand(digits);
        last4 = digits.slice(-4);
        expStr = `${String(expMonth).padStart(2, "0")}/${String(fullYear).slice(-2)}`;
      }

      // Nunca se guarda el número completo ni el CVV: solo marca, últimos 4 dígitos y verificación
      const { rows } = await pool.query(
        `UPDATE public.users
         SET payment_method_verified = TRUE,
             payment_card_brand = $1,
             payment_card_last4 = $2,
             payment_card_exp = $3,
             payment_card_holder = $4,
             payment_verified_at = now()
         WHERE id = $5
         RETURNING id, email, payment_method_verified, payment_card_brand,
                   payment_card_last4, payment_card_exp, payment_card_holder, payment_verified_at`,
        [
          brand,
          last4,
          expStr,
          holderName || req.currentUser.email,
          req.currentUser.id,
        ]
      );

      await writeLog({
        eventType: "TARJETA_COMPRADOR_VALIDADA",
        actor: req.currentUser.email,
        countryCode: req.currentUser.country_code || "GT",
        detail: `Método de pago validado (${brand} ****${last4}) sin necesidad de suscripción.`,
      });

      res.json({
        message: `Tarjeta/método ${brand} terminado en ${last4} validado. Ya puedes pujar en subastas del Marketplace sin suscripción.`,
        paymentMethod: rows[0],
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // =========================================================================
  // 2. VENDEDOR: Iniciar subasta sin Live (por defecto 6 días, INALTERABLE)
  // =========================================================================
  router.post(
    "/api/marketplace/auctions/:id/configure",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        await ensureAuctionsSchema();
        const listingId = parsePositiveInt(req.params.id);
        if (!listingId) {
          return res.status(400).json({ error: "ID de publicación inválido." });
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
            error:
              "Solo el vendedor dueño del producto puede configurar su subasta.",
          });
        }

        // REGLA ESTRICTA: una subasta ya activa NO puede ser alterada
        if (listing.auction_locked || listing.auction_ends_at) {
          return res.status(403).json({
            code: "AUCTION_IMMUTABLE",
            error:
              "Esta subasta ya está en curso y NO puede ser alterada. Para detenerla, únicamente puedes eliminar el producto.",
          });
        }

        const durationDays = Math.min(
          14,
          Math.max(1, Math.round(Number(req.body?.durationDays) || 6))
        );
        const minBidRaw = Number(
          req.body?.minBid ?? listing.starting_bid ?? listing.price
        );
        if (!Number.isFinite(minBidRaw) || minBidRaw <= 0) {
          return res.status(400).json({
            error: "Define un precio mínimo de subasta mayor a 0.",
          });
        }

        const cleanMin = Number(minBidRaw.toFixed(2));
        const { rows: updated } = await pool.query(
          `UPDATE public.listings
           SET starting_bid = $1,
               reserve_or_min_bid = $1,
               current_bid_amount = $1,
               auction_duration_days = $2,
               auction_ends_at = now() + ($2::int || ' days')::interval,
               auction_locked = TRUE,
               is_live_auction = FALSE,
               mode_label = 'Subasta Marketplace',
               status = 'ACTIVE'
           WHERE id = $3
           RETURNING *`,
          [cleanMin, durationDays, listingId]
        );

        await writeLog({
          eventType: "SUBASTA_MARKETPLACE_INICIADA",
          actor: req.currentUser.email,
          countryCode: listing.country_code || "GT",
          detail: `Subasta sin Live iniciada en "${listing.title}" por ${durationDays} días desde ${listing.currency_code || "GTQ"} ${cleanMin} (inalterable).`,
        });

        res.json({
          message: `Subasta de ${durationDays} días publicada e inalterable. Solo podrá detenerse eliminando el producto.`,
          listing: updated[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // =========================================================================
  // 3. CONSULTAR ESTADO EN TIEMPO REAL + HISTORIAL DE PUJAS
  // =========================================================================
  router.get("/api/marketplace/auctions/:id", async (req, res) => {
    const client = await pool.connect();
    try {
      await ensureAuctionsSchema();
      const listingId = parsePositiveInt(req.params.id);
      if (!listingId) {
        return res.status(400).json({ error: "ID de subasta inválido." });
      }

      const { rows } = await client.query(
        "SELECT * FROM public.listings WHERE id = $1 LIMIT 1",
        [listingId]
      );
      if (rows.length === 0) {
        return res.status(404).json({ error: "Subasta no encontrada." });
      }

      const listing = await finalizeAuctionIfExpired(client, rows[0]);

      const { rows: bids } = await client.query(
        `SELECT id, bidder_name, bid_amount, currency_code, created_at
         FROM public.marketplace_auction_bids
         WHERE listing_id = $1
         ORDER BY bid_amount DESC, created_at DESC
         LIMIT 25`,
        [listingId]
      );

      const nowMs = Date.now();
      const endsMs = listing.auction_ends_at
        ? new Date(listing.auction_ends_at).getTime()
        : null;
      const remainingSeconds =
        endsMs !== null ? Math.max(0, Math.floor((endsMs - nowMs) / 1000)) : null;

      res.json({
        listing,
        remainingSeconds,
        bids: bids.map((b) => ({
          ...b,
          bidder_masked: maskDisplayName(b.bidder_name),
        })),
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  });

  // =========================================================================
  // 4. COMPRADOR: PUJAR EN SUBASTA SIN LIVE (requiere registro + tarjeta, NO suscripción)
  // =========================================================================
  router.post(
    "/api/marketplace/auctions/:id/bid",
    loadUserContext,
    async (req, res) => {
      const client = await pool.connect();
      try {
        await ensureAuctionsSchema();
        const listingId = parsePositiveInt(req.params.id);
        if (!listingId) {
          return res.status(400).json({ error: "ID de subasta inválido." });
        }

        if (!req.currentUser?.id) {
          return res.status(401).json({
            error: "Debes registrarte e iniciar sesión para pujar en subastas.",
          });
        }

        // Comprador NO necesita suscripción: solo datos validados + tarjeta/PayPal validada
        const { rows: userRows } = await client.query(
          `SELECT id, email, full_name, account_status, security_hold,
                  payment_method_verified, payment_card_brand, payment_card_last4,
                  COALESCE(unpaid_strikes, 0) AS unpaid_strikes,
                  COALESCE(is_sanctioned_unpaid, FALSE) AS is_sanctioned_unpaid
           FROM public.users
           WHERE id = $1
           LIMIT 1`,
          [req.currentUser.id]
        );
        const buyer = userRows[0];
        if (!buyer) {
          return res
            .status(401)
            .json({ error: "Cuenta de comprador no encontrada." });
        }
        if (
          buyer.security_hold ||
          buyer.is_sanctioned_unpaid ||
          Number(buyer.unpaid_strikes) > 2
        ) {
          return res.status(403).json({
            error:
              "Tu cuenta está restringida por incumplimiento de pagos (Unpaid) o revisión de seguridad.",
          });
        }
        if (
          !isAdminUser(req.currentUser) &&
          String(buyer.account_status || "").toUpperCase() !== "APPROVED"
        ) {
          return res.status(403).json({
            error:
              "Tu registro de datos aún está pendiente de validación para pujar.",
          });
        }
        if (!buyer.payment_method_verified && !isAdminUser(req.currentUser)) {
          return res.status(402).json({
            code: "PAYMENT_METHOD_REQUIRED",
            error:
              "Antes de pujar, valida tu tarjeta (Visa/Mastercard) o cuenta PayPal. No requiere suscripción.",
          });
        }

        await client.query("BEGIN");

        const { rows: found } = await client.query(
          "SELECT * FROM public.listings WHERE id = $1 FOR UPDATE",
          [listingId]
        );
        if (found.length === 0) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Producto no encontrado." });
        }

        let listing = found[0];
        listing = await finalizeAuctionIfExpired(client, listing);

        if (String(listing.status || "").toUpperCase() !== "ACTIVE") {
          await client.query("ROLLBACK");
          return res.status(400).json({
            error:
              listing.status === "CANCELLED_BY_SELLER"
                ? "El vendedor eliminó este producto y la subasta fue cancelada."
                : "Esta subasta ya finalizó.",
          });
        }

        if (
          Number(listing.seller_user_id) === Number(buyer.id) &&
          !isAdminUser(req.currentUser)
        ) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            error: "El vendedor no puede pujar en su propia subasta.",
          });
        }

        // Si recién se publicó sin auction_ends_at, fija 6 días automáticamente y la bloquea
        if (!listing.auction_ends_at) {
          const defaultDays = Number(listing.auction_duration_days) || 6;
          const { rows: initialized } = await client.query(
            `UPDATE public.listings
             SET auction_duration_days = $1,
                 auction_ends_at = now() + ($1::int || ' days')::interval,
                 auction_locked = TRUE
             WHERE id = $2
             RETURNING *`,
            [defaultDays, listingId]
          );
          listing = initialized[0];
        }

        const currentBidsCount = Number(listing.bids_count || 0);
        const minStart = Number(listing.starting_bid || listing.price || 1);
        const currentPrice = Number(listing.current_bid_amount || minStart);
        const minNextBid =
          currentBidsCount === 0
            ? minStart
            : Number((currentPrice + 1).toFixed(2));

        const bidAmount = Number(req.body?.bidAmount);
        const maxBidInput = req.body?.maxBidAmount
          ? Number(req.body.maxBidAmount)
          : bidAmount;

        if (!Number.isFinite(bidAmount) || bidAmount < minNextBid) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            minNextBid,
            error: `Tu puja debe ser al menos ${listing.currency_code || "GTQ"} ${minNextBid.toFixed(2)}.`,
          });
        }

        const effectiveMax = Math.max(
          bidAmount,
          Number.isFinite(maxBidInput) ? maxBidInput : bidAmount
        );
        const buyerName = buyer.full_name || buyer.email;
        const currency = listing.currency_code || "GTQ";

        let finalPrice = currentBidsCount === 0 ? minStart : minNextBid;
        let finalBidderId = buyer.id;
        let finalBidderName = buyerName;
        let finalMaxStored = effectiveMax;
        let outbidByAutoProxy = false;

        // Lógica eBay de Puja Máxima automática
        const existingMax = Number(listing.current_max_bid_amount || 0);
        if (
          currentBidsCount > 0 &&
          listing.current_bidder_id &&
          Number(listing.current_bidder_id) !== Number(buyer.id) &&
          existingMax >= effectiveMax
        ) {
          finalPrice = Math.min(
            existingMax,
            Number((effectiveMax + 1).toFixed(2))
          );
          finalBidderId = listing.current_bidder_id;
          finalBidderName = listing.current_bidder_name;
          finalMaxStored = existingMax;
          outbidByAutoProxy = true;
        } else if (
          currentBidsCount > 0 &&
          listing.current_bidder_id &&
          Number(listing.current_bidder_id) !== Number(buyer.id) &&
          existingMax > currentPrice
        ) {
          finalPrice = Math.min(
            effectiveMax,
            Number((existingMax + 1).toFixed(2))
          );
        } else if (req.body?.maxBidAmount == null) {
          finalPrice = Number(bidAmount.toFixed(2));
        }

        await client.query(
          `INSERT INTO public.marketplace_auction_bids (
             listing_id, bidder_user_id, bidder_email, bidder_name,
             bid_amount, max_bid_amount, currency_code
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            listingId,
            buyer.id,
            buyer.email,
            buyerName,
            Number(bidAmount.toFixed(2)),
            Number(effectiveMax.toFixed(2)),
            currency,
          ]
        );

        const { rows: updatedListingRows } = await client.query(
          `UPDATE public.listings
           SET current_bid_amount = $1,
               current_bidder_id = $2,
               current_bidder_name = $3,
               current_max_bid_amount = $4,
               bids_count = COALESCE(bids_count, 0) + 1,
               auction_locked = TRUE
           WHERE id = $5
           RETURNING *`,
          [
            finalPrice,
            finalBidderId,
            finalBidderName,
            finalMaxStored,
            listingId,
          ]
        );

        await client.query("COMMIT");

        await writeLog({
          eventType: "PUJA_SUBASTA_MARKETPLACE",
          actor: buyer.email,
          countryCode: listing.country_code || "GT",
          detail: `Puja en "${listing.title}" (#${listingId}): precio vigente ${currency} ${finalPrice.toFixed(2)} (líder: ${finalBidderName}).`,
        });

        res.json({
          message: outbidByAutoProxy
            ? `Otro comprador tenía una puja máxima superior. El precio subió a ${currency} ${finalPrice.toFixed(2)}.`
            : `¡Vas ganando la subasta con ${currency} ${finalPrice.toFixed(2)}!`,
          outbidByAutoProxy,
          listing: updatedListingRows[0],
        });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        res.status(500).json({ error: err.message });
      } finally {
        client.release();
      }
    }
  );

  // =========================================================================
  // 5. VENDEDOR: ÚNICA FORMA DE DETENER UNA SUBASTA -> ELIMINAR EL PRODUCTO
  // =========================================================================
  router.delete(
    "/api/marketplace/auctions/:id",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        await ensureAuctionsSchema();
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
            error:
              "Solo el vendedor dueño del producto puede eliminarlo para detener la subasta.",
          });
        }

        const { rows: cancelled } = await pool.query(
          `UPDATE public.listings
           SET status = 'CANCELLED_BY_SELLER'
           WHERE id = $1
           RETURNING *`,
          [listingId]
        );

        await writeLog({
          eventType: "SUBASTA_ELIMINADA_POR_VENDEDOR",
          actor: req.currentUser.email,
          countryCode: listing.country_code || "GT",
          detail: `El vendedor eliminó "${listing.title}" (#${listingId}) para detener la subasta (pujas previas: ${listing.bids_count || 0}).`,
        });

        res.json({
          message:
            "Producto eliminado y subasta detenida correctamente. Ningún parámetro de la subasta fue alterado.",
          listing: cancelled[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  return router;
}
