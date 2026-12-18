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
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";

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
  const [secondsLeft, setSecondsLeft] = useState(18);
  const [lotState, setLotState] = useState("LIVE"); // "LIVE" | "WINNING" | "SOLD_OUT" | "PAYMENT_FAILED"
  const [leaderLabel, setLeaderLabel] = useState("Esperando primera puja");
  const [bannerNotice, setBannerNotice] = useState("");
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [settling, setSettling] = useState(false);

  const advanceTimerRef = useRef(null);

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

  // Envío combinado transparente por país
  const baseShipUsd = Number(selectedItem?.shippingUsd || 8);
  const extraItemUsd = Number((baseShipUsd * 0.25).toFixed(2));
  const capShipUsd = Number((baseShipUsd * 3.5).toFixed(2));

  useEffect(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    setSecondsLeft(18);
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

  useEffect(() => {
    if (lotState === "SOLD_OUT" || lotState === "PAYMENT_FAILED") return;

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev > 1) return prev - 1;

        setLotState("SOLD_OUT");
        setBannerNotice("Lote cerrado · Verificando cobro automático y prueba SHA-256.");

        if (autoAdvance && listings.length > 1 && selectedItem) {
          const idx = listings.findIndex((x) => x.id === selectedItem.id);
          const next = listings[(idx + 1) % listings.length];
          advanceTimerRef.current = setTimeout(() => {
            onSelectItem?.(next.id);
          }, 2600);
        }
        return 0;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [lotState, autoAdvance, listings, selectedItem, onSelectItem]);

  function handleQuickBid() {
    if (!selectedItem || lotState === "SOLD_OUT") return;
    onQuickBidUsd?.(selectedItem, nextBidUsd);
    const bidder = currentUser?.email || currentUser?.name || "comprador_latam";
    setLeaderLabel(bidder);
    setLotState("WINNING");
    setBannerNotice(`Vas ganando con ${formatCountryMoney(nextBidUsd, country)}.`);

    // Anti-sniping: si quedan <= 5s, extiende a 8s
    if (secondsLeft <= 5) {
      setSecondsLeft(8);
      setBannerNotice("Anti-sniping activado: +8s para pujas justas.");
    }
  }

  function handleMaxBidSubmit(e) {
    e.preventDefault();
    const val = parseFloat(maxBidLocal);
    if (!Number.isFinite(val) || val <= 0 || !selectedItem) return;
    const rate = country?.rate || 1;
    const usdVal = val / rate;
    if (usdVal <= currentBidUsd) {
      setBannerNotice(
        `Tu oferta máxima debe superar ${formatCountryMoney(currentBidUsd, country)}.`
      );
      return;
    }
    onMaxBidUsd?.(selectedItem, usdVal, val);
    setLeaderLabel(currentUser?.email || "tu_oferta_maxima");
    setLotState("WINNING");
    setMaxBidLocal("");
    setBannerNotice(`Oferta máxima registrada en ${country.currency}.`);
  }

  async function handleSettleNow() {
    if (!selectedItem || settling) return;
    setSettling(true);
    try {
      const ok = await onSettleWinner?.(selectedItem, currentBidUsd);
      if (ok === false) {
        setLotState("PAYMENT_FAILED");
        setBannerNotice("No se pudo procesar el cobro automático. Reintenta con PayPal.");
      } else {
        setLotState("SOLD_OUT");
      }
    } finally {
      setSettling(false);
    }
  }

  function handleChatSubmit(e) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat?.(chatInput.trim());
    setChatInput("");
  }

  if (!selectedItem) return null;

  return (
    <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
      {/* COLUMNA IZQUIERDA: CONFIANZA, REGLAS Y COLA DE LOTES */}
      <aside className="xl:col-span-4 space-y-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-rose-600 flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5" />
                SubastaLatam Live · {country.flag} {country.name}
              </p>
              <h2 className="text-lg font-black text-slate-900 mt-1">
                @{country.hostName}
              </h2>
              <p className="text-xs text-slate-600">{country.eventTitle}</p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
              99.7% confianza
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-black text-slate-900">4.9 ★</div>
              <div className="text-[11px] text-slate-500">Descripción</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-black text-slate-900">4.9 ★</div>
              <div className="text-[11px] text-slate-500">Envío justo</div>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="font-black text-slate-900">SHA-256</div>
              <div className="text-[11px] text-slate-500">Clip auditado</div>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-950 space-y-1">
            <div className="font-bold flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              Envío combinado transparente ({country.currency})
            </div>
            <div>
              1er lote: <strong>{formatCountryMoney(baseShipUsd, country)}</strong> · Extra:{" "}
              <strong>{formatCountryMoney(extraItemUsd, country)}</strong> · Tope:{" "}
              <strong>{formatCountryMoney(capShipUsd, country)}</strong>
            </div>
          </div>

          <div className="flex items-center justify-between text-xs pt-1">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoAdvance}
                onChange={(e) => setAutoAdvance(e.target.checked)}
              />
              Avanzar al siguiente lote
            </label>
            <button
              type="button"
              disabled={settling}
              onClick={handleSettleNow}
              className="sl-btn sl-btn-primary"
            >
              {settling ? "Liquidando..." : "Liquidar ganador"}
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2 shadow-sm">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Package className="w-4 h-4 text-blue-600" />
              Cola del show ({listings.length})
            </h3>
            <span className="text-[11px] text-slate-500">Clic para enfocar</span>
          </div>
          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
            {listings.map((item, idx) => {
              const active = item.id === selectedItem.id;
              const priceUsd = activeBidByItem[item.id] ?? item.basePriceUsd;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectItem?.(item.id)}
                  className={`w-full text-left p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition ${
                    active
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  <span className="truncate font-bold">
                    #{idx + 1} · {item.title}
                  </span>
                  <span className="shrink-0 font-extrabold">
                    {formatCountryMoney(priceUsd, country)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* COLUMNA DERECHA: ESCENARIO VERTICAL TIPO LIVE */}
      <div className="xl:col-span-8">
        <div className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800 shadow-2xl min-h-[640px] flex flex-col justify-between">
          <img
            src={selectedItem.image}
            alt={selectedItem.title}
            className="absolute inset-0 w-full h-full object-cover opacity-80"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(2,6,23,0.72) 0%, rgba(2,6,23,0.18) 38%, rgba(2,6,23,0.88) 100%)",
            }}
          />

          {/* TOP BAR */}
          <div className="relative z-10 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-3 py-1 rounded-full bg-rose-600 text-white text-xs font-black tracking-wide">
                LIVE · {country.code}
              </span>
              <span className="px-2.5 py-1 rounded-full bg-black/55 text-xs font-semibold">
                {selectedItem.itemCode || selectedItem.id}
              </span>
              {proofStatusText && (
                <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold">
                  {proofStatusText}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                className="p-2 rounded-full bg-black/55 hover:bg-black/75"
                aria-label="Audio"
              >
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => onToggleCaptions?.()}
                className={`px-3 py-1.5 rounded-full text-xs font-bold ${
                  captionsEnabled
                    ? "bg-amber-400 text-slate-950"
                    : "bg-black/55 text-white"
                }`}
              >
                CC
              </button>
            </div>
          </div>

          {/* CAPA CENTRAL */}
          <div className="relative z-10 px-4 flex-1 flex flex-col justify-end gap-3">
            {bannerNotice && (
              <div className="px-3.5 py-2 rounded-xl bg-black/70 border border-white/15 text-xs font-semibold text-emerald-200 flex items-center gap-2 w-fit">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                {bannerNotice}
              </div>
            )}

            {lotState === "PAYMENT_FAILED" && (
              <div className="p-4 rounded-2xl bg-slate-900/95 border border-rose-500/60 max-w-md space-y-2.5">
                <div className="flex items-center gap-2 text-rose-300 font-extrabold text-sm">
                  <AlertTriangle className="w-4 h-4" />
                  Completa tu compra
                </div>
                <p className="text-xs text-slate-300">
                  No pudimos procesar el cobro automático del lote. Reintenta con PayPal
                  para asegurar tu adjudicación.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onCheckoutRetry?.(selectedItem, currentBidUsd)}
                    className="sl-btn sl-btn-accent"
                  >
                    Pagar ahora con PayPal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLotState("LIVE");
                      setSecondsLeft(15);
                    }}
                    className="sl-btn sl-btn-ghost-white"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reabrir lote
                  </button>
                </div>
              </div>
            )}

            {drawerTab === "proof" && (
              <div className="p-3.5 rounded-2xl bg-slate-900/90 border border-emerald-400/30 max-w-md space-y-1.5 text-xs">
                <div className="font-extrabold text-emerald-300 flex items-center gap-1.5">
                  <FileCheck2 className="w-4 h-4" />
                  Integridad de prueba (Wasabi + SHA-256)
                </div>
                <div className="text-slate-200">
                  Estado: <strong>{proofStatusText || "Listo para grabar al cierre"}</strong>
                </div>
                <div className="text-slate-400">
                  Lote: <code>{selectedItem.itemCode || selectedItem.id}</code> · PayPal:{" "}
                  {country.paypalAccount}
                </div>
              </div>
            )}

            {captionsEnabled && (
              <div className="px-3.5 py-2 rounded-xl bg-black/65 border border-white/10 text-xs text-amber-100 max-w-xl">
                Subtítulos en vivo: Lote <strong>{selectedItem.title}</strong> · Envío
                combinado activo en {country.currency}.
              </div>
            )}

            {/* CHAT SUPERPUESTO + CAJÓN LATERAL */}
            <div className="grid grid-cols-12 gap-3 items-end">
              <div className="col-span-9 space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {chatMessages.slice(-5).map((m, idx) => (
                  <div
                    key={idx}
                    className="px-3 py-1.5 rounded-xl bg-black/55 backdrop-blur-sm text-xs w-fit max-w-full"
                  >
                    <strong className="text-emerald-300">{m.user}:</strong>{" "}
                    <span className="text-slate-100">{m.text}</span>
                  </div>
                ))}
              </div>

              <div className="col-span-3 flex flex-col items-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDrawerTab(drawerTab === "items" ? "proof" : "items")
                  }
                  className="px-3 py-2 rounded-xl bg-black/65 border border-white/15 text-[11px] font-bold"
                >
                  {drawerTab === "items" ? "Prueba SHA-256" : "Ocultar prueba"}
                </button>
              </div>
            </div>
          </div>

          {/* PANEL INFERIOR ANCLADO */}
          <div className="relative z-10 p-4 mt-3 bg-slate-950/90 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="text-sm font-extrabold truncate">
                  {selectedItem.title}
                </div>
                <div className="text-xs text-slate-300 flex items-center gap-2 flex-wrap">
                  <strong className="text-emerald-400">
                    {formatCountryMoney(currentBidUsd, country)}
                  </strong>
                  <span>·</span>
                  <span>
                    {lotState === "SOLD_OUT"
                      ? "Vendido / Cerrado"
                      : `Ganando: ${leaderLabel}`}
                  </span>
                </div>
              </div>

              <div
                className={`px-3 py-1.5 rounded-xl text-xs font-black inline-flex items-center gap-1.5 ${
                  lotState === "SOLD_OUT"
                    ? "bg-slate-800 text-slate-300"
                    : secondsLeft <= 5
                    ? "bg-rose-600 text-white"
                    : "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                }`}
              >
                {lotState === "SOLD_OUT" ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" /> 00:00
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5" /> 00:
                    {String(secondsLeft).padStart(2, "0")}
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <form
                onSubmit={handleMaxBidSubmit}
                className="md:col-span-5 flex gap-2"
              >
                <input
                  type="number"
                  step="any"
                  value={maxBidLocal}
                  onChange={(e) => setMaxBidLocal(e.target.value)}
                  placeholder={`Oferta máx (${country.currency})`}
                  className="sl-input"
                />
                <button type="submit" className="sl-btn sl-btn-light shrink-0">
                  Max bid
                </button>
              </form>

              <button
                type="button"
                disabled={lotState === "SOLD_OUT"}
                onClick={handleQuickBid}
                className="md:col-span-7 sl-btn sl-btn-accent py-3 text-sm font-black justify-between px-4"
              >
                <span>
                  {lotState === "SOLD_OUT"
                    ? "Lote finalizado"
                    : `Ofertar ${formatCountryMoney(nextBidUsd, country)}`}
                </span>
                <span>→</span>
              </button>
            </div>

            <form onSubmit={handleChatSubmit} className="flex gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Agregar comentario al Live..."
                className="sl-input"
              />
              <button type="submit" className="sl-btn sl-btn-ghost-white">
                Enviar
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
