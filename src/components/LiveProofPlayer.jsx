import { useEffect, useRef, useState } from "react";

export default function LiveProofPlayer({ listingId, headers = {} }) {
  const videoRef = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setError("");
    setData(null);

    if (!listingId) return;

    fetch(`/api/live/proof-clip/${listingId}/url`, { headers })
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
  }, [listingId, headers]);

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

  return (
    <div className="space-y-3">
      <video
        ref={videoRef}
        src={data.url}
        controls
        playsInline
        onLoadedMetadata={handleLoadedMetadata}
        className="w-full rounded-lg bg-black"
      />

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
