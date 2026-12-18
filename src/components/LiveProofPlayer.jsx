import React, { useEffect, useRef } from "react";
import { Play, Clock, ShieldCheck } from "lucide-react";

function formatSeconds(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export default function LiveProofPlayer({
  videoUrl,
  offsetSeconds = 0,
  itemCode,
  winnerLabel,
}) {
  const videoRef = useRef(null);

  function jumpToWinMoment() {
    const el = videoRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Number(offsetSeconds) || 0);
    el.play?.().catch(() => {});
  }

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !videoUrl) return;
    const onLoaded = () => {
      el.currentTime = Math.max(0, Number(offsetSeconds) || 0);
    };
    el.addEventListener("loadedmetadata", onLoaded);
    return () => el.removeEventListener("loadedmetadata", onLoaded);
  }, [videoUrl, offsetSeconds]);

  if (!videoUrl) {
    return (
      <div className="sl-panel" style={{ fontSize: 12, color: "var(--muted)" }}>
        Grabación pendiente de sincronizar para el lote {itemCode || ""}.
      </div>
    );
  }

  return (
    <div className="sl-panel sl-stack" style={{ gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <span className="sl-currency-pill">
          <ShieldCheck size={13} /> Prueba de subasta · {itemCode || "Lote"}
        </span>
        <button type="button" onClick={jumpToWinMoment} className="sl-btn sl-btn-primary">
          <Play size={13} /> Ir al minuto {formatSeconds(offsetSeconds)}
        </button>
      </div>

      <video
        ref={videoRef}
        src={videoUrl}
        controls
        playsInline
        style={{ width: "100%", borderRadius: 12, background: "#0f172a", maxHeight: 340 }}
      />

      <div className="sl-card-meta" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <span>
          <Clock size={12} style={{ display: "inline", marginRight: 4 }} />
          Cierre registrado en <strong>{formatSeconds(offsetSeconds)}</strong>
        </span>
        {winnerLabel && (
          <span>
            Ganador: <strong>{winnerLabel}</strong>
          </span>
        )}
      </div>
    </div>
  );
}
