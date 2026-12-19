const API_BASE = import.meta.env.VITE_API_URL || "";

export async function computeBlobSha256(blob) {
  if (
    !blob ||
    typeof crypto === "undefined" ||
    !crypto.subtle ||
    typeof blob.arrayBuffer !== "function"
  ) {
    return "";
  }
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
    const trimmed = String(value).trim();
    if (!trimmed) continue;
    if (key.toLowerCase() === "content-type") continue;
    clean[key] = trimmed;
  }
  return clean;
}

function inferExtension(mimeType = "") {
  const type = String(mimeType || "").toLowerCase();
  if (type.includes("mp4")) return "mp4";
  if (type.includes("quicktime") || type.includes("mov")) return "mov";
  if (type.includes("ogg")) return "ogg";
  return "webm";
}

function createUploadError(message, { status = 0, retriable = true, payload = null } = {}) {
  const err = new Error(message);
  err.name = "ProofUploadError";
  err.status = status;
  err.retriable = retriable;
  err.payload = payload;
  return err;
}

async function parseSafeJson(res) {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { error: `Respuesta no JSON del servidor (HTTP ${res.status}).` };
  }
}

function getRetryDelayMs(res, attempt) {
  const retryAfter = res?.headers?.get?.("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 15000);
    }
    const targetDateMs = Date.parse(retryAfter);
    if (Number.isFinite(targetDateMs)) {
      const diff = targetDateMs - Date.now();
      if (diff > 0) return Math.min(diff, 15000);
    }
  }
  const base = Math.min(1500 * Math.pow(2, attempt - 1), 12000);
  const jitter = Math.floor(Math.random() * 400);
  return base + jitter;
}

function sleepWithAbort(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(
        createUploadError("Subida cancelada por el usuario.", {
          status: 0,
          retriable: false,
        })
      );
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        createUploadError("Subida cancelada por el usuario.", {
          status: 0,
          retriable: false,
        })
      );
    };
    signal?.addEventListener?.("abort", onAbort, { once: true });
  });
}

export async function uploadProofClipWithRetry({
  blob,
  listingId,
  winnerId,
  winningBidAmount,
  currency = "USD",
  liveSessionId,
  wonOffsetSeconds,
  clientSha256: precomputedSha256 = "",
  closedAtUtc = "",
  headers = {},
  maxRetries = 3,
  timeoutMs = 30000,
  signal = null,
  onAttempt = null,
}) {
  if (!blob) {
    throw createUploadError("No hay clip de video para subir.", {
      status: 400,
      retriable: false,
    });
  }
  if (typeof blob.size === "number" && blob.size <= 0) {
    throw createUploadError("El clip de video está vacío (0 bytes).", {
      status: 400,
      retriable: false,
    });
  }
  if (!listingId) {
    throw createUploadError("listingId es obligatorio para subir la prueba.", {
      status: 400,
      retriable: false,
    });
  }

  const clientSha256 = precomputedSha256 || (await computeBlobSha256(blob));
  const ext = inferExtension(blob.type);
  const safeHeaders = sanitizeMultipartHeaders(headers);
  const endpoint = `${API_BASE}/api/live/proof-clip`;
  const totalAttempts = Math.max(1, Number(maxRetries) || 1);
  let lastError = null;

  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    if (signal?.aborted) {
      throw createUploadError("Subida cancelada por el usuario.", {
        status: 0,
        retriable: false,
      });
    }

    onAttempt?.({ attempt, maxRetries: totalAttempts, status: "UPLOADING" });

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
    if (clientSha256) form.append("clientSha256", clientSha256);
    if (closedAtUtc) form.append("closedAtUtc", String(closedAtUtc));

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const onExternalAbort = () => controller.abort();
    signal?.addEventListener?.("abort", onExternalAbort, { once: true });

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: safeHeaders,
        body: form,
        signal: controller.signal,
      });

      const body = await parseSafeJson(res);

      if (res.ok) {
        return {
          ...body,
          integrity: {
            ...(body.integrity || {}),
            sha256: body?.integrity?.sha256 || clientSha256 || null,
          },
        };
      }

      const isRetriableHttp =
        res.status === 408 || res.status === 429 || res.status >= 500;
      const err = createUploadError(
        body.error || `Error ${res.status} al subir la prueba del Live.`,
        {
          status: res.status,
          retriable: isRetriableHttp,
          payload: body,
        }
      );

      if (!isRetriableHttp || attempt >= totalAttempts) {
        throw err;
      }

      lastError = err;
      const delayMs = getRetryDelayMs(res, attempt);
      onAttempt?.({
        attempt,
        maxRetries: totalAttempts,
        status: "RETRY_SCHEDULED",
        delayMs,
        error: err.message,
      });
      await sleepWithAbort(delayMs, signal);
    } catch (err) {
      if (err?.name === "ProofUploadError") {
        if (!err.retriable || attempt >= totalAttempts) {
          throw err;
        }
        lastError = err;
      } else {
        const isAbort = err?.name === "AbortError";
        if (isAbort && signal?.aborted && !timedOut) {
          throw createUploadError("Subida cancelada por el usuario.", {
            status: 0,
            retriable: false,
          });
        }

        const wrapped = createUploadError(
          isAbort
            ? "Tiempo de espera agotado al subir la prueba del Live."
            : err?.message || "Error de red al subir la prueba del Live.",
          {
            status: isAbort ? 408 : 0,
            retriable: true,
          }
        );

        if (attempt >= totalAttempts) {
          throw wrapped;
        }

        lastError = wrapped;
        const delayMs = getRetryDelayMs(null, attempt);
        onAttempt?.({
          attempt,
          maxRetries: totalAttempts,
          status: "RETRY_SCHEDULED",
          delayMs,
          error: wrapped.message,
        });
        await sleepWithAbort(delayMs, signal);
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.("abort", onExternalAbort);
    }
  }

  throw (
    lastError ||
    createUploadError("Se agotaron los reintentos para subir la prueba del Live.", {
      status: 503,
      retriable: true,
    })
  );
}

