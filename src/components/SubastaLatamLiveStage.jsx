### Mejoras y correcciones aplicadas a `SubastaLatamLiveStage.jsx`

1. **Bug corregido en el temporizador (`StrictMode`):** antes se llamaba a `setLotState`, `setBannerNotice` y `setTimeout` dentro del updater `setSecondsLeft(prev => ...)`, lo que provocaba efectos duplicados y timers huérfanos en React 18 `StrictMode`. Ahora el contador es puro y el cierre al llegar a `0` se maneja en un `useEffect` limpio.
2. **Bug corregido en `leaderLabel` y `Max bid`:**
   - Ahora el líder se guarda **por lote (`leaderByItem`)** y `maxBidLocal` se limpia al cambiar de producto (ya no arrastra el ganador del lote anterior).
   - Se bloqueó `Max bid` cuando el lote está cerrado (`SOLD_OUT`) o pausado (`PAUSADO`), y también activa **anti-sniping (+8s)** si faltan `<= 5s`.
3. **Bug corregido en envío (`0 || 8`):** antes los servicios, alquileres o casas con `shippingUsd: 0` mostraban `$8` por el operador `||`. Ahora respeta `0` y muestra *"Entrega coordinada / sin envío físico"*.
4. **Audio real + control del reloj + barra de cuenta regresiva:**
   - El botón de sonido ahora emite tonos suaves con Web Audio API (sin archivos externos) al pujar y en los últimos 3 segundos.
   - Se agregó botón **Pausar / Reanudar reloj**, botón **Reabrir lote** cuando cierra, y barra visual de cuenta regresiva.
5. **Estilos unificados al sistema `sl-*`:** se reemplazaron las clases Tailwind sin cargar por el sistema `.sl-panel`, `.sl-btn`, `.sl-input` y estilos responsivos limpios para que el escenario Live vertical se vea nítido en escritorio y móvil, integrado con `legalClausesByCountry.js`.

---

### `src/components/SubastaLatamLiveStage.jsx` actualizado

```jsx
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Radio,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Package,
  Clock,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  FileCheck2,
  Pause,
  Play,
  Send,
  Gavel,
} from "lucide-react";
import { formatCountryMoney, localToUsd } from "../data/catalogData";
import { getLegalConfig } from "../data/legalClausesByCountry";

const INITIAL_LOT_SECONDS = 18;

function playLiveTone(freq = 660, durationSec = 0.08) {
  if (typeof window === "undefined") return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.05, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationSec);
    setTimeout(() => ctx.close().catch(() => {}), Math.ceil(durationSec * 1000) + 60);
  } catch {
    // Bloqueado por política de audio del navegador
  }
}

export default function SubastaLatamLiveStage({
  country,
  listings = [],
  selectedItem,
  onSelectItem,
  activeBidByItem = {},
  onQuickBidUsd,
  onMaxBidUsd,
  onSettleWinner,
  onCheckoutRetry,
  currentUser,
  captionsEnabled = true,
  onToggleCaptions,
  chatMessages = [],
  onSendChat,
  proofStatusText = "",
}) {
  const [drawerTab, setDrawerTab] = useState("items"); // "items" | "proof"
  const [chatInput, setChatInput] = useState("");
  const [maxBidLocal, setMaxBidLocal] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [secondsLeft, setSecondsLeft] = useState(INITIAL_LOT_SECONDS);
  const [timerPaused, setTimerPaused] = useState(false);
  const [lotState, setLotState] = useState("LIVE"); // "LIVE" | "WINNING" | "SOLD_OUT" | "PAYMENT_FAILED"
  const [leaderByItem, setLeaderByItem] = useState({});
  const [bidCountByItem, setBidCountByItem] = useState({});
  const [bannerNotice, setBannerNotice] = useState("");
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [settling, setSettling] = useState(false);

  const advanceTimerRef = useRef(null);
  const chatEndRef = useRef(null);

  const legalCfg = useMemo(() => getLegalConfig(country?.code), [country?.code]);

  const currentBidUsd = useMemo(() => {
    if (!selectedItem) return 0;
    return activeBidByItem[selectedItem.id] ?? selectedItem.basePriceUsd ?? 0;
  }, [selectedItem, activeBidByItem]);

  const stepUsd = useMemo(() => {
    if (currentBidUsd >= 500) return 25;
    if (currentBidUsd >= 100) return 10;
    if (currentBidUsd >= 20) return 2;
    return 1;
  }, [currentBidUsd]);

  const nextBidUsd = Number((currentBidUsd + stepUsd).toFixed(2));

  // Envío combinado transparente por país (respeta shippingUsd === 0)
  const hasPhysicalShipping =
    selectedItem?.shippingUsd === undefined ||
    selectedItem?.shippingUsd === null ||
    Number(selectedItem.shippingUsd) > 0;
  const baseShipUsd = hasPhysicalShipping
    ? Number(selectedItem?.shippingUsd ?? 8)
    : 0;
  const extraItemUsd = Number((baseShipUsd * 0.25).toFixed(2));
  const capShipUsd = Number((baseShipUsd * 3.5).toFixed(2));

  const isPausedByAdmin = selectedItem?.status === "PAUSADO";
  const currentLeader =
    (selectedItem && leaderByItem[selectedItem.id]) || "Esperando primera puja";
  const liveBidsCount =
    (selectedItem?.bidsCount || 0) +
    ((selectedItem && bidCountByItem[selectedItem.id]) || 0);

  // Reinicio limpio al cambiar de lote
  useEffect(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    setSecondsLeft(INITIAL_LOT_SECONDS);
    setTimerPaused(false);
    setMaxBidLocal("");
    setLotState(selectedItem?.status === "LIVE" ? "LIVE" : "WINNING");
    setBannerNotice("");
  }, [selectedItem?.id, selectedItem?.status]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) {
        clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  // Scroll automático del chat Live
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chatMessages.length]);

  // Cuenta regresiva pura (sin efectos secundarios dentro del updater)
  useEffect(() => {
    if (
      timerPaused ||
      isPausedByAdmin ||
      lotState === "SOLD_OUT" ||
      lotState === "PAYMENT_FAILED" ||
      secondsLeft <= 0
    ) {
      return;
    }

    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);

    return () => clearInterval(timer);
  }, [timerPaused, isPausedByAdmin, lotState, secondsLeft]);

  // Sonido suave en los últimos 3 segundos
  useEffect(() => {
    if (
      soundEnabled &&
      !timerPaused &&
      lotState !== "SOLD_OUT" &&
      lotState !== "PAYMENT_FAILED" &&
      secondsLeft > 0 &&
      secondsLeft <= 3
    ) {
      playLiveTone(520 + (4 - secondsLeft) * 80, 0.06);
    }
  }, [secondsLeft, soundEnabled, timerPaused, lotState]);

  // Cierre limpio cuando el contador llega a 0
  useEffect(() => {
    if (
      secondsLeft !== 0 ||
      lotState === "SOLD_OUT" ||
      lotState === "PAYMENT_FAILED"
    ) {
      return;
    }

    setLotState("SOLD_OUT");
    setBannerNotice(
      "Lote cerrado · Verificando cobro automático y prueba SHA-256."
    );
    if (soundEnabled) playLiveTone(880, 0.14);

    if (autoAdvance && listings.length > 1 && selectedItem) {
      const idx = listings.findIndex((x) => x.id === selectedItem.id);
      const next = listings[(idx + 1) % listings.length];
      advanceTimerRef.current = setTimeout(() => {
        onSelectItem?.(next.id);
      }, 2800);
    }
  }, [secondsLeft, lotState, autoAdvance, listings, selectedItem, onSelectItem, soundEnabled]);

  function activateAntiSnipingIfNeeded(defaultNotice) {
    if (secondsLeft <= 5) {
      setSecondsLeft(8);
      setBannerNotice("Anti-sniping activado: +8s para pujas justas.");
    } else {
      setBannerNotice(defaultNotice);
    }
  }

  function handleQuickBid() {
    if (!selectedItem || isPausedByAdmin || lotState === "SOLD_OUT") return;
    onQuickBidUsd?.(selectedItem, nextBidUsd);
    const bidder =
      currentUser?.name || currentUser?.email || `comprador_${country.code.toLowerCase()}`;
    setLeaderByItem((prev) => ({ ...prev, [selectedItem.id]: bidder }));
    setBidCountByItem((prev) => ({
      ...prev,
      [selectedItem.id]: (prev[selectedItem.id] || 0) + 1,
    }));
    setLotState("WINNING");
    if (soundEnabled) playLiveTone(740, 0.07);
    activateAntiSnipingIfNeeded(
      `Vas ganando con ${formatCountryMoney(nextBidUsd, country)}.`
    );
  }

  function handleMaxBidSubmit(e) {
    e.preventDefault();
    if (!selectedItem || isPausedByAdmin || lotState === "SOLD_OUT") return;
    const val = parseFloat(maxBidLocal);
    if (!Number.isFinite(val) || val <= 0) return;

    const usdVal = localToUsd(val, country);
    if (usdVal <= currentBidUsd) {
      setBannerNotice(
        `Tu oferta máxima debe superar ${formatCountryMoney(currentBidUsd, country)}.`
      );
      return;
    }

    onMaxBidUsd?.(selectedItem, usdVal, val);
    const bidder =
      currentUser?.name || currentUser?.email || "tu_oferta_maxima";
    setLeaderByItem((prev) => ({ ...prev, [selectedItem.id]: bidder }));
    setBidCountByItem((prev) => ({
      ...prev,
      [selectedItem.id]: (prev[selectedItem.id] || 0) + 1,
    }));
    setLotState("WINNING");
    setMaxBidLocal("");
    if (soundEnabled) playLiveTone(780, 0.09);
    activateAntiSnipingIfNeeded(
      `Oferta máxima registrada en ${country.currency}.`
    );
  }

  async function handleSettleNow() {
    if (!selectedItem || settling || isPausedByAdmin) return;
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    setSettling(true);
    try {
      const ok = await onSettleWinner?.(selectedItem, currentBidUsd);
      if (ok === false) {
        setLotState("PAYMENT_FAILED");
        setBannerNotice(
          "No se pudo procesar el cobro automático. Reintenta con PayPal."
        );
      } else {
        setLotState("SOLD_OUT");
        setSecondsLeft(0);
        setBannerNotice("Adjudicación confirmada y cobro liquidado.");
      }
    } finally {
      setSettling(false);
    }
  }

  function handleReopenLot() {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    setLotState("LIVE");
    setTimerPaused(false);
    setSecondsLeft(INITIAL_LOT_SECONDS);
    setBannerNotice("Lote reabierto para nuevas pujas en vivo.");
  }

  function handleChatSubmit(e) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat?.(chatInput.trim());
    setChatInput("");
  }

  if (!selectedItem) return null;

  const progressPct = Math.max(
    0,
    Math.min(100, (secondsLeft / INITIAL_LOT_SECONDS) * 100)
  );
  const canBid = !isPausedByAdmin && lotState !== "SOLD_OUT";

  return (
    <section
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
        gap: 20,
        alignItems: "start",
      }}
    >
      {/* COLUMNA IZQUIERDA: CONFIANZA, REGLAS Y COLA DE LOTES */}
      <aside className="sl-stack" style={{ gap: 16 }}>
        <div className="sl-panel sl-stack" style={{ gap: 14 }}>
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div>
              <p
                className="sl-card-cat"
                style={{
                  color: "var(--live)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <Radio size={13} />
                SubastaLatam Live · {country.flag} {country.name}
              </p>
              <h2 style={{ margin: "2px 0 4px", fontSize: 18, fontWeight: 900 }}>
                @{country.hostName}
              </h2>
              <p className="sl-card-desc" style={{ margin: 0 }}>
                {country.eventTitle}
              </p>
            </div>
            <span
              style={{
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 800,
                background: "#ecfdf5",
                color: "#065f46",
                border: "1px solid #a7f3d0",
                whiteSpace: "nowrap",
              }}
            >
              99.7% confianza
            </span>
          </div>

          <div className="sl-grid-3" style={{ gap: 8, textAlign: "center" }}>
            <div
              style={{
                padding: "9px 6px",
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 13 }}>4.9 ★</strong>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>Descripción</div>
            </div>
            <div
              style={{
                padding: "9px 6px",
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 13 }}>{liveBidsCount}</strong>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>Pujas lote</div>
            </div>
            <div
              style={{
                padding: "9px 6px",
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 13 }}>SHA-256</strong>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>Clip auditado</div>
            </div>
          </div>

          <div
            className="sl-alert sl-alert-info"
            style={{ flexDirection: "column", gap: 4, fontSize: 12 }}
          >
            <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <ShieldCheck size={15} />
              Envío combinado transparente ({country.currency})
            </strong>
            {hasPhysicalShipping ? (
              <span>
                1er lote: <strong>{formatCountryMoney(baseShipUsd, country)}</strong> ·
                Extra: <strong>{formatCountryMoney(extraItemUsd, country)}</strong> ·
                Tope: <strong>{formatCountryMoney(capShipUsd, country)}</strong>
              </span>
            ) : (
              <span>
                Este lote no requiere envío físico (entrega coordinada / servicio en{" "}
                {country.name}).
              </span>
            )}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: 10,
              fontSize: 12,
            }}
          >
            <label
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
              />
              Avanzar al siguiente lote
            </label>

            <div style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                disabled={lotState === "SOLD_OUT" || isPausedByAdmin}
                onClick={() => setTimerPaused((p) => !p)}
                className="sl-btn sl-btn-light"
                style={{ minHeight: 32, padding: "6px 10px", fontSize: 11.5 }}
              >
                {timerPaused ? <Play size={13} /> : <Pause size={13} />}
                {timerPaused ? "Reanudar" : "Pausar"}
              </button>
              <button
                type="button"
                disabled={settling || isPausedByAdmin}
                onClick={handleSettleNow}
                className="sl-btn sl-btn-primary"
                style={{ minHeight: 32, padding: "6px 12px", fontSize: 11.5 }}
              >
                <Gavel size={13} />
                {settling ? "Liquidando..." : "Liquidar ganador"}
              </button>
            </div>
          </div>
        </div>

        <div className="sl-panel sl-stack" style={{ gap: 10 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <h3
              style={{
                margin: 0,
                fontSize: 14,
                fontWeight: 800,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Package size={15} color="var(--brand)" />
              Cola del show ({listings.length})
            </h3>
            <span style={{ fontSize: 11, color: "var(--muted)" }}>
              Clic para enfocar
            </span>
          </div>

          <div
            className="sl-stack"
            style={{ gap: 6, maxHeight: 300, overflowY: "auto", paddingRight: 2 }}
          >
            {listings.map((item, idx) => {
              const active = item.id === selectedItem.id;
              const priceUsd = activeBidByItem[item.id] ?? item.basePriceUsd;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectItem?.(item.id)}
                  style={{
                    width: "100%",
                    textAlign: "left",
                    padding: "9px 11px",
                    borderRadius: 12,
                    border: active ? "1px solid var(--ink)" : "1px solid var(--line)",
                    background: active ? "var(--ink)" : "var(--surface-soft)",
                    color: active ? "#ffffff" : "var(--ink)",
                    fontSize: 12,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      fontWeight: 700,
                    }}
                  >
                    #{idx + 1} · {item.title}
                  </span>
                  <strong style={{ flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>
                    {formatCountryMoney(priceUsd, country)}
                  </strong>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* COLUMNA DERECHA: ESCENARIO VERTICAL TIPO LIVE */}
      <div
        style={{
          position: "relative",
          borderRadius: 24,
          overflow: "hidden",
          background: "#020617",
          color: "#ffffff",
          border: "1px solid #1e293b",
          boxShadow: "var(--shadow-md)",
          minHeight: 650,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        <img
          src={selectedItem.image}
          alt={selectedItem.title}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: 0.78,
          }}
        />
        <div
          style={{
            position: "absolute",
            inset: 0,
            background:
              "linear-gradient(180deg, rgba(2,6,23,0.74) 0%, rgba(2,6,23,0.2) 38%, rgba(2,6,23,0.92) 100%)",
          }}
        />

        {/* BARRA SUPERIOR */}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            padding: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="sl-badge sl-badge-live">LIVE · {country.code}</span>
            <span className="sl-badge">
              {selectedItem.itemCode || selectedItem.id}
            </span>
            {isPausedByAdmin && (
              <span
                className="sl-badge"
                style={{ background: "#92400e", color: "#fef3c7" }}
              >
                PAUSADO POR ADMIN
              </span>
            )}
            {proofStatusText && (
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "rgba(16, 185, 129, 0.22)",
                  border: "1px solid rgba(52, 211, 153, 0.45)",
                  color: "#a7f3d0",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                {proofStatusText}
              </span>
            )}
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              aria-label={soundEnabled ? "Silenciar audio" : "Activar audio"}
              style={{
                width: 34,
                height: 34,
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.2)",
                background: "rgba(2, 6, 23, 0.65)",
                color: "#ffffff",
                display: "grid",
                placeItems: "center",
                cursor: "pointer",
              }}
            >
              {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>
            <button
              type="button"
              onClick={() => onToggleCaptions?.()}
              style={{
                padding: "6px 11px",
                borderRadius: 999,
                border: "none",
                fontSize: 11.5,
                fontWeight: 800,
                cursor: "pointer",
                background: captionsEnabled ? "#fbbf24" : "rgba(2, 6, 23, 0.65)",
                color: captionsEnabled ? "#0f172a" : "#ffffff",
              }}
            >
              CC
            </button>
          </div>
        </div>

        {/* CAPA CENTRAL */}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            padding: "0 16px",
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            gap: 10,
          }}
        >
          {bannerNotice && (
            <div
              style={{
                padding: "8px 12px",
                borderRadius: 12,
                background: "rgba(2, 6, 23, 0.78)",
                border: "1px solid rgba(255,255,255,0.16)",
                fontSize: 12,
                fontWeight: 700,
                color: "#a7f3d0",
                display: "inline-flex",
                alignItems: "center",
                gap: 7,
                width: "fit-content",
                maxWidth: "100%",
              }}
            >
              <Sparkles size={14} color="#fcd34d" />
              <span>{bannerNotice}</span>
            </div>
          )}

          {lotState === "PAYMENT_FAILED" && (
            <div
              style={{
                padding: 14,
                borderRadius: 16,
                background: "rgba(15, 23, 42, 0.96)",
                border: "1px solid rgba(244, 63, 94, 0.65)",
                maxWidth: 420,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <strong
                style={{
                  color: "#fda4af",
                  fontSize: 13.5,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <AlertTriangle size={15} />
                Completa tu compra con PayPal
              </strong>
              <p style={{ margin: 0, fontSize: 12, color: "#cbd5e1" }}>
                No pudimos procesar el cobro automático del lote. Reintenta con PayPal
                para asegurar tu adjudicación.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() =>
                    onCheckoutRetry?.(selectedItem, currentBidUsd + baseShipUsd)
                  }
                  className="sl-btn sl-btn-accent"
                >
                  Pagar ahora con PayPal
                </button>
                <button
                  type="button"
                  onClick={handleReopenLot}
                  className="sl-btn sl-btn-ghost-white"
                >
                  <RotateCcw size={13} /> Reabrir lote
                </button>
              </div>
            </div>
          )}

          {drawerTab === "proof" && (
            <div
              style={{
                padding: 12,
                borderRadius: 14,
                background: "rgba(15, 23, 42, 0.92)",
                border: "1px solid rgba(52, 211, 153, 0.35)",
                maxWidth: 440,
                fontSize: 12,
                display: "flex",
                flexDirection: "column",
                gap: 5,
              }}
            >
              <strong
                style={{
                  color: "#6ee7b7",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                }}
              >
                <FileCheck2 size={15} />
                Integridad de prueba (Wasabi + SHA-256 + Escrow)
              </strong>
              <div style={{ color: "#e2e8f0" }}>
                Estado:{" "}
                <strong>{proofStatusText || "Listo para grabar al cierre"}</strong>
              </div>
              <div style={{ color: "#cbd5e1" }}>
                Lote: <code>{selectedItem.itemCode || selectedItem.id}</code> · PayPal:{" "}
                {country.paypalAccount}
              </div>
              <div style={{ color: "#94a3b8", fontSize: 11 }}>
                Jurisdicción {legalCfg.countryName} ({legalCfg.taxLabel}{" "}
                {legalCfg.taxRatePercent}%) · Retención de fondos hasta confirmación
                DELIVERED.
              </div>
            </div>
          )}

          {captionsEnabled && (
            <div
              style={{
                padding: "8px 12px",
                borderRadius: 12,
                background: "rgba(2, 6, 23, 0.68)",
                border: "1px solid rgba(255,255,255,0.12)",
                fontSize: 12,
                color: "#fef3c7",
                maxWidth: 540,
              }}
            >
              Subtítulos en vivo: Lote <strong>{selectedItem.title}</strong> ·{" "}
              {hasPhysicalShipping
                ? `Envío combinado activo en ${country.currency}.`
                : `Entrega coordinada en ${country.name}.`}
            </div>
          )}

          {/* CHAT SUPERPUESTO + BOTÓN DE PRUEBA */}
          <div
            style={{
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                gap: 6,
                maxHeight: 150,
                overflowY: "auto",
                paddingRight: 4,
              }}
            >
              {chatMessages.slice(-6).map((m, idx) => (
                <div
                  key={`${m.user}-${idx}`}
                  style={{
                    padding: "6px 10px",
                    borderRadius: 11,
                    background: "rgba(2, 6, 23, 0.6)",
                    fontSize: 12,
                    width: "fit-content",
                    maxWidth: "100%",
                  }}
                >
                  <strong style={{ color: "#6ee7b7" }}>{m.user}:</strong>{" "}
                  <span style={{ color: "#f1f5f9" }}>{m.text}</span>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>

            <button
              type="button"
              onClick={() =>
                setDrawerTab(drawerTab === "items" ? "proof" : "items")
              }
              className="sl-btn sl-btn-ghost-white"
              style={{ flexShrink: 0, fontSize: 11.5, padding: "7px 11px" }}
            >
              <FileCheck2 size={13} />
              {drawerTab === "items" ? "Prueba SHA-256" : "Ocultar prueba"}
            </button>
          </div>
        </div>

        {/* PANEL INFERIOR ANCLADO */}
        <div
          style={{
            position: "relative",
            zIndex: 2,
            marginTop: 12,
            background: "rgba(2, 6, 23, 0.92)",
            borderTop: "1px solid rgba(255,255,255,0.12)",
          }}
        >
          {/* Barra visual de cuenta regresiva */}
          <div style={{ height: 4, width: "100%", background: "rgba(255,255,255,0.1)" }}>
            <div
              style={{
                height: "100%",
                width: `${progressPct}%`,
                background:
                  lotState === "SOLD_OUT"
                    ? "#64748b"
                    : secondsLeft <= 5
                    ? "#f43f5e"
                    : "#10b981",
                transition: "width 0.4s linear, background-color 0.2s ease",
              }}
            />
          </div>

          <div className="sl-stack" style={{ padding: 16, gap: 12 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                flexWrap: "wrap",
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    fontSize: 14.5,
                    fontWeight: 900,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {selectedItem.title}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: "#cbd5e1",
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    marginTop: 2,
                  }}
                >
                  <strong style={{ color: "#34d399", fontSize: 14 }}>
                    {formatCountryMoney(currentBidUsd, country)}
                  </strong>
                  <span>·</span>
                  <span>
                    {lotState === "SOLD_OUT"
                      ? "Vendido / Cerrado"
                      : `Ganando: ${currentLeader}`}
                  </span>
                </div>
              </div>

              <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {lotState === "SOLD_OUT" && (
                  <button
                    type="button"
                    onClick={handleReopenLot}
                    className="sl-btn sl-btn-ghost-white"
                    style={{ minHeight: 30, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <RotateCcw size={12} /> Reabrir
                  </button>
                )}

                <div
                  style={{
                    padding: "6px 12px",
                    borderRadius: 12,
                    fontSize: 12.5,
                    fontWeight: 900,
                    fontVariantNumeric: "tabular-nums",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    background:
                      lotState === "SOLD_OUT"
                        ? "#1e293b"
                        : secondsLeft <= 5
                        ? "#e11d48"
                        : "rgba(16, 185, 129, 0.2)",
                    color:
                      lotState === "SOLD_OUT"
                        ? "#cbd5e1"
                        : secondsLeft <= 5
                        ? "#ffffff"
                        : "#6ee7b7",
                    border:
                      lotState === "SOLD_OUT" || secondsLeft <= 5
                        ? "none"
                        : "1px solid rgba(52, 211, 153, 0.4)",
                  }}
                >
                  {lotState === "SOLD_OUT" ? (
                    <>
                      <CheckCircle2 size={14} /> 00:00
                    </>
                  ) : (
                    <>
                      <Clock size={14} /> 00:{String(secondsLeft).padStart(2, "0")}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="sl-grid-2" style={{ gap: 10 }}>
              <form
                onSubmit={handleMaxBidSubmit}
                style={{ display: "flex", gap: 8 }}
              >
                <input
                  type="number"
                  step="any"
                  min="0"
                  disabled={!canBid}
                  value={maxBidLocal}
                  onChange={(e) => setMaxBidLocal(e.target.value)}
                  placeholder={`Oferta máx (${country.currency})`}
                  className="sl-input"
                />
                <button
                  type="submit"
                  disabled={!canBid}
                  className="sl-btn sl-btn-light"
                  style={{ flexShrink: 0 }}
                >
                  Max bid
                </button>
              </form>

              <button
                type="button"
                disabled={!canBid}
                onClick={handleQuickBid}
                className="sl-btn sl-btn-accent"
                style={{
                  justifyContent: "space-between",
                  padding: "11px 16px",
                  fontSize: 13.5,
                  fontWeight: 900,
                }}
              >
                <span>
                  {isPausedByAdmin
                    ? "Lote pausado"
                    : lotState === "SOLD_OUT"
                    ? "Lote finalizado"
                    : `Ofertar ${formatCountryMoney(nextBidUsd, country)}`}
                </span>
                <span>→</span>
              </button>
            </div>

            <form onSubmit={handleChatSubmit} style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Agregar comentario al Live..."
                className="sl-input"
              />
              <button type="submit" className="sl-btn sl-btn-ghost-white">
                <Send size={14} />
                Enviar
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
```
