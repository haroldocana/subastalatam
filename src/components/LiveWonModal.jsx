import React, { useEffect, useMemo, useState } from "react";
import {
  Trophy,
  Crown,
  X,
  Printer,
  Usb,
  PackageCheck,
  ShieldCheck,
  Copy,
  Check,
  AlertTriangle,
  Wallet,
  CreditCard,
  ChevronDown,
  ChevronUp,
  Sparkles,
} from "lucide-react";
import { buildTransactionClauses } from "../data/legalClausesByCountry";

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatSettledTimestamp(settledAt) {
  if (!settledAt) return new Date().toLocaleString();
  const parsed = new Date(settledAt);
  if (Number.isNaN(parsed.getTime())) return String(settledAt);
  return parsed.toLocaleString();
}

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
  paymentMethodLabel = "PayPal / Visa / Mastercard (Precobro)",
  carrierName = "",
  trackingNumber = "",
  committedEta = "",
  unpaidStrikesCount = 0,
  onPrintReceipt,
  onGoToPurchases,
  onRetryCheckout,
}) {
  const [copiedField, setCopiedField] = useState("");
  const [showLegalDetails, setShowLegalDetails] = useState(false);
  const [posPrintStatus, setPosPrintStatus] = useState("");
  const [printingUsb, setPrintingUsb] = useState(false);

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
      setPosPrintStatus("");
      setPrintingUsb(false);
    }
  }, [open]);

  const resolvedStatus = useMemo(() => {
    if (chargeStatus) return String(chargeStatus).toUpperCase();
    if (!captureId) return "PROCESSING";
    if (captureId === "PREVIEW-LOCAL") return "PREVIEW";
    return "PAID";
  }, [chargeStatus, captureId]);

  const legalPack = useMemo(() => {
    try {
      return buildTransactionClauses({
        countryCode,
        role: "BUYER",
        operationType,
        planId,
        categoryId,
        grossAmountUsd,
        shippingUsd,
      });
    } catch {
      return null;
    }
  }, [
    countryCode,
    operationType,
    planId,
    categoryId,
    grossAmountUsd,
    shippingUsd,
  ]);

  const statusMeta = useMemo(() => {
    switch (resolvedStatus) {
      case "PAID":
        return {
          badge: "PRECOBRO CONFIRMADO · ESCROW ACTIVO",
          title: "¡WINNER! Subasta ganada en vivo",
          subtitle:
            "El precobro automático (Visa / Mastercard / PayPal) fue confirmado y tu compra quedó protegida con video prueba.",
          border: "rgba(250, 204, 21, 0.55)",
          badgeBg: "rgba(16, 185, 129, 0.22)",
          badgeColor: "#6ee7b7",
          isFailed: false,
          showCelebration: true,
        };
      case "FAILED":
        return {
          badge: "PRECOBRO RECHAZADO · RIESGO UNPAID",
          title: "Pago pendiente de confirmación",
          subtitle:
            "El precobro automático no pudo completarse. Reintenta el pago para evitar un registro Unpaid (más de 2 unpaid generan sanción automática y bloqueo del vendedor).",
          border: "rgba(248, 113, 113, 0.65)",
          badgeBg: "rgba(239, 68, 68, 0.24)",
          badgeColor: "#fca5a5",
          isFailed: true,
          showCelebration: false,
        };
      case "PREVIEW":
        return {
          badge: "MODO DEMO / PREVISUALIZACIÓN LIVE",
          title: "¡WINNER! Adjudicación registrada",
          subtitle:
            "Vista previa del comprobante ganador. En producción el precobro con PayPal / Visa / Mastercard y la guía courier se confirman en tiempo real.",
          border: "rgba(251, 191, 36, 0.5)",
          badgeBg: "rgba(245, 158, 11, 0.24)",
          badgeColor: "#fde68a",
          isFailed: false,
          showCelebration: true,
        };
      default:
        return {
          badge: "PROCESANDO PRECOBRO AUTOMÁTICO",
          title: "¡WINNER! Adjudicado en vivo",
          subtitle:
            "Estamos finalizando la captura del precobro (PayPal / Visa / Mastercard) y sellando la prueba de video SHA-256.",
          border: "rgba(96, 165, 250, 0.55)",
          badgeBg: "rgba(59, 130, 246, 0.24)",
          badgeColor: "#93c5fd",
          isFailed: false,
          showCelebration: true,
        };
    }
  }, [resolvedStatus]);

  const supportsWebSerial =
    typeof navigator !== "undefined" && "serial" in navigator;

  if (!open || !item) return null;

  const formattedDate = formatSettledTimestamp(settledAt);
  const displayTotal =
    formattedTotal ||
    (formattedAmount && formattedShipping
      ? `${formattedAmount} + ${formattedShipping}`
      : formattedAmount || "$0.00");

  async function handleCopy(field, value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(String(value));
      setCopiedField(field);
      setTimeout(() => {
        setCopiedField((prev) => (prev === field ? "" : prev));
      }, 2200);
    } catch {
      setPosPrintStatus("No se pudo copiar al portapapeles en este navegador.");
    }
  }

  function handlePrintThermal80mm() {
    setPosPrintStatus("");
    const receiptHtml = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <title>Ticket POS Winner — SubastaLatam</title>
    <style>
      @page { size: 80mm auto; margin: 4mm; }
      body {
        width: 72mm;
        margin: 0 auto;
        padding: 4px 0;
        font-family: "Courier New", Courier, monospace;
        font-size: 12px;
        line-height: 1.35;
        color: #000;
      }
      .center { text-align: center; }
      .bold { font-weight: 700; }
      .big { font-size: 16px; font-weight: 900; letter-spacing: 0.5px; }
      .hr { border-top: 1px dashed #000; margin: 8px 0; }
      .row { display: flex; justify-content: space-between; gap: 6px; margin: 3px 0; }
      .small { font-size: 10px; word-break: break-all; }
    </style>
  </head>
  <body>
    <div class="center bold big">SUBASTALATAM LIVE</div>
    <div class="center bold">*** WINNER / GANADOR ***</div>
    <div class="center small">${escapeHtml(formattedDate)} · País: ${escapeHtml(countryCode)}</div>
    <div class="hr"></div>
    <div class="row"><span>Ganador:</span><span class="bold">${escapeHtml(winnerLabel)}</span></div>
    <div class="row"><span>Lote ID:</span><span>#${escapeHtml(item.id || "LIVE")}</span></div>
    <div style="margin:4px 0;"><span class="bold">Producto:</span> ${escapeHtml(item.title || "Artículo en vivo")}</div>
    <div class="hr"></div>
    <div class="row"><span>Puja ganadora:</span><span>${escapeHtml(formattedAmount || "-")}</span></div>
    <div class="row"><span>Envío courier:</span><span>${escapeHtml(formattedShipping || "-")}</span></div>
    <div class="row bold"><span>TOTAL:</span><span>${escapeHtml(displayTotal)}</span></div>
    <div class="hr"></div>
    <div class="small"><span class="bold">Estado:</span> ${escapeHtml(resolvedStatus)}</div>
    <div class="small"><span class="bold">Método:</span> ${escapeHtml(paymentMethodLabel)}</div>
    ${captureId ? `<div class="small"><span class="bold">Captura:</span> ${escapeHtml(captureId)}</div>` : ""}
    ${carrierName ? `<div class="small"><span class="bold">Courier:</span> ${escapeHtml(carrierName)}</div>` : ""}
    ${trackingNumber ? `<div class="small"><span class="bold">Guía:</span> ${escapeHtml(trackingNumber)}</div>` : ""}
    ${committedEta ? `<div class="small"><span class="bold">ETA:</span> ${escapeHtml(committedEta)}</div>` : ""}
    ${proofHash ? `<div class="small"><span class="bold">SHA-256 Video:</span> ${escapeHtml(proofHash.slice(0, 32))}...</div>` : ""}
    ${consentHash ? `<div class="small"><span class="bold">Consentimiento:</span> ${escapeHtml(consentHash.slice(0, 24))}...</div>` : ""}
    <div class="hr"></div>
    <div class="center small">Pago protegido con Escrow y prueba de video en vivo.</div>
    <div class="center bold" style="margin-top:6px;">¡GRACIAS POR PARTICIPAR!</div>
  </body>
</html>`;

    const popup = window.open(
      "",
      "subastalatam_pos_receipt",
      "width=360,height=640,menubar=no,toolbar=no,status=no"
    );

    if (popup) {
      popup.document.open();
      popup.document.write(receiptHtml);
      popup.document.close();
      popup.focus();
      setTimeout(() => {
        try {
          popup.print();
        } catch {
          // El usuario puede imprimir manualmente desde la ventana
        }
      }, 250);
      setPosPrintStatus("Ticket POS 80mm enviado a la cola de impresión.");
      return;
    }

    if (onPrintReceipt) {
      onPrintReceipt();
      setPosPrintStatus("Impresión iniciada desde la vista principal.");
    } else {
      window.print();
    }
  }

  async function handlePrintEscPosUsb() {
    if (!supportsWebSerial) {
      setPosPrintStatus(
        "Impresión directa USB ESC/POS requiere Chrome o Edge en escritorio. Usa el botón 'Ticket POS 80mm'."
      );
      return;
    }

    setPrintingUsb(true);
    setPosPrintStatus("");
    let port = null;
    try {
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 9600 });

      const lines = [
        "\x1B\x40", // Initialize ESC/POS
        "\x1B\x61\x01", // Center
        "\x1B\x45\x01", // Bold ON
        "SUBASTALATAM LIVE\n",
        "*** WINNER / GANADOR ***\n",
        "\x1B\x45\x00", // Bold OFF
        `${formattedDate} (${countryCode})\n`,
        "--------------------------------\n",
        "\x1B\x61\x00", // Left
        `Ganador: ${winnerLabel}\n`,
        `Lote: #${item.id || "LIVE"}\n`,
        `Item: ${(item.title || "Subasta").slice(0, 32)}\n`,
        "--------------------------------\n",
        `Puja:   ${formattedAmount || "-"}\n`,
        `Envio:  ${formattedShipping || "-"}\n`,
        `TOTAL:  ${displayTotal}\n`,
        `Estado: ${resolvedStatus}\n`,
        `Pago:   ${paymentMethodLabel.slice(0, 28)}\n`,
        captureId ? `Ref:    ${captureId}\n` : "",
        trackingNumber ? `Guia:   ${trackingNumber}\n` : "",
        proofHash ? `SHA256: ${proofHash.slice(0, 24)}...\n` : "",
        "--------------------------------\n",
        "\x1B\x61\x01",
        "Escrow + Video Prueba Activo\n",
        "GRACIAS POR SU COMPRA\n\n\n\n",
        "\x1D\x56\x41\x10", // Partial cut
      ]
        .filter(Boolean)
        .join("");

      const encoder = new TextEncoder();
      const writer = port.writable.getWriter();
      await writer.write(encoder.encode(lines));
      writer.releaseLock();
      setPosPrintStatus("Ticket enviado correctamente a la impresora POS USB.");
    } catch (err) {
      if (err?.name !== "NotFoundError") {
        setPosPrintStatus(
          `No se pudo imprimir por POS USB: ${err?.message || "verifica la conexión"}`
        );
      }
    } finally {
      if (port) {
        try {
          await port.close();
        } catch {
          // ignore close error
        }
      }
      setPrintingUsb(false);
    }
  }

  const breakdown = legalPack?.financialBreakdownUsd || null;
  const clausesList = Array.isArray(legalPack?.clauses) ? legalPack.clauses : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Subasta ganada en vivo"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(2, 6, 23, 0.8)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 60,
        padding: 16,
        overflowY: "auto",
      }}
    >
      <style>{`
        @keyframes slWonBalloonFloat {
          0%, 100% { transform: translateY(0px) rotate(-3deg); }
          50% { transform: translateY(-9px) rotate(4deg); }
        }
        @keyframes slWonCrownPulse {
          0%, 100% { transform: scale(1); filter: drop-shadow(0 0 8px rgba(250,204,21,0.55)); }
          50% { transform: scale(1.1); filter: drop-shadow(0 0 18px rgba(250,204,21,0.95)); }
        }
        .sl-won-balloon {
          display: inline-block;
          animation: slWonBalloonFloat 2.4s ease-in-out infinite;
        }
        .sl-won-balloon-delay {
          display: inline-block;
          animation: slWonBalloonFloat 2.8s ease-in-out 0.45s infinite;
        }
        .sl-won-crown {
          display: inline-flex;
          animation: slWonCrownPulse 2s ease-in-out infinite;
        }
      `}</style>

      <div
        className="sl-panel sl-stack"
        style={{
          maxWidth: 500,
          width: "100%",
          maxHeight: "92vh",
          overflowY: "auto",
          background:
            "linear-gradient(165deg, #0f172a 0%, #111827 55%, #1e1b4b 100%)",
          color: "#ffffff",
          border: `1.5px solid ${statusMeta.border}`,
          boxShadow: "0 24px 64px rgba(0, 0, 0, 0.55)",
          gap: 14,
          position: "relative",
          padding: 20,
          borderRadius: 18,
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
            background: "rgba(255,255,255,0.12)",
            color: "#ffffff",
            border: "none",
            borderRadius: 999,
            width: 32,
            height: 32,
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <X size={16} />
        </button>

        {/* Banner WINNER con coronas y globos */}
        {statusMeta.showCelebration ? (
          <div
            style={{
              textAlign: "center",
              padding: "14px 12px 10px",
              borderRadius: 14,
              background:
                "radial-gradient(circle at top, rgba(250,204,21,0.22), rgba(244,63,94,0.12) 60%, rgba(15,23,42,0.2))",
              border: "1px solid rgba(250, 204, 21, 0.35)",
            }}
          >
            <div
              aria-hidden="true"
              style={{
                fontSize: 28,
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                gap: 10,
                marginBottom: 6,
              }}
            >
              <span className="sl-won-balloon">🎈</span>
              <span className="sl-won-crown">
                <Crown size={30} color="#facc15" fill="#facc15" />
              </span>
              <span className="sl-won-balloon-delay">🎉</span>
              <span className="sl-won-crown">
                <Trophy size={28} color="#fde047" />
              </span>
              <span className="sl-won-balloon">🎈</span>
            </div>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 12px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 900,
                letterSpacing: "0.06em",
                background: statusMeta.badgeBg,
                color: statusMeta.badgeColor,
                marginBottom: 6,
              }}
            >
              <Sparkles size={13} />
              {statusMeta.badge}
            </div>
            <h2
              style={{
                margin: "2px 0 4px",
                fontSize: 22,
                fontWeight: 900,
                color: "#fef08a",
                letterSpacing: "-0.02em",
              }}
            >
              {statusMeta.title}
            </h2>
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                color: "rgba(255,255,255,0.84)",
                lineHeight: 1.45,
              }}
            >
              {statusMeta.subtitle}
            </p>
          </div>
        ) : (
          <div
            style={{
              textAlign: "center",
              padding: "14px 12px",
              borderRadius: 14,
              background: "rgba(239, 68, 68, 0.14)",
              border: "1px solid rgba(248, 113, 113, 0.45)",
            }}
          >
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 12px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 900,
                background: statusMeta.badgeBg,
                color: statusMeta.badgeColor,
                marginBottom: 8,
              }}
            >
              <AlertTriangle size={14} />
              {statusMeta.badge}
            </div>
            <h2 style={{ margin: "2px 0 6px", fontSize: 20, fontWeight: 900 }}>
              {statusMeta.title}
            </h2>
            <p
              style={{
                margin: 0,
                fontSize: 12.5,
                color: "rgba(255,255,255,0.88)",
                lineHeight: 1.45,
              }}
            >
              {statusMeta.subtitle}
            </p>
            {unpaidStrikesCount > 0 && (
              <div
                style={{
                  marginTop: 8,
                  fontSize: 12,
                  fontWeight: 800,
                  color: "#fecaca",
                }}
              >
                Strikes Unpaid registrados: {unpaidStrikesCount} / 2 antes de
                sanción automática.
              </div>
            )}
          </div>
        )}

        {/* Resumen del artículo y montos */}
        <div
          style={{
            background: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.12)",
            borderRadius: 14,
            padding: 14,
            display: "grid",
            gap: 8,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div>
              <div
                style={{
                  fontSize: 11,
                  textTransform: "uppercase",
                  color: "rgba(255,255,255,0.65)",
                  fontWeight: 700,
                }}
              >
                Lote #{item.id || "LIVE"} · Ganador: {winnerLabel}
              </div>
              <div style={{ fontSize: 15, fontWeight: 900, marginTop: 2 }}>
                {item.title}
              </div>
            </div>
            {item.image && (
              <img
                src={item.image}
                alt={item.title}
                style={{
                  width: 52,
                  height: 52,
                  borderRadius: 10,
                  objectFit: "cover",
                  border: "1px solid rgba(255,255,255,0.18)",
                  flexShrink: 0,
                }}
              />
            )}
          </div>

          <div
            style={{
              borderTop: "1px dashed rgba(255,255,255,0.18)",
              paddingTop: 8,
              display: "grid",
              gap: 5,
              fontSize: 13,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "rgba(255,255,255,0.75)" }}>
                Puja ganadora
              </span>
              <strong>{formattedAmount || "—"}</strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "rgba(255,255,255,0.75)" }}>
                Envío courier
              </span>
              <strong>{formattedShipping || "—"}</strong>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 15,
                fontWeight: 900,
                color: "#fde047",
                paddingTop: 4,
                borderTop: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <span>Total adjudicado</span>
              <span>{displayTotal}</span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              color: "rgba(255,255,255,0.82)",
              paddingTop: 4,
            }}
          >
            <CreditCard size={14} color="#60a5fa" />
            <span>{paymentMethodLabel}</span>
          </div>

          {(carrierName || trackingNumber || committedEta) && (
            <div
              style={{
                fontSize: 12,
                color: "#cbd5e1",
                background: "rgba(15,23,42,0.55)",
                borderRadius: 10,
                padding: "8px 10px",
                display: "grid",
                gap: 3,
              }}
            >
              {carrierName && (
                <div>
                  <strong>Transportista:</strong> {carrierName}
                </div>
              )}
              {trackingNumber && (
                <div>
                  <strong>Guía / Tracking:</strong> {trackingNumber}
                </div>
              )}
              {committedEta && (
                <div>
                  <strong>Entrega estimada:</strong> {committedEta}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Referencias verificables: Captura PayPal, SHA-256 video prueba, Consentimiento */}
        {(captureId || proofHash || consentHash || settledAt) && (
          <div
            style={{
              background: "rgba(15, 23, 42, 0.65)",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: 12,
              padding: 12,
              display: "grid",
              gap: 8,
              fontSize: 12,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontWeight: 800,
                color: "#93c5fd",
              }}
            >
              <ShieldCheck size={14} />
              Evidencia y trazabilidad de adjudicación
            </div>

            {captureId && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  <span style={{ color: "rgba(255,255,255,0.65)" }}>
                    Captura:{" "}
                  </span>
                  <code style={{ color: "#e2e8f0", background: "rgba(255,255,255,0.1)" }}>
                    {captureId}
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy("capture", captureId)}
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    color: "#fff",
                    border: "none",
                    borderRadius: 8,
                    padding: "4px 8px",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11,
                    flexShrink: 0,
                  }}
                >
                  {copiedField === "capture" ? (
                    <>
                      <Check size={12} color="#6ee7b7" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> Copiar
                    </>
                  )}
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
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  <span style={{ color: "rgba(255,255,255,0.65)" }}>
                    Video SHA-256:{" "}
                  </span>
                  <code style={{ color: "#a7f3d0", background: "rgba(16,185,129,0.15)" }}>
                    {proofHash.slice(0, 20)}...
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy("proof", proofHash)}
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    color: "#fff",
                    border: "none",
                    borderRadius: 8,
                    padding: "4px 8px",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11,
                    flexShrink: 0,
                  }}
                >
                  {copiedField === "proof" ? (
                    <>
                      <Check size={12} color="#6ee7b7" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> Copiar
                    </>
                  )}
                </button>
              </div>
            )}

            {consentHash && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  <span style={{ color: "rgba(255,255,255,0.65)" }}>
                    Consentimiento:{" "}
                  </span>
                  <code style={{ color: "#e2e8f0", background: "rgba(255,255,255,0.1)" }}>
                    {consentHash.slice(0, 18)}...
                  </code>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy("consent", consentHash)}
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    color: "#fff",
                    border: "none",
                    borderRadius: 8,
                    padding: "4px 8px",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    fontSize: 11,
                    flexShrink: 0,
                  }}
                >
                  {copiedField === "consent" ? (
                    <>
                      <Check size={12} color="#6ee7b7" /> Copiado
                    </>
                  ) : (
                    <>
                      <Copy size={12} /> Copiar
                    </>
                  )}
                </button>
              </div>
            )}

            <div style={{ fontSize: 11, color: "rgba(255,255,255,0.6)" }}>
              Sellado: {formattedDate}
            </div>
          </div>
        )}

        {/* Detalle legal y comisiones desplegable */}
        {legalPack && (
          <div
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: 12,
              overflow: "hidden",
            }}
          >
            <button
              type="button"
              onClick={() => setShowLegalDetails((v) => !v)}
              style={{
                width: "100%",
                background: "transparent",
                color: "#e2e8f0",
                border: "none",
                padding: "10px 12px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                cursor: "pointer",
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              <span>
                Detalle legal, comisiones y respaldo ({countryCode})
              </span>
              {showLegalDetails ? (
                <ChevronUp size={15} />
              ) : (
                <ChevronDown size={15} />
              )}
            </button>

            {showLegalDetails && (
              <div
                style={{
                  padding: "0 12px 12px",
                  borderTop: "1px solid rgba(255,255,255,0.1)",
                  fontSize: 12,
                  color: "rgba(255,255,255,0.82)",
                  display: "grid",
                  gap: 6,
                }}
              >
                {breakdown && (
                  <div
                    style={{
                      display: "grid",
                      gap: 4,
                      paddingTop: 8,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                      }}
                    >
                      <span>
                        Comisión plataforma ({breakdown.platformCommissionPercent}
                        %)
                      </span>
                      <strong>
                        USD ${Number(breakdown.platformCommissionUsd || 0).toFixed(2)}
                      </strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                      }}
                    >
                      <span>
                        {breakdown.taxLabel || "Impuesto"} estimado (
                        {breakdown.taxRatePercent || 0}%)
                      </span>
                      <strong>
                        USD ${Number(breakdown.estimatedTaxUsd || 0).toFixed(2)}
                      </strong>
                    </div>
                  </div>
                )}

                {clausesList.length > 0 && (
                  <ul
                    style={{
                      margin: "6px 0 0",
                      paddingLeft: 18,
                      display: "grid",
                      gap: 4,
                      fontSize: 11.5,
                      color: "rgba(255,255,255,0.75)",
                    }}
                  >
                    {clausesList.slice(0, 4).map((clause, idx) => (
                      <li key={clause?.id || idx}>
                        {typeof clause === "string"
                          ? clause
                          : clause?.title
                          ? `${clause.title}: ${clause.body || clause.text || ""}`
                          : clause?.text || ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {posPrintStatus && (
          <div
            style={{
              fontSize: 12,
              padding: "8px 10px",
              borderRadius: 10,
              background: "rgba(59, 130, 246, 0.16)",
              border: "1px solid rgba(96, 165, 250, 0.35)",
              color: "#bfdbfe",
            }}
          >
            {posPrintStatus}
          </div>
        )}

        {/* Acciones principales */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: 8,
            paddingTop: 2,
          }}
        >
          {statusMeta.isFailed && onRetryCheckout && (
            <button
              type="button"
              onClick={onRetryCheckout}
              className="sl-btn"
              style={{
                background: "#ef4444",
                color: "#ffffff",
                border: "none",
                fontWeight: 800,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                gridColumn: "1 / -1",
              }}
            >
              <Wallet size={15} />
              Reintentar precobro (PayPal / Visa / MC)
            </button>
          )}

          <button
            type="button"
            onClick={handlePrintThermal80mm}
            className="sl-btn"
            style={{
              background: "#facc15",
              color: "#0f172a",
              border: "none",
              fontWeight: 900,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <Printer size={15} />
            Ticket POS 80mm
          </button>

          <button
            type="button"
            onClick={handlePrintEscPosUsb}
            disabled={printingUsb}
            className="sl-btn"
            style={{
              background: "rgba(255,255,255,0.12)",
              color: "#ffffff",
              border: "1px solid rgba(255,255,255,0.22)",
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <Usb size={15} />
            {printingUsb ? "Imprimiendo..." : "POS USB directo"}
          </button>

          {onGoToPurchases && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onGoToPurchases();
              }}
              className="sl-btn"
              style={{
                background: "#10b981",
                color: "#052e16",
                border: "none",
                fontWeight: 900,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                gridColumn: "1 / -1",
              }}
            >
              <PackageCheck size={16} />
              Ir a Mis Compras, Tracking y Video Prueba
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
