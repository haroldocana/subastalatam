import React, { useEffect } from "react";
import { Trophy, X, Printer } from "lucide-react";

export default function LiveWonModal({
  open,
  onClose,
  item,
  winnerLabel = "Ganador confirmado",
  formattedAmount = "",
  formattedShipping = "",
  onPrintReceipt,
}) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(e) {
      if (e.key === "Escape") onClose?.();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open || !item) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Subasta ganada en vivo"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.72)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 50,
        padding: 16,
      }}
    >
      <div
        className="sl-panel sl-stack"
        style={{
          maxWidth: 420,
          width: "100%",
          background: "#111827",
          color: "#ffffff",
          border: "1px solid rgba(255,255,255,0.16)",
          gap: 14,
          position: "relative",
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          style={{
            position: "absolute",
            top: 12,
            right: 12,
            background: "rgba(255,255,255,0.1)",
            color: "#ffffff",
            border: "none",
            borderRadius: 999,
            width: 30,
            height: 30,
            display: "grid",
            placeItems: "center",
            cursor: "pointer",
          }}
        >
          <X size={16} />
        </button>

        <div style={{ display: "grid", placeItems: "center", paddingTop: 6 }}>
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: 999,
              background: "rgba(250, 204, 21, 0.16)",
              display: "grid",
              placeItems: "center",
              color: "#facc15",
            }}
          >
            <Trophy size={36} />
          </div>
        </div>

        <div style={{ textAlign: "center" }}>
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 900 }}>You won!</h2>
          <p style={{ margin: "6px 0 0", fontSize: 13, color: "#cbd5e1" }}>
            We&apos;re processing your payment now. · Ganador:{" "}
            <strong>{winnerLabel}</strong>
          </p>
        </div>

        <div
          style={{
            padding: 12,
            borderRadius: 12,
            background: "rgba(255,255,255,0.06)",
            fontSize: 12,
            lineHeight: 1.5,
          }}
        >
          <div>
            <strong>Código:</strong> {item.itemCode || item.id} ·{" "}
            <strong>Categoría:</strong> {item.category}
          </div>
          <div>
            <strong>Producto:</strong> {item.title}
          </div>
          {item.materialOrSpec && (
            <div style={{ color: "#cbd5e1", marginTop: 2 }}>{item.materialOrSpec}</div>
          )}
          <div style={{ marginTop: 6, color: "#34d399", fontWeight: 800 }}>
            Ganado por: {formattedAmount || "Monto confirmado"}
            {formattedShipping ? ` + Shipping (${formattedShipping})` : ""}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          {onPrintReceipt && (
            <button
              type="button"
              onClick={onPrintReceipt}
              className="sl-btn sl-btn-primary"
              style={{ flex: 1 }}
            >
              <Printer size={14} />
              Recibo / Etiqueta POS
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="sl-btn sl-btn-ghost-white"
            style={{ flex: 1 }}
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
