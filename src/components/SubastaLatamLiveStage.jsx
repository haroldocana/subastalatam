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
  Video,
  VideoOff,
  Mic,
  MicOff,
  Heart,
  Send,
  Globe,
  ThumbsUp,
  ThumbsDown,
  Ban,
  ExternalLink,
  Plus,
  Play,
  Pause,
  Crown,
  Printer,
  Users,
  BarChart3,
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";
import { enqueueProofClip } from "../utils/proofQueue";
import { uploadProofClipWithRetry } from "../utils/uploadProofClip";

const GESTURE_ICONS = [
  { id: "heart", emoji: "❤️", label: "Corazón" },
  { id: "fire", emoji: "🔥", label: "Fuego" },
  { id: "crown", emoji: "👑", label: "Corona" },
  { id: "clap", emoji: "👏", label: "Aplauso" },
  { id: "gem", emoji: "💎", label: "Joya" },
  { id: "rocket", emoji: "🚀", label: "Sube" },
];

const TIMER_PRESETS = [15, 30, 45, 60, 90];

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildEmbedUrl(raw) {
  const url = String(raw || "").trim();
  if (!url) return "";
  try {
    const u = new URL(url);
    if (u.hostname.includes("youtube.com") && u.searchParams.get("v")) {
      return `https://www.youtube.com/embed/${u.searchParams.get("v")}?autoplay=1&mute=0`;
    }
    if (u.hostname === "youtu.be" && u.pathname.length > 1) {
      return `https://www.youtube.com/embed/${u.pathname.slice(1)}?autoplay=1&mute=0`;
    }
    return url;
  } catch {
    return "";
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
  apiUrl = "",
  onOpenAnalytics,
  onInspectItemInMarketplace,
}) {
  const isHostCapable = useMemo(() => {
    const role = String(currentUser?.role_type || "").toUpperCase();
    return Boolean(
      role === "ADMIN" ||
        currentUser?.can_broadcast_live ||
        currentUser?.can_sell
    );
  }, [currentUser]);

  // Múltiples salas Live activas (máximo 1 por usuario en BD)
  const [activeSessions, setActiveSessions] = useState([]);
  const [currentSession, setCurrentSession] = useState(null);
  const [myLiveSession, setMyLiveSession] = useState(null);
  const [liveTitleInput, setLiveTitleInput] = useState(
    country?.eventTitle || "Subasta En Vivo SubastaLatam"
  );
  const [streamBannerText, setStreamBannerText] = useState(
    "+ envío · Envío combinado disponible"
  );
  const [streamEmbedInput, setStreamEmbedInput] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [sessionBusy, setSessionBusy] = useState(false);

  // Acceso del comprador (bloqueado por vendedor o sancionado por >2 unpaid)
  const [accessCheck, setAccessCheck] = useState({
    allowed: true,
    blockedBySeller: false,
    isSanctionedUnpaid: false,
    unpaidStrikes: 0,
    reason: "",
  });

  // Cámara, micrófono y grabación de prueba probatoria SHA-256
  const videoPreviewRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const recordStartTimeRef = useRef(0);
  const [cameraActive, setCameraActive] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [recordingProof, setRecordingProof] = useState(false);
  const [localProofMsg, setLocalProofMsg] = useState("");

  // Reloj dinámico configurable en tiempo real
  const [defaultDuration, setDefaultDuration] = useState(30);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [timerRunning, setTimerRunning] = useState(true);
  const [antiSniping, setAntiSniping] = useState(true);
  const [lotState, setLotState] = useState("LIVE");
  const [leaderLabel, setLeaderLabel] = useState("Esperando primera puja");
  const [winnerCelebration, setWinnerCelebration] = useState(null);
  const [settling, setSettling] = useState(false);
  const [bannerNotice, setBannerNotice] = useState("");

  // Habilitar producto en vivo por ID + precio inicial
  const [quickPinId, setQuickPinId] = useState("");
  const [quickStartPriceLocal, setQuickStartPriceLocal] = useState("");
  const [quickShippingLocal, setQuickShippingLocal] = useState("");
  const [quickPromoMsg, setQuickPromoMsg] = useState("+ envío combinado");

  // Chat estilo TikTok + traducción EN <-> ES + corazones/gestos flotantes
  const [chatInput, setChatInput] = useState("");
  const [maxBidLocal, setMaxBidLocal] = useState("");
  const [translateTarget, setTranslateTarget] = useState("OFF");
  const [translatedById, setTranslatedById] = useState({});
  const [translatingId, setTranslatingId] = useState("");
  const [aiReplyLoading, setAiReplyLoading] = useState(false);
  const [floatingIcons, setFloatingIcons] = useState([]);
  const [likesCount, setLikesCount] = useState(24);

  // Panel lateral: items | feedback | security
  const [drawerTab, setDrawerTab] = useState("items");

  // Feedback positivo/negativo del vendedor
  const [sellerFeedback, setSellerFeedback] = useState({
    summary: { positive: 18, neutral: 1, negative: 0, total: 19, positiveRate: 94.7, avgRating: 4.9 },
    feedback: [],
  });
  const [fbSentiment, setFbSentiment] = useState("POSITIVE");
  const [fbComment, setFbComment] = useState("");
  const [fbNotice, setFbNotice] = useState("");

  // Control Unpaid (>2 impagos = sanción) y Bloqueo de compradores
  const [blockedBuyers, setBlockedBuyers] = useState([]);
  const [targetBuyerEmail, setTargetBuyerEmail] = useState("");
  const [targetBuyerReason, setTargetBuyerReason] = useState("");
  const [moderationMsg, setModerationMsg] = useState("");

  const activeSellerId =
    currentSession?.host_user_id ||
    selectedItem?.sellerUserId ||
    currentUser?.id ||
    1;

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
  const baseShipUsd = Number(selectedItem?.shippingUsd || 8);

  async function loadActiveSessions() {
    if (!apiUrl) return;
    try {
      const res = await fetch(`${apiUrl}/api/live/sessions/active`);
      if (!res.ok) return;
      const data = await res.json();
      const list = data.sessions || [];
      setActiveSessions(list);
      const mine = currentUser?.id
        ? list.find((s) => Number(s.host_user_id) === Number(currentUser.id))
        : null;
      setMyLiveSession(mine || null);
      if (!currentSession && list.length > 0) {
        setCurrentSession(list[0]);
        if (list[0].stream_banner_text) setStreamBannerText(list[0].stream_banner_text);
        if (list[0].likes_count) setLikesCount(list[0].likes_count);
      }
    } catch {
      // Mantiene estado local
    }
  }

  async function loadSellerFeedback(sellerId) {
    if (!apiUrl || !sellerId) return;
    try {
      const res = await fetch(`${apiUrl}/api/sellers/${sellerId}/feedback`);
      if (!res.ok) return;
      const data = await res.json();
      if (data.summary) setSellerFeedback(data);
    } catch {
      // Mantiene respaldo visual
    }
  }

  async function loadBlockedBuyers() {
    if (!apiUrl || !isHostCapable) return;
    try {
      const res = await fetch(`${apiUrl}/api/sellers/blocked-buyers`);
      if (!res.ok) return;
      const data = await res.json();
      setBlockedBuyers(data.blockedBuyers || []);
    } catch {
      // Ignora si no hay sesión
    }
  }

  async function checkBuyerLiveAccess(sellerId) {
    if (!apiUrl || !currentUser?.id || !sellerId) return;
    try {
      const res = await fetch(`${apiUrl}/api/live/check-access/${sellerId}`);
      if (!res.ok) return;
      const data = await res.json();
      setAccessCheck(data);
    } catch {
      // Ignora en modo offline
    }
  }

  useEffect(() => {
    loadActiveSessions();
    loadBlockedBuyers();
  }, [apiUrl, currentUser?.id]);

  useEffect(() => {
    if (activeSellerId) {
      loadSellerFeedback(activeSellerId);
      checkBuyerLiveAccess(activeSellerId);
    }
  }, [activeSellerId, apiUrl, currentUser?.id]);

  useEffect(() => {
    return () => {
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    if (!selectedItem) return;
    setQuickPinId(String(selectedItem.dbId || selectedItem.id));
    setQuickStartPriceLocal(
      String(Number((selectedItem.basePriceUsd * (country?.rate || 1)).toFixed(2)))
    );
    setQuickShippingLocal(
      String(Number(((selectedItem.shippingUsd || 0) * (country?.rate || 1)).toFixed(2)))
    );
    if (selectedItem.promoLabel) setQuickPromoMsg(selectedItem.promoLabel);
    setLotState("LIVE");
    setWinnerCelebration(null);
    setSecondsLeft(defaultDuration);
  }, [selectedItem?.id]);

  useEffect(() => {
    if (!timerRunning || lotState !== "LIVE") return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning, lotState]);

  async function triggerGesture(gesture) {
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const leftPct = 15 + Math.floor(Math.random() * 70);
    setFloatingIcons((prev) => [...prev.slice(-14), { key, emoji: gesture.emoji, leftPct }]);
    setLikesCount((c) => c + 1);
    setTimeout(() => {
      setFloatingIcons((prev) => prev.filter((f) => f.key !== key));
    }, 2400);

    if (apiUrl && currentSession?.id) {
      fetch(`${apiUrl}/api/live/sessions/${currentSession.id}/react`, {
        method: "POST",
      }).catch(() => {});
    }
  }

  async function toggleCameraStream() {
    if (cameraActive) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
      setCameraActive(false);
      setRecordingProof(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      mediaStreamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
      }
      setCameraActive(true);
      setMicEnabled(true);

      if (typeof MediaRecorder !== "undefined") {
        recordedChunksRef.current = [];
        recordStartTimeRef.current = Date.now();
        const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8,opus")
          ? "video/webm;codecs=vp8,opus"
          : "video/webm";
        const recorder = new MediaRecorder(stream, { mimeType });
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
          }
        };
        recorder.start(2000);
        mediaRecorderRef.current = recorder;
        setRecordingProof(true);
        setLocalProofMsg("Grabando audio + video probatorio SHA-256...");
      }
    } catch (err) {
      setSessionError(
        `No se pudo activar cámara/micrófono (${err.message}). Verifica permisos del navegador o usa un enlace de stream embebido.`
      );
    }
  }

  function toggleMic() {
    if (!mediaStreamRef.current) {
      setMicEnabled((v) => !v);
      return;
    }
    const next = !micEnabled;
    mediaStreamRef.current.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  }

  async function captureAndUploadProofClip(winningBidUsd) {
    if (!recordedChunksRef.current.length || !selectedItem?.dbId) return null;
    try {
      const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
      if (blob.size < 1000) return null;
      const wonOffsetSeconds = Math.max(
        0,
        Math.floor((Date.now() - recordStartTimeRef.current) / 1000) - 3
      );
      setLocalProofMsg("Subiendo video probatorio SHA-256 a Wasabi...");
      const payload = {
        blob,
        listingId: selectedItem.dbId,
        winnerId: currentUser?.id || 1,
        winningBidAmount: Number((winningBidUsd * (country?.rate || 1)).toFixed(2)),
        currency: country?.currency || "USD",
        liveSessionId: currentSession?.id ? `live-${currentSession.id}` : `live-${Date.now()}`,
        wonOffsetSeconds,
      };

      try {
        const res = await uploadProofClipWithRetry(payload);
        setLocalProofMsg(`Video probatorio guardado (SHA-256: ${String(res.sha256 || "").slice(0, 12)}...)`);
        return res;
      } catch {
        await enqueueProofClip(payload).catch(() => {});
        setLocalProofMsg("Sin conexión estable: video probatorio guardado en cola offline.");
        return null;
      }
    } catch {
      return null;
    }
  }

  async function handleStartMyLive() {
    setSessionError("");
    if (!apiUrl) {
      setSessionError("Configura VITE_API_URL para registrar sesiones Live simultáneas.");
      return;
    }
    setSessionBusy(true);
    try {
      const res = await fetch(`${apiUrl}/api/live/sessions/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: liveTitleInput.trim() || "Subasta En Vivo SubastaLatam",
          countryCode: country?.code || "GT",
          streamBannerText: streamBannerText.trim(),
          activeListingId: selectedItem?.dbId || null,
          streamEmbedUrl: streamEmbedInput.trim(),
          defaultTimerSeconds: defaultDuration,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSessionError(data.error || "No se pudo iniciar la transmisión Live.");
        return;
      }
      setMyLiveSession(data.session);
      setCurrentSession(data.session);
      setBannerNotice("¡Transmisión Live iniciada! Solo 1 Live activo por usuario garantizado.");
      await loadActiveSessions();
    } catch (err) {
      setSessionError(err.message);
    } finally {
      setSessionBusy(false);
    }
  }

  async function handleEndMyLive() {
    if (!apiUrl || !myLiveSession?.id) return;
    setSessionBusy(true);
    setSessionError("");
    try {
      const res = await fetch(`${apiUrl}/api/live/sessions/${myLiveSession.id}/end`, {
        method: "POST",
      });
      if (res.ok) {
        setMyLiveSession(null);
        setBannerNotice("Transmisión Live finalizada correctamente.");
        await loadActiveSessions();
      }
    } catch (err) {
      setSessionError(err.message);
    } finally {
      setSessionBusy(false);
    }
  }

  async function handleEnableProductOnLive(e) {
    e.preventDefault();
    setBannerNotice("");
    const target = listings.find(
      (l) =>
        String(l.dbId || "") === quickPinId.trim() ||
        String(l.id) === quickPinId.trim() ||
        String(l.itemCode || "").toLowerCase() === quickPinId.trim().toLowerCase()
    );
    const chosen = target || selectedItem;
    if (!chosen) return;

    onSelectItem?.(chosen.id);
    const startLocal = parseFloat(quickStartPriceLocal);
    const shipLocal = parseFloat(quickShippingLocal);
    const rate = country?.rate || 1;

    if (Number.isFinite(startLocal) && startLocal > 0) {
      onQuickBidUsd?.(chosen, Number((startLocal / rate).toFixed(2)));
    }
    if (quickPromoMsg.trim()) {
      setStreamBannerText(quickPromoMsg.trim());
    }
    setSecondsLeft(defaultDuration);
    setLotState("LIVE");
    setTimerRunning(true);
    setWinnerCelebration(null);

    if (apiUrl && chosen.dbId) {
      try {
        await fetch(`${apiUrl}/api/listings/${chosen.dbId}/live-config`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            startingBid: Number.isFinite(startLocal) ? startLocal : undefined,
            shippingAmount: Number.isFinite(shipLocal) ? shipLocal : undefined,
            promoLabel: quickPromoMsg.trim(),
          }),
        });
      } catch {
        // Continúa actualización visual
      }
    }

    if (apiUrl && myLiveSession?.id) {
      try {
        await fetch(`${apiUrl}/api/live/sessions/${myLiveSession.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            activeListingId: chosen.dbId || null,
            streamBannerText: quickPromoMsg.trim(),
            defaultTimerSeconds: defaultDuration,
          }),
        });
      } catch {
        // Ignora error de red menor
      }
    }

    setBannerNotice(
      `Producto "${chosen.title}" habilitado al aire (${quickPromoMsg.trim() || "+ envío"}). Reloj reiniciado a ${defaultDuration}s.`
    );
  }

  function handleAddTime(extraSec) {
    setSecondsLeft((prev) => Math.min(300, prev + extraSec));
    setTimerRunning(true);
    setLotState("LIVE");
    setBannerNotice(`+${extraSec}s agregados al reloj en tiempo real para incitar pujas.`);
  }

  function handleResetTimer(newPreset = defaultDuration) {
    setDefaultDuration(newPreset);
    setSecondsLeft(newPreset);
    setTimerRunning(true);
    setLotState("LIVE");
    setWinnerCelebration(null);
    setBannerNotice(`Reloj reiniciado a ${newPreset}s.`);
  }

  function handleQuickBid() {
    if (!selectedItem) return;
    if (!accessCheck.allowed) {
      setBannerNotice(accessCheck.reason || "No tienes permiso para pujar en este Live.");
      return;
    }
    onQuickBidUsd?.(selectedItem, nextBidUsd);
    setLeaderLabel(currentUser?.name || currentUser?.email || "Tú vas ganando");
    if (antiSniping && secondsLeft <= 5 && secondsLeft > 0) {
      setSecondsLeft((s) => s + 10);
      setBannerNotice("Anti-sniping activado: +10s por puja de último segundo.");
    }
  }

  function handleSubmitMaxBid(e) {
    e.preventDefault();
    if (!selectedItem) return;
    if (!accessCheck.allowed) {
      setBannerNotice(accessCheck.reason || "No tienes permiso para pujar en este Live.");
      return;
    }
    const localNum = parseFloat(maxBidLocal);
    if (!Number.isFinite(localNum) || localNum <= 0) return;
    const usdVal = Number((localNum / (country?.rate || 1)).toFixed(2));
    if (usdVal <= currentBidUsd) {
      setBannerNotice(`Tu puja máxima debe superar ${formatCountryMoney(currentBidUsd, country)}.`);
      return;
    }
    onMaxBidUsd?.(selectedItem, usdVal, localNum.toFixed(2));
    setLeaderLabel(`${currentUser?.name || "Comprador"} (Puja máx.)`);
    setMaxBidLocal("");
    if (antiSniping && secondsLeft <= 5 && secondsLeft > 0) {
      setSecondsLeft((s) => s + 10);
    }
  }

  function printThermalPos80mm(winnerInfo) {
    const win = window.open("", "_blank", "width=360,height=620");
    if (!win) return;
    const w = winnerInfo || {
      winnerName: leaderLabel,
      itemTitle: selectedItem?.title || "Lote Live",
      itemCode: selectedItem?.itemCode || selectedItem?.id || "LIVE",
      amountFormatted: formatCountryMoney(currentBidUsd, country),
      shippingFormatted: formatCountryMoney(baseShipUsd, country),
      totalFormatted: formatCountryMoney(currentBidUsd + baseShipUsd, country),
      authCode: `AUTH-${Date.now().toString().slice(-6)}`,
      dateStr: new Date().toLocaleString("es-GT"),
    };

    win.document.write(`<!doctype html>
      <html lang="es">
        <head>
          <meta charset="utf-8" />
          <title>Ticket POS 80mm - SubastaLatam</title>
          <style>
            @page { size: 80mm auto; margin: 4mm; }
            body { width: 72mm; font-family: "Courier New", monospace; font-size: 12px; color: #000; margin: 0 auto; }
            .center { text-align: center; }
            .line { border-top: 1px dashed #000; margin: 6px 0; }
            .row { display: flex; justify-content: space-between; margin: 3px 0; }
            .big { font-size: 16px; font-weight: 900; }
          </style>
        </head>
        <body>
          <div class="center">
            <div class="big">SUBASTALATAM LIVE</div>
            <div>TICKET GANADOR / DESPACHO POS</div>
            <div>${escapeHtml(w.dateStr)}</div>
          </div>
          <div class="line"></div>
          <div><strong>GANADOR:</strong> ${escapeHtml(w.winnerName)}</div>
          <div><strong>LOTE:</strong> ${escapeHtml(w.itemCode)}</div>
          <div>${escapeHtml(w.itemTitle)}</div>
          <div class="line"></div>
          <div class="row"><span>Subasta:</span><strong>${escapeHtml(w.amountFormatted)}</strong></div>
          <div class="row"><span>Envío:</span><strong>${escapeHtml(w.shippingFormatted)}</strong></div>
          <div class="row big"><span>TOTAL:</span><span>${escapeHtml(w.totalFormatted)}</span></div>
          <div class="line"></div>
          <div><strong>PRECOBRO:</strong> Visa / MC / PayPal</div>
          <div><strong>AUTH:</strong> ${escapeHtml(w.authCode)}</div>
          <div><strong>PAÍS:</strong> ${escapeHtml(country?.name || "GT")}</div>
          <div class="line"></div>
          <div class="center">Video probatorio SHA-256 guardado en Mis Compras</div>
        </body>
      </html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 250);
  }

  async function handleDeclareAndSettleWinner(autoPrintPos = false) {
    if (!selectedItem || settling) return;
    setSettling(true);
    setTimerRunning(false);
    try {
      const proofMeta = await captureAndUploadProofClip(currentBidUsd);
      const ok = await onSettleWinner?.(selectedItem, currentBidUsd, proofMeta);
      const winnerObj = {
        winnerName:
          leaderLabel === "Esperando primera puja"
            ? currentUser?.name || currentUser?.email || "Ganador confirmado"
            : leaderLabel,
        itemTitle: selectedItem.title,
        itemCode: selectedItem.itemCode || selectedItem.id,
        amountFormatted: formatCountryMoney(currentBidUsd, country),
        shippingFormatted: formatCountryMoney(baseShipUsd, country),
        totalFormatted: formatCountryMoney(currentBidUsd + baseShipUsd, country),
        authCode: proofMeta?.sha256
          ? `SHA-${proofMeta.sha256.slice(0, 8)}`
          : `LIVE-${Date.now().toString().slice(-6)}`,
        dateStr: new Date().toLocaleString("es-GT"),
        paid: Boolean(ok),
      };

      setLotState(ok ? "WON" : "PAYMENT_FAILED");
      setWinnerCelebration(winnerObj);

      if (ok && autoPrintPos) {
        printThermalPos80mm(winnerObj);
      }
    } finally {
      setSettling(false);
    }
  }

  async function translateMessage(msg, targetLang) {
    if (!apiUrl || !msg?.text) return;
    setTranslatingId(msg.id);
    try {
      const res = await fetch(`${apiUrl}/api/ai/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: msg.text, targetLang }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.translatedText) {
        setTranslatedById((prev) => ({
          ...prev,
          [msg.id]: { lang: targetLang, text: data.translatedText },
        }));
      }
    } finally {
      setTranslatingId("");
    }
  }

  useEffect(() => {
    if (translateTarget === "OFF" || !apiUrl) return;
    const latest = chatMessages.slice(-5);
    for (const msg of latest) {
      if (!translatedById[msg.id] || translatedById[msg.id].lang !== translateTarget) {
        translateMessage(msg, translateTarget);
      }
    }
  }, [translateTarget, chatMessages.length]);

  function handleSendChatSubmit(e) {
    e.preventDefault();
    const clean = chatInput.trim();
    if (!clean) return;
    onSendChat?.({
      text: clean,
      isQuestion: clean.includes("?"),
    });
    setChatInput("");
  }

  async function handleAiSuggestReply() {
    if (!apiUrl || !selectedItem) return;
    setAiReplyLoading(true);
    try {
      const lastQuestion =
        [...chatMessages].reverse().find((m) => m.isQuestion)?.text ||
        chatMessages[chatMessages.length - 1]?.text ||
        "¿Cuánto es con envío?";
      const res = await fetch(`${apiUrl}/api/ai/assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "LIVE_SELLER_REPLY",
          payload: {
            countryCode: country?.code || "GT",
            title: selectedItem.title,
            question: lastQuestion,
            currentBidLocal: formatCountryMoney(currentBidUsd, country),
            shippingLocal: formatCountryMoney(baseShipUsd, country),
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      const reply = data?.result?.reply;
      if (reply) {
        onSendChat?.({
          user: `${currentUser?.name || "Vendedor"} (IA)`,
          role: "HOST",
          isQuestion: false,
          text: reply,
        });
      }
    } finally {
      setAiReplyLoading(false);
    }
  }

  async function handleSubmitFeedback(e) {
    e.preventDefault();
    setFbNotice("");
    if (!apiUrl || !activeSellerId) {
      setFbNotice("Inicia sesión y configura el backend para guardar feedback.");
      return;
    }
    try {
      const res = await fetch(`${apiUrl}/api/sellers/${activeSellerId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sentiment: fbSentiment,
          rating: fbSentiment === "POSITIVE" ? 5 : fbSentiment === "NEUTRAL" ? 3 : 1,
          comment: fbComment.trim(),
          listingId: selectedItem?.dbId || null,
          countryCode: country?.code || "GT",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFbNotice(data.error || "No se pudo registrar el feedback.");
        return;
      }
      setFbComment("");
      setFbNotice("Feedback registrado en la bitácora del vendedor.");
      await loadSellerFeedback(activeSellerId);
    } catch (err) {
      setFbNotice(err.message);
    }
  }

  async function handleReportUnpaidStrike() {
    setModerationMsg("");
    if (!apiUrl || !targetBuyerEmail.trim()) {
      setModerationMsg("Ingresa el correo del comprador incumplido.");
      return;
    }
    try {
      const res = await fetch(`${apiUrl}/api/live/unpaid-strike`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyerEmail: targetBuyerEmail.trim(),
          listingId: selectedItem?.dbId || null,
          amount: Number((currentBidUsd * (country?.rate || 1)).toFixed(2)),
          currencyCode: country?.currency || "USD",
          reason: targetBuyerReason.trim() || "Ganador no pagó subasta Live (unpaid)",
        }),
      });
      const data = await res.json().catch(() => ({}));
      setModerationMsg(data.message || data.error || "Strike procesado.");
    } catch (err) {
      setModerationMsg(err.message);
    }
  }

  async function handleBlockBuyer() {
    setModerationMsg("");
    if (!apiUrl || !targetBuyerEmail.trim()) {
      setModerationMsg("Ingresa el correo del comprador a bloquear.");
      return;
    }
    try {
      const res = await fetch(`${apiUrl}/api/sellers/blocked-buyers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyerEmail: targetBuyerEmail.trim(),
          reason: targetBuyerReason.trim() || "Bloqueado por vendedor desde Live",
        }),
      });
      const data = await res.json().catch(() => ({}));
      setModerationMsg(data.message || data.error || "Bloqueo actualizado.");
      setTargetBuyerEmail("");
      setTargetBuyerReason("");
      await loadBlockedBuyers();
    } catch (err) {
      setModerationMsg(err.message);
    }
  }

  async function handleUnblockBuyer(buyerUserId) {
    if (!apiUrl) return;
    await fetch(`${apiUrl}/api/sellers/blocked-buyers/${buyerUserId}`, {
      method: "DELETE",
    });
    await loadBlockedBuyers();
  }

  const embedSrc = buildEmbedUrl(
    currentSession?.stream_embed_url || streamEmbedInput
  );

  return (
    <div className="sl-stack" style={{ gap: 16 }}>
      <style>{`
        @keyframes slFloatUp {
          0% { transform: translateY(0) scale(0.8); opacity: 0.95; }
          60% { transform: translateY(-130px) scale(1.25); opacity: 0.95; }
          100% { transform: translateY(-230px) scale(1.4); opacity: 0; }
        }
        @keyframes slBalloonBounce {
          0%, 100% { transform: translateY(0px) rotate(-4deg); }
          50% { transform: translateY(-12px) rotate(4deg); }
        }
      `}</style>

      {/* Barra superior: Múltiples Lives simultáneos + Control de 1 Live por usuario */}
      <div className="sl-panel sl-stack" style={{ gap: 10 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  padding: "3px 10px",
                  borderRadius: 999,
                  background: "#e11d48",
                  color: "#fff",
                  fontWeight: 900,
                  fontSize: 11,
                }}
              >
                <Radio size={13} /> EN VIVO · {country?.flag} {country?.name}
              </span>
              <span style={{ fontSize: 12, color: "#475569", fontWeight: 700 }}>
                <Users size={13} style={{ display: "inline", marginRight: 4 }} />
                {activeSessions.length || 1} sala(s) Live activa(s) · Máx. 1 Live por usuario
              </span>
            </div>
            <h2 style={{ margin: "6px 0 0", fontSize: 19, fontWeight: 900 }}>
              {currentSession?.title || liveTitleInput}
            </h2>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                background: "#f1f5f9",
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              <Globe size={14} color="#1d4ed8" />
              <span>Traducir Live:</span>
              {["OFF", "es", "en"].map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setTranslateTarget(lang)}
                  style={{
                    border: "none",
                    borderRadius: 999,
                    padding: "2px 8px",
                    cursor: "pointer",
                    fontSize: 11,
                    fontWeight: 800,
                    background: translateTarget === lang ? "#1d4ed8" : "transparent",
                    color: translateTarget === lang ? "#fff" : "#334155",
                  }}
                >
                  {lang === "OFF" ? "Original" : lang.toUpperCase()}
                </button>
              ))}
            </div>

            {onOpenAnalytics && (
              <button type="button" className="sl-btn sl-btn-light" onClick={onOpenAnalytics}>
                <BarChart3 size={14} /> Analítica IA
              </button>
            )}

            {isHostCapable && !myLiveSession && (
              <button
                type="button"
                className="sl-btn sl-btn-live"
                onClick={handleStartMyLive}
                disabled={sessionBusy}
              >
                <Radio size={14} /> {sessionBusy ? "Iniciando..." : "Iniciar mi Live"}
              </button>
            )}
            {isHostCapable && myLiveSession && (
              <button
                type="button"
                className="sl-btn sl-btn-dark"
                onClick={handleEndMyLive}
                disabled={sessionBusy}
              >
                Finalizar mi Live #{myLiveSession.id}
              </button>
            )}
          </div>
        </div>

        {activeSessions.length > 0 && (
          <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 2 }}>
            {activeSessions.map((sess) => {
              const isSelected = currentSession?.id === sess.id;
              return (
                <button
                  key={sess.id}
                  type="button"
                  onClick={() => {
                    setCurrentSession(sess);
                    if (sess.stream_banner_text) setStreamBannerText(sess.stream_banner_text);
                    setLikesCount(sess.likes_count || 0);
                  }}
                  style={{
                    flexShrink: 0,
                    padding: "6px 12px",
                    borderRadius: 12,
                    border: isSelected ? "2px solid #e11d48" : "1px solid #cbd5e1",
                    background: isSelected ? "#fff1f2" : "#ffffff",
                    cursor: "pointer",
                    textAlign: "left",
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontWeight: 800, color: "#0f172a" }}>
                    🔴 {sess.host_name || `Vendedor #${sess.host_user_id}`} ({sess.country_code})
                  </div>
                  <div style={{ fontSize: 11, color: "#475569" }}>
                    {sess.title} · 👍 {sess.seller_positive_feedback || 0} / 👎 {sess.seller_negative_feedback || 0}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {sessionError && (
          <div style={{ padding: 10, borderRadius: 10, background: "#fef2f2", color: "#991b1b", fontSize: 12.5 }}>
            <AlertTriangle size={14} style={{ display: "inline", marginRight: 6 }} />
            {sessionError}
          </div>
        )}
        {!accessCheck.allowed && (
          <div style={{ padding: 10, borderRadius: 10, background: "#fef2f2", color: "#991b1b", fontSize: 12.5, fontWeight: 700 }}>
            <Ban size={14} style={{ display: "inline", marginRight: 6 }} />
            {accessCheck.reason}
          </div>
        )}
      </div>

      {/* Escenario principal */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))",
          gap: 16,
          alignItems: "start",
        }}
      >
        {/* COLUMNA VIDEO EN VIVO */}
        <div className="sl-panel sl-stack" style={{ padding: 0, overflow: "hidden", background: "#0f172a", color: "#fff" }}>
          <div style={{ position: "relative", minHeight: 500, background: "linear-gradient(160deg, #0f172a, #1e293b)" }}>
            {cameraActive ? (
              <video
                ref={videoPreviewRef}
                autoPlay
                playsInline
                muted={!soundEnabled}
                style={{ width: "100%", height: 500, objectFit: "cover", display: "block" }}
              />
            ) : embedSrc ? (
              <iframe
                src={embedSrc}
                title="Transmisión Live SubastaLatam"
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
                style={{ width: "100%", height: 500, border: 0, display: "block" }}
              />
            ) : (
              <img
                src={selectedItem?.image}
                alt={selectedItem?.title}
                style={{ width: "100%", height: 500, objectFit: "cover", opacity: 0.72, display: "block" }}
              />
            )}

            {/* Banner / Anuncio del vendedor en el extremo superior del stream ("+ envío", promo) */}
            {streamBannerText && (
              <div
                style={{
                  position: "absolute",
                  top: 12,
                  left: 12,
                  right: 12,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                  zIndex: 5,
                }}
              >
                <div
                  style={{
                    background: "rgba(225, 29, 72, 0.92)",
                    color: "#fff",
                    padding: "6px 12px",
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 900,
                    boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
                  }}
                >
                  📢 {streamBannerText}
                </div>

                <div
                  style={{
                    background: secondsLeft <= 5 ? "#dc2626" : "rgba(15,23,42,0.88)",
                    border: "1px solid rgba(255,255,255,0.28)",
                    padding: "6px 14px",
                    borderRadius: 999,
                    fontWeight: 900,
                    fontSize: 14,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Clock size={15} />
                  <span>00:{String(secondsLeft).padStart(2, "0")}</span>
                </div>
              </div>
            )}

            {/* Barra de reputación del vendedor + audio/cámara */}
            <div
              style={{
                position: "absolute",
                top: 56,
                left: 12,
                right: 12,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
                zIndex: 5,
              }}
            >
              <div
                style={{
                  background: "rgba(15,23,42,0.78)",
                  backdropFilter: "blur(6px)",
                  padding: "5px 10px",
                  borderRadius: 10,
                  fontSize: 11.5,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <strong>{currentSession?.host_name || country?.hostName || "subastalatam_live"}</strong>
                <span style={{ color: "#4ade80", fontWeight: 800 }}>
                  👍 {sellerFeedback.summary.positive}
                </span>
                <span style={{ color: "#f87171", fontWeight: 800 }}>
                  👎 {sellerFeedback.summary.negative}
                </span>
                <span style={{ color: "#fbbf24" }}>♥ {likesCount}</span>
              </div>

              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  title="Audio del stream"
                  style={{
                    background: "rgba(15,23,42,0.8)",
                    color: "#fff",
                    border: "1px solid rgba(255,255,255,0.22)",
                    borderRadius: 999,
                    padding: "6px 10px",
                    cursor: "pointer",
                    fontSize: 11,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  {soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  Audio
                </button>

                {isHostCapable && (
                  <>
                    <button
                      type="button"
                      onClick={toggleCameraStream}
                      style={{
                        background: cameraActive ? "#059669" : "rgba(15,23,42,0.8)",
                        color: "#fff",
                        border: "1px solid rgba(255,255,255,0.22)",
                        borderRadius: 999,
                        padding: "6px 10px",
                        cursor: "pointer",
                        fontSize: 11,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      {cameraActive ? <Video size={14} /> : <VideoOff size={14} />}
                      {cameraActive ? "Cámara ON" : "Activar cámara"}
                    </button>
                    {cameraActive && (
                      <button
                        type="button"
                        onClick={toggleMic}
                        style={{
                          background: micEnabled ? "#1d4ed8" : "#b91c1c",
                          color: "#fff",
                          border: "none",
                          borderRadius: 999,
                          padding: "6px 10px",
                          cursor: "pointer",
                          fontSize: 11,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        {micEnabled ? <Mic size={14} /> : <MicOff size={14} />}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Corazones e iconos gestuales flotantes */}
            <div style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden", zIndex: 6 }}>
              {floatingIcons.map((f) => (
                <div
                  key={f.key}
                  style={{
                    position: "absolute",
                    bottom: 85,
                    left: `${f.leftPct}%`,
                    fontSize: 28,
                    animation: "slFloatUp 2.3s ease-out forwards",
                  }}
                >
                  {f.emoji}
                </div>
              ))}
            </div>

            {/* CELEBRACIÓN WINNER / WON CON CORONAS Y GLOBOS + TICKET POS 80MM */}
            {winnerCelebration && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "rgba(15, 23, 42, 0.84)",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  textAlign: "center",
                  padding: 20,
                  zIndex: 12,
                }}
              >
                <div style={{ fontSize: 44, animation: "slBalloonBounce 1.2s infinite" }}>
                  🎈👑🎉👑🎈
                </div>
                <div
                  style={{
                    marginTop: 6,
                    fontSize: 32,
                    fontWeight: 900,
                    letterSpacing: "0.06em",
                    color: "#fbbf24",
                    textShadow: "0 4px 18px rgba(251,191,36,0.45)",
                  }}
                >
                  ¡WINNER / WON!
                </div>
                <div style={{ fontSize: 17, fontWeight: 800, marginTop: 4 }}>
                  Ganador: {winnerCelebration.winnerName}
                </div>
                <div style={{ fontSize: 13, color: "#cbd5e1", marginTop: 4 }}>
                  {winnerCelebration.itemTitle} · {winnerCelebration.totalFormatted}
                </div>
                <div
                  style={{
                    marginTop: 8,
                    padding: "4px 12px",
                    borderRadius: 999,
                    background: winnerCelebration.paid ? "#065f46" : "#991b1b",
                    fontSize: 12,
                    fontWeight: 800,
                  }}
                >
                  {winnerCelebration.paid
                    ? `Precobro aprobado (${winnerCelebration.authCode}) · Visa/MC/PayPal`
                    : "Precobro pendiente — el ganador puede completar con PayPal"}
                </div>

                <div style={{ display: "flex", gap: 8, marginTop: 14, flexWrap: "wrap", justifyContent: "center" }}>
                  <button
                    type="button"
                    className="sl-btn sl-btn-accent"
                    onClick={() => printThermalPos80mm(winnerCelebration)}
                  >
                    <Printer size={14} /> Imprimir Ticket POS 80mm
                  </button>
                  {!winnerCelebration.paid && onCheckoutRetry && (
                    <button
                      type="button"
                      className="sl-btn sl-btn-primary"
                      onClick={() => onCheckoutRetry(selectedItem, currentBidUsd + baseShipUsd)}
                    >
                      Pagar con PayPal ahora
                    </button>
                  )}
                  <button
                    type="button"
                    className="sl-btn sl-btn-light"
                    onClick={() => setWinnerCelebration(null)}
                  >
                    Continuar transmisión
                  </button>
                </div>
              </div>
            )}

            {/* Chat estilo TikTok superpuesto */}
            <div
              style={{
                position: "absolute",
                bottom: 92,
                left: 12,
                right: 12,
                maxHeight: 165,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 6,
                zIndex: 7,
              }}
            >
              {chatMessages.slice(-8).map((msg) => {
                const tr = translatedById[msg.id];
                return (
                  <div
                    key={msg.id}
                    style={{
                      background: "rgba(15, 23, 42, 0.74)",
                      backdropFilter: "blur(6px)",
                      padding: "6px 10px",
                      borderRadius: 10,
                      fontSize: 12,
                      maxWidth: "92%",
                      borderLeft: msg.isQuestion ? "3px solid #fbbf24" : "3px solid #38bdf8",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                      <span>
                        <strong style={{ color: msg.role === "HOST" ? "#fbbf24" : "#38bdf8" }}>
                          {msg.user}
                        </strong>
                        {msg.isQuestion && (
                          <span style={{ marginLeft: 5, fontSize: 10, color: "#fbbf24", fontWeight: 800 }}>
                            PREGUNTA
                          </span>
                        )}
                      </span>
                      {apiUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            translateMessage(
                              msg,
                              tr?.lang === "en" ? "es" : "en"
                            )
                          }
                          disabled={translatingId === msg.id}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "#93c5fd",
                            fontSize: 10,
                            cursor: "pointer",
                            fontWeight: 700,
                          }}
                        >
                          {translatingId === msg.id ? "..." : "EN/ES"}
                        </button>
                      )}
                    </div>
                    <div style={{ color: "#f8fafc", marginTop: 2 }}>{msg.text}</div>
                    {tr && (
                      <div style={{ color: "#a7f3d0", fontSize: 11, marginTop: 2, fontStyle: "italic" }}>
                        [{tr.lang.toUpperCase()}] {tr.text}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Tarjeta del producto fijado en pantalla + consultar en Marketplace */}
            {selectedItem && (
              <div
                style={{
                  position: "absolute",
                  bottom: 10,
                  left: 12,
                  right: 12,
                  background: "rgba(255,255,255,0.96)",
                  color: "#0f172a",
                  borderRadius: 12,
                  padding: "8px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  zIndex: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, fontWeight: 800, color: "#1d4ed8" }}>
                    LOTE EN PANTALLA · ID #{selectedItem.dbId || selectedItem.id} · {selectedItem.category}
                  </div>
                  <div style={{ fontWeight: 900, fontSize: 13.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {selectedItem.title}
                  </div>
                  <div style={{ fontSize: 11, color: "#475569" }}>
                    Líder: <strong>{leaderLabel}</strong> · Envío: {formatCountryMoney(baseShipUsd, country)}
                  </div>
                </div>

                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontSize: 17, fontWeight: 900, color: "#e11d48" }}>
                    {formatCountryMoney(currentBidUsd, country)}
                  </div>
                  {onInspectItemInMarketplace && (
                    <button
                      type="button"
                      onClick={() => onInspectItemInMarketplace(selectedItem.id)}
                      style={{
                        border: "none",
                        background: "#eff6ff",
                        color: "#1d4ed8",
                        borderRadius: 999,
                        padding: "3px 8px",
                        fontSize: 10.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <ExternalLink size={11} /> Ver en Marketplace
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Barra inferior del video: Gestos + Chat + Puja rápida */}
          <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 10, background: "#0b1220" }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {GESTURE_ICONS.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => triggerGesture(g)}
                    title={g.label}
                    style={{
                      background: "rgba(255,255,255,0.1)",
                      color: "#fff",
                      border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: 999,
                      padding: "4px 10px",
                      fontSize: 13,
                      cursor: "pointer",
                    }}
                  >
                    {g.emoji}
                  </button>
                ))}
              </div>
              {isHostCapable && (
                <button
                  type="button"
                  className="sl-btn sl-btn-light"
                  style={{ padding: "5px 10px", fontSize: 11 }}
                  onClick={handleAiSuggestReply}
                  disabled={aiReplyLoading}
                >
                  <Sparkles size={13} /> {aiReplyLoading ? "IA..." : "Responder chat con IA"}
                </button>
              )}
            </div>

            <form onSubmit={handleSendChatSubmit} style={{ display: "flex", gap: 8 }}>
              <input
                type="text"
                className="sl-input"
                style={{ background: "#1e293b", color: "#fff", borderColor: "#334155" }}
                placeholder="Pregunta al vendedor o conversa en el Live (usa ? para resaltar)..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
              />
              <button type="submit" className="sl-btn sl-btn-primary">
                <Send size={14} /> Enviar
              </button>
            </form>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="sl-btn sl-btn-live"
                style={{ flex: "1 1 180px" }}
                disabled={!accessCheck.allowed}
                onClick={handleQuickBid}
              >
                <Heart size={14} /> Pujar ahora {formatCountryMoney(nextBidUsd, country)}
              </button>

              <form onSubmit={handleSubmitMaxBid} style={{ display: "flex", gap: 6, flex: "1 1 200px" }}>
                <input
                  type="number"
                  step="any"
                  className="sl-input"
                  style={{ background: "#1e293b", color: "#fff", borderColor: "#334155" }}
                  placeholder={`Puja máx. (${country?.currency})`}
                  value={maxBidLocal}
                  onChange={(e) => setMaxBidLocal(e.target.value)}
                />
                <button
                  type="submit"
                  className="sl-btn sl-btn-accent"
                  disabled={!accessCheck.allowed}
                >
                  Máx
                </button>
              </form>
            </div>

            {bannerNotice && (
              <div style={{ fontSize: 12, color: "#fde68a", fontWeight: 700 }}>
                {bannerNotice}
              </div>
            )}
            {(localProofMsg || proofStatusText) && (
              <div style={{ fontSize: 11.5, color: "#93c5fd" }}>
                <FileCheck2 size={13} style={{ display: "inline", marginRight: 4 }} />
                {localProofMsg || proofStatusText}
              </div>
            )}
          </div>
        </div>

        {/* COLUMNA DERECHA: CABINA DEL VENDEDOR + LOTES + FEEDBACK + IMPAGOS/BLOQUEO */}
        <div className="sl-stack" style={{ gap: 14 }}>
          {isHostCapable && (
            <div className="sl-panel sl-stack" style={{ gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                <h3 style={{ margin: 0, fontSize: 15, fontWeight: 900, display: "flex", alignItems: "center", gap: 6 }}>
                  <Crown size={16} color="#d97706" />
                  Cabina del Vendedor en Vivo
                </h3>
                <label style={{ fontSize: 11.5, display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 700 }}>
                  <input
                    type="checkbox"
                    checked={antiSniping}
                    onChange={(e) => setAntiSniping(e.target.checked)}
                  />
                  Anti-sniping (+10s)
                </label>
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  className="sl-btn sl-btn-light"
                  style={{ padding: "5px 9px", fontSize: 11.5 }}
                  onClick={() => setTimerRunning((v) => !v)}
                >
                  {timerRunning ? <Pause size={13} /> : <Play size={13} />}
                  {timerRunning ? "Pausar" : "Reanudar"}
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-primary"
                  style={{ padding: "5px 9px", fontSize: 11.5 }}
                  onClick={() => handleAddTime(10)}
                >
                  <Plus size={13} /> 10s
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-primary"
                  style={{ padding: "5px 9px", fontSize: 11.5 }}
                  onClick={() => handleAddTime(30)}
                >
                  <Plus size={13} /> 30s
                </button>
                <button
                  type="button"
                  className="sl-btn sl-btn-dark"
                  style={{ padding: "5px 9px", fontSize: 11.5 }}
                  onClick={() => handleResetTimer(defaultDuration)}
                >
                  <RotateCcw size={13} /> Reiniciar ({defaultDuration}s)
                </button>
              </div>

              <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>Duración base:</span>
                {TIMER_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => handleResetTimer(sec)}
                    style={{
                      border: "1px solid #cbd5e1",
                      borderRadius: 999,
                      padding: "2px 9px",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                      background: defaultDuration === sec ? "#0f172a" : "#fff",
                      color: defaultDuration === sec ? "#fff" : "#334155",
                    }}
                  >
                    {sec}s
                  </button>
                ))}
              </div>

              <form onSubmit={handleEnableProductOnLive} className="sl-stack" style={{ gap: 8 }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <input
                    type="text"
                    className="sl-input"
                    placeholder="ID o código del producto"
                    value={quickPinId}
                    onChange={(e) => setQuickPinId(e.target.value)}
                  />
                  <input
                    type="number"
                    step="any"
                    className="sl-input"
                    placeholder={`Precio inicial (${country?.currency})`}
                    value={quickStartPriceLocal}
                    onChange={(e) => setQuickStartPriceLocal(e.target.value)}
                  />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 8 }}>
                  <input
                    type="number"
                    step="any"
                    className="sl-input"
                    placeholder={`Envío (${country?.currency})`}
                    value={quickShippingLocal}
                    onChange={(e) => setQuickShippingLocal(e.target.value)}
                  />
                  <input
                    type="text"
                    className="sl-input"
                    placeholder='Mensaje en stream (ej. "+ envío · combo 2x1")'
                    value={quickPromoMsg}
                    onChange={(e) => setQuickPromoMsg(e.target.value)}
                  />
                </div>
                <input
                  type="url"
                  className="sl-input"
                  placeholder="URL opcional de YouTube Live / Stream embebido"
                  value={streamEmbedInput}
                  onChange={(e) => setStreamEmbedInput(e.target.value)}
                />
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="submit" className="sl-btn sl-btn-primary">
                    <Package size={14} /> Habilitar producto y banner
                  </button>
                  <button
                    type="button"
                    className="sl-btn sl-btn-accent"
                    disabled={settling}
                    onClick={() => handleDeclareAndSettleWinner(true)}
                  >
                    <Crown size={14} /> {settling ? "Cobrando..." : "Declarar WON + Precobro + POS"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Panel lateral */}
          <div className="sl-panel sl-stack" style={{ gap: 12 }}>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className={`sl-btn ${drawerTab === "items" ? "sl-btn-primary" : "sl-btn-light"}`}
                style={{ padding: "5px 10px", fontSize: 12 }}
                onClick={() => setDrawerTab("items")}
              >
                <Package size={13} /> Lotes ({listings.length})
              </button>
              <button
                type="button"
                className={`sl-btn ${drawerTab === "feedback" ? "sl-btn-primary" : "sl-btn-light"}`}
                style={{ padding: "5px 10px", fontSize: 12 }}
                onClick={() => setDrawerTab("feedback")}
              >
                <ThumbsUp size={13} /> Feedback ({sellerFeedback.summary.positiveRate}%)
              </button>
              {isHostCapable && (
                <button
                  type="button"
                  className={`sl-btn ${drawerTab === "security" ? "sl-btn-dark" : "sl-btn-light"}`}
                  style={{ padding: "5px 10px", fontSize: 12 }}
                  onClick={() => setDrawerTab("security")}
                >
                  <Ban size={13} /> Impagos & Bloqueos
                </button>
              )}
            </div>

            {drawerTab === "items" && (
              <div className="sl-stack" style={{ gap: 8, maxHeight: 340, overflowY: "auto" }}>
                {listings.slice(0, 15).map((item) => {
                  const isCurrent = selectedItem?.id === item.id;
                  const priceUsd = activeBidByItem[item.id] ?? item.basePriceUsd;
                  return (
                    <div
                      key={item.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                        padding: 8,
                        borderRadius: 10,
                        border: isCurrent ? "2px solid #1d4ed8" : "1px solid #e2e8f0",
                        background: isCurrent ? "#eff6ff" : "#f8fafc",
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 11, color: "#64748b", fontWeight: 700 }}>
                          ID #{item.dbId || item.id} · {item.category}
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {item.title}
                        </div>
                        <div style={{ fontSize: 12, fontWeight: 800, color: "#e11d48" }}>
                          {formatCountryMoney(priceUsd, country)}
                        </div>
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                        <button
                          type="button"
                          className="sl-btn sl-btn-light"
                          style={{ padding: "4px 8px", fontSize: 11 }}
                          onClick={() => onSelectItem?.(item.id)}
                        >
                          Mostrar
                        </button>
                        {onInspectItemInMarketplace && (
                          <button
                            type="button"
                            className="sl-btn sl-btn-light"
                            style={{ padding: "4px 8px", fontSize: 10.5 }}
                            onClick={() => onInspectItemInMarketplace(item.id)}
                          >
                            Marketplace
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {drawerTab === "feedback" && (
              <div className="sl-stack" style={{ gap: 10 }}>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", fontSize: 12.5, fontWeight: 800 }}>
                  <span style={{ color: "#059669" }}>
                    <ThumbsUp size={13} style={{ display: "inline", marginRight: 4 }} />
                    Positivos: {sellerFeedback.summary.positive}
                  </span>
                  <span style={{ color: "#dc2626" }}>
                    <ThumbsDown size={13} style={{ display: "inline", marginRight: 4 }} />
                    Negativos: {sellerFeedback.summary.negative}
                  </span>
                  <span style={{ color: "#1d4ed8" }}>
                    Aprobación: {sellerFeedback.summary.positiveRate}%
                  </span>
                </div>

                <form onSubmit={handleSubmitFeedback} className="sl-stack" style={{ gap: 8 }}>
                  <select
                    className="sl-input"
                    value={fbSentiment}
                    onChange={(e) => setFbSentiment(e.target.value)}
                  >
                    <option value="POSITIVE">👍 Feedback Positivo</option>
                    <option value="NEUTRAL">😐 Feedback Neutral</option>
                    <option value="NEGATIVE">👎 Feedback Negativo</option>
                  </select>
                  <input
                    type="text"
                    className="sl-input"
                    placeholder="Comenta tu experiencia con este vendedor..."
                    value={fbComment}
                    onChange={(e) => setFbComment(e.target.value)}
                  />
                  <button type="submit" className="sl-btn sl-btn-primary">
                    Publicar feedback
                  </button>
                  {fbNotice && <div style={{ fontSize: 12, color: "#1d4ed8" }}>{fbNotice}</div>}
                </form>

                <div className="sl-stack" style={{ gap: 6, maxHeight: 200, overflowY: "auto" }}>
                  {(sellerFeedback.feedback || []).slice(0, 10).map((f) => (
                    <div
                      key={f.id}
                      style={{
                        padding: 8,
                        borderRadius: 8,
                        background: f.sentiment === "NEGATIVE" ? "#fef2f2" : "#f8fafc",
                        border: "1px solid #e2e8f0",
                        fontSize: 12,
                      }}
                    >
                      <strong>{f.sentiment === "NEGATIVE" ? "👎" : "👍"} {f.buyer_name || "Comprador"}</strong>
                      <div>{f.comment || "Sin comentario adicional."}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {drawerTab === "security" && isHostCapable && (
              <div className="sl-stack" style={{ gap: 10 }}>
                <div style={{ fontSize: 12, color: "#475569" }}>
                  Los compradores que acumulan <strong>más de 2 impagos (unpaid)</strong> quedan{" "}
                  <strong>sancionados automáticamente</strong> en toda la plataforma. También puedes bloquear a un usuario para que no entre a tus futuros Lives.
                </div>

                <input
                  type="email"
                  className="sl-input"
                  placeholder="Correo del comprador (ej. usuario@correo.com)"
                  value={targetBuyerEmail}
                  onChange={(e) => setTargetBuyerEmail(e.target.value)}
                />
                <input
                  type="text"
                  className="sl-input"
                  placeholder="Motivo (ej. No pagó subasta ganada / conducta)"
                  value={targetBuyerReason}
                  onChange={(e) => setTargetBuyerReason(e.target.value)}
                />

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="sl-btn sl-btn-dark"
                    onClick={handleReportUnpaidStrike}
                  >
                    <AlertTriangle size={13} /> Reportar Unpaid (+1 Strike)
                  </button>
                  <button
                    type="button"
                    className="sl-btn sl-btn-live"
                    onClick={handleBlockBuyer}
                  >
                    <Ban size={13} /> Bloquear de mis Lives
                  </button>
                </div>

                {moderationMsg && (
                  <div style={{ padding: 8, borderRadius: 8, background: "#fef3c7", color: "#92400e", fontSize: 12 }}>
                    {moderationMsg}
                  </div>
                )}

                <div>
                  <strong style={{ fontSize: 12 }}>Usuarios bloqueados en tus Lives ({blockedBuyers.length}):</strong>
                  <div className="sl-stack" style={{ gap: 6, marginTop: 6 }}>
                    {blockedBuyers.map((b) => (
                      <div
                        key={b.id}
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          padding: "6px 8px",
                          borderRadius: 8,
                          background: "#fef2f2",
                          fontSize: 11.5,
                        }}
                      >
                        <div>
                          <strong>{b.buyer_email || `#${b.blocked_buyer_user_id}`}</strong>
                          <div style={{ color: "#64748b" }}>
                            Strikes: {b.unpaid_strikes || 0} · {b.reason || "Bloqueado"}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="sl-btn sl-btn-light"
                          style={{ padding: "3px 8px", fontSize: 11 }}
                          onClick={() => handleUnblockBuyer(b.blocked_buyer_user_id)}
                        >
                          Desbloquear
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="sl-panel" style={{ fontSize: 12, color: "#334155", display: "flex", gap: 8, alignItems: "center" }}>
            <ShieldCheck size={18} color="#059669" />
            <span>
              <strong>Garantía SubastaLatam Live:</strong> audio + video probatorio SHA-256 guardado en las compras del cliente, precobro seguro y tracking con ruta y ETA del transportista.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
