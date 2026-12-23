import React, { useState } from "react";
import { Star, ThumbsUp, Minus, ThumbsDown, X, ShieldCheck } from "lucide-react";

const RATINGS = [
  { id: "POSITIVE", label: "Positivo (+1)", icon: ThumbsUp, color: "#059669", bg: "#ecfdf5" },
  { id: "NEUTRAL", label: "Neutral (0)", icon: Minus, color: "#d97706", bg: "#fffbeb" },
  { id: "NEGATIVE", label: "Negativo (-1)", icon: ThumbsDown, color: "#dc2626", bg: "#fff1f2" },
];

const QUICK_TAGS = [
  "Igual que en el Live",
  "Entrega puntual",
  "Excelente comunicación",
  "Bien empacado",
];

function StarRow({ label, value, onChange }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
      <span style={{ fontSize: 12.5, color: "#334155" }}>{label}</span>
      <div style={{ display: "flex", gap: 4 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onChange(n)}
            style={{
              background: "transparent",
              border: 0,
              cursor: "pointer",
              padding: 2,
            }}
            aria-label={`${label}: ${n} estrellas`}
          >
            <Star
              size={18}
              color={n <= value ? "#d97706" : "#cbd5e1"}
              fill={n <= value ? "#f59e0b" : "none"}
            />
          </button>
        ))}
      </div>
    </div>
  );
}

export function SellerReputationBadge({ positivePercent = 98.4, totalCount = 0, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="sl-currency-pill"
      style={{
        cursor: "pointer",
        background: "#ecfdf5",
        borderColor: "#a7f3d0",
        color: "#065f46",
      }}
      title="Ver valoraciones verificadas del vendedor"
    >
      <ShieldCheck size={13} />
      <span>
        {totalCount > 0
          ? `${Number(positivePercent).toFixed(1)}% positivo (${totalCount})`
          : "Vendedor verificado"}
      </span>
    </button>
  );
}

export default function FeedbackModal({
  open,
  onClose,
  order,
  apiUrl = "",
  onSubmitted,
}) {
  const [rating, setRating] = useState("POSITIVE");
  const [accuracy, setAccuracy] = useState(5);
  const [communication, setCommunication] = useState(5);
  const [shippingSpeed, setShippingSpeed] = useState(5);
  const [packaging, setPackaging] = useState(5);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!open || !order) return null;

  function appendTag(tag) {
    setComment((prev) => (prev.includes(tag) ? prev : `${prev ? `${prev} · ` : ""}${tag}`));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (comment.length > 280) {
      setError("El comentario no debe superar 280 caracteres.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${apiUrl}/api/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: order.id,
          listingId: order.listing_id || null,
          liveSessionId: order.live_session_id || null,
          sellerUserId: order.seller_user_id,
          countryCode: order.country_code || "GT",
          rating,
          accuracyStars: accuracy,
          communicationStars: communication,
          shippingSpeedStars: shippingSpeed,
          packagingStars: packaging,
          comment: comment.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo guardar tu calificación.");
      onSubmitted?.(data.feedback);
      onClose?.();
    } catch (err) {
      setError(err.message);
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
        zIndex: 60,
        background: "rgba(15, 23, 42, 0.55)",
        display: "grid",
        placeItems: "center",
        padding: 16,
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="sl-panel sl-stack"
        style={{ width: "100%", maxWidth: 460, gap: 14, position: "relative" }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <p className="sl-card-cat" style={{ margin: 0 }}>Feedback verificado</p>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
              Calificar vendedor / Live
            </h2>
          </div>
          <button type="button" onClick={onClose} className="sl-btn sl-btn-light" style={{ padding: 6 }}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
          {RATINGS.map((r) => {
            const Icon = r.icon;
            const active = rating === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRating(r.id)}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 4,
                  padding: "10px 6px",
                  borderRadius: 12,
                  border: `1.5px solid ${active ? r.color : "#e2e8f0"}`,
                  background: active ? r.bg : "#ffffff",
                  color: active ? r.color : "#475569",
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                <Icon size={16} />
                {r.label}
              </button>
            );
          })}
        </div>

        <div className="sl-stack" style={{ gap: 8, padding: 12, borderRadius: 12, background: "#f8fafc" }}>
          <StarRow label="Exactitud de lo mostrado en Live" value={accuracy} onChange={setAccuracy} />
          <StarRow label="Comunicación del vendedor" value={communication} onChange={setCommunication} />
          <StarRow label="Velocidad de despacho" value={shippingSpeed} onChange={setShippingSpeed} />
          <StarRow label="Costo de envío y embalaje" value={packaging} onChange={setPackaging} />
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {QUICK_TAGS.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => appendTag(tag)}
              className="sl-cat-btn"
              style={{ fontSize: 11, padding: "4px 9px" }}
            >
              + {tag}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          maxLength={280}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Cuéntale a otros compradores cómo fue tu experiencia..."
          className="sl-textarea"
        />

        {error && <div className="sl-alert sl-alert-danger">{error}</div>}

        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" onClick={onClose} className="sl-btn sl-btn-light">
            Cancelar
          </button>
          <button type="submit" disabled={submitting} className="sl-btn sl-btn-primary">
            {submitting ? "Guardando..." : "Publicar calificación"}
          </button>
        </div>
      </form>
    </div>
  );
}
