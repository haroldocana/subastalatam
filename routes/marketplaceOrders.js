import crypto from "crypto";
import express from "express";
import multer from "multer";
import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getBillingSettings, calculateOrderBilling } from "./billingSettings.js";

const ALLOWED_IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const PAYPAL_SUPPORTED_CURRENCIES = new Set([
  "USD",
  "MXN",
  "BRL",
  "CAD",
  "EUR",
  "GBP",
]);

// Tasas referenciales de servidor para evitar manipulación de FX desde el cliente
const SERVER_FX_RATES_TO_USD = {
  USD: 1.0,
  GTQ: 7.8,
  MXN: 18.0,
  BZD: 2.0,
  HNL: 24.7,
  NIO: 36.8,
  CRC: 515.0,
  PAB: 1.0,
  DOP: 59.5,
  JMD: 156.0,
  BSD: 1.0,
  TTD: 6.78,
  BBD: 2.0,
  COP: 4000.0,
  VES: 45.0,
  PEN: 3.75,
  BRL: 5.2,
  BOB: 6.9,
  PYG: 7500.0,
  CLP: 930.0,
  ARS: 950.0,
  UYU: 39.5,
};

function resolveServerFxRate(currencyCode, clientRateFallback) {
  const cur = String(currencyCode || "USD").toUpperCase();
  if (SERVER_FX_RATES_TO_USD[cur]) {
    return SERVER_FX_RATES_TO_USD[cur];
  }
  const parsed = Number(clientRateFallback);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return 1.0;
}

const uploadImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB por imagen de producto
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

function parsePositiveInt(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
}

function csvEscape(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsv(headers, rows) {
  const headLine = headers.map((h) => csvEscape(h.label)).join(",");
  const dataLines = rows.map((row) =>
    headers.map((h) => csvEscape(row[h.key])).join(",")
  );
  return `\uFEFF${[headLine, ...dataLines].join("\r\n")}`;
}

function handleImageUpload(req, res, next) {
  uploadImage.single("image")(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return res
        .status(413)
        .json({ error: "La imagen excede el límite máximo permitido de 8 MB." });
    }
    return res
      .status(400)
      .json({ error: `Error al procesar la imagen: ${err.message}` });
  });
}

export default function createMarketplaceOrdersRouter({
  pool,
  loadUserContext,
  requireApprovedAccess,
  requireCanBuy,
  requireAdmin,
  isAdminUser,
  getPayPalAccessToken,
  paypalApiBase,
  writeLog,
}) {
  const router = express.Router();
  const s3 = createWasabiClient();
  const wasabiBucket = process.env.WASABI_BUCKET || "";
  const frontendUrl = (
    process.env.FRONTEND_URL || "https://subastalatam.onrender.com"
  ).replace(/\/+$/, "");

  // ==========================================================
  // 1. FOTOS DE PRODUCTOS EN WASABI S3 + PROXY SEGURO
  // ==========================================================
  router.post(
    "/api/listings/upload-image",
    loadUserContext,
    requireApprovedAccess,
    handleImageUpload,
    async (req, res) => {
      try {
        if (!req.currentUser.can_sell && !isAdminUser(req.currentUser)) {
          return res.status(403).json({
            error:
              "Solo vendedores aprobados o el administrador pueden subir fotos de productos.",
          });
        }
        if (!req.file) {
          return res
            .status(400)
            .json({ error: "Adjunta una imagen en el campo 'image'." });
        }

        const mimeType = String(req.file.mimetype || "").toLowerCase();
        if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
          return res.status(400).json({
            error: "Formato no permitido. Usa JPG, PNG o WEBP.",
          });
        }
        if (
          !wasabiBucket ||
          !process.env.WASABI_ACCESS_KEY_ID ||
          !process.env.WASABI_SECRET_ACCESS_KEY
        ) {
          return res.status(503).json({
            error:
              "Almacenamiento Wasabi S3 no configurado en el servidor (WASABI_BUCKET / credenciales).",
          });
        }

        const ext =
          mimeType === "image/png"
            ? "png"
            : mimeType === "image/webp"
            ? "webp"
            : "jpg";
        const rand = crypto.randomBytes(6).toString("hex");
        const imageKey = `listing-images/${req.currentUser.id}/${Date.now()}-${rand}.${ext}`;
        const sha256 = crypto
          .createHash("sha256")
          .update(req.file.buffer)
          .digest("hex");

        await s3.send(
          new PutObjectCommand({
            Bucket: wasabiBucket,
            Key: imageKey,
            Body: req.file.buffer,
            ContentType: mimeType,
            Metadata: {
              uploader: String(req.currentUser.id),
              sha256,
            },
          })
        );

        const imageUrl = `/api/media/listing-image?key=${encodeURIComponent(
          imageKey
        )}`;

        res.status(201).json({
          ok: true,
          imageKey,
          imageUrl,
          mimeType,
          bytes: req.file.size,
          sha256,
        });
      } catch (err) {
        res
          .status(500)
          .json({ error: `Error subiendo imagen a Wasabi: ${err.message}` });
      }
    }
  );

  router.get("/api/media/listing-image", async (req, res) => {
    try {
      const key = String(req.query.key || "").trim();
      if (
        !key ||
        !key.startsWith("listing-images/") ||
        key.includes("..") ||
        /[\r\n]/.test(key)
      ) {
        return res.status(400).json({ error: "Clave de imagen inválida." });
      }
      if (!wasabiBucket) {
        return res
          .status(503)
          .json({ error: "Almacenamiento de imágenes no configurado." });
      }

      const obj = await s3.send(
        new GetObjectCommand({
          Bucket: wasabiBucket,
          Key: key,
        })
      );

      res.setHeader("Content-Type", obj.ContentType || "image/jpeg");
      res.setHeader("Cache-Control", "public, max-age=86400");
      if (obj.ContentLength) {
        res.setHeader("Content-Length", String(obj.ContentLength));
      }

      obj.Body.pipe(res);
    } catch (err) {
      if (err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404) {
        return res.status(404).json({ error: "Imagen no encontrada." });
      }
      res.status(500).json({ error: "No se pudo leer la imagen." });
    }
  });

  // ==========================================================
  // 2. PUBLICACIÓN REAL EN MARKETPLACE (BD POSTGRESQL)
  // ==========================================================
  router.post(
    "/api/listings",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        if (!req.currentUser.can_sell && !isAdminUser(req.currentUser)) {
          return res.status(403).json({
            error:
              "Tu cuenta no tiene permisos de vendedor activos. Solicita el plan Subastador y aprobación del administrador.",
          });
        }

        const {
          title,
          categorySlug = "general",
          description = "",
          price,
          startingBid,
          shippingAmount = 0,
          depositAmount = 0,
          brand = "",
          specText = "",
          modeLabel = "Precio Fijo",
          imageUrl = "",
          imageStorageKey = "",
          itemCode = "",
          promoLabel = "",
          isLiveAuction = false,
          countryCode = req.currentUser.country_code || "GT",
          currencyCode = "USD",
          paypalAccount = "",
        } = req.body || {};

        const cleanTitle = String(title || "").trim();
        const priceNum = Number(price ?? startingBid);
        const startNum = Number(startingBid ?? price ?? 0);
        const shipNum = Number(shippingAmount || 0);
        const depNum = Number(depositAmount || 0);

        if (!cleanTitle || cleanTitle.length < 3) {
          return res.status(400).json({
            error: "El título del producto debe tener al menos 3 caracteres.",
          });
        }
        if (!Number.isFinite(priceNum) || priceNum <= 0) {
          return res.status(400).json({
            error: "Ingresa un precio o puja inicial válida mayor a 0.",
          });
        }
        if (!Number.isFinite(shipNum) || shipNum < 0) {
          return res.status(400).json({ error: "Costo de envío inválido." });
        }

        const cleanCountry = String(countryCode || "GT").trim().toUpperCase();
        const cleanCurrency = String(currencyCode || "USD").trim().toUpperCase();
        const generatedCode =
          String(itemCode || "").trim() ||
          `SL-${cleanCountry}-${Date.now().toString().slice(-5)}`;

        const { rows } = await pool.query(
          `INSERT INTO public.listings (
             seller_user_id, country_code, currency_code,
             title, category_slug, description,
             price, starting_bid, reserve_or_min_bid, shipping_amount, deposit_amount,
             brand, spec_text, mode_label, image_url, image_storage_key,
             item_code, promo_label, is_live_auction, paypal_account, status
           )
           VALUES (
             $1, $2, $3,
             $4, $5, $6,
             $7, $8, $8, $9, $10,
             $11, $12, $13, $14, $15,
             $16, $17, $18, $19, 'ACTIVE'
           )
           RETURNING *`,
          [
            req.currentUser.id,
            cleanCountry,
            cleanCurrency,
            cleanTitle,
            String(categorySlug || "general").trim(),
            String(description || "").trim(),
            priceNum,
            Number.isFinite(startNum) && startNum > 0 ? startNum : priceNum,
            shipNum,
            Number.isFinite(depNum) && depNum >= 0 ? depNum : 0,
            String(brand || "").trim() || null,
            String(specText || "").trim() || null,
            String(modeLabel || "Precio Fijo").trim(),
            String(imageUrl || "").trim() || null,
            String(imageStorageKey || "").trim() || null,
            generatedCode,
            String(promoLabel || "").trim() || null,
            Boolean(isLiveAuction),
            String(paypalAccount || req.currentUser.email || "").trim(),
          ]
        );

        await writeLog({
          eventType: "PUBLICACION_MARKETPLACE",
          actor: req.currentUser.email,
          countryCode: cleanCountry,
          detail: `Publicado "${cleanTitle}" (${generatedCode}, ${modeLabel}) por ${cleanCurrency} ${priceNum}.`,
        });

        res.status(201).json({
          message: "Producto publicado y guardado en el Marketplace.",
          listing: rows[0],
        });
      } catch (err) {
        res
          .status(500)
          .json({ error: `No se pudo publicar el producto: ${err.message}` });
      }
    }
  );

  router.patch(
    "/api/listings/:id/status",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const listingId = parsePositiveInt(req.params.id);
        if (!listingId) {
          return res.status(400).json({ error: "ID de producto inválido." });
        }

        const { rows: existing } = await pool.query(
          "SELECT * FROM public.listings WHERE id = $1 LIMIT 1",
          [listingId]
        );
        if (existing.length === 0) {
          return res.status(404).json({ error: "Producto no encontrado." });
        }

        const item = existing[0];
        if (
          Number(item.seller_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(403).json({
            error:
              "Solo el vendedor dueño de la publicación o el administrador puede modificarla.",
          });
        }

        const allowedStatuses = ["ACTIVE", "PAUSED", "SOLD", "ARCHIVED"];
        const nextStatus = req.body?.status
          ? String(req.body.status).toUpperCase()
          : item.status;
        if (!allowedStatuses.includes(nextStatus)) {
          return res.status(400).json({ error: "Estado de publicación inválido." });
        }

        const nextPrice =
          req.body?.price !== undefined ? Number(req.body.price) : Number(item.price);
        if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
          return res.status(400).json({ error: "Precio inválido." });
        }

        const { rows } = await pool.query(
          `UPDATE public.listings
           SET status = $1,
               price = $2,
               title = COALESCE($3, title),
               description = COALESCE($4, description),
               promo_label = COALESCE($5, promo_label),
               image_url = COALESCE($6, image_url)
           WHERE id = $7
           RETURNING *`,
          [
            nextStatus,
            nextPrice,
            req.body?.title ? String(req.body.title).trim() : null,
            req.body?.description !== undefined
              ? String(req.body.description).trim()
              : null,
            req.body?.promoLabel !== undefined
              ? String(req.body.promoLabel).trim()
              : null,
            req.body?.imageUrl ? String(req.body.imageUrl).trim() : null,
            listingId,
          ]
        );

        res.json({ message: "Publicación actualizada.", listing: rows[0] });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // ==========================================================
  // 3. ÓRDENES REALES PAYPAL ORDERS V2 + ESCROW + GUÍA AUTO
  //    (Con FX en servidor y bloqueo FOR UPDATE + idempotencia)
  // ==========================================================
  router.post(
    "/api/orders/paypal/create",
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
            error:
              "Tu cuenta está sancionada por acumular más de 2 compras/subastas impagas (unpaid). Contacta a soporte administrativo.",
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
          usdExchangeRate = 1,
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
          return res.status(409).json({
            error: "Este producto ya no está disponible para compra.",
          });
        }
        if (
          Number(listing.seller_user_id) === Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(400).json({
            error: "No puedes comprar tu propia publicación.",
          });
        }

        const itemAmount = Number(
          overrideItemAmount !== null && overrideItemAmount !== undefined
            ? overrideItemAmount
            : listing.price
        );
        const shippingAmount = Number(
          overrideShippingAmount !== null && overrideShippingAmount !== undefined
            ? overrideShippingAmount
            : listing.shipping_amount || 0
        );
        if (!Number.isFinite(itemAmount) || itemAmount <= 0) {
          return res.status(400).json({ error: "Monto de artículo inválido." });
        }

        const billingSettings = await getBillingSettings(pool).catch(() => null);
        const originCountry = String(
          listing.origin_country_code || listing.country_code || "GT"
        ).toUpperCase();
        const shippingMode = String(listing.shipping_mode || "LOCAL").toUpperCase();
        const billingBreakdown = calculateOrderBilling({
          itemAmount,
          shippingAmount,
          originCountryCode: originCountry,
          shippingMode,
          settings: billingSettings || undefined,
        });

        const platformFeeAmount = billingBreakdown.commission_amount;
        const invoiceFeeAmount = billingBreakdown.invoice_fee_amount;
        const localTaxAmount = billingBreakdown.local_tax_amount;
        const totalAmount = billingBreakdown.buyer_total_amount;
        const listingCurrency = String(
          listing.currency_code || "USD"
        ).toUpperCase();

        // Tasa de cambio controlada en servidor (evita manipulación desde el frontend)
        const serverFxRate = resolveServerFxRate(listingCurrency, usdExchangeRate);
        const chargeInOriginal = PAYPAL_SUPPORTED_CURRENCIES.has(listingCurrency);
        const paypalCurrency = chargeInOriginal ? listingCurrency : "USD";
        const paypalTotalValue = chargeInOriginal
          ? totalAmount.toFixed(2)
          : Math.max(0.5, totalAmount / serverFxRate).toFixed(2);

        const accessToken = await getPayPalAccessToken();
        const ppRes = await fetch(`${paypalApiBase}/v2/checkout/orders`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
            Prefer: "return=representation",
          },
          body: JSON.stringify({
            intent: "CAPTURE",
            purchase_units: [
              {
                reference_id: `SL-LISTING-${listing.id}`,
                description: String(listing.title).slice(0, 120),
                amount: {
                  currency_code: paypalCurrency,
                  value: paypalTotalValue,
                },
              },
            ],
            application_context: {
              brand_name: "SubastaLatam",
              landing_page: "LOGIN",
              user_action: "PAY_NOW",
              return_url: `${frontendUrl}/?paypal_order_return=1&listingId=${listing.id}`,
              cancel_url: `${frontendUrl}/?paypal_order_cancel=1&listingId=${listing.id}`,
            },
          }),
        });

        const ppData = await ppRes.json().catch(() => ({}));
        if (!ppRes.ok || !ppData.id) {
          return res.status(502).json({
            error:
              ppData?.message ||
              "No se pudo crear la orden de cobro en PayPal.",
            details: ppData?.details || null,
          });
        }

        const approveUrl =
          ppData.links?.find((l) => l.rel === "approve")?.href || null;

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
             sale_channel, payment_provider, paypal_order_id,
             payment_status, escrow_status,
             carrier_name, committed_eta_text, shipping_address, legal_consent_hash
           )
           VALUES (
             $1, $2, $3,
             $4, $5,
             $6, $7, $8, $9,
             $10, 'PAYPAL', $11,
             'CREATED', 'PENDING',
             $12, $13, $14, $15
           )
           RETURNING *`,
          [
            listing.id,
            req.currentUser.id,
            listing.seller_user_id,
            listing.country_code || "GT",
            listingCurrency,
            itemAmount,
            shippingAmount,
            platformFeeAmount,
            totalAmount,
            cleanChannel,
            ppData.id,
            String(carrierName || "").trim(),
            String(committedEtaText || "").trim(),
            String(shippingAddress || "").trim(),
            String(legalConsentHash || "").trim() || null,
          ]
        );

        await writeLog({
          eventType: "ORDEN_PAYPAL_CREADA",
          actor: req.currentUser.email,
          countryCode: listing.country_code || "GT",
          detail: `Orden PayPal ${ppData.id} creada para lote #${listing.id} (${listing.title}) por ${paypalCurrency} ${paypalTotalValue} (FX servidor=${serverFxRate}).`,
        });

        res.status(201).json({
          order: orderRows[0],
          paypalOrderId: ppData.id,
          approveUrl,
          chargedCurrency: paypalCurrency,
          chargedAmount: Number(paypalTotalValue),
          fxRateApplied: serverFxRate,
          billingBreakdown,
        });
      } catch (err) {
        res
          .status(500)
          .json({ error: `Error creando orden PayPal: ${err.message}` });
      }
    }
  );

  router.post(
    "/api/orders/paypal/capture",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      const client = await pool.connect();
      try {
        const paypalOrderId = String(req.body?.paypalOrderId || "").trim();
        if (!paypalOrderId) {
          return res
            .status(400)
            .json({ error: "paypalOrderId es obligatorio para capturar el pago." });
        }

        await client.query("BEGIN");

        const { rows: orderRows } = await client.query(
          "SELECT * FROM public.marketplace_orders WHERE paypal_order_id = $1 FOR UPDATE",
          [paypalOrderId]
        );
        if (orderRows.length === 0) {
          await client.query("ROLLBACK");
          return res.status(404).json({ error: "Orden no encontrada." });
        }

        const order = orderRows[0];
        if (
          Number(order.buyer_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          await client.query("ROLLBACK");
          return res
            .status(403)
            .json({ error: "No autorizado para capturar esta orden." });
        }

        // Idempotencia: si ya fue capturada, devolver de inmediato
        if (order.payment_status === "PAID") {
          await client.query("COMMIT");
          return res.json({
            ok: true,
            alreadyCaptured: true,
            order,
            captureId: order.paypal_capture_id,
          });
        }

        const accessToken = await getPayPalAccessToken();
        const capRes = await fetch(
          `${paypalApiBase}/v2/checkout/orders/${encodeURIComponent(
            paypalOrderId
          )}/capture`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
          }
        );

        const capData = await capRes.json().catch(() => ({}));
        if (!capRes.ok || capData.status !== "COMPLETED") {
          await client.query(
            `UPDATE public.marketplace_orders
             SET payment_status = 'FAILED', updated_at = now()
             WHERE id = $1`,
            [order.id]
          );
          await client.query("COMMIT");
          return res.status(402).json({
            error:
              capData?.message ||
              "PayPal no confirmó la captura del pago. Intenta nuevamente.",
            paypalStatus: capData?.status || null,
          });
        }

        const captureId =
          capData?.purchase_units?.[0]?.payments?.captures?.[0]?.id ||
          `CAP-${paypalOrderId}`;

        // Crear guía automática con transportista y ETA comprometido
        const trackingNumber = `SL-${order.country_code || "GT"}-${Date.now()
          .toString()
          .slice(-7)}`;
        const routeSummary = `${order.carrier_name || "Courier"} · Entrega estimada: ${
          order.committed_eta_text || "24 a 72 horas"
        }`;

        const { rows: buyerRows } = await client.query(
          "SELECT full_name, email FROM public.users WHERE id = $1 LIMIT 1",
          [order.buyer_user_id]
        );
        const buyer = buyerRows[0] || {
          full_name: req.currentUser.full_name || "Comprador",
          email: req.currentUser.email,
        };

        let dispatchLabel = null;
        try {
          const { rows: dlRows } = await client.query(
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
               'PAYPAL', $12,
               $13, $14, 0, $15,
               $16, $17, 'LABEL_CREATED', 'READY_TO_PRINT',
               $18, $19
             )
             RETURNING *`,
            [
              order.listing_id,
              order.seller_user_id,
              order.buyer_user_id,
              order.country_code || "GT",
              order.currency_code || "USD",
              buyer.full_name || buyer.email,
              buyer.email,
              "Ver perfil",
              order.shipping_address || "Dirección registrada en perfil",
              order.country_code || "GT",
              `Orden PayPal ${paypalOrderId}`,
              captureId,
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
            await client.query(
              `INSERT INTO public.shipment_tracking_events (
                 dispatch_label_id, tracking_number, carrier_name, event_code,
                 event_description, location_text, event_time
               )
               VALUES ($1, $2, $3, 'LABEL_CREATED', $4, $5, now())`,
              [
                dispatchLabel.id,
                trackingNumber,
                dispatchLabel.carrier_name,
                `Pago PayPal confirmado (${captureId}). Guía creada con ETA comprometido: ${
                  order.committed_eta_text || "24 a 72 horas"
                }.`,
                order.country_code || "GT",
              ]
            );
          }
        } catch (labelErr) {
          console.error(
            "Aviso: no se pudo autogenerar dispatch_label:",
            labelErr.message
          );
        }

        const { rows: updatedOrders } = await client.query(
          `UPDATE public.marketplace_orders
           SET payment_status = 'PAID',
               escrow_status = 'HELD_UNTIL_DELIVERED',
               paypal_capture_id = $1,
               dispatch_label_id = $2,
               paid_at = now(),
               updated_at = now()
           WHERE id = $3
           RETURNING *`,
          [captureId, dispatchLabel?.id || null, order.id]
        );

        if (order.sale_channel !== "RENTAL") {
          await client.query(
            `UPDATE public.listings
             SET status = 'SOLD',
                 winner_user_id = $2,
                 winning_bid = $3
             WHERE id = $1`,
            [order.listing_id, order.buyer_user_id, order.item_amount]
          );
        }

        await client.query("COMMIT");

        await writeLog({
          eventType: "ORDEN_PAYPAL_CAPTURADA",
          actor: req.currentUser.email,
          countryCode: order.country_code || "GT",
          detail: `Pago PayPal ${captureId} capturado en custodia (escrow). Guía ${trackingNumber} generada.`,
        });

        res.json({
          ok: true,
          message:
            "Pago PayPal confirmado y retenido en custodia hasta entrega. Guía de envío generada.",
          order: updatedOrders[0],
          captureId,
          dispatchLabel,
        });
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        res
          .status(500)
          .json({ error: `Error capturando pago PayPal: ${err.message}` });
      } finally {
        client.release();
      }
    }
  );

  router.get(
    "/api/orders/mine",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const uid = req.currentUser.id;
        const { rows: purchases } = await pool.query(
          `SELECT o.*, l.title AS listing_title, l.image_url AS listing_image_url,
                  l.category_slug, l.item_code,
                  dl.tracking_number, dl.tracking_status, dl.dispatch_status,
                  dl.carrier_route_summary, dl.committed_eta_text AS label_eta
           FROM public.marketplace_orders o
           LEFT JOIN public.listings l ON l.id = o.listing_id
           LEFT JOIN public.dispatch_labels dl ON dl.id = o.dispatch_label_id
           WHERE o.buyer_user_id = $1
           ORDER BY o.created_at DESC
           LIMIT 100`,
          [uid]
        );

        const { rows: sales } = await pool.query(
          `SELECT o.*, l.title AS listing_title, l.image_url AS listing_image_url,
                  l.category_slug, l.item_code,
                  u.full_name AS buyer_name, u.email AS buyer_email,
                  dl.tracking_number, dl.tracking_status, dl.dispatch_status
           FROM public.marketplace_orders o
           LEFT JOIN public.listings l ON l.id = o.listing_id
           LEFT JOIN public.users u ON u.id = o.buyer_user_id
           LEFT JOIN public.dispatch_labels dl ON dl.id = o.dispatch_label_id
           WHERE o.seller_user_id = $1
           ORDER BY o.created_at DESC
           LIMIT 100`,
          [uid]
        );

        res.json({ purchases, sales });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // ==========================================================
  // 4. ANALÍTICA DE VENTAS (GRÁFICOS, TABLAS Y DESCARGA CSV/JSON)
  // ==========================================================
  router.get(
    "/api/analytics/sales-report",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const isAdmin = isAdminUser(req.currentUser);
        const days = Math.min(365, Math.max(7, Number(req.query.days) || 30));
        const countryFilter = req.query.countryCode
          ? String(req.query.countryCode).trim().toUpperCase()
          : null;
        const format = String(req.query.format || "json").toLowerCase();

        const orderParams = [days];
        const orderConds = [
          `o.created_at >= now() - ($1::int || ' days')::interval`,
        ];
        if (!isAdmin) {
          orderParams.push(req.currentUser.id);
          orderConds.push(
            `(o.seller_user_id = $${orderParams.length} OR o.buyer_user_id = $${orderParams.length})`
          );
        }
        if (countryFilter && countryFilter !== "ALL") {
          orderParams.push(countryFilter);
          orderConds.push(`o.country_code = $${orderParams.length}`);
        }

        const { rows: orders } = await pool.query(
          `SELECT o.id, o.listing_id, o.country_code, o.currency_code,
                  o.item_amount, o.shipping_amount, o.platform_fee_amount, o.total_amount,
                  o.sale_channel, o.payment_status, o.escrow_status, o.carrier_name,
                  o.created_at, o.paid_at,
                  l.title AS listing_title, l.category_slug, l.mode_label
           FROM public.marketplace_orders o
           LEFT JOIN public.listings l ON l.id = o.listing_id
           WHERE ${orderConds.join(" AND ")}
           ORDER BY o.created_at DESC
           LIMIT 500`,
          orderParams
        );

        const listingParams = [];
        const listingConds = ["1=1"];
        if (!isAdmin) {
          listingParams.push(req.currentUser.id);
          listingConds.push(`seller_user_id = $${listingParams.length}`);
        }
        if (countryFilter && countryFilter !== "ALL") {
          listingParams.push(countryFilter);
          listingConds.push(`country_code = $${listingParams.length}`);
        }

        const { rows: listings } = await pool.query(
          `SELECT id, title, category_slug, price, currency_code, country_code,
                  status, is_live_auction, mode_label, created_at
           FROM public.listings
           WHERE ${listingConds.join(" AND ")}
           ORDER BY created_at DESC
           LIMIT 500`,
          listingParams
        );

        const liveParams = [days];
        const liveConds = [
          `c.created_at >= now() - ($1::int || ' days')::interval`,
          `c.status = 'PAID'`,
        ];
        if (!isAdmin) {
          liveParams.push(req.currentUser.id);
          liveConds.push(
            `(l.seller_user_id = $${liveParams.length} OR c.buyer_user_id = $${liveParams.length})`
          );
        }
        const { rows: liveCharges } = await pool.query(
          `SELECT c.id, c.listing_id, c.amount, c.currency_code, c.created_at,
                  l.title AS listing_title, l.category_slug, l.country_code
           FROM public.live_settlement_charges c
           LEFT JOIN public.listings l ON l.id = c.listing_id
           WHERE ${liveConds.join(" AND ")}
           ORDER BY c.created_at DESC
           LIMIT 300`,
          liveParams
        );

        const paidOrders = orders.filter((o) => o.payment_status === "PAID");
        let fixedPriceRevenue = 0;
        let liveAuctionRevenue = 0;
        let totalRevenue = 0;

        const dailyMap = new Map();
        const categoryMap = new Map();
        const channelMap = new Map();

        function addMetric({ dateStr, channel, category, amount }) {
          const day = String(dateStr || "").slice(0, 10) || "N/D";
          const val = Number(amount) || 0;
          totalRevenue += val;

          const isFixed = channel === "FIXED_PRICE" || channel === "OFFER";
          if (isFixed) fixedPriceRevenue += val;
          else liveAuctionRevenue += val;

          const dEntry = dailyMap.get(day) || {
            date: day,
            revenue: 0,
            orders: 0,
            fixedRevenue: 0,
            auctionRevenue: 0,
          };
          dEntry.revenue = Number((dEntry.revenue + val).toFixed(2));
          dEntry.orders += 1;
          if (isFixed) {
            dEntry.fixedRevenue = Number((dEntry.fixedRevenue + val).toFixed(2));
          } else {
            dEntry.auctionRevenue = Number(
              (dEntry.auctionRevenue + val).toFixed(2)
            );
          }
          dailyMap.set(day, dEntry);

          const catKey = category || "general";
          const cEntry = categoryMap.get(catKey) || {
            category: catKey,
            soldCount: 0,
            revenue: 0,
            activeCount: 0,
          };
          cEntry.soldCount += 1;
          cEntry.revenue = Number((cEntry.revenue + val).toFixed(2));
          categoryMap.set(catKey, cEntry);

          const chEntry = channelMap.get(channel) || {
            channel,
            orders: 0,
            revenue: 0,
          };
          chEntry.orders += 1;
          chEntry.revenue = Number((chEntry.revenue + val).toFixed(2));
          channelMap.set(channel, chEntry);
        }

        const tableRows = [];

        for (const o of paidOrders) {
          addMetric({
            dateStr: o.paid_at || o.created_at,
            channel: o.sale_channel || "FIXED_PRICE",
            category: o.category_slug || "general",
            amount: o.total_amount,
          });
          tableRows.push({
            id: `ORD-${o.id}`,
            date: new Date(o.paid_at || o.created_at).toISOString().slice(0, 10),
            title: o.listing_title || `Lote #${o.listing_id}`,
            category: o.category_slug || "general",
            channel: o.sale_channel || "FIXED_PRICE",
            country: o.country_code || "GT",
            currency: o.currency_code || "USD",
            amount: Number(o.total_amount || 0),
            fee: Number(o.platform_fee_amount || 0),
            status: o.escrow_status || o.payment_status,
            carrier: o.carrier_name || "N/D",
          });
        }

        for (const lc of liveCharges) {
          addMetric({
            dateStr: lc.created_at,
            channel: "LIVE",
            category: lc.category_slug || "live",
            amount: lc.amount,
          });
          tableRows.push({
            id: `LIVE-${lc.id}`,
            date: new Date(lc.created_at).toISOString().slice(0, 10),
            title: lc.listing_title || `Lote #${lc.listing_id}`,
            category: lc.category_slug || "live",
            channel: "LIVE",
            country: lc.country_code || "GT",
            currency: lc.currency_code || "USD",
            amount: Number(lc.amount || 0),
            fee: 0,
            status: "PAID_LIVE",
            carrier: "Live POS",
          });
        }

        let activeFixedListings = 0;
        let activeLiveListings = 0;
        let soldListings = 0;

        for (const l of listings) {
          const catKey = l.category_slug || "general";
          const cEntry = categoryMap.get(catKey) || {
            category: catKey,
            soldCount: 0,
            revenue: 0,
            activeCount: 0,
          };
          if (l.status === "ACTIVE") {
            cEntry.activeCount += 1;
            if (l.is_live_auction) activeLiveListings += 1;
            else activeFixedListings += 1;
          } else if (l.status === "SOLD") {
            soldListings += 1;
          }
          categoryMap.set(catKey, cEntry);
        }

        const totalTransactions = paidOrders.length + liveCharges.length;
        const avgOrderValue =
          totalTransactions > 0
            ? Number((totalRevenue / totalTransactions).toFixed(2))
            : 0;
        const totalListings = listings.length;
        const conversionRatePercent =
          totalListings > 0
            ? Number(((soldListings / totalListings) * 100).toFixed(1))
            : 0;

        const dailySeries = Array.from(dailyMap.values()).sort((a, b) =>
          a.date.localeCompare(b.date)
        );
        const byCategory = Array.from(categoryMap.values()).sort(
          (a, b) => b.revenue - a.revenue
        );
        const byChannel = Array.from(channelMap.values()).sort(
          (a, b) => b.revenue - a.revenue
        );

        if (format === "csv") {
          const csv = buildCsv(
            [
              { key: "id", label: "ID Transacción" },
              { key: "date", label: "Fecha" },
              { key: "title", label: "Producto" },
              { key: "category", label: "Categoría" },
              { key: "channel", label: "Canal" },
              { key: "country", label: "País" },
              { key: "currency", label: "Moneda" },
              { key: "amount", label: "Monto Total" },
              { key: "fee", label: "Comisión Plataforma" },
              { key: "status", label: "Estado" },
              { key: "carrier", label: "Transportista" },
            ],
            tableRows
          );
          res.setHeader("Content-Type", "text/csv; charset=utf-8");
          res.setHeader(
            "Content-Disposition",
            `attachment; filename="subastalatam-reporte-ventas-${days}d.csv"`
          );
          return res.send(csv);
        }

        res.json({
          scope: isAdmin ? "ADMIN_GLOBAL" : "USER_PORTFOLIO",
          days,
          countryCode: countryFilter || "ALL",
          generatedAt: new Date().toISOString(),
          kpis: {
            totalRevenue: Number(totalRevenue.toFixed(2)),
            fixedPriceRevenue: Number(fixedPriceRevenue.toFixed(2)),
            liveAuctionRevenue: Number(liveAuctionRevenue.toFixed(2)),
            totalOrders: totalTransactions,
            avgOrderValue,
            activeFixedListings,
            activeLiveListings,
            soldListings,
            totalListings,
            conversionRatePercent,
          },
          dailySeries,
          byCategory,
          byChannel,
          tableRows,
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // ==========================================================
  // 5. REPORTE ADMIN DE VALIDACIONES AUTOMÁTICAS IA / ML
  // ==========================================================
  router.get(
    "/api/admin/ai-validation-report",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const decisionFilter = req.query.decision
          ? String(req.query.decision).trim().toUpperCase()
          : "";
        const format = String(req.query.format || "json").toLowerCase();

        const params = [];
        const conds = ["1=1"];
        if (
          ["AUTO_APPROVED", "HOLD_FOR_ADMIN", "REJECTED"].includes(
            decisionFilter
          )
        ) {
          params.push(decisionFilter);
          conds.push(`decision = $${params.length}`);
        }

        const { rows } = await pool.query(
          `SELECT *
           FROM public.ai_validation_reports
           WHERE ${conds.join(" AND ")}
           ORDER BY created_at DESC
           LIMIT 300`,
          params
        );

        const summary = rows.reduce(
          (acc, r) => {
            acc.total += 1;
            if (r.decision === "AUTO_APPROVED") acc.autoApproved += 1;
            else if (r.decision === "REJECTED") acc.rejected += 1;
            else acc.holdForAdmin += 1;
            acc._riskSum += Number(r.risk_score || 0);
            return acc;
          },
          { total: 0, autoApproved: 0, holdForAdmin: 0, rejected: 0, _riskSum: 0 }
        );
        const avgRiskScore =
          summary.total > 0
            ? Number((summary._riskSum / summary.total).toFixed(1))
            : 0;

        if (format === "csv") {
          const flatRows = rows.map((r) => ({
            id: r.id,
            created_at: new Date(r.created_at).toISOString(),
            applicant_email: r.applicant_email,
            applicant_name: r.applicant_name || "",
            requested_role: r.requested_role,
            country_code: r.country_code,
            risk_score: r.risk_score,
            decision: r.decision,
            decision_source: r.decision_source,
            reasons: Array.isArray(r.reasons)
              ? r.reasons.join(" | ")
              : String(r.reasons || ""),
            ai_summary: r.ai_summary || "",
          }));

          const csv = buildCsv(
            [
              { key: "id", label: "ID" },
              { key: "created_at", label: "Fecha UTC" },
              { key: "applicant_email", label: "Correo" },
              { key: "applicant_name", label: "Nombre / Negocio" },
              { key: "requested_role", label: "Rol Solicitado" },
              { key: "country_code", label: "País" },
              { key: "risk_score", label: "Puntaje Riesgo (0-100)" },
              { key: "decision", label: "Decisión IA" },
              { key: "decision_source", label: "Motor" },
              { key: "reasons", label: "Motivos / Factores" },
              { key: "ai_summary", label: "Resumen IA" },
            ],
            flatRows
          );
          res.setHeader("Content-Type", "text/csv; charset=utf-8");
          res.setHeader(
            "Content-Disposition",
            'attachment; filename="subastalatam-validaciones-ia.csv"'
          );
          return res.send(csv);
        }

        res.json({
          summary: {
            total: summary.total,
            autoApproved: summary.autoApproved,
            holdForAdmin: summary.holdForAdmin,
            rejected: summary.rejected,
            avgRiskScore,
          },
          reports: rows,
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // ==========================================================
  // 6. FEEDBACK POSITIVO / NEGATIVO DEL VENDEDOR
  // ==========================================================
  router.get("/api/sellers/:sellerId/feedback", async (req, res) => {
    try {
      const sellerId = parsePositiveInt(req.params.sellerId);
      if (!sellerId) {
        return res.status(400).json({ error: "sellerId inválido." });
      }

      const { rows } = await pool.query(
        `SELECT f.*, u.full_name AS buyer_name
         FROM public.seller_feedback f
         LEFT JOIN public.users u ON u.id = f.buyer_user_id
         WHERE f.seller_user_id = $1
         ORDER BY f.created_at DESC
         LIMIT 60`,
        [sellerId]
      );

      let positive = 0;
      let neutral = 0;
      let negative = 0;
      let ratingSum = 0;
      for (const r of rows) {
        if (r.sentiment === "POSITIVE") positive += 1;
        else if (r.sentiment === "NEGATIVE") negative += 1;
        else neutral += 1;
        ratingSum += Number(r.rating || 0);
      }

      const total = rows.length;
      res.json({
        sellerId,
        summary: {
          total,
          positive,
          neutral,
          negative,
          positiveRate:
            total > 0 ? Number(((positive / total) * 100).toFixed(1)) : 100,
          avgRating: total > 0 ? Number((ratingSum / total).toFixed(2)) : 5,
        },
        feedback: rows,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post(
    "/api/sellers/:sellerId/feedback",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const sellerId = parsePositiveInt(req.params.sellerId);
        if (!sellerId) {
          return res.status(400).json({ error: "sellerId inválido." });
        }
        if (
          sellerId === Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res
            .status(400)
            .json({ error: "No puedes calificar tu propia cuenta de vendedor." });
        }

        const {
          sentiment = "POSITIVE",
          rating = 5,
          comment = "",
          listingId = null,
          orderId = null,
          countryCode = req.currentUser.country_code || "GT",
        } = req.body || {};

        const cleanSentiment = ["POSITIVE", "NEUTRAL", "NEGATIVE"].includes(
          String(sentiment).toUpperCase()
        )
          ? String(sentiment).toUpperCase()
          : "POSITIVE";
        const safeRating = Math.min(5, Math.max(1, Math.round(Number(rating) || 5)));

        const { rows } = await pool.query(
          `INSERT INTO public.seller_feedback (
             seller_user_id, buyer_user_id, listing_id, order_id,
             sentiment, rating, comment, country_code
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING *`,
          [
            sellerId,
            req.currentUser.id,
            parsePositiveInt(listingId),
            parsePositiveInt(orderId),
            cleanSentiment,
            safeRating,
            String(comment || "").trim().slice(0, 600),
            String(countryCode || "GT").toUpperCase(),
          ]
        );

        await writeLog({
          eventType: "FEEDBACK_VENDEDOR",
          actor: req.currentUser.email,
          countryCode: String(countryCode || "GT").toUpperCase(),
          detail: `Calificación ${cleanSentiment} (${safeRating}/5) al vendedor #${sellerId}.`,
        });

        res.status(201).json({
          message: "Feedback registrado correctamente.",
          feedback: rows[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // ==========================================================
  // 7. STRIKES UNPAID (> 2 IMPAGOS = SANCIÓN) Y BLOQUEO POR VENDEDOR
  //    (Con deduplicación por listing_id + buyer_user_id)
  // ==========================================================
  router.post(
    "/api/live/unpaid-strike",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        if (!req.currentUser.can_sell && !isAdminUser(req.currentUser)) {
          return res.status(403).json({
            error: "Solo vendedores o el administrador pueden reportar impagos.",
          });
        }

        const {
          buyerUserId,
          buyerEmail = "",
          listingId = null,
          amount = 0,
          currencyCode = "USD",
          reason = "Ganador no completó el pago tras cierre de subasta",
        } = req.body || {};

        let targetBuyerId = parsePositiveInt(buyerUserId);
        if (!targetBuyerId && buyerEmail) {
          const { rows: uRows } = await pool.query(
            "SELECT id FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
            [String(buyerEmail).trim().toLowerCase()]
          );
          targetBuyerId = uRows[0]?.id || null;
        }
        if (!targetBuyerId) {
          return res
            .status(400)
            .json({ error: "Indica buyerUserId o buyerEmail válido." });
        }

        const parsedListingId = parsePositiveInt(listingId);

        // Deduplicación: evitar doble strike para el mismo lote y comprador
        if (parsedListingId) {
          const { rows: existingStrike } = await pool.query(
            `SELECT id FROM public.buyer_unpaid_strikes
             WHERE buyer_user_id = $1 AND listing_id = $2
             LIMIT 1`,
            [targetBuyerId, parsedListingId]
          );
          if (existingStrike.length > 0) {
            return res.status(200).json({
              ok: true,
              deduplicated: true,
              message: "Ya existe un strike registrado para este comprador en este lote.",
            });
          }
        }

        await pool.query(
          `INSERT INTO public.buyer_unpaid_strikes (
             buyer_user_id, seller_user_id, listing_id, reason, amount, currency_code
           )
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            targetBuyerId,
            req.currentUser.id,
            parsedListingId,
            String(reason).trim().slice(0, 300),
            Number(amount) || 0,
            String(currencyCode || "USD").toUpperCase(),
          ]
        );

        const { rows: updatedUsers } = await pool.query(
          `UPDATE public.users
           SET unpaid_strikes = COALESCE(unpaid_strikes, 0) + 1,
               is_sanctioned_unpaid = CASE WHEN COALESCE(unpaid_strikes, 0) + 1 > 2 THEN true ELSE is_sanctioned_unpaid END,
               sanctioned_at = CASE WHEN COALESCE(unpaid_strikes, 0) + 1 > 2 THEN COALESCE(sanctioned_at, now()) ELSE sanctioned_at END,
               can_buy = CASE WHEN COALESCE(unpaid_strikes, 0) + 1 > 2 THEN false ELSE can_buy END,
               updated_at = now()
           WHERE id = $1
           RETURNING id, email, full_name, unpaid_strikes, is_sanctioned_unpaid, can_buy`,
          [targetBuyerId]
        );

        const buyer = updatedUsers[0];
        if (!buyer) {
          return res.status(404).json({ error: "Comprador no encontrado." });
        }

        await writeLog({
          eventType: buyer.is_sanctioned_unpaid
            ? "SANCION_UNPAID_APLICADA"
            : "STRIKE_UNPAID_REGISTRADO",
          actor: req.currentUser.email,
          countryCode: req.currentUser.country_code || "GT",
          detail: `Comprador ${buyer.email} acumula ${buyer.unpaid_strikes} impago(s). Sancionado=${buyer.is_sanctioned_unpaid}.`,
        });

        res.status(201).json({
          message: buyer.is_sanctioned_unpaid
            ? `Strike registrado (${buyer.unpaid_strikes}). El comprador superó 2 impagos y quedó SANCIONADO automáticamente.`
            : `Strike unpaid registrado (${buyer.unpaid_strikes}/3). Al superar 2 impagos se aplicará sanción automática.`,
          buyer,
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.post(
    "/api/admin/users/:userId/clear-unpaid-sanction",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const uid = parsePositiveInt(req.params.userId);
        if (!uid) return res.status(400).json({ error: "userId inválido." });

        const { rows } = await pool.query(
          `UPDATE public.users
           SET unpaid_strikes = 0,
               is_sanctioned_unpaid = false,
               sanctioned_at = NULL,
               can_buy = CASE WHEN account_status = 'APPROVED' THEN true ELSE can_buy END,
               updated_at = now()
           WHERE id = $1
           RETURNING id, email, unpaid_strikes, is_sanctioned_unpaid, can_buy`,
          [uid]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: "Usuario no encontrado." });
        }
        res.json({
          message: "Sanción por impagos levantada por el administrador.",
          user: rows[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.get(
    "/api/sellers/blocked-buyers",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const { rows } = await pool.query(
          `SELECT b.*, u.email AS buyer_email, u.full_name AS buyer_name,
                  u.unpaid_strikes, u.is_sanctioned_unpaid
           FROM public.seller_blocked_buyers b
           LEFT JOIN public.users u ON u.id = b.blocked_buyer_user_id
           WHERE b.seller_user_id = $1
           ORDER BY b.created_at DESC`,
          [req.currentUser.id]
        );
        res.json({ blockedBuyers: rows });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.post(
    "/api/sellers/blocked-buyers",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        if (!req.currentUser.can_sell && !isAdminUser(req.currentUser)) {
          return res.status(403).json({
            error: "Solo vendedores o el administrador pueden bloquear compradores.",
          });
        }

        const {
          buyerUserId,
          buyerEmail = "",
          reason = "Bloqueado por comportamiento o impago en Live",
        } = req.body || {};

        let targetId = parsePositiveInt(buyerUserId);
        if (!targetId && buyerEmail) {
          const { rows: uRows } = await pool.query(
            "SELECT id FROM public.users WHERE LOWER(email) = $1 LIMIT 1",
            [String(buyerEmail).trim().toLowerCase()]
          );
          targetId = uRows[0]?.id || null;
        }
        if (!targetId) {
          return res
            .status(400)
            .json({ error: "Indica el usuario o correo del comprador a bloquear." });
        }

        const { rows } = await pool.query(
          `INSERT INTO public.seller_blocked_buyers (
             seller_user_id, blocked_buyer_user_id, reason
           )
           VALUES ($1, $2, $3)
           ON CONFLICT (seller_user_id, blocked_buyer_user_id)
           DO UPDATE SET reason = EXCLUDED.reason, created_at = now()
           RETURNING *`,
          [req.currentUser.id, targetId, String(reason).trim().slice(0, 300)]
        );

        await writeLog({
          eventType: "BLOQUEO_COMPRADOR_LIVE",
          actor: req.currentUser.email,
          countryCode: req.currentUser.country_code || "GT",
          detail: `Vendedor #${req.currentUser.id} bloqueó al comprador #${targetId} de sus futuros Lives.`,
        });

        res.status(201).json({
          message:
            "Comprador bloqueado. No podrá entrar ni pujar en tus futuros Lives.",
          block: rows[0],
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.delete(
    "/api/sellers/blocked-buyers/:buyerUserId",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const targetId = parsePositiveInt(req.params.buyerUserId);
        if (!targetId) {
          return res.status(400).json({ error: "buyerUserId inválido." });
        }

        await pool.query(
          `DELETE FROM public.seller_blocked_buyers
           WHERE seller_user_id = $1 AND blocked_buyer_user_id = $2`,
          [req.currentUser.id, targetId]
        );
        res.json({ message: "Comprador desbloqueado para tus Lives." });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.get(
    "/api/live/check-access/:sellerUserId",
    loadUserContext,
    async (req, res) => {
      try {
        const sellerId = parsePositiveInt(req.params.sellerUserId);
        if (!sellerId) {
          return res.status(400).json({ error: "sellerUserId inválido." });
        }

        const { rows: blockRows } = await pool.query(
          `SELECT id, reason FROM public.seller_blocked_buyers
           WHERE seller_user_id = $1 AND blocked_buyer_user_id = $2
           LIMIT 1`,
          [sellerId, req.currentUser.id]
        );

        const blockedBySeller = blockRows.length > 0;
        const isSanctionedUnpaid = Boolean(
          req.currentUser.is_sanctioned_unpaid ||
            Number(req.currentUser.unpaid_strikes || 0) >= 3
        );

        let reason = "";
        if (blockedBySeller) {
          reason =
            blockRows[0].reason ||
            "Este vendedor bloqueó tu usuario para participar en sus Lives.";
        } else if (isSanctionedUnpaid) {
          reason =
            "Tu cuenta está sancionada por superar 2 compras impagas (unpaid).";
        }

        res.json({
          allowed: !blockedBySeller && !isSanctionedUnpaid,
          blockedBySeller,
          isSanctionedUnpaid,
          unpaidStrikes: Number(req.currentUser.unpaid_strikes || 0),
          reason,
        });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  // ==========================================================
  // 8. MÚLTIPLES LIVES SIMULTÁNEOS (MÁX. 1 LIVE ACTIVO POR USUARIO)
  // ==========================================================
  router.get("/api/live/sessions/active", async (req, res) => {
    try {
      const countryCode = req.query.countryCode
        ? String(req.query.countryCode).trim().toUpperCase()
        : null;
      const params = [];
      let where = "s.status = 'LIVE'";
      if (countryCode && countryCode !== "ALL") {
        params.push(countryCode);
        where += ` AND s.country_code = $${params.length}`;
      }

      const { rows } = await pool.query(
        `SELECT s.*,
                l.title AS active_listing_title,
                l.item_code AS active_listing_code,
                l.price AS active_listing_price,
                l.currency_code AS active_listing_currency,
                l.image_url AS active_listing_image,
                COALESCE(fb.positive_count, 0)::int AS seller_positive_feedback,
                COALESCE(fb.negative_count, 0)::int AS seller_negative_feedback
         FROM public.live_sessions s
         LEFT JOIN public.listings l ON l.id = s.active_listing_id
         LEFT JOIN (
           SELECT seller_user_id,
                  COUNT(*) FILTER (WHERE sentiment = 'POSITIVE') AS positive_count,
                  COUNT(*) FILTER (WHERE sentiment = 'NEGATIVE') AS negative_count
           FROM public.seller_feedback
           GROUP BY seller_user_id
         ) fb ON fb.seller_user_id = s.host_user_id
         WHERE ${where}
         ORDER BY s.started_at DESC
         LIMIT 50`,
        params
      );

      res.json({ sessions: rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  router.post(
    "/api/live/sessions/start",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        if (
          !req.currentUser.can_broadcast_live &&
          !req.currentUser.can_sell &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(403).json({
            error:
              "Necesitas plan Subastador Live Pro aprobado para iniciar una transmisión Live.",
          });
        }

        const {
          title = "Subasta En Vivo SubastaLatam",
          countryCode = req.currentUser.country_code || "GT",
          streamBannerText = "+ envío combinado disponible",
          activeListingId = null,
          streamEmbedUrl = "",
          defaultTimerSeconds = 18,
        } = req.body || {};

        const safeTimer = Math.min(
          180,
          Math.max(5, Math.round(Number(defaultTimerSeconds) || 18))
        );

        const { rows } = await pool.query(
          `INSERT INTO public.live_sessions (
             host_user_id, host_name, country_code, title,
             stream_banner_text, active_listing_id, stream_embed_url,
             default_timer_seconds, status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'LIVE')
           RETURNING *`,
          [
            req.currentUser.id,
            req.currentUser.full_name || req.currentUser.email,
            String(countryCode || "GT").trim().toUpperCase(),
            String(title || "Subasta En Vivo").trim().slice(0, 140),
            String(streamBannerText || "").trim().slice(0, 180),
            parsePositiveInt(activeListingId),
            String(streamEmbedUrl || "").trim() || null,
            safeTimer,
          ]
        );

        await writeLog({
          eventType: "LIVE_INICIADO",
          actor: req.currentUser.email,
          countryCode: String(countryCode || "GT").toUpperCase(),
          detail: `Sesión Live #${rows[0].id} iniciada ("${rows[0].title}", reloj=${safeTimer}s).`,
        });

        res.status(201).json({
          message: "Transmisión Live iniciada.",
          session: rows[0],
        });
      } catch (err) {
        if (err?.code === "23505") {
          return res.status(409).json({
            code: "ALREADY_LIVE",
            error:
              "Ya tienes un Live activo en curso. Un usuario no puede abrir más de 1 Live simultáneo; finaliza tu transmisión actual primero.",
          });
        }
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.patch(
    "/api/live/sessions/:id",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const sessionId = parsePositiveInt(req.params.id);
        if (!sessionId) {
          return res.status(400).json({ error: "ID de Live inválido." });
        }

        const { rows: existing } = await pool.query(
          "SELECT * FROM public.live_sessions WHERE id = $1 LIMIT 1",
          [sessionId]
        );
        if (existing.length === 0) {
          return res.status(404).json({ error: "Sesión Live no encontrada." });
        }
        const session = existing[0];
        if (
          Number(session.host_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res.status(403).json({
            error: "Solo el anfitrión del Live o el administrador puede modificarlo.",
          });
        }

        const nextTimer =
          req.body?.defaultTimerSeconds !== undefined
            ? Math.min(
                180,
                Math.max(5, Math.round(Number(req.body.defaultTimerSeconds) || 18))
              )
            : session.default_timer_seconds;

        const { rows } = await pool.query(
          `UPDATE public.live_sessions
           SET title = COALESCE($1, title),
               stream_banner_text = COALESCE($2, stream_banner_text),
               active_listing_id = COALESCE($3, active_listing_id),
               stream_embed_url = COALESCE($4, stream_embed_url),
               default_timer_seconds = $5
           WHERE id = $6
           RETURNING *`,
          [
            req.body?.title ? String(req.body.title).trim().slice(0, 140) : null,
            req.body?.streamBannerText !== undefined
              ? String(req.body.streamBannerText).trim().slice(0, 180)
              : null,
            req.body?.activeListingId !== undefined
              ? parsePositiveInt(req.body.activeListingId)
              : null,
            req.body?.streamEmbedUrl !== undefined
              ? String(req.body.streamEmbedUrl || "").trim() || null
              : null,
            nextTimer,
            sessionId,
          ]
        );

        res.json({ session: rows[0] });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.post(
    "/api/live/sessions/:id/react",
    loadUserContext,
    async (req, res) => {
      try {
        const sessionId = parsePositiveInt(req.params.id);
        if (!sessionId) {
          return res.status(400).json({ error: "ID de Live inválido." });
        }
        const { rows } = await pool.query(
          `UPDATE public.live_sessions
           SET likes_count = COALESCE(likes_count, 0) + 1
           WHERE id = $1 AND status = 'LIVE'
           RETURNING id, likes_count`,
          [sessionId]
        );
        if (rows.length === 0) {
          return res.status(404).json({ error: "Live no activo." });
        }
        res.json({ ok: true, likesCount: rows[0].likes_count });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  router.post(
    "/api/live/sessions/:id/end",
    loadUserContext,
    requireApprovedAccess,
    async (req, res) => {
      try {
        const sessionId = parsePositiveInt(req.params.id);
        if (!sessionId) {
          return res.status(400).json({ error: "ID de Live inválido." });
        }

        const { rows: existing } = await pool.query(
          "SELECT * FROM public.live_sessions WHERE id = $1 LIMIT 1",
          [sessionId]
        );
        if (existing.length === 0) {
          return res.status(404).json({ error: "Sesión Live no encontrada." });
        }
        if (
          Number(existing[0].host_user_id) !== Number(req.currentUser.id) &&
          !isAdminUser(req.currentUser)
        ) {
          return res
            .status(403)
            .json({ error: "No autorizado para finalizar este Live." });
        }

        const { rows } = await pool.query(
          `UPDATE public.live_sessions
           SET status = 'ENDED', ended_at = now()
           WHERE id = $1
           RETURNING *`,
          [sessionId]
        );

        await writeLog({
          eventType: "LIVE_FINALIZADO",
          actor: req.currentUser.email,
          countryCode: rows[0].country_code || "GT",
          detail: `Sesión Live #${sessionId} finalizada con ${rows[0].likes_count || 0} reacciones.`,
        });

        res.json({ message: "Transmisión Live finalizada.", session: rows[0] });
      } catch (err) {
        res.status(500).json({ error: err.message });
      }
    }
  );

  return router;
}
