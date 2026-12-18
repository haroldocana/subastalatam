import React, { useEffect, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "";

function buildUserHeaders(currentUser) {
  const headers = { "Content-Type": "application/json" };
  if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
  if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);
  return headers;
}

export default function AdminTrackingConsole({ currentUser }) {
  const [carriers, setCarriers] = useState([]);
  const [labels, setLabels] = useState([]);
  const [carrierName, setCarrierName] = useState("");
  const [countryCode, setCountryCode] = useState("GT");
  const [withWebhookSecret, setWithWebhookSecret] = useState(true);
  const [issuedCredentials, setIssuedCredentials] = useState(null);

  const [trackingDrafts, setTrackingDrafts] = useState({});
  const [selectedLabelId, setSelectedLabelId] = useState(null);
  const [trackingDetail, setTrackingDetail] = useState(null);
  const [aiAudit, setAiAudit] = useState(null);

  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadAll() {
    if (!currentUser?.email && !currentUser?.id) return;
    setLoading(true);
    setErrorMsg("");
    try {
      const headers = buildUserHeaders(currentUser);
      const [carriersRes, labelsRes] = await Promise.all([
        fetch(`${API_BASE}/api/admin/carriers`, { headers }),
        fetch(`${API_BASE}/api/dispatch-labels`, { headers }),
      ]);

      const carriersData = await carriersRes.json();
      const labelsData = await labelsRes.json();

      if (!carriersRes.ok) {
        throw new Error(carriersData.error || "No se pudieron cargar transportistas.");
      }
      if (!labelsRes.ok) {
        throw new Error(labelsData.error || "No se pudieron cargar etiquetas.");
      }

      setCarriers(carriersData.carriers || []);
      const nextLabels = labelsData.labels || [];
      setLabels(nextLabels);

      const drafts = {};
      for (const lbl of nextLabels) {
        drafts[lbl.id] = {
          trackingNumber: lbl.tracking_number || "",
          carrierName: lbl.carrier_name || "",
        };
      }
      setTrackingDrafts(drafts);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [currentUser?.id, currentUser?.email]);

  async function handleCreateCarrier(e) {
    e.preventDefault();
    setStatusMsg("");
    setErrorMsg("");
    setIssuedCredentials(null);

    if (!carrierName.trim()) {
      setErrorMsg("Ingresa el nombre del transportista.");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/admin/carriers`, {
        method: "POST",
        headers: buildUserHeaders(currentUser),
        body: JSON.stringify({
          carrierName: carrierName.trim(),
          countryCode: countryCode.trim().toUpperCase() || "GT",
          withWebhookSecret,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error creando API key.");

      setIssuedCredentials({
        warning: data.warning,
        carrier: data.carrier,
        credentials: data.credentials,
      });
      setCarrierName("");
      setStatusMsg(`API key generada para ${data.carrier.carrier_name}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleRevokeCarrier(id) {
    setStatusMsg("");
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/admin/carriers/${id}/revoke`, {
        method: "PATCH",
        headers: buildUserHeaders(currentUser),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo revocar.");
      setStatusMsg(`API key ${data.carrier.key_prefix}... revocada.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleAssignTracking(labelId) {
    setStatusMsg("");
    setErrorMsg("");
    const draft = trackingDrafts[labelId] || {};
    if (!draft.trackingNumber?.trim()) {
      setErrorMsg("Escribe un número de guía antes de guardar.");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/dispatch-labels/${labelId}/tracking`, {
        method: "PATCH",
        headers: buildUserHeaders(currentUser),
        body: JSON.stringify({
          trackingNumber: draft.trackingNumber.trim(),
          carrierName: (draft.carrierName || "").trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo asignar guía.");
      setStatusMsg(`Guía ${data.label.tracking_number} asignada a etiqueta #${labelId}.`);
      await loadAll();
      if (selectedLabelId === labelId) {
        await handleInspectLabel(labelId);
      }
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleInspectLabel(labelId) {
    setSelectedLabelId(labelId);
    setAiAudit(null);
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/dispatch-labels/${labelId}/tracking`, {
        headers: buildUserHeaders(currentUser),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo cargar tracking.");
      setTrackingDetail(data);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  async function handleAuditWithAi(label, events = []) {
    setAiAudit(null);
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/ai/assist`, {
        method: "POST",
        headers: buildUserHeaders(currentUser),
        body: JSON.stringify({
          task: "DISPATCH_TRACKING_AUDIT",
          payload: {
            countryCode: label.country_code || "GT",
            currencyCode: label.currency_code || "GTQ",
            dispatchLabel: label,
            events,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Error en auditoría IA.");
      setAiAudit(data.result);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  return (
    <div className="sl-stack" style={{ gap: 16 }}>
      <div className="sl-panel">
        <h2 style={{ marginTop: 0 }}>Consola de Administración y Soporte · Tracking</h2>
        {loading && <p className="sl-card-desc">Cargando datos...</p>}
        {statusMsg && <p style={{ color: "#15803d", fontWeight: 700 }}>{statusMsg}</p>}
        {errorMsg && <p style={{ color: "#b91c1c", fontWeight: 700 }}>{errorMsg}</p>}

        <form
          onSubmit={handleCreateCarrier}
          style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}
        >
          <input
            type="text"
            placeholder="Nombre del transportista (ej. CargoExpress GT)"
            value={carrierName}
            onChange={(e) => setCarrierName(e.target.value)}
            className="sl-input"
          />
          <input
            type="text"
            placeholder="País (GT)"
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value)}
            style={{ width: 80 }}
            className="sl-input"
          />
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input
              type="checkbox"
              checked={withWebhookSecret}
              onChange={(e) => setWithWebhookSecret(e.target.checked)}
            />
            Firma HMAC
          </label>
          <button type="submit" className="sl-btn sl-btn-primary">
            Generar API Key
          </button>
        </form>

        {issuedCredentials && (
          <div
            style={{
              marginTop: 12,
              padding: 12,
              border: "1px solid #f59e0b",
              borderRadius: 8,
              background: "#fffbeb",
            }}
          >
            <strong>{issuedCredentials.warning}</strong>
            <div>Carrier: {issuedCredentials.carrier.carrier_name}</div>
            <div>
              <code>x-carrier-api-key</code>: <code>{issuedCredentials.credentials.apiKey}</code>
            </div>
            {issuedCredentials.credentials.webhookSecret && (
              <div>
                <code>webhookSecret</code>: <code>{issuedCredentials.credentials.webhookSecret}</code>
              </div>
            )}
          </div>
        )}

        <h3 style={{ marginTop: 18 }}>API Keys de transportistas</h3>
        <div style={{ overflowX: "auto" }}>
          <table className="sl-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>Carrier</th>
                <th>País</th>
                <th>Prefijo</th>
                <th>HMAC</th>
                <th>Estado</th>
                <th>Último uso</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {carriers.map((c) => (
                <tr key={c.id}>
                  <td>{c.carrier_name}</td>
                  <td>{c.country_code}</td>
                  <td><code>{c.key_prefix}...</code></td>
                  <td>{c.has_webhook_secret ? "Sí" : "No"}</td>
                  <td>{c.status}</td>
                  <td>{c.last_used_at ? new Date(c.last_used_at).toLocaleString() : "Nunca"}</td>
                  <td>
                    {c.status === "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => handleRevokeCarrier(c.id)}
                        className="sl-btn sl-btn-light"
                      >
                        Revocar
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="sl-panel">
        <h3 style={{ marginTop: 0 }}>Despachos, guías y auditoría IA</h3>
        <div style={{ overflowX: "auto" }}>
          <table className="sl-table" style={{ width: "100%" }}>
            <thead>
              <tr>
                <th>#</th>
                <th>Lote</th>
                <th>Ganador</th>
                <th>Estado</th>
                <th>Courier</th>
                <th>Guía</th>
                <th>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {labels.map((lbl) => {
                const draft = trackingDrafts[lbl.id] || {
                  trackingNumber: lbl.tracking_number || "",
                  carrierName: lbl.carrier_name || "",
                };
                return (
                  <tr key={lbl.id}>
                    <td>{lbl.id}</td>
                    <td>{lbl.listing_title || `#${lbl.listing_id}`}</td>
                    <td>{lbl.winner_full_name}</td>
                    <td>{lbl.tracking_status || lbl.dispatch_status}</td>
                    <td>
                      <input
                        type="text"
                        value={draft.carrierName}
                        placeholder="Courier"
                        onChange={(e) =>
                          setTrackingDrafts((prev) => ({
                            ...prev,
                            [lbl.id]: { ...draft, carrierName: e.target.value },
                          }))
                        }
                        className="sl-input"
                        style={{ width: 130 }}
                      />
                    </td>
                    <td>
                      <input
                        type="text"
                        value={draft.trackingNumber}
                        placeholder="Número de guía"
                        onChange={(e) =>
                          setTrackingDrafts((prev) => ({
                            ...prev,
                            [lbl.id]: { ...draft, trackingNumber: e.target.value },
                          }))
                        }
                        className="sl-input"
                        style={{ width: 150 }}
                      />
                    </td>
                    <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() => handleAssignTracking(lbl.id)}
                        className="sl-btn sl-btn-primary"
                      >
                        Guardar guía
                      </button>
                      <button
                        type="button"
                        onClick={() => handleInspectLabel(lbl.id)}
                        className="sl-btn sl-btn-light"
                      >
                        Timeline
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAuditWithAi(lbl, [])}
                        className="sl-btn sl-btn-light"
                      >
                        Auditar IA
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {trackingDetail && (
          <div style={{ marginTop: 16, padding: 12, border: "1px solid #cbd5e1", borderRadius: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <strong>
                Etiqueta #{trackingDetail.shipment.id} · Guía{" "}
                {trackingDetail.shipment.tracking_number || "sin asignar"}
              </strong>
              <button
                type="button"
                onClick={() =>
                  handleAuditWithAi(
                    labels.find((x) => x.id === trackingDetail.shipment.id) ||
                      trackingDetail.shipment,
                    trackingDetail.events || []
                  )
                }
                className="sl-btn sl-btn-primary"
              >
                Auditar con eventos (IA)
              </button>
            </div>
            <ul style={{ marginTop: 8 }}>
              {(trackingDetail.events || []).map((ev) => (
                <li key={ev.id}>
                  <strong>{ev.event_code}</strong> — {ev.location_text || "Sin ubicación"} (
                  {new Date(ev.occurred_at_utc).toLocaleString()})
                  {ev.note ? ` · ${ev.note}` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}

        {aiAudit && (
          <div style={{ marginTop: 12, padding: 12, border: "1px solid #3b82f6", borderRadius: 8 }}>
            <strong>
              Auditoría IA ({aiAudit.source}) · Riesgo: {aiAudit.riskLevel}
            </strong>
            <p style={{ margin: "6px 0" }}>{aiAudit.summary}</p>
            {Array.isArray(aiAudit.flags) && aiAudit.flags.length > 0 && (
              <div>Flags: {aiAudit.flags.join(", ")}</div>
            )}
            <small>{aiAudit.recommendation}</small>
          </div>
        )}
      </div>
    </div>
  );
}
