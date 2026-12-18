import { useEffect, useMemo, useRef, useState } from "react";

const API_BASE = import.meta.env.VITE_API_URL || "";

function normalizeHeaders(headers = {}) {
  const clean = {};
  for (const key of ["x-user-id", "x-user-email"]) {
    const raw = headers?.[key] ?? headers?.[key.toUpperCase()];
    if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
      clean[key] = String(raw).trim();
    }
  }
  return clean;
}

export default function LiveProofPlayer({ listingId, headers = {} }) {
  const videoRef = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [downloadingCert, setDownloadingCert] = useState(false);

  const userId = headers?.["x-user-id"] ?? headers?.["X-User-Id"] ?? "";
  const userEmail = headers?.["x-user-email"] ?? headers?.["X-User-Email"] ?? "";

  const stableHeaders = useMemo(
    () => normalizeHeaders({ "x-user-id": userId, "x-user-email": userEmail }),
    [userId, userEmail]
  );

  useEffect(() => {
    let active = true;
    setError("");
    setData(null);

    if (!listingId) return;

    fetch(`${API_BASE}/api/live/proof-clip/${listingId}/url`, {
      headers: stableHeaders,
    })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error || "No se pudo cargar la prueba de video.");
        }
        return json;
      })
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });

    return () => {
      active = false;
    };
  }, [listingId, stableHeaders]);

  const seekTo = (seconds) => {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Number(seconds) || 0);
    el.play().catch(() => {});
  };

  const handleLoadedMetadata = () => {
    if (data?.wonOffsetSeconds) {
      seekTo(data.wonOffsetSeconds);
    }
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
    }
  };

  const downloadCertificate = async () => {
    if (!listingId) return;
    setDownloadingCert(true);
    setError("");
    try {
      const res = await fetch(`${API_BASE}/api/live/proof-clip/${listingId}/certificate`, {
        headers: stableHeaders,
      });
      const cert = await res.json();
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
      setError(err.message);
    } finally {
      setDownloadingCert(false);
    }
  };

  if (error) {
    return <p className="text-red-500 text-sm">{error}</p>;
  }

  if (!data) {
    return <p className="text-sm opacity-75">Cargando prueba verificable...</p>;
  }

  const offset = Number(data.wonOffsetSeconds || 0);
  const sha = data.integrity?.sha256 || "";
  const verified = data.integrity?.objectIntegrityMatch;
  const proof = data.proof || {};
  const videoSrc = data.url || data.signedUrl || "";

  return (
    <div className="space-y-3">
      {videoSrc && (
        <video
          ref={videoRef}
          src={videoSrc}
          controls
          playsInline
          onLoadedMetadata={handleLoadedMetadata}
          className="w-full rounded-lg bg-black"
        />
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => seekTo(Math.max(0, offset - 10))}
          className="px-2 py-1 rounded border"
        >
          -10s antes del cierre
        </button>
        <button
          type="button"
          onClick={() => seekTo(offset)}
          className="px-2 py-1 rounded border font-semibold"
        >
          Ir al instante ganador ({offset}s)
        </button>
        <button
          type="button"
          disabled={downloadingCert}
          onClick={downloadCertificate}
          className="px-2 py-1 rounded border bg-slate-900 text-white"
        >
          {downloadingCert ? "Descargando..." : "Certificado JSON"}
        </button>
        <span className="px-2 py-1 rounded bg-neutral-100 text-neutral-800">
          {verified === true
            ? "SHA-256 verificado en Wasabi"
            : verified === false
            ? "Alerta: hash no coincide"
            : "SHA-256 registrado"}
        </span>
      </div>

      {(proof.winningBidAmount != null || proof.closedAtUtc) && (
        <div className="text-xs opacity-80 flex flex-wrap gap-3">
          {proof.winningBidAmount != null && (
            <span>
              Monto ganador: {proof.currency || "USD"} {proof.winningBidAmount}
            </span>
          )}
          {proof.closedAtUtc && <span>Cierre UTC: {proof.closedAtUtc}</span>}
        </div>
      )}

      {sha && (
        <div className="flex items-center justify-between gap-2 text-xs font-mono bg-neutral-900 text-neutral-100 p-2 rounded">
          <span className="truncate">SHA-256: {sha}</span>
          <button type="button" onClick={copyHash} className="underline shrink-0">
            {copied ? "Copiado" : "Copiar"}
          </button>
        </div>
      )}
    </div>
  );
}
