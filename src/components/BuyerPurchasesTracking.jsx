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
  const [certificates, setCertificates] = useState({});
  const [busyKey, setBusyKey] = useState("");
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
      if (!res.ok) {
        throw new Error(data.error || "No se pudieron cargar tus compras.");
      }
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

  async function fetchTracking(label) {
    setErrorMsg("");
    setBusyKey(`track-${label.id}`);
    try {
      const endpoint = label.tracking_number
        ? `${API_BASE}/api/tracking/${encodeURIComponent(label.tracking_number)}`
        : `${API_BASE}/api/dispatch-labels/${label.id}/tracking`;

      let res = await fetch(endpoint, {
        headers: buildUserHeaders(currentUser),
      });

      if (!res.ok && label.tracking_number) {
        res = await fetch(
          `${API_BASE}/api/dispatch-labels/${label.id}/tracking`,
          {
            headers: buildUserHeaders(currentUser),
          }
        );
      }

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo consultar tracking.");
      }
      setTimelines((prev) => ({ ...prev, [label.id]: data }));
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusyKey("");
    }
  }

  async function fetchProofUrl(listingId) {
    setErrorMsg("");
    setBusyKey(`proof-${listingId}`);
    try {
      const res = await fetch(
        `${API_BASE}/api/live/proof-clip/${listingId}/url`,
        {
          headers: buildUserHeaders(currentUser),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Sin prueba de video disponible.");
      }
      setProofInfo((prev) => ({ ...prev, [listingId]: data }));
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusyKey("");
    }
  }

  async function downloadCertificate(listingId) {
    setErrorMsg("");
    setBusyKey(`cert-${listingId}`);
    try {
      const res = await fetch(
        `${API_BASE}/api/live/proof-clip/${listingId}/certificate`,
        {
          headers: buildUserHeaders(currentUser),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo descargar el certificado.");
      }

      setCertificates((prev) => ({ ...prev, [listingId]: data }));

      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `certificado-live-lote-${listingId}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBusyKey("");
    }
  }

  return (
    <div className="sl-panel sl-stack" style={{ gap: 14 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <h2 style={{ margin: 0 }}>Mis compras y seguimiento en tiempo real</h2>
        <button
          type="button"
          onClick={loadPurchases}
          disabled={loading}
          className="sl-btn sl-btn-light"
        >
          {loading ? "Actualizando..." : "Actualizar"}
        </button>
      </div>

      {!currentUser?.email && !currentUser?.id && (
        <p className="sl-card-desc">
          Inicia sesión o completa tu registro en <strong>Registro / SSO</strong>{" "}
          para consultar tus compras.
        </p>
      )}

      {loading && <p className="sl-card-desc">Cargando compras...</p>}
      {errorMsg && (
        <p style={{ color: "#b91c1c", fontWeight: 700 }}>{errorMsg}</p>
      )}

      {labels.length === 0 &&
        !loading &&
        (currentUser?.email || currentUser?.id) && (
          <p className="sl-card-desc">Aún no tienes despachos registrados.</p>
        )}

      {labels.map((lbl) => {
        const tl = timelines[lbl.id];
        const proof = proofInfo[lbl.listing_id];
        const cert = certificates[lbl.listing_id];
        const videoSrc = proof?.playbackUrl || proof?.url || proof?.signedUrl;
        const isTracking = busyKey === `track-${lbl.id}`;
        const isLoadingProof = busyKey === `proof-${lbl.listing_id}`;
        const isLoadingCert = busyKey === `cert-${lbl.listing_id}`;

        return (
          <div
            key={lbl.id}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 14,
              padding: 16,
              background: "var(--surface-soft)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div>
                <strong>{lbl.listing_title || `Lote #${lbl.listing_id}`}</strong>
                <div className="sl-card-desc" style={{ marginTop: 4 }}>
                  Estado:{" "}
                  <strong>{lbl.tracking_status || lbl.dispatch_status}</strong> ·
                  Guía: <code>{lbl.tracking_number || "Pendiente de asignar"}</code>{" "}
                  · Courier: {lbl.carrier_name || "Por asignar"}
                </div>
                <div className="sl-card-desc">
                  Última ubicación:{" "}
                  {lbl.last_tracking_location || lbl.shipping_address}
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <button
                  type="button"
                  disabled={isTracking}
                  onClick={() => fetchTracking(lbl)}
                  className="sl-btn sl-btn-primary"
                >
                  {isTracking
                    ? "Consultando..."
                    : tl
                    ? "Refrescar tracking"
                    : "Ver tracking"}
                </button>
                <button
                  type="button"
                  disabled={isLoadingProof}
                  onClick={() => fetchProofUrl(lbl.listing_id)}
                  className="sl-btn sl-btn-light"
                >
                  {isLoadingProof ? "Cargando..." : "Prueba Live"}
                </button>
                <button
                  type="button"
                  disabled={isLoadingCert}
                  onClick={() => downloadCertificate(lbl.listing_id)}
                  className="sl-btn sl-btn-dark"
                >
                  {isLoadingCert ? "Generando..." : "Certificado JSON"}
                </button>
              </div>
            </div>

            {tl && (
              <div
                style={{
                  marginTop: 12,
                  paddingTop: 10,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <strong style={{ fontSize: 12.5 }}>Historial de envío</strong>
                  <button
                    type="button"
                    onClick={() =>
                      setTimelines((prev) => {
                        const next = { ...prev };
                        delete next[lbl.id];
                        return next;
                      })
                    }
                    className="sl-btn sl-btn-light"
                  >
                    Ocultar
                  </button>
                </div>
                {(tl.events || []).length === 0 ? (
                  <p className="sl-card-desc" style={{ marginTop: 6 }}>
                    Aún no hay eventos registrados por el transportista.
                  </p>
                ) : (
                  <ul style={{ marginTop: 8, paddingLeft: 18 }}>
                    {tl.events.map((ev) => (
                      <li key={ev.id} style={{ marginBottom: 4, fontSize: 12.5 }}>
                        <strong>{ev.event_code}</strong> ·{" "}
                        {ev.location_text || "En tránsito"} (
                        {new Date(ev.occurred_at_utc).toLocaleString()})
                        {ev.note ? ` · ${ev.note}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {videoSrc && (
              <div style={{ marginTop: 12 }}>
                <video
                  src={videoSrc}
                  controls
                  style={{ width: "100%", maxWidth: 480, borderRadius: 10 }}
                />
                {proof?.integrity?.sha256 && (
                  <div className="sl-card-meta" style={{ marginTop: 6 }}>
                    SHA-256: <code>{proof.integrity.sha256}</code>
                  </div>
                )}
              </div>
            )}

            {cert && (
              <div className="sl-card-meta" style={{ marginTop: 10 }}>
                Certificado descargado · Algoritmo:{" "}
                <code>
                  {cert?.signature?.algorithm || cert?.algorithm || "HMAC-SHA256"}
                </code>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
