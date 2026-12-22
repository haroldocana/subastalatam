import React, { useEffect, useState } from "react";
import {
  Wallet,
  Building2,
  CreditCard,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Copy,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Clock,
} from "lucide-react";
import CardDpiVerificationGate from "./CardDpiVerificationGate";

export default function WalletPowerPanel({
  apiUrl,
  currentUser,
  country,
  onGoToAuth,
  onNotify,
}) {
  const [config, setConfig] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [ledger, setLedger] = useState([]);
  const [proofs, setProofs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [copiedId, setCopiedId] = useState(null);

  // Recarga por transferencia bancaria local
  const [selectedBankId, setSelectedBankId] = useState("");
  const [topupAmount, setTopupAmount] = useState("300");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [receiptFile, setReceiptFile] = useState(null);
  const [submittingBank, setSubmittingBank] = useState(false);
  const [aiResult, setAiResult] = useState(null);

  // Recarga por tarjeta local (Recurrente)
  const [cardTopupAmount, setCardTopupAmount] = useState("300");
  const [submittingCard, setSubmittingCard] = useState(false);
  const [dpiCardVerified, setDpiCardVerified] = useState(false);

  const currency = country?.currency || "GTQ";
  const countryCode = country?.code || "GT";

  async function loadAll() {
    if (!apiUrl) return;
    setLoading(true);
    setError("");
    try {
      const cfgRes = await fetch(
        `${apiUrl}/api/payments/local/config?country=${encodeURIComponent(
          countryCode
        )}`
      );
      const cfgData = await cfgRes.json().catch(() => ({}));
      if (cfgRes.ok) {
        setConfig(cfgData);
        if (cfgData.bankAccounts?.length && !selectedBankId) {
          setSelectedBankId(String(cfgData.bankAccounts[0].id));
        }
      }

      if (currentUser?.id) {
        const wRes = await fetch(
          `${apiUrl}/api/wallet/me?currency=${encodeURIComponent(currency)}`
        );
        const wData = await wRes.json().catch(() => ({}));
        if (wRes.ok) {
          setWallet(wData.wallet || null);
          setLedger(wData.ledger || []);
          setProofs(wData.proofs || []);
        } else if (wData.error) {
          setError(wData.error);
        }
      }
    } catch (err) {
      setError(`Error cargando billetera: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [apiUrl, currentUser?.id, countryCode, currency]);

  function copyAccount(acc) {
    try {
      navigator.clipboard.writeText(acc.account_number);
      setCopiedId(acc.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  }

  async function handleBankTopupSubmit(e) {
    e.preventDefault();
    setError("");
    setFeedback("");
    setAiResult(null);

    if (!currentUser?.id) {
      onGoToAuth?.();
      return;
    }
    const amt = Number(topupAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Ingresa un monto válido mayor a 0.");
      return;
    }
    if (!receiptFile) {
      setError("Adjunta la foto o captura de tu boleta de transferencia.");
      return;
    }

    setSubmittingBank(true);
    try {
      const chosenBank = config?.bankAccounts?.find(
        (b) => String(b.id) === String(selectedBankId)
      );
      const fd = new FormData();
      fd.append("receipt", receiptFile);
      fd.append("declaredAmount", String(amt));
      fd.append("countryCode", countryCode);
      fd.append("currencyCode", currency);
      if (chosenBank) {
        fd.append("bankAccountId", String(chosenBank.id));
        fd.append("bankName", chosenBank.bank_name);
      }
      if (receiptNumber.trim()) {
        fd.append("receiptNumber", receiptNumber.trim());
      }

      const res = await fetch(`${apiUrl}/api/wallet/topup/submit`, {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo enviar la boleta de recarga.");
      }

      setFeedback(data.message || "Boleta enviada para acreditación.");
      setAiResult(data.aiSummary || null);
      setReceiptFile(null);
      setReceiptNumber("");
      onNotify?.(
        `Boleta de recarga enviada por ${currency} ${amt.toFixed(2)}.`
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmittingBank(false);
    }
  }

  async function handleCardTopupSubmit(e) {
    e.preventDefault();
    setError("");
    setFeedback("");
    if (!currentUser?.id) {
      onGoToAuth?.();
      return;
    }
    const amt = Number(cardTopupAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError("Ingresa un monto válido mayor a 0.");
      return;
    }
    setSubmittingCard(true);
    try {
      const res = await fetch(`${apiUrl}/api/wallet/topup/recurrente/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amt,
          countryCode,
          currencyCode: currency === "USD" ? "USD" : "GTQ",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.checkoutUrl) {
        throw new Error(
          data.error || "No se pudo iniciar la recarga con tarjeta local."
        );
      }
      window.location.href = data.checkoutUrl;
    } catch (err) {
      setError(err.message);
      setSubmittingCard(false);
    }
  }

  if (!currentUser?.id) {
    return (
      <div className="sl-panel sl-stack" style={{ gap: 12, padding: 24 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Wallet size={22} color="#2563eb" />
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 900 }}>
            Billetera y Poder de Puja Live
          </h1>
        </div>
        <p className="sl-card-desc">
          Recarga saldo por transferencia bancaria local (0% comisión) o tarjeta
          local para pujar y pagar en 1 segundo durante las subastas en vivo sin
          interrupciones.
        </p>
        <button
          type="button"
          className="sl-btn sl-btn-primary"
          style={{ width: "fit-content" }}
          onClick={onGoToAuth}
        >
          Iniciar sesión o registrarme
        </button>
      </div>
    );
  }

  const availableBal = Number(wallet?.available_balance || 0);
  const depositedBal = Number(wallet?.lifetime_deposited || 0);
  const spentBal = Number(wallet?.lifetime_spent || 0);

  return (
    <div className="sl-stack" style={{ gap: 16 }}>
      <div
        className="sl-panel"
        style={{
          background: "linear-gradient(135deg, #0f172a 0%, #1e3a8a 100%)",
          color: "#ffffff",
          padding: 22,
          borderRadius: 16,
        }}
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
          <div>
            <div
              style={{
                fontSize: 11,
                fontWeight: 800,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#93c5fd",
              }}
            >
              Poder de Puja Instantáneo · {country?.flag} {country?.name}
            </div>
            <h1 style={{ margin: "6px 0 4px", fontSize: 28, fontWeight: 900 }}>
              {currency} {availableBal.toFixed(2)}
            </h1>
            <p style={{ margin: 0, fontSize: 12.5, color: "#cbd5e1" }}>
              Disponible para pagar en 1 segundo en Subastas Live y Catálogo con
              protección Escrow y certificado SHA-256.
            </p>
          </div>
          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="sl-btn sl-btn-light"
            style={{ background: "rgba(255,255,255,0.14)", color: "#fff", borderColor: "rgba(255,255,255,0.25)" }}
          >
            <RefreshCw size={14} />
            {loading ? "Actualizando..." : "Actualizar saldo"}
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: 10,
            marginTop: 16,
          }}
        >
          <div style={{ background: "rgba(255,255,255,0.08)", padding: 10, borderRadius: 10 }}>
            <div style={{ fontSize: 11, color: "#bfdbfe" }}>Total recargado</div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>
              {currency} {depositedBal.toFixed(2)}
            </div>
          </div>
          <div style={{ background: "rgba(255,255,255,0.08)", padding: 10, borderRadius: 10 }}>
            <div style={{ fontSize: 11, color: "#bfdbfe" }}>Usado en compras</div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>
              {currency} {spentBal.toFixed(2)}
            </div>
          </div>
          <div style={{ background: "rgba(255,255,255,0.08)", padding: 10, borderRadius: 10 }}>
            <div style={{ fontSize: 11, color: "#bfdbfe" }}>Comisión recarga banco</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#6ee7b7" }}>
              0% (Gratis)
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div
          className="sl-panel"
          style={{
            background: "#fff1f2",
            borderColor: "#fecdd3",
            color: "#9f1239",
            fontSize: 13,
          }}
        >
          <AlertTriangle size={15} style={{ verticalAlign: "middle", marginRight: 6 }} />
          {error}
        </div>
      )}

      {feedback && (
        <div
          className="sl-panel"
          style={{
            background: "#ecfdf5",
            borderColor: "#86efac",
            color: "#065f46",
            fontSize: 13,
          }}
        >
          <CheckCircle2 size={15} style={{ verticalAlign: "middle", marginRight: 6 }} />
          {feedback}
          {aiResult && (
            <div
              style={{
                marginTop: 8,
                padding: 8,
                borderRadius: 8,
                background: "#ffffff",
                color: "#0f172a",
                fontSize: 12,
              }}
            >
              <strong>
                <Sparkles size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                Lectura Gemini IA:
              </strong>{" "}
              Banco: {aiResult.bankName || "Detectando"} · Monto:{" "}
              {aiResult.currency || currency} {aiResult.amount ?? "N/D"} · Boleta:{" "}
              {aiResult.receiptNumber || "N/D"} ({aiResult.confidence ?? 0}% confianza).{" "}
              {aiResult.notes || ""}
            </div>
          )}
        </div>
      )}

      <div className="sl-grid-2" style={{ gap: 16 }}>
        {/* Recarga por Transferencia Bancaria Local (0% comisión) */}
        <form onSubmit={handleBankTopupSubmit} className="sl-panel sl-stack" style={{ gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Building2 size={18} color="#059669" />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              Recargar por Transferencia Bancaria (0% comisión)
            </h2>
          </div>
          <p className="sl-card-desc" style={{ margin: 0 }}>
            Ideal antes de entrar a un Live. Transfiere a cualquiera de las cuentas
            oficiales y sube la captura de tu boleta; Gemini IA la pre-valida al instante.
          </p>

          {config?.bankAccounts?.length > 0 ? (
            <div className="sl-stack" style={{ gap: 8 }}>
              {config.bankAccounts.map((acc) => {
                const selected = String(selectedBankId) === String(acc.id);
                return (
                  <div
                    key={acc.id}
                    onClick={() => setSelectedBankId(String(acc.id))}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      border: selected ? "2px solid #059669" : "1px solid var(--line)",
                      background: selected ? "#ecfdf5" : "var(--surface-soft)",
                      cursor: "pointer",
                      fontSize: 12.5,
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
                      <strong>
                        {acc.bank_name} ({acc.account_type} · {acc.currency_code})
                      </strong>
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        style={{ padding: "3px 8px", fontSize: 11 }}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          copyAccount(acc);
                        }}
                      >
                        <Copy size={12} />
                        {copiedId === acc.id ? "¡Copiado!" : "Copiar cuenta"}
                      </button>
                    </div>
                    <div style={{ marginTop: 4 }}>
                      Cuenta: <code>{acc.account_number}</code> · Titular:{" "}
                      <strong>{acc.account_holder}</strong>
                    </div>
                    {acc.instructions && (
                      <div className="sl-card-meta" style={{ marginTop: 3 }}>
                        {acc.instructions}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div
              className="sl-panel"
              style={{
                padding: 10,
                background: "#fffbeb",
                borderColor: "#fde68a",
                color: "#92400e",
                fontSize: 12,
              }}
            >
              El administrador aún no ha registrado cuentas bancarias para {countryCode}.
              Si eres administrador, agrégalas en <strong>Admin → Pagos Locales</strong>.
            </div>
          )}

          <div className="sl-grid-2" style={{ gap: 10 }}>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
                Monto transferido ({currency}) *
              </label>
              <input
                type="number"
                min="1"
                step="0.01"
                value={topupAmount}
                onChange={(e) => setTopupAmount(e.target.value)}
                className="sl-input"
                required
              />
            </div>
            <div>
              <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
                No. de boleta / autorización (opcional)
              </label>
              <input
                type="text"
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                placeholder="Gemini también lo lee"
                className="sl-input"
              />
            </div>
          </div>

          <div>
            <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
              Foto o captura de la boleta (JPG, PNG o WEBP) *
            </label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
              className="sl-input"
              required
            />
          </div>

          <button
            type="submit"
            disabled={submittingBank}
            className="sl-btn sl-btn-primary"
          >
            <Upload size={15} />
            {submittingBank
              ? "Subiendo y analizando con Gemini IA..."
              : "Enviar boleta para acreditar saldo"}
          </button>
        </form>

        {/* Recarga instantánea con Visa / Mastercard Local (Recurrente) */}
        <form onSubmit={handleCardTopupSubmit} className="sl-panel sl-stack" style={{ gap: 12, height: "fit-content" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <CreditCard size={18} color="#2563eb" />
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>
              Recarga Instantánea con Visa / Mastercard Local
            </h2>
          </div>
          <p className="sl-card-desc" style={{ margin: 0 }}>
            Paga directo en {currency === "USD" ? "USD" : "Quetzales (GTQ)"} con tu tarjeta
            local de débito o crédito vía <strong>Recurrente</strong>. El saldo se acredita
            automáticamente al confirmar el cobro.
          </p>

          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background: config?.cardGatewayEnabled ? "#eff6ff" : "#f8fafc",
              border: `1px solid ${config?.cardGatewayEnabled ? "#93c5fd" : "var(--line)"}`,
              fontSize: 12,
            }}
          >
            <ShieldCheck size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />
            {config?.cardGatewayEnabled
              ? "Pasarela Visa/Mastercard Local (Recurrente) ACTIVA."
              : "Conector Visa/Mastercard Local listo. Pendiente de activar llaves RECURRENTE_PUBLIC_KEY / RECURRENTE_SECRET_KEY en Render."}
          </div>

          <div>
            <label className="sl-card-meta" style={{ display: "block", fontWeight: 700, marginBottom: 4 }}>
              Monto a recargar ({currency === "USD" ? "USD" : "GTQ"})
            </label>
            <input
              type="number"
              min="10"
              step="1"
              value={cardTopupAmount}
              onChange={(e) => setCardTopupAmount(e.target.value)}
              className="sl-input"
              required
            />
          </div>

          <CardDpiVerificationGate
            apiUrl={apiUrl}
            currentUser={currentUser}
            country={country}
            onStatusChange={(ok) => setDpiCardVerified(Boolean(ok))}
          />

          <button
            type="submit"
            disabled={submittingCard || !config?.cardGatewayEnabled || !dpiCardVerified}
            className="sl-btn sl-btn-primary"
          >
            <CreditCard size={15} />
            {submittingCard
              ? "Conectando con Recurrente..."
              : !dpiCardVerified
              ? "Valida primero tu DPI + Tarjeta arriba"
              : config?.cardGatewayEnabled
              ? `Recargar ${currency === "USD" ? "USD" : "GTQ"} ${cardTopupAmount} con Visa/Mastercard`
              : "Visa/Mastercard Local (próximamente activo)"}
          </button>
        </form>
      </div>

      {/* Historial de boletas enviadas y movimientos de billetera */}
      <div className="sl-grid-2" style={{ gap: 16 }}>
        <div className="sl-panel sl-stack" style={{ gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
            Mis boletas enviadas ({proofs.length})
          </h3>
          {proofs.length === 0 ? (
            <p className="sl-card-desc">Aún no has enviado comprobantes bancarios.</p>
          ) : (
            <div className="sl-stack" style={{ gap: 8 }}>
              {proofs.map((p) => (
                <div
                  key={p.id}
                  style={{
                    padding: 10,
                    borderRadius: 10,
                    border: "1px solid var(--line)",
                    fontSize: 12,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                    <strong>
                      {p.proof_type === "WALLET_TOPUP" ? "Recarga Billetera" : `Orden #${p.order_id}`} ·{" "}
                      {p.currency_code} {Number(p.declared_amount).toFixed(2)}
                    </strong>
                    <span
                      style={{
                        padding: "2px 7px",
                        borderRadius: 999,
                        fontSize: 10.5,
                        fontWeight: 700,
                        background:
                          p.status === "APPROVED"
                            ? "#dcfce7"
                            : p.status === "REJECTED"
                            ? "#fee2e2"
                            : "#fef3c7",
                        color:
                          p.status === "APPROVED"
                            ? "#166534"
                            : p.status === "REJECTED"
                            ? "#991b1b"
                            : "#92400e",
                      }}
                    >
                      {p.status}
                    </span>
                  </div>
                  <div className="sl-card-meta" style={{ marginTop: 3 }}>
                    {p.bank_name || "Banco"} · Ref: <code>{p.reference_code}</code>
                    {p.receipt_number ? ` · Boleta: ${p.receipt_number}` : ""} · IA:{" "}
                    <strong>{p.ai_match_status}</strong>
                  </div>
                  {p.admin_notes && (
                    <div style={{ marginTop: 3, color: "#475569" }}>
                      Nota Admin: {p.admin_notes}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sl-panel sl-stack" style={{ gap: 10 }}>
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
            Movimientos de Billetera ({ledger.length})
          </h3>
          {ledger.length === 0 ? (
            <p className="sl-card-desc">
              <Clock size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />
              Todavía no tienes movimientos acreditados.
            </p>
          ) : (
            <div className="sl-stack" style={{ gap: 8 }}>
              {ledger.map((row) => {
                const isCredit = Number(row.amount) >= 0;
                return (
                  <div
                    key={row.id}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      border: "1px solid var(--line)",
                      fontSize: 12,
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 10,
                    }}
                  >
                    <div>
                      <strong>{row.description || row.entry_type}</strong>
                      <div className="sl-card-meta">
                        {new Date(row.created_at).toLocaleString("es-419")} · Saldo:{" "}
                        {row.currency_code} {Number(row.balance_after).toFixed(2)}
                      </div>
                    </div>
                    <strong style={{ color: isCredit ? "#059669" : "#dc2626", whiteSpace: "nowrap" }}>
                      {isCredit ? "+" : ""}
                      {row.currency_code} {Number(row.amount).toFixed(2)}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
