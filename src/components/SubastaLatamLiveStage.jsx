import React, { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import {
  Radio,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Package,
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
  Wifi,
  WifiOff,
} from "lucide-react";
import { enqueueProofClip } from "../utils/proofQueue";
import { uploadProofClipWithRetry } from "../utils/uploadProofClip";
import { getAuthToken } from "../utils/authSession";
import { useLiveWebRtc } from "../utils/useLiveWebRtc";
import SocialInviteHub from "./SocialInviteHub";
import { SellerReputationBadge } from "./FeedbackModal";

const GESTURE_ICONS = [
  { id: "heart", emoji: "❤️", label: "Corazón" },
  { id: "fire", emoji: "🔥", label: "Fuego" },
  { id: "crown", emoji: "👑", label: "Corona" },
  { id: "clap", emoji: "👏", label: "Aplauso" },
  { id: "love", emoji: "😍", label: "Me encanta" },
  { id: "party", emoji: "🎉", label: "Fiesta" },
];

const TIMER_PRESETS = [15, 20, 30, 45, 60];
const RESET_TIMER_PRESETS = [5, 10, 15, 20, 30];
const BID_INCREMENT_PRESETS = [1, 5, 10, 25];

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

function isHighValuePropertyOrVehicle(item) {
  const cat = String(
    item?.category || item?.category_slug || item?.categorySlug || ""
  ).toLowerCase();
  const mode = String(item?.mode || item?.mode_label || "").toLowerCase();
  return (
    /casa|inmueble|propiedad|playa|veh[ií]culo|auto|carro|moto|truck|camion|suv|pickup|lote/.test(cat) ||
    mode.includes("alquiler") ||
    mode.includes("veh")
  );
}

function formatLocalAmount(amount, country) {
  const num = Number(amount || 0);
  const symbol = country?.symbol || "$";
  const hasDecimals = Math.abs(num - Math.round(num)) > 0.001;
  const formatted = num.toLocaleString("en-US", {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${symbol} ${formatted}`;
}


// Cargador seguro de livekit-client (soporta paquete instalado o CDN fallback sin romper Vite/Rollup)
async function loadLiveKitClient() {
  try {
    const pkgName = "livekit-client";
    const mod = await import(/* @vite-ignore */ pkgName);
    return mod;
  } catch {
    if (typeof window !== "undefined" && window.LivekitClient) {
      return window.LivekitClient;
    }
    return null;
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
  hasPaymentMethod = true,
  onRequirePaymentMethod,
}) {
  const isHostCapable = useMemo(() => {
    const role = String(currentUser?.role_type || "").toUpperCase();
    return Boolean(
      role === "ADMIN" ||
        currentUser?.can_broadcast_live ||
        currentUser?.can_sell
    );
  }, [currentUser]);

  const [previewAsBuyer, setPreviewAsBuyer] = useState(false);
  const showSellerConsole = isHostCapable && !previewAsBuyer;

  // Productos de mercado general para Subastas Live (excluye vehículos, casas y lotes)
  const sellerListings = useMemo(() => {
    const all = (Array.isArray(listings) ? listings : []).filter(
      (item) => !isHighValuePropertyOrVehicle(item)
    );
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

  // Múltiples salas Live simultáneas (máximo 1 por usuario en BD)
  const [activeSessions, setActiveSessions] = useState([]);
  const [currentSession, setCurrentSession] = useState(null);
  const [myLiveSession, setMyLiveSession] = useState(null);
  const [liveTitleInput, setLiveTitleInput] = useState(
    country?.eventTitle || "Subasta En Vivo SubastaLatam"
  );
  const [liveCoverUrl, setLiveCoverUrl] = useState("");
  const [livePromoBadge, setLivePromoBadge] = useState("ENVÍO COMBINADO");
  const [liveCategoryFilter, setLiveCategoryFilter] = useState("ALL");
  const [liveSearchQuery, setLiveSearchQuery] = useState("");
  const [coverOverridesBySession, setCoverOverridesBySession] = useState({});
  const [showCoverEditor, setShowCoverEditor] = useState(false);
  const [streamBannerText, setStreamBannerText] = useState(
    "ENVÍO COMBINADO DISPONIBLE · VENDEDOR VERIFICADO · + ENVÍO · SIGUE PARA MÁS OFERTAS"
  );
  const [streamEmbedInput, setStreamEmbedInput] = useState("");
  const [fallbackStreamUrl, setFallbackStreamUrl] = useState("");
  const [forceFallbackVideo, setForceFallbackVideo] = useState(false);
  const [showLobby, setShowLobby] = useState(true);
  const [autoFallbackTriggered, setAutoFallbackTriggered] = useState(false);
  const [sessionError, setSessionError] = useState("");
  const [sessionBusy, setSessionBusy] = useState(false);

  // Conexión WebSocket Socket.IO en tiempo real
  const socketRef = useRef(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsChatMessages, setWsChatMessages] = useState([]);
  const [remoteHostVideoLive, setRemoteHostVideoLive] = useState(false);

  // Regla de país: cada país ve únicamente su Live, excepto US que transmite para todos
  const activeCountryCode = useMemo(
    () =>
      String(
        currentSession?.country_code ||
          currentUser?.country_code ||
          country?.code ||
          "GT"
      )
        .trim()
        .toUpperCase(),
    [currentSession?.country_code, currentUser?.country_code, country?.code]
  );

  const activeRoomId = useMemo(() => {
    if (currentSession?.id) {
      return `session-${currentSession.id}`;
    }
    return activeCountryCode === "US"
      ? "country-US-global"
      : `country-${activeCountryCode}`;
  }, [currentSession?.id, activeCountryCode]);

  // Seguidores y espectadores REALES
  const [followingSeller, setFollowingSeller] = useState(false);
  const [followersCount, setFollowersCount] = useState(0);
  const [viewersCount, setViewersCount] = useState(1);

  // Control de acceso del comprador (bloqueado o >2 unpaid)
  const [accessCheck, setAccessCheck] = useState({
    allowed: true,
    blockedBySeller: false,
    isSanctionedUnpaid: false,
    unpaidStrikes: 0,
    reason: "",
  });

  // Cámara, audio, selector de dispositivos, espejo, CC y grabación SHA-256
  const videoPreviewRef = useRef(null);
  const mediaStreamRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const recordedChunksRef = useRef([]);
  const recordStartTimeRef = useRef(0);
  const speechRecRef = useRef(null);

  const [localStreamState, setLocalStreamState] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraDevices, setCameraDevices] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState("");
  const [mirrorVideo, setMirrorVideo] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [viewerAutoplayMuted, setViewerAutoplayMuted] = useState(false);
  const [showCaptions, setShowCaptions] = useState(Boolean(captionsEnabled));
  const [liveCaptionText, setLiveCaptionText] = useState("");
  const [recordingProof, setRecordingProof] = useState(false);
  const [localProofMsg, setLocalProofMsg] = useState("");

  const [videoRetryNonce, setVideoRetryNonce] = useState(0);
  const [sfuSession, setSfuSession] = useState(null);
  const lkRoomRef = useRef(null);
  const lkRemoteAudioContainerRef = useRef(null);
  const [sfuConnected, setSfuConnected] = useState(false);
  const [sfuRemoteVideoStream, setSfuRemoteVideoStream] = useState(null);
  const [sfuStatusText, setSfuStatusText] = useState("IDLE");

  // Hook WebRTC multiusuario: transmite video + audio del Vendedor a todos los Compradores
  const { remoteStream, connectedPeersCount, rtcState } = useLiveWebRtc({
    socketRef,
    wsConnected,
    roomId: activeRoomId,
    isBroadcastingHost: Boolean(cameraActive && localStreamState),
    localStream: localStreamState,
    remoteHostAvailable: remoteHostVideoLive,
    retryNonce: videoRetryNonce,
  });

  // Estado sincronizado del lote y cronómetro calibrado en servidor
  const [activeStageItem, setActiveStageItem] = useState(null);
  const [defaultDuration, setDefaultDuration] = useState(20);
  const [resetSeconds, setResetSeconds] = useState(10);
  const [customResetInput, setCustomResetInput] = useState("10");
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [endsAtMs, setEndsAtMs] = useState(null);
  const serverOffsetMsRef = useRef(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [auctionOverlayVisible, setAuctionOverlayVisible] = useState(false);
  const [antiSniping, setAntiSniping] = useState(false);
  const [lotState, setLotState] = useState("STANDBY");

  // Precio mínimo de la subasta + incremento (+1 por defecto: 10 -> 11 -> 12...)
  const [minAuctionPriceLocal, setMinAuctionPriceLocal] = useState(10);
  const [bidIncrementLocal, setBidIncrementLocal] = useState(1);
  const [shippingLocalInput, setShippingLocalInput] = useState("25");
  const [quickMarqueeInput, setQuickMarqueeInput] = useState(
    "ENVÍO COMBINADO DISPONIBLE · VENDEDOR VERIFICADO · + ENVÍO · SIGUE PARA MÁS OFERTAS"
  );

  // Pujas sincronizadas desde el servidor
  const [serverCurrentPriceLocal, setServerCurrentPriceLocal] = useState(10);
  const [serverNextBidLocal, setServerNextBidLocal] = useState(10);
  const [serverBidsCount, setServerBidsCount] = useState(0);
  const [serverHighestBidder, setServerHighestBidder] = useState(null);
  const [lastWinnerBanner, setLastWinnerBanner] = useState(null);
  const [wonLotIds, setWonLotIds] = useState([]);
  const [settling, setSettling] = useState(false);
  const [bannerNotice, setBannerNotice] = useState("");

  // Chat + Traducción EN <-> ES + Corazones/Emoticones
  const [chatInput, setChatInput] = useState("");
  const [showMaxBidBox, setShowMaxBidBox] = useState(false);
  const [maxBidLocalInput, setMaxBidLocalInput] = useState("");
  const [translateTarget, setTranslateTarget] = useState("OFF");
  const [translatedById, setTranslatedById] = useState({});
  const [translatingId, setTranslatingId] = useState("");
  const [aiReplyLoading, setAiReplyLoading] = useState(false);
  const [floatingIcons, setFloatingIcons] = useState([]);
  const [likesCount, setLikesCount] = useState(0);

  // Pestaña del panel derecho
  const [rightTab, setRightTab] = useState(
    showSellerConsole ? "studio" : "items"
  );

  useEffect(() => {
    if (
      !showSellerConsole &&
      (rightTab === "studio" || rightTab === "security")
    ) {
      setRightTab("items");
    } else if (
      showSellerConsole &&
      rightTab === "items" &&
      !auctionOverlayVisible
    ) {
      setRightTab("studio");
    }
  }, [showSellerConsole]);

  // Feedback del vendedor (conectado a public.live_feedback vía /api/feedback)
  const [sellerFeedback, setSellerFeedback] = useState({
    positivePercent: 100,
    totalCount: 0,
    summary: {
      positive: 0,
      neutral: 0,
      negative: 0,
      total: 0,
      positiveRate: 100,
      avgRating: 5.0,
      avgShipping: 5.0,
      avgCommunication: 5.0,
      avgPackaging: 5.0,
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

  const rate = Math.max(0.01, Number(country?.rate || 1));
  const safeSelectedItem =
    selectedItem && !isHighValuePropertyOrVehicle(selectedItem)
      ? selectedItem
      : sellerListings[0] || null;
  const safeActiveStageItem =
    activeStageItem && !isHighValuePropertyOrVehicle(activeStageItem)
      ? activeStageItem
      : null;
  const stageItem = safeActiveStageItem || safeSelectedItem;

  const activeVideoStream = cameraActive
    ? localStreamState
    : sfuRemoteVideoStream || remoteStream;
  const hasLiveVideoStream = Boolean(activeVideoStream || sfuConnected);

  const displayedPriceLocal = useMemo(() => {
    if (wsConnected) return serverCurrentPriceLocal;
    if (serverBidsCount > 0) return serverCurrentPriceLocal;
    return Math.max(1, Number(minAuctionPriceLocal) || 10);
  }, [
    wsConnected,
    serverCurrentPriceLocal,
    serverBidsCount,
    minAuctionPriceLocal,
  ]);

  const nextBidLocal = useMemo(() => {
    if (wsConnected && Number.isFinite(Number(serverNextBidLocal))) {
      return Number(serverNextBidLocal);
    }
    const minFloor = Math.max(1, Number(minAuctionPriceLocal) || 1);
    const inc = Math.max(1, Number(bidIncrementLocal) || 1);
    if (serverBidsCount === 0) return Number(minFloor.toFixed(2));
    return Number((displayedPriceLocal + inc).toFixed(2));
  }, [
    wsConnected,
    serverNextBidLocal,
    serverBidsCount,
    displayedPriceLocal,
    minAuctionPriceLocal,
    bidIncrementLocal,
  ]);

  const displayedShippingLocal = useMemo(() => {
    const parsed = parseFloat(shippingLocalInput);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
    return Math.round((stageItem?.shippingUsd || 8) * rate);
  }, [shippingLocalInput, stageItem?.shippingUsd, rate]);

  function spawnFloatingEmoji(emoji) {
    const id = `${Date.now()}-${Math.random()}`;
    const leftPct = 15 + Math.floor(Math.random() * 70);
    setFloatingIcons((prev) => [...prev.slice(-16), { id, emoji, leftPct }]);
    setTimeout(() => {
      setFloatingIcons((prev) => prev.filter((item) => item.id !== id));
    }, 2300);
  }

  function applyServerRoomSnapshot(state) {
    if (!state) return;
    setRemoteHostVideoLive(Boolean(state.videoBroadcasting));
    setAuctionOverlayVisible(Boolean(state.auctionOverlayVisible));
    if (state.activeItem) setActiveStageItem(state.activeItem);
    if (typeof state.streamBannerText === "string") {
      setStreamBannerText(state.streamBannerText);
    }
    if (typeof state.fallbackStreamUrl === "string" && state.fallbackStreamUrl) {
      setFallbackStreamUrl(state.fallbackStreamUrl);
    }
    if (typeof state.preferFallback === "boolean") {
      setForceFallbackVideo(state.preferFallback);
    }
    if (Number.isFinite(Number(state.minAuctionPriceLocal))) {
      setMinAuctionPriceLocal(Number(state.minAuctionPriceLocal));
    }
    if (Number.isFinite(Number(state.bidIncrementLocal))) {
      setBidIncrementLocal(Number(state.bidIncrementLocal));
    }
    if (Number.isFinite(Number(state.shippingLocal))) {
      setShippingLocalInput(String(state.shippingLocal));
    }
    if (Number.isFinite(Number(state.serverTime))) {
      serverOffsetMsRef.current = Number(state.serverTime) - Date.now();
    }
    if (Number.isFinite(Number(state.defaultDuration))) {
      setDefaultDuration(Number(state.defaultDuration));
    }
    if (Number.isFinite(Number(state.resetSeconds))) {
      const rs = Number(state.resetSeconds);
      setResetSeconds(rs);
      setCustomResetInput(String(rs));
    }
    if (state.timerRunning && Number.isFinite(Number(state.endsAtMs))) {
      const targetMs = Number(state.endsAtMs);
      setEndsAtMs(targetMs);
      const calibratedNow = Date.now() + serverOffsetMsRef.current;
      setSecondsLeft(Math.max(0, Math.ceil((targetMs - calibratedNow) / 1000)));
    } else {
      setEndsAtMs(null);
      if (Number.isFinite(Number(state.secondsLeft))) {
        setSecondsLeft(Number(state.secondsLeft));
      }
    }
    setTimerRunning(Boolean(state.timerRunning));
    if (typeof state.antiSniping === "boolean") {
      setAntiSniping(state.antiSniping);
    }
    if (state.lotState) setLotState(state.lotState);
    if (Number.isFinite(Number(state.currentPriceLocal))) {
      setServerCurrentPriceLocal(Number(state.currentPriceLocal));
    }
    if (Number.isFinite(Number(state.nextBidLocal))) {
      setServerNextBidLocal(Number(state.nextBidLocal));
    }
    setServerBidsCount(Number(state.bidsCount || 0));
    setServerHighestBidder(state.highestBidder || null);
    setLikesCount(Number(state.likesCount || 0));
    if (typeof state.viewersCount === "number") {
      setViewersCount(Math.max(1, state.viewersCount));
    }
    if (Array.isArray(state.wonItemIds)) {
      setWonLotIds(state.wonItemIds);
    }
    if (Array.isArray(state.chatMessages)) {
      setWsChatMessages(state.chatMessages);
    }
    if (typeof state.liveCaptionText === "string") {
      setLiveCaptionText(state.liveCaptionText);
    }
    if (state.lastWinner) {
      setLastWinnerBanner({
        winnerName: state.lastWinner.winnerName,
        itemTitle: state.lastWinner.item?.title || "Lote Live",
        itemCode:
          state.lastWinner.item?.itemCode || state.lastWinner.item?.id || "LIVE",
        amountFormatted: formatLocalAmount(
          state.lastWinner.winningAmountLocal,
          country
        ),
        shippingFormatted: formatLocalAmount(
          state.lastWinner.shippingLocal,
          country
        ),
        totalFormatted: formatLocalAmount(state.lastWinner.totalLocal, country),
        authCode: `LIVE-${Date.now().toString().slice(-6)}`,
        dateStr: new Date(
          state.lastWinner.settledAt || Date.now()
        ).toLocaleString("es-GT"),
      });
    } else if (state.lotState === "LIVE" || state.lotState === "STANDBY") {
      setLastWinnerBanner(null);
    }
  }

  // =========================================================================
  // CONEXIÓN EN TIEMPO REAL SOCKET.IO
  // =========================================================================
  useEffect(() => {
    if (!apiUrl) return undefined;

    const token = getAuthToken() || "";
    const socket = io(apiUrl, {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 1200,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setWsConnected(true);
      socket.emit("live:join", { roomId: activeRoomId, countryCode: activeCountryCode }, (ack) => {
        if (ack && ack.ok === false) {
          setSessionError(ack.error || "No tienes acceso al Live de este país.");
          return;
        }
        if (ack?.state?.sfuEnabled && !showSellerConsole) {
          socket.emit(
            "live:request_sfu_token",
            { roomId: activeRoomId, role: "viewer" },
            (sfuRes) => {
              if (sfuRes?.ok && sfuRes.token) {
                setSfuSession(sfuRes);
              }
            }
          );
        }
        if (showSellerConsole && cameraActive) {
          socket.emit("live:webrtc_host_start", {
            roomId: activeRoomId,
            countryCode: activeCountryCode,
          });
        } else if (!showSellerConsole) {
          socket.emit("live:webrtc_viewer_ready", {
            roomId: activeRoomId,
            countryCode: activeCountryCode,
          });
        }
      });
    });

    socket.on("disconnect", () => {
      setWsConnected(false);
    });

    socket.on("live:state", (snapshot) => {
      applyServerRoomSnapshot(snapshot);
      if (snapshot?.videoBroadcasting && !showSellerConsole) {
        socket.emit("live:webrtc_viewer_ready", { roomId: activeRoomId });
      }
    });

    socket.on("live:webrtc_host_online", (payload) => {
      if (payload?.roomId !== activeRoomId) return;
      setRemoteHostVideoLive(true);
      if (!showSellerConsole) {
        socket.emit("live:webrtc_viewer_ready", { roomId: activeRoomId });
      }
    });

    socket.on("live:webrtc_host_offline", (payload) => {
      if (payload?.roomId !== activeRoomId) return;
      setRemoteHostVideoLive(false);
      setSfuSession(null);
    });

    socket.on("live:tick", (tick) => {
      if (tick.roomId !== activeRoomId) return;
      if (Number.isFinite(Number(tick.serverTime))) {
        serverOffsetMsRef.current = Number(tick.serverTime) - Date.now();
      }
      if (Number.isFinite(Number(tick.endsAtMs))) {
        const targetMs = Number(tick.endsAtMs);
        setEndsAtMs(targetMs);
        const calibratedNow = Date.now() + serverOffsetMsRef.current;
        setSecondsLeft(Math.max(0, Math.ceil((targetMs - calibratedNow) / 1000)));
      } else {
        setSecondsLeft(Number(tick.secondsLeft || 0));
      }
      setTimerRunning(Boolean(tick.timerRunning));
      if (tick.lotState) setLotState(tick.lotState);
    });

    socket.on("live:viewers", (payload) => {
      if (payload.roomId !== activeRoomId) return;
      setViewersCount(Math.max(1, Number(payload.viewersCount || 1)));
    });

    socket.on("live:chat_message", (payload) => {
      if (payload.roomId !== activeRoomId || !payload.message) return;
      setWsChatMessages((prev) => [...prev.slice(-49), payload.message]);
    });

    socket.on("live:reaction", (payload) => {
      if (payload.roomId !== activeRoomId) return;
      spawnFloatingEmoji(payload.emoji || "❤️");
      if (typeof payload.likesCount === "number") {
        setLikesCount(payload.likesCount);
      }
    });

    socket.on("live:stream-config", (payload) => {
      if (payload?.roomId && payload.roomId !== activeRoomId) return;
      if (typeof payload?.fallbackStreamUrl === "string") {
        setFallbackStreamUrl(payload.fallbackStreamUrl.trim());
      }
      if (typeof payload?.preferFallback === "boolean") {
        setForceFallbackVideo(payload.preferFallback);
      }
    });

    socket.on("live:caption", (payload) => {
      if (payload.roomId !== activeRoomId) return;
      setLiveCaptionText(String(payload.text || ""));
    });

    socket.on("live:lot_settled", (payload) => {
      if (payload.roomId !== activeRoomId) return;
      if (payload.outcome === "ENDED_NO_BIDS") {
        setLotState("ENDED_NO_BIDS");
        setTimerRunning(false);
        setSecondsLeft(0);
        setBannerNotice(
          "Tiempo agotado (00:00) sin pujas. El vendedor puede pasar al siguiente lote."
        );
      } else if (payload.outcome === "WON" && payload.winner) {
        setBannerNotice(
          `🎉 ¡${payload.winner.winnerName} ganó por ${formatLocalAmount(payload.winner.winningAmountLocal, country)}!`
        );
        if (isHostCapable) {
          captureAndUploadProofClip(
            payload.winner.winningAmountLocal,
            payload.winner.winnerUserId
          );
        }
      }
    });

    socket.on("live:you_won", async (winPayload) => {
      const wonUsd = Number(
        (Number(winPayload.winningAmountLocal || 0) / rate).toFixed(4)
      );
      const shipUsd = Number(
        (Number(winPayload.shippingLocal || 0) / rate).toFixed(4)
      );
      await onSettleWinner?.({
        item: winPayload.item || stageItem,
        winningBidUsd: wonUsd,
        shippingUsd: shipUsd,
        winnerLabel:
          winPayload.winnerName ||
          currentUser?.name ||
          currentUser?.email ||
          "Ganador",
        proofHash: "",
      });
    });

    return () => {
      socket.emit("live:leave", { roomId: activeRoomId });
      socket.disconnect();
      socketRef.current = null;
      setWsConnected(false);
    };
  }, [apiUrl, activeRoomId, currentUser?.id]);

  // Sincronizar precio inicial sugerido al cambiar de producto
  useEffect(() => {
    if (!selectedItem || timerRunning) return;
    const suggestedLocal = Math.max(
      1,
      Math.round((selectedItem.basePriceUsd || 10) * rate)
    );
    setMinAuctionPriceLocal(suggestedLocal);
    if (!wsConnected) {
      setServerCurrentPriceLocal(suggestedLocal);
      setServerNextBidLocal(suggestedLocal);
    }
    setShippingLocalInput(
      String(Math.max(0, Math.round((selectedItem.shippingUsd || 8) * rate)))
    );
  }, [selectedItem?.id, rate]);


  // Respaldo automático en 7s si el comprador no recibe video en vivo
  useEffect(() => {
    if (showLobby || showSellerConsole || hasLiveVideoStream || forceFallbackVideo) {
      return undefined;
    }
    setAutoFallbackTriggered(false);
    const t = setTimeout(() => {
      setAutoFallbackTriggered(true);
    }, 7000);
    return () => clearTimeout(t);
  }, [showLobby, showSellerConsole, hasLiveVideoStream, forceFallbackVideo, activeRoomId, videoRetryNonce]);


  // =========================================================================
  // CONEXIÓN REAL A LIVEKIT SFU (PUBLICADOR HOST + SUSCRIPTOR COMPRADOR)
  // =========================================================================
  useEffect(() => {
    let cancelled = false;

    async function cleanupLiveKit() {
      const room = lkRoomRef.current;
      lkRoomRef.current = null;
      setSfuConnected(false);
      setSfuRemoteVideoStream(null);
      if (lkRemoteAudioContainerRef.current) {
        lkRemoteAudioContainerRef.current.innerHTML = "";
      }
      if (room) {
        try {
          await room.disconnect(true);
        } catch {
          // ignore
        }
      }
    }

    async function connectLiveKitSfu() {
      const socket = socketRef.current;
      if (!socket || !wsConnected || !activeRoomId) {
        await cleanupLiveKit();
        return;
      }

      const shouldHostPublish = Boolean(showSellerConsole && cameraActive && localStreamState);
      const shouldViewerSubscribe = Boolean(!showSellerConsole && remoteHostVideoLive);

      if (!shouldHostPublish && !shouldViewerSubscribe) {
        await cleanupLiveKit();
        setSfuStatusText("STANDBY");
        return;
      }

      const role = shouldHostPublish ? "host" : "viewer";
      setSfuStatusText(shouldHostPublish ? "SFU_PUBLISHING..." : "SFU_CONNECTING...");

      const tokenRes = await new Promise((resolve) => {
        socket.emit(
          "live:request_sfu_token",
          { roomId: activeRoomId, role },
          (res) => resolve(res || null)
        );
      });

      if (cancelled) return;

      if (!tokenRes?.ok || !tokenRes.url || !tokenRes.token) {
        setSfuStatusText("FALLBACK_P2P");
        return;
      }

      setSfuSession(tokenRes);

      const lkMod = await loadLiveKitClient();
      if (!lkMod?.Room || !lkMod?.RoomEvent) {
        setSfuStatusText("NO_CLIENT_PKG_P2P");
        return;
      }

      await cleanupLiveKit();

      const room = new lkMod.Room({
        adaptiveStream: true,
        dynacast: true,
      });
      lkRoomRef.current = room;

      const remoteTracks = new Set();

      const rebuildRemoteStream = () => {
        const tracks = Array.from(remoteTracks);
        if (tracks.length === 0) {
          setSfuRemoteVideoStream(null);
          return;
        }
        setSfuRemoteVideoStream(new MediaStream(tracks));
      };

      room.on(lkMod.RoomEvent.TrackSubscribed, (track, _pub, participant) => {
        if (cancelled) return;
        if (track.kind === lkMod.Track?.Kind?.Video || track.kind === "video") {
          const mediaTrack = track.mediaStreamTrack;
          if (mediaTrack) {
            remoteTracks.add(mediaTrack);
            rebuildRemoteStream();
          }
        } else if (track.kind === lkMod.Track?.Kind?.Audio || track.kind === "audio") {
          const audioEl = track.attach();
          audioEl.autoplay = true;
          audioEl.playsInline = true;
          audioEl.muted = !soundEnabled || viewerAutoplayMuted;
          if (lkRemoteAudioContainerRef.current) {
            lkRemoteAudioContainerRef.current.appendChild(audioEl);
          }
        }
        setSfuStatusText(`SFU_LIVE (${participant?.identity || "host"})`);
      });

      room.on(lkMod.RoomEvent.TrackUnsubscribed, (track) => {
        if (track.mediaStreamTrack) {
          remoteTracks.delete(track.mediaStreamTrack);
          rebuildRemoteStream();
        }
        track.detach().forEach((el) => el.remove());
      });

      room.on(lkMod.RoomEvent.Disconnected, () => {
        if (cancelled) return;
        setSfuConnected(false);
        setSfuRemoteVideoStream(null);
        setSfuStatusText("SFU_DISCONNECTED");
      });

      try {
        await room.connect(tokenRes.url, tokenRes.token);
        if (cancelled) {
          await room.disconnect(true);
          return;
        }
        setSfuConnected(true);

        if (shouldHostPublish) {
          const videoTrack = localStreamState.getVideoTracks()[0];
          const audioTrack = localStreamState.getAudioTracks()[0];
          if (videoTrack) {
            await room.localParticipant.publishTrack(videoTrack, {
              name: "camera",
              simulcast: true,
            });
          }
          if (audioTrack && micEnabled) {
            await room.localParticipant.publishTrack(audioTrack, {
              name: "microphone",
            });
          }
          setSfuStatusText("SFU_HOST_LIVE");
        } else {
          setSfuStatusText("SFU_VIEWER_CONNECTED");
        }
      } catch (err) {
        console.warn("[LIVEKIT-SFU] Error conectando, usando respaldo P2P/URL:", err?.message || err);
        setSfuConnected(false);
        setSfuStatusText("SFU_FALLBACK");
      }
    }

    connectLiveKitSfu();

    return () => {
      cancelled = true;
      cleanupLiveKit();
    };
  }, [
    wsConnected,
    activeRoomId,
    showSellerConsole,
    cameraActive,
    localStreamState,
    remoteHostVideoLive,
    micEnabled,
    videoRetryNonce,
  ]);

  // ENLACE CORRECTO DEL VIDEO (HOST LOCAL O STREAM WEBRTC REMOTO PARA COMPRADORES)
  useEffect(() => {
    const el = videoPreviewRef.current;
    if (!el) return;

    if (!activeVideoStream) {
      el.srcObject = null;
      setViewerAutoplayMuted(false);
      return;
    }

    if (el.srcObject !== activeVideoStream) {
      el.srcObject = activeVideoStream;
    }

    if (cameraActive) {
      el.muted = true;
      el.play().catch(() => {});
    } else {
      el.muted = !soundEnabled || viewerAutoplayMuted;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          el.muted = true;
          setViewerAutoplayMuted(true);
          el.play().catch(() => {});
        });
      }
    }
  }, [activeVideoStream, cameraActive, soundEnabled, viewerAutoplayMuted]);

  function handleUnmuteViewerLiveAudio() {
    setSoundEnabled(true);
    setViewerAutoplayMuted(false);
    const el = videoPreviewRef.current;
    if (el && !cameraActive) {
      el.muted = false;
      el.play().catch(() => {});
    }
  }

  // Subtítulos en vivo (CC) del vendedor -> sincronizados por WebSocket
  useEffect(() => {
    if (!showCaptions || !cameraActive || !micEnabled || !showSellerConsole) {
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
        for (
          let i = Math.max(0, ev.results.length - 2);
          i < ev.results.length;
          i++
        ) {
          transcript += `${ev.results[i][0].transcript} `;
        }
        const cleaned = transcript.trim().slice(-140);
        setLiveCaptionText(cleaned);
        if (socketRef.current?.connected && cleaned) {
          socketRef.current.emit("live:host_caption", {
            roomId: activeRoomId,
            text: cleaned,
          });
        }
      };
      rec.onerror = () => {};
      rec.start();
      speechRecRef.current = rec;
    } catch {
      // ignore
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
  }, [
    showCaptions,
    cameraActive,
    micEnabled,
    showSellerConsole,
    translateTarget,
    activeRoomId,
  ]);

  // Limpieza segura de cámara al desmontar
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
    setLocalStreamState(null);
    setCameraActive(false);
    setRecordingProof(false);
    if (socketRef.current?.connected) {
      socketRef.current.emit("live:webrtc_host_stop", {
        roomId: activeRoomId,
        countryCode: activeCountryCode,
      });
    }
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
        audioWarning =
          "Cámara encendida sin micrófono (verifica el permiso de audio si deseas hablar).";
      } catch (secondErr) {
        setSessionError(
          `No se pudo abrir la cámara (${secondErr.message || firstErr.message}). Cierra otras apps que usen la cámara y permite el acceso.`
        );
        setCameraActive(false);
        setLocalStreamState(null);
        return;
      }
    }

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
    setLocalStreamState(stream);
    setCameraActive(true);
    if (socketRef.current?.connected) {
      socketRef.current.emit("live:webrtc_host_start", {
        roomId: activeRoomId,
        countryCode: activeCountryCode,
      });
    }
    if (!audioWarning) setMicEnabled(stream.getAudioTracks().length > 0);
    if (audioWarning) setBannerNotice(audioWarning);

    await refreshCameraDeviceList();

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

  async function loadActiveSessions() {
    if (!apiUrl) return;
    try {
      const res = await fetch(`${apiUrl}/api/live/sessions/active`);
      if (!res.ok) return;
      const data = await res.json();
      const rawList = data.sessions || [];
      const userCountry = String(currentUser?.country_code || country?.code || "GT")
        .trim()
        .toUpperCase();
      const isAdminRole = String(currentUser?.role_type || "").toUpperCase() === "ADMIN";
      const list = isAdminRole
        ? rawList
        : rawList.filter((s) => {
            const sc = String(s.country_code || "GT").trim().toUpperCase();
            return sc === userCountry || sc === "US";
          });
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
      // ignore
    }
  }

  // Cargar reputación verificada desde /api/feedback/seller/:sellerId (tabla public.live_feedback)
  async function loadSellerFeedback(sellerId) {
    if (!apiUrl || !sellerId) return;
    try {
      const res = await fetch(
        `${apiUrl}/api/feedback/seller/${encodeURIComponent(sellerId)}`
      );
      if (!res.ok) return;
      const data = await res.json();
      const s = data.summary || {};
      const total = Number(data.totalCount ?? s.total_count ?? 0);
      setSellerFeedback({
        positivePercent: Number(data.positivePercent ?? 100),
        totalCount: total,
        summary: {
          positive: Number(s.positive_count || 0),
          neutral: Number(s.neutral_count || 0),
          negative: Number(s.negative_count || 0),
          total,
          positiveRate: Number(data.positivePercent ?? 100),
          avgRating: Number(s.avg_accuracy || 5.0),
          avgCommunication: Number(s.avg_communication || 5.0),
          avgShipping: Number(s.avg_shipping_speed || 5.0),
          avgPackaging: Number(s.avg_packaging || 5.0),
        },
        feedback: Array.isArray(data.reviews) ? data.reviews : [],
      });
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

  // Reloj local calibrado con endsAtMs del servidor (compensación de desfase)
  useEffect(() => {
    if (!wsConnected || !timerRunning || lotState !== "LIVE" || !endsAtMs) {
      return undefined;
    }
    const interval = setInterval(() => {
      const calibratedNow = Date.now() + serverOffsetMsRef.current;
      const nextSec = Math.max(0, Math.ceil((endsAtMs - calibratedNow) / 1000));
      setSecondsLeft(nextSec);
    }, 200);
    return () => clearInterval(interval);
  }, [wsConnected, timerRunning, lotState, endsAtMs]);

  // Reloj de respaldo SOLO si no hay conexión WebSocket
  useEffect(() => {
    if (wsConnected || !timerRunning || lotState !== "LIVE") return undefined;

    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setTimerRunning(false);
          setLotState(serverBidsCount > 0 ? "WON" : "ENDED_NO_BIDS");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [wsConnected, timerRunning, lotState, serverBidsCount]);

  async function captureAndUploadProofClip(winningLocalAmount, winnerId) {
    if (!recordedChunksRef.current.length || !stageItem?.dbId) return null;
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
        listingId: stageItem.dbId,
        winnerId: winnerId || currentUser?.id || 1,
        winningBidAmount: Number(Number(winningLocalAmount || 0).toFixed(2)),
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
          activeListingId: safeSelectedItem?.dbId || null,
          streamEmbedUrl: streamEmbedInput.trim(),
          coverUrl: liveCoverUrl.trim() || null,
          promoBadge: livePromoBadge.trim() || null,
          defaultTimerSeconds: defaultDuration,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSessionError(data.error || "No se pudo abrir la sala Live.");
        return;
      }
      const sid = String(data.session?.id || "default");
      if (liveCoverUrl.trim() || liveTitleInput.trim() || livePromoBadge.trim()) {
        setCoverOverridesBySession((prev) => ({
          ...prev,
          [sid]: {
            title: liveTitleInput.trim() || data.session?.title,
            coverUrl: liveCoverUrl.trim() || prev[sid]?.coverUrl || "",
            promoBadge: livePromoBadge.trim() || prev[sid]?.promoBadge || "LIVE",
          },
        }));
      }
      setMyLiveSession(data.session);
      setCurrentSession(data.session);
      setBannerNotice(
        "¡Sala Live abierta! Enciende tu cámara para transmitir video y audio en tiempo real a todos los compradores."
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
      stopCameraTracks();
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

  async function launchProductAuction(
    itemToLaunch = selectedItem,
    autoStartClock = true
  ) {
    setBannerNotice("");
    const chosen = itemToLaunch || sellerListings[0];
    if (!chosen) {
      setBannerNotice("Publica al menos un producto en el Marketplace primero.");
      return;
    }

    const floorLocal = Math.max(1, Number(minAuctionPriceLocal) || 1);
    const shipLocal = Math.max(0, Number(displayedShippingLocal) || 0);

    onSelectItem?.(chosen.id);
    setActiveStageItem(chosen);

    const payload = {
      roomId: activeRoomId,
      item: {
        id: chosen.id,
        dbId: chosen.dbId || null,
        itemCode: chosen.itemCode || chosen.id,
        title: chosen.title,
        image: chosen.image || "",
        shippingUsd: chosen.shippingUsd || 0,
      },
      minAuctionPriceLocal: floorLocal,
      bidIncrementLocal: Math.max(1, Number(bidIncrementLocal) || 1),
      shippingLocal: shipLocal,
      currencySymbol: country?.symbol || "$",
      currencyCode: country?.currency || "GTQ",
      streamBannerText: quickMarqueeInput.trim() || streamBannerText,
      durationSeconds: defaultDuration,
      resetSeconds,
      antiSniping,
      autoStartClock,
    };

    if (socketRef.current?.connected) {
      socketRef.current.emit("live:host_launch_lot", payload, (ack) => {
        if (ack && !ack.ok) {
          setBannerNotice(ack.error || "No se pudo lanzar el lote.");
        }
      });
    } else {
      setAuctionOverlayVisible(true);
      setSecondsLeft(defaultDuration);
      setServerCurrentPriceLocal(floorLocal);
      setServerNextBidLocal(floorLocal);
      setServerBidsCount(0);
      setServerHighestBidder(null);
      setLastWinnerBanner(null);
      setLotState(autoStartClock ? "LIVE" : "STANDBY");
      setTimerRunning(autoStartClock);
    }

    onQuickBidUsd?.(chosen, Number((floorLocal / rate).toFixed(4)));

    if (apiUrl && chosen.dbId) {
      fetch(`${apiUrl}/api/listings/${chosen.dbId}/live-config`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startingBid: floorLocal,
          shippingAmount: shipLocal,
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
        ? `▶ Subasta EN VIVO sincronizada para #${chosen.itemCode || chosen.id} desde ${formatLocalAmount(floorLocal, country)} (+${bidIncrementLocal}) · ${defaultDuration}s.`
        : `Lote #${chosen.itemCode || chosen.id} en pantalla (pausado).`
    );
  }

  function handleNextProductImmediately() {
    if (!sellerListings.length) return;
    const currentIdx = sellerListings.findIndex(
      (l) => l.id === stageItem?.id
    );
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
    launchProductAuction(nextItem, false);
  }

  function handleSellerResetTimer(secondsInput) {
    const parsed = Math.round(Number(secondsInput));
    const sec = Number.isFinite(parsed)
      ? Math.min(300, Math.max(3, parsed))
      : resetSeconds || 10;

    setResetSeconds(sec);
    setCustomResetInput(String(sec));

    if (socketRef.current?.connected) {
      socketRef.current.emit(
        "live:seller_reset_timer",
        { roomId: activeRoomId, seconds: sec },
        (ack) => {
          if (ack && !ack.ok) {
            setBannerNotice(ack.error || "No se pudo reiniciar el contador.");
          } else {
            setBannerNotice(`⏱️ Contador reiniciado a ${sec}s (calibrado en servidor).`);
          }
        }
      );
      return;
    }

    setAuctionOverlayVisible(true);
    setSecondsLeft(sec);
    setEndsAtMs(Date.now() + sec * 1000);
    setLotState("LIVE");
    setTimerRunning(true);
    setBannerNotice(`⏱️ Contador reiniciado a ${sec}s.`);
  }

  function emitTimerControl(action, extra = {}) {
    if (socketRef.current?.connected) {
      socketRef.current.emit(
        "live:host_timer_control",
        { roomId: activeRoomId, action, ...extra },
        (ack) => {
          if (ack && !ack.ok) setBannerNotice(ack.error || "Acción denegada.");
        }
      );
      return;
    }

    if (action === "START") {
      setAuctionOverlayVisible(true);
      setLotState("LIVE");
      setTimerRunning(true);
    } else if (action === "PAUSE") {
      setTimerRunning(false);
    } else if (action === "ADD_TIME") {
      setSecondsLeft((prev) => Math.min(300, prev + (extra.seconds || 10)));
      setLotState("LIVE");
      setTimerRunning(true);
    } else if (action === "RESTART") {
      const sec = extra.seconds || defaultDuration;
      setDefaultDuration(sec);
      setSecondsLeft(sec);
      setLotState("LIVE");
      setTimerRunning(true);
    } else if (action === "SET_PRESET") {
      setDefaultDuration(extra.seconds || 20);
      if (!timerRunning) setSecondsLeft(extra.seconds || 20);
    } else if (action === "ANTI_SNIPING") {
      setAntiSniping(Boolean(extra.enabled));
    }
  }

  function handleToggleOverlay(visible) {
    setAuctionOverlayVisible(visible);
    if (socketRef.current?.connected) {
      socketRef.current.emit("live:host_toggle_overlay", {
        roomId: activeRoomId,
        visible,
      });
    }
  }

  function handleManualCloseLot() {
    if (settling) return;
    if (socketRef.current?.connected) {
      setSettling(true);
      socketRef.current.emit(
        "live:host_close_now",
        { roomId: activeRoomId },
        () => setSettling(false)
      );
      return;
    }
    setTimerRunning(false);
    setLotState(serverBidsCount > 0 ? "WON" : "ENDED_NO_BIDS");
  }

  function sendRealtimeBid({
    amountLocal,
    isMaxBid = false,
    maxCeilingLocal = null,
  }) {
    if (!stageItem) return;
    if (!auctionOverlayVisible || lotState !== "LIVE" || !timerRunning) {
      setBannerNotice("Espera a que el vendedor inicie el reloj de la subasta.");
      return;
    }
    if (!accessCheck.allowed) {
      setBannerNotice(
        accessCheck.reason || "No tienes permiso para pujar en este Live."
      );
      return;
    }
    if (!showSellerConsole && !hasPaymentMethod) {
      setBannerNotice(
        "Debes agregar una forma de pago activa antes de pujar en el Live."
      );
      onRequirePaymentMethod?.();
      return;
    }

    if (socketRef.current?.connected) {
      socketRef.current.emit(
        "live:place_bid",
        {
          roomId: activeRoomId,
          amountLocal,
          isMaxBid,
          maxCeilingLocal,
        },
        (ack) => {
          if (!ack) return;
          if (!ack.ok) {
            setBannerNotice(ack.error || "No se pudo registrar tu puja.");
          } else if (ack.outbidByAutoProxy) {
            setBannerNotice(
              `Puja automática: ${ack.leaderName} mantiene el liderato en ${formatLocalAmount(ack.currentPriceLocal, country)}.`
            );
          } else {
            const usdEq = Number(
              (Number(ack.currentPriceLocal) / rate).toFixed(4)
            );
            if (isMaxBid) {
              onMaxBidUsd?.(stageItem, usdEq, String(maxCeilingLocal));
            } else {
              onQuickBidUsd?.(stageItem, usdEq);
            }
          }
        }
      );
      return;
    }

    const nextPrice = Number(amountLocal);
    setServerCurrentPriceLocal(nextPrice);
    setServerNextBidLocal(
      nextPrice + Math.max(1, Number(bidIncrementLocal) || 1)
    );
    setServerBidsCount((c) => c + 1);
    setServerHighestBidder({
      userId: currentUser?.id || null,
      name: currentUser?.name || currentUser?.email || "Tú",
      amountLocal: nextPrice,
    });
  }

  function handleQuickBidClick() {
    sendRealtimeBid({ amountLocal: nextBidLocal, isMaxBid: false });
  }

  function handleSubmitMaxBid(e) {
    e.preventDefault();
    const localNum = parseFloat(maxBidLocalInput);
    if (!Number.isFinite(localNum) || localNum < nextBidLocal) {
      setBannerNotice(
        `Tu puja máxima debe ser al menos ${formatLocalAmount(nextBidLocal, country)}.`
      );
      return;
    }
    sendRealtimeBid({
      amountLocal: nextBidLocal,
      isMaxBid: true,
      maxCeilingLocal: localNum,
    });
    setMaxBidLocalInput("");
    setShowMaxBidBox(false);
  }

  function printThermalPos80mm(winnerInfo) {
    const win = window.open("", "_blank", "width=360,height=620");
    if (!win) return;
    const w = winnerInfo || {
      winnerName: serverHighestBidder?.name || "Ganador confirmado",
      itemTitle: stageItem?.title || "Lote Live",
      itemCode: stageItem?.itemCode || stageItem?.id || "LIVE",
      amountFormatted: formatLocalAmount(displayedPriceLocal, country),
      shippingFormatted: formatLocalAmount(displayedShippingLocal, country),
      totalFormatted: formatLocalAmount(
        displayedPriceLocal + displayedShippingLocal,
        country
      ),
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

  function handleSendGesture(gesture) {
    spawnFloatingEmoji(gesture.emoji);
    if (gesture.id === "heart") setLikesCount((c) => c + 1);
    if (socketRef.current?.connected) {
      socketRef.current.emit("live:reaction", {
        roomId: activeRoomId,
        icon: gesture.id,
        emoji: gesture.emoji,
      });
    }

    if (apiUrl && currentSession?.id) {
      fetch(`${apiUrl}/api/live/sessions/${currentSession.id}/react`, {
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

    if (socketRef.current?.connected) {
      socketRef.current.emit(
        "live:send_chat",
        { roomId: activeRoomId, text },
        (ack) => {
          if (ack && !ack.ok) {
            setBannerNotice(
              ack.error || "Inicia sesión para escribir en el chat."
            );
          }
        }
      );
    } else {
      onSendChat?.(text);
    }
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
    const combined = wsChatMessages.length > 0 ? wsChatMessages : chatMessages;
    const lastBuyerMsg = [...combined].reverse().find((m) => m.text);
    setAiReplyLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/ai/assist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          task: "LIVE_SELLER_REPLY",
          payload: {
            countryCode: country?.code || "GT",
            currencyCode: country?.currency || "GTQ",
            title: stageItem?.title || "Artículo en subasta",
            currentBidLocal: formatLocalAmount(displayedPriceLocal, country),
            question:
              lastBuyerMsg?.text || "¿Cuánto cuesta el envío y cómo pago?",
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      const suggested =
        data?.result?.reply ||
        data?.result?.summary ||
        "¡Hola! El envío es combinado y tu pago queda protegido en Escrow hasta la entrega.";

      if (socketRef.current?.connected) {
        socketRef.current.emit("live:send_chat", {
          roomId: activeRoomId,
          text: `🤖 IA Vendedor: ${suggested}`,
        });
      } else {
        onSendChat?.(`🤖 IA Vendedor: ${suggested}`);
      }
    } finally {
      setAiReplyLoading(false);
    }
  }

  // Publicar feedback en /api/feedback (tabla public.live_feedback)
  async function handleSubmitFeedback(e) {
    e.preventDefault();
    setFbNotice("");
    if (!apiUrl) {
      setFbNotice("Configura VITE_API_URL para guardar feedback.");
      return;
    }
    const token = getAuthToken() || "";
    try {
      const res = await fetch(`${apiUrl}/api/feedback`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          orderId: Number(stageItem?.orderId || stageItem?.dbId || Date.now()),
          listingId: stageItem?.dbId || null,
          liveSessionId: currentSession?.id ? String(currentSession.id) : null,
          sellerUserId: Number(activeSellerId),
          countryCode: country?.code || "GT",
          rating: fbSentiment,
          accuracyStars:
            fbSentiment === "POSITIVE" ? 5 : fbSentiment === "NEUTRAL" ? 3 : 1,
          communicationStars: 5,
          shippingSpeedStars: 5,
          packagingStars: 5,
          comment: fbComment.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFbNotice(data.error || "No se pudo registrar el feedback.");
        return;
      }
      setFbComment("");
      setFbNotice("¡Feedback publicado en la reputación verificada del vendedor!");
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
          listingId: stageItem?.dbId || null,
          amountDue: Number(displayedPriceLocal.toFixed(2)),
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
    fallbackStreamUrl || currentSession?.stream_embed_url || streamEmbedInput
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

  const mergedChat = wsChatMessages.length > 0 ? wsChatMessages : chatMessages;
  const visibleChatMessages = (mergedChat || []).slice(-5);
  const isUrgentCountdown =
    timerRunning && lotState === "LIVE" && secondsLeft <= 5;
  const ratingValue = Number(sellerFeedback.summary?.avgRating || 5.0);

  const darkInputStyle = {
    width: "100%",
    minWidth: 0,
    boxSizing: "border-box",
    background: "#0f172a",
    color: "#f8fafc",
    border: "1px solid rgba(255,255,255,0.16)",
    borderRadius: 10,
    padding: "8px 10px",
    fontSize: 12,
  };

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
        overflow: "hidden",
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
          grid-template-columns: minmax(220px, 260px) minmax(320px, 420px) minmax(0, 1fr);
          gap: 16px;
          align-items: start;
        }
        @media (max-width: 1120px) {
          .sl-live-cinema-grid {
            grid-template-columns: minmax(300px, 420px) minmax(0, 1fr);
          }
          .sl-live-about-col {
            grid-column: 1 / -1;
            order: 3;
          }
        }
        @media (max-width: 780px) {
          .sl-live-cinema-grid {
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}</style>

      {/* BARRA SUPERIOR */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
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
            }}
          >
            <Radio size={12} /> SUBASTALATAM LIVE
          </span>
          <h1 style={{ margin: 0, fontSize: 16.5, fontWeight: 800 }}>
            {currentSession?.title ||
              country?.eventTitle ||
              "Subasta En Vivo SubastaLatam"}
          </h1>
          <button
            type="button"
            onClick={() => setShowLobby((v) => !v)}
            style={{
              background: showLobby ? "#2563eb" : "rgba(255,255,255,0.12)",
              color: "#fff",
              border: "1px solid rgba(255,255,255,0.22)",
              borderRadius: 999,
              padding: "4px 11px",
              fontSize: 11,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            {showLobby ? "Ver sala activa" : `Salas (${Math.max(1, activeSessions.length)})`}
          </button>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              padding: "3px 9px",
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 800,
              background: wsConnected
                ? "rgba(34,197,94,0.18)"
                : "rgba(245,158,11,0.18)",
              color: wsConnected ? "#4ade80" : "#fcd34d",
            }}
          >
            {wsConnected ? <Wifi size={12} /> : <WifiOff size={12} />}
            {wsConnected
              ? `${activeCountryCode === "US" ? "🌎 US Global" : activeCountryCode} · ${viewersCount} en sala`
              : "Conectando..."}
          </span>
          {rtcState === "BROADCASTING" && (
            <span
              style={{
                padding: "3px 9px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 800,
                background: "rgba(225,29,72,0.25)",
                color: "#fda4af",
              }}
            >
              📡 Transmitiendo video ({connectedPeersCount} viendo)
            </span>
          )}
          {rtcState === "WATCHING" && !cameraActive && (
            <span
              style={{
                padding: "3px 9px",
                borderRadius: 999,
                fontSize: 11,
                fontWeight: 800,
                background: "rgba(59,130,246,0.22)",
                color: "#93c5fd",
              }}
            >
              🎥 Video en directo WebRTC
            </span>
          )}
        </div>

        <div
          style={{
            display: "flex",
            gap: 8,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          {!showSellerConsole && onRequirePaymentMethod && (
            <button
              type="button"
              onClick={() => onRequirePaymentMethod()}
              style={{
                background: hasPaymentMethod
                  ? "rgba(16,185,129,0.22)"
                  : "rgba(245,158,11,0.25)",
                color: hasPaymentMethod ? "#6ee7b7" : "#fde68a",
                border: hasPaymentMethod
                  ? "1px solid rgba(16,185,129,0.5)"
                  : "1px solid rgba(245,158,11,0.6)",
                borderRadius: 999,
                padding: "6px 12px",
                fontSize: 11.5,
                fontWeight: 800,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <Wallet size={13} />
              {hasPaymentMethod ? "Pago listo" : "Agregar forma de pago"}
            </button>
          )}

          {isHostCapable && (
            <button
              type="button"
              onClick={() => setPreviewAsBuyer((v) => !v)}
              style={{
                background: previewAsBuyer
                  ? "#4ade80"
                  : "rgba(255,255,255,0.1)",
                color: previewAsBuyer ? "#052e16" : "#fff",
                border: "1px solid rgba(255,255,255,0.18)",
                borderRadius: 999,
                padding: "6px 12px",
                fontSize: 11.5,
                fontWeight: 800,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
              }}
            >
              <Eye size={13} />
              {previewAsBuyer
                ? "Volver a Consola Vendedor"
                : "Ver como Comprador"}
            </button>
          )}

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

          {onOpenAnalytics && showSellerConsole && (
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

          {showSellerConsole && !myLiveSession && (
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

          {showSellerConsole && myLiveSession && (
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

      {/* Selector de salas Live activas */}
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

      {/* LOBBY TIPO EBAY LIVE (PORTADAS, CATEGORÍAS, BUSCADOR Y EDITOR) */}
      {showLobby && (
        <div
          style={{
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.1)",
            borderRadius: 16,
            padding: 14,
            display: "grid",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 900, letterSpacing: "-0.01em" }}>
                SubastaLatam Live · Salas en vivo ({Math.max(1, activeSessions.length)})
              </div>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>
                Portadas editables, categorías y salas aisladas (sin mezclar vehículos ni casas).
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              {showSellerConsole && (
                <button
                  type="button"
                  onClick={() => setShowCoverEditor((v) => !v)}
                  style={{
                    background: showCoverEditor ? "#facc15" : "rgba(255,255,255,0.12)",
                    color: showCoverEditor ? "#0f172a" : "#fff",
                    border: "1px solid rgba(255,255,255,0.22)",
                    borderRadius: 999,
                    padding: "7px 13px",
                    fontWeight: 800,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {showCoverEditor ? "Cerrar editor de portada" : "Editar portada / título"}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowLobby(false)}
                style={{
                  background: "#4ade80",
                  color: "#052e16",
                  border: "none",
                  borderRadius: 999,
                  padding: "7px 15px",
                  fontWeight: 900,
                  fontSize: 12,
                  cursor: "pointer",
                }}
              >
                Entrar a la sala actual
              </button>
            </div>
          </div>

          {/* Buscador + chips de categorías estilo eBay Live */}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <input
              type="text"
              value={liveSearchQuery}
              onChange={(e) => setLiveSearchQuery(e.target.value)}
              placeholder="Buscar en SubastaLatam Live (vendedor, título, país)..."
              style={{ ...darkInputStyle, maxWidth: 320, borderRadius: 999, padding: "7px 14px" }}
            />
            {[
              { id: "ALL", label: "Explorar" },
              { id: "FOLLOWING", label: "Siguiendo" },
              { id: "CLOTHING", label: "Ropa y Moda" },
              { id: "TECH", label: "Electrónica" },
              { id: "COLLECTIBLES", label: "Coleccionables" },
              { id: "DEALS", label: "Ofertas" },
            ].map((chip) => {
              const active = liveCategoryFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setLiveCategoryFilter(chip.id)}
                  style={{
                    borderRadius: 999,
                    border: active ? "1.5px solid #4ade80" : "1px solid rgba(255,255,255,0.16)",
                    background: active ? "rgba(74,222,128,0.18)" : "rgba(255,255,255,0.06)",
                    color: active ? "#86efac" : "#e2e8f0",
                    padding: "6px 12px",
                    fontSize: 11.5,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>

          {/* Editor de portada, título y etiqueta promo */}
          {showCoverEditor && showSellerConsole && (
            <div
              style={{
                background: "rgba(15,23,42,0.85)",
                border: "1px solid rgba(250,204,21,0.45)",
                borderRadius: 14,
                padding: 12,
                display: "grid",
                gap: 10,
              }}
            >
              <div style={{ fontSize: 13, fontWeight: 900, color: "#fde047" }}>
                Personalizar portada de tu sala Live (estilo eBay Live)
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 8 }}>
                <label style={{ display: "grid", gap: 4, fontSize: 11.5, color: "#cbd5e1" }}>
                  Título del Live
                  <input
                    type="text"
                    value={liveTitleInput}
                    onChange={(e) => setLiveTitleInput(e.target.value)}
                    style={darkInputStyle}
                  />
                </label>
                <label style={{ display: "grid", gap: 4, fontSize: 11.5, color: "#cbd5e1" }}>
                  URL de imagen de portada (banner / cover)
                  <input
                    type="url"
                    value={liveCoverUrl}
                    onChange={(e) => setLiveCoverUrl(e.target.value)}
                    placeholder="https://... (opcional)"
                    style={darkInputStyle}
                  />
                </label>
                <label style={{ display: "grid", gap: 4, fontSize: 11.5, color: "#cbd5e1" }}>
                  Etiqueta promocional
                  <input
                    type="text"
                    value={livePromoBadge}
                    onChange={(e) => setLivePromoBadge(e.target.value)}
                    placeholder="Ej. $1 Starts · Envío combinado"
                    style={darkInputStyle}
                  />
                </label>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button
                  type="button"
                  onClick={() => {
                    const targetId = String(currentSession?.id || myLiveSession?.id || "default");
                    setCoverOverridesBySession((prev) => ({
                      ...prev,
                      [targetId]: {
                        title: liveTitleInput.trim() || currentSession?.title || "Subasta En Vivo",
                        coverUrl: liveCoverUrl.trim(),
                        promoBadge: livePromoBadge.trim() || "LIVE",
                      },
                    }));
                    if (apiUrl && (currentSession?.id || myLiveSession?.id)) {
                      const sid = currentSession?.id || myLiveSession?.id;
                      fetch(`${apiUrl}/api/live/sessions/${sid}`, {
                        method: "PATCH",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          title: liveTitleInput.trim(),
                          coverUrl: liveCoverUrl.trim() || null,
                          promoBadge: livePromoBadge.trim() || null,
                        }),
                      }).catch(() => {});
                    }
                    setBannerNotice("Portada y título actualizados en el lobby Live.");
                  }}
                  style={{
                    background: "#4ade80",
                    color: "#052e16",
                    border: "none",
                    borderRadius: 10,
                    padding: "8px 14px",
                    fontWeight: 900,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  Guardar portada
                </button>
                {sellerListings.slice(0, 3).map((prod) =>
                  prod.image ? (
                    <button
                      key={prod.id}
                      type="button"
                      onClick={() => setLiveCoverUrl(prod.image)}
                      style={{
                        background: "rgba(255,255,255,0.08)",
                        color: "#e2e8f0",
                        border: "1px solid rgba(255,255,255,0.16)",
                        borderRadius: 10,
                        padding: "7px 10px",
                        fontSize: 11,
                        cursor: "pointer",
                      }}
                    >
                      Usar foto de: {prod.title.slice(0, 22)}
                    </button>
                  ) : null
                )}
              </div>
            </div>
          )}

          {/* Grid de tarjetas estilo eBay Live */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))",
              gap: 12,
            }}
          >
            {(activeSessions.length > 0
              ? activeSessions
              : [
                  {
                    id: currentSession?.id || "default",
                    host_name: sellerName,
                    country_code: activeCountryCode,
                    title: liveTitleInput,
                    viewers_count: viewersCount,
                  },
                ]
            )
              .filter((sess) => {
                if (liveCategoryFilter === "FOLLOWING" && !followingSeller) return false;
                const q = liveSearchQuery.trim().toLowerCase();
                if (!q) return true;
                const ov = coverOverridesBySession[String(sess.id)] || {};
                const hay = `${ov.title || sess.title || ""} ${sess.host_name || ""} ${sess.country_code || ""}`.toLowerCase();
                return hay.includes(q);
              })
              .map((sess) => {
                const sid = String(sess.id);
                const ov = coverOverridesBySession[sid] || {};
                const isCurrent = String(currentSession?.id || "default") === sid;
                const cover =
                  ov.coverUrl ||
                  sess.cover_url ||
                  sess.coverUrl ||
                  (stageItem && !isHighValuePropertyOrVehicle(stageItem) ? stageItem.image : "") ||
                  "";
                const cardTitle = ov.title || sess.title || "Subasta En Vivo";
                const cardBadge = ov.promoBadge || sess.promo_badge || "ENVÍO COMBINADO";
                const cardViewers = Number(sess.viewers_count || viewersCount || 1);

                return (
                  <div
                    key={sid}
                    style={{
                      background: "#111622",
                      border: isCurrent ? "2px solid #4ade80" : "1px solid rgba(255,255,255,0.14)",
                      borderRadius: 14,
                      overflow: "hidden",
                      color: "#fff",
                      display: "flex",
                      flexDirection: "column",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (sid !== "default") {
                          setCurrentSession(sess);
                          if (sess.stream_banner_text) setStreamBannerText(sess.stream_banner_text);
                        }
                        setShowLobby(false);
                      }}
                      style={{
                        textAlign: "left",
                        background: "transparent",
                        border: "none",
                        color: "#fff",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                        padding: 0,
                        flex: 1,
                      }}
                    >
                      <div
                        style={{
                          position: "relative",
                          aspectRatio: "4 / 5",
                          background: "linear-gradient(155deg, #1d4ed8 0%, #0f172a 55%, #090b10 100%)",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {cover ? (
                          <img
                            src={cover}
                            alt={cardTitle}
                            style={{ width: "100%", height: "100%", objectFit: "cover" }}
                          />
                        ) : (
                          <div style={{ textAlign: "center", padding: 14 }}>
                            <Radio size={30} color="#f43f5e" />
                            <div style={{ fontSize: 12, fontWeight: 900, marginTop: 6 }}>
                              SUBASTALATAM LIVE
                            </div>
                          </div>
                        )}
                        <span
                          style={{
                            position: "absolute",
                            top: 8,
                            left: 8,
                            background: "#e11d48",
                            color: "#fff",
                            borderRadius: 999,
                            padding: "3px 8px",
                            fontSize: 10.5,
                            fontWeight: 900,
                          }}
                        >
                          LIVE · {sess.country_code || activeCountryCode}
                        </span>
                        <span
                          style={{
                            position: "absolute",
                            top: 8,
                            right: 8,
                            background: "rgba(0,0,0,0.72)",
                            color: "#4ade80",
                            borderRadius: 999,
                            padding: "3px 8px",
                            fontSize: 10.5,
                            fontWeight: 800,
                          }}
                        >
                          👁 {cardViewers}
                        </span>
                        <span
                          style={{
                            position: "absolute",
                            bottom: 8,
                            left: 8,
                            background: "rgba(250,204,21,0.92)",
                            color: "#0f172a",
                            borderRadius: 6,
                            padding: "2px 7px",
                            fontSize: 10,
                            fontWeight: 900,
                          }}
                        >
                          {cardBadge}
                        </span>
                      </div>
                      <div style={{ padding: 10, display: "grid", gap: 3 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 800, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {cardTitle}
                        </div>
                        <div style={{ fontSize: 11, color: "#94a3b8", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {sess.host_name || sellerName}
                        </div>
                      </div>
                    </button>
                  </div>
                );
              })}
          </div>
        </div>
      )}

            {/* ESCENARIO 3 COLUMNAS */}
      {!showLobby && (
      <div className="sl-live-cinema-grid">
        {/* COLUMNA 1: ACERCA DEL VENDEDOR */}
        <aside
          className="sl-live-about-col"
          style={{
            minWidth: 0,
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.09)",
            borderRadius: 16,
            padding: 15,
            display: "flex",
            flexDirection: "column",
            gap: 14,
          }}
        >
          <div style={{ fontSize: 15.5, fontWeight: 800, color: "#fff" }}>
            Acerca del vendedor
          </div>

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
                display: "flex",
                alignItems: "center",
                gap: 10,
                minWidth: 0,
              }}
            >
              <div
                style={{
                  width: 42,
                  height: 42,
                  borderRadius: "50%",
                  background: "linear-gradient(135deg, #22c55e, #2563eb)",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 900,
                  fontSize: 14,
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
                    fontSize: 13.5,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {sellerName}
                </div>
                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  {followersCount} seguidores
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setFollowingSeller((prev) => {
                  setFollowersCount((c) => (prev ? Math.max(0, c - 1) : c + 1));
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
                padding: "6px 12px",
                fontSize: 11.5,
                fontWeight: 800,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                flexShrink: 0,
              }}
            >
              {followingSeller ? <UserCheck size={12} /> : <UserPlus size={12} />}
              {followingSeller ? "Siguiendo" : "Seguir"}
            </button>
          </div>

          <SellerReputationBadge
            positivePercent={sellerFeedback.positivePercent}
            totalCount={sellerFeedback.totalCount}
            onClick={() => setRightTab("feedback")}
          />

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 6,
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
              <div style={{ fontSize: 11, color: "#94a3b8" }}>Positivo</div>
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
              <div style={{ fontSize: 11, color: "#94a3b8" }}>Neutral</div>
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
              <div style={{ fontSize: 11, color: "#94a3b8" }}>Negativo</div>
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

          <div style={{ display: "grid", gap: 9, fontSize: 12 }}>
            {[
              { label: "Descripción exacta", val: ratingValue },
              {
                label: "Costo de envío justo",
                val: Number(sellerFeedback.summary?.avgPackaging || 5.0),
              },
              {
                label: "Rapidez de envío",
                val: Number(sellerFeedback.summary?.avgShipping || 5.0),
              },
              {
                label: "Comunicación",
                val: Number(sellerFeedback.summary?.avgCommunication || 5.0),
              },
            ].map((row) => (
              <div
                key={row.label}
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 56px 24px",
                  alignItems: "center",
                  gap: 6,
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
              if (stageItem && onInspectItemInMarketplace) {
                onInspectItemInMarketplace(stageItem);
              }
            }}
            style={{
              width: "100%",
              padding: "9px 12px",
              borderRadius: 999,
              background: "transparent",
              color: "#4ade80",
              border: "1.5px solid #22c55e",
              fontWeight: 800,
              fontSize: 12.5,
              cursor: "pointer",
            }}
          >
            Ver tienda en Marketplace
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

        {/* COLUMNA 2: VIDEO VERTICAL 9:16 EN VIVO (LOCAL PARA HOST / WEBRTC PARA COMPRADORES) */}
        <div
          style={{
            minWidth: 0,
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
          <video
            ref={videoPreviewRef}
            autoPlay
            playsInline
            muted={cameraActive || !soundEnabled || viewerAutoplayMuted}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              display: hasLiveVideoStream ? "block" : "none",
              transform: cameraActive && mirrorVideo ? "scaleX(-1)" : "none",
              background: "#000",
            }}
          />

          {!hasLiveVideoStream && embedUrl && (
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

          {!hasLiveVideoStream && !embedUrl && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                background:
                  "radial-gradient(circle at 50% 25%, #1e293b 0%, #090b10 75%)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "flex-start",
                padding: "76px 24px 250px",
                textAlign: "center",
                gap: 10,
                pointerEvents: "auto",
                zIndex: 5,
              }}
            >
              <div
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: "50%",
                  background: showSellerConsole
                    ? "rgba(34,197,94,0.16)"
                    : "rgba(59,130,246,0.16)",
                  border: showSellerConsole
                    ? "1.5px solid rgba(34,197,94,0.45)"
                    : "1.5px solid rgba(96,165,250,0.45)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                {showSellerConsole ? (
                  <Camera size={30} color="#4ade80" />
                ) : (
                  <Radio size={30} color="#93c5fd" />
                )}
              </div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>
                {showSellerConsole
                  ? "Enciende tu cámara para transmitir a todos"
                  : remoteHostVideoLive
                  ? "Sincronizando señal de video..."
                  : "Transmisión en pausa · Esperando al vendedor"}
              </div>
              <div style={{ fontSize: 12.5, color: "#94a3b8", maxWidth: 280 }}>
                {showSellerConsole
                  ? "Al encender tu cámara + audio, todos los compradores en la sala te verán y escucharán en vivo."
                  : sfuSession?.sfuEnabled
                  ? "Sala configurada para SFU LiveKit. Si el video tarda, reintenta la conexión."
                  : "En cuanto el vendedor transmita, verás el video y audio aquí sin activar tu cámara."}
              </div>
              {!showSellerConsole && (
                <button
                  type="button"
                  onClick={() => {
                    setVideoRetryNonce((n) => n + 1);
                    if (socketRef.current?.connected) {
                      socketRef.current.emit("live:join", { roomId: activeRoomId });
                      socketRef.current.emit("live:webrtc_viewer_ready", {
                        roomId: activeRoomId,
                      });
                    }
                  }}
                  style={{
                    background: "rgba(37,99,235,0.35)",
                    color: "#fff",
                    border: "1px solid rgba(96,165,250,0.5)",
                    borderRadius: 999,
                    padding: "7px 14px",
                    fontWeight: 800,
                    fontSize: 12,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    marginTop: 4,
                  }}
                >
                  <RotateCcw size={13} /> Reconectar video
                </button>
              )}
              {showSellerConsole && (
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

          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              pointerEvents: "none",
              background:
                "linear-gradient(180deg, rgba(0,0,0,0.4) 0%, transparent 22%, transparent 48%, rgba(0,0,0,0.9) 100%)",
            }}
          />

          {/* Corazones y emoticones flotantes sincronizados */}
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

          {/* ZONA SUPERIOR DEL VIDEO */}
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
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <button
                type="button"
                onClick={() => {
                  if (!cameraActive && viewerAutoplayMuted) {
                    handleUnmuteViewerLiveAudio();
                  } else {
                    setSoundEnabled((s) => !s);
                  }
                }}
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
                {soundEnabled && !viewerAutoplayMuted ? (
                  <Volume2 size={16} />
                ) : (
                  <VolumeX size={16} />
                )}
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
                  border: showCaptions ? "1.5px solid #4ade80" : "none",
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

              {cameraActive && showSellerConsole && (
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

            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                gap: 6,
                alignItems: "center",
              }}
            >
              {!cameraActive && remoteStream && viewerAutoplayMuted && (
                <button
                  type="button"
                  onClick={handleUnmuteViewerLiveAudio}
                  style={{
                    background: "#4ade80",
                    color: "#052e16",
                    border: "none",
                    borderRadius: 999,
                    padding: "6px 14px",
                    fontSize: 12,
                    fontWeight: 900,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    boxShadow: "0 6px 18px rgba(0,0,0,0.45)",
                  }}
                >
                  <Volume2 size={14} /> Activar sonido del Live
                </button>
              )}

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
                    background: "rgba(9, 11, 16, 0.92)",
                    border: "1.5px solid #facc15",
                    borderRadius: 12,
                    padding: "8px 10px",
                    textAlign: "center",
                    display: "grid",
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 900, color: "#fde047" }}>
                    🎈👑 ¡GANÓ {lastWinnerBanner.winnerName}! (
                    {lastWinnerBanner.amountFormatted})
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 6,
                      justifyContent: "center",
                      flexWrap: "wrap",
                    }}
                  >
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
                    {showSellerConsole && (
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

            {/* Píldora derecha */}
            <div
              style={{
                background: "rgba(15,23,42,0.7)",
                backdropFilter: "blur(8px)",
                borderRadius: 999,
                padding: "9px 7px",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 9,
                fontSize: 10.5,
                fontWeight: 700,
              }}
            >
              <div
                title="Espectadores conectados en tiempo real"
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 1,
                }}
              >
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
                onClick={() => setRightTab("feedback")}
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
                <span>Rep.</span>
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

          {/* ZONA INFERIOR: CHAT + COMENTARIO/CORAZÓN + MARQUESINA + TARJETA SUBASTA */}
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
            <div
              style={{
                maxHeight: 110,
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
                      <div
                        style={{
                          fontSize: 11,
                          color: msg.isSystem ? "#fde047" : "#cbd5e1",
                          fontWeight: 700,
                        }}
                      >
                        {msg.sender || "Comprador"}
                      </div>
                      <div style={{ color: "#ffffff", fontWeight: 600 }}>
                        {shownText}
                      </div>
                    </div>
                    {apiUrl && !msg.isSystem && (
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

            <form
              onSubmit={handleChatSubmit}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                background: "rgba(15,23,42,0.7)",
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
                  minWidth: 0,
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
              {showSellerConsole && (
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
                  padding: "4px",
                }}
              >
                <Heart size={18} color="#ffffff" fill="#ffffff" />
              </button>
            </form>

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

            {/* TARJETA DE SUBASTA SINCRONIZADA */}
            {auctionOverlayVisible && stageItem && (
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
                    #{stageItem.itemCode || stageItem.id} - {stageItem.title}
                  </div>
                  <button
                    type="button"
                    title="Ver producto en Marketplace"
                    onClick={() => onInspectItemInMarketplace?.(stageItem)}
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

                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <span style={{ fontSize: 19, fontWeight: 900, color: "#fff" }}>
                    {formatLocalAmount(displayedPriceLocal, country)}
                  </span>
                  <span style={{ fontSize: 11.5, color: "#94a3b8" }}>
                    +{formatLocalAmount(displayedShippingLocal, country)} envío
                  </span>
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
                      color: serverHighestBidder ? "#4ade80" : "#94a3b8",
                    }}
                  >
                    {serverHighestBidder ? (
                      <>
                        <Trophy size={13} color="#4ade80" />
                        {serverHighestBidder.name}{" "}
                        {lotState === "WON" ? "¡ganó!" : "va ganando"}
                      </>
                    ) : lotState === "ENDED_NO_BIDS" ? (
                      "Sin pujas en este lote"
                    ) : (
                      `Precio mínimo: ${formatLocalAmount(minAuctionPriceLocal, country)}`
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
                      step="1"
                      min={nextBidLocal}
                      value={maxBidLocalInput}
                      onChange={(e) => setMaxBidLocalInput(e.target.value)}
                      placeholder={`Puja máx (mín. ${nextBidLocal} ${country?.currency || ""})`}
                      style={{
                        flex: 1,
                        minWidth: 0,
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
                      Fijar máx
                    </button>
                  </form>
                )}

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
                    Máx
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
                      onClick={handleQuickBidClick}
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
                        ? `Pujar ${formatLocalAmount(nextBidLocal, country)}`
                        : "En espera"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* COLUMNA 3: CONSOLA DEL VENDEDOR / LOTES / FEEDBACK / IMPAGOS */}
        <div
          style={{
            minWidth: 0,
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.09)",
            borderRadius: 16,
            padding: 14,
            display: "flex",
            flexDirection: "column",
            gap: 12,
            overflow: "hidden",
          }}
        >
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {showSellerConsole && (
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
                <Crown size={13} /> Consola Vendedor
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
              <ThumbsUp size={13} /> Feedback ({sellerFeedback.totalCount})
            </button>
            {showSellerConsole && (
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

          {rightTab === "studio" && showSellerConsole && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 11,
                minWidth: 0,
              }}
            >
              {/* 1. Cámara y Micrófono (Transmisión WebRTC real) */}
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: 11,
                  display: "grid",
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "#e2e8f0" }}>
                  1. Cámara y audio en vivo (WebRTC)
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={toggleCameraAndAudio}
                    style={{
                      flex: "1 1 150px",
                      padding: "8px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: cameraActive ? "#4ade80" : "#2563eb",
                      color: cameraActive ? "#052e16" : "#fff",
                      fontWeight: 900,
                      fontSize: 12,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    {cameraActive ? <Video size={14} /> : <VideoOff size={14} />}
                    {cameraActive ? "Transmitiendo (Apagar)" : "Encender y transmitir"}
                  </button>
                  <button
                    type="button"
                    onClick={toggleMic}
                    style={{
                      padding: "8px 11px",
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
                    style={darkInputStyle}
                  >
                    {cameraDevices.map((cam, idx) => (
                      <option key={cam.deviceId} value={cam.deviceId}>
                        {cam.label || `Cámara ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                )}

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <input
                    type="text"
                    value={streamEmbedInput}
                    onChange={(e) => setStreamEmbedInput(e.target.value)}
                    placeholder="Opcional: URL de YouTube Live / stream externo"
                    style={{ ...darkInputStyle, flex: 1, minWidth: 160 }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = streamEmbedInput.trim();
                      setFallbackStreamUrl(clean);
                      setForceFallbackVideo(Boolean(clean));
                      if (socketRef.current?.connected) {
                        socketRef.current.emit("live:stream-config", {
                          roomId: activeRoomId,
                          fallbackStreamUrl: clean,
                          preferFallback: Boolean(clean),
                        });
                      }
                      setBannerNotice(clean ? "URL de respaldo enviada a todos los compradores." : "Respaldo desactivado.");
                    }}
                    style={{
                      padding: "6px 10px",
                      borderRadius: 10,
                      border: "1px solid rgba(255,255,255,0.2)",
                      background: "rgba(37,99,235,0.3)",
                      color: "#fff",
                      fontSize: 11,
                      fontWeight: 800,
                      cursor: "pointer",
                      whiteSpace: "nowrap",
                    }}
                  >
                    Enviar URL
                  </button>
                </div>
              </div>

              {/* 2. Producto + Precio mínimo + Incremento (+1) */}
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: 11,
                  display: "grid",
                  gap: 8,
                  minWidth: 0,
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
                    2. Producto y precio mínimo
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleOverlay(!auctionOverlayVisible)}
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
                      flexShrink: 0,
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
                  style={darkInputStyle}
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
                    gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
                    gap: 8,
                  }}
                >
                  <label
                    style={{
                      display: "grid",
                      gap: 3,
                      fontSize: 11,
                      color: "#94a3b8",
                    }}
                  >
                    Precio mínimo ({country?.symbol || "$"})
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={minAuctionPriceLocal}
                      onChange={(e) =>
                        setMinAuctionPriceLocal(
                          Math.max(1, Number(e.target.value) || 1)
                        )
                      }
                      style={darkInputStyle}
                    />
                  </label>
                  <label
                    style={{
                      display: "grid",
                      gap: 3,
                      fontSize: 11,
                      color: "#94a3b8",
                    }}
                  >
                    Envío ({country?.symbol || "$"})
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={shippingLocalInput}
                      onChange={(e) => setShippingLocalInput(e.target.value)}
                      style={darkInputStyle}
                    />
                  </label>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 6,
                    flexWrap: "wrap",
                    fontSize: 11.5,
                    color: "#cbd5e1",
                  }}
                >
                  <span>Salto por puja:</span>
                  <div style={{ display: "flex", gap: 4 }}>
                    {BID_INCREMENT_PRESETS.map((inc) => (
                      <button
                        key={inc}
                        type="button"
                        onClick={() => setBidIncrementLocal(inc)}
                        style={{
                          padding: "3px 8px",
                          borderRadius: 999,
                          border: "none",
                          fontSize: 11,
                          fontWeight: 800,
                          cursor: "pointer",
                          background:
                            bidIncrementLocal === inc
                              ? "#4ade80"
                              : "rgba(255,255,255,0.1)",
                          color:
                            bidIncrementLocal === inc ? "#052e16" : "#e2e8f0",
                        }}
                      >
                        +{inc}
                      </button>
                    ))}
                  </div>
                </div>

                <input
                  type="text"
                  value={quickMarqueeInput}
                  onChange={(e) => {
                    const txt = e.target.value;
                    setQuickMarqueeInput(txt);
                    setStreamBannerText(txt);
                    if (socketRef.current?.connected) {
                      socketRef.current.emit("live:host_update_banner", {
                        roomId: activeRoomId,
                        streamBannerText: txt,
                      });
                    }
                  }}
                  placeholder="Mensaje deslizante en el Live (+ envío)"
                  style={darkInputStyle}
                />

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => launchProductAuction(selectedItem, true)}
                    style={{
                      flex: "1 1 160px",
                      padding: "9px 10px",
                      borderRadius: 10,
                      border: "none",
                      background: "#4ade80",
                      color: "#052e16",
                      fontWeight: 900,
                      fontSize: 12,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                    }}
                  >
                    <Play size={14} /> Iniciar subasta
                  </button>
                  <button
                    type="button"
                    onClick={handleNextProductImmediately}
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

              {/* 3. Control del contador calibrado y reinicio directo del vendedor */}
              <div
                style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 12,
                  padding: 11,
                  display: "grid",
                  gap: 8,
                  minWidth: 0,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 6,
                    flexWrap: "wrap",
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: "#e2e8f0" }}>
                    3. Contador calibrado ({formatClock(secondsLeft)})
                  </span>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 5,
                      fontSize: 11,
                      color: "#cbd5e1",
                      cursor: "pointer",
                    }}
                    title="Desactivado por defecto: tú decides cuándo reiniciar el reloj"
                  >
                    <input
                      type="checkbox"
                      checked={antiSniping}
                      onChange={(e) =>
                        emitTimerControl("ANTI_SNIPING", {
                          enabled: e.target.checked,
                          resetSeconds,
                        })
                      }
                    />
                    Auto-reinicio ({resetSeconds}s)
                  </label>
                </div>

                <div style={{ fontSize: 11, color: "#94a3b8" }}>
                  Duración inicial del lote:
                </div>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                  {TIMER_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() =>
                        emitTimerControl("SET_PRESET", { seconds: sec })
                      }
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

                <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                  Reinicio rápido en vivo (sin borrar pujas):
                </div>
                <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                  {RESET_TIMER_PRESETS.map((sec) => (
                    <button
                      key={`reset-${sec}`}
                      type="button"
                      onClick={() => handleSellerResetTimer(sec)}
                      style={{
                        padding: "5px 9px",
                        borderRadius: 999,
                        border: "1px solid rgba(74,222,128,0.45)",
                        fontSize: 11.5,
                        fontWeight: 800,
                        cursor: "pointer",
                        background:
                          resetSeconds === sec
                            ? "rgba(74,222,128,0.22)"
                            : "rgba(255,255,255,0.06)",
                        color: "#86efac",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 3,
                      }}
                    >
                      <RotateCcw size={11} /> {sec}s
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input
                    type="number"
                    min="3"
                    max="300"
                    step="1"
                    value={customResetInput}
                    onChange={(e) => setCustomResetInput(e.target.value)}
                    placeholder="Segundos (3–300)"
                    style={{ ...darkInputStyle, width: 115, padding: "6px 8px" }}
                  />
                  <button
                    type="button"
                    onClick={() => handleSellerResetTimer(customResetInput)}
                    style={{
                      flex: 1,
                      padding: "7px 10px",
                      borderRadius: 10,
                      border: "1px solid rgba(74,222,128,0.5)",
                      background: "rgba(74,222,128,0.16)",
                      color: "#86efac",
                      fontWeight: 800,
                      fontSize: 11.5,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                    }}
                  >
                    <RotateCcw size={12} /> Reiniciar a {customResetInput || resetSeconds}s
                  </button>
                </div>

                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() =>
                      emitTimerControl(timerRunning ? "PAUSE" : "START")
                    }
                    style={{
                      flex: "1 1 95px",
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
                    {timerRunning ? "Pausar" : "Iniciar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => emitTimerControl("ADD_TIME", { seconds: 10 })}
                    style={{
                      padding: "8px 9px",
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
                    onClick={() => emitTimerControl("ADD_TIME", { seconds: 30 })}
                    style={{
                      padding: "8px 9px",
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
                </div>

                <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                  Pujas:{" "}
                  <strong style={{ color: "#fff" }}>{serverBidsCount}</strong>{" "}
                  {serverHighestBidder && (
                    <>
                      · Ganando:{" "}
                      <strong style={{ color: "#4ade80" }}>
                        {serverHighestBidder.name} (
                        {formatLocalAmount(displayedPriceLocal, country)})
                      </strong>
                    </>
                  )}
                </div>

                <button
                  type="button"
                  disabled={settling || !stageItem}
                  onClick={handleManualCloseLot}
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

              {/* 4. Invitar audiencia desde WhatsApp, Facebook, Instagram y TikTok */}
              <SocialInviteHub
                title={stageItem?.title || liveTitleInput}
                countryName={country?.name || "Guatemala"}
                campaign="subastalatam_live"
                dark
                onNotify={(msg) => setBannerNotice(msg)}
              />
            </div>
          )}

          {/* TAB LOTES */}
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
                const isSelected = stageItem?.id === item.id;
                const isSold = wonLotIds.includes(item.id);
                const priceLocal = Math.round(
                  (activeBidByItem[item.id] ?? item.basePriceUsd ?? 10) * rate
                );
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
                          width: 46,
                          height: 46,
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
                          fontSize: 12.5,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {item.title}
                      </div>
                      <div style={{ fontSize: 11.5, color: "#94a3b8" }}>
                        #{item.itemCode || item.id} ·{" "}
                        <strong style={{ color: "#fde047" }}>
                          {formatLocalAmount(priceLocal, country)}
                        </strong>
                        {isSold && (
                          <span style={{ color: "#4ade80", marginLeft: 6 }}>
                            · VENDIDO
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                      {showSellerConsole && (
                        <button
                          type="button"
                          onClick={() => launchProductAuction(item, true)}
                          style={{
                            padding: "6px 9px",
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
                        title="Ver en Marketplace"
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

          {/* TAB FEEDBACK (conectado a /api/feedback) */}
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
                  style={darkInputStyle}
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
                      <span
                        style={{
                          color:
                            fb.rating === "NEGATIVE"
                              ? "#f87171"
                              : fb.rating === "NEUTRAL"
                              ? "#fcd34d"
                              : "#4ade80",
                          fontWeight: 800,
                        }}
                      >
                        {fb.rating}
                      </span>
                      {fb.comment && (
                        <div style={{ color: "#cbd5e1", marginTop: 2 }}>
                          {fb.comment}
                        </div>
                      )}
                      {fb.seller_reply && (
                        <div
                          style={{
                            color: "#94a3b8",
                            marginTop: 4,
                            fontStyle: "italic",
                          }}
                        >
                          Respuesta del vendedor: {fb.seller_reply}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB IMPAGOS Y BLOQUEOS */}
          {rightTab === "security" && showSellerConsole && (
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
                  style={darkInputStyle}
                />
                <input
                  type="text"
                  value={targetBuyerReason}
                  onChange={(e) => setTargetBuyerReason(e.target.value)}
                  placeholder="Motivo (ej. No pagó lote ganador)"
                  style={darkInputStyle}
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
      )}
    </section>
  );
}
