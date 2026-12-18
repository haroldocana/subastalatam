import React, { useEffect } from "react";
import { Trophy, X, Printer, PackageCheck } from "lucide-react";

export default function LiveWonModal({
  open,
  onClose,
  item,
  winnerLabel = "Ganador confirmado",
  captureId = "",
  formattedAmount = "",
  formattedShipping = "",
  onPrintReceipt,
  onGoToPurchases,
}) {
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(e) {
      if (e.key === "Escape") onClose?.();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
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
        background: "rgba(15, 23, 42, 0.74)",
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
          maxWidth: 440,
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
          <h2 style={{ margin: 0, fontSize: 24, fontWeight: 900 }}>¡Subasta ganada!</h2>
          <p style={{ margin: "6px 0 0", fontSize: 13, color: "#cbd5e1" }}>
            Cobro en proceso · Ganador: <strong>{winnerLabel}</strong>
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
          {captureId && (
            <div style={{ color: "#93c5fd", marginTop: 4 }}>
              <strong>Captura:</strong> <code>{captureId}</code>
            </div>
          )}
          {item.materialOrSpec && (
            <div style={{ color: "#cbd5e1", marginTop: 2 }}>{item.materialOrSpec}</div>
          )}
          <div style={{ marginTop: 6, color: "#34d399", fontWeight: 800 }}>
            Ganado por: {formattedAmount || "Monto confirmado"}
            {formattedShipping ? ` + Envío (${formattedShipping})` : ""}
          </div>
        </div>

        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {onPrintReceipt && (
            <button
              type="button"
              onClick={onPrintReceipt}
              className="sl-btn sl-btn-primary"
              style={{ flex: 1, minWidth: 140 }}
            >
              <Printer size={14} />
              Recibo / Etiqueta POS
            </button>
          )}
          {onGoToPurchases && (
            <button
              type="button"
              onClick={() => {
                onClose?.();
                onGoToPurchases();
              }}
              className="sl-btn sl-btn-accent"
              style={{ flex: 1, minWidth: 140 }}
            >
              <PackageCheck size={14} />
              Ver tracking
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="sl-btn sl-btn-ghost-white"
            style={{ width: "100%" }}
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
