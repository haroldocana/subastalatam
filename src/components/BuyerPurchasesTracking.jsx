import React, { useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "";

function buildUserHeaders(currentUser) {
  const headers = {};
  if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
  if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);
  return headers;
}

export default function BuyerPurchasesTracking({ currentUser }) {
  const [labels, setLabels] = useState([]);
  const [timelines, setTimelines] = useState({});
  const [proofInfo, setProofInfo] = useState({});
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadPurchases() {
    if (!currentUser?.email && !currentUser?.id) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/dispatch-labels`, {
        headers: buildUserHeaders(currentUser),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudieron cargar tus compras.");
      setLabels(data.labels || []);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPurchases();
  }, [currentUser?.id, currentUser?.email]);

  async function fetchTracking(labelId) {
    try {
      const res = await fetch(`${API_BASE}/api/dispatch-labels/${labelId}/tracking`, {
        headers: buildUserHeaders(currentUser),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo consultar tracking.");
      setTimelines((prev) => ({ ...prev, [labelId]: data }));
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function fetchProofUrl(listingId) {
    try {
      const res = await fetch(`${API_BASE}/api/live/proof-clip/${listingId}/url`, {
        headers: buildUserHeaders(currentUser),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sin prueba de video disponible.");
      setProofInfo((prev) => ({ ...prev, [listingId]: data }));
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  return (
    <div className="sl-panel sl-stack" style={{ gap: 12 }}>
      <h2 style={{ margin: 0 }}>Mis compras y seguimiento en tiempo real</h2>
      {loading && <p className="sl-card-desc">Cargando compras...</p>}
      {errorMsg && <p style={{ color: "#b91c1c", fontWeight: 700 }}>{errorMsg}</p>}

      {labels.length === 0 && !loading && (
        <p className="sl-card-desc">Aún no tienes despachos registrados.</p>
      )}

      {labels.map((lbl) => {
        const tl = timelines[lbl.id];
        const proof = proofInfo[lbl.listing_id];
        return (
          <div
            key={lbl.id}
            style={{
              border: "1px solid #cbd5e1",
              borderRadius: 10,
              padding: 14,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div>
                <strong>{lbl.listing_title || `Lote #${lbl.listing_id}`}</strong>
                <div className="sl-card-desc">
                  Estado: <strong>{lbl.tracking_status || lbl.dispatch_status}</strong> · Guía:{" "}
                  <code>{lbl.tracking_number || "Pendiente de asignar"}</code> · Courier:{" "}
                  {lbl.carrier_name || "Por asignar"}
                </div>
                <div className="sl-card-desc">
                  Última ubicación: {lbl.last_tracking_location || lbl.shipping_address}
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => fetchTracking(lbl.id)}
                  className="sl-btn sl-btn-primary"
                >
                  Ver tracking
                </button>
                <button
                  type="button"
                  onClick={() => fetchProofUrl(lbl.listing_id)}
                  className="sl-btn sl-btn-light"
                >
                  Prueba Live
                </button>
              </div>
            </div>

            {tl && (
              <ul style={{ marginTop: 10 }}>
                {(tl.events || []).map((ev) => (
                  <li key={ev.id}>
                    <strong>{ev.event_code}</strong> · {ev.location_text || "En tránsito"} (
                    {new Date(ev.occurred_at_utc).toLocaleString()})
                  </li>
                ))}
              </ul>
            )}

            {proof?.signedUrl && (
              <div style={{ marginTop: 10 }}>
                <video
                  src={proof.signedUrl}
                  controls
                  style={{ width: "100%", maxWidth: 480, borderRadius: 8 }}
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
