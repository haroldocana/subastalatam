import React, { useState } from "react";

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

      const res = await fetch(
        `${apiBase}/api/dispatch-labels/${label.id}/tracking`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            trackingNumber: cleanTracking,
            carrierName: carrierName.trim(),
            eventCode,
            locationText: locationText.trim() || label?.country_code || "GT",
            note,
          }),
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
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-block rounded bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white mr-2">
            {isSellerView
              ? "VISTA VENDEDOR · DESPACHO"
              : "VISTA COMPRADOR · ENTREGA"}
          </span>
          <span className="font-semibold text-slate-900">
            {label?.listing_title || `Orden #${label?.id}`}
          </span>
          <div className="mt-1 text-xs text-slate-500">
            Modo:{" "}
            <strong>
              {isDualLeg
                ? "Dual-Leg (EE. UU. → Miami Hub → GT)"
                : `Envío local (${label?.country_code || "GT"})`}
            </strong>{" "}
            · Guía: <code>{label?.tracking_number || "Sin asignar"}</code>
          </div>
        </div>

        <div className="text-right text-xs">
          <div className="font-semibold text-slate-800">
            {label?.currency_code || "GTQ"}{" "}
            {Number(label?.total_charged_amount || 0).toFixed(2)}
          </div>
          <div className="text-emerald-700">
            {currentStatus === "DELIVERED"
              ? "DELIVERED · Comisión devengada"
              : "Escrow: HELD_UNTIL_DELIVERED"}
          </div>
        </div>
      </div>

      {/* Barra de etapas */}
      <div className="grid grid-cols-5 gap-2">
        {DISPATCH_STEPS.map((step, idx) => {
          const isCurrent = step.code === currentStatus;
          const isDone = idx < currentIdx;
          const canClick = isSellerView && !loading && !isCurrent;

          return (
            <button
              key={step.code}
              type="button"
              disabled={!canClick}
              onClick={() => patchTracking({ eventCode: step.code })}
              className={`rounded-lg border px-2 py-2 text-xs font-medium transition ${
                isCurrent
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : isDone
                  ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                  : canClick
                  ? "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  : "border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed"
              }`}
            >
              {step.label}
            </button>
          );
        })}
      </div>

      {/* Dirección de envío vs facturación (separadas) */}
      <div className="grid gap-2 md:grid-cols-2 text-xs text-slate-600 bg-slate-50 rounded-lg p-3">
        <div>
          <strong className="text-slate-800">Envío:</strong>{" "}
          {label?.shipping_address || "No registrada"} (
          {label?.destination_country_code || label?.country_code || "GT"})
        </div>
        <div>
          <strong className="text-slate-800">Facturación:</strong>{" "}
          {label?.billing_full_name || label?.winner_full_name || "N/D"} · NIT:{" "}
          {label?.billing_tax_id || "CF"} ·{" "}
          {label?.billing_address || label?.shipping_address || "N/D"}
        </div>
      </div>

      {/* Formulario condicional: SOLO mostrar US carrier si es US_TO_GT */}
      {isSellerView && (
        <div className="space-y-3 border-t border-slate-100 pt-3">
          {isDualLeg ? (
            <div className="grid gap-2 md:grid-cols-3">
              <select
                value={usCarrier}
                onChange={(e) => setUsCarrier(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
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
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="Guía tramo 2 (Courier GT)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          ) : (
            <div className="grid gap-2 md:grid-cols-3">
              <input
                type="text"
                value={carrierName}
                onChange={(e) => setCarrierName(e.target.value)}
                placeholder="Transportista local GT"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="Número de guía local"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={locationText}
                onChange={(e) => setLocationText(e.target.value)}
                placeholder="Ubicación actual"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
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
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {loading ? "Guardando..." : "Guardar guía"}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {successMsg}
        </div>
      )}
    </div>
  );
}
