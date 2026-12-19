import React, { useEffect, useMemo, useState } from "react";
import {
  Trophy,
  X,
  Printer,
  PackageCheck,
  ShieldCheck,
  Copy,
  Check,
  AlertTriangle,
  Wallet,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { buildTransactionClauses } from "../data/legalClausesByCountry";

export default function LiveWonModal({
  open,
  onClose,
  item,
  winnerLabel = "Ganador confirmado",
  captureId = "",
  chargeStatus = "", // "PAID" | "PROCESSING" | "FAILED" | "PREVIEW"
  formattedAmount = "",
  formattedShipping = "",
  formattedTotal = "",
  countryCode = "GT",
  planId = "CATALOG_FREE",
  categoryId = "LIVE_AUCTION",
  operationType = "AUCTION_PURCHASE",
  grossAmountUsd = 0,
  shippingUsd = 0,
  proofHash = "",
  consentHash = "",
  settledAt = "",
  onPrintReceipt,
  onGoToPurchases,
  onRetryCheckout,
}) {
  const [copiedField, setCopiedField] = useState("");
  const [showLegalDetails, setShowLegalDetails] = useState(false);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(e) {
      if (e.key === "Escape") onClose?.();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setCopiedField("");
      setShowLegalDetails(false);
    }
  }, [open]);

  const resolvedStatus = useMemo(() => {
    if (chargeStatus) return String(chargeStatus).toUpperCase();
    if (!captureId) return "PROCESSING";
    if (captureId === "PREVIEW-LOCAL") return "PREVIEW";
    return "PAID";
  }, [chargeStatus, captureId]);

  const legalPack = useMemo(
    () =>
      buildTransactionClauses({
        countryCode,
        role: "BUYER",
        operationType,
        planId,
        categoryId,
        grossAmountUsd,
        shippingUsd,
      }),
    [countryCode, operationType, planId, categoryId, grossAmountUsd, shippingUsd]
  );

  async function handleCopy(label, value) {
    if (!value) return;
    try {
      await navigator.clipboard?.writeText(String(value));
      setCopiedField(label);
      setTimeout(() => setCopiedField(""), 1800);
    } catch {
      // Sin permiso de portapapeles
    }
  }

  if (!open || !item) return null;

  const statusMeta = {
    PAID: {
      badge: "Cobro automático aprobado",
      color: "#34d399",
      bg: "rgba(16, 185, 129, 0.16)",
      isFailed: false,
    },
    PROCESSING: {
      badge: "Cobro en proceso",
      color: "#facc15",
      bg: "rgba(250, 204, 21, 0.16)",
      isFailed: false,
    },
    PREVIEW: {
      badge: "Vista previa local (sin cobro real)",
      color: "#93c5fd",
      bg: "rgba(59, 130, 246, 0.16)",
      isFailed: false,
    },
    FAILED: {
      badge: "Cobro automático rechazado · Requiere pago manual",
      color: "#fda4af",
      bg: "rgba(244, 63, 94, 0.18)",
      isFailed: true,
    },
  }[resolvedStatus] || {
    badge: "Cobro en proceso",
    color: "#facc15",
    bg: "rgba(250, 204, 21, 0.16)",
    isFailed: false,
  };

  const fb = legalPack.financialBreakdownUsd;
  const displayTime =
    settledAt || new Date().toLocaleString("es-419", { dateStyle: "short", timeStyle: "short" });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="live-won-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.78)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 50,
        padding: 16,
      }}
    >
      <div
        className="sl-panel sl-stack"
        style={{
          maxWidth: 480,
          width: "100%",
          maxHeight: "90vh",
          overflowY: "auto",
          background: "#111827",
          color: "#ffffff",
          border: "1px solid rgba(255,255,255,0.16)",
          gap: 14,
          position: "relative",
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          style={{
            position: "absolute",
            top: 12,
            right: 12,
            background: "rgba(255,255,255,0.1)",
            color: "#ffffff",
            border: "none",
            borderRadius: 999,
            width: 30,
            height: 30,
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <X size={16} />
        </button>

        <div style={{ display: "grid", placeItems: "center", paddingTop: 6 }}>
          <div
            style={{
              width: 70,
              height: 70,
              borderRadius: 999,
              background: statusMeta.bg,
              display: "grid",
              placeItems: "center",
              color: statusMeta.color,
            }}
          >
            {statusMeta.isFailed ? <AlertTriangle size={34} /> : <Trophy size={34} />}
          </div>
        </div>

        <div style={{ textAlign: "center" }}>
          <span
            style={{
              display: "inline-block",
              padding: "4px 10px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 700,
              background: statusMeta.bg,
              color: statusMeta.color,
              marginBottom: 8,
            }}
          >
            {statusMeta.badge}
          </span>
          <h2
            id="live-won-modal-title"
            style={{ margin: 0, fontSize: 23, fontWeight: 900 }}
          >
            ¡Subasta ganada!
          </h2>
          <p style={{ margin: "6px 0 0", fontSize: 13, color: "#cbd5e1" }}>
            Ganador: <strong>{winnerLabel}</strong> · {displayTime}
          </p>
        </div>

        <div
          style={{
            padding: 12,
            borderRadius: 12,
            background: "rgba(255,255,255,0.06)",
            fontSize: 12,
            lineHeight: 1.55,
          }}
        >
          <div>
            <strong>Código:</strong> {item.itemCode || item.id} ·{" "}
            <strong>Categoría:</strong> {item.category}
          </div>
          <div>
            <strong>Producto:</strong> {item.title}
          </div>
          {item.materialOrSpec && (
            <div style={{ color: "#cbd5e1", marginTop: 2 }}>{item.materialOrSpec}</div>
          )}

          <div
            style={{
              marginTop: 8,
              paddingTop: 8,
              borderTop: "1px solid rgba(255,255,255,0.1)",
              color: "#34d399",
              fontWeight: 800,
            }}
          >
            Ganado por: {formattedAmount || "Monto confirmado"}
            {formattedShipping ? ` + Envío (${formattedShipping})` : ""}
            {formattedTotal && (
              <div style={{ color: "#ffffff", marginTop: 2 }}>
                Total estimado: {formattedTotal}
              </div>
            )}
          </div>

          {captureId && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                color: "#93c5fd",
                marginTop: 8,
              }}
            >
              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                <strong>Captura:</strong> <code>{captureId}</code>
              </span>
              <button
                type="button"
                onClick={() => handleCopy("capture", captureId)}
                style={{
                  background: "rgba(255,255,255,0.1)",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 6,
                  padding: "3px 8px",
                  fontSize: 11,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {copiedField === "capture" ? <Check size={12} /> : <Copy size={12} />}
                {copiedField === "capture" ? "Copiado" : "Copiar"}
              </button>
            </div>
          )}

          {proofHash && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                color: "#a7f3d0",
                marginTop: 6,
                fontSize: 11.5,
              }}
            >
              <span>
                <strong>Prueba SHA-256:</strong>{" "}
                <code>{String(proofHash).slice(0, 18)}...</code>
              </span>
              <button
                type="button"
                onClick={() => handleCopy("proof", proofHash)}
                style={{
                  background: "rgba(255,255,255,0.1)",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 6,
                  padding: "3px 8px",
                  fontSize: 11,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                {copiedField === "proof" ? <Check size={12} /> : <Copy size={12} />}
                {copiedField === "proof" ? "Copiado" : "Copiar"}
              </button>
            </div>
          )}
        </div>

        {/* Garantía de retención (escrow) y resumen legal por país */}
        <div
          style={{
            padding: 10,
            borderRadius: 12,
            background: "rgba(59, 130, 246, 0.1)",
            border: "1px solid rgba(147, 197, 253, 0.25)",
            fontSize: 11.5,
            lineHeight: 1.45,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 700 }}>
              <ShieldCheck size={15} color="#34d399" />
              Fondos retenidos hasta entrega (DELIVERED) · {legalPack.countryName}
            </span>
            <button
              type="button"
              onClick={() => setShowLegalDetails((v) => !v)}
              style={{
                background: "transparent",
                border: "none",
                color: "#93c5fd",
                fontSize: 11,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                cursor: "pointer",
              }}
            >
              Detalle {showLegalDetails ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          </div>

          {showLegalDetails && (
            <div style={{ marginTop: 8, color: "#cbd5e1", display: "grid", gap: 4 }}>
              <div>
                <strong>Versión legal:</strong> {legalPack.version} ·{" "}
                <strong>Plan:</strong> {legalPack.subscriptionPlan.label}
              </div>
              <div>
                <strong>{fb.taxLabel} ref.:</strong> {fb.taxRatePercent}% ·{" "}
                <strong>Comisión ref.:</strong> ${fb.platformCommissionUsd.toFixed(2)} USD (
                {fb.platformCommissionPercent}%)
              </div>
              {consentHash && (
                <div>
                  <strong>Consentimiento SHA-256:</strong>{" "}
                  <code>{String(consentHash).slice(0, 18)}...</code>
                </div>
              )}
              <div style={{ color: "#94a3b8" }}>
                {legalPack.clauses.find((c) => c.id === "PENALTIES_CHARGEBACKS")?.text}
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {statusMeta.isFailed && onRetryCheckout && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onRetryCheckout();
              }}
              className="sl-btn sl-btn-primary"
              style={{ width: "100%" }}
            >
              <Wallet size={14} />
              Completar pago ahora con PayPal
            </button>
          )}

          {onPrintReceipt && (
            <button
              type="button"
              onClick={onPrintReceipt}
              className="sl-btn sl-btn-primary"
              style={{ flex: 1, minWidth: 140 }}
            >
              <Printer size={14} />
              Recibo / Etiqueta POS
            </button>
          )}

          {onGoToPurchases && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onGoToPurchases();
              }}
              className="sl-btn sl-btn-accent"
              style={{ flex: 1, minWidth: 140 }}
            >
              <PackageCheck size={14} />
              Ver tracking
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="sl-btn sl-btn-ghost-white"
            style={{ width: "100%" }}
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
