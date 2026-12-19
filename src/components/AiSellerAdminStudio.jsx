### Mejoras y correcciones aplicadas a `AiSellerAdminStudio.jsx`

1. **Bug corregido en `LISTING_DRAFT` (`priceLocal` → `price`):** `App.jsx` enviaba `priceLocal`, pero `server.js` lee `payload.price`, por lo que `suggestedMinOffer` siempre salía `null`. Ahora se normaliza `price` automáticamente.
2. **Bug corregido al renderizar resultados de `LISTING_DRAFT`:** antes, como `LISTING_DRAFT` no devuelve `summary` ni `reply`, mostraba un `JSON.stringify(result)` crudo. Ahora renderiza de forma estructurada `suggestedTitle`, `suggestedSpec`, `suggestedMinOffer`, `shippingTip`, `riskLevel`, `flags` y `advisoryOnly`.
3. **Envío con `Enter` y chips rápidos:** se convirtió la barra de consulta en `<form>` y se añadieron accesos rápidos específicos para modo **Vendedor** y **Admin**.
4. **Robustez de red y UX:** `AbortController` para cancelar solicitudes previas, `parseSafeJson`, botones de **Copiar**, **Limpiar** y confirmación visual al aplicar el borrador o publicar en el chat Live.
5. **Respaldo local estructurado:** si falta `VITE_API_URL`, genera sugerencias útiles con el mismo formato del backend para poder probar **Aplicar al formulario** y **Publicar en chat Live** sin errores.

---

### `src/components/AiSellerAdminStudio.jsx` actualizado

```jsx
import React, { useEffect, useRef, useState } from "react";
import {
  Sparkles,
  ShieldAlert,
  Send,
  CheckCircle2,
  Copy,
  Check,
  AlertCircle,
  Truck,
  MessageSquare,
  Trash2,
} from "lucide-react";

const SELLER_QUICK_PROMPTS = [
  "¿Aceptan pago con PayPal y envío combinado?",
  "¿Cuál es la condición exacta, talla y garantía?",
  "¿En cuánto tiempo llega el paquete por courier?",
];

const ADMIN_QUICK_PROMPTS = [
  "Priorizar expedientes con diferencia de país",
  "Revisar alertas de entregas y guías sin recolección",
  "Resumen ejecutivo de riesgo operativo",
];

async function parseSafeJson(res) {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
  }
}

function getRiskBadgeStyle(risk = "") {
  const r = String(risk).toUpperCase();
  if (r === "ALTO") {
    return { background: "#fff1f2", color: "#9f1239", border: "1px solid #fecdd3" };
  }
  if (r === "MODERADO") {
    return { background: "#fffbeb", color: "#92400e", border: "1px solid #fcd34d" };
  }
  return { background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0" };
}

function buildLocalFallback(task, { country, draftContext, adminContext, prompt }) {
  const code = country?.code || "GT";
  const currency = country?.currency || "GTQ";

  if (task === "LISTING_DRAFT") {
    const basePrice = Number(draftContext?.price ?? draftContext?.priceLocal) || 0;
    return {
      source: "local-fallback",
      suggestedTitle:
        String(draftContext?.title || "").trim() ||
        `Lote verificado ${draftContext?.category || "SubastaLatam"} (${code})`,
      suggestedSpec:
        String(draftContext?.spec || "").trim() ||
        `Condición: ${draftContext?.condition || "Verificado"} · Pago protegido PayPal en ${currency}`,
      suggestedMinOffer: basePrice > 0 ? Number((basePrice * 0.85).toFixed(2)) : null,
      shippingTip:
        "Destaca condición real, moneda local y opción de envío combinado para cerrar más rápido.",
    };
  }

  if (task === "LIVE_SELLER_REPLY") {
    const title = String(draftContext?.title || "este lote").trim();
    return {
      source: "local-fallback",
      reply: `Sobre ${title}: aceptamos pago protegido con PayPal en ${currency}, enviamos por courier verificado en ${code}${
        prompt ? ` y confirmamos tu consulta ("${prompt}")` : ""
      }.`,
      recommendation:
        "Confirma medidas/condición en cámara antes de cerrar la cuenta regresiva.",
    };
  }

  if (task === "DISPATCH_TRACKING_AUDIT") {
    return {
      source: "local-fallback",
      advisoryOnly: true,
      riskLevel: "MODERADO",
      flags: ["LOCAL_PREVIEW_MODE"],
      summary: `Revisión logística orientativa (${code}): verifica guías sin evento PICKED_UP y confirma firma HMAC antes de liberar fondos.`,
      recommendation:
        "Configura VITE_API_URL para auditar eventos reales de tracking desde el backend.",
    };
  }

  return {
    source: "local-fallback",
    advisoryOnly: true,
    riskLevel: Number(adminContext?.applicationsCount || 0) > 0 ? "MODERADO" : "BAJO",
    summary: `Resumen local (${code}): ${adminContext?.applicationsCount ?? 0} solicitud(es), ${
      adminContext?.listingsCount ?? 0
    } lote(s) y ${adminContext?.carriersCount ?? 0} courier(s).`,
    recommendation:
      "Prioriza expedientes con discrepancia de país y verifica guías antes de cerrar disputas.",
  };
}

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
  const [activeTask, setActiveTask] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [actionNotice, setActionNotice] = useState("");
  const [history, setHistory] = useState([]);
  const abortRef = useRef(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  function buildHeaders() {
    const headers = { "Content-Type": "application/json" };
    if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
    if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);
    return headers;
  }

  function normalizeSellerPayload(extra = {}) {
    const merged = { ...draftContext, ...extra };
    const numericPrice = Number(merged.price ?? merged.priceLocal);
    return {
      ...merged,
      price: Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : 0,
    };
  }

  async function runTask(task, extraPayload = {}) {
    abortRef.current?.abort();
    setError("");
    setActionNotice("");
    setActiveTask(task);

    if (!apiUrl) {
      const fallback = buildLocalFallback(task, {
        country,
        draftContext: normalizeSellerPayload(extraPayload),
        adminContext,
        prompt: extraPayload.question || extraPayload.prompt || promptInput,
      });
      setResult(fallback);
      setHistory((prev) => [{ task, result: fallback, at: new Date().toLocaleTimeString("es-419") }, ...prev].slice(0, 4));
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const payloadBody =
        task === "LISTING_DRAFT" || task === "LIVE_SELLER_REPLY"
          ? normalizeSellerPayload(extraPayload)
          : extraPayload;

      const res = await fetch(`${apiUrl}/api/ai/assist`, {
        method: "POST",
        headers: buildHeaders(),
        signal: controller.signal,
        body: JSON.stringify({
          task,
          payload: {
            countryCode: country?.code || "GT",
            currencyCode: country?.currency || "GTQ",
            ...payloadBody,
          },
        }),
      });

      const data = await parseSafeJson(res);
      if (!res.ok) {
        setError(data.error || "No se pudo consultar la asistencia IA.");
        return;
      }

      const finalResult = data.result || data;
      setResult(finalResult);
      setHistory((prev) =>
        [
          {
            task,
            result: finalResult,
            at: new Date().toLocaleTimeString("es-419", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
          ...prev,
        ].slice(0, 4)
      );
    } catch (err) {
      if (err.name === "AbortError") return;
      setError(`Error de red con IA: ${err.message}`);
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
        setActiveTask("");
      }
    }
  }

  function handleFormSubmit(e) {
    e.preventDefault();
    runTask(isSeller ? "LIVE_SELLER_REPLY" : "ADMIN_RISK_DIGEST", {
      ...(isSeller ? draftContext : adminContext),
      question: promptInput.trim(),
      prompt: promptInput.trim(),
    });
  }

  async function handleCopyResult() {
    if (!result) return;
    const text =
      result.reply ||
      result.summary ||
      [result.suggestedTitle, result.suggestedSpec, result.shippingTip]
        .filter(Boolean)
        .join(" · ") ||
      result.note ||
      "";
    if (!text) return;
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  const isSeller = mode === "SELLER";
  const quickPrompts = isSeller ? SELLER_QUICK_PROMPTS : ADMIN_QUICK_PROMPTS;
  const hasDraftFields = Boolean(
    result?.suggestedTitle ||
      result?.suggestedSpec ||
      result?.suggestedMinOffer != null
  );
  const replyText = result?.reply || result?.summary || "";

  return (
    <div className="sl-panel sl-stack" style={{ gap: 12 }}>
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
          <p
            className="sl-card-cat"
            style={{ color: isSeller ? "var(--accent)" : "var(--brand)" }}
          >
            {isSeller ? "Copiloto IA del Vendedor" : "Copiloto IA de Administración"} ·{" "}
            {country?.flag || "🌎"} {country?.code || "GT"} ({country?.currency || "GTQ"})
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
              {loading && activeTask === "LISTING_DRAFT"
                ? "Optimizando..."
                : "Optimizar borrador"}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                runTask("LIVE_SELLER_REPLY", {
                  ...draftContext,
                  question: promptInput.trim() || "¿Talla, envío y pago con PayPal?",
                })
              }
              className="sl-btn sl-btn-primary"
            >
              <MessageSquare size={14} />
              {loading && activeTask === "LIVE_SELLER_REPLY"
                ? "Redactando..."
                : "Respuesta Live IA"}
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
              {loading && activeTask === "ADMIN_RISK_DIGEST"
                ? "Analizando..."
                : "Resumen de riesgo IA"}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                runTask("DISPATCH_TRACKING_AUDIT", {
                  recentLogs: adminContext.recentLogs || [],
                  note: promptInput.trim(),
                })
              }
              className="sl-btn sl-btn-light"
            >
              <Truck size={14} />
              {loading && activeTask === "DISPATCH_TRACKING_AUDIT"
                ? "Auditando..."
                : "Auditar logística IA"}
            </button>
          </div>
        )}
      </div>

      {/* Accesos rápidos */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {quickPrompts.map((qp) => (
          <button
            key={qp}
            type="button"
            disabled={loading}
            onClick={() => {
              setPromptInput(qp);
              runTask(isSeller ? "LIVE_SELLER_REPLY" : "ADMIN_RISK_DIGEST", {
                ...(isSeller ? draftContext : adminContext),
                question: qp,
                prompt: qp,
              });
            }}
            className="sl-cat-btn"
          >
            {qp}
          </button>
        ))}
      </div>

      <form onSubmit={handleFormSubmit} style={{ display: "flex", gap: 8 }}>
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
        <button type="submit" disabled={loading} className="sl-btn sl-btn-dark">
          <Send size={14} />
          {loading ? "Pensando..." : "Consultar"}
        </button>
      </form>

      {error && (
        <div className="sl-alert sl-alert-danger">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {actionNotice && (
        <div className="sl-alert sl-alert-ok">
          <CheckCircle2 size={15} />
          <span>{actionNotice}</span>
        </div>
      )}

      {result && (
        <div
          className="sl-panel sl-stack"
          style={{
            padding: 13,
            background: "#eff6ff",
            borderColor: "#bfdbfe",
            gap: 10,
            fontSize: 12.5,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <strong>Resultado IA ({result.source || "backend"})</strong>
              {result.riskLevel && (
                <span
                  style={{
                    ...getRiskBadgeStyle(result.riskLevel),
                    padding: "2px 8px",
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 800,
                  }}
                >
                  Riesgo {result.riskLevel}
                </span>
              )}
              {result.advisoryOnly && (
                <span className="sl-card-meta" style={{ fontSize: 11 }}>
                  Solo orientativo · Sin autoaprobación
                </span>
              )}
            </div>

            <div style={{ display: "inline-flex", gap: 6 }}>
              <button
                type="button"
                onClick={handleCopyResult}
                className="sl-btn sl-btn-light"
                style={{ minHeight: 28, padding: "4px 9px", fontSize: 11.5 }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? "Copiado" : "Copiar"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setActionNotice("");
                }}
                aria-label="Limpiar resultado IA"
                className="sl-btn sl-btn-light"
                style={{ minHeight: 28, padding: "4px 8px" }}
              >
                <Trash2 size={12} />
              </button>
            </div>
          </div>

          {(result.summary || result.reply || result.note) && (
            <p style={{ margin: 0, color: "#1e293b", lineHeight: 1.5 }}>
              {result.summary || result.reply || result.note}
            </p>
          )}

          {hasDraftFields && (
            <div
              style={{
                display: "grid",
                gap: 6,
                padding: 10,
                borderRadius: 10,
                background: "#ffffff",
                border: "1px solid #dbeafe",
                fontSize: 12,
              }}
            >
              {result.suggestedTitle && (
                <div>
                  <strong>Título sugerido:</strong> {result.suggestedTitle}
                </div>
              )}
              {result.suggestedSpec && (
                <div>
                  <strong>Especificaciones:</strong> {result.suggestedSpec}
                </div>
              )}
              {result.suggestedMinOffer != null && (
                <div>
                  <strong>Oferta mínima sugerida:</strong> {country?.currency || "GTQ"}{" "}
                  {result.suggestedMinOffer}
                </div>
              )}
              {result.shippingTip && (
                <div style={{ color: "var(--muted)" }}>
                  <strong>Consejo de despacho:</strong> {result.shippingTip}
                </div>
              )}
            </div>
          )}

          {Array.isArray(result.flags) && result.flags.length > 0 && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {result.flags.map((flag, i) => (
                <code key={`${flag}-${i}`}>{flag}</code>
              ))}
            </div>
          )}

          {result.recommendation && (
            <div className="sl-card-meta">
              Recomendación: {result.recommendation}
            </div>
          )}

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {isSeller && onApplyDraft && hasDraftFields && (
              <button
                type="button"
                onClick={() => {
                  onApplyDraft(result);
                  setActionNotice("Sugerencias de IA aplicadas al formulario de publicación.");
                }}
                className="sl-btn sl-btn-accent"
              >
                <CheckCircle2 size={14} /> Aplicar al formulario
              </button>
            )}
            {isSeller && onPostLiveReply && replyText && (
              <button
                type="button"
                onClick={() => {
                  onPostLiveReply(replyText);
                  setActionNotice("Respuesta publicada en el chat de SubastaLatam Live.");
                }}
                className="sl-btn sl-btn-dark"
              >
                <MessageSquare size={14} /> Publicar en chat Live
              </button>
            )}
          </div>
        </div>
      )}

      {history.length > 1 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 11.5 }}>
          <span style={{ color: "var(--muted)", fontWeight: 700 }}>Recientes:</span>
          {history.map((item, idx) => (
            <button
              key={`${item.task}-${item.at}-${idx}`}
              type="button"
              onClick={() => {
                setResult(item.result);
                setActionNotice("");
              }}
              className="sl-cat-btn"
              style={{ padding: "4px 10px", fontSize: 11 }}
            >
              {item.task} ({item.at})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
```
