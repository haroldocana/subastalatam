import React, { useState } from "react";
import { Truck, CheckCircle2, AlertCircle } from "lucide-react";

const DISPATCH_STEPS = [
  { code: "LABEL_CREATED", label: "Etiqueta" },
  { code: "PICKED_UP", label: "Recolectado" },
  { code: "IN_TRANSIT", label: "En tránsito" },
  { code: "OUT_FOR_DELIVERY", label: "En reparto" },
  { code: "DELIVERED", label: "Entregado" },
];

export default function SellerDispatchCard({
  label,
  token,
  apiBase = "",
  isSellerView = false,
  onUpdated,
}) {
  const isDualLeg =
    String(label?.shipping_mode || "LOCAL").toUpperCase() === "US_TO_GT";

  const [trackingNumber, setTrackingNumber] = useState(
    label?.tracking_number || ""
  );
  const [carrierName, setCarrierName] = useState(
    label?.carrier_name || "Courier Estándar Guatemala"
  );
  const [usCarrier, setUsCarrier] = useState(label?.us_carrier_code || "USPS");
  const [usTracking, setUsTracking] = useState(label?.us_tracking_number || "");
  const [locationText, setLocationText] = useState(
    label?.last_tracking_location || label?.shipping_city_region || "GT"
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  const currentStatus = String(
    label?.tracking_status || "LABEL_CREATED"
  ).toUpperCase();
  const currentIdx = Math.max(
    0,
    DISPATCH_STEPS.findIndex((s) => s.code === currentStatus)
  );

  async function patchTracking({ eventCode, note }) {
    setLoading(true);
    setErrorMsg("");
    setSuccessMsg("");

    try {
      const cleanTracking = (
        trackingNumber ||
        label?.tracking_number ||
        ""
      ).trim();
      if (!cleanTracking) {
        throw new Error("Ingresa el número de guía local antes de guardar.");
      }

      const payload = {
        trackingNumber: cleanTracking,
        carrierName: carrierName.trim(),
        eventCode,
        locationText: locationText.trim() || label?.country_code || "GT",
        note,
      };
      if (isDualLeg) {
        payload.usCarrierCode = usCarrier;
        payload.usTrackingNumber = usTracking.trim();
      }

      const res = await fetch(
        `${apiBase}/api/dispatch-labels/${label.id}/tracking`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(payload),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data.error || `Error HTTP ${res.status} al actualizar la guía.`
        );
      }

      setSuccessMsg(`Estado actualizado a ${eventCode}.`);
      if (onUpdated) onUpdated(data.label);
    } catch (err) {
      setErrorMsg(err.message || "No se pudo actualizar la guía.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="sl-panel sl-stack" style={{ gap: 14 }}>
      {/* Encabezado */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          flexWrap: "wrap",
          gap: 10,
        }}
      >
        <div className="sl-stack" style={{ gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span
              className="sl-currency-pill"
              style={{
                background: "#0f172a",
                color: "#ffffff",
                borderColor: "#0f172a",
              }}
            >
              <Truck size={12} />
              {isSellerView
                ? "VISTA VENDEDOR · DESPACHO"
                : "VISTA COMPRADOR · ENTREGA"}
            </span>
            <strong style={{ fontSize: 15, color: "#0f172a" }}>
              {label?.listing_title || `Orden #${label?.id}`}
            </strong>
          </div>
          <div className="sl-card-meta" style={{ fontSize: 12 }}>
            Modo:{" "}
            <strong>
              {isDualLeg
                ? "Dual-Leg (EE. UU. → Miami Hub → GT)"
                : `Envío local (${label?.country_code || "GT"})`}
            </strong>{" "}
            · Guía: <code>{label?.tracking_number || "Sin asignar"}</code>
          </div>
        </div>

        <div style={{ textAlign: "right", fontSize: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: "#0f172a" }}>
            {label?.currency_code || "GTQ"}{" "}
            {Number(label?.total_charged_amount || 0).toFixed(2)}
          </div>
          <div style={{ color: "#059669", fontWeight: 600 }}>
            {currentStatus === "DELIVERED"
              ? "DELIVERED · Comisión devengada"
              : "Escrow: HELD_UNTIL_DELIVERED"}
          </div>
        </div>
      </div>

      {/* Barra de etapas con estilos sl-btn */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
          gap: 8,
        }}
      >
        {DISPATCH_STEPS.map((step, idx) => {
          const isCurrent = step.code === currentStatus;
          const isDone = idx < currentIdx;
          const canClick = isSellerView && !loading && !isCurrent;

          let btnClass = "sl-btn sl-btn-light";
          let customStyle = {
            width: "100%",
            justifyContent: "center",
            padding: "8px 10px",
            fontSize: 12,
          };

          if (isCurrent) {
            btnClass = "sl-btn sl-btn-primary";
          } else if (isDone) {
            customStyle = {
              ...customStyle,
              background: "#ecfdf5",
              borderColor: "#86efac",
              color: "#065f46",
            };
          } else if (!canClick) {
            customStyle = {
              ...customStyle,
              opacity: 0.6,
              cursor: "not-allowed",
            };
          }

          return (
            <button
              key={step.code}
              type="button"
              disabled={!canClick}
              onClick={() => patchTracking({ eventCode: step.code })}
              className={btnClass}
              style={customStyle}
            >
              {step.label}
            </button>
          );
        })}
      </div>

      {/* Dirección de envío vs facturación (separadas) */}
      <div
        className="sl-grid-2"
        style={{
          gap: 10,
          background: "var(--surface-soft)",
          border: "1px solid var(--line)",
          borderRadius: 12,
          padding: 12,
          fontSize: 12,
        }}
      >
        <div>
          <strong style={{ color: "#0f172a" }}>Envío:</strong>{" "}
          {label?.shipping_address || "No registrada"} (
          {label?.destination_country_code || label?.country_code || "GT"})
        </div>
        <div>
          <strong style={{ color: "#0f172a" }}>Facturación:</strong>{" "}
          {label?.billing_full_name || label?.winner_full_name || "N/D"} · NIT:{" "}
          {label?.billing_tax_id || "CF"} ·{" "}
          {label?.billing_address || label?.shipping_address || "N/D"}
        </div>
      </div>

      {/* Formulario condicional: SOLO mostrar US carrier si es US_TO_GT */}
      {isSellerView && (
        <div
          className="sl-stack"
          style={{
            gap: 10,
            paddingTop: 10,
            borderTop: "1px solid var(--line)",
          }}
        >
          {isDualLeg ? (
            <div className="sl-grid-3" style={{ gap: 8 }}>
              <select
                value={usCarrier}
                onChange={(e) => setUsCarrier(e.target.value)}
                className="sl-select"
              >
                <option value="USPS">USPS</option>
                <option value="FEDEX">FedEx</option>
                <option value="DHL">DHL</option>
              </select>
              <input
                type="text"
                value={usTracking}
                onChange={(e) => setUsTracking(e.target.value)}
                placeholder="Guía tramo 1 (EE. UU. → Miami)"
                className="sl-input"
              />
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="Guía tramo 2 (Courier GT)"
                className="sl-input"
              />
            </div>
          ) : (
            <div className="sl-grid-3" style={{ gap: 8 }}>
              <input
                type="text"
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
                placeholder="Transportista local GT"
                className="sl-input"
              />
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="Número de guía local"
                className="sl-input"
              />
              <input
                type="text"
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="Ubicación actual"
                className="sl-input"
              />
            </div>
          )}

          <div>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                patchTracking({
                  eventCode: currentStatus || "LABEL_CREATED",
                  note: isDualLeg
                    ? `Guía US (${usCarrier}: ${usTracking || "N/D"}) y guía GT (${trackingNumber}) actualizadas.`
                    : undefined,
                })
              }
              className="sl-btn sl-btn-dark"
            >
              {loading ? "Guardando..." : "Guardar guía"}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          className="sl-panel"
          style={{
            padding: 10,
            background: "#fff1f2",
            borderColor: "#fecdd3",
            color: "#9f1239",
            fontSize: 12,
          }}
        >
          <AlertCircle size={14} style={{ display: "inline", marginRight: 6 }} />
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div
          className="sl-panel"
          style={{
            padding: 10,
            background: "#ecfdf5",
            borderColor: "#86efac",
            color: "#065f46",
            fontSize: 12,
          }}
        >
          <CheckCircle2 size={14} style={{ display: "inline", marginRight: 6 }} />
          {successMsg}
        </div>
      )}
    </div>
  );
}
