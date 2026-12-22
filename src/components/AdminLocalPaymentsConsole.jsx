import React, { useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Sparkles,
  RefreshCw,
  PlusCircle,
  Eye,
} from "lucide-react";

export default function AdminLocalPaymentsConsole({ apiUrl, isAdmin }) {
  const [bankAccounts, setBankAccounts] = useState([]);
  const [proofs, setProofs] = useState([]);
  const [kycItems, setKycItems] = useState([]);
  const [kycFilter, setKycFilter] = useState("PENDING_REVIEW");
  const [kycNotesById, setKycNotesById] = useState({});
  const [reviewingKycId, setReviewingKycId] = useState(null);
  const [statusFilter, setStatusFilter] = useState("PENDING_REVIEW");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  // Formulario de cuenta bancaria recaudadora
  const [bankCountry, setBankCountry] = useState("GT");
  const [bankCurrency, setBankCurrency] = useState("GTQ");
  const [bankName, setBankName] = useState("");
  const [accountType, setAccountType] = useState("Monetaria");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [instructions, setInstructions] = useState(
    "Incluye tu código SL en el concepto de la transferencia y sube la captura de la boleta."
  );
  const [savingBank, setSavingBank] = useState(false);

  // Revisión de boletas
  const [notesByProof, setNotesByProof] = useState({});
  const [verifiedAmountByProof, setVerifiedAmountByProof] = useState({});
  const [reviewingId, setReviewingId] = useState(null);
  const [previewImgUrl, setPreviewImgUrl] = useState("");
  const [previewTitle, setPreviewTitle] = useState("");

  async function loadAll(nextFilter = statusFilter) {
    if (!apiUrl || !isAdmin) return;
    setLoading(true);
    setError("");
    try {
      const [bRes, pRes, kRes] = await Promise.all([
        fetch(`${apiUrl}/api/admin/payments/bank-accounts`),
        fetch(
          `${apiUrl}/api/admin/payments/local-proofs?status=${encodeURIComponent(
            nextFilter
          )}`
        ),
        fetch(
          `${apiUrl}/api/admin/payments/kyc-card?status=${encodeURIComponent(
            kycFilter
          )}`
        ),
      ]);
      const bData = await bRes.json().catch(() => ({}));
      const pData = await pRes.json().catch(() => ({}));
      const kData = await kRes.json().catch(() => ({}));
      if (bRes.ok) setBankAccounts(bData.bankAccounts || []);
      else if (bData.error) setError(bData.error);

      if (pRes.ok) setProofs(pData.proofs || []);
      else if (pData.error) setError(pData.error);

      if (kRes.ok) setKycItems(kData.verifications || []);
    } catch (err) {
      setError(`Error cargando pagos locales Admin: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll(statusFilter);
  }, [apiUrl, isAdmin, statusFilter, kycFilter]);

  async function handleSaveBankAccount(e) {
    e.preventDefault();
    setError("");
    setFeedback("");
    setSavingBank(true);
    try {
      const res = await fetch(`${apiUrl}/api/admin/payments/bank-accounts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          countryCode: bankCountry,
          currencyCode: bankCurrency,
          bankName,
          accountType,
          accountNumber,
          accountHolder,
          instructions,
          isActive: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo guardar la cuenta bancaria.");
      }
      setFeedback(`Cuenta ${bankName} (${bankCurrency}) guardada y activa.`);
      setBankName("");
      setAccountNumber("");
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingBank(false);
    }
  }

  async function handleToggleBank(id) {
    setError("");
    try {
      const res = await fetch(
        `${apiUrl}/api/admin/payments/bank-accounts/${id}/toggle`,
        { method: "PATCH" }
      );
      if (res.ok) await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleReviewProof(proof, decision) {
    setError("");
    setFeedback("");
    setReviewingId(proof.id);
    try {
      const res = await fetch(
        `${apiUrl}/api/admin/payments/local-proofs/${proof.id}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            verifiedAmount:
              verifiedAmountByProof[proof.id] || proof.declared_amount,
            adminNotes: notesByProof[proof.id] || "",
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo procesar la boleta.");
      }
      setFeedback(data.message || "Boleta procesada.");
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setReviewingId(null);
    }
  }

  async function handleOpenReceiptPreview(proof) {
    if (!proof.receipt_image_url) return;
    setError("");
    try {
      const fullUrl = proof.receipt_image_url.startsWith("http")
        ? proof.receipt_image_url
        : `${apiUrl.replace(/\/+$/, "")}${proof.receipt_image_url}`;
      const res = await fetch(fullUrl);
      if (!res.ok) throw new Error("No se pudo cargar la imagen de la boleta.");
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      setPreviewImgUrl(objUrl);
      setPreviewTitle(
        `Boleta #${proof.id} · ${proof.currency_code} ${Number(
          proof.declared_amount
        ).toFixed(2)} (${proof.bank_name || "Banco"})`
      );
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleReviewKyc(item, decision) {
    setError("");
    setFeedback("");
    setReviewingKycId(item.id);
    try {
      const res = await fetch(
        `${apiUrl}/api/admin/payments/kyc-card/${item.id}/review`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            adminNotes: kycNotesById[item.id] || "",
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo revisar el expediente DPI+Tarjeta.");
      setFeedback(data.message || "Expediente DPI+Tarjeta actualizado.");
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setReviewingKycId(null);
    }
  }

  async function handleOpenPrivateDoc(urlPath, title) {
    if (!urlPath) return;
    setError("");
    try {
      const fullUrl = urlPath.startsWith("http")
        ? urlPath
        : `${apiUrl.replace(/\/+$/, "")}${urlPath}`;
      const res = await fetch(fullUrl);
      if (!res.ok) throw new Error("No se pudo abrir la imagen segura.");
      const blob = await res.blob();
      setPreviewImgUrl(URL.createObjectURL(blob));
      setPreviewTitle(title);
    } catch (err) {
      setError(err.message);
    }
  }

  if (!isAdmin) return null;

  return (
    <div className="sl-panel sl-stack" style={{ gap: 16, borderColor: "#93c5fd" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Building2 size={20} color="#1d4ed8" />
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>
              Pagos Locales: Cuentas Bancarias y Aprobación de Boletas IA (1 clic)
            </h2>
            <p className="sl-card-meta" style={{ margin: 0 }}>
              Configura tus cuentas bancarias personales/comerciales y aprueba
              transferencias (Catálogo y Recargas de Poder de Puja Live) sin tocar PayPal LIVE.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => loadAll()}
          disabled={loading}
          className="sl-btn sl-btn-light"
        >
          <RefreshCw size={14} />
          {loading ? "Cargando..." : "Recargar"}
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
            fontSize: 12.5,
          }}
        >
          {error}
        </div>
      )}
      {feedback && (
        <div
          className="sl-panel"
          style={{
            padding: 10,
            background: "#ecfdf5",
            borderColor: "#86efac",
            color: "#065f46",
            fontSize: 12.5,
          }}
        >
          {feedback}
        </div>
      )}

      {/* 1) Gestión de Cuentas Bancarias Recaudadoras */}
      <div
        className="sl-panel sl-stack"
        style={{ gap: 12, background: "var(--surface-soft)" }}
      >
        <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800 }}>
          1. Cuentas Bancarias donde depositan tus compradores ({bankAccounts.length})
        </h3>
        <form onSubmit={handleSaveBankAccount} className="sl-grid-2" style={{ gap: 10 }}>
          <input
            type="text"
            value={bankName}
            onChange={(e) => setBankName(e.target.value)}
            placeholder="Banco (ej. Banco Industrial, BAC, Banrural)"
            className="sl-input"
            required
          />
          <input
            type="text"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder="Número de cuenta"
            className="sl-input"
            required
          />
          <input
            type="text"
            value={accountHolder}
            onChange={(e) => setAccountHolder(e.target.value)}
            placeholder="Nombre del titular"
            className="sl-input"
            required
          />
          <div style={{ display: "flex", gap: 8 }}>
            <select
              value={accountType}
              onChange={(e) => setAccountType(e.target.value)}
              className="sl-select"
            >
              <option value="Monetaria">Monetaria</option>
              <option value="Ahorro">Ahorro</option>
            </select>
            <select
              value={bankCountry}
              onChange={(e) => setBankCountry(e.target.value)}
              className="sl-select"
            >
              <option value="GT">GT</option>
              <option value="SV">SV</option>
              <option value="HN">HN</option>
              <option value="CR">CR</option>
              <option value="MX">MX</option>
              <option value="ALL">Todos</option>
            </select>
            <select
              value={bankCurrency}
              onChange={(e) => setBankCurrency(e.target.value)}
              className="sl-select"
            >
              <option value="GTQ">GTQ</option>
              <option value="USD">USD</option>
            </select>
          </div>
          <input
            type="text"
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Instrucciones para el comprador"
            className="sl-input"
            style={{ gridColumn: "1 / -1" }}
          />
          <button
            type="submit"
            disabled={savingBank}
            className="sl-btn sl-btn-primary"
            style={{ width: "fit-content" }}
          >
            <PlusCircle size={14} />
            {savingBank ? "Guardando..." : "Agregar cuenta bancaria"}
          </button>
        </form>

        {bankAccounts.length > 0 && (
          <div className="sl-stack" style={{ gap: 6 }}>
            {bankAccounts.map((acc) => (
              <div
                key={acc.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  padding: 10,
                  borderRadius: 10,
                  background: "#ffffff",
                  border: "1px solid var(--line)",
                  fontSize: 12.5,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong>
                    {acc.bank_name} ({acc.account_type})
                  </strong>{" "}
                  · <code>{acc.account_number}</code> · {acc.account_holder} (
                  {acc.country_code}/{acc.currency_code})
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleBank(acc.id)}
                  className="sl-btn sl-btn-light"
                  style={{
                    fontSize: 11.5,
                    color: acc.is_active ? "#065f46" : "#991b1b",
                  }}
                >
                  {acc.is_active ? "Activa (desactivar)" : "Inactiva (activar)"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2) Cola de Boletas Bancarias con Lectura Gemini IA */}
      <div className="sl-stack" style={{ gap: 10 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800 }}>
            2. Cola de boletas bancarias ({proofs.length})
          </h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {["PENDING_REVIEW", "APPROVED", "REJECTED", "ALL"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`sl-btn ${
                  statusFilter === st ? "sl-btn-primary" : "sl-btn-light"
                }`}
                style={{ fontSize: 11.5, padding: "5px 10px" }}
              >
                {st === "PENDING_REVIEW"
                  ? "Pendientes"
                  : st === "APPROVED"
                  ? "Aprobadas"
                  : st === "REJECTED"
                  ? "Rechazadas"
                  : "Todas"}
              </button>
            ))}
          </div>
        </div>

        {proofs.length === 0 ? (
          <p className="sl-card-desc">
            No hay comprobantes en estado <strong>{statusFilter}</strong>.
          </p>
        ) : (
          <div className="sl-stack" style={{ gap: 10 }}>
            {proofs.map((proof) => {
              const ai = proof.ai_extracted_json || null;
              return (
                <div
                  key={proof.id}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    border: proof.duplicate_warning
                      ? "2px solid #dc2626"
                      : "1px solid var(--line)",
                    background: proof.duplicate_warning ? "#fff1f2" : "#ffffff",
                    fontSize: 12.5,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <strong>
                        #{proof.id} ·{" "}
                        {proof.proof_type === "WALLET_TOPUP"
                          ? "RECARGA BILLETERA LIVE"
                          : `ORDEN #${proof.order_id} (${proof.listing_title || "Lote"})`}
                      </strong>
                      <div className="sl-card-meta">
                        Usuario: {proof.user_full_name || "Comprador"} ({proof.user_email}) ·
                        Ref: <code>{proof.reference_code}</code> · Banco:{" "}
                        <strong>{proof.bank_name || "N/D"}</strong>
                        {proof.receipt_number ? ` · Boleta: ${proof.receipt_number}` : ""}
                      </div>
                    </div>

                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 16, fontWeight: 900, color: "#0f172a" }}>
                        {proof.currency_code} {Number(proof.declared_amount).toFixed(2)}
                      </div>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 800,
                          padding: "2px 7px",
                          borderRadius: 999,
                          background:
                            proof.ai_match_status === "MATCHED"
                              ? "#dcfce7"
                              : proof.duplicate_warning
                              ? "#fee2e2"
                              : "#fef3c7",
                          color:
                            proof.ai_match_status === "MATCHED"
                              ? "#166534"
                              : proof.duplicate_warning
                              ? "#991b1b"
                              : "#92400e",
                        }}
                      >
                        IA: {proof.ai_match_status}
                        {proof.ai_confidence_score != null
                          ? ` (${proof.ai_confidence_score}%)`
                          : ""}
                      </span>
                    </div>
                  </div>

                  {proof.duplicate_warning && (
                    <div
                      style={{
                        marginTop: 6,
                        color: "#b91c1c",
                        fontWeight: 800,
                        fontSize: 12,
                      }}
                    >
                      <AlertTriangle
                        size={14}
                        style={{ verticalAlign: "middle", marginRight: 5 }}
                      />
                      ALERTA ANTIFRAUDE: Imagen SHA-256 o número de boleta ya usado en otro envío.
                    </div>
                  )}

                  {ai && (
                    <div
                      style={{
                        marginTop: 6,
                        padding: 8,
                        borderRadius: 8,
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        fontSize: 11.5,
                      }}
                    >
                      <Sparkles
                        size={13}
                        color="#2563eb"
                        style={{ verticalAlign: "middle", marginRight: 4 }}
                      />
                      <strong>Gemini OCR:</strong> Banco {ai.bankName || "N/D"} · Monto{" "}
                      {ai.currency || proof.currency_code} {ai.amount ?? "N/D"} · Boleta{" "}
                      {ai.receiptNumber || "N/D"} · Fecha {ai.dateText || "N/D"} —{" "}
                      {ai.notes || ""}
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      marginTop: 10,
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    {proof.receipt_image_url && (
                      <button
                        type="button"
                        onClick={() => handleOpenReceiptPreview(proof)}
                        className="sl-btn sl-btn-light"
                        style={{ fontSize: 12 }}
                      >
                        <Eye size={14} /> Ver foto boleta
                      </button>
                    )}

                    {proof.status === "PENDING_REVIEW" && (
                      <>
                        <input
                          type="number"
                          step="0.01"
                          value={
                            verifiedAmountByProof[proof.id] ??
                            Number(proof.declared_amount)
                          }
                          onChange={(e) =>
                            setVerifiedAmountByProof((prev) => ({
                              ...prev,
                              [proof.id]: e.target.value,
                            }))
                          }
                          className="sl-input"
                          style={{ width: 115, padding: "6px 8px", fontSize: 12 }}
                          title="Monto real acreditado en tu banco"
                        />
                        <input
                          type="text"
                          value={notesByProof[proof.id] || ""}
                          onChange={(e) =>
                            setNotesByProof((prev) => ({
                              ...prev,
                              [proof.id]: e.target.value,
                            }))
                          }
                          placeholder="Nota opcional (ej. verificado en BI)"
                          className="sl-input"
                          style={{ flex: 1, minWidth: 160, padding: "6px 8px", fontSize: 12 }}
                        />
                        <button
                          type="button"
                          disabled={reviewingId === proof.id}
                          onClick={() => handleReviewProof(proof, "APPROVE")}
                          className="sl-btn sl-btn-primary"
                          style={{ background: "#059669", fontSize: 12 }}
                        >
                          <CheckCircle2 size={14} /> Confirmar (1 clic)
                        </button>
                        <button
                          type="button"
                          disabled={reviewingId === proof.id}
                          onClick={() => handleReviewProof(proof, "REJECT")}
                          className="sl-btn sl-btn-light"
                          style={{ color: "#b91c1c", fontSize: 12 }}
                        >
                          <XCircle size={14} /> Rechazar
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3) Cola Antifraude de Validación DPI + Tarjeta */}
      <div className="sl-stack" style={{ gap: 10, borderTop: "1px solid var(--line)", paddingTop: 14 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 800 }}>
            3. Validación Antifraude DPI + Tarjeta ({kycItems.length})
          </h3>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {["PENDING_REVIEW", "APPROVED", "REJECTED", "ALL"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setKycFilter(st)}
                className={`sl-btn ${kycFilter === st ? "sl-btn-primary" : "sl-btn-light"}`}
                style={{ fontSize: 11.5, padding: "5px 10px" }}
              >
                {st === "PENDING_REVIEW"
                  ? "Pendientes"
                  : st === "APPROVED"
                  ? "Aprobados"
                  : st === "REJECTED"
                  ? "Rechazados"
                  : "Todos"}
              </button>
            ))}
          </div>
        </div>

        {kycItems.length === 0 ? (
          <p className="sl-card-desc">
            No hay expedientes DPI + Tarjeta en estado <strong>{kycFilter}</strong>.
          </p>
        ) : (
          <div className="sl-stack" style={{ gap: 10 }}>
            {kycItems.map((item) => {
              const ai = item.ai_verification_json || null;
              const highRisk =
                Number(item.risk_score || 0) >= 60 ||
                item.duplicate_dpi_flag ||
                item.full_pan_exposure_warning;
              return (
                <div
                  key={item.id}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    border: highRisk ? "2px solid #dc2626" : "1px solid var(--line)",
                    background: highRisk ? "#fff1f2" : "#ffffff",
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                    <div>
                      <strong>
                        KYC #{item.id} · {item.declared_full_name} ({item.user_email})
                      </strong>
                      <div className="sl-card-meta">
                        {item.document_type}: <code>{item.document_number_masked}</code> ({item.country_code}) ·
                        Tarjeta: <strong>{item.card_brand} ••••{item.card_last4}</strong> · Titular:{" "}
                        <strong>{item.cardholder_name}</strong>
                        {item.issuing_bank ? ` · Banco: ${item.issuing_bank}` : ""}
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontWeight: 900, color: highRisk ? "#b91c1c" : "#065f46" }}>
                        Riesgo: {item.risk_score}/100 · Coincidencia: {item.name_match_score}%
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 700 }}>{item.status}</span>
                    </div>
                  </div>

                  {item.duplicate_dpi_flag && (
                    <div style={{ marginTop: 6, color: "#b91c1c", fontWeight: 800, fontSize: 12 }}>
                      <AlertTriangle size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />
                      ALERTA: Este número de DPI ya está asociado a OTRA cuenta.
                    </div>
                  )}
                  {item.full_pan_exposure_warning && (
                    <div style={{ marginTop: 4, color: "#b45309", fontWeight: 700, fontSize: 12 }}>
                      Aviso PCI: Gemini detectó que la foto de tarjeta puede tener dígitos descubiertos.
                    </div>
                  )}
                  {ai && (
                    <div
                      style={{
                        marginTop: 6,
                        padding: 8,
                        borderRadius: 8,
                        background: "#f8fafc",
                        border: "1px solid #e2e8f0",
                        fontSize: 11.5,
                      }}
                    >
                      <Sparkles size={13} color="#2563eb" style={{ verticalAlign: "middle", marginRight: 4 }} />
                      <strong>Gemini KYC:</strong> DPI={ai.dpiNameExtracted || "N/D"} · Tarjeta=
                      {ai.cardNameExtracted || "N/D"} · Selfie coincide={String(ai.selfieMatchesDpi)} ·{" "}
                      {ai.summary || ""}
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                    {item.dpi_front_url && (
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        style={{ fontSize: 11.5 }}
                        onClick={() => handleOpenPrivateDoc(item.dpi_front_url, `DPI #${item.id}`)}
                      >
                        <Eye size={13} /> Ver DPI
                      </button>
                    )}
                    {item.selfie_dpi_url && (
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        style={{ fontSize: 11.5 }}
                        onClick={() => handleOpenPrivateDoc(item.selfie_dpi_url, `Selfie con DPI #${item.id}`)}
                      >
                        <Eye size={13} /> Ver Selfie
                      </button>
                    )}
                    {item.card_masked_photo_url && (
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        style={{ fontSize: 11.5 }}
                        onClick={() => handleOpenPrivateDoc(item.card_masked_photo_url, `Tarjeta ••••${item.card_last4}`)}
                      >
                        <Eye size={13} /> Ver Tarjeta
                      </button>
                    )}
                    <input
                      type="text"
                      value={kycNotesById[item.id] || ""}
                      onChange={(e) =>
                        setKycNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))
                      }
                      placeholder="Nota de revisión antifraude"
                      className="sl-input"
                      style={{ flex: 1, minWidth: 160, padding: "6px 8px", fontSize: 12 }}
                    />
                    {item.status !== "APPROVED" && (
                      <button
                        type="button"
                        disabled={reviewingKycId === item.id}
                        onClick={() => handleReviewKyc(item, "APPROVE")}
                        className="sl-btn sl-btn-primary"
                        style={{ background: "#059669", fontSize: 12 }}
                      >
                        <CheckCircle2 size={14} /> Aprobar DPI + Tarjeta
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={reviewingKycId === item.id}
                      onClick={() =>
                        handleReviewKyc(item, item.status === "APPROVED" ? "REVOKE" : "REJECT")
                      }
                      className="sl-btn sl-btn-light"
                      style={{ color: "#b91c1c", fontSize: 12 }}
                    >
                      <XCircle size={14} /> {item.status === "APPROVED" ? "Revocar" : "Rechazar"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Modal simple para ver imagen de boleta */}
      {previewImgUrl && (
        <div
          onClick={() => {
            URL.revokeObjectURL(previewImgUrl);
            setPreviewImgUrl("");
          }}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.75)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              borderRadius: 14,
              padding: 16,
              maxWidth: 640,
              width: "100%",
              maxHeight: "90vh",
              overflow: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 10,
              }}
            >
              <strong>{previewTitle}</strong>
              <button
                type="button"
                className="sl-btn sl-btn-light"
                onClick={() => {
                  URL.revokeObjectURL(previewImgUrl);
                  setPreviewImgUrl("");
                }}
              >
                Cerrar
              </button>
            </div>
            <img
              src={previewImgUrl}
              alt={previewTitle}
              style={{ width: "100%", borderRadius: 10, objectFit: "contain" }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
