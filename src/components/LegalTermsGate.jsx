import React, { useMemo, useState } from "react";
import { ShieldAlert, CheckSquare, Lock } from "lucide-react";
import { buildTransactionClauses } from "../data/legalClausesByCountry";

export default function LegalTermsGate({
  countryCode = "GT",
  role = "BUYER",
  operationType = "AUCTION_PURCHASE",
  planId = "CATALOG_FREE",
  categoryId = "LIVE_AUCTION",
  grossAmountUsd = 0,
  shippingUsd = 0,
  accessState = null,
  accepted = false,
  onAcceptedChange,
  onConsentRecorded,
}) {
  const [submitting, setSubmitting] = useState(false);

  const pack = useMemo(
    () =>
      buildTransactionClauses({
        countryCode,
        role,
        operationType,
        planId,
        categoryId,
        grossAmountUsd,
        shippingUsd,
      }),
    [
      countryCode,
      role,
      operationType,
      planId,
      categoryId,
      grossAmountUsd,
      shippingUsd,
    ]
  );

  const roleAllowed = useMemo(() => {
    if (!accessState) return true;
    if (role === "SELLER") return Boolean(accessState.can_sell);
    if (role === "LOGISTICS_PROVIDER") return Boolean(accessState.can_transport);
    return Boolean(accessState.can_buy ?? true);
  }, [accessState, role]);

  async function handleToggle(checked) {
    onAcceptedChange?.(checked);
    if (!checked || !onConsentRecorded) return;
    setSubmitting(true);
    try {
      await onConsentRecorded({
        clauseVersion: pack.version,
        countryCode: pack.countryCode,
        role,
        operationType,
        planId: pack.subscriptionPlan.id,
        categoryId: pack.categoryFeeRule.id,
        acceptedAtUtc: new Date().toISOString(),
        snapshot: pack.financialBreakdownUsd,
      });
    } catch {
      // El componente padre gestiona el registro/fallback
    } finally {
      setSubmitting(false);
    }
  }

  const fb = pack.financialBreakdownUsd;

  return (
    <div className="sl-panel sl-stack" style={{ gap: 12, padding: 16 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <strong
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
          }}
        >
          <ShieldAlert size={16} />
          Cláusulas legales, comisiones e impuestos · {pack.countryName} (
          {pack.version})
        </strong>
        <span className="sl-card-meta">
          Rol: {role} · Plan: {pack.subscriptionPlan.label}
        </span>
      </div>

      {!roleAllowed && (
        <div
          style={{
            padding: 10,
            borderRadius: 10,
            background: "#fffbeb",
            border: "1px solid #f59e0b",
            fontSize: 12,
            display: "flex",
            gap: 8,
            alignItems: "center",
          }}
        >
          <Lock size={15} />
          <span>
            Acceso restringido para este rol hasta aprobación administrativa y
            suscripción activa.
          </span>
        </div>
      )}

      <div style={{ fontSize: 12, color: "var(--muted)" }}>
        <strong>Alcance de acceso:</strong> {pack.accessScope}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          gap: 8,
          fontSize: 12,
        }}
      >
        <div className="sl-card-meta">
          Comisión: <strong>${fb.platformCommissionUsd.toFixed(2)}</strong> (
          {fb.platformCommissionPercent}%)
          {fb.commissionDiscountPercent > 0
            ? ` · -${fb.commissionDiscountPercent}% plan`
            : ""}
          {fb.minApplied ? " · mín" : ""}
          {fb.cappedApplied ? " · tope" : ""}
        </div>
        <div className="sl-card-meta">
          {fb.taxLabel} estimado: <strong>{fb.taxRatePercent}%</strong> ($
          {fb.estimatedTaxUsd.toFixed(2)})
        </div>
        <div className="sl-card-meta">
          Envío base: <strong>${fb.shippingUsd.toFixed(2)}</strong>
        </div>
      </div>

      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, lineHeight: 1.5 }}>
        {pack.clauses.map((c) => (
          <li key={c.id} style={{ marginBottom: 6 }}>
            <strong>{c.title}:</strong> {c.text}
          </li>
        ))}
      </ul>

      <label
        style={{
          display: "flex",
          gap: 8,
          alignItems: "flex-start",
          fontSize: 12.5,
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          checked={Boolean(accepted)}
          disabled={submitting}
          onChange={(e) => handleToggle(e.target.checked)}
          style={{ marginTop: 3 }}
        />
        <span
          style={{
            display: "inline-flex",
            gap: 6,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <CheckSquare size={15} />
          Acepto las cláusulas de compraventa, comisiones, impuestos,
          penalizaciones y retención hasta entrega.
        </span>
      </label>
    </div>
  );
}
