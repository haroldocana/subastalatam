import React from "react";

export default function UsToMiamiShippingSelector({
  originZip = "10001",
  destinationCountry = "GT",
  weightLb = 2,
  onSelectShipping,
}) {
  const estimatedUsd = Number(
    (12 + Math.max(0.5, Number(weightLb) || 2) * 4.5).toFixed(2)
  );
  const quote = {
    carrier: "USPS / Miami Hub",
    serviceLeg: "US_TO_MIAMI_TO_LATAM",
    originZip,
    destinationCountry,
    estimatedDays: "5-9 días hábiles",
    estimatedUsd,
  };

  return (
    <div
      className="sl-panel sl-stack"
      style={{ gap: 6, padding: 12, background: "var(--surface-soft)" }}
    >
      <strong style={{ fontSize: 13 }}>
        Ruta Dual-Leg EE. UU. → Miami Hub (33166) → {destinationCountry}
      </strong>
      <div className="sl-card-meta">
        Origen ZIP: {originZip} · Peso: {weightLb} lb · Estimado: USD $
        {estimatedUsd.toFixed(2)}
      </div>
      {onSelectShipping && (
        <button
          type="button"
          className="sl-btn sl-btn-light"
          style={{ width: "fit-content" }}
          onClick={() => onSelectShipping(quote)}
        >
          Aplicar cotización Miami Hub
        </button>
      )}
    </div>
  );
}
