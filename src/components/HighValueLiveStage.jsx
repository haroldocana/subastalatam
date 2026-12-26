import React, { useEffect, useMemo, useRef, useState } from "react";
import { io } from "socket.io-client";
import * as LiveKitClient from "livekit-client";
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
  RefreshCw,
  Volume2,
  VolumeX,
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

const RTC_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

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
      user?.payment_method_verified ||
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

  const [viewRole, setViewRole] = useState(isHostCapable ? "SELLER" : "BUYER");
  const isSellerMode = isHostCapable && viewRole === "SELLER";

  useEffect(() => {
    if (!isHostCapable) setViewRole("BUYER");
  }, [isHostCapable]);

  const eligibleAssets = useMemo(() => {
    return (listings || []).filter((item) => {
      const cat = String(item?.category || item?.category_slug || "").toLowerCase();
      const mode = String(item?.mode || item?.mode_label || "").toLowerCase();
      return (
        /casa|inmueble|propiedad|playa|veh[ií]culo|auto|carro|moto|truck|camion|suv|pickup|lote/.test(cat) ||
        mode.includes("alquiler") ||
        mode.includes("veh")
      );
    });
  }, [listings]);

  const [selectedAssetId, setSelectedAssetId] = useState(() => eligibleAssets[0]?.id || "");
  const activeAsset = useMemo(
    () => eligibleAssets.find((x) => x.id === selectedAssetId) || eligibleAssets[0] || null,
    [eligibleAssets, selectedAssetId]
  );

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

  const [depositMode, setDepositMode] = useState("PERCENT");
  const [depositPercent, setDepositPercent] = useState(15);
  const [depositFixedLocal, setDepositFixedLocal] = useState(5000);
  const [tourStage, setTourStage] = useState(TOUR_STAGES[0]);
  const [transferBankNote, setTransferBankNote] = useState(
    "Transferencia bancaria verificada · Referencia obligatoria en 48h"
  );

  const [termsAccepted, setTermsAccepted] = useState(false);
  const kyc = useMemo(() => validateKycGate(currentUser, termsAccepted), [currentUser, termsAccepted]);

  const rate = Math.max(0.01, Number(country?.rate || 1));
  const baseLocal = Math.max(100, Math.round((activeAsset?.basePriceUsd || 25000) * rate));
  const [currentOfferLocal, setCurrentOfferLocal] = useState(baseLocal);
  const [bidStepLocal, setBidStepLocal] = useState(500);
  const [awardRecord, setAwardRecord] = useState(null);
  const [transferRefInput, setTransferRefInput] = useState("");
  const [statusNotice, setStatusNotice] = useState("");

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const socketRef = useRef(null);
  const peerConnectionsRef = useRef(new Map());
  const buyerPcRef = useRef(null);
  const lkRoomRef = useRef(null);
  const lkRemoteAudioContainerRef = useRef(null);
  const isSellerModeRef = useRef(isSellerMode);
  isSellerModeRef.current = isSellerMode;

  const [cameraOn, setCameraOn] = useState(false);
  const [localStreamState, setLocalStreamState] = useState(null);
  const [remoteHostVideoLive, setRemoteHostVideoLive] = useState(false);
  const [remoteStreamActive, setRemoteStreamActive] = useState(false);
  const [sfuConnected, setSfuConnected] = useState(false);
  const [sfuRemoteVideoStream, setSfuRemoteVideoStream] = useState(null);
  const [sfuStatusText, setSfuStatusText] = useState("IDLE");
  const [videoRetryNonce, setVideoRetryNonce] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [viewerAutoplayMuted, setViewerAutoplayMuted] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState([]);

  const roomId = `hv-${country?.code || "GT"}-${activeAsset?.id || "default"}`;

  useEffect(() => {
    setCurrentOfferLocal(baseLocal);
    setAwardRecord(null);
    setShowReviews(false);
  }, [activeAsset?.id, baseLocal]);

  function cleanupPeerConnections() {
    peerConnectionsRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {}
    });
    peerConnectionsRef.current.clear();
    if (buyerPcRef.current) {
      try {
        buyerPcRef.current.close();
      } catch {}
      buyerPcRef.current = null;
    }
    setRemoteStreamActive(false);
  }

  async function createHostOfferForViewer(targetSocketId) {
    const socket = socketRef.current;
    const stream = streamRef.current;
    if (!socket || !stream || !targetSocketId) return;

    const existing = peerConnectionsRef.current.get(targetSocketId);
    if (existing) {
      try {
        existing.close();
      } catch {}
    }

    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionsRef.current.set(targetSocketId, pc);

    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        socket.emit("live:webrtc_ice", {
          roomId,
          targetSocketId,
          candidate: event.candidate,
        });
      }
    };

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    socket.emit("live:webrtc_offer", {
      roomId,
      targetSocketId,
      sdp: pc.localDescription,
      tourStage,
    });
  }

  function requestStreamFromHost() {
    setVideoRetryNonce((n) => n + 1);
    if (!socketRef.current?.connected) {
      setStatusNotice("Reconectando con la sala en vivo...");
      return;
    }
    setRemoteStreamActive(false);
    socketRef.current.emit("live:join", { roomId });
    socketRef.current.emit("live:webrtc_viewer_ready", { roomId });
    socketRef.current.emit("live:webrtc_ready", { roomId });
  }

  function handleUnmuteBuyerAudio() {
    setSoundEnabled(true);
    setViewerAutoplayMuted(false);
    if (videoRef.current && !isSellerMode) {
      videoRef.current.muted = false;
      videoRef.current.play().catch(() => {});
    }
    if (lkRemoteAudioContainerRef.current) {
      lkRemoteAudioContainerRef.current.querySelectorAll("audio").forEach((el) => {
        el.muted = false;
        el.play().catch(() => {});
      });
    }
  }

  // =========================================================================
  // SOCKET.IO SIGNALING + CHAT + AMBIENTE
  // =========================================================================
  useEffect(() => {
    if (!apiUrl) return undefined;
    cleanupPeerConnections();

    const socket = io(apiUrl, {
      auth: { token: getAuthToken() || "" },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionDelay: 1200,
    });
    socketRef.current = socket;

    socket.on("connect", () => {
      setWsConnected(true);
      socket.emit("live:join", { roomId }, (ack) => {
        if (ack?.state?.videoBroadcasting) {
          setRemoteHostVideoLive(true);
        }
        if (ack?.state?.tourStage) {
          setTourStage(ack.state.tourStage);
        }
      });
      if (!isSellerModeRef.current) {
        socket.emit("live:webrtc_viewer_ready", { roomId });
        socket.emit("live:webrtc_ready", { roomId });
      }
    });

    socket.on("disconnect", () => {
      setWsConnected(false);
      setRemoteStreamActive(false);
    });

    socket.on("live:state", (snapshot) => {
      if (snapshot?.roomId && snapshot.roomId !== roomId) return;
      setRemoteHostVideoLive(Boolean(snapshot?.videoBroadcasting));
      if (snapshot?.tourStage) setTourStage(snapshot.tourStage);
    });

    socket.on("live:webrtc_host_online", (payload) => {
      if (payload?.roomId !== roomId) return;
      setRemoteHostVideoLive(true);
      if (!isSellerModeRef.current) {
        socket.emit("live:webrtc_viewer_ready", { roomId });
      }
    });

    socket.on("live:webrtc_host_offline", (payload) => {
      if (payload?.roomId !== roomId) return;
      setRemoteHostVideoLive(false);
      setRemoteStreamActive(false);
      setSfuRemoteVideoStream(null);
    });

    socket.on("live:chat_message", (payload) => {
      if (payload?.roomId === roomId && payload?.message) {
        setMessages((prev) => [...prev.slice(-49), payload.message]);
      }
    });

    socket.on("live:stage_update", (payload) => {
      if (payload?.roomId === roomId && payload?.tourStage) {
        setTourStage(payload.tourStage);
      }
    });

    // Fallback WebRTC P2P (solo si LiveKit no está conectado)
    socket.on("live:webrtc_viewer_joined", async (payload) => {
      if (!isSellerModeRef.current || !streamRef.current) return;
      const viewerId = payload?.viewerSocketId || payload?.senderSocketId;
      if (!viewerId) return;
      await createHostOfferForViewer(viewerId);
    });

    socket.on("live:webrtc_ready", async (payload) => {
      if (!isSellerModeRef.current || !streamRef.current) return;
      const viewerId = payload?.senderSocketId || payload?.viewerSocketId;
      if (!viewerId) return;
      await createHostOfferForViewer(viewerId);
    });

    socket.on("live:webrtc_offer", async (payload) => {
      if (isSellerModeRef.current || !payload?.sdp || lkRoomRef.current) return;
      if (payload?.tourStage) setTourStage(payload.tourStage);

      if (buyerPcRef.current) {
        try {
          buyerPcRef.current.close();
        } catch {}
      }

      const pc = new RTCPeerConnection(RTC_CONFIG);
      buyerPcRef.current = pc;

      pc.ontrack = (event) => {
        const remoteStream = event.streams?.[0] || new MediaStream([event.track]);
        if (videoRef.current) {
          videoRef.current.srcObject = remoteStream;
          videoRef.current.muted = !soundEnabled || viewerAutoplayMuted;
          videoRef.current.play().catch(() => {
            videoRef.current.muted = true;
            setViewerAutoplayMuted(true);
            videoRef.current.play().catch(() => {});
          });
        }
        setRemoteStreamActive(true);
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && (payload?.senderSocketId || payload?.fromSocketId)) {
          socket.emit("live:webrtc_ice", {
            roomId,
            targetSocketId: payload.senderSocketId || payload.fromSocketId,
            candidate: event.candidate,
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
          setRemoteStreamActive(false);
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit("live:webrtc_answer", {
        roomId,
        targetSocketId: payload.senderSocketId || payload.fromSocketId,
        sdp: pc.localDescription,
      });
    });

    socket.on("live:webrtc_answer", async (payload) => {
      const peerId = payload?.senderSocketId || payload?.fromSocketId;
      if (!isSellerModeRef.current || !payload?.sdp || !peerId) return;
      const pc = peerConnectionsRef.current.get(peerId);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp)).catch(() => {});
      }
    });

    socket.on("live:webrtc_ice", async (payload) => {
      if (!payload?.candidate) return;
      const peerId = payload?.senderSocketId || payload?.fromSocketId;
      try {
        if (isSellerModeRef.current && peerId) {
          const pc = peerConnectionsRef.current.get(peerId);
          if (pc) await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } else if (!isSellerModeRef.current && buyerPcRef.current) {
          await buyerPcRef.current.addIceCandidate(new RTCIceCandidate(payload.candidate));
        }
      } catch {}
    });

    return () => {
      socket.emit("live:leave", { roomId });
      cleanupPeerConnections();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [apiUrl, roomId]);

  // =========================================================================
  // LIVEKIT SFU (COMPRADORES VEN Y ESCUCHAN EN 4G/LTE; SOLO CHATEAN, SIN MIC)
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
        } catch {}
      }
    }

    async function connectLiveKitSfu() {
      const socket = socketRef.current;
      if (!socket || !wsConnected || !roomId) {
        await cleanupLiveKit();
        return;
      }

      const shouldHostPublish = Boolean(isSellerMode && cameraOn && localStreamState);
      const shouldViewerSubscribe = Boolean(!isSellerMode && remoteHostVideoLive);

      if (!shouldHostPublish && !shouldViewerSubscribe) {
        await cleanupLiveKit();
        setSfuStatusText("STANDBY");
        return;
      }

      const role = shouldHostPublish ? "host" : "viewer";
      setSfuStatusText(shouldHostPublish ? "SFU_PUBLISHING..." : "SFU_CONNECTING...");

      const tokenRes = await new Promise((resolve) => {
        socket.emit("live:request_sfu_token", { roomId, role }, (res) => resolve(res || null));
      });

      if (cancelled) return;

      if (!tokenRes?.ok || !tokenRes.url || !tokenRes.token) {
        setSfuStatusText("FALLBACK_P2P");
        return;
      }

      await cleanupLiveKit();

      const room = new LiveKitClient.Room({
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
        const combined = new MediaStream(tracks);
        setSfuRemoteVideoStream(combined);
        if (videoRef.current) {
          videoRef.current.srcObject = combined;
          videoRef.current.muted = !soundEnabled || viewerAutoplayMuted;
          videoRef.current.play().catch(() => {
            videoRef.current.muted = true;
            setViewerAutoplayMuted(true);
            videoRef.current.play().catch(() => {});
          });
        }
        setRemoteStreamActive(true);
      };

      room.on(LiveKitClient.RoomEvent.TrackSubscribed, (track, _pub, participant) => {
        if (cancelled) return;
        if (track.kind === LiveKitClient.Track.Kind.Video || track.kind === "video") {
          if (track.mediaStreamTrack) {
            remoteTracks.add(track.mediaStreamTrack);
            rebuildRemoteStream();
          }
        } else if (track.kind === LiveKitClient.Track.Kind.Audio || track.kind === "audio") {
          const audioEl = track.attach();
          audioEl.autoplay = true;
          audioEl.playsInline = true;
          audioEl.muted = !soundEnabled || viewerAutoplayMuted;
          if (lkRemoteAudioContainerRef.current) {
            lkRemoteAudioContainerRef.current.appendChild(audioEl);
          }
          audioEl.play().catch(() => {
            audioEl.muted = true;
            setViewerAutoplayMuted(true);
          });
        }
        setSfuStatusText(`SFU_LIVE (${participant?.identity || "host"})`);
      });

      room.on(LiveKitClient.RoomEvent.TrackUnsubscribed, (track) => {
        if (track.mediaStreamTrack) {
          remoteTracks.delete(track.mediaStreamTrack);
          rebuildRemoteStream();
        }
        track.detach().forEach((el) => el.remove());
      });

      room.on(LiveKitClient.RoomEvent.Disconnected, () => {
        if (cancelled) return;
        setSfuConnected(false);
        setSfuRemoteVideoStream(null);
        setRemoteStreamActive(false);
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
          if (audioTrack) {
            await room.localParticipant.publishTrack(audioTrack, {
              name: "microphone",
            });
          }
          setSfuStatusText("SFU_HOST_LIVE");
        } else {
          setSfuStatusText("SFU_VIEWER_CONNECTED");
        }
      } catch (err) {
        console.warn("[HV-SFU] Error conectando LiveKit:", err?.message || err);
        setSfuConnected(false);
        setSfuStatusText("SFU_FALLBACK");
      }
    }

    connectLiveKitSfu();

    return () => {
      cancelled = true;
      cleanupLiveKit();
    };
  }, [wsConnected, roomId, isSellerMode, cameraOn, localStreamState, remoteHostVideoLive, videoRetryNonce]);

  useEffect(() => {
    if (!isSellerMode && cameraOn) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setLocalStreamState(null);
      if (videoRef.current) videoRef.current.srcObject = null;
      setCameraOn(false);
      cleanupPeerConnections();
    } else if (!isSellerMode && wsConnected) {
      requestStreamFromHost();
    }
  }, [isSellerMode]);

  function handleSelectStage(nextStage) {
    setTourStage(nextStage);
    if (socketRef.current?.connected) {
      socketRef.current.emit("live:stage_update", { roomId, tourStage: nextStage });
    }
  }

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
      setLocalStreamState(null);
      if (videoRef.current) videoRef.current.srcObject = null;
      cleanupPeerConnections();
      setCameraOn(false);
      socketRef.current?.emit("live:webrtc_host_stop", { roomId });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: true,
      });
      streamRef.current = stream;
      setLocalStreamState(stream);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        await videoRef.current.play().catch(() => {});
      }
      setCameraOn(true);
      socketRef.current?.emit("live:webrtc_host_start", { roomId });
      socketRef.current?.emit("live:webrtc_ready", { roomId, isHostBroadcast: true });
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

  const showVideoElement = isSellerMode
    ? cameraOn
    : Boolean(remoteStreamActive || sfuRemoteVideoStream);

  return (
    <section className="sl-stack" style={{ gap: 16 }}>
      {/* Contenedor oculto para pistas de audio LiveKit del host */}
      <div ref={lkRemoteAudioContainerRef} style={{ display: "none" }} />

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
              {wsConnected
                ? isSellerMode
                  ? cameraOn
                    ? sfuConnected
                      ? "Transmitiendo SFU"
                      : "Transmitiendo P2P"
                    : "Sala lista"
                  : showVideoElement
                  ? sfuConnected
                    ? "En vivo SFU"
                    : "En vivo P2P"
                  : "Conectado · sin video"
                : "Modo local"}
            </span>
          </div>
        </div>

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

      <div className="sl-grid-2" style={{ gap: 16, alignItems: "start" }}>
        <div className="sl-panel sl-stack" style={{ gap: 12, background: "#0b1120", color: "#f8fafc" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className="sl-badge sl-badge-live">Ambiente: {tourStage}</span>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {!isSellerMode && showVideoElement && (
                <button
                  type="button"
                  onClick={() => {
                    if (viewerAutoplayMuted || !soundEnabled) {
                      handleUnmuteBuyerAudio();
                    } else {
                      setSoundEnabled(false);
                      if (videoRef.current) videoRef.current.muted = true;
                    }
                  }}
                  className="sl-btn sl-btn-light"
                  style={{ minHeight: 32, padding: "4px 10px", fontSize: 12 }}
                >
                  {soundEnabled && !viewerAutoplayMuted ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  {soundEnabled && !viewerAutoplayMuted ? "Audio ON" : "Activar sonido"}
                </button>
              )}
              {isSellerMode ? (
                <button type="button" onClick={toggleCamera} className="sl-btn sl-btn-primary">
                  {cameraOn ? <VideoOff size={14} /> : <Video size={14} />}
                  {cameraOn ? "Apagar cámara" : "Transmitir recorrido"}
                </button>
              ) : (
                <button type="button" onClick={requestStreamFromHost} className="sl-btn sl-btn-light">
                  <RefreshCw size={14} />
                  Reintentar señal
                </button>
              )}
            </div>
          </div>

          <div style={{ position: "relative", borderRadius: 14, overflow: "hidden", aspectRatio: "9 / 12", background: "#020617" }}>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={isSellerMode || !soundEnabled || viewerAutoplayMuted}
              style={{ width: "100%", height: "100%", objectFit: "cover", display: showVideoElement ? "block" : "none" }}
            />
            {!showVideoElement && (
              <div style={{ height: "100%", display: "grid", placeItems: "center", padding: 20, textAlign: "center", color: "#94a3b8" }}>
                <div>
                  {activeAsset?.category?.toLowerCase().includes("veh") ? <Car size={34} /> : <Building2 size={34} />}
                  <div style={{ fontWeight: 800, color: "#fff", marginTop: 8 }}>
                    {activeAsset?.title || "Selecciona una casa, vehículo o lote"}
                  </div>
                  <div style={{ fontSize: 12, marginTop: 4 }}>
                    {isSellerMode
                      ? "Enciende la cámara para mostrar fachada, interiores, motor o documentos en vivo."
                      : remoteHostVideoLive
                      ? `Conectando señal de video (${sfuStatusText})...`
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
                  onClick={() => handleSelectStage(st)}
                  className={`sl-cat-btn ${tourStage === st ? "is-active" : ""}`}
                  style={{ fontSize: 11, padding: "4px 9px" }}
                >
                  {st}
                </button>
              ))}
            </div>
          )}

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
