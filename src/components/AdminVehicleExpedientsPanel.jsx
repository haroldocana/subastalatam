import React, { useEffect, useState } from "react";
import { getAuthToken } from "../utils/authSession";

const LEG_LABELS = {
  US_GROUND: "Tramo 1 · Terrestre EE. UU.",
  OCEAN_FREIGHT: "Tramo 2 · Marítimo / B/L",
  GT_CUSTOMS: "Tramo 3 · Aduana GT / Entrega",
};

export function AdminVehicleExpedientsPanel({ apiUrl }) {
  const [expedients, setExpedients] = useState([]);
  const [vinSearch, setVinSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function loadExpedients(query = vinSearch) {
    if (!apiUrl) return;
    setLoading(true);
    setError("");
    try {
      const token = getAuthToken() || "";
      const qs = query.trim() ? `?vin=${encodeURIComponent(query.trim())}` : "";
      const res = await fetch(`${apiUrl}/api/admin/vehicles/expedients${qs}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "No se pudieron cargar los expedientes.");
        return;
      }
      setExpedients(Array.isArray(data.expedients) ? data.expedients : []);
    } catch (err) {
      setError(err.message || "Error de red al consultar expedientes.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadExpedients("");
  }, [apiUrl]);

  return (
    <div style={{ display: "grid", gap: 12, color: "#f8fafc" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
            Consola Admin · Expedientes de Vehículos (US → GT)
          </h3>
          <div style={{ fontSize: 12, color: "#94a3b8" }}>
            Visibilidad multi-tramo por VIN, comprador importador, vendedor y empresa aduanal.
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadExpedients(vinSearch);
          }}
          style={{ display: "flex", gap: 6 }}
        >
          <input
            type="text"
            placeholder="Filtrar por VIN..."
            value={vinSearch}
            onChange={(e) => setVinSearch(e.target.value)}
            style={{
              background: "#020617",
              color: "#fff",
              border: "1px solid rgba(255,255,255,0.2)",
              borderRadius: 8,
              padding: "6px 10px",
              fontSize: 12,
            }}
          />
          <button
            type="submit"
            style={{
              background: "#2563eb",
              color: "#fff",
              border: "none",
              borderRadius: 8,
              padding: "6px 12px",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            {loading ? "Buscando..." : "Buscar"}
          </button>
        </form>
      </div>

      {error && <div style={{ color: "#fca5a5", fontSize: 12 }}>{error}</div>}

      {expedients.length === 0 && !loading ? (
        <div style={{ fontSize: 12.5, color: "#94a3b8" }}>
          No hay expedientes de vehículos registrados todavía.
        </div>
      ) : (
        expedients.map((exp) => (
          <div
            key={exp.id}
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: 12,
              padding: 12,
              display: "grid",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div>
                <strong>{exp.title}</strong>{" "}
                <span style={{ fontSize: 12, color: "#fde047" }}>
                  · VIN: {exp.vehicle_vin || "Sin asignar"}
                </span>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>
                  Ruta: {exp.origin_country || "US"} → {exp.destination_country || "GT"} · Modalidad:{" "}
                  {exp.customs_mode || "REGISTERED_COMPANY"} · Empresa:{" "}
                  {exp.assigned_carrier_name || "Pendiente"}
                </div>
              </div>
              <span style={{ fontWeight: 800, color: "#86efac", fontSize: 12 }}>
                {exp.status} · {exp.currency_code || "USD"} {Number(exp.winning_amount || exp.current_bid_amount || exp.price || 0).toFixed(2)}
              </span>
            </div>

            <div style={{ fontSize: 12, color: "#cbd5e1" }}>
              Vendedor: {exp.seller_name || exp.seller_email || "N/D"} · Comprador importador:{" "}
              {exp.buyer_name || exp.buyer_email || "Sin adjudicar"}
            </div>

            {Array.isArray(exp.events) && exp.events.length > 0 ? (
              <div style={{ display: "grid", gap: 4, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 6 }}>
                {exp.events.slice(0, 5).map((ev) => (
                  <div key={ev.id} style={{ fontSize: 11.5, color: "#cbd5e1" }}>
                    <strong style={{ color: "#38bdf8" }}>{LEG_LABELS[ev.leg] || ev.leg}</strong>:{" "}
                    {ev.event_code} · {ev.location_text || ev.country_code}
                    {ev.bill_of_lading ? ` · B/L: ${ev.bill_of_lading}` : ""} ({ev.carrier_name})
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 11.5, color: "#64748b" }}>
                Sin eventos multi-tramo reportados aún por empresas API.
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
