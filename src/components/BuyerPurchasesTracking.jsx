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
  CreditCard,
  Navigation,
  ThumbsUp,
  ThumbsDown,
  Minus,
  Star,
  MessageSquare,
  Radio,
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
  if (s === "DELIVERED" || s === "RELEASED" || s === "PAID" || s === "CAPTURED") {
    return { background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0" };
  }
  if (s === "EXCEPTION" || s === "CANCELLED" || s === "FAILED" || s === "UNPAID") {
    return { background: "#fff1f2", color: "#9f1239", border: "1px solid #fecdd3" };
  }
  if (
    s === "IN_TRANSIT" ||
    s === "OUT_FOR_DELIVERY" ||
    s === "PICKED_UP" ||
    s === "HELD_UNTIL_DELIVERED"
  ) {
    return { background: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe" };
  }
  return { background: "#fffbeb", color: "#92400e", border: "1px solid #fcd34d" };
}

function getStepIndex(status = "") {
  const s = String(status).toUpperCase();
  const idx = DELIVERY_STEPS.findIndex((step) => step.code === s);
  return idx >= 0 ? idx : 0;
}

function mergeLabelsAndOrders(labelsList = [], ordersList = []) {
  const safeLabels = Array.isArray(labelsList) ? labelsList : [];
  const safeOrders = Array.isArray(ordersList) ? ordersList : [];

  const matchedOrderIds = new Set();

  const enrichedLabels = safeLabels.map((lbl) => {
    const order = safeOrders.find(
      (o) =>
        (o.dispatch_label_id && Number(o.dispatch_label_id) === Number(lbl.id)) ||
        (o.tracking_number &&
          lbl.tracking_number &&
          String(o.tracking_number) === String(lbl.tracking_number))
    );

    if (order) {
      matchedOrderIds.add(order.id);
      return {
        ...lbl,
        dispatch_label_id: lbl.id,
        order_id: order.id,
        seller_user_id: order.seller_user_id || lbl.seller_user_id || null,
        listing_image_url: order.listing_image_url || lbl.listing_image_url || "",
        sale_channel: order.sale_channel || lbl.sale_channel || "",
        payment_provider: order.payment_provider || "PAYPAL",
        payment_status: order.payment_status || "PAID",
        escrow_status: order.escrow_status || "",
        paypal_capture_id:
          order.paypal_capture_id || lbl.authorization_code || "",
        paypal_order_id: order.paypal_order_id || "",
        item_amount: order.item_amount,
        shipping_amount: order.shipping_amount,
        total_charged_amount:
          lbl.total_charged_amount ?? order.total_amount ?? null,
        currency_code: lbl.currency_code || order.currency_code || "GTQ",
        carrier_name: lbl.carrier_name || order.carrier_name || "Por asignar",
        carrier_route_summary:
          lbl.carrier_route_summary || order.carrier_route_summary || "",
        committed_eta_text:
          lbl.committed_eta_text ||
          order.committed_eta_text ||
          order.label_eta ||
          "",
        country_code: order.country_code || lbl.country_code || "GT",
        paid_at: order.paid_at || order.created_at || lbl.created_at || "",
      };
    }

    return {
      ...lbl,
      dispatch_label_id: lbl.id,
    };
  });

  const standaloneOrders = safeOrders
    .filter((o) => !matchedOrderIds.has(o.id))
    .map((o) => ({
      id: `order-${o.id}`,
      order_id: o.id,
      dispatch_label_id: o.dispatch_label_id || null,
      listing_id: o.listing_id,
      listing_title: o.listing_title || `Compra #${o.id}`,
      listing_image_url: o.listing_image_url || "",
      item_code: o.item_code || "",
      seller_user_id: o.seller_user_id || null,
      carrier_name: o.carrier_name || "Por asignar",
      tracking_number: o.tracking_number || "",
      tracking_status:
        o.tracking_status || o.dispatch_status || "LABEL_CREATED",
      dispatch_status: o.dispatch_status || "READY_TO_PRINT",
      carrier_route_summary: o.carrier_route_summary || "",
      committed_eta_text: o.committed_eta_text || o.label_eta || "",
      total_charged_amount: o.total_amount,
      item_amount: o.item_amount,
      shipping_amount: o.shipping_amount,
      currency_code: o.currency_code || "USD",
      authorization_code: o.paypal_capture_id || o.paypal_order_id || "",
      paypal_capture_id: o.paypal_capture_id || "",
      paypal_order_id: o.paypal_order_id || "",
      payment_provider: o.payment_provider || "PAYPAL",
      payment_status: o.payment_status || "PAID",
      escrow_status: o.escrow_status || "HELD_UNTIL_DELIVERED",
      sale_channel: o.sale_channel || "MARKETPLACE",
      country_code: o.country_code || "GT",
      shipping_address: o.shipping_address || "",
      paid_at: o.paid_at || o.created_at || "",
      last_tracking_at: o.updated_at || o.created_at || "",
    }));

  return [...enrichedLabels, ...standaloneOrders];
}

export default function BuyerPurchasesTracking({ currentUser }) {
  const [labels, setLabels] = useState([]);
  const [mySales, setMySales] = useState([]);
  const [viewMode, setViewMode] = useState("purchases"); // "purchases" | "sales"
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

  // Feedback al vendedor por compra
  const [openFeedbackId, setOpenFeedbackId] = useState(null);
  const [feedbackDraft, setFeedbackDraft] = useState({
    sentiment: "POSITIVE",
    rating: 5,
    comment: "",
  });
  const [feedbackSentMap, setFeedbackSentMap] = useState({});
  const [feedbackBusyId, setFeedbackBusyId] = useState(null);

  const videoRefs = useRef({});

  const userHeaders = useMemo(
    () => buildUserHeaders(currentUser),
    [currentUser?.id, currentUser?.email]
  );

  async function loadPurchases(signal) {
    if (!currentUser?.email && !currentUser?.id) {
      setLabels([]);
      setMySales([]);
      return;
    }
    if (!API_BASE) {
      setErrorMsg(
        "Configura VITE_API_URL para consultar tus compras, videos prueba y tracking en tiempo real."
      );
      return;
    }

    setLoading(true);
    setErrorMsg("");
    try {
      const [labelsResult, ordersResult] = await Promise.allSettled([
        fetch(`${API_BASE}/api/dispatch-labels`, {
          headers: userHeaders,
          signal,
        }).then(async (res) => ({
          ok: res.ok,
          status: res.status,
          data: await parseSafeJson(res),
        })),
        fetch(`${API_BASE}/api/orders/mine`, {
          headers: userHeaders,
          signal,
        }).then(async (res) => ({
          ok: res.ok,
          status: res.status,
          data: await parseSafeJson(res),
        })),
      ]);

      if (signal?.aborted) return;

      const labelsOk =
        labelsResult.status === "fulfilled" && labelsResult.value.ok;
      const ordersOk =
        ordersResult.status === "fulfilled" && ordersResult.value.ok;

      if (!labelsOk && !ordersOk) {
        const firstErr =
          (labelsResult.status === "fulfilled" && labelsResult.value.data?.error) ||
          (ordersResult.status === "fulfilled" && ordersResult.value.data?.error) ||
          "No se pudieron cargar tus compras.";
        throw new Error(firstErr);
      }

      const rawLabels = labelsOk ? labelsResult.value.data?.labels || [] : [];
      const rawPurchases = ordersOk
        ? ordersResult.value.data?.purchases || []
        : [];
      const rawSales = ordersOk ? ordersResult.value.data?.sales || [] : [];

      setLabels(mergeLabelsAndOrders(rawLabels, rawPurchases));
      setMySales(Array.isArray(rawSales) ? rawSales : []);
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
      const st = String(
        lbl.tracking_status || lbl.dispatch_status || ""
      ).toUpperCase();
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
      const st = String(
        lbl.tracking_status || lbl.dispatch_status || ""
      ).toUpperCase();
      const matchStatus =
        statusFilter === "ALL" ||
        (statusFilter === "DELIVERED" && st === "DELIVERED") ||
        (statusFilter === "IN_TRANSIT" &&
          ["PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(st)) ||
        (statusFilter === "PENDING" &&
          !["DELIVERED", "PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"].includes(
            st
          ));

      const matchSearch =
        !q ||
        String(lbl.listing_title || "").toLowerCase().includes(q) ||
        String(lbl.tracking_number || "").toLowerCase().includes(q) ||
        String(lbl.carrier_name || "").toLowerCase().includes(q) ||
        String(lbl.authorization_code || "").toLowerCase().includes(q) ||
        String(lbl.paypal_capture_id || "").toLowerCase().includes(q) ||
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
      const labelNumericId =
        label.dispatch_label_id ||
        (typeof label.id === "number" ? label.id : null);

      if (!label.tracking_number && !labelNumericId) {
        throw new Error(
          "Esta orden aún no tiene guía courier asignada. Espera a que el vendedor genere la etiqueta."
        );
      }

      const endpoint = label.tracking_number
        ? `${API_BASE}/api/tracking/${encodeURIComponent(label.tracking_number)}`
        : `${API_BASE}/api/dispatch-labels/${labelNumericId}/tracking`;

      let res = await fetch(endpoint, { headers: userHeaders });

      if (!res.ok && label.tracking_number && labelNumericId) {
        res = await fetch(
          `${API_BASE}/api/dispatch-labels/${labelNumericId}/tracking`,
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
                    data.shipment.last_tracking_location ||
                    row.last_tracking_location,
                  last_tracking_at:
                    data.shipment.last_tracking_at || row.last_tracking_at,
                  committed_eta_text:
                    data.shipment.committed_eta_text || row.committed_eta_text,
                  carrier_route_summary:
                    data.shipment.carrier_route_summary ||
                    row.carrier_route_summary,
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
    if (!listingId) {
      setItemErrors((prev) => ({
        ...prev,
        [label.id]: "Este registro no tiene un lote asociado para prueba de video.",
      }));
      return;
    }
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
    if (!listingId) return;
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

  async function handleSubmitFeedback(lbl) {
    if (!lbl.seller_user_id) {
      setItemErrors((prev) => ({
        ...prev,
        [lbl.id]: "No se encontró el vendedor asociado a esta orden.",
      }));
      return;
    }

    setFeedbackBusyId(lbl.id);
    setItemErrors((prev) => ({ ...prev, [lbl.id]: "" }));
    try {
      const res = await fetch(
        `${API_BASE}/api/sellers/${encodeURIComponent(lbl.seller_user_id)}/feedback`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...userHeaders,
          },
          body: JSON.stringify({
            sentiment: feedbackDraft.sentiment,
            rating: feedbackDraft.rating,
            comment: feedbackDraft.comment.trim(),
            listingId: lbl.listing_id || null,
            orderId: lbl.order_id || null,
            countryCode: lbl.country_code || "GT",
          }),
        }
      );
      const data = await parseSafeJson(res);
      if (!res.ok) {
        throw new Error(data.error || "No se pudo guardar tu calificación.");
      }

      setFeedbackSentMap((prev) => ({
        ...prev,
        [lbl.id]: {
          sentiment: feedbackDraft.sentiment,
          rating: feedbackDraft.rating,
        },
      }));
      setOpenFeedbackId(null);
      setFeedbackDraft({ sentiment: "POSITIVE", rating: 5, comment: "" });
    } catch (err) {
      setItemErrors((prev) => ({
        ...prev,
        [lbl.id]: err.message || "Error enviando calificación al vendedor.",
      }));
    } finally {
      setFeedbackBusyId(null);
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
              Pasarela de Pago · Video Grabado · Ruta Courier & ETA · Escrow
            </p>
            <h1 className="sl-section-title" style={{ fontSize: 20 }}>
              Mis compras, video prueba y seguimiento en tiempo real
            </h1>
          </div>

          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <span className="sl-currency-pill">
              <PackageCheck size={13} /> Compras: {stats.total}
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

        {mySales.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => setViewMode("purchases")}
              className={`sl-btn ${
                viewMode === "purchases" ? "sl-btn-primary" : "sl-btn-light"
              }`}
            >
              <PackageCheck size={14} /> Mis compras ({labels.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode("sales")}
              className={`sl-btn ${
                viewMode === "sales" ? "sl-btn-primary" : "sl-btn-light"
              }`}
            >
              <CreditCard size={14} /> Mis ventas ({mySales.length})
            </button>
          </div>
        )}

        {!isSignedIn && (
          <div className="sl-alert sl-alert-info">
            <Lock size={15} />
            <span>
              Inicia sesión o completa tu registro en{" "}
              <strong>Registro / SSO</strong> para consultar tus compras, videos
              grabados en vivo, ruta de entrega y certificados SHA-256.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="sl-alert sl-alert-danger">
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        )}

        {isSignedIn && viewMode === "purchases" && labels.length > 0 && (
          <div className="sl-grid-2" style={{ gap: 10 }}>
            <div className="sl-search-wrap">
              <Search size={15} className="sl-search-icon" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por lote, guía, courier o captura PayPal..."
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
              <option value="IN_TRANSIT">
                En tránsito / Reparto ({stats.inTransit})
              </option>
              <option value="DELIVERED">Entregados ({stats.delivered})</option>
              <option value="PENDING">
                Pendientes / Etiqueta (
                {stats.total - stats.inTransit - stats.delivered})
              </option>
            </select>
          </div>
        )}
      </div>

      {/* VISTA DE VENTAS DEL VENDEDOR (SI TIENE) */}
      {viewMode === "sales" && mySales.length > 0 && (
        <div className="sl-stack" style={{ gap: 12 }}>
          {mySales.map((sale) => (
            <article
              key={`sale-${sale.id}`}
              className="sl-panel sl-stack"
              style={{ gap: 10 }}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong style={{ fontSize: 15 }}>
                    {sale.listing_title || `Orden #${sale.id}`}
                  </strong>
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 2 }}>
                    Comprador: <strong>{sale.buyer_name || sale.buyer_email || "Cliente"}</strong> ·
                    Canal: <strong>{sale.sale_channel || "MARKETPLACE"}</strong> ·
                    Guía: <code>{sale.tracking_number || "Pendiente"}</code>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span
                    style={{
                      ...getStatusBadgeStyle(sale.payment_status),
                      padding: "2px 9px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    {sale.payment_status || "PAID"}
                  </span>
                  <span
                    style={{
                      ...getStatusBadgeStyle(sale.escrow_status),
                      padding: "2px 9px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    Escrow: {sale.escrow_status || "HELD_UNTIL_DELIVERED"}
                  </span>
                  <strong style={{ fontSize: 14, color: "var(--brand)" }}>
                    {sale.currency_code || "USD"} {sale.total_amount}
                  </strong>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* VISTA DE COMPRAS DEL CLIENTE */}
      {viewMode === "purchases" && (
        <>
          {loading && labels.length === 0 && (
            <div
              className="sl-panel"
              style={{ fontSize: 13, color: "var(--muted)" }}
            >
              Cargando compras, pagos, videos prueba y despachos registrados...
            </div>
          )}

          {!loading && isSignedIn && labels.length === 0 && !errorMsg && (
            <div
              className="sl-panel"
              style={{
                textAlign: "center",
                padding: 32,
                color: "var(--muted)",
                fontSize: 13,
              }}
            >
              Aún no tienes despachos ni compras registradas en tu cuenta.
            </div>
          )}

          {!loading && labels.length > 0 && filteredLabels.length === 0 && (
            <div
              className="sl-panel"
              style={{
                textAlign: "center",
                padding: 24,
                color: "var(--muted)",
                fontSize: 13,
              }}
            >
              No hay compras que coincidan con los filtros seleccionados.
            </div>
          )}

          {filteredLabels.map((lbl) => {
            const tl = timelines[lbl.id];
            const proof = proofInfo[lbl.listing_id];
            const cert = certificates[lbl.listing_id];
            const itemError = itemErrors[lbl.id];
            const videoSrc =
              proof?.playbackUrl || proof?.url || proof?.signedUrl || "";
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
            const isLivePurchase =
              String(lbl.sale_channel || "").toUpperCase() === "LIVE";
            const routeText =
              tl?.shipment?.carrier_route_summary ||
              lbl.carrier_route_summary ||
              "";
            const etaText =
              tl?.shipment?.committed_eta_text || lbl.committed_eta_text || "";
            const feedbackSent = feedbackSentMap[lbl.id];

            return (
              <article
                key={lbl.id}
                className="sl-panel sl-stack"
                style={{ gap: 14 }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 12,
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ display: "flex", gap: 12, alignItems: "flex-start", flex: 1, minWidth: 260 }}>
                    {lbl.listing_image_url && (
                      <img
                        src={lbl.listing_image_url}
                        alt={lbl.listing_title || "Compra"}
                        style={{
                          width: 64,
                          height: 64,
                          borderRadius: 12,
                          objectFit: "cover",
                          border: "1px solid var(--line)",
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <strong style={{ fontSize: 15 }}>
                          {lbl.listing_title || `Lote #${lbl.listing_id}`}
                        </strong>
                        {lbl.item_code && <code>{lbl.item_code}</code>}
                        {isLivePurchase && (
                          <span
                            style={{
                              background: "#ffe4e6",
                              color: "#be123c",
                              border: "1px solid #fda4af",
                              padding: "2px 8px",
                              borderRadius: 999,
                              fontSize: 10.5,
                              fontWeight: 800,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                            }}
                          >
                            <Radio size={11} /> LIVE
                          </span>
                        )}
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
                        {lbl.payment_status && (
                          <span
                            style={{
                              ...getStatusBadgeStyle(lbl.payment_status),
                              padding: "2px 8px",
                              borderRadius: 999,
                              fontSize: 10.5,
                              fontWeight: 800,
                            }}
                          >
                            Pago: {lbl.payment_status}
                          </span>
                        )}
                      </div>

                      {/* Datos de pasarela de pago y courier */}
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
                          Transportista:{" "}
                          <strong>{lbl.carrier_name || "Por asignar"}</strong>
                        </span>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          Guía:{" "}
                          <code>{lbl.tracking_number || "Pendiente"}</code>
                          {lbl.tracking_number && (
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(`trk-${lbl.id}`, lbl.tracking_number)
                              }
                              className="sl-btn sl-btn-light"
                              style={{
                                minHeight: 22,
                                padding: "2px 7px",
                                fontSize: 11,
                              }}
                            >
                              {copiedKey === `trk-${lbl.id}` ? (
                                <Check size={11} />
                              ) : (
                                <Copy size={11} />
                              )}
                              {copiedKey === `trk-${lbl.id}`
                                ? "Copiada"
                                : "Copiar"}
                            </button>
                          )}
                        </span>
                        {lbl.total_charged_amount != null && (
                          <span>
                            Total:{" "}
                            <strong>
                              {lbl.currency_code || "GTQ"}{" "}
                              {lbl.total_charged_amount}
                            </strong>
                          </span>
                        )}
                        {(lbl.paypal_capture_id || lbl.authorization_code) && (
                          <span>
                            Pasarela ({lbl.payment_provider || "PayPal/Visa/MC"}
                            ):{" "}
                            <code>
                              {lbl.paypal_capture_id || lbl.authorization_code}
                            </code>
                          </span>
                        )}
                      </div>

                      {/* Ruta comprometida y tiempo aproximado del transportista */}
                      <div
                        style={{
                          display: "flex",
                          flexWrap: "wrap",
                          gap: 12,
                          fontSize: 12,
                          color: "#334155",
                        }}
                      >
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          <MapPin size={13} color="var(--brand)" />
                          Ubicación:{" "}
                          <strong>
                            {tl?.shipment?.last_tracking_location ||
                              lbl.last_tracking_location ||
                              lbl.shipping_address ||
                              "En preparación"}
                          </strong>
                        </span>

                        {routeText && (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                            }}
                          >
                            <Navigation size={13} color="var(--accent)" />
                            Ruta comprometida: <strong>{routeText}</strong>
                          </span>
                        )}

                        {etaText && (
                          <span
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 5,
                              color: "#0f766e",
                              fontWeight: 700,
                            }}
                          >
                            <Clock size={13} />
                            Tiempo estimado courier: {etaText}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Botones de acción */}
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
                        ? "Ocultar video"
                        : "Video Live"}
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

                    {lbl.seller_user_id && !feedbackSent && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenFeedbackId((prev) =>
                            prev === lbl.id ? null : lbl.id
                          )
                        }
                        className="sl-btn sl-btn-light"
                      >
                        <Star size={14} color="#d97706" />
                        Calificar vendedor
                      </button>
                    )}
                  </div>
                </div>

                {/* Barra de progreso logística + estado Escrow */}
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
                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(105px, 1fr))",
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
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                      }}
                    >
                      <ShieldCheck
                        size={14}
                        color={isDelivered ? "var(--accent)" : "var(--brand)"}
                      />
                      {isDelivered
                        ? "Entrega confirmada (DELIVERED) · Fondos Escrow liberados/elegibles."
                        : isException
                        ? "Incidencia reportada por courier · Fondos Escrow retenidos en protección."
                        : `Fondos protegidos en Escrow (${lbl.escrow_status || "HELD_UNTIL_DELIVERED"}) hasta confirmar entrega.`}
                    </span>
                    {lbl.last_tracking_at && (
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <Clock size={12} />
                        Actualizado:{" "}
                        {new Date(lbl.last_tracking_at).toLocaleString("es-419")}
                      </span>
                    )}
                  </div>
                </div>

                {/* Formulario inline de calificación al vendedor */}
                {openFeedbackId === lbl.id && !feedbackSent && (
                  <div
                    style={{
                      padding: 12,
                      borderRadius: 12,
                      background: "#f8fafc",
                      border: "1px solid #cbd5e1",
                      display: "grid",
                      gap: 10,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                        fontSize: 13,
                        fontWeight: 800,
                      }}
                    >
                      <MessageSquare size={14} color="var(--brand)" />
                      Califica tu experiencia con el vendedor
                    </div>

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        onClick={() =>
                          setFeedbackDraft((d) => ({
                            ...d,
                            sentiment: "POSITIVE",
                            rating: 5,
                          }))
                        }
                        className={`sl-btn ${
                          feedbackDraft.sentiment === "POSITIVE"
                            ? "sl-btn-primary"
                            : "sl-btn-light"
                        }`}
                        style={{ minHeight: 32, fontSize: 12 }}
                      >
                        <ThumbsUp size={13} /> Positivo
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFeedbackDraft((d) => ({
                            ...d,
                            sentiment: "NEUTRAL",
                            rating: 3,
                          }))
                        }
                        className={`sl-btn ${
                          feedbackDraft.sentiment === "NEUTRAL"
                            ? "sl-btn-dark"
                            : "sl-btn-light"
                        }`}
                        style={{ minHeight: 32, fontSize: 12 }}
                      >
                        <Minus size={13} /> Neutral
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFeedbackDraft((d) => ({
                            ...d,
                            sentiment: "NEGATIVE",
                            rating: 1,
                          }))
                        }
                        className="sl-btn"
                        style={{
                          minHeight: 32,
                          fontSize: 12,
                          background:
                            feedbackDraft.sentiment === "NEGATIVE"
                              ? "#dc2626"
                              : "#fff",
                          color:
                            feedbackDraft.sentiment === "NEGATIVE"
                              ? "#fff"
                              : "#991b1b",
                          border: "1px solid #fecaca",
                        }}
                      >
                        <ThumbsDown size={13} /> Negativo
                      </button>

                      <select
                        value={feedbackDraft.rating}
                        onChange={(e) =>
                          setFeedbackDraft((d) => ({
                            ...d,
                            rating: Number(e.target.value),
                          }))
                        }
                        className="sl-select"
                        style={{ width: "auto", minHeight: 32 }}
                      >
                        <option value={5}>5 estrellas</option>
                        <option value={4}>4 estrellas</option>
                        <option value={3}>3 estrellas</option>
                        <option value={2}>2 estrellas</option>
                        <option value={1}>1 estrella</option>
                      </select>
                    </div>

                    <input
                      type="text"
                      value={feedbackDraft.comment}
                      onChange={(e) =>
                        setFeedbackDraft((d) => ({
                          ...d,
                          comment: e.target.value,
                        }))
                      }
                      placeholder="Ej: Producto idéntico al del Live, empaque excelente y entrega a tiempo..."
                      className="sl-input"
                    />

                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        disabled={feedbackBusyId === lbl.id}
                        onClick={() => handleSubmitFeedback(lbl)}
                        className="sl-btn sl-btn-primary"
                      >
                        {feedbackBusyId === lbl.id
                          ? "Guardando..."
                          : "Publicar feedback"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenFeedbackId(null)}
                        className="sl-btn sl-btn-light"
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}

                {feedbackSent && (
                  <div className="sl-alert sl-alert-ok" style={{ fontSize: 12 }}>
                    <CheckCircle2 size={15} />
                    <span>
                      Feedback enviado al vendedor:{" "}
                      <strong>{feedbackSent.sentiment}</strong> (
                      {feedbackSent.rating}/5 estrellas). Ya aparece en su
                      reputación pública y en el Live.
                    </span>
                  </div>
                )}

                {itemError && (
                  <div className="sl-alert sl-alert-danger">
                    <AlertCircle size={15} />
                    <span>{itemError}</span>
                  </div>
                )}

                {tl && (
                  <div
                    style={{
                      paddingTop: 10,
                      borderTop: "1px solid var(--line)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <strong style={{ fontSize: 13 }}>
                        Historial de ruta y eventos courier (
                        {(tl.events || []).length})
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
                        style={{
                          minHeight: 28,
                          padding: "4px 10px",
                          fontSize: 11.5,
                        }}
                      >
                        Ocultar
                      </button>
                    </div>

                    {(tl.events || []).length === 0 ? (
                      <p
                        className="sl-card-desc"
                        style={{ marginTop: 8, marginBottom: 0 }}
                      >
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
                            {new Date(ev.occurred_at_utc).toLocaleString(
                              "es-419"
                            )}
                            ){ev.note ? ` · ${ev.note}` : ""}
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
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 800,
                        color: "#0f172a",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Film size={14} color="var(--brand)" />
                      Video grabado del streaming en vivo (respaldo de tu compra)
                    </div>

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
                        maxWidth: 540,
                        borderRadius: 12,
                        background: "#000000",
                      }}
                    />

                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      <button
                        type="button"
                        onClick={() =>
                          seekProofVideo(
                            lbl.listing_id,
                            Math.max(0, wonOffset - 10),
                            true
                          )
                        }
                        className="sl-btn sl-btn-light"
                        style={{
                          minHeight: 30,
                          padding: "5px 10px",
                          fontSize: 11.5,
                        }}
                      >
                        <RotateCcw size={12} />
                        -10s antes del cierre
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          seekProofVideo(lbl.listing_id, wonOffset, true)
                        }
                        className="sl-btn sl-btn-primary"
                        style={{
                          minHeight: 30,
                          padding: "5px 10px",
                          fontSize: 11.5,
                        }}
                      >
                        <Play size={12} />
                        Instante ganador ({wonOffset}s)
                      </button>
                      <button
                        type="button"
                        onClick={() => fetchProofUrl(lbl)}
                        className="sl-btn sl-btn-light"
                        style={{
                          minHeight: 30,
                          padding: "5px 10px",
                          fontSize: 11.5,
                        }}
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
                        {cert?.signature?.algorithm ||
                          cert?.algorithm ||
                          "HMAC-SHA256"}
                      </code>
                    </span>
                  </div>
                )}
              </article>
            );
          })}
        </>
      )}
    </section>
  );
}
