import React, { useEffect, useState } from "react";
import {
  Wallet,
  CreditCard,
  Building2,
  Zap,
  Copy,
  Upload,
  CheckCircle2,
  Sparkles,
  AlertTriangle,
} from "lucide-react";
import CardDpiVerificationGate from "./CardDpiVerificationGate";

/**
 * Selector multi-método dentro del Checkout de SubastaLatam:
 * - PAYPAL (intacto, delega al handler existente en App.jsx)
 * - CARD_RECURRENTE (Visa/Mastercard local en GTQ/USD vía Recurrente)
 * - WALLET_ESCROW (Pago instantáneo 1 seg con Billetera / Poder de Puja Live)
 * - BANK_TRANSFER (Transferencia/depósito bancario local 0% comisión + Gemini OCR)
 */
export default function LocalPaymentsCheckoutBox({
  apiUrl,
  country,
  currentUser,
  selectedItem,
  saleChannel,
  shippingAddress,
  carrierName,
  committedEtaText,
  commissionRatePercent,
  legalConsentHash,
  itemAmountLocal,
  shippingAmountLocal,
  totalAmountLocal,
  acceptedPolicies,
  paymentMethod,
  onSelectPaymentMethod,
  onOpenWallet,
  onLocalPaymentSuccess,
  onError,
}) {
  const [config, setConfig] = useState(null);
  const [walletBalance, setWalletBalance] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dpiCardVerified, setDpiCardVerified] = useState(false);

  // Estado específico para Transferencia Bancaria
  const [createdBankOrder, setCreatedBankOrder] = useState(null);
  const [selectedBankId, setSelectedBankId] = useState("");
  const [receiptNumber, setReceiptNumber] = useState("");
  const [receiptFile, setReceiptFile] = useState(null);
  const [proofResult, setProofResult] = useState(null);

  const currency = country?.currency || "GTQ";
  const countryCode = country?.code || "GT";

  useEffect(() => {
    if (!apiUrl) return;
    fetch(
      `${apiUrl}/api/payments/local/config?country=${encodeURIComponent(
        countryCode
      )}`
    )
      .then((r) => r.json())
      .then((data) => {
        setConfig(data);
        if (data?.bankAccounts?.length && !selectedBankId) {
          setSelectedBankId(String(data.bankAccounts[0].id));
        }
      })
      .catch(() => {});
  }, [apiUrl, countryCode]);

  useEffect(() => {
    if (!apiUrl || !currentUser?.id) return;
    fetch(`${apiUrl}/api/wallet/me?currency=${encodeURIComponent(currency)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.wallet) {
          setWalletBalance(Number(data.wallet.available_balance || 0));
        }
      })
      .catch(() => {});
  }, [apiUrl, currentUser?.id, currency, paymentMethod]);

  function validatePreconditions() {
    if (!selectedItem?.dbId) {
      onError?.("Este artículo no está sincronizado en la base de datos.");
      return false;
    }
    if (!acceptedPolicies) {
      onError?.(
        "Debes aceptar las cláusulas legales, comisiones y políticas de SubastaLatam antes de pagar."
      );
      return false;
    }
    if (!String(shippingAddress || "").trim() || String(shippingAddress).trim().length < 6) {
      onError?.("Ingresa una dirección de entrega válida antes de pagar.");
      return false;
    }
    if (!currentUser?.id) {
      onError?.("Inicia sesión con tu cuenta aprobada para completar el pago.");
      return false;
    }
    return true;
  }

  async function handlePayWithRecurrenteCard() {
    onError?.("");
    if (!validatePreconditions()) return;
    setBusy(true);
    try {
      const res = await fetch(`${apiUrl}/api/orders/card/recurrente/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: selectedItem.dbId,
          saleChannel,
          shippingAddress,
          carrierName,
          committedEtaText,
          commissionRatePercent,
          legalConsentHash,
          overrideItemAmount: itemAmountLocal,
          overrideShippingAmount: shippingAmountLocal,
          currencyCode: currency === "USD" ? "USD" : "GTQ",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.checkoutUrl) {
        throw new Error(
          data.error || "No se pudo iniciar el cobro con tarjeta local."
        );
      }
      window.location.href = data.checkoutUrl;
    } catch (err) {
      onError?.(err.message);
      setBusy(false);
    }
  }

  async function handlePayWithWallet() {
    onError?.("");
    if (!validatePreconditions()) return;
    setBusy(true);
    try {
      const res = await fetch(`${apiUrl}/api/orders/wallet/pay`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: selectedItem.dbId,
          saleChannel,
          shippingAddress,
          carrierName,
          committedEtaText,
          commissionRatePercent,
          legalConsentHash,
          overrideItemAmount: itemAmountLocal,
          overrideShippingAmount: shippingAmountLocal,
          currencyCode: currency,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo pagar con tu Billetera.");
      }
      setWalletBalance(Number(data.remainingBalance ?? 0));
      onLocalPaymentSuccess?.({
        provider: "WALLET_ESCROW",
        title: "¡Pago instantáneo confirmado desde tu Billetera!",
        reference: data.paymentRef,
        order: data.order,
        dispatchLabel: data.dispatchLabel,
      });
    } catch (err) {
      onError?.(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateBankOrder() {
    onError?.("");
    if (!validatePreconditions()) return;
    setBusy(true);
    try {
      const res = await fetch(`${apiUrl}/api/orders/bank-transfer/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listingId: selectedItem.dbId,
          saleChannel,
          shippingAddress,
          carrierName,
          committedEtaText,
          commissionRatePercent,
          legalConsentHash,
          overrideItemAmount: itemAmountLocal,
          overrideShippingAmount: shippingAmountLocal,
          currencyCode: currency,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        throw new Error(
          data.error || "No se pudo generar el código de transferencia."
        );
      }
      setCreatedBankOrder(data);
    } catch (err) {
      onError?.(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadBankProof() {
    onError?.("");
    if (!createdBankOrder?.order?.id) return;
    if (!receiptFile) {
      onError?.("Adjunta la foto o captura de tu boleta de transferencia.");
      return;
    }
    setBusy(true);
    try {
      const chosenBank = config?.bankAccounts?.find(
        (b) => String(b.id) === String(selectedBankId)
      );
      const fd = new FormData();
      fd.append("receipt", receiptFile);
      fd.append("declaredAmount", String(totalAmountLocal));
      if (chosenBank) {
        fd.append("bankAccountId", String(chosenBank.id));
        fd.append("bankName", chosenBank.bank_name);
      }
      if (receiptNumber.trim()) {
        fd.append("receiptNumber", receiptNumber.trim());
      }

      const res = await fetch(
        `${apiUrl}/api/orders/bank-transfer/${createdBankOrder.order.id}/proof`,
        {
          method: "POST",
          body: fd,
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo subir la boleta.");
      }
      setProofResult(data);
    } catch (err) {
      onError?.(err.message);
    } finally {
      setBusy(false);
    }
  }

  function copyAccount(acc) {
    try {
      navigator.clipboard.writeText(acc.account_number);
      setCopiedId(acc.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  }

  const methods = [
    {
      id: "PAYPAL",
      label: "PayPal LIVE",
      sub: "Saldo PayPal / USD internacional",
      icon: Wallet,
    },
    {
      id: "CARD_RECURRENTE",
      label: "Visa / Mastercard Local",
      sub: config?.cardGatewayEnabled
        ? `Cobro directo en ${currency === "USD" ? "USD" : "GTQ"}`
        : "Conector Recurrente listo",
      icon: CreditCard,
    },
    {
      id: "WALLET_ESCROW",
      label: "Billetera / Poder de Puja",
      sub:
        walletBalance !== null
          ? `Saldo: ${currency} ${walletBalance.toFixed(2)} (1 seg)`
          : "Pago instantáneo Live (0% fee)",
      icon: Zap,
    },
    {
      id: "BANK_TRANSFER",
      label: "Transferencia Bancaria",
      sub: "BI, Banrural, BAC · 0% comisión",
      icon: Building2,
    },
  ];

  return (
    <div className="sl-stack" style={{ gap: 12 }}>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))",
          gap: 8,
        }}
      >
        {methods.map((m) => {
          const Icon = m.icon;
          const active = paymentMethod === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectPaymentMethod(m.id)}
              style={{
                textAlign: "left",
                padding: 10,
                borderRadius: 11,
                border: active ? "2px solid #2563eb" : "1px solid var(--line)",
                background: active ? "#eff6ff" : "#ffffff",
                cursor: "pointer",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, fontSize: 12.5 }}>
                <Icon size={15} color={active ? "#2563eb" : "#475569"} />
                <span>{m.label}</span>
              </div>
              <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
                {m.sub}
              </div>
            </button>
          );
        })}
      </div>

      {/* Contenido específico si el método elegido NO es PayPal (PayPal usa el formulario principal intacto) */}
      {paymentMethod === "CARD_RECURRENTE" && (
        <div
          className="sl-panel sl-stack"
          style={{ gap: 10, background: "#eff6ff", borderColor: "#93c5fd" }}
        >
          <strong style={{ fontSize: 13 }}>
            Tarjeta Visa / Mastercard Local en {currency === "USD" ? "USD" : "Quetzales (GTQ)"}
          </strong>
          <p className="sl-card-meta" style={{ margin: 0 }}>
            {config?.cardGatewayEnabled
              ? "Paga directo con tu tarjeta local de débito o crédito sin crear cuenta PayPal. Al aprobarse se genera tu guía y certificado SHA-256 automáticamente."
              : "El conector Visa/Mastercard local (Recurrente) ya está programado; solo falta agregar las llaves RECURRENTE_PUBLIC_KEY y RECURRENTE_SECRET_KEY en Render. Mientras tanto puedes pagar con PayPal o Transferencia Bancaria."}
          </p>
          <CardDpiVerificationGate
            apiUrl={apiUrl}
            currentUser={currentUser}
            country={country}
            onStatusChange={(ok) => setDpiCardVerified(Boolean(ok))}
          />
          <button
            type="button"
            disabled={busy || !config?.cardGatewayEnabled || !dpiCardVerified}
            onClick={handlePayWithRecurrenteCard}
            className="sl-btn sl-btn-primary"
          >
            <CreditCard size={15} />
            {busy
              ? "Abriendo pasarela Visa/Mastercard..."
              : !dpiCardVerified
              ? "Completa primero la validación DPI + Tarjeta arriba"
              : `Pagar ${currency} ${Number(totalAmountLocal).toFixed(2)} con Visa / Mastercard`}
          </button>
        </div>
      )}

      {paymentMethod === "WALLET_ESCROW" && (
        <div
          className="sl-panel sl-stack"
          style={{ gap: 10, background: "#f0fdf4", borderColor: "#86efac" }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>
              Pago instantáneo (1 segundo) con tu Poder de Puja
            </strong>
            <strong style={{ color: "#059669", fontSize: 14 }}>
              Saldo: {currency} {Number(walletBalance || 0).toFixed(2)}
            </strong>
          </div>
          <p className="sl-card-meta" style={{ margin: 0 }}>
            Ideal para Subastas en Vivo y Catálogo: descuenta al instante sin comisión de
            pasarela y protege el dinero en custodia hasta que recibas tu paquete.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              disabled={busy || Number(walletBalance || 0) < Number(totalAmountLocal)}
              onClick={handlePayWithWallet}
              className="sl-btn sl-btn-primary"
              style={{ background: "#059669" }}
            >
              <Zap size={15} />
              {busy
                ? "Confirmando pago instantáneo..."
                : `Pagar ahora ${currency} ${Number(totalAmountLocal).toFixed(2)} desde Billetera`}
            </button>
            <button
              type="button"
              onClick={onOpenWallet}
              className="sl-btn sl-btn-light"
            >
              Recargar mi Poder de Puja
            </button>
          </div>
          {walletBalance !== null &&
            Number(walletBalance) < Number(totalAmountLocal) && (
              <div style={{ fontSize: 11.5, color: "#92400e" }}>
                <AlertTriangle size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                Te faltan {currency}{" "}
                {(Number(totalAmountLocal) - Number(walletBalance)).toFixed(2)}. Recarga
                tu billetera con transferencia (0% comisión) o paga con PayPal.
              </div>
            )}
        </div>
      )}

      {paymentMethod === "BANK_TRANSFER" && (
        <div
          className="sl-panel sl-stack"
          style={{ gap: 10, background: "#f8fafc", borderColor: "#cbd5e1" }}
        >
          <strong style={{ fontSize: 13 }}>
            Transferencia / Depósito Bancario Local (0% comisión · Verificado con Gemini IA)
          </strong>

          {saleChannel === "LIVE" && (
            <div
              style={{
                padding: 8,
                borderRadius: 8,
                background: "#fffbeb",
                border: "1px solid #fde68a",
                fontSize: 11.5,
                color: "#92400e",
              }}
            >
              Tip para Subastas Live: para pujar y pagar en 1 segundo sin esperas, te
              recomendamos recargar tu <strong>Billetera / Poder de Puja</strong> antes
              del Live.
            </div>
          )}

          {config?.bankAccounts?.length > 0 ? (
            <div className="sl-stack" style={{ gap: 6 }}>
              {config.bankAccounts.map((acc) => {
                const active = String(selectedBankId) === String(acc.id);
                return (
                  <div
                    key={acc.id}
                    onClick={() => setSelectedBankId(String(acc.id))}
                    style={{
                      padding: 9,
                      borderRadius: 9,
                      border: active ? "2px solid #059669" : "1px solid var(--line)",
                      background: active ? "#ecfdf5" : "#ffffff",
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong>
                        {acc.bank_name} ({acc.account_type} · {acc.currency_code})
                      </strong>
                      <button
                        type="button"
                        className="sl-btn sl-btn-light"
                        style={{ padding: "2px 7px", fontSize: 11 }}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          copyAccount(acc);
                        }}
                      >
                        <Copy size={11} />
                        {copiedId === acc.id ? "¡Copiado!" : "Copiar"}
                      </button>
                    </div>
                    <div>
                      Cuenta: <code>{acc.account_number}</code> · {acc.account_holder}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ fontSize: 12, color: "#92400e" }}>
              Configura tus cuentas bancarias en <strong>Admin → Pagos Locales</strong>{" "}
              para que aparezcan aquí.
            </div>
          )}

          {!createdBankOrder ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleCreateBankOrder}
              className="sl-btn sl-btn-primary"
            >
              <Building2 size={15} />
              {busy
                ? "Generando referencia única..."
                : `Paso 1: Generar código de orden por ${currency} ${Number(
                    totalAmountLocal
                  ).toFixed(2)}`}
            </button>
          ) : proofResult ? (
            <div
              style={{
                padding: 12,
                borderRadius: 10,
                background: "#ecfdf5",
                border: "1px solid #86efac",
                color: "#065f46",
                fontSize: 12.5,
              }}
            >
              <CheckCircle2 size={16} style={{ verticalAlign: "middle", marginRight: 6 }} />
              <strong>{proofResult.message}</strong>
              <div style={{ marginTop: 6 }}>
                Referencia: <code>{createdBankOrder.referenceCode}</code> · Estado:{" "}
                <strong>En revisión rápida del administrador</strong>.
              </div>
              {proofResult.aiSummary && (
                <div
                  style={{
                    marginTop: 6,
                    padding: 8,
                    borderRadius: 8,
                    background: "#ffffff",
                    color: "#0f172a",
                    fontSize: 11.5,
                  }}
                >
                  <Sparkles size={13} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  Gemini IA detectó: {proofResult.aiSummary.bankName || "Banco"} ·{" "}
                  {proofResult.aiSummary.currency || currency}{" "}
                  {proofResult.aiSummary.amount ?? "N/D"} · Boleta{" "}
                  {proofResult.aiSummary.receiptNumber || "N/D"}.
                </div>
              )}
            </div>
          ) : (
            <div className="sl-stack" style={{ gap: 8 }}>
              <div
                style={{
                  padding: 10,
                  borderRadius: 9,
                  background: "#eff6ff",
                  border: "1px solid #93c5fd",
                  fontSize: 12.5,
                }}
              >
                <strong>Paso 2: Transfiere {currency} {Number(totalAmountLocal).toFixed(2)}</strong>{" "}
                usando en el concepto la referencia:{" "}
                <code style={{ fontWeight: 900 }}>{createdBankOrder.referenceCode}</code>{" "}
                y sube la captura de tu boleta abajo:
              </div>
              <input
                type="text"
                value={receiptNumber}
                onChange={(e) => setReceiptNumber(e.target.value)}
                placeholder="Número de boleta o autorización (opcional)"
                className="sl-input"
              />
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                className="sl-input"
              />
              <button
                type="button"
                disabled={busy}
                onClick={handleUploadBankProof}
                className="sl-btn sl-btn-primary"
                style={{ background: "#059669" }}
              >
                <Upload size={15} />
                {busy
                  ? "Subiendo y verificando con Gemini IA..."
                  : "Subir boleta de transferencia"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
