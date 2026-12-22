import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  AlertTriangle,
  Upload,
  CheckCircle2,
  Sparkles,
  Lock,
} from "lucide-react";

/**
 * Compuerta antifraude PCI-Safe:
 * Valida DPI (13 dígitos en Guatemala + foto frontal) + Selfie sosteniendo DPI
 * + Titularidad de tarjeta (SOLO últimos 4 dígitos y foto con primeros 12 tapados).
 * NUNCA solicita ni guarda los 16 dígitos completos ni el CVV.
 */
export default function CardDpiVerificationGate({
  apiUrl,
  currentUser,
  country,
  onStatusChange,
}) {
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const [documentType, setDocumentType] = useState(
    country?.code === "GT" ? "DPI" : "CEDULA"
  );
  const [documentNumber, setDocumentNumber] = useState("");
  const [declaredFullName, setDeclaredFullName] = useState(
    currentUser?.full_name || currentUser?.name || ""
  );
  const [cardholderName, setCardholderName] = useState(
    currentUser?.full_name || currentUser?.name || ""
  );
  const [cardBrand, setCardBrand] = useState("VISA");
  const [cardLast4, setCardLast4] = useState("");
  const [issuingBank, setIssuingBank] = useState("");

  const [dpiFront, setDpiFront] = useState(null);
  const [selfieDpi, setSelfieDpi] = useState(null);
  const [cardMaskedPhoto, setCardMaskedPhoto] = useState(null);

  async function loadStatus() {
    if (!apiUrl || !currentUser?.id) return;
    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/payments/kyc-card/status`);
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setStatusData(data);
        onStatusChange?.(Boolean(data.verified), data);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatus();
  }, [apiUrl, currentUser?.id]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setFeedback("");

    const cleanLast4 = cardLast4.replace(/\D/g, "");
    if (!/^\d{4}$/.test(cleanLast4)) {
      setError(
        "Por seguridad PCI-DSS escribe únicamente los ÚLTIMOS 4 dígitos de tu tarjeta."
      );
      return;
    }
    if (!dpiFront) {
      setError("Adjunta la foto frontal nítida de tu DPI / documento oficial.");
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("countryCode", country?.code || "GT");
      fd.append("documentType", documentType);
      fd.append("documentNumber", documentNumber.trim());
      fd.append("declaredFullName", declaredFullName.trim());
      fd.append("cardholderName", cardholderName.trim());
      fd.append("cardBrand", cardBrand);
      fd.append("cardLast4", cleanLast4);
      fd.append("issuingBank", issuingBank.trim());
      fd.append("dpiFront", dpiFront);
      if (selfieDpi) fd.append("selfieDpi", selfieDpi);
      if (cardMaskedPhoto) fd.append("cardMaskedPhoto", cardMaskedPhoto);

      const res = await fetch(`${apiUrl}/api/payments/kyc-card/submit`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data.error || "No se pudo enviar la validación de DPI con tarjeta."
        );
      }
      setFeedback(data.message || "Validación enviada.");
      await loadStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!currentUser?.id) return null;

  if (loading && !statusData) {
    return (
      <div className="sl-panel" style={{ fontSize: 12, padding: 10 }}>
        Verificando estado de seguridad DPI + Tarjeta...
      </div>
    );
  }

  if (statusData?.verified) {
    return (
      <div
        className="sl-panel"
        style={{
          padding: 10,
          background: "#ecfdf5",
          borderColor: "#86efac",
          color: "#065f46",
          fontSize: 12,
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <ShieldCheck size={16} />
        <div>
          <strong>Identidad DPI + Tarjeta verificada</strong>
          {statusData.verifiedCardLast4 && (
            <span>
              {" "}
              ({statusData.verifiedCardBrand || "TARJETA"} ••••
              {statusData.verifiedCardLast4})
            </span>
          )}
          . Puedes pagar con Visa/Mastercard local con protección antifraude activa.
        </div>
      </div>
    );
  }

  const latest = statusData?.latestSubmission || null;

  return (
    <div
      className="sl-panel sl-stack"
      style={{
        gap: 10,
        background: "#fffbeb",
        borderColor: "#f59e0b",
        padding: 14,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Lock size={17} color="#b45309" />
        <div>
          <strong style={{ fontSize: 13.5, color: "#92400e" }}>
            Seguridad obligatoria: Validación de DPI + Titularidad de Tarjeta
          </strong>
          <p className="sl-card-meta" style={{ margin: "2px 0 0", color: "#78350f" }}>
            Para evitar tarjetas robadas y contracargos, validamos una sola vez que tu
            DPI coincide con el titular de tu tarjeta.{" "}
            <strong>NUNCA pedimos los 16 dígitos completos ni tu CVV.</strong>
          </p>
        </div>
      </div>

      {latest && latest.status === "PENDING_REVIEW" && (
        <div
          style={{
            padding: 10,
            borderRadius: 9,
            background: "#eff6ff",
            border: "1px solid #93c5fd",
            fontSize: 12,
            color: "#1e3a8a",
          }}
        >
          <Sparkles size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />
          <strong>Expediente #{latest.id} en revisión rápida</strong> (
          {latest.document_type} {latest.document_number_masked} · {latest.card_brand}{" "}
          ••••{latest.card_last4} · Coincidencia nombre: {latest.name_match_score}% ·
          Riesgo IA: {latest.risk_score}/100). En cuanto el administrador lo apruebe se
          habilitará tu pago con tarjeta local.
        </div>
      )}

      {latest && (latest.status === "REJECTED" || latest.status === "REVOKED") && (
        <div
          style={{
            padding: 10,
            borderRadius: 9,
            background: "#fff1f2",
            border: "1px solid #fecdd3",
            fontSize: 12,
            color: "#9f1239",
          }}
        >
          <AlertTriangle size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />
          Tu verificación anterior fue rechazada:{" "}
          <strong>{latest.admin_notes || "Verifica tus datos e intenta de nuevo."}</strong>
        </div>
      )}

      {error && (
        <div
          style={{
            padding: 9,
            borderRadius: 8,
            background: "#fff1f2",
            border: "1px solid #fecdd3",
            color: "#9f1239",
            fontSize: 12,
          }}
        >
          {error}
        </div>
      )}

      {feedback && (
        <div
          style={{
            padding: 9,
            borderRadius: 8,
            background: "#ecfdf5",
            border: "1px solid #86efac",
            color: "#065f46",
            fontSize: 12,
          }}
        >
          <CheckCircle2 size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />
          {feedback}
        </div>
      )}

      {latest?.status !== "PENDING_REVIEW" && (
        <form onSubmit={handleSubmit} className="sl-stack" style={{ gap: 9 }}>
          <div className="sl-grid-2" style={{ gap: 8 }}>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                Tipo de documento *
              </label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                className="sl-select"
              >
                <option value="DPI">DPI (Guatemala - 13 dígitos)</option>
                <option value="PASAPORTE">Pasaporte</option>
                <option value="CEDULA">Cédula / DUI / DNI</option>
                <option value="INE">INE (México)</option>
              </select>
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                Número de DPI / Documento *
              </label>
              <input
                type="text"
                value={documentNumber}
                onChange={(e) => setDocumentNumber(e.target.value)}
                placeholder={country?.code === "GT" ? "Ej. 2451123450101" : "Número oficial"}
                className="sl-input"
                required
              />
            </div>
          </div>

          <div className="sl-grid-2" style={{ gap: 8 }}>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                Nombre completo tal como aparece en tu DPI *
              </label>
              <input
                type="text"
                value={declaredFullName}
                onChange={(e) => setDeclaredFullName(e.target.value)}
                className="sl-input"
                required
              />
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                Nombre impreso en tu tarjeta *
              </label>
              <input
                type="text"
                value={cardholderName}
                onChange={(e) => setCardholderName(e.target.value)}
                className="sl-input"
                required
              />
            </div>
          </div>

          <div className="sl-grid-2" style={{ gap: 8 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <div style={{ flex: 1 }}>
                <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                  Marca *
                </label>
                <select
                  value={cardBrand}
                  onChange={(e) => setCardBrand(e.target.value)}
                  className="sl-select"
                >
                  <option value="VISA">VISA</option>
                  <option value="MASTERCARD">MASTERCARD</option>
                  <option value="AMEX">AMEX</option>
                </select>
              </div>
              <div style={{ flex: 1 }}>
                <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                  Últimos 4 dígitos *
                </label>
                <input
                  type="text"
                  maxLength={4}
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="Ej. 4821"
                  className="sl-input"
                  required
                />
              </div>
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                Banco emisor (ej. BI, BAC, Banrural)
              </label>
              <input
                type="text"
                value={issuingBank}
                onChange={(e) => setIssuingBank(e.target.value)}
                placeholder="Banco Industrial"
                className="sl-input"
              />
            </div>
          </div>

          <div className="sl-grid-2" style={{ gap: 8 }}>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                1. Foto frontal nítida del DPI *
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setDpiFront(e.target.files?.[0] || null)}
                className="sl-input"
                required
              />
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
                2. Selfie sosteniendo tu DPI (recomendado)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setSelfieDpi(e.target.files?.[0] || null)}
                className="sl-input"
              />
            </div>
          </div>

          <div>
            <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 3 }}>
              3. Foto de tu tarjeta TAPANDO los primeros 12 dígitos y CVV (solo visibles tu nombre y últimos 4 dígitos)
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setCardMaskedPhoto(e.target.files?.[0] || null)}
              className="sl-input"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="sl-btn sl-btn-primary"
            style={{ background: "#b45309" }}
          >
            <Upload size={15} />
            {submitting
              ? "Validando DPI y tarjeta con Gemini IA..."
              : "Enviar validación antifraude DPI + Tarjeta"}
          </button>
        </form>
      )}
    </div>
  );
}
