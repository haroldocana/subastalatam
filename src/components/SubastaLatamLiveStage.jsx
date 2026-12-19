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
  Video,
  VideoOff,
  Mic,
  MicOff,
  Settings2,
  Plus,
  Camera,
  Share2,
  Pin,
  Bot,
  BarChart3,
  Eye,
} from "lucide-react";
import { formatCountryMoney, localToUsd } from "../data/catalogData";
import { getLegalConfig } from "../data/legalClausesByCountry";
import { submitOrQueueProofClip } from "../utils/proofQueue";

const DURATION_PRESETS = [
  { label: "15s", seconds: 15 },
  { label: "30s", seconds: 30 },
  { label: "60s", seconds: 60 },
  { label: "2m", seconds: 120 },
  { label: "5m", seconds: 300 },
];

const ANTISNIPE_OPTIONS = [5, 8, 10, 15];

const QUICK_LIVE_QUESTIONS = [
  "¿Cuánto sale el envío?",
  "¿Condición y talla?",
  "¿Aceptan PayPal?",
  "¿Tiene garantía?",
];

const REACTION_EMOJIS = ["❤️", "🔥", "👏", "💎"];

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

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function parseExternalStreamUrl(rawUrl = "") {
  const clean = String(rawUrl || "").trim();
  if (!clean) return null;

  try {
    const u = new URL(clean);
    const host = u.hostname.toLowerCase();

    if (host.includes("youtube.com") || host.includes("youtu.be")) {
      let videoId = "";
      if (host.includes("youtu.be")) {
        videoId = u.pathname.replace(/^\/+/, "").split("/")[0];
      } else if (u.pathname.startsWith("/live/")) {
        videoId = u.pathname.split("/live/")[1]?.split("/")[0] || "";
      } else if (u.pathname.startsWith("/embed/")) {
        videoId = u.pathname.split("/embed/")[1]?.split("/")[0] || "";
      } else {
        videoId = u.searchParams.get("v") || "";
      }
      if (videoId) {
        return {
          kind: "iframe",
          src: `https://www.youtube.com/embed/${encodeURIComponent(
            videoId
          )}?autoplay=1&mute=1&rel=0`,
        };
      }
    }

    if (/\.(mp4|webm|ogg)(\?|$)/i.test(u.pathname)) {
      return { kind: "video", src: clean };
    }

    return { kind: "iframe", src: clean };
  } catch {
    return null;
  }
}

function pickSupportedRecorderMime() {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported?.(m)) || "";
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
  apiUrl = "",
  onOpenAnalytics,
}) {
  const [drawerTab, setDrawerTab] = useState("items"); // "items" | "proof" | "ai"
  const [showSellerConfig, setShowSellerConfig] = useState(true);
  const [chatInput, setChatInput] = useState("");
  const [maxBidLocal, setMaxBidLocal] = useState("");
  const [soundEnabled, setSoundEnabled] = useState(true);

  // Chat tipo TikTok: mensaje fijado, reacciones flotantes y respuestas IA
  const [pinnedMessage, setPinnedMessage] = useState(null);
  const [floatingReactions, setFloatingReactions] = useState([]);
  const [reactionCount, setReactionCount] = useState(14);
  const [aiReplyLoadingIdx, setAiReplyLoadingIdx] = useState(null);
  const [liveAiTip, setLiveAiTip] = useState("");
  const [aiTipLoading, setAiTipLoading] = useState(false);

  // Configuración del vendedor para tiempos y pujas
  const [configuredDurationSec, setConfiguredDurationSec] = useState(30);
  const [customDurationInput, setCustomDurationInput] = useState("30");
  const [antiSnipingEnabled, setAntiSnipingEnabled] = useState(true);
  const [antiSnipingAddSec, setAntiSnipingAddSec] = useState(8);
  const [customStepLocal, setCustomStepLocal] = useState("");
  const [manualStartMode, setManualStartMode] = useState(false);

  // Estado del reloj y lote
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [timerPaused, setTimerPaused] = useState(false);
  const [lotState, setLotState] = useState("LIVE");
  const [leaderByItem, setLeaderByItem] = useState({});
  const [bidCountByItem, setBidCountByItem] = useState({});
  const [bannerNotice, setBannerNotice] = useState("");
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [settling, setSettling] = useState(false);

  // Estudio de transmisión en vivo
  const [streamMode, setStreamMode] = useState("CAMERA");
  const [externalStreamInput, setExternalStreamInput] = useState("");
  const [activeExternalStream, setActiveExternalStream] = useState(null);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [facingMode, setFacingMode] = useState("user");
  const [cameraError, setCameraError] = useState("");
  const [isRecordingProof, setIsRecordingProof] = useState(false);
  const [localProofStatus, setLocalProofStatus] = useState("");
  const [lastProofSha, setLastProofSha] = useState("");

  const advanceTimerRef = useRef(null);
  const chatEndRef = useRef(null);
  const liveVideoRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const recordingStartedAtRef = useRef(0);
  const liveSessionIdRef = useRef(`live-${Date.now()}`);

  const legalCfg = useMemo(() => getLegalConfig(country?.code), [country?.code]);

  const currentBidUsd = useMemo(() => {
    if (!selectedItem) return 0;
    return activeBidByItem[selectedItem.id] ?? selectedItem.basePriceUsd ?? 0;
  }, [selectedItem, activeBidByItem]);

  const stepUsd = useMemo(() => {
    const customNum = parseFloat(customStepLocal);
    if (Number.isFinite(customNum) && customNum > 0) {
      return Number(localToUsd(customNum, country).toFixed(4));
    }
    if (currentBidUsd >= 500) return 25;
    if (currentBidUsd >= 100) return 10;
    if (currentBidUsd >= 20) return 2;
    return 1;
  }, [currentBidUsd, customStepLocal, country]);

  const nextBidUsd = Number((currentBidUsd + stepUsd).toFixed(2));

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
  const effectiveProofStatus = localProofStatus || proofStatusText;

  useEffect(() => {
    if (liveVideoRef.current && mediaStreamRef.current && isBroadcasting) {
      liveVideoRef.current.srcObject = mediaStreamRef.current;
      liveVideoRef.current.play?.().catch(() => {});
    }
  }, [isBroadcasting, streamMode]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignorar
        }
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (advanceTimerRef.current) {
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = null;
    }
    setSecondsLeft(configuredDurationSec);
    setTimerPaused(manualStartMode);
    setMaxBidLocal("");
    setLiveAiTip("");
    setLotState(selectedItem?.status === "LIVE" ? "LIVE" : "WINNING");
    setBannerNotice(
      manualStartMode
        ? `Lote listo (${formatClock(configuredDurationSec)}). Pulsa 'Iniciar reloj'.`
        : ""
    );
  }, [selectedItem?.id, selectedItem?.status, configuredDurationSec, manualStartMode]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chatMessages.length]);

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
      "Tiempo finalizado · Pulsa 'Liquidar ganador' o verifica cobro y prueba SHA-256."
    );
    if (soundEnabled) playLiveTone(880, 0.14);

    if (autoAdvance && listings.length > 1 && selectedItem) {
      const idx = listings.findIndex((x) => x.id === selectedItem.id);
      const next = listings[(idx + 1) % listings.length];
      advanceTimerRef.current = setTimeout(() => {
        onSelectItem?.(next.id);
      }, 3000);
    }
  }, [secondsLeft, lotState, autoAdvance, listings, selectedItem, onSelectItem, soundEnabled]);

  // === REACCIONES TIPO TIKTOK LIVE ===
  function triggerReaction(emoji) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const rightOffset = 8 + Math.floor(Math.random() * 28);
    setReactionCount((c) => c + 1);
    setFloatingReactions((prev) => [...prev.slice(-14), { id, emoji, rightOffset }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((r) => r.id !== id));
    }, 1900);
  }

  // === IA EN VIVO PARA RESPONDER CONSULTAS DEL CHAT Y ANALÍTICA RÁPIDA ===
  async function handleAiReplyToChat(msg, idx) {
    if (!selectedItem || aiReplyLoadingIdx !== null) return;
    setAiReplyLoadingIdx(idx);

    const localFallback = `Sobre "${selectedItem.title}": pago protegido con PayPal en ${
      country.currency
    }, ${
      hasPhysicalShipping
        ? `envío combinado desde ${formatCountryMoney(baseShipUsd, country)}`
        : `entrega coordinada en ${country.name}`
    } y fondos retenidos hasta entrega (DELIVERED).`;

    try {
      let replyText = localFallback;
      if (apiUrl) {
        const headers = { "Content-Type": "application/json" };
        if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
        if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);

        const res = await fetch(`${apiUrl}/api/ai/assist`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            task: "LIVE_SELLER_REPLY",
            payload: {
              countryCode: country.code,
              currencyCode: country.currency,
              title: selectedItem.title,
              question: msg.text,
              price: Number((currentBidUsd * (country.rate || 1)).toFixed(2)),
            },
          }),
        });
        if (res.ok) {
          const data = await res.json();
          replyText = data?.result?.reply || data?.result?.summary || localFallback;
        }
      }

      const formatted = `@${msg.user} ${replyText}`;
      onSendChat?.(formatted, { role: "AI_SELLER", badge: "IA Vendedor" });
      setPinnedMessage({ user: "IA Vendedor", text: formatted });
    } catch {
      const formatted = `@${msg.user} ${localFallback}`;
      onSendChat?.(formatted, { role: "AI_SELLER", badge: "IA Vendedor" });
    } finally {
      setAiReplyLoadingIdx(null);
    }
  }

  async function handleQuickLiveAiAnalytics(perspective = "SELLER") {
    if (!selectedItem || aiTipLoading) return;
    setAiTipLoading(true);
    setDrawerTab("ai");

    const task = perspective === "SELLER" ? "SELLER_ANALYTICS" : "BUYER_ANALYTICS";
    const smartCapUsd = Number((currentBidUsd * 1.12).toFixed(2));
    const fallbackTip =
      perspective === "SELLER"
        ? `IA Vendedor: "${selectedItem.title}" lleva ${liveBidsCount} pujas (${formatCountryMoney(
            currentBidUsd,
            country
          )}). Recomendación: mantén anti-sniping en +${antiSnipingAddSec}s y destaca el envío combinado.`
        : `IA Comprador: total estimado con envío ${formatCountryMoney(
            currentBidUsd + baseShipUsd,
            country
          )}. Tope sugerido (Max bid): ${formatCountryMoney(
            smartCapUsd,
            country
          )} con protección escrow hasta DELIVERED.`;

    try {
      if (!apiUrl) {
        setLiveAiTip(fallbackTip);
        return;
      }
      const headers = { "Content-Type": "application/json" };
      if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
      if (currentUser?.email) headers["x-user-email"] = String(currentUser.email);

      const res = await fetch(`${apiUrl}/api/ai/assist`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          task,
          payload: {
            countryCode: country.code,
            currencyCode: country.currency,
            focusTitle: selectedItem.title,
            currentUsd: currentBidUsd,
            shippingUsd: baseShipUsd,
            totalBids: liveBidsCount,
            suggestedSmartCapUsd: smartCapUsd,
          },
        }),
      });
      if (!res.ok) {
        setLiveAiTip(fallbackTip);
        return;
      }
      const data = await res.json();
      const r = data?.result;
      setLiveAiTip(
        r?.headline || r?.summary || (Array.isArray(r?.insights) ? r.insights[0] : fallbackTip)
      );
    } catch {
      setLiveAiTip(fallbackTip);
    } finally {
      setAiTipLoading(false);
    }
  }

  function handleShareWhatsApp() {
    if (!selectedItem || typeof window === "undefined") return;
    const text = `🔴 ¡En vivo en SubastaLatam (${country.name})! "${selectedItem.title}" va en ${formatCountryMoney(
      currentBidUsd,
      country
    )} con pago protegido PayPal y prueba SHA-256. Entra aquí: ${window.location.href}`;
    window.open(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
      "_blank",
      "noopener,noreferrer"
    );
  }

  // === CONTROLES DE TRANSMISIÓN EN VIVO (CÁMARA + GRABACIÓN SHA-256) ===
  function startProofRecorder(stream) {
    if (typeof MediaRecorder === "undefined" || !stream) return;
    try {
      recordedChunksRef.current = [];
      const mimeType = pickSupportedRecorderMime();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      recordingStartedAtRef.current = Date.now();
      setIsRecordingProof(true);
      setLocalProofStatus("Grabando prueba SHA-256 en vivo...");
    } catch {
      setIsRecordingProof(false);
    }
  }

  async function finalizeAndUploadProof(item, bidUsd) {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      return lastProofSha ? { sha256: lastProofSha } : null;
    }

    const offsetSec = Math.max(
      0,
      Math.floor((Date.now() - recordingStartedAtRef.current) / 1000)
    );

    const blob = await new Promise((resolve) => {
      const prevOnStop = recorder.onstop;
      recorder.onstop = () => {
        prevOnStop?.();
        const mime = recorder.mimeType || "video/webm";
        resolve(new Blob(recordedChunksRef.current, { type: mime }));
      };
      try {
        recorder.stop();
      } catch {
        resolve(null);
      }
    });

    setIsRecordingProof(false);

    if (mediaStreamRef.current && mediaStreamRef.current.active) {
      startProofRecorder(mediaStreamRef.current);
    }

    if (!blob || blob.size <= 0) return null;

    setLocalProofStatus("Calculando SHA-256 y subiendo clip...");
    try {
      const headers = {};
      if (currentUser?.id) headers["x-user-id"] = String(currentUser.id);
      if (currentUser?.email) headers["x-user-email"] = currentUser.email;

      const res = await submitOrQueueProofClip({
        blob,
        listingId: item.dbId || 1,
        winnerId: currentUser?.id || 1,
        winningBidAmount: Number((bidUsd * (country?.rate || 1)).toFixed(2)),
        currency: country?.currency || "USD",
        liveSessionId: liveSessionIdRef.current,
        wonOffsetSeconds: offsetSec,
        headers,
      });

      const sha = res?.clientSha256 || res?.response?.integrity?.sha256 || "";
      if (sha) setLastProofSha(sha);
      setLocalProofStatus(
        res?.queued
          ? `Clip en cola offline (SHA-256 ${sha ? sha.slice(0, 10) : "listo"})`
          : "Prueba SHA-256 guardada en Wasabi"
      );
      return { sha256: sha, queued: Boolean(res?.queued) };
    } catch (err) {
      setLocalProofStatus(`Error guardando prueba: ${err.message}`);
      return null;
    }
  }

  async function handleStartCameraBroadcast(nextFacing = facingMode) {
    setCameraError("");
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCameraError(
        "Tu navegador no permite acceso a cámara/micrófono (requiere HTTPS)."
      );
      return;
    }

    try {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: nextFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: true,
      });

      mediaStreamRef.current = stream;
      setStreamMode("CAMERA");
      setActiveExternalStream(null);
      setIsBroadcasting(true);
      setMicMuted(false);
      setFacingMode(nextFacing);
      liveSessionIdRef.current = `live-${country.code.toLowerCase()}-${Date.now()}`;

      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        liveVideoRef.current.play?.().catch(() => {});
      }

      startProofRecorder(stream);
      setBannerNotice("Transmisión en vivo iniciada con cámara y grabación SHA-256.");
    } catch (err) {
      setCameraError(
        err?.name === "NotAllowedError"
          ? "Permiso de cámara/micrófono denegado en el navegador."
          : `No se pudo iniciar la cámara: ${err.message}`
      );
    }
  }

  function handleStopCameraBroadcast() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignorar
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setIsBroadcasting(false);
    setIsRecordingProof(false);
    setLocalProofStatus("Transmisión detenida");
    setBannerNotice("Transmisión en vivo finalizada.");
  }

  function handleToggleMic() {
    if (!mediaStreamRef.current) return;
    const nextMuted = !micMuted;
    mediaStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  }

  function handleSwitchCamera() {
    const nextFacing = facingMode === "user" ? "environment" : "user";
    handleStartCameraBroadcast(nextFacing);
  }

  function handleConnectExternalStream(e) {
    e.preventDefault();
    setCameraError("");
    const parsed = parseExternalStreamUrl(externalStreamInput);
    if (!parsed) {
      setCameraError(
        "Ingresa una URL válida (YouTube Live, embed HLS o video en vivo HTTPS)."
      );
      return;
    }
    if (isBroadcasting) handleStopCameraBroadcast();
    setStreamMode("EXTERNAL");
    setActiveExternalStream(parsed);
    setBannerNotice("Transmisión externa conectada al escenario Live.");
  }

  // === CONTROLES DE TIEMPO DEL VENDEDOR ===
  function applyLotDuration(sec) {
    const clamped = Math.min(600, Math.max(10, Math.floor(Number(sec) || 30)));
    setConfiguredDurationSec(clamped);
    setCustomDurationInput(String(clamped));
    setSecondsLeft(clamped);
    if (lotState === "SOLD_OUT") setLotState("LIVE");
    setBannerNotice(`Tiempo de puja configurado a ${formatClock(clamped)}.`);
  }

  function handleAddSeconds(deltaSec) {
    if (isPausedByAdmin) return;
    if (lotState === "SOLD_OUT") setLotState("LIVE");
    setSecondsLeft((prev) => Math.min(600, prev + deltaSec));
    setBannerNotice(`Vendedor extendió el tiempo en +${deltaSec}s.`);
  }

  function activateAntiSnipingIfNeeded(defaultNotice) {
    if (antiSnipingEnabled && secondsLeft <= antiSnipingAddSec) {
      setSecondsLeft(antiSnipingAddSec);
      setBannerNotice(
        `Anti-sniping activado: +${antiSnipingAddSec}s para pujas justas.`
      );
    } else {
      setBannerNotice(defaultNotice);
    }
  }

  function handleQuickBid() {
    if (!selectedItem || isPausedByAdmin || lotState === "SOLD_OUT") return;
    if (timerPaused) setTimerPaused(false);
    onQuickBidUsd?.(selectedItem, nextBidUsd);
    const bidder =
      currentUser?.name || currentUser?.email || `comprador_${country.code.toLowerCase()}`;
    setLeaderByItem((prev) => ({ ...prev, [selectedItem.id]: bidder }));
    setBidCountByItem((prev) => ({
      ...prev,
      [selectedItem.id]: (prev[selectedItem.id] || 0) + 1,
    }));
    setLotState("WINNING");
    triggerReaction("🔥");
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

    if (timerPaused) setTimerPaused(false);
    onMaxBidUsd?.(selectedItem, usdVal, val);
    const bidder = currentUser?.name || currentUser?.email || "tu_oferta_maxima";
    setLeaderByItem((prev) => ({ ...prev, [selectedItem.id]: bidder }));
    setBidCountByItem((prev) => ({
      ...prev,
      [selectedItem.id]: (prev[selectedItem.id] || 0) + 1,
    }));
    setLotState("WINNING");
    setMaxBidLocal("");
    triggerReaction("💎");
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
      const proofMeta = await finalizeAndUploadProof(selectedItem, currentBidUsd);
      const ok = await onSettleWinner?.(selectedItem, currentBidUsd, proofMeta);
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
    setSecondsLeft(configuredDurationSec);
    setBannerNotice(
      `Lote reabierto con ${formatClock(configuredDurationSec)} para nuevas pujas.`
    );
  }

  function handleChatSubmit(e) {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendChat?.(chatInput.trim(), { role: "VIEWER" });
    setChatInput("");
  }

  if (!selectedItem) return null;

  const progressPct = Math.max(
    0,
    Math.min(100, (secondsLeft / Math.max(1, configuredDurationSec)) * 100)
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
      {/* COLUMNA IZQUIERDA: ESTUDIO DEL VENDEDOR, TIEMPOS, ANALÍTICA Y COLA */}
      <aside className="sl-stack" style={{ gap: 16 }}>
        <div className="sl-panel sl-stack" style={{ gap: 13 }}>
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
            <button
              type="button"
              onClick={() => setShowSellerConfig((v) => !v)}
              className="sl-btn sl-btn-light"
              style={{ minHeight: 30, padding: "5px 10px", fontSize: 11.5 }}
            >
              <Settings2 size={13} />
              {showSellerConfig ? "Ocultar estudio" : "Estudio vendedor"}
            </button>
          </div>

          {showSellerConfig && (
            <div
              className="sl-stack"
              style={{
                gap: 12,
                padding: 12,
                borderRadius: 14,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              {/* 1. TRANSMISIÓN EN VIVO */}
              <div className="sl-stack" style={{ gap: 8 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  <strong style={{ fontSize: 12.5 }}>
                    1. Transmisión en vivo (Estudio)
                  </strong>
                  <div style={{ display: "inline-flex", gap: 4 }}>
                    <button
                      type="button"
                      onClick={() => setStreamMode("CAMERA")}
                      className={`sl-cat-btn ${streamMode === "CAMERA" ? "is-active" : ""}`}
                      style={{ padding: "3px 9px", fontSize: 11 }}
                    >
                      Cámara
                    </button>
                    <button
                      type="button"
                      onClick={() => setStreamMode("EXTERNAL")}
                      className={`sl-cat-btn ${streamMode === "EXTERNAL" ? "is-active" : ""}`}
                      style={{ padding: "3px 9px", fontSize: 11 }}
                    >
                      YouTube / URL
                    </button>
                  </div>
                </div>

                {streamMode === "CAMERA" ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                    {!isBroadcasting ? (
                      <button
                        type="button"
                        onClick={() => handleStartCameraBroadcast(facingMode)}
                        className="sl-btn sl-btn-live"
                        style={{ flex: 1 }}
                      >
                        <Video size={14} />
                        Iniciar transmisión en vivo (Cámara)
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={handleStopCameraBroadcast}
                          className="sl-btn sl-btn-dark"
                          style={{ flex: 1 }}
                        >
                          <VideoOff size={14} />
                          Detener en vivo
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleMic}
                          className="sl-btn sl-btn-light"
                          title={micMuted ? "Activar micrófono" : "Silenciar micrófono"}
                        >
                          {micMuted ? <MicOff size={14} /> : <Mic size={14} />}
                        </button>
                        <button
                          type="button"
                          onClick={handleSwitchCamera}
                          className="sl-btn sl-btn-light"
                          title="Cambiar cámara frontal / trasera"
                        >
                          <Camera size={14} />
                        </button>
                      </>
                    )}
                  </div>
                ) : (
                  <form
                    onSubmit={handleConnectExternalStream}
                    style={{ display: "flex", gap: 6 }}
                  >
                    <input
                      type="url"
                      value={externalStreamInput}
                      onChange={(e) => setExternalStreamInput(e.target.value)}
                      placeholder="https://youtube.com/live/... o URL video"
                      className="sl-input"
                      style={{ fontSize: 12 }}
                    />
                    <button type="submit" className="sl-btn sl-btn-primary">
                      Conectar
                    </button>
                  </form>
                )}

                {cameraError && (
                  <div className="sl-alert sl-alert-danger" style={{ padding: 8, fontSize: 11.5 }}>
                    <AlertTriangle size={14} />
                    <span>{cameraError}</span>
                  </div>
                )}
              </div>

              {/* 2. TIEMPOS DE PUJA CONFIGURABLES */}
              <div
                className="sl-stack"
                style={{
                  gap: 8,
                  paddingTop: 10,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <strong style={{ fontSize: 12.5 }}>
                  2. Tiempo de puja configurable por el vendedor
                </strong>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {DURATION_PRESETS.map((p) => (
                    <button
                      key={p.seconds}
                      type="button"
                      onClick={() => applyLotDuration(p.seconds)}
                      className={`sl-cat-btn ${
                        configuredDurationSec === p.seconds ? "is-active" : ""
                      }`}
                      style={{ padding: "4px 10px", fontSize: 11.5 }}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="sl-grid-2" style={{ gap: 8 }}>
                  <div>
                    <label className="sl-card-meta" style={{ fontSize: 11, marginBottom: 3 }}>
                      Segundos personalizados (10–600)
                    </label>
                    <div style={{ display: "flex", gap: 6 }}>
                      <input
                        type="number"
                        min="10"
                        max="600"
                        value={customDurationInput}
                        onChange={(e) => setCustomDurationInput(e.target.value)}
                        className="sl-input"
                        style={{ padding: "6px 9px", fontSize: 12 }}
                      />
                      <button
                        type="button"
                        onClick={() => applyLotDuration(customDurationInput)}
                        className="sl-btn sl-btn-dark"
                        style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                      >
                        Aplicar
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="sl-card-meta" style={{ fontSize: 11, marginBottom: 3 }}>
                      Incremento mínimo ({country.currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={customStepLocal}
                      onChange={(e) => setCustomStepLocal(e.target.value)}
                      placeholder="Automático"
                      className="sl-input"
                      style={{ padding: "6px 9px", fontSize: 12 }}
                    />
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    fontSize: 12,
                  }}
                >
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={antiSnipingEnabled}
                      onChange={(e) => setAntiSnipingEnabled(e.target.checked)}
                    />
                    <span>
                      {antiSnipingEnabled
                        ? "Anti-sniping activo"
                        : "Muerte súbita (sin extensión)"}
                    </span>
                  </label>

                  {antiSnipingEnabled && (
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <span style={{ fontSize: 11, color: "var(--muted)" }}>Extiende:</span>
                      {ANTISNIPE_OPTIONS.map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setAntiSnipingAddSec(sec)}
                          className={`sl-cat-btn ${
                            antiSnipingAddSec === sec ? "is-active" : ""
                          }`}
                          style={{ padding: "2px 7px", fontSize: 11 }}
                        >
                          +{sec}s
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <button
                    type="button"
                    disabled={lotState === "SOLD_OUT" || isPausedByAdmin}
                    onClick={() => setTimerPaused((p) => !p)}
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    {timerPaused ? <Play size={13} /> : <Pause size={13} />}
                    {timerPaused ? "Iniciar reloj" : "Pausar reloj"}
                  </button>
                  <button
                    type="button"
                    disabled={isPausedByAdmin}
                    onClick={() => handleAddSeconds(10)}
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <Plus size={12} /> 10s
                  </button>
                  <button
                    type="button"
                    disabled={isPausedByAdmin}
                    onClick={() => handleAddSeconds(30)}
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <Plus size={12} /> 30s
                  </button>
                  <button
                    type="button"
                    disabled={isPausedByAdmin}
                    onClick={handleReopenLot}
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <RotateCcw size={12} /> Reiniciar
                  </button>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 12,
                    fontSize: 11.5,
                    color: "#334155",
                  }}
                >
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={manualStartMode}
                      onChange={(e) => setManualStartMode(e.target.checked)}
                    />
                    Iniciar reloj manualmente
                  </label>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={autoAdvance}
                      onChange={(e) => setAutoAdvance(e.target.checked)}
                    />
                    Avanzar automáticamente
                  </label>
                </div>
              </div>

              {/* 3. ASISTENTE IA RÁPIDO EN VIVO */}
              <div
                className="sl-stack"
                style={{
                  gap: 6,
                  paddingTop: 10,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <strong style={{ fontSize: 12.5 }}>
                  3. Inteligencia Artificial en vivo (Vendedor / Comprador)
                </strong>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  <button
                    type="button"
                    disabled={aiTipLoading}
                    onClick={() => handleQuickLiveAiAnalytics("SELLER")}
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <Bot size={13} />
                    IA Vendedor
                  </button>
                  <button
                    type="button"
                    disabled={aiTipLoading}
                    onClick={() => handleQuickLiveAiAnalytics("BUYER")}
                    className="sl-btn sl-btn-light"
                    style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                  >
                    <Sparkles size={13} />
                    IA Comprador
                  </button>
                  {onOpenAnalytics && (
                    <button
                      type="button"
                      onClick={onOpenAnalytics}
                      className="sl-btn sl-btn-dark"
                      style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
                    >
                      <BarChart3 size={13} />
                      Panel Analítica IA
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* MÉTRICAS Y LIQUIDACIÓN */}
          <div className="sl-grid-3" style={{ gap: 8, textAlign: "center" }}>
            <div
              style={{
                padding: "8px 6px",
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
                padding: "8px 6px",
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 13 }}>{formatClock(configuredDurationSec)}</strong>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>Tiempo lote</div>
            </div>
            <div
              style={{
                padding: "8px 6px",
                borderRadius: 12,
                background: "var(--surface-soft)",
                border: "1px solid var(--line)",
              }}
            >
              <strong style={{ fontSize: 13 }}>
                {isRecordingProof ? "REC ●" : "SHA-256"}
              </strong>
              <div style={{ fontSize: 11, color: "var(--muted)" }}>
                {isRecordingProof ? "Grabando clip" : "Clip auditado"}
              </div>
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

          <button
            type="button"
            disabled={settling || isPausedByAdmin}
            onClick={handleSettleNow}
            className="sl-btn sl-btn-primary"
            style={{ width: "100%" }}
          >
            <Gavel size={14} />
            {settling
              ? "Guardando prueba SHA-256 y liquidando..."
              : "Cerrar y liquidar ganador ahora"}
          </button>
        </div>

        {/* COLA DEL SHOW */}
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
            style={{ gap: 6, maxHeight: 260, overflowY: "auto", paddingRight: 2 }}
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

      {/* COLUMNA DERECHA: ESCENARIO VERTICAL TIPO TIKTOK LIVE */}
      <div
        style={{
          position: "relative",
          borderRadius: 24,
          overflow: "hidden",
          background: "#020617",
          color: "#ffffff",
          border: "1px solid #1e293b",
          boxShadow: "var(--shadow-md)",
          minHeight: 700,
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
        }}
      >
        {/* VIDEO EN VIVO / STREAM EXTERNO / PORTADA */}
        {isBroadcasting && streamMode === "CAMERA" ? (
          <video
            ref={liveVideoRef}
            autoPlay
            playsInline
            muted
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        ) : streamMode === "EXTERNAL" && activeExternalStream ? (
          activeExternalStream.kind === "video" ? (
            <video
              src={activeExternalStream.src}
              autoPlay
              playsInline
              controls
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
              }}
            />
          ) : (
            <iframe
              src={activeExternalStream.src}
              title="Transmisión en vivo SubastaLatam"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
              allowFullScreen
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                border: 0,
              }}
            />
          )
        ) : (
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
        )}

        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background:
              "linear-gradient(180deg, rgba(2,6,23,0.72) 0%, rgba(2,6,23,0.12) 38%, rgba(2,6,23,0.92) 100%)",
          }}
        />

        {/* REACCIONES FLOTANTES ANIMADAS (ESTILO TIKTOK LIVE) */}
        <div
          style={{
            position: "absolute",
            right: 14,
            bottom: 215,
            width: 72,
            height: 220,
            pointerEvents: "none",
            zIndex: 4,
            overflow: "hidden",
          }}
        >
          {floatingReactions.map((r) => (
            <span
              key={r.id}
              className="sl-float-bubble"
              style={{ right: r.rightOffset }}
            >
              {r.emoji}
            </span>
          ))}
        </div>

        {/* BARRA SUPERIOR */}
        <div
          style={{
            position: "relative",
            zIndex: 3,
            padding: 16,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="sl-badge sl-badge-live">
              {isBroadcasting || activeExternalStream
                ? `EN VIVO · ${country.code}`
                : `SALA LIVE · ${country.code}`}
            </span>
            <span className="sl-badge">
              <Eye size={12} /> {Math.max(1, chatMessages.length + liveBidsCount)} activos
            </span>
            <span className="sl-badge">❤️ {reactionCount}</span>
            {isRecordingProof && (
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "rgba(225, 29, 72, 0.3)",
                  border: "1px solid rgba(251, 113, 133, 0.6)",
                  color: "#fecdd3",
                  fontSize: 11,
                  fontWeight: 800,
                }}
              >
                ● REC SHA-256
              </span>
            )}
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <button
              type="button"
              onClick={handleShareWhatsApp}
              className="sl-btn sl-btn-ghost-white"
              style={{ minHeight: 32, padding: "5px 10px", fontSize: 11.5 }}
              title="Compartir Live por WhatsApp"
            >
              <Share2 size={13} />
              Compartir
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              aria-label={soundEnabled ? "Silenciar alertas" : "Activar alertas"}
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

        {/* CAPA CENTRAL: BANNER, PINNED, DRAWERS Y CHAT TIPO TIKTOK */}
        <div
          style={{
            position: "relative",
            zIndex: 3,
            padding: "0 16px",
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "flex-end",
            gap: 8,
            pointerEvents: "none",
          }}
        >
          {pinnedMessage && (
            <div
              style={{
                pointerEvents: "auto",
                padding: "7px 11px",
                borderRadius: 12,
                background: "rgba(29, 78, 216, 0.82)",
                border: "1px solid rgba(147, 197, 253, 0.55)",
                fontSize: 11.5,
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                maxWidth: 460,
              }}
            >
              <span>
                <Pin size={12} style={{ display: "inline", marginRight: 5 }} />
                <strong>{pinnedMessage.user}:</strong> {pinnedMessage.text}
              </span>
              <button
                type="button"
                onClick={() => setPinnedMessage(null)}
                style={{
                  background: "transparent",
                  border: 0,
                  color: "#dbeafe",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                ✕
              </button>
            </div>
          )}

          {bannerNotice && (
            <div
              style={{
                pointerEvents: "auto",
                padding: "7px 12px",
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
                pointerEvents: "auto",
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
                pointerEvents: "auto",
                padding: 12,
                borderRadius: 14,
                background: "rgba(15, 23, 42, 0.92)",
                border: "1px solid rgba(52, 211, 153, 0.35)",
                maxWidth: 460,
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
                <strong>
                  {effectiveProofStatus || "Activa cámara para grabar prueba en vivo"}
                </strong>
              </div>
              {lastProofSha && (
                <div style={{ color: "#93c5fd", fontSize: 11 }}>
                  Último SHA-256: <code>{lastProofSha.slice(0, 22)}...</code>
                </div>
              )}
              <div style={{ color: "#94a3b8", fontSize: 11 }}>
                Jurisdicción {legalCfg.countryName} ({legalCfg.taxLabel}{" "}
                {legalCfg.taxRatePercent}%) · Retención hasta DELIVERED.
              </div>
            </div>
          )}

          {drawerTab === "ai" && (liveAiTip || aiTipLoading) && (
            <div
              style={{
                pointerEvents: "auto",
                padding: 12,
                borderRadius: 14,
                background: "rgba(15, 23, 42, 0.94)",
                border: "1px solid rgba(147, 197, 253, 0.45)",
                maxWidth: 460,
                fontSize: 12,
                display: "flex",
                flexDirection: "column",
                gap: 6,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <strong style={{ color: "#93c5fd", display: "inline-flex", gap: 6, alignItems: "center" }}>
                  <Bot size={14} /> Analítica IA en vivo
                </strong>
                <button
                  type="button"
                  onClick={() => setDrawerTab("items")}
                  style={{ background: "transparent", border: 0, color: "#cbd5e1", cursor: "pointer", fontSize: 11 }}
                >
                  Cerrar
                </button>
              </div>
              <div style={{ color: "#e2e8f0", lineHeight: 1.45 }}>
                {aiTipLoading ? "Analizando pujas y margen con IA..." : liveAiTip}
              </div>
            </div>
          )}

          {captionsEnabled && (
            <div
              style={{
                padding: "7px 11px",
                borderRadius: 12,
                background: "rgba(2, 6, 23, 0.65)",
                border: "1px solid rgba(255,255,255,0.12)",
                fontSize: 11.5,
                color: "#fef3c7",
                maxWidth: 520,
              }}
            >
              Subtítulos: <strong>{selectedItem.title}</strong> · Reloj{" "}
              <strong>{formatClock(configuredDurationSec)}</strong> ·{" "}
              {antiSnipingEnabled
                ? `Anti-sniping +${antiSnipingAddSec}s`
                : "Muerte súbita"}
            </div>
          )}

          {/* CHAT FLOTANTE TIPO TIKTOK LIVE + BARRA LATERAL DE REACCIONES */}
          <div
            style={{
              pointerEvents: "auto",
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div className="sl-tiktok-chat" style={{ flex: 1, maxWidth: "82%" }}>
              {chatMessages.slice(-10).map((m, idx) => {
                const isAiMsg = m.role === "AI_SELLER" || m.badge === "IA Vendedor";
                const isHostMsg = m.role === "HOST";
                return (
                  <div
                    key={`${m.user}-${idx}`}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 14,
                      background: isAiMsg
                        ? "rgba(29, 78, 216, 0.62)"
                        : "rgba(2, 6, 23, 0.54)",
                      backdropFilter: "blur(6px)",
                      border: isAiMsg
                        ? "1px solid rgba(147, 197, 253, 0.45)"
                        : "1px solid rgba(255,255,255,0.1)",
                      fontSize: 12,
                      width: "fit-content",
                      maxWidth: "100%",
                      display: "flex",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: 6,
                    }}
                  >
                    {(m.badge || isHostMsg) && (
                      <span
                        style={{
                          padding: "1px 6px",
                          borderRadius: 999,
                          fontSize: 10,
                          fontWeight: 800,
                          background: isAiMsg ? "#38bdf8" : "#f43f5e",
                          color: "#0f172a",
                        }}
                      >
                        {m.badge || "HOST"}
                      </span>
                    )}
                    <strong style={{ color: isAiMsg ? "#bae6fd" : "#6ee7b7" }}>
                      {m.user}:
                    </strong>
                    <span style={{ color: "#f8fafc" }}>{m.text}</span>

                    {!isAiMsg && (
                      <span style={{ display: "inline-flex", gap: 4, marginLeft: 2 }}>
                        <button
                          type="button"
                          disabled={aiReplyLoadingIdx === idx}
                          onClick={() => handleAiReplyToChat(m, idx)}
                          title="Responder consulta con IA"
                          style={{
                            background: "rgba(255,255,255,0.14)",
                            border: 0,
                            borderRadius: 999,
                            color: "#bae6fd",
                            fontSize: 10,
                            fontWeight: 700,
                            padding: "2px 6px",
                            cursor: "pointer",
                          }}
                        >
                          {aiReplyLoadingIdx === idx ? "..." : "IA"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPinnedMessage(m)}
                          title="Fijar consulta en pantalla"
                          style={{
                            background: "rgba(255,255,255,0.12)",
                            border: 0,
                            borderRadius: 999,
                            color: "#e2e8f0",
                            fontSize: 10,
                            padding: "2px 5px",
                            cursor: "pointer",
                          }}
                        >
                          📌
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            {/* BARRA VERTICAL DE REACCIONES + ACCESOS RÁPIDOS (ESTILO TIKTOK) */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 7,
                flexShrink: 0,
              }}
            >
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => triggerReaction(emoji)}
                  aria-label={`Enviar reacción ${emoji}`}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 999,
                    border: "1px solid rgba(255,255,255,0.2)",
                    background: "rgba(2, 6, 23, 0.62)",
                    fontSize: 17,
                    cursor: "pointer",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  setDrawerTab(drawerTab === "proof" ? "items" : "proof")
                }
                title="Estado de prueba SHA-256"
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 999,
                  border: "1px solid rgba(52, 211, 153, 0.45)",
                  background: "rgba(2, 6, 23, 0.72)",
                  color: "#6ee7b7",
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <FileCheck2 size={16} />
              </button>
            </div>
          </div>

          {/* CONSULTAS RÁPIDAS DE UN TOCA SOBRE EL LIVE */}
          <div
            style={{
              pointerEvents: "auto",
              display: "flex",
              gap: 6,
              overflowX: "auto",
              paddingBottom: 2,
              scrollbarWidth: "none",
            }}
          >
            {QUICK_LIVE_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onSendChat?.(q, { role: "VIEWER", badge: "Consulta" })}
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  border: "1px solid rgba(255,255,255,0.2)",
                  background: "rgba(2, 6, 23, 0.58)",
                  color: "#e2e8f0",
                  fontSize: 11,
                  fontWeight: 700,
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                }}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        {/* PANEL INFERIOR ANCLADO */}
        <div
          style={{
            position: "relative",
            zIndex: 3,
            marginTop: 8,
            background: "rgba(2, 6, 23, 0.94)",
            borderTop: "1px solid rgba(255,255,255,0.12)",
          }}
        >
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

          <div className="sl-stack" style={{ padding: 14, gap: 10 }}>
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
                        : timerPaused
                        ? "rgba(245, 158, 11, 0.25)"
                        : secondsLeft <= 5
                        ? "#e11d48"
                        : "rgba(16, 185, 129, 0.2)",
                    color:
                      lotState === "SOLD_OUT"
                        ? "#cbd5e1"
                        : timerPaused
                        ? "#fde68a"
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
                      <Clock size={14} /> {formatClock(secondsLeft)}
                      {timerPaused ? " (Pausa)" : ""}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="sl-grid-2" style={{ gap: 10 }}>
              <form onSubmit={handleMaxBidSubmit} style={{ display: "flex", gap: 8 }}>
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
                placeholder="Escribe una consulta o comentario en el Live..."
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
