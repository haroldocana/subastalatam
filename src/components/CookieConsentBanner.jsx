import React, { useEffect, useState } from "react";
import { ShieldCheck, SlidersHorizontal, X } from "lucide-react";
import {
  COOKIE_CONSENT_VERSION,
  getCookieConsent,
  initPixelsIfConsented,
  saveCookieConsent,
} from "../utils/marketingPixels";

export default function CookieConsentBanner({
  forceOpen = false,
  onCloseForceOpen,
  onConsentUpdated,
}) {
  const [savedConsent, setSavedConsent] = useState(() => getCookieConsent());
  const [showCustomize, setShowCustomize] = useState(false);
  const [analyticsChecked, setAnalyticsChecked] = useState(
    () => savedConsent?.analytics ?? true
  );
  const [marketingChecked, setMarketingChecked] = useState(
    () => savedConsent?.marketing ?? true
  );

  // Al iniciar la app, inicializa los píxeles solo si el usuario ya había aceptado marketing
  useEffect(() => {
    const existing = getCookieConsent();
    setSavedConsent(existing);
    if (existing) {
      setAnalyticsChecked(Boolean(existing.analytics));
      setMarketingChecked(Boolean(existing.marketing));
      initPixelsIfConsented();
    }
  }, []);

  useEffect(() => {
    if (forceOpen) {
      const latest = getCookieConsent();
      setAnalyticsChecked(latest ? Boolean(latest.analytics) : true);
      setMarketingChecked(latest ? Boolean(latest.marketing) : false);
      setShowCustomize(true);
    }
  }, [forceOpen]);

  const isVisible = forceOpen || !savedConsent;
  if (!isVisible) return null;

  function applySelection(next) {
    const saved = saveCookieConsent(next);
    setSavedConsent(saved);
    setShowCustomize(false);
    onConsentUpdated?.(saved);
    onCloseForceOpen?.();
  }

  return (
    <div
      role="dialog"
      aria-label="Preferencias de privacidad y cookies"
      style={{
        position: "fixed",
        left: 16,
        right: 16,
        bottom: 16,
        zIndex: 60,
        display: "flex",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      <div
        className="sl-panel sl-stack"
        style={{
          pointerEvents: "auto",
          width: "100%",
          maxWidth: 760,
          background: "#0f172a",
          color: "#f8fafc",
          border: "1px solid rgba(148, 163, 184, 0.35)",
          boxShadow: "0 20px 50px rgba(15, 23, 42, 0.45)",
          padding: 16,
          gap: 12,
          borderRadius: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: "rgba(37, 99, 235, 0.25)",
                color: "#93c5fd",
                display: "grid",
                placeItems: "center",
                flexShrink: 0,
              }}
            >
              <ShieldCheck size={18} />
            </div>
            <div>
              <strong style={{ fontSize: 14, display: "block" }}>
                Tu privacidad y cookies en SubastaLatam
              </strong>
              <p
                style={{
                  margin: "4px 0 0",
                  fontSize: 12.5,
                  color: "#cbd5e1",
                  lineHeight: 1.45,
                }}
              >
                Usamos cookies esenciales para tu sesión segura (JWT) y pagos PayPal. Con tu
                permiso, activamos analítica First-Party y píxeles de medición (Meta / TikTok)
                para mostrarte mejores subastas en vivo. Nunca compartimos tu DPI/NIT ni
                datos sensibles.
              </p>
            </div>
          </div>

          {forceOpen && (
            <button
              type="button"
              onClick={() => onCloseForceOpen?.()}
              aria-label="Cerrar preferencias de cookies"
              style={{
                background: "rgba(255,255,255,0.1)",
                color: "#f8fafc",
                border: "none",
                borderRadius: 8,
                width: 28,
                height: 28,
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>

        {showCustomize && (
          <div
            style={{
              background: "rgba(30, 41, 59, 0.9)",
              border: "1px solid rgba(148, 163, 184, 0.25)",
              borderRadius: 12,
              padding: 12,
              display: "grid",
              gap: 10,
              fontSize: 12.5,
            }}
          >
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <input type="checkbox" checked disabled style={{ marginTop: 2 }} />
              <span>
                <strong>Esenciales (siempre activas):</strong> inicio de sesión JWT, custodia
                PayPal, atribución antifraude y seguridad de subastas.
              </span>
            </label>

            <label
              style={{
                display: "flex",
                gap: 8,
                alignItems: "flex-start",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={analyticsChecked}
                onChange={(e) => setAnalyticsChecked(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                <strong>Analítica First-Party (ML):</strong> nos ayuda a recomendarte lotes y
                horarios de SubastaLatam Live según tus intereses sin vender tus datos.
              </span>
            </label>

            <label
              style={{
                display: "flex",
                gap: 8,
                alignItems: "flex-start",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={marketingChecked}
                onChange={(e) => setMarketingChecked(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                <strong>Marketing y medición (Meta Pixel / TikTok Pixel):</strong> mide si
                llegaste desde nuestras campañas o creadores para recordar próximos Lives.
              </span>
            </label>

            <div style={{ fontSize: 11, color: "#94a3b8" }}>
              Política versión <code>{COOKIE_CONSENT_VERSION}</code> · Puedes cambiar o
              revocar tu consentimiento en cualquier momento desde el pie de página.
            </div>
          </div>
        )}

        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <button
            type="button"
            onClick={() => setShowCustomize((v) => !v)}
            style={{
              background: "transparent",
              color: "#cbd5e1",
              border: "1px solid rgba(148, 163, 184, 0.4)",
              borderRadius: 10,
              padding: "8px 12px",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <SlidersHorizontal size={13} />
            {showCustomize ? "Ocultar opciones" : "Configurar"}
          </button>

          <button
            type="button"
            onClick={() => applySelection({ analytics: false, marketing: false })}
            style={{
              background: "rgba(255, 255, 255, 0.12)",
              color: "#f8fafc",
              border: "1px solid rgba(255, 255, 255, 0.18)",
              borderRadius: 10,
              padding: "8px 14px",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Solo esenciales
          </button>

          {showCustomize ? (
            <button
              type="button"
              onClick={() =>
                applySelection({
                  analytics: analyticsChecked,
                  marketing: marketingChecked,
                })
              }
              className="sl-btn sl-btn-primary"
              style={{ padding: "8px 14px", fontSize: 12.5 }}
            >
              Guardar selección
            </button>
          ) : (
            <button
              type="button"
              onClick={() => applySelection({ analytics: true, marketing: true })}
              className="sl-btn sl-btn-primary"
              style={{ padding: "8px 16px", fontSize: 12.5 }}
            >
              Aceptar todo
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
