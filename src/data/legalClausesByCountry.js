export const PAYMENT_GATEWAY_FEES = {
  DEFAULT_LATAM: {
    provider: "PayPal / Visa / Mastercard (LATAM)",
    ratePercent: 5.4,
    fixedFeeUsd: 0.3,
  },
  US: {
    provider: "PayPal / Visa / Mastercard (US)",
    ratePercent: 3.49,
    fixedFeeUsd: 0.49,
  },
};

export const SUBSCRIPTION_PLANS = {
  CATALOG_FREE: {
    id: "CATALOG_FREE",
    label: "Entrada / Catálogo",
    monthlyFeeUsd: 0,
    commissionRatePercent: 10,
    commissionDiscountPercent: 0,
    allowsLive: false,
  },
  SELLER_BASIC: {
    id: "SELLER_BASIC",
    label: "Vendedor Básico (Catálogo)",
    monthlyFeeUsd: 19,
    commissionRatePercent: 7,
    commissionDiscountPercent: 15,
    allowsLive: false,
  },
  SELLER_LIVE_PRO: {
    id: "SELLER_LIVE_PRO",
    label: "Subastador Live Pro",
    monthlyFeeUsd: 49,
    commissionRatePercent: 5,
    commissionDiscountPercent: 20,
    allowsLive: true,
  },
};

export const CREATOR_AFFILIATE_POLICY = {
  contractVersion: "2026.12-creator-v2",
  maxRecurringSubscriptionMonths: 6,
  maturityDays: 15,
  requiredDisclosureTags: ["#AliadoSubastaLatam", "#Publicidad"],
  tiers: {
    BRONZE: {
      id: "BRONZE",
      label: "Bronce",
      minActiveSellers: 0,
      subCommissionPercent: 10,
      gmvCommissionPercent: 1.0,
    },
    SILVER: {
      id: "SILVER",
      label: "Plata",
      minActiveSellers: 10,
      subCommissionPercent: 12,
      gmvCommissionPercent: 1.25,
    },
    GOLD: {
      id: "GOLD",
      label: "Oro",
      minActiveSellers: 25,
      subCommissionPercent: 15,
      gmvCommissionPercent: 1.5,
    },
  },
};

export const CATEGORY_FEE_CAPS = {
  CATALOG_ITEM: {
    id: "CATALOG_ITEM",
    label: "Catálogo general",
    feeModel: "PERCENT",
    usesCountryVerticalRate: false,
    minFeeUsd: 1.0,
    capFeeUsd: 250,
    depositSplit: null,
  },
  LIVE_AUCTION: {
    id: "LIVE_AUCTION",
    label: "Subasta en vivo (Live)",
    feeModel: "PERCENT",
    usesCountryVerticalRate: false,
    minFeeUsd: 1.25,
    capFeeUsd: 400,
    depositSplit: null,
  },
  VEHICLE_SALE: {
    id: "VEHICLE_SALE",
    label: "Venta de Vehículos",
    feeModel: "COUNTRY_MARKET_PERCENT",
    usesCountryVerticalRate: true,
    minFeeUsd: 25,
    capFeeUsd: 1500,
    depositSplit: {
      platformFeePercent: 35,
      sellerCompensationPercent: 50,
      disputeReservePercent: 15,
    },
  },
  VEHICLE_RENTAL: {
    id: "VEHICLE_RENTAL",
    label: "Alquiler de Vehículos",
    feeModel: "COUNTRY_MARKET_PERCENT",
    usesCountryVerticalRate: true,
    minFeeUsd: 5,
    capFeeUsd: 500,
    depositSplit: {
      platformFeePercent: 35,
      sellerCompensationPercent: 50,
      disputeReservePercent: 15,
    },
  },
  REAL_ESTATE_SALE: {
    id: "REAL_ESTATE_SALE",
    label: "Venta de Casas / Inmuebles",
    feeModel: "COUNTRY_MARKET_PERCENT",
    usesCountryVerticalRate: true,
    minFeeUsd: 75,
    capFeeUsd: 5000,
    depositSplit: {
      platformFeePercent: 35,
      sellerCompensationPercent: 50,
      disputeReservePercent: 15,
    },
  },
  REAL_ESTATE_RENTAL: {
    id: "REAL_ESTATE_RENTAL",
    label: "Alquiler de Casas / Propiedades",
    feeModel: "COUNTRY_MARKET_PERCENT",
    usesCountryVerticalRate: true,
    minFeeUsd: 10,
    capFeeUsd: 1000,
    depositSplit: {
      platformFeePercent: 35,
      sellerCompensationPercent: 50,
      disputeReservePercent: 15,
    },
  },
};

// Alias de compatibilidad hacia atrás
CATEGORY_FEE_CAPS.VEHICLE = CATEGORY_FEE_CAPS.VEHICLE_SALE;
CATEGORY_FEE_CAPS.REAL_ESTATE = CATEGORY_FEE_CAPS.REAL_ESTATE_SALE;

export const DEFAULT_LEGAL_CONFIG = {
  countryCode: "GT",
  countryName: "Guatemala",
  taxLabel: "IVA",
  taxRatePercent: 12,
  platformCommissionPercent: 8,
  verticalCommissions: {
    REAL_ESTATE_SALE: 4.0,
    REAL_ESTATE_RENTAL: 12.0,
    VEHICLE_SALE: 4.5,
    VEHICLE_RENTAL: 15.0,
  },
  realEstateDepositSplit: {
    platformFeePercent: 35,
    sellerCompensationPercent: 50,
    disputeReservePercent: 15,
  },
  graceHoursForBalance: 48,
  notaryRequiredForHighValue: true,
  consumerNotice:
    "La operación se rige por las leyes locales aplicables, el contrato de adhesión aceptado electrónicamente y la verificación de entrega.",
};

export const LEGAL_CLAUSES_BY_COUNTRY = {
  GT: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "GT",
    countryName: "Guatemala",
    taxLabel: "IVA / Timbres",
    taxRatePercent: 12,
    platformCommissionPercent: 8,
    verticalCommissions: {
      REAL_ESTATE_SALE: 4.0,
      REAL_ESTATE_RENTAL: 12.0,
      VEHICLE_SALE: 4.5,
      VEHICLE_RENTAL: 14.0,
    },
    consumerNotice:
      "En Guatemala, compraventa de inmuebles y traspaso vehicular requieren escritura pública o trámites registrales correspondientes; el enganche en app actúa como garantía/arras sujetas a términos aceptados.",
  },
  MX: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "MX",
    countryName: "México",
    taxLabel: "IVA",
    taxRatePercent: 16,
    platformCommissionPercent: 8.5,
    verticalCommissions: {
      REAL_ESTATE_SALE: 4.5,
      REAL_ESTATE_RENTAL: 13.0,
      VEHICLE_SALE: 5.0,
      VEHICLE_RENTAL: 15.0,
    },
    consumerNotice:
      "Sujeto a disposiciones fiscales y de comercio electrónico vigentes en México; operaciones inmobiliarias y automotrices requieren formalización notarial o vehicular local.",
  },
  BZ: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "BZ",
    countryName: "Belice",
    taxLabel: "GST",
    taxRatePercent: 12.5,
    platformCommissionPercent: 8,
  },
  SV: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "SV",
    countryName: "El Salvador",
    taxLabel: "IVA",
    taxRatePercent: 13,
    platformCommissionPercent: 8,
  },
  HN: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "HN",
    countryName: "Honduras",
    taxLabel: "ISV",
    taxRatePercent: 15,
    platformCommissionPercent: 8,
  },
  NI: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "NI",
    countryName: "Nicaragua",
    taxLabel: "IVA",
    taxRatePercent: 15,
    platformCommissionPercent: 8,
  },
  CR: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "CR",
    countryName: "Costa Rica",
    taxLabel: "IVA",
    taxRatePercent: 13,
    platformCommissionPercent: 8.5,
    verticalCommissions: {
      REAL_ESTATE_SALE: 4.5,
      REAL_ESTATE_RENTAL: 13.0,
      VEHICLE_SALE: 5.0,
      VEHICLE_RENTAL: 15.0,
    },
  },
  PA: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "PA",
    countryName: "Panamá",
    taxLabel: "ITBMS",
    taxRatePercent: 7,
    platformCommissionPercent: 8,
    verticalCommissions: {
      REAL_ESTATE_SALE: 4.0,
      REAL_ESTATE_RENTAL: 12.0,
      VEHICLE_SALE: 4.5,
      VEHICLE_RENTAL: 14.0,
    },
  },
  DO: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "DO",
    countryName: "República Dominicana",
    taxLabel: "ITBIS",
    taxRatePercent: 18,
    platformCommissionPercent: 8.5,
    verticalCommissions: {
      REAL_ESTATE_SALE: 4.5,
      REAL_ESTATE_RENTAL: 13.0,
      VEHICLE_SALE: 5.0,
      VEHICLE_RENTAL: 15.0,
    },
  },
  PR: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "PR",
    countryName: "Puerto Rico",
    taxLabel: "IVU",
    taxRatePercent: 11.5,
    platformCommissionPercent: 8,
  },
  CO: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "CO",
    countryName: "Colombia",
    taxLabel: "IVA",
    taxRatePercent: 19,
    platformCommissionPercent: 8.5,
    verticalCommissions: {
      REAL_ESTATE_SALE: 3.5,
      REAL_ESTATE_RENTAL: 12.0,
      VEHICLE_SALE: 4.5,
      VEHICLE_RENTAL: 15.0,
    },
    consumerNotice:
      "Sujeto a normativa tributaria y de protección al consumidor en Colombia; la liberación de fondos al vendedor y transportista depende de evidencia de entrega sin controversia.",
  },
  PE: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "PE",
    countryName: "Perú",
    taxLabel: "IGV",
    taxRatePercent: 18,
    platformCommissionPercent: 8.5,
  },
  CL: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "CL",
    countryName: "Chile",
    taxLabel: "IVA",
    taxRatePercent: 19,
    platformCommissionPercent: 8.5,
  },
  AR: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "AR",
    countryName: "Argentina",
    taxLabel: "IVA",
    taxRatePercent: 21,
    platformCommissionPercent: 8.5,
  },
  EC: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "EC",
    countryName: "Ecuador",
    taxLabel: "IVA",
    taxRatePercent: 15,
    platformCommissionPercent: 8.5,
  },
  BO: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "BO",
    countryName: "Bolivia",
    taxLabel: "IVA",
    taxRatePercent: 13,
    platformCommissionPercent: 8.5,
  },
  PY: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "PY",
    countryName: "Paraguay",
    taxLabel: "IVA",
    taxRatePercent: 10,
    platformCommissionPercent: 8.5,
  },
  UY: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "UY",
    countryName: "Uruguay",
    taxLabel: "IVA",
    taxRatePercent: 22,
    platformCommissionPercent: 8.5,
  },
  BR: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "BR",
    countryName: "Brasil",
    taxLabel: "ICMS / ISS",
    taxRatePercent: 17,
    platformCommissionPercent: 8.5,
  },
  US: {
    ...DEFAULT_LEGAL_CONFIG,
    countryCode: "US",
    countryName: "Estados Unidos",
    taxLabel: "Sales Tax",
    taxRatePercent: 7,
    platformCommissionPercent: 7.9,
    verticalCommissions: {
      REAL_ESTATE_SALE: 3.0,
      REAL_ESTATE_RENTAL: 12.0,
      VEHICLE_SALE: 4.0,
      VEHICLE_RENTAL: 15.0,
    },
    consumerNotice:
      "Impuestos estatales/locales aplican según jurisdicción; disputas de tarjeta o PayPal se respaldan con registro de consentimiento, trazabilidad de envío y prueba SHA-256.",
  },
};

export function getLegalConfig(countryCode) {
  const code = String(countryCode || "GT").toUpperCase();
  return (
    LEGAL_CLAUSES_BY_COUNTRY[code] || {
      ...DEFAULT_LEGAL_CONFIG,
      countryCode: code,
      countryName: code,
    }
  );
}

export function getGatewayFeeRule(countryCode) {
  const code = String(countryCode || "GT").toUpperCase();
  return PAYMENT_GATEWAY_FEES[code] || PAYMENT_GATEWAY_FEES.DEFAULT_LATAM;
}

export function getSubscriptionPlan(planId) {
  const key = String(planId || "CATALOG_FREE").toUpperCase();
  return SUBSCRIPTION_PLANS[key] || SUBSCRIPTION_PLANS.CATALOG_FREE;
}

export function getCategoryFeeCap(categoryId) {
  const key = String(categoryId || "LIVE_AUCTION").toUpperCase();
  return CATEGORY_FEE_CAPS[key] || CATEGORY_FEE_CAPS.LIVE_AUCTION;
}

export function getCountryVerticalCommissionPercent(countryCode, categoryId) {
  const cfg = getLegalConfig(countryCode);
  const capRule = getCategoryFeeCap(categoryId);
  const verticalMap = {
    ...DEFAULT_LEGAL_CONFIG.verticalCommissions,
    ...(cfg.verticalCommissions || {}),
  };
  const rate = verticalMap[capRule.id];
  return Number.isFinite(Number(rate)) ? Number(rate) : null;
}

export function calculateCappedCommissionUsd({
  grossAmountUsd = 0,
  planId = "CATALOG_FREE",
  categoryId = "LIVE_AUCTION",
  countryCode = "GT",
  countryFallbackRatePercent = 8,
}) {
  const gross = Math.max(0, Number(grossAmountUsd) || 0);
  const plan = getSubscriptionPlan(planId);
  const capRule = getCategoryFeeCap(categoryId);

  const countryVerticalRate = capRule.usesCountryVerticalRate
    ? getCountryVerticalCommissionPercent(countryCode, capRule.id)
    : null;

  const baseRate =
    countryVerticalRate !== null
      ? countryVerticalRate
      : Number(plan.commissionRatePercent ?? countryFallbackRatePercent);

  // En verticales inmobiliarias y automotrices aplica el porcentaje de mercado del país
  const discountPercent = capRule.usesCountryVerticalRate
    ? 0
    : Number(plan.commissionDiscountPercent) || 0;

  const effectiveRatePercent = Number(
    (baseRate * (1 - discountPercent / 100)).toFixed(2)
  );
  const rawCommission = (gross * baseRate) / 100;
  const discountedCommission = rawCommission * (1 - discountPercent / 100);

  if (gross === 0) {
    return {
      planId: plan.id,
      categoryId: capRule.id,
      feeModel: capRule.feeModel,
      usesCountryVerticalRate: Boolean(capRule.usesCountryVerticalRate),
      baseRatePercent: baseRate,
      commissionDiscountPercent: discountPercent,
      effectiveRatePercent,
      minFeeUsd: capRule.minFeeUsd,
      capFeeUsd: capRule.capFeeUsd,
      cappedApplied: false,
      minApplied: false,
      commissionUsd: 0,
      depositSplit: capRule.depositSplit,
    };
  }

  let finalCommission = discountedCommission;
  let minApplied = false;
  let cappedApplied = false;

  if (finalCommission < capRule.minFeeUsd) {
    finalCommission = capRule.minFeeUsd;
    minApplied = true;
  }

  if (finalCommission > capRule.capFeeUsd) {
    finalCommission = capRule.capFeeUsd;
    cappedApplied = true;
  }

  return {
    planId: plan.id,
    categoryId: capRule.id,
    feeModel: capRule.feeModel,
    usesCountryVerticalRate: Boolean(capRule.usesCountryVerticalRate),
    baseRatePercent: baseRate,
    commissionDiscountPercent: discountPercent,
    effectiveRatePercent,
    minFeeUsd: capRule.minFeeUsd,
    capFeeUsd: capRule.capFeeUsd,
    minApplied,
    cappedApplied,
    commissionUsd: Number(finalCommission.toFixed(2)),
    depositSplit: capRule.depositSplit,
  };
}

export function buildCreatorClauses({ countryCode = "GT" } = {}) {
  const cfg = getLegalConfig(countryCode);
  const p = CREATOR_AFFILIATE_POLICY;

  return {
    version: p.contractVersion,
    countryCode: cfg.countryCode,
    countryName: cfg.countryName,
    policy: p,
    clauses: [
      {
        id: "CREATOR_RECURRING_6_MONTHS",
        title: `Comisiones recurrentes limitadas a ${p.maxRecurringSubscriptionMonths} meses`,
        text: `Las comisiones recurrentes por suscripción de vendedores referidos son del ${p.tiers.BRONZE.subCommissionPercent}% (Bronce), ${p.tiers.SILVER.subCommissionPercent}% (Plata) o ${p.tiers.GOLD.subCommissionPercent}% (Oro) y aplican exclusivamente durante los primeros ${p.maxRecurringSubscriptionMonths} meses (6 ciclos mensuales efectivamente pagados). A partir del séptimo (7.º) mes, la suscripción deja de generar comisión recurrente.`,
      },
      {
        id: "CREATOR_GMV_AND_MATURITY",
        title: `Comisión por ventas entregadas y maduración de ${p.maturityDays} días`,
        text: `Las ventas entregadas (DELIVERED) generan ${p.tiers.BRONZE.gmvCommissionPercent}% a ${p.tiers.GOLD.gmvCommissionPercent}% según rango. Toda comisión permanece en maduración por ${p.maturityDays} días para prevención de reembolsos o contracargos; en caso de disputa o reversión, la comisión queda anulada.`,
      },
      {
        id: "CREATOR_ANTI_FRAUD_DISCLOSURE",
        title: "Prohibición de auto-referidos y transparencia publicitaria",
        text: `Queda estrictamente prohibido el uso de bots, spam, tráfico incentivado fraudulento o auto-referidos. El creador se obliga a divulgar su vínculo comercial usando ${p.requiredDisclosureTags.join(" o ")}.`,
      },
      {
        id: "CREATOR_JURISDICTION",
        title: `Cumplimiento fiscal y local (${cfg.countryName})`,
        text: `El creador actúa como aliado comercial independiente y es responsable de sus obligaciones fiscales locales en ${cfg.countryName}. ${cfg.consumerNotice}`,
      },
    ],
  };
}

export function buildTransactionClauses({
  countryCode = "GT",
  role = "BUYER",
  operationType = "AUCTION_PURCHASE",
  planId = "CATALOG_FREE",
  categoryId = "LIVE_AUCTION",
  grossAmountUsd = 0,
  shippingUsd = 0,
}) {
  const cfg = getLegalConfig(countryCode);
  const plan = getSubscriptionPlan(planId);
  const capRule = getCategoryFeeCap(categoryId);
  const gatewayRule = getGatewayFeeRule(cfg.countryCode);

  const gross = Math.max(0, Number(grossAmountUsd) || 0);
  const shipping = Math.max(0, Number(shippingUsd) || 0);
  const totalChargedUsd = Number((gross + shipping).toFixed(2));

  const feeCalc = calculateCappedCommissionUsd({
    grossAmountUsd: gross,
    planId: plan.id,
    categoryId: capRule.id,
    countryCode: cfg.countryCode,
    countryFallbackRatePercent: cfg.platformCommissionPercent,
  });

  // Impuesto de ley aplicado sobre la comisión de intermediación de SubastaLatam
  const estimatedTaxOnCommissionUsd = Number(
    ((feeCalc.commissionUsd * cfg.taxRatePercent) / 100).toFixed(2)
  );

  // Cargo de pasarela PayPal / Tarjeta separado de la comisión neta de SubastaLatam
  const estimatedGatewayFeeUsd =
    totalChargedUsd > 0
      ? Number(
          (
            (totalChargedUsd * gatewayRule.ratePercent) / 100 +
            gatewayRule.fixedFeeUsd
          ).toFixed(2)
        )
      : 0;

  const totalDeductionsUsd = Number(
    (
      feeCalc.commissionUsd +
      estimatedTaxOnCommissionUsd +
      estimatedGatewayFeeUsd
    ).toFixed(2)
  );
  const estimatedSellerNetUsd = Number(
    Math.max(0, gross - totalDeductionsUsd).toFixed(2)
  );

  const split = capRule.depositSplit || cfg.realEstateDepositSplit;
  const isDeposit = operationType === "DEPOSIT_RESERVATION";
  const penaltySummary = isDeposit
    ? `Si el comprador incumple el saldo tras ${cfg.graceHoursForBalance}h sin causa imputable al vendedor, el enganche se liquida bajo arras/penalidad: ${split.platformFeePercent}% SubastaLatam, ${split.sellerCompensationPercent}% vendedor y ${split.disputeReservePercent}% reserva de disputa. Si incumple el vendedor, reembolso íntegro al comprador.`
    : `Incumplimiento, fraude o contracargo improcedente habilita retención preventiva, suspensión de cuenta, débito compensatorio y uso de prueba SHA-256 + tracking HMAC. Tope vigente en ${capRule.label}: $${capRule.capFeeUsd} USD (mínimo $${capRule.minFeeUsd} USD).`;

  const sellerScope = plan.allowsLive
    ? "Publicar hasta 50 lotes, transmitir SubastaLatam Live en video/audio, recibir saldo neto tras DELIVERED y gestionar cuentas de cobro verificadas."
    : "Publicar hasta 10 lotes en catálogo y subastas programadas (sin transmisión Live), recibir saldo neto tras DELIVERED y gestionar cuentas de cobro verificadas.";

  const accessScopeByRole = {
    BUYER:
      "Pujar, pagar con PayPal/tarjeta bajo custodia Escrow, descargar certificado SHA-256 y rastrear envío.",
    SELLER: sellerScope,
    CREATOR: `Promocionar SubastaLatam con código de referido oficial y recibir comisiones de 10% a 15% en suscripciones de vendedores durante los primeros ${CREATOR_AFFILIATE_POLICY.maxRecurringSubscriptionMonths} meses + 1.0% a 1.5% en compras entregadas.`,
    LOGISTICS_PROVIDER:
      "Recibir despachos asignados, firmar webhooks HMAC y cobrar tarifa tras DELIVERED.",
    ADMIN:
      "Aprobar expedientes, auditar disputas, revocar claves courier y liberar retenciones.",
  };

  const commissionClauseText = feeCalc.usesCountryVerticalRate
    ? `Para ${capRule.label} en ${cfg.countryName}, la comisión de intermediación de SubastaLatam es del ${feeCalc.effectiveRatePercent}% según mercado local ($${feeCalc.commissionUsd} USD; rango $${capRule.minFeeUsd}–$${capRule.capFeeUsd} USD), más ${cfg.taxLabel} de ley (${cfg.taxRatePercent}% = $${estimatedTaxOnCommissionUsd} USD) calculado exclusivamente sobre la comisión de servicio.`
    : `Suscripción mensual referencial: $${plan.monthlyFeeUsd} USD. Comisión neta de SubastaLatam: ${feeCalc.effectiveRatePercent}% ($${feeCalc.commissionUsd} USD; rango $${capRule.minFeeUsd}–$${capRule.capFeeUsd} USD), más ${cfg.taxLabel} de ley (${cfg.taxRatePercent}% = $${estimatedTaxOnCommissionUsd} USD) sobre la comisión de servicio. ${
        plan.allowsLive
          ? "Incluye transmisión en SubastaLatam Live."
          : "No incluye transmisión en vivo (requiere plan Subastador Live Pro)."
      }`;

  const baseClauses = [
    {
      id: "MANDATE_INTERMEDIATION",
      title: "Mandato de intermediación y no responsabilidad por vicios ocultos",
      text: "SubastaLatam actúa como plataforma tecnológica de intermediación; no es propietario del bien salvo indicación expresa ni garantiza títulos registrales sin revisión notarial.",
    },
    {
      id: "PLAN_AND_CAP_RULES",
      title: feeCalc.usesCountryVerticalRate
        ? `Comisión de mercado (${cfg.countryName}) e impuestos en ${capRule.label}`
        : `Plan ${plan.label} y tope en ${capRule.label}`,
      text: commissionClauseText,
    },
    {
      id: "LOCAL_TAXES_RESPONSIBILITY",
      title: `Impuestos de ley (${cfg.taxLabel} · ${cfg.countryName})`,
      text: `El ${cfg.taxLabel} (${cfg.taxRatePercent}%) se aplica sobre la comisión de intermediación de SubastaLatam. Los impuestos propios de la compraventa, arrendamiento, escrituración o traspaso registral del bien corresponden a comprador y/o vendedor conforme a la legislación vigente en ${cfg.countryName}.`,
    },
    {
      id: "PAYMENT_GATEWAY_PASSTHROUGH",
      title: "Cargo de pasarela de pago (PayPal / Tarjeta) independiente",
      text: `Las tarifas cobradas por el procesador de pagos (${gatewayRule.provider}: ${gatewayRule.ratePercent}% + $${gatewayRule.fixedFeeUsd.toFixed(
        2
      )} USD por transacción; estimado $${estimatedGatewayFeeUsd.toFixed(
        2
      )} USD en esta operación) son independientes de la comisión neta de SubastaLatam y se descuentan en la liquidación para preservar el margen de intermediación.`,
    },
    {
      id: "ESCROW_RELEASE",
      title: "Retención hasta entrega verificada",
      text: "Los fondos de venta y tarifa de transporte permanecen retenidos en custodia (Escrow) hasta confirmar DELIVERED y vencer la ventana de disputa.",
    },
    {
      id: "PENALTIES_CHARGEBACKS",
      title: "Penalizaciones, enganche y contracargos",
      text: penaltySummary,
    },
    {
      id: "JURISDICTION_NOTICE",
      title: `Cumplimiento local (${cfg.countryName})`,
      text: cfg.consumerNotice,
    },
  ];

  if (role === "CREATOR" || operationType === "CREATOR_ENROLLMENT") {
    baseClauses.unshift(
      ...buildCreatorClauses({ countryCode: cfg.countryCode }).clauses
    );
  }

  return {
    version: "2026.12-latam-v5",
    countryCode: cfg.countryCode,
    countryName: cfg.countryName,
    role,
    operationType,
    subscriptionPlan: plan,
    categoryFeeRule: capRule,
    accessScope: accessScopeByRole[role] || accessScopeByRole.BUYER,
    financialBreakdownUsd: {
      grossAmountUsd: gross,
      shippingUsd: shipping,
      subscriptionMonthlyUsd: plan.monthlyFeeUsd,
      baseCommissionPercent: feeCalc.baseRatePercent,
      commissionDiscountPercent: feeCalc.commissionDiscountPercent,
      platformCommissionPercent: feeCalc.effectiveRatePercent,
      platformCommissionUsd: feeCalc.commissionUsd,
      gatewayProvider: gatewayRule.provider,
      gatewayFeePercent: gatewayRule.ratePercent,
      gatewayFixedFeeUsd: gatewayRule.fixedFeeUsd,
      estimatedGatewayFeeUsd,
      totalDeductionsUsd,
      estimatedSellerNetUsd,
      minFeeUsd: capRule.minFeeUsd,
      capFeeUsd: capRule.capFeeUsd,
      minApplied: feeCalc.minApplied,
      cappedApplied: feeCalc.cappedApplied,
      taxLabel: cfg.taxLabel,
      taxRatePercent: cfg.taxRatePercent,
      estimatedTaxOnCommissionUsd,
      estimatedTaxUsd: estimatedTaxOnCommissionUsd,
    },
    clauses: baseClauses,
  };
}
