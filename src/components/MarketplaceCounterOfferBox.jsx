import React, { useEffect, useMemo, useState } from "react";
import {
  Tag,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Mail,
  Send,
  Settings,
  RefreshCw,
  ShoppingBag,
  Lock,
  Clock,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL || "";

function formatMoneyLocal(amount, country) {
  const num = Number(amount || 0);
  const symbol = country?.symbol || "$";
  return `${symbol} ${num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function MarketplaceCounterOfferBox({
  mode = "item", // "item" | "inbox"
  item = null,
  country = { code: "GT", currency: "GTQ", symbol: "Q", rate: 7.8 },
  currentUser = null,
  apiUrl = API_BASE,
  onUpdateListingSettings,
  onAcceptAndCheckout,
  onLogEvent,
}) {
  const rate = Math.max(0.01, Number(country?.rate || 1));
  const publishedLocal = useMemo(() => {
    if (!item) return 0;
    return Number(((Number(item.basePriceUsd) || 0) * rate).toFixed(2));
  }, [item, rate]);

  const initialAllow = Boolean(
    item?.allowCounterOffer ?? item?.allowsBestOffer ?? item?.allow_counter_offer
  );
  const initialMinLocal = useMemo(() => {
    if (item?.minCounterOfferLocal != null && Number(item.minCounterOfferLocal) > 0) {
      return Number(item.minCounterOfferLocal);
    }
    if (item?.min_counter_offer_amount != null && Number(item.min_counter_offer_amount) > 0) {
      return Number(item.min_counter_offer_amount);
    }
    if (item?.minOfferUsd != null && Number(item.minOfferUsd) > 0) {
      return Number((Number(item.minOfferUsd) * rate).toFixed(2));
    }
    return publishedLocal > 0 ? Number((publishedLocal * 0.75).toFixed(2)) : 0;
  }, [item, rate, publishedLocal]);

  // Estado de configuración del vendedor en este producto
  const [allowOffer, setAllowOffer] = useState(initialAllow);
  const [minAllowedLocal, setMinAllowedLocal] = useState(
    initialMinLocal > 0 ? String(initialMinLocal) : ""
  );
  const [savingConfig, setSavingConfig] = useState(false);
  const [configMsg, setConfigMsg] = useState("");
  const [configErr, setConfigErr] = useState("");

  // Estado de contraoferta del comprador
  const [offerInput, setOfferInput] = useState("");
  const [buyerMsg, setBuyerMsg] = useState("");
  const [sendingOffer, setSendingOffer] = useState(false);
  const [offerSuccess, setOfferSuccess] = useState("");
  const [offerError, setOfferError] = useState("");

  // Estado del buzón (mode === "inbox")
  const [receivedOffers, setReceivedOffers] = useState([]);
  const [sentOffers, setSentOffers] = useState([]);
  const [inboxLoading, setInboxLoading] = useState(false);
  const [inboxError, setInboxError] = useState("");
  const [decisionBusyId, setDecisionBusyId] = useState(null);

  useEffect(() => {
    setAllowOffer(initialAllow);
    setMinAllowedLocal(initialMinLocal > 0 ? String(initialMinLocal) : "");
    setOfferInput("");
    setBuyerMsg("");
    setOfferSuccess("");
    setOfferError("");
    setConfigMsg("");
    setConfigErr("");
  }, [item?.id, initialAllow, initialMinLocal]);

  const isSellerOwner = useMemo(() => {
    if (!currentUser) return false;
    const role = String(currentUser.role_type || "").toUpperCase();
    if (role === "ADMIN") return true;
    if (!item) return Boolean(currentUser.can_sell);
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

  const effectiveMinLocal = useMemo(() => {
    const parsed = parseFloat(minAllowedLocal);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    return initialMinLocal;
  }, [minAllowedLocal, initialMinLocal]);

  async function loadInbox() {
    if (!apiUrl || !currentUser?.id) return;
    setInboxLoading(true);
    setInboxError("");
    try {
      const res = await fetch(`${apiUrl}/api/marketplace/counter-offers`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudieron cargar las contraofertas.");
      }
      setReceivedOffers(data.receivedOffers || []);
      setSentOffers(data.sentOffers || []);
    } catch (err) {
      setInboxError(err.message);
    } finally {
      setInboxLoading(false);
    }
  }

  useEffect(() => {
    if (mode === "inbox" && currentUser?.id) {
      loadInbox();
    }
  }, [mode, currentUser?.id, apiUrl]);

  async function handleSaveSellerConfig(e) {
    e.preventDefault();
    setConfigMsg("");
    setConfigErr("");

    const parsedMin = parseFloat(minAllowedLocal);
    if (allowOffer) {
      if (!Number.isFinite(parsedMin) || parsedMin <= 0) {
        setConfigErr("Ingresa un precio mínimo aceptado mayor a 0.");
        return;
      }
      if (publishedLocal > 0 && parsedMin >= publishedLocal) {
        setConfigErr(
          `El mínimo (${formatMoneyLocal(parsedMin, country)}) debe ser menor al precio publicado (${formatMoneyLocal(publishedLocal, country)}).`
        );
        return;
      }
    }

    setSavingConfig(true);
    try {
      if (apiUrl && item?.dbId) {
        const res = await fetch(
          `${apiUrl}/api/listings/${item.dbId}/counter-offer-settings`,
          {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              allowCounterOffer: allowOffer,
              minCounterOfferAmount: allowOffer ? parsedMin : null,
            }),
          }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "No se pudo guardar la configuración.");
        }
      }

      onUpdateListingSettings?.(item.id, {
        allowsBestOffer: allowOffer,
        allowCounterOffer: allowOffer,
        minCounterOfferLocal: allowOffer ? parsedMin : null,
        minOfferUsd: allowOffer ? Number((parsedMin / rate).toFixed(4)) : null,
      });

      setConfigMsg(
        allowOffer
          ? `Contraoferta activada en Marketplace: los compradores podrán ofertar desde ${formatMoneyLocal(parsedMin, country)} hasta debajo de ${formatMoneyLocal(publishedLocal, country)}.`
          : "Contraoferta desactivada para este producto."
      );
    } catch (err) {
      setConfigErr(err.message);
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSendCounterOffer(e) {
    e.preventDefault();
    setOfferError("");
    setOfferSuccess("");

    if (!currentUser?.id && !currentUser?.email) {
      setOfferError("Inicia sesión con tu cuenta aprobada para enviar una contraoferta.");
      return;
    }

    const offered = parseFloat(offerInput);
    if (!Number.isFinite(offered) || offered <= 0) {
      setOfferError("Ingresa un monto válido para tu contraoferta.");
      return;
    }

    if (effectiveMinLocal > 0 && offered < effectiveMinLocal) {
      setOfferError(
        `Tu oferta (${formatMoneyLocal(offered, country)}) está por debajo del mínimo aceptado por el vendedor (${formatMoneyLocal(effectiveMinLocal, country)}).`
      );
      return;
    }

    if (publishedLocal > 0 && offered >= publishedLocal) {
      setOfferError(
        `Tu oferta iguala o supera el precio publicado (${formatMoneyLocal(publishedLocal, country)}). Puedes comprarlo directamente.`
      );
      return;
    }

    setSendingOffer(true);
    try {
      if (apiUrl && item?.dbId) {
        const res = await fetch(`${apiUrl}/api/marketplace/counter-offers`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            channel: "MARKETPLACE",
            listingId: item.dbId,
            offeredPrice: offered,
            message: buyerMsg.trim(),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "No se pudo enviar tu contraoferta.");
        }
        setOfferSuccess(
          data.message ||
            "Contraoferta enviada y notificada al vendedor en su correo y buzón."
        );
      } else {
        setOfferSuccess(
          `Contraoferta de ${formatMoneyLocal(offered, country)} registrada para "${item?.title}" y notificada al vendedor.`
        );
      }

      onLogEvent?.({
        type: "CONTRAOFERTA_MARKETPLACE",
        actor: currentUser?.email || "Comprador",
        detail: `Contraoferta de ${formatMoneyLocal(offered, country)} por "${item?.title}".`,
      });
      setOfferInput("");
      setBuyerMsg("");
    } catch (err) {
      setOfferError(err.message);
    } finally {
      setSendingOffer(false);
    }
  }

  async function handleRespondOffer(offer, decision) {
    if (!apiUrl || !offer?.id) return;
    setDecisionBusyId(offer.id);
    setInboxError("");
    try {
      const res = await fetch(
        `${apiUrl}/api/marketplace/counter-offers/${offer.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            sellerResponse:
              decision === "ACCEPTED"
                ? "Contraoferta aceptada por el vendedor."
                : "Contraoferta rechazada por el vendedor.",
          }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "No se pudo actualizar la contraoferta.");
      }
      await loadInbox();
    } catch (err) {
      setInboxError(err.message);
    } finally {
      setDecisionBusyId(null);
    }
  }

  // =========================================================================
  // MODO 1: BUZÓN DE CONTRAOFERTAS (para la pestaña "Ofertas y Bitácora")
  // =========================================================================
  if (mode === "inbox") {
    return (
      <div className="sl-panel sl-stack" style={{ gap: 14 }}>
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
            <p className="sl-card-cat">Exclusivo Marketplace · No aplica en Live</p>
            <h2 className="sl-section-title" style={{ fontSize: 18 }}>
              Contraofertas recibidas y enviadas
            </h2>
          </div>
          <button
            type="button"
            onClick={loadInbox}
            disabled={inboxLoading || !currentUser?.id}
            className="sl-btn sl-btn-light"
          >
            <RefreshCw size={14} />
            {inboxLoading ? "Actualizando..." : "Actualizar"}
          </button>
        </div>

        {!currentUser?.id && (
          <div className="sl-alert sl-alert-info">
            <Lock size={14} />
            <span>Inicia sesión para ver y responder contraofertas del Marketplace.</span>
          </div>
        )}

        {inboxError && (
          <div className="sl-alert sl-alert-danger">
            <AlertCircle size={15} />
            <span>{inboxError}</span>
          </div>
        )}

        {currentUser?.id && (
          <div className="sl-grid-2" style={{ gap: 14 }}>
            {/* Recibidas como vendedor */}
            <div
              className="sl-stack"
              style={{
                gap: 8,
                padding: 12,
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 13.5, display: "flex", alignItems: "center", gap: 6 }}>
                <Mail size={14} color="var(--brand)" />
                Recibidas como vendedor ({receivedOffers.length})
              </strong>

              {receivedOffers.length === 0 ? (
                <p className="sl-card-desc" style={{ margin: 0 }}>
                  Aún no has recibido contraofertas en tus productos publicados.
                </p>
              ) : (
                receivedOffers.map((of) => (
                  <div
                    key={of.id}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      background: "#ffffff",
                      border: "1px solid var(--line)",
                      display: "grid",
                      gap: 6,
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <strong>{of.listing_title || `Producto #${of.listing_id}`}</strong>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 999,
                          fontSize: 10.5,
                          fontWeight: 800,
                          background:
                            of.status === "ACCEPTED"
                              ? "#dcfce7"
                              : of.status === "REJECTED"
                              ? "#fee2e2"
                              : "#fef3c7",
                          color:
                            of.status === "ACCEPTED"
                              ? "#166534"
                              : of.status === "REJECTED"
                              ? "#991b1b"
                              : "#92400e",
                        }}
                      >
                        {of.status}
                      </span>
                    </div>
                    <div style={{ color: "var(--muted)" }}>
                      Comprador: <strong>{of.buyer_name || of.buyer_email}</strong>
                    </div>
                    <div>
                      Publicado: {of.currency_code} {of.published_price} ·{" "}
                      Mínimo: {of.currency_code} {of.min_allowed_price} ·{" "}
                      <strong style={{ color: "#059669" }}>
                        Oferta: {of.currency_code} {of.offered_price}
                      </strong>
                    </div>
                    {of.buyer_message && (
                      <div style={{ fontStyle: "italic", color: "#475569" }}>
                        “{of.buyer_message}”
                      </div>
                    )}
                    {of.status === "PENDING" && (
                      <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                        <button
                          type="button"
                          disabled={decisionBusyId === of.id}
                          onClick={() => handleRespondOffer(of, "ACCEPTED")}
                          className="sl-btn sl-btn-primary"
                          style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}
                        >
                          <CheckCircle2 size={13} /> Aceptar
                        </button>
                        <button
                          type="button"
                          disabled={decisionBusyId === of.id}
                          onClick={() => handleRespondOffer(of, "REJECTED")}
                          className="sl-btn sl-btn-light"
                          style={{ minHeight: 30, padding: "4px 10px", fontSize: 12 }}
                        >
                          <XCircle size={13} /> Rechazar
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Enviadas como comprador */}
            <div
              className="sl-stack"
              style={{
                gap: 8,
                padding: 12,
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 13.5, display: "flex", alignItems: "center", gap: 6 }}>
                <Tag size={14} color="var(--accent)" />
                Contraofertas enviadas ({sentOffers.length})
              </strong>

              {sentOffers.length === 0 ? (
                <p className="sl-card-desc" style={{ margin: 0 }}>
                  No has enviado contraofertas en el Marketplace todavía.
                </p>
              ) : (
                sentOffers.map((of) => (
                  <div
                    key={of.id}
                    style={{
                      padding: 10,
                      borderRadius: 10,
                      background: "#ffffff",
                      border: "1px solid var(--line)",
                      display: "grid",
                      gap: 6,
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                      <strong>{of.listing_title || `Producto #${of.listing_id}`}</strong>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 999,
                          fontSize: 10.5,
                          fontWeight: 800,
                          background:
                            of.status === "ACCEPTED"
                              ? "#dcfce7"
                              : of.status === "REJECTED"
                              ? "#fee2e2"
                              : "#fef3c7",
                          color:
                            of.status === "ACCEPTED"
                              ? "#166534"
                              : of.status === "REJECTED"
                              ? "#991b1b"
                              : "#92400e",
                        }}
                      >
                        {of.status}
                      </span>
                    </div>
                    <div>
                      Tu contraoferta:{" "}
                      <strong style={{ color: "var(--brand)" }}>
                        {of.currency_code} {of.offered_price}
                      </strong>{" "}
                      (publicado: {of.currency_code} {of.published_price})
                    </div>
                    <div style={{ fontSize: 11.5, color: "var(--muted)", display: "flex", alignItems: "center", gap: 4 }}>
                      <Clock size={12} />{" "}
                      {new Date(of.created_at).toLocaleString("es-419")}
                    </div>
                    {of.status === "ACCEPTED" && onAcceptAndCheckout && (
                      <button
                        type="button"
                        onClick={() => onAcceptAndCheckout(of)}
                        className="sl-btn sl-btn-primary"
                        style={{ minHeight: 32, fontSize: 12 }}
                      >
                        <ShoppingBag size={13} /> Pagar precio acordado (
                        {of.currency_code} {of.offered_price})
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // MODO 2: TARJETA DENTRO DEL DETALLE DEL PRODUCTO EN MARKETPLACE
  // =========================================================================
  if (!item) return null;

  return (
    <div
      className="sl-panel sl-stack"
      style={{ gap: 10, background: "var(--surface-soft)" }}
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
        <strong style={{ fontSize: 13.5, display: "flex", alignItems: "center", gap: 6 }}>
          <Tag size={15} color="var(--brand)" />
          Contraoferta en Marketplace
        </strong>
        <span
          style={{
            fontSize: 11,
            fontWeight: 800,
            padding: "2px 9px",
            borderRadius: 999,
            background: allowOffer ? "#dcfce7" : "#f1f5f9",
            color: allowOffer ? "#166534" : "#64748b",
          }}
        >
          {allowOffer ? "Habilitada por el vendedor" : "Solo precio publicado"}
        </span>
      </div>

      {/* Controles del vendedor dueño del producto */}
      {isSellerOwner && (
        <form
          onSubmit={handleSaveSellerConfig}
          style={{
            padding: 10,
            borderRadius: 10,
            background: "#ffffff",
            border: "1px solid var(--line)",
            display: "grid",
            gap: 8,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 800, display: "flex", alignItems: "center", gap: 5 }}>
            <Settings size={13} color="var(--brand)" />
            Opciones del vendedor (solo Marketplace, no aplica en Live)
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={allowOffer}
              onChange={(e) => setAllowOffer(e.target.checked)}
            />
            Permitir que los compradores envíen contraoferta por este producto
          </label>

          {allowOffer && (
            <div style={{ display: "grid", gap: 4 }}>
              <label style={{ fontSize: 11.5, color: "var(--muted)" }}>
                Precio mínimo que aceptas ({country.currency} · debe ser menor a{" "}
                {formatMoneyLocal(publishedLocal, country)})
              </label>
              <input
                type="number"
                step="0.01"
                value={minAllowedLocal}
                onChange={(e) => setMinAllowedLocal(e.target.value)}
                placeholder={`Ej: ${Math.max(1, Math.round(publishedLocal * 0.75))}`}
                className="sl-input"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={savingConfig}
            className="sl-btn sl-btn-dark"
            style={{ justifySelf: "start" }}
          >
            {savingConfig ? "Guardando..." : "Guardar regla de contraoferta"}
          </button>

          {configMsg && (
            <div className="sl-alert sl-alert-ok" style={{ fontSize: 12 }}>
              <CheckCircle2 size={14} /> <span>{configMsg}</span>
            </div>
          )}
          {configErr && (
            <div className="sl-alert sl-alert-danger" style={{ fontSize: 12 }}>
              <AlertCircle size={14} /> <span>{configErr}</span>
            </div>
          )}
        </form>
      )}

      {/* Formulario del comprador (solo si el vendedor habilitó contraoferta) */}
      {allowOffer ? (
        <form onSubmit={handleSendCounterOffer} className="sl-stack" style={{ gap: 8 }}>
          <div style={{ fontSize: 12, color: "#334155" }}>
            Rango permitido por el vendedor:{" "}
            <strong>{formatMoneyLocal(effectiveMinLocal, country)}</strong> hasta debajo de{" "}
            <strong>{formatMoneyLocal(publishedLocal, country)}</strong>. Al enviarla se
            notifica al vendedor por correo y en su buzón.
          </div>

          <div className="sl-grid-2" style={{ gap: 8 }}>
            <input
              type="number"
              step="0.01"
              min={effectiveMinLocal || 1}
              max={publishedLocal > 1 ? publishedLocal - 0.01 : undefined}
              value={offerInput}
              onChange={(e) => setOfferInput(e.target.value)}
              placeholder={`Tu contraoferta (${country.currency})`}
              className="sl-input"
            />
            <input
              type="text"
              value={buyerMsg}
              onChange={(e) => setBuyerMsg(e.target.value)}
              placeholder="Mensaje opcional al vendedor..."
              className="sl-input"
            />
          </div>

          <button
            type="submit"
            disabled={sendingOffer}
            className="sl-btn sl-btn-dark"
          >
            <Send size={14} />
            {sendingOffer
              ? "Enviando contraoferta..."
              : "Enviar contraoferta al vendedor"}
          </button>

          {offerSuccess && (
            <div className="sl-alert sl-alert-ok" style={{ fontSize: 12 }}>
              <CheckCircle2 size={14} /> <span>{offerSuccess}</span>
            </div>
          )}
          {offerError && (
            <div className="sl-alert sl-alert-danger" style={{ fontSize: 12 }}>
              <AlertCircle size={14} /> <span>{offerError}</span>
            </div>
          )}
        </form>
      ) : (
        <p className="sl-card-desc" style={{ margin: 0, fontSize: 12.5 }}>
          El vendedor no habilitó contraofertas para este artículo. Puedes comprarlo al
          precio publicado o participar cuando salga en SubastaLatam Live.
        </p>
      )}
    </div>
  );
}
