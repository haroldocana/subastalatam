import React, { useEffect, useMemo, useRef, useState } from "react";
import { Radio, RefreshCw, WifiOff, Volume2, VolumeX, Video } from "lucide-react";

function normalizeEmbedUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) return "";
  try {
    const u = new URL(clean);
    if (u.hostname.includes("youtu.be")) {
      const id = u.pathname.replace("/", "").trim();
      return id ? `https://www.youtube.com/embed/${id}?autoplay=1&mute=1` : clean;
    }
    if (u.hostname.includes("youtube.com") && u.searchParams.get("v")) {
      const id = u.searchParams.get("v");
      return `https://www.youtube.com/embed/${id}?autoplay=1&mute=1`;
    }
    return clean;
  } catch {
    return clean;
  }
}

export default function LiveVideoFallbackStage({
  roomName,
  item,
  socket = null,
  liveKitConnected = false,
  onRetryLiveKit,
  liveKitContainerRef = null,
  fallbackUrlProp = "",
  timeoutMs = 7000,
  isHost = false,
  children = null,
}) {
  const [videoMode, setVideoMode] = useState("livekit"); // "livekit" | "fallback"
  const [fallbackStreamUrl, setFallbackStreamUrl] = useState(
    fallbackUrlProp || item?.fallbackStreamUrl || item?.backupVideoUrl || ""
  );
  const [hostBackupInput, setHostBackupInput] = useState(
    fallbackUrlProp || item?.fallbackStreamUrl || item?.backupVideoUrl || ""
  );
  const [muted, setMuted] = useState(true);
  const [retryCount, setRetryCount] = useState(0);
  const internalRef = useRef(null);
  const containerRef = liveKitContainerRef || internalRef;

  useEffect(() => {
    const nextUrl =
      fallbackUrlProp || item?.fallbackStreamUrl || item?.backupVideoUrl || "";
    if (nextUrl) {
      setFallbackStreamUrl(nextUrl);
      setHostBackupInput(nextUrl);
    }
  }, [fallbackUrlProp, item?.fallbackStreamUrl, item?.backupVideoUrl]);

  // Si LiveKit ya se conectó, aseguramos volver al modo SFU
  useEffect(() => {
    if (liveKitConnected) {
      setVideoMode("livekit");
    }
  }, [liveKitConnected]);

  // Temporizador automático: si LiveKit no conecta en timeoutMs, cae a respaldo
  useEffect(() => {
    if (!roomName || liveKitConnected) return;
    setVideoMode("livekit");

    const timer = setTimeout(() => {
      if (!liveKitConnected) {
        setVideoMode("fallback");
      }
    }, timeoutMs);

    return () => clearTimeout(timer);
  }, [roomName, item?.id, liveKitConnected, timeoutMs, retryCount]);

  // Escucha configuración de stream de respaldo desde el anfitrión vía Socket.IO
  useEffect(() => {
    if (!socket) return;
    const onStreamConfig = (payload) => {
      if (payload?.roomName && roomName && payload.roomName !== roomName) return;
      if (typeof payload?.fallbackStreamUrl === "string") {
        setFallbackStreamUrl(payload.fallbackStreamUrl.trim());
      }
      if (payload?.preferFallback === true) {
        setVideoMode("fallback");
      } else if (payload?.preferFallback === false && liveKitConnected) {
        setVideoMode("livekit");
      }
    };

    socket.on("live:stream-config", onStreamConfig);
    return () => socket.off("live:stream-config", onStreamConfig);
  }, [socket, roomName, liveKitConnected]);

  const embedUrl = useMemo(
    () => normalizeEmbedUrl(fallbackStreamUrl),
    [fallbackStreamUrl]
  );

  const isIframeStream = useMemo(() => {
    if (!embedUrl) return false;
    return (
      embedUrl.includes("youtube.com/embed") ||
      embedUrl.includes("youtu.be") ||
      embedUrl.includes("twitch.tv") ||
      embedUrl.includes("vimeo.com")
    );
  }, [embedUrl]);

  function handleRetry() {
    setVideoMode("livekit");
    setRetryCount((c) => c + 1);
    onRetryLiveKit?.();
  }

  function handleHostEmitBackup(preferFallback = false) {
    const cleanUrl = hostBackupInput.trim();
    setFallbackStreamUrl(cleanUrl);
    if (preferFallback) {
      setVideoMode("fallback");
    }
    if (socket && roomName) {
      socket.emit("live:stream-config", {
        roomName,
        fallbackStreamUrl: cleanUrl,
        preferFallback,
      });
    }
  }

  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        borderRadius: 16,
        overflow: "hidden",
        background: "#020617",
        border: "1px solid rgba(148,163,184,0.22)",
        minHeight: 320,
      }}
    >
      {/* Contenedor SFU LiveKit */}
      <div
        ref={containerRef}
        style={{
          display: videoMode === "livekit" ? "block" : "none",
          width: "100%",
          minHeight: 320,
        }}
      >
        {children}
      </div>

      {/* Estado de espera corto mientras conecta LiveKit */}
      {videoMode === "livekit" && !liveKitConnected && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            padding: 20,
            background: "rgba(2, 6, 23, 0.82)",
            color: "#e2e8f0",
            textAlign: "center",
            pointerEvents: "none",
          }}
        >
          <Radio size={32} color="#f43f5e" />
          <strong style={{ fontSize: 15 }}>Sincronizando señal SFU LiveKit...</strong>
          <span style={{ fontSize: 12, color: "#94a3b8", maxWidth: 320 }}>
            Si la señal tarda más de {Math.round(timeoutMs / 1000)}s, se activará el
            respaldo automáticamente sin detener el chat ni las pujas.
          </span>
        </div>
      )}

      {/* Modo de respaldo automático o manual */}
      {videoMode === "fallback" && (
        <div
          style={{
            position: "relative",
            width: "100%",
            minHeight: 320,
            display: "flex",
            flexDirection: "column",
            background: "#0f172a",
            color: "#fff",
          }}
        >
          {embedUrl ? (
            isIframeStream ? (
              <iframe
                src={embedUrl}
                title="Transmisión de respaldo SubastaLatam Live"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
                style={{ width: "100%", height: 340, border: 0, display: "block" }}
              />
            ) : (
              <div style={{ position: "relative", width: "100%" }}>
                <video
                  src={embedUrl}
                  controls
                  autoPlay
                  playsInline
                  muted={muted}
                  style={{
                    width: "100%",
                    height: 340,
                    objectFit: "cover",
                    display: "block",
                    background: "#000",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  style={{
                    position: "absolute",
                    top: 12,
                    left: 12,
                    background: "rgba(15,23,42,0.75)",
                    color: "#fff",
                    border: "1px solid rgba(255,255,255,0.2)",
                    borderRadius: 999,
                    padding: "6px 10px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    fontSize: 12,
                    cursor: "pointer",
                  }}
                >
                  {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  {muted ? "Activar audio" : "Silenciar"}
                </button>
              </div>
            )
          ) : (
            <div
              style={{
                flex: 1,
                minHeight: 280,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 12,
                padding: 20,
                textAlign: "center",
              }}
            >
              <WifiOff size={32} color="#fbbf24" />
              <strong style={{ fontSize: 15 }}>
                Video en respaldo · Chat y pujas siguen activos
              </strong>
              <span style={{ fontSize: 12.5, color: "#cbd5e1", maxWidth: 360 }}>
                LiveKit tardó en responder en esta red. Puedes seguir pujando en tiempo
                real o reintentar la conexión SFU.
              </span>
              {item?.image && (
                <img
                  src={item.image}
                  alt={item.title || "Lote en vivo"}
                  style={{
                    width: 140,
                    height: 140,
                    borderRadius: 14,
                    objectFit: "cover",
                    border: "1px solid rgba(255,255,255,0.2)",
                  }}
                />
              )}
            </div>
          )}

          {/* Barra de control inferior */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
              padding: "10px 14px",
              background: "rgba(2, 6, 23, 0.9)",
              borderTop: "1px solid rgba(148,163,184,0.2)",
              fontSize: 12,
            }}
          >
            <span style={{ color: "#fde68a", fontWeight: 700 }}>
              <Video size={13} style={{ display: "inline", marginRight: 6 }} />
              Modo respaldo activo
            </span>
            <button
              type="button"
              onClick={handleRetry}
              className="sl-btn sl-btn-light"
              style={{ padding: "6px 12px", fontSize: 12 }}
            >
              <RefreshCw size={13} />
              Reintentar SFU LiveKit
            </button>
          </div>
        </div>
      )}

      {/* Panel opcional del anfitrión para enviar URL externa en vivo */}
      {isHost && (
        <div
          style={{
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
            padding: 10,
            background: "rgba(15, 23, 42, 0.95)",
            borderTop: "1px solid rgba(148,163,184,0.2)",
          }}
        >
          <input
            type="url"
            value={hostBackupInput}
            onChange={(e) => setHostBackupInput(e.target.value)}
            placeholder="URL de respaldo (YouTube Live, HLS .m3u8 o MP4)..."
            className="sl-input"
            style={{ flex: 1, minWidth: 200 }}
          />
          <button
            type="button"
            onClick={() => handleHostEmitBackup(false)}
            className="sl-btn sl-btn-light"
          >
            Enviar URL
          </button>
          <button
            type="button"
            onClick={() => handleHostEmitBackup(true)}
            className="sl-btn sl-btn-primary"
          >
            Forzar respaldo
          </button>
        </div>
      )}
    </div>
  );
}
