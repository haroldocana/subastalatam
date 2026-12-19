import React, { useEffect, useMemo, useState } from "react";
import {
  Gavel,
  Clock,
  ShieldCheck,
  CreditCard,
  Lock,
  Trash2,
  Trophy,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  History,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL || "";
const DURATION_OPTIONS = [1, 3, 5, 6, 7, 10];

function formatMoneyLocal(amount, country) {
  const num = Number(amount || 0);
  const symbol = country?.symbol || "$";
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.001;
  return `${symbol} ${num.toLocaleString("en-US", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

function formatRemainingCountdown(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (safe <= 0) return { text: "00:00:00", urgency: "ENDED" };

  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;

  if (days >= 1) {
    return {
      text: `${days}d ${String(hours).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m`,
      urgency: "NORMAL",
    };
  }
  if (hours >= 1) {
    return {
      text: `${hours}h ${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`,
      urgency: "SOON",
    };
  }
  return {
    text: `${String(mins).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`,
    urgency: "FINAL_HOUR",
  };
}

export default function MarketplaceTimedAuctionBox({
  item,
  country = { code: "GT", currency: "GTQ", symbol: "Q", rate: 7.8 },
  currentUser = null,
  apiUrl = API_BASE,
  onListingUpdated,
  onListingDeleted,
  onOpenWinnerCheckout,
  onLogEvent,
}) {
  const rate = Math.max(0.01, Number(country?.rate || 1));

  const isSellerOwner = useMemo(() => {
    if (!currentUser || !item) return false;
    const role = String(currentUser.role_type || "").toUpperCase();
    if (role === "ADMIN") return true;
    if (item.sellerUserId && Number(item.sellerUserId) === Number(currentUser.id)) {
      return true;
    }
    if (
      item.sellerEmail &&
      currentUser.email &&
      String(item.sellerEmail).toLowerCase() ===
        String(currentUser.email).toLowerCase()
    ) {
      return true;
    }
    return false;
  }, [currentUser, item]);

  // Estado sincronizado de la subasta
  const [auctionData, setAuctionData] = useState(null);
  const [bidsHistory, setBidsHistory] = useState([]);
  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [loadingAuction, setLoadingAuction] = useState(false);

  // Configuración inicial del vendedor (solo disponible ANTES de quedar bloqueada)
  const [durationDays, setDurationDays] = useState(6);
  const [minBidInput, setMinBidInput] = useState("");
  const [configuring, setConfiguring] = useState(false);

  // Confirmación para eliminar producto (única vía para detener la subasta)
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Validación de tarjeta/PayPal del comprador (SIN suscripción)
  const [paymentProfile, setPaymentProfile] = useState(null);
  const [showCardForm, setShowCardForm] = useState(false);
  const [methodType, setMethodType] = useState("CARD"); // "CARD" | "PAYPAL"
  const [cardHolder, setCardHolder] = useState(currentUser?.name || "");
  const [cardNumber, setCardNumber] = useState("");
  const [expMonth, setExpMonth] = useState("12");
  const [expYear, setExpYear] = useState("2028");
  const [cvv, setCvv] = useState("");
  const [paypalEmail, setPaypalEmail] = useState(currentUser?.email || "");
  const [savingCard, setSavingCard] = useState(false);

  // Puja del comprador
  const [maxBidInput, setMaxBidInput] = useState("");
  const [bidding, setBidding] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const fallbackLocalStart = useMemo(() => {
    if (!item) return 10;
    return Math.max(1, Math.round((Number(item.basePriceUsd) || 10) * rate));
  }, [item, rate]);

  useEffect(() => {
    setMinBidInput(String(fallbackLocalStart));
    setStatusMsg("");
    setErrorMsg("");
    setConfirmDelete(false);
    setMaxBidInput("");
  }, [item?.id, fallbackLocalStart]);

  async function loadAuctionState() {
    if (!item) return;
    if (!apiUrl || !item.dbId) {
      // Respaldo visual para lotes demo locales (6 días)
      const endsAt =
        item.auctionEndsAt ||
        new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString();
      const rem = Math.max(
        0,
        Math.floor((new Date(endsAt).getTime() - Date.now()) / 1000)
      );
      setAuctionData({
        id: item.id,
        status: item.status === "CANCELLED_BY_SELLER" ? "CANCELLED_BY_SELLER" : "ACTIVE",
        auction_locked: Boolean(item.auctionLocked || item.mode?.includes("Subasta")),
        auction_duration_days: item.auctionDurationDays || 6,
        auction_ends_at: endsAt,
        starting_bid: fallbackLocalStart,
        current_bid_amount: item.currentBidLocal || fallbackLocalStart,
        current_bidder_name: item.currentBidderName || null,
        bids_count: item.bidsCount || 0,
        currency_code: country.currency,
      });
      setRemainingSeconds(rem);
      return;
    }

    setLoadingAuction(true);
    try {
      const res = await fetch(`${apiUrl}/api/marketplace/auctions/${item.dbId}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.listing) {
        setAuctionData(data.listing);
        setBidsHistory(data.bids || []);
        setRemainingSeconds(
          data.remainingSeconds !== null && data.remainingSeconds !== undefined
            ? data.remainingSeconds
            : null
        );
      }
    } finally {
      setLoadingAuction(false);
    }
  }

  async function loadBuyerPaymentMethod() {
    if (!apiUrl || !currentUser?.id) return;
    try {
      const res = await fetch(`${apiUrl}/api/buyer/payment-method`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.paymentMethod) {
        setPaymentProfile(data.paymentMethod);
      }
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadAuctionState();
  }, [item?.id, item?.dbId, apiUrl]);

  useEffect(() => {
    loadBuyerPaymentMethod();
  }, [currentUser?.id, apiUrl]);

  // Reloj regresivo segundo a segundo (días -> horas -> minutos -> segundos -> 00:00:00)
  useEffect(() => {
    if (remainingSeconds === null || remainingSeconds <= 0) return undefined;
    if (auctionData && String(auctionData.status || "").toUpperCase() !== "ACTIVE") {
      return undefined;
    }

    const interval = setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          // Al llegar a 00:00:00 consulta al backend para cerrar y coronar al ganador
          setTimeout(() => loadAuctionState(), 600);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [remainingSeconds === null, remainingSeconds > 0, auctionData?.status]);

  if (!item) return null;

  const auctionStatus = String(auctionData?.status || "ACTIVE").toUpperCase();
  const isLocked = Boolean(
    auctionData?.auction_locked || auctionData?.auction_ends_at
  );
  const isCancelled = auctionStatus === "CANCELLED_BY_SELLER";
  const isEnded =
    auctionStatus === "SOLD" ||
    auctionStatus === "ENDED_NO_BIDS" ||
    (isLocked && remainingSeconds === 0);

  const bidsCount = Number(auctionData?.bids_count || 0);
  const startingBidLocal = Number(
    auctionData?.starting_bid || fallbackLocalStart
  );
  const currentPriceLocal = Number(
    auctionData?.current_bid_amount || startingBidLocal
  );
  const minNextBidLocal =
    bidsCount === 0
      ? startingBidLocal
      : Number((currentPriceLocal + 1).toFixed(2));

  const countdown = formatRemainingCountdown(remainingSeconds ?? 0);
  const isCardVerified = Boolean(
    paymentProfile?.payment_method_verified ||
      String(currentUser?.role_type || "").toUpperCase() === "ADMIN"
  );

  // VENDEDOR: Iniciar subasta de 6 días (una sola vez; luego queda INALTERABLE)
  async function handleStartTimedAuction(e) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    const parsedMin = parseFloat(minBidInput);
    if (!Number.isFinite(parsedMin) || parsedMin <= 0) {
      setErrorMsg("Ingresa un precio mínimo válido mayor a 0.");
      return;
    }

    setConfiguring(true);
    try {
      if (apiUrl && item.dbId) {
        const res = await fetch(
          `${apiUrl}/api/marketplace/auctions/${item.dbId}/configure`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              durationDays,
              minBid: parsedMin,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "No se pudo iniciar la subasta.");
        }
        setAuctionData(data.listing);
        setRemainingSeconds(durationDays * 86400);
        setStatusMsg(data.message);
        onListingUpdated?.(item.id, data.listing);
      } else {
        const endsAt = new Date(
          Date.now() + durationDays * 24 * 60 * 60 * 1000
        ).toISOString();
        setAuctionData((prev) => ({
          ...(prev || {}),
          status: "ACTIVE",
          auction_locked: true,
          auction_duration_days: durationDays,
          auction_ends_at: endsAt,
          starting_bid: parsedMin,
          current_bid_amount: parsedMin,
          bids_count: 0,
        }));
        setRemainingSeconds(durationDays * 86400);
        setStatusMsg(
          `Subasta de ${durationDays} días iniciada e inalterable desde ${formatMoneyLocal(parsedMin, country)}.`
        );
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setConfiguring(false);
    }
  }

  // VENDEDOR: ÚNICA FORMA DE DETENER -> ELIMINAR EL PRODUCTO
  async function handleDeleteProductToStopAuction() {
    setErrorMsg("");
    setStatusMsg("");
    setDeleting(true);
    try {
      if (apiUrl && item.dbId) {
        const res = await fetch(
          `${apiUrl}/api/marketplace/auctions/${item.dbId}`,
          { method: "DELETE" }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "No se pudo eliminar el producto.");
        }
        setAuctionData(data.listing);
        setStatusMsg(data.message);
      } else {
        setAuctionData((prev) => ({
          ...(prev || {}),
          status: "CANCELLED_BY_SELLER",
        }));
        setStatusMsg("Producto eliminado y subasta detenida.");
      }

      onLogEvent?.({
        type: "SUBASTA_ELIMINADA_POR_VENDEDOR",
        actor: currentUser?.email || "Vendedor",
        detail: `Producto "${item.title}" eliminado para detener la subasta del Marketplace.`,
      });
      onListingDeleted?.(item.id);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  }

  // COMPRADOR: Validar tarjeta o PayPal (SIN requerir suscripción)
  async function handleValidateCard(e) {
    e.preventDefault();
    setErrorMsg("");
    setStatusMsg("");
    if (!apiUrl) {
      setPaymentProfile({
        payment_method_verified: true,
        payment_card_brand: methodType === "PAYPAL" ? "PAYPAL" : "VISA",
        payment_card_last4: cardNumber.replace(/\D/g, "").slice(-4) || "4242",
      });
      setShowCardForm(false);
      setStatusMsg("Método de pago validado. Ya puedes pujar sin suscripción.");
      return;
    }

    setSavingCard(true);
    try {
      const res = await fetch(`${apiUrl}/api/buyer/payment-method`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          methodType,
          holderName: cardHolder.trim(),
          cardNumber,
          expMonth: Number(expMonth),
          expYear: Number(expYear),
          cvv,
          paypalEmail: paypalEmail.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo validar tu tarjeta.");
      }
      setPaymentProfile(data.paymentMethod);
      setShowCardForm(false);
      setCardNumber("");
      setCvv("");
      setStatusMsg(data.message);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setSavingCard(false);
    }
  }

  // COMPRADOR: Enviar puja rápida (+1) o Puja Máxima
  async function submitBid(bidAmountLocal, maxBidLocalVal = null) {
    setErrorMsg("");
    setStatusMsg("");

    if (!currentUser?.id && !currentUser?.email) {
      setErrorMsg(
        "Regístrate e inicia sesión para pujar. Los compradores NO requieren suscripción."
      );
      return;
    }
    if (!isCardVerified) {
      setShowCardForm(true);
      setErrorMsg(
        "Valida primero tu tarjeta (Visa/Mastercard) o PayPal para poder pujar (sin suscripción)."
      );
      return;
    }

    setBidding(true);
    try {
      if (apiUrl && item.dbId) {
        const res = await fetch(
          `${apiUrl}/api/marketplace/auctions/${item.dbId}/bid`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              bidAmount: bidAmountLocal,
              maxBidAmount: maxBidLocalVal,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data.code === "PAYMENT_METHOD_REQUIRED") {
            setShowCardForm(true);
          }
          throw new Error(data.error || "No se pudo registrar tu puja.");
        }
        setAuctionData(data.listing);
        setStatusMsg(data.message);
        setMaxBidInput("");
        await loadAuctionState();
      } else {
        const nextPrice = maxBidLocalVal
          ? Math.max(minNextBidLocal, Math.min(maxBidLocalVal, minNextBidLocal))
          : bidAmountLocal;
        setAuctionData((prev) => ({
          ...(prev || {}),
          auction_locked: true,
          current_bid_amount: nextPrice,
          current_bidder_name: currentUser.name || currentUser.email,
          bids_count: Number(prev?.bids_count || 0) + 1,
        }));
        setStatusMsg(
          `¡Vas ganando con ${formatMoneyLocal(nextPrice, country)}!`
        );
        setMaxBidInput("");
      }

      onLogEvent?.({
        type: "PUJA_SUBASTA_MARKETPLACE",
        actor: currentUser?.email || "Comprador",
        detail: `Puja registrada en "${item.title}" por ${formatMoneyLocal(bidAmountLocal, country)}.`,
      });
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setBidding(false);
    }
  }

  return (
    <div
      className="sl-panel sl-stack"
      style={{
        gap: 12,
        background: "#f8fafc",
        border: "1.5px solid #cbd5e1",
      }}
    >
      {/* Encabezado y reloj regresivo */}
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
          <Gavel size={17} color="var(--brand)" />
          <div>
            <strong style={{ fontSize: 14 }}>
              Subasta en Marketplace (sin Live)
            </strong>
            <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
              Compradores sin suscripción · Solo registro + tarjeta validada
            </div>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {isLocked && !isCancelled && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 900,
                fontVariantNumeric: "tabular-nums",
                background:
                  countdown.urgency === "FINAL_HOUR" || isEnded
                    ? "#fee2e2"
                    : countdown.urgency === "SOON"
                    ? "#fef3c7"
                    : "#dbeafe",
                color:
                  countdown.urgency === "FINAL_HOUR" || isEnded
                    ? "#b91c1c"
                    : countdown.urgency === "SOON"
                    ? "#92400e"
                    : "#1d4ed8",
              }}
            >
              <Clock size={13} />
              {isEnded ? "FINALIZADA · 00:00:00" : `Termina en ${countdown.text}`}
            </span>
          )}
          <button
            type="button"
            onClick={loadAuctionState}
            disabled={loadingAuction}
            className="sl-btn sl-btn-light"
            style={{ minHeight: 28, padding: "4px 8px", fontSize: 11.5 }}
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </div>

      {isCancelled ? (
        <div className="sl-alert sl-alert-danger">
          <AlertCircle size={15} />
          <span>
            El vendedor eliminó este producto y la subasta fue detenida.
          </span>
        </div>
      ) : (
        <>
          {/* Resumen de puja actual y ganador */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
              gap: 10,
              padding: 12,
              borderRadius: 12,
              background: "#ffffff",
              border: "1px solid var(--line)",
            }}
          >
            <div>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>
                {bidsCount > 0 ? "Puja actual ganadora" : "Precio mínimo inicial"}
              </div>
              <div style={{ fontSize: 20, fontWeight: 900, color: "var(--brand)" }}>
                {formatMoneyLocal(currentPriceLocal, country)}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>
                Pujas recibidas
              </div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>
                {bidsCount} {bidsCount === 1 ? "puja" : "pujas"}
              </div>
              <div style={{ fontSize: 11.5, color: "#059669", fontWeight: 700 }}>
                {auctionData?.winner_name
                  ? `🏆 Ganador: ${auctionData.winner_name}`
                  : auctionData?.current_bidder_name
                  ? `🏆 Líder: ${auctionData.current_bidder_name}`
                  : "Sé el primero en pujar"}
              </div>
            </div>
            <div>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>
                Integridad de subasta
              </div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 800,
                  color: "#0f766e",
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  marginTop: 2,
                }}
              >
                <ShieldCheck size={14} />
                {isLocked ? "Bloqueada (inalterable)" : "Pendiente de iniciar"}
              </div>
            </div>
          </div>

          {/* RESULTADO FINAL AL LLEGAR A 00:00:00 */}
          {isEnded && (
            <div className="sl-alert sl-alert-ok">
              <Trophy size={16} />
              <div style={{ display: "grid", gap: 6, flex: 1 }}>
                <strong>
                  {auctionData?.winner_name || auctionData?.current_bidder_name
                    ? `¡Subasta finalizada! Ganador: ${auctionData.winner_name || auctionData.current_bidder_name} con ${formatMoneyLocal(auctionData.winning_amount || currentPriceLocal, country)}`
                    : "Subasta finalizada sin pujas registradas."}
                </strong>
                {onOpenWinnerCheckout &&
                  (auctionData?.winner_user_id === currentUser?.id ||
                    auctionData?.current_bidder_id === currentUser?.id) && (
                    <button
                      type="button"
                      onClick={() =>
                        onOpenWinnerCheckout(
                          item,
                          Number(
                            (
                              (auctionData.winning_amount || currentPriceLocal) /
                              rate
                            ).toFixed(2)
                          )
                        )
                      }
                      className="sl-btn sl-btn-primary"
                      style={{ justifySelf: "start" }}
                    >
                      Completar pago de subasta ganada
                    </button>
                  )}
              </div>
            </div>
          )}

          {/* PANEL DEL VENDEDOR: Iniciar (si aún no corre) o solo Eliminar producto (si ya corre) */}
          {isSellerOwner && !isEnded && (
            <div
              style={{
                padding: 12,
                borderRadius: 12,
                background: "#ffffff",
                border: "1px solid var(--line)",
                display: "grid",
                gap: 8,
              }}
            >
              {!isLocked ? (
                <form onSubmit={handleStartTimedAuction} style={{ display: "grid", gap: 8 }}>
                  <strong style={{ fontSize: 12.5 }}>
                    Lanzar subasta en Marketplace (una vez iniciada NO puede alterarse)
                  </strong>
                  <div className="sl-grid-2" style={{ gap: 8 }}>
                    <label style={{ display: "grid", gap: 3, fontSize: 11.5 }}>
                      Precio mínimo ({country.currency})
                      <input
                        type="number"
                        step="1"
                        min="1"
                        value={minBidInput}
                        onChange={(e) => setMinBidInput(e.target.value)}
                        className="sl-input"
                      />
                    </label>
                    <label style={{ display: "grid", gap: 3, fontSize: 11.5 }}>
                      Duración (días)
                      <select
                        value={durationDays}
                        onChange={(e) => setDurationDays(Number(e.target.value))}
                        className="sl-select"
                      >
                        {DURATION_OPTIONS.map((d) => (
                          <option key={d} value={d}>
                            {d} {d === 1 ? "día" : "días"}
                            {d === 6 ? " (Recomendado)" : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={configuring}
                    className="sl-btn sl-btn-primary"
                  >
                    <Gavel size={14} />
                    {configuring
                      ? "Iniciando subasta..."
                      : `Iniciar subasta de ${durationDays} días`}
                  </button>
                </form>
              ) : (
                <div style={{ display: "grid", gap: 8 }}>
                  <div
                    style={{
                      fontSize: 12,
                      color: "#475569",
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <Lock size={14} color="#0f766e" />
                    <span>
                      <strong>Subasta en curso e inalterable:</strong> no se permite
                      modificar el precio mínimo ni el tiempo. Para detenerla, la única
                      opción permitida es eliminar el producto.
                    </span>
                  </div>

                  {!confirmDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="sl-btn"
                      style={{
                        justifySelf: "start",
                        background: "#fff1f2",
                        color: "#be123c",
                        border: "1px solid #fecdd3",
                        fontWeight: 800,
                      }}
                    >
                      <Trash2 size={14} />
                      Eliminar producto para detener subasta
                    </button>
                  ) : (
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <span style={{ fontSize: 12, fontWeight: 800, color: "#be123c" }}>
                        ¿Seguro? Esto eliminará el producto del Marketplace:
                      </span>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={handleDeleteProductToStopAuction}
                        className="sl-btn"
                        style={{
                          background: "#dc2626",
                          color: "#fff",
                          border: "none",
                          fontWeight: 800,
                        }}
                      >
                        {deleting ? "Eliminando..." : "Sí, eliminar producto"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="sl-btn sl-btn-light"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* PANEL DEL COMPRADOR: Validación de tarjeta sin suscripción + Puja +1 / Puja Máxima */}
          {!isEnded && (
            <div style={{ display: "grid", gap: 10 }}>
              {/* Estado de tarjeta validada del comprador */}
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                  padding: "8px 10px",
                  borderRadius: 10,
                  background: isCardVerified ? "#ecfdf5" : "#fffbeb",
                  border: isCardVerified
                    ? "1px solid #a7f3d0"
                    : "1px solid #fde68a",
                  fontSize: 12,
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <CreditCard
                    size={14}
                    color={isCardVerified ? "#059669" : "#d97706"}
                  />
                  {isCardVerified ? (
                    <span>
                      Método validado (sin suscripción):{" "}
                      <strong>
                        {paymentProfile?.payment_card_brand || "VERIFICADO"}{" "}
                        {paymentProfile?.payment_card_last4
                          ? `****${paymentProfile.payment_card_last4}`
                          : ""}
                      </strong>
                    </span>
                  ) : (
                    <span>
                      Valida tu tarjeta o PayPal para pujar (los compradores{" "}
                      <strong>no pagan suscripción</strong>).
                    </span>
                  )}
                </span>

                <button
                  type="button"
                  onClick={() => setShowCardForm((v) => !v)}
                  className="sl-btn sl-btn-light"
                  style={{ minHeight: 28, padding: "4px 10px", fontSize: 11.5 }}
                >
                  {showCardForm
                    ? "Cerrar"
                    : isCardVerified
                    ? "Cambiar tarjeta"
                    : "Validar tarjeta / PayPal"}
                </button>
              </div>

              {showCardForm && (
                <form
                  onSubmit={handleValidateCard}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    background: "#ffffff",
                    border: "1px solid #cbd5e1",
                    display: "grid",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => setMethodType("CARD")}
                      className={`sl-btn ${
                        methodType === "CARD" ? "sl-btn-primary" : "sl-btn-light"
                      }`}
                      style={{ minHeight: 30, fontSize: 12 }}
                    >
                      Visa / Mastercard
                    </button>
                    <button
                      type="button"
                      onClick={() => setMethodType("PAYPAL")}
                      className={`sl-btn ${
                        methodType === "PAYPAL" ? "sl-btn-primary" : "sl-btn-light"
                      }`}
                      style={{ minHeight: 30, fontSize: 12 }}
                    >
                      PayPal
                    </button>
                  </div>

                  {methodType === "CARD" ? (
                    <>
                      <input
                        type="text"
                        value={cardHolder}
                        onChange={(e) => setCardHolder(e.target.value)}
                        placeholder="Nombre en la tarjeta"
                        className="sl-input"
                        required
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        placeholder="Número de tarjeta (solo se validan y guardan últimos 4 dígitos)"
                        className="sl-input"
                        required
                      />
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                        <input
                          type="number"
                          min="1"
                          max="12"
                          value={expMonth}
                          onChange={(e) => setExpMonth(e.target.value)}
                          placeholder="Mes (MM)"
                          className="sl-input"
                          required
                        />
                        <input
                          type="number"
                          min="2026"
                          max="2040"
                          value={expYear}
                          onChange={(e) => setExpYear(e.target.value)}
                          placeholder="Año (AAAA)"
                          className="sl-input"
                          required
                        />
                        <input
                          type="password"
                          maxLength={4}
                          value={cvv}
                          onChange={(e) => setCvv(e.target.value)}
                          placeholder="CVV"
                          className="sl-input"
                          required
                        />
                      </div>
                    </>
                  ) : (
                    <input
                      type="email"
                      value={paypalEmail}
                      onChange={(e) => setPaypalEmail(e.target.value)}
                      placeholder="Correo de tu cuenta PayPal"
                      className="sl-input"
                      required
                    />
                  )}

                  <button
                    type="submit"
                    disabled={savingCard}
                    className="sl-btn sl-btn-primary"
                  >
                    <ShieldCheck size={14} />
                    {savingCard ? "Validando..." : "Guardar y habilitar pujas"}
                  </button>
                </form>
              )}

              {/* Controles de puja rápida (+1) y Puja Máxima */}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  disabled={bidding}
                  onClick={() => submitBid(minNextBidLocal, null)}
                  className="sl-btn sl-btn-primary"
                  style={{ flex: "1 1 180px", fontWeight: 900 }}
                >
                  <Gavel size={15} />
                  {bidding
                    ? "Registrando puja..."
                    : `Pujar ahora ${formatMoneyLocal(minNextBidLocal, country)}`}
                </button>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = parseFloat(maxBidInput);
                    if (!Number.isFinite(parsed) || parsed < minNextBidLocal) {
                      setErrorMsg(
                        `Tu puja máxima debe ser al menos ${formatMoneyLocal(minNextBidLocal, country)}.`
                      );
                      return;
                    }
                    submitBid(minNextBidLocal, parsed);
                  }}
                  style={{ display: "flex", gap: 6, flex: "1 1 220px" }}
                >
                  <input
                    type="number"
                    step="1"
                    min={minNextBidLocal}
                    value={maxBidInput}
                    onChange={(e) => setMaxBidInput(e.target.value)}
                    placeholder={`Puja máxima (mín. ${minNextBidLocal})`}
                    className="sl-input"
                    style={{ flex: 1 }}
                  />
                  <button
                    type="submit"
                    disabled={bidding}
                    className="sl-btn sl-btn-dark"
                  >
                    Puja máx
                  </button>
                </form>
              </div>
            </div>
          )}

          {statusMsg && (
            <div className="sl-alert sl-alert-ok" style={{ fontSize: 12 }}>
              <CheckCircle2 size={14} /> <span>{statusMsg}</span>
            </div>
          )}
          {errorMsg && (
            <div className="sl-alert sl-alert-danger" style={{ fontSize: 12 }}>
              <AlertCircle size={14} /> <span>{errorMsg}</span>
            </div>
          )}

          {/* Historial de pujas */}
          {bidsHistory.length > 0 && (
            <div
              style={{
                paddingTop: 8,
                borderTop: "1px solid var(--line)",
                display: "grid",
                gap: 5,
                fontSize: 12,
              }}
            >
              <strong style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <History size={13} /> Historial reciente de pujas ({bidsHistory.length})
              </strong>
              {bidsHistory.slice(0, 6).map((b) => (
                <div
                  key={b.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    color: "#475569",
                  }}
                >
                  <span>{b.bidder_masked || b.bidder_name}</span>
                  <strong>
                    {b.currency_code || country.currency} {b.bid_amount}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
