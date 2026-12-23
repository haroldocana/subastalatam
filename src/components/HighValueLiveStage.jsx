import React, { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Building2,
  Car,
  ShieldAlert,
  CheckCircle2,
  Clock,
  FileCheck2,
  Video,
  VideoOff,
  Send,
  Wifi,
  WifiOff,
  Lock,
} from "lucide-react";
import { getAuthToken } from "../utils/authSession";
import { getLegalConfig } from "../data/legalClausesByCountry";
import SocialInviteHub from "./SocialInviteHub";
import { SellerReputationBadge } from "./FeedbackModal";

const TOUR_STAGES = [
  "Fachada y accesos",
  "Sala / Comedor",
  "Cocina",
  "Habitaciones / Baños",
  "Motor / Interior / Llantas",
  "Papeles y enganche",
];

function formatMoney(amount, country) {
  const num = Number(amount || 0);
  const symbol = country?.symbol || "$";
  return `${symbol} ${num.toLocaleString("en-US", {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function validateKycGate(user, termsAccepted) {
  const missing = [];
  const fullName = String(user?.full_name || user?.name || "").trim();
  const nationalId = String(
    user?.national_id || user?.dpi_or_id || user?.tax_or_national_id || ""
  ).trim();
  const nit = String(user?.nit || user?.tax_id || nationalId).trim();
  const address = String(user?.address || user?.address_line || "").trim();
  const hasPayment = Boolean(
    user?.has_payment_method ||
      user?.paypal_account ||
      user?.paypalAccount ||
      user?.bank_account_verified
  );

  if (!user?.id) missing.push("Sesión iniciada");
  if (!fullName) missing.push("Nombre completo");
  if (!nationalId) missing.push("DPI / Documento de identidad según país");
  if (!nit) missing.push("NIT / Identificación fiscal");
  if (!address || address.length < 6) missing.push("Dirección física");
  if (!hasPayment) missing.push("Medio de pago registrado");
  if (!termsAccepted) missing.push("Aceptación de Términos y Condiciones");

  return { ok: missing.length === 0, missing };
}

export default function HighValueLiveStage({
  country,
  listings = [],
  currentUser,
  apiUrl = "",
  onGoToAuth,
  onReserveDeposit,
  onLogEvent,
}) {
  const legalCfg = useMemo(() => getLegalConfig(country?.code || "GT"), [country?.code]);

  const isHostCapable = useMemo(() => {
    const role = String(currentUser?.role_type || currentUser?.role || "").toUpperCase();
    return Boolean(
      role === "ADMIN" ||
        currentUser?.isAdmin ||
        currentUser?.can_broadcast_live ||
        currentUser?.can_sell
    );
  }, [currentUser]);

  // Los compradores puros siempre quedan en BUYER. Vendedores/Admin pueden alternar.
  const [viewRole, setViewRole] = useState(isHostCapable ? "SELLER" : "BUYER");
  const isSellerMode = isHostCapable && viewRole === "SELLER";

  useEffect(() => {
    if (!isHostCapable) setViewRole("BUYER");
  }, [isHostCapable]);

  const eligibleAssets = useMemo(() => {
    return (listings || []).filter((item) => {
      const cat = String(item?.category || "").toLowerCase();
      const mode = String(item?.mode || "").toLowerCase();
      return (
        /casa|inmueble|propiedad|playa|veh[ií]culo|auto|moto|lote/.test(cat) ||
        mode.includes("alquiler") ||
        mode.includes("subasta")
      );
    });
  }, [listings]);

  const [selectedAssetId, setSelectedAssetId] = useState(() => eligibleAssets[0]?.id || "");
  const activeAsset = useMemo(
    () => eligibleAssets.find((x) => x.id === selectedAssetId) || eligibleAssets[0] || null,
    [eligibleAssets, selectedAssetId]
  );

  // Reputación verificada del vendedor (live_feedback)
  const [sellerRep, setSellerRep] = useState({
    positivePercent: 100,
    totalCount: 0,
    reviews: [],
  });
  const [showReviews, setShowReviews] = useState(false);

  useEffect(() => {
    const sellerId = activeAsset?.seller_user_id;
    if (!sellerId || !apiUrl) {
      setSellerRep({ positivePercent: 100, totalCount: 0, reviews: [] });
      return;
    }
    fetch(`${apiUrl}/api/feedback/seller/${encodeURIComponent(sellerId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setSellerRep(data);
      })
      .catch(() => {});
  }, [activeAsset?.seller_user_id, apiUrl]);

  // Configuración del vendedor en vivo
  const [depositMode, setDepositMode] = useState("PERCENT"); // PERCENT | FIXED
  const [depositPercent, setDepositPercent] = useState(15);
  const [depositFixedLocal, setDepositFixedLocal] = useState(5000);
  const [tourStage, setTourStage] = useState(TOUR_STAGES[0]);
  const [transferBankNote, setTransferBankNote] = useState(
    "Transferencia bancaria verificada · Referencia obligatoria en 48h"
  );

  // Gate KYC + T&C del comprador
  const [termsAccepted, setTermsAccepted] = useState(false);
  const kyc = useMemo(() => validateKycGate(currentUser, termsAccepted), [currentUser, termsAccepted]);

  // Estado de puja / adjudicación 48h / 72h
  const rate = Math.max(0.01, Number(country?.rate || 1));
  const baseLocal = Math.max(100, Math.round((activeAsset?.basePriceUsd || 25000) * rate));
  const [currentOfferLocal, setCurrentOfferLocal] = useState(baseLocal);
  const [bidStepLocal, setBidStepLocal] = useState(500);
  const [awardRecord, setAwardRecord] = useState(null);
  const [transferRefInput, setTransferRefInput] = useState("");
  const [statusNotice, setStatusNotice] = useState("");

  // Cámara local y chat WebSocket
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const socketRef = useRef(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState([]);

  const roomId = `hv-${country?.code || "GT"}`;

  useEffect(() => {
    setCurrentOfferLocal(baseLocal);
    setAwardRecord(null);
    setShowReviews(false);
  }, [activeAsset?.id, baseLocal]);

  useEffect(() => {
    if (!apiUrl) return undefined;
    const socket = io(apiUrl, {
      auth: { token: getAuthToken() || "" },
      transports: ["websocket", "polling"],
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setWsConnected(true);
      socket.emit("live:join", { roomId });
    });
    socket.on("disconnect", () => setWsConnected(false));
    socket.on("live:chat_message", (payload) => {
      if (payload?.roomId === roomId && payload?.message) {
        setMessages((prev) => [...prev.slice(-49), payload.message]);
      }
    });

    return () => {
      socket.emit("live:leave", { roomId });
      socket.disconnect();
      socketRef.current = null;
    };
  }, [apiUrl, roomId]);

  const depositLocal = useMemo(() => {
    if (depositMode === "FIXED") return Math.max(1, Number(depositFixedLocal) || 0);
    return Math.round((currentOfferLocal * (Number(depositPercent) || 15)) / 100);
  }, [depositMode, depositFixedLocal, depositPercent, currentOfferLocal]);

  const remainingBalanceLocal = Math.max(0, currentOfferLocal - depositLocal);

  async function toggleCamera() {
    if (!isSellerMode) return;
    if (cameraOn) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        await videoRef.current.play().catch(() => {});
      }
      setCameraOn(true);
    } catch (err) {
      setStatusNotice(`No se pudo activar la cámara: ${err.message}`);
    }
  }

  function handlePlaceHighValueBid() {
    if (!kyc.ok) {
      setStatusNotice(`Completa primero: ${kyc.missing.join(", ")}.`);
      return;
    }
    const next = currentOfferLocal + Math.max(50, Number(bidStepLocal) || 500);
    setCurrentOfferLocal(next);
    setStatusNotice(`Oferta actualizada a ${formatMoney(next, country)}.`);
    onLogEvent?.({
      type: "PUJA_ALTO_VALOR",
      countryCode: country.code,
      actor: currentUser.email,
      detail: `Oferta ${formatMoney(next, country)} en "${activeAsset?.title || "Unidad"}".`,
    });
  }

  function handleAwardAsset() {
    if (!isSellerMode) return;
    if (!kyc.ok) {
      setStatusNotice(`Completa primero: ${kyc.missing.join(", ")}.`);
      return;
    }
    const now = Date.now();
    const isVehicle = /veh[ií]culo|auto|moto/.test(String(activeAsset?.category || "").toLowerCase());
    const depositDeadlineHours = 48;
    const fullDeadlineHours = 72;

    const record = {
      winnerName: currentUser.full_name || currentUser.name || currentUser.email,
      assetTitle: activeAsset?.title || "Unidad en Live",
      isVehicle,
      finalAmountLocal: currentOfferLocal,
      depositLocal,
      remainingBalanceLocal,
      depositDueAt: new Date(now + depositDeadlineHours * 3600 * 1000).toLocaleString("es-419"),
      fullDueAt: new Date(now + fullDeadlineHours * 3600 * 1000).toLocaleString("es-419"),
      transferStatus: "PENDING_DEPOSIT_48H",
    };

    setAwardRecord(record);
    setStatusNotice(
      `Adjudicado. Plazo de transferencia del enganche: 48h (${record.depositDueAt}). Totalidad: 72h (${record.fullDueAt}).`
    );
    onLogEvent?.({
      type: "ADJUDICACION_48H_72H",
      countryCode: country.code,
      actor: currentUser.email,
      detail: `${record.assetTitle} por ${formatMoney(currentOfferLocal, country)} · Enganche 48h: ${formatMoney(depositLocal, country)}.`,
    });
  }

  function handleRegisterTransferRef(e) {
    e.preventDefault();
    if (!transferRefInput.trim() || !awardRecord) return;
    setAwardRecord((prev) => ({
      ...prev,
      transferRef: transferRefInput.trim(),
      transferStatus: "TRANSFER_SUBMITTED_FOR_REVIEW",
    }));
    setTransferRefInput("");
    setStatusNotice("Referencia de transferencia registrada para validación del vendedor/admin.");
  }

  function handleSendChat(e) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    if (!kyc.ok) {
      setStatusNotice(`Para chatear en este Live completa: ${kyc.missing.join(", ")}.`);
      return;
    }
    const msg = {
      id: `${Date.now()}`,
      sender: currentUser.full_name || currentUser.name || currentUser.email,
      text,
    };
    if (socketRef.current?.connected) {
      socketRef.current.emit("live:send_chat", { roomId, text });
    } else {
      setMessages((prev) => [...prev.slice(-49), msg]);
    }
    setChatInput("");
  }

  return (
    <section className="sl-stack" style={{ gap: 16 }}>
      {/* Selector de vista exclusivo para Vendedores y Administradores */}
      {isHostCapable && (
        <div
          className="sl-panel"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            padding: "10px 14px",
            background: "#f8fafc",
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#334155" }}>
            Modo de pantalla:{" "}
            {isSellerMode ? "Consola Vendedor / Host" : "Vista Comprador (preview)"}
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              onClick={() => setViewRole("BUYER")}
              className={`sl-btn ${!isSellerMode ? "sl-btn-primary" : "sl-btn-light"}`}
              style={{ minHeight: 30, padding: "4px 12px", fontSize: 12 }}
            >
              Vista Comprador
            </button>
            <button
              type="button"
              onClick={() => setViewRole("SELLER")}
              className={`sl-btn ${isSellerMode ? "sl-btn-dark" : "sl-btn-light"}`}
              style={{ minHeight: 30, padding: "4px 12px", fontSize: 12 }}
            >
              Consola Vendedor
            </button>
          </div>
        </div>
      )}

      {/* Encabezado del modo dedicado */}
      <div className="sl-panel sl-stack" style={{ gap: 10 }}>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
          <div>
            <p className="sl-card-cat" style={{ color: "#1d4ed8" }}>
              LIVE INMOBILIARIO, VEHÍCULOS Y LOTES · {country?.flag} {country?.name} ({country?.currency})
            </p>
            <h1 className="sl-section-title">Open House &amp; Subasta de Alto Valor (48h / 72h)</h1>
            <p className="sl-section-sub">
              Medio transaccional seguro en vivo.{" "}
              <strong>
                Traspaso vehicular, escrituración, impuestos del bien y trámites registrales son cuenta exclusiva del vendedor.
              </strong>
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <SellerReputationBadge
              positivePercent={sellerRep.positivePercent}
              totalCount={sellerRep.totalCount}
              onClick={() => setShowReviews((prev) => !prev)}
            />
            <span className="sl-currency-pill">
              {wsConnected ? <Wifi size={13} /> : <WifiOff size={13} />}
              {wsConnected ? "Sala sincronizada" : "Modo local"}
            </span>
          </div>
        </div>

        {/* Desplegable de reseñas verificadas del vendedor */}
        {showReviews && (
          <div
            className="sl-stack"
            style={{
              gap: 8,
              padding: 12,
              borderRadius: 12,
              background: "#f8fafc",
              border: "1px solid var(--line)",
              maxHeight: 220,
              overflowY: "auto",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 12.5 }}>
                Últimas valoraciones del vendedor ({sellerRep.totalCount})
              </strong>
              <button
                type="button"
                className="sl-btn sl-btn-light"
                style={{ minHeight: 26, padding: "2px 8px", fontSize: 11 }}
                onClick={() => setShowReviews(false)}
              >
                Cerrar
              </button>
            </div>
            {sellerRep.reviews?.length > 0 ? (
              sellerRep.reviews.slice(0, 5).map((rev) => (
                <div
                  key={rev.id}
                  style={{ fontSize: 12, paddingBottom: 6, borderBottom: "1px solid var(--line)" }}
                >
                  <strong>
                    {rev.rating === "POSITIVE"
                      ? "Positivo"
                      : rev.rating === "NEUTRAL"
                      ? "Neutral"
                      : "Negativo"}
                  </strong>
                  {rev.comment && <p style={{ margin: "2px 0" }}>{rev.comment}</p>}
                  {rev.seller_reply && (
                    <p style={{ margin: "2px 0", color: "var(--muted)", fontStyle: "italic" }}>
                      Respuesta del vendedor: {rev.seller_reply}
                    </p>
                  )}
                </div>
              ))
            ) : (
              <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>
                Aún no hay reseñas registradas para este vendedor.
              </p>
            )}
          </div>
        )}

        {/* Candado KYC obligatorio */}
        {!kyc.ok && !isSellerMode && (
          <div className="sl-alert sl-alert-warn" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <ShieldAlert size={18} />
              <span>
                <strong>Validación previa requerida:</strong> {kyc.missing.join(" · ")}.
              </span>
            </div>
            {onGoToAuth && (
              <button type="button" className="sl-btn sl-btn-primary" onClick={onGoToAuth}>
                <Lock size={13} /> Completar perfil y pago
              </button>
            )}
          </div>
        )}

        {!isSellerMode && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
            />
            <span>
              Acepto Términos de intermediación ({legalCfg.taxLabel} {legalCfg.taxRatePercent}% sobre comisión): si gano un vehículo o lote, cuento con <strong>48 horas</strong> para depositar el enganche por transferencia y <strong>72 horas</strong> para completar la totalidad.
            </span>
          </label>
        )}

        {statusNotice && (
          <div className="sl-alert sl-alert-info" style={{ fontSize: 12.5 }}>
            <CheckCircle2 size={15} />
            <span>{statusNotice}</span>
          </div>
        )}
      </div>

      {/* Grid principal: Video + Controles + Cierre 48h/72h */}
      <div className="sl-grid-2" style={{ gap: 16, alignItems: "start" }}>
        {/* Columna izquierda: Recorrido en video + etiquetas de ambiente */}
        <div className="sl-panel sl-stack" style={{ gap: 12, background: "#0b1120", color: "#f8fafc" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="sl-badge sl-badge-live">Ambiente: {tourStage}</span>
            {isSellerMode && (
              <button type="button" onClick={toggleCamera} className="sl-btn sl-btn-primary">
                {cameraOn ? <VideoOff size={14} /> : <Video size={14} />}
                {cameraOn ? "Apagar cámara" : "Transmitir recorrido"}
              </button>
            )}
          </div>

          <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", aspectRatio: "9 / 12", background: "#020617" }}>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              style={{ width: "100%", height: "100%", objectFit: "cover", display: cameraOn ? "block" : "none" }}
            />
            {!cameraOn && (
              <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 20, textAlign: "center", color: "#94a3b8" }}>
                <div>
                  {activeAsset?.category?.toLowerCase().includes("veh") ? <Car size={34} /> : <Building2 size={34} />}
                  <div style={{ fontWeight: 800, color: "#fff", marginTop: 8 }}>
                    {activeAsset?.title || "Selecciona una casa, vehículo o lote"}
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    {isSellerMode
                      ? "Enciende la cámara para mostrar fachada, interiores, motor o documentos en vivo."
                      : "Esperando señal de video del vendedor..."}
                  </div>
                </div>
              </div>
            )}
          </div>

          {isSellerMode && (
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {TOUR_STAGES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTourStage(st)}
                  className={`sl-cat-btn ${tourStage === st ? "is-active" : ""}`}
                  style={{ fontSize: 11, padding: "4px 9px" }}
                >
                  {st}
                </button>
              ))}
            </div>
          )}

          {/* Chat del Live */}
          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ maxHeight: 130, overflowY: "auto", display: "grid", gap: 4, fontSize: 12 }}>
              {messages.map((m) => (
                <div key={m.id}>
                  <strong style={{ color: "#93c5fd" }}>{m.sender}:</strong> {m.text}
                </div>
              ))}
            </div>
            <form onSubmit={handleSendChat} style={{ display: "flex", gap: 6 }}>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Pregunta por ubicación, papeles, financiamientos..."
                className="sl-input"
              />
              <button type="submit" className="sl-btn sl-btn-primary">
                <Send size={14} />
              </button>
            </form>
          </div>
        </div>

        {/* Columna derecha: Enganche, Oferta, Cierre 48h/72h y Redes */}
        <div className="sl-stack" style={{ gap: 14 }}>
          <div className="sl-panel sl-stack" style={{ gap: 10 }}>
            <label className="sl-card-meta" style={{ fontWeight: 700 }}>
              Propiedad, vehículo o lote en presentación
            </label>
            <select
              value={activeAsset?.id || ""}
              onChange={(e) => setSelectedAssetId(e.target.value)}
              className="sl-select"
            >
              {eligibleAssets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.category} · {item.title}
                </option>
              ))}
            </select>

            <div className="sl-grid-2" style={{ gap: 10 }}>
              <div className="sl-panel" style={{ padding: 12, background: "var(--surface-soft)" }}>
                <div className="sl-price-label">Valor / Oferta actual</div>
                <div className="sl-price">{formatMoney(currentOfferLocal, country)}</div>
              </div>
              <div className="sl-panel" style={{ padding: 12, background: "#eff6ff" }}>
                <div className="sl-price-label">Enganche elegido (48h)</div>
                <div className="sl-price" style={{ color: "#1d4ed8" }}>
                  {formatMoney(depositLocal, country)}
                </div>
                <div className="sl-card-meta">Saldo (72h): {formatMoney(remainingBalanceLocal, country)}</div>
              </div>
            </div>

            {isSellerMode && (
              <div className="sl-grid-2" style={{ gap: 8 }}>
                <label style={{ fontSize: 12 }}>
                  Modo de enganche
                  <select
                    value={depositMode}
                    onChange={(e) => setDepositMode(e.target.value)}
                    className="sl-select"
                  >
                    <option value="PERCENT">Porcentaje (%)</option>
                    <option value="FIXED">Monto fijo ({country?.currency})</option>
                  </select>
                </label>
                {depositMode === "PERCENT" ? (
                  <label style={{ fontSize: 12 }}>
                    % Enganche deseado
                    <input
                      type="number"
                      min="5"
                      max="90"
                      value={depositPercent}
                      onChange={(e) => setDepositPercent(Number(e.target.value) || 15)}
                      className="sl-input"
                    />
                  </label>
                ) : (
                  <label style={{ fontSize: 12 }}>
                    Enganche fijo ({country?.currency})
                    <input
                      type="number"
                      min="100"
                      value={depositFixedLocal}
                      onChange={(e) => setDepositFixedLocal(Number(e.target.value) || 5000)}
                      className="sl-input"
                    />
                  </label>
                )}
                <label style={{ fontSize: 12 }}>
                  Salto de oferta ({country?.currency})
                  <input
                    type="number"
                    min="50"
                    value={bidStepLocal}
                    onChange={(e) => setBidStepLocal(Number(e.target.value) || 500)}
                    className="sl-input"
                  />
                </label>
                <label style={{ fontSize: 12 }}>
                  Instrucción de transferencia
                  <input
                    type="text"
                    value={transferBankNote}
                    onChange={(e) => setTransferBankNote(e.target.value)}
                    className="sl-input"
                  />
                </label>
              </div>
            )}

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {!isSellerMode && (
                <>
                  <button
                    type="button"
                    disabled={!kyc.ok}
                    onClick={handlePlaceHighValueBid}
                    className="sl-btn sl-btn-dark"
                    style={{ flex: 1 }}
                  >
                    Ofertar +{formatMoney(bidStepLocal, country)}
                  </button>
                  <button
                    type="button"
                    disabled={!kyc.ok || !activeAsset}
                    onClick={() => onReserveDeposit?.(activeAsset, depositLocal / rate)}
                    className="sl-btn sl-btn-primary"
                    style={{ flex: 1 }}
                  >
                    <FileCheck2 size={14} /> Apartar enganche (PayPal/Escrow)
                  </button>
                </>
              )}

              {isSellerMode && (
                <button
                  type="button"
                  disabled={!kyc.ok || !activeAsset}
                  onClick={handleAwardAsset}
                  className="sl-btn sl-btn-primary"
                  style={{ flex: 1 }}
                >
                  <Clock size={14} /> Adjudicar unidad (48h / 72h)
                </button>
              )}
            </div>
          </div>

          {awardRecord && (
            <div className="sl-panel sl-stack" style={{ gap: 8, borderColor: "#16a34a", background: "#f0fdf4" }}>
              <strong style={{ color: "#166534" }}>
                Acta de adjudicación · {awardRecord.assetTitle}
              </strong>
              <div style={{ fontSize: 12.5 }}>
                • <strong>48 horas (Transferencia enganche):</strong> {formatMoney(awardRecord.depositLocal, country)} — vence <strong>{awardRecord.depositDueAt}</strong>
              </div>
              <div style={{ fontSize: 12.5 }}>
                • <strong>72 horas (Totalidad y entrega):</strong> {formatMoney(awardRecord.finalAmountLocal, country)} — vence <strong>{awardRecord.fullDueAt}</strong>
              </div>
              <div style={{ fontSize: 11.5, color: "#475569" }}>{transferBankNote}</div>
              <form onSubmit={handleRegisterTransferRef} style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  value={transferRefInput}
                  onChange={(e) => setTransferRefInput(e.target.value)}
                  placeholder="No. boleta / referencia de transferencia"
                  className="sl-input"
                />
                <button type="submit" className="sl-btn sl-btn-primary">
                  Registrar boleta
                </button>
              </form>
            </div>
          )}

          <SocialInviteHub
            title={`Open House Live: ${activeAsset?.title || "Casas y Vehículos"}`}
            countryName={country?.name || "Guatemala"}
            campaign="high_value_live"
            onNotify={(msg) => setStatusNotice(msg)}
          />
        </div>
      </div>
    </section>
  );
}
