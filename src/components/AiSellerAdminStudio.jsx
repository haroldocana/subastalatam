import React, { useState } from "react";
import { Sparkles, ShieldAlert, Send, CheckCircle2 } from "lucide-react";

export default function AiSellerAdminStudio({
  mode = "SELLER", // "SELLER" | "ADMIN"
  country,
  apiUrl = "",
  currentUser = null,
  draftContext = {},
  adminContext = {},
  onApplyDraft,
  onPostLiveReply,
}) {
  const [promptInput, setPromptInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  function buildHeaders() {
    const headers = { "Content-Type": "application/json" };
    if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
    if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);
    return headers;
  }

  async function runTask(task, extraPayload = {}) {
    setError("");
    setResult(null);

    if (!apiUrl) {
      setResult({
        source: "local-fallback",
        summary:
          mode === "SELLER"
            ? "Sugerencia: destaca condición, moneda local y envío combinado en el título."
            : "Sugerencia: prioriza expedientes con discrepancia de país y verifica guía antes de cerrar disputas.",
      });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/ai/assist`, {
        method: "POST",
        headers: buildHeaders(),
        body: JSON.stringify({
          task,
          payload: {
            countryCode: country?.code || "GT",
            currencyCode: country?.currency || "GTQ",
            ...extraPayload,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "No se pudo consultar la asistencia IA.");
        return;
      }
      setResult(data.result || data);
    } catch (err) {
      setError(`Error de red con IA: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  const isSeller = mode === "SELLER";

  return (
    <div className="sl-panel sl-stack" style={{ gap: 12 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div>
          <p
            className="sl-card-cat"
            style={{ color: isSeller ? "var(--accent)" : "var(--brand)" }}
          >
            {isSeller ? "Copiloto IA del Vendedor" : "Copiloto IA de Administración"}
          </p>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
            {isSeller
              ? "Optimiza lote, precio mínimo y respuestas en vivo"
              : "Auditoría de riesgo, bitácoras y escalamiento"}
          </h3>
        </div>

        {isSeller ? (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={loading}
              onClick={() => runTask("LISTING_DRAFT", draftContext)}
              className="sl-btn sl-btn-light"
            >
              <Sparkles size={14} />
              Optimizar borrador
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                runTask("LIVE_SELLER_REPLY", {
                  ...draftContext,
                  question: promptInput || "¿Talla, envío y pago con PayPal?",
                })
              }
              className="sl-btn sl-btn-primary"
            >
              Respuesta Live IA
            </button>
          </div>
        ) : (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={loading}
              onClick={() => runTask("ADMIN_RISK_DIGEST", adminContext)}
              className="sl-btn sl-btn-primary"
            >
              <ShieldAlert size={14} />
              Resumen de riesgo IA
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                runTask("DISPATCH_TRACKING_AUDIT", {
                  recentLogs: adminContext.recentLogs || [],
                  note: promptInput,
                })
              }
              className="sl-btn sl-btn-light"
            >
              Auditar logística IA
            </button>
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <input
          type="text"
          value={promptInput}
          onChange={(e) => setPromptInput(e.target.value)}
          placeholder={
            isSeller
              ? "Pregunta de un comprador en el Live o instrucción para el lote..."
              : "Instrucción o caso a resumir para auditoría..."
          }
          className="sl-input"
        />
        <button
          type="button"
          disabled={loading}
          onClick={() =>
            runTask(isSeller ? "LIVE_SELLER_REPLY" : "ADMIN_RISK_DIGEST", {
              ...(isSeller ? draftContext : adminContext),
              prompt: promptInput,
            })
          }
          className="sl-btn sl-btn-dark"
        >
          <Send size={14} />
          {loading ? "Pensando..." : "Consultar"}
        </button>
      </div>

      {error && (
        <div
          className="sl-panel"
          style={{
            padding: 10,
            background: "#fff1f2",
            borderColor: "#fecdd3",
            color: "#9f1239",
            fontSize: 12,
          }}
        >
          {error}
        </div>
      )}

      {result && (
        <div
          className="sl-panel sl-stack"
          style={{
            padding: 12,
            background: "#eff6ff",
            borderColor: "#bfdbfe",
            gap: 8,
            fontSize: 12.5,
          }}
        >
          <div>
            <strong>Resultado IA ({result.source || "backend"}):</strong>{" "}
            {result.summary || result.reply || result.note || JSON.stringify(result)}
          </div>
          {result.recommendation && (
            <div className="sl-card-meta">
              Recomendación: {result.recommendation}
            </div>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {isSeller &&
              onApplyDraft &&
              (result.suggestedTitle ||
                result.suggestedSpec ||
                result.suggestedMinOffer) && (
                <button
                  type="button"
                  onClick={() => onApplyDraft(result)}
                  className="sl-btn sl-btn-accent"
                >
                  <CheckCircle2 size={14} /> Aplicar al formulario
                </button>
              )}
            {isSeller && onPostLiveReply && (result.reply || result.summary) && (
              <button
                type="button"
                onClick={() => onPostLiveReply(result.reply || result.summary)}
                className="sl-btn sl-btn-dark"
              >
                Publicar en chat Live
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
