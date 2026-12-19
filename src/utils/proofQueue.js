import { uploadProofClipWithRetry } from "./uploadProofClip.js";

const DB_NAME = "subastalatam_proof_queue_db";
const STORE_NAME = "pending_proofs";
const DB_VERSION = 1;
const MAX_QUEUE_ATTEMPTS = 8;
const BASE_BACKOFF_MS = 15_000;
const MAX_BACKOFF_MS = 10 * 60_000;

let activeFlushPromise = null;

function isOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function openQueueDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      return reject(new Error("IndexedDB no está disponible en este navegador."));
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: "queueId",
          autoIncrement: true,
        });
        store.createIndex("by_listing", "listingId", { unique: false });
      }
    };

    req.onblocked = () => {
      reject(
        new Error(
          "La cola offline de pruebas está bloqueada por otra pestaña abierta."
        )
      );
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("No se pudo abrir IndexedDB."));
  });
}

function sanitizeHeaders(headers = {}) {
  const clean = {};
  for (const key of ["x-user-id", "x-user-email"]) {
    const val = headers?.[key] ?? headers?.[key.toUpperCase()];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      clean[key] = String(val).trim();
    }
  }
  return clean;
}

async function computeBlobSha256(blob) {
  if (
    !blob ||
    typeof crypto === "undefined" ||
    !crypto.subtle ||
    typeof blob.arrayBuffer !== "function"
  ) {
    return null;
  }
  try {
    const buffer = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

function computeNextRetryIso(attempts) {
  const exp = Math.max(0, Number(attempts || 1) - 1);
  const delayMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, exp));
  return new Date(Date.now() + delayMs).toISOString();
}

function isPermanentUploadError(err) {
  const status = Number(err?.status || err?.statusCode || 0);
  if ([400, 413, 415, 422].includes(status)) return true;
  const msg = String(err?.message || "").toLowerCase();
  return msg.includes("too large") || msg.includes("formato no soportado");
}

function isFailedStatus(status) {
  return status === "FAILED_MAX_ATTEMPTS" || status === "FAILED_PERMANENT";
}

export async function enqueueProofClip(item) {
  if (!item?.blob) {
    throw new Error("No se puede encolar una prueba sin blob de video.");
  }

  const clientSha256 = item.clientSha256 || (await computeBlobSha256(item.blob));
  const nowIso = new Date().toISOString();

  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      let resultId = null;
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);

      const insertNew = () => {
        const addReq = store.add({
          ...item,
          headers: sanitizeHeaders(item.headers),
          clientSha256,
          sizeBytes: Number(item.blob?.size) || 0,
          mimeType: item.blob?.type || "video/webm",
          closedAtUtc: item.closedAtUtc || nowIso,
          attempts: 0,
          status: "PENDING",
          createdAt: nowIso,
          updatedAt: nowIso,
          nextRetryAt: null,
          lastError: null,
        });
        addReq.onsuccess = () => {
          resultId = addReq.result;
        };
      };

      // Deduplicación por listingId + clientSha256
      if (clientSha256 && item.listingId !== undefined && item.listingId !== null) {
        const index = store.index("by_listing");
        const lookupReq = index.getAll(item.listingId);
        lookupReq.onsuccess = () => {
          const existing = (lookupReq.result || []).find(
            (row) => row.clientSha256 === clientSha256 && !isFailedStatus(row.status)
          );
          if (existing) {
            resultId = existing.queueId;
          } else {
            insertNew();
          }
        };
      } else {
        insertNew();
      }

      tx.oncomplete = () => resolve(resultId);
      tx.onabort = () => {
        const err = tx.error;
        if (err?.name === "QuotaExceededError") {
          reject(
            new Error(
              "Sin espacio suficiente en el navegador para guardar la prueba offline."
            )
          );
        } else {
          reject(err || new Error("Transacción abortada al encolar la prueba."));
        }
      };
      tx.onerror = () =>
        reject(tx.error || new Error("Error guardando prueba en IndexedDB."));
    });
  } finally {
    db.close();
  }
}

export async function listPendingProofs() {
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const items = req.result || [];
        items.sort((a, b) => (a.queueId || 0) - (b.queueId || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

export async function getProofQueueStats() {
  const items = await listPendingProofs().catch(() => []);
  let pending = 0;
  let failed = 0;
  let totalBytes = 0;

  for (const item of items) {
    totalBytes += Number(item.sizeBytes || item.blob?.size || 0);
    if (isFailedStatus(item.status)) {
      failed += 1;
    } else {
      pending += 1;
    }
  }

  return {
    total: items.length,
    pending,
    failed,
    totalBytes,
  };
}

export async function removePendingProof(queueId) {
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(queueId);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || new Error("No se pudo eliminar el registro."));
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function retryFailedProofs() {
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      let resetCount = 0;
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getAllReq = store.getAll();

      getAllReq.onsuccess = () => {
        const nowIso = new Date().toISOString();
        for (const item of getAllReq.result || []) {
          if (isFailedStatus(item.status) || item.nextRetryAt) {
            item.attempts = 0;
            item.status = "PENDING";
            item.nextRetryAt = null;
            item.lastError = null;
            item.updatedAt = nowIso;
            store.put(item);
            resetCount += 1;
          }
        }
      };

      tx.oncomplete = () => resolve({ resetCount });
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export async function clearFailedProofs() {
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      let removedCount = 0;
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getAllReq = store.getAll();

      getAllReq.onsuccess = () => {
        for (const item of getAllReq.result || []) {
          if (isFailedStatus(item.status)) {
            store.delete(item.queueId);
            removedCount += 1;
          }
        }
      };

      tx.oncomplete = () => resolve({ removedCount });
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function markProofAttemptError(queueId, attempts, err) {
  const permanent = isPermanentUploadError(err);
  const db = await openQueueDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(queueId);

      getReq.onsuccess = () => {
        const current = getReq.result;
        if (!current) return;
        current.attempts = attempts;
        current.lastError = String(err?.message || err || "Error desconocido");
        current.updatedAt = new Date().toISOString();

        if (permanent) {
          current.status = "FAILED_PERMANENT";
          current.nextRetryAt = null;
        } else if (attempts >= MAX_QUEUE_ATTEMPTS) {
          current.status = "FAILED_MAX_ATTEMPTS";
          current.nextRetryAt = null;
        } else {
          current.status = "PENDING";
          current.nextRetryAt = computeNextRetryIso(attempts);
        }
        store.put(current);
      };

      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/**
 * Intenta subir primero y, si está offline o falla por red/servidor, lo encola en IndexedDB.
 */
export async function submitOrQueueProofClip(payload) {
  if (!payload?.blob) {
    throw new Error("Falta el blob de video para registrar la prueba.");
  }

  const clientSha256 =
    payload.clientSha256 || (await computeBlobSha256(payload.blob));
  const closedAtUtc = payload.closedAtUtc || new Date().toISOString();
  const normalizedPayload = {
    ...payload,
    headers: sanitizeHeaders(payload.headers),
    clientSha256,
    closedAtUtc,
  };

  if (isOffline()) {
    const queueId = await enqueueProofClip({
      blob: normalizedPayload.blob,
      listingId: normalizedPayload.listingId,
      winnerId: normalizedPayload.winnerId ?? null,
      winningBidAmount: normalizedPayload.winningBidAmount ?? null,
      currency: normalizedPayload.currency || "USD",
      liveSessionId: normalizedPayload.liveSessionId || null,
      wonOffsetSeconds: normalizedPayload.wonOffsetSeconds ?? 0,
      headers: normalizedPayload.headers,
      clientSha256,
      closedAtUtc,
    });
    return {
      queued: true,
      queueId,
      clientSha256,
      error: "Sin conexión a internet; prueba encolada localmente.",
    };
  }

  try {
    const response = await uploadProofClipWithRetry(normalizedPayload);
    return {
      queued: false,
      response,
      clientSha256: response?.integrity?.sha256 || clientSha256,
    };
  } catch (err) {
    const queueId = await enqueueProofClip({
      blob: normalizedPayload.blob,
      listingId: normalizedPayload.listingId,
      winnerId: normalizedPayload.winnerId ?? null,
      winningBidAmount: normalizedPayload.winningBidAmount ?? null,
      currency: normalizedPayload.currency || "USD",
      liveSessionId: normalizedPayload.liveSessionId || null,
      wonOffsetSeconds: normalizedPayload.wonOffsetSeconds ?? 0,
      headers: normalizedPayload.headers,
      clientSha256,
      closedAtUtc,
    });
    return { queued: true, queueId, clientSha256, error: err.message };
  }
}

async function runFlush({
  headers = {},
  onItemUploaded,
  onItemFailed,
  force = false,
} = {}) {
  if (isOffline()) {
    const pendingOffline = await listPendingProofs();
    const failed = pendingOffline.filter((x) => isFailedStatus(x.status)).length;
    return {
      uploaded: 0,
      remaining: pendingOffline.length - failed,
      failed,
      skippedBackoff: 0,
      offline: true,
    };
  }

  const pending = await listPendingProofs();
  let uploaded = 0;
  let skippedBackoff = 0;
  const overrideHeaders = sanitizeHeaders(headers);
  const nowMs = Date.now();

  for (const item of pending) {
    // Si la conexión cae a mitad del drenado, detenemos sin quemar intentos
    if (isOffline()) {
      break;
    }

    if (isFailedStatus(item.status) || (item.attempts || 0) >= MAX_QUEUE_ATTEMPTS) {
      continue;
    }

    if (!force && item.nextRetryAt) {
      const retryMs = Date.parse(item.nextRetryAt);
      if (Number.isFinite(retryMs) && retryMs > nowMs) {
        skippedBackoff += 1;
        continue;
      }
    }

    const mergedHeaders = {
      ...sanitizeHeaders(item.headers),
      ...overrideHeaders,
    };

    try {
      const result = await uploadProofClipWithRetry({
        blob: item.blob,
        listingId: item.listingId,
        winnerId: item.winnerId,
        winningBidAmount: item.winningBidAmount,
        currency: item.currency,
        liveSessionId: item.liveSessionId,
        wonOffsetSeconds: item.wonOffsetSeconds,
        clientSha256: item.clientSha256 || null,
        closedAtUtc: item.closedAtUtc || null,
        headers: mergedHeaders,
        maxRetries: 2,
      });
      await removePendingProof(item.queueId);
      uploaded += 1;
      onItemUploaded?.(item, result);
    } catch (err) {
      await markProofAttemptError(item.queueId, (item.attempts || 0) + 1, err);
      onItemFailed?.(item, err);
    }
  }

  const after = await listPendingProofs();
  const failed = after.filter((x) => isFailedStatus(x.status)).length;
  const remaining = after.length - failed;
  return {
    uploaded,
    remaining,
    failed,
    skippedBackoff,
    offline: isOffline(),
  };
}

/**
 * Drena la cola pendiente cuando vuelve la conexión (evita ejecuciones paralelas).
 */
export async function flushProofQueue(options = {}) {
  if (activeFlushPromise) {
    return activeFlushPromise;
  }
  activeFlushPromise = runFlush(options).finally(() => {
    activeFlushPromise = null;
  });
  return activeFlushPromise;
}
