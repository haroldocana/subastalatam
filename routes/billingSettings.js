import express from "express";

/**
 * Configuracion dinamica de facturacion, comision, % por facturacion
 * e impuesto local editable desde el Panel Admin (sin redeploy).
 *
 * Regla de negocio:
 * - LOCAL (vendedor GT -> comprador GT): el vendedor factura (SELLER_INVOICES).
 *   Solo se cobra comision de intermediacion; invoice_fee = 0, local_tax = 0.
 * - US_TO_GT (vendedor US -> transaccion local/importacion): la plataforma factura
 *   (PLATFORM_INVOICES) y cobra comision + % por facturacion + impuesto local.
 */

const DEFAULT_BILLING_CONFIG = {
  config_key: "default",
  local_commission_pct: 5.0,
  us_commission_pct: 5.0,
  us_invoice_fee_pct: 3.0,
  us_local_tax_pct: 12.0,
  tax_name: "IVA",
};

export async function ensureBillingSettingsSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS public.platform_billing_settings (
      config_key TEXT PRIMARY KEY,
      local_commission_pct NUMERIC(6,3) NOT NULL DEFAULT 5.000,
      us_commission_pct NUMERIC(6,3) NOT NULL DEFAULT 5.000,
      us_invoice_fee_pct NUMERIC(6,3) NOT NULL DEFAULT 3.000,
      us_local_tax_pct NUMERIC(6,3) NOT NULL DEFAULT 12.000,
      tax_name TEXT NOT NULL DEFAULT 'IVA',
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
  `);

  await pool.query(
    `INSERT INTO public.platform_billing_settings (
       config_key, local_commission_pct, us_commission_pct,
       us_invoice_fee_pct, us_local_tax_pct, tax_name
     )
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (config_key) DO NOTHING`,
    [
      DEFAULT_BILLING_CONFIG.config_key,
      DEFAULT_BILLING_CONFIG.local_commission_pct,
      DEFAULT_BILLING_CONFIG.us_commission_pct,
      DEFAULT_BILLING_CONFIG.us_invoice_fee_pct,
      DEFAULT_BILLING_CONFIG.us_local_tax_pct,
      DEFAULT_BILLING_CONFIG.tax_name,
    ]
  );
}

export async function getBillingSettings(pool) {
  const { rows } = await pool.query(
    `SELECT config_key,
            local_commission_pct::float AS local_commission_pct,
            us_commission_pct::float AS us_commission_pct,
            us_invoice_fee_pct::float AS us_invoice_fee_pct,
            us_local_tax_pct::float AS us_local_tax_pct,
            tax_name,
            updated_by,
            updated_at
     FROM public.platform_billing_settings
     WHERE config_key = 'default'
     LIMIT 1`
  );
  return rows[0] || { ...DEFAULT_BILLING_CONFIG };
}

/**
 * Calcula el desglose automatico para cualquier orden.
 */
export function calculateOrderBilling({
  itemAmount = 0,
  shippingAmount = 0,
  originCountryCode = "GT",
  shippingMode = "LOCAL",
  settings = DEFAULT_BILLING_CONFIG,
}) {
  const item = Math.max(0, Number(itemAmount) || 0);
  const ship = Math.max(0, Number(shippingAmount) || 0);
  const origin = String(originCountryCode || "GT").trim().toUpperCase();
  const mode = String(shippingMode || "LOCAL").trim().toUpperCase();

  const isUsPlatformInvoiced = origin === "US" && mode === "US_TO_GT";

  if (!isUsPlatformInvoiced) {
    const commissionPct = Math.max(0, Number(settings.local_commission_pct) || 0);
    const commissionAmount = Number(((item * commissionPct) / 100).toFixed(2));
    return {
      billing_mode: "SELLER_INVOICES",
      tax_name: settings.tax_name || "IVA",
      commission_pct: commissionPct,
      invoice_fee_pct: 0,
      local_tax_pct: 0,
      commission_amount: commissionAmount,
      invoice_fee_amount: 0,
      local_tax_amount: 0,
      seller_net_amount: Number(Math.max(0, item - commissionAmount).toFixed(2)),
      buyer_total_amount: Number((item + ship).toFixed(2)),
    };
  }

  const commissionPct = Math.max(0, Number(settings.us_commission_pct) || 0);
  const invoiceFeePct = Math.max(0, Number(settings.us_invoice_fee_pct) || 0);
  const localTaxPct = Math.max(0, Number(settings.us_local_tax_pct) || 0);

  const commissionAmount = Number(((item * commissionPct) / 100).toFixed(2));
  const invoiceFeeAmount = Number(((item * invoiceFeePct) / 100).toFixed(2));
  const taxableBase = item + invoiceFeeAmount;
  const localTaxAmount = Number(((taxableBase * localTaxPct) / 100).toFixed(2));

  return {
    billing_mode: "PLATFORM_INVOICES",
    tax_name: settings.tax_name || "IVA",
    commission_pct: commissionPct,
    invoice_fee_pct: invoiceFeePct,
    local_tax_pct: localTaxPct,
    commission_amount: commissionAmount,
    invoice_fee_amount: invoiceFeeAmount,
    local_tax_amount: localTaxAmount,
    seller_net_amount: Number(Math.max(0, item - commissionAmount).toFixed(2)),
    buyer_total_amount: Number((item + ship + invoiceFeeAmount + localTaxAmount).toFixed(2)),
  };
}

export function createBillingSettingsRouter({
  pool,
  loadUserContext,
  requireAdmin,
  writeLog,
}) {
  const router = express.Router();

  // Publico (solo lectura) para que el checkout/frontend calcule totales
  router.get("/api/billing/settings", async (_req, res) => {
    try {
      const settings = await getBillingSettings(pool);
      res.json({ ok: true, settings });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // Admin: leer configuracion actual
  router.get(
    "/api/admin/billing/settings",
    loadUserContext,
    requireAdmin,
    async (_req, res) => {
      try {
        const settings = await getBillingSettings(pool);
        res.json({ ok: true, settings });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    }
  );

  // Admin: actualizar comision, % de facturacion e impuesto local
  router.put(
    "/api/admin/billing/settings",
    loadUserContext,
    requireAdmin,
    async (req, res) => {
      try {
        const localCommissionPct = Number(req.body?.local_commission_pct);
        const usCommissionPct = Number(req.body?.us_commission_pct);
        const usInvoiceFeePct = Number(req.body?.us_invoice_fee_pct);
        const usLocalTaxPct = Number(req.body?.us_local_tax_pct);
        const taxName = String(req.body?.tax_name || "IVA").trim().slice(0, 20);

        const values = [
          localCommissionPct,
          usCommissionPct,
          usInvoiceFeePct,
          usLocalTaxPct,
        ];
        if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
          return res.status(400).json({
            ok: false,
            error: "Todos los porcentajes deben ser numeros entre 0 y 100.",
          });
        }

        const { rows } = await pool.query(
          `UPDATE public.platform_billing_settings
           SET local_commission_pct = $1,
               us_commission_pct = $2,
               us_invoice_fee_pct = $3,
               us_local_tax_pct = $4,
               tax_name = $5,
               updated_by = $6,
               updated_at = now()
           WHERE config_key = 'default'
           RETURNING config_key,
                     local_commission_pct::float AS local_commission_pct,
                     us_commission_pct::float AS us_commission_pct,
                     us_invoice_fee_pct::float AS us_invoice_fee_pct,
                     us_local_tax_pct::float AS us_local_tax_pct,
                     tax_name,
                     updated_by,
                     updated_at`,
          [
            localCommissionPct,
            usCommissionPct,
            usInvoiceFeePct,
            usLocalTaxPct,
            taxName || "IVA",
            req.currentUser?.email || "admin",
          ]
        );

        if (typeof writeLog === "function") {
          await writeLog({
            eventType: "ADMIN_BILLING_SETTINGS_UPDATED",
            actor: req.currentUser?.email || "admin",
            countryCode: "GT",
            detail: `Comision local=${localCommissionPct}%, US=${usCommissionPct}%, facturacion US=${usInvoiceFeePct}%, ${taxName}=${usLocalTaxPct}%`,
          });
        }

        res.json({ ok: true, settings: rows[0] });
      } catch (err) {
        res.status(500).json({ ok: false, error: err.message });
      }
    }
  );

  // Utilidad para simular una orden antes de cobrar
  router.post("/api/billing/preview", async (req, res) => {
    try {
      const settings = await getBillingSettings(pool);
      const breakdown = calculateOrderBilling({
        itemAmount: req.body?.itemAmount,
        shippingAmount: req.body?.shippingAmount,
        originCountryCode: req.body?.originCountryCode,
        shippingMode: req.body?.shippingMode,
        settings,
      });
      res.json({ ok: true, breakdown, settings });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  return router;
}

export default createBillingSettingsRouter;
