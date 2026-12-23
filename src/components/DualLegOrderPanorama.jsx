import React, { useMemo, useState } from "react";
import {
  Plane,
  Truck,
  PackageCheck,
  ShieldCheck,
  Copy,
  Check,
  RefreshCw,
  MapPin,
  Clock,
  Star,
} from "lucide-react";

const US_STEPS = ["LABEL_CREATED", "PICKED_UP", "IN_TRANSIT", "DELIVERED"];
const FWD_STEPS = [
  "PENDING_HUB",
  "HUB_RECEIVED",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

function stepIdx(steps, code = "") {
  const i = steps.indexOf(String(code || "").toUpperCase());
  return i >= 0 ? i : 0;
}

function LegBar({
  title,
  carrierName,
  trackingNumber,
  status,
  lastLocation,
  steps,
  accent = "#1d4ed8",
  onCopy,
  copied,
}) {
  const active = stepIdx(steps, status);
  return (
    <div
      style={{
        padding: 12,
        borderRadius: 12,
        border: "1px solid var(--line)",
        background: "#fff",
        display: "grid",
        gap: 8,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div style={{ fontSize: 12.5, fontWeight: 800 }}>
          {title} · <span style={{ color: accent }}>{carrierName || "Por asignar"}</span>
        </div>
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 11.5 }}>
          {trackingNumber ? (
            <>
              <code>{trackingNumber}</code>
              <button
                type="button"
                className="sl-btn sl-btn-light"
                style={{ minHeight: 22, padding: "2px 7px", fontSize: 11 }}
                onClick={() => onCopy(trackingNumber)}
              >
                {copied ? <Check size={11} /> : <Copy size={11} />}
                {copied ? "Copiada" : "Copiar"}
              </button>
            </>
          ) : (
            <span style={{ color: "var(--muted)" }}>Guía pendiente</span>
          )}
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
          gap: 5,
        }}
      >
        {steps.map((s, idx) => {
          const done = idx <= active;
          return (
            <div
              key={s}
              style={{
                padding: "5px 6px",
                borderRadius: 8,
                fontSize: 10.5,
                fontWeight: 700,
                textAlign: "center",
                background: done ? "#eff6ff" : "#f8fafc",
                color: done ? accent : "#64748b",
                border: done ? `1px solid ${accent}` : "1px solid #e2e8f0",
              }}
            >
              {s.replaceAll("_", " ")}
            </div>
          );
        })}
      </div>

      <div
        style={{
          fontSize: 11.5,
          color: "#475569",
          display: "flex",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <MapPin size={12} /> {lastLocation || "En espera de evento del courier"}
        </span>
        <span style={{ fontWeight: 700 }}>{status}</span>
      </div>
    </div>
  );
}

export default function DualLegOrderPanorama({
  roleView = "BUYER", // "BUYER" | "SELLER"
  order,
  trackingData,
  onRefreshTracking,
  onOpenFeedback,
  onAssignTracking,
}) {
  const [copiedKey, setCopiedKey] = useState("");
  const [usTrackInput, setUsTrackInput] = useState(order?.us_tracking_number || "");
  const [fwdTrackInput, setFwdTrackInput] = useState(
    order?.forwarder_tracking_number || ""
  );

  const isDualLeg =
    String(order?.shipping_mode || "").toUpperCase() === "US_MIAMI_HUB_FORWARDER";
  const legs = trackingData?.legs || {};

  const usLeg = useMemo(
    () => ({
      carrierName:
        legs.usDomestic?.carrierName || order?.us_carrier_name || "USPS / UPS / FedEx",
      trackingNumber:
        legs.usDomestic?.trackingNumber ||
        order?.us_tracking_number ||
        order?.tracking_number ||
        "",
      status:
        legs.usDomestic?.status || order?.us_tracking_status || "LABEL_CREATED",
      lastLocation:
        legs.usDomestic?.lastLocation ||
        order?.us_last_location ||
        "Miami, FL 33166",
    }),
    [legs, order]
  );

  const fwdLeg = useMemo(
    () => ({
      carrierName:
        legs.miamiForwarder?.carrierName ||
        order?.forwarder_carrier_name ||
        "CPX / QuickBox / TráeloYa",
      trackingNumber:
        legs.miamiForwarder?.trackingNumber ||
        order?.forwarder_tracking_number ||
        "",
      status:
        legs.miamiForwarder?.status ||
        order?.forwarder_tracking_status ||
        "PENDING_HUB",
      lastLocation:
        legs.miamiForwarder?.lastLocation ||
        order?.forwarder_last_location ||
        "En espera en Miami Hub",
    }),
    [legs, order]
  );

  function copyVal(key, val) {
    if (!val) return;
    navigator.clipboard?.writeText(String(val)).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(""), 1600);
  }

  const isDelivered = isDualLeg
    ? fwdLeg.status === "DELIVERED"
    : String(order?.tracking_status || "").toUpperCase() === "DELIVERED";

  return (
    <div className="sl-panel sl-stack" style={{ gap: 12 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div>
          <span className="sl-badge">
            {roleView === "SELLER"
              ? "VISTA VENDEDOR · DESPACHO"
              : "VISTA COMPRADOR · ENTREGA"}
          </span>
          <strong style={{ marginLeft: 8, fontSize: 14 }}>
            {order?.listing_title || `Orden #${order?.id}`}
          </strong>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            type="button"
            className="sl-btn sl-btn-light"
            onClick={() => onRefreshTracking?.(order)}
          >
            <RefreshCw size={13} /> Refrescar webhook
          </button>
          {roleView === "BUYER" && isDelivered && onOpenFeedback && (
            <button
              type="button"
              className="sl-btn sl-btn-primary"
              onClick={() => onOpenFeedback(order)}
            >
              <Star size={13} /> Calificar vendedor
            </button>
          )}
        </div>
      </div>

      {/* Resumen tipo eBay: Pago / Escrow / Totales */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
          gap: 8,
          fontSize: 12,
        }}
      >
        <div style={{ padding: 10, borderRadius: 10, background: "var(--surface-soft)" }}>
          <div style={{ color: "var(--muted)" }}>Estado de pago</div>
          <strong>{order?.payment_status || "PAID"}</strong>
        </div>
        <div style={{ padding: 10, borderRadius: 10, background: "var(--surface-soft)" }}>
          <div style={{ color: "var(--muted)" }}>Custodia Escrow</div>
          <strong style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <ShieldCheck size={13} color="#16a34a" />{" "}
            {order?.escrow_status || "HELD_UNTIL_DELIVERED"}
          </strong>
        </div>
        <div style={{ padding: 10, borderRadius: 10, background: "var(--surface-soft)" }}>
          <div style={{ color: "var(--muted)" }}>Total pagado</div>
          <strong>
            {order?.currency_code || "USD"}{" "}
            {order?.total_charged_amount ?? order?.total_amount ?? "—"}
          </strong>
        </div>
      </div>

      {isDualLeg ? (
        <div style={{ display: "grid", gap: 10 }}>
          <LegBar
            title={
              <>
                <Truck size={13} style={{ verticalAlign: "middle" }} /> Tramo 1: EE. UU. →
                Miami Hub (33166)
              </>
            }
            carrierName={usLeg.carrierName}
            trackingNumber={usLeg.trackingNumber}
            status={usLeg.status}
            lastLocation={usLeg.lastLocation}
            steps={US_STEPS}
            accent="#1d4ed8"
            copied={copiedKey === "us"}
            onCopy={(v) => copyVal("us", v)}
          />
          <LegBar
            title={
              <>
                <Plane size={13} style={{ verticalAlign: "middle" }} /> Tramo 2: Miami Hub
                → {order?.country_code || "Destino"}
              </>
            }
            carrierName={fwdLeg.carrierName}
            trackingNumber={fwdLeg.trackingNumber}
            status={fwdLeg.status}
            lastLocation={fwdLeg.lastLocation}
            steps={FWD_STEPS}
            accent="#15803d"
            copied={copiedKey === "fwd"}
            onCopy={(v) => copyVal("fwd", v)}
          />
        </div>
      ) : (
        <LegBar
          title={
            <>
              <PackageCheck size={13} style={{ verticalAlign: "middle" }} /> Envío local
            </>
          }
          carrierName={order?.carrier_name || "Courier local"}
          trackingNumber={order?.tracking_number || ""}
          status={order?.tracking_status || "LABEL_CREATED"}
          lastLocation={order?.last_tracking_location || order?.shipping_address || ""}
          steps={[
            "LABEL_CREATED",
            "PICKED_UP",
            "IN_TRANSIT",
            "OUT_FOR_DELIVERY",
            "DELIVERED",
          ]}
          accent="#1d4ed8"
          copied={copiedKey === "loc"}
          onCopy={(v) => copyVal("loc", v)}
        />
      )}

      {/* Controles del vendedor para vincular guías US / Forwarder */}
      {roleView === "SELLER" && onAssignTracking && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
            gap: 8,
            paddingTop: 6,
            borderTop: "1px solid var(--line)",
          }}
        >
          <input
            type="text"
            className="sl-input"
            placeholder="Guía USPS / UPS / FedEx"
            value={usTrackInput}
            onChange={(e) => setUsTrackInput(e.target.value)}
          />
          <input
            type="text"
            className="sl-input"
            placeholder="Guía casillero (CPX / QuickBox / TráeloYa)"
            value={fwdTrackInput}
            onChange={(e) => setFwdTrackInput(e.target.value)}
          />
          <button
            type="button"
            className="sl-btn sl-btn-dark"
            onClick={() =>
              onAssignTracking(order, {
                usTrackingNumber: usTrackInput.trim(),
                forwarderTrackingNumber: fwdTrackInput.trim(),
              })
            }
          >
            Guardar guías
          </button>
        </div>
      )}

      {/* Bitácora de eventos del webhook */}
      {(trackingData?.events || []).length > 0 && (
        <div style={{ fontSize: 12, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
          <strong style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <Clock size={13} /> Eventos recibidos del transportista (
            {trackingData.events.length})
          </strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {trackingData.events.map((ev) => (
              <li key={ev.id} style={{ marginBottom: 4 }}>
                <code>[{ev.leg || "LOCAL"}]</code> <strong>{ev.event_code}</strong> ·{" "}
                {ev.carrier_name || "Courier"} · {ev.location_text} (
                {new Date(ev.occurred_at_utc).toLocaleString("es-419")})
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
