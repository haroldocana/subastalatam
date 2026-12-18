const API_BASE = import.meta.env.VITE_API_URL || "";

async function computeBlobSha256(blob) {
  const buf = await blob.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function sanitizeMultipartHeaders(headers = {}) {
  const clean = {};
  for (const [key, value] of Object.entries(headers || {})) {
    if (value === undefined || value === null) continue;
    if (key.toLowerCase() === "content-type") continue;
    clean[key] = String(value);
  }
  return clean;
}

function getRetryDelayMs(res, attempt) {
  const retryAfter = res.headers?.get?.("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 15000);
    }
  }
  return attempt * 1500;
}

export async function uploadProofClipWithRetry({
  blob,
  listingId,
  winnerId,
  winningBidAmount,
  currency = "USD",
  liveSessionId,
  wonOffsetSeconds,
  headers = {},
  maxRetries = 3,
  timeoutMs = 30000,
}) {
  if (!blob) {
    throw new Error("No hay clip de video para subir.");
  }
  if (!listingId) {
    throw new Error("listingId es obligatorio para subir la prueba.");
  }

  const clientSha256 = await computeBlobSha256(blob);
  const ext = blob.type?.includes("mp4") ? "mp4" : "webm";
  const safeHeaders = sanitizeMultipartHeaders(headers);
  const endpoint = `${API_BASE}/api/live/proof-clip`;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const form = new FormData();
    form.append("clip", blob, `proof-${listingId}.${ext}`);
    form.append("listingId", String(listingId));
    if (winnerId != null) form.append("winnerId", String(winnerId));
    if (winningBidAmount != null) {
      form.append("winningBidAmount", String(winningBidAmount));
    }
    form.append("currency", String(currency || "USD").toUpperCase());
    if (liveSessionId) form.append("liveSessionId", String(liveSessionId));
    form.append(
      "wonOffsetSeconds",
      String(Math.max(0, Math.floor(Number(wonOffsetSeconds) || 0)))
    );
    form.append("clientSha256", clientSha256);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: safeHeaders,
        body: form,
        signal: controller.signal,
      });

      if (res.ok) {
        return res.json();
      }

      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Error ${res.status} al subir prueba.`);
      }

      if (attempt < maxRetries) {
        await new Promise((r) => setTimeout(r, getRetryDelayMs(res, attempt)));
      }
    } catch (err) {
      const isAbort = err?.name === "AbortError";
      const isClientReject =
        err instanceof Error &&
        !isAbort &&
        /Error 4\d\d|no autorizado|inválido|obligatorio/i.test(err.message);

      if (isClientReject || attempt >= maxRetries) {
        throw isAbort
          ? new Error("Tiempo de espera agotado al subir la prueba del Live.")
          : err;
      }

      await new Promise((r) => setTimeout(r, attempt * 1500));
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Se agotaron los reintentos para subir la prueba del Live.");
}
