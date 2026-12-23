import React, { useEffect, useMemo, useRef, useState } from "react";
import { getAuthToken } from "../utils/authSession";
import {
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  Download,
  RefreshCw,
  RotateCcw,
  FastForward,
  Play,
  Clock,
  Film,
  AlertCircle,
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_URL || "";
const PLAYBACK_RATES = [0.5, 1, 1.5, 2];

function normalizeHeaders(headers = {}) {
  const clean = {};
  for (const key of ["x-user-id", "x-user-email"]) {
    const raw = headers?.[key] ?? headers?.[key.toUpperCase()];
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
      clean[key] = String(raw).trim();
    }
  }
  const token = getAuthToken();
  if (token) {
    clean.Authorization = `Bearer ${token}`;
  }
  return clean;
}

function formatSeconds(sec) {
  const safe = Math.max(0, Math.floor(Number(sec) || 0));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

async function parseSafeJson(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Respuesta inesperada del servidor (HTTP ${res.status}).` };
  }
}

async function computeBlobSha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function LiveProofPlayer({
  listingId,
  headers = {},
  onProofLoaded,
}) {
  const videoRef = useRef(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState(false);
  const [downloadingCert, setDownloadingCert] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [localVerifyState, setLocalVerifyState] = useState("IDLE"); // IDLE | CHECKING | MATCH | MISMATCH | UNAVAILABLE

  const userId = headers?.["x-user-id"] ?? headers?.["X-User-Id"] ?? "";
  const userEmail = headers?.["x-user-email"] ?? headers?.["X-User-Email"] ?? "";

  const stableHeaders = useMemo(
    () => normalizeHeaders({ "x-user-id": userId, "x-user-email": userEmail }),
    [userId, userEmail]
  );

  useEffect(() => {
    setLoadError("");
    setActionError("");
    setData(null);
    setCurrentTime(0);
    setDuration(0);
    setLocalVerifyState("IDLE");

    if (!listingId) return;

    const controller = new AbortController();
    setLoading(true);

    fetch(`${API_BASE}/api/live/proof-clip/${encodeURIComponent(listingId)}/url`, {
      headers: stableHeaders,
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = await parseSafeJson(res);
        if (!res.ok) {
          throw new Error(json.error || "No se pudo cargar la prueba de video.");
        }
        return json;
      })
      .then((json) => {
        setData(json);
        onProofLoaded?.(json);
      })
      .catch((err) => {
        if (err.name === "AbortError") return;
        setLoadError(err.message || "Error consultando la prueba verificable.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [listingId, stableHeaders, reloadNonce]);

  const seekTo = (seconds, shouldPlay = true) => {
    const el = videoRef.current;
    if (!el) return;
    const target = Math.max(0, Number(seconds) || 0);
    const bounded =
      Number.isFinite(el.duration) && el.duration > 0
        ? Math.min(target, el.duration)
        : target;
    el.currentTime = bounded;
    setCurrentTime(bounded);
    if (shouldPlay) {
      el.play().catch(() => {});
    }
  };

  const handleLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el) return;
    setDuration(Number(el.duration) || 0);
    el.playbackRate = playbackRate;
    if (data?.wonOffsetSeconds) {
      // Posiciona en el momento ganador sin forzar reproducción con audio
      seekTo(data.wonOffsetSeconds, false);
    }
  };

  const handleChangeRate = (rate) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
  };

  const handleVideoError = () => {
    setActionError(
      "El enlace firmado del video pudo haber expirado o falló la carga. Haz clic en 'Renovar enlace'."
    );
  };

  const copyHash = async () => {
    const hash = data?.integrity?.sha256;
    if (!hash) return;
    try {
      await navigator.clipboard?.writeText(hash);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
      setActionError("No se pudo copiar al portapapeles.");
    }
  };

  const verifyHashLocally = async () => {
    const expected = data?.integrity?.sha256;
    const videoSrc = data?.url || data?.signedUrl || "";
    if (!expected || !videoSrc || !window.crypto?.subtle) {
      setLocalVerifyState("UNAVAILABLE");
      return;
    }

    setLocalVerifyState("CHECKING");
    setActionError("");
    try {
      const res = await fetch(videoSrc, { mode: "cors" });
      if (!res.ok) throw new Error("No se pudo leer el archivo desde almacenamiento.");
      const buffer = await res.arrayBuffer();
      const actual = await computeBlobSha256Hex(buffer);
      setLocalVerifyState(
        actual.toLowerCase() === expected.toLowerCase() ? "MATCH" : "MISMATCH"
      );
    } catch {
      setLocalVerifyState("UNAVAILABLE");
    }
  };

  const downloadCertificate = async () => {
    if (!listingId) return;
    setDownloadingCert(true);
    setActionError("");
    try {
      const res = await fetch(
        `${API_BASE}/api/live/proof-clip/${encodeURIComponent(listingId)}/certificate`,
        { headers: stableHeaders }
      );
      const cert = await parseSafeJson(res);
      if (!res.ok) {
        throw new Error(cert.error || "No se pudo descargar el certificado.");
      }
      const blob = new Blob([JSON.stringify(cert, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `certificado-live-lote-${listingId}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setActionError(err.message || "Error descargando certificado JSON.");
    } finally {
      setDownloadingCert(false);
    }
  };

  if (!listingId) {
    return (
      <div className="sl-panel" style={{ padding: 12, fontSize: 12 }}>
        Selecciona un lote para inspeccionar su prueba verificable de subasta Live.
      </div>
    );
  }

  if (loadError) {
    return (
      <div
        className="sl-panel sl-stack"
        style={{
          padding: 12,
          gap: 8,
          background: "#fff1f2",
          borderColor: "#fecdd3",
          color: "#9f1239",
          fontSize: 12.5,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <AlertCircle size={15} />
          <span>{loadError}</span>
        </div>
        <div>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="sl-btn sl-btn-light"
          >
            <RefreshCw size={13} />
            Reintentar carga
          </button>
        </div>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div
        className="sl-panel"
        style={{
          padding: 14,
          fontSize: 12.5,
          color: "var(--muted)",
          display: "flex",
          alignItems: "center",
          gap: 8,
        }}
      >
        <Film size={15} />
        <span>Cargando prueba verificable SHA-256 del lote #{listingId}...</span>
      </div>
    );
  }

  const offset = Number(data.wonOffsetSeconds || 0);
  const sha = data.integrity?.sha256 || "";
  const verified = data.integrity?.objectIntegrityMatch;
  const proof = data.proof || {};
  const videoSrc = data.url || data.signedUrl || "";
  const isNearWonMoment = duration > 0 && Math.abs(currentTime - offset) <= 2;

  const badgeStyle =
    verified === true
      ? { background: "#ecfdf5", color: "#065f46", border: "1px solid #a7f3d0" }
      : verified === false
      ? { background: "#fff1f2", color: "#9f1239", border: "1px solid #fecdd3" }
      : { background: "#f1f5f9", color: "#334155", border: "1px solid #cbd5e1" };

  return (
    <div className="sl-panel sl-stack" style={{ gap: 12, padding: 14 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <strong
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 13,
          }}
        >
          {verified === false ? (
            <ShieldAlert size={16} color="#e11d48" />
          ) : (
            <ShieldCheck size={16} color="#059669" />
          )}
          Prueba verificable de Subasta Live · Lote #{listingId}
        </strong>

        <span
          style={{
            ...badgeStyle,
            padding: "3px 9px",
            borderRadius: 999,
            fontSize: 11.5,
            fontWeight: 700,
          }}
        >
          {verified === true
            ? "SHA-256 verificado en Wasabi"
            : verified === false
            ? "Alerta: hash no coincide"
            : "SHA-256 registrado"}
        </span>
      </div>

      {videoSrc ? (
        <video
          ref={videoRef}
          src={videoSrc}
          controls
          playsInline
          preload="metadata"
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onError={handleVideoError}
          style={{
            width: "100%",
            maxHeight: 420,
            borderRadius: 12,
            background: "#000000",
            display: "block",
          }}
        />
      ) : (
        <div
          className="sl-panel"
          style={{
            padding: 14,
            background: "#fffbeb",
            borderColor: "#fcd34d",
            color: "#92400e",
            fontSize: 12,
          }}
        >
          El registro de prueba existe, pero el clip de video aún no está disponible para
          reproducción (puede estar sincronizándose desde la cola offline).
        </div>
      )}

      {actionError && (
        <div
          className="sl-panel"
          style={{
            padding: 10,
            background: "#fff1f2",
            borderColor: "#fecdd3",
            color: "#9f1239",
            fontSize: 12,
          }}
        >
          {actionError}
        </div>
      )}

      {/* Barra de tiempo actual y marca de cierre WON */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          fontSize: 12,
          color: "var(--muted)",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
          <Clock size={13} />
          Tiempo: <strong>{formatSeconds(currentTime)}</strong>
          {duration > 0 ? ` / ${formatSeconds(duration)}` : ""} · Cierre WON en{" "}
          <strong>{formatSeconds(offset)}</strong>
          {isNearWonMoment && (
            <span
              style={{
                marginLeft: 6,
                padding: "1px 7px",
                borderRadius: 999,
                background: "#dcfce7",
                color: "#166534",
                fontWeight: 800,
                fontSize: 11,
              }}
            >
              INSTANTE GANADOR
            </span>
          )}
        </span>

        <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <span>Velocidad:</span>
          {PLAYBACK_RATES.map((rate) => (
            <button
              key={rate}
              type="button"
              onClick={() => handleChangeRate(rate)}
              className={
                playbackRate === rate ? "sl-btn sl-btn-dark" : "sl-btn sl-btn-light"
              }
              style={{ padding: "3px 8px", fontSize: 11 }}
            >
              {rate}x
            </button>
          ))}
        </div>
      </div>

      {/* Controles de salto, certificado y renovación */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          onClick={() => seekTo(Math.max(0, offset - 10), true)}
          className="sl-btn sl-btn-light"
          style={{ fontSize: 12 }}
        >
          <RotateCcw size={13} />
          -10s antes del cierre
        </button>

        <button
          type="button"
          onClick={() => seekTo(offset, true)}
          className="sl-btn sl-btn-primary"
          style={{ fontSize: 12 }}
        >
          <Play size={13} />
          Instante ganador ({formatSeconds(offset)})
        </button>

        <button
          type="button"
          onClick={() => seekTo(offset + 5, true)}
          className="sl-btn sl-btn-light"
          style={{ fontSize: 12 }}
        >
          <FastForward size={13} />
          +5s después
        </button>

        <button
          type="button"
          disabled={downloadingCert}
          onClick={downloadCertificate}
          className="sl-btn sl-btn-dark"
          style={{ fontSize: 12 }}
        >
          <Download size={13} />
          {downloadingCert ? "Descargando..." : "Certificado JSON"}
        </button>

        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="sl-btn sl-btn-light"
          style={{ fontSize: 12 }}
        >
          <RefreshCw size={13} />
          Renovar enlace
        </button>
      </div>

      {/* Metadatos del cierre */}
      {(proof.winningBidAmount != null || proof.closedAtUtc || proof.winnerLabel) && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 14,
            fontSize: 12,
            padding: 10,
            borderRadius: 10,
            background: "var(--surface-soft)",
            border: "1px solid var(--line)",
          }}
        >
          {proof.winningBidAmount != null && (
            <span>
              <strong>Monto ganador:</strong> {proof.currency || "USD"}{" "}
              {proof.winningBidAmount}
            </span>
          )}
          {proof.winnerLabel && (
            <span>
              <strong>Ganador:</strong> {proof.winnerLabel}
            </span>
          )}
          {proof.closedAtUtc && (
            <span>
              <strong>Cierre UTC:</strong> {proof.closedAtUtc}
            </span>
          )}
        </div>
      )}

      {/* Hash SHA-256 + verificación local opcional */}
      {sha && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            fontSize: 11.5,
            fontFamily: "monospace",
            background: "#0f172a",
            color: "#f8fafc",
            padding: "9px 12px",
            borderRadius: 10,
          }}
        >
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              maxWidth: "100%",
              flex: 1,
              minWidth: 180,
            }}
            title={sha}
          >
            SHA-256: {sha}
          </span>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            {videoSrc && (
              <button
                type="button"
                disabled={localVerifyState === "CHECKING"}
                onClick={verifyHashLocally}
                style={{
                  background: "rgba(255,255,255,0.12)",
                  color:
                    localVerifyState === "MATCH"
                      ? "#34d399"
                      : localVerifyState === "MISMATCH"
                      ? "#fda4af"
                      : "#e2e8f0",
                  border: "none",
                  borderRadius: 6,
                  padding: "4px 8px",
                  fontSize: 11,
                  cursor: "pointer",
                }}
              >
                {localVerifyState === "CHECKING"
                  ? "Verificando..."
                  : localVerifyState === "MATCH"
                  ? "Hash local OK"
                  : localVerifyState === "MISMATCH"
                  ? "Hash local difiere"
                  : localVerifyState === "UNAVAILABLE"
                  ? "Verif. local N/D (CORS)"
                  : "Verificar en navegador"}
              </button>
            )}

            <button
              type="button"
              onClick={copyHash}
              style={{
                background: "rgba(255,255,255,0.12)",
                color: "#ffffff",
                border: "none",
                borderRadius: 6,
                padding: "4px 8px",
                fontSize: 11,
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              {copied ? "Copiado" : "Copiar"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
