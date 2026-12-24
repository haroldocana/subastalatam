import React, { useEffect, useState } from "react";
import { getAuthToken } from "../utils/authSession";

export function MarketplaceBestOfferModal({
  isOpen,
  onClose,
  listing,
  currentUser,
  apiUrl,
  onOfferSubmitted,
}) {
  const [offerAmount, setOfferAmount] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isOpen || !listing) return;
    const base = Number(listing.current_bid_amount ?? listing.price ?? 10);
    setOfferAmount(String(Math.max(1, Math.round(base * 0.9))));
    setQuantity(1);
    setMessage("");
    setFeedback("");
    setError("");
  }, [isOpen, listing]);

  if (!isOpen || !listing) return null;

  const isCourier = ["COURIER", "CARRIER", "TRANSPORTISTA"].includes(
    String(currentUser?.role_type || "").toUpperCase()
  );

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setFeedback("");

    if (!currentUser?.id) {
      setError("Debes iniciar sesión como comprador para enviar una oferta.");
      return;
    }
    if (isCourier) {
      setError("Los transportistas no pueden enviar ofertas en el Marketplace.");
      return;
    }

    setSubmitting(true);
    try {
      const token = getAuthToken() || "";
      const res = await fetch(
        `${apiUrl}/api/marketplace/listings/${listing.id}/offers`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            offerAmount: Number(offerAmount),
            quantity: Number(quantity) || 1,
            message: message.trim(),
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "No se pudo enviar la oferta.");
        return;
      }
      setFeedback(
        data.autoAccepted
          ? "¡Oferta aceptada automáticamente! El producto quedó reservado."
          : "Oferta enviada. El vendedor podrá aceptar, rechazar o contraofertar."
      );
      onOfferSubmitted?.(data.offer);
    } catch (err) {
      setError(err.message || "Error de red al enviar la oferta.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.7)",
        display: "grid",
        placeItems: "center",
        zIndex: 60,
        padding: 16,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 430,
          background: "#0f172a",
          color: "#f8fafc",
          border: "1px solid rgba(255,255,255,0.16)",
          borderRadius: 16,
          padding: 18,
          display: "grid",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Hacer mejor oferta</h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: "transparent", color: "#94a3b8", border: "none", fontSize: 18, cursor: "pointer" }}
          >
            ×
          </button>
        </div>

        <div style={{ fontSize: 12.5, color: "#cbd5e1" }}>
          <strong>{listing.title}</strong> · Referencia:{" "}
          {listing.currency_code || "GTQ"} {Number(listing.price || 0).toFixed(2)}
        </div>

        <form onSubmit={handleSubmit} style={{ display: "grid", gap: 10 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            Tu oferta por unidad ({listing.currency_code || "GTQ"})
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={offerAmount}
              onChange={(e) => setOfferAmount(e.target.value)}
              style={{
                background: "#020617",
                color: "#fff",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: 10,
                padding: "9px 11px",
              }}
            />
          </label>

          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            Cantidad
            <input
              type="number"
              min="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              style={{
                background: "#020617",
                color: "#fff",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: 10,
                padding: "9px 11px",
              }}
            />
          </label>

          <label style={{ display: "grid", gap: 4, fontSize: 12 }}>
            Mensaje para el vendedor (opcional)
            <textarea
              rows={2}
              maxLength={250}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ej. Pago inmediato al aceptar."
              style={{
                background: "#020617",
                color: "#fff",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: 10,
                padding: "9px 11px",
                resize: "vertical",
              }}
            />
          </label>

          {error && <div style={{ color: "#fca5a5", fontSize: 12 }}>{error}</div>}
          {feedback && <div style={{ color: "#86efac", fontSize: 12 }}>{feedback}</div>}

          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 4 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: "9px 14px",
                borderRadius: 10,
                border: "1px solid rgba(255,255,255,0.2)",
                background: "transparent",
                color: "#e2e8f0",
                cursor: "pointer",
              }}
            >
              Cerrar
            </button>
            <button
              type="submit"
              disabled={submitting || isCourier}
              style={{
                padding: "9px 16px",
                borderRadius: 10,
                border: "none",
                background: "#22c55e",
                color: "#052e16",
                fontWeight: 900,
                cursor: "pointer",
              }}
            >
              {submitting ? "Enviando..." : "Enviar oferta"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function SellerOffersInbox({ apiUrl, onOfferResponded }) {
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [counterById, setCounterById] = useState({});
  const [replyById, setReplyById] = useState({});
  const [statusMsg, setStatusMsg] = useState("");

  async function loadOffers() {
    if (!apiUrl) return;
    setLoading(true);
    try {
      const token = getAuthToken() || "";
      const res = await fetch(`${apiUrl}/api/marketplace/offers/seller`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setOffers(Array.isArray(data.offers) ? data.offers : []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOffers();
  }, [apiUrl]);

  async function respondOffer(offerId, action) {
    setStatusMsg("");
    const token = getAuthToken() || "";
    const body = {
      action,
      message: (replyById[offerId] || "").trim(),
      ...(action === "COUNTER" ? { counterAmount: Number(counterById[offerId]) } : {}),
    };

    const res = await fetch(`${apiUrl}/api/marketplace/offers/${offerId}/respond`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setStatusMsg(data.error || "No se pudo responder la oferta.");
      return;
    }
    setStatusMsg(`Oferta #${offerId} actualizada a ${data.offer?.status}.`);
    await loadOffers();
    onOfferResponded?.(data.offer);
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong>Ofertas recibidas ({offers.length})</strong>
        <button
          type="button"
          onClick={loadOffers}
          style={{
            padding: "5px 10px",
            borderRadius: 8,
            border: "1px solid rgba(255,255,255,0.2)",
            background: "transparent",
            color: "#e2e8f0",
            fontSize: 12,
            cursor: "pointer",
          }}
        >
          {loading ? "Actualizando..." : "Refrescar"}
        </button>
      </div>

      {statusMsg && <div style={{ fontSize: 12, color: "#86efac" }}>{statusMsg}</div>}

      {offers.length === 0 ? (
        <div style={{ fontSize: 12.5, color: "#94a3b8" }}>No hay ofertas registradas.</div>
      ) : (
        offers.map((o) => (
          <div
            key={o.id}
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 12,
              padding: 12,
              display: "grid",
              gap: 8,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <div>
                <strong>{o.listing_title || `Producto #${o.listing_id}`}</strong>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>
                  Comprador: {o.buyer_name || o.buyer_email} · Ronda #{o.round_number} · Cant: {o.quantity}
                </div>
              </div>
              <span style={{ fontWeight: 800, color: "#fde047" }}>
                {o.currency_code || "GTQ"} {Number(o.offer_amount).toFixed(2)} · {o.status}
              </span>
            </div>

            {o.buyer_message && (
              <div style={{ fontSize: 12, color: "#cbd5e1" }}>“{o.buyer_message}”</div>
            )}

            {(o.status === "PENDING" || o.status === "COUNTERED") && (
              <div style={{ display: "grid", gap: 6 }}>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="Contraoferta"
                    value={counterById[o.id] || ""}
                    onChange={(e) =>
                      setCounterById((prev) => ({ ...prev, [o.id]: e.target.value }))
                    }
                    style={{
                      width: 130,
                      background: "#0f172a",
                      color: "#fff",
                      border: "1px solid rgba(255,255,255,0.2)",
                      borderRadius: 8,
                      padding: "6px 8px",
                      fontSize: 12,
                    }}
                  />
                  <input
                    type="text"
                    placeholder="Mensaje al comprador"
                    value={replyById[o.id] || ""}
                    onChange={(e) =>
                      setReplyById((prev) => ({ ...prev, [o.id]: e.target.value }))
                    }
                    style={{
                      flex: 1,
                      minWidth: 160,
                      background: "#0f172a",
                      color: "#fff",
                      border: "1px solid rgba(255,255,255,0.2)",
                      borderRadius: 8,
                      padding: "6px 8px",
                      fontSize: 12,
                    }}
                  />
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => respondOffer(o.id, "ACCEPT")}
                    style={{ background: "#22c55e", color: "#052e16", border: "none", borderRadius: 8, padding: "6px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}
                  >
                    Aceptar
                  </button>
                  <button
                    type="button"
                    onClick={() => respondOffer(o.id, "COUNTER")}
                    style={{ background: "#2563eb", color: "#fff", border: "none", borderRadius: 8, padding: "6px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}
                  >
                    Contraofertar
                  </button>
                  <button
                    type="button"
                    onClick={() => respondOffer(o.id, "REJECT")}
                    style={{ background: "#e11d48", color: "#fff", border: "none", borderRadius: 8, padding: "6px 10px", fontWeight: 800, fontSize: 12, cursor: "pointer" }}
                  >
                    Rechazar
                  </button>
                </div>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
