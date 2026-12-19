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
  RotateCcw,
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
  Play,
  Pause,
  Crown,
  Printer,
  BarChart3,
  ChevronRight,
  Eye,
  EyeOff,
  Camera,
  FlipHorizontal,
  Trophy,
  UserPlus,
  UserCheck,
  SkipForward,
  Captions,
  Wallet,
} from "lucide-react";
import { formatCountryMoney } from "../data/catalogData";
import { enqueueProofClip } from "../utils/proofQueue";
import { uploadProofClipWithRetry } from "../utils/uploadProofClip";

const GESTURE_ICONS = [
  { id: "heart", emoji: "❤️", label: "Corazón" },
  { id: "fire", emoji: "🔥", label: "Fuego" },
  { id: "crown", emoji: "👑", label: "Corona" },
  { id: "clap", emoji: "👏", label: "Aplauso" },
];

const TIMER_PRESETS = [15, 20, 30, 45, 60];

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

function formatClock(sec) {
  const safe = Math.max(0, Math.floor(Number(sec) || 0));
  const mm = String(Math.floor(safe / 60)).padStart(2, "0");
  const ss = String(safe % 60).padStart(2, "0");
  return `${mm}:${ss}`;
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

  // Productos del vendedor publicados en el Marketplace (solo los suyos o todos si es Admin / catálogo demo)
  const sellerListings = useMemo(() => {
    const all = Array.isArray(listings) ? listings : [];
    const role = String(currentUser?.role_type || "").toUpperCase();
    if (!currentUser?.id || role === "ADMIN") return all;
    const mine = all.filter(
      (item) =>
        Number(item.sellerUserId) === Number(currentUser.id) ||
        (item.sellerEmail &&
          currentUser.email &&
          String(item.sellerEmail).toLowerCase() ===
            String(currentUser.email).toLowerCase())
    );
    return mine.length > 0 ? mine : all;
  }, [listings, currentUser]);

  // Múltiples salas Live simultáneas (máximo 1 activa por usuario en BD)
  const [activeSessions, setActiveSessions] = useState([]);
  const [currentSession, setCurrentSession] = useState(null);
  const [myLiveSession, setMyLiveSession] = useState(null);
  const [liveTitleInput, setLiveTitleInput] = useState(
    country?.eventTitle || "Subasta En Vivo SubastaLatam"
  );
  const [streamBannerText, setStreamBannerText] = useState(
    "ENVÍO COMBINADO DISPONIBLE · VENDEDOR VERIFICADO · + ENVÍO · SIGUE PARA MÁS OFERTAS"
  );
  const [streamEmbedInput, setStreamEmbedInput] = useState("");
  const [sessionError, setSessionError] = useState("");
  const [sessionBusy, setSessionBusy] = useState(false);

  // Seguir vendedor (estilo eBay Live)
  const [followingSeller, setFollowingSeller] = useState(false);
  const [followersCount, setFollowersCount] = useState(575);
  const [viewersCount] = useState(26);

  // Control de acceso del comprador (bloqueado o >2 unpaid)
  const [accessCheck, setAccessCheck] = useState({
    allowed: true,
    blockedBySeller: false,
    isSanctionedUnpaid: false,
    unpaidStrikes: 0,
    reason: "",
  });

  // Cámara, enfoque, selector de dispositivos, espejo, CC en vivo y grabación SHA-256
  const videoPreviewRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const recordStartTimeRef = useRef(0);
  const speechRecRef = useRef(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraDevices, setCameraDevices] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [mirrorVideo, setMirrorVideo] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [showCaptions, setShowCaptions] = useState(Boolean(captionsEnabled));
  const [liveCaptionText, setLiveCaptionText] = useState("");
  const [recordingProof, setRecordingProof] = useState(false);
  const [localProofMsg, setLocalProofMsg] = useState("");

  // Reloj y lote: INICIAN APAGADOS / EN ESPERA hasta que el vendedor lance el producto
  const [defaultDuration, setDefaultDuration] = useState(20);
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [timerRunning, setTimerRunning] = useState(false);
  const [auctionOverlayVisible, setAuctionOverlayVisible] = useState(false);
  const [antiSniping, setAntiSniping] = useState(true);
  const [lotState, setLotState] = useState("STANDBY"); // "STANDBY" | "LIVE" | "WON" | "ENDED_NO_BIDS" | "PAYMENT_FAILED"

  // Registro real de pujas del lote actual para determinar último/máximo ganador en 00:00
  const [lotBids, setLotBids] = useState([]);
  const lotBidsRef = useRef([]);
  const [lastWinnerBanner, setLastWinnerBanner] = useState(null);
  const [wonLotIds, setWonLotIds] = useState([]);
  const [settling, setSettling] = useState(false);
  const [bannerNotice, setBannerNotice] = useState("");

  // Cabina: precio inicial local y mensaje en vivo
  const [quickStartPriceLocal, setQuickStartPriceLocal] = useState("");
  const [quickShippingLocal, setQuickShippingLocal] = useState("");
  const [quickMarqueeInput, setQuickMarqueeInput] = useState(
    "ENVÍO COMBINADO DISPONIBLE · VENDEDOR VERIFICADO · + ENVÍO · SIGUE PARA MÁS OFERTAS"
  );

  // Chat tipo TikTok + Traducción EN <-> ES + Corazones/Gestos
  const [chatInput, setChatInput] = useState("");
  const [showMaxBidBox, setShowMaxBidBox] = useState(false);
  const [maxBidLocal, setMaxBidLocal] = useState("");
  const [translateTarget, setTranslateTarget] = useState("OFF"); // "OFF" | "es" | "en"
  const [translatedById, setTranslatedById] = useState({});
  const [translatingId, setTranslatingId] = useState("");
  const [aiReplyLoading, setAiReplyLoading] = useState(false);
  const [floatingIcons, setFloatingIcons] = useState([]);
  const [likesCount, setLikesCount] = useState(48);

  // Pestaña del panel derecho: studio | items | feedback | security
  const [rightTab, setRightTab] = useState(isHostCapable ? "studio" : "items");

  // Feedback del vendedor
  const [sellerFeedback, setSellerFeedback] = useState({
    summary: {
      positive: 541,
      neutral: 0,
      negative: 0,
      total: 541,
      positiveRate: 100,
      avgRating: 5.0,
    },
    feedback: [],
  });
  const [fbSentiment, setFbSentiment] = useState("POSITIVE");
  const [fbComment, setFbComment] = useState("");
  const [fbNotice, setFbNotice] = useState("");

  // Unpaid (>2 impagos = sanción) y Bloqueo de compradores
  const [blockedBuyers, setBlockedBuyers] = useState([]);
  const [targetBuyerEmail, setTargetBuyerEmail] = useState("");
  const [targetBuyerReason, setTargetBuyerReason] = useState("");
  const [moderationMsg, setModerationMsg] = useState("");

  const activeSellerId =
    currentSession?.host_user_id ||
    selectedItem?.sellerUserId ||
    currentUser?.id ||
    1;

  // Mejor puja real del lote actual (máximo monto y último en pujar en empate)
  const highestBidEntry = useMemo(() => {
    if (!lotBids.length) return null;
    return lotBids.reduce((best, curr) => {
      if (!best) return curr;
      if (curr.amountUsd > best.amountUsd) return curr;
      if (curr.amountUsd === best.amountUsd && curr.timestamp >= best.timestamp) {
        return curr;
      }
      return best;
    }, null);
  }, [lotBids]);

  const currentBidUsd = useMemo(() => {
    if (highestBidEntry?.amountUsd > 0) return highestBidEntry.amountUsd;
    if (!selectedItem) return 0;
    return activeBidByItem[selectedItem.id] ?? selectedItem.basePriceUsd ?? 0;
  }, [highestBidEntry, selectedItem, activeBidByItem]);

  const stepUsd = useMemo(() => {
    if (currentBidUsd >= 500) return 25;
    if (currentBidUsd >= 100) return 10;
    if (currentBidUsd >= 20) return 2;
    return 1;
  }, [currentBidUsd]);

  const nextBidUsd = useMemo(() => {
    // Si aún no hay ninguna puja en el lote, el primer postor puja el precio inicial exacto (igual que eBay Live: $8.00 -> Bid $8.00, luego $9.00)
    if (lotBids.length === 0) return Number(currentBidUsd.toFixed(2));
    return Number((currentBidUsd + stepUsd).toFixed(2));
  }, [lotBids.length, currentBidUsd, stepUsd]);

  const baseShipUsd = useMemo(() => {
    const rate = country?.rate || 1;
    const customShip = parseFloat(quickShippingLocal);
    if (Number.isFinite(customShip) && customShip >= 0 && rate > 0) {
      return Number((customShip / rate).toFixed(2));
    }
    return Number(selectedItem?.shippingUsd || 8);
  }, [quickShippingLocal, selectedItem?.shippingUsd, country?.rate]);

  // ENLACE CORRECTO DEL STREAM AL ELEMENTO <video> (evita pantalla negra)
  useEffect(() => {
    const el = videoPreviewRef.current;
    const stream = mediaStreamRef.current;
    if (!el) return;

    if (cameraActive && stream) {
      if (el.srcObject !== stream) {
        el.srcObject = stream;
      }
      el.muted = true;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {});
      }
    } else if (!cameraActive) {
      el.srcObject = null;
    }
  }, [cameraActive, selectedCameraId]);

  // Subtítulos en vivo (CC) usando Web Speech API cuando cámara + mic + CC están activos
  useEffect(() => {
    if (!showCaptions || !cameraActive || !micEnabled) {
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
      }
      return undefined;
    }

    const SpeechRecognition =
      typeof window !== "undefined" &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRecognition) return undefined;

    try {
      const rec = new SpeechRecognition();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = translateTarget === "en" ? "en-US" : "es-GT";
      rec.onresult = (ev) => {
        let transcript = "";
        for (let i = Math.max(0, ev.results.length - 2); i < ev.results.length; i++) {
          transcript += `${ev.results[i][0].transcript} `;
        }
        setLiveCaptionText(transcript.trim().slice(-140));
      };
      rec.onerror = () => {};
      rec.start();
      speechRecRef.current = rec;
    } catch {
      // Navegador no permitió reconocimiento continuo
    }

    return () => {
      if (speechRecRef.current) {
        try {
          speechRecRef.current.stop();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
      }
    };
  }, [showCaptions, cameraActive, micEnabled, translateTarget]);

  // Limpieza segura al desmontar
  useEffect(() => {
    return () => {
      try {
        if (
          mediaRecorderRef.current &&
          mediaRecorderRef.current.state !== "inactive"
        ) {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
      }
    };
  }, []);

  // Sincronizar campos de cabina cuando cambia el lote seleccionado
  useEffect(() => {
    if (!selectedItem) return;
    const rate = country?.rate || 1;
    setQuickStartPriceLocal(
      String(Math.max(1, Math.round((selectedItem.basePriceUsd || 8) * rate)))
    );
    setQuickShippingLocal(
      String(Math.max(0, Math.round((selectedItem.shippingUsd || 6.95) * rate)))
    );
  }, [selectedItem?.id, country?.rate]);

  async function refreshCameraDeviceList() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === "videoinput");
      setCameraDevices(cams);
      if (!selectedCameraId && cams.length > 0) {
        setSelectedCameraId(cams[0].deviceId);
      }
    } catch {
      // ignore
    }
  }

  function stopCameraTracks() {
    try {
      if (
        mediaRecorderRef.current &&
        mediaRecorderRef.current.state !== "inactive"
      ) {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    mediaRecorderRef.current = null;

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }
    setCameraActive(false);
    setRecordingProof(false);
  }

  async function startCameraWithDevice(deviceIdOverride = "") {
    setSessionError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setSessionError(
        "Este navegador no soporta cámara en vivo. Usa Chrome/Edge con HTTPS o pega una URL de stream."
      );
      return;
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }

    const targetId = deviceIdOverride || selectedCameraId;
    const videoConstraint = targetId
      ? {
          deviceId: { exact: targetId },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        }
      : {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        };

    let stream = null;
    let audioWarning = "";

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (firstErr) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: targetId ? { deviceId: { exact: targetId } } : true,
          audio: false,
        });
        setMicEnabled(false);
        audioWarning = "Cámara encendida sin micrófono (verifica permiso de audio).";
      } catch (secondErr) {
        setSessionError(
          `No se pudo abrir la cámara (${secondErr.message || firstErr.message}). Verifica que ninguna otra pestaña/app la esté usando.`
        );
        setCameraActive(false);
        return;
      }
    }

    // Enfoque continuo si el hardware lo soporta
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack && typeof videoTrack.applyConstraints === "function") {
      try {
        const caps = videoTrack.getCapabilities?.() || {};
        if (
          Array.isArray(caps.focusMode) &&
          caps.focusMode.includes("continuous")
        ) {
          await videoTrack.applyConstraints({
            advanced: [{ focusMode: "continuous" }],
          });
        }
      } catch {
        // ignore
      }
    }

    mediaStreamRef.current = stream;
    setCameraActive(true);
    if (!audioWarning) setMicEnabled(stream.getAudioTracks().length > 0);
    if (audioWarning) setBannerNotice(audioWarning);

    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = stream;
      videoPreviewRef.current.muted = true;
      videoPreviewRef.current.play().catch(() => {});
    }

    await refreshCameraDeviceList();

    // Grabación automática de evidencia SHA-256
    if (typeof MediaRecorder !== "undefined") {
      try {
        recordedChunksRef.current = [];
        recordStartTimeRef.current = Date.now();
        const preferredMime = MediaRecorder.isTypeSupported(
          "video/webm;codecs=vp8,opus"
        )
          ? "video/webm;codecs=vp8,opus"
          : MediaRecorder.isTypeSupported("video/webm")
          ? "video/webm"
          : "";
        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime })
          : new MediaRecorder(stream);
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            recordedChunksRef.current.push(ev.data);
          }
        };
        recorder.start(2000);
        mediaRecorderRef.current = recorder;
        setRecordingProof(true);
        setLocalProofMsg("Grabando video probatorio SHA-256.");
      } catch {
        setRecordingProof(false);
      }
    }
  }

  async function toggleCameraAndAudio() {
    if (cameraActive) {
      stopCameraTracks();
      return;
    }
    await startCameraWithDevice("");
  }

  async function handleSwitchCamera(newDeviceId) {
    setSelectedCameraId(newDeviceId);
    if (cameraActive) {
      await startCameraWithDevice(newDeviceId);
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

  // Cargar sesiones Live activas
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
        if (list[0].stream_banner_text) {
          setStreamBannerText(list[0].stream_banner_text);
        }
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
      // ignore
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
      // ignore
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
      // ignore
    }
  }

  useEffect(() => {
    loadActiveSessions();
    loadBlockedBuyers();
  }, [apiUrl, currentUser?.id]);

  useEffect(() => {
    loadSellerFeedback(activeSellerId);
    checkBuyerLiveAccess(activeSellerId);
  }, [apiUrl, activeSellerId, currentUser?.id]);

  // Reloj regresivo: SOLO corre cuando el vendedor activa la subasta
  useEffect(() => {
    if (!timerRunning || lotState !== "LIVE") return undefined;

    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          handleFinishLotAtZero();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [timerRunning, lotState, selectedItem?.id]);

  async function captureAndUploadProofClip(winningBidUsd, winnerId) {
    if (!recordedChunksRef.current.length || !selectedItem?.dbId) return null;
    try {
      const blob = new Blob(recordedChunksRef.current, { type: "video/webm" });
      if (blob.size < 1000) return null;
      const wonOffsetSeconds = Math.max(
        0,
        Math.floor((Date.now() - recordStartTimeRef.current) / 1000) - 3
      );
      setLocalProofMsg("Guardando video probatorio SHA-256...");
      const payload = {
        blob,
        listingId: selectedItem.dbId,
        winnerId: winnerId || currentUser?.id || 1,
        winningBidAmount: Number(
          (winningBidUsd * (country?.rate || 1)).toFixed(2)
        ),
        currency: country?.currency || "USD",
        liveSessionId: currentSession?.id
          ? `live-${currentSession.id}`
          : `live-${Date.now()}`,
        wonOffsetSeconds,
      };

      try {
        const res = await uploadProofClipWithRetry(payload);
        setLocalProofMsg(
          `Video probatorio sellado (SHA-256: ${String(res.sha256 || "").slice(0, 12)}...)`
        );
        return res;
      } catch {
        await enqueueProofClip(payload).catch(() => {});
        setLocalProofMsg("Video probatorio guardado en cola offline.");
        return null;
      }
    } catch {
      return null;
    }
  }

  // Iniciar / Finalizar sala Live (máximo 1 Live activo por usuario)
  async function handleStartMyLive() {
    setSessionError("");
    if (!apiUrl) {
      setSessionError("Configura VITE_API_URL para abrir salas Live.");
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
        setSessionError(data.error || "No se pudo abrir la sala Live.");
        return;
      }
      setMyLiveSession(data.session);
      setCurrentSession(data.session);
      setBannerNotice(
        "¡Sala Live abierta! Enciende tu cámara y lanza un producto cuando estés listo."
      );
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
      const res = await fetch(
        `${apiUrl}/api/live/sessions/${myLiveSession.id}/end`,
        { method: "POST" }
      );
      if (res.ok) {
        setMyLiveSession(null);
        setTimerRunning(false);
        setAuctionOverlayVisible(false);
        setLotState("STANDBY");
        setBannerNotice("Transmisión Live finalizada.");
        await loadActiveSessions();
      }
    } catch (err) {
      setSessionError(err.message);
    } finally {
      setSessionBusy(false);
    }
  }

  // Lanzar un producto del Marketplace en el Live (muestra tarjeta y arranca el reloj)
  async function launchProductAuction(itemToLaunch = selectedItem, autoStartClock = true) {
    setBannerNotice("");
    const chosen = itemToLaunch || sellerListings[0];
    if (!chosen) {
      setBannerNotice("Publica al menos un producto en el Marketplace para subastarlo en vivo.");
      return;
    }

    onSelectItem?.(chosen.id);
    const startLocal = parseFloat(quickStartPriceLocal);
    const shipLocal = parseFloat(quickShippingLocal);
    const rate = country?.rate || 1;

    if (Number.isFinite(startLocal) && startLocal > 0 && itemToLaunch?.id === selectedItem?.id) {
      onQuickBidUsd?.(chosen, Number((startLocal / rate).toFixed(2)));
    }
    if (quickMarqueeInput.trim()) {
      setStreamBannerText(quickMarqueeInput.trim());
    }

    // Reinicia pujas del nuevo lote para que el conteo sea limpio y rápido
    lotBidsRef.current = [];
    setLotBids([]);
    setLastWinnerBanner(null);
    setAuctionOverlayVisible(true);
    setSecondsLeft(defaultDuration);
    setShowMaxBidBox(false);

    if (autoStartClock) {
      setLotState("LIVE");
      setTimerRunning(true);
    } else {
      setLotState("STANDBY");
      setTimerRunning(false);
    }

    if (apiUrl && chosen.dbId) {
      fetch(`${apiUrl}/api/listings/${chosen.dbId}/live-config`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startingBid: Number.isFinite(startLocal) ? startLocal : undefined,
          shippingAmount: Number.isFinite(shipLocal) ? shipLocal : undefined,
          promoLabel: quickMarqueeInput.trim(),
        }),
      }).catch(() => {});
    }

    if (apiUrl && myLiveSession?.id) {
      fetch(`${apiUrl}/api/live/sessions/${myLiveSession.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          activeListingId: chosen.dbId || null,
          streamBannerText: quickMarqueeInput.trim(),
          defaultTimerSeconds: defaultDuration,
        }),
      }).catch(() => {});
    }

    setBannerNotice(
      autoStartClock
        ? `▶ Subasta EN VIVO para #${chosen.itemCode || chosen.id} "${chosen.title}" (${defaultDuration}s).`
        : `Lote #${chosen.itemCode || chosen.id} listo en pantalla (en pausa).`
    );
  }

  // Pasar al siguiente producto disponible inmediatamente (flujo dinámico estilo eBay Live)
  function handleNextProductImmediately() {
    if (!sellerListings.length) return;
    const currentIdx = sellerListings.findIndex((l) => l.id === selectedItem?.id);
    let nextItem = null;
    for (let offset = 1; offset <= sellerListings.length; offset++) {
      const candidate =
        sellerListings[(currentIdx + offset) % sellerListings.length];
      if (!wonLotIds.includes(candidate.id)) {
        nextItem = candidate;
        break;
      }
    }
    if (!nextItem) {
      nextItem = sellerListings[(currentIdx + 1) % sellerListings.length];
    }
    onSelectItem?.(nextItem.id);
    lotBidsRef.current = [];
    setLotBids([]);
    setLastWinnerBanner(null);
    setSecondsLeft(defaultDuration);
    setLotState("STANDBY");
    setTimerRunning(false);
    setAuctionOverlayVisible(true);
    setBannerNotice(
      `Siguiente lote cargado: #${nextItem.itemCode || nextItem.id} "${nextItem.title}". Pulsa "Iniciar reloj" cuando quieras abrir pujas.`
    );
  }

  function handleStartOrResumeTimer() {
    if (!selectedItem) {
      setBannerNotice("Elige un producto de tu Marketplace primero.");
      return;
    }
    setAuctionOverlayVisible(true);
    setLastWinnerBanner(null);
    if (secondsLeft <= 0 || lotState === "WON" || lotState === "ENDED_NO_BIDS") {
      lotBidsRef.current = [];
      setLotBids([]);
      setSecondsLeft(defaultDuration);
    }
    setLotState("LIVE");
    setTimerRunning(true);
    setBannerNotice(`▶ Reloj iniciado (${secondsLeft > 0 ? secondsLeft : defaultDuration}s). ¡Pujas abiertas!`);
  }

  function handleAddTime(extraSec) {
    setAuctionOverlayVisible(true);
    setSecondsLeft((prev) => Math.min(300, prev + extraSec));
    setLotState("LIVE");
    setTimerRunning(true);
    setBannerNotice(`+${extraSec}s agregados para incentivar más pujas.`);
  }

  function handleRestartClockToIncentivize(newPreset = defaultDuration) {
    setDefaultDuration(newPreset);
    setSecondsLeft(newPreset);
    setAuctionOverlayVisible(true);
    setLotState("LIVE");
    setTimerRunning(true);
    setBannerNotice(`↻ Contador reiniciado a ${newPreset}s para impulsar la puja.`);
  }

  // Registrar puja rápida (solo en Live; sin contraofertas)
  function handleQuickBid() {
    if (!selectedItem) return;
    if (!auctionOverlayVisible || lotState !== "LIVE" || !timerRunning) {
      setBannerNotice("Espera a que el vendedor inicie el reloj de este lote.");
      return;
    }
    if (!accessCheck.allowed) {
      setBannerNotice(
        accessCheck.reason || "No tienes permiso para pujar en este Live."
      );
      return;
    }

    const bidAmountUsd = nextBidUsd;
    const entry = {
      id: `bid-${Date.now()}`,
      bidderId: currentUser?.id || null,
      bidderEmail: currentUser?.email || "",
      bidderName: currentUser?.name || currentUser?.email || "Comprador",
      amountUsd: bidAmountUsd,
      isMaxBid: false,
      timestamp: Date.now(),
    };

    const updated = [...lotBidsRef.current, entry];
    lotBidsRef.current = updated;
    setLotBids(updated);
    onQuickBidUsd?.(selectedItem, bidAmountUsd);

    if (antiSniping && secondsLeft <= 5 && secondsLeft > 0) {
      setSecondsLeft((s) => s + 10);
      setBannerNotice("Anti-sniping: +10s por puja de último segundo.");
    }
  }

  // Registrar Puja Máxima (proxy bid estilo eBay Live)
  function handleSubmitMaxBid(e) {
    e.preventDefault();
    if (!selectedItem) return;
    if (!auctionOverlayVisible || lotState !== "LIVE" || !timerRunning) {
      setBannerNotice("Espera a que el vendedor inicie el reloj.");
      return;
    }
    if (!accessCheck.allowed) {
      setBannerNotice(
        accessCheck.reason || "No tienes permiso para pujar en este Live."
      );
      return;
    }
    const localNum = parseFloat(maxBidLocal);
    if (!Number.isFinite(localNum) || localNum <= 0) return;
    const usdVal = Number((localNum / (country?.rate || 1)).toFixed(2));
    const minRequiredUsd = nextBidUsd;
    if (usdVal < minRequiredUsd) {
      setBannerNotice(
        `Tu puja máxima debe ser al menos ${formatCountryMoney(minRequiredUsd, country)}.`
      );
      return;
    }

    const entry = {
      id: `maxbid-${Date.now()}`,
      bidderId: currentUser?.id || null,
      bidderEmail: currentUser?.email || "",
      bidderName: currentUser?.name || currentUser?.email || "Comprador",
      amountUsd: usdVal,
      isMaxBid: true,
      timestamp: Date.now(),
    };
    const updated = [...lotBidsRef.current, entry];
    lotBidsRef.current = updated;
    setLotBids(updated);
    onMaxBidUsd?.(selectedItem, usdVal, localNum.toFixed(2));
    setMaxBidLocal("");
    setShowMaxBidBox(false);

    if (antiSniping && secondsLeft <= 5 && secondsLeft > 0) {
      setSecondsLeft((s) => s + 10);
    }
  }

  // Ticket térmico POS 80mm
  function printThermalPos80mm(winnerInfo) {
    const win = window.open("", "_blank", "width=360,height=620");
    if (!win) return;
    const w = winnerInfo || {
      winnerName: highestBidEntry?.bidderName || "Ganador confirmado",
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
            .big { font-size: 16px; font-weight: bold; }
            .row { display: flex; justify-content: space-between; margin: 3px 0; }
          </style>
        </head>
        <body>
          <div class="center big">SUBASTALATAM LIVE</div>
          <div class="center">*** WINNER / GANADOR ***</div>
          <div class="line"></div>
          <div class="row"><span>Fecha:</span><span>${escapeHtml(w.dateStr)}</span></div>
          <div class="row"><span>País:</span><span>${escapeHtml(country?.name || "GT")}</span></div>
          <div class="row"><span>Lote:</span><span>#${escapeHtml(w.itemCode)}</span></div>
          <div><strong>Producto:</strong> ${escapeHtml(w.itemTitle)}</div>
          <div class="line"></div>
          <div><strong>GANADOR:</strong> ${escapeHtml(w.winnerName)}</div>
          <div class="row"><span>Puja ganada:</span><span>${escapeHtml(w.amountFormatted)}</span></div>
          <div class="row"><span>Envío:</span><span>${escapeHtml(w.shippingFormatted)}</span></div>
          <div class="row big"><span>TOTAL:</span><span>${escapeHtml(w.totalFormatted)}</span></div>
          <div class="line"></div>
          <div>Precobro Visa / Mastercard / PayPal</div>
          <div>Ref: ${escapeHtml(w.authCode)}</div>
          <div class="center" style="margin-top:10px;">Video prueba SHA-256 registrado</div>
          <script>window.onload = function(){ window.print(); };</script>
        </body>
      </html>`);
    win.document.close();
  }

  // Al llegar a 00:00 (o cierre manual del vendedor): determina último mejor postor y precio máximo
  async function handleFinishLotAtZero(forceManualClose = false) {
    if (!selectedItem || settling) return;
    setSettling(true);
    setTimerRunning(false);
    setAuctionOverlayVisible(true);

    const bidsSnapshot = lotBidsRef.current;
    const winner = bidsSnapshot.reduce((best, curr) => {
      if (!best) return curr;
      if (curr.amountUsd > best.amountUsd) return curr;
      if (curr.amountUsd === best.amountUsd && curr.timestamp >= best.timestamp) {
        return curr;
      }
      return best;
    }, null);

    // Si el reloj llegó a 0 sin ninguna puja (igual que eBay Live captura 2 y 3: "Auction ended")
    if (!winner && !forceManualClose) {
      setLotState("ENDED_NO_BIDS");
      setBannerNotice(
        `Tiempo agotado (00:00) sin pujas para #${selectedItem.itemCode || selectedItem.id}. Puedes reiniciar o pasar al siguiente producto.`
      );
      setSettling(false);
      return;
    }

    const winningBidUsd = winner ? winner.amountUsd : currentBidUsd;
    const winnerName =
      winner?.bidderName ||
      currentUser?.name ||
      currentUser?.email ||
      "Ganador confirmado";

    const isCurrentUserWinner = Boolean(
      !winner ||
        (currentUser?.id && Number(winner.bidderId) === Number(currentUser.id)) ||
        (currentUser?.email &&
          winner.bidderEmail &&
          String(winner.bidderEmail).toLowerCase() ===
            String(currentUser.email).toLowerCase())
    );

    try {
      const proofResult = await captureAndUploadProofClip(
        winningBidUsd,
        winner?.bidderId
      );

      // Si el usuario actual es el ganador (o el vendedor cierra manualmente en prueba), abre el modal interactivo (coronas/globos/WINNER)
      let result = { ok: true };
      if (isCurrentUserWinner) {
        result =
          (await onSettleWinner?.({
            item: selectedItem,
            winningBidUsd,
            shippingUsd: baseShipUsd,
            winnerLabel: winnerName,
            proofHash: proofResult?.sha256 || "",
          })) || { ok: true };
      }

      if (result && result.ok === false) {
        setLotState("PAYMENT_FAILED");
        setBannerNotice(
          result.error ||
            "Precobro rechazado. El ganador debe reintentar o se registrará strike Unpaid."
        );
      } else {
        setLotState("WON");
        setWonLotIds((prev) =>
          prev.includes(selectedItem.id) ? prev : [...prev, selectedItem.id]
        );
        const winSummary = {
          winnerName,
          itemTitle: selectedItem.title,
          itemCode: selectedItem.itemCode || selectedItem.id,
          amountFormatted: formatCountryMoney(winningBidUsd, country),
          shippingFormatted: formatCountryMoney(baseShipUsd, country),
          totalFormatted: formatCountryMoney(
            winningBidUsd + baseShipUsd,
            country
          ),
          authCode:
            result?.captureId || `PRECOBRO-${Date.now().toString().slice(-6)}`,
          dateStr: new Date().toLocaleString("es-GT"),
        };
        setLastWinnerBanner(winSummary);
        onSendChat?.(
          `👑 ¡WINNER! ${winnerName} ganó #${winSummary.itemCode} "${winSummary.itemTitle}" por ${winSummary.amountFormatted}`
        );
        setBannerNotice(
          `🎉 ¡${winnerName} ganó #${winSummary.itemCode} por ${winSummary.amountFormatted}! Pulsa "Siguiente lote" para continuar al instante.`
        );
      }
    } finally {
      setSettling(false);
    }
  }

  // Corazones y gestos flotantes
  async function handleSendGesture(gesture) {
    const id = `${Date.now()}-${Math.random()}`;
    const leftPct = 15 + Math.floor(Math.random() * 70);
    setFloatingIcons((prev) => [
      ...prev.slice(-14),
      { id, emoji: gesture.emoji, leftPct },
    ]);
    if (gesture.id === "heart") {
      setLikesCount((c) => c + 1);
    }
    setTimeout(() => {
      setFloatingIcons((prev) => prev.filter((item) => item.id !== id));
    }, 2300);

    if (apiUrl && currentSession?.id) {
      fetch(`${apiUrl}/api/live/sessions/${currentSession.id}/reaction`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ icon: gesture.id }),
      }).catch(() => {});
    }
  }

  function handleChatSubmit(e) {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    if (!accessCheck.allowed) {
      setBannerNotice(
        accessCheck.reason || "No tienes permiso para escribir en este Live."
      );
      return;
    }
    onSendChat?.(text);
    setChatInput("");
  }

  async function translateMessage(msgId, text, targetLang) {
    if (!apiUrl || !text) return;
    setTranslatingId(msgId);
    try {
      const res = await fetch(`${apiUrl}/api/ai/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, targetLang }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.translatedText) {
        setTranslatedById((prev) => ({ ...prev, [msgId]: data.translatedText }));
      }
    } finally {
      setTranslatingId("");
    }
  }

  async function handleAskAiReply() {
    if (!apiUrl) return;
    const lastBuyerMsg = [...chatMessages].reverse().find((m) => m.text);
    setAiReplyLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/ai/assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "LIVE_CHAT_REPLY",
          payload: {
            countryCode: country?.code || "GT",
            currencyCode: country?.currency || "GTQ",
            itemTitle: selectedItem?.title || "Artículo en subasta",
            currentBid: formatCountryMoney(currentBidUsd, country),
            buyerMessage:
              lastBuyerMsg?.text || "¿Cuánto cuesta el envío y cómo pago?",
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      const suggested =
        data?.result?.reply ||
        data?.result?.summary ||
        data?.reply ||
        "¡Hola! El envío es combinado y tu pago queda protegido en Escrow hasta la entrega.";
      onSendChat?.(`🤖 IA Vendedor: ${suggested}`);
    } finally {
      setAiReplyLoading(false);
    }
  }

  async function handleSubmitFeedback(e) {
    e.preventDefault();
    setFbNotice("");
    if (!apiUrl) {
      setFbNotice("Configura VITE_API_URL para guardar feedback.");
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
      setFbNotice("¡Feedback publicado en la reputación del vendedor!");
      await loadSellerFeedback(activeSellerId);
    } catch (err) {
      setFbNotice(err.message);
    }
  }

  async function handleReportUnpaid(e) {
    e.preventDefault();
    setModerationMsg("");
    if (!apiUrl || !targetBuyerEmail.trim()) return;
    try {
      const res = await fetch(`${apiUrl}/api/live/unpaid-strike`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyerEmail: targetBuyerEmail.trim(),
          listingId: selectedItem?.dbId || null,
          amountDue: Number((currentBidUsd * (country?.rate || 1)).toFixed(2)),
          currencyCode: country?.currency || "GTQ",
          reason:
            targetBuyerReason.trim() ||
            "Incumplimiento de pago tras ganar subasta en vivo.",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setModerationMsg(data.error || "No se pudo registrar el impago.");
        return;
      }
      setModerationMsg(
        data.sanctioned
          ? `⚠️ ${data.buyerEmail} superó 2 impagos (${data.unpaidStrikes}) y quedó SANCIONADO automáticamente.`
          : `Strike Unpaid #${data.unpaidStrikes} registrado para ${data.buyerEmail}.`
      );
      setTargetBuyerEmail("");
      setTargetBuyerReason("");
    } catch (err) {
      setModerationMsg(err.message);
    }
  }

  async function handleBlockBuyer() {
    setModerationMsg("");
    if (!apiUrl || !targetBuyerEmail.trim()) return;
    try {
      const res = await fetch(`${apiUrl}/api/sellers/blocked-buyers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          buyerEmail: targetBuyerEmail.trim(),
          reason:
            targetBuyerReason.trim() || "Bloqueado por el vendedor en Live.",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setModerationMsg(data.error || "No se pudo bloquear al comprador.");
        return;
      }
      setModerationMsg(`🚫 ${targetBuyerEmail.trim()} bloqueado de tus Lives.`);
      setTargetBuyerEmail("");
      setTargetBuyerReason("");
      await loadBlockedBuyers();
    } catch (err) {
      setModerationMsg(err.message);
    }
  }

  async function handleUnblockBuyer(buyerUserId) {
    if (!apiUrl || !buyerUserId) return;
    await fetch(`${apiUrl}/api/sellers/blocked-buyers/${buyerUserId}`, {
      method: "DELETE",
    }).catch(() => {});
    await loadBlockedBuyers();
  }

  const embedUrl = buildEmbedUrl(
    currentSession?.stream_embed_url || streamEmbedInput
  );
  const sellerName =
    currentSession?.host_name ||
    currentUser?.name ||
    country?.hostName ||
    "Vendedor SubastaLatam";
  const sellerInitials = sellerName
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const visibleChatMessages = (chatMessages || []).slice(-5);
  const isUrgentCountdown =
    timerRunning && lotState === "LIVE" && secondsLeft <= 5;
  const ratingValue = Number(sellerFeedback.summary?.avgRating || 5.0);

  return (
    <section
      style={{
        background: "#090b10",
        color: "#f8fafc",
        borderRadius: 20,
        padding: 16,
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
        display: "flex",
        flexDirection: "column",
        gap: 14,
      }}
    >
      <style>{`
        @keyframes slFloatIcon {
          0% { transform: translateY(0) scale(0.85); opacity: 0.95; }
          100% { transform: translateY(-210px) scale(1.35); opacity: 0; }
        }
        @keyframes slMarqueeScroll {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        .sl-marquee-track {
          display: inline-flex;
          white-space: nowrap;
          animation: slMarqueeScroll 18s linear infinite;
        }
        .sl-live-cinema-grid {
          display: grid;
          grid-template-columns: 270px minmax(330px, 430px) minmax(300px, 1fr);
          gap: 16px;
          align-items: start;
        }
        @media (max-width: 1120px) {
          .sl-live-cinema-grid {
            grid-template-columns: minmax(300px, 430px) minmax(280px, 1fr);
          }
          .sl-live-about-col {
            grid-column: 1 / -1;
            order: 3;
          }
        }
        @media (max-width: 780px) {
          .sl-live-cinema-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>

      {/* BARRA SUPERIOR ESTILO EBAY LIVE */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
          paddingBottom: 12,
          borderBottom: "1px solid rgba(255,255,255,0.1)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              padding: "4px 10px",
              borderRadius: 999,
              background: "#e11d48",
              color: "#fff",
              fontSize: 11,
              fontWeight: 900,
              letterSpacing: "0.04em",
            }}
          >
            <Radio size={12} /> SUBASTALATAM LIVE
          </span>
          <h1
            style={{
              margin: 0,
              fontSize: 17,
              fontWeight: 800,
              color: "#ffffff",
            }}
          >
            {currentSession?.title ||
              country?.eventTitle ||
              "Subasta En Vivo SubastaLatam"}
          </h1>
          <span style={{ fontSize: 12, color: "#94a3b8" }}>
            {country?.flag} {country?.name} · Solo subasta en vivo (sin contraofertas)
          </span>
        </div>

        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              background: "rgba(255,255,255,0.08)",
              padding: "4px 8px",
              borderRadius: 999,
              fontSize: 11.5,
            }}
          >
            <Globe size={13} color="#60a5fa" />
            {[
              { id: "OFF", label: "Original" },
              { id: "es", label: "ES" },
              { id: "en", label: "EN" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTranslateTarget(opt.id)}
                style={{
                  border: "none",
                  borderRadius: 999,
                  padding: "3px 8px",
                  cursor: "pointer",
                  fontSize: 11,
                  fontWeight: 800,
                  background:
                    translateTarget === opt.id ? "#2563eb" : "transparent",
                  color: "#ffffff",
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {onOpenAnalytics && (
            <button
              type="button"
              onClick={onOpenAnalytics}
              style={{
                background: "rgba(255,255,255,0.1)",
                color: "#fff",
                border: "1px solid rgba(255,255,255,0.16)",
                borderRadius: 999,
                padding: "6px 12px",
                fontSize: 12,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                cursor: "pointer",
              }}
            >
              <BarChart3 size={13} /> Analítica IA
            </button>
          )}

          {isHostCapable && !myLiveSession && (
            <button
              type="button"
              disabled={sessionBusy}
              onClick={handleStartMyLive}
              style={{
                background: "#e11d48",
                color: "#fff",
                border: "none",
                borderRadius: 999,
                padding: "7px 14px",
                fontSize: 12,
                fontWeight: 900,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                cursor: "pointer",
              }}
            >
              <Radio size={13} />
              {sessionBusy ? "Abriendo..." : "Abrir mi Live"}
            </button>
          )}

          {isHostCapable && myLiveSession && (
            <button
              type="button"
              disabled={sessionBusy}
              onClick={handleEndMyLive}
              style={{
                background: "#334155",
                color: "#fff",
                border: "1px solid rgba(255,255,255,0.2)",
                borderRadius: 999,
                padding: "7px 14px",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
              }}
            >
              Finalizar Live #{myLiveSession.id}
            </button>
          )}
        </div>
      </div>

      {/* Selector de múltiples salas Live simultáneas */}
      {activeSessions.length > 1 && (
        <div
          style={{
            display: "flex",
            gap: 8,
            overflowX: "auto",
            paddingBottom: 2,
          }}
        >
          {activeSessions.map((sess) => {
            const isSel = Number(currentSession?.id) === Number(sess.id);
            return (
              <button
                key={sess.id}
                type="button"
                onClick={() => {
                  setCurrentSession(sess);
                  if (sess.stream_banner_text)
                    setStreamBannerText(sess.stream_banner_text);
                }}
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  border: isSel
                    ? "1.5px solid #e11d48"
                    : "1px solid rgba(255,255,255,0.16)",
                  background: isSel
                    ? "rgba(225,29,72,0.2)"
                    : "rgba(255,255,255,0.06)",
                  color: "#fff",
                  cursor: "pointer",
                  fontSize: 12,
                  whiteSpace: "nowrap",
                }}
              >
                🔴 {sess.host_name} ({sess.country_code}) · {sess.title}
              </button>
            );
          })}
        </div>
      )}

      {(sessionError || !accessCheck.allowed || bannerNotice) && (
        <div style={{ display: "grid", gap: 6 }}>
          {sessionError && (
            <div
              style={{
                background: "rgba(239,68,68,0.18)",
                border: "1px solid rgba(248,113,113,0.45)",
                color: "#fecaca",
                padding: "9px 12px",
                borderRadius: 12,
                fontSize: 12.5,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <AlertTriangle size={15} />
              <span>{sessionError}</span>
            </div>
          )}
          {!accessCheck.allowed && (
            <div
              style={{
                background: "rgba(239,68,68,0.2)",
                border: "1px solid rgba(248,113,113,0.5)",
                color: "#fecaca",
                padding: "9px 12px",
                borderRadius: 12,
                fontSize: 12.5,
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <Ban size={15} />
              <span>
                <strong>Acceso restringido:</strong>{" "}
                {accessCheck.reason ||
                  "Tu cuenta está bloqueada por el vendedor o sancionada por superar 2 compras unpaid."}
              </span>
            </div>
          )}
          {bannerNotice && (
            <div
              style={{
                background: "rgba(37,99,235,0.22)",
                border: "1px solid rgba(96,165,250,0.4)",
                color: "#dbeafe",
                padding: "8px 12px",
                borderRadius: 12,
                fontSize: 12.5,
              }}
            >
              {bannerNotice}
            </div>
          )}
        </div>
      )}

      {/* ESCENARIO 3 COLUMNAS ESTILO EBAY LIVE */}
      <div className="sl-live-cinema-grid">
        {/* COLUMNA 1: ABOUT / ACERCA DEL VENDEDOR */}
        <aside
          className="sl-live-about-col"
          style={{
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.09)",
            borderRadius: 16,
            padding: 16,
            display: "flex",
            flexDirection: "column",
            gap: 16,
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 800, color: "#fff" }}>
            Acerca del vendedor
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: "50%",
                  background: "linear-gradient(135deg, #22c55e, #2563eb)",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 900,
                  fontSize: 15,
                  color: "#fff",
                  flexShrink: 0,
                  border: "2px solid rgba(255,255,255,0.25)",
                }}
              >
                {sellerInitials}
              </div>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 14,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {sellerName}
                </div>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>
                  {followersCount.toLocaleString()} seguidores
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setFollowingSeller((prev) => {
                  setFollowersCount((c) => (prev ? c - 1 : c + 1));
                  return !prev;
                });
              }}
              style={{
                background: followingSeller
                  ? "rgba(255,255,255,0.14)"
                  : "#ffffff",
                color: followingSeller ? "#ffffff" : "#090b10",
                border: "none",
                borderRadius: 999,
                padding: "7px 14px",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                flexShrink: 0,
              }}
            >
              {followingSeller ? (
                <UserCheck size={13} />
              ) : (
                <UserPlus size={13} />
              )}
              {followingSeller ? "Siguiendo" : "Seguir"}
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 8,
              paddingTop: 6,
              borderTop: "1px solid rgba(255,255,255,0.08)",
            }}
          >
            <button
              type="button"
              onClick={() => setRightTab("feedback")}
              style={{
                background: "transparent",
                border: "none",
                color: "#fff",
                textAlign: "left",
                padding: 0,
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Positivo</div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  textDecoration: "underline",
                  color: "#4ade80",
                }}
              >
                {sellerFeedback.summary.positive}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("feedback")}
              style={{
                background: "transparent",
                border: "none",
                color: "#fff",
                textAlign: "left",
                padding: 0,
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Neutral</div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  textDecoration: "underline",
                  color: "#e2e8f0",
                }}
              >
                {sellerFeedback.summary.neutral}
              </div>
            </button>
            <button
              type="button"
              onClick={() => setRightTab("feedback")}
              style={{
                background: "transparent",
                border: "none",
                color: "#fff",
                textAlign: "left",
                padding: 0,
                cursor: "pointer",
              }}
            >
              <div style={{ fontSize: 11.5, color: "#94a3b8" }}>Negativo</div>
              <div
                style={{
                  fontSize: 15,
                  fontWeight: 800,
                  textDecoration: "underline",
                  color: "#f87171",
                }}
              >
                {sellerFeedback.summary.negative}
              </div>
            </button>
          </div>

          <div style={{ display: "grid", gap: 10, fontSize: 12.5 }}>
            {[
              { label: "Descripción exacta", val: ratingValue },
              {
                label: "Costo de envío justo",
                val: Math.max(4.6, Number((ratingValue - 0.1).toFixed(1))),
              },
              { label: "Rapidez de envío", val: 5.0 },
              { label: "Comunicación", val: ratingValue },
            ].map((row) => (
              <div
                key={row.label}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 64px 26px",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <span style={{ color: "#cbd5e1" }}>{row.label}</span>
                <div
                  style={{
                    height: 4,
                    borderRadius: 99,
                    background: "rgba(255,255,255,0.16)",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: `${Math.min(100, (row.val / 5) * 100)}%`,
                      height: "100%",
                      background: "#ffffff",
                      borderRadius: 99,
                    }}
                  />
                </div>
                <span
                  style={{ textAlign: "right", fontWeight: 700, color: "#f8fafc" }}
                >
                  {row.val.toFixed(1)}
                </span>
              </div>
            ))}
          </div>

          <div
            style={{
              fontSize: 12,
              color: "#94a3b8",
              display: "grid",
              gap: 4,
              paddingTop: 6,
              borderTop: "1px solid rgba(255,255,255,0.08)",
            }}
          >
            <div>
              Ubicación:{" "}
              <strong style={{ color: "#f8fafc" }}>
                {country?.flag} {country?.name || "Guatemala"}
              </strong>
            </div>
            <div>
              Garantía:{" "}
              <strong style={{ color: "#4ade80" }}>
                Escrow + Video SHA-256
              </strong>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedItem && onInspectItemInMarketplace) {
                onInspectItemInMarketplace(selectedItem);
              }
            }}
            style={{
              width: "100%",
              padding: "10px 14px",
              borderRadius: 999,
              background: "transparent",
              color: "#4ade80",
              border: "1.5px solid #22c55e",
              fontWeight: 800,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Ver tienda en Marketplace (y contraofertas)
          </button>

          {(proofStatusText || localProofMsg) && (
            <div
              style={{
                fontSize: 11.5,
                color: "#93c5fd",
                background: "rgba(37,99,235,0.14)",
                border: "1px solid rgba(96,165,250,0.3)",
                padding: "8px 10px",
                borderRadius: 10,
                display: "flex",
                alignItems: "center",
                gap: 6,
              }}
            >
              <ShieldCheck size={14} />
              <span>{localProofMsg || proofStatusText}</span>
            </div>
          )}
        </aside>

        {/* COLUMNA 2: VIDEO VERTICAL 9:16 (LAYOUT EXACTO DE TUS 4 CAPTURAS EBAY LIVE) */}
        <div
          style={{
            position: "relative",
            width: "100%",
            aspectRatio: "9 / 15",
            minHeight: 610,
            maxHeight: 750,
            borderRadius: 18,
            overflow: "hidden",
            background: "#000000",
            border: "1px solid rgba(255,255,255,0.14)",
            boxShadow: "0 18px 44px rgba(0,0,0,0.55)",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          {/* VIDEO EN VIVO SIEMPRE MONTADO */}
          <video
            ref={videoPreviewRef}
            autoPlay
            playsInline
            muted
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: cameraActive ? "block" : "none",
              transform: mirrorVideo ? "scaleX(-1)" : "none",
              background: "#000",
            }}
          />

          {!cameraActive && embedUrl && (
            <iframe
              src={embedUrl}
              title="Transmisión SubastaLatam Live"
              allow="autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                border: 0,
              }}
            />
          )}

          {!cameraActive && !embedUrl && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "radial-gradient(circle at 50% 35%, #1e293b 0%, #090b10 75%)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: 24,
                textAlign: "center",
                gap: 12,
              }}
            >
              <div
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: "50%",
                  background: "rgba(34,197,94,0.16)",
                  border: "1.5px solid rgba(34,197,94,0.45)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <Camera size={30} color="#4ade80" />
              </div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>
                {isHostCapable
                  ? "Enciende tu cámara para iniciar el Live"
                  : "Esperando transmisión del vendedor"}
              </div>
              <div style={{ fontSize: 12.5, color: "#94a3b8", maxWidth: 280 }}>
                {isHostCapable
                  ? "Muestra el producto en cámara y pulsa 'Iniciar subasta' en la cabina cuando quieras arrancar el reloj."
                  : "El vendedor está mostrando el próximo producto."}
              </div>
              {isHostCapable && (
                <button
                  type="button"
                  onClick={toggleCameraAndAudio}
                  style={{
                    background: "#4ade80",
                    color: "#052e16",
                    border: "none",
                    borderRadius: 999,
                    padding: "10px 20px",
                    fontWeight: 900,
                    fontSize: 13,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    marginTop: 4,
                  }}
                >
                  <Video size={16} /> Encender cámara + audio
                </button>
              )}
            </div>
          )}

          {/* Gradiente inferior para lectura perfecta */}
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              background:
                "linear-gradient(180deg, rgba(0,0,0,0.4) 0%, transparent 22%, transparent 48%, rgba(0,0,0,0.88) 100%)",
            }}
          />

          {/* Corazones y gestos flotantes */}
          {floatingIcons.map((icon) => (
            <span
              key={icon.id}
              aria-hidden="true"
              style={{
                position: "absolute",
                bottom: 160,
                left: `${icon.leftPct}%`,
                fontSize: 28,
                pointerEvents: "none",
                zIndex: 14,
                animation: "slFloatIcon 2.2s ease-out forwards",
              }}
            >
              {icon.emoji}
            </span>
          ))}

          {/* ZONA SUPERIOR DEL VIDEO: Mute + CC + Subtítulos en vivo + Píldora derecha */}
          <div
            style={{
              position: "relative",
              zIndex: 10,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "flex-start",
              gap: 8,
              padding: 12,
            }}
          >
            {/* Izquierda: Audio + CC + Espejo */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                aria-label="Audio del streaming"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: "50%",
                  border: "none",
                  background: "rgba(15,23,42,0.7)",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowCaptions((c) => !c);
                  onToggleCaptions?.();
                }}
                title="Subtítulos en vivo (CC)"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: "50%",
                  border: showCaptions
                    ? "1.5px solid #4ade80"
                    : "none",
                  background: showCaptions
                    ? "rgba(22,163,74,0.8)"
                    : "rgba(15,23,42,0.7)",
                  color: "#fff",
                  display: "grid",
                  placeItems: "center",
                  cursor: "pointer",
                }}
              >
                <Captions size={16} />
              </button>

              {cameraActive && isHostCapable && (
                <button
                  type="button"
                  onClick={() => setMirrorVideo((m) => !m)}
                  title="Voltear espejo"
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: "50%",
                    border: "none",
                    background: mirrorVideo
                      ? "rgba(37,99,235,0.85)"
                      : "rgba(15,23,42,0.7)",
                    color: "#fff",
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <FlipHorizontal size={15} />
                </button>
              )}
            </div>

            {/* Centro superior: Subtítulos en vivo (CC) o Toast rápido de ganador (NO bloquea el Live!) */}
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
              {showCaptions && liveCaptionText && (
                <div
                  style={{
                    background: "rgba(9, 11, 16, 0.78)",
                    color: "#ffffff",
                    padding: "7px 11px",
                    borderRadius: 10,
                    fontSize: 12,
                    lineHeight: 1.35,
                    maxWidth: "100%",
                  }}
                >
                  {liveCaptionText}
                </div>
              )}

              {lastWinnerBanner && (
                <div
                  style={{
                    width: "100%",
                    background: "rgba(9, 11, 16, 0.9)",
                    border: "1.5px solid #facc15",
                    borderRadius: 12,
                    padding: "8px 10px",
                    textAlign: "center",
                    display: "grid",
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 900, color: "#fde047" }}>
                    🎈👑 ¡GANÓ {lastWinnerBanner.winnerName}! ({lastWinnerBanner.amountFormatted})
                  </div>
                  <div style={{ display: "flex", gap: 6, justifyContent: "center", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => printThermalPos80mm(lastWinnerBanner)}
                      style={{
                        background: "#facc15",
                        color: "#0f172a",
                        border: "none",
                        borderRadius: 999,
                        padding: "4px 9px",
                        fontSize: 11,
                        fontWeight: 900,
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                      }}
                    >
                      <Printer size={11} /> POS 80mm
                    </button>
                    {isHostCapable && (
                      <button
                        type="button"
                        onClick={handleNextProductImmediately}
                        style={{
                          background: "#4ade80",
                          color: "#052e16",
                          border: "none",
                          borderRadius: 999,
                          padding: "4px 10px",
                          fontSize: 11,
                          fontWeight: 900,
                          cursor: "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <SkipForward size={11} /> Siguiente lote
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Derecha: Píldora vertical estilo eBay Live (Viewers, Items, Wallet, Gestos) */}
            <div
              style={{
                background: "rgba(15,23,42,0.68)",
                backdropFilter: "blur(8px)",
                borderRadius: 999,
                padding: "9px 7px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 10,
                fontSize: 10.5,
                fontWeight: 700,
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
                <span style={{ color: "#4ade80", fontSize: 10 }}>●</span>
                <span>{viewersCount}</span>
              </div>

              <button
                type="button"
                onClick={() => setRightTab("items")}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#fff",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 2,
                  padding: 0,
                  fontSize: 10,
                }}
              >
                <Package size={15} />
                <span>Lotes</span>
              </button>

              <button
                type="button"
                onClick={() => setRightTab(isHostCapable ? "studio" : "feedback")}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#fff",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 2,
                  padding: 0,
                  fontSize: 10,
                }}
              >
                <Wallet size={15} />
                <span>Pago</span>
              </button>

              {GESTURE_ICONS.slice(1).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => handleSendGesture(g)}
                  title={g.label}
                  style={{
                    background: "transparent",
                    border: "none",
                    fontSize: 15,
                    cursor: "pointer",
                    padding: 0,
                    lineHeight: 1,
                  }}
                >
                  {g.emoji}
                </button>
              ))}
            </div>
          </div>

          {/* ZONA INFERIOR: CHAT -> COMENTAR + CORAZÓN -> MARQUESINA -> TARJETA SUBASTA VERDE */}
          <div
            style={{
              position: "relative",
              zIndex: 10,
              padding: "0 12px 12px",
              display: "flex",
              flexDirection: "column",
              gap: 7,
            }}
          >
            {/* Chat transparente tipo eBay Live / TikTok */}
            <div
              style={{
                maxHeight: 112,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              {visibleChatMessages.map((msg, idx) => {
                const msgId = msg.id || `m-${idx}`;
                const shownText = translatedById[msgId] || msg.text;
                return (
                  <div
                    key={msgId}
                    style={{
                      display: "flex",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 6,
                      textShadow: "0 1px 4px rgba(0,0,0,0.95)",
                      fontSize: 12.5,
                      lineHeight: 1.25,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 11, color: "#cbd5e1", fontWeight: 700 }}>
                        {msg.sender || "Comprador"}
                      </div>
                      <div style={{ color: "#ffffff", fontWeight: 600 }}>
                        {shownText}
                      </div>
                    </div>
                    {apiUrl && (
                      <button
                        type="button"
                        disabled={translatingId === msgId}
                        onClick={() =>
                          translateMessage(
                            msgId,
                            msg.text,
                            translateTarget === "OFF" ? "en" : translateTarget
                          )
                        }
                        style={{
                          background: "rgba(0,0,0,0.45)",
                          border: "none",
                          color: "#93c5fd",
                          borderRadius: 6,
                          padding: "1px 5px",
                          fontSize: 10,
                          cursor: "pointer",
                          flexShrink: 0,
                        }}
                      >
                        {translatingId === msgId ? "..." : "EN/ES"}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Píldora "Agrega un comentario..." con corazón integrado (exacta a eBay Live) */}
            <form
              onSubmit={handleChatSubmit}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                background: "rgba(15,23,42,0.68)",
                border: "1px solid rgba(255,255,255,0.28)",
                borderRadius: 999,
                padding: "4px 8px 4px 14px",
              }}
            >
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Agrega un comentario..."
                style={{
                  flex: 1,
                  background: "transparent",
                  color: "#fff",
                  border: "none",
                  outline: "none",
                  fontSize: 12.5,
                }}
              />
              {chatInput.trim() && (
                <button
                  type="submit"
                  aria-label="Enviar comentario"
                  style={{
                    background: "#4ade80",
                    color: "#052e16",
                    border: "none",
                    borderRadius: 999,
                    width: 28,
                    height: 28,
                    display: "grid",
                    placeItems: "center",
                    cursor: "pointer",
                  }}
                >
                  <Send size={13} />
                </button>
              )}
              {isHostCapable && (
                <button
                  type="button"
                  disabled={aiReplyLoading}
                  onClick={handleAskAiReply}
                  title="Sugerir respuesta IA"
                  style={{
                    background: "rgba(255,255,255,0.1)",
                    border: "none",
                    color: "#fde047",
                    borderRadius: 999,
                    padding: "4px 7px",
                    fontSize: 10.5,
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 3,
                  }}
                >
                  <Sparkles size={11} /> IA
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSendGesture(GESTURE_ICONS[0])}
                aria-label="Enviar corazón"
                title={`Me gusta (${likesCount})`}
                style={{
                  background: "transparent",
                  border: "none",
                  color: "#ffffff",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                  cursor: "pointer",
                  padding: "4px 4px",
                }}
              >
                <Heart size={18} color="#ffffff" fill="#ffffff" />
              </button>
            </form>

            {/* Marquesina deslizante en vivo (exacta a eBay Live encima de la tarjeta) */}
            {streamBannerText && (
              <div
                style={{
                  overflow: "hidden",
                  width: "100%",
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  color: "#e2e8f0",
                  textTransform: "uppercase",
                  textShadow: "0 1px 3px rgba(0,0,0,0.9)",
                }}
              >
                <div className="sl-marquee-track">
                  <span style={{ paddingRight: 36 }}>{streamBannerText}</span>
                  <span style={{ paddingRight: 36 }}>{streamBannerText}</span>
                </div>
              </div>
            )}

            {/* TARJETA FLOTANTE DEL LOTE (EXACTA A EBAY LIVE — SOLO CUANDO EL VENDEDOR LA ACTIVA) */}
            {auctionOverlayVisible && selectedItem && (
              <div
                style={{
                  background: "rgba(18, 20, 26, 0.94)",
                  backdropFilter: "blur(10px)",
                  border: isUrgentCountdown
                    ? "1.5px solid #ef4444"
                    : "1px solid rgba(255,255,255,0.16)",
                  borderRadius: 16,
                  padding: "11px 13px",
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: "#f1f5f9",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    #{selectedItem.itemCode || selectedItem.id} -{" "}
                    {selectedItem.title}
                  </div>
                  <button
                    type="button"
                    title="Ver producto en Marketplace"
                    onClick={() => onInspectItemInMarketplace?.(selectedItem)}
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "#ffffff",
                      cursor: "pointer",
                      padding: 2,
                      display: "grid",
                      placeItems: "center",
                    }}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>

                <div style={{ fontSize: 18, fontWeight: 900, color: "#fff" }}>
                  {formatCountryMoney(currentBidUsd, country)}
                </div>

                <div style={{ fontSize: 12, color: "#cbd5e1" }}>
                  {formatCountryMoney(baseShipUsd, country)} envío
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    fontSize: 12.5,
                    minHeight: 18,
                  }}
                >
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontWeight: 700,
                      color: highestBidEntry ? "#4ade80" : "#94a3b8",
                    }}
                  >
                    {highestBidEntry ? (
                      <>
                        <Trophy size={13} color="#4ade80" />
                        {highestBidEntry.bidderName}{" "}
                        {lotState === "WON" ? "¡ganó!" : "va ganando"}
                      </>
                    ) : lotState === "ENDED_NO_BIDS" ? (
                      "Sin pujas en este lote"
                    ) : (
                      "Sé el primero en pujar"
                    )}
                  </span>

                  <span
                    style={{
                      fontWeight: 900,
                      fontVariantNumeric: "tabular-nums",
                      fontSize: 13.5,
                      color:
                        isUrgentCountdown ||
                        lotState === "ENDED_NO_BIDS" ||
                        lotState === "WON"
                          ? "#f87171"
                          : timerRunning
                          ? "#ffffff"
                          : "#fbbf24",
                    }}
                  >
                    {lotState === "WON" || lotState === "ENDED_NO_BIDS"
                      ? "00:00"
                      : timerRunning
                      ? formatClock(secondsLeft)
                      : `LISTO ${formatClock(secondsLeft)}`}
                  </span>
                </div>

                {showMaxBidBox && lotState === "LIVE" && timerRunning && (
                  <form
                    onSubmit={handleSubmitMaxBid}
                    style={{ display: "flex", gap: 6, marginTop: 2 }}
                  >
                    <input
                      type="number"
                      step="0.01"
                      value={maxBidLocal}
                      onChange={(e) => setMaxBidLocal(e.target.value)}
                      placeholder={`Puja máx (${country?.currency || "GTQ"})`}
                      style={{
                        flex: 1,
                        background: "rgba(255,255,255,0.1)",
                        color: "#fff",
                        border: "1px solid rgba(255,255,255,0.22)",
                        borderRadius: 999,
                        padding: "6px 12px",
                        fontSize: 12,
                      }}
                    />
                    <button
                      type="submit"
                      style={{
                        background: "#4ade80",
                        color: "#052e16",
                        border: "none",
                        borderRadius: 999,
                        padding: "6px 12px",
                        fontWeight: 900,
                        fontSize: 12,
                        cursor: "pointer",
                      }}
                    >
                      Fijar
                    </button>
                  </form>
                )}

                {/* Botones estilo eBay Live: [Max bid] + [Bid $X.XX verde] / [Auction ended gris] */}
                <div style={{ display: "flex", gap: 8, marginTop: 3 }}>
                  <button
                    type="button"
                    disabled={!timerRunning || lotState !== "LIVE"}
                    onClick={() => setShowMaxBidBox((v) => !v)}
                    style={{
                      padding: "9px 14px",
                      borderRadius: 999,
                      border: "1px solid rgba(255,255,255,0.28)",
                      background: "transparent",
                      color:
                        timerRunning && lotState === "LIVE"
                          ? "#ffffff"
                          : "#64748b",
                      fontWeight: 700,
                      fontSize: 12.5,
                      cursor:
                        timerRunning && lotState === "LIVE"
                          ? "pointer"
                          : "not-allowed",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Puja máx
                  </button>

                  {lotState === "PAYMENT_FAILED" && onCheckoutRetry ? (
                    <button
                      type="button"
                      onClick={onCheckoutRetry}
                      style={{
                        flex: 1,
                        padding: "9px 14px",
                        borderRadius: 999,
                        border: "none",
                        background: "#ef4444",
                        color: "#fff",
                        fontWeight: 900,
                        fontSize: 13,
                        cursor: "pointer",
                      }}
                    >
                      Reintentar precobro
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={
                        !timerRunning ||
                        lotState !== "LIVE" ||
                        !accessCheck.allowed
                      }
                      onClick={handleQuickBid}
                      style={{
                        flex: 1,
                        padding: "10px 14px",
                        borderRadius: 999,
                        border: "none",
                        background:
                          timerRunning && lotState === "LIVE"
                            ? "#4ade80"
                            : "rgba(255,255,255,0.22)",
                        color:
                          timerRunning && lotState === "LIVE"
                            ? "#052e16"
                            : "#94a3b8",
                        fontWeight: 900,
                        fontSize: 13.5,
                        cursor:
                          timerRunning && lotState === "LIVE"
                            ? "pointer"
                            : "default",
                      }}
                    >
                      {lotState === "WON"
                        ? "Vendido · Sold out"
                        : lotState === "ENDED_NO_BIDS"
                        ? "Subasta terminada"
                        : timerRunning && lotState === "LIVE"
                        ? `Pujar ${formatCountryMoney(nextBidUsd, country)}`
                        : "Esperando inicio del vendedor"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* COLUMNA 3: CABINA DEL VENDEDOR + MIS PRODUCTOS DEL MARKETPLACE + FEEDBACK + IMPAGOS */}
        <div
          style={{
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.09)",
            borderRadius: 16,
            padding: 14,
            display: "flex",
            flexDirection: "column",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {isHostCapable && (
              <button
                type="button"
                onClick={() => setRightTab("studio")}
                style={{
                  padding: "7px 11px",
                  borderRadius: 999,
                  border: "none",
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: "pointer",
                  background:
                    rightTab === "studio" ? "#4ade80" : "rgba(255,255,255,0.08)",
                  color: rightTab === "studio" ? "#052e16" : "#fff",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <Crown size={13} /> Cabina
              </button>
            )}
            <button
              type="button"
              onClick={() => setRightTab("items")}
              style={{
                padding: "7px 11px",
                borderRadius: 999,
                border: "none",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
                background:
                  rightTab === "items" ? "#4ade80" : "rgba(255,255,255,0.08)",
                color: rightTab === "items" ? "#052e16" : "#fff",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <Package size={13} /> Lotes ({sellerListings.length})
            </button>
            <button
              type="button"
              onClick={() => setRightTab("feedback")}
              style={{
                padding: "7px 11px",
                borderRadius: 999,
                border: "none",
                fontSize: 12,
                fontWeight: 800,
                cursor: "pointer",
                background:
                  rightTab === "feedback" ? "#4ade80" : "rgba(255,255,255,0.08)",
                color: rightTab === "feedback" ? "#052e16" : "#fff",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <ThumbsUp size={13} /> Feedback
            </button>
            {isHostCapable && (
              <button
                type="button"
                onClick={() => setRightTab("security")}
                style={{
                  padding: "7px 11px",
                  borderRadius: 999,
                  border: "none",
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: "pointer",
                  background:
                    rightTab === "security"
                      ? "#e11d48"
                      : "rgba(255,255,255,0.08)",
                  color: "#fff",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <Ban size={13} /> Impagos
              </button>
            )}
          </div>

          {/* TAB CABINA DEL VENDEDOR */}
          {rightTab === "studio" && isHostCapable && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {/* 1. Cámara y Micrófono */}
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: 12,
                  display: "grid",
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "#e2e8f0" }}>
                  1. Cámara, audio y subtítulos (CC)
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={toggleCameraAndAudio}
                    style={{
                      flex: 1,
                      padding: "8px 12px",
                      borderRadius: 10,
                      border: "none",
                      background: cameraActive ? "#4ade80" : "#2563eb",
                      color: cameraActive ? "#052e16" : "#fff",
                      fontWeight: 900,
                      fontSize: 12.5,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    {cameraActive ? <Video size={14} /> : <VideoOff size={14} />}
                    {cameraActive ? "Cámara ON (Apagar)" : "Encender cámara"}
                  </button>
                  <button
                    type="button"
                    onClick={toggleMic}
                    style={{
                      padding: "8px 12px",
                      borderRadius: 10,
                      border: "1px solid rgba(255,255,255,0.16)",
                      background: micEnabled
                        ? "rgba(37,99,235,0.25)"
                        : "rgba(239,68,68,0.25)",
                      color: "#fff",
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                    }}
                  >
                    {micEnabled ? <Mic size={14} /> : <MicOff size={14} />}
                    {micEnabled ? "Mic ON" : "Mic OFF"}
                  </button>
                </div>

                {cameraDevices.length > 0 && (
                  <select
                    value={selectedCameraId}
                    onChange={(e) => handleSwitchCamera(e.target.value)}
                    style={{
                      background: "#0f172a",
                      color: "#f8fafc",
                      border: "1px solid rgba(255,255,255,0.18)",
                      borderRadius: 10,
                      padding: "7px 10px",
                      fontSize: 12,
                    }}
                  >
                    {cameraDevices.map((cam, idx) => (
                      <option key={cam.deviceId} value={cam.deviceId}>
                        {cam.label || `Cámara ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}

                <input
                  type="text"
                  value={streamEmbedInput}
                  onChange={(e) => setStreamEmbedInput(e.target.value)}
                  placeholder="Opcional: URL de YouTube Live / stream externo"
                  style={{
                    background: "#0f172a",
                    color: "#f8fafc",
                    border: "1px solid rgba(255,255,255,0.15)",
                    borderRadius: 10,
                    padding: "7px 10px",
                    fontSize: 12,
                  }}
                />
              </div>

              {/* 2. Elegir producto publicado del Marketplace y lanzarlo */}
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: 12,
                  display: "grid",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: "#e2e8f0" }}>
                    2. Tus productos del Marketplace
                  </span>
                  <button
                    type="button"
                    onClick={() => setAuctionOverlayVisible((v) => !v)}
                    style={{
                      background: "rgba(255,255,255,0.1)",
                      color: "#cbd5e1",
                      border: "none",
                      borderRadius: 999,
                      padding: "4px 9px",
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    {auctionOverlayVisible ? (
                      <EyeOff size={12} />
                    ) : (
                      <Eye size={12} />
                    )}
                    {auctionOverlayVisible ? "Ocultar" : "Mostrar"}
                  </button>
                </div>

                <select
                  value={selectedItem?.id || ""}
                  onChange={(e) => {
                    const found = sellerListings.find(
                      (l) => String(l.id) === String(e.target.value)
                    );
                    if (found) onSelectItem?.(found.id);
                  }}
                  style={{
                    background: "#0f172a",
                    color: "#f8fafc",
                    border: "1px solid rgba(255,255,255,0.18)",
                    borderRadius: 10,
                    padding: "8px 10px",
                    fontSize: 12.5,
                  }}
                >
                  {sellerListings.map((item) => (
                    <option key={item.id} value={item.id}>
                      #{item.itemCode || item.id} · {item.title}
                      {wonLotIds.includes(item.id) ? " (VENDIDO)" : ""}
                    </option>
                  ))}
                </select>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 8,
                  }}
                >
                  <input
                    type="number"
                    value={quickStartPriceLocal}
                    onChange={(e) => setQuickStartPriceLocal(e.target.value)}
                    placeholder={`Inicio (${country?.currency || "GTQ"})`}
                    style={{
                      background: "#0f172a",
                      color: "#f8fafc",
                      border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: 10,
                      padding: "7px 10px",
                      fontSize: 12,
                    }}
                  />
                  <input
                    type="number"
                    value={quickShippingLocal}
                    onChange={(e) => setQuickShippingLocal(e.target.value)}
                    placeholder={`Envío (${country?.currency || "GTQ"})`}
                    style={{
                      background: "#0f172a",
                      color: "#f8fafc",
                      border: "1px solid rgba(255,255,255,0.15)",
                      borderRadius: 10,
                      padding: "7px 10px",
                      fontSize: 12,
                    }}
                  />
                </div>

                <input
                  type="text"
                  value={quickMarqueeInput}
                  onChange={(e) => {
                    setQuickMarqueeInput(e.target.value);
                    setStreamBannerText(e.target.value);
                  }}
                  placeholder="Mensaje deslizante en el Live (ej: + envío combinado)"
                  style={{
                    background: "#0f172a",
                    color: "#f8fafc",
                    border: "1px solid rgba(255,255,255,0.15)",
                    borderRadius: 10,
                    padding: "7px 10px",
                    fontSize: 12,
                  }}
                />

                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => launchProductAuction(selectedItem, true)}
                    style={{
                      flex: 1,
                      padding: "9px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: "#4ade80",
                      color: "#052e16",
                      fontWeight: 900,
                      fontSize: 12.5,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                    }}
                  >
                    <Play size={14} /> Iniciar subasta de este lote
                  </button>
                  <button
                    type="button"
                    onClick={handleNextProductImmediately}
                    title="Saltar inmediatamente al siguiente producto"
                    style={{
                      padding: "9px 11px",
                      borderRadius: 10,
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: "rgba(255,255,255,0.08)",
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <SkipForward size={14} /> Siguiente
                  </button>
                </div>
              </div>

              {/* 3. Cronómetro en tiempo real (+10s, +30s, Reiniciar para incentivar puja) */}
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: 12,
                  display: "grid",
                  gap: 8,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: "#e2e8f0" }}>
                    3. Control del reloj ({formatClock(secondsLeft)})
                  </span>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 11.5,
                      color: "#cbd5e1",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={antiSniping}
                      onChange={(e) => setAntiSniping(e.target.checked)}
                    />
                    Anti-sniping (+10s)
                  </label>
                </div>

                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                  {TIMER_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => {
                        setDefaultDuration(sec);
                        if (!timerRunning) setSecondsLeft(sec);
                      }}
                      style={{
                        padding: "4px 9px",
                        borderRadius: 999,
                        border: "none",
                        fontSize: 11.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        background:
                          defaultDuration === sec
                            ? "#facc15"
                            : "rgba(255,255,255,0.1)",
                        color: defaultDuration === sec ? "#0f172a" : "#e2e8f0",
                      }}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={
                      timerRunning
                        ? () => setTimerRunning(false)
                        : handleStartOrResumeTimer
                    }
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: timerRunning ? "#f59e0b" : "#2563eb",
                      color: timerRunning ? "#0f172a" : "#fff",
                      fontWeight: 900,
                      fontSize: 12,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                    }}
                  >
                    {timerRunning ? <Pause size={13} /> : <Play size={13} />}
                    {timerRunning ? "Pausar" : "Arrancar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddTime(10)}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: "#1d4ed8",
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    +10s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddTime(30)}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: "#1d4ed8",
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    +30s
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRestartClockToIncentivize(defaultDuration)}
                    title="Reiniciar contador para incentivar la puja"
                    style={{
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "1px solid rgba(255,255,255,0.22)",
                      background: "rgba(255,255,255,0.08)",
                      color: "#fff",
                      fontWeight: 700,
                      fontSize: 11.5,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    <RotateCcw size={13} /> Reiniciar
                  </button>
                </div>

                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  Pujas en este lote: <strong style={{ color: "#fff" }}>{lotBids.length}</strong>{" "}
                  {highestBidEntry && (
                    <>
                      · Líder:{" "}
                      <strong style={{ color: "#4ade80" }}>
                        {highestBidEntry.bidderName} (
                        {formatCountryMoney(highestBidEntry.amountUsd, country)})
                      </strong>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  disabled={settling || !selectedItem}
                  onClick={() => handleFinishLotAtZero(true)}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    borderRadius: 10,
                    border: "none",
                    background: "linear-gradient(90deg, #facc15, #f59e0b)",
                    color: "#0f172a",
                    fontWeight: 900,
                    fontSize: 12,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  <Crown size={14} />
                  {settling
                    ? "Cerrando lote..."
                    : "Cerrar ya y adjudicar ganador"}
                </button>
              </div>
            </div>
          )}

          {/* TAB LOTES DEL MARKETPLACE */}
          {rightTab === "items" && (
            <div
              style={{
                display: "grid",
                gap: 8,
                maxHeight: 560,
                overflowY: "auto",
              }}
            >
              {sellerListings.map((item) => {
                const isSelected = selectedItem?.id === item.id;
                const isSold = wonLotIds.includes(item.id);
                const priceUsd = activeBidByItem[item.id] ?? item.basePriceUsd;
                return (
                  <div
                    key={item.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: 10,
                      borderRadius: 12,
                      border: isSelected
                        ? "1.5px solid #4ade80"
                        : "1px solid rgba(255,255,255,0.1)",
                      background: isSelected
                        ? "rgba(74,222,128,0.12)"
                        : "rgba(255,255,255,0.03)",
                      opacity: isSold ? 0.65 : 1,
                    }}
                  >
                    {item.image && (
                      <img
                        src={item.image}
                        alt={item.title}
                        style={{
                          width: 48,
                          height: 48,
                          borderRadius: 8,
                          objectFit: "cover",
                          flexShrink: 0,
                        }}
                      />
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 800,
                          fontSize: 13,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {item.title}
                      </div>
                      <div style={{ fontSize: 12, color: "#94a3b8" }}>
                        #{item.itemCode || item.id} ·{" "}
                        <strong style={{ color: "#fde047" }}>
                          {formatCountryMoney(priceUsd, country)}
                        </strong>
                        {isSold && (
                          <span style={{ color: "#4ade80", marginLeft: 6 }}>
                            · VENDIDO
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 5 }}>
                      {isHostCapable && (
                        <button
                          type="button"
                          onClick={() => launchProductAuction(item, true)}
                          style={{
                            padding: "6px 10px",
                            borderRadius: 8,
                            border: "none",
                            background: "#4ade80",
                            color: "#052e16",
                            fontWeight: 900,
                            fontSize: 11.5,
                            cursor: "pointer",
                          }}
                        >
                          Subastar
                        </button>
                      )}
                      <button
                        type="button"
                        title="Ver en Marketplace (y contraofertas si aplica)"
                        onClick={() => onInspectItemInMarketplace?.(item)}
                        style={{
                          padding: "6px 8px",
                          borderRadius: 8,
                          border: "1px solid rgba(255,255,255,0.18)",
                          background: "transparent",
                          color: "#fff",
                          cursor: "pointer",
                        }}
                      >
                        <ExternalLink size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB FEEDBACK */}
          {rightTab === "feedback" && (
            <div style={{ display: "grid", gap: 10 }}>
              <form
                onSubmit={handleSubmitFeedback}
                style={{
                  display: "grid",
                  gap: 8,
                  padding: 10,
                  borderRadius: 12,
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                  Calificar a {sellerName}
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => setFbSentiment("POSITIVE")}
                    style={{
                      flex: 1,
                      padding: "6px 8px",
                      borderRadius: 8,
                      border: "none",
                      background:
                        fbSentiment === "POSITIVE"
                          ? "#4ade80"
                          : "rgba(255,255,255,0.1)",
                      color: fbSentiment === "POSITIVE" ? "#052e16" : "#fff",
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                    }}
                  >
                    <ThumbsUp size={13} /> Positivo
                  </button>
                  <button
                    type="button"
                    onClick={() => setFbSentiment("NEGATIVE")}
                    style={{
                      flex: 1,
                      padding: "6px 8px",
                      borderRadius: 8,
                      border: "none",
                      background:
                        fbSentiment === "NEGATIVE"
                          ? "#ef4444"
                          : "rgba(255,255,255,0.1)",
                      color: "#fff",
                      fontWeight: 800,
                      fontSize: 12,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                    }}
                  >
                    <ThumbsDown size={13} /> Negativo
                  </button>
                </div>
                <input
                  type="text"
                  value={fbComment}
                  onChange={(e) => setFbComment(e.target.value)}
                  placeholder="Comentario sobre el producto y envío..."
                  style={{
                    background: "#0f172a",
                    color: "#fff",
                    border: "1px solid rgba(255,255,255,0.16)",
                    borderRadius: 8,
                    padding: "7px 10px",
                    fontSize: 12,
                  }}
                />
                <button
                  type="submit"
                  style={{
                    padding: "8px 12px",
                    borderRadius: 8,
                    border: "none",
                    background: "#2563eb",
                    color: "#fff",
                    fontWeight: 800,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  Publicar feedback
                </button>
                {fbNotice && (
                  <div style={{ fontSize: 12, color: "#86efac" }}>{fbNotice}</div>
                )}
              </form>

              <div
                style={{
                  display: "grid",
                  gap: 6,
                  maxHeight: 280,
                  overflowY: "auto",
                }}
              >
                {(sellerFeedback.feedback || []).length === 0 ? (
                  <div style={{ fontSize: 12, color: "#94a3b8" }}>
                    Aún no hay comentarios escritos para este vendedor.
                  </div>
                ) : (
                  sellerFeedback.feedback.map((fb) => (
                    <div
                      key={fb.id}
                      style={{
                        padding: 8,
                        borderRadius: 10,
                        background: "rgba(255,255,255,0.04)",
                        fontSize: 12,
                      }}
                    >
                      <strong>{fb.buyer_name || "Comprador"}</strong> ·{" "}
                      <span
                        style={{
                          color:
                            fb.sentiment === "NEGATIVE" ? "#f87171" : "#4ade80",
                          fontWeight: 800,
                        }}
                      >
                        {fb.sentiment}
                      </span>
                      {fb.comment && (
                        <div style={{ color: "#cbd5e1", marginTop: 2 }}>
                          {fb.comment}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB IMPAGOS Y BLOQUEOS */}
          {rightTab === "security" && isHostCapable && (
            <div style={{ display: "grid", gap: 10 }}>
              <form
                onSubmit={handleReportUnpaid}
                style={{
                  display: "grid",
                  gap: 8,
                  padding: 10,
                  borderRadius: 12,
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800 }}>
                  Reportar Unpaid (&gt;2 sanciona automático) o Bloquear
                </div>
                <input
                  type="email"
                  value={targetBuyerEmail}
                  onChange={(e) => setTargetBuyerEmail(e.target.value)}
                  placeholder="Correo del comprador"
                  style={{
                    background: "#0f172a",
                    color: "#fff",
                    border: "1px solid rgba(255,255,255,0.16)",
                    borderRadius: 8,
                    padding: "7px 10px",
                    fontSize: 12,
                  }}
                />
                <input
                  type="text"
                  value={targetBuyerReason}
                  onChange={(e) => setTargetBuyerReason(e.target.value)}
                  placeholder="Motivo (ej. No pagó lote ganador)"
                  style={{
                    background: "#0f172a",
                    color: "#fff",
                    border: "1px solid rgba(255,255,255,0.16)",
                    borderRadius: 8,
                    padding: "7px 10px",
                    fontSize: 12,
                  }}
                />
                <div style={{ display: "flex", gap: 6 }}>
                  <button
                    type="submit"
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "none",
                      background: "#f59e0b",
                      color: "#0f172a",
                      fontWeight: 900,
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    + Strike Unpaid
                  </button>
                  <button
                    type="button"
                    onClick={handleBlockBuyer}
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      borderRadius: 8,
                      border: "none",
                      background: "#e11d48",
                      color: "#fff",
                      fontWeight: 900,
                      fontSize: 12,
                      cursor: "pointer",
                    }}
                  >
                    Bloquear usuario
                  </button>
                </div>
                {moderationMsg && (
                  <div style={{ fontSize: 12, color: "#fde68a" }}>
                    {moderationMsg}
                  </div>
                )}
              </form>

              <div style={{ fontSize: 12, fontWeight: 700, color: "#cbd5e1" }}>
                Bloqueados en tus Lives ({blockedBuyers.length})
              </div>
              <div
                style={{
                  display: "grid",
                  gap: 6,
                  maxHeight: 220,
                  overflowY: "auto",
                }}
              >
                {blockedBuyers.length === 0 ? (
                  <div style={{ fontSize: 12, color: "#94a3b8" }}>
                    No tienes usuarios bloqueados.
                  </div>
                ) : (
                  blockedBuyers.map((b) => (
                    <div
                      key={b.id || b.buyer_user_id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        padding: "7px 10px",
                        borderRadius: 8,
                        background: "rgba(255,255,255,0.04)",
                        fontSize: 12,
                      }}
                    >
                      <span>{b.buyer_email || b.email}</span>
                      <button
                        type="button"
                        onClick={() => handleUnblockBuyer(b.buyer_user_id)}
                        style={{
                          background: "rgba(255,255,255,0.12)",
                          color: "#fff",
                          border: "none",
                          borderRadius: 6,
                          padding: "3px 8px",
                          fontSize: 11,
                          cursor: "pointer",
                        }}
                      >
                        Desbloquear
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
