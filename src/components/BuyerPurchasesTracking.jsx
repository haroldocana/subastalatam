```jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  PackageCheck,
  Truck,
  RefreshCw,
  Copy,
  Check,
  Download,
  Film,
  MapPin,
  ShieldCheck,
  AlertCircle,
  Search,
  Clock,
  CheckCircle2,
  Lock,
  ChevronUp,
  Play,
  RotateCcw,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL || "";

const DELIVERY_STEPS = [
  { code: "LABEL_CREATED", label: "Etiqueta" },
  { code: "PICKED_UP", label: "Recolectado" },
  { code: "IN_TRANSIT", label: "En tránsito" },
  { code: "OUT_FOR_DELIVERY", label: "En reparto" },
  { code: "DELIVERED", label: "Entregado" },
];

function buildUserHeaders(currentUser) {
  const headers = {};
  if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
  if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);
  return headers;
}

async function parseSafeJson(res) {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
  }
}

function getStatusBadgeStyle(status = "") {
  const s = String(status).toUpperCase();
  if (s === "DELIVERED") {
    return { background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0" };
  }
  if (s === "EXCEPTION" || s === "CANCELLED" || s === "FAILED") {
    return { background: "#fff1f2", color: "#9f1239", border: "1px solid #fecdd3" };
  }
  if (s === "IN_TRANSIT" || s === "OUT_FOR_DELIVERY" || s === "PICKED_UP") {
    return { background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe" };
  }
  return { background: "#fffbeb", color: "#92400e", border: "1px solid #fcd34d" };
}

function getStepIndex(status = "") {
  const s = String(status).toUpperCase();
  const idx = DELIVERY_STEPS.findIndex((step) => step.code === s);
  return idx >= 0 ? idx : 0;
}

export default function BuyerPurchasesTracking({ currentUser }) {
  const [labels, setLabels] = useState([]);
  const [timelines, setTimelines] = useState({});
  const [proofInfo, setProofInfo] = useState({});
  const [certificates, setCertificates] = useState({});
  const [itemErrors, setItemErrors] = useState({});
  const [copiedKey, setCopiedKey] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const videoRefs = useRef({});

  const userHeaders = useMemo(
    () => buildUserHeaders(currentUser),
    [currentUser?.id, currentUser?.email]
  );

  async function loadPurchases(signal) {
    if (!currentUser?.email && !currentUser?.id) {
      setLabels([]);
      return;
    }
    if (!API_BASE) {
      setErrorMsg(
        "Configura VITE_API_URL para consultar tus compras y tracking en tiempo real."
      );
      return;
    }

    setLoading(true);
    setErrorMsg("");
    try {
      const res = await fetch(`${API_BASE}/api/dispatch-labels`, {
        headers: userHeaders,
        signal,
      });
      const data = await parseSafeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudieron cargar tus compras.");
      }
      setLabels(Array.isArray(data.labels) ? data.labels : []);
    } catch (err) {
      if (err.name === "AbortError") return;
      setErrorMsg(err.message || "Error consultando tus compras.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    loadPurchases(controller.signal);
    return () => controller.abort();
  }, [currentUser?.id, currentUser?.email]);

  const stats = useMemo(() => {
    let delivered = 0;
    let inTransit = 0;
    for (const lbl of labels) {
      const st = String(lbl.tracking_status || lbl.dispatch_status || "").toUpperCase();
      if (st === "DELIVERED") delivered += 1;
      else if (["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(st)) {
        inTransit += 1;
      }
    }
    return { total: labels.length, delivered, inTransit };
  }, [labels]);

  const filteredLabels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return labels.filter((lbl) => {
      const st = String(lbl.tracking_status || lbl.dispatch_status || "").toUpperCase();
      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "DELIVERED" && st === "DELIVERED") ||
        (statusFilter === "IN_TRANSIT" &&
          ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(st)) ||
        (statusFilter === "PENDING" &&
          !["DELIVERED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(st));

      const matchSearch =
        !q ||
        String(lbl.listing_title || "").toLowerCase().includes(q) ||
        String(lbl.tracking_number || "").toLowerCase().includes(q) ||
        String(lbl.carrier_name || "").toLowerCase().includes(q) ||
        String(lbl.authorization_code || "").toLowerCase().includes(q) ||
        String(lbl.item_code || "").toLowerCase().includes(q);

      return matchStatus && matchSearch;
    });
  }, [labels, searchQuery, statusFilter]);

  async function handleCopy(key, value) {
    if (!value) return;
    try {
      await navigator.clipboard?.writeText(String(value));
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 1800);
    } catch {
      setCopiedKey("");
    }
  }

  async function fetchTracking(label) {
    setItemErrors((prev) => ({ ...prev, [label.id]: "" }));
    setBusyKey(`track-${label.id}`);
    try {
      const endpoint = label.tracking_number
        ? `${API_BASE}/api/tracking/${encodeURIComponent(label.tracking_number)}`
        : `${API_BASE}/api/dispatch-labels/${label.id}/tracking`;

      let res = await fetch(endpoint, { headers: userHeaders });

      if (!res.ok && label.tracking_number) {
        res = await fetch(
          `${API_BASE}/api/dispatch-labels/${label.id}/tracking`,
          { headers: userHeaders }
        );
      }

      const data = await parseSafeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo consultar tracking.");
      }

      setTimelines((prev) => ({ ...prev, [label.id]: data }));

      if (data.shipment?.tracking_status) {
        setLabels((prev) =>
          prev.map((row) =>
            row.id === label.id
              ? {
                  ...row,
                  tracking_status: data.shipment.tracking_status,
                  last_tracking_location:
                    data.shipment.last_tracking_location || row.last_tracking_location,
                  last_tracking_at:
                    data.shipment.last_tracking_at || row.last_tracking_at,
                }
              : row
          )
        );
      }
    } catch (err) {
      setItemErrors((prev) => ({
        ...prev,
        [label.id]: err.message || "Error consultando tracking.",
      }));
    } finally {
      setBusyKey("");
    }
  }

  async function fetchProofUrl(label) {
    const listingId = label.listing_id;
    setItemErrors((prev) => ({ ...prev, [label.id]: "" }));
    setBusyKey(`proof-${label.id}`);
    try {
      const res = await fetch(
        `${API_BASE}/api/live/proof-clip/${encodeURIComponent(listingId)}/url`,
        { headers: userHeaders }
      );
      const data = await parseSafeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "Sin prueba de video disponible.");
      }
      setProofInfo((prev) => ({ ...prev, [listingId]: data }));
    } catch (err) {
      setItemErrors((prev) => ({
        ...prev,
        [label.id]: err.message || "Sin prueba de video disponible.",
      }));
    } finally {
      setBusyKey("");
    }
  }

  function seekProofVideo(listingId, seconds, shouldPlay = true) {
    const el = videoRefs.current[listingId];
    if (!el) return;
    el.currentTime = Math.max(0, Number(seconds) || 0);
    if (shouldPlay) el.play().catch(() => {});
  }

  async function downloadCertificate(label) {
    const listingId = label.listing_id;
    setItemErrors((prev) => ({ ...prev, [label.id]: "" }));
    setBusyKey(`cert-${label.id}`);
    try {
      const res = await fetch(
        `${API_BASE}/api/live/proof-clip/${encodeURIComponent(listingId)}/certificate`,
        { headers: userHeaders }
      );
      const data = await parseSafeJson(res);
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
      setItemErrors((prev) => ({
        ...prev,
        [label.id]: err.message || "Error descargando certificado JSON.",
      }));
    } finally {
      setBusyKey("");
    }
  }

  const isSignedIn = Boolean(currentUser?.email || currentUser?.id);

  return (
    <section className="sl-stack">
      <div className="sl-panel sl-stack" style={{ gap: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div>
            <p className="sl-card-cat">
              Seguimiento Courier · Escrow · Prueba SHA-256
            </p>
            <h1 className="sl-section-title" style={{ fontSize: 20 }}>
              Mis compras y seguimiento en tiempo real
            </h1>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <span className="sl-currency-pill">
              <PackageCheck size={13} /> Total: {stats.total}
            </span>
            <span className="sl-currency-pill">
              <Truck size={13} /> En ruta: {stats.inTransit}
            </span>
            <span className="sl-currency-pill">
              <CheckCircle2 size={13} /> Entregados: {stats.delivered}
            </span>
            <button
              type="button"
              onClick={() => loadPurchases()}
              disabled={loading || !isSignedIn}
              className="sl-btn sl-btn-light"
            >
              <RefreshCw size={14} />
              {loading ? "Actualizando..." : "Actualizar"}
            </button>
          </div>
        </div>

        {!isSignedIn && (
          <div className="sl-alert sl-alert-info">
            <Lock size={15} />
            <span>
              Inicia sesión o completa tu registro en <strong>Registro / SSO</strong>{" "}
              para consultar tus compras, guías courier y certificados SHA-256.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="sl-alert sl-alert-danger">
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        )}

        {isSignedIn && labels.length > 0 && (
          <div className="sl-grid-2" style={{ gap: 10 }}>
            <div className="sl-search-wrap">
              <Search size={15} className="sl-search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por lote, guía, courier o código de autorización..."
                className="sl-input"
                style={{ paddingLeft: 36 }}
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrar compras por estado de envío"
              className="sl-select"
            >
              <option value="ALL">Estado: Todos ({labels.length})</option>
              <option value="IN_TRANSIT">En tránsito / Reparto ({stats.inTransit})</option>
              <option value="DELIVERED">Entregados ({stats.delivered})</option>
              <option value="PENDING">
                Pendientes / Etiqueta ({stats.total - stats.inTransit - stats.delivered})
              </option>
            </select>
          </div>
        )}
      </div>

      {loading && labels.length === 0 && (
        <div className="sl-panel" style={{ fontSize: 13, color: "var(--muted)" }}>
          Cargando compras y despachos registrados...
        </div>
      )}

      {!loading && isSignedIn && labels.length === 0 && !errorMsg && (
        <div
          className="sl-panel"
          style={{ textAlign: "center", padding: 32, color: "var(--muted)", fontSize: 13 }}
        >
          Aún no tienes despachos ni compras registradas en tu cuenta.
        </div>
      )}

      {!loading && labels.length > 0 && filteredLabels.length === 0 && (
        <div
          className="sl-panel"
          style={{ textAlign: "center", padding: 24, color: "var(--muted)", fontSize: 13 }}
        >
          No hay compras que coincidan con los filtros seleccionados.
        </div>
      )}

      {filteredLabels.map((lbl) => {
        const tl = timelines[lbl.id];
        const proof = proofInfo[lbl.listing_id];
        const cert = certificates[lbl.listing_id];
        const itemError = itemErrors[lbl.id];
        const videoSrc = proof?.playbackUrl || proof?.url || proof?.signedUrl || "";
        const wonOffset = Number(proof?.wonOffsetSeconds || 0);
        const statusCode = String(
          tl?.shipment?.tracking_status ||
            lbl.tracking_status ||
            lbl.dispatch_status ||
            "LABEL_CREATED"
        ).toUpperCase();
        const isDelivered = statusCode === "DELIVERED";
        const isException = statusCode === "EXCEPTION";
        const activeStepIdx = getStepIndex(statusCode);
        const isTracking = busyKey === `track-${lbl.id}`;
        const isLoadingProof = busyKey === `proof-${lbl.id}`;
        const isLoadingCert = busyKey === `cert-${lbl.id}`;

        return (
          <article key={lbl.id} className="sl-panel sl-stack" style={{ gap: 14 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 15 }}>
                    {lbl.listing_title || `Lote #${lbl.listing_id}`}
                  </strong>
                  {lbl.item_code && <code>{lbl.item_code}</code>}
                  <span
                    style={{
                      ...getStatusBadgeStyle(statusCode),
                      padding: "2px 9px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    {statusCode}
                  </span>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 10,
                    fontSize: 12,
                    color: "var(--muted)",
                  }}
                >
                  <span>
                    Courier: <strong>{lbl.carrier_name || "Por asignar"}</strong>
                  </span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    Guía: <code>{lbl.tracking_number || "Pendiente"}</code>
                    {lbl.tracking_number && (
                      <button
                        type="button"
                        onClick={() => handleCopy(`trk-${lbl.id}`, lbl.tracking_number)}
                        className="sl-btn sl-btn-light"
                        style={{ minHeight: 22, padding: "2px 7px", fontSize: 11 }}
                      >
                        {copiedKey === `trk-${lbl.id}` ? <Check size={11} /> : <Copy size={11} />}
                        {copiedKey === `trk-${lbl.id}` ? "Copiada" : "Copiar"}
                      </button>
                    )}
                  </span>
                  {lbl.total_charged_amount != null && (
                    <span>
                      Total:{" "}
                      <strong>
                        {lbl.currency_code || "GTQ"} {lbl.total_charged_amount}
                      </strong>
                    </span>
                  )}
                  {lbl.authorization_code && (
                    <span>
                      Auth: <code>{lbl.authorization_code}</code>
                    </span>
                  )}
                </div>

                <div
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    fontSize: 12,
                    color: "#475569",
                  }}
                >
                  <MapPin size={13} color="var(--brand)" />
                  <span>
                    Última ubicación:{" "}
                    <strong>
                      {tl?.shipment?.last_tracking_location ||
                        lbl.last_tracking_location ||
                        lbl.shipping_address ||
                        "En preparación"}
                    </strong>
                  </span>
                </div>
              </div>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  disabled={isTracking}
                  onClick={() => fetchTracking(lbl)}
                  className="sl-btn sl-btn-primary"
                >
                  <Truck size={14} />
                  {isTracking
                    ? "Consultando..."
                    : tl
                    ? "Refrescar tracking"
                    : "Ver tracking"}
                </button>

                <button
                  type="button"
                  disabled={isLoadingProof}
                  onClick={() => {
                    if (proof) {
                      setProofInfo((prev) => {
                        const next = { ...prev };
                        delete next[lbl.listing_id];
                        return next;
                      });
                    } else {
                      fetchProofUrl(lbl);
                    }
                  }}
                  className="sl-btn sl-btn-light"
                >
                  {proof ? <ChevronUp size={14} /> : <Film size={14} />}
                  {isLoadingProof
                    ? "Cargando..."
                    : proof
                    ? "Ocultar prueba"
                    : "Prueba Live"}
                </button>

                <button
                  type="button"
                  disabled={isLoadingCert}
                  onClick={() => downloadCertificate(lbl)}
                  className="sl-btn sl-btn-dark"
                >
                  <Download size={14} />
                  {isLoadingCert ? "Generando..." : "Certificado JSON"}
                </button>
              </div>
            </div>

            {/* Barra de progreso logística + estado de retención (escrow) */}
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))",
                  gap: 6,
                }}
              >
                {DELIVERY_STEPS.map((step, idx) => {
                  const completed = !isException && idx <= activeStepIdx;
                  return (
                    <div
                      key={step.code}
                      style={{
                        padding: "6px 8px",
                        borderRadius: 9,
                        fontSize: 11,
                        fontWeight: 700,
                        textAlign: "center",
                        background: completed ? "#eff6ff" : "#ffffff",
                        color: completed ? "var(--brand)" : "var(--muted)",
                        border: completed
                          ? "1px solid #93c5fd"
                          : "1px solid var(--line)",
                      }}
                    >
                      {step.label}
                    </div>
                  );
                })}
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                  fontSize: 11.5,
                  color: "#475569",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                  <ShieldCheck
                    size={14}
                    color={isDelivered ? "var(--accent)" : "var(--brand)"}
                  />
                  {isDelivered
                    ? "Entrega confirmada (DELIVERED) · Fondos elegibles para liberación."
                    : isException
                    ? "Incidencia reportada por courier · Fondos retenidos en protección."
                    : "Fondos protegidos en retención hasta confirmar entrega (DELIVERED)."}
                </span>
                {lbl.last_tracking_at && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Clock size={12} />
                    Actualizado: {new Date(lbl.last_tracking_at).toLocaleString("es-419")}
                  </span>
                )}
              </div>
            </div>

            {itemError && (
              <div className="sl-alert sl-alert-danger">
                <AlertCircle size={15} />
                <span>{itemError}</span>
              </div>
            )}

            {tl && (
              <div style={{ paddingTop: 10, borderTop: "1px solid var(--line)" }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: 13 }}>
                    Historial de eventos courier ({(tl.events || []).length})
                  </strong>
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
                    style={{ minHeight: 28, padding: "4px 10px", fontSize: 11.5 }}
                  >
                    Ocultar
                  </button>
                </div>

                {(tl.events || []).length === 0 ? (
                  <p className="sl-card-desc" style={{ marginTop: 8, marginBottom: 0 }}>
                    Aún no hay eventos registrados por el transportista.
                  </p>
                ) : (
                  <ul
                    style={{
                      margin: "10px 0 0",
                      paddingLeft: 18,
                      fontSize: 12.5,
                      lineHeight: 1.55,
                    }}
                  >
                    {tl.events.map((ev) => (
                      <li key={ev.id} style={{ marginBottom: 5 }}>
                        <strong>{ev.event_code}</strong> ·{" "}
                        {ev.location_text || "En tránsito"} (
                        {new Date(ev.occurred_at_utc).toLocaleString("es-419")})
                        {ev.note ? ` · ${ev.note}` : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {videoSrc && (
              <div
                className="sl-stack"
                style={{
                  gap: 10,
                  paddingTop: 10,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <video
                  ref={(el) => {
                    videoRefs.current[lbl.listing_id] = el;
                  }}
                  src={videoSrc}
                  controls
                  playsInline
                  preload="metadata"
                  onLoadedMetadata={() => {
                    if (wonOffset > 0) {
                      seekProofVideo(lbl.listing_id, wonOffset, false);
                    }
                  }}
                  onError={() =>
                    setItemErrors((prev) => ({
                      ...prev,
                      [lbl.id]:
                        "El enlace firmado del video expiró o falló la reproducción. Pulsa 'Renovar video'.",
                    }))
                  }
                  style={{
                    width: "100%",
                    maxWidth: 520,
                    borderRadius: 12,
                    background: "#000000",
                  }}
                />

                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <button
                    type="button"
                    onClick={() =>
                      seekProofVideo(lbl.listing_id, Math.max(0, wonOffset - 10), true)
                    }
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 30, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <RotateCcw size={12} />
                    -10s antes del cierre
                  </button>
                  <button
                    type="button"
                    onClick={() => seekProofVideo(lbl.listing_id, wonOffset, true)}
                    className="sl-btn sl-btn-primary"
                    style={{ minHeight: 30, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <Play size={12} />
                    Instante ganador ({wonOffset}s)
                  </button>
                  <button
                    type="button"
                    onClick={() => fetchProofUrl(lbl)}
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 30, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <RefreshCw size={12} />
                    Renovar video
                  </button>
                </div>

                {proof?.integrity?.sha256 && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      flexWrap: "wrap",
                      background: "#0f172a",
                      color: "#f8fafc",
                      padding: "8px 12px",
                      borderRadius: 10,
                      fontSize: 11.5,
                      fontFamily: "monospace",
                    }}
                  >
                    <span
                      style={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        flex: 1,
                        minWidth: 180,
                      }}
                      title={proof.integrity.sha256}
                    >
                      SHA-256: {proof.integrity.sha256}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(`sha-${lbl.id}`, proof.integrity.sha256)
                      }
                      style={{
                        background: "rgba(255,255,255,0.12)",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: 6,
                        padding: "4px 8px",
                        fontSize: 11,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        cursor: "pointer",
                      }}
                    >
                      {copiedKey === `sha-${lbl.id}` ? (
                        <Check size={12} />
                      ) : (
                        <Copy size={12} />
                      )}
                      {copiedKey === `sha-${lbl.id}` ? "Copiado" : "Copiar"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {cert && (
              <div className="sl-alert sl-alert-ok" style={{ fontSize: 12 }}>
                <CheckCircle2 size={15} />
                <span>
                  Certificado descargado · Algoritmo:{" "}
                  <code>
                    {cert?.signature?.algorithm || cert?.algorithm || "HMAC-SHA256"}
                  </code>
                </span>
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
```
